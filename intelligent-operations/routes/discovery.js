"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.liveScan = liveScan;
exports.discoveryConfig = discoveryConfig;
exports.saveDiscoveryConfig = saveDiscoveryConfig;
exports.runDiscovery = runDiscovery;
/** CHANGE LOG: 4 | maintainer@emeraldcoastsystemsgroup.com | When scheduled discovery's saved source revision is gone, name the single undiscarded source carrying the same source URI ("the source was saved again as <name>; choose it in Systems") without auto-switching; persist sourceUri when saving with source records, resolve prior URI from discarded store rows or saved scans, and allow turning discovery off while fields are cleared. */
/** CHANGE LOG: discovery deadline | maintainer@emeraldcoastsystemsgroup.com | Discovery stops at the tick's deadline between its three reads, because three slow reads could reach the kernel's 60 s and cost a budget reservation (fourth review, 2026-11-04). */
/** CHANGE LOG: 3 | maintainer@emeraldcoastsystemsgroup.com | Record each pod's container names in the live scan (identical to the panel builder). */
/** CHANGE LOG: 2 | maintainer@emeraldcoastsystemsgroup.com | A forced read: when the tick admits alerts that need evidence, discovery reads the cluster at once, so the evidence packet can name the alerting pod even when it appeared since the last interval (R17). */
/** CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | Scheduled live discovery (R15, kernel ADR-196): with the person's opt-in, the processing tick reads one cluster's nodes and one namespace's pods and deployments through the person's own Kubernetes connection (kernel `connector.read`, read path only) at most once per chosen interval, and saves them as a live scan of a recorded cluster exactly as the Systems panel's Read and Save do. The attempt is claimed before the read, so concurrent ticks read once; a refused or failed read is recorded for the person and waits for the next interval. Nothing is executed. */
// @ts-nocheck
const pipeline_1 = require("./pipeline");
const topology_store_1 = require("./topology-store");
const fail = (status, message) => { throw Object.assign(Error(message), { status }); };
const ACCOUNT = /^[A-Za-z0-9][A-Za-z0-9._@-]{0,127}$/, NAMESPACE = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/, SCOPE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
// The kernel answers a refused, invalid or ungranted read before anything reaches the cluster.
const REFUSED = /^(refused|invalid): |is not linked for this package/;
const ID = 'discovery', defaults = { enabled: false, account: 'primary', sourceId: null, scope: null, namespace: null, intervalMinutes: 15, revision: 0 };
const ownerRequired = owner => { if (typeof owner !== 'string' || !owner)
    fail(401, 'A verified caller is required.'); };
