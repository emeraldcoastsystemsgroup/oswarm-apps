/**
 * -----------------------------------------------------------------------------
 * @module identity-inventory-export
 */

const FORMULA_LEAD = /^[\s\u0000]*[=+\-@\t\r]/;
const ALLOWED_KEYS = new Set(['status', 'scope', 'q']);
const VALID_STATUS = new Set(['all', 'needs-attention', 'expiring', 'healthy']);
const VALID_SCOPE = new Set(['all', 'personal', 'shared']);
const MAX_Q_LEN = 100;
const EMAIL_RE = /^([^@\s]+)@([a-z0-9.-]+\.[a-z]{2,})$/i;
export const INVENTORY_EXPORT_SCHEMA = 'oshal.identity.connections.v1';
export const INVENTORY_SUMMARY_SCHEMA = 'oshal.identity.summary.v1';
export const CALLER_OVERRIDE_HEADERS = [
  'x-oshal-user-sub',
  'x-user-sub',
  'x-owner-sub',
  'x-forwarded-user',
  'x-tenant-id',
  'x-act-as',
] as const;

export interface InventoryExportInput {
  provider: string;
  label: string | null;
  account: string | null;
  shared: boolean;
  isDefault: boolean;
  expiry: string | null;
  refreshable: boolean;
  expired: boolean;
  expiring: boolean;
}

export interface InventoryExportFilter {
  status: string;
  scope: string;
  q: string;
}

export type ParsedInventoryExportQuery =
  | { ok: true; filter: InventoryExportFilter }
  | { ok: false; error: string };

export interface ExportedConnection {
  provider: string;
  label: string;
  accountDomain: string;
  scope: 'personal' | 'shared';
  isDefault: boolean;
  status: 'needs-attention' | 'expiring' | 'healthy';
  refreshable: boolean;
  expiry: string;
}

export interface InventoryJsonExport {
  schema: 'oshal.identity.connections.v1';
  exported: 'oshal.identity.connections';
  redacted: true;
  filter: InventoryExportFilter;
  total: number;
  matched: number;
  summary: {
    healthy: number;
    expiring: number;
    needsAttention: number;
  };
  connections: ExportedConnection[];
}

export interface InventorySummaryExport {
  schema: 'oshal.identity.summary.v1';
  redacted: true;
  filter: InventoryExportFilter;
  total: number;
  matched: number;
  summary: {
    healthy: number;
    expiring: number;
    needsAttention: number;
    personal: number;
    shared: number;
    providers: number;
  };
}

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

/** @description Escape one CSV cell per RFC 4180 and neutralize spreadsheet formula prefixes. */
export function csvCell(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_LEAD.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function singleQueryString(raw: unknown): string | null {
  if (raw === undefined || raw === null) return '';
  if (typeof raw === 'string') return raw;
  return null;
}

/** @description Validate allowlisted inventory-export query parameters fail-closed. */
export function parseInventoryExportQuery(
  query: Record<string, unknown> | undefined,
): ParsedInventoryExportQuery {
  const input = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(input)) {
    if (!ALLOWED_KEYS.has(key)) return { ok: false, error: `Unknown query parameter: ${key}` };
  }
  const rawStatus = singleQueryString(input.status);
  const rawScope = singleQueryString(input.scope);
  const rawQ = singleQueryString(input.q);
  if (rawStatus === null || rawScope === null || rawQ === null) {
    return { ok: false, error: 'Query parameters must be single strings.' };
  }
  const status = rawStatus.trim().toLowerCase() || 'all';
  const scope = rawScope.trim().toLowerCase() || 'all';
  const q = rawQ.trim();
  if (!VALID_STATUS.has(status)) return { ok: false, error: `Invalid status filter: ${status}` };
  if (!VALID_SCOPE.has(scope)) return { ok: false, error: `Invalid scope filter: ${scope}` };
  if (q.length > MAX_Q_LEN) return { ok: false, error: `Search query must be ${MAX_Q_LEN} characters or fewer.` };
  return { ok: true, filter: { status, scope, q } };
}

function extractDomain(raw: string | null | undefined): string {
  const text = typeof raw === 'string' ? raw.trim() : '';
  const match = EMAIL_RE.exec(text);
  return match ? match[2].toLowerCase() : '';
}

