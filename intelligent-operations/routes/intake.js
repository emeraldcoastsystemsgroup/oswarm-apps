"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hash = void 0;
exports.canonical = canonical;
exports.admit = admit;
exports.admitMany = admitMany;
exports.intakeRecords = intakeRecords;
/** CHANGE LOG: 5 | maintainer@emeraldcoastsystemsgroup.com | 1.9.18: admitMany admits a delivery's alerts with the attempts of those already admitted in one statement (each alone when it is refused) and each new one in its own transaction, in the order given; admit is the same steps for one. Measured on a throwaway kernel at production's row counts: each attempt insert loaded the whole deliveries table for its composite foreign key, so a 27-alert repeat held the one process for 30 s. */
/** CHANGE LOG: 4 | maintainer@emeraldcoastsystemsgroup.com | 1.9.18: a delivery that already exists (a repeat, a same-occurrence repeat or a conflicting reuse of its id) is looked up by id before any transaction and records only its attempt, one autocommit INSERT; only a new delivery opens the transaction. On the native kernel every statement inside BEGIN loads the whole table it names (operations_deliveries, 2,008 rows on production), and Alertmanager re-sends a whole group each time, so repeats held the one Operations process and later deliveries were refused "still busy". A delivery is never changed or removed, so what the lookup finds stays true; every attempt is still retained. Point reads write id first so the kernel pushes the id. */
/** CHANGE LOG: 3 | maintainer@emeraldcoastsystemsgroup.com | 1.9.2: caller refusals name the product Open Swarm. */
/** CHANGE LOG: 2 | maintainer@emeraldcoastsystemsgroup.com | admit takes sameOccurrence for a producer that repeats one event with text that moves: Alertmanager's DiskHigh repeat carries a new percentage under the same occurrence, and that is a retry, not a conflict. */
/** CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | Admit source deliveries, attempts and pending processing atomically under the native caller. */
// @ts-nocheck
const node_crypto_1 = require("node:crypto");
const Mapping = require('../ui/adapter-mapping.js');
/** Canonical JSON preserves array order and values while removing object-key ordering from identity. */
function canonical(value) {
    if (value === null || typeof value !== 'object')
        return JSON.stringify(value);
    if (Array.isArray(value))
        return '[' + value.map(canonical).join(',') + ']';
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}
const hash = value => (0, node_crypto_1.createHash)('sha256').update(canonical(value)).digest('hex');
exports.hash = hash;
const fail = (status, message) => { throw Object.assign(Error(message), { status }); };
const identified = value => typeof value === 'string' && value.length > 0 && value.length <= 256 && value.trim() === value && !/[\x00-\x1f\x7f]/.test(value);
const conflict = e => ['40001', '40P01', '23505'].includes(e.code) || /scoped collection revision/.test(e.message);
/** The caller is supplied by OSHAL, never by a payload. Commit precedes every acknowledgement. */
/** The id written first, so the native kernel pushes the delivery id rather than the owner (every row of the owner). */
const DELIVERY_BY_ID = 'SELECT payload_hash, record FROM operations_deliveries WHERE id=$1 AND user_sub=$2';
/** What one alert would admit: its delivery id and proposed record, the attempt it makes against what is stored, and the reply. */
function prepare(owner, source, raw, options) {
    if (!identified(owner))
        fail(401, 'A verified Open Swarm caller is required.');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        fail(400, 'One alert object is required.');
    if (Buffer.byteLength(JSON.stringify(raw)) > 65536)
        fail(413, 'Record exceeds 64 KiB.');
    const result = Mapping.normalize(JSON.stringify(raw), source.mapping, source.source);
    const reasons = result.ok ? [] : [...result.errors];
    if (result.ok && result.normalized.data.environment !== source.environment)
        reasons.push({ path: 'data.environment', message: 'Event environment does not match its registered source.' });
    const valid = result.ok && reasons.length === 0, payloadHash = (0, exports.hash)(raw);
    // A service label separates alerts of one type on one host: a second container failing during the first is its own symptom, page and resolve (independent review, 2026-11-03). The mapping keeps no labels, so it is read from the raw event; every other source's identity is unchanged.
    const service = typeof raw.data?.labels?.service === 'string' && raw.data.labels.service ? raw.data.labels.service.slice(0, 128) : null;
    // Source authority comes from the registered revision, including when the payload forges its source.
    const eventId = identified(raw.id) ? raw.id : null;
    const id = (0, exports.hash)(['delivery-v1', source.source, eventId === null ? ['unidentified', payloadHash] : ['event', eventId]]);
    const attemptId = (0, node_crypto_1.randomUUID)(), receivedAt = new Date().toISOString();
    const proposed = { id, sourceId: source.id, source: source, receivedAt, raw, payloadHash,
        normalized: valid ? result.normalized : null, identity: valid ? { delivery: result.deliveryIdentity, symptom: service ? [...result.symptomIdentity, service] : result.symptomIdentity } : null,
        decision: valid ? 'validated' : 'quarantined', reasons: valid ? ['Committed to the processing queue.'] : reasons };
    const attempt = previous => {
        // An Alertmanager repeat is the same occurrence even when its text moved (DiskHigh's percentage); the original stays.
        const outcome = previous ? (previous.payload_hash === payloadHash || options.sameOccurrence === true ? 'retry' : 'conflict') : proposed.decision;
        return { id: attemptId, deliveryId: id, sourceId: source.id, payloadHash, receivedAt, outcome,
            ...(outcome === 'conflict' ? { raw } : {}),
            reasons: outcome === 'conflict' ? ['This source reused an event ID with different content. The original delivery is unchanged.'] : proposed.reasons };
    };
    const reply = (previous, a) => ({ status: a.outcome === 'conflict' ? 409 : previous ? 200 : 201, record: previous?.record || proposed, attempt: a, retry: a.outcome === 'retry' });
    return { id, source, eventId, payloadHash, receivedAt, proposed, valid, attempt, reply };
}
/** Attempt rows per statement (six parameters each). */
const ATTEMPTS_PER_STATEMENT = 50;
/** @description Record attempts, as many as fit in one statement at a time: on the native kernel each attempt insert loads the whole deliveries table for its composite foreign key, once per statement. */
async function recordAttempts(db, owner, attempts) {
    for (let at = 0; at < attempts.length; at += ATTEMPTS_PER_STATEMENT) {
        const chunk = attempts.slice(at, at + ATTEMPTS_PER_STATEMENT);
        const values = chunk.map((_, r) => '(' + [1, 2, 3, 4, 5, 6].map(c => '$' + (r * 6 + c)).join(',') + ')').join(', ');
        await db.query('INSERT INTO operations_delivery_attempts (user_sub,id,delivery_id,outcome,record,received_at) VALUES ' + values, chunk.flatMap(a => [owner, a.id, a.deliveryId, a.outcome, JSON.stringify(a), a.receivedAt]));
    }
}
/** The stored delivery with this id, read by id outside any transaction (a delivery is never changed or removed once admitted). */
async function stored(pool, owner, p) {
    return (await pool.query(DELIVERY_BY_ID, [p.id, owner])).rows[0];
}
async function admit(pool, owner, source, raw, options = {}) {
    const p = prepare(owner, source, raw, options);
    // A delivery is never changed or removed once admitted, so one that exists needs only its attempt row: no transaction.
    const existing = await stored(pool, owner, p);
    if (existing) {
        const a = p.attempt(existing);
        await recordAttempts(pool, owner, [a]);
        return p.reply(existing, a);
    }
    return admitNew(pool, owner, p);
}
/**
 * @description Admit a delivery's alerts: each is looked up by id; the attempts of those already admitted go in one
 * statement (each alone when it is refused), and each new one is admitted in its own transaction, in the order given.
 * @returns {Promise<Array<{reply?:object,error?:Error}>>} One outcome per alert, in the order given.
 */
