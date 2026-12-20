export const VALID_BILLING_FILTERS = ['all', 'real-billing', 'closed-account', 'no-billing', 'hidden'] as const;

export type BillingFilterStatus = (typeof VALID_BILLING_FILTERS)[number];

export interface ProjectFilters {
  status: BillingFilterStatus;
  q: string;
  account: string;
}

export interface ProjectRow {
  name: string;
  projectId: string;
  billingEnabled: boolean | null;
  billingAccount: string | null;
  billingAccountName: string | null;
  billingAccountOpen: boolean | null;
  status: string;
}

export interface GcpProjectsReport {
  projects: ProjectRow[];
  accounts: Array<{ id: string; name: string; open: boolean; projects: number }>;
  billingVisible: boolean;
  summary: { projects: number; realBilling: number; closedAccount: number; noBilling: number };
  asOf: string;
}

export interface FilteredProjectsSummary {
  totalProjects: number;
  matchedProjects: number;
  realBilling: number;
  closedAccount: number;
  noBilling: number;
  hiddenBilling: number;
  billingVisible: boolean;
  openAccounts: number;
  closedAccounts: number;
  filters: ProjectFilters;
  asOf: string;
}

const VALID_STATUS_SET = new Set<string>(VALID_BILLING_FILTERS);
const ALLOWED_QUERY_KEYS = new Set<string>(['status', 'q', 'account']);
const FORMULA_PREFIX = /^[\t\r ]*[=+\-@]|^[\t\r]/;

/** Map a human-readable billing status sentence to a canonical filter key. */
export function statusKeyOf(status: unknown): Exclude<BillingFilterStatus, 'all'> {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'real billing') return 'real-billing';
  if (s === 'linked to a closed billing account') return 'closed-account';
  if (s === 'no billing') return 'no-billing';
  return 'hidden';
}

function singleString(value: unknown): string | null {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value) || typeof value !== 'string') return null;
  return value.trim();
}

/** Validate and normalize allowlisted status, account, and keyword query filters fail-closed. */
export function parseProjectFilters(
  query: Record<string, unknown> | undefined,
): { ok: true; filters: ProjectFilters } | { ok: false; error: string } {
  const input = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(input)) {
    if (!ALLOWED_QUERY_KEYS.has(key)) {
      return { ok: false, error: `Unsupported query parameter: ${key}.` };
    }
  }
  const rawStatus = singleString(input.status);
  const rawQ = singleString(input.q);
  const rawAccount = singleString(input.account);
  if (rawStatus === null || rawQ === null || rawAccount === null) {
    return { ok: false, error: 'Query parameters must be single string values.' };
  }
  const status = (rawStatus || 'all').toLowerCase();
  if (!VALID_STATUS_SET.has(status)) {
    return {
      ok: false,
      error: `Invalid status filter. Allowed values: ${VALID_BILLING_FILTERS.join(', ')}.`,
    };
  }
  if (rawQ.length > 120) return { ok: false, error: 'Search query must be 120 characters or fewer.' };
  if (rawAccount.length > 80) return { ok: false, error: 'Account filter must be 80 characters or fewer.' };
  return { ok: true, filters: { status: status as BillingFilterStatus, q: rawQ, account: rawAccount } };
}

/** Filter active GCP project rows by canonical billing status, billing account ID, and search query. */
export function filterProjects(projects: ProjectRow[], filters: ProjectFilters): ProjectRow[] {
  const needle = filters.q.toLowerCase();
  const wantedAccount = (filters.account || '').toLowerCase();
  return (Array.isArray(projects) ? projects : []).filter((row) => {
    if (filters.status !== 'all' && statusKeyOf(row.status) !== filters.status) return false;
    if (wantedAccount && String(row.billingAccount || '').toLowerCase() !== wantedAccount) return false;
    if (!needle) return true;
    const hay = [
      row.name,
      row.projectId,
      row.status,
      row.billingAccountName || '',
      row.billingAccount || '',
    ].join(' ').toLowerCase();
    return hay.includes(needle);
  });
}

/** Summarize filtered GCP project rows and billing accounts without leaking credentials. */
export function summarizeFilteredProjects(
  report: GcpProjectsReport,
  filters: ProjectFilters,
): FilteredProjectsSummary {
  const all = Array.isArray(report.projects) ? report.projects : [];
  const matched = filterProjects(all, filters);
  const countBy = (k: Exclude<BillingFilterStatus, 'all'>) => matched.filter((r) => statusKeyOf(r.status) === k).length;
  const accounts = Array.isArray(report.accounts) ? report.accounts : [];
  return {
    totalProjects: all.length,
    matchedProjects: matched.length,
    realBilling: countBy('real-billing'),
    closedAccount: countBy('closed-account'),
    noBilling: countBy('no-billing'),
    hiddenBilling: countBy('hidden'),
    billingVisible: report.billingVisible !== false,
    openAccounts: accounts.filter((a) => a.open === true).length,
    closedAccounts: accounts.filter((a) => a.open !== true).length,
    filters,
    asOf: String(report.asOf || ''),
  };
}

