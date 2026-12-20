"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ArmMountRefused = exports.NODE_MANIFESTS = void 0;
exports.callerSub = callerSub;
exports.nativeExchange = nativeExchange;
exports.createEmbodiedRoutes = createEmbodiedRoutes;
const node_path_1 = __importDefault(require("node:path"));
const express_1 = require("express");
const embodied_arm_routes_1 = require("./embodied-arm-routes");
const embodied_hexapod_physics_routes_1 = require("./embodied-hexapod-physics-routes");
const embodied_hexapod_routes_1 = require("./embodied-hexapod-routes");
const embodied_plant_routes_1 = require("./embodied-plant-routes");
const embodied_task_export_1 = require("./embodied-task-export");
const logger_1 = require("@/shared/logger");
const explicit_write_confirmation_1 = require("@/shared/security/explicit-write-confirmation");
const artifact_exchange_1 = require("@/shared/artifact-exchange");
const surface_files_1 = require("./surface-files");
const scenes_1 = require("./engine/world/scenes");
const imported_scenes_1 = require("./engine/world/imported-scenes");
const node_fleet_1 = require("./engine/node/node-fleet");
const rail_node_1 = require("./engine/node/rail-node");
const task_store_1 = require("./task-store");
const engine_1 = require("./engine");
const logger = (0, logger_1.createChildLogger)({ module: 'embodied-routes' });
/** @description The scripts the surface loads, served from one `/assets` mount. */
const SURFACE_SCRIPTS = ['embodied.js'];
/** @description Wall-clock advance is capped per request so a long idle never jumps the world. */
const MAX_ADVANCE_MS = 2000;
/** @description The timer cadence while a plan executes. */
const TICK_MS = 250;
/** @description The tasks the planner knows. `clear-surface`, `survey-surface`, `fetch-object` and `tidy-floor` take DISCOVERED ids. */
const TASKS = ['explore', 'survey-surface', 'clear-surface', 'fetch-from-appliance', 'fetch-object', 'tidy-floor'];
/** @description Sensors a picture or a manual scan can name. */
const SENSORS = ['drone', 'rover', 'wrist'];
const LABEL_SOURCES = new Set(['human', 'picture-guess', 'geometry-guess']);
const LABEL_CONFIDENCES = new Set(['low', 'medium', 'high']);
/** @description Validate optional semantic-label provenance fields on POST /world/label (BACKLOG B11). */
function parseLabelOptions(body) {
    const opts = {};
    if (body.guess !== undefined) {
        if (typeof body.guess !== 'boolean')
            return { ok: false, field: 'guess', message: 'guess must be a boolean' };
        opts.guess = body.guess;
    }
    if (body.source !== undefined) {
        const src = typeof body.source === 'string' ? body.source.trim() : '';
        if (!LABEL_SOURCES.has(src))
            return { ok: false, field: 'source', message: 'source must be one of human, picture-guess, geometry-guess' };
        opts.source = src;
    }
    if (body.confidence !== undefined) {
        const conf = typeof body.confidence === 'string' ? body.confidence.trim() : '';
        if (!LABEL_CONFIDENCES.has(conf))
            return { ok: false, field: 'confidence', message: 'confidence must be one of low, medium, high' };
        opts.confidence = conf;
    }
    if (opts.guess === false && (opts.source === 'picture-guess' || opts.source === 'geometry-guess')) {
        return { ok: false, field: 'source', message: 'guess=false cannot be combined with a guess source' };
    }
    return { ok: true, opts };
}
/** @description The simulated and hexapod nodes' manifests — validated at mount, published on /capabilities. */
exports.NODE_MANIFESTS = [
    { nodeId: engine_1.UNIT_NODE_ID, kind: 'mobile-manipulator', model: 'sim-6 arm on a differential base with a lift (simulated)', safetyClass: 2, senses: ['pose', 'joint-state', 'lift', 'gripper', 'tip-budget'], acts: ['drive-to', 'jog', 'stop', 'lift', 'move-to-pose', 'move-joints', 'grasp', 'release', 'abort', 'e-stop'], envelope: { reachM: (0, engine_1.maxReach)(engine_1.SIM_ARM_6), vStowedMps: engine_1.DEFAULT_BASE_LIMITS.vStowed, vLiftedMps: engine_1.DEFAULT_BASE_LIMITS.vLifted, liftMinM: engine_1.DEFAULT_BASE_LIMITS.liftMin, liftMaxM: engine_1.DEFAULT_BASE_LIMITS.liftMax } },
    { nodeId: engine_1.DRONE_NODE_ID, kind: 'drone', model: 'indoor mini quad with a pitched camera (simulated)', safetyClass: 2, senses: ['pose', 'battery', 'camera'], acts: ['takeoff', 'goto', 'hover', 'land', 'observe', 'abort'], envelope: { maxSpeedMps: engine_1.DEFAULT_DRONE_LIMITS.maxSpeed, cruiseAltM: engine_1.DEFAULT_DRONE_LIMITS.cruiseAlt, minMovingAltM: engine_1.DEFAULT_DRONE_LIMITS.minMovingAlt } },
    engine_1.SPIDER_18_MANIFEST,
];
/**
 * @description Resolve the authenticated caller's sub. The mount is `auth: oidc`; a service-rail
 * caller resolved by the mounter arrives as `oshalCallerSub` and is honoured too.
 * @param req - The request.
 * @returns The sub, or null when the request carries no identity.
 */
function callerSub(req) {
    const r = req;
    return r.oidc?.user?.sub || r.oidc?.user?.oid || r.oshalCallerSub || null;
}
/** @description The truth models a world can run on. */
const BACKENDS = ['kinematic', 'physics', 'node'];
/** @description Which body answers for the ARM (B22). 'node' is declared and refused: it is blocked by core ADR-149 (BACKLOG B20), not by anything the package can change. */
const ARM_BACKENDS = ['kinematic', 'physics', 'node'];
/** @description The arm fit a world stands up: the printed desk arm the sizing check measures. */
const DEFAULT_ARM_FIT = 'desk-6';
/**
 * @description The PRINTED arm's kinematics. A world running the physics arm must believe the arm it is actually
 * driving: the simulation's stock `SIM_ARM_6` is a different machine (a 0.35 m upper arm against the printed 0.16 m),
 * and a belief built on the wrong link lengths misses the tool point with no symptom at all.
 * @returns The printed arm's spec.
 */
const printedArmSpec = () => (0, engine_1.buildArm)(DEFAULT_ARM_FIT).spec;
/** @description A mount the geometry refuses — outside the room, or standing inside a solid. Carried to the route as a 422, never as an engine failure: nothing is wrong with the engine. */
class ArmMountRefused extends Error {
    constructor(message) { super(message); this.name = 'ArmMountRefused'; }
}
exports.ArmMountRefused = ArmMountRefused;
/** A write that keeps failing is dropped (and logged) after this many admitted attempts. */
const MAX_WRITE_ATTEMPTS = 3;
/** Command-log rows held for one owner between requests; a finished task's status is never dropped. */
const MAX_PENDING_LOG_WRITES = 2000;
/** @description Reads a plain string body field. */
const str = (v, fallback) => (typeof v === 'string' && v.trim() ? v.trim() : fallback);
/**
 * @description The native kernel's engine path, when this package runs in its sandbox: the pool is
 * the kernel's scoped document store and the context carries the intent port.
 * @param ctx - The package context.
 * @returns The exchange function, or undefined off the native kernel.
 */