/** @description Mask email-shaped labels to domain-only so exports never expose raw account email addresses. */
export function redactLabel(raw: string | null | undefined): string {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return '';
  const match = EMAIL_RE.exec(text);
  return match ? `***@${match[2].toLowerCase()}` : text;
}

/** @description Project one connection row to strict metadata-only, secret-free, email-redacted fields. */
export function projectInventoryItem(item: InventoryExportInput): ExportedConnection {
  const status: ExportedConnection['status'] = item.expired
    ? 'needs-attention'
    : item.expiring ? 'expiring' : 'healthy';
  const accountDomain = extractDomain(item.account) || extractDomain(item.label);
  return {
    provider: String(item.provider || '').trim(),
    label: redactLabel(item.label),
    accountDomain,
    scope: item.shared ? 'shared' : 'personal',
    isDefault: Boolean(item.isDefault),
    status,
    refreshable: Boolean(item.refreshable),
    expiry: typeof item.expiry === 'string' ? item.expiry : '',
  };
}

/** @description Filter redacted connection metadata by status, scope, and search substring. */
export function filterInventoryItems(
  items: readonly InventoryExportInput[],
  filter: InventoryExportFilter,
): ExportedConnection[] {
  const needle = filter.q.toLowerCase();
  return items.map(projectInventoryItem).filter((row) => {
    if (filter.status !== 'all' && row.status !== filter.status) return false;
    if (filter.scope !== 'all' && row.scope !== filter.scope) return false;
    if (!needle) return true;
    const hay = `${row.provider} ${row.label} ${row.accountDomain} ${row.scope} ${row.status}`.toLowerCase();
    return hay.includes(needle);
  });
}

const CSV_HEADER = [
  'provider', 'label', 'account_domain', 'scope', 'is_default', 'status', 'refreshable', 'expiry',
].join(',');

/** @description Serialize filtered metadata-only connections into RFC 4180 formula-safe CSV. */
export function inventoryToCsv(
  items: readonly InventoryExportInput[],
  filter: InventoryExportFilter,
): string {
  const rows = filterInventoryItems(items, filter).map((c) => [
    c.provider, c.label, c.accountDomain, c.scope, c.isDefault, c.status, c.refreshable, c.expiry,
  ].map(csvCell).join(','));
  return [CSV_HEADER, ...rows].join('\r\n') + '\r\n';
}

/** @description Serialize filtered metadata-only connections into a structured JSON export payload. */
export function buildInventoryJsonExport(
  items: readonly InventoryExportInput[],
  filter: InventoryExportFilter,
): InventoryJsonExport {
  const rows = filterInventoryItems(items, filter);
  const summary = { healthy: 0, expiring: 0, needsAttention: 0 };
  for (const r of rows) {
    if (r.status === 'needs-attention') summary.needsAttention += 1;
    else if (r.status === 'expiring') summary.expiring += 1;
    else summary.healthy += 1;
  }
  return {
    schema: INVENTORY_EXPORT_SCHEMA,
    exported: 'oshal.identity.connections',
    redacted: true,
    filter,
    total: items.length,
    matched: rows.length,
    summary,
    connections: rows,
  };
}

/** @description Aggregate filtered metadata-only connections into redacted health, scope, and provider counts. */
export function buildInventorySummary(
  items: readonly InventoryExportInput[],
  filter: InventoryExportFilter,
): InventorySummaryExport {
  const rows = filterInventoryItems(items, filter);
  const providers = new Set<string>();
  const summary = { healthy: 0, expiring: 0, needsAttention: 0, personal: 0, shared: 0, providers: 0 };
  for (const r of rows) {
    if (r.status === 'needs-attention') summary.needsAttention += 1;
    else if (r.status === 'expiring') summary.expiring += 1;
    else summary.healthy += 1;
    if (r.scope === 'shared') summary.shared += 1;
    else summary.personal += 1;
    if (r.provider) providers.add(r.provider);
  }
  summary.providers = providers.size;
  return {
    schema: INVENTORY_SUMMARY_SCHEMA,
    redacted: true,
    filter,
    total: items.length,
    matched: rows.length,
    summary,
  };
}
