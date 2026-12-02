"use strict";
/** CHANGE LOG: 2 | maintainer@emeraldcoastsystemsgroup.com | 1.9.17, review of kernel PR 567 (a monitor holds no administrator credentials): a heartbeat may name, in no_route, checks its producer has no read-only route for and what each needs; the card shows each as "Not monitored: no read-only route (...)", unknown rather than a problem, and keeps it on a system row's card instead of hiding it. */
/** CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | 1.9.17 (kernel SYS-7 and MON-1, lane @systems): what a row knows about an Open Swarm system that the kernel's fleet check reports (oshal-kernel ops/monitoring/fleet_check.py), besides the host readings every installation sends. A heartbeat may carry: ready and readiness (its /readyz), version and production_version (kernel commits), behind_commits, ahead_commits, behind_days and releases_behind (its distance from production), store_digest or store_label, store_packages, store_drift and store_differ (its Store snapshot and how it differs from production's), refused_jobs and scheduler_on (its refused scheduled runs), no_answer (a JSON object naming each check it could not read and why) and heartbeat_seconds (how often it reports). These become four checks on the row, Ready, Version, Store snapshot and Scheduled jobs, shown only when the heartbeat carries them, so a droplet's card is unchanged; a check named in no_answer reads as a problem with its reason, never as a blank; and a row's late and silent marks follow its own cadence, so a producer reporting every five minutes is not called late between reports. */
// @ts-nocheck
Object.defineProperty(exports, "__esModule", { value: true });
exports.SYSTEM_CHECKS = exports.SYSTEM_NUMBERS = void 0;
exports.systemText = systemText;
exports.cadenceMs = cadenceMs;
exports.systemChecks = systemChecks;
exports.unanswered = unanswered;
exports.keptOnSystemCard = keptOnSystemCard;
/** The numbers a system heartbeat may carry, beside installations.ts NUMBERS. */
exports.SYSTEM_NUMBERS = ['ready', 'scheduler_on', 'behind_commits', 'ahead_commits', 'behind_days', 'releases_behind', 'store_packages', 'store_drift', 'refused_jobs', 'heartbeat_seconds'];
/** The check ids these readings make; a heartbeat's reports annotation may name them. */
exports.SYSTEM_CHECKS = ['ready', 'version', 'store', 'jobs'];
const COMMIT = /^[0-9a-f]{7,40}$/, DIGEST = /^[0-9a-f]{8,64}$/, LABEL = /^[A-Za-z0-9._-]{1,64}$/, WORD = /^[A-Za-z0-9_-]{1,32}$/, PACKAGE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const NO_ANSWER_MAX = 4096, REASON_MAX = 240;
const CHECK_KEYS = new Set([...exports.SYSTEM_CHECKS, 'site', 'kernel', 'postgres', 'containers', 'disk', 'memory', 'processor', 'backup', 'offsite', 'updates', 'monitoring']);
const plain = (raw, pattern) => typeof raw === 'string' && pattern.test(raw.trim()) ? raw.trim() : null;
/** @description The text readings of a system heartbeat, bounded: commits and digests by their shape, the names that differ from production as package names, and no_answer as at most 4 KiB of check id to one-line reason. Anything else is absent, never invented. @param a The heartbeat's annotations (producer-supplied). @returns {version, production, digest, label, readiness, differ, noAnswer} with absent keys left out, or null when there is none. */
function systemText(a) {
    const out = {}, version = plain(a.version, COMMIT), production = plain(a.production_version, COMMIT), digest = plain(a.store_digest, DIGEST), label = plain(a.store_label, LABEL), readiness = plain(a.readiness, WORD);
    if (version)
        out.version = version;
    if (production)
        out.production = production;
    if (digest)
        out.digest = digest;
    if (label)
        out.label = label;
    if (readiness)
        out.readiness = readiness;
    if (typeof a.store_differ === 'string') {
        const names = a.store_differ.trim().split(/\s+/).filter(n => PACKAGE.test(n)).slice(0, 24);
        if (names.length)
            out.differ = names;
    }
    const noAnswer = reasons(a.no_answer), noRoute = reasons(a.no_route);
    if (noAnswer)
        out.noAnswer = noAnswer;
    if (noRoute)
        out.noRoute = noRoute;
    return Object.keys(out).length ? out : null;
}
/** @description A JSON object of check id to a one-line text (no_answer, no_route), bounded: at most 4 KiB, known check ids only, each text one line of at most 240 characters. @param raw The annotation. @returns The kept entries, or null. */
function reasons(raw) {
    if (typeof raw !== 'string' || raw.length > NO_ANSWER_MAX)
        return null;
    let parsed = null;
    try {
        parsed = JSON.parse(raw);
    }
    catch {
        parsed = null;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
        return null;
    const kept = {};
    for (const [k, v] of Object.entries(parsed))
        if (CHECK_KEYS.has(k) && typeof v === 'string' && v.trim())
            kept[k] = v.replace(/\s+/g, ' ').trim().slice(0, REASON_MAX);
    return Object.keys(kept).length ? kept : null;
}
/** @description How often this row's producer says it reports, in milliseconds, when it says so within 1 to 15 minutes; 0 otherwise (the defaults hold). @param values The row's numeric readings. @returns Milliseconds or 0. */
function cadenceMs(values) { const s = values?.heartbeat_seconds; return Number.isFinite(s) && s >= 60 && s <= 900 ? s * 1000 : 0; }
const short = commit => commit ? commit.slice(0, 8) : 'unknown';
/** @description The Version check's line: level, ahead, or how far behind production in commits, days and releases. */
function versionCheck(v, t) {
    const behind = v.behind_commits, ahead = v.ahead_commits;
    if (!t?.version)
        return { state: 'unknown', reading: 'Not reported' };
    if (!Number.isFinite(behind))
        return { state: 'unknown', reading: 'Kernel ' + short(t.version) + '; its distance from production was not reported' };
    if (behind === 0)
        return { state: 'ok', reading: 'Kernel ' + short(t.version) + (ahead > 0 ? ', ' + ahead + ' commits ahead of production ' + short(t.production) : ', level with production') };
    const parts = [behind + ' commits'];
    if (Number.isFinite(v.behind_days))
        parts.push(v.behind_days + ' days');
    if (Number.isFinite(v.releases_behind))
        parts.push(v.releases_behind + (v.releases_behind === 1 ? ' release' : ' releases'));
    return { state: 'warn', reading: 'Kernel ' + short(t.version) + ': ' + parts.join(', ') + ' behind production ' + short(t.production) };
}
/** @description The Store snapshot check's line: its digest or bundle, how many packages, and how many differ from production. */
function storeCheck(v, t) {
    if (!t?.digest && !t?.label)
        return { state: 'unknown', reading: 'Not reported' };
    if (t.label)
        return { state: 'ok', reading: 'Bundle ' + t.label };
    const differ = Number.isFinite(v.store_drift) ? (v.store_drift ? ', ' + v.store_drift + ' differ from production' + (t.differ ? ' (' + t.differ.slice(0, 6).join(', ') + (t.differ.length > 6 ? ', …' : '') + ')' : '') : ', the same as production') : '';
    return { state: 'ok', reading: t.digest.slice(0, 12) + (Number.isFinite(v.store_packages) ? ': ' + v.store_packages + ' packages' : '') + differ };
}
/** @description The four system checks, each only when its heartbeat carries something for it (or its producer says it reads it), so a server that sends none of them shows none. @param readings readingsOf's result. @param reads The checks the producer says it reads, or null. @returns Checks in reading order. */
function systemChecks(readings, reads) {
    const v = readings?.values || {}, t = readings?.system || null, checks = [];
    const shown = (id, present) => present || Boolean(reads?.has(id)) || Boolean(t?.noAnswer?.[id]) || Boolean(t?.noRoute?.[id]);
    if (shown('ready', Number.isFinite(v.ready)))
        checks.push({ id: 'ready', label: 'Ready', ...(!Number.isFinite(v.ready) ? { state: 'unknown', reading: 'Not reported' } : v.ready >= 1 ? { state: 'ok', reading: 'Ready' } : { state: 'bad', reading: 'Not ready' + (t?.readiness ? ' (' + t.readiness + ')' : '') }) });
    if (shown('version', Boolean(t?.version)))
        checks.push({ id: 'version', label: 'Version', ...versionCheck(v, t) });
    if (shown('store', Boolean(t?.digest || t?.label)))
        checks.push({ id: 'store', label: 'Store snapshot', ...storeCheck(v, t) });
    if (shown('jobs', Number.isFinite(v.refused_jobs)))
        checks.push({ id: 'jobs', label: 'Scheduled jobs', ...(!Number.isFinite(v.refused_jobs) ? { state: 'unknown', reading: 'Not reported' } : v.refused_jobs > 0 ? { state: 'warn', reading: v.refused_jobs + ' refused in the last 15 minutes' } : { state: 'ok', reading: v.scheduler_on === 0 ? 'Its scheduler is off' : 'None refused in the last 15 minutes' }) });
    return checks;
}
/** @description A check the producer named in no_answer is a problem with its reason: it could not be read, which is a failure, not a blank. A check named in no_route has no read-only route: it is shown as not monitored, with what it needs, unknown rather than a problem. @param checks Every check of the row. @param readings readingsOf's result. @returns The same checks, those named replaced. */
function unanswered(checks, readings) {
    const missing = readings?.system?.noAnswer || {}, unrouted = readings?.system?.noRoute || {};
    return checks.map(c => missing[c.id] ? { ...c, state: 'bad', reading: 'No answer: ' + missing[c.id] } : unrouted[c.id] ? { ...c, state: 'unknown', reading: 'Not monitored: no read-only route (' + unrouted[c.id] + ')' } : c);
}
/** @description Whether a check stays on a system row's card: its producer reads it, or says it has no read-only route for it. @param c One check. @param reads The checks the producer reads. @param readings readingsOf's result. @returns boolean */
function keptOnSystemCard(c, reads, readings) { return reads.has(c.id) || Boolean(readings?.system?.noRoute?.[c.id]); }
