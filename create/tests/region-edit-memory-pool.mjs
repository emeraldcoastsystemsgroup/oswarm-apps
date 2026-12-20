
function ownerEq(row, issuer, sub) {
  return row.owner_issuer === issuer && row.owner_sub === sub;
}

function handleAssetQuery(sql, v, state) {
  if (/COUNT\(\*\)::int AS count,COALESCE\(SUM\(byte_length\)/.test(sql)) {
    const owned = [...state.assets.values()].filter((a) => ownerEq(a, v[0], v[1]));
    return { rows: [{ count: owned.length, bytes: owned.reduce((s, a) => s + a.byte_length, 0) }] };
  }
  if (/INSERT INTO create_project_assets/.test(sql)) {
    const row = { asset_id: v[2], owner_issuer: v[0], owner_sub: v[1], width: v[3], height: v[4], byte_length: v[5], sha256: v[6], created_at: new Date().toISOString() };
    state.assets.set(row.asset_id, row);
    return { rows: [], rowCount: 1 };
  }
  if (/FROM create_project_assets.*asset_id=ANY/.test(sql)) {
    const ids = new Set(v[2] || []);
    return { rows: [...state.assets.values()].filter((a) => ownerEq(a, v[0], v[1]) && ids.has(a.asset_id)) };
  }
  if (/FROM create_project_assets.*asset_id=\$3/.test(sql)) {
    const a = state.assets.get(v[2]);
    return { rows: a && ownerEq(a, v[0], v[1]) ? [a] : [] };
  }
  if (/FROM create_project_assets/.test(sql)) {
    const owned = [...state.assets.values()].filter((a) => ownerEq(a, v[0], v[1]));
    return { rows: /COUNT/.test(sql) ? [{ count: owned.length }] : owned };
  }
  return null;
}

function handleProjectQuery(sql, v, state) {
  if (/INSERT INTO create_projects /.test(sql)) {
    const now = new Date().toISOString();
    const row = { project_id: v[2], owner_issuer: v[0], owner_sub: v[1], title: v[3], current_revision: 1, created_at: now, updated_at: now };
    state.projects.set(row.project_id, row);
    return { rows: [row], rowCount: 1 };
  }
  if (/INSERT INTO create_project_revisions /.test(sql)) {
    const created = v[5] || new Date().toISOString();
    const row = { project_id: v[2], owner_issuer: v[0], owner_sub: v[1], revision: v[3], title: v[4], document: JSON.parse(v[5] && v[5].startsWith('{') ? v[5] : v[4]), created_at: typeof v[6] === 'string' ? v[6] : new Date().toISOString() };
    if (typeof v[4] === 'string' && v[4].startsWith('{')) {
      row.title = v[3]; row.revision = 1; row.document = JSON.parse(v[4]);
    } else if (typeof v[5] === 'string' && v[5].startsWith('{')) {
      row.title = v[4]; row.revision = v[3]; row.document = JSON.parse(v[5]);
    }
    state.revisions.push(row);
    return { rows: [{ created_at: row.created_at }], rowCount: 1 };
  }
  if (/INSERT INTO create_project_revision_assets/.test(sql)) return { rows: [], rowCount: 1 };
  if (/UPDATE create_projects SET/.test(sql)) {
    const p = state.projects.get(v[2]);
    if (!p || !ownerEq(p, v[0], v[1]) || p.current_revision !== v[5]) return { rows: [], rowCount: 0 };
    p.title = v[3]; p.current_revision = v[4]; p.updated_at = v[6] || new Date().toISOString();
    return { rows: [p], rowCount: 1 };
  }
  if (/FROM create_projects p JOIN create_project_revisions r/.test(sql)) {
    const p = state.projects.get(v[2]);
    if (!p || !ownerEq(p, v[0], v[1])) return { rows: [] };
    const revNum = v[3] ?? p.current_revision;
    const rev = state.revisions.find((r) => r.project_id === p.project_id && ownerEq(r, v[0], v[1]) && r.revision === revNum);
    if (!rev) return { rows: [] };
    return { rows: [{ project_id: p.project_id, title: rev.title, current_revision: rev.revision, created_at: p.created_at, updated_at: rev.created_at, document: structuredClone(rev.document) }] };
  }
  if (/SELECT title,document FROM create_project_revisions/.test(sql)) {
    const rev = state.revisions.find((r) => r.project_id === v[2] && ownerEq(r, v[0], v[1]) && r.revision === v[3]);
    return { rows: rev ? [{ title: rev.title, document: structuredClone(rev.document) }] : [] };
  }
  if (/FROM create_project_revisions/.test(sql)) {
    let list = state.revisions.filter((r) => r.project_id === v[2] && ownerEq(r, v[0], v[1]));
    if (/revision<\$4/.test(sql)) list = list.filter((r) => r.revision < v[3]);
    else if (/revision=\$4/.test(sql)) list = list.filter((r) => r.revision === v[3]);
    return { rows: list.sort((a, b) => b.revision - a.revision).map((r) => ({ ...r, document: structuredClone(r.document) })) };
  }
  if (/FROM create_projects/.test(sql)) {
    const owned = [...state.projects.values()].filter((p) => ownerEq(p, v[0], v[1]));
    if (/COUNT/.test(sql)) return { rows: [{ count: owned.length }] };
    if (/project_id=\$3/.test(sql)) {
      const p = state.projects.get(v[2]);
      return { rows: p && ownerEq(p, v[0], v[1]) ? [p] : [] };
    }
    return { rows: owned };
  }
  return null;
}

function handleRegionEditQuery(sql, v, state) {
  if (/UPDATE create_region_edits SET status='failed',error='region_edit_interrupted'/.test(sql)) return { rows: [], rowCount: 0 };
  if (/COUNT\(\*\) FILTER \(WHERE status='generating'\)/.test(sql)) {
    const owned = [...state.edits.values()].filter((e) => ownerEq(e, v[0], v[1]));
    return { rows: [{ active: owned.filter((e) => e.status === 'generating').length, recent: owned.length }] };
  }
  if (/INSERT INTO create_region_edits/.test(sql)) {
    const now = new Date().toISOString();
    const row = {
      edit_id: v[2], project_id: v[3], owner_issuer: v[0], owner_sub: v[1], source_revision: v[4],
      layer_id: v[5], source_asset_id: v[6], selection: JSON.parse(v[7]), instruction: v[8],
      status: 'generating', result_asset_id: null, accepted_revision: null,
      provider: null, model: null, cost_usd: null, error: null, created_at: now, updated_at: now, stale: false,
    };
    state.edits.set(row.edit_id, row);
    return { rows: [], rowCount: 1 };
  }
  if (/FROM create_region_edits e/.test(sql)) {
    const e = state.edits.get(v[3]);
    if (!e || !ownerEq(e, v[0], v[1]) || e.project_id !== v[2]) return { rows: [] };
    const resAsset = e.result_asset_id ? state.assets.get(e.result_asset_id) : null;
    return { rows: [{ ...e, selection: structuredClone(e.selection), width: resAsset?.width ?? null, height: resAsset?.height ?? null }] };
  }
  if (/UPDATE create_region_edits SET status='ready'/.test(sql)) {
    const e = state.edits.get(v[3]);
    if (!e || !ownerEq(e, v[0], v[1]) || e.project_id !== v[2] || e.status !== 'generating') return { rows: [], rowCount: 0 };
    Object.assign(e, { status: 'ready', result_asset_id: v[4], provider: v[5], model: v[6], cost_usd: v[7], updated_at: new Date().toISOString() });
    return { rows: [], rowCount: 1 };
  }
  if (/UPDATE create_region_edits SET status='failed'/.test(sql)) {
    const e = state.edits.get(v[3]);
    if (!e || !ownerEq(e, v[0], v[1]) || e.project_id !== v[2] || e.status !== 'generating') return { rows: [], rowCount: 0 };
    Object.assign(e, { status: 'failed', error: v[4], updated_at: new Date().toISOString() });
    return { rows: [], rowCount: 1 };
  }
  if (/UPDATE create_region_edits SET status=\$5,result_asset_id=NULL/.test(sql)) {
    const e = state.edits.get(v[3]);
    if (!e || !ownerEq(e, v[0], v[1]) || e.project_id !== v[2]) return { rows: [], rowCount: 0 };
    Object.assign(e, { status: v[4], result_asset_id: null, updated_at: new Date().toISOString() });
    return { rows: [], rowCount: 1 };
  }
  if (/UPDATE create_region_edits SET status='accepted'/.test(sql)) {
    const e = state.edits.get(v[3]);
    if (!e || !ownerEq(e, v[0], v[1]) || e.project_id !== v[2] || e.status !== 'ready') return { rows: [], rowCount: 0 };
    Object.assign(e, { status: 'accepted', accepted_revision: v[4], updated_at: new Date().toISOString() });
    return { rows: [], rowCount: 1 };
  }
  return null;
}

/** Build an owner-isolated in-memory SQL pool double for compiled Create project & region-edit stores. */
export function createRegionEditMemoryPool() {
  const state = { projects: new Map(), revisions: [], assets: new Map(), edits: new Map() };
  return {
    state,
    connect: async () => ({
      query: async (rawSql, values = []) => {
        const sql = String(rawSql).replace(/\s+/g, ' ').trim();
        if (/^(BEGIN|COMMIT|ROLLBACK|SET|SELECT set_config|SELECT pg_advisory_xact_lock)/.test(sql)) return { rows: [], rowCount: 0 };
        if (/FROM create_brand_kits/.test(sql) || /FROM create_psd_sources/.test(sql) || /FROM create_fonts/.test(sql)) return { rows: [], rowCount: 0 };
        return handleRegionEditQuery(sql, values, state)
          ?? handleAssetQuery(sql, values, state)
          ?? handleProjectQuery(sql, values, state)
          ?? { rows: [], rowCount: 0 };
      },
      release: () => {},
    }),
  };
}
