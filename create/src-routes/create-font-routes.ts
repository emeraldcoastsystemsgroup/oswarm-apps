/**
 * Owner-scoped custom font library and upload routes (CREATE-TOOL-CREATE-19).
 *
 * Stores uploaded TrueType/OpenType/WOFF/WOFF2 binaries chunked at 64 KiB inside
 * owner-scoped create_fonts + create_font_parts tables (works identically across
 * PostgreSQL with FORCE RLS and native Person SQL read-only sandboxes), enforces
 * explicit usage-rights attestation and magic-byte validation before persistence,
 * and serves both the curated built-in catalog and the caller's uploaded fonts.
 *
 */
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import multer from 'multer';
import { type RequestHandler, type Router } from 'express';
import { ProjectError, type ProjectContext, type ProjectOwner } from './create-project-types';
import { exactFields, projectId } from './create-project-validation';
import { requireProjectAccess } from './create-project-authorization';
import type { CreateProjectStore } from './create-project-store';

const FONT_PART_BYTES = 65536;
const MAX_FONT_BYTES = 2 * 1024 * 1024;
const MAX_FONTS_PER_OWNER = 64;
const FONT_URL_PREFIX = '/api/create/fonts/';

export interface FontRoutesEnv {
  ctx: ProjectContext;
  store: CreateProjectStore;
}

export interface FontRoutesHelpers {
  admit: (action: 'view' | 'read' | 'create' | 'change' | 'delete' | 'export' | 'generate') => RequestHandler;
  handler: (action: 'view' | 'read' | 'create' | 'change' | 'delete' | 'export' | 'generate', fn: (req: any, res: any, owner: ProjectOwner) => Promise<void>) => RequestHandler;
  bodyParser: RequestHandler;
  reason: (error: unknown) => string | undefined;
}

interface FontLibraryMod {
  FONT_CATALOG: ReadonlyArray<{ family: string; category: string; fallback: string }>;
  normalizeFontFamilyName: (raw: unknown) => string;
  validateUploadedFontBytes: (bytes: Uint8Array) => { format: string; mimeType: string; extension: string };
}

interface FontRow {
  font_id: string; family: string; format: string; mime_type: string;
  byte_length: number; sha256: string; rights_confirmed: boolean; created_at: Date | string;
}

function loadFontLibrary(packageDir: string): Promise<FontLibraryMod> {
  const url = pathToFileURL(join(packageDir, 'tools', 'editor', 'font-library.mjs'));
  return import(url.href) as Promise<FontLibraryMod>;
}