/** @description The browser panel's scan builder (experience/live-cluster.js `scan`), kept identical; tests/discovery.test.cjs compares the two. */
function liveScan(scope, namespace, nodes, pods, deployments, observedAt, truncated = false) {
    const asset = (kind, v, health, properties) => ({ provider: 'kubernetes', scope, kind, nativeId: v.uid, name: v.name, health, properties: Object.fromEntries(Object.entries(properties).filter(([, x]) => x !== null && x !== undefined)) });
    const health = ready => ready === 'True' ? 'healthy' : ready === 'False' ? 'degraded' : 'unknown', rows = [];
    for (const n of nodes)
        rows.push({ a: asset('node', n, n.pressure?.length || n.ready === 'False' ? 'degraded' : health(n.ready), { allocatableCpu: n.allocatable?.cpu, allocatableMemory: n.allocatable?.memory, allocatablePods: n.allocatable?.pods, capacityCpu: n.capacity?.cpu, capacityMemory: n.capacity?.memory, capacityPods: n.capacity?.pods, pressure: (n.pressure || []).join(',') || null, roles: (n.roles || []).join(',') || null, kubeletVersion: n.kubelet, osImage: n.os, containerRuntime: n.runtime, architecture: n.architecture, internalIp: n.internalIp, providerId: n.providerId, unschedulable: n.unschedulable === true }) });
    for (const d of deployments)
        rows.push({ a: asset('workload', d, d.available_condition === 'True' ? 'healthy' : d.available_condition === 'False' ? 'degraded' : 'unknown', { namespace, kubernetesKind: 'Deployment', replicas: d.replicas, readyReplicas: d.ready, availableReplicas: d.available }) });
    const byName = new Map(nodes.map(n => [n.name, n]));
    for (const p of pods) {
        const n = byName.get(p.node);
        rows.push({ a: asset('pod', p, health(p.ready), { namespace, phase: p.phase, readyStatus: p.ready, nodeName: p.node, restarts: p.restarts, ownerKind: p.owner, ownerName: p.ownerName, containers: Array.isArray(p.containers) ? p.containers.map(c => c && c.name).filter(n => typeof n === 'string').slice(0, 16).join(',') || null : null }), e: n ? { from: { provider: 'kubernetes', scope, kind: 'pod', nativeId: p.uid }, to: { provider: 'kubernetes', scope, kind: 'node', nativeId: n.uid }, type: 'RUNS_ON', evidence: 'live pod spec.nodeName resolved to a live node UID' } : null });
    }
    const out = { scanId: 'live-' + String(observedAt).replace(/[^0-9]/g, '').slice(0, 17) + '-' + namespace, collectionId: 'live:' + scope + '/' + namespace, observedAt, complete: true, failures: [], assets: [], relationships: [] };
    let size = JSON.stringify(out).length + 512, cut = false;
    for (const r of rows) {
        const add = JSON.stringify(r.a).length + (r.e ? JSON.stringify(r.e).length : 0) + 2;
        if (out.assets.length >= 256 || size + add > 60000) {
            cut = true;
            break;
        }
        out.assets.push(r.a);
        if (r.e)
            out.relationships.push(r.e);
        size += add;
    }
    if (cut)
        out.failures.push({ kind: 'scan-budget', reason: 'The live read had more objects than one 64 KiB scan holds; ' + out.assets.length + ' of ' + rows.length + ' were saved.' });
    if (truncated)
        out.failures.push({ kind: 'list-limit', reason: 'A live list returned its first 500 items only.' });
    out.complete = !out.failures.length;
    return out;
}
async function discoveryConfig(pool, owner) {
    ownerRequired(owner);
    return (await pool.query('SELECT record FROM operations_processing_config WHERE user_sub=$1 AND id=$2', [owner, ID])).rows[0]?.record || { ...defaults };
}
function findSavedSource(sources, id) {
    if (typeof id !== 'string' || !id || !Array.isArray(sources))
        return null;
    for (const entry of sources) {
        if (typeof entry === 'string' && entry === id)
            return { id };
        if (entry && typeof entry === 'object' && !entry.discardedAt && entry.id === id)
            return entry;
    }
    return null;
}
function validateDiscoveryInput(input, sources) {
    const allowed = ['enabled', 'account', 'sourceId', 'scope', 'namespace', 'intervalMinutes', 'expectedRevision'];
    if (!input || typeof input !== 'object' || Object.keys(input).some(k => !allowed.includes(k)) || typeof input.enabled !== 'boolean')
        fail(400, 'Choose an explicit enabled state.');
    if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0 || input.expectedRevision > 2147483646)
        fail(400, 'Invalid expectedRevision.');
    if (!Number.isInteger(input.intervalMinutes) || input.intervalMinutes < 5 || input.intervalMinutes > 1440)
        fail(400, 'Choose an interval from 5 to 1440 minutes.');
    const blank = v => v === null || v === undefined || v === '';
    const account = blank(input.account) ? null : input.account, namespace = blank(input.namespace) ? null : input.namespace, scope = blank(input.scope) ? null : input.scope, sourceId = blank(input.sourceId) ? null : input.sourceId;
    if ((input.enabled || account !== null) && (typeof account !== 'string' || !ACCOUNT.test(account)))
        fail(400, 'Choose one of your Kubernetes accounts.');
    if ((input.enabled || namespace !== null) && (typeof namespace !== 'string' || !NAMESPACE.test(namespace)))
        fail(400, 'Name one namespace (a DNS label).');
    if ((input.enabled || scope !== null) && (typeof scope !== 'string' || !SCOPE.test(scope)))
        fail(400, 'Choose a recorded cluster.');
    const matched = sourceId !== null ? findSavedSource(sources, sourceId) : null;
    if ((input.enabled || sourceId !== null) && !matched)
        fail(400, 'Choose one of your saved source revisions.');
    const sourceUri = typeof matched?.source === 'string' && matched.source ? matched.source : null;
    return { expectedRevision: input.expectedRevision, settings: { enabled: input.enabled, account: account || 'primary', sourceId, scope, namespace, intervalMinutes: input.intervalMinutes, ...(sourceUri ? { sourceUri } : {}) } };
}
/** @description Save the person's discovery choice: one account, recorded cluster, namespace and source, every 5 to 1440 minutes. */
async function saveDiscoveryConfig(pool, owner, input, sources) {
    ownerRequired(owner);
    const { expectedRevision, settings } = validateDiscoveryInput(input, sources);
    return (0, pipeline_1.processingTransaction)(pool, async (c) => {
        const held = (await c.query('SELECT record FROM operations_processing_config WHERE user_sub=$1 AND id=$2 FOR UPDATE', [owner, ID])).rows[0]?.record;
        if ((held?.revision || 0) !== expectedRevision)
            fail(409, 'Discovery settings changed; refresh before saving.');
        const record = { ...settings, revision: expectedRevision + 1, updatedAt: new Date().toISOString(), lastAttemptAt: null, lastResult: held?.lastResult || null };
        if (held)
            await c.query('UPDATE operations_processing_config SET revision=$3, record=$4 WHERE user_sub=$1 AND id=$2', [owner, ID, record.revision, JSON.stringify(record)]);
        else
            await c.query('INSERT INTO operations_processing_config(user_sub,id,revision,record) VALUES($1,$2,$3,$4)', [owner, ID, record.revision, JSON.stringify(record)]);
        return record;
    });
}
const due = (config, now) => !config.lastAttemptAt || Date.parse(config.lastAttemptAt) + config.intervalMinutes * 60000 <= now;
async function update(pool, owner, revision, patch, when) {
    return (0, pipeline_1.processingTransaction)(pool, async (c) => {
        const held = (await c.query('SELECT record FROM operations_processing_config WHERE user_sub=$1 AND id=$2 FOR UPDATE', [owner, ID])).rows[0]?.record;
        if (!held?.enabled || held.revision !== revision || (when && !when(held)))
            return null;
        const record = { ...held, ...patch };
        await c.query('UPDATE operations_processing_config SET record=$3 WHERE user_sub=$1 AND id=$2', [owner, ID, JSON.stringify(record)]);
        return record;
    });
}
async function previousSourceUri(ctx, owner, config) {
    if (typeof config?.sourceUri === 'string' && config.sourceUri)
        return config.sourceUri;
    if (typeof config?.sourceId !== 'string' || !config.sourceId)
        return null;
    if (typeof ctx?.store?.query === 'function') {
        try {
            const saved = await ctx.store.query('sources');
            const old = Array.isArray(saved) ? saved.find(s => s?.id === config.sourceId && typeof s.source === 'string' && s.source) : null;
            if (old)
                return old.source;
        }
        catch { }
    }
    if (typeof ctx?.pool?.query === 'function') {
        try {
            const rows = (await ctx.pool.query("SELECT source_uri FROM operations_topology_scans WHERE user_sub=$1 AND record->>'sourceId'=$2 ORDER BY observed_at DESC LIMIT 1", [owner, config.sourceId])).rows;
            if (typeof rows?.[0]?.source_uri === 'string' && rows[0].source_uri)
                return rows[0].source_uri;
        }
        catch { }
    }
    return null;
}
async function missingSourceError(ctx, owner, config, sources) {
    const fallback = 'The chosen source revision is no longer saved; choose another in Systems.';
    const uri = await previousSourceUri(ctx, owner, config);
    if (!uri)
        return fallback;
    const matches = (Array.isArray(sources) ? sources : []).filter(s => s && !s.discardedAt && s.source === uri && typeof s.name === 'string' && s.name);
    if (matches.length !== 1)
        return fallback;
    return 'The chosen source revision is no longer saved; the source was saved again as ' + matches[0].name + '; choose it in Systems.';
}
/** @description On the tick: when due (or forced, when new alerts need evidence about the cluster now), claim the attempt, read through `connector.read`, save the live scan and record the outcome. */
async function runDiscovery(ctx, owner, sources, clock = Date.now, force = false, until = Infinity) {
    const config = await discoveryConfig(ctx.pool, owner), now = clock();
    if (!config.enabled)
        return { enabled: false };
    if (typeof ctx.intent !== 'function')
        return { enabled: true, available: false, reason: 'The kernel connector read port is unavailable; read the cluster from Systems.' };
    if (!force && !due(config, now))
        return { enabled: true, due: false, nextAt: new Date(Date.parse(config.lastAttemptAt) + config.intervalMinutes * 60000).toISOString() };
    const attemptAt = new Date(now).toISOString();
    if (!await update(ctx.pool, owner, config.revision, { lastAttemptAt: attemptAt }, held => force || due(held, now)))
        return { enabled: true, due: false, reason: 'Another tick is reading this cluster.' };
    let result;
    const source = sources.find(s => s && !s.discardedAt && s.id === config.sourceId);
    if (!source)
        result = { state: 'failed', error: await missingSourceError(ctx, owner, config, sources) };
    else
        try {
            // The kernel allows each read 20 s and ends the whole call at 60 s: past the tick's deadline the next read waits for the next attempt.
            const read = (operation, input) => { if (Date.now() >= until)
                throw Error('The tick ran out of time before this read; the next attempt reads again.'); return ctx.intent('connector.read', { connector: 'kubernetes', operation, account: config.account, input }); };
            const nodes = await read('kubernetes-list-nodes', {}), pods = await read('kubernetes-list-pods', { namespace: config.namespace }), deployments = await read('kubernetes-list-deployments', { namespace: config.namespace });
            const scan = liveScan(config.scope, config.namespace, nodes.items || [], pods.items || [], deployments.items || [], nodes.observedAt, [nodes, pods, deployments].some(r => r.truncated));
            const saved = await (0, topology_store_1.saveScan)(ctx.pool, owner, source, scan);
            result = { state: 'saved', observedAt: nodes.observedAt, assets: scan.assets.length, complete: scan.complete, failures: scan.failures.map(f => f.reason), retry: saved.retry === true };
        }
        catch (error) {
            const message = String(error?.message || error).slice(0, 240);
            result = { state: REFUSED.test(message) ? 'refused' : 'failed', error: message };
        }
    await update(ctx.pool, owner, config.revision, { lastResult: { ...result, attemptAt } });
    return { enabled: true, due: true, ...result };
}
