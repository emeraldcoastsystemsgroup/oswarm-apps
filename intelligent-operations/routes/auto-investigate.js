"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEDUPE_SECONDS = void 0;
exports.dedupeSeconds = dedupeSeconds;
exports.autoInvestigate = autoInvestigate;
/** CHANGE LOG: 5 | maintainer@emeraldcoastsystemsgroup.com | 1.9.13: per-incident dedupe. Evidence of an alert (type, environment, resource id, and service label where it has one) whose investigation started inside the person's dedupe window (worker setting investigationDedupeSeconds, default 3600, 0 off) starts no ticket: its investigation row is recorded as deduped with dedupeOf, the ticket it repeats, so Operations says why and the evidence leaves the pending list. On 2026-11-30 Roger's production Operations raised 15 PackageScheduleRefused for spark/app-ops in a day, each its own investigation; the kernel's claimant for a person's phases caps tickets per hour, so repeats would crowd out new incidents. Started investigations carry their alertKey; older ones are matched through their delivery. */
/** CHANGE LOG: 4 | maintainer@emeraldcoastsystemsgroup.com | A third review proved any permanent refusal held a slot the way the oversized packet did: a runbook saved after the packet made its input no longer match, every tick, for good (2026-11-04). What the investigation itself refuses for good (a bad reservation, input that no longer matches, an alert that is gone, a packet over the ceiling) is a definite no-start now. Another tick's claim, a 401, a 403 and a 5xx say nothing about this evidence and stay retryable. */
/** CHANGE LOG: 3 | maintainer@emeraldcoastsystemsgroup.com | A sealed packet over the input ceiling can never start, and two of them held both of this tick's slots for good, so no later evidence was ever investigated and nothing said so (independent review, 2026-11-03). It is recorded as start-refused, which frees the slot and shows under attention. */
/** CHANGE LOG: 2 | maintainer@emeraldcoastsystemsgroup.com | Record a kernel refusal (refused, invalid, not linked) as start-refused, a definite no-start held for the operator, apart from an uncertain start. */
/** CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | Automatic investigation dispatch: with the worker's opt-in, each tick starts at most two investigations for captured evidence that has none, through the kernel package-port ticket start (the HTTP start path). A starting marker is committed before the start; a ticket that is no longer queued is never started again, and an uncertain start is held for the operator instead of retried, because a second start of a running ticket would dispatch its phase twice. */
// @ts-nocheck
const processing_worker_1 = require("./processing-worker");
const investigations_1 = require("./investigations");
const pipeline_1 = require("./pipeline");
const PER_TICK = 2;
/** An alert of one type on one resource in one environment starts one investigation in this many seconds; the person's worker setting investigationDedupeSeconds overrides it, and 0 turns it off. */
exports.DEDUPE_SECONDS = 3600;
/** An investigation whose ticket is running, or may be. */
const RUNNING = ['started', 'starting', 'start-uncertain'];
/** @description The worker's dedupe window in seconds: its own setting when it is a whole number from 0 to a day, else DEDUPE_SECONDS. */
function dedupeSeconds(config) { const v = config?.investigationDedupeSeconds; return Number.isInteger(v) && v >= 0 && v <= 86400 ? v : exports.DEDUPE_SECONDS; }
/** What makes two alerts the same incident: alert type, environment and resource id, from the admitted envelope, and the service label where the alert has one, because intake keeps each service its own symptom (a second container failing on one host is its own incident; intake.ts puts it seventh in the symptom identity, the envelope keeps no labels). */
const alertKeyOf = delivery => { const data = delivery?.normalized?.data; if (!data || typeof data.alertType !== 'string')
    return null; const symptom = delivery.identity?.symptom, service = Array.isArray(symptom) && typeof symptom[6] === 'string' ? symptom[6] : null; return JSON.stringify([data.alertType, data.environment ?? null, data.resource?.id ?? null, ...(service ? [service] : [])]); };
