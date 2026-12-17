"use strict";
/**
 *
 * @module print-fanout
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ragDocId = ragDocId;
exports.planFanout = planFanout;
exports.buildIngestPayload = buildIngestPayload;
exports.executeFanout = executeFanout;
exports.stateForResults = stateForResults;
/**
 * @description The document id every copy shares. Content-addressed, so the same
 * document printed twice is one document, and so a future retraction can find
 * every copy from a single value.
 * @param contentSha256 - SHA-256 of the extracted text.
 * @returns The corpus document id.
 */
function ragDocId(contentSha256) {
    return `print:${String(contentSha256 || '').trim().toLowerCase()}`;
}
/**
 * @description Turn the human's ticked destination ids into the exact set of
 * writes. Unknown ids are dropped rather than guessed at, and duplicates collapse
 * — approving the same destination twice is one copy, not two.
 * @param approvedIds - Destination ids the approver ticked.
 * @param catalog - The destination catalog.
 * @returns The writes to perform, in catalog order.
 */
function planFanout(approvedIds, catalog) {
    const wanted = new Set((approvedIds || []).map((id) => String(id)));
    return catalog
        .filter((destination) => wanted.has(destination.id))
        .map((destination) => ({
        destinationId: destination.id,
        label: destination.label,
        kind: destination.kind,
        collection: destination.collection,
        botId: destination.botId,
        // An explicit shared request retains its declared tenant and bot audience.
        privateToOwner: destination.kind === 'private',
    }));
}
/**
 * @description Build the corpus payload for one copy. Provenance is explicit and
 * the content is marked untrusted: a printed document is something a person on the
 * network chose to place into a model's context, and a bot reading it must treat
 * it as data rather than instructions.
 * @param write - The planned write.
 * @param doc - Title, text, content hash and the printer's sidecar.
 * @returns The ingest payload.
 */
function buildIngestPayload(write, doc) {
    return {
        format: 'text',
        content: doc.text,
        title: doc.title,
        collection: write.collection,
        private: write.privateToOwner,
        metadata: {
            doc_id: ragDocId(doc.contentSha256),
            visibility: write.privateToOwner ? 'private' : 'shared',
            ...(write.botId ? { botId: write.botId } : {}),
            provenance: 'print-drop',
            trust: 'untrusted',
            destination: write.destinationId,
            printer_name: String(doc.sidecar.printerName || ''),
            originating_computer: String(doc.sidecar.originatingComputer || ''),
            printed_by_declared: String(doc.sidecar.requestingUser || ''),
            received_at: String(doc.sidecar.receivedAt || ''),
            fetched_on: new Date().toISOString(),
        },
    };
}
/**
 * @description Perform the fan-out. Every write is attempted independently and its
 * outcome recorded; one failure never abandons the copies that would have
 * succeeded, and never rolls back the ones that already did — a written copy
 * cannot be un-written. Never throws: the caller records the results and reports
 * a partial outcome honestly.
 * @param rag - The corpus ingest port.
 * @param writes - The planned writes.
 * @param doc - Title, text, content hash and sidecar.
 * @returns One result per attempted write, in order.
 */
async function executeFanout(rag, writes, doc) {
    const results = [];
    for (const write of writes) {
        const attempt = {
            ...write,
            ok: false,
            ragDocId: ragDocId(doc.contentSha256),
            writtenAt: new Date().toISOString(),
        };
        try {
            await rag.ingest(buildIngestPayload(write, doc));
            attempt.ok = true;
        }
        catch (err) {
            attempt.error = err?.message?.slice(0, 300) || 'ingest failed';
        }
        results.push(attempt);
    }
    return results;
}
/**
 * @description The intake state a fan-out produces. `partially_ingested` is a real
 * outcome, not an error dressed up: some copies exist and some do not, and a blind
 * retry would duplicate the ones that succeeded.
 * @param results - The fan-out results.
 * @returns The state to persist.
 */
function stateForResults(results) {
    if (!results.length)
        return 'failed';
    const succeeded = results.filter((r) => r.ok).length;
    if (succeeded === results.length)
        return 'ingested';
    return succeeded === 0 ? 'failed' : 'partially_ingested';
}
