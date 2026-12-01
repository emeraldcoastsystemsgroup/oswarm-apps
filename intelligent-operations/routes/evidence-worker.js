"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.capturePendingEvidence = capturePendingEvidence;
/** CHANGE LOG: 2 | maintainer@emeraldcoastsystemsgroup.com | 1.9.13: a capture's write transaction holds no whole table it does not write. On Roger's production kernel (2026-11-30) one capture took 10-30 s: its transaction read the admitted delivery (operations_deliveries, 1.7 MB) and the recorded topology (operations_topology_scans, 7.5 MB, two statements), and every later statement of a native-kernel transaction works over every table loaded so far. A pass now reads the candidates' deliveries in one statement and the topology once, in its own read transaction, before any capture, and hands them and the locked reservation to the pin; the tick's pace decides before each capture whether it can end in time. */
/** CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | Consume reduced capture reservations on the existing personal schedule with atomic packet completion, source fences and bounded retries. */
// @ts-nocheck
const pipeline_1 = require("./pipeline");
const processing_worker_1 = require("./processing-worker");
const telemetry_store_1 = require("./telemetry-store");
const topology_store_1 = require("./topology-store");
const fail = (status, message) => { throw Object.assign(Error(message), { status }); };
const stamp = clock => new Date(clock()).toISOString();
async function fence(c, owner, config, work) {
    const current = await (0, processing_worker_1.processingConfig)(c, owner, true);
    if (!current.enabled || !current.captureEvidence || current.revision !== config.revision || !current.sourceIds.includes(work.record.sourceId))
        fail(409, 'Evidence capture was stopped or its source configuration changed.');
}
async function capture(pool, owner, id, config, clock, given = {}) {
    return (0, pipeline_1.processingTransaction)(pool, async (c) => {
        const work = (await c.query('SELECT state, ready_at, record FROM operations_processing WHERE user_sub=$1 AND id=$2 FOR UPDATE', [owner, id])).rows[0];
        if (!work || !['evidence-pending', 'evidence-retry'].includes(work.state) || new Date(work.ready_at).getTime() > clock())
            return null;
        await fence(c, owner, config, work);
        const reservationId = work.record.reduction?.workId;
        const reserved = (await c.query('SELECT record FROM operations_evidence_work WHERE user_sub=$1 AND id=$2 FOR UPDATE', [owner, reservationId])).rows[0]?.record;
        if (!reserved || reserved.deliveryId !== id || typeof reserved.capture !== 'boolean')
            fail(503, 'The matching evidence reservation is unavailable.');
        const packet = reserved.capture ? await (0, telemetry_store_1.pinEvidenceInTransaction)(c, owner, reservationId, { ...given, work: reserved }) : null;
        const completedAt = stamp(clock), state = packet ? 'evidence-captured' : 'evidence-not-requested';
        const captureProcessing = { status: packet ? 'captured' : 'not-requested', attempts: (work.record.captureProcessing?.attempts || 0) + 1, configurationRevision: config.revision, completedAt, packetId: packet?.id || null, packetSha256: packet?.sha256 || null, coverage: packet?.coverage || null, truncated: packet?.truncated || false };
        await c.query('UPDATE operations_evidence_work SET state=$3, record=$4 WHERE user_sub=$1 AND id=$2', [owner, reservationId, captureProcessing.status, JSON.stringify({ ...reserved, state: captureProcessing.status, captureProcessing })]);
        await c.query('UPDATE operations_processing SET state=$3, revision=revision+1, record=$4 WHERE user_sub=$1 AND id=$2', [owner, id, state, JSON.stringify({ ...work.record, captureProcessing })]);
        return { deliveryId: id, reservationId, ...captureProcessing };
    });
}
async function recordFailure(pool, owner, id, config, error, clock) {
    return (0, pipeline_1.processingTransaction)(pool, async (c) => {
        const work = (await c.query('SELECT state, ready_at, record FROM operations_processing WHERE user_sub=$1 AND id=$2 FOR UPDATE', [owner, id])).rows[0];
        // A lost commit acknowledgement must not regress a successfully captured packet.
        if (!work || !['evidence-pending', 'evidence-retry'].includes(work.state))
            return false;
        await fence(c, owner, config, work);
        const attempts = (work.record.captureProcessing?.attempts || 0) + 1, attention = attempts >= config.maxAttempts;
        const now = stamp(clock), retryAt = new Date(Date.parse(now) + Math.min(3600, config.retrySeconds * 2 ** (attempts - 1)) * 1000).toISOString();
        const captureProcessing = { status: attention ? 'attention' : 'retry', attempts, failedAt: now, retryAt, lastError: error.status ? String(error.message).slice(0, 240) : 'Retained evidence storage is unavailable.' };
        await c.query('UPDATE operations_processing SET state=$3, revision=revision+1, ready_at=$4, record=$5 WHERE user_sub=$1 AND id=$2', [owner, id, attention ? 'evidence-attention' : 'evidence-retry', retryAt, JSON.stringify({ ...work.record, captureProcessing })]);
        return true;
    });
}
/** @description Preserve reduced evidence before its raw banks rotate, without model or infrastructure authority.
 * @param pool Caller-scoped database. @param owner Verified original user. @param clock Testable receipt clock. @returns Actual bounded capture outcomes. */
