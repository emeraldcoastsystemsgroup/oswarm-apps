"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sourceDefinition = sourceDefinition;
exports.inventorySnapshot = inventorySnapshot;
exports.createOperationsExperienceRoutes = createOperationsExperienceRoutes;
/** CHANGE LOG: 54 | maintainer@emeraldcoastsystemsgroup.com | Pass saved source objects to saveDiscoveryConfig so scheduled discovery retains the source URI for missing-source hints without auto-switching. */
/** CHANGE LOG: 53 | maintainer@emeraldcoastsystemsgroup.com | 1.9.5 (Option 1 — Ticket + Per-User Workspace + Workflow): POST /specialist-analyses (records.write) opens and starts an ops-specialist ticket carrying untrimmed evidence/packet.json up to 64 KiB, and GET /specialist-analyses/:ticketId (app.open) returns the server-verified accepted answer.md from ticketService.getAcceptedWork. */
/** CHANGE LOG: 52 | maintainer@emeraldcoastsystemsgroup.com | ADR-216 S2 (1.7.0): POST /ingest/otlp/:sourceId, where an enrolled OpenTelemetry Collector reports (otlp.ts ingestOtlp, on the existing records.write grant beside the Alertmanager ingest), answering the collector the empty ExportMetricsServiceResponse {}; its JSON is read up to the producer door's 256 KiB, where every other route keeps 70 kb. POST /ingest/mapping with stopWatching and disconnect is the card's Disconnect, after the page revoked the producer tokens. */
/** CHANGE LOG: 51 | maintainer@emeraldcoastsystemsgroup.com | ADR-216 S1 (1.6.0): POST /installations/enroll, the prepare route the kernel runs as the person approving a monitored installation's code (enroll.ts prepareInstallation, on the existing records.write grant), with the detection engine held to the tick's deadline. The Alertmanager ingest is given the removed sources too, so a removed source answers 410 {gone} instead of 404; read takes withRemoved for that one caller. GET /telemetry carries the enrolments (what each server said of itself) for Systems, and the monitor-enroll.js asset is served. */
/** CHANGE LOG: 50 | maintainer@emeraldcoastsystemsgroup.com | POST /sources/remove removes one of the caller's own saved sources and keeps its history (sources.ts removeSource, P5-55b), bound to the existing records.write grant; /attention and /summary/systems pass the removed source ids so a removed installation is no longer named; each installation /telemetry returns says whether its source can be removed (a desk's own source cannot), so Systems offers Remove this source only where it works. */
/** CHANGE LOG: 49 | maintainer@emeraldcoastsystemsgroup.com | The four desks (spec lanes/monitoring-four-desks-spec-2026-11-08.md): GET /desks (the static desk catalog), GET /desks/<desk> (one desk's firing now, sources, rules, runbooks and settings; also each desk's Jarvis tool), POST /desks/<desk>/policy (its rule toggles), and the desks.js asset. Each desk route is its own path so authorization.yaml binds it to that desk's permission alone. */
/** CHANGE LOG: 48 | maintainer@emeraldcoastsystemsgroup.com | Wire isolated recorded-window replay (RP-OPS-01), uploaded CloudEvents/OTLP batch replay (RP-OPS-02), and sandbox run clean-up into POST /replays while filtering discarded sandbox runs from reads. */
/** CHANGE LOG: 47 | maintainer@emeraldcoastsystemsgroup.com | A sample replay is all or nothing: POST /replays also takes {preflight} (publish the scenario rules before anything is saved) and {discard} (remove what a failed run saved), and every read drops a discarded replay source (UX audit 2026-11-06). */
/** CHANGE LOG: 46 | maintainer@emeraldcoastsystemsgroup.com | Serve experience/computers.js, the Your computers card on Connections (kernel ADR-206). */
/** CHANGE LOG: 45 | maintainer@emeraldcoastsystemsgroup.com | The processing tick moved to processing-tick.ts, with the alarm steps first and what it tells the phone taken from the decisions on record (a third review, 2026-11-04). Its engine calls are held to 25 s so the tick answers inside the kernel's 60 s. */
/** CHANGE LOG: 44 | maintainer@emeraldcoastsystemsgroup.com | What an independent review proved about the message on the phone and the tick (2026-11-03). Warnings stayed on the phone at any hour though the rules say a warning is only recorded: only critical alerts are told now, as they fire, fire again or clear, by name. A tick where the only news is an investigation starting sends nothing. A delivery with an admission that failed answers 503 so Alertmanager sends it again instead of waiting four hours. A watch failure counts in the tick's failures. GET /telemetry says when the silence watch last ran. */
/** CHANGE LOG: 43 | maintainer@emeraldcoastsystemsgroup.com | Monitored installations: GET /telemetry carries them, POST /ingest/mapping can stop watching a retired one (both existing bindings, so no catalog change and no suspended assignments), the processing tick runs the silence watch first so InstallationSilent is evaluated in that same tick, and the attention message names the alert and the installation instead of a count. */
/** CHANGE LOG: 42 | maintainer@emeraldcoastsystemsgroup.com | POST /investigations with again:true investigates the same sealed evidence again after its ticket failed or was cancelled (same route, same records.write binding). */
/** CHANGE LOG: 40 | maintainer@emeraldcoastsystemsgroup.com | A refusal that carries installHint (the detection engine down or stale) is answered with it beside the error, so the surface gets the exact install command from the route and never from hardcoded text (engine-container pattern, BUILDING-EXTENSIONS.md section 7). */
/** CHANGE LOG: 39 | maintainer@emeraldcoastsystemsgroup.com | Serve the cloud clusters script (ADR0054). */
// CHANGE LOG: 11 | maintainer@emeraldcoastsystemsgroup.com | Serve the selected-pod console under current application admission.
/** CHANGE LOG: 38 | maintainer@emeraldcoastsystemsgroup.com | Serve the Ops console script and the glass skin stylesheet. */
/** CHANGE LOG: 37 | maintainer@emeraldcoastsystemsgroup.com | Reconcile external ticket state through a pinned native server read and serve checked package assets from a relative root in hidden checkouts. */
/** CHANGE LOG: 36 | maintainer@emeraldcoastsystemsgroup.com | Owner runbook routes and the runbooks asset. */
/** CHANGE LOG: 35 | maintainer@emeraldcoastsystemsgroup.com | When the tick admits alerts, read the chosen cluster at once (forced discovery) before capturing their evidence. */
/** CHANGE LOG: 34 | maintainer@emeraldcoastsystemsgroup.com | Unattended producer adapter routes: map a source for Alertmanager and admit Alertmanager webhook deliveries through intake (ADR0050). */
/** CHANGE LOG: 33 | maintainer@emeraldcoastsystemsgroup.com | Read-only Jarvis summaries of systems health, response plans and anomaly baselines. */
/** CHANGE LOG: 32 | maintainer@emeraldcoastsystemsgroup.com | Scheduled live discovery: read and save the discovery choice, and run it first on the processing tick. */
/** CHANGE LOG: 31 | maintainer@emeraldcoastsystemsgroup.com | Git explorer asset and repository-link routes. */
/** CHANGE LOG: 30 | maintainer@emeraldcoastsystemsgroup.com | Read-only attention summary for Jarvis and the Overview. */
/** CHANGE LOG: 29 | maintainer@emeraldcoastsystemsgroup.com | Provisioning routes and asset. */
/** CHANGE LOG: 28 | maintainer@emeraldcoastsystemsgroup.com | Swarm hand-off routes and asset (kernel ADR-194). */
/** CHANGE LOG: 27 | maintainer@emeraldcoastsystemsgroup.com | Serve the live cluster panel asset. */
/** CHANGE LOG: 26 | maintainer@emeraldcoastsystemsgroup.com | Start investigations automatically on the tick when the worker opted in (kernel ticket start port). */
/** CHANGE LOG: 25 | maintainer@emeraldcoastsystemsgroup.com | Expose Git promotion reservations and reports for response plans (ADR0040). */
/** CHANGE LOG: 24 | maintainer@emeraldcoastsystemsgroup.com | Expose the command helper's own-scope records and asset. */
/** CHANGE LOG: 23 | maintainer@emeraldcoastsystemsgroup.com | Correlate the admitted cohort automatically after each tick when the worker opted in (ADR0038). */
/** CHANGE LOG: 22 | maintainer@emeraldcoastsystemsgroup.com | After each scheduled tick, request a kernel notification for the signed-in person when symptoms were admitted, candidates fired or processing failed; the answer is labeled a request because the rail may skip by preference. */
/** CHANGE LOG: 21 | maintainer@emeraldcoastsystemsgroup.com | Expose the anomaly service (configuration, readiness, manual run) and run detection on the scheduled processing tick before draining, so candidates flow through percolation and reduction like source alerts. */
/** CHANGE LOG: 20 | maintainer@emeraldcoastsystemsgroup.com | Expose the response stage: plan generated files from accepted work, exact-artifact approvals, one-shot dispatch reservations, operator-reported action/verification receipts, server-read ticket updates and authenticated artifact/receipt downloads. */
/** CHANGE LOG: 19 | maintainer@emeraldcoastsystemsgroup.com | Serve the historical RCA reference reader through existing own-scope asset admission. */
/** CHANGE LOG: 18 | maintainer@emeraldcoastsystemsgroup.com | Serve the exact-identity resource explorer through the existing authenticated asset boundary. */
/** CHANGE LOG: 17 | maintainer@emeraldcoastsystemsgroup.com | Expose own immutable ticket links, exact canonical phase reservations and clearly labeled operator reports on shared connector handoffs. */
/** CHANGE LOG: 16 | maintainer@emeraldcoastsystemsgroup.com | Expose preprocessed canonical investigation preparation and current owned workflow links. */
/** CHANGE LOG: 15 | maintainer@emeraldcoastsystemsgroup.com | Serve the 3D graph module through the existing authenticated asset boundary. */
/** CHANGE LOG: 4 | maintainer@emeraldcoastsystemsgroup.com | Admit source-bound candidate trials through existing records-write authority. */
/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Host the Operations experience through native application authorization and person-scoped durable records.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Bind retained telemetry, standard JSON stream routes and replay assets to existing caller authority.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Batch bounded alert admission with explicit per-delivery outcomes and preserved source authority.
 */
