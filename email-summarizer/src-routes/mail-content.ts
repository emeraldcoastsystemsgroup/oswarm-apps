/**
 * Safe mail body, HTML link, and attachment metadata extraction for Intelligent Communication.
 *
 * Dependency-free helper shared by Gmail (email-app-routes) and Outlook / Graph (outlook-mailbox)
 * message detail reads so multipart and HTML emails expose safe http(s) links and attachment
 * metadata alongside the plain-text body.
 *
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                     | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com    | Extract safe http(s) HTML anchor links (entity-decoded, deduplicated, bounded, tracking-pixel filtered), plain-text bodies, and MIME attachment metadata for Gmail and Outlook message reads.
 * 2   | maintainer@emeraldcoastsystemsgroup.com    | Retain Gmail and Microsoft Graph attachmentId locators on MailAttachment and decode inline Gmail MIME attachment bytes by locator.
 */

export interface ExtractedLink {
  label: string;
  url: string;
}

export interface MailAttachment {
  filename: string;
  mimeType: string;
  size: number;
  attachmentId?: string;
}

export interface ExtractedMailContent {
  body: string;
  links: ExtractedLink[];
  attachments: MailAttachment[];
}

interface GmailPart {
  filename?: string;
  mimeType?: string;
  body?: { data?: string; size?: number; attachmentId?: string };
  parts?: unknown[];
}

const MAX_HTML_SCAN = 512 * 1024;
const MAX_LINKS = 30;
const MAX_ATTACHMENTS = 30;
const MAX_URL_LEN = 2048;
const MAX_LABEL_LEN = 200;
const MAX_FILENAME_LEN = 256;
const MAX_MIME_DEPTH = 20;

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

const ACTIONABLE_URL_RE = /(?:^|[/?&._-])(pay|payment|invoice|billing|checkout|receipt|verify|confirm|reset|download|sign|approve|portal|statement)(?:$|[/?&._-])/i;
const TRACKING_URL_RE = /(?:^|[/?&._-])(pixel|1x1|open\.gif|track\/open|beacon)(?:$|[/?&._-])/i;

/** Decode common named and numeric HTML entities in a single non-recursive pass. */
export function decodeHtmlEntities(text: string): string {
  return String(text || '').replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (match, dec, hex, named) => {
    if (named) return NAMED_ENTITIES[String(named).toLowerCase()] ?? match;
    const code = dec ? Number.parseInt(dec, 10) : Number.parseInt(hex, 16);
    const valid = code === 0x09 || code === 0x0a || code === 0x0d
      || (code >= 0x20 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff));
    return valid ? String.fromCodePoint(code) : match;
  });
}

