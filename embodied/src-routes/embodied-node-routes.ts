
import { Router, type Request, type Response } from 'express';
import { createChildLogger } from '@/shared/logger';
import type { AppContext } from '@/app/composition/app-context';
import path from 'node:path';
import { engineBuildHash } from './engine/physics/build-hash';
import { DroneNodeFleet, NodeValidationError, sharedNodeFleet } from './engine/node/node-fleet';
import { callerSub } from './embodied-routes';

const logger = createChildLogger({ module: 'embodied-node-routes' });

/**
 * @description The node id the request's device credential is bound to (stamped by core's PAT middleware, ADR-175).
 * @param req - The request.
 * @returns The bound clientId, or null when the request carries no device credential.
 */
function boundNodeId(req: Request): string | null {
  const id = (req as Request & { oshalNodeToken?: { clientId?: unknown } }).oshalNodeToken?.clientId;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

/** @description Spec overrides. */
export interface EmbodiedNodeRouteOpts {
  /** Wall clock, for deterministic staleness in specs. */
  now?: () => number;
  /** The fleet to feed; default the process-wide one the world routes read. */
  fleet?: DroneNodeFleet;
}

/**
 * @description Build the `/api/embodied/nodes` router. The manifest mounts it with `auth: node` (ADR-175): core admits only a
 * device-bound node credential here and stamps `req.oshalNodeToken`; the owner arrives as the verified principal. It must
 * not be mounted anywhere else.
 * @param ctx - The per-package AppContext (`appPackageDir` is read for the engine tree hash).
 * @param opts - Spec overrides.
 * @returns The composed router.
 */
export function createEmbodiedNodeRoutes(ctx: AppContext, opts: EmbodiedNodeRouteOpts = {}): Router {
  const now = opts.now ?? (() => Date.now());
  const fleet = opts.fleet ?? sharedNodeFleet();
  const expectedBuildHash = engineBuildHash(path.join(ctx.appPackageDir ?? process.cwd(), 'engine'));
  const router = Router();

  router.post('/heartbeat', (req: Request, res: Response) => {
    const bound = boundNodeId(req);
    const declared = req.body && typeof req.body === 'object' ? (req.body as { nodeId?: unknown }).nodeId : undefined;
    if (!bound || declared !== bound) {
      logger.warn({ bound, declared: typeof declared === 'string' ? declared.slice(0, 64) : null }, 'Refused a heartbeat for a node its credential does not name');
      res.status(403).json({ error: 'node_binding_mismatch', message: 'A heartbeat speaks only for the device its credential was enrolled for.' });
      return;
    }
    try {
      const r = fleet.ingest(req.body, now(), callerSub(req));
      res.json({ ok: true, ...r });
    } catch (error) {
      if (error instanceof NodeValidationError) { res.status(400).json({ error: 'invalid_heartbeat', message: error.message }); return; }
      logger.error({ err: error }, 'Node heartbeat ingest failed');
      res.status(500).json({ error: 'heartbeat_failed' });
    }
  });

  router.get('/', (req: Request, res: Response) => {
    res.json({ nodes: fleet.list(now(), expectedBuildHash, callerSub(req)), expectedBuildHash });
  });

  return router;
}
