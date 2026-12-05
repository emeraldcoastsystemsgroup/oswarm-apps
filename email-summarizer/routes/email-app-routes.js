"use strict";
/**
 * Email Routes — Email Summarizer app surface (Intelligent Communication, ADR-037).
 *
 * Per-user mail + calendar surface for the `email-summarizer` swarm app. Reads
 * the signed-in user's own connected mailbox — Google (Gmail + Calendar),
 * Outlook / Microsoft 365 (Graph mail + calendar) or Yahoo Mail (read-only, via
 * core's fixed IMAP reader), chosen with `?provider=` — through the kernel token
 * broker (oshal_connections, via getValidAccessToken, bound to the caller's sub)
 * and renders a real email client — inbox, a "My Day"
 * digest, and AI-drafted replies. The single mutating action is POST /send
 * (gmail.send / Mail.Send), used by "email me a copy" — and it is `no-send`
 * 428-gated behind an explicit confirmation.
 *
 * Split of work follows the controller/bot rule: reading mail/calendar stays in
 * the api (no LLM). The AI summary + drafted replies run ON the communications-bot
 * (its harness/model, cost captured to chat_tasks) via executeBotOrInline, for
 * every provider.
 *
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * DATE/TIME           | AUTHOR                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 2026-06-14 13:10:00 | roger.murphy@agenticfederal.us   | Initial email app surface: GET /inbox + /my-day pages, GET /messages + /message/:id + /digest (live Gmail/Calendar per connected user), POST /summary + /draft (api-side LLM). Read-only; no send.
 * 2026-06-14 14:05:00 | roger.murphy@agenticfederal.us   | Social tab for the Intelligent Communication app: GET /social page + GET /social/profile (Facebook /me via the connector token). Read-only public_profile; richer scopes need Meta App Review.
 * 2026-06-14 15:20:00 | roger.murphy@agenticfederal.us   | ADR-036 rework: reasoning (/summary, /draft) now runs ON the email bot via BotNodeClient -> /api/swarm-execute (its harness/model, cost captured to chat_tasks) instead of the controller claude CLI. Per-user encrypted digest store (oshal_email_digests) so the bot's reasoning is stored + pullable later, isolated by user_sub. GET /summary/cached reads it.
 * 2026-06-15 23:50:00 | roger.murphy@agenticfederal.us   | Token broker: runOnBot now resolves the caller's google access token via the controller (resolveBotCreds) and threads it to the bot (creds), so the bot uses a provided short-lived token instead of needing SESSION_SECRET to decrypt oshal_connections.
 * 2026-06-21 | roger.murphy@emeraldcoastsystemsgroup.com | Added POST /send (Gmail users.messages.send): RFC-2822 MIME builder + optional single attachment, `to` defaults to the caller's own address ("email me a copy"). Needs the gmail.send scope on the Google connection (now in the connector default scopes); a token without it 403s with an actionable "reconnect Google" message. Closes the Test Lab's email-send gap (ADR-063).
 * 2026-07-09 | codex                                     | Added provider message IDs/timestamps and deterministic UNREAD/IMPORTANT/STARRED metadata to list, detail, digest, and bot-summary inputs.
 * 2026-07-11 00:24:00 | roger.murphy@emeraldcoastsystemsgroup.com | runOnBot broker list += 'twilio': the communications-bot's phone/text leg (scripts/oshal-twilio.js) gets the caller's own Twilio secret alongside the Google token.
 * 2026-07-15 16:45:00 | roger.murphy@emeraldcoastsystemsgroup.com | runOnBot broker list += 'outlook' (ADR-037 provider parity): the communications-bot's M365 mail leg (scripts/oshal-outlook.js) gets the caller's own Microsoft Graph token alongside the Google + Twilio creds. Best-effort as ever — a user without an Outlook connection just doesn't get the cred.
 * 2026-07-17 16:50:00 | roger.murphy@emeraldcoastsystemsgroup.com | ADR-090 addendum (skill profiles): runOnBot composes email-summarizer's declared `email-digest` summarize profile into the SUMMARY prompt (kind==='summary'). email-summarizer ships no schedules, so this interactive chokepoint — not the ticket path — is where its profile takes effect. Pure text composition; the bot still reasons + cost lands via executeBotOrInline (ADR-036). No-op for drafts / when unregistered.
 * 2026-07-19 22:45:00 | roger.murphy@emeraldcoastsystemsgroup.com | Carved out of OSHAL core into the email-summarizer app package (ADR-085 Wave 3, "skill with a surface"). Standard (ctx) factory; the surfaces (inbox/my-day/social) serve from ctx.appPackageDir/tools (load-time env fallback, D10). The kernel KEEPS the shared email-send machinery at @/app/routes/email-routes — sendGmail (with the 158fa008 header-injection fence: every header-bound value CRLF-flattened at the ONE MIME builder) + sendOutlookMail + summarizeGmailMetadata — because notify-routes, jarvis-brief-cron, and other store packages (career-hunter, presentations) send through it; this surface IMPORTS those instead of forking the builder, so the fence still covers every packaged send. ensureEmailSchema moved here with the app's own oshal_email_digests store and now appends buildOwnerRlsPolicyStatements (owner-RLS chokepoint). The communications-bot node (email-bot container + BOTH registry blocks + core persona), the gmail/outlook/twilio connectors + scripts/oshal-*.js CLIs, and the inbox-ingest Signals engine stay framework-resident per ADR-093.
 *
 * 2026-08-05 | maintainer@emeraldcoastsystemsgroup.com | SECURITY: remove the public SESSION_SECRET fallback from digest encryption. Package-local crypto now fails closed on missing key material, and cached reads rethrow that configuration failure instead of disguising it as a cache miss.
 *
 * 2026-08-06 10:15:00 | maintainer@emeraldcoastsystemsgroup.com | SECURITY: retire the generic connector-credential carrier from email-bot dispatch. Gmail/Calendar reads remain controller-side and only bounded message metadata/body excerpts enter summary or draft prompts; send and social reads resolve their exact token at the deterministic API boundary.
 *
 * 13 | maintainer@emeraldcoastsystemsgroup.com | Outlook / Microsoft 365 mail leg (backlog "Email providers beyond Gmail"): /messages, /message/:id, /digest, /summary, /draft and /send take `?provider=google|outlook` (400 for anything else; no provider = the caller's first connected mailbox, Google first as before) and resolve ONLY the caller's own connection through the kernel broker — no fallback to another provider or account. Outlook reads go through the fixed Graph adapter in outlook-mailbox.ts and are normalized to MailSummary, so the digest, the bot summary and the draft stay provider-neutral and still run on communications-bot via runOnBot; Outlook send goes through the kernel sendOutlookMail behind the same 428 gate. Handlers moved out of the factory into named functions to keep each under 50 lines; the Gmail requests are unchanged.
 *
 * 14 | maintainer@emeraldcoastsystemsgroup.com | Yahoo Mail leg: `?provider=yahoo` reads the caller's inbox through core's fixed read-only IMAP seam (AppContext `imapMail`), so the app password never reaches this package. List, digest and the bot summary work for Yahoo (the day window is applied here); opening a message, drafting a reply and sending answer 400 not_supported_for_provider without contacting Yahoo, and a core without the seam answers 501. A caller who names no provider and has no Google/Outlook grant falls through to Yahoo on list, digest and summary only (the operations Yahoo offers), where a missing grant is still no_mail_connection; message, draft and send never fall through, so a caller with no mailbox gets 409 no_mail_connection on every mail route. Mailbox refusals now travel as MailboxRefusal and are answered with their own status.
 *
 * 15 | maintainer@emeraldcoastsystemsgroup.com | Native kernel: with OSHAL_EGRESS=kernel there is no token broker and no framework email module in the sandbox, so the mailbox, the senders and the Social profile go through the kernel egress (kernel-mail.ts). The manifest declares gmail.googleapis.com and www.googleapis.com (gmail / google-calendar), graph.microsoft.com (outlook) and graph.facebook.com (facebook) with Bearer credentials the kernel applies; requests carry no Authorization header. Which providers are connected comes from the connectors.metadata intent, so the provider choice, the 409 refusals and the Google-first default behave as before; a kernel "not connected" refusal is that same 409. Gmail summaries and sends use the package-local copies of the framework's summarizer and fenced MIME builder there. The legacy broker path is unchanged elsewhere.
 * 17 | maintainer@emeraldcoastsystemsgroup.com | GET /messages searches by words within the look-back window (Roger, 2026-10-29: asked to find an ACT prep offer from the last 2 days, the assistant read only the 30 newest messages and said it could not search by keyword). A Gmail `q` is now combined with `newer_than:<days>d` unless it names its own date, it searches all mail outside spam and trash rather than the inbox only, and it is bounded to 300 characters without line breaks.
 * 16 | maintainer@emeraldcoastsystemsgroup.com | POST /send makes this installation's own /cockpit/ and /api/ links absolute (x-oshal-public-origin, else the https Host): a deck emailed from a Jarvis chain carried links that opened nowhere from an inbox. Guard: tests/email-send-tool.test.cjs.
 * 18 | maintainer@emeraldcoastsystemsgroup.com | A stored copy of the person's Gmail (Roger, 2026-10-29: "we shouldn't be hitting the api for emails when we access the tool... we should be storing a local copy"). POST /sync stores new mail and then older mail back 180 days (mail-store.ts; the manifest's mail-copy schedule fires it every 10 minutes as the person); GET /messages answers from that copy, over up to 180 days, whenever a pass caught up within the last 30 minutes, and says so (source "stored" with the copy's size and reach), otherwise it reads Gmail live as before (source "live"). GET /sync/status reports the copy; the Inbox loads email-store.js (its search box and copy line). Guard: tests/mail-store.test.cjs.
 * 19 | maintainer@emeraldcoastsystemsgroup.com | GET /messages answers from the copy only when it is current and reaches back over the window asked for (a copy still filling answers a 2-day search but not a 30-day one, which reads Gmail live). Guard: tests/mail-store.test.cjs.
 *
 * @module email-app-routes
 * 20 | maintainer@emeraldcoastsystemsgroup.com | GET /messages pages (Roger, 2026-10-30: "i still only see 30 emails in my inbox"; the Inbox asked for one page of 30 and never asked for more). A listing without words answers from the copy whenever it is current, over everything the copy holds (`before`/`skip` cursor from `next`, `reach` says how far back it goes, a copy still filling answers what it has), else from the mailbox live with the provider's own page cursor (`page`; Gmail pageToken, Outlook nextLink, Yahoo has one page). A word search is unchanged. The live Gmail metadata reads run ten at a time instead of one after another, so a page of 50 fits the kernel's call. Guard: tests/mail-store.test.cjs.
 * 21 | maintainer@emeraldcoastsystemsgroup.com | A demo installation's mailbox: with the EMAIL_DEMO_MAIL setting, POST /demo-mail plants sample rows in the stored copy and a person with no connection reads them through a mailbox that cannot send (Roger, 2026-10-31: visitors get mock email). Off by default; a real connection always wins.
 * 22 | maintainer@emeraldcoastsystemsgroup.com | The demo mailbox answers when My Day names Google (its summary was refused with 409 before any model was asked) and has today's sample events.
 * 23 | maintainer@emeraldcoastsystemsgroup.com | The saved summary is sealed by the kernel: the package helper needed a SESSION_SECRET the native kernel never hands a package, so saving the model's answer failed with 502. The digest table is a declared migration and is written without ON CONFLICT, which the native kernel refused on the lazily made table.
 * 24 | maintainer@emeraldcoastsystemsgroup.com | Run checkCallerWatches after POST /sync finishes so installations running mail-copy also seed EMAIL_DEFAULT_WATCHES and evaluate mailbox watches against newly synced Gmail rows.
 * 25 | maintainer@emeraldcoastsystemsgroup.com | Extract safe HTML links and MIME attachment metadata on GET /message/:id via shared mail-content helpers so multipart and HTML emails preserve actionable URLs (such as payment and invoice links) alongside plain-text body.
 * 26 | maintainer@emeraldcoastsystemsgroup.com | A stored-copy pass stops starting Gmail reads after 30 s, not 40 s: the watch check that follows it and a statement already in flight (each reads the whole copy on the native kernel) took a pass past the 60 s call cap on 2026-11-30 (PackageScheduleRefused).
 * 27 | maintainer@emeraldcoastsystemsgroup.com | Replace person-facing OSHAL product references with Open Swarm / plain app names (BRAND-4).
 * 28 | maintainer@emeraldcoastsystemsgroup.com | Add caller-scoped GET /api/email/message/:id/attachment/:attachmentId across Gmail, inline MIME parts, and Outlook Graph attachments.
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
exports.ensureEmailSchema = ensureEmailSchema;
exports.gmailSearch = gmailSearch;
exports.createEmailRoutes = createEmailRoutes;
const express_1 = require("express");
const path = __importStar(require("path"));
const logger_1 = require("@/shared/logger");
const skill_profiles_1 = require("@/shared/skill-profiles");
const database_1 = require("@/shared/services/database");
const agent_management_1 = require("@/features/agent-management");
const connectors_routes_1 = require("@/app/routes/connectors-routes");
const free_tier_rotation_1 = require("@/app/routes/free-tier-rotation");
const inline_bot_execution_1 = require("@/app/routes/inline-bot-execution");
const email_routes_1 = require("@/app/routes/email-routes");
const explicit_write_confirmation_1 = require("@/shared/security/explicit-write-confirmation");
const digest_seal_1 = require("./digest-seal");
const outlook_mailbox_1 = require("./outlook-mailbox");
const mail_provider_1 = require("./mail-provider");
const kernel_mail_1 = require("./kernel-mail");
const mail_store_1 = require("./mail-store");
const mail_content_1 = require("./mail-content");
const mail_watches_1 = require("./mail-watches");
const mail_watches_store_1 = require("./mail-watches-store");
/** Load-time-only fallback for frameworks predating ctx.appPackageDir (D10). */
const LOAD_TIME_PACKAGE_DIR = process.env.OSHAL_APP_PACKAGE_DIR || '';
const logger = (0, logger_1.createChildLogger)({ module: 'email-app-routes' });
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const CAL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const FB_GRAPH = `https://graph.facebook.com/${process.env.FACEBOOK_API_VERSION || 'v21.0'}`;
/** The email bot owns all reasoning. We dispatch to it (never the controller LLM). */
const EMAIL_BOT_AGENT_ID = 'b0000000-0000-0000-0000-000000000001';
const botClient = new agent_management_1.BotNodeClient((0, agent_management_1.createRegistryEndpointResolver)());
/** The signed-in user's OIDC subject, or null if unauthenticated. */
function callerSub(req) {
    const u = req.oidc?.user;
    return u?.sub ? String(u.sub) : null;
}
/** Serve a static HTML surface from the package tools directory. */
function servePage(dir, file) {
    return (_req, res) => {
        res.sendFile(path.join(dir, file), (err) => {
            if (err) {
                logger.error({ err, file }, 'Failed to serve email surface');
                res.status(404).send('Page not found');
            }
        });
    };
}
/** The Gmail + Google Calendar mailbox (the original leg, unchanged requests). */
function gmailMailbox(token) {
    return {
        provider: 'google',
        list: (days, max, query) => listInbox(token, gmailSearch(days, query), max),
        page: (days, max, cursor) => pageInbox(token, gmailSearch(days), max, cursor),
        message: async (id) => {
            const m = await gget(token, `${GMAIL}/messages/${encodeURIComponent(id)}?format=full`);
            const content = (0, mail_content_1.extractGmailContent)(m.payload);
            return {
                ...summarizeMessage(id, m),
                to: header(m, 'To'),
                body: content.body.slice(0, 20000),
                links: content.links,
                attachments: content.attachments,
            };
        },
        attachment: (id, attachmentId, hint) => gmailAttachment(token, id, attachmentId, hint),
        eventsToday: () => eventsToday(token),
        ownAddress: async () => String((await gget(token, `${GMAIL}/profile`)).emailAddress || ''),
        send: (mail) => ((0, kernel_mail_1.kernelEgress)() ? (0, kernel_mail_1.kernelSendGmail)(mail) : (0, email_routes_1.sendGmail)(token, mail)),
        reader: gmailReader(token),
    };
}
/** The stored-copy sync's Gmail reads: one id page (100) of a search, and one message's metadata. */
function gmailReader(token) {
    return {
        list: async (q, pageToken) => {
            const page = await gget(token, `${GMAIL}/messages?q=${encodeURIComponent(q)}&maxResults=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`);
            const next = typeof page.nextPageToken === 'string' ? page.nextPageToken : undefined;
            return { ids: (page.messages || []).map((m) => m.id), next };
        },
        metadata: (id) => gget(token, `${GMAIL}/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`),
    };
}
/** The Outlook / Microsoft 365 mailbox: fixed Graph reads + the kernel's sendOutlookMail. */
function outlookMailbox(token) {
    // Under the kernel the Graph reads go through the egress: it drops the Authorization the adapter sets and applies its own.
    const graph = (0, kernel_mail_1.kernelEgress)() ? (0, kernel_mail_1.kernelFetch)('outlook') : fetch;
    return {
        provider: 'outlook',
        list: (days, max) => (0, outlook_mailbox_1.listOutlookInbox)(token, { days, max }, graph),
        page: (days, max, cursor) => (0, outlook_mailbox_1.pageOutlookInbox)(token, { days, max, page: cursor }, graph),
        message: (id) => (0, outlook_mailbox_1.getOutlookMessage)(token, id, graph),
        attachment: (id, attachmentId) => (0, outlook_mailbox_1.getOutlookAttachment)(token, id, attachmentId, graph),
        eventsToday: () => (0, outlook_mailbox_1.outlookEventsToday)(token, graph),
        ownAddress: () => (0, outlook_mailbox_1.outlookOwnAddress)(token, graph),
        send: (mail) => ((0, kernel_mail_1.kernelEgress)() ? (0, kernel_mail_1.kernelSendOutlook)(mail) : (0, email_routes_1.sendOutlookMail)(token, mail)),
    };
}
/** The Gmail summary: the framework's summarizer, or its package-local copy where the framework module is absent (kernel). */
function summarizeMessage(id, msg) {
    return (0, kernel_mail_1.kernelEgress)() ? (0, kernel_mail_1.summarizeGmail)(id, msg) : (0, email_routes_1.summarizeGmailMetadata)(id, msg);
}
/**
 * The caller-bound connection lookup: the kernel's connection metadata under the native kernel (the kernel holds the
 * credential), otherwise the framework broker bound to the caller's own sub.
 */
