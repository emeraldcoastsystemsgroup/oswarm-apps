"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.inventoried = void 0;
exports.configureStream = configureStream;
exports.ingestTelemetry = ingestTelemetry;
exports.streamRecords = streamRecords;
exports.telemetryWindow = telemetryWindow;
exports.pinTelemetryEvidence = pinTelemetryEvidence;
exports.pinEvidenceInTransaction = pinEvidenceInTransaction;
/** CHANGE LOG: 6 | maintainer@emeraldcoastsystemsgroup.com | 1.9.13: pinEvidenceInTransaction takes what the evidence worker already holds (the locked reservation, the admitted delivery, the topology read before its transaction), so a capture's write transaction no longer loads operations_deliveries (1.7 MB) or operations_topology_scans (7.5 MB) on Roger's production copy; the manual pin and the investigation path read them as before. */
/** CHANGE LOG: 5 | maintainer@emeraldcoastsystemsgroup.com | 1.9.12: a batch's rows for a bank go in one INSERT instead of one statement per observation, and a fresh batch (a heartbeat's readings, stamped with the moment they are taken) skips the three duplicate reads. On the native kernel each statement in the transaction works over every bank it has loaded; a heartbeat's feed was 13 statements and is now 3 to 4. Rotation, backpressure and the ledger are unchanged. */
/** CHANGE LOG: 4 | maintainer@emeraldcoastsystemsgroup.com | 1.9.6 (R14): map kubernetes-node alerts to recorded Kubernetes node inventory assets in pinned evidence packets. */
/** CHANGE LOG: sealed series | maintainer@emeraldcoastsystemsgroup.com | What an independent review proved once a heartbeat fed this bank every minute (2026-11-03): each metric row sealed about 480 bytes, so a normal packet filled about 89% of the 64 KiB investigation input, a few repeated reports made it unstartable for good, and the capture transaction carried every stored packet. A packet now seals metrics as one series per reading, with what every row repeated left out (the packet names the resource and the source already), and it is bounded in bytes: the oldest go first and truncated says so. A batch reads its duplicates once per bank instead of three statements per observation, because each statement is a kernel log line. */
/** CHANGE LOG: inventory evidence | maintainer@emeraldcoastsystemsgroup.com | A pinned packet carries the alert's own summary, description and labels (untrusted, bounded) and the resource's recorded inventory facts with the node it runs on, so an investigation can name the pod, namespace and node even without retained telemetry (R17). */
/** CHANGE LOG: 3 | maintainer@emeraldcoastsystemsgroup.com | Share the atomic packet pin with the original-user scheduled evidence consumer. */
/** CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | Rotate three caller-scoped telemetry banks transactionally, backpressure before early overwrite, and pin bounded evidence outside the ring.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Preserve fresh generations during budget growth and accept only reviewed nondecreasing populated ceilings.
 */
// @ts-nocheck
const intake_1 = require("./intake");
const pipeline_1 = require("./pipeline");
const telemetry_model_1 = require("./telemetry-model");
const topology_store_1 = require("./topology-store");
const fail = (status, message) => { throw Object.assign(Error(message), { status }); };
const tables = ['operations_telemetry_0', 'operations_telemetry_1', 'operations_telemetry_2'];
const ownerRequired = owner => { if (typeof owner !== 'string' || !owner.trim())
    fail(401, 'A verified caller is required.'); };