/** RFC-4180 CSV cell encoder with spreadsheet formula injection neutralization. */
export function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Render filtered GCP project billing rows as a formula-safe RFC-4180 CSV document. */
export function projectsToCsv(report: GcpProjectsReport, filters: ProjectFilters): string {
  const rows = filterProjects(report.projects || [], filters);
  const header = [
    'Project Name',
    'Project ID',
    'Billing Status',
    'Billing Account',
    'Billing Account ID',
    'Account Open',
    'As Of',
  ].join(',');
  const lines = rows.map((row) => {
    const openLabel = row.billingAccountOpen === null ? '' : (row.billingAccountOpen ? 'yes' : 'no');
    return [
      csvCell(row.name),
      csvCell(row.projectId),
      csvCell(row.status),
      csvCell(row.billingAccountName || ''),
      csvCell(row.billingAccount || ''),
      csvCell(openLabel),
      csvCell(report.asOf || ''),
    ].join(',');
  });
  return [header, ...lines].join('\r\n') + '\r\n';
}

/** Build a credential-free, allowlisted JSON export of filtered GCP projects and billing accounts. */
export function buildProjectsJsonExport(
  report: GcpProjectsReport,
  filters: ProjectFilters,
): Record<string, unknown> {
  const rows = filterProjects(report.projects || [], filters).map((row) => ({
    name: row.name,
    projectId: row.projectId,
    billingEnabled: row.billingEnabled,
    billingAccount: row.billingAccount,
    billingAccountName: row.billingAccountName,
    billingAccountOpen: row.billingAccountOpen,
    status: row.status,
    statusKey: statusKeyOf(row.status),
  }));
  const accounts = (Array.isArray(report.accounts) ? report.accounts : []).map((a) => ({
    id: a.id,
    name: a.name,
    open: Boolean(a.open),
    projects: Number(a.projects) || 0,
  }));
  return {
    schema: 'oshal.cloud.gcp-projects.v1',
    asOf: String(report.asOf || ''),
    billingVisible: report.billingVisible !== false,
    summary: summarizeFilteredProjects(report, filters),
    accounts,
    projects: rows,
  };
}

function sendProtected(
  res: any,
  opts: { body: string; contentType: string; filename?: string; count: number; headOnly: boolean },
): void {
  const bytes = Buffer.byteLength(opts.body, 'utf8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', opts.contentType);
  if (opts.filename) res.setHeader('Content-Disposition', `attachment; filename="${opts.filename}"`);
  res.setHeader('X-Export-Count', String(opts.count));
  res.setHeader('Content-Length', String(bytes));
  if (opts.headOnly) {
    if (typeof res.end === 'function') res.status(200).end('');
    else res.status(200).send('');
    return;
  }
  res.status(200).send(opts.body);
}

function sendExportMode(
  res: any,
  mode: 'summary' | 'csv' | 'json',
  report: GcpProjectsReport,
  filters: ProjectFilters,
  headOnly: boolean,
): void {
  const matchedCount = filterProjects(report.projects || [], filters).length;
  if (mode === 'summary') {
    const body = JSON.stringify({ summary: summarizeFilteredProjects(report, filters) });
    sendProtected(res, { body, contentType: 'application/json; charset=utf-8', count: matchedCount, headOnly });
    return;
  }
  if (mode === 'csv') {
    const csv = projectsToCsv(report, filters);
    sendProtected(res, { body: csv, contentType: 'text/csv; charset=utf-8', filename: 'gcp-projects-billing.csv', count: matchedCount, headOnly });
    return;
  }
  const json = JSON.stringify(buildProjectsJsonExport(report, filters), null, 2);
  sendProtected(res, { body: json, contentType: 'application/json; charset=utf-8', filename: 'gcp-projects-billing.json', count: matchedCount, headOnly });
}

/** Mount GET/HEAD /summary, /export.csv, and /export.json on /api/cloud/gcp/projects. */
export function registerGcpProjectsExportRoutes(
  router: {
    get: (path: string, handler: (req: any, res: any) => Promise<void>) => void;
    head?: (path: string, handler: (req: any, res: any) => Promise<void>) => void;
  },
  readReport: () => Promise<GcpProjectsReport>,
  refuse: (error: unknown) => { status: number; code: string; message: string },
): void {
  const handle = (mode: 'summary' | 'csv' | 'json') => async (req: any, res: any): Promise<void> => {
    const oidc = req.oidc;
    const sub = oidc?.user?.sub || oidc?.user?.oid;
    if (!sub || oidc?.isAuthenticated?.() !== true) {
      res.status(401).json({ error: 'not_authenticated' });
      return;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const parsed = parseProjectFilters(req.query);
    if (!parsed.ok) {
      res.status(400).json({ error: 'invalid_filter', message: parsed.error });
      return;
    }
    if (process.env.OSHAL_EGRESS !== 'kernel') {
      res.status(503).json({ error: 'not_on_kernel', message: 'Google Cloud reads run on the native kernel, which places your connection.' });
      return;
    }
    const headOnly = String(req.method || 'GET').toUpperCase() === 'HEAD';
    try {
      sendExportMode(res, mode, await readReport(), parsed.filters, headOnly);
    } catch (error) {
      const refusal = refuse(error);
      res.status(refusal.status).json({ error: refusal.code, message: refusal.message });
    }
  };
  router.get('/summary', handle('summary'));
  router.get('/export.csv', handle('csv'));
  router.get('/export.json', handle('json'));
  if (typeof router.head === 'function') {
    router.head('/summary', handle('summary'));
    router.head('/export.csv', handle('csv'));
    router.head('/export.json', handle('json'));
  }
}
