/**
 *
 * @module trading-paper-routes
 */

/**
 * @description The admitted caller's subject, never read from a header or a body.
 * @param req - Request.
 * @returns The subject, or null.
 */
export function callerOf(req: unknown): string | null;