const empty = config => ({ generation: 0, bytes: 0, count: 0, newest: null, capacityBytes: config.initialBankBytes ?? config.maxBankBytes, capacityRecords: config.initialBankRecords ?? config.maxBankRecords });
const mapping = config => ({ resourceKind: config.resourceKind, idAttribute: config.idAttribute, scopeAttribute: config.scopeAttribute, ...(config.cloudwatch ? { cloudwatch: config.cloudwatch } : {}) });
async function configureStream(pool, owner, source, input, expectedRevision) {
    ownerRequired(owner);
    const config = (0, telemetry_model_1.streamConfiguration)(input);
    return (0, pipeline_1.processingTransaction)(pool, async (c) => {
        const previous = (await c.query('SELECT record FROM operations_streams WHERE user_sub=$1 AND id=$2 FOR UPDATE', [owner, source.id])).rows[0]?.record;
        if ((previous?.revision || 0) !== expectedRevision)
            fail(409, 'Stream configuration changed; refresh before saving.');
        if (previous?.banks.some(b => b.count) && ((0, intake_1.hash)(mapping(previous.config)) !== (0, intake_1.hash)(mapping(config)) || config.maxBankBytes < previous.config.maxBankBytes || config.maxBankRecords < previous.config.maxBankRecords))
            fail(409, 'A populated stream permits reviewed ceiling increases, but requires a new source revision for identity changes or lower ceilings.');
        const record = { ...previous, id: source.id, source: source.source, config, revision: (previous?.revision || 0) + 1, active: previous?.active ?? 0, banks: previous?.banks || [empty(config), empty(config), empty(config)] };
        if (previous)
            await c.query('UPDATE operations_streams SET record=$3 WHERE user_sub=$1 AND id=$2', [owner, source.id, JSON.stringify(record)]);
        else
            await c.query('INSERT INTO operations_streams(user_sub,id,record) VALUES($1,$2,$3)', [owner, source.id, JSON.stringify(record)]);
        return record;
    });
}
/** @description Store one batch of observations in the source's three rotating banks, in one transaction. A batch of observations stamped with the moment they are taken (fresh: a heartbeat's readings) cannot repeat a stored id, so it skips the duplicate reads, each a whole-bank statement on the native kernel; the primary key still refuses a repeat. The rows for a bank go in one INSERT. @param pool Owner-scoped SQL. @param owner The caller. @param source Saved source revision. @param format otlp-logs, otlp-metrics or cloudwatch. @param payload The batch. @param clock When it was received. @param options fresh: skip the duplicate reads. @returns What was accepted and any rotation. */
async function ingestTelemetry(pool, owner, source, format, payload, clock = () => new Date().toISOString(), { fresh = false } = {}) {
    ownerRequired(owner);
    return (0, pipeline_1.processingTransaction)(pool, async (c) => {
        const state = (await c.query('SELECT record FROM operations_streams WHERE user_sub=$1 AND id=$2 FOR UPDATE', [owner, source.id])).rows[0]?.record;
        if (!state)
            fail(409, 'Configure this named telemetry source before sending observations.');
        const input = (0, telemetry_model_1.normalizeTelemetry)(source, state.config, format, payload), receivedAt = clock(), now = Date.parse(receivedAt), ids = [], rotations = [], seen = new Map();
        let duplicates = 0, pending = [];
        if (!Number.isFinite(now) || state.banks.some(b => b.newest && Date.parse(b.newest) > now))
            fail(409, 'Ingestion clock moved backwards; retry when it catches up.');
        if (input.length && !fresh)
            for (const table of tables)
                for (const row of (await c.query('SELECT record FROM ' + table + ' WHERE user_sub=$1 AND id IN (' + input.map((_, i) => '$' + (i + 2)).join(',') + ')', [owner, ...input.map(r => r.id)])).rows)
                    if (!seen.has(row.record.id))
                        seen.set(row.record.id, row.record.payloadHash);
        // The rows waiting for the active bank go in one statement, before the active bank changes and at the end.
        const flush = async () => { if (!pending.length)
            return; await c.query('INSERT INTO ' + tables[state.active] + '(user_sub,id,source_id,received_at,observed_at,record) VALUES' + pending.map((_, i) => '($1,' + [2, 3, 4, 5, 6].map(k => '$' + (i * 5 + k)).join(',') + ')').join(','), [owner, ...pending.flat()]); pending = []; };
        for (const raw of input) {
            if (seen.has(raw.id)) {
                if (seen.get(raw.id) !== raw.payloadHash)
                    fail(409, 'This telemetry ID already has different content.');
                duplicates++;
                ids.push(raw.id);
                continue;
            }
            const record = { ...raw, receivedAt, streamRevision: state.revision }, bytes = Buffer.byteLength(JSON.stringify(record));
            if (bytes > state.config.maxBankBytes)
                fail(413, 'One observation exceeds this source bank capacity.');
            let bank = state.banks[state.active];
            if (bank.bytes + bytes > (bank.capacityBytes ?? state.config.maxBankBytes) || bank.count >= (bank.capacityRecords ?? state.config.maxBankRecords)) {
                await flush();
                const next = (state.active + 1) % 3, target = state.banks[next];
                if (target.count && now - Date.parse(target.newest) < state.config.retentionSeconds * 1000) {
                    const oldBytes = target.capacityBytes ?? state.config.maxBankBytes, oldRows = target.capacityRecords ?? state.config.maxBankRecords;
                    const capacityBytes = state.config.autoGrow ? Math.min(state.config.maxBankBytes, Math.max(oldBytes * 2, target.bytes + bytes)) : oldBytes;
                    const capacityRecords = state.config.autoGrow ? Math.min(state.config.maxBankRecords, Math.max(oldRows * 2, target.count + 1)) : oldRows;
                    if (target.bytes + bytes > capacityBytes || target.count + 1 > capacityRecords)
                        fail(429, 'All three banks contain protected context at their growth ceilings. Retry later or increase reviewed capacity; no data was overwritten.');
                    Object.assign(target, { capacityBytes, capacityRecords });
                    state.active = next;
                    bank = target;
                    rotations.push({ bank: next, generation: bank.generation, action: 'preserve-and-grow', capacityBytes, capacityRecords });
                }
                else {
                    await c.query('DELETE FROM ' + tables[next] + ' WHERE user_sub=$1 AND source_id=$2', [owner, source.id]);
                    state.banks[next] = { ...empty(state.config), capacityBytes: target.capacityBytes ?? state.config.maxBankBytes, capacityRecords: target.capacityRecords ?? state.config.maxBankRecords, generation: target.generation + 1 };
                    state.active = next;
                    bank = state.banks[next];
                    rotations.push({ bank: next, generation: bank.generation, action: 'reuse-expired' });
                }
            }
            pending.push([record.id, source.id, receivedAt, record.observedAt, JSON.stringify(record)]);
            bank.bytes += bytes;
            bank.count++;
            bank.newest = receivedAt;
            ids.push(record.id);
            seen.set(record.id, record.payloadHash);
        }
        await flush();
        await c.query('UPDATE operations_streams SET record=$3 WHERE user_sub=$1 AND id=$2', [owner, source.id, JSON.stringify(state)]);
        return { accepted: input.length - duplicates, duplicates, ids, rotations, activeBank: state.active, receivedAt, minimumRetentionSeconds: state.config.retentionSeconds };
    });
}
async function streamRecords(pool, owner) { ownerRequired(owner); return { streams: (await pool.query('SELECT record FROM operations_streams WHERE user_sub=$1 ORDER BY id LIMIT 100', [owner])).rows.map(r => r.record), limits: { streams: 100, banks: 3, minimumRetentionSeconds: 900 } }; }
async function telemetryWindow(pool, owner, sourceId, resource, at = new Date().toISOString()) {
    return (0, pipeline_1.processingTransaction)(pool, async (c) => {
        const state = (await c.query('SELECT record FROM operations_streams WHERE user_sub=$1 AND id=$2 FOR UPDATE', [owner, sourceId])).rows[0];
        if (!state)
            fail(404, 'This telemetry source is unavailable in your scope.');
        return windowRead(c, owner, sourceId, resource, at);
    });
}
async function windowRead(pool, owner, sourceId, resource, at) {
    ownerRequired(owner);
    if (!resource || !['kind', 'scope', 'id'].every(k => typeof resource[k] === 'string' && resource[k].length > 0 && resource[k].length <= 512) || !Number.isFinite(Date.parse(at)))
        fail(400, 'Choose an exact resource and observation time.');
    const until = new Date(at).toISOString(), since = new Date(Date.parse(at) - 900000).toISOString(), rows = [];
    for (const table of tables) {
        const page = (await pool.query('SELECT record FROM ' + table + ' WHERE user_sub=$1 AND source_id=$2 AND observed_at>=$3 AND observed_at<=$4 ORDER BY observed_at ASC, id ASC LIMIT 2001', [owner, sourceId, since, until])).rows;
        if (page.length > 2000)
            fail(503, 'Telemetry window exceeds its declared bank bound.');
        rows.push(...page.map(r => r.record));
    }
    const matching = rows.filter(r => r.resource.kind === resource.kind && r.resource.scope === resource.scope && r.resource.id === resource.id).sort((a, b) => a.observedAt.localeCompare(b.observedAt) || a.id.localeCompare(b.id));
    return { sourceId, resource, since, until, observations: matching.slice(0, 200), matched: matching.length, truncated: matching.length > 200, coverage: 'available-observations-only', limits: { observations: 200 } };
}
/** The investigation input refuses over 64 KiB (investigations.ts); this leaves room for the alert around the packet. */
const MAX_PACKET_BYTES = 60 * 1024;
/** Metrics as one series per reading: observations of one resource from one source repeat everything but the time and the value. */
function sealedObservations(rows) {
    const logs = [], series = new Map();
    for (const r of rows) {
        if (r.signal !== 'metric') {
            logs.push({ id: r.id, sourceId: r.sourceId, payloadHash: r.payloadHash, observedAt: r.observedAt, receivedAt: r.receivedAt, resource: r.resource, signal: r.signal, message: safeText(r.body), severityNumber: r.severityNumber ?? null });
            continue;
        }
        const key = r.name + '\u0000' + r.unit, entry = series.get(key) || { signal: 'metric', name: r.name, unit: r.unit, points: [] };
        series.set(key, entry);
        entry.points.push([r.observedAt, r.value]);
    }
    return [...logs, ...series.values()];
}
/** The newest that fit: the oldest log lines go first, then the oldest points. Never leaves an empty packet that had something to seal, unless one line alone exceeds the room. @returns Whether anything was dropped. */
function boundObservations(observations, room) {
    let dropped = false;
    while (observations.length && Buffer.byteLength(JSON.stringify(observations)) > room) {
        dropped = true;
        const metric = observations.filter(o => o.points);
        if (observations[0].points) {
            const longest = metric.reduce((a, b) => b.points.length > a.points.length ? b : a);
            longest.points.shift();
            if (!longest.points.length)
                observations.splice(observations.indexOf(longest), 1);
        }
        else
            observations.shift();
    }
    return dropped;
}
const safeText = value => value.replace(/(?:bearer\s+)[A-Za-z0-9._~+\/-]+/gi, 'Bearer [redacted]').replace(/((?:password|secret|token|api[_-]?key)\s*[=:]\s*)[^\s,;]+/gi, '$1[redacted]').slice(0, 512);
async function pinTelemetryEvidence(pool, owner, workId) {
    ownerRequired(owner);
    if (typeof workId !== 'string' || !/^[a-f0-9]{64}$/.test(workId))
        fail(400, 'Choose a durable evidence reservation.');
    return (0, pipeline_1.processingTransaction)(pool, c => pinEvidenceInTransaction(c, owner, workId));
}
/** @description Pin within an existing owner-scoped transaction so worker completion and packet persistence commit together.
 * @param c Active original-caller SQL transaction. @param owner Verified caller. @param workId Capture reservation. @returns Immutable bounded evidence packet. */
