/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.68.20: read-only helper for serving matched executive DOCX/RTF/PDF packet artifacts and zero-PII blank templates via engine/jobhunter/docx_resume.py without mutating owner packets.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.72.0: renderPacketArtifact takes kind 'parse', the job's parse résumé (Resume_Parse.docx, Word only, from docx_resume.py export-packet --kind parse), named <name>_<company>_Resume_For_Upload.docx; PARSE_FILE names the file generation writes beside the packet.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: extract employer requisition number (`extractReqTag`) from `application.json` / `ats_job_id` / Workday URL and lead every packet download filename with `<Company>_<ReqNumber>_...` via `packetFilename()`.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | 1.82.3: add standalone `kind === 'addendum'` (`Project_Addendum` PDF/DOCX/RTF/HTML preview) export and `hasProjectAddendum` / `serveAddendum` route helpers driven from owner `career_db.json` or packet `profile_snapshot` `project_ledger`.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | 1.82.4: strip interior periods (`.`) from filename stems in `cleanPart` and `safeFilename` (`Sr.` -> `Sr`, `Inc.` -> `Inc`) so ATS upload validators such as Oracle Taleo never reject uploaded files for interior periods before the extension.
 */
'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const ENGINE_DIR = path.resolve(__dirname, '..', 'engine');
const PYTHON = process.env.JOBHUNTER_PYTHON || 'python3';

const FAMILIES = new Map([
  ['standard', 'Standard'],
  ['professional', 'Professional'],
  ['leadership', 'Leadership'],
  ['technical', 'Technical'],
]);

/** The parse résumé generation writes beside a packet (engine/jobhunter/docx_parse.py FILE_NAME). */
const PARSE_FILE = 'Resume_Parse.docx';

const MIME_BY_FORMAT = Object.freeze({
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  dotx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
  rtf: 'text/rtf',
  html: 'text/html; charset=utf-8',
});

function normalizeFamily(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  return FAMILIES.get(raw.trim().toLowerCase()) || null;
}

function normalizeFormat(raw, allowDotx = false) {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!val) return 'pdf';
  if (val === 'pdf' || val === 'docx' || val === 'rtf') return val;
  if (allowDotx && val === 'dotx') return 'dotx';
  return null;
}

function safeFilename(base, ext) {
  const clean = String(base || 'Document').replace(/\./g, '').replace(/[^A-Za-z0-9_ -]+/g, '_').replace(/\s+/g, ' ').replace(/_+/g, '_').replace(/^[ _]+|[ _]+$/g, '').slice(0, 120) || 'Document';
  return `${clean}.${ext}`;
}

