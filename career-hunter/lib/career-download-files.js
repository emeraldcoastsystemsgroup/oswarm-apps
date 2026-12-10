/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.34 (the lead, 2026-12-02: two Career downloads said "Saved" inside the cockpit and saved nothing; CATALOG-CAREER-MASTER-DATA-DOWNLOAD-001 and CATALOG-CAREER-PROFESSIONAL-DOWNLOAD-002): a browser saves a file a page hands it only as a protected same-origin attachment inside the cockpit's frame, as AI Office 2.20.22 and Publishing 0.5.17 deliver theirs; a file the page built in memory (a blob link) is dropped there without a word. A résumé file the page has fetched and verified (Career's own Word, PDF or RTF, or AI Office's) is kept here for ten minutes in the person's own folder under a random name, so the page can hand the browser a link to it. Only a Word, PDF or RTF file whose first bytes are that format's, at most 8 MiB, whose SHA-256 is the one the page computed; another person's folder is never read.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.34 (CATALOG-CAREER-POSTING-TEXT-DOWNLOAD-003): the job posting as plain text is kept the same way: a .txt file of UTF-8 text with no NUL, at most 1 MiB.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.4: strip interior periods (`.`) from kept download filename stems so saved `.docx`/`.pdf`/`.rtf` attachments never trip ATS multi-dot upload validators.
 */
'use strict';
const crypto = require('node:crypto');
const path = require('node:path');

/** The folder in the person's own store, how long a file is kept, and the largest file. */
const FOLDER = 'browser-downloads';
const KEEP_MS = 10 * 60 * 1000;
const MAX_BYTES = 8 * 1024 * 1024;
/** What a kept file may be: its extension, how its bytes start. */
const KINDS = Object.freeze({ docx: (b) => b[0] === 0x50 && b[1] === 0x4b, pdf: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
  rtf: (b) => b.subarray(0, 6).toString('latin1') === '{\\rtf1',
  txt: (b) => b.length <= 1024 * 1024 && !b.includes(0) && Buffer.from(b.toString('utf8'), 'utf8').equals(b) });
const TOKEN = /^[a-f0-9]{32}$/;

const refuse = (message, status = 400) => Object.assign(new Error(message), { status });

/** @description A file name a browser may save: printable ASCII without separators or interior periods, ending in the kind's extension. */
function fileName(name, kind) {
  const stem = String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .replace(/\./g, '').replace(/[^A-Za-z0-9 _()-]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Career document';
  return `${stem}.${kind}`;
}

/** @description Remove the person's kept files older than KEEP_MS. */
function prune(fs, dir, now) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch (error) { if (error.code === 'ENOENT') return; throw error; }
  for (const name of names) {
    const file = path.join(dir, name);
    try { if (now - fs.lstatSync(file).mtimeMs > KEEP_MS) fs.rmSync(file, { force: true }); } catch { /* gone already */ }
  }
}

/**
 * @description Keep one verified file for the browser to save, and say where it is.
 * @param {object} fs - node:fs.
 * @param {string} userDir - The person's own folder.
 * @param {{name:string, kind:string, base64:string, sha256:string}} input - What the page sends.
 * @param {number} now - Milliseconds.
 * @returns {{token:string, name:string, bytes:number, sha256:string}} The kept file.
 */
function keep(fs, userDir, input, now) {
  const kind = String(input?.kind || '');
  if (!KINDS[kind]) throw refuse('Only a Word, PDF, RTF or text file is handed to the browser here.');
  if (typeof input.base64 !== 'string' || input.base64.length > Math.ceil(MAX_BYTES / 3) * 4 + 4) throw refuse('That file is larger than 8 MiB.', 413);
  const bytes = Buffer.from(input.base64, 'base64');
  if (!bytes.length || bytes.length > MAX_BYTES) throw refuse('That file is empty or larger than 8 MiB.', 413);
  if (!KINDS[kind](bytes)) throw refuse(kind === 'txt' ? 'That file is not plain text of at most 1 MiB.' : `That file is not a ${kind.toUpperCase()} file.`);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== String(input.sha256 || '')) throw refuse('The file changed on its way here. Download it again.');
  const dir = path.join(userDir, FOLDER), token = crypto.randomBytes(16).toString('hex'), name = fileName(input.name, kind);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  prune(fs, dir, now);
  fs.writeFileSync(path.join(dir, `${token}.${kind}`), bytes, { mode: 0o600 });
  fs.writeFileSync(path.join(dir, `${token}.json`), JSON.stringify({ name, kind, sha256, bytes: bytes.length }), { mode: 0o600 });
  return { token, name, bytes: bytes.length, sha256 };
}

/**
 * @description A kept file of the person's, while it is kept.
 * @param {object} fs - node:fs.
 * @param {string} userDir - The person's own folder.
 * @param {string} token - The file's random name.
 * @param {number} now - Milliseconds.
 * @returns {{name:string, kind:string, data:Buffer}|null} The file, or null when there is none.
 */
function read(fs, userDir, token, now) {
  if (!TOKEN.test(String(token || ''))) return null;
  const dir = path.join(userDir, FOLDER);
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(dir, `${token}.json`), 'utf8'));
    if (!KINDS[meta.kind]) return null;
    const file = path.join(dir, `${token}.${meta.kind}`), stat = fs.lstatSync(file);
    if (!stat.isFile() || now - stat.mtimeMs > KEEP_MS) return null;
    return { name: fileName(meta.name, meta.kind), kind: meta.kind, data: fs.readFileSync(file) };
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
    throw error;
  }
}

/**
 * @description Answer with a file as an attachment the browser saves wherever the page sits: a generic binary type, so a
 * browser never shows it in the frame instead, and the file's name.
 * @param {object} res - The response.
 * @param {string} name - The file's name.
 * @param {Buffer} data - Its bytes.
 * @returns {void}
 */
function sendAttachment(res, name, data) {
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${String(name).replace(/["\\\r\n]/g, '_')}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(data);
}

module.exports = { FOLDER, KEEP_MS, MAX_BYTES, fileName, keep, read, prune, sendAttachment };