async function mailTokenLookup(ctx, sub) {
    if (!(0, kernel_mail_1.kernelEgress)())
        return (provider) => (0, connectors_routes_1.getValidAccessToken)(ctx.pool, sub, provider);
    return (0, kernel_mail_1.kernelTokenFor)(await (0, kernel_mail_1.readConnections)(ctx, (err) => logger.error({ err }, 'Connection metadata unavailable; the provider request decides')));
}
/** List, digest and summary: a caller who names no provider may fall through to Yahoo. */
const YAHOO_READ_ROUTE = { yahooFallback: true };
/**
 * Open the caller's mailbox, or answer the request and return null: 401 without a session,
 * 400 for a provider outside MAIL_PROVIDERS, 409 (or the surface's connected:false payload)
 * when the caller has no usable connection for it. The broker lookup is bound to the caller's
 * own sub, so there is no path to another user's grant. A caller who names no provider and has
 * no Google/Outlook grant falls through to Yahoo only with `yahooFallback`; message, draft and
 * send open without it, so they answer 409 no_mail_connection instead of a Yahoo refusal.
 */
async function openMailbox(req, res, ctx, options = { yahooFallback: false }) {
    const sub = callerSub(req);
    if (!sub) {
        res.status(401).json({ error: 'not_authenticated' });
        return null;
    }
    const choice = (0, mail_provider_1.parseMailProvider)(req.query.provider ?? req.body?.provider);
    if (!choice.ok) {
        res.status(400).json({ error: 'unsupported_provider', supported: mail_provider_1.MAIL_PROVIDERS });
        return null;
    }
    if (choice.provider === 'yahoo') {
        if (ctx.imapMail)
            return yahooMailbox(ctx.imapMail, sub, false);
        res.status(501).json({ error: 'provider_unavailable', provider: 'yahoo', message: 'This Open Swarm core has no Yahoo Mail reader.' });
        return null;
    }
    const connection = await (0, mail_provider_1.selectMailConnection)(choice.provider, await mailTokenLookup(ctx, sub), (provider, err) => logger.error({ err, provider }, 'Mailbox token could not be refreshed'));
    if (connection.token === null) {
        if ((0, mail_store_1.demoMailAnswers)(demoMailOn(), choice.provider, connection.reconnect))
            return demoMailbox(ctx, sub);
        if (!choice.provider && !connection.reconnect && options.yahooFallback && ctx.imapMail)
            return yahooMailbox(ctx.imapMail, sub, true);
        const refusal = { provider: connection.provider, ...(0, mail_provider_1.missingConnectionBody)(connection.provider, connection.reconnect) };
        if (req.query.surface === '1')
            res.json({ connected: false, ...refusal });
        else
            res.status(409).json(refusal);
        return null;
    }
    return connection.provider === 'outlook' ? outlookMailbox(connection.token) : gmailMailbox(connection.token);
}
/** The setting that turns a demo installation's sample mail on; nothing else reads it. */
function demoMailOn() {
    return process.env.EMAIL_DEMO_MAIL === '1';
}
/** A demo installation's mailbox: the sample rows planted in the stored copy. It has no sync reader and cannot send. */
function demoMailbox(ctx, sub) {
    const page = async (_days, max) => ({ messages: (await (0, mail_store_1.listStored)(ctx.pool, sub, max)).messages, next: null });
    return {
        provider: 'google',
        list: async (days, max) => (await page(days, max)).messages,
        page,
        message: async (id) => {
            const found = await (0, mail_store_1.storedMessage)(ctx.pool, sub, id);
            if (!found)
                throw new mail_provider_1.MailboxRefusal(404, 'google', { error: 'not_found', message: 'That sample message is not in this mailbox.' });
            return found;
        },
        attachment: () => Promise.reject(new mail_provider_1.MailboxRefusal(404, 'google', { error: 'attachment_not_found', message: 'Sample messages carry no stored attachment bytes.' })),
        eventsToday: async () => (0, mail_store_1.demoEventsToday)(),
        ownAddress: async () => 'visitor@example.com',
        send: () => Promise.reject(new mail_provider_1.MailboxRefusal(403, 'google', { error: 'demo_mail_only', message: 'This is sample mail: nothing is sent from a demo mailbox.' })),
    };
}
/** A Yahoo operation the fixed read-only reader does not offer: answered 400, never attempted. */
function yahooUnsupported(what) {
    return Promise.reject(new mail_provider_1.MailboxRefusal(400, 'yahoo', {
        error: 'not_supported_for_provider',
        message: `${what} is not available for Yahoo Mail: Open Swarm reads Yahoo inboxes read-only (list, digest and summary).`,
    }));
}
/**
 * The Yahoo Mail mailbox, read through core's fixed IMAP seam (AppContext `imapMail`): the app
 * password is resolved and spent inside core, so this package never holds it. The reader returns
 * the newest messages; the day window is applied here. With `fallback` (the caller named no
 * provider and has no Google/Outlook grant) a missing Yahoo grant is reported as no mailbox at all.
 */
