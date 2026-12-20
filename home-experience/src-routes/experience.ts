import fs from 'node:fs';
import path from 'node:path';
import { Router, type RequestHandler } from 'express';
import type { AuthorizationResourceAdapter } from '@/shared/application-authorization';

/** @description Activation context containing the owned package root and resource authorization registration. */
interface ExperienceContext {
  appPackageDir: string;
  authorization: { registerResource(resource: string, adapter: AuthorizationResourceAdapter): void };
}

/** Fail-closed own-scope read check for the Home experience application resource. */
async function authorizeHome(params: Parameters<AuthorizationResourceAdapter['authorize']>[0]): Promise<boolean> {
  const actor = params?.actor;
  const grant = params?.grant;
  const fields = params?.fields;
  return Boolean(
    actor && actor.isActive === true
    && typeof actor.sub === 'string' && actor.sub.trim()
    && typeof actor.issuer === 'string' && actor.issuer.trim()
    && grant && grant.scope === 'own'
    && Array.isArray(fields) && fields.length === 0,
  );
}

/** @description Mount only the declared Home entry, readiness root, and assets; grants and business records are outside this package.
 * @param ctx Trusted package context, including its activation-only authorization port.
 * @returns The package router. */
export function createExperienceRoutes(ctx: ExperienceContext): Router {
  if (!ctx || !ctx.authorization || !ctx.appPackageDir) throw new Error('Home requires experience hosting and application authorization');
  ctx.authorization.registerResource('application', { authorize: authorizeHome });
  const root = fs.realpathSync(path.join(ctx.appPackageDir, 'ui'));
  const router = Router();
  const send = (filename: string): RequestHandler => (_req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    try {
      const file = fs.realpathSync(path.join(root, filename));
      if (!file.startsWith(root + path.sep) || !fs.statSync(file).isFile()) throw new Error('Asset unavailable');
      res.sendFile(file, error => { if (error && !res.headersSent) res.status(503).json({ error: 'experience_asset_unavailable' }); });
    } catch { res.status(503).json({ error: 'experience_asset_unavailable' }); }
  };
  router.get('/', (_req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.status(200).json({ ok: true, experience: 'home-experience', entry: '/api/home-experience/app' });
  });
  router.get('/app', send('index.html'));
  router.get('/assets/config.js', send('config.js'));
  router.get('/assets/home-attention.js', send('home-attention.js'));
  router.get('/assets/homebase.css', send('homebase.css'));
  return router;
}