/** Decode base64url payload data to UTF-8 text. */
export function decodeBase64Url(data: string): string {
  return Buffer.from(String(data || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}

/** Strip style/script/comments and tags from HTML into normalized readable plain text. */
export function stripHtml(html: string): string {
  const cleaned = String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(cleaned).replace(/\s+/g, ' ').trim();
}

/** Extract an HTML attribute value (quoted or unquoted) from an opening tag's attribute string. */
function extractAttr(attrs: string, name: string): string {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\\x60]+))`, 'i');
  const m = re.exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : '';
}

/** Validate and normalize an anchor href, allowing only bounded http:// or https:// URLs. */
function normalizeSafeUrl(rawHref: string): string | null {
  const decoded = decodeHtmlEntities(rawHref).trim();
  if (!decoded || decoded.length > MAX_URL_LEN || /[\u0000-\u001f\u007f]/.test(decoded)) return null;
  if (!/^https?:\/\//i.test(decoded)) return null;
  try {
    const parsed = new URL(decoded);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) return null;
    const href = parsed.toString();
    return href.length <= MAX_URL_LEN ? href : null;
  } catch {
    return null;
  }
}

/** Detect 1x1 or zero-size tracking pixel anchors so noise links are skipped. */
function isTrackingPixel(innerHtml: string, url: string): boolean {
  if (TRACKING_URL_RE.test(url)) return true;
  if (!/<img\b/i.test(innerHtml)) return false;
  const tinyWidth = /\bwidth\s*=\s*["']?(?:0|1)(?:px)?["']?/i.test(innerHtml) || /\bwidth\s*:\s*(?:0|1)px\b/i.test(innerHtml);
  const tinyHeight = /\bheight\s*=\s*["']?(?:0|1)(?:px)?["']?/i.test(innerHtml) || /\bheight\s*:\s*(?:0|1)px\b/i.test(innerHtml);
  return tinyWidth && tinyHeight;
}

/** Clean a candidate label string, removing zero-width characters and clamping length. */
function cleanLabel(raw: string): string {
  return decodeHtmlEntities(raw)
    .replace(/[\u200B-\u200D\uFEFF\u00AD\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_LABEL_LEN);
}

/** Resolve the best human-readable label for an HTML anchor from inner text, img alt, or attributes. */
function extractAnchorLabel(attrs: string, innerHtml: string): { label: string; explicit: boolean } {
  const visible = stripHtml(innerHtml).replace(/[\u200B-\u200D\uFEFF\u00AD]+/g, '').trim().slice(0, MAX_LABEL_LEN);
  if (visible) return { label: visible, explicit: true };
  const imgMatch = /<img\b([^>]{0,2048})>/i.exec(innerHtml);
  if (imgMatch) {
    const alt = cleanLabel(extractAttr(imgMatch[1], 'alt'));
    if (alt) return { label: alt, explicit: true };
  }
  const attrLabel = cleanLabel(extractAttr(attrs, 'aria-label') || extractAttr(attrs, 'title'));
  if (attrLabel) return { label: attrLabel, explicit: true };
  return { label: '', explicit: false };
}

/** Build a compact readable fallback label for an actionable image-only link. */
function fallbackLabelForUrl(url: string): string {
  const parsed = new URL(url);
  const tail = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
  return `${parsed.hostname}${tail}`.slice(0, MAX_LABEL_LEN);
}

/**
 * Extract safe, deduplicated, bounded http(s) links from HTML email content.
 * Rejects non-http(s) schemes and relative URLs, decodes HTML entities, caps link count and lengths,
 * and skips 1x1 tracking pixels or empty-label noise unless the URL itself is actionable.
 */
export function extractHtmlLinks(html: string): ExtractedLink[] {
  const source = String(html || '').slice(0, MAX_HTML_SCAN)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '');
  const out: ExtractedLink[] = [];
  const byUrl = new Map<string, { item: ExtractedLink; explicit: boolean }>();
  const anchorRe = /<a\b([^>]{0,4096})>([\s\S]{0,4096}?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRe.exec(source)) !== null) {
    const url = normalizeSafeUrl(extractAttr(match[1], 'href'));
    if (!url) continue;
    const extracted = extractAnchorLabel(match[1], match[2]);
    let label = extracted.label;
    if (!label) {
      if (isTrackingPixel(match[2], url) || !ACTIONABLE_URL_RE.test(url)) continue;
      label = fallbackLabelForUrl(url);
    }
    const existing = byUrl.get(url);
    if (existing) {
      if (!existing.explicit && extracted.explicit) {
        existing.item.label = label;
        existing.explicit = true;
      }
      continue;
    }
    if (out.length >= MAX_LINKS) break;
    const item: ExtractedLink = { label, url };
    out.push(item);
    byUrl.set(url, { item, explicit: extracted.explicit });
  }
  return out;
}

/** Clean a MIME filename/contentType string and clamp length. */
function cleanMeta(value: unknown, max: number): string {
  return String(value ?? '').replace(/[\r\n\u0000-\u001f]+/g, ' ').trim().slice(0, max);
}

/** Walk a Gmail MIME payload tree to collect plain text, HTML parts, and named attachments. */
function walkGmailParts(
  payload: unknown,
  state: { plain: string[]; html: string[]; attachments: MailAttachment[] },
  depth: number,
): void {
  if (!payload || typeof payload !== 'object' || depth > MAX_MIME_DEPTH) return;
  const p = payload as GmailPart;
  const filename = cleanMeta(p.filename, MAX_FILENAME_LEN);
  const mimeType = cleanMeta(p.mimeType, 128).toLowerCase();
  if (filename) {
    if (state.attachments.length < MAX_ATTACHMENTS) {
      const rawSize = Number(p.body?.size);
      const size = Number.isFinite(rawSize) && rawSize >= 0 ? Math.trunc(rawSize) : 0;
      const partId = cleanMeta((p as GmailPart & { partId?: unknown }).partId, 64);
      const rawId = cleanMeta(p.body?.attachmentId, 512);
      const attachmentId = rawId || (p.body?.data ? `inline-${partId || state.attachments.length}` : '');
      state.attachments.push({
        filename,
        mimeType: mimeType || 'application/octet-stream',
        size,
        ...(attachmentId ? { attachmentId } : {}),
      });
    }
    return;
  }
  if (mimeType === 'text/plain' && p.body?.data) state.plain.push(decodeBase64Url(p.body.data));
  else if (mimeType === 'text/html' && p.body?.data) state.html.push(decodeBase64Url(p.body.data));
  if (Array.isArray(p.parts)) {
    for (const part of p.parts) walkGmailParts(part, state, depth + 1);
  }
}

/** Extract plain-text body, safe HTML links, and attachment metadata from a Gmail message payload. */
export function extractGmailContent(payload: unknown): ExtractedMailContent {
  const state = { plain: [] as string[], html: [] as string[], attachments: [] as MailAttachment[] };
  walkGmailParts(payload, state, 0);
  const plainBody = state.plain.filter((t) => t.length > 0).join('\n\n');
  const htmlCombined = state.html.join('\n');
  const body = plainBody || (htmlCombined ? stripHtml(htmlCombined) : '');
  const links = htmlCombined ? extractHtmlLinks(htmlCombined) : [];
  return { body, links, attachments: state.attachments };
}

/** Normalize optional Microsoft Graph attachment entries into MailAttachment[]. */
export function normalizeGraphAttachments(raw: unknown): MailAttachment[] {
  if (!Array.isArray(raw)) return [];
  const out: MailAttachment[] = [];
  for (const entry of raw) {
    if (out.length >= MAX_ATTACHMENTS) break;
    const item = (entry || {}) as { id?: unknown; name?: unknown; contentType?: unknown; size?: unknown };
    const filename = cleanMeta(item.name, MAX_FILENAME_LEN);
    if (!filename) continue;
    const mimeType = cleanMeta(item.contentType, 128).toLowerCase() || 'application/octet-stream';
    const rawSize = Number(item.size);
    const attachmentId = cleanMeta(item.id, 512);
    out.push({
      filename,
      mimeType,
      size: Number.isFinite(rawSize) && rawSize >= 0 ? Math.trunc(rawSize) : 0,
      ...(attachmentId ? { attachmentId } : {}),
    });
  }
  return out;
}

/** Find and decode an inline Gmail MIME attachment part by synthetic `inline-*` or body attachmentId. */
export function findGmailAttachmentPart(
  payload: unknown,
  targetId: string,
  state = { count: 0 },
  depth = 0,
): { filename: string; mimeType: string; data: Buffer } | null {
  if (!payload || typeof payload !== 'object' || depth > MAX_MIME_DEPTH) return null;
  const p = payload as GmailPart & { partId?: unknown };
  const filename = cleanMeta(p.filename, MAX_FILENAME_LEN);
  const mimeType = cleanMeta(p.mimeType, 128).toLowerCase() || 'application/octet-stream';
  if (filename) {
    const partId = cleanMeta(p.partId, 64);
    const rawId = cleanMeta(p.body?.attachmentId, 512);
    const locator = rawId || (p.body?.data ? `inline-${partId || state.count}` : '');
    state.count += 1;
    if (locator === targetId && p.body?.data) {
      const normalized = String(p.body.data).replace(/-/g, '+').replace(/_/g, '/');
      return { filename, mimeType, data: Buffer.from(normalized, 'base64') };
    }
    return null;
  }
  if (!Array.isArray(p.parts)) return null;
  for (const child of p.parts) {
    const hit = findGmailAttachmentPart(child, targetId, state, depth + 1);
    if (hit) return hit;
  }
  return null;
}