function yahooMailbox(reader, sub, fallback) {
    const named = fallback ? null : 'yahoo';
    const list = async (days, max) => {
        const result = await reader({ userSub: sub, limit: max });
        if (result.status === 'not_connected')
            throw new mail_provider_1.MailboxRefusal(409, named, (0, mail_provider_1.missingConnectionBody)(named));
        if (result.status === 'reconnect_required')
            throw new mail_provider_1.MailboxRefusal(409, 'yahoo', (0, mail_provider_1.missingConnectionBody)('yahoo', true));
        if (result.status !== 'connected')
            throw new Error('yahoo inbox unavailable');
        const since = Date.now() - days * 86_400_000;
        return result.messages.filter((m) => (Date.parse(m.receivedAt) || 0) >= since);
    };
    return {
        provider: 'yahoo',
        list,
        page: async (days, max) => ({ messages: await list(days, max), next: null }),
        message: () => yahooUnsupported('Opening a message'),
        attachment: () => yahooUnsupported('Downloading attachments'),
        eventsToday: async () => [],
        ownAddress: () => yahooUnsupported('Sending'),
        send: () => yahooUnsupported('Sending'),
    };
}
const INLINE_SAFE_MIME = new Set([
    'application/pdf', 'text/plain', 'text/csv', 'image/png', 'image/jpeg', 'image/webp', 'image/gif',
]);
/** Sniff safe attachment binary headers so inline responses never render HTML/SVG scripts. */
function sniffAttachmentMime(data, hintMime, hintName) {
    if (data.subarray(0, 5).toString('latin1') === '%PDF-')
        return 'application/pdf';
    if (data.length >= 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47)
        return 'image/png';
    if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff)
        return 'image/jpeg';
    const cleanHint = String(hintMime || '').split(';')[0].trim().toLowerCase();
    if (INLINE_SAFE_MIME.has(cleanHint))
        return cleanHint;
    if (/\.pdf$/i.test(String(hintName || '')))
        return 'application/pdf';
    return 'application/octet-stream';
}
/** Sanitize Content-Disposition filename for HTTP attachment headers. */
function safeAttachmentFilename(raw, mimeType) {
    const cleaned = String(raw || '').replace(/[\r\n\u0000-\u001f"\\/]+/g, ' ').trim().slice(0, 180);
    if (cleaned)
        return cleaned;
    return mimeType === 'application/pdf' ? 'attachment.pdf' : 'attachment.bin';
}
/** Fetch Gmail attachment bytes via `attachments.get` or inline MIME payload fallback. */
async function gmailAttachment(token, messageId, attachmentId, hint) {
    if (attachmentId.startsWith('inline-')) {
        const m = await gget(token, `${GMAIL}/messages/${encodeURIComponent(messageId)}?format=full`);
        const inline = (0, mail_content_1.findGmailAttachmentPart)(m.payload, attachmentId);
        if (!inline) {
            throw new mail_provider_1.MailboxRefusal(404, 'google', { error: 'attachment_not_found', message: 'Attachment not found on message.' });
        }
        if (inline.data.length > outlook_mailbox_1.MAX_ATTACHMENT_BYTES) {
            throw new mail_provider_1.MailboxRefusal(413, 'google', { error: 'attachment_too_large', message: 'Attachment exceeds the 7 MB limit.' });
        }
        const mimeType = sniffAttachmentMime(inline.data, inline.mimeType, inline.filename);
        return { filename: safeAttachmentFilename(inline.filename, mimeType), mimeType, size: inline.data.length, data: inline.data };
    }
    const att = await gget(token, `${GMAIL}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`);
    if (typeof att.data !== 'string' || !att.data) {
        throw new mail_provider_1.MailboxRefusal(404, 'google', { error: 'attachment_not_found', message: 'Attachment data was empty.' });
    }
    const declared = Number(att.size);
    if (Number.isFinite(declared) && declared > outlook_mailbox_1.MAX_ATTACHMENT_BYTES) {
        throw new mail_provider_1.MailboxRefusal(413, 'google', { error: 'attachment_too_large', message: 'Attachment exceeds the 7 MB limit.' });
    }
    const data = Buffer.from(att.data.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    if (data.length > outlook_mailbox_1.MAX_ATTACHMENT_BYTES) {
        throw new mail_provider_1.MailboxRefusal(413, 'google', { error: 'attachment_too_large', message: 'Attachment exceeds the 7 MB limit.' });
    }
    const mimeType = sniffAttachmentMime(data, hint?.mimeType, hint?.filename);
    return { filename: safeAttachmentFilename(hint?.filename, mimeType), mimeType, size: data.length, data };
}
/** Today's events, or [] when the calendar read fails (logged — the digest still renders). */
async function eventsOrEmpty(mailbox) {
    try {
        return await mailbox.eventsToday();
    }
    catch (err) {
        logger.error({ err, provider: mailbox.provider }, 'Calendar read failed; digest continues without events');
        return [];
    }
}
/** GET a Google API URL with the bearer token (under the kernel: through the egress, which applies it); throws on non-2xx. */
async function gget(token, url) {
    const r = (0, kernel_mail_1.kernelEgress)()
        ? await (0, kernel_mail_1.kernelFetch)('google')(url, { headers: { Accept: 'application/json' } })
        : await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok)
        throw new Error(`google ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return r.json();
}
/** Read a header value (case-insensitive) from a Gmail message payload. */
function header(msg, name) {
    const payload = msg.payload;
    const h = (payload?.headers || []).find((x) => x.name.toLowerCase() === name.toLowerCase());
    return h?.value || '';
}
/** Gmail's page tokens are opaque; one is accepted only in this shape so it never carries a query of its own. */
const GMAIL_PAGE_TOKEN = /^[\w-]{1,512}$/;
/** How many metadata reads run at once: Gmail allows 250 quota units a second per user and a metadata read costs 5. */
const METADATA_PARALLEL = 10;
/** One page of inbox messages (ids + metadata) for a query, with Gmail's token for the next page. */
async function pageInbox(token, q, max, pageToken) {
    const page = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const list = await gget(token, `${GMAIL}/messages?q=${encodeURIComponent(q)}&maxResults=${max}${page}`);
    const ids = (list.messages || []).map((m) => m.id).slice(0, max);
    const out = [];
    for (let i = 0; i < ids.length; i += METADATA_PARALLEL) {
        const batch = ids.slice(i, i + METADATA_PARALLEL).map(async (id) => summarizeMessage(id, await gget(token, `${GMAIL}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`)));
        out.push(...await Promise.all(batch));
    }
    const next = typeof list.nextPageToken === 'string' && GMAIL_PAGE_TOKEN.test(list.nextPageToken) ? list.nextPageToken : null;
    return { messages: out, next };
}
/** List inbox messages (ids + metadata) for a query: the first page. */
async function listInbox(token, q, max) {
    return (await pageInbox(token, q, max)).messages;
}
/** Today's calendar events. */
async function eventsToday(token) {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString();
    const data = await gget(token, `${CAL}?timeMin=${encodeURIComponent(start)}&timeMax=${encodeURIComponent(end)}&singleEvents=true&orderBy=startTime`);
    return (data.items || []).map((e) => ({
        summary: e.summary || '(busy)',
        start: e.start?.dateTime || e.start?.date || '',
        location: e.location || '',
    }));
}
/** Count messages by sender display name, top 5. */
function topSenders(msgs) {
    const counts = new Map();
    for (const m of msgs) {
        const name = (m.from.match(/^"?([^"<]+)"?\s*</)?.[1] || m.from || 'unknown').trim();
        counts.set(name, (counts.get(name) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count }));
}
/** Render the digest as plain text for the LLM summary prompt. */
function digestText(msgs, events) {
    const lines = [`Recent/unread emails (${msgs.length}):`];
    for (const m of msgs.slice(0, 20)) {
        const flags = [m.unread && 'UNREAD', m.important && 'IMPORTANT', m.starred && 'STARRED'].filter(Boolean);
        lines.push(`- ${flags.length ? `[${flags.join(', ')}] ` : ''}${m.from} — ${m.subject}: ${m.snippet.slice(0, 120)}`);
    }
    lines.push('', `Today's calendar (${events.length} events):`);
    for (const e of events)
        lines.push(`- ${e.start} ${e.summary}${e.location ? ` @ ${e.location}` : ''}`);
    return lines.join('\n');
}
/**
 * Run a reasoning prompt ON THE EMAIL BOT (its own harness/model), not in the
 * controller. The bot node executes via /api/swarm-execute and returns the text
 * + its cost; we record that cost to chat_tasks so spend is metered against the
 * bot and the user's configured harness/model applies (ADR-036). The taskId is
 * keyed by user_sub so each user's bot task/workspace is isolated.
 */
async function runOnBot(ctx, kind, sub, prompt) {
    // Credential-free reasoning boundary: callers below fetch mail/calendar data first and pass
    // only the bounded digest metadata or selected message excerpt required by the model task.
    // Bring-Your-Own-LLM: if the caller configured their own OpenAI-compatible endpoint,
    // the email bot's reasoning runs on THEIR endpoint+key+model (cost tracked as
    // provider 'byo-llm'). email-bot is a dedicated node, so this reaches the any-bot
    // TaskController where the BYO override lives. Omitted → the bot's configured harness.
    const byoLlmConnection = await (0, free_tier_rotation_1.resolveUserLlmConnection)(ctx.pool, sub);
    // ADR-090 skill profiles: shape the SUMMARY to email-summarizer's declared `email-digest` domain
    // pattern when the app registered one. This is the app's own interactive summary chokepoint —
    // email-summarizer ships no schedules, so this (not the ticket path) is where its profile must
    // apply. Pure text composition; the bot still does the reasoning and cost still lands on the
    // accountable node via executeBotOrInline (ADR-036). No-op for `draft`, or if unregistered.
    const text = kind === 'summary'
        ? (0, skill_profiles_1.composeSkillProfilePrompt)(prompt, 'summarize', (0, skill_profiles_1.resolveSkillProfileByApp)('email-summarizer', 'summarize'))
        : prompt;
    const result = await (0, inline_bot_execution_1.executeBotOrInline)(ctx, botClient, EMAIL_BOT_AGENT_ID, {
        text,
        taskId: `email-${kind}-${sub}`,
        workspaceFolderId: `email-${sub}`,
        agentId: EMAIL_BOT_AGENT_ID,
        agenticMode: false,
        direct: true,
        userSub: sub, // scope task accounting and memory to this authenticated owner
        byoLlmConnection,
    });
    return result.response;
}
// ── Per-user digest store (the bot's owned, isolated email state) ─────────────
// The row stays user_sub-owned and AES-256-GCM encrypted. The package-local helper preserves the
// legacy envelope while making a missing SESSION_SECRET a typed, fail-closed configuration error.
/**
 * @description Create the per-user digest table if missing. Owner-RLS is appended at this
 * lazy-DDL chokepoint (buildOwnerRlsPolicyStatements) per the ADR-085 packaged-app rule.
 * @param pool - Postgres pool.
 * @returns Resolves when the schema is ensured (or validated in validate-only mode).
 */
async function ensureEmailSchema(pool) {
    await (0, database_1.runRuntimeSchemaBootstrap)({
        pool,
        moduleName: 'email routes',
        statements: [
            `CREATE TABLE IF NOT EXISTS oshal_email_digests (
        user_sub TEXT PRIMARY KEY,
        summary TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
            ...(0, database_1.buildOwnerRlsPolicyStatements)('oshal_email_digests', 'user_sub'),
        ],
        requirements: [
            { table: 'oshal_email_digests', columns: ['user_sub', 'summary', 'updated_at'] },
        ],
    });
}
/** Save the latest day summary for a person, sealed. One row per person: update it, or add it the first time. */
async function storeDigest(pool, sub, summary) {
    const sealed = await (0, digest_seal_1.sealDigest)(sub, summary);
    const existing = await pool.query('SELECT user_sub FROM oshal_email_digests WHERE user_sub = $1', [sub]);
    if (existing.rows.length)
        await pool.query('UPDATE oshal_email_digests SET summary = $2, updated_at = now() WHERE user_sub = $1', [sub, sealed]);
    else
        await pool.query('INSERT INTO oshal_email_digests (user_sub, summary, updated_at) VALUES ($1, $2, now())', [sub, sealed]);
}
/** Read the cached digest for a user, or null. */
async function readDigest(pool, sub) {
    const row = (await pool.query('SELECT summary, updated_at FROM oshal_email_digests WHERE user_sub = $1', [sub])).rows[0];
    if (!row?.summary)
        return null;
    try {
        const summary = await (0, digest_seal_1.openDigest)(sub, row.summary);
        return summary === null ? null : { summary, updatedAt: row.updated_at };
    }
    catch (err) {
        logger.error({ err }, 'Stored email digest could not be decrypted');
        return null;
    }
}
/**
 * Answer a failed mailbox operation: a MailboxRefusal with its own status and body (the surface's
 * connected:false payload for a 409 with `surface=1`), anything else logged and answered 502 with
 * its (already bounded) message.
 */
function providerFailure(req, res, err, what, provider) {
    if (err instanceof mail_provider_1.MailboxRefusal) {
        const refusal = { provider: err.provider, ...err.body };
        if (err.status === 409 && req.query.surface === '1')
            res.json({ connected: false, ...refusal });
        else
            res.status(err.status).json(refusal);
        return;
    }
    logger.error({ err, provider }, what);
    res.status(502).json({ error: err.message });
}
/**
 * @description The Gmail search for one listing: the inbox over the window, or the person's own words over the
 * window across all mail (Gmail leaves spam and trash out), unless the words already name a date.
 * @param days - The clamped look-back window.
 * @param query - The person's search words, when any.
 * @returns The Gmail `q`.
 */
function gmailSearch(days, query) {
    const words = String(query ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 300);
    if (!words)
        return `in:inbox newer_than:${days}d`;
    return /\b(?:newer_than|older_than|after|before):/i.test(words) ? words : `${words} newer_than:${days}d`;
}
/** A stored-copy pass stops starting Gmail reads after this, leaving the watch check after it and a statement in flight inside the kernel's 60 s call. */
const SYNC_BUDGET_MS = 30_000;
/** A stored search's window: 1..STORE_DAYS days (default 7). */
function clampStoredDays(value) {
    const n = Math.trunc(Number(value));
    return Math.min(Math.max(Number.isFinite(n) && n > 0 ? n : 7, 1), mail_store_1.STORE_DAYS);
}
/** The caller's stored-copy state; an unreadable state is logged and treated as no copy (the live read answers). */
async function storeStateFor(ctx, sub) {
    try {
        return await (0, mail_store_1.readStoreState)(ctx.pool, sub);
    }
    catch (err) {
        logger.error({ err }, 'Stored mail state unreadable; reading the mailbox live');
        return null;
    }
}
/** A live page cursor the caller sent back, checked in the provider's own shape; undefined when none, null when malformed. */
function livePageCursor(provider, value) {
    if (value === undefined || value === '')
        return undefined;
    if (typeof value !== 'string')
        return null;
    if (provider === 'google')
        return GMAIL_PAGE_TOKEN.test(value) ? value : null;
    if (provider === 'outlook')
        return (0, outlook_mailbox_1.safeNextLink)(value) ? value : null;
    return null;
}
/**
 * GET /messages — the caller's mail or a search of it. A listing (no words) pages: from the stored copy whenever it is
 * current, over everything it holds (`next` = {before, skip}, `reach` = how far back), else from the mailbox live with
 * the provider's own cursor (`next` = {page}). A search by words answers from the copy when it is current and reaches
 * back over the window, else live.
 */
function listMessages(ctx) {
    return async (req, res) => {
        const mailbox = await openMailbox(req, res, ctx, YAHOO_READ_ROUTE);
        if (!mailbox)
            return;
        try {
            const sub = String(callerSub(req));
            const query = mailbox.provider === 'google' && typeof req.query.q === 'string' && req.query.q.trim() ? req.query.q : undefined;
            const store = mailbox.provider === 'google' ? await storeStateFor(ctx, sub) : null;
            const max = (0, outlook_mailbox_1.clampListSize)(req.query.max);
            if (!query && store && (0, mail_store_1.storeIsFresh)(store)) {
                const page = await (0, mail_store_1.listStored)(ctx.pool, sub, max, { before: req.query.before, skip: req.query.skip }, store.oldestAt);
                res.json({ provider: mailbox.provider, source: 'stored', store, ...page });
                return;
            }
            if (query && store && (0, mail_store_1.storeCovers)(store, (0, mail_store_1.searchWindow)(clampStoredDays(req.query.days), query))) {
                const found = await (0, mail_store_1.searchStored)(ctx.pool, sub, clampStoredDays(req.query.days), max, query);
                res.json({ provider: mailbox.provider, source: 'stored', store, ...found });
                return;
            }
            if (query) {
                res.json({ provider: mailbox.provider, source: 'live', store, messages: await mailbox.list((0, outlook_mailbox_1.clampDays)(req.query.days), max, query) });
                return;
            }
            const cursor = livePageCursor(mailbox.provider, req.query.page);
            if (cursor === null) {
                res.status(400).json({ error: 'invalid_page', message: 'That page cursor is not one this mailbox gave.' });
                return;
            }
            const page = await mailbox.page((0, outlook_mailbox_1.clampDays)(req.query.days), max, cursor);
            res.json({ provider: mailbox.provider, source: 'live', store, messages: page.messages, next: page.next ? { page: page.next } : null });
        }
        catch (err) {
            providerFailure(req, res, err, 'Inbox list failed', mailbox.provider);
        }
    };
}
/** POST /demo-mail — plant sample messages for the caller; 404 unless the installation set EMAIL_DEMO_MAIL. */
function plantMail(ctx) {
    return async (req, res) => {
        const sub = callerSub(req);
        if (!demoMailOn() || !sub) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        const messages = req.body?.messages;
        if (!Array.isArray(messages) || messages.length === 0 || messages.length > 50) {
            res.status(400).json({ error: 'messages_required', message: 'Send 1 to 50 sample messages.' });
            return;
        }
        try {
            res.json({ ok: true, inserted: await (0, mail_store_1.plantDemoMail)(ctx.pool, sub, messages) });
        }
        catch (err) {
            logger.error({ err }, 'Sample mail could not be planted');
            res.status(500).json({ error: 'demo_mail_failed' });
        }
    };
}
/** POST /sync — one stored-copy pass for the caller's Gmail (the mail-copy schedule, or "Update now"). */
function syncMail(ctx) {
    return async (req, res) => {
        const mailbox = await openMailbox(req, res, ctx);
        if (!mailbox)
            return;
        if (!mailbox.reader) {
            res.status(409).json({ provider: mailbox.provider, error: 'store_unsupported_provider', message: 'A stored copy is kept for Gmail; this mailbox is read live.' });
            return;
        }
        try {
            const sub = String(callerSub(req));
            const synced = await (0, mail_store_1.syncGmail)(ctx.pool, sub, mailbox.reader, Date.now() + SYNC_BUDGET_MS);
            try {
                await (0, mail_watches_1.checkCallerWatches)({ pool: ctx.pool, logger }, sub, { gmailConnected: true, skipLiveGmail: true });
            }
            catch (watchErr) {
                if (!(0, mail_watches_store_1.missingWatchTable)(watchErr))
                    logger.warn({ err: watchErr }, 'Mailbox watch evaluation after sync failed');
            }
            res.json({ provider: mailbox.provider, ...synced });
        }
        catch (err) {
            providerFailure(req, res, err, 'Stored mail sync failed', mailbox.provider);
        }
    };
}
/** GET /sync/status — the caller's stored copy (null before the first pass) and the schedule that keeps it current. */
function syncStatus(ctx) {
    return async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        const store = await storeStateFor(ctx, sub);
        res.json({ store, fresh: (0, mail_store_1.storeIsFresh)(store), schedule: { app: 'email-summarizer', name: 'mail-copy' } });
    };
}
/** GET /message/:id — one message of the caller's own mailbox. */
function readMessage(ctx) {
    return async (req, res) => {
        const mailbox = await openMailbox(req, res, ctx);
        if (!mailbox)
            return;
        const id = (0, outlook_mailbox_1.validMessageId)(req.params.id);
        if (!id) {
            res.status(400).json({ error: 'invalid_message_id' });
            return;
        }
        try {
            res.json({ provider: mailbox.provider, ...(await mailbox.message(id)) });
        }
        catch (err) {
            providerFailure(req, res, err, 'Message fetch failed', mailbox.provider);
        }
    };
}
/** GET /message/:id/attachment/:attachmentId — stream one caller-owned attachment safely. */
function readMessageAttachment(ctx) {
    return async (req, res) => {
        const mailbox = await openMailbox(req, res, ctx);
        if (!mailbox)
            return;
        const id = (0, outlook_mailbox_1.validMessageId)(req.params.id);
        const attachmentId = (0, outlook_mailbox_1.validAttachmentId)(req.params.attachmentId);
        if (!id || !attachmentId) {
            res.status(400).json({ error: !id ? 'invalid_message_id' : 'invalid_attachment_id' });
            return;
        }
        try {
            if (!mailbox.attachment) {
                throw new mail_provider_1.MailboxRefusal(400, mailbox.provider, {
                    error: 'not_supported_for_provider',
                    message: 'Downloading attachments is not available for this mailbox.',
                });
            }
            const hint = {
                filename: typeof req.query.filename === 'string' ? req.query.filename : undefined,
                mimeType: typeof req.query.mimeType === 'string' ? req.query.mimeType : undefined,
            };
            const payload = await mailbox.attachment(id, attachmentId, hint);
            const safeMime = sniffAttachmentMime(payload.data, payload.mimeType, payload.filename);
            const safeName = safeAttachmentFilename(payload.filename, safeMime);
            const forceDownload = req.query.download === '1' || !INLINE_SAFE_MIME.has(safeMime);
            res.setHeader('Content-Type', safeMime);
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Cache-Control', 'private, no-store');
            res.setHeader('Content-Disposition', `${forceDownload ? 'attachment' : 'inline'}; filename="${safeName}"`);
            res.status(200).send(payload.data);
        }
        catch (err) {
            if (err?.message === 'attachment_too_large') {
                res.status(413).json({ error: 'attachment_too_large', message: 'Attachment exceeds the 7 MB limit.' });
                return;
            }
            providerFailure(req, res, err, 'Attachment fetch failed', mailbox.provider);
        }
    };
}
/** GET /digest — the last day's mail + today's calendar as counts and priority lists. */
function dayDigest(ctx) {
    return async (req, res) => {
        const mailbox = await openMailbox(req, res, ctx, YAHOO_READ_ROUTE);
        if (!mailbox)
            return;
        try {
            const [signal, events] = await Promise.all([mailbox.list(1, 25), eventsOrEmpty(mailbox)]);
            const unread = signal.filter((m) => m.unread);
            const important = signal.filter((m) => m.important);
            const starred = signal.filter((m) => m.starred);
            const priority = signal.filter((m) => m.important || m.starred);
            res.json({
                provider: mailbox.provider,
                date: new Date().toISOString().slice(0, 10),
                total: signal.length,
                unreadCount: unread.length,
                importantCount: important.length,
                starredCount: starred.length,
                topSenders: topSenders(signal),
                events,
                unread: unread.slice(0, 10),
                important: important.slice(0, 10),
                starred: starred.slice(0, 10),
                priority: priority.slice(0, 10),
            });
        }
        catch (err) {
            providerFailure(req, res, err, 'Digest failed', mailbox.provider);
        }
    };
}
/** POST /summary — the bot summarizes the caller's day; the result is stored encrypted. */
function summarizeDay(ctx) {
    return async (req, res) => {
        const sub = callerSub(req);
        const mailbox = await openMailbox(req, res, ctx, YAHOO_READ_ROUTE);
        if (!mailbox || !sub)
            return;
        try {
            const [signal, events] = await Promise.all([mailbox.list(1, 25), eventsOrEmpty(mailbox)]);
            const prompt = [
                'Summarize my day from the email and calendar below. Lead with what needs attention',
                '(replies owed, deadlines, meetings), then one line on the noise. 4-6 short sentences or',
                'tight bullets. No preamble, no sign-off.',
                '',
                digestText(signal, events),
            ].join('\n');
            const summary = (await runOnBot(ctx, 'summary', sub, prompt)) || 'Nothing pressing surfaced in the last day.';
            await storeDigest(ctx.pool, sub, summary);
            res.json({ provider: mailbox.provider, summary });
        }
        catch (err) {
            providerFailure(req, res, err, 'Summary failed', mailbox.provider);
        }
    };
}
/** POST /draft — the bot drafts a reply to one message of the caller's own mailbox. */
function draftReply(ctx) {
    return async (req, res) => {
        const sub = callerSub(req);
        const mailbox = await openMailbox(req, res, ctx);
        if (!mailbox || !sub)
            return;
        const messageId = (0, outlook_mailbox_1.validMessageId)(req.body?.messageId);
        const tone = req.body?.tone || 'professional and concise';
        if (!messageId) {
            res.status(400).json({ error: 'messageId required' });
            return;
        }
        try {
            const m = await mailbox.message(messageId);
            const prompt = [
                `Draft a ${tone} reply to the email below. Output ONLY the reply body — no subject line,`,
                'no "Here is", no surrounding quotes. Natural and ready to send after a quick read.',
                '',
                `From: ${m.from}`,
                `Subject: ${m.subject}`,
                '',
                m.body.slice(0, 8000),
            ].join('\n');
            res.json({ provider: mailbox.provider, draft: await runOnBot(ctx, 'draft', sub, prompt) });
        }
        catch (err) {
            providerFailure(req, res, err, 'Draft failed', mailbox.provider);
        }
    };
}
/**
 * @description The body with this installation's own links made absolute: a link Jarvis carried from an earlier
 * step ("/cockpit/?app=presentations&open=...", "/api/.../download?...") opens nowhere from an inbox. The origin is
 * the kernel's x-oshal-public-origin on a tool call, else the request's own https Host; with neither the body is
 * unchanged.
 * @param req - The request.
 * @param body - The email body as written.
 * @returns The body with each site-relative /cockpit/ or /api/ link prefixed by the origin.
 */
function absoluteLinks(req, body) {
    const declared = String(req.get?.('x-oshal-public-origin') || '').trim();
    const host = String(req.get?.('host') || '').trim();
    const origin = /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(declared) ? declared
        : /^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?$/i.test(host) ? `https://${host}` : '';
    if (!origin)
        return body;
    return String(body).replace(/(^|[\s(<"'\[])(\/(?:cockpit|api)\/[^\s)<>"'\]]+)/g, (_m, lead, link) => lead + origin + link);
}
/** The actionable 403 each provider answers when its grant lacks the send scope. */
const SEND_SCOPE_MESSAGE = {
    google: 'Your Google connection is read-only. Reconnect Google (the connector now requests gmail.send) to enable sending.',
    outlook: 'Your Outlook connection cannot send. Reconnect Outlook / Microsoft 365 (the connector requests Mail.Send) to enable sending.',
    yahoo: 'Sending is not available for Yahoo Mail.',
};
// ── SEND — the one mutating mail action (gmail.send / Mail.Send). Body: { to?, subject, body,
//    attachment?: { filename, contentBase64, mimeType }, confirm: true }. `to` defaults to the
//    caller's own address ("email me a copy"). The confirm gate answers 428 BEFORE any connection
//    is touched. A token without the send scope 403s with an actionable message (reconnect)
//    instead of failing hard. The MIME build + send goes through the kernel's senders (sendGmail
//    keeps the header-injection fence framework-resident; sendOutlookMail posts Graph JSON).
function sendMail(ctx) {
    return async (req, res) => {
        if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
            res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('no-send', 'Sending email'));
            return;
        }
        const mailbox = await openMailbox(req, res, ctx);
        if (!mailbox)
            return;
        const b = (req.body || {});
        const subject = String(b.subject || '').trim();
        const bodyText = absoluteLinks(req, String(b.body || ''));
        if (!subject && !bodyText) {
            res.status(400).json({ error: 'subject or body required' });
            return;
        }
        try {
            const to = String(b.to || '').trim() || (await mailbox.ownAddress());
            if (!to) {
                res.status(400).json({ error: 'no recipient and could not resolve your own address' });
                return;
            }
            const sent = await mailbox.send({ to, subject: subject || '(no subject)', body: bodyText, attachment: b.attachment });
            res.json({ ok: true, provider: mailbox.provider, id: sent.id, to });
        }
        catch (err) {
            const msg = err.message || 'send failed';
            if (!(err instanceof mail_provider_1.MailboxRefusal) && /insufficient|scope|\b403\b/i.test(msg)) {
                res.status(403).json({ error: 'insufficient_scope', provider: mailbox.provider, message: SEND_SCOPE_MESSAGE[mailbox.provider] });
                return;
            }
            providerFailure(req, res, err, 'Email send failed', mailbox.provider);
        }
    };
}
/** GET /social/profile — the caller's Facebook identity (public_profile) via their own connector token. */
function socialProfile(ctx) {
    return async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        if ((0, kernel_mail_1.kernelEgress)()) {
            await kernelSocialProfile(ctx, req, res);
            return;
        }
        const token = await (0, connectors_routes_1.getValidAccessToken)(ctx.pool, sub, 'facebook');
        if (!token) {
            if (req.query.surface === '1') {
                res.json({ connected: false, error: 'no_facebook_connection', message: 'Connect your Facebook account at /utilities first.' });
                return;
            }
            res.status(409).json({ error: 'no_facebook_connection', message: 'Connect your Facebook account at /utilities first.' });
            return;
        }
        try {
            const r = await fetch(`${FB_GRAPH}/me?fields=id,name,picture.width(160).height(160)&access_token=${encodeURIComponent(token)}`);
            if (!r.ok) {
                res.status(502).json({ error: `facebook ${r.status}` });
                return;
            }
            const me = (await r.json());
            res.json({ id: me.id, name: me.name, picture: me.picture?.data?.url || null });
        }
        catch (err) {
            logger.error({ err }, 'Facebook profile failed');
            res.status(502).json({ error: err.message });
        }
    };
}
/** The refusal for a caller with no usable Facebook connection. */
function noFacebook(req, res, reconnect) {
    const body = reconnect
        ? { error: 'reconnect_required', message: 'Reconnect your Facebook account at /utilities.' }
        : { error: 'no_facebook_connection', message: 'Connect your Facebook account at /utilities first.' };
    if (req.query.surface === '1')
        res.json({ connected: false, ...body });
    else
        res.status(409).json(body);
}
/**
 * The Social profile under the native kernel: the connection metadata decides "not connected" up front, and the Graph
 * read goes through the egress with no access_token (the kernel applies the caller's facebook grant as a Bearer token).
 */
async function kernelSocialProfile(ctx, req, res) {
    const state = (0, kernel_mail_1.connectionState)(await (0, kernel_mail_1.readConnections)(ctx, (err) => logger.error({ err }, 'Connection metadata unavailable')), 'facebook');
    if (state === 'none' || state === 'reconnect') {
        noFacebook(req, res, state === 'reconnect');
        return;
    }
    let r;
    try {
        r = await fetch(`${FB_GRAPH}/me?fields=id,name,picture.width(160).height(160)`, { headers: { Accept: 'application/json' } });
    }
    catch (err) {
        if (/not connected/i.test(String(err?.message || ''))) {
            noFacebook(req, res, false);
            return;
        }
        logger.error({ err }, 'Facebook profile failed');
        res.status(502).json({ error: err.message });
        return;
    }
    if (r.status === 401) {
        noFacebook(req, res, true);
        return;
    }
    if (!r.ok) {
        res.status(502).json({ error: `facebook ${r.status}` });
        return;
    }
    const me = (await r.json());
    res.json({ id: me.id, name: me.name, picture: me.picture?.data?.url || null });
}
/**
 * @description Builds the Email Summarizer app surface router. Serves the inbox +
 * my-day pages and the per-user mail/calendar data + AI summary/draft endpoints for the
 * caller's Google or Outlook mailbox (`?provider=`). Surfaces serve from the package's
 * tools/ dir (ctx.appPackageDir, D10).
 *
 * @param ctx - App context (db pool for token lookup, appPackageDir for the surfaces).
 * @returns Express router to mount at /api/email (auth-gated by the mounter).
 */
function createEmailRoutes(ctx) {
    const router = (0, express_1.Router)();
    const assetRoot = ctx.appPackageDir
        ? path.join(ctx.appPackageDir, 'tools')
        : path.join(LOAD_TIME_PACKAGE_DIR, 'tools');
    ensureEmailSchema(ctx.pool).catch((err) => logger.error({ err }, 'Failed to ensure email digest schema'));
    router.get('/inbox', servePage(assetRoot, 'email-inbox.html'));
    router.get('/my-day', servePage(assetRoot, 'email-my-day.html'));
    router.get('/email-store.js', servePage(assetRoot, 'email-store.js'));
    router.get('/messages', listMessages(ctx));
    router.get('/message/:id', readMessage(ctx));
    router.get('/message/:id/attachment/:attachmentId', readMessageAttachment(ctx));
    router.post('/sync', syncMail(ctx));
    router.post('/demo-mail', plantMail(ctx));
    router.get('/sync/status', syncStatus(ctx));
    router.get('/digest', dayDigest(ctx));
    // The most recent stored digest (instant; what the bot pulled + reasoned last).
    router.get('/summary/cached', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        res.json({ cached: await readDigest(ctx.pool, sub) });
    });
    router.post('/summary', summarizeDay(ctx));
    router.post('/draft', draftReply(ctx));
    router.post('/send', sendMail(ctx));
    // ── Social (Facebook) — read-only profile via the connector token. Limited to
    //    public_profile until Meta App Review grants feed/posting/messaging scopes.
    //    (The full Social app is its own store package; this tab is the comms app's
    //    lightweight identity view.)
    router.get('/social', servePage(assetRoot, 'email-social.html'));
    router.get('/social/profile', socialProfile(ctx));
    return router;
}
