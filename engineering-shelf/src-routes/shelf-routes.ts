import { Router } from 'express';
import type { AuthorizationResourceAdapter } from '@/shared/application-authorization';

const MAX_IDENTITY_LEN = 256;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export const CALLER_OVERRIDE_HEADERS: readonly string[] = Object.freeze([
  'x-user-id',
  'x-forwarded-user',
  'x-remote-user',
  'x-auth-user',
  'x-oshal-user',
  'x-oshal-user-id',
  'x-oshal-actor',
  'x-oshal-tenant',
  'x-oshal-tenant-id',
  'x-tenant-id',
  'x-actor-id',
  'x-impersonate-user',
  'x-caller-id',
]);

const OVERRIDE_HEADER_SET = new Set<string>(CALLER_OVERRIDE_HEADERS);

interface ShelfContext {
  authorization?: { registerResource?: (resource: string, adapter: AuthorizationResourceAdapter) => void };
}

interface ShelfAuthInput {
  actor?: {
    isActive?: unknown;
    sub?: unknown;
    issuer?: unknown;
    state?: unknown;
    kind?: unknown;
    revoked?: unknown;
    disabled?: unknown;
  } | null;
  grant?: { scope?: unknown; permission?: unknown; resource?: unknown } | null;
  resource?: unknown;
  fields?: unknown;
  headers?: Record<string, unknown> | null;
}

/**
 * @description Check that an identity token (subject or issuer) is a bounded, trimmed, control-character-free string.
 * @param value - Candidate identity string.
 * @returns True only for safe, non-empty, bounded tokens.
 */
export function isSafeIdentityToken(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value.length === 0 || value.length > MAX_IDENTITY_LEN) return false;
  if (value !== value.trim()) return false;
  return !CONTROL_CHARS.test(value);
}

/**
 * @description Detect whether a headers map contains any disallowed caller-identity or tenant override header.
 * @param headers - Optional HTTP headers dictionary.
 * @returns True when any override header is present with a non-null value.
 */
export function hasCallerOverrideHeader(headers: unknown): boolean {
  if (!headers || typeof headers !== 'object') return false;
  const map = headers as Record<string, unknown>;
  for (const key of Object.keys(map)) {
    if (OVERRIDE_HEADER_SET.has(key.toLowerCase()) && map[key] != null) return true;
  }
  return false;
}

/**
 * @description Fail-closed resource authorization check for the `shelf` resource: admits only an active,
 * identified person caller with safe bounded subject/issuer tokens, no caller-override headers, holding an
 * `own` grant for `shelf`/`app.open` with zero field selections.
 * @param input - Authorization decision context supplied by the host runtime.
 * @returns True only when every required invariant holds; false for any missing, spoofed, or malformed input.
 */
export function authorizeShelfAccess(input: ShelfAuthInput | null | undefined): boolean {
  if (!input || typeof input !== 'object') return false;
  if (hasCallerOverrideHeader(input.headers)) return false;
  const actor = input.actor;
  const grant = input.grant;
  if (!actor || typeof actor !== 'object' || !grant || typeof grant !== 'object') return false;
  if (actor.isActive !== true || actor.revoked === true || actor.disabled === true) return false;
  if (actor.state !== undefined && actor.state !== 'active') return false;
  if (actor.kind !== undefined && actor.kind !== 'person') return false;
  if (!isSafeIdentityToken(actor.sub) || !isSafeIdentityToken(actor.issuer)) return false;
  if (grant.scope !== 'own') return false;
  if (grant.permission !== undefined && grant.permission !== 'app.open') return false;
  if (grant.resource !== undefined && grant.resource !== 'shelf') return false;
  if (input.resource !== undefined && input.resource !== 'shelf') return false;
  return Array.isArray(input.fields) && input.fields.length === 0;
}

/**
 * @description Register the adapter of the catalog's one resource, `shelf`, while the package activates. The
 * Engineer role's one grant here is `app.open` with scope `own`; nothing in this package is another person's. The
 * manifest declares this factory at the readiness mount, after the store's package-smoke pair, so readiness stays
 * the shared handler and this router adds no address.
 * @param ctx The package context; application authorization must be present.
 * @returns An empty router: every request falls through to the readiness router mounted with it.
 */
export function createShelfRoutes(ctx: ShelfContext | null | undefined): Router {
  if (!ctx || !ctx.authorization || typeof ctx.authorization.registerResource !== 'function') {
    throw new Error('The engineering shelf requires application authorization');
  }
  ctx.authorization.registerResource('shelf', {
    authorize: async (input) => authorizeShelfAccess(input as ShelfAuthInput),
  });
  return Router();
}
