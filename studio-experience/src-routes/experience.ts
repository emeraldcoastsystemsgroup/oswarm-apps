import fs from 'node:fs';
import path from 'node:path';
import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import type { AuthorizationResourceAdapter } from '@/shared/application-authorization';

const PACKAGE_NAME = 'studio-experience';
const ENTRY_PATH = '/api/studio-experience/app';
const MAX_MANIFEST_BYTES = 128 * 1024;
const MAX_ASSET_BYTES = 512 * 1024;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const VERSION_TOKEN_RE = /^[A-Za-z0-9._-]{1,64}$/;
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

export const CALLER_OVERRIDE_HEADERS: readonly string[] = Object.freeze([
  'x-oshal-owner',
  'x-owner',
  'x-owner-sub',
  'x-user-sub',
  'x-caller-sub',
  'x-actor-sub',
  'x-forwarded-user',
  'x-impersonate-user',
  'x-tenant-owner',
  'x-user-id',
  'x-remote-user',
  'x-auth-user',
]);

const EMPTY_QUERY_KEYS = new Set<string>();
const ASSET_QUERY_KEYS = new Set<string>(['v']);
const APP_QUERY_KEYS = new Set<string>(['preset', 'skin', 'audience', 'embedded', 'embed', 'theme', 'v']);

interface AssetSpec {
  routePath: string;
  filename: string;
  contentType: string;
  allowedQuery: Set<string>;
  isAsset: boolean;
}

const DECLARED_ASSETS: readonly AssetSpec[] = [
  { routePath: '/app', filename: 'index.html', contentType: 'text/html; charset=utf-8', allowedQuery: APP_QUERY_KEYS, isAsset: false },
  { routePath: '/assets/config.js', filename: 'config.js', contentType: 'application/javascript; charset=utf-8', allowedQuery: ASSET_QUERY_KEYS, isAsset: true },
  { routePath: '/assets/styles.css', filename: 'styles.css', contentType: 'text/css; charset=utf-8', allowedQuery: ASSET_QUERY_KEYS, isAsset: true },
  { routePath: '/assets/full-swarm.css', filename: 'full-swarm.css', contentType: 'text/css; charset=utf-8', allowedQuery: ASSET_QUERY_KEYS, isAsset: true },
];

/** @description Activation context containing the owned package root and resource authorization registration. */
interface ExperienceContext {
  appPackageDir?: string;
  authorization?: { registerResource?: (resource: string, adapter: AuthorizationResourceAdapter) => void };
}

interface ExperienceAuthInput {
  actor?: { isActive?: unknown; sub?: unknown; issuer?: unknown } | null;
  grant?: { scope?: unknown } | null;
  fields?: unknown;
}

/**
 * @description Fail-closed authorization check for the experience `application` resource: admits only an active,
 * identified caller (non-empty string subject and issuer) holding an `own` grant with zero field selections.
 * @param input - Authorization decision context from the host runtime.
 * @returns True only when every invariant holds; false for any nullish or malformed input.
 */
export function authorizeExperienceAccess(input: ExperienceAuthInput | null | undefined): boolean {
  if (!input || typeof input !== 'object') return false;
  const actor = input.actor;
  const grant = input.grant;
  if (!actor || typeof actor !== 'object' || !grant || typeof grant !== 'object') return false;
  if (actor.isActive !== true) return false;
  if (typeof actor.sub !== 'string' || actor.sub.trim().length === 0) return false;
  if (typeof actor.issuer !== 'string' || actor.issuer.trim().length === 0) return false;
  if (grant.scope !== 'own') return false;
  return Array.isArray(input.fields) && input.fields.length === 0;
}

/** Return the first non-empty canonical caller-override header name, if present. */
export function findCallerOverrideHeader(headers: Record<string, unknown> | undefined): string | null {
  if (!headers || typeof headers !== 'object') return null;
  for (const name of CALLER_OVERRIDE_HEADERS) {
    const raw = headers[name];
    if (typeof raw === 'string' && raw.trim().length > 0) return name;
    if (Array.isArray(raw) && raw.some((entry) => typeof entry === 'string' && entry.trim().length > 0)) return name;
  }
  return null;
}

/** Emit a JSON payload with private no-store, nosniff, exact UTF-8 Content-Length, and empty-body HEAD parity. */
function sendNoStoreJson(
  req: Request,
  res: Response,
  status: number,
  payload: Record<string, unknown>,
  allow?: string,
): void {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.set('Cache-Control', 'private, no-store');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Type', 'application/json; charset=utf-8');
  res.set('Content-Length', String(body.byteLength));
  if (allow) res.set('Allow', allow);
  if (req.method === 'HEAD') {
    res.status(status).end();
    return;
  }
  res.status(status).send(body);
}

/** Validate req.query strictly against an explicit key allowlist and reject array/object pollution. */
function validateQuery(query: Record<string, unknown> | undefined, allowedKeys: Set<string>, isAsset: boolean): boolean {
  if (!query || typeof query !== 'object') return true;
  for (const key of Object.keys(query)) {
    if (!allowedKeys.has(key)) return false;
    const value = query[key];
    if (typeof value !== 'string') return false;
    if (value.length > 128 || CONTROL_CHAR_RE.test(value)) return false;
    if ((isAsset || key === 'v') && value.length > 0 && !VERSION_TOKEN_RE.test(value)) return false;
  }
  return true;
}

/** Resolve and read one bounded regular file strictly contained beneath its real root directory. */
function readContainedFile(rootDir: string, filename: string, maxBytes: number): Buffer {
  const resolved = fs.realpathSync(path.join(rootDir, filename));
  if (!resolved.startsWith(rootDir + path.sep)) throw new Error('Path escapes root');
  const stat = fs.statSync(resolved);
  if (!stat.isFile() || stat.size === 0 || stat.size > maxBytes) throw new Error('File invalid');
  return fs.readFileSync(resolved);
}

/** Parse one plain top-level manifest scalar without accepting aliases or interpolation. */
function manifestScalar(source: string, key: 'name' | 'version'): string {
  const match = source.match(new RegExp(`^${key}:\\s*([^#\\r\\n]+)`, 'm'));
  return String(match?.[1] || '').trim().replace(/^(['"])(.*)\1$/, '$2');
}

/** Verify package manifest and every declared Studio UI asset beneath their real roots. */
function readVerifiedReadiness(packageRoot: string, uiRoot: string): Record<string, unknown> {
  const manifest = readContainedFile(packageRoot, 'oshal-app.yaml', MAX_MANIFEST_BYTES).toString('utf8');
  const name = manifestScalar(manifest, 'name');
  const version = manifestScalar(manifest, 'version');
  if (name !== PACKAGE_NAME || !SEMVER_RE.test(version)) throw new Error('Invalid package manifest');
  for (const spec of DECLARED_ASSETS) {
    readContainedFile(uiRoot, spec.filename, MAX_ASSET_BYTES);
  }
  return {
    status: 'ready',
    ok: true,
    experience: PACKAGE_NAME,
    version,
    entry: ENTRY_PATH,
    assets: DECLARED_ASSETS.filter((spec) => spec.isAsset).map((spec) => spec.routePath),
  };
}

/** Build a GET/HEAD handler for one declared experience asset with exact Content-Length parity. */
function createAssetHandler(uiRoot: string, spec: AssetSpec): RequestHandler {
  return (req, res) => {
    if (!validateQuery(req.query as Record<string, unknown>, spec.allowedQuery, spec.isAsset)) {
      sendNoStoreJson(req, res, 400, { error: 'invalid_query' });
      return;
    }
    try {
      const body = readContainedFile(uiRoot, spec.filename, MAX_ASSET_BYTES);
      res.set('Cache-Control', 'private, no-store');
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Content-Type', spec.contentType);
      res.set('Content-Length', String(body.byteLength));
      if (req.method === 'HEAD') {
        res.status(200).end();
        return;
      }
      res.status(200).send(body);
    } catch {
      sendNoStoreJson(req, res, 503, { error: 'experience_asset_unavailable' });
    }
  };
}

/** Build the fail-closed GET/HEAD readiness root handler (`/`). */
function createReadinessHandler(packageRoot: string, uiRoot: string): RequestHandler {
  return (req, res) => {
    if (!validateQuery(req.query as Record<string, unknown>, EMPTY_QUERY_KEYS, false)) {
      sendNoStoreJson(req, res, 400, { error: 'invalid_query' });
      return;
    }
    try {
      const readiness = readVerifiedReadiness(packageRoot, uiRoot);
      sendNoStoreJson(req, res, 200, readiness);
    } catch {
      sendNoStoreJson(req, res, 503, { status: 'unavailable', error: 'experience_readiness_unavailable' });
    }
  };
}

/** Middleware refusing any canonical caller-identity override header with 403. */
function rejectCallerOverride(req: Request, res: Response, next: NextFunction): void {
  const overrideHeader = findCallerOverrideHeader(req.headers as Record<string, unknown>);
  if (overrideHeader) {
    sendNoStoreJson(req, res, 403, { error: 'caller_override_refused', header: overrideHeader });
    return;
  }
  next();
}

const DECLARED_PATHS = new Set<string>(['/', ...DECLARED_ASSETS.map((spec) => spec.routePath)]);

/** Emit RFC-9110 405 on declared read-only paths and 404 on undeclared paths. */
function handleUnmatched(req: Request, res: Response): void {
  if (DECLARED_PATHS.has(req.path)) {
    sendNoStoreJson(req, res, 405, { error: 'method_not_allowed', allowed: ['GET', 'HEAD'] }, 'GET, HEAD');
    return;
  }
  sendNoStoreJson(req, res, 404, { error: 'experience_route_not_found' });
}

/** @description Mount only the declared Studio readiness root, entry, and assets; grants and business records are outside this package.
 * @param ctx Trusted package context, including its activation-only authorization port.
 * @returns The package router. */
export function createExperienceRoutes(ctx: ExperienceContext | null | undefined): Router {
  if (!ctx || !ctx.authorization || typeof ctx.authorization.registerResource !== 'function'
    || typeof ctx.appPackageDir !== 'string' || ctx.appPackageDir.trim().length === 0) {
    throw new Error('Studio requires experience hosting and application authorization');
  }
  ctx.authorization.registerResource('application', {
    authorize: async (input) => authorizeExperienceAccess(input as ExperienceAuthInput),
  });
  const packageRoot = fs.realpathSync(ctx.appPackageDir);
  const uiRoot = fs.realpathSync(path.join(packageRoot, 'ui'));
  if (!uiRoot.startsWith(packageRoot + path.sep)) throw new Error('Studio UI root escapes package root');
  const router = Router();
  router.use(rejectCallerOverride);
  const readinessHandler = createReadinessHandler(packageRoot, uiRoot);
  router.get('/', readinessHandler);
  router.head('/', readinessHandler);
  for (const spec of DECLARED_ASSETS) {
    const assetHandler = createAssetHandler(uiRoot, spec);
    router.get(spec.routePath, assetHandler);
    router.head(spec.routePath, assetHandler);
  }
  router.use(handleUnmatched);
  return router;
}