function formatFontRow(row: FontRow) {
  return {
    id: row.font_id,
    family: row.family,
    format: row.format,
    mimeType: row.mime_type,
    bytes: Number(row.byte_length),
    sha256: row.sha256,
    rightsConfirmed: Boolean(row.rights_confirmed),
    url: `${FONT_URL_PREFIX}${row.font_id}/file`,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function parseFontUploadInput(req: any, lib: FontLibraryMod): { family: string; bytes: Buffer; format: string; mimeType: string } {
  const isMultipart = Boolean(req.file);
  const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) ? req.body : {};
  let rawBytes: Buffer;
  let rights: boolean;
  if (isMultipart) {
    exactFields(body, ['family', 'rightsConfirmed']);
    rights = body.rightsConfirmed === true || body.rightsConfirmed === 'true' || body.rightsConfirmed === '1';
    rawBytes = req.file.buffer;
  } else {
    exactFields(body, ['family', 'dataBase64', 'rightsConfirmed']);
    rights = body.rightsConfirmed === true;
    if (typeof body.dataBase64 !== 'string' || !body.dataBase64.trim() || body.dataBase64.length > 2_800_000) {
      throw new ProjectError(400, 'invalid_font_upload', 'Provide a base64-encoded font file up to 2 MiB');
    }
    rawBytes = Buffer.from(body.dataBase64.trim(), 'base64');
  }
  if (!rights) {
    throw new ProjectError(400, 'invalid_font_upload', 'Confirm that you have the right to use this font before uploading');
  }
  let family: string, meta: { format: string; mimeType: string };
  try {
    family = lib.normalizeFontFamilyName(body.family);
    meta = lib.validateUploadedFontBytes(rawBytes);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Invalid font upload';
    throw new ProjectError(rawBytes.length > MAX_FONT_BYTES ? 413 : 400, 'invalid_font_upload', msg);
  }
  return { family, bytes: rawBytes, format: meta.format, mimeType: meta.mimeType };
}

async function persistUploadedFont(
  env: FontRoutesEnv, owner: ProjectOwner, parsed: { family: string; bytes: Buffer; format: string; mimeType: string },
) {
  const id = randomUUID();
  const sha256 = createHash('sha256').update(parsed.bytes).digest('hex');
  const familyLower = parsed.family.toLowerCase();
  const parts: Array<{ idx: number; len: number; sha: string; b64: string }> = [];
  for (let offset = 0, idx = 0; offset < parsed.bytes.length; offset += FONT_PART_BYTES, idx++) {
    const slice = parsed.bytes.subarray(offset, Math.min(offset + FONT_PART_BYTES, parsed.bytes.length));
    parts.push({ idx, len: slice.length, sha: createHash('sha256').update(slice).digest('hex'), b64: slice.toString('base64') });
  }
  return env.store.transaction(owner, true, async client => {
    const countRow = (await client.query(
      'SELECT COUNT(*)::int AS c FROM create_fonts WHERE owner_issuer=$1 AND owner_sub=$2',
      [owner.issuer, owner.sub],
    )).rows[0] as { c?: number } | undefined;
    if (Number(countRow?.c || 0) >= MAX_FONTS_PER_OWNER) {
      throw new ProjectError(400, 'font_limit_reached', `You can upload at most ${MAX_FONTS_PER_OWNER} custom fonts`);
    }
    const dup = (await client.query(
      'SELECT font_id FROM create_fonts WHERE owner_issuer=$1 AND owner_sub=$2 AND family_lower=$3',
      [owner.issuer, owner.sub, familyLower],
    )).rows[0];
    if (dup) throw new ProjectError(409, 'font_family_exists', `A custom font named "${parsed.family}" already exists`);
    const inserted = (await client.query(
      `INSERT INTO create_fonts (font_id, owner_issuer, owner_sub, family, family_lower, format, mime_type, byte_length, sha256, rights_confirmed)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true)
       RETURNING font_id, family, format, mime_type, byte_length, sha256, rights_confirmed, created_at`,
      [id, owner.issuer, owner.sub, parsed.family, familyLower, parsed.format, parsed.mimeType, parsed.bytes.length, sha256],
    )).rows[0] as FontRow;
    for (const part of parts) {
      await client.query(
        `INSERT INTO create_font_parts (font_id, owner_issuer, owner_sub, part_index, byte_length, sha256, content_base64)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [id, owner.issuer, owner.sub, part.idx, part.len, part.sha, part.b64],
      );
    }
    return formatFontRow(inserted);
  }, async () => { await requireProjectAccess(env.ctx, 'read', owner); await requireProjectAccess(env.ctx, 'change', owner); });
}

async function readOwnedFontBytes(env: FontRoutesEnv, owner: ProjectOwner, id: string): Promise<{ bytes: Buffer; mimeType: string }> {
  return env.store.transaction(owner, false, async client => {
    const row = (await client.query(
      'SELECT font_id, mime_type, byte_length, sha256 FROM create_fonts WHERE font_id=$1 AND owner_issuer=$2 AND owner_sub=$3',
      [id, owner.issuer, owner.sub],
    )).rows[0] as { font_id: string; mime_type: string; byte_length: number; sha256: string } | undefined;
    if (!row) throw new ProjectError(404, 'font_not_found');
    const parts = (await client.query(
      'SELECT part_index, byte_length, sha256, content_base64 FROM create_font_parts WHERE font_id=$1 AND owner_issuer=$2 AND owner_sub=$3 ORDER BY part_index ASC',
      [id, owner.issuer, owner.sub],
    )).rows as Array<{ part_index: number; byte_length: number; sha256: string; content_base64: string }>;
    const chunks = parts.map(p => {
      const buf = Buffer.from(p.content_base64, 'base64');
      if (buf.length !== Number(p.byte_length) || createHash('sha256').update(buf).digest('hex') !== p.sha256) {
        throw new ProjectError(503, 'font_storage_integrity_error');
      }
      return buf;
    });
    const bytes = Buffer.concat(chunks);
    if (bytes.length !== Number(row.byte_length) || createHash('sha256').update(bytes).digest('hex') !== row.sha256) {
      throw new ProjectError(503, 'font_storage_integrity_error');
    }
    return { bytes, mimeType: row.mime_type };
  });
}

/** Mount GET /fonts, POST /fonts, GET /fonts/:id/file, and DELETE /fonts/:id on the Create project router. */
export function registerFontRoutes(router: Router, env: FontRoutesEnv, h: FontRoutesHelpers, packageDir: string): void {
  const fontLib = loadFontLibrary(packageDir);
  const uploadFont = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FONT_BYTES, files: 1 } }).single('font');
  const parseUploadOrJson: RequestHandler = (req, res, next) => {
    if (req.is('multipart/form-data')) return uploadFont(req, res, next);
    return h.bodyParser(req, res, next);
  };

  router.get('/fonts', h.admit('read'), h.handler('read', async (_req, res, owner) => {
    const lib = await fontLib;
    const uploaded = await env.store.transaction(owner, false, async client => {
      const rows = (await client.query(
        `SELECT font_id, family, format, mime_type, byte_length, sha256, rights_confirmed, created_at
           FROM create_fonts WHERE owner_issuer=$1 AND owner_sub=$2 ORDER BY created_at DESC`,
        [owner.issuer, owner.sub],
      )).rows as FontRow[];
      return rows.map(formatFontRow);
    });
    res.json({ builtin: lib.FONT_CATALOG, uploaded, count: lib.FONT_CATALOG.length + uploaded.length });
  }));

  router.post('/fonts', h.admit('read'), h.admit('change'), parseUploadOrJson, h.handler('change', async (req, res, owner) => {
    const parsed = parseFontUploadInput(req, await fontLib);
    await requireProjectAccess(env.ctx, 'read', owner);
    const font = await persistUploadedFont(env, owner, parsed);
    res.status(201).json({ font });
  }));

  router.get('/fonts/:id/file', h.admit('read'), h.handler('read', async (req, res, owner) => {
    const id = projectId(req.params.id);
    const { bytes, mimeType } = await readOwnedFontBytes(env, owner, id);
    await requireProjectAccess(env.ctx, 'read', owner);
    res.set('X-Content-Type-Options', 'nosniff').set('Cache-Control', 'private, no-store').type(mimeType).send(bytes);
  }));

  router.delete('/fonts/:id', h.admit('delete'), h.handler('delete', async (req, res, owner) => {
    const id = projectId(req.params.id);
    const removed = await env.store.transaction(owner, true, async client => {
      const deleted = await client.query(
        'DELETE FROM create_fonts WHERE font_id=$1 AND owner_issuer=$2 AND owner_sub=$3 RETURNING font_id',
        [id, owner.issuer, owner.sub],
      );
      return deleted.rows.length > 0;
    }, async () => requireProjectAccess(env.ctx, 'delete', owner));
    if (!removed) throw new ProjectError(404, 'font_not_found');
    res.sendStatus(204);
  }));
}