// @ts-nocheck
const node_fs_1 = __importDefault(require("node:fs"));
const ticket_sync_1 = require("./ticket-sync");
const anomaly_engine_1 = require("./anomaly-engine");
const discovery_1 = require("./discovery");
const ingest_1 = require("./ingest");
const processing_tick_1 = require("./processing-tick");
const installations_1 = require("./installations");
const runbooks_1 = require("./runbooks");
const delegations_1 = require("./delegations");
const provisioning_1 = require("./provisioning");
const attention_1 = require("./attention");
const repo_links_1 = require("./repo-links");
const commands_1 = require("./commands");
const promotion_1 = require("./promotion");
const execution_1 = require("./execution");
const investigations_1 = require("./investigations");
const specialist_analyses_1 = require("./specialist-analyses");
const external_evidence_1 = require("./external-evidence");
const incident_trace_1 = require("./incident-trace");
const desks_1 = require("./desks");
const sources_1 = require("./sources");
const enroll_1 = require("./enroll");
const otlp_1 = require("./otlp");
const node_path_1 = __importDefault(require("node:path"));
const node_crypto_1 = require("node:crypto");
const express_1 = require("express");
const intake_1 = require("./intake");
const topology_store_1 = require("./topology-store");
const processing_worker_1 = require("./processing-worker");
const detection_engine_1 = require("./detection-engine");
const pipeline_1 = require("./pipeline");
const telemetry_store_1 = require("./telemetry-store");
const replay_store_1 = require("./replay-store");
const replay_sandbox_1 = require("./replay-sandbox");
const Contract = require('../ui/source-contract.js');
const Mapping = require('../ui/adapter-mapping.js');
const digest = value => (0, node_crypto_1.createHash)('sha256').update(JSON.stringify(value)).digest('hex');
const clean = (s, n = 256) => typeof s === 'string' && s.length > 0 && s.length <= n && s.trim() === s && !/[\x00-\x1f\x7f]/.test(s);
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const bounded = value => { if (Buffer.byteLength(JSON.stringify(value)) > 65536)
    fail('Record exceeds 64 KiB.', 413); };
