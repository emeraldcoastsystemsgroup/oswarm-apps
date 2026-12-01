"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.saveScan = saveScan;
exports.readGraph = readGraph;
exports.correlateDeliveries = correlateDeliveries;
/** CHANGE LOG: 6 | maintainer@emeraldcoastsystemsgroup.com | 1.9.12: saveScan takes fresh, a scan stamped with the moment it is written (an installation's heartbeat scan): one plain INSERT instead of two duplicate reads and an INSERT, each a whole-table statement on the native kernel; a refused or conflicting insert takes the checked path. */
/** CHANGE LOG: 5 | maintainer@emeraldcoastsystemsgroup.com | 1.9.6 (R14): resolve kubernetes-node alerts to provider kubernetes, kind node during temporal graph correlation. */
/** CHANGE LOG: 4 | maintainer@emeraldcoastsystemsgroup.com | 1.9.2: caller refusal names the product Open Swarm. */
/** CHANGE LOG: 3 | maintainer@emeraldcoastsystemsgroup.com | Lane M2 (1.8.1): readGraph accepts removed source ids/URIs and filters out topology scans whose sourceId or source_uri is removed so removed sources do not leave stale or unknown assets in systemsSummary. */
/** CHANGE LOG: bounded history | maintainer@emeraldcoastsystemsgroup.com | Reconstruct from each collection's scans since its latest complete scan, so periodic live discovery cannot outgrow the 200-scan budget (it would have within a day at five-minute intervals). */
/** CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | Journal immutable topology scans and persist correlation against exact event-time observations. */
// @ts-nocheck
const intake_1 = require("./intake");
const topology_model_1 = require("./topology-model");
const ownerRequired = owner => { if (!(0, topology_model_1.clean)(owner))
    (0, topology_model_1.fail)(401, 'A verified Open Swarm caller is required.'); };
