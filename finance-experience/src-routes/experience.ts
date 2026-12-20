import { Router } from 'express';
import type { AuthorizationResourceAdapter } from '@/shared/application-authorization';

/** Where the entry sends a person: the Finance application page, owned and served by the finance package. */
export const FINANCE_APPLICATION = '/api/finance/app';

/**
 * The hand-off page. It carries no script and one address: the browser goes to the Finance application page at once,
 * and the accessible >= 44px link is there for a browser that does not follow a refresh.
 */
export const HAND_OFF = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0; url=${FINANCE_APPLICATION}">
<title>Finance</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 24px; font: 16px/1.5 system-ui, -apple-system, sans-serif; }
  main { max-width: 420px; width: 100%; padding: 24px; border: 1px solid currentColor; border-radius: 14px; text-align: center; }
  h1 { margin: 0 0 8px; font-size: 20px; }
  p { margin: 0 0 18px; }
  a { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 0 20px; border-radius: 10px; border: 1px solid currentColor; font-weight: 600; text-decoration: none; color: inherit; }
  a:focus-visible { outline: 3px solid currentColor; outline-offset: 3px; }
</style>
</head>
<body>
<main>
  <h1>Opening Finance</h1>
  <p>Taking you to your Finance workspace.</p>
  <p><a href="${FINANCE_APPLICATION}">Open Finance</a></p>
</main>
</body>
</html>
`;

interface ExperienceContext {
  authorization: { registerResource(resource: string, adapter: AuthorizationResourceAdapter): void };
}

/** Fail-closed own-scope read check for the Finance experience entry resource. */
async function authorizeEntry(params: Parameters<AuthorizationResourceAdapter['authorize']>[0]): Promise<boolean> {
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

/**
 * @description The routes of the Finance entry. Opening it is the only thing the member role allows, so the
 * `application` resource admits an active, identified caller holding an `own` grant and nothing else.
 * @param ctx The package context; application authorization must be present.
 * @returns The router: GET /app answers the hand-off page; GET / answers read-only entry readiness.
 */
export function createExperienceRoutes(ctx: ExperienceContext): Router {
  if (!ctx || !ctx.authorization) throw new Error('The Finance entry requires application authorization');
  ctx.authorization.registerResource('application', { authorize: authorizeEntry });
  const router = Router();
  router.get('/', (_req, res) => {
    res.status(200).json({ ok: true, experience: 'finance-experience', entry: FINANCE_APPLICATION });
  });
  router.get('/app', (_req, res) => {
    // A page, not a redirect: a kernel relays a package's status, body and content type and no other header.
    res.status(200).type('html').send(HAND_OFF);
  });
  return router;
}
