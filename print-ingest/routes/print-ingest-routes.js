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
 * SEQ                 | AUTHOR                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com   | ADR-135 P1 — the print inbox: intake, the classification form, approve/reject, and fan-out ingest. Design choices worth knowing. Intake takes TEXT, not the binary: the printer already recovers a document's text from XPS, so the swarm never parses untrusted binary and the original stays on the machine that produced it. Everything in the sidecar is attacker-controlled LAN input, so it is length-capped and control-stripped before it is stored or logged, and it NEVER derives owner_sub, a collection name, or a bot id. Idempotency is the content hash: reprinting a document returns the original intake instead of queueing a duplicate. Approval writes only what the human ticked, records where every copy went (the sole basis for a later retraction, since core RAG cannot delete one document), and reports a partial fan-out as partially_ingested rather than as success or as total failure.
 * 2 | maintainer@emeraldcoastsystemsgroup.com   | ADR-139 wave 1 — POST /documents/import-artifact {ref}: the "Send to…" destination. Redeems the owner-bound handle + extracts its text on the kernel doc-extract rail (loopback, as the caller), then files the result through THIS package's own /documents intake — same text-not-binary posture, same dedupe/rules/approval queue. Two loopback hops on purpose: zero duplication of the intake logic, and the kernel keeps the only binary parser.
 *
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Use current native destinations/operator admission and preserve explicit shared and bot payloads.
 * @module print-ingest-routes
 * 3 | maintainer@emeraldcoastsystemsgroup.com   | ADR-141 readiness (0.2.1): GET /readiness answers the Intelligent Career group's "subscribe to the print service" step from the caller's own print_intake rows — done once a printed document has actually reached this inbox; asked in the user's session by the kernel setup dashboard.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | 0.4.0 (T11): POST /printed/collect takes the documents printed to the owner's own computers out of the kernel's queue in the owner's own session (kernel intents print_jobs.list and print_jobs.take) and files each one through the same intake as awaiting approval, with the device it was printed to, the sending address, its pages, size and time in the sidecar (source 'printer'); nothing is approved or filed to a corpus here. A job is taken from the kernel only after its row exists (or the same text was filed before), so a failure leaves it waiting for the next try. The intake itself moved into fileIntake, shared by POST /documents unchanged.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Replace person-facing OSHAL product references with Open Swarm / plain app names (BRAND-4).
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Send to uses native original-caller text extraction and the shared intake queue.
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createPrintIngestRoutes = createPrintIngestRoutes;
const node_crypto_1 = __importDefault(require("node:crypto"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const express_1 = require("express");
const logger_1 = require("@/shared/logger");
const authz_1 = require("@/shared/middleware/authz");
const rag_1 = require("@/features/rag");
const print_classify_1 = require("./print-classify");
const print_fanout_1 = require("./print-fanout");
const logger = (0, logger_1.createChildLogger)({ module: 'print-ingest-routes' });
/** Driver exceptions may contain rejected row values, including the document's text. */
function logArtifactFailure(error, label) {
    const exception = error instanceof Error ? error.name : typeof error;
    logger.error({ exception, stack: new Error().stack }, label);
}
/** Documents are text by the time they reach here; this bounds one intake. */
const MAX_TEXT_CHARS = 500_000;
/** Every sidecar string is untrusted network input. */
const MAX_FIELD = 200;
/** The native physical Person namespace and unchanged handler owner_sub checks
 * enforce intake ownership. Catalogs and actor identity are checked independently. */
function registerResources(ctx, rag) {
    const port = ctx.authorization;
    if (!port || port.storageModel !== 'kernel-scoped-documents' || ctx.package !== 'print-ingest') {
        throw new Error('Print requires native scoped resource authorization');
    }
    const current = ({ actor, operation, grant }) => {
        const held = port.currentActor();
        return Boolean(held?.isActive && actor.isActive && operation.app === ctx.package
            && actor.principalId === held.principalId && actor.sub === held.sub && actor.issuer === held.issuer
            && actor.tenantIds.length === 1 && held.tenantIds.length === 1 && actor.tenantIds[0] === held.tenantIds[0]
            && (!operation.tenantId || operation.tenantId === held.tenantIds[0]) && !grant.fields);
    };
    for (const resource of ['app', 'intake']) {
        port.registerResource(resource, { authorize: (input) => current(input) && input.grant.scope === 'own' });
    }
    for (const resource of ['rag.private', 'rag.shared', 'rag.bot']) {
        port.registerResource(resource, { authorize: async (input) => {
                if (!current(input) || !input.operation.permission.startsWith(resource + '.'))
                    return false;
                const effect = input.operation.permission.slice(resource.length + 1);
                return (await rag.authorizeResource(resource, effect, input.grant.scope)).allowed === true;
            } });
    }
}
/**
 * @description The acting user's sub — the signed-in caller, or the trusted sub of
 * an internal service call. Same precedence every store package uses.
 * @param req - The incoming request.
 * @returns The caller's sub, or null when unauthenticated.
 */
function callerSub(req) {
    const trusted = (0, authz_1.getTrustedServiceUserSub)(req);
    if (trusted)
        return String(trusted);
    const injected = req.oshalCallerSub;
    if (injected)
        return String(injected);
    const user = req.oidc?.user;
    const sub = user?.sub || user?.oid;
    return sub ? String(sub) : null;
}
/**
 * @description Whether the caller may file into the kernel-reserved swarm level.
 * Generic ingest there is refused for non-admins, so the form must not offer it —
 * a missing option beats a write that fails after the person believed they filed.
 * Uses verified native caller metadata. Child environment and mutable identity
 * claims cannot grant operator or collection authority.
 * @param req - The incoming request.
 * @returns True when the caller is an operator/admin.
 */
function callerIsAdmin(req) {
    return (0, authz_1.isOperator)(req);
}
/**
 * @description Reduce one untrusted sidecar string to something safe to store,
 * log and render: control characters removed, length bounded.
 * @param value - The raw value.
 * @returns A bounded printable string.
 */
function safeField(value) {
    // Filtered by code point rather than a control-character regex literal: an
    // inline control class is exactly what an editor silently mangles.
    const printable = String(value ?? '')
        .split('')
        .filter((ch) => { const code = ch.charCodeAt(0); return code >= 32 && code !== 127; })
        .join('');
    return printable.replace(/\s+/g, ' ').trim().slice(0, MAX_FIELD);
}
/**
 * @description Normalize a received sidecar. Unknown keys are dropped rather than
 * stored, so a hostile sender cannot smuggle fields into the audit record.
 * @param raw - The sidecar as received.
 * @returns The bounded sidecar.
 */
function normalizeSidecar(raw) {
    const input = (raw && typeof raw === 'object' ? raw : {});
    return {
        jobName: safeField(input.jobName),
        documentName: safeField(input.documentName),
        requestingUser: safeField(input.requestingUser),
        originatingComputer: safeField(input.originatingComputer),
        clientIp: safeField(input.clientIp),
        printerName: safeField(input.printerName),
        source: safeField(input.source),
        receivedAt: safeField(input.receivedAt),
        textCharacters: Number(input.textCharacters) || 0,
        textPages: Number(input.textPages) || 0,
        bytes: Number(input.bytes) || 0,
        truncated: input.truncated === true,
    };
}
/**
 * @description Load this owner's enabled association rules.
 * @param ctx - The app context.
 * @param ownerSub - The caller's sub.
 * @returns The rules, newest first.
 */
async function loadRules(ctx, ownerSub) {
    const { rows } = await ctx.pool.query(`SELECT rule_id, label, match_client_ip, match_computer, match_printer,
            suggested_user_sub, destinations, auto_approve, enabled
       FROM print_intake_rule
      WHERE owner_sub = $1 AND enabled = true
      ORDER BY created_at DESC`, [ownerSub]);
    return rows.map((row) => ({
        ruleId: String(row.rule_id),
        label: String(row.label),
        matchClientIp: row.match_client_ip,
        matchComputer: row.match_computer,
        matchPrinter: row.match_printer,
        suggestedUserSub: row.suggested_user_sub,
        destinations: Array.isArray(row.destinations) ? row.destinations.map(String) : [],
        autoApprove: Boolean(row.auto_approve),
        enabled: Boolean(row.enabled),
    }));
}
/**
 * @description Shape one intake row for a surface.
 * @param row - The database row.
 * @returns The API representation.
 */
function presentIntake(row) {
    return {
        intakeId: row.intake_id,
        title: row.title,
        state: row.state,
        textChars: row.text_chars,
        contentSha256: row.content_sha256,
        sidecar: row.sidecar,
        recommendation: row.recommendation,
        approvedDestinations: row.approved_destinations,
        fanout: row.fanout,
        failureReason: row.failure_reason,
        createdAt: row.created_at,
        decidedAt: row.decided_at,
    };
}
/**
 * @description File one document's text into the caller's own inbox, awaiting approval: refused when empty or too
 * long, the original intake when the same text was filed before (no second copy), else a new row with the
 * recommendation. Nothing is approved and nothing is written to a corpus here.
 * @param ctx - The app context. @param rag - The destinations source. @param req - The request (for operator standing).
 * @param sub - The caller's sub. @param text - The document's text. @param raw - Its untrusted sidecar.
 * @returns The status and body of the intake.
 */
async function fileIntake(ctx, rag, req, sub, text, raw) {
    if (!text.trim())
        return { status: 422, body: { error: 'no_text', detail: 'the document carried no recoverable text' } };
    if (text.length > MAX_TEXT_CHARS) {
        return { status: 413, body: { error: 'too_large', detail: `text exceeds ${MAX_TEXT_CHARS} characters` } };
    }
    const sidecar = normalizeSidecar(raw);
    const contentSha256 = node_crypto_1.default.createHash('sha256').update(text, 'utf8').digest('hex');
    const existing = await ctx.pool.query('SELECT * FROM print_intake WHERE owner_sub = $1 AND content_sha256 = $2', [sub, contentSha256]);
    if (existing.rows.length)
        return { status: 200, body: { duplicate: true, intake: presentIntake(existing.rows[0]) } };
    const rules = await loadRules(ctx, sub);
    const catalog = (0, print_classify_1.destinationCatalog)(await rag.destinations());
    const recommendation = (0, print_classify_1.buildRecommendation)({
        sidecar, text, destinations: catalog, rules, callerIsAdmin: callerIsAdmin(req),
    });
    const inserted = await ctx.pool.query(`INSERT INTO print_intake
       (owner_sub, content_sha256, title, text_chars, text_body, sidecar, recommendation, applied_rule_id)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)
     RETURNING *`, [sub, contentSha256, recommendation.title, text.length, text,
        JSON.stringify(sidecar), JSON.stringify(recommendation),
        recommendation.appliedRule?.ruleId || null]);
    return {
        status: 201,
        body: { intake: presentIntake(inserted.rows[0]), autoApprovable: (0, print_classify_1.ruleMayAutoApprove)(recommendation, catalog) },
    };
}
/** How long one collect may keep taking jobs; a package route call ends at 60 s. */
const COLLECT_MS = 40_000;
/**
 * @description The sidecar a printed job is filed with: which of the owner's computers it was printed to (the printer),
 * the sending computer's address, its name, pages, size and when it was printed. All of it is what a computer on that
 * network said, so normalizeSidecar bounds it and none of it ever decides ownership.
 * @param job - The job. @returns The raw sidecar.
 */
function printedSidecar(job) {
    const printedAt = Number(job.printedAt);
    return {
        source: 'printer', printerName: job.device, clientIp: job.sender, documentName: job.document, jobName: job.document,
        textPages: job.pages, textCharacters: job.chars, bytes: job.bytes, truncated: job.truncated === true,
        receivedAt: Number.isFinite(printedAt) && printedAt > 0 ? new Date(printedAt).toISOString() : '',
    };
}
/**
 * @description Take the documents printed to the owner's computers out of the kernel's queue, in the owner's own
 * session, and file each one as awaiting approval. A job is taken only after its row exists, or after the same text
 * was found filed, so a failure leaves it waiting in the kernel for the next try.
 * @param ctx - The app context (with the kernel's intents). @param rag - The destinations source.
 * @param req - The request. @param sub - The caller's sub.
 * @returns How many were filed, were already filed, could not be filed, and still wait.
 */
async function collectPrinted(ctx, rag, req, sub) {
    const intent = ctx.intent;
    const until = Date.now() + COLLECT_MS;
    const counts = { filed: 0, duplicates: 0, unfiled: 0, waiting: 0 };
    while (Date.now() < until) {
        const listed = (await intent('print_jobs.list', { limit: 5 }));
        const jobs = Array.isArray(listed?.jobs) ? listed.jobs : [];
        counts.waiting = Number(listed?.waiting) || 0;
        if (!jobs.length)
            break;
        const ids = [];
        for (const job of jobs) {
            const filed = await fileIntake(ctx, rag, req, sub, String(job.text ?? ''), printedSidecar(job));
            if (filed.status === 201)
                counts.filed += 1;
            else if (filed.status === 200)
                counts.duplicates += 1;
            else
                counts.unfiled += 1;
            ids.push(String(job.id));
        }
        const taken = (await intent('print_jobs.take', { ids }));
        counts.waiting = Number(taken?.waiting) || 0;
        if (!counts.waiting)
            break;
    }
    return counts;
}
/**
 * @description Build the print-ingest routes.
 * @param ctx - The app context (pool, package dir).
 * @returns The Express router.
 */
function createPrintIngestRoutes(ctx) {
    const router = (0, express_1.Router)();
    const ragService = new rag_1.RagService();
    registerResources(ctx, ragService);
    const rag = {
        ingest: async (payload) => {
            // Chunk metadata is a flat string map in core; coerce here rather than
            // letting a non-string slip in and be stringified inconsistently later.
            const metadata = { title: payload.title };
            for (const [key, value] of Object.entries(payload.metadata)) {
                metadata[key] = typeof value === 'string' ? value : String(value ?? '');
            }
            metadata.visibility = payload.private ? 'private' : 'shared';
            await ragService.ingest([payload.content], payload.collection, metadata);
        },
    };
    /** GET /readiness — ADR-141 per-user readiness for the Intelligent Career group's "subscribe to
     *  the print service" step. The only honest proof a subscription works end to end is a printed
     *  document that reached THIS caller's inbox, so that is what is counted — from the caller's own
     *  print_intake rows, asked in the signed-in user's session by the kernel setup dashboard. */
    router.get('/readiness', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'unauthenticated' });
            return;
        }
        try {
            const { rows } = await ctx.pool.query(`SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE state = 'awaiting_approval')::int AS awaiting
           FROM print_intake WHERE owner_sub = $1`, [sub]);
            const total = Number(rows[0]?.total || 0);
            const awaiting = Number(rows[0]?.awaiting || 0);
            const detail = total === 0
                ? 'No printed document has reached the swarm yet — install the Open Swarm printer from Get Open Swarm, then print anything to it.'
                : `${total} document${total === 1 ? '' : 's'} received${awaiting ? `, ${awaiting} awaiting your approval` : ''}.`;
            res.json({ subscription: { ready: total > 0, total, awaiting, detail } });
        }
        catch (err) {
            logger.error({ err }, 'print-ingest readiness failed');
            res.status(500).json({ error: 'readiness unavailable' });
        }
    });
    /** The catalog a surface renders the form from. */
    router.get('/destinations', async (req, res) => {
        const admin = callerIsAdmin(req);
        res.json({ destinations: (0, print_classify_1.destinationsForCaller)((0, print_classify_1.destinationCatalog)(await ragService.destinations()), admin) });
    });
    /** Intake. The edge posts extracted TEXT plus the sidecar; the binary stays put. */
    router.post('/documents', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'unauthenticated' });
            return;
        }
        const body = (req.body || {});
        const filed = await fileIntake(ctx, ragService, req, sub, String(body.text || ''), body.sidecar);
        res.status(filed.status).json(filed.body);
    });
    /** POST /printed/collect (T11): the documents printed to the owner's own computers wait in the kernel until this
     *  inbox, opened by the owner, takes them; each is filed here awaiting approval. The kernel hands them only to the
     *  owner's own session, so an operator acting as the owner, a schedule or another application gets a refusal. */
    router.post('/printed/collect', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'unauthenticated' });
            return;
        }
        if (typeof ctx.intent !== 'function') {
            res.status(503).json({ error: 'printer_unavailable', detail: 'This swarm cannot hand printed documents to the inbox.' });
            return;
        }
        try {
            res.json(await collectPrinted(ctx, ragService, req, sub));
        }
        catch (err) {
            logger.error({ err }, 'print-ingest printed collect failed');
            res.status(502).json({
                error: 'printed_unavailable',
                detail: 'Printed documents could not be taken in right now. They wait in the swarm and are taken next time you open the inbox.',
            });
        }
    });
    /** Send an owner-bound handle through native text extraction and the ordinary approval queue. */
    router.post('/documents/import-artifact', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'unauthenticated' });
            return;
        }
        const ref = req.body?.ref;
        if (typeof ref !== 'string' || !/^art_[a-f0-9]{64}$/.test(ref)) {
            res.status(400).json({ error: 'invalid_artifact_ref', detail: 'Open Send to again to get a valid file reference.' });
            return;
        }
        if (typeof ctx.intent !== 'function') {
            res.status(503).json({ error: 'artifact_reader_unavailable', detail: 'The document reader is unavailable.' });
            return;
        }
        let document;
        try {
            document = await ctx.intent('artifact.exchange', { op: 'extract-text', ref });
        }
        catch (err) {
            logArtifactFailure(err, 'print-ingest native document read refused');
            res.status(403).json({ error: 'artifact_unavailable', detail: 'This file could not be opened in your session.' });
            return;
        }
        if (document?.ok !== true || typeof document.name !== 'string' || typeof document.text !== 'string') {
            res.status(422).json({ error: 'artifact_unreadable', detail: 'The document reader could not recover text from this file.' });
            return;
        }
        try {
            const filed = await fileIntake(ctx, ragService, req, sub, document.text, { documentName: document.name, source: 'send-to' });
            const info = filed.body.duplicate ? 'Already in the inbox' : `Filed for approval: ${document.name}`;
            res.status(filed.status).json({
                ...filed.body,
                ...(filed.status < 300 ? { message: info } : {}),
            });
        }
        catch (err) {
            logArtifactFailure(err, 'print-ingest native document intake failed');
            res.status(502).json({ error: 'artifact_intake_failed', detail: 'The document could not be added to the inbox.' });
        }
    });
    /** The inbox. */
    router.get('/documents', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'unauthenticated' });
            return;
        }
        const state = typeof req.query.state === 'string' ? req.query.state : null;
        const { rows } = await ctx.pool.query(`SELECT * FROM print_intake
        WHERE owner_sub = $1 AND ($2::text IS NULL OR state = $2)
        ORDER BY created_at DESC LIMIT 200`, [sub, state]);
        res.json({ documents: rows.map(presentIntake) });
    });
    /** Approve: write only what was ticked, record where every copy went. */
    router.post('/documents/:id/approve', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'unauthenticated' });
            return;
        }
        const body = (req.body || {});
        const approved = Array.isArray(body.destinations) ? body.destinations.map(String) : [];
        if (!approved.length) {
            res.status(400).json({ error: 'no_destinations', detail: 'approve at least one destination, or reject' });
            return;
        }
        const { rows } = await ctx.pool.query("SELECT * FROM print_intake WHERE intake_id = $1 AND owner_sub = $2 AND state = 'awaiting_approval'", [req.params.id, sub]);
        const row = rows[0];
        if (!row) {
            res.status(404).json({ error: 'not_found_or_decided' });
            return;
        }
        // The swarm level is never writable by a non-admin, whatever the form posted.
        const catalog = (0, print_classify_1.destinationsForCaller)((0, print_classify_1.destinationCatalog)(await ragService.destinations()), callerIsAdmin(req));
        const writes = (0, print_fanout_1.planFanout)(approved, catalog);
        if (!writes.length) {
            res.status(400).json({ error: 'unknown_destinations' });
            return;
        }
        const title = safeField(body.title) || String(row.title);
        const results = await (0, print_fanout_1.executeFanout)(rag, writes, {
            title,
            text: String(row.text_body || ''),
            contentSha256: String(row.content_sha256),
            sidecar: (row.sidecar || {}),
        });
        const state = (0, print_fanout_1.stateForResults)(results);
        const failure = results.filter((r) => !r.ok).map((r) => `${r.label}: ${r.error}`).join('; ') || null;
        const { rows: updated } = await ctx.pool.query(`UPDATE print_intake
          SET state = $2, title = $3, approved_destinations = $4::jsonb, fanout = $5::jsonb,
              failure_reason = $6, decided_at = now(), decided_by = $7
        WHERE intake_id = $1 RETURNING *`, [row.intake_id, state, title, JSON.stringify(approved), JSON.stringify(results), failure, sub]);
        res.json({ intake: presentIntake(updated[0]), results });
    });
    /** Reject: nothing is written, and the decision is kept. */
    router.post('/documents/:id/reject', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'unauthenticated' });
            return;
        }
        const reason = safeField(req.body?.reason) || 'rejected by approver';
        const { rows } = await ctx.pool.query(`UPDATE print_intake SET state = 'rejected', failure_reason = $3, decided_at = now(), decided_by = $2
        WHERE intake_id = $1 AND owner_sub = $2 AND state = 'awaiting_approval' RETURNING *`, [req.params.id, sub, reason]);
        if (!rows.length) {
            res.status(404).json({ error: 'not_found_or_decided' });
            return;
        }
        res.json({ intake: presentIntake(rows[0]) });
    });
    /** The inbox surface. */
    router.get('/app', (_req, res) => {
        const dir = ctx.appPackageDir;
        if (!dir) {
            res.status(503).send('package context unavailable');
            return;
        }
        const file = node_path_1.default.join(node_fs_1.default.realpathSync(dir), 'ui', 'index.html');
        if (!node_fs_1.default.existsSync(file)) {
            res.status(404).send('surface not installed');
            return;
        }
        res.type('html').send(node_fs_1.default.readFileSync(file, 'utf8'));
    });
    return router;
}