/** @description The alert key of each delivery, read once for the batch. @returns delivery id to key. */
async function alertKeys(pool, owner, deliveryIds) {
    const ids = [...new Set(deliveryIds.filter(Boolean))];
    if (!ids.length)
        return new Map();
    const rows = (await pool.query('SELECT id, record FROM operations_deliveries WHERE user_sub=$1 AND id IN (' + ids.map((_, i) => '$' + (i + 2)).join(',') + ')', [owner, ...ids])).rows;
    return new Map(rows.map(r => [r.id, alertKeyOf(r.record)]));
}
const startedAt = r => Date.parse(r.startedAt || r.startRequestedAt || r.createdAt);
/** @description The newest investigation of the same alert key whose ticket is running or may be, started since the given moment. Investigations started before 1.9.13 carry no key, so theirs is read from their delivery. */
async function earlierFor(pool, owner, key, since, windowMs) {
    // Created before started, so a window back from the start bounds the read.
    const rows = (await pool.query('SELECT id, record FROM operations_investigations WHERE user_sub=$1 AND created_at>=$2 ORDER BY created_at DESC, id LIMIT 200', [owner, new Date(since - windowMs).toISOString()])).rows.map(r => r.record).filter(r => r && RUNNING.includes(r.state) && r.ticketId && startedAt(r) >= since);
    const keys = await alertKeys(pool, owner, rows.filter(r => !r.alertKey).map(r => r.deliveryId));
    return rows.sort((a, b) => startedAt(b) - startedAt(a)).find(r => (r.alertKey || keys.get(r.deliveryId)) === key) || null;
}
/** @description Record evidence as a repeat of a running investigation: no ticket, the evidence leaves the pending list, and the row names the ticket it repeats so Operations can say why. A person can still start it by hand. */
async function dedupe(pool, owner, id, deliveryId, alertKey, earlier) {
    const at = new Date().toISOString(), record = { id, deliveryId: deliveryId || null, createdAt: at, state: 'deduped', dedupeOf: earlier.ticketId, dedupeOfEvidence: earlier.id, alertKey, trigger: 'scheduled-tick', executionAuthorized: false };
    return (0, pipeline_1.processingTransaction)(pool, async (c) => {
        if ((await c.query('SELECT id FROM operations_investigations WHERE user_sub=$1 AND id=$2 FOR UPDATE', [owner, id])).rows.length)
            return false;
        await c.query('INSERT INTO operations_investigations(user_sub,id,created_at,record) VALUES($1,$2,$3,$4)', [owner, id, at, JSON.stringify(record)]);
        return true;
    });
}
// The kernel answers a refused or invalid start before dispatch; nothing started. Anything else (lost reply, unavailable) is uncertain.
const REFUSED = /^(refused|invalid): |is not linked for this package/;
// What will not change on a later tick. A 409 alone will not do: another tick's claim on the same evidence answers 409 too.
const forGood = error => [400, 404, 413].includes(error.status) || (error.status === 409 && /no longer matches|is unavailable/.test(error.message));
async function mark(pool, owner, id, from, patch) {
    return (0, pipeline_1.processingTransaction)(pool, async (c) => {
        const row = (await c.query('SELECT record FROM operations_investigations WHERE user_sub=$1 AND id=$2 FOR UPDATE', [owner, id])).rows[0]?.record;
        if (!row || (from && !from.includes(row.state)))
            return null;
        const record = { ...row, ...patch };
        await c.query('UPDATE operations_investigations SET record=$3 WHERE user_sub=$1 AND id=$2', [owner, id, JSON.stringify(record)]);
        return record;
    });
}
/** A definite refusal before any ticket exists: the row takes this evidence out of the pending query. */
async function refuse(pool, owner, id, message) {
    const at = new Date().toISOString();
    await (0, pipeline_1.processingTransaction)(pool, async (c) => {
        const row = (await c.query('SELECT record FROM operations_investigations WHERE user_sub=$1 AND id=$2 FOR UPDATE', [owner, id])).rows[0]?.record;
        const work = (await c.query('SELECT record FROM operations_evidence_work WHERE user_sub=$1 AND id=$2', [owner, id])).rows[0]?.record, record = { ...(row || { id, deliveryId: work?.deliveryId || null, createdAt: at, executionAuthorized: false }), state: 'start-refused', error: message, trigger: 'scheduled-tick' };
        if (row)
            await c.query('UPDATE operations_investigations SET record=$3 WHERE user_sub=$1 AND id=$2', [owner, id, JSON.stringify(record)]);
        else
            await c.query('INSERT INTO operations_investigations(user_sub,id,created_at,record) VALUES($1,$2,$3,$4)', [owner, id, at, JSON.stringify(record)]);
    });
}
/** @description Start investigations for captured evidence without one; bounded, idempotent and never a blind retry. Evidence of an alert (type, environment, resource id) whose investigation started inside the dedupe window is recorded as deduped, linked to that ticket, and starts nothing. @param ctx Route context (pool, ticketService). @param owner The person. @param clock Milliseconds now. @returns What started, deduped, was refused or is uncertain. */
async function autoInvestigate(ctx, owner, clock = Date.now) {
    const config = await (0, processing_worker_1.processingConfig)(ctx.pool, owner);
    if (!config.enabled || !config.autoInvestigate)
        return { enabled: false };
    if (typeof ctx.ticketService?.startTicket !== 'function')
        return { enabled: true, available: false, reason: 'The kernel ticket start port is unavailable; start investigations from Data pipeline.' };
    const pending = (await ctx.pool.query("SELECT w.id, w.record->>'deliveryId' AS delivery_id, i.id AS investigation FROM operations_evidence_work w LEFT JOIN operations_investigations i ON i.user_sub=w.user_sub AND i.id=w.id WHERE w.user_sub=$1 AND w.record->>'state'='captured' AND (i.id IS NULL OR i.record->>'state'='queued') ORDER BY w.created_at, w.id LIMIT " + PER_TICK, [owner])).rows;
    const results = [], windowMs = dedupeSeconds(config) * 1000;
    // Evidence already prepared by hand (queued, with its ticket) is started as before; only new evidence is checked for a repeat.
    const keys = windowMs ? await alertKeys(ctx.pool, owner, pending.filter(p => !p.investigation).map(p => p.delivery_id)) : new Map();
    for (const { id, delivery_id: deliveryId, investigation } of pending) {
        try {
            const alertKey = !investigation && keys.get(deliveryId) || null;
            if (alertKey) {
                // Read per item, so a second repeat in one tick finds the investigation the first started.
                const earlier = await earlierFor(ctx.pool, owner, alertKey, clock() - windowMs, windowMs);
                if (earlier) {
                    if (await dedupe(ctx.pool, owner, id, deliveryId, alertKey, earlier))
                        results.push({ id, state: 'deduped', dedupeOf: earlier.ticketId });
                    else
                        results.push({ id, state: 'skipped', reason: 'another tick recorded this evidence' });
                    continue;
                }
            }
            const prepared = await (0, investigations_1.prepareInvestigation)(ctx, owner, id);
            if (prepared.ticket?.status !== 'queued') {
                await mark(ctx.pool, owner, id, ['queued'], { state: 'started', reconciledAt: new Date().toISOString(), ticketStatus: prepared.ticket?.status || null });
                results.push({ id, ticketId: prepared.ticketId, state: 'already-started' });
                continue;
            }
            const claimed = await mark(ctx.pool, owner, id, ['queued'], { state: 'starting', startRequestedAt: new Date().toISOString(), trigger: 'scheduled-tick', ...(alertKey ? { alertKey } : {}) });
            if (!claimed) {
                results.push({ id, state: 'skipped', reason: 'another tick claimed this start' });
                continue;
            }
            try {
                const started = await ctx.ticketService.startTicket(prepared.ticketId, prepared.startInput);
                await mark(ctx.pool, owner, id, ['starting'], { state: 'started', startedAt: new Date().toISOString(), ticketStatus: started?.ticket?.status || started?.status || null });
                results.push({ id, ticketId: prepared.ticketId, state: 'started' });
            }
            catch (error) {
                const message = String(error?.message || error).slice(0, 240), state = REFUSED.test(message) ? 'start-refused' : 'start-uncertain';
                await mark(ctx.pool, owner, id, ['starting'], { state, error: message });
                results.push({ id, ticketId: prepared.ticketId, state, error: message });
            }
        }
        catch (error) {
            if (forGood(error)) {
                const message = String(error.message).slice(0, 240);
                await refuse(ctx.pool, owner, id, message);
                results.push({ id, state: 'start-refused', error: message });
                continue;
            }
            results.push({ id, state: 'not-prepared', error: error.status ? String(error.message).slice(0, 240) : 'Investigation storage or ticket service is unavailable.' });
        }
    }
    return { enabled: true, available: true, started: results.filter(r => r.state === 'started').length, deduped: results.filter(r => r.state === 'deduped').length, uncertain: results.filter(r => r.state === 'start-uncertain').length, refused: results.filter(r => r.state === 'start-refused').length, results };
}
