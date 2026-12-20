
export type LifeCategory = 'Watch & Listen' | 'Food & Errands' | 'Getting Around' | 'Money & Labs';
export type LifeReadiness = 'ready' | 'partial' | 'connection-needed' | 'harness-needed';

export interface LifeAppEntry {
  slug: string;
  toolName: string;
  label: string;
  category: LifeCategory;
  readiness: LifeReadiness;
  readinessLabel: string;
  summary: string;
  openPath: string;
  iframeUrl: string;
}

export interface LifeDeskFilter {
  category: string;
  readiness: 'all' | LifeReadiness;
  q: string;
}

export interface LifeReadinessCounts {
  ready: number;
  partial: number;
  'connection-needed': number;
  'harness-needed': number;
}

export interface LifeSummaryPayload {
  total: number;
  byReadiness: LifeReadinessCounts;
  byCategory: Array<{ category: LifeCategory; count: number }>;
}

export interface LifeDirectoryJsonPayload {
  schema: 'oshal.life.directory.v1';
  exportedAt: string;
  filter: {
    category: string | null;
    readiness: 'all' | LifeReadiness;
    q: string | null;
  };
  summary: LifeSummaryPayload;
  apps: Array<{
    slug: string;
    label: string;
    category: LifeCategory;
    readiness: LifeReadiness;
    readinessLabel: string;
    summary: string;
    openPath: string;
  }>;
}

export const LIFE_DIRECTORY_SCHEMA = 'oshal.life.directory.v1';
export const LIFE_SUMMARY_SCHEMA = 'oshal.life.summary.v1';
export const CALLER_OVERRIDE_HEADERS = [
  'x-oshal-tenant-id',
  'x-tenant-id',
  'x-oshal-owner',
  'x-oshal-principal-id',
  'x-oshal-user-sub',
  'x-user-sub',
  'x-owner-sub',
  'x-forwarded-user',
  'x-act-as',
] as const;

/** @description Return the first present caller-override header name if the client attempted to spoof identity or tenant scope. */
export function findCallerOverrideHeader(headers: Record<string, unknown> | undefined): string | null {
  if (!headers || typeof headers !== 'object') return null;
  const lowered = new Map<string, unknown>();
  for (const [key, val] of Object.entries(headers)) lowered.set(key.toLowerCase(), val);
  for (const forbidden of CALLER_OVERRIDE_HEADERS) {
    const val = lowered.get(forbidden);
    if (typeof val === 'string' && val.trim().length > 0) return forbidden;
    if (Array.isArray(val) && val.some((entry) => typeof entry === 'string' && entry.trim().length > 0)) {
      return forbidden;
    }
  }
  return null;
}

export const LIFE_CATEGORIES: readonly LifeCategory[] = Object.freeze([
  'Watch & Listen',
  'Food & Errands',
  'Getting Around',
  'Money & Labs',
]);

