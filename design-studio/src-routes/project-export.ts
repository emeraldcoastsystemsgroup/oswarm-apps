import type { Request, Response, Router } from 'express';
import type { AppContext } from '@/app/composition/app-context';
import { PHASE_KINDS, type PhaseKind } from './phase-model';
import { listOwnerClosures, listProjects, type ProjectRow } from './project-store';

export interface OwnerClosureSummaryRow {
  project_id: string;
  phase: PhaseKind;
  step: string | null;
}

export const VALID_PROJECT_STATES = ['open', 'in_progress', 'complete'] as const;
export const VALID_PROJECT_EXPORT_FORMATS = ['csv', 'json'] as const;

export type ProjectProgressState = (typeof VALID_PROJECT_STATES)[number];
export type ProjectExportFormat = (typeof VALID_PROJECT_EXPORT_FORMATS)[number];

export interface ProjectExportFilters {
  state: ProjectProgressState | '';
  phase: PhaseKind | '';
  q: string;
}

export interface ProjectExportRow extends ProjectRow {
  closedPhases: number;
  state: ProjectProgressState;
}

export interface ProjectsSummary {
  total: number;
  openCount: number;
  inProgressCount: number;
  completeCount: number;
  totalPhases: number;
  closedPhases: number;
  byPhase: Record<PhaseKind, number>;
}

export interface ProjectExportDeps {
  pool: AppContext['pool'];
  callerSub: (req: Request) => string | null;
  onError: (res: Response, error: unknown, what: string) => void;
}

const CSV_COLUMNS = [
  'id', 'name', 'what', 'state', 'closed_phases', 'total_phases', 'phases', 'created_at', 'updated_at',
] as const;

/** Classify project completion state from closed and total phase counts. */
export function projectProgressState(closedPhases: number, totalPhases: number): ProjectProgressState {
  if (totalPhases > 0 && closedPhases >= totalPhases) return 'complete';
  if (closedPhases > 0) return 'in_progress';
  return 'open';
}

/** Validate query filters for Design Studio project summary and export routes. */
export function parseProjectExportFilters(
  query: Record<string, unknown>,
): { ok: true; filters: ProjectExportFilters } | { ok: false; error: string } {
  const stateRaw = String(query.state ?? '').trim().toLowerCase();
  if (stateRaw && !(VALID_PROJECT_STATES as readonly string[]).includes(stateRaw)) {
    return { ok: false, error: 'invalid_state' };
  }
  const phaseRaw = String(query.phase ?? '').trim().toLowerCase();
  if (phaseRaw && !(PHASE_KINDS as readonly string[]).includes(phaseRaw)) {
    return { ok: false, error: 'invalid_phase' };
  }
  const q = String(query.q ?? '').trim().slice(0, 120);
  return {
    ok: true,
    filters: {
      state: stateRaw as ProjectProgressState | '',
      phase: phaseRaw as PhaseKind | '',
      q,
    },
  };
}

/** Attach owner-scoped closed phase counts and derived state to project rows. */
export function enrichProjectsWithProgress(projects: ProjectRow[], closures: OwnerClosureSummaryRow[]): ProjectExportRow[] {
  return projects.map((project) => {
    const closedPhases = new Set(
      closures.filter((c) => c.project_id === project.id && c.step === null).map((c) => c.phase),
    ).size;
    return {
      ...project,
      closedPhases,
      state: projectProgressState(closedPhases, project.phases.length),
    };
  });
}

/** Filter caller-owned projects by progress state, phase membership, and keyword search. */
export function filterProjectsForExport(
  projects: ProjectExportRow[],
  filters: ProjectExportFilters,
): ProjectExportRow[] {
  const needle = filters.q.toLowerCase();
  return projects.filter((project) => {
    if (filters.state && project.state !== filters.state) return false;
    if (filters.phase && !project.phases.some((p) => p.kind === filters.phase)) return false;
    if (!needle) return true;
    const phaseText = project.phases.map((p) => `${p.kind} ${p.engine}`).join(' ');
    const hay = `${project.name ?? ''} ${project.brief?.what ?? ''} ${phaseText} ${project.state}`.toLowerCase();
    return hay.includes(needle);
  });
}

/** Compute deterministic aggregate counts across caller-owned projects. */
export function summarizeProjects(projects: ProjectExportRow[]): ProjectsSummary {
  const byPhase = Object.fromEntries(PHASE_KINDS.map((k) => [k, 0])) as Record<PhaseKind, number>;
  let openCount = 0;
  let inProgressCount = 0;
  let completeCount = 0;
  let totalPhases = 0;
  let closedPhases = 0;
  for (const project of projects) {
    if (project.state === 'complete') completeCount += 1;
    else if (project.state === 'in_progress') inProgressCount += 1;
    else openCount += 1;
    totalPhases += project.phases.length;
    closedPhases += project.closedPhases;
    for (const phase of project.phases) {
      if (phase.kind in byPhase) byPhase[phase.kind] += 1;
    }
  }
  return { total: projects.length, openCount, inProgressCount, completeCount, totalPhases, closedPhases, byPhase };
}

/** Format one RFC-4180 CSV cell while neutralizing spreadsheet formula injection prefixes. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function projectRowToCsvLine(project: ProjectExportRow): string {
  const values: Record<(typeof CSV_COLUMNS)[number], unknown> = {
    id: project.id,
    name: project.name,
    what: project.brief?.what ?? '',
    state: project.state,
    closed_phases: project.closedPhases,
    total_phases: project.phases.length,
    phases: project.phases.map((p) => p.kind).join(' -> '),
    created_at: project.created_at,
    updated_at: project.updated_at,
  };
  return CSV_COLUMNS.map((col) => csvCell(values[col])).join(',');
}

/** Serialize caller-owned Design Studio projects to RFC-4180 CRLF CSV. */
export function projectsToCsv(projects: ProjectExportRow[]): string {
  const header = CSV_COLUMNS.join(',');
  return `${[header, ...projects.map(projectRowToCsvLine)].join('\r\n')}\r\n`;
}

/** Build a credential-free JSON export document over caller-owned Design Studio projects. */
export function projectsToSafeJson(
  projects: ProjectExportRow[],
  filters: ProjectExportFilters,
  summary: ProjectsSummary,
  exportedAt: string = new Date().toISOString(),
): Record<string, unknown> {
  return {
    schema: 'design-studio-projects-export/1',
    exportedAt,
    filters,
    summary,
    projects: projects.map((project) => ({
      id: project.id,
      name: project.name,
      what: project.brief?.what ?? '',
      state: project.state,
      closedPhases: project.closedPhases,
      totalPhases: project.phases.length,
      phases: project.phases.map((p) => ({ kind: p.kind, engine: p.engine })),
      createdAt: project.created_at,
      updatedAt: project.updated_at,
    })),
  };
}

async function loadFilteredProjects(
  req: Request,
  res: Response,
  deps: ProjectExportDeps,
): Promise<{ filters: ProjectExportFilters; projects: ProjectExportRow[] } | null> {
  const sub = deps.callerSub(req);
  if (!sub) {
    res.status(401).json({ error: 'unauthenticated' });
    return null;
  }
  const parsed = parseProjectExportFilters(req.query as Record<string, unknown>);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return null;
  }
  const [projects, closures] = await Promise.all([listProjects(deps.pool, sub), listOwnerClosures(deps.pool, sub)]);
  const enriched = enrichProjectsWithProgress(projects, closures);
  return { filters: parsed.filters, projects: filterProjectsForExport(enriched, parsed.filters) };
}

/** Mount caller-scoped GET/HEAD /projects-summary and GET/HEAD /projects-export routes. */
export function registerProjectExportRoutes(router: Router, deps: ProjectExportDeps): void {
  router.get('/projects-summary', async (req: Request, res: Response) => {
    try {
      const loaded = await loadFilteredProjects(req, res, deps);
      if (!loaded) return;
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.json({
        filters: loaded.filters,
        summary: summarizeProjects(loaded.projects),
        projects: loaded.projects,
      });
    } catch (error) {
      deps.onError(res, error, 'summarize projects');
    }
  });

  router.get('/projects-export', async (req: Request, res: Response) => {
    const formatRaw = String(req.query.format ?? 'csv').trim().toLowerCase() || 'csv';
    if (!(VALID_PROJECT_EXPORT_FORMATS as readonly string[]).includes(formatRaw)) {
      res.status(400).json({ error: 'invalid_format' });
      return;
    }
    try {
      const loaded = await loadFilteredProjects(req, res, deps);
      if (!loaded) return;
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (formatRaw === 'json') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="design-studio-projects.json"');
        res.send(`${JSON.stringify(projectsToSafeJson(loaded.projects, loaded.filters, summarizeProjects(loaded.projects)), null, 2)}\n`);
        return;
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="design-studio-projects.csv"');
      res.send(projectsToCsv(loaded.projects));
    } catch (error) {
      deps.onError(res, error, 'export projects');
    }
  });
}
