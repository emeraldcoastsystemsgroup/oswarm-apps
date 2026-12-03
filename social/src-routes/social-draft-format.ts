/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Share the composer’s network names and bounded X rewrite across authoring routes.
 */

const NETWORKS = { linkedin: 'LinkedIn', twitter: 'X/Twitter', facebook: 'Facebook' } as const;
type Network = keyof typeof NETWORKS;

export const X_LIMIT = 280;

export function draftNetwork(target: unknown): Network {
  const network = String(target ?? '').toLowerCase();
  if (network === 'x' || network === 'twitter') return 'twitter';
  return network === 'facebook' ? 'facebook' : 'linkedin';
}

export function networkName(network: Network): string {
  return NETWORKS[network];
}

export async function writeWithinXLimit(write: (prompt: string) => Promise<string>, prompt: string) {
  let draft = String((await write(prompt)) || '').trim();
  for (let attempt = 0; attempt < 2 && draft.length > X_LIMIT; attempt += 1) {
    const shorter = String((await write([
      `This X post is ${draft.length} characters; X allows at most ${X_LIMIT}.`,
      `Rewrite it in at most ${X_LIMIT - 20} characters, keeping its message, hook and exact source link if present.`,
      'Output ONLY the post text — no preamble, no quotes.',
      '',
      draft,
    ].join('\n'))) || '').trim();
    if (shorter) draft = shorter;
  }
  return draft.length > X_LIMIT ? { draft, tooLong: { length: draft.length, max: X_LIMIT } } : { draft };
}