/** Immutable source definitions are selected by content revision; authority always comes from the current request. */
function sourceDefinition(input) {
    if (!input || !clean(input.name, 80) || !clean(input.environment, 80))
        fail('Name and environment are required.');
    const example = Contract.example();
    example.source = input.source;
    if (!Contract.validate(JSON.stringify(example), input.source).ok)
        fail('Use an absolute source URI without credentials.');
    const mapping = input.mapping || Mapping.DEFAULTS;
    if (JSON.stringify(Object.keys(mapping).sort()) !== JSON.stringify(Object.keys(Mapping.DEFAULTS).sort()))
        fail('Map exactly the seven supported fields.');
    const check = Mapping.normalize(JSON.stringify(example), mapping, input.source);
    if (check.errors?.some(error => error.path.startsWith('mapping') && !error.message.startsWith('The mapped field is missing')))
        fail('Invalid adapter mapping.');
    const body = { name: input.name, source: input.source, environment: input.environment, mapping };
    bounded(body);
    return { ...body, id: digest(body), version: 1 };
}
/** Validate a scoped Kubernetes snapshot; retain only named inventory facts, never Secrets or kubeconfig. */
function inventorySnapshot(input) {
    if (!input || !clean(input.environment, 80) || !clean(input.clusterUid) || !Contract.validate(JSON.stringify({ ...Contract.example(), time: input.observedAt })).ok
        || Date.parse(input.observedAt) > Date.now() + 300000 || !Array.isArray(input.pods) || input.pods.length > 200)
        fail('Invalid bounded Kubernetes observation.');
    const seen = new Set();
    const pods = input.pods.map(pod => {
        if (!pod || ![pod.uid, pod.name, pod.namespace].every(v => clean(v)) || (pod.node !== null && !clean(pod.node)) || seen.has(pod.uid))
            fail('Every pod needs a unique UID, namespace, name and node or null.');
        seen.add(pod.uid);
        if (![true, false, null].includes(pod.ready))
            fail('Readiness must be measured or unknown.');
        if (!Array.isArray(pod.containers) || pod.containers.length > 32)
            fail('Bounded container observations required.');
        const containers = pod.containers.map(c => {
            if (!clean(c.name) || !clean(c.image, 512) || ![true, false, null].includes(c.ready) || !Number.isSafeInteger(c.restarts) || c.restarts < 0)
                fail('Invalid container observation.');
            return { name: c.name, image: c.image, ready: c.ready, restarts: c.restarts };
        });
        return { uid: pod.uid, name: pod.name, namespace: pod.namespace, node: pod.node, ready: pod.ready, terminating: pod.terminating === true, containers };
    });
    const body = { environment: input.environment, clusterUid: input.clusterUid, observedAt: input.observedAt, complete: input.complete === true, pods, origin: 'authenticated-capture' };
    bounded(body);
    return { ...body, id: digest(body) };
}
/** Routes run inside the native package sandbox; no process, network, credential or alternate identity runtime. */
function createOperationsExperienceRoutes(ctx) {
    if (!ctx.authorization || !ctx.store || !ctx.pool || !ctx.appPackageDir)
        throw Error('Native Operations context required');
    ctx.authorization.registerResource('application', { authorize: async ({ actor, grant, fields }) => actor.isActive && Boolean(actor.sub?.trim()) && Boolean(actor.issuer?.trim()) && grant.scope === 'own' && fields.length === 0 });
    const router = (0, express_1.Router)();
    // The OpenTelemetry route takes what the producer door passes on (256 KiB); every other route keeps 70 kb.
    router.use((0, express_1.json)({ limit: otlp_1.OTLP_MAX_BYTES, type: req => String(req.url || '').startsWith(otlp_1.OTLP_PREFIX) && /json/i.test(String(req.headers['content-type'] || '')) }));
    router.use((0, express_1.json)({ limit: '70kb' }));
    router.use((_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
    const root = node_fs_1.default.realpathSync(ctx.appPackageDir);
    const asset = (relative) => (_req, res) => {
        const file = node_fs_1.default.realpathSync(node_path_1.default.join(root, relative));
        if (!file.startsWith(root + node_path_1.default.sep))
            return res.status(404).end();
        // Send the checked relative file. Express rejects absolute paths containing a hidden
        // checkout parent (such as .codex) as a dotfile even when the asset itself is public.
        res.sendFile(node_path_1.default.relative(root, file), { root });
    };
    router.get('/app', asset('experience/index.html'));
    router.get('/evaluation', asset('deploy/evidence/recorded-bgl.json'));
    for (const file of ['desks.js', 'computers.js', 'cloud-inventory.js', 'console.js', 'skin.css', 'runbooks.js', 'git-explorer.js', 'provisioning.js', 'swarms.js', 'live-cluster.js', 'git-promotion.js', 'command-helper.js', 'anomaly-controls.js', 'response.js', 'operator-workspace.js', 'incident-trace.js', 'external-evidence.js', 'pod-console.js', 'rca-library.js', 'resource-tree.js', 'ticket-sync.js', 'experience.js', 'experience.css', 'explorer.js', 'graph-space.js', 'lifecycle.js', 'processing-controls.js', 'telemetry-controls.js', 'policy-workbench.js', 'monitor-enroll.js'])
        router.get('/assets/' + file, asset('experience/' + file));
    router.get('/assets/operations.css', asset('ui/operations.css'));
    router.get('/assets/replay-scenarios.js', asset('ui/replay-scenarios.js'));
    router.get('/assets/response-artifacts.js', asset('ui/response-artifacts.js'));
    router.get('/assets/anomaly-detector.js', asset('ui/anomaly-detector.js'));
    // A 410 says gone in its own word (ADR-216: a removed source's delivery), so a producer reads why it must stop.
    const handle = fn => async (req, res) => { try {
        await fn(req, res);
    }
    catch (error) {
        res.status(error.status || 503).json(error.status === 410 ? { gone: error.message } : { error: error.status ? error.message : 'Operations storage is unavailable. Retry after reconnecting.', ...(error.installHint ? { installHint: error.installHint } : {}) });
    } };
    // A discarded sample-replay source, removed source or sandbox replay run is gone from every read; withRemoved keeps them for the one route that must tell a removed source from an unknown one.
    const read = async (name, withRemoved = false) => { const rows = await ctx.store.query(name); if (!Array.isArray(rows))
        throw Error('Malformed store response'); return ['sources', 'replays'].includes(name) && !withRemoved ? rows.filter(r => !r?.discardedAt) : rows; };
    router.get('/records', handle(async (req, res) => {
        const [sources, events, inventory] = await Promise.all(['sources', 'events', 'inventory'].map(read));
        const intake = await (0, intake_1.intakeRecords)(ctx.pool, req.oidc?.user?.sub);
        res.json({ sources, attempts: intake.attempts, processing: intake.processing, events: [...intake.events, ...events.map(e => ({ ...e, ingestion: 'historical-manual-import' }))].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)).slice(0, 200), inventory: inventory.sort((a, b) => b.observedAt.localeCompare(a.observedAt)).slice(0, 30), limits: { events: 200, attempts: 200, processing: 200, snapshots: 30 }, capabilities: { transactionalManualIntake: true, automaticIntake: false, noiseAlgorithm: true, manualEvaluation: true, backgroundEvaluationAvailable: true, telemetryWindows: true, anomalyDetection: true, cloudDiscovery: false, ticketSync: false, manualTicketHandoff: true, automaticTicketSync: false } });
    }));
    router.post('/sources', handle(async (req, res) => { const record = sourceDefinition(req.body); await ctx.store.put('sources', record.id, record); res.status(201).json(record); }));
    // Removing marks the record discarded, so every read above and below drops it; nothing it recorded is deleted.
    router.post('/sources/remove', handle(async (req, res) => res.json(await (0, sources_1.removeSource)(ctx, req.oidc?.user?.sub, req.body))));
    router.post('/events', handle(async (req, res) => {
        bounded(req.body);
        const source = (await read('sources')).find(s => s.id === req.body.sourceId);
        if (!source)
            fail('Choose one of your saved source revisions.', 404);
        const admitted = await (0, intake_1.admit)(ctx.pool, req.oidc?.user?.sub, source, req.body.event);
        res.status(admitted.status).json({ ...admitted.record, retry: admitted.retry, attempt: admitted.attempt, ...(admitted.status === 409 ? { error: admitted.attempt.reasons[0] } : {}) });
    }));
    router.post('/events/batch', handle(async (req, res) => {
        bounded(req.body);
        const entries = req.body?.events;
        if (!Array.isArray(entries) || !entries.length || entries.length > 20 || entries.some(e => !e || !e.event || typeof e.event !== 'object' || Array.isArray(e.event)))
            fail('Submit 1–20 source-bound alert objects.');
        const saved = new Map((await read('sources')).map(s => [s.id, s]));
        if (entries.some(e => !saved.has(e.sourceId)))
            fail('A source revision is unavailable in your account.', 404);
        const results = [];
        for (const entry of entries) {
            try {
                const result = await (0, intake_1.admit)(ctx.pool, req.oidc?.user?.sub, saved.get(entry.sourceId), entry.event);
                results.push({ ...result.record, status: result.status, retry: result.retry, ...(result.status === 409 ? { error: 'Event ID conflicts with its original content.' } : {}) });
            }
            catch (error) {
                results.push({ status: error.status || 503, error: error.status ? error.message : 'Delivery outcome is unconfirmed. Retry this exact event to reconcile.' });
            }
        }
        res.status(results.some(r => r.status >= 400) ? 207 : 200).json({ results, atomicity: 'per-delivery' });
    }));
    router.post('/inventory', handle(async (req, res) => { const record = inventorySnapshot(req.body); await ctx.store.put('inventory', record.id, record); res.status(201).json(record); }));
    router.get('/topology', handle(async (req, res) => res.json(await (0, topology_store_1.readGraph)(ctx.pool, req.oidc?.user?.sub, req.query.at || undefined, req.query.collectionId || null))));
    router.post('/topology/scans', handle(async (req, res) => {
        const source = (await read('sources')).find(s => s.id === req.body?.sourceId);
        if (!source)
            fail('Choose one of your saved source revisions.', 404);
        const result = await (0, topology_store_1.saveScan)(ctx.pool, req.oidc?.user?.sub, source, req.body.scan);
        res.status(result.status).json(result);
    }));
    router.get('/runbooks', handle(async (req, res) => res.json(await (0, runbooks_1.runbooks)(ctx.pool, req.oidc?.user?.sub))));
    router.post('/runbooks', handle(async (req, res) => res.json(await (0, runbooks_1.saveRunbook)(ctx.pool, req.oidc?.user?.sub, req.body))));
    router.post('/runbooks/remove', handle(async (req, res) => res.json(await (0, runbooks_1.removeRunbook)(ctx.pool, req.oidc?.user?.sub, req.body))));
    router.get('/ingest/mapping/:sourceId', handle(async (req, res) => res.json(await (0, ingest_1.ingestMapping)(ctx.pool, req.oidc?.user?.sub, req.params.sourceId) || { mapped: false })));
    // Stopping the watch on a retired installation rides this route's existing write binding: a new route would change the catalog and suspend every assignment.
    router.post('/ingest/mapping', handle(async (req, res) => res.json(req.body?.stopWatching === true ? await (0, ingest_1.stopWatching)(ctx.pool, req.oidc?.user?.sub, await read('sources'), req.body?.sourceId, Date.now, { disconnect: req.body?.disconnect === true }) : await (0, ingest_1.saveIngestMapping)(ctx.pool, req.oidc?.user?.sub, req.body, await read('sources')))));
    router.post('/ingest/alertmanager/:sourceId', handle(async (req, res) => { const delivered = await (0, ingest_1.ingestAlertmanager)(ctx.pool, req.oidc?.user?.sub, await read('sources', true), req.params.sourceId, req.body); res.status(delivered.results.some(r => r.status >= 500) ? 503 : 202).json(delivered); }));
    // OTLP/HTTP answers an accepted export with an empty ExportMetricsServiceResponse; what was read stays in the logs, never in the collector's.
    router.post('/ingest/otlp/:sourceId', handle(async (req, res) => { await (0, otlp_1.ingestOtlp)(ctx.pool, req.oidc?.user?.sub, await read('sources', true), req.params.sourceId, req.body, { path: req.headers['x-oshal-producer-path'] }); res.status(200).json({}); }));
    router.get('/topology/discovery', handle(async (req, res) => res.json(await (0, discovery_1.discoveryConfig)(ctx.pool, req.oidc?.user?.sub))));
    router.post('/topology/discovery', handle(async (req, res) => res.json(await (0, discovery_1.saveDiscoveryConfig)(ctx.pool, req.oidc?.user?.sub, req.body, await read('sources')))));
    router.post('/topology/correlate', handle(async (req, res) => res.json(await (0, topology_store_1.correlateDeliveries)(ctx.pool, req.oidc?.user?.sub, req.body))));
    const engine = (0, detection_engine_1.detectionEngine)(ctx);
    const tickEngine = (0, detection_engine_1.detectionEngine)(ctx, processing_tick_1.ENGINE_MS);
    // ADR-216: the kernel runs this as the person approving a server's code and mints a token for the route it answers. The engine is held to the tick's deadline: the kernel ends a package call at 60 s.
    router.post('/installations/enroll', handle(async (req, res) => res.json(await (0, enroll_1.prepareInstallation)(ctx, req.oidc?.user?.sub, req.body, { engine: tickEngine, define: sourceDefinition }))));
    router.get('/replays', handle(async (req, res) => res.json({ runs: (await read('replays')).sort((a, b) => b.completedAt.localeCompare(a.completedAt)).slice(0, 10), limit: 10 })));
    // Sample replay preflight, isolated window/batch replays (RP-OPS-01..02) and clean-up ride the existing replay write.
    router.post('/replays', handle(async (req, res) => res.json(req.body?.preflight ? await (0, replay_store_1.preflightReplay)(engine, req.oidc?.user?.sub, req.body.preflight) : req.body?.windowReplay ? await (0, replay_sandbox_1.windowReplay)(ctx, engine, req.oidc?.user?.sub, req.body.windowReplay) : req.body?.batchReplay ? await (0, replay_sandbox_1.batchReplay)(ctx, engine, req.oidc?.user?.sub, req.body.batchReplay) : req.body?.discardRun ? await (0, replay_sandbox_1.discardReplayRun)(ctx, req.oidc?.user?.sub, req.body.discardRun) : req.body?.discard ? await (0, replay_store_1.discardReplay)(ctx, req.oidc?.user?.sub, req.body.discard) : await (0, replay_store_1.completeReplay)(ctx, req.oidc?.user?.sub, req.body))));
    // Monitored installations read here beside the banks they feed: this GET already has a binding, and a new route would change the catalog.
    router.get('/telemetry', handle(async (req, res) => { const [streams, sources] = await Promise.all([(0, telemetry_store_1.streamRecords)(ctx.pool, req.oidc?.user?.sub), read('sources')]); let installations = null, watch = null; try {
        installations = (await (0, installations_1.installationRecords)(ctx.pool, req.oidc?.user?.sub, sources, Number(req.query?.days) || 1)).map(row => ({ ...row, removable: !(0, desks_1.deskOf)(sources, row.sourceId) }));
        watch = await (0, installations_1.watchStatus)(ctx.pool, req.oidc?.user?.sub);
    }
    catch { } let enrollments = null; try {
        enrollments = await (0, enroll_1.enrollmentRecords)(ctx.store, sources);
    }
    catch { } res.json({ ...streams, installations, watch, enrollments }); }));
    router.post('/telemetry/configure', handle(async (req, res) => {
        const source = (await read('sources')).find(s => s.id === req.body?.sourceId);
        if (!source)
            fail('Choose one of your saved source revisions.', 404);
        res.json(await (0, telemetry_store_1.configureStream)(ctx.pool, req.oidc?.user?.sub, source, req.body.config, req.body.expectedRevision));
    }));
    for (const [suffix, format] of [['v1/logs', 'otlp-logs'], ['v1/metrics', 'otlp-metrics'], ['cloudwatch', 'cloudwatch']])
        router.post('/streams/:sourceId/' + suffix, handle(async (req, res) => {
            const source = (await read('sources')).find(s => s.id === req.params.sourceId);
            if (!source)
                fail('This source revision is unavailable to your account.', 404);
            const result = await (0, telemetry_store_1.ingestTelemetry)(ctx.pool, req.oidc?.user?.sub, source, format, req.body);
            // Valid OTLP/HTTP success is an empty Export response; detailed admission is available for CloudWatch/replay.
            res.status(200).json(format === 'cloudwatch' ? result : {});
        }));
    router.post('/telemetry/window', handle(async (req, res) => {
        const source = (await read('sources')).find(s => s.id === req.body?.sourceId);
        if (!source)
            fail('Choose one of your saved source revisions.', 404);
        res.json(await (0, telemetry_store_1.telemetryWindow)(ctx.pool, req.oidc?.user?.sub, source.id, req.body.resource, req.body.at));
    }));
    router.post('/telemetry/pin', handle(async (req, res) => res.json(await (0, telemetry_store_1.pinTelemetryEvidence)(ctx.pool, req.oidc?.user?.sub, req.body?.workId))));
    router.get('/external-evidence/config', handle(async (req, res) => res.json(await (0, external_evidence_1.externalConfig)(ctx.pool, req.oidc?.user?.sub))));
    router.post('/external-evidence/config', handle(async (req, res) => res.json(await (0, external_evidence_1.saveExternalConfig)(ctx.pool, req.oidc?.user?.sub, req.body, (await read('sources')).map(s => s.id)))));
    router.get('/external-evidence', handle(async (req, res) => res.json(await (0, external_evidence_1.externalRecords)(ctx.pool, req.oidc?.user?.sub))));
    router.get('/incidents/:ticketId/trace', handle(async (req, res) => res.json(await (0, incident_trace_1.incidentTrace)(ctx, req.oidc?.user?.sub, req.params.ticketId))));
    router.get('/pipeline/processing', handle(async (req, res) => res.json(await (0, processing_worker_1.processingRecords)(ctx.pool, req.oidc?.user?.sub))));
    router.post('/pipeline/processing-config', handle(async (req, res) => res.json(await (0, processing_worker_1.saveProcessingConfig)(ctx.pool, req.oidc?.user?.sub, req.body, (await read('sources')).map(s => s.id)))));
    router.post('/pipeline/process', handle(async (req, res) => { const tick = await (0, processing_tick_1.processingTick)(ctx, tickEngine, req.oidc?.user?.sub, read); res.status(tick.failed ? 503 : 200).json(tick.body); }));
    router.get('/commands', handle(async (req, res) => res.json(await (0, commands_1.commandRecords)(ctx.pool, req.oidc?.user?.sub))));
    router.post('/commands/runs', handle(async (req, res) => res.status(201).json(await (0, commands_1.recordCommand)(ctx.pool, req.oidc?.user?.sub, req.body))));
    router.get('/anomaly', handle(async (req, res) => res.json(await (0, anomaly_engine_1.anomalyRecords)(ctx.pool, req.oidc?.user?.sub))));
    router.post('/anomaly/config', handle(async (req, res) => res.json(await (0, anomaly_engine_1.saveDetectorConfig)(ctx.pool, req.oidc?.user?.sub, req.body, await read('sources')))));
    router.post('/anomaly/run', handle(async (req, res) => res.json(await (0, anomaly_engine_1.runDetection)(ctx.pool, req.oidc?.user?.sub, await read('sources')))));
    router.post('/pipeline/retry', handle(async (req, res) => res.json(await (0, processing_worker_1.retryProcessing)(ctx.pool, req.oidc?.user?.sub, req.body?.deliveryId))));
    router.get('/ticket-sync', handle(async (req, res) => res.json(await (0, ticket_sync_1.syncRecords)(ctx, req.oidc?.user?.sub))));
    router.post('/ticket-sync/links', handle(async (req, res) => res.json(await (0, ticket_sync_1.saveSyncLink)(ctx, req.oidc?.user?.sub, req.body))));
    router.post('/ticket-sync/reserve', handle(async (req, res) => res.json(await (0, ticket_sync_1.reserveSync)(ctx, req.oidc?.user?.sub, req.body))));
    router.post('/ticket-sync/report', handle(async (req, res) => res.json(await (0, ticket_sync_1.reportSync)(ctx, req.oidc?.user?.sub, req.body))));
    router.post('/ticket-sync/reconcile', handle(async (req, res) => res.json(await (0, ticket_sync_1.reconcileSync)(ctx, req.oidc?.user?.sub, req.body))));
    router.get('/investigations', handle(async (req, res) => res.json(await (0, investigations_1.investigationRecords)(ctx, req.oidc?.user?.sub))));
    router.post('/investigations', handle(async (req, res) => res.json(await (req.body?.again === true ? investigations_1.investigateAgain : investigations_1.prepareInvestigation)(ctx, req.oidc?.user?.sub, req.body?.workId))));
    router.post('/specialist-analyses', handle(async (req, res) => res.status(201).json(await (0, specialist_analyses_1.createSpecialistAnalysis)(ctx, req.oidc?.user?.sub, req.body))));
    router.get('/specialist-analyses/:ticketId', handle(async (req, res) => res.json(await (0, specialist_analyses_1.readSpecialistAnalysis)(ctx, req.oidc?.user?.sub, req.params.ticketId))));
    router.get('/executions', handle(async (req, res) => res.json(await (0, execution_1.responseRecords)(ctx, req.oidc?.user?.sub))));
    router.post('/executions/plans', handle(async (req, res) => res.json(await (0, execution_1.preparePlan)(ctx, req.oidc?.user?.sub, req.body))));
    router.post('/executions/approve', handle(async (req, res) => res.json(await (0, execution_1.approvePlan)(ctx, req.oidc?.user?.sub, req.body))));
    router.post('/executions/reserve', handle(async (req, res) => res.json(await (0, execution_1.reserveExecution)(ctx, req.oidc?.user?.sub, req.body))));
    router.post('/executions/report', handle(async (req, res) => res.json(await (0, execution_1.reportExecution)(ctx, req.oidc?.user?.sub, req.body))));
    router.post('/executions/verify', handle(async (req, res) => res.json(await (0, execution_1.reserveVerification)(ctx, req.oidc?.user?.sub, req.body))));
    router.post('/executions/verify/report', handle(async (req, res) => res.json(await (0, execution_1.reportVerification)(ctx, req.oidc?.user?.sub, req.body))));
    router.get('/repo-links', handle(async (req, res) => res.json(await (0, repo_links_1.repoLinks)(ctx.pool, req.oidc?.user?.sub))));
    router.post('/repo-links', handle(async (req, res) => res.json(await (0, repo_links_1.saveRepoLink)(ctx.pool, req.oidc?.user?.sub, req.body))));
    router.post('/repo-links/remove', handle(async (req, res) => res.json(await (0, repo_links_1.removeRepoLink)(ctx.pool, req.oidc?.user?.sub, req.body))));
    router.get('/attention', handle(async (req, res) => res.json(await (0, attention_1.attentionSummary)(ctx.pool, req.oidc?.user?.sub, Date.now(), await (0, sources_1.removedSourceIds)(ctx.store)))));
    router.get('/summary/systems', handle(async (req, res) => res.json(await (0, attention_1.systemsSummary)(ctx.pool, req.oidc?.user?.sub, Date.now(), await (0, sources_1.removedSourceIds)(ctx.store)))));
    router.get('/summary/responses', handle(async (req, res) => res.json(await (0, attention_1.responsesSummary)(ctx, req.oidc?.user?.sub))));
    router.get('/summary/anomalies', handle(async (req, res) => res.json(await (0, attention_1.anomaliesSummary)(ctx.pool, req.oidc?.user?.sub))));
    // The desks: the catalog is static and carries no record; each desk's read and write is its own path, bound to that desk's permission.
    router.get('/desks', handle(async (_req, res) => res.json({ desks: desks_1.DESKS.map(d => ({ id: d.id, label: d.label, owns: d.owns, topic: d.topic, permission: d.permission, writePermission: d.write, role: d.role, sourceName: d.sourceName, critical: d.critical, warning: d.warning, thresholdFile: d.thresholdFile })), executionAuthorized: false })));
    for (const desk of desks_1.DESKS) {
        router.get('/desks/' + desk.id, handle(async (req, res) => res.json(await (0, desks_1.deskSummary)(ctx, req.oidc?.user?.sub, desk, await read('sources'), { days: Number(req.query?.days) || 1 }))));
        router.post('/desks/' + desk.id + '/policy', handle(async (req, res) => res.json(await (0, desks_1.saveDeskPolicy)(ctx, engine, req.oidc?.user?.sub, desk, await read('sources'), req.body))));
    }
    router.get('/provisioning', handle(async (req, res) => res.json(await (0, provisioning_1.provisioningRecords)(ctx.pool, req.oidc?.user?.sub, await (0, promotion_1.promotionRecords)(ctx.pool, req.oidc?.user?.sub)))));
    router.post('/provisioning', handle(async (req, res) => res.json(await (0, provisioning_1.saveProvisioning)(ctx.pool, req.oidc?.user?.sub, req.body))));
    router.get('/delegations', handle(async (req, res) => res.json(await (0, delegations_1.delegationRecords)(ctx.pool, req.oidc?.user?.sub))));
    router.post('/delegations/outbound', handle(async (req, res) => res.json(await (0, delegations_1.outboundDelegation)(ctx.pool, req.oidc?.user?.sub, req.body))));
    router.post('/delegations/outbound/result', handle(async (req, res) => res.json(await (0, delegations_1.reportOutbound)(ctx.pool, req.oidc?.user?.sub, req.body))));
    router.post('/delegations/accept', handle(async (req, res) => res.json(await (0, delegations_1.acceptDelegation)(ctx, req.oidc?.user?.sub, req.body))));
    router.post('/executions/promotions/reserve', handle(async (req, res) => res.json(await (0, promotion_1.reservePromotion)(ctx.pool, req.oidc?.user?.sub, req.body))));
    router.post('/executions/promotions/report', handle(async (req, res) => res.json(await (0, promotion_1.reportPromotion)(ctx.pool, req.oidc?.user?.sub, req.body))));
    router.post('/executions/ticket-update', handle(async (req, res) => res.json(await (0, execution_1.recordTicketUpdate)(ctx, req.oidc?.user?.sub, req.body))));
    router.get('/executions/plans/:planId/artifacts/:name', handle(async (req, res) => { const file = await (0, execution_1.artifactContent)(ctx, req.oidc?.user?.sub, req.params.planId, req.params.name); res.set({ 'Content-Type': file.contentType, 'Content-Disposition': 'attachment; filename="' + file.name + '"', 'X-Content-Sha256': file.sha256, 'X-Content-Type-Options': 'nosniff' }); res.send(file.content); }));
    router.get('/executions/:executionId/receipt.json', handle(async (req, res) => { const body = await (0, execution_1.executionReceipt)(ctx, req.oidc?.user?.sub, req.params.executionId); res.set({ 'Content-Disposition': 'attachment; filename="execution-' + req.params.executionId.slice(0, 12) + '.json"', 'X-Content-Type-Options': 'nosniff' }); res.json(body); }));
    router.get('/pipeline', handle(async (req, res) => res.json(await (0, pipeline_1.pipelineRecords)(ctx.pool, req.oidc?.user?.sub))));
    router.get('/pipeline/health', handle(async (req, res) => res.json(await engine('health', req.oidc?.user?.sub))));
    router.post('/pipeline/policies', handle(async (req, res) => {
        const source = (await read('sources')).find(s => s.id === req.body?.sourceId);
        if (!source)
            fail('Choose one of your saved source revisions.', 404);
        res.json(await (0, pipeline_1.publishPolicy)(ctx.pool, engine, req.oidc?.user?.sub, source, req.body.policy, req.body.expectedRevision));
    }));
    router.post('/pipeline/policy-preview', handle(async (req, res) => {
        bounded(req.body);
        const source = (await read('sources')).find(s => s.id === req.body?.sourceId);
        if (!source)
            fail('Choose one of your saved source revisions.', 404);
        res.json(await (0, pipeline_1.previewPolicy)(ctx.pool, engine, req.oidc?.user?.sub, source, req.body.policy, req.body.deliveryIds));
    }));
    router.post('/pipeline/evaluate', handle(async (req, res) => {
        const ids = req.body?.deliveryIds;
        if (!Array.isArray(ids) || !ids.length || ids.length > 20 || new Set(ids).size !== ids.length)
            fail('Choose 1–20 distinct recorded deliveries.');
        const results = [];
        for (const id of ids) {
            try {
                results.push(await (0, pipeline_1.evaluateDelivery)(ctx.pool, engine, req.oidc?.user?.sub, id));
            }
            catch (error) {
                results.push({ deliveryId: id, error: error.status ? error.message : 'Processing is unavailable.', status: error.status || 503 });
            }
        }
        res.json({ results });
    }));
    return router;
}
