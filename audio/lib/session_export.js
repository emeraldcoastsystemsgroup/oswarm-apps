/**
 * -----------------------------------------------------------------------------
 * @module session_export
 */
'use strict';

const FORMULA_LEAD = /^[=+\-@\t\r]/;

/** Escape a CSV text cell per RFC 4180 and neutralize spreadsheet formula triggers. */
function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_LEAD.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** Reject unexpected query parameters on read-only export routes. */
function validateExportQuery(query) {
  const src = query && typeof query === 'object' ? query : {};
  const keys = Object.keys(src);
  if (keys.length > 0) {
    return {
      ok: false,
      error: 'invalid_export_query',
      message: `Unsupported query parameter: ${keys[0]}`,
    };
  }
  return { ok: true };
}

/** Format a finite number with fixed decimals for numeric CSV columns, else empty string. */
function numCol(value, digits) {
  const n = Number(value);
  return value !== null && value !== undefined && String(value).trim() !== '' && Number.isFinite(n)
    ? n.toFixed(digits)
    : '';
}

/** Format an integer column safely or empty string. */
function intCol(value) {
  const n = Number(value);
  return value !== null && value !== undefined && String(value).trim() !== '' && Number.isFinite(n)
    ? String(Math.round(n))
    : '';
}

/** Format a timestamp safely as ISO-8601. */
function formatIso(value) {
  if (!value) return '';
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString() : '';
  const dt = new Date(String(value));
  return Number.isFinite(dt.getTime()) ? dt.toISOString() : String(value);
}