function extractReqTag(rawReq, rawUrl, postingId) {
  const reqStr = typeof rawReq === 'string' ? rawReq.trim() : typeof rawReq === 'number' ? String(rawReq) : '';
  const urlStr = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  const wdFrom = (s) => {
    if (!s) return '';
    const m = s.match(/_([A-Za-z]{0,6}[-_]?\d[A-Za-z0-9.-]{0,28})(?:[/?#]|$)/);
    return m ? m[1] : '';
  };
  const fmtCode = (code) => (/^(?:req|jr|wd|job|r[-_]?\d)/i.test(code) ? code : `Req-${code}`);
  const wdReq = wdFrom(reqStr);
  if (wdReq) return fmtCode(wdReq);
  if (reqStr && !/[\/\s]/.test(reqStr) && reqStr.length <= 40) {
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reqStr)) return `Req-${reqStr.slice(0, 8)}`;
    if (/\d/.test(reqStr)) return fmtCode(reqStr);
  }
  const wdUrl = wdFrom(urlStr);
  if (wdUrl) return fmtCode(wdUrl);
  if (urlStr) {
    try {
      const u = new URL(urlStr);
      for (const k of ['gh_jid', 'reqId', 'requisitionId', 'req', 'jobId', 'job_id']) {
        const v = (u.searchParams.get(k) || '').trim();
        if (v && /^[A-Za-z0-9._-]{1,32}$/.test(v) && /\d/.test(v)) return fmtCode(v);
      }
    } catch { /* ignore invalid URL */ }
  }
  const pid = Number(postingId);
  return Number.isSafeInteger(pid) && pid > 0 ? `Req-${pid}` : '';
}

function cleanPart(val, max) {
  return String(val || '').replace(/\./g, '').replace(/[^A-Za-z0-9_ -]+/g, '_').replace(/\s+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, max);
}

function packetFilename(meta, suffix, ext) {
  const co = cleanPart(meta?.company, 36) || 'Employer';
  const req = cleanPart(meta?.reqTag, 28);
  const who = cleanPart(meta?.name, 26);
  const tail = cleanPart(suffix, 28) || 'Resume';
  return safeFilename([co, req, who, tail].filter(Boolean).join('_'), ext);
}

function siblingArtifactPath(pdfPath, format) {
  if (!/\.pdf$/i.test(pdfPath)) return null;
  return pdfPath.replace(/\.pdf$/i, `.${format}`);
}

function packetMeta(packetDir, fallback = null) {
  let data = null;
  try {
    data = JSON.parse(fs.readFileSync(path.join(packetDir, 'application.json'), 'utf8'));
  } catch {
    data = null;
  }
  const name = typeof data?.profile_snapshot?.profile?.name === 'string' ? data.profile_snapshot.profile.name : '';
  const company = (typeof data?.company === 'string' && data.company.trim()) ? data.company.trim()
    : (typeof fallback?.company === 'string' ? fallback.company.trim() : '');
  const rawReq = data?.req ?? data?.ats_job_id ?? fallback?.ats_job_id ?? '';
  const rawUrl = (typeof data?.url === 'string' && data.url) ? data.url : (typeof fallback?.url === 'string' ? fallback.url : '');
  const postingId = data?.posting_id ?? fallback?.postingId ?? null;
  return {
    family: normalizeFamily(data?.template_family),
    name,
    company,
    reqTag: extractReqTag(rawReq, rawUrl, postingId),
  };
}

function runDocxCli(args) {
  const env = {
    ...process.env,
    PYTHONPATH: [ENGINE_DIR, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
    PYTHONIOENCODING: 'utf-8',
  };
  return new Promise((resolve, reject) => {
    execFile(PYTHON, ['-m', 'jobhunter.docx_resume', ...args], { env, timeout: 65000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      const start = String(stdout || '').indexOf('{');
      let parsed = null;
      if (start >= 0) {
        try { parsed = JSON.parse(String(stdout).slice(start)); } catch { parsed = null; }
      }
      if (err || !parsed || parsed.ok !== true) {
        reject(new Error(parsed?.error || String(stderr || err?.message || 'document export failed').slice(-300)));
        return;
      }
      resolve(parsed);
    });
  });
}

async function renderPacketArtifact({ packetJsonPath, kind, format, family, fallbackMeta = null, careerDbPath = '' }) {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'career-docx-export-'));
  try {
    const args = ['export-packet', '--packet-json', packetJsonPath, '--out-dir', tmpDir, '--kind', kind, '--format', format];
    if (family) args.push('--family', family);
    if (careerDbPath) args.push('--career-db', careerDbPath);
    const result = await runDocxCli(args);
    const bytes = await fsp.readFile(result.path);
    const meta = packetMeta(path.dirname(packetJsonPath), fallbackMeta);
    const suffix = kind === 'cover' ? 'Cover_Letter' : kind === 'parse' ? 'Resume_For_Upload' : kind === 'addendum' ? 'Project_Addendum' : `Resume_${result.family || 'Executive'}`;
    return { bytes, mime: MIME_BY_FORMAT[format], filename: packetFilename(meta, suffix, format), family: result.family || family || 'Professional' };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

function readJsonFileSafe(filePath) {
  if (!filePath) return null;
  try {
    const st = fs.lstatSync(filePath);
    if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || st.size > 4 * 1024 * 1024) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function hasProjectAddendum(userDir, resumePath, resolveContained) {
  const resolver = typeof resolveContained === 'function' ? resolveContained : () => null;
  const dbPath = resolver(path.join(userDir, 'career_db.json'), userDir);
  const cdb = readJsonFileSafe(dbPath);
  if (Array.isArray(cdb?.project_ledger) && cdb.project_ledger.length > 0) return true;
  if (typeof resumePath === 'string' && resumePath) {
    const resFile = resolver(resumePath, userDir);
    const appJson = resFile ? resolver(path.join(path.dirname(resFile), 'application.json'), userDir) : null;
    const appData = readJsonFileSafe(appJson);
    if (Array.isArray(appData?.profile_snapshot?.project_ledger) && appData.profile_snapshot.project_ledger.length > 0) return true;
  }
  return false;
}

async function serveAddendum({ req, res, resolved, userDir, fallbackMeta, previewCss = '', resolveContained }) {
  const packetDir = path.dirname(resolved);
  const appJson = resolveContained(path.join(packetDir, 'application.json'), userDir);
  if (!appJson) { res.status(404).json({ error: 'packet source not found' }); return; }
  const careerDbPath = resolveContained(path.join(userDir, 'career_db.json'), userDir) || '';
  if (!hasProjectAddendum(userDir, resolved, resolveContained)) {
    res.status(404).json({ error: 'no project addendum' });
    return;
  }
  const rawFamily = typeof req.query.family === 'string' && req.query.family.trim() ? req.query.family.trim() : '';
  const family = rawFamily ? normalizeFamily(rawFamily) : null;
  if (rawFamily && !family) { res.status(400).json({ error: 'Choose Standard, Professional, Leadership, or Technical.' }); return; }
  const meta = packetMeta(packetDir, fallbackMeta);
  try {
    if (req.query.as === 'html') {
      const out = await renderPacketArtifact({ packetJsonPath: appJson, kind: 'addendum', format: 'html', family: family || meta.family || '', fallbackMeta, careerDbPath });
      res.type('html').send(out.bytes.toString('utf8') + previewCss);
      return;
    }
    const format = normalizeFormat(req.query.format || 'pdf', false);
    if (!format) { res.status(400).json({ error: 'Choose pdf, docx, or rtf format.' }); return; }
    const out = await renderPacketArtifact({ packetJsonPath: appJson, kind: 'addendum', format, family: family || meta.family || '', fallbackMeta, careerDbPath });
    res.setHeader('Content-Type', out.mime);
    res.setHeader('Content-Disposition', `${req.query.format ? 'attachment' : 'inline'}; filename="${out.filename}"`);
    res.send(out.bytes);
  } catch {
    res.status(502).json({ error: 'Could not render the project addendum.' });
  }
}

async function renderBlankTemplate({ family, format }) {
  const fam = normalizeFamily(family) || 'Professional';
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'career-docx-tpl-'));
  try {
    const result = await runDocxCli(['export-template', '--out-dir', tmpDir, '--family', fam, '--format', format]);
    const bytes = await fsp.readFile(result.path);
    return { bytes, mime: MIME_BY_FORMAT[format], filename: safeFilename(`${fam}_Resume_Template`, format), family: fam };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = {
  PARSE_FILE,
  MIME_BY_FORMAT,
  normalizeFamily,
  normalizeFormat,
  safeFilename,
  extractReqTag,
  packetFilename,
  siblingArtifactPath,
  packetMeta,
  renderPacketArtifact,
  renderBlankTemplate,
  hasProjectAddendum,
  serveAddendum,
};