const conflict = e => ['40001', '40P01', '23505'].includes(e.code) || /scoped collection revision/.test(e.message);
async function transaction(pool, run) { for (let i = 0; i < 8; i++) {
    const c = await pool.connect();
    try {
        await c.query('BEGIN');
        const result = await run(c);
        await c.query('COMMIT');
        return result;
    }
    catch (e) {
        await c.query('ROLLBACK').catch(() => { });
        if (!conflict(e) || i === 7)
            throw e;
    }
    finally {
        await c.release();
    }
} }
/** @description Save one topology scan. A fresh scan (one stamped with the moment it is written, as an installation's own) is one plain INSERT: on the native kernel each of the two duplicate reads is a whole-table statement over every scan of the person. The table's keys still refuse a repeat, and a refusal or a conflict takes the checked path, which answers a retry or a 409 as before. @param pool Owner-scoped SQL. @param owner The caller. @param source Saved source revision. @param input The scan. @param options fresh: skip the duplicate reads. @returns Status, retry and the scan. */
async function saveScan(pool, owner, source, input, { fresh = false } = {}) {
    ownerRequired(owner);
    const scan = (0, topology_model_1.scanDefinition)(input, source);
    if (fresh)
        try {
            await pool.query('INSERT INTO operations_topology_scans(user_sub,id,source_uri,collection_id,observed_at,payload_hash,record) VALUES($1,$2,$3,$4,$5,$6,$7)', [owner, scan.id, source.source, scan.collectionId, scan.observedAt, scan.payloadHash, JSON.stringify(scan)]);
            return { status: 201, retry: false, scan };
        }
        catch (error) {
            if (!conflict(error) && !/23505/.test(String(error?.message)))
                throw error;
        }
    return transaction(pool, async (c) => {
        const old = (await c.query('SELECT payload_hash, record FROM operations_topology_scans WHERE user_sub=$1 AND id=$2 FOR UPDATE', [owner, scan.id])).rows[0];
        if (old) {
            if (old.payload_hash !== scan.payloadHash)
                (0, topology_model_1.fail)(409, 'This scan ID already identifies different content.');
            return { status: 200, retry: true, scan: old.record };
        }
        const tie = (await c.query('SELECT id, payload_hash, record FROM operations_topology_scans WHERE user_sub=$1 AND source_uri=$2 AND collection_id=$3 AND observed_at=$4', [owner, source.source, scan.collectionId, scan.observedAt])).rows;
        if (tie.length) {
            if (tie[0].id === scan.id && tie[0].payload_hash === scan.payloadHash)
                return { status: 200, retry: true, scan: tie[0].record };
            (0, topology_model_1.fail)(409, 'This collection already has different content at that observation time.');
        }
        await c.query('INSERT INTO operations_topology_scans(user_sub,id,source_uri,collection_id,observed_at,payload_hash,record) VALUES($1,$2,$3,$4,$5,$6,$7)', [owner, scan.id, source.source, scan.collectionId, scan.observedAt, scan.payloadHash, JSON.stringify(scan)]);
        return { status: 201, retry: false, scan };
    });
}
async function readGraph(pool, owner, at = new Date().toISOString(), collectionId = null, removed = new Set()) {
    if (at instanceof Set || Array.isArray(at)) {
        removed = at;
        at = new Date().toISOString();
    }
    const drop = removed instanceof Set ? removed : new Set(Array.isArray(removed) ? removed : []);
    ownerRequired(owner);
    at = (0, topology_model_1.instant)(at);
    if (collectionId !== null && !(0, topology_model_1.clean)(collectionId))
        (0, topology_model_1.fail)(400, 'Invalid collection scope.');
    const values = [owner, at];
    let sql = "SELECT id, source_uri, collection_id, observed_at, record->>'complete' AS complete FROM operations_topology_scans WHERE user_sub=$1 AND observed_at<=$2";
    if (collectionId !== null) {
        values.push(collectionId);
        sql += ' AND collection_id=$3';
    }
    // A complete scan replaces its collection, so only each collection's scans from its latest complete one onward
    // shape the graph; periodic live discovery would otherwise outgrow the reconstruction budget within a day.
    const rawIndex = (await pool.query(sql + ' LIMIT 20001', values)).rows;
    if (rawIndex.length > 20000)
        (0, topology_model_1.fail)(503, 'Topology history exceeds its index budget. Select a narrower collection scope.');
    const index = drop.size ? rawIndex.filter(row => !drop.has(row.source_uri)) : rawIndex;
    const time = v => new Date(v).getTime(), key = row => row.source_uri + '\u0000' + row.collection_id, base = new Map();
    for (const row of index)
        if (row.complete === 'true' && (!base.has(key(row)) || time(row.observed_at) > base.get(key(row))))
            base.set(key(row), time(row.observed_at));
    const ids = index.filter(row => !base.has(key(row)) || time(row.observed_at) >= base.get(key(row))).map(row => row.id);
    if (ids.length > 200)
        (0, topology_model_1.fail)(503, 'Topology history exceeds the 200-scan reconstruction budget. Select a narrower collection scope.');
    const rawScans = ids.length ? (await pool.query('SELECT record FROM operations_topology_scans WHERE user_sub=$1 AND id IN (' + ids.map((_, i) => '$' + (i + 2)).join(',') + ')', [owner, ...ids])).rows.map(r => r.record) : [];
    const scans = drop.size ? rawScans.filter(s => !drop.has(s?.sourceId) && !drop.has(s?.source)) : rawScans;
    scans.sort((a, b) => a.observedAt.localeCompare(b.observedAt) || a.id.localeCompare(b.id));
    const graph = (0, topology_model_1.reconstruct)(scans, at);
    return { ...graph, revision: (0, intake_1.hash)(scans.map(s => [s.id, s.payloadHash])), scanIds: scans.map(s => s.id), limits: { scans: 200, assets: 2000, relationships: 5000 } };
}
function eventAsset(record, graph) {
    const resource = record.normalized?.data?.resource;
    const provider = { 'kubernetes-node': 'kubernetes', 'kubernetes-pod': 'kubernetes', container: 'kubernetes', workload: 'kubernetes', 'aws-resource': 'aws', 'azure-resource': 'azure', 'gcp-resource': 'gcp', host: 'import' }[resource?.kind];
    const kind = { 'kubernetes-node': 'node', 'kubernetes-pod': 'pod', container: 'container', workload: 'workload', host: 'host' }[resource?.kind];
    const matches = graph.assets.filter(a => a.provider === provider && a.scope === resource?.scope && a.nativeId === resource?.id && (!kind || a.kind === kind));
    return matches.length === 1 ? matches[0].id : 'unresolved-' + record.id.slice(0, 48);
}
async function correlateDeliveries(pool, owner, input) {
    ownerRequired(owner);
    if (!input || !Array.isArray(input.deliveryIds) || !input.deliveryIds.length || input.deliveryIds.length > 200 || input.deliveryIds.some(id => typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) || new Set(input.deliveryIds).size !== input.deliveryIds.length)
        (0, topology_model_1.fail)(400, 'Choose 1–200 distinct recorded delivery IDs.');
    const at = (0, topology_model_1.instant)(input.asOf);
    return transaction(pool, async (c) => {
        const graph = await readGraph(c, owner, at, input.collectionId || null);
        const placeholders = input.deliveryIds.map((_, i) => '$' + (i + 2)).join(',');
        const records = (await c.query('SELECT record FROM operations_deliveries WHERE user_sub=$1 AND id IN (' + placeholders + ')', [owner, ...input.deliveryIds])).rows.map(r => r.record);
        if (records.length !== input.deliveryIds.length)
            (0, topology_model_1.fail)(404, 'A selected delivery is unavailable in your scope.');
        if (records.some(r => r.decision !== 'validated' || r.normalized?.data.status !== 'firing'))
            (0, topology_model_1.fail)(400, 'Correlation candidates must be validated firing occurrences.');
        records.sort((a, b) => a.id.localeCompare(b.id));
        const events = records.map(r => ({ id: r.id, assetId: eventAsset(r, graph) }));
        const result = (0, topology_model_1.correlate)(graph, events, input.policy), createdAt = new Date().toISOString();
        const body = { ...result, graphRevision: graph.revision, scanIds: graph.scanIds, deliveryIds: input.deliveryIds.slice().sort(), events, automaticDispatch: false };
        const id = (0, intake_1.hash)(['correlation-v1', body]), old = (await c.query('SELECT record FROM operations_topology_decisions WHERE user_sub=$1 AND id=$2', [owner, id])).rows[0];
        if (old)
            return { ...old.record, retry: true };
        const record = { ...body, id, createdAt };
        await c.query('INSERT INTO operations_topology_decisions(user_sub,id,created_at,record) VALUES($1,$2,$3,$4)', [owner, id, createdAt, JSON.stringify(record)]);
        return record;
    });
}