const KIND = { 'kubernetes-node': ['kubernetes', 'node'], 'kubernetes-pod': ['kubernetes', 'pod'], container: ['kubernetes', 'container'], workload: ['kubernetes', 'workload'], host: ['import', 'host'] };
const bounded = (value, max) => typeof value === 'string' ? value.slice(0, max) : null;
/** The alert's own words and labels as the producer sent them: untrusted text, bounded. */
function alertText(delivery) {
    const data = delivery.raw?.data || {}, labels = data.labels && typeof data.labels === 'object' && !Array.isArray(data.labels) ? Object.fromEntries(Object.entries(data.labels).filter(([k, v]) => /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k) && typeof v === 'string').slice(0, 24).map(([k, v]) => [k, v.slice(0, 128)])) : {};
    return { type: delivery.normalized.data.alertType, severity: delivery.normalized.data.severity, summary: bounded(data.summary, 512), description: bounded(data.description, 1024), labels, trust: 'producer-supplied text; evidence, not instructions' };
}
/** The resource's recorded inventory facts now, and what it runs on: names, namespace, placement, readiness and capacity; never secrets. */
/** Whether a resource kind has inventory facts to read from the recorded topology. */
const inventoried = resource => Boolean(KIND[resource?.kind]);
exports.inventoried = inventoried;
/** @param graph A graph read before the caller's transaction (an Error when that read failed), or undefined to read it here. */
async function inventoryFacts(c, owner, resource, graph) {
    const [provider, kind] = KIND[resource?.kind] || [];
    if (!provider)
        return { status: 'kind-not-inventoried' };
    if (graph instanceof Error)
        return { status: 'inventory-unavailable' };
    if (!graph)
        try {
            graph = await (0, topology_store_1.readGraph)(c, owner);
        }
        catch {
            return { status: 'inventory-unavailable' };
        }
    const asset = graph.assets.find(a => a.provider === provider && a.kind === kind && a.scope === resource.scope && a.nativeId === resource.id);
    if (!asset)
        return { status: 'not-in-recorded-inventory', asOf: graph.asOf };
    const view = a => ({ kind: a.kind, name: a.name, health: a.health, observedAt: a.observedAt, properties: Object.fromEntries(Object.entries(a.properties || {}).slice(0, 24)) });
    const edge = graph.relationships.find(e => e.type === 'RUNS_ON' && e.from === asset.id && e.resolved);
    const node = edge && graph.assets.find(a => a.id === edge.to);
    return { status: 'recorded', asOf: graph.asOf, asset: view(asset), runsOn: node ? view(node) : null };
}
/** @description Seal one evidence packet inside the caller's transaction. The evidence worker hands it what it already holds (1.9.13): the reservation it locked, the admitted delivery (deliveries are never changed after admission) and the topology it read before its transaction, so the transaction loads neither the deliveries nor the topology scans, the two largest tables on Roger's production copy; each later statement in a native-kernel transaction works over every table it has loaded. @param given Optional {work, delivery, graph}. @returns The packet. */
async function pinEvidenceInTransaction(c, owner, workId, given = {}) {
    const old = (await c.query('SELECT record FROM operations_telemetry_packets WHERE user_sub=$1 AND id=$2', [owner, workId])).rows[0];
    if (old)
        return { ...old.record, retry: true };
    const work = given.work?.id === workId ? given.work : (await c.query('SELECT record FROM operations_evidence_work WHERE user_sub=$1 AND id=$2 FOR UPDATE', [owner, workId])).rows[0]?.record;
    if (!work || !work.capture)
        fail(409, 'A matched capture reservation is required; raw telemetry cannot authorize investigation or execution.');
    const delivery = given.delivery?.id === work.deliveryId ? given.delivery : (await c.query('SELECT record FROM operations_deliveries WHERE user_sub=$1 AND id=$2', [owner, work.deliveryId])).rows[0]?.record;
    if (!delivery || delivery.decision !== 'validated')
        fail(409, 'The original admitted alert is unavailable.');
    // Lock the stream before reading its banks so rotation cannot tear a packet across generations.
    // Sharing a user does not establish a common environment; this first profile uses the alert's own source revision.
    const stream = (await c.query('SELECT record FROM operations_streams WHERE user_sub=$1 AND id=$2 FOR UPDATE', [owner, delivery.sourceId])).rows[0]?.record, resource = delivery.normalized.data.resource;
    const windows = stream ? [await windowRead(c, owner, stream.id, resource, delivery.normalized.time)] : [];
    const observations = sealedObservations(windows.flatMap(w => w.observations));
    const body = { id: workId, deliveryId: delivery.id, reservationId: workId, resource, alertAt: delivery.normalized.time, alert: alertText(delivery), inventory: await inventoryFacts(c, owner, resource, given.graph), observations, coverage: observations.length ? 'available-observations-only' : 'no-retained-context', truncated: windows.some(w => w.truncated), executionAuthorized: false, rawStreamAccess: false, retention: 'durable-until-explicit-evidence-deletion', createdAt: new Date().toISOString() };
    if (boundObservations(observations, MAX_PACKET_BYTES - Buffer.byteLength(JSON.stringify({ ...body, observations: [] }))))
        body.truncated = true;
    body.coverage = observations.length ? 'available-observations-only' : 'no-retained-context';
    const record = { ...body, sha256: (0, intake_1.hash)(body) };
    await c.query('INSERT INTO operations_telemetry_packets(user_sub,id,record) VALUES($1,$2,$3)', [owner, workId, JSON.stringify(record)]);
    return record;
}