function nativeExchange(ctx) {
    const c = ctx;
    if (c?.pool?.storageModel !== 'kernel-scoped-documents' || typeof c.intent !== 'function')
        return undefined;
    const intent = c.intent;
    return async (request, timeoutMs) => (await intent('engine.exchange', { request, timeoutMs }));
}
/**
 * @description Build the `/api/embodied` router.
 * @param ctx - The per-package AppContext (ADR-085 D10) — `pool` and `appPackageDir` are read.
 * @param opts - Spec overrides.
 * @returns The composed router.
 */
function createEmbodiedRoutes(ctx, opts = {}) {
    for (const m of exports.NODE_MANIFESTS) {
        const v = (0, engine_1.validateManifest)(m);
        if (!v.ok)
            throw new Error(`embodied: node manifest ${m.nodeId} is invalid: ${v.issues.join('; ')}`);
    }
    const pool = ctx.pool;
    const now = opts.now ?? (() => Date.now());
    const sessions = new Map();
    /** Per owner: the policies whose recorded flight passed this owner's guards. Survives a world reset — that is what a reset consumes. */
    const certifiedBySub = new Map();
    /** B23: the scenes this process's owners have imported from outside, beside their sessions. */
    const imported = new imported_scenes_1.ImportedSceneStore();
    const fleet = opts.fleet ?? (0, node_fleet_1.sharedNodeFleet)();
    const router = (0, express_1.Router)();
    // ── The physics engine (ADR-152): one synchronous bridge per process, opened on first use ──────
    const engineDir = node_path_1.default.join(ctx.appPackageDir ?? process.cwd(), 'engine');
    const expectedBuildHash = (0, engine_1.engineBuildHash)(engineDir);
    // ── ADR-160 D5: every run result carries its medium id and engine fingerprints, or it is not displayed ──
    const packageVersion = (0, engine_1.readPackageVersion)(ctx.appPackageDir ?? process.cwd());
    const routesBuildHash = (0, engine_1.routesEngineBuildHash)();
    if (!packageVersion) {
        logger.error({ appPackageDir: ctx.appPackageDir ?? null }, 'ADR-160 D5: the package manifest version is unreadable, so no run result can be fingerprinted — runs will be refused (503 run_unfingerprinted), never displayed unlabelled');
    }
    /** @description The engine answering this process's runs, or null when it cannot name itself. */
    const engineFingerprints = () => (packageVersion
        ? { package: 'embodied', packageVersion, routesBuildHash, plant: { kind: 'analytic', mujocoEngineTreeBuildHash: expectedBuildHash } }
        : null);
    const exchange = nativeExchange(ctx);
    const engineAddr = exchange ? 'native://engine.exchange' : opts.engineAddr ?? process.env.EMBODIED_ENGINE_ADDR ?? engine_1.DEFAULT_ENGINE_ADDR;
    let bridge = null;
    const getBridge = () => {
        if (!bridge) {
            bridge = exchange
                ? new engine_1.SyncBridge({ transport: 'native', exchange, timeoutMs: 30000 })
                : new engine_1.SyncBridge({ ...(0, engine_1.parseEngineAddr)(engineAddr), expectedBuildHash, timeoutMs: 30000 });
        }
        return bridge;
    };
    const dropBridge = () => { if (bridge) {
        bridge.close();
        bridge = null;
    } };
    /** An honest 503: what failed, why, and the command that installs the container. */
    const physicsFailure = (error) => {
        const e = error instanceof engine_1.EngineFailure ? error : new engine_1.EngineFailure('engine_error', error instanceof Error ? error.message : String(error));
        if (e.code !== 'engine_error')
            dropBridge();
        logger.warn({ code: e.code, reason: e.reason, engineAddr }, 'Physics engine unavailable');
        return { status: 503, body: { error: 'physics_unavailable', code: e.code, message: e.message, reason: e.reason ?? null, installHint: engine_1.DEFAULT_INSTALL_HINT, engineAddr } };
    };
    /** The plant for a physics world: the MJCF generated from the parts model for the set's fit, loaded into the container. */
    const makePlant = (set, seed, controller, node, sub, scenario, scene) => {
        const probe = new engine_1.WorldSim({ sensorSet: set, scenario, scene });
        const fit = Object.values(engine_1.DRONE_FITS).find((f) => f.sensorSet === set.id)?.id ?? 'recon-mini';
        const solids = probe.sensingSolids();
        const mjcf = (0, engine_1.droneMjcf)(fit, solids, probe.scene.droneHome);
        if (node)
            return rail_node_1.RailDroneNode.load(fleet.get(node, now(), sub ?? null), mjcf, seed, controller, { expectedBuildHash, timeoutMs: 30000 });
        return opts.plantFactory ? opts.plantFactory(mjcf, seed, solids, probe.scene.droneHome, controller) : engine_1.RemotePlant.load(getBridge(), mjcf, seed, controller);
    };
    /**
     * The arm plant for a world whose arm runs on physics (B22): the same arm the sizing check measures, standing where
     * the carriage parks in THIS scene, with the scene's own solids around it. The mount is refused before any model is
     * built — an arm outside the room or inside the furniture would load and report torques for a machine that is not
     * the one in the room. `ArmMountRefused` carries the reason to the route.
     */
    const makeArmPlant = (set, seed, scenario, scene) => {
        const probe = new engine_1.WorldSim({ sensorSet: set, armSpec: printedArmSpec(), scenario, scene });
        const mount = probe.armMount();
        const solids = probe.sensingSolids();
        const refusal = (0, engine_1.armMountRefusal)(probe.scene.room, solids, mount);
        if (refusal)
            throw new ArmMountRefused(refusal);
        const mjcf = (0, engine_1.armRoomMjcf)(DEFAULT_ARM_FIT, solids, mount);
        const dh = (0, engine_1.armPlant)(DEFAULT_ARM_FIT).dh;
        return opts.armPlantFactory ? opts.armPlantFactory(mjcf, seed, mount, dh) : engine_1.RemoteArmPlant.load(getBridge(), mjcf, seed, dh);
    };
    /** An honest refusal for a node on the rail: which node, what failed, why — no install hint, the node is not ours to install. */
    const railFailure = (error, node) => {
        if (error instanceof node_fleet_1.NodeOffline)
            return { status: error.known ? 503 : 404, body: { error: error.known ? 'node_offline' : 'unknown_node', nodeId: error.nodeId, lastSeenMs: error.lastSeenMs, message: error.message } };
        const e = error instanceof engine_1.EngineFailure ? error : new engine_1.EngineFailure('engine_error', error instanceof Error ? error.message : String(error));
        logger.warn({ code: e.code, reason: e.reason, node }, 'Rail node unavailable');
        return { status: 503, body: { error: 'node_unavailable', code: e.code, nodeId: node, message: e.message, reason: e.reason ?? null } };
    };
    const readReports = async () => (opts.reportReader ? opts.reportReader() : getBridge().callAsync('reports'));
    const certifiedOf = (sub) => { let m = certifiedBySub.get(sub); if (!m) {
        m = new Map();
        certifiedBySub.set(sub, m);
    } return m; };
    /** `pid`, or `policy:<file>` for a policy this owner has certified; anything else is refused with the reason. */
    const controllerFor = (sub, requested) => {
        const text = typeof requested === 'string' ? requested.trim() : 'pid';
        if (!text || text === 'pid')
            return { spec: { kind: 'pid' } };
        if (!text.startsWith('policy:'))
            return { error: 'unknown_controller', message: 'controller must be "pid" or "policy:<file>"' };
        const file = text.slice('policy:'.length);
        const cert = certifiedOf(sub).get(file);
        if (!cert || !cert.certification.ok || cert.kind !== 'drone')
            return { error: 'policy_not_certified', message: `policy ${file} has not passed this world's certification gate — POST /physics/certify first${cert?.kind === 'hexapod' ? ' (it is certified for the spider, not for a drone world)' : ''}` };
        return { spec: { kind: 'policy', file, residual: cert.residual, interface: cert.interface } };
    };
    const surface = (0, surface_files_1.surfaceFile)(ctx.appPackageDir, 'embodied.html');
    logger.info({ surface, appPackageDir: ctx.appPackageDir }, 'Resolved the embodied surface');
    router.get('/app', (0, surface_files_1.serveSurfaceFile)(surface, 'html'));
    const assets = (0, express_1.Router)();
    for (const file of SURFACE_SCRIPTS)
        assets.get(`/${file}`, (0, surface_files_1.serveSurfaceFile)((0, surface_files_1.surfaceFile)(ctx.appPackageDir, file), 'application/javascript'));
    router.use('/assets', assets);
    /** The owner's session, created on first touch. */
    const session = (sub, sensorSetId, backend = 'kinematic', seed = 0, controller = { kind: 'pid' }, node, scenario, scene, armBackend = 'kinematic') => {
        let s = sessions.get(sub);
        if (s)
            return s;
        const set = (0, engine_1.sensorSetById)(sensorSetId);
        const sim = new engine_1.WorldSim({ sensorSet: set, armSpec: armBackend === 'kinematic' ? undefined : printedArmSpec(), scenario, scene, plant: backend === 'kinematic' ? undefined : makePlant(set, seed, controller, backend === 'node' ? node : undefined, sub, scenario, scene), armPlant: armBackend === 'kinematic' ? undefined : makeArmPlant(set, seed, scenario, scene) });
        const holder = { current: null };
        const sink = (record) => {
            const taskId = holder.current?.taskId ?? null;
            const write = () => (0, task_store_1.insertLog)(pool, sub, taskId, record);
            if (holder.current) {
                queueWrite(sub, holder.current, 'command-log', taskId, write);
                return;
            }
            void write().catch((error) => logger.error({ err: error, sub, command: record.command }, 'Command log insert failed'));
        };
        s = { sim, control: new engine_1.ControlAuthority(sim, sink), taskId: null, latestDraftId: null, lastWallMs: now(), timer: null, writes: [], flushing: null };
        holder.current = s;
        sessions.set(sub, s);
        return s;
    };
    /** Advance a session by the wall-clock elapsed (capped) and drive the executor. */
    const advance = (sub, s) => {
        const t = now();
        const elapsed = Math.min(MAX_ADVANCE_MS, Math.max(0, t - s.lastWallMs));
        s.lastWallMs = t;
        if (elapsed > 0)
            s.sim.advance(elapsed);
        const before = s.control.executor.state;
        s.control.tick();
        const after = s.control.executor.state;
        if (before === 'running' && after !== 'running' && s.taskId) {
            const status = after === 'done' ? 'done' : after === 'failed' ? 'failed' : after === 'aborted' ? 'aborted' : 'executing';
            if (status !== 'executing')
                finishTask(sub, s, status, s.control.executor.stepIndex, s.control.executor.failure);
        }
    };
    /**
     * Queue one store write the world produced. On the native kernel the pool is bound to the admitted
     * request and only a writer (non-GET) admission may mutate: a write started by the execution timer,
     * left running after a response, or issued from a GET read is refused, which is how a finished task
     * stayed `executing` at step 0. Every write is therefore queued here and persisted, in order, by
     * `settle` inside a POST; reads overlay the queued outcome so they never report a stale task.
     */
    const queueWrite = (sub, s, label, taskId, run, outcome) => {
        if (label === 'command-log' && s.writes.filter((w) => w.label === 'command-log').length >= MAX_PENDING_LOG_WRITES) {
            logger.error({ sub, taskId, pending: s.writes.length }, 'Command log backlog full; a log row was not kept');
            return;
        }
        s.writes.push({ label, taskId, run, attempts: 0, outcome });
    };
    /** Close the session's task: queue its final status and step, and stop driving it. */
    const finishTask = (sub, s, status, stepIndex, failure) => {
        const taskId = s.taskId;
        if (!taskId)
            return;
        queueWrite(sub, s, 'task-status', taskId, () => (0, task_store_1.updateTaskStatus)(pool, sub, taskId, status, stepIndex, failure), { taskId, status, stepIndex, failure });
        s.taskId = null;
        stopTimer(s);
        logger.info({ sub, taskId, status, stepIndex }, 'Physical task finished; its status is queued for the store');
    };
    /** Persist the session's queued writes in order, inside the current admitted request. Never throws. */
    const settle = async (sub, s) => {
        while (s.flushing)
            await s.flushing;
        if (!s.writes.length)
            return;
        const started = now();
        s.flushing = (async () => {
            while (s.writes.length) {
                const w = s.writes[0];
                try {
                    await w.run();
                    s.writes.shift();
                }
                catch (error) {
                    w.attempts += 1;
                    logger.error({ err: error, sub, taskId: w.taskId, write: w.label, attempts: w.attempts }, 'Embodied store write failed');
                    if (w.attempts < MAX_WRITE_ATTEMPTS)
                        return;
                    s.writes.shift();
                    logger.error({ sub, taskId: w.taskId, write: w.label }, 'Embodied store write dropped after repeated failures');
                }
            }
        })();
        try {
            await s.flushing;
        }
        finally {
            s.flushing = null;
        }
        logger.debug({ sub, pending: s.writes.length, durationMs: now() - started }, 'Embodied store writes settled');
    };
    /** Advance the owner's world and persist what it produced before the request answers. */
    const advanceAndSettle = async (sub, s) => {
        advance(sub, s);
        await settle(sub, s);
    };
    /** The owner's finished-but-not-yet-stored task outcomes (advancing the live world first), for reads that cannot write. */
    const pendingOutcomes = (sub) => {
        const s = sessions.get(sub);
        if (!s)
            return [];
        advance(sub, s);
        return s.writes.filter((w) => w.outcome).map((w) => w.outcome);
    };
    (0, task_store_1.registerPendingTaskStatuses)(pendingOutcomes);
    /** A stored row with the world's queued outcome laid over it, so a read never reports a finished task as executing. */
    const withOutcome = (row, outcomes) => {
        const o = outcomes.find((x) => x.taskId === row.task_id);
        return o && row.status === 'executing' ? { ...row, status: o.status, current_step: o.stepIndex, failure: o.failure } : row;
    };
    /** A read advances the world; off the native kernel (a plain pool) it may also store what that produced. */
    const advanceForRead = async (sub, s) => {
        advance(sub, s);
        if (!requestBoundPool)
            await settle(sub, s);
    };
    /** The pool is the native kernel's request-bound store: only a request may carry a write. */
    const requestBoundPool = pool?.storageModel === 'kernel-scoped-documents';
    const stopTimer = (s) => { if (s.timer) {
        clearInterval(s.timer);
        s.timer = null;
    } };
    const startTimer = (sub, s) => {
        if (opts.noTimer || s.timer)
            return;
        s.timer = setInterval(() => {
            try {
                advance(sub, s);
            }
            catch (error) {
                logger.error({ err: error, sub }, 'Execution tick failed');
            }
            if (!requestBoundPool)
                void settle(sub, s);
        }, TICK_MS);
        if (typeof s.timer === 'object' && s.timer && 'unref' in s.timer)
            s.timer.unref();
    };
    const controlView = (s) => ({
        mode: s.control.mode, holder: s.control.holder, executor: s.control.executor.state, taskId: s.taskId,
        latestDraftId: s.latestDraftId,
        stepIndex: s.control.executor.stepIndex, currentStep: s.control.executor.currentStep?.label ?? null, stepsTotal: s.control.executor.current?.steps.length ?? 0,
        failure: s.control.executor.failure, lastObservation: s.control.executor.lastObservation,
        pendingWrites: s.writes.length,
    });
    const withSub = (req, res) => {
        const sub = callerSub(req);
        if (!sub)
            res.status(401).json({ error: 'not_authenticated' });
        return sub;
    };
    router.get('/capabilities', (req, res) => {
        const scene = new engine_1.WorldSim().scene;
        const mine = callerSub(req);
        res.json({
            app: 'embodied', simulated: true, nodes: exports.NODE_MANIFESTS, tasks: TASKS, sensors: SENSORS,
            sensorSets: Object.values(engine_1.DRONE_SENSOR_SETS).map((d) => ({ id: d.id, label: d.label, registration: d.registration, sensingMassG: d.sensingMassG })),
            fits: Object.values(engine_1.DRONE_FITS).map((f) => ({ id: f.id, label: f.label, sensorSet: f.sensorSet, propIn: f.propIn, cells: f.cells, mAh: f.mAh })),
            backends: BACKENDS,
            armBackends: ARM_BACKENDS,
            scenarios: [...(0, scenes_1.listScenarios)(), ...(mine ? imported.list(mine) : [])],
            sceneImport: { accepts: imported_scenes_1.EMBODIED_SCENE_TYPE, endpoint: '/api/embodied/world/scenes/import-artifact', limits: imported_scenes_1.SCENE_LIMITS },
            taskNotes: { explore: 'the base LiDAR and the drone map the room; run this first — {droneFirst:true} keeps the rover parked and sends the drone blind (upward ranger + scan-to-map registration)', 'survey-surface': 'low, close wrist-camera look from two standoffs over a discovered elevated surface (especially one within 15 cm of a wall) before drafting clear-surface', 'clear-surface': 'from/to are DISCOVERED surface ids (GET /world)', 'fetch-from-appliance': 'the fridge door is a taught fixture; drives use the discovered map', 'fetch-object': 'object is a DISCOVERED object id and to is a DISCOVERED surface id (GET /world)', 'tidy-floor': 'moves every reachable object discovered on the floor onto an elevated DISCOVERED surface id (GET /world)' },
            scene: scene.zones.map((z) => ({ id: z.id, name: z.name })),
            appliances: scene.appliances.map((a) => ({ id: a.id, name: a.name, hasDoor: Boolean(a.door), maxOpenDeg: a.door ? Math.round((a.door.maxOpen * 180) / Math.PI) : 0, maxWideOpenDeg: a.door ? Math.round(((a.door.maxWideOpen ?? a.door.maxOpen) * 180) / Math.PI) : 0 })),
            objects: scene.objects.map((o) => ({ id: o.id, cls: o.cls })),
            limits: { base: engine_1.DEFAULT_BASE_LIMITS, drone: engine_1.DEFAULT_DRONE_LIMITS }, tickMs: TICK_MS,
        });
    });
    router.get('/state', async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const s = session(sub);
        await advanceForRead(sub, s);
        res.setHeader('Cache-Control', 'no-store');
        res.json({ ...s.sim.snapshot(), control: controlView(s) });
    });
    router.get('/camera', async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const s = session(sub);
        await advanceForRead(sub, s);
        res.setHeader('Cache-Control', 'no-store');
        res.json(s.sim.viewFrame());
    });
    router.get('/world', async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const s = session(sub);
        await advanceForRead(sub, s);
        s.sim.world.refresh();
        res.setHeader('Cache-Control', 'no-store');
        res.json({ simulated: true, ...s.sim.world.snapshot() });
    });
    /** The drone designer: the design for a fit, one part's CAD program, or the design as markdown. Public within the app; nothing owner-scoped in it. */
    router.get('/build/drone', (req, res) => {
        const fit = (0, engine_1.fitById)(typeof req.query.fit === 'string' ? req.query.fit : 'recon-mini');
        if (!fit) {
            res.status(400).json({ error: 'unknown_fit', fits: Object.keys(engine_1.DRONE_FITS) });
            return;
        }
        res.setHeader('Cache-Control', 'no-store');
        res.json({ simulated: true, generated: true, ...(0, engine_1.buildDrone)(fit) });
    });
    router.get('/build/drone/design.md', (req, res) => {
        const fit = (0, engine_1.fitById)(typeof req.query.fit === 'string' ? req.query.fit : 'recon-mini');
        if (!fit) {
            res.status(400).json({ error: 'unknown_fit', fits: Object.keys(engine_1.DRONE_FITS) });
            return;
        }
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        res.send((0, engine_1.designMarkdown)(fit));
    });
    router.get('/build/drone/parts/:partId', (req, res) => {
        const fit = (0, engine_1.fitById)(typeof req.query.fit === 'string' ? req.query.fit : 'recon-mini');
        if (!fit) {
            res.status(400).json({ error: 'unknown_fit', fits: Object.keys(engine_1.DRONE_FITS) });
            return;
        }
        const part = (0, engine_1.buildDrone)(fit).parts.find((p) => p.id === req.params.partId);
        if (!part) {
            res.status(404).json({ error: 'unknown_part' });
            return;
        }
        res.json({ fit, part, cadStudio: { title: `${part.name} — ${fit}`, base: part.cad.base, features: part.cad.features, source: { package: 'embodied', fit, partId: part.id, qty: part.qty, material: part.material } } });
    });
    router.get('/world/voxels', (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const s = session(sub);
        const map = s.sim.world.map;
        res.setHeader('Cache-Control', 'no-store');
        res.json({ res: map.res, bounds: map.bounds, version: map.version, occupied: map.occupiedList(), stats: map.stats() });
    });
    router.get('/picture', async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const sensor = String(req.query.sensor ?? 'drone');
        if (!SENSORS.includes(sensor)) {
            res.status(400).json({ error: 'unknown_sensor', sensors: SENSORS });
            return;
        }
        const s = session(sub);
        await advanceForRead(sub, s);
        const pic = s.sim.picture(sensor);
        const png = (0, engine_1.encodeRgbPng)(pic.width, pic.height, pic.rgb);
        res.setHeader('Cache-Control', 'no-store');
        if (String(req.query.format ?? '').toLowerCase() === 'png') {
            res.setHeader('Content-Type', 'image/png');
            res.send(png);
            return;
        }
        const imageBase64 = png.toString('base64');
        const visibleEntities = (0, engine_1.visibleEntitiesInPicture)(s.sim.world, pic.camera, pic.width, pic.height);
        res.json({
            simulated: true, sensor, width: pic.width, height: pic.height,
            rgb: Buffer.from(pic.rgb).toString('base64'),
            mimeType: 'image/png', imageBase64, imageDataUrl: `data:image/png;base64,${imageBase64}`,
            visibleEntities, camera: pic.camera, returns: pic.sweep.hits.length,
        });
    });
    router.post('/scan', async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const body = (req.body ?? {});
        const mode = typeof body.mode === 'string' ? body.mode.trim()
            : Array.isArray(body.hits) ? 'external-sweep'
                : Array.isArray(body.depthM) ? 'depth-image'
                    : typeof body.ply === 'string' ? 'ply' : 'sim';
        if (mode !== 'sim' && mode !== 'external-sweep' && mode !== 'depth-image' && mode !== 'ply') {
            res.status(400).json({ error: 'unknown_scan_mode', modes: ['sim', 'external-sweep', 'depth-image', 'ply'] });
            return;
        }
        const s = session(sub);
        await advanceAndSettle(sub, s);
        if (mode === 'external-sweep' || mode === 'depth-image' || mode === 'ply') {
            try {
                const bounds = s.sim.world.map.bounds;
                const sweep = mode === 'external-sweep' ? (0, engine_1.parseExternalSweep)(body, bounds)
                    : mode === 'depth-image' ? (0, engine_1.parseExternalDepthImage)(body, bounds)
                        : (0, engine_1.parsePlyPointCloud)(body.ply, bounds, { origin: body.origin, scaleM: body.scaleM });
                s.sim.ingestExternalSweep(sweep, mode === 'ply' ? 'external .ply seed' : mode);
                await settle(sub, s);
                res.json({ ok: true, mode, returns: sweep.hits.length, misses: sweep.misses.length, world: s.sim.world.snapshot() });
            }
            catch (error) {
                await settle(sub, s);
                if (error instanceof engine_1.ExternalScanError) {
                    res.status(400).json({ error: 'invalid_external_scan', field: error.field, message: error.message });
                    return;
                }
                res.status(409).json({ error: 'scan_refused', message: error instanceof Error ? error.message : String(error) });
            }
            return;
        }
        const sensor = str(body.sensor, 'rover');
        if (!SENSORS.includes(sensor)) {
            res.status(400).json({ error: 'unknown_sensor', sensors: SENSORS });
            return;
        }
        try {
            const result = s.control.manual({ nodeId: sensor === 'drone' ? engine_1.DRONE_NODE_ID : engine_1.UNIT_NODE_ID, command: 'scan', params: { sensor } }, sub);
            await settle(sub, s);
            res.json({ ok: true, result, world: s.sim.world.snapshot() });
        }
        catch (error) {
            await settle(sub, s);
            res.status(409).json({ error: 'scan_refused', message: error instanceof Error ? error.message : String(error) });
        }
    });
    router.post('/world/label', (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const body = (req.body ?? {});
        const parsed = parseLabelOptions(body);
        if (!parsed.ok) {
            res.status(400).json({ error: 'invalid_label_metadata', field: parsed.field, message: parsed.message });
            return;
        }
        const s = session(sub);
        const id = str(body.id, '');
        const label = str(body.label, '').slice(0, 40) || null;
        const target = s.sim.world.setLabel(id, label, parsed.opts);
        if (!target) {
            res.status(404).json({ error: 'not_discovered', id });
            return;
        }
        logger.info({ sub, id, label: target.label, labelGuess: target.labelGuess, labelSource: target.labelSource }, 'Discovered entity labelled');
        res.json({ ok: true, id, label: target.label, labelGuess: target.labelGuess, labelSource: target.labelSource, labelConfidence: target.labelConfidence });
    });
    /**
     * B23 — the ADR-139 `accepts` destination for a Spaces scan. `{ref}` is redeemed through the
     * shared kernel relay AS THIS CALLER (the handle is owner-bound, so another owner's scan cannot
     * be pulled in), the MIME must be the scene type, and the payload must pass the engine's bounds
     * and this world's scene rules before anything is registered — a refusal names the rule it broke
     * and leaves the owner's scenarios exactly as they were.
     */
    router.post('/world/scenes/import-artifact', async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const ref = String(req.body?.ref ?? '');
        const redeemed = await (0, artifact_exchange_1.redeemArtifactViaRelay)({ port: req.socket.localPort, callerSub: sub, ref, maxBytes: imported_scenes_1.MAX_SCENE_BYTES });
        if (!redeemed.ok) {
            res.status(redeemed.status).json({ error: 'artifact_not_redeemed', rule: 'ref', message: redeemed.error });
            return;
        }
        if (redeemed.type !== imported_scenes_1.EMBODIED_SCENE_TYPE) {
            res.status(415).json({ error: 'unsupported_type', rule: 'type', message: `this destination takes ${imported_scenes_1.EMBODIED_SCENE_TYPE} (a Spaces scene), not ${redeemed.type}`, accepts: imported_scenes_1.EMBODIED_SCENE_TYPE });
            return;
        }
        let scene;
        try {
            scene = (0, imported_scenes_1.readSceneArtifact)(redeemed.buffer);
        }
        catch (error) {
            if (!(error instanceof imported_scenes_1.SceneImportError)) {
                logger.error({ err: error, sub, ref }, 'Scene import failed unexpectedly');
                res.status(500).json({ error: 'scene_import_failed', message: 'the scene could not be read' });
                return;
            }
            logger.warn({ sub, ref, rule: error.rule, issues: error.issues.length }, 'Scene import refused');
            res.status(error.status).json({ error: 'scene_refused', rule: error.rule, message: error.message, issues: error.issues.slice(0, 10), limits: imported_scenes_1.SCENE_LIMITS });
            return;
        }
        imported.put(sub, scene);
        logger.info({ sub, scenario: scene.id, scanId: scene.scanId, solids: scene.scene.obstacles.length }, 'Scene imported as a scenario');
        res.status(201).json({
            ok: true, scenario: scene.id, name: scene.title, scanId: scene.scanId, stats: scene.stats,
            room: scene.scene.room, solids: scene.scene.obstacles.length,
            message: `"${scene.title}" is ready — reset the world onto ${scene.id} to fly it.`,
        });
    });
    router.post('/world/reset', (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const s = sessions.get(sub);
        if (s && s.control.executor.state === 'running') {
            res.status(409).json({ error: 'task_executing', message: 'Abort or finish the running task before resetting the world.' });
            return;
        }
        const requested = (req.body ?? {});
        const sensorSetId = typeof requested.sensorSet === 'string' ? requested.sensorSet : undefined;
        if (sensorSetId && !(sensorSetId in engine_1.DRONE_SENSOR_SETS)) {
            res.status(400).json({ error: 'unknown_sensor_set', sensorSets: Object.keys(engine_1.DRONE_SENSOR_SETS) });
            return;
        }
        const scenario = typeof requested.scenario === 'string' ? requested.scenario : undefined;
        let importedScene;
        if (scenario && !(scenario in scenes_1.SCENARIOS)) {
            importedScene = imported.get(sub, scenario) ?? undefined;
            if (!importedScene) {
                res.status(400).json({ error: 'unknown_scenario', scenarios: [...Object.keys(scenes_1.SCENARIOS), ...imported.list(sub).map((i) => i.id)] });
                return;
            }
        }
        const backend = requested.backend === undefined ? 'kinematic' : requested.backend;
        if (!BACKENDS.includes(backend)) {
            res.status(400).json({ error: 'unknown_backend', backends: BACKENDS });
            return;
        }
        const node = typeof requested.node === 'string' ? requested.node.trim() : '';
        if (backend === 'node' && !node) {
            res.status(400).json({ error: 'node_required', message: 'backend "node" needs the id of a node on the rail (GET /physics/status lists them)', nodes: fleet.list(now(), expectedBuildHash, sub).filter((n) => n.online).map((n) => n.nodeId) });
            return;
        }
        const seed = Number.isInteger(requested.seed) ? requested.seed : 0;
        const controller = controllerFor(sub, requested.controller);
        if ('error' in controller) {
            res.status(controller.error === 'policy_not_certified' ? 409 : 400).json(controller);
            return;
        }
        if (backend === 'kinematic' && controller.spec.kind === 'policy') {
            res.status(400).json({ error: 'controller_needs_physics', message: 'a policy flies the physics plant; choose backend "physics" or a node' });
            return;
        }
        const armBackend = requested.arm === undefined ? 'kinematic' : requested.arm;
        if (!ARM_BACKENDS.includes(armBackend)) {
            res.status(400).json({ error: 'unknown_arm_backend', arm: ARM_BACKENDS });
            return;
        }
        if (armBackend === 'node') {
            res.status(501).json({ error: 'arm_node_unavailable', message: 'an arm on the swarm rail (B22 half b) is blocked by the core ADR-149 identity gate recorded in BACKLOG B20; the package cannot open it', arm: ARM_BACKENDS });
            return;
        }
        if (s) {
            stopTimer(s);
            s.sim.plant?.drop();
            s.sim.armPlant?.drop();
        }
        sessions.delete(sub);
        let fresh;
        try {
            fresh = session(sub, sensorSetId, backend, seed, controller.spec, node || undefined, scenario, importedScene, armBackend);
        }
        catch (error) {
            if (error instanceof ArmMountRefused) {
                res.status(422).json({ error: 'arm_mount_refused', message: error.message });
                return;
            }
            const f = backend === 'node' ? railFailure(error, node) : physicsFailure(error);
            res.status(f.status).json(f.body);
            return;
        }
        logger.info({ sub, scenario: fresh.sim.scene.name, sensorSet: fresh.sim.sensorSet.id, backend, arm: armBackend, node: node || null, seed, controller: (0, engine_1.controllerName)(controller.spec) }, 'World reset');
        res.json({ ok: true, ...fresh.sim.snapshot(), control: controlView(fresh) });
    });
    router.get('/physics/status', async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        let engine;
        try {
            engine = { connected: true, ...(await getBridge().helloAsync()) };
        }
        catch (error) {
            const f = physicsFailure(error);
            engine = { connected: false, code: f.body.code, reason: f.body.reason };
        }
        res.json({ backends: BACKENDS, engine: { ...engine, addr: engineAddr, expectedBuildHash, installHint: engine_1.DEFAULT_INSTALL_HINT }, nodes: fleet.list(now(), expectedBuildHash, sub), rail: { heartbeat: 'POST /api/embodied/nodes/heartbeat (device credential, ADR-175)', command: 'POST <endpointUrl>/api/drone-node/command (x-node-command-key from the heartbeat reply)', endpointHosts: fleet.endpointHosts } });
    });
    // ── ADR-160 S1, the medium as a parameter: choose a medium, drop the explorer hull ────────────────
    /** @description Resolve `?medium=` or answer 400 naming the media this lab implements — a medium is never silently substituted. */
    const chosenMedium = (req, res) => {
        const id = typeof req.query.medium === 'string' && req.query.medium ? req.query.medium : 'air';
        const m = (0, engine_1.mediumById)(id);
        if (!m) {
            res.status(400).json({ error: 'unknown_medium', asked: id, media: engine_1.MEDIUM_IDS, message: 'this package implements these media and substitutes none of them for another' });
            return null;
        }
        return m;
    };
    /** @description Send a named medium refusal as 422 with the code, the refusal string and the reason. */
    const sendRefusal = (res, error) => {
        if (!(error instanceof engine_1.MediumRefused))
            return false;
        res.status(422).json(error.toJSON());
        return true;
    };
    router.get('/physics/media', (req, res) => {
        if (!withSub(req, res))
            return;
        res.json({
            schema: engine_1.MEDIUM_PROPERTIES_SCHEMA,
            engine: engineFingerprints(),
            media: (0, engine_1.allMedia)().map(engine_1.mediumView),
            forceModels: [engine_1.RIGID_BODY_PLANT, engine_1.HULL_FLOTATION].map((m) => ({ id: m.id, label: m.label, requires: m.requires, validIn: m.validIn, envelopeWhy: m.envelopeWhy })),
            refusals: {
                medium_property_unavailable: 'the model needs something this medium does not carry — a refusal, never a quiet zero',
                model_not_valid_in_medium: "every property is present and the model still declines, because the model author's own validity envelope excludes this medium",
                medium_outside_validity: 'the coordinate is outside the band the medium can answer over; it refuses rather than extrapolating',
            },
        });
    });
    router.get('/physics/hull', (req, res) => {
        if (!withSub(req, res))
            return;
        const m = chosenMedium(req, res);
        if (!m)
            return;
        const engine = engineFingerprints();
        if (!engine) {
            res.status(503).json({ error: 'run_unfingerprinted', message: 'this package cannot read its own manifest version, so a run result would carry no engine fingerprint; it is not produced rather than displayed unlabelled (ADR-160 D5)' });
            return;
        }
        const dropHeightM = Number.isFinite(Number(req.query.dropHeightM)) && req.query.dropHeightM !== undefined ? Number(req.query.dropHeightM) : undefined;
        try {
            res.json({ ...(0, engine_1.fingerprintRun)((0, engine_1.dropExplorerHull)(m, dropHeightM === undefined ? {} : { dropHeightM }), engine), provenance: engine_1.EXPLORER_HULL_PROVENANCE, simulated: true });
        }
        catch (error) {
            if (sendRefusal(res, error)) {
                logger.info({ medium: m.id, refusal: error.refusal }, 'Hull drop refused by name');
                return;
            }
            throw error;
        }
    });
    router.get('/physics/hull/mjcf', (req, res) => {
        if (!withSub(req, res))
            return;
        const m = chosenMedium(req, res);
        if (!m)
            return;
        const dropHeightM = Number.isFinite(Number(req.query.dropHeightM)) && req.query.dropHeightM !== undefined ? Number(req.query.dropHeightM) : undefined;
        try {
            res.type('application/xml').send((0, engine_1.explorerHullMjcf)(m, dropHeightM === undefined ? {} : { dropHeightM }));
        }
        catch (error) {
            if (sendRefusal(res, error))
                return;
            throw error;
        }
    });
    router.get('/physics/mjcf', (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const fit = (0, engine_1.fitById)(typeof req.query.fit === 'string' ? req.query.fit : 'recon-mini');
        if (!fit) {
            res.status(400).json({ error: 'unknown_fit', fits: Object.keys(engine_1.DRONE_FITS) });
            return;
        }
        const probe = new engine_1.WorldSim({ sensorSet: engine_1.DRONE_SENSOR_SETS[engine_1.DRONE_FITS[fit].sensorSet] });
        res.type('application/xml').send((0, engine_1.droneMjcf)(fit, probe.sensingSolids(), probe.scene.droneHome));
    });
    // ── The printed arm (ADR-152 D5 task 3): its design, its model, and the check the container runs ──────
    (0, embodied_arm_routes_1.registerArmRoutes)(router, {
        withSub,
        physicsFailure,
        checkArm: async (input) => (opts.armChecker
            ? opts.armChecker(input)
            : getBridge().callAsync('arm-check', input, embodied_arm_routes_1.ARM_CHECK_TIMEOUT_MS)),
    });
    // ADR-202: the spider-18 designer (design, parts as CAD Studio programs, BOM) beside the drone's and the arm's.
    (0, embodied_hexapod_routes_1.registerHexapodDesignRoutes)(router);
    // ADR-202: the spider-18 plant routes beside the arm's; the check runs the baselines in the container.
    (0, embodied_hexapod_physics_routes_1.registerHexapodPhysicsRoutes)(router, {
        withSub,
        physicsFailure,
        checkHexapod: async (input) => getBridge().callAsync('hexapod.check', input, embodied_hexapod_physics_routes_1.HEXAPOD_CHECK_TIMEOUT_MS),
        certifyHexapod: async (input) => getBridge().callAsync('hexapod.certify', input, embodied_hexapod_physics_routes_1.HEXAPOD_CERTIFY_TIMEOUT_MS),
        rememberCertified: (sub, policyFile, certificate) => certifiedOf(sub).set(policyFile, { certification: certificate, kind: 'hexapod', residual: certificate.mode === 'residual', interface: 'motors', reportFile: certificate.reportFile }),
    });
    // ADR-203 D9: a plant generated from a design, for any machine, beside the spider's; the catalog publishes the owned drive rows.
    (0, embodied_plant_routes_1.registerPlantPhysicsRoutes)(router, {
        withSub,
        physicsFailure,
        plantOp: async (op, payload, timeoutMs) => getBridge().callAsync(op, payload, timeoutMs),
        rememberCertified: (sub, policyFile, certificate) => certifiedOf(sub).set(policyFile, { certification: certificate, kind: 'plant', residual: true, interface: 'motors', reportFile: certificate.reportFile }),
        forgetCertified: (sub, project) => {
            const map = certifiedOf(sub);
            let removed = 0;
            const prefix = `plant-${project}-`;
            for (const [key, entry] of [...map.entries()]) {
                const certProj = entry.certification?.project;
                if (entry.kind === 'plant' && (certProj === project || String(entry.reportFile || '').startsWith(prefix))) {
                    map.delete(key);
                    removed += 1;
                }
            }
            return removed;
        },
    });
    router.get('/physics/reports', async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        try {
            const listing = await readReports();
            const certified = certifiedOf(sub);
            res.json({ ...listing, reports: listing.reports.map((r) => ({ ...r, certified: r.report?.policyFile ? (certified.get(r.report.policyFile)?.certification ?? null) : null })) });
        }
        catch (error) {
            const f = physicsFailure(error);
            res.status(f.status).json(f.body);
        }
    });
    router.post('/physics/certify', async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const body = (req.body ?? {});
        const file = str(body.file, '');
        if (!file) {
            res.status(400).json({ error: 'file_required', message: 'the report file to certify (from GET /physics/reports)' });
            return;
        }
        const which = body.which === 'baseline' ? 'baseline' : 'policy';
        let listing;
        try {
            listing = await readReports();
        }
        catch (error) {
            const f = physicsFailure(error);
            res.status(f.status).json(f.body);
            return;
        }
        const entry = listing.reports.find((r) => r.file === file);
        if (!entry || !entry.report) {
            res.status(404).json({ error: 'report_not_found', file });
            return;
        }
        const trajectory = entry.report[which]?.trajectory;
        if (!Array.isArray(trajectory) || !trajectory.length) {
            res.status(422).json({ error: 'no_trajectory', message: `the report has no ${which} flight path to replay` });
            return;
        }
        const s = session(sub);
        await advanceAndSettle(sub, s);
        const certification = (0, engine_1.certifyFlight)(s.sim, trajectory);
        const policyFile = which === 'policy' ? entry.report.policyFile : undefined;
        if (policyFile)
            certifiedOf(sub).set(policyFile, { certification, kind: 'drone', residual: entry.report.mode === 'residual', interface: entry.report.mode === 'ctbr' ? 'ctbr' : 'motors', reportFile: file });
        logger.info({ sub, file, which, ok: certification.ok, refused: certification.refusedCount }, 'Flight certified');
        res.json({ file, which, policyFile: policyFile ?? null, beatsBaseline: entry.report.policyBeatsBaseline ?? null, mapKnownFraction: s.sim.world.stats().knownFraction, certification });
    });
    router.post('/tasks/draft', async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const body = (req.body ?? {});
        const task = str(body.task, 'clear-surface');
        if (!TASKS.includes(task)) {
            res.status(400).json({ error: 'unknown_task', tasks: TASKS });
            return;
        }
        const s = session(sub);
        await advanceAndSettle(sub, s);
        let plan;
        try {
            plan = task === 'explore' ? (0, engine_1.planExplore)(s.sim, Math.min(30, Math.max(1, Number(body.maxScans) || 12)), { droneFirst: body.droneFirst === true })
                : task === 'survey-surface' ? (0, engine_1.planSurfaceSurvey)(s.sim, str(body.surface, str(body.from, '')))
                    : task === 'fetch-from-appliance' ? (0, engine_1.planFetchFromAppliance)(s.sim, str(body.door, str(body.appliance, str(body.from, 'fridge'))), str(body.object, 'milk-1'), str(body.to, 'island'), body.openAngleDeg === undefined || body.openAngleDeg === '' ? undefined : { openAngleDeg: Number(body.openAngleDeg) })
                        : task === 'fetch-object' ? (0, engine_1.planFetchObject)(s.sim, str(body.object, ''), str(body.to, ''))
                            : task === 'tidy-floor' ? (0, engine_1.planTidyFloor)(s.sim, str(body.to, ''))
                                : (0, engine_1.planClearSurface)(s.sim, str(body.from, ''), str(body.to, ''));
        }
        catch (error) {
            res.status(422).json({ error: 'plan_refused', message: error instanceof Error ? error.message : String(error) });
            return;
        }
        const proposedBy = str(body.proposedBy, '').slice(0, 60);
        const rationale = str(body.rationale, '').slice(0, 280);
        if (proposedBy || rationale) {
            plan = { ...plan, proposal: { proposedBy: proposedBy || 'embodied-operator', rationale: rationale || null, proposedAt: new Date(now()).toISOString() } };
        }
        const rehearsal = (0, engine_1.validatePlan)(s.sim, plan);
        try {
            const row = await (0, task_store_1.insertTask)(pool, sub, plan, rehearsal);
            s.latestDraftId = row.task_id;
            logger.info({ sub, taskId: row.task_id, steps: plan.steps.length, ok: rehearsal.ok, proposedBy: proposedBy || null }, 'Drafted a physical task');
            res.status(201).json(row);
        }
        catch (error) {
            logger.error({ err: error, sub }, 'Task insert failed');
            res.status(500).json({ error: 'task_store_failed' });
        }
    });
    router.get('/tasks', async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const outcomes = pendingOutcomes(sub);
        try {
            res.json((await (0, task_store_1.listTasks)(pool, sub)).map((row) => withOutcome(row, outcomes)));
        }
        catch (error) {
            logger.error({ err: error, sub }, 'Task list failed');
            res.status(500).json({ error: 'task_store_failed' });
        }
    });
    (0, embodied_task_export_1.registerEmbodiedTaskExportRoutes)(router, { pool, withSub, pendingOutcomes, withOutcome, logger });
    router.get('/tasks/:id', async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const outcomes = pendingOutcomes(sub);
        const row = await (0, task_store_1.getTask)(pool, sub, String(req.params.id)).catch(() => null);
        if (!row) {
            res.status(404).json({ error: 'task_not_found' });
            return;
        }
        res.json(withOutcome(row, outcomes));
    });
    router.post('/tasks/:id/execute', async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
            res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('embodied-execute', 'Executing a physical task'));
            return;
        }
        const row = await (0, task_store_1.getTask)(pool, sub, String(req.params.id)).catch(() => null);
        if (!row) {
            res.status(404).json({ error: 'task_not_found' });
            return;
        }
        if (row.status !== 'draft') {
            res.status(409).json({ error: 'task_not_draft', status: row.status });
            return;
        }
        const s = session(sub);
        await advanceAndSettle(sub, s);
        const rehearsal = (0, engine_1.validatePlan)(s.sim, row.plan);
        if (!rehearsal.ok) {
            res.status(409).json({ error: 'rehearsal_failed', rehearsal });
            return;
        }
        try {
            s.control.execute(row.plan, sub);
        }
        catch (error) {
            res.status(409).json({ error: 'execute_refused', message: error instanceof Error ? error.message : String(error) });
            return;
        }
        s.taskId = row.task_id;
        if (s.latestDraftId === row.task_id)
            s.latestDraftId = null;
        await (0, task_store_1.updateTaskStatus)(pool, sub, row.task_id, 'executing', 0, null).catch((error) => logger.error({ err: error, sub }, 'Task status update failed'));
        await settle(sub, s);
        startTimer(sub, s);
        logger.info({ sub, taskId: row.task_id }, 'Executing a physical task after a fresh rehearsal');
        res.json({ ok: true, taskId: row.task_id, rehearsal, control: controlView(s) });
    });
    router.post('/tasks/:id/abort', async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const s = session(sub);
        if (s.taskId !== String(req.params.id)) {
            res.status(409).json({ error: 'task_not_executing' });
            return;
        }
        s.control.abort(sub);
        // abort() flips the executor to `aborted` itself, so advance() never sees running->aborted: close the task here, as e-stop does.
        if (s.taskId && s.control.executor.state === 'aborted')
            finishTask(sub, s, 'aborted', s.control.executor.stepIndex, s.control.executor.failure);
        await advanceAndSettle(sub, s);
        res.json({ ok: true, control: controlView(s) });
    });
    const controlAction = (action) => async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const s = session(sub);
        await advanceAndSettle(sub, s);
        try {
            s.control[action](sub);
            if (action === 'estop' && s.taskId)
                finishTask(sub, s, 'aborted', s.control.executor.stepIndex, 'e-stop');
            await settle(sub, s);
            res.json({ ok: true, control: controlView(s) });
        }
        catch (error) {
            await settle(sub, s);
            res.status(409).json({ error: `${action}_refused`, message: error instanceof Error ? error.message : String(error), control: controlView(s) });
        }
    };
    router.post('/control/take', controlAction('take'));
    router.post('/control/release', controlAction('release'));
    router.post('/control/estop', controlAction('estop'));
    router.post('/control/reset', controlAction('reset'));
    router.post('/control/command', async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const body = (req.body ?? {});
        const s = session(sub);
        await advanceAndSettle(sub, s);
        try {
            const result = s.control.manual({ nodeId: str(body.nodeId, ''), command: str(body.command, ''), params: (body.params && typeof body.params === 'object' ? body.params : {}) }, sub);
            await settle(sub, s);
            res.json({ ok: true, result, control: controlView(s) });
        }
        catch (error) {
            await settle(sub, s);
            res.status(409).json({ error: 'command_refused', message: error instanceof Error ? error.message : String(error), control: controlView(s) });
        }
    });
    /** Persist what the world produced since the last write (finished task status, step log rows). A GET cannot write on the native kernel, so the surface posts here when a read reports pending writes. */
    router.post('/writes/settle', async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const s = session(sub);
        const before = s.writes.length;
        await advanceAndSettle(sub, s);
        res.json({ ok: s.writes.length === 0, persisted: Math.max(0, before - s.writes.length), pending: s.writes.length, control: controlView(s) });
    });
    router.get('/log', async (req, res) => {
        const sub = withSub(req, res);
        if (!sub)
            return;
        const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
        try {
            res.json(await (0, task_store_1.listLog)(pool, sub, limit));
        }
        catch (error) {
            logger.error({ err: error, sub }, 'Log list failed');
            res.status(500).json({ error: 'task_store_failed' });
        }
    });
    return router;
}
//# sourceMappingURL=embodied-routes.js.map