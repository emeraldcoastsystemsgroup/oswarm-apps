/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Add caller-scoped Career SQLite ingestion and graph insights for skills, industries, referrals, and recruiters.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Mirror bounded fresh postings into the owning person graph through the fail-open kernel ingestion seam.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Replace the lazy main-registrar dependency with the cycle-free user-store leaf.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Resolve graph ingestion databases through the canonical contained user-store mapper.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Exclude unapplied postings older than 60 days from person-graph job ingestion and fit-company projection while keeping applied history.
 */
/**
 * Career-graph routes — the first ADR-045 domain carve-out (jobs).
 *
 * Reads the caller's career-hunter sqlite (user signals + the ATTACHed shared corpus) and ingests
 * it into the caller's OWN person graph via the connector: skills (demand-weighted gaps),
 * companies + industries (from the user's scored postings), recruiters + buckets. Then answers
 * graph questions relational can't do cleanly (fit-industries with warm-referral paths, gaps by
 * market demand). Pure ADR-045 pattern: domain ingestion + NL/graph queries over /api/graph — no
 * new database. Mount under requiresAuth.
 *
 * @module career-graph-routes
 */
import { Router, type Request, type Response } from 'express';
import * as fs from 'fs';
import Database from 'better-sqlite3';
import { createChildLogger } from '@/shared/logger';
import { createGraphConnector, getGraphIngestionService, type GraphEdge, type GraphNode, type GraphHandle, type JobGraphRecord } from '@/features/graph';
import { callerSub, openUserDb, userPaths } from './career-user-store';

const logger = createChildLogger({ module: 'career-graph-routes' });
const jobAge = require('../lib/career-job-age');

/** A url/id-safe slug. */
function slug(s: string): string {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'none';
}

/** NEW-jobs window for the graph mirror — matches the nightly AI-score bound (first_seen_at is
 *  stamped at scrape/import on every row; posted_date is not, so it can never be the gate). */
const GRAPH_INGEST_FIRST_SEEN_DAYS = Math.max(1, Number(process.env.CAREER_GRAPH_INGEST_FIRST_SEEN_DAYS) || 8);
/** Per-run row cap so a backlogged corpus can never turn the fire-and-forget mirror into a
 *  multi-minute write burst (identifier-scale payloads only — kernel clips them further). */
const GRAPH_INGEST_LIMIT = Math.max(1, Number(process.env.CAREER_GRAPH_INGEST_LIMIT) || 1000);

/** Default DB opener from the dependency-leaf user store (shared corpus ATTACHed). */
function defaultOpenUserDb(sub: string): { prepare: (sql: string) => { all: (...a: unknown[]) => unknown[] }; close: () => void } | null {
  return openUserDb(sub);
}

/**
 * @description Mirror a user's freshly-indexed jobs into their OWN person graph via the kernel's
 * ADR-045 jobs ingestion (`ingestJobsForPerson` on `@/features/graph` — kernel 85931d2a). This is
 * the package-side CALL the kernel deliberately left here: career-hunter is fully carved, so the
 * jobs-write seam (the evening scrape+index chain) lives in this package. Fail-open by contract,
 * exactly like the kernel hooks: engine-absent (ARANGO_URL unset) is a clean no-op inside the
 * kernel service, and ANY failure here (missing store, sqlite error, thrown connector) is logged
 * at ERROR and swallowed — the write chain is never blocked or failed by graph availability.
 * @param userSub - the owning user's sub (the person-graph isolation key)
 * @param openDb - injectable DB opener (tests); defaults to career-user-store's openUserDb
 * @returns resolves when the mirror completes or was skipped; NEVER rejects
 */
export async function ingestJobsGraphForUser(
  userSub: string,
  openDb: typeof defaultOpenUserDb = defaultOpenUserDb,
): Promise<void> {
  try {
    if (!userSub) return;
    const db = openDb(userSub);
    if (!db) return; // store not seeded yet — nothing to mirror
    let rows: Array<{ id: number; title: string; company: string; location: string | null; url: string | null }>;
    try {
      rows = db.prepare(
        `SELECT p.id, p.title, c.name AS company, p.location, p.url
           FROM corpus.postings_corpus p
           JOIN corpus.companies c ON c.id = p.company_id
          WHERE p.active = 1 AND p.first_seen_at >= datetime('now', ?) AND ${jobAge.sqlWithinActiveAge('p')}
          ORDER BY p.first_seen_at DESC
          LIMIT ?`,
      ).all(`-${GRAPH_INGEST_FIRST_SEEN_DAYS} days`, GRAPH_INGEST_LIMIT) as typeof rows;
    } finally {
      try { db.close(); } catch { /* close failure never masks the read result */ }
    }
    if (!rows.length) return;
    const jobs: JobGraphRecord[] = rows.map((r) => ({
      id: r.id, title: r.title, company: r.company, location: r.location ?? null, url: r.url ?? null,
    }));
    await getGraphIngestionService().ingestJobsForPerson(userSub, jobs);
    logger.info({ userSub, jobs: jobs.length }, 'jobs mirrored into person graph');
  } catch (err) {
    logger.error({ err, stack: (err as Error)?.stack, userSub }, 'jobs graph ingestion failed (host flow unaffected)');
  }
}

/** Resolve graph SQLite paths through the same contained mapper as every Career route and CLI. */
function dbPaths(
  sub: string, resolvePaths: typeof userPaths = userPaths,
): { userPath: string; corpusPath: string } {
  const paths = resolvePaths(sub);
  return { userPath: paths.userDb, corpusPath: paths.corpusDb };
}

/** Read the career sqlite (corpus ATTACHed) into graph nodes + edges. The user node is 'me'. */
function buildModel(userPath: string, corpusPath: string): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const db = new Database(userPath, { readonly: true, fileMustExist: true });
  try {
    db.exec(`ATTACH DATABASE '${corpusPath.replace(/'/g, "''")}' AS corpus`);
    const nodes: GraphNode[] = [{ id: 'me', labels: ['user'], props: {} }];
    const edges: GraphEdge[] = [];

    // Skills the market wants that the user is gapped on (demand-weighted).
    for (const g of db.prepare('SELECT key, n_jobs, avg_fit FROM gap_themes').all() as Array<{ key: string; n_jobs: number; avg_fit: number }>) {
      nodes.push({ id: `skill:${slug(g.key)}`, labels: ['skill'], props: { key: g.key } });
      edges.push({ from: 'me', to: `skill:${slug(g.key)}`, type: 'gap', props: { n_jobs: g.n_jobs, avg_fit: g.avg_fit } });
    }

    // Recruiters grouped into their domain buckets.
    for (const r of db.prepare('SELECT id, firm, bucket, status FROM recruiter_firms').all() as Array<{ id: number; firm: string; bucket: string; status: string }>) {
      nodes.push({ id: `recruiter:${r.id}`, labels: ['recruiter'], props: { firm: r.firm, status: r.status } });
      if (r.bucket) {
        nodes.push({ id: `bucket:${slug(r.bucket)}`, labels: ['bucket'], props: { name: r.bucket } });
        edges.push({ from: `recruiter:${r.id}`, to: `bucket:${slug(r.bucket)}`, type: 'in_bucket' });
      }
    }

    // Companies the user has a real fit signal on (top by AI fit), with industry + warm-referral.
    const activeOrApplied = `(us.status IN ('applied','interview','offer','rejected') OR (us.applied_at IS NOT NULL AND us.applied_at <> '') OR (p.active = 1 AND ${jobAge.sqlWithinActiveAge('p')}))`;
    const rows = db.prepare(
      `SELECT c.id AS cid, c.name, c.industry, c.referral,
              MAX(us.ai_fit_score) AS best_fit,
              SUM(CASE WHEN us.status='applied' THEN 1 ELSE 0 END) AS applied
       FROM user_signals us
       JOIN corpus.postings_corpus p ON p.id = us.posting_id
       JOIN corpus.companies c ON c.id = p.company_id
       WHERE us.ai_fit_score IS NOT NULL AND ${activeOrApplied}
       GROUP BY c.id ORDER BY best_fit DESC LIMIT 150`,
    ).all() as Array<{ cid: number; name: string; industry: string | null; referral: number | null; best_fit: number; applied: number }>;
    for (const c of rows) {
      nodes.push({ id: `company:${c.cid}`, labels: ['company'], props: { name: c.name, referral: c.referral || 0 } });
      edges.push({ from: 'me', to: `company:${c.cid}`, type: 'fit', props: { score: c.best_fit } });
      if (c.applied > 0) edges.push({ from: 'me', to: `company:${c.cid}`, type: 'applied' });
      if (c.industry) {
        nodes.push({ id: `industry:${slug(c.industry)}`, labels: ['industry'], props: { name: c.industry } });
        edges.push({ from: `company:${c.cid}`, to: `industry:${slug(c.industry)}`, type: 'in_industry' });
      }
    }
    return { nodes, edges };
  } finally {
    db.close();
  }
}

/** Run the three graph-backed insight queries over the caller's person graph. */
async function insights(g: GraphHandle): Promise<Record<string, unknown>> {
  const topGaps = await g.rawQuery(
    "FOR e IN edges FILTER e.type=='gap' SORT e.props.n_jobs DESC LIMIT 10 " +
      'RETURN { skill: DOCUMENT(e._to).props.key, demand: e.props.n_jobs, avgFit: e.props.avg_fit }',
  );
  // 2-hop: me -fit-> company -in_industry-> industry, grouped, surfacing warm-referral companies.
  const fitIndustries = await g.rawQuery(
    "FOR fe IN edges FILTER fe.type=='fit' LET c = DOCUMENT(fe._to) " +
      "FOR ie IN edges FILTER ie._from == c._id AND ie.type=='in_industry' " +
      'COLLECT industry = DOCUMENT(ie._to).props.name INTO grp = { fit: fe.props.score, referral: c.props.referral } ' +
      'LET warm = LENGTH(grp[* FILTER CURRENT.referral > 0]) ' +
      'SORT LENGTH(grp) DESC LIMIT 10 ' +
      'RETURN { industry, companies: LENGTH(grp), warmReferralCompanies: warm, topFit: MAX(grp[*].fit) }',
  );
  const recruiterBuckets = await g.rawQuery(
    "FOR e IN edges FILTER e.type=='in_bucket' COLLECT bucket = DOCUMENT(e._to).props.name WITH COUNT INTO n " +
      'SORT n DESC RETURN { bucket, recruiters: n }',
  );
  return { topGaps, fitIndustries, recruiterBuckets };
}

/**
 * @description Builds the career-graph router (mount at /api/career-hunter/graph, requiresAuth).
 * @returns an Express Router for the jobs graph carve-out
 */
export function createCareerGraphRoutes(): Router {
  const router = Router();
  const connector = createGraphConnector();

  /** Resolve the caller's graph or write the right error and return null. */
  async function callerGraph(req: Request, res: Response) {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return null; }
    if (!connector) { res.status(503).json({ error: 'graph_engine_unavailable' }); return null; }
    return { sub, g: await connector.getPersonGraph(sub) };
  }

  /** POST /ingest — read the caller's career sqlite and (re)build their jobs graph. */
  router.post('/ingest', async (req: Request, res: Response) => {
    const ctx = await callerGraph(req, res); if (!ctx) return;
    const { userPath, corpusPath } = dbPaths(ctx.sub);
    if (!fs.existsSync(userPath)) { res.status(404).json({ error: 'no_career_data', message: 'no career-hunter data for this user' }); return; }
    try {
      const { nodes, edges } = buildModel(userPath, corpusPath);
      const n = await ctx.g.upsertNodes(nodes);
      const e = await ctx.g.upsertEdges(edges);
      logger.info({ sub: ctx.sub, nodes: n, edges: e }, 'career graph ingested');
      res.json({ ok: true, nodes: n, edges: e });
    } catch (err) { logger.error({ err }, 'career graph ingest failed'); res.status(502).json({ error: (err as Error).message }); }
  });

  /** GET /insights — graph-backed answers (top gaps, fit-industries w/ warm referrals, recruiter buckets). */
  router.get('/insights', async (req: Request, res: Response) => {
    const ctx = await callerGraph(req, res); if (!ctx) return;
    try { res.json(await insights(ctx.g)); }
    catch (err) { logger.error({ err }, 'career graph insights failed'); res.status(502).json({ error: (err as Error).message }); }
  });

  return router;
}

export { buildModel, insights, dbPaths };