async function admitMany(pool, owner, source, raws, options = {}) {
    const out = raws.map(() => null), repeats = [];
    const prepared = raws.map((raw, i) => { try {
        return prepare(owner, source, raw, options);
    }
    catch (error) {
        out[i] = { error };
        return null;
    } });
    for (const [i, p] of prepared.entries()) {
        if (!p)
            continue;
        try {
            const existing = await stored(pool, owner, p);
            if (existing)
                repeats.push({ i, p, existing, a: p.attempt(existing) });
        }
        catch (error) {
            out[i] = { error };
        }
    }
    if (repeats.length) {
        try {
            await recordAttempts(pool, owner, repeats.map(r => r.a));
            for (const r of repeats)
                out[r.i] = { reply: r.p.reply(r.existing, r.a) };
        }
        catch {
            for (const r of repeats) {
                try {
                    await recordAttempts(pool, owner, [r.a]);
                    out[r.i] = { reply: r.p.reply(r.existing, r.a) };
                }
                catch (error) {
                    out[r.i] = { error };
                }
            }
        }
    }
    for (const [i, p] of prepared.entries()) {
        if (!p || out[i])
            continue;
        try {
            out[i] = { reply: await admitNew(pool, owner, p) };
        }
        catch (error) {
            out[i] = { error };
        }
    }
    return out;
}
/** A delivery the lookup did not find, admitted with its processing item and attempt in one transaction (re-checked under lock for a concurrent admit). */
async function admitNew(pool, owner, p) {
    for (let retry = 0; retry < 8; retry++) {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const previous = (await client.query(DELIVERY_BY_ID + ' FOR UPDATE', [p.id, owner])).rows[0];
            const a = p.attempt(previous);
            if (!previous) {
                await client.query('INSERT INTO operations_deliveries (user_sub,id,source_uri,event_id,payload_hash,source_revision,record,received_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [owner, p.id, p.source.source, p.eventId, p.payloadHash, p.source.id, JSON.stringify(p.proposed), p.receivedAt]);
                if (p.valid)
                    await client.query('INSERT INTO operations_processing (user_sub,id,delivery_id,state,revision,record,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [owner, p.id, p.id, 'pending', 0, JSON.stringify({ deliveryId: p.id, sourceId: p.source.id }), p.receivedAt]);
            }
            await recordAttempts(client, owner, [a]);
            await client.query('COMMIT');
            return p.reply(previous, a);
        }
        catch (error) {
            await client.query('ROLLBACK').catch(() => { });
            // Only proven transaction conflicts retry here. A missing COMMIT response is an uncertain outcome.
            if (!conflict(error) || retry === 7)
                throw error;
        }
        finally {
            await client.release();
        }
    }
}
/** Reads retain bounded pages and caller scope; old manual-import records remain separately identifiable. */
async function intakeRecords(pool, owner) {
    if (!identified(owner))
        fail(401, 'A verified Open Swarm caller is required.');
    const read = async (table) => (await pool.query(`SELECT record FROM ${table} WHERE user_sub=$1 ORDER BY received_at DESC LIMIT 200`, [owner])).rows.map(r => r.record);
    const [events, attempts, processing] = await Promise.all([read('operations_deliveries'), read('operations_delivery_attempts'),
        pool.query('SELECT id, delivery_id, state, revision, created_at FROM operations_processing WHERE user_sub=$1 ORDER BY created_at DESC LIMIT 200', [owner]).then(r => r.rows)]);
    return { events, attempts, processing };
}