export const LIFE_APPS: readonly LifeAppEntry[] = Object.freeze([
  {
    slug: 'movies',
    toolName: 'life-movies',
    label: 'Movies & TV',
    category: 'Watch & Listen',
    readiness: 'connection-needed',
    readinessLabel: 'Needs a connection first',
    summary: 'Browse movies, TV shows, and your watchlist. Requires a TMDB key on the Connections page.',
    openPath: '/cockpit/?app=movies',
    iframeUrl: '/api/movies/app',
  },
  {
    slug: 'spotify',
    toolName: 'life-spotify',
    label: 'Music',
    category: 'Watch & Listen',
    readiness: 'connection-needed',
    readinessLabel: 'Needs a connection first',
    summary: 'Search playlists, artists, and playback controls. Requires your Spotify account on the Connections page.',
    openPath: '/cockpit/?app=spotify',
    iframeUrl: '/api/spotify/app',
  },
  {
    slug: 'eats',
    toolName: 'life-eats',
    label: 'Order Food',
    category: 'Food & Errands',
    readiness: 'partial',
    readinessLabel: 'Concierge works right away',
    summary: 'The Eats concierge and saved allergy notes work right away; restaurant search and checkout need an Uber Eats rail.',
    openPath: '/cockpit/?app=eats',
    iframeUrl: '/api/eats/app',
  },
  {
    slug: 'rides',
    toolName: 'life-rides',
    label: 'Get a Ride',
    category: 'Getting Around',
    readiness: 'ready',
    readinessLabel: 'Works right away',
    summary: 'Map, location pins, destination picks, distance, and modelled fares work right away; booking hand-off needs an Uber rail.',
    openPath: '/cockpit/?app=rides',
    iframeUrl: '/api/rides/app',
  },
  {
    slug: 'purchasing',
    toolName: 'life-shopping',
    label: 'Shopping',
    category: 'Food & Errands',
    readiness: 'partial',
    readinessLabel: 'Concierge works right away',
    summary: 'Your shopping list and concierge work right away; live product search and deals need a Walmart rail.',
    openPath: '/cockpit/?app=purchasing',
    iframeUrl: '/api/purchasing/chat',
  },
  {
    slug: 'travel',
    toolName: 'life-travel',
    label: 'Travel',
    category: 'Getting Around',
    readiness: 'partial',
    readinessLabel: 'Concierge works right away',
    summary: 'Trip planning and the Travel concierge work right away; live flight, hotel, and car search need a Duffel rail.',
    openPath: '/cockpit/?app=travel',
    iframeUrl: '/api/travel/app',
  },
  {
    slug: 'payments',
    toolName: 'life-payments',
    label: 'Payments',
    category: 'Money & Labs',
    readiness: 'connection-needed',
    readinessLabel: 'Needs a connection first',
    summary: 'Review Stripe payment activity and billing links. Requires your Stripe key on the Connections page.',
    openPath: '/cockpit/?app=payments',
    iframeUrl: '/api/payments/',
  },
  {
    slug: 'bake-off',
    toolName: 'life-bakeoff',
    label: 'AI Bake-Off',
    category: 'Money & Labs',
    readiness: 'harness-needed',
    readinessLabel: 'Needs multi-harness bots',
    summary: 'Compare prompts across distinct model harnesses. Needs bots declaring separate harnesses; otherwise reports Not available here.',
    openPath: '/cockpit/?app=bake-off',
    iframeUrl: '/api/bake-off/',
  },
]);

const FILTER_KEYS = new Set(['category', 'readiness', 'q']);
const VALID_READINESS = new Set(['all', 'ready', 'partial', 'connection-needed', 'harness-needed']);

