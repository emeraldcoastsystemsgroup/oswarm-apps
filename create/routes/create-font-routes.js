"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerFontRoutes = registerFontRoutes;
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
const node_crypto_1 = require("node:crypto");
const node_path_1 = require("node:path");
const node_url_1 = require("node:url");
const multer_1 = __importDefault(require("multer"));
const create_project_types_1 = require("./create-project-types");
const create_project_validation_1 = require("./create-project-validation");
const create_project_authorization_1 = require("./create-project-authorization");
const FONT_PART_BYTES = 65536;
const MAX_FONT_BYTES = 2 * 1024 * 1024;
const MAX_FONTS_PER_OWNER = 64;
const FONT_URL_PREFIX = '/api/create/fonts/';
function loadFontLibrary(packageDir) {
    const url = (0, node_url_1.pathToFileURL)((0, node_path_1.join)(packageDir, 'tools', 'editor', 'font-library.mjs'));
    return import(url.href);
}
function formatFontRow(row) {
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
function parseFontUploadInput(req, lib) {
    const isMultipart = Boolean(req.file);
    const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) ? req.body : {};
    let rawBytes;
    let rights;
    if (isMultipart) {
        (0, create_project_validation_1.exactFields)(body, ['family', 'rightsConfirmed']);
        rights = body.rightsConfirmed === true || body.rightsConfirmed === 'true' || body.rightsConfirmed === '1';
        rawBytes = req.file.buffer;
    }
    else {
        (0, create_project_validation_1.exactFields)(body, ['family', 'dataBase64', 'rightsConfirmed']);
        rights = body.rightsConfirmed === true;
        if (typeof body.dataBase64 !== 'string' || !body.dataBase64.trim() || body.dataBase64.length > 2_800_000) {
            throw new create_project_types_1.ProjectError(400, 'invalid_font_upload', 'Provide a base64-encoded font file up to 2 MiB');
        }
        rawBytes = Buffer.from(body.dataBase64.trim(), 'base64');
    }
    if (!rights) {
        throw new create_project_types_1.ProjectError(400, 'invalid_font_upload', 'Confirm that you have the right to use this font before uploading');
    }
    let family, meta;
    try {
        family = lib.normalizeFontFamilyName(body.family);
        meta = lib.validateUploadedFontBytes(rawBytes);
    }
    catch (error) {
        const msg = error instanceof Error ? error.message : 'Invalid font upload';
        throw new create_project_types_1.ProjectError(rawBytes.length > MAX_FONT_BYTES ? 413 : 400, 'invalid_font_upload', msg);
    }
    return { family, bytes: rawBytes, format: meta.format, mimeType: meta.mimeType };
}
async function persistUploadedFont(env, owner, parsed) {
    const id = (0, node_crypto_1.randomUUID)();
    const sha256 = (0, node_crypto_1.createHash)('sha256').update(parsed.bytes).digest('hex');
    const familyLower = parsed.family.toLowerCase();
    const parts = [];
    for (let offset = 0, idx = 0; offset < parsed.bytes.length; offset += FONT_PART_BYTES, idx++) {
        const slice = parsed.bytes.subarray(offset, Math.min(offset + FONT_PART_BYTES, parsed.bytes.length));
        parts.push({ idx, len: slice.length, sha: (0, node_crypto_1.createHash)('sha256').update(slice).digest('hex'), b64: slice.toString('base64') });
    }
    return env.store.transaction(owner, true, async (client) => {
        const countRow = (await client.query('SELECT COUNT(*)::int AS c FROM create_fonts WHERE owner_issuer=$1 AND owner_sub=$2', [owner.issuer, owner.sub])).rows[0];
        if (Number(countRow?.c || 0) >= MAX_FONTS_PER_OWNER) {
            throw new create_project_types_1.ProjectError(400, 'font_limit_reached', `You can upload at most ${MAX_FONTS_PER_OWNER} custom fonts`);
        }
        const dup = (await client.query('SELECT font_id FROM create_fonts WHERE owner_issuer=$1 AND owner_sub=$2 AND family_lower=$3', [owner.issuer, owner.sub, familyLower])).rows[0];
        if (dup)
            throw new create_project_types_1.ProjectError(409, 'font_family_exists', `A custom font named "${parsed.family}" already exists`);
        const inserted = (await client.query(`INSERT INTO create_fonts (font_id, owner_issuer, owner_sub, family, family_lower, format, mime_type, byte_length, sha256, rights_confirmed)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true)
       RETURNING font_id, family, format, mime_type, byte_length, sha256, rights_confirmed, created_at`, [id, owner.issuer, owner.sub, parsed.family, familyLower, parsed.format, parsed.mimeType, parsed.bytes.length, sha256])).rows[0];
        for (const part of parts) {
            await client.query(`INSERT INTO create_font_parts (font_id, owner_issuer, owner_sub, part_index, byte_length, sha256, content_base64)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`, [id, owner.issuer, owner.sub, part.idx, part.len, part.sha, part.b64]);
        }
        return formatFontRow(inserted);
    }, async () => { await (0, create_project_authorization_1.requireProjectAccess)(env.ctx, 'read', owner); await (0, create_project_authorization_1.requireProjectAccess)(env.ctx, 'change', owner); });
}
async function readOwnedFontBytes(env, owner, id) {
    return env.store.transaction(owner, false, async (client) => {
        const row = (await client.query('SELECT font_id, mime_type, byte_length, sha256 FROM create_fonts WHERE font_id=$1 AND owner_issuer=$2 AND owner_sub=$3', [id, owner.issuer, owner.sub])).rows[0];
        if (!row)
            throw new create_project_types_1.ProjectError(404, 'font_not_found');
        const parts = (await client.query('SELECT part_index, byte_length, sha256, content_base64 FROM create_font_parts WHERE font_id=$1 AND owner_issuer=$2 AND owner_sub=$3 ORDER BY part_index ASC', [id, owner.issuer, owner.sub])).rows;
        const chunks = parts.map(p => {
            const buf = Buffer.from(p.content_base64, 'base64');
            if (buf.length !== Number(p.byte_length) || (0, node_crypto_1.createHash)('sha256').update(buf).digest('hex') !== p.sha256) {
                throw new create_project_types_1.ProjectError(503, 'font_storage_integrity_error');
            }
            return buf;
        });
        const bytes = Buffer.concat(chunks);
        if (bytes.length !== Number(row.byte_length) || (0, node_crypto_1.createHash)('sha256').update(bytes).digest('hex') !== row.sha256) {
            throw new create_project_types_1.ProjectError(503, 'font_storage_integrity_error');
        }
        return { bytes, mimeType: row.mime_type };
    });
}
/** Mount GET /fonts, POST /fonts, GET /fonts/:id/file, and DELETE /fonts/:id on the Create project router. */
function registerFontRoutes(router, env, h, packageDir) {
    const fontLib = loadFontLibrary(packageDir);
    const uploadFont = (0, multer_1.default)({ storage: multer_1.default.memoryStorage(), limits: { fileSize: MAX_FONT_BYTES, files: 1 } }).single('font');
    const parseUploadOrJson = (req, res, next) => {
        if (req.is('multipart/form-data'))
            return uploadFont(req, res, next);
        return h.bodyParser(req, res, next);
    };
    router.get('/fonts', h.admit('read'), h.handler('read', async (_req, res, owner) => {
        const lib = await fontLib;
        const uploaded = await env.store.transaction(owner, false, async (client) => {
            const rows = (await client.query(`SELECT font_id, family, format, mime_type, byte_length, sha256, rights_confirmed, created_at
           FROM create_fonts WHERE owner_issuer=$1 AND owner_sub=$2 ORDER BY created_at DESC`, [owner.issuer, owner.sub])).rows;
            return rows.map(formatFontRow);
        });
        res.json({ builtin: lib.FONT_CATALOG, uploaded, count: lib.FONT_CATALOG.length + uploaded.length });
    }));
    router.post('/fonts', h.admit('read'), h.admit('change'), parseUploadOrJson, h.handler('change', async (req, res, owner) => {
        const parsed = parseFontUploadInput(req, await fontLib);
        await (0, create_project_authorization_1.requireProjectAccess)(env.ctx, 'read', owner);
        const font = await persistUploadedFont(env, owner, parsed);
        res.status(201).json({ font });
    }));
    router.get('/fonts/:id/file', h.admit('read'), h.handler('read', async (req, res, owner) => {
        const id = (0, create_project_validation_1.projectId)(req.params.id);
        const { bytes, mimeType } = await readOwnedFontBytes(env, owner, id);
        await (0, create_project_authorization_1.requireProjectAccess)(env.ctx, 'read', owner);
        res.set('X-Content-Type-Options', 'nosniff').set('Cache-Control', 'private, no-store').type(mimeType).send(bytes);
    }));
    router.delete('/fonts/:id', h.admit('delete'), h.handler('delete', async (req, res, owner) => {
        const id = (0, create_project_validation_1.projectId)(req.params.id);
        const removed = await env.store.transaction(owner, true, async (client) => {
            const deleted = await client.query('DELETE FROM create_fonts WHERE font_id=$1 AND owner_issuer=$2 AND owner_sub=$3 RETURNING font_id', [id, owner.issuer, owner.sub]);
            return deleted.rows.length > 0;
        }, async () => (0, create_project_authorization_1.requireProjectAccess)(env.ctx, 'delete', owner));
        if (!removed)
            throw new create_project_types_1.ProjectError(404, 'font_not_found');
        res.sendStatus(204);
    }));
}