/** @description What the captures of one pass read once, before any write transaction: the admitted deliveries of the candidates that capture (one statement) and, when one of them is a kind with inventory, the recorded topology (in its own read transaction, so the table loads once). @returns {deliveries: Map, graph: graph, Error or undefined}. */
async function packetInputs(pool, owner, ids) {
    if (!ids.length)
        return { deliveries: new Map() };
    const deliveries = new Map((await pool.query('SELECT id, record FROM operations_deliveries WHERE user_sub=$1 AND id IN (' + ids.map((_, i) => '$' + (i + 2)).join(',') + ')', [owner, ...ids])).rows.map(r => [r.id, r.record]));
    if (![...deliveries.values()].some(d => (0, telemetry_store_1.inventoried)(d?.normalized?.data?.resource)))
        return { deliveries };
    let graph;
    try {
        graph = await (0, pipeline_1.processingTransaction)(pool, c => (0, topology_store_1.readGraph)(c, owner));
    }
    catch (error) {
        graph = error instanceof Error ? error : Error(String(error));
    }
    return { deliveries, graph };
}
/** @description Capture the evidence of evaluated deliveries, bounded per pass. The tick passes its pace, which decides before each capture whether one more can end in time. @param pool Owner-scoped SQL. @param owner The person. @param clock Milliseconds now. @param until Start nothing after this. @param pace Optional {may(i), spent(ms)} from the tick. @returns What was captured, not requested or failed. */
async function capturePendingEvidence(pool, owner, clock = Date.now, until = Infinity, pace = null) {
    const config = await (0, processing_worker_1.processingConfig)(pool, owner), results = [], started = Date.now();
    if (!config.enabled || !config.captureEvidence)
        return { enabled: false, captured: 0, notRequested: 0, failed: 0, results };
    const slots = config.sourceIds.map((_, i) => '$' + (i + 3)).join(',');
    const candidates = (await pool.query("SELECT id, record FROM operations_processing WHERE user_sub=$1 AND state IN ('evidence-pending','evidence-retry') AND ready_at <= $2 AND record->>'sourceId' IN (" + slots + ") ORDER BY ready_at, created_at, id LIMIT 10", [owner, stamp(clock), ...config.sourceIds])).rows.slice(0, config.batchSize);
    let inputs = null;
    for (const [i, candidate] of candidates.entries()) {
        if (Date.now() - started >= 45000 || Date.now() >= until || (pace && !pace.may(i)))
            break;
        const at = Date.now();
        try {
            if (!inputs && candidate.record?.reduction?.capture !== false)
                inputs = await packetInputs(pool, owner, candidates.filter(c => c.record?.reduction?.capture !== false).map(c => c.id));
            const result = await capture(pool, owner, candidate.id, config, clock, inputs ? { delivery: inputs.deliveries.get(candidate.id), graph: inputs.graph } : {});
            if (result)
                results.push(result);
        }
        catch (error) {
            if (error.status === 409)
                break;
            await recordFailure(pool, owner, candidate.id, config, error, clock);
            results.push({ deliveryId: candidate.id, error: error.status ? String(error.message).slice(0, 240) : 'Retained evidence storage is unavailable.' });
            break;
        }
        finally {
            pace?.spent(Date.now() - at);
        }
    }
    return { enabled: true, captured: results.filter(r => r.status === 'captured').length, notRequested: results.filter(r => r.status === 'not-requested').length, failed: results.filter(r => r.error).length, results };
}
