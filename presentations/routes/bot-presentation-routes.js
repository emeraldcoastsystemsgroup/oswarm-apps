/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                    | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com   | Replace person-facing OSHAL product references with Open Swarm / plain app names (BRAND-4).
 */
"use strict";
/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * DATE/TIME           | AUTHOR                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 2026-03-17 16:07:00 | roger.murphy@agenticfederal.us   | Initial section-based presentation generation routes for presentation-bot
 * 2026-06-16 10:50:00 | roger.murphy@agenticfederal.us   | POST /pptx — render a REAL .pptx (pptxgenjs) and save it to the caller's Dropbox file space (the Presenton replacement). Accepts structured `sections` OR a `topic` (the comms bot drafts the outline). Falls back to a direct download when Dropbox isn't connected. Needs ctx for the connector token + bot.
 * 2026-06-17 09:45:00 | roger.murphy@emeraldcoastsystemsgroup.com | ADR-043 — decks save to the deck-builder bot's own subfolder (oshal/{bot-id}/); persist the outline so the surface can show a real preview; /list scans the store (authoritative) and merges the table as a metadata cache so added/removed decks are reflected.
 * 2026-07-16 16:10:00 | roger.murphy@emeraldcoastsystemsgroup.com | Real template selection: GET /themes serves the theme + layout catalog; POST /pptx takes theme/byline/subtitle/autoLayout and persists the theme so "My decks" can show it. The AI-draft prompt now teaches the comms bot the layout micro-syntax, so an AI deck comes back with charts/KPIs/quotes instead of twelve identical bullet slides.
 * 2026-07-17 19:50:00 | roger.murphy@emeraldcoastsystemsgroup.com | ADR-103 AI Office: POST /docx and /xlsx render the SAME outline through the same themes as Word and Excel — one shared handler; artifacts save to the same bot store; oshal_presentations gains a `format` column so "My decks" can badge the kind.
 * 2026-07-18 20:30:00 | roger.murphy@emeraldcoastsystemsgroup.com | AI Office residue: DELETE /file (owner-scoped — store copy via deleteStoredFile's recycle semantics + the caller's table rows) and POST /email (render the current outline and send it as an attachment over the user's OWN mailbox — sendGmail, else the Graph sibling; behind the standard confirm:true 428 gate because generation is not consent to broadcast).
 * 2026-07-18 21:10:00 | roger.murphy@emeraldcoastsystemsgroup.com | DELETE /file follows the ROW's provider when it says oshal-local (deterministic path, no folder prefs) — live QA orphaned local copies behind a target switch; other cross-provider rows keep current-target semantics because their folder config may have drifted since the save.
 * 2026-07-19 18:30:00 | roger.murphy@emeraldcoastsystemsgroup.com | Carved out of OSHAL core into the presentations app package (ADR-085 Wave 2, "skill with a surface" — the deck-generation ENGINE stays a kernel skill; this app is the AI Office surface + studio routes over it). Standard (ctx) factory; the surface serves from ctx.appPackageDir/tools (load-time env fallback, D10); shared core helpers (storage-target skill, inline-bot-execution, connectors, email senders) import via @/app/routes aliases; ensurePresentationsSchema appends buildOwnerRlsPolicyStatements (A1.2 fresh-DB chokepoint parity with migration 060).
 * 2026-08-06 00:00:00 | maintainer@emeraldcoastsystemsgroup.com | ADR-043 item A — make the resolved save destination visible before a paid render. GET /destination resolves only the authenticated caller's Files target; a validated `?provider=` previews a one-off override through the same cleanOverride contract as Generate. Anonymous calls stop before preference lookup and lookup failures return 502 rather than guessing a provider.
 * 2026-09-11 18:00:00 | maintainer@emeraldcoastsystemsgroup.com | GET /starters — the purpose-first starter catalog (office-starters.ts), per kind and grouped, served like /themes so the studio and the Create front door render one catalog.
 * 2026-09-25 22:00:00 | maintainer@emeraldcoastsystemsgroup.com | Approval-gated POST /slack uploads one rendered Office artifact through the caller's own Slack user token.
 * 2026-09-26 06:22:00 | maintainer@emeraldcoastsystemsgroup.com | Run the Guide's tool-less structured editor proposal as protected direct reasoning, not agentic execution.
 * 2026-10-01 15:40:00 | maintainer@emeraldcoastsystemsgroup.com | Brand looks (2.13.0): POST /pptx, /docx, /xlsx, /email and /slack take `brand` ({ base, colors, fonts }, the caller's Create kit as the studio read it in their own session); the kernel's brandTheme rebuilds and validates it and the file is drawn in the kit's exact colors and faces. The record and the response name the look `brand:<base>`. An invalid kit is a 400 with the engine's reason, checked before any outline draft, render, save or send. POST /brand-look returns the built look so the studio can show it beside the ten looks. Refusals are matched by the kernel's stable code, so on a framework without brand looks the catch blocks still answer (POST /brand-look fails there, and the studio keeps the nearest built-in look).
 * 2026-10-10 00:00:00 | maintainer@emeraldcoastsystemsgroup.com | Native kernel egress (OSHAL_EGRESS=kernel): POST /email sends through gmail.googleapis.com (connector gmail) or graph.microsoft.com (connector outlook) with the package's own fenced MIME builder instead of the bridge's inert senders, which answered {} so a send read as delivered; POST /slack runs the external-upload sequence through slack.com (connector slack) and the pre-signed files.slack.com URL instead of the refused framework Slack client. Neither request carries an Authorization header: the kernel applies the caller's connection. Connection state comes from connectors.metadata (Gmail first, then Microsoft, as before), and a missing, lapsed or kernel-refused connection answers the same 409 no_mail_connection / no_slack_connection. Outside the kernel both routes are unchanged.
 * 2026-10-11 12:00:00 | maintainer@emeraldcoastsystemsgroup.com | The topic outline ("AI draft") runs on this package's own declared deck-builder bot (a0000000-0000-0000-0000-000000000042) instead of the platform comms bot b0000000-0000-0000-0000-000000000001, which the native kernel refuses as "requested bot is not declared by this application"; the draft spun and then failed. Guarded by scripts/check-store-bots.test.mjs.
 * 2026-10-11 18:00:00 | maintainer@emeraldcoastsystemsgroup.com | A saved topic draft answers with the title and the outline it drafted (title + content per slide), so the studio fills its Title and Outline after "AI draft" instead of leaving both empty with every connected action refusing "select or enter the work first".
 * 2026-10-11 20:00:00 | maintainer@emeraldcoastsystemsgroup.com | The "My decks" record of a saved Office file is awaited before the response: the native kernel refuses a package's SQL once its request has answered, so the fire-and-forget INSERT never ran (live: every deck listed with createdAt null, shown as 'Dec 31', no slide count, and Delete answered rows: 0). A failed record is still logged and never fails the saved file.
 * 2026-10-12 23:30:00 | maintainer@emeraldcoastsystemsgroup.com | Sweep 10: the AI draft failed intermittently with the raw parser text "Unterminated string in JSON at position 4444": the deck-builder's outline stopped at the 2048-token default output budget (usage_out 2048). The draft now asks for 8192 output tokens, reads the outline with outline-json.ts (a cut-off array keeps its complete slides when at least half survived, said in the answer's `note`), and a draft that still fails answers 502 with plain words and a code (outline_cut_off / outline_missing), never a parser message.
 * 2026-11-03 21:30:00 | maintainer@emeraldcoastsystemsgroup.com | The Guide and the 2.15.0 design row meet: cleanBullet normalizes any #image: bullet that is not a short https URL to "#image: (attached)" on BOTH crossings (the draft state sent to the model and the model's returned slide actions), so image bytes never enter the prompt and a returned marker never lands in the outline; guidePrompt teaches the design directives (#layout:/#image:/#caption:, with the real layout ids) and that an attached image is the person's and survives the model's edits.
 * 2026-11-03 23:30:00 | maintainer@emeraldcoastsystemsgroup.com | Office defaults to paper (Roger, on the phone demo: "Word excel PowerPoint... update the default background color"): STUDIO_DEFAULT_THEME = 'executive' is what /themes serves as defaultTheme and what a render that names no look (the demo seeds, automatic tool writes) gets — the pinned engine's midnight default is unchanged for its other callers, and an explicit theme or brand kit still wins everywhere.
 * 2026-11-21 08:40:00 | maintainer@emeraldcoastsystemsgroup.com | 2.20.12 (CREATE-TOOL-PRESENTATIONS-08): preserve bounded per-slide speaker notes (`notes`, up to 4000 chars) in `previewOutline` (Edit & regenerate / reopen), topic drafts, and Guide `update_slide` / `add_slide` / `set_outline` actions while rejecting non-string `notes`.
 * 2026-11-25 10:00:00 | maintainer@emeraldcoastsystemsgroup.com | 2.20.13 (CREATE-TOOL-PRESENTATIONS-04, -15, -20): persist bounded cover `subtitle` (up to 200 chars) in `previewOutline` / `GET /list` and office responses for Edit & regenerate reopen parity, accept Guide `set_subtitle` and `set_title.subtitle`, and include current cover subtitle in Guide prompts.
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensurePresentationsSchema = ensurePresentationsSchema;
exports.createBotPresentationRoutes = createBotPresentationRoutes;
const express_1 = require("express");
const path = __importStar(require("path"));
const logger_1 = require("@/shared/logger");
const database_1 = require("@/shared/services/database");
const presentation_generation_1 = require("@/features/presentation-generation");
const agent_management_1 = require("@/features/agent-management");
const storage_target_1 = require("@/app/routes/storage-target");
const inline_bot_execution_1 = require("@/app/routes/inline-bot-execution");
const outline_json_1 = require("./outline-json");
const connectors_routes_1 = require("@/app/routes/connectors-routes");
const slack_client_1 = require("@/app/routes/slack-client");
const email_routes_1 = require("@/app/routes/email-routes");
const explicit_write_confirmation_1 = require("@/shared/security/explicit-write-confirmation");
const office_starters_1 = require("./office-starters");
const office_authorization_1 = require("./office-authorization");
const kernel_delivery_1 = require("./kernel-delivery");
/** Load-time-only fallback for frameworks predating ctx.appPackageDir (D10). */
const LOAD_TIME_PACKAGE_DIR = process.env.OSHAL_APP_PACKAGE_DIR || '';
const logger = (0, logger_1.createChildLogger)({ module: 'bot-presentation-routes' });
const engine = new presentation_generation_1.PresentationEngine();
/** The Presentations app's own bot (deck-builder) — owns the deck store under oshal/{bot-id}/. */
const DECK_BUILDER_AGENT_ID = 'a0000000-0000-0000-0000-000000000042';
/** Bot-scoped store path for generated decks (ADR-043). */
const DECK_SUBFOLDER = `oshal/${DECK_BUILDER_AGENT_ID}`;
const botClient = new agent_management_1.BotNodeClient((0, agent_management_1.createRegistryEndpointResolver)());
/** The honest answer when the caller has no usable Slack connection. */
const NO_SLACK = { error: 'no_slack_connection', message: 'Connect Slack with file-upload permission in /utilities before delivering an artifact.' };
/** Signed-in caller's OIDC sub. */
function callerSub(req) {
    const u = req.oidc?.user;
    return u?.sub ? String(u.sub) : null;
}
/**
 * The authoring micro-syntax, as taught to the bots. Kept in one place because both the
 * AI-draft prompt and the guide prompt must describe it identically — if they drift, the
 * guide teaches a syntax the drafter doesn't emit. Mirrors `slide-content-parser`.
 */
const SYNTAX_BRIEF = [
    'A slide "content" body may use this syntax — the renderer picks a real layout from its shape:',
    '  plain lines            -> bullets',
    '  ## Heading             -> a column/panel heading; lines under it are its bullets (2 groups = comparison, 4 = quadrant)',
    '  | A | B |              -> a markdown table row (first row = header)',
    '  > quoted sentence      -> a pull quote, followed by "— Attribution"',
    '  94% :: uptime          -> a "value :: caption" pair (1 = big number, 2-4 = KPI tiles)',
    '  Q1 2026 :: Beta        -> date-like labels make a timeline',
    '  Q3: 240                -> "label: number" points make a chart (3+ time labels = line, a share/mix = pie, else bar)',
    '  #layout: kpi-grid      -> force a layout by id',
    'Use REAL structure where the content has it — a deck of only bullet slides is a failure.',
    'Never invent facts or metrics: if a number is a placeholder, write it as one (e.g. "TBD :: replace me").',
].join('\n');
/** Output tokens one outline may use: the kernel's 2048 default cut a six-slide outline off mid-string. */
const OUTLINE_MAX_OUTPUT_TOKENS = 8192;
/** Ask this package's deck-builder bot for a slide outline on a topic; parse its JSON into sections (and say when its end was cut off). */
async function outlineFromTopic(ctx, sub, topic, slideCount) {
    const prompt = [
        `Create a ${slideCount}-slide presentation outline on: ${topic}.`,
        'Output ONLY a valid JSON array (no prose, no markdown fences) of objects:',
        '[{"title":"Slide title","content":"point one\\npoint two","layout":"bullets","notes":"optional speaker note"}]',
        '"layout" is OPTIONAL — omit it and the renderer infers one from the content. Include it only when you mean it.',
        SYNTAX_BRIEF,
        'Vary the deck: open with the story, use a statement or quote to land the key idea, a chart or KPI tiles where',
        'there are numbers, and close with next steps. Each slide: a short title + 3-5 concise points.',
    ].join('\n');
    // The native kernel reads max_output_tokens from the bot request; the framework's request type does not name it.
    const request = {
        text: prompt, taskId: `pptx-${sub}`, workspaceFolderId: `pptx-${sub}`,
        agentId: DECK_BUILDER_AGENT_ID, agenticMode: true, direct: true, userSub: sub, max_output_tokens: OUTLINE_MAX_OUTPUT_TOKENS,
    };
    const result = await (0, inline_bot_execution_1.executeBotOrInline)(ctx, botClient, DECK_BUILDER_AGENT_ID, request);
    const { slides, cutOff } = (0, outline_json_1.parseOutline)(String(result.response || ''), slideCount);
    return { slides: slides, cutOff };
}
/**
 * @description The look a render draws. With `brand` (the caller's brand kit as the studio read it
 * from Create in their own session: `{ base, colors, fonts }`) the kernel's brandTheme rebuilds
 * and validates it, so a client can never hand the renderer a look it built itself. Otherwise a
 * built-in look id, and an unknown id is the default look, as it always was.
 * @param body - the request body.
 * @returns a built-in look id, or the validated brand look.
 * @throws BrandLookError when `brand` is present but invalid; the caller answers 400.
 */
function lookFrom(body) {
    if (body.brand !== undefined && body.brand !== null)
        return (0, presentation_generation_1.brandTheme)(body.brand);
    return (0, presentation_generation_1.isThemeId)(body.theme) ? body.theme : STUDIO_DEFAULT_THEME;
}
/** Office products default to paper, not a dark canvas (Roger, 2026-11-03: "Word excel PowerPoint
 *  come on... update the default background color"): the studio's pre-picked look and an API call
 *  that names no look render 'executive' (white canvas, charcoal ink). The ENGINE's own
 *  DEFAULT_THEME_ID stays midnight for its other callers; an explicit theme or brand always wins. */
const STUDIO_DEFAULT_THEME = 'executive';
/**
 * @description What a record and a response call a look: its id, which for a brand look is
 * `brand:<base>`, so a file's provenance names the brand look and the layout it was drawn on.
 * @param look - the look a render used.
 * @returns the look's id.
 */
function lookName(look) {
    return typeof look === 'string' ? look : look.id;
}
/**
 * @description Whether a caught error is the kernel's brand-look refusal, matched by its stable
 * code (`invalid_brand_look`) rather than through a kernel export, so on a framework that predates
 * brand looks this compiled route's catch blocks still answer instead of throwing.
 * @param err - anything caught.
 * @returns true for a brand-look refusal.
 */
function isLookRefusal(err) {
    return !!err && typeof err === 'object' && err.code === 'invalid_brand_look';
}
/**
 * @description Answer a refused brand look: 400 with the engine's readable reason, and a log line.
 * @param res - the response.
 * @param err - the BrandLookError.
 * @param where - which route refused it, for the log.
 */
function refuseLook(res, err, where) {
    logger.warn({ err: err.message, where }, 'brand look refused');
    res.status(400).json({ error: 'invalid_brand_look', message: err.message });
}
/** Validate an optional per-save target override (the "Save to…" choice). */
function cleanOverride(t) {
    const o = (t || {});
    const provider = String(o.provider || '');
    if (!['dropbox', 'oshal-local', 'github', 'google-drive', 'onedrive'].includes(provider))
        return undefined;
    return { provider: provider, folder: o.folder ? String(o.folder) : undefined, repo: o.repo ? String(o.repo) : undefined };
}
/** A lightweight per-user record of each generated deck, so the studio's "My decks" list
 *  works across every storage backend (Dropbox/GitHub/local) without re-listing each one. */
async function ensurePresentationsSchema(pool) {
    await (0, database_1.runRuntimeSchemaBootstrap)({
        pool,
        moduleName: 'presentations routes',
        statements: [
            `CREATE TABLE IF NOT EXISTS oshal_presentations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_sub TEXT NOT NULL,
        title TEXT NOT NULL,
        file_name TEXT NOT NULL,
        provider TEXT,
        download_url TEXT,
        url TEXT,
        slides INTEGER,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
            'ALTER TABLE oshal_presentations ADD COLUMN IF NOT EXISTS outline JSONB',
            'ALTER TABLE oshal_presentations ADD COLUMN IF NOT EXISTS theme TEXT',
            "ALTER TABLE oshal_presentations ADD COLUMN IF NOT EXISTS format TEXT NOT NULL DEFAULT 'pptx'",
            'CREATE INDEX IF NOT EXISTS idx_presentations_user ON oshal_presentations(user_sub, created_at DESC)',
            // A1.2 chokepoint: a fresh DB must never leave this owner-keyed table policy-less between
            // lazy creation and a migration-060 re-run (same fix as the movies→purchasing carves).
            ...(0, database_1.buildOwnerRlsPolicyStatements)('oshal_presentations', 'user_sub'),
        ],
        requirements: [
            {
                table: 'oshal_presentations',
                columns: ['id', 'user_sub', 'title', 'file_name', 'provider', 'download_url', 'url', 'slides', 'created_at', 'outline', 'theme', 'format'],
            },
        ],
    });
}
/** Maximum speaker-notes length per slide carried across saves, imports and Guide actions. */
const MAX_NOTES_LENGTH = 4000;
/** Maximum cover subtitle length carried across saves, reopens, exports and Guide actions. */
const MAX_SUBTITLE_LENGTH = 200;
/** Bound an optional string speaker-notes field; non-strings return undefined. */
function cleanNotes(raw) {
    return typeof raw === 'string' ? raw.slice(0, MAX_NOTES_LENGTH) : undefined;
}
/** Bound an optional single-line cover subtitle string; non-strings return undefined (empty string allowed to clear). */
function cleanSubtitle(raw) {
    return typeof raw === 'string' ? raw.replace(/[\r\n]+/g, ' ').trim().slice(0, MAX_SUBTITLE_LENGTH) : undefined;
}
/** Extract the saved cover subtitle from a stored outline record (if present). */
function savedSubtitle(outline) {
    if (!Array.isArray(outline) || !outline.length)
        return null;
    const raw = outline[0]?.coverSubtitle;
    const cleaned = cleanSubtitle(raw);
    return cleaned ? cleaned : null;
}
/** Retain complete draft source for Edit & regenerate, not the old cropped preview. */
function previewOutline(sections, subtitle) {
    const coverSub = cleanSubtitle(subtitle);
    return sections.map((s, idx) => {
        const notes = cleanNotes(s.notes);
        return {
            title: String(s.title || ''),
            bullets: String(s.content ?? '').split('\n'),
            ...(notes ? { notes } : {}),
            ...(idx === 0 && coverSub ? { coverSubtitle: coverSub } : {}),
            sourceVersion: 2,
        };
    });
}
/** Sanitize slides the bot returned (cap counts + lengths so the editor stays sane). */
/** One bullet line as it may cross the surface boundary in either direction: bounded, and an
 *  #image: whose value is not a short https URL is normalized to the "(attached)" marker — the
 *  model never carries image bytes (the surface keeps the person's data URI via mergeDesign). */
function cleanBullet(b) {
    const line = String(b);
    const image = /^#\s*image\s*:\s*(.*)$/is.exec(line.trim());
    if (image && !/^https?:\/\/\S{1,280}$/i.test(image[1].trim()))
        return '#image: (attached)';
    return line.slice(0, 300);
}
function cleanSlides(raw) {
    if (!Array.isArray(raw))
        return [];
    return raw.slice(0, 30).map((s) => {
        const o = (s || {});
        const bullets = Array.isArray(o.bullets) ? o.bullets.slice(0, 12).map(cleanBullet) : [];
        const notes = cleanNotes(o.notes);
        return { title: String(o.title || '').slice(0, 200), bullets, ...(notes ? { notes } : {}) };
    }).filter((s) => s.title || s.bullets.length);
}
/** Whitelist + normalize the bot's proposed surface actions (never trust raw model output). */
function cleanActions(raw) {
    if (!Array.isArray(raw))
        return [];
    const out = [];
    for (const a of raw.slice(0, 30)) {
        const o = (a || {});
        const op = String(o.op || '');
        if (op === 'set_title' && o.title) {
            if (o.subtitle !== undefined && typeof o.subtitle !== 'string')
                continue;
            const subtitle = cleanSubtitle(o.subtitle);
            out.push({ op, title: String(o.title).slice(0, 200), ...(subtitle !== undefined ? { subtitle } : {}) });
        }
        else if (op === 'set_subtitle' && typeof o.subtitle === 'string') {
            out.push({ op, subtitle: cleanSubtitle(o.subtitle) ?? '' });
        }
        else if (op === 'set_theme' && (0, presentation_generation_1.isThemeId)(o.theme))
            out.push({ op, theme: o.theme });
        else if (op === 'update_cell' && Number.isInteger(Number(o.index)) && Number(o.index) >= 1 && Number(o.index) <= 30 && /^[A-Z]{1,2}[1-9][0-9]{0,2}$/.test(String(o.cell || '')) && o.value != null && !/[|\r\n]/.test(String(o.value)))
            out.push({ op, index: Number(o.index), cell: String(o.cell), value: String(o.value).slice(0, 1000) });
        else if (op === 'set_outline')
            out.push({ op, slides: cleanSlides(o.slides) });
        else if (op === 'add_slide' && o.title) {
            if (o.notes !== undefined && typeof o.notes !== 'string')
                continue;
            const notes = cleanNotes(o.notes);
            out.push({ op, title: String(o.title).slice(0, 200), bullets: cleanSlides([{ title: 'x', bullets: o.bullets }])[0]?.bullets ?? [], ...(notes ? { notes } : {}) });
        }
        else if (op === 'update_slide' && Number.isInteger(Number(o.index)) && Number(o.index) >= 1 && Number(o.index) <= 30) {
            if (o.notes !== undefined && typeof o.notes !== 'string')
                continue;
            const upd = { op, index: Math.floor(Number(o.index)) };
            if (o.title != null)
                upd.title = String(o.title).slice(0, 200);
            if (Array.isArray(o.bullets))
                upd.bullets = o.bullets.slice(0, 12).map(cleanBullet);
            if (typeof o.notes === 'string')
                upd.notes = o.notes.slice(0, MAX_NOTES_LENGTH);
            out.push(upd);
        }
    }
    return out;
}
/** Build the deck-builder turn: live editor state as context + the structured-output contract. */
function guidePrompt(message, title, slides, history, theme, kind, selection, subtitle = '') {
    const state = slides.length
        ? slides.map((s, i) => `${i + 1}. ${s.title}${s.bullets.length ? '\n   - ' + s.bullets.join('\n   - ') : ''}${s.notes ? '\n   Notes: ' + s.notes.replace(/\r?\n/g, ' ') : ''}`).join('\n')
        : '(empty)';
    const themes = (0, presentation_generation_1.themeCatalog)().map((t) => `${t.id} (${t.mood})`).join(', ');
    return [
        `You are the AI partner in Open Swarm AI Office, editing a ${kind === 'xlsx' ? 'workbook' : kind === 'docx' ? 'document' : 'presentation'}.`,
        'Reply conversationally and propose edits. The user reviews actions before applying them; do not claim they are already saved or applied.',
        'The action vocabulary uses slides for compatibility: each slide means a workbook sheet, document section or presentation slide according to the kind.',
        kind === 'xlsx' ? 'For sheets preserve pipe-table rows and numeric Label: value syntax. User-entered formulas are text in this exporter; do not claim they are evaluated. Preserve every unaffected row and cell when editing a sheet.' : '',
        kind === 'docx' ? 'Preserve document section headings, body lines and structured table syntax.' : '',
        `Selected editing context: ${selection || '(whole draft)'}. Use the selected section for requests like this slide or this sheet; do not edit other sections unless asked.`,
        'Respond with ONLY a JSON object (no prose, no code fences):',
        '{"reply":"<short conversational reply>","actions":[ ...zero or more... ]}',
        'Action types — include ONLY what the user asked for this turn (use [] when none):',
        '- {"op":"set_title","title":"Deck title","subtitle":"optional cover subtitle"}',
        '- {"op":"set_subtitle","subtitle":"Cover subtitle"}  // optional cover subtitle ("" clears it)',
        '- {"op":"set_outline","slides":[{"title":"Slide title","bullets":["one idea","one idea"],"notes":"optional speaker notes"}]}  // replaces the whole outline',
        '- {"op":"update_slide","index":2,"title":"New title","bullets":["..."],"notes":"optional speaker notes"}  // 1-based; include title, bullets and/or notes ("" clears notes)',
        '- {"op":"add_slide","title":"...","bullets":["..."],"notes":"optional speaker notes"}',
        kind === 'xlsx' ? '- {"op":"update_cell","index":1,"cell":"B2","value":"100"} // edits only this cell; prefer this for targeted changes, preserving all other rows' : '',
        '- {"op":"set_theme","theme":"executive"}  // only when the user describes a LOOK or an audience',
        `Themes: ${themes}`,
        'A "bullet" may be any line of the slide syntax below — that is how a slide becomes a chart, KPI tiles, a quote, or a table.',
        SYNTAX_BRIEF,
        `Design directives lead a section body: #layout: <id>, #image: <https URL>, #caption: <text>. Layout ids: ${(0, presentation_generation_1.layoutCatalog)().map((l) => l.id).join(', ') || '(theme default)'}.`,
        'An "#image: (attached)" line is an image file the person added. Its data is not shown to you and your edits never remove it — the editor keeps it automatically. Never output an #image: line yourself unless the person gave an https image URL.',
        'Rules: one idea per bullet; never invent facts/metrics (mark placeholders); keep "reply" brief.',
        `Current deck title: ${title || '(none)'}`,
        `Current cover subtitle: ${subtitle || '(none)'}`,
        `Current theme: ${theme || STUDIO_DEFAULT_THEME}`,
        `Current outline:\n${state}`,
        history ? `Recent conversation:\n${history}` : '',
        `User: ${message}`,
    ].filter(Boolean).join('\n');
}
/**
 * @description Creates routes for the AI Office studio (mount at /api/presentations/sections,
 * auth: oidc). Packaged shape (ADR-085): standard (ctx) factory — the surface serves from the
 * installed package's tools/ dir (ctx.appPackageDir, captured at factory time per D10). The
 * deck-generation engine itself is a kernel skill resolved from the framework dist.
 *
 * @returns Express Router with presentation bot endpoints
 */
function createBotPresentationRoutes(ctx) {
    const router = (0, express_1.Router)();
    const assetRoot = ctx.appPackageDir
        ? path.join(ctx.appPackageDir, 'tools')
        : path.join(LOAD_TIME_PACKAGE_DIR, 'tools');
    void ensurePresentationsSchema(ctx.pool).catch((err) => logger.warn({ err: err?.message }, 'presentations schema ensure failed'));
    /** GET /ui — the Presentations Studio surface. */
    router.get('/ui', async (req, res) => {
        // Editing and generation share the modern document; only explicit audience mode uses the viewer.
        const legacy = !!req.query.audience;
        if (legacy && !await (0, office_authorization_1.legacyAccess)(ctx)) {
            res.status(403).json({ error: 'office_permission_denied', message: 'Your current role does not allow the generation and delivery surface.' });
            return;
        }
        res.sendFile(path.join(assetRoot, legacy ? 'presentations.html' : 'office/editor.html'), (err) => {
            if (err) {
                logger.error({ err }, 'serve presentations UI failed');
                res.status(404).send('Page not found');
            }
        });
    });
    /** Fixed package assets, protected by this router's existing OIDC mount. */
    router.get('/assets/:name', (req, res) => {
        const name = String(req.params.name || '');
        const assets = {
            'office-workspace.css': 'text/css', 'office-assistant.mjs': 'text/javascript',
            'slide-workspace.css': 'text/css', 'slide-workspace.mjs': 'text/javascript',
            'sheet-workspace.css': 'text/css', 'sheet-workspace.mjs': 'text/javascript',
        };
        if (!Object.prototype.hasOwnProperty.call(assets, name)) {
            res.status(404).send('Asset not found');
            return;
        }
        res.setHeader('Content-Type', assets[name]);
        res.setHeader('Cache-Control', 'private, no-store');
        res.sendFile(path.join(assetRoot, name), (err) => {
            if (err && !res.headersSent)
                res.status(404).send('Asset not found');
        });
    });
    /**
     * @description GET /themes — the template catalog: ten themes (look and feel) and the
     * twenty slide layouts, with the content shape each expects. Drives the Studio's picker and
     * its layout reference. Static catalog data with no per-user content, but it inherits the
     * `requiresAuth` on this router's mount in server.ts and stays that way — the only caller is
     * the signed-in Studio, so there is nothing to gain from widening it.
     */
    router.get('/themes', (_req, res) => {
        res.json({ themes: (0, presentation_generation_1.themeCatalog)(), layouts: (0, presentation_generation_1.layoutCatalog)(), defaultTheme: STUDIO_DEFAULT_THEME });
    });
    /**
     * @description POST /brand-look — the caller's brand look, built by the kernel from the kit the
     * studio read in the caller's own session (`{ base, colors, fonts }`), so the studio can draw it
     * beside the ten looks before anything renders. Computation only: no storage, no model. An
     * invalid kit is a 400 with the engine's reason.
     */
    router.post('/brand-look', (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        try {
            res.json({ look: (0, presentation_generation_1.brandTheme)(req.body) });
        }
        catch (err) {
            if (isLookRefusal(err)) {
                refuseLook(res, err, 'brand-look');
                return;
            }
            logger.error({ err }, 'brand look failed');
            res.status(500).json({ error: 'brand look failed' });
        }
    });
    /**
     * @description The purpose-first starter catalog, per artifact kind and grouped: what a document,
     * a workbook and a deck are each FOR, with a real outline per purpose. The studio's walkthrough and
     * the Create front door both render this — the catalog lives here so nothing is copied. Static
     * data with no per-user content; inherits the mount's auth like /themes.
     */
    router.get('/starters', (_req, res) => {
        res.json((0, office_starters_1.starterCatalog)());
    });
    /**
     * @description Report where the next Generate will save, before the caller spends a render.
     * With no override this resolves the authenticated caller's configured Files target. A valid
     * `?provider=` previews the same one-off override accepted by Generate without reading or
     * mutating the stored preference. Unknown providers deliberately fall back to the real default
     * so the surface never promises a destination the save path would reject.
     */
    router.get('/destination', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        const override = cleanOverride({ provider: String(req.query.provider ?? '') });
        try {
            const target = override ?? await (0, storage_target_1.resolveStorageTarget)(ctx, sub, 'files');
            res.json({
                provider: target.provider,
                folder: target.folder ?? null,
                repo: target.repo ?? null,
                subfolder: DECK_SUBFOLDER,
                // Distinguish the durable account default from a previewed one-off selection in the UI.
                isDefault: !override,
            });
        }
        catch (err) {
            logger.error({ err, sub }, 'resolve save destination failed');
            res.status(502).json({ error: 'could not resolve your save destination' });
        }
    });
    /** GET /list — the caller's generated decks (the studio's "My decks" panel). The bot's store
     *  (oshal/{bot-id}/ on the current Files target) is authoritative for what exists; the
     *  oshal_presentations table supplies metadata (title/slides/outline preview) + history on other
     *  backends. ADR-043. */
    router.get('/list', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        try {
            const rows = (await ctx.pool.query(`SELECT title, file_name, provider, download_url, url, slides, created_at, outline, theme, format
         FROM oshal_presentations WHERE user_sub = $1 ORDER BY created_at DESC LIMIT 100`, [sub])).rows;
            // Keyed case-insensitively: Dropbox returns original-case names while we may have stored a
            // lowercased path basename — match regardless of case.
            const byName = new Map(rows.map((r) => [String(r.file_name).toLowerCase(), r]));
            const toDeck = (r, over) => ({
                title: r.title, subtitle: savedSubtitle(r.outline), fileName: r.file_name, provider: r.provider,
                downloadUrl: over?.downloadUrl ?? r.download_url, url: over?.url ?? r.url, slides: r.slides,
                outline: r.outline ?? null, outlineComplete: Array.isArray(r.outline) && r.outline.length > 0 && r.outline.every((s) => s?.sourceVersion === 2), theme: r.theme ?? null, format: r.format ?? 'pptx',
                createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
            });
            // Scan the store (authoritative). If the backend can't be read, fall back to the table.
            let scan = null;
            try {
                scan = await (0, storage_target_1.listFolder)(ctx, sub, 'files', DECK_SUBFOLDER);
            }
            catch (err) {
                logger.warn({ err: err.message }, 'deck store scan failed — listing from table only');
            }
            if (!scan) {
                res.json({ decks: rows.slice(0, 50).map((r) => toDeck(r)) });
                return;
            }
            // Files present in the store (current target) — enriched with table metadata where we have it.
            const present = scan.files.map((f) => {
                const meta = byName.get(f.name.toLowerCase());
                return meta
                    ? toDeck(meta, { downloadUrl: f.downloadUrl, url: f.url })
                    : { title: f.name.replace(/\.(pptx|docx|xlsx)$/i, ''), fileName: f.name, provider: scan.provider, downloadUrl: f.downloadUrl, url: f.url, slides: null, outline: null, theme: null, format: (/\.(docx|xlsx)$/i.exec(f.name)?.[1] ?? 'pptx').toLowerCase(), createdAt: null };
            });
            // History saved to a different backend than the current target — can't scan, trust the table.
            const elsewhere = rows.filter((r) => r.provider && r.provider !== scan.provider).map((r) => toDeck(r));
            res.json({ decks: [...present, ...elsewhere].slice(0, 50) });
        }
        catch (err) {
            logger.error({ err }, 'list presentations failed');
            res.status(502).json({ error: err.message });
        }
    });
    /**
     * @description POST /guide — the deck-builder bot guides the outline AND drives the editor.
     * Body: { message, title?, slides?[{title,bullets}], history?[{role,text}] }. The bot sees the
     * live editor state, returns { reply, actions[] } — actions the surface applies to the editor
     * (set_title / set_outline / update_slide / add_slide). Cost lands under deck-builder (…042).
     * ADR-043 phase C.
     */
    router.post('/guide', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        const body = req.body;
        const message = String(body.message || '').trim();
        if (!message) {
            res.status(400).json({ error: 'message required' });
            return;
        }
        try {
            const slides = cleanSlides(body.slides);
            const kind = ['pptx', 'docx', 'xlsx'].includes(String(body.kind)) ? String(body.kind) : 'pptx';
            const index = Number(body.selection?.index);
            const cell = String(body.selection?.cell || '');
            const selection = Number.isInteger(index) && index >= 1 && index <= slides.length
                ? `section ${index}: ${slides[index - 1].title}` + (kind === 'xlsx' && /^[A-Z]{1,3}[1-9][0-9]{0,5}$/.test(cell) ? `, cell ${cell}, current value ${JSON.stringify(String(body.selection?.value || '').slice(0, 1000))}` : '') : '';
            const history = (Array.isArray(body.history) ? body.history : []).slice(-6)
                .map((h) => `${h.role === 'guide' ? 'Guide' : 'You'}: ${String(h.text || '').slice(0, 500)}`).join('\n');
            const result = await (0, inline_bot_execution_1.executeBotOrInline)(ctx, botClient, DECK_BUILDER_AGENT_ID, {
                text: guidePrompt(message, String(body.title || ''), slides, history, String(body.theme || ''), kind, selection, cleanSubtitle(body.subtitle) ?? ''),
                taskId: `deckguide-${sub}`, workspaceFolderId: `deckguide-${sub}`,
                agentId: DECK_BUILDER_AGENT_ID, agenticMode: false, direct: true, userSub: sub,
            });
            const m = String(result.response || '').match(/\{[\s\S]*\}/);
            let reply = String(result.response || '').slice(0, 1200);
            let actions = [];
            if (m) {
                try {
                    const parsed = JSON.parse(m[0]);
                    reply = String(parsed.reply || reply).slice(0, 1200);
                    actions = cleanActions(parsed.actions);
                }
                catch (err) {
                    logger.warn({ err: err.message }, 'guide: could not parse bot JSON — returning raw reply');
                }
            }
            logger.info({ sub, actions: actions.length }, 'deck guide turn');
            res.json({ reply, actions });
        }
        catch (err) {
            logger.error({ err }, 'deck guide failed');
            res.status(502).json({ error: err.message });
        }
    });
    const OFFICE_FORMATS = {
        pptx: { render: presentation_generation_1.renderPptx, ext: '.pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
        docx: { render: presentation_generation_1.renderDocx, ext: '.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
        xlsx: { render: presentation_generation_1.renderXlsx, ext: '.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
    };
    /**
     * @description The shared generate handler behind POST /pptx, /docx and /xlsx (ADR-103:
     * one outline, three projections). Body: { title, sections?[], topic?, slideCount?, theme?,
     * brand?, subtitle?, byline?, autoLayout?, slideNumbers?, saveTo? }. With `topic` and no
     * `sections`, the comms bot drafts the outline first — the SAME draft syntax feeds every
     * format. `brand` draws the file in the caller's brand look (see lookFrom); an invalid one is
     * refused before the draft. An unknown theme id falls back to the default rather than 400-ing:
     * a bad theme string is not worth failing an artifact the user is waiting on. Saves to the
     * deck-builder bot's store (ADR-043) and records the artifact with its format and look; falls
     * back to a direct download when no storage target is connected.
     */
    function officeHandler(kind) {
        const fmt = OFFICE_FORMATS[kind];
        return async (req, res) => {
            const sub = callerSub(req);
            if (!sub) {
                res.status(401).json({ error: 'not_authenticated' });
                return;
            }
            const body = req.body;
            const title = (body.title || body.topic || 'Presentation').trim();
            try {
                const look = lookFrom(body);
                const theme = lookName(look);
                let sections = Array.isArray(body.sections) ? body.sections : null;
                let drafted = false, cutOff = false;
                if ((!sections || !sections.length) && body.topic) {
                    ({ slides: sections, cutOff } = await outlineFromTopic(ctx, sub, body.topic, Math.min(Math.max(body.slideCount || 6, 1), 30)));
                    drafted = true;
                }
                if (!sections || !sections.length) {
                    res.status(400).json({ error: 'provide sections[] or topic' });
                    return;
                }
                const subtitle = cleanSubtitle(body.subtitle) || undefined;
                const buf = await fmt.render(title, sections, {
                    theme: look,
                    subtitle,
                    byline: body.byline ? String(body.byline).slice(0, 120) : undefined,
                    autoLayout: body.autoLayout !== false,
                    slideNumbers: body.slideNumbers !== false,
                });
                const fileName = title.replace(/[^\w.\- ]/g, '_').slice(0, 80) + fmt.ext;
                // An Office artifact is a 'files' artifact — save to the deck-builder bot's own store
                // (oshal/{bot-id}/) under the user's Files target (or a per-save override). ADR-043.
                const saved = await (0, storage_target_1.saveContent)(ctx, sub, 'files', fileName, buf, cleanOverride(body.saveTo), DECK_SUBFOLDER).catch((err) => {
                    logger.warn({ err: err?.message, kind }, 'office: save-to-target failed — falling back to direct download');
                    return null;
                });
                if (saved) {
                    logger.info({ sub, kind, provider: saved.provider, location: saved.location, slides: sections.length, theme }, 'office artifact generated + saved');
                    // Record it for the studio's "My decks" list (best-effort: a failed record never fails the
                    // file, but it is awaited, because the native kernel refuses a package's SQL once its
                    // request has answered, so a fire-and-forget INSERT never ran and every deck listed with
                    // no date, no slide count and a Delete that removed rows: 0).
                    // Store the ACTUAL saved basename (Dropbox lowercases + may autorename on conflict) so
                    // the store scan in /list can match this row by name; the outline feeds the preview.
                    const savedName = (saved.location || '').split('/').pop() || fileName;
                    await ctx.pool.query(`INSERT INTO oshal_presentations (user_sub, title, file_name, provider, download_url, url, slides, outline, theme, format)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [sub, title, savedName, saved.provider, saved.downloadUrl ?? null, saved.url ?? null, sections.length, JSON.stringify(previewOutline(sections, subtitle)), theme, kind]).catch((err) => logger.warn({ err: err?.message }, 'record office artifact failed'));
                    // A topic draft hands back the outline it wrote, so the studio can show the Title and Outline the file
                    // was built from (they stayed empty, and every connected action then had no work to hand on).
                    const outline = drafted ? sections.map((s) => {
                        const notes = cleanNotes(s.notes);
                        return { title: String(s.title || ''), content: String(s.content ?? ''), ...(notes ? { notes } : {}) };
                    }) : undefined;
                    const note = cutOff ? `The outline came back cut off, so this file has the ${sections.length} complete slides.` : undefined;
                    res.json({ ok: true, format: kind, provider: saved.provider, savedTo: saved.location, slides: sections.length, theme, downloadUrl: saved.downloadUrl, url: saved.url, title, ...(subtitle ? { subtitle } : {}), openUrl: `/cockpit/?app=presentations&open=${encodeURIComponent(savedName)}`, ...(outline ? { outline } : {}), ...(note ? { note } : {}) });
                    return;
                }
                res.setHeader('Content-Type', fmt.mime);
                res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
                res.send(buf);
            }
            catch (err) {
                if (isLookRefusal(err)) {
                    refuseLook(res, err, kind);
                    return;
                }
                logger.error({ err, kind }, 'office generation failed');
                if (err instanceof outline_json_1.OutlineError) {
                    res.status(502).json({ error: err.message, code: err.code });
                    return;
                }
                res.status(502).json({ error: err.message });
            }
        };
    }
    /**
     * @description POST /import — open an existing Office file (ADR-103's return lane). Raw
     * body upload (?name= carries the filename, following files-routes' pattern); the parser
     * sniffs docx/xlsx/pptx from the bytes and returns { title, sections, format } in the
     * outline model, ready for the editor + guide-chat CRUD + regeneration. Content-level
     * fidelity by design: text, headings, lists, tables and numbers survive; exotic formatting
     * re-themes on regenerate.
     */
    router.post('/import', (0, express_1.raw)({ type: () => true, limit: '25mb' }), async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        const buf = Buffer.isBuffer(req.body) ? req.body : null;
        if (!buf || !buf.length) {
            res.status(400).json({ error: 'send the file as the raw request body' });
            return;
        }
        try {
            const outline = await (0, presentation_generation_1.importOffice)(buf, String(req.query.name || ''));
            if (!outline.sections.length) {
                res.status(422).json({ error: 'could not read that file — is it a .docx, .pptx or .xlsx?' });
                return;
            }
            logger.info({ sub, format: outline.format, sections: outline.sections.length, bytes: buf.length }, 'office file imported');
            res.json(outline);
        }
        catch (err) {
            logger.error({ err }, 'office import failed');
            res.status(502).json({ error: err.message });
        }
    });
    /**
     * @description DELETE /file?name= — remove a generated artifact from "My files": the store
     * copy (recycle/trash semantics per adapter; a GitHub target keeps history and says so) and
     * the caller's oshal_presentations rows for that name. Owner-scoped twice over: the store
     * path is the CALLER's resolved target and the table delete is keyed by user_sub. A store
     * copy that can't be removed (target disconnected) still clears the record — the /list store
     * scan will honestly re-surface the file until the user deletes it at the provider.
     */
    router.delete('/file', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        const name = String(req.query.name || '').trim();
        if (!name) {
            res.status(400).json({ error: 'name required' });
            return;
        }
        try {
            // If the record says the file lives on the LOCAL store, delete there even when the
            // caller's current Files target is elsewhere — local is deterministic (no folder prefs),
            // so this never orphans a disk copy behind a provider switch. Other cross-provider rows
            // keep current-target semantics: their folder config may have changed since the save.
            const rec = (await ctx.pool.query('SELECT provider FROM oshal_presentations WHERE user_sub = $1 AND LOWER(file_name) = LOWER($2) LIMIT 1', [sub, name])).rows[0];
            const override = rec?.provider === 'oshal-local' ? { provider: 'oshal-local' } : undefined;
            let store = null;
            try {
                store = await (0, storage_target_1.deleteStoredFile)(ctx, sub, 'files', name, DECK_SUBFOLDER, override);
            }
            catch (err) {
                logger.warn({ err: err.message, name }, 'store delete failed — removing the record only');
            }
            const del = await ctx.pool.query('DELETE FROM oshal_presentations WHERE user_sub = $1 AND LOWER(file_name) = LOWER($2)', [sub, name]);
            logger.info({ sub, name, provider: store?.provider, storeRemoved: store?.removed ?? false, rows: del.rowCount }, 'office artifact deleted');
            res.json({ ok: true, provider: store?.provider ?? null, storeRemoved: store?.removed ?? false, reason: store?.reason, rows: del.rowCount ?? 0 });
        }
        catch (err) {
            logger.error({ err }, 'delete office artifact failed');
            res.status(502).json({ error: err.message });
        }
    });
    /**
     * @description POST /email — deliver the CURRENT outline as a rendered Office attachment to
     * one recipient over the user's OWN connected mailbox (Gmail when Google is connected, else
     * Microsoft Graph). The comms leg of ADR-108's delivery adapters, approval-gated: generation
     * is not consent to broadcast, so the server requires `confirm: true` (428 otherwise) and
     * there is no batch or scheduled path — one explicit user action per send. Body: { confirm,
     * to, subject?, note?, title, sections[], format?, theme?, brand?, subtitle?, byline?,
     * autoLayout?, slideNumbers? }. An invalid `brand` is refused before anything renders or sends.
     */
    router.post('/email', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
            res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('office-email', 'Emailing a generated file'));
            return;
        }
        const body = req.body;
        const to = String(body.to || '').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
            res.status(400).json({ error: 'a valid "to" address is required' });
            return;
        }
        const kind = ['pptx', 'docx', 'xlsx'].find((k) => k === body.format) ?? 'pptx';
        const sections = Array.isArray(body.sections) ? body.sections.filter((s) => s && (s.title || s.content)) : [];
        if (!sections.length) {
            res.status(400).json({ error: 'sections[] required — there is nothing to send' });
            return;
        }
        const title = String(body.title || 'Document').trim() || 'Document';
        try {
            const look = lookFrom(body);
            const fmt = OFFICE_FORMATS[kind];
            const buf = await fmt.render(title, sections, {
                theme: look,
                subtitle: body.subtitle ? String(body.subtitle).slice(0, 200) : undefined,
                byline: body.byline ? String(body.byline).slice(0, 120) : undefined,
                autoLayout: body.autoLayout !== false,
                slideNumbers: body.slideNumbers !== false,
            });
            const fileName = title.replace(/[^\w.\- ]/g, '_').slice(0, 80) + fmt.ext;
            const mail = {
                to,
                subject: String(body.subject || '').trim().slice(0, 300) || title,
                body: String(body.note || '').slice(0, 4000) || `${title} is attached.\n\nGenerated with Open Swarm AI Office.`,
                attachment: { filename: fileName, contentBase64: buf.toString('base64'), mimeType: fmt.mime },
            };
            if ((0, kernel_delivery_1.kernelEgress)()) {
                const sent = await (0, kernel_delivery_1.kernelSendMail)(ctx, mail);
                if (!sent) {
                    res.status(409).json({ error: 'no_mail_connection', message: 'Connect Google (Gmail) or Microsoft 365 in /utilities to send email.' });
                    return;
                }
                logger.info({ sub, kind, via: sent.via, id: sent.id, bytes: buf.length }, 'office artifact emailed');
                res.json(sent.via === 'gmail' ? { ok: true, via: 'gmail', id: sent.id, to, format: kind, fileName } : { ok: true, via: 'outlook', to, format: kind, fileName });
                return;
            }
            const gtok = await (0, connectors_routes_1.getValidAccessToken)(ctx.pool, sub, 'google');
            if (gtok) {
                const sent = await (0, email_routes_1.sendGmail)(gtok, mail);
                logger.info({ sub, kind, via: 'gmail', id: sent.id, bytes: buf.length }, 'office artifact emailed');
                res.json({ ok: true, via: 'gmail', id: sent.id, to, format: kind, fileName });
                return;
            }
            const mtok = (await (0, connectors_routes_1.getValidAccessToken)(ctx.pool, sub, 'microsoft')) || (await (0, connectors_routes_1.getValidAccessToken)(ctx.pool, sub, 'outlook'));
            if (mtok) {
                await (0, email_routes_1.sendOutlookMail)(mtok, mail);
                logger.info({ sub, kind, via: 'outlook', bytes: buf.length }, 'office artifact emailed');
                res.json({ ok: true, via: 'outlook', to, format: kind, fileName });
                return;
            }
            res.status(409).json({ error: 'no_mail_connection', message: 'Connect Google (Gmail) or Microsoft 365 in /utilities to send email.' });
        }
        catch (err) {
            if (isLookRefusal(err)) {
                refuseLook(res, err, 'email');
                return;
            }
            logger.error({ err, kind }, 'office email failed');
            res.status(502).json({ error: err.message });
        }
    });
    /**
     * @description POST /slack — approval-gated delivery of one rendered Office artifact to a
     * caller-selected Slack conversation through the caller's own Slack user token. This is a
     * file upload, not a public link, so the connected Slack account remains the accountable
     * sender. Body mirrors /email plus { channelId, comment? }. Teams/Twilio and live recipient
     * acceptance remain separate adapter work. An invalid `brand` is refused before the token read.
     */
    router.post('/slack', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
            res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('office-slack', 'Uploading a generated file to Slack'));
            return;
        }
        const body = req.body;
        const channelId = String(body.channelId || '').trim();
        const kind = ['pptx', 'docx', 'xlsx'].find((k) => k === body.format) ?? 'pptx';
        const sections = Array.isArray(body.sections) ? body.sections.filter((s) => s && (s.title || s.content)) : [];
        if (!sections.length) {
            res.status(400).json({ error: 'sections[] required — there is nothing to send' });
            return;
        }
        if (!channelId) {
            res.status(400).json({ error: 'channelId required' });
            return;
        }
        const title = String(body.title || 'Document').trim() || 'Document';
        try {
            const look = lookFrom(body);
            const token = (0, kernel_delivery_1.kernelEgress)() ? ((await (0, kernel_delivery_1.kernelSlackUsable)(ctx)) ? 'kernel' : null) : await (0, connectors_routes_1.getValidAccessToken)(ctx.pool, sub, 'slack');
            if (!token) {
                res.status(409).json(NO_SLACK);
                return;
            }
            const fmt = OFFICE_FORMATS[kind];
            const buf = await fmt.render(title, sections, {
                theme: look,
                subtitle: body.subtitle ? String(body.subtitle).slice(0, 200) : undefined,
                byline: body.byline ? String(body.byline).slice(0, 120) : undefined,
                autoLayout: body.autoLayout !== false,
                slideNumbers: body.slideNumbers !== false,
            });
            const fileName = title.replace(/[^\w.\- ]/g, '_').slice(0, 80) + fmt.ext;
            const upload = {
                channelId,
                filename: fileName,
                content: buf,
                mimeType: fmt.mime,
                title,
                initialComment: String(body.comment || '').slice(0, 4000),
            };
            const uploaded = (0, kernel_delivery_1.kernelEgress)() ? await (0, kernel_delivery_1.kernelUploadSlackFile)(upload) : await (0, slack_client_1.uploadSlackFile)(token, upload);
            logger.info({ sub, kind, channelId, fileId: uploaded.fileId, bytes: buf.length }, 'office artifact uploaded to Slack');
            res.json({ ok: true, via: 'slack', channelId, fileId: uploaded.fileId, permalink: uploaded.permalink, format: kind, fileName });
        }
        catch (err) {
            if (isLookRefusal(err)) {
                refuseLook(res, err, 'slack');
                return;
            }
            if ((0, kernel_delivery_1.isNotConnected)(err)) {
                res.status(409).json(NO_SLACK);
                return;
            }
            logger.error({ err, kind }, 'office Slack delivery failed');
            res.status(502).json({ error: err.message });
        }
    });
    /** POST /pptx — the deck projection (the original endpoint; contract unchanged). */
    router.post('/pptx', officeHandler('pptx'));
    /** POST /docx — the Word projection of the same outline (ADR-103). */
    router.post('/docx', officeHandler('docx'));
    /** POST /xlsx — the Excel projection of the same outline (ADR-103). */
    router.post('/xlsx', officeHandler('xlsx'));
    /**
     * @openapi
     * /api/presentations/sections/generate:
     *   post:
     *     summary: Generate slides from structured sections
     *     tags: [Presentations]
     *     requestBody:
     *       required: true
     *       content:
     *         application/json:
     *           schema:
     *             type: object
     *             required: [title, sections]
     *             properties:
     *               title:
     *                 type: string
     *               templateId:
     *                 type: string
     *               format:
     *                 type: string
     *                 enum: [pptx, pdf, html]
     *               sections:
     *                 type: array
     *                 items:
     *                   type: object
     *                   required: [title, content]
     *                   properties:
     *                     title:
     *                       type: string
     *                     content:
     *                       type: string
     *                     type:
     *                       type: string
     *                       enum: [intro, content, summary, divider]
     *                     notes:
     *                       type: string
     *     responses:
     *       200:
     *         description: Generated presentation with slides
     *       400:
     *         description: Invalid request
     */
    router.post('/generate', async (req, res) => {
        const startTime = Date.now();
        try {
            const body = req.body;
            if (!body.title || !body.sections || !Array.isArray(body.sections)) {
                logger.warn({ body }, 'Invalid presentation request — missing required fields');
                res.status(400).json({
                    error: 'Missing required fields: title, sections (array)',
                });
                return;
            }
            if (body.sections.length === 0) {
                logger.warn({}, 'Presentation request with empty sections');
                res.status(400).json({
                    error: 'Sections array must not be empty',
                });
                return;
            }
            const request = {
                title: body.title,
                templateId: body.templateId,
                format: body.format,
                sections: body.sections,
                metadata: body.metadata,
            };
            const result = await engine.generate(request);
            const durationMs = Date.now() - startTime;
            logger.info({ id: result.id, durationMs }, 'Presentation generation request completed');
            res.json(result);
        }
        catch (error) {
            const durationMs = Date.now() - startTime;
            logger.error({ err: error, durationMs }, 'Presentation generation request failed');
            res.status(500).json({ error: 'Internal server error' });
        }
    });
    return router;
}
//# sourceMappingURL=bot-presentation-routes.js.map