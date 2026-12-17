import { Router } from 'express';
import type { AuthorizationResourceAdapter } from '@/shared/application-authorization';

interface ShelfContext {
  authorization: { registerResource(resource: string, adapter: AuthorizationResourceAdapter): void };
}

/**
 * @description Register the adapter of the catalog's one resource, `shelf`, while the package activates. The
 * Engineer role's one grant here is `app.open` with scope `own`; nothing in this package is another person's. The
 * manifest declares this factory at the readiness mount, after the store's package-smoke pair, so readiness stays
 * the shared handler and this router adds no address.
 * @param ctx The package context; application authorization must be present.
 * @returns An empty router: every request falls through to the readiness router mounted with it.
 */
export function createShelfRoutes(ctx: ShelfContext): Router {
  if (!ctx.authorization) throw new Error('The engineering shelf requires application authorization');
  ctx.authorization.registerResource('shelf', {
    authorize: async ({ actor, grant, fields }) => actor.isActive && Boolean(actor.sub?.trim()) && Boolean(actor.issuer?.trim())
      && grant.scope === 'own' && fields.length === 0,
  });
  return Router();
}
