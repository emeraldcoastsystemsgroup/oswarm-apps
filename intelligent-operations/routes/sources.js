"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.removeSource = removeSource;
exports.removedSourceIds = removedSourceIds;
// @ts-nocheck
const desks_1 = require("./desks");
const pipeline_1 = require("./pipeline");
const fail = (status, message) => { throw Object.assign(Error(message), { status }); };
const ID = /^[a-f0-9]{64}$/, KEYS = ['sourceId', 'name', 'confirm'];
/** The input's shape: one way to name the source, a bounded name, and the explicit confirmation. */
function checked(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !KEYS.includes(k)))
        fail(400, 'Send the source (sourceId or name) and confirm: true only.');
    const byId = typeof input.sourceId === 'string', byName = typeof input.name === 'string';
    if (!byId && !byName)
        fail(400, 'Name the source to remove: send sourceId or name.');
    if (byId && byName)
        fail(400, 'Name the source by sourceId or by name, not both.');
    if (typeof input.sourceId === 'string' && !ID.test(input.sourceId))
        fail(400, 'A source id is 64 lowercase hexadecimal characters.');
    if (typeof input.name === 'string' && (!input.name.trim() || input.name.length > 80))
        fail(400, 'A source name is 1 to 80 characters.');
    if (input.confirm !== true)
        fail(400, 'Removing a source takes your confirmation: send confirm: true.');
    return input;
}
/** The saved source the input names: by id (a removed one too, so a retry answers the same), or by an exact name that only one saved source still has. */
function chosen(saved, input) {
    if (input.sourceId) {
        const hit = saved.find(s => s?.id === input.sourceId);
        if (!hit)
            fail(404, 'That source is not saved in your Operations.');
        return hit;
    }
    const named = saved.filter(s => s && !s.discardedAt && s.name === input.name);
    if (!named.length)
        fail(404, 'No saved source in your Operations is named ' + JSON.stringify(input.name) + '.');
    if (named.length > 1)
        fail(409, named.length + ' saved sources are named ' + JSON.stringify(input.name) + '; remove the one you mean from Systems, or by its id.');
    return named[0];
}
/**
 * @description Remove one of the caller's own saved sources from Operations and keep everything it recorded. Its alerts are refused from then on, because every route that admits them reads only the saved sources that are not removed.
 * @param ctx The package context; ctx.store is the caller's own document store.
 * @param owner The verified caller.
 * @param input {sourceId} or {name}, with confirm: true.
 * @returns What was removed and when; a source already removed answers with its first removal and changes nothing.
 */
async function removeSource(ctx, owner, input) {
    if (typeof owner !== 'string' || !owner.trim())
        fail(401, 'A verified caller is required.');
    checked(input);
    const saved = await ctx.store.query('sources');
    if (!Array.isArray(saved))
        throw Error('Malformed store response');
    const source = chosen(saved, input);
    const clearDiscovery = async (at) => {
        if (!ctx?.pool || typeof ctx.pool.connect !== 'function')
            return;
        await (0, pipeline_1.processingTransaction)(ctx.pool, async (c) => {
            const held = (await c.query('SELECT record FROM operations_processing_config WHERE user_sub=$1 AND id=$2 FOR UPDATE', [owner, 'discovery'])).rows[0]?.record;
            if (held && held.sourceId === source.id) {
                const next = { ...held, enabled: false, sourceId: null, revision: (held.revision || 0) + 1, updatedAt: at };
                await c.query('UPDATE operations_processing_config SET revision=$3, record=$4 WHERE user_sub=$1 AND id=$2', [owner, 'discovery', next.revision, JSON.stringify(next)]);
            }
        });
    };
    if (source.discardedAt) {
        await clearDiscovery(source.discardedAt);
        return { removed: false, alreadyRemoved: true, sourceId: source.id, name: source.name, discardedAt: source.discardedAt };
    }
    const desk = desks_1.DESKS.find(d => d.uri === source.source);
    if (desk)
        fail(409, source.name + ' is the ' + desk.label + ' desk\'s own source, which the next processing tick saves again, so it cannot be removed.');
    const discardedAt = new Date().toISOString();
    await ctx.store.put('sources', source.id, { ...source, discardedAt });
    await clearDiscovery(discardedAt);
    return { removed: true, sourceId: source.id, name: source.name, discardedAt, kept: 'Its alerts, readings, telemetry, scans and investigations stay.' };
}
/**
 * @description The ids and source URIs of the caller's removed sources, for the reads that do not start from the saved sources (the installation standing and topology graph behind the attention and systems summaries).
 * @param store The caller's own document store.
 * @returns A Set of removed source ids and source URIs.
 */
async function removedSourceIds(store) {
    const saved = await store.query('sources'), out = new Set();
    for (const s of Array.isArray(saved) ? saved : [])
        if (s?.discardedAt) {
            if (s.id)
                out.add(s.id);
            if (s.source)
                out.add(s.source);
        }
    return out;
}