/** Export a project's multitrack channel strip matrix as formula-safe RFC 4180 CSV. */
function stemsToMixSheetCsv(project) {
  const header = 'Track,Role,Gain dB,Pan,EQ Low dB,EQ Mid dB,EQ High dB,Comp Ratio,Reverb Mix,HPF 85Hz,Ducking,Muted,Solo,Duration (s)';
  const lines = [header];
  for (const s of project?.stems || []) {
    lines.push([
      csvCell(s.name || ''),
      csvCell(s.trackName || s.role || ''),
      numCol(s.gainDb ?? 0, 1),
      numCol(s.pan ?? 0, 2),
      numCol(s.eqLowDb ?? 0, 1),
      numCol(s.eqMidDb ?? 0, 1),
      numCol(s.eqHighDb ?? 0, 1),
      numCol(s.compRatio ?? 2.5, 2),
      numCol(s.reverbMix ?? 0, 2),
      s.hpf ? 'yes' : 'no',
      s.ducking ? 'yes' : 'no',
      s.muted ? 'yes' : 'no',
      s.solo ? 'yes' : 'no',
      numCol(s.durationSeconds, 3),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** Export a project's rendered master mixdowns as formula-safe RFC 4180 CSV. */
function mixdownsToCsv(mixdowns) {
  const header = 'Rendered At,Format,Duration (s),Sample Rate (Hz),Integrated LUFS,True Peak (dBTP),Download Path';
  const lines = [header];
  for (const m of mixdowns || []) {
    const dlPath = m.blobHash ? `/api/audio/blobs/${encodeURIComponent(String(m.blobHash))}?download=1` : '';
    lines.push([
      csvCell(formatIso(m.createdAt || m.created_at)),
      csvCell(String(m.format || 'wav').toUpperCase()),
      numCol(m.durationSeconds, 3),
      intCol(m.sampleRate),
      numCol(m.lufsIntegrated, 2),
      numCol(m.truePeakDb, 2),
      csvCell(dlPath),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** Build a strictly allowlisted, owner-secret-free session mastering JSON report. */
function buildSessionReportJson(project, mixdowns, exportedAt) {
  const stems = Array.isArray(project?.stems) ? project.stems : [];
  const renders = Array.isArray(mixdowns) ? mixdowns : [];
  const mutedCount = stems.filter((s) => Boolean(s.muted)).length;
  const soloCount = stems.filter((s) => Boolean(s.solo)).length;
  const latest = renders[0] || null;
  return {
    exportedAt: exportedAt || new Date().toISOString(),
    project: {
      id: String(project?.id || ''),
      title: String(project?.title || ''),
      revision: Number(project?.revision || 1),
      tempo: Number(project?.tempo || project?.master?.tempo || 120),
      sampleRate: Number(project?.sampleRate || 48000),
      master: {
        masterGainDb: Number(project?.master?.masterGainDb ?? 0),
        targetLufs: Number(project?.master?.targetLufs ?? -14.0),
      },
    },
    summary: {
      stemCount: stems.length,
      activeStemCount: stems.length - mutedCount,
      mutedCount,
      soloCount,
      mixdownCount: renders.length,
      latestLufs: latest && Number.isFinite(Number(latest.lufsIntegrated)) ? Number(latest.lufsIntegrated) : null,
      latestTruePeakDb: latest && Number.isFinite(Number(latest.truePeakDb)) ? Number(latest.truePeakDb) : null,
    },
    stems: stems.map((s) => ({
      id: String(s.id || ''),
      name: String(s.name || ''),
      role: String(s.trackName || s.role || ''),
      gainDb: Number(s.gainDb ?? 0),
      pan: Number(s.pan ?? 0),
      eqLowDb: Number(s.eqLowDb ?? 0),
      eqMidDb: Number(s.eqMidDb ?? 0),
      eqHighDb: Number(s.eqHighDb ?? 0),
      compRatio: Number(s.compRatio ?? 2.5),
      reverbMix: Number(s.reverbMix ?? 0),
      hpf: Boolean(s.hpf),
      ducking: Boolean(s.ducking),
      muted: Boolean(s.muted),
      solo: Boolean(s.solo),
      durationSeconds: Number.isFinite(Number(s.durationSeconds)) ? Number(s.durationSeconds) : null,
    })),
    mixdowns: renders.map((m) => ({
      id: String(m.id || ''),
      format: String(m.format || 'wav'),
      durationSeconds: Number.isFinite(Number(m.durationSeconds)) ? Number(m.durationSeconds) : null,
      sampleRate: Number.isFinite(Number(m.sampleRate)) ? Number(m.sampleRate) : null,
      lufsIntegrated: Number.isFinite(Number(m.lufsIntegrated)) ? Number(m.lufsIntegrated) : null,
      truePeakDb: Number.isFinite(Number(m.truePeakDb)) ? Number(m.truePeakDb) : null,
      createdAt: formatIso(m.createdAt || m.created_at) || null,
      downloadUrl: m.blobHash ? `/api/audio/blobs/${encodeURIComponent(String(m.blobHash))}?download=1` : null,
    })),
  };
}

/** Validate optional q filter for sessions catalog export routes. */
function parseCatalogFilter(query) {
  const src = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(src)) {
    if (key !== 'q') {
      return { ok: false, error: 'invalid_export_query', message: `Unsupported query parameter: ${key}` };
    }
    if (Array.isArray(src[key]) || String(src[key]).length > 120) {
      return { ok: false, error: 'invalid_export_query', message: 'q must be a single string of at most 120 characters.' };
    }
  }
  return { ok: true, q: String(src.q || '').trim() };
}

function summarizePresets(presetsObj) {
  return Object.values(presetsObj && typeof presetsObj === 'object' ? presetsObj : {}).map((p) => ({
    id: String(p.id || ''),
    label: String(p.label || ''),
    note: String(p.note || ''),
  }));
}

function summarizeMixdownMetrics(renders) {
  let wavCount = 0, mp3Count = 0, totalDur = 0;
  const lufsVals = [];
  const peakVals = [];
  for (const m of renders) {
    if (String(m.format || 'wav').toLowerCase() === 'mp3') mp3Count += 1;
    else wavCount += 1;
    const dur = Number(m.durationSeconds);
    if (Number.isFinite(dur) && dur > 0) totalDur += dur;
    const lufs = Number(m.lufsIntegrated);
    if (m.lufsIntegrated !== null && m.lufsIntegrated !== undefined && Number.isFinite(lufs)) lufsVals.push(lufs);
    const peak = Number(m.truePeakDb);
    if (m.truePeakDb !== null && m.truePeakDb !== undefined && Number.isFinite(peak)) peakVals.push(peak);
  }
  const avgLufs = lufsVals.length ? Number((lufsVals.reduce((a, b) => a + b, 0) / lufsVals.length).toFixed(2)) : null;
  return {
    mixdownCount: renders.length,
    wavCount,
    mp3Count,
    totalMixdownDurationSeconds: Number(totalDur.toFixed(3)),
    avgLufs,
    minLufs: lufsVals.length ? Number(Math.min(...lufsVals).toFixed(2)) : null,
    maxLufs: lufsVals.length ? Number(Math.max(...lufsVals).toFixed(2)) : null,
    maxTruePeakDb: peakVals.length ? Number(Math.max(...peakVals).toFixed(2)) : null,
  };
}

/** Build an honest, allowlisted mastering & sessions summary for the signed-in producer. */
function summarizeAudioStudio(projects, mixdowns, presetsObj, generatedAt) {
  const list = Array.isArray(projects) ? projects : [];
  const renders = Array.isArray(mixdowns) ? mixdowns : [];
  const rendersByProject = new Map();
  for (const m of renders) {
    const pid = String(m.projectId || m.project_id || '');
    if (pid) rendersByProject.set(pid, (rendersByProject.get(pid) || 0) + 1);
  }
  const totalStems = list.reduce((sum, p) => sum + (Array.isArray(p.stems) ? p.stems.length : Number(p.stemCount || 0)), 0);
  return {
    generatedAt: generatedAt || new Date().toISOString(),
    summary: {
      projectCount: list.length,
      totalStems,
      ...summarizeMixdownMetrics(renders),
    },
    presets: summarizePresets(presetsObj),
    projects: list.map((p) => ({
      id: String(p.id || ''),
      title: String(p.title || ''),
      revision: Number(p.revision || 1),
      tempo: Number(p.tempo || p.master?.tempo || 120),
      sampleRate: Number(p.sampleRate || 48000),
      stemCount: Array.isArray(p.stems) ? p.stems.length : Number(p.stemCount || 0),
      mixdownCount: rendersByProject.get(String(p.id || '')) || 0,
      updatedAt: formatIso(p.updatedAt || p.updated_at) || null,
    })),
  };
}

/** Build a strictly allowlisted JSON attachment of the producer's saved sessions catalog. */
function buildProjectsCatalogJson(projects, mixdowns, presetsObj, filter, exportedAt) {
  const q = String(filter?.q || '').trim();
  const needle = q.toLowerCase();
  const list = Array.isArray(projects) ? projects : [];
  const matchedProjects = needle
    ? list.filter((p) => String(p.title || '').toLowerCase().includes(needle))
    : list;
  const matchedIds = new Set(matchedProjects.map((p) => String(p.id || '')));
  const matchedMixdowns = (Array.isArray(mixdowns) ? mixdowns : []).filter((m) => matchedIds.has(String(m.projectId || m.project_id || '')));
  const base = summarizeAudioStudio(matchedProjects, matchedMixdowns, presetsObj, exportedAt);
  return {
    exportedAt: base.generatedAt,
    filter: { q },
    summary: base.summary,
    presets: base.presets,
    projects: base.projects,
  };
}

module.exports = {
  csvCell,
  validateExportQuery,
  parseCatalogFilter,
  stemsToMixSheetCsv,
  mixdownsToCsv,
  buildSessionReportJson,
  summarizeAudioStudio,
  buildProjectsCatalogJson,
};