/** @description Escape an RFC 4180 CSV cell and neutralize leading whitespace/NUL spreadsheet formula characters. */
export function csvCell(value: unknown): string {
  let text = String(value ?? '').replace(/\0/g, '');
  if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** @description Parse and validate optional Life Desk filter query parameters. */
export function parseDeskFilter(query: Record<string, unknown>): LifeDeskFilter {
  for (const key of Object.keys(query || {})) {
    if (!FILTER_KEYS.has(key)) throw new Error('invalid_life_filter');
  }
  const bound = (raw: unknown, max: number): string => {
    if (raw == null || raw === '') return '';
    if (typeof raw !== 'string' || raw.length > max) throw new Error('invalid_life_filter');
    return raw.trim();
  };
  const readinessRaw = (bound(query?.readiness, 32) || 'all').toLowerCase();
  if (!VALID_READINESS.has(readinessRaw)) throw new Error('invalid_life_filter');
  return {
    category: bound(query?.category, 60),
    readiness: readinessRaw as LifeDeskFilter['readiness'],
    q: bound(query?.q, 120),
  };
}

/** @description Filter Life apps by category, readiness bucket, and keyword query. */
export function filterLifeApps(apps: readonly LifeAppEntry[], filter: Partial<LifeDeskFilter> = {}): LifeAppEntry[] {
  const category = String(filter.category || '').trim().toLowerCase();
  const readiness = filter.readiness || 'all';
  const q = String(filter.q || '').trim().toLowerCase();
  return (apps || []).filter((app) => {
    if (category && app.category.toLowerCase() !== category) return false;
    if (readiness !== 'all' && app.readiness !== readiness) return false;
    if (!q) return true;
    const hay = [app.label, app.slug, app.category, app.readinessLabel, app.summary].join(' ').toLowerCase();
    return hay.includes(q);
  });
}

/** @description Serialize filtered Life directory entries into formula-safe RFC 4180 CSV. */
export function lifeDirectoryToCsv(apps: readonly LifeAppEntry[]): string {
  const lines = ['App,Category,Readiness,What Works & Requirements,Open Path'];
  for (const app of apps || []) {
    lines.push([
      csvCell(app.label),
      csvCell(app.category),
      csvCell(app.readinessLabel),
      csvCell(app.summary),
      csvCell(app.openPath),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** @description Aggregate Life app counts by readiness bucket and category. */
export function summarizeLifeApps(apps: readonly LifeAppEntry[]): LifeSummaryPayload {
  const byReadiness: LifeReadinessCounts = {
    ready: 0,
    partial: 0,
    'connection-needed': 0,
    'harness-needed': 0,
  };
  const catCounts = new Map<LifeCategory, number>(LIFE_CATEGORIES.map((c) => [c, 0]));
  for (const app of apps || []) {
    byReadiness[app.readiness] += 1;
    catCounts.set(app.category, (catCounts.get(app.category) || 0) + 1);
  }
  return {
    total: (apps || []).length,
    byReadiness,
    byCategory: LIFE_CATEGORIES.map((category) => ({ category, count: catCounts.get(category) || 0 })),
  };
}

/** @description Build a credential-free allowlisted JSON directory export over filtered Life apps. */
export function buildLifeDirectoryJson(
  apps: readonly LifeAppEntry[],
  filter: Partial<LifeDeskFilter> = {},
  exportedAt?: string,
): LifeDirectoryJsonPayload {
  const safeApps = (apps || []).map((app) => ({
    slug: app.slug,
    label: app.label,
    category: app.category,
    readiness: app.readiness,
    readinessLabel: app.readinessLabel,
    summary: app.summary,
    openPath: app.openPath,
  }));
  return {
    schema: LIFE_DIRECTORY_SCHEMA,
    exportedAt: exportedAt || new Date().toISOString(),
    filter: {
      category: filter.category || null,
      readiness: filter.readiness || 'all',
      q: filter.q || null,
    },
    summary: summarizeLifeApps(apps),
    apps: safeApps,
  };
}

/** @description Serialize filtered Life directory entries into a clean Markdown directory with honest setup notes. */
export function lifeDirectoryToMarkdown(
  apps: readonly LifeAppEntry[],
  filter: Partial<LifeDeskFilter> = {},
): string {
  const list = apps || [];
  const summary = summarizeLifeApps(list);
  const lines = [
    '# Life Directory',
    '',
    `- **Schema:** \`${LIFE_DIRECTORY_SCHEMA}\``,
    `- **Matching apps:** ${summary.total}`,
    `- **Readiness:** ${summary.byReadiness.ready} ready, ${summary.byReadiness.partial} partial, ${summary.byReadiness['connection-needed']} connection needed, ${summary.byReadiness['harness-needed']} harness needed`,
  ];
  if (filter.category || (filter.readiness && filter.readiness !== 'all') || filter.q) {
    const active = [
      filter.category ? `category=${filter.category}` : '',
      filter.readiness && filter.readiness !== 'all' ? `readiness=${filter.readiness}` : '',
      filter.q ? `q=${filter.q}` : '',
    ].filter(Boolean);
    lines.push(`- **Filter:** ${active.join(', ')}`);
  }
  lines.push('');
  if (!list.length) {
    lines.push('_No Life applications match the current filter._', '');
    return lines.join('\n');
  }
  for (const app of list) {
    lines.push(`## ${app.label} (\`${app.slug}\`)`);
    lines.push(`- **Category:** ${app.category} | **Readiness:** ${app.readinessLabel}`);
    lines.push(`- **Open:** \`${app.openPath}\``);
    lines.push(`- ${app.summary}`);
    lines.push('');
  }
  return lines.join('\n');
}
