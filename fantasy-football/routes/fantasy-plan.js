"use strict";
/**
 * The season plan — which projection stands for which player in which remaining week.
 *
 * WHAT THE FEED ACTUALLY CARRIES, established from a captured response before this was written
 * (2026-09-28, season 2026, current week 3): every player's stat array holds a projection row
 * (statSourceId 1, statSplitTypeId 1) for EVERY week 1-18, and a bye week is a projection row with
 * no stats at all. The fantasy-leagues skill distils ONE week per read (the whole ~39MB universe per
 * call), so this package holds the weeks it has read and nothing more.
 *
 * So each remaining week is priced from, in order:
 *   1. that week's own distilled feed, when the caller's cache holds it — a player absent from it is
 *      not projected that week (a bye, or out) and is priced at zero;
 *   2. otherwise the CURRENT week's projection as a per-week rate (for a player on a bye this week,
 *      the nearest other week the caller has read) — stated, not hidden: ESPN's
 *      future-week rows for the same player differ from the current one by a few percent (the
 *      captured sample moved 20.8-21.3 points across weeks 3-17 for one receiver), and
 *   3. a bye week from the league's bye table (hand-typed in a manual league), which prices that
 *      week at zero however good the rate is.
 * The response names which weeks were priced from a real feed and which from the rate, so nobody
 * mistakes the second for the first.
 *
 * A player OUT this week is not assumed out for the season: from the rate his future weeks carry no
 * injury status. INJURY_RESERVE and SUSPENSION do carry forward — neither has a published return
 * week, and pricing a suspended player back into the lineup would be a guess presented as a number.
 *
 *
 * @module fantasy-plan
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_PLAYOFF_WEIGHT = void 0;
exports.extractProTeamByes = extractProTeamByes;
exports.inferByesFromFeeds = inferByesFromFeeds;
exports.analyzeRosterByes = analyzeRosterByes;
exports.buildSeasonPlan = buildSeasonPlan;
/** Statuses that carry forward from this week into the rest of the season. */
const LASTING_STATUSES = new Set(['INJURY_RESERVE', 'SUSPENSION']);
/** Default weight of a fantasy playoff week relative to a regular-season week. A stated parameter. */
exports.DEFAULT_PLAYOFF_WEIGHT = 1.5;
/**
 * @description Extract validated proTeamId -> byeWeek entries from ESPN's proTeamSchedules_wl view
 * (`settings.proTeams` / `proTeams`) or a plain `{ [proTeamId]: byeWeek }` map.
 */
function extractProTeamByes(payload) {
    const out = {};
    if (!payload || typeof payload !== 'object')
        return out;
    const record = payload;
    const settings = record.settings && typeof record.settings === 'object'
        ? record.settings : null;
    const list = Array.isArray(settings?.proTeams)
        ? settings.proTeams
        : (Array.isArray(record.proTeams) ? record.proTeams : null);
    if (list) {
        for (const item of list) {
            if (!item || typeof item !== 'object')
                continue;
            const team = item;
            const id = Number(team.id);
            const bye = Number(team.byeWeek);
            if (Number.isInteger(id) && id >= 1 && id <= 1000 && Number.isInteger(bye) && bye >= 1 && bye <= 25) {
                out[id] = bye;
            }
        }
        return out;
    }
    for (const [k, v] of Object.entries(record)) {
        const id = Number(k);
        const bye = Number(v);
        if (Number.isInteger(id) && id >= 1 && id <= 1000 && Number.isInteger(bye) && bye >= 1 && bye <= 25) {
            out[id] = bye;
        }
    }
    return out;
}
/**
 * @description Infer pro-team bye weeks when at least two weekly feeds are present: a pro team
 * whose players appear in other read weeks but have zero projected players in exactly one read week
 * is on bye that week. Explicit league byes always take precedence.
 */
function inferByesFromFeeds(feeds, currentWeek, lastWeek) {
    const readWeeks = [];
    for (let w = currentWeek; w <= lastWeek; w += 1) {
        const feed = feeds.get(w);
        if (feed && Object.keys(feed).length > 0)
            readWeeks.push(w);
    }
    if (readWeeks.length < 2)
        return {};
    const teamsInWeek = new Map();
    const allTeams = new Set();
    for (const w of readWeeks) {
        const set = new Set();
        for (const player of Object.values(feeds.get(w) || {})) {
            const tid = Number(player.proTeamId);
            if (Number.isInteger(tid) && tid >= 1 && tid <= 1000) {
                set.add(tid);
                allTeams.add(tid);
            }
        }
        teamsInWeek.set(w, set);
    }
    const inferred = {};
    for (const tid of allTeams) {
        const missing = readWeeks.filter((w) => !teamsInWeek.get(w)?.has(tid));
        if (missing.length === 1)
            inferred[tid] = missing[0];
    }
    return inferred;
}
/**
 * @description Summarize upcoming bye weeks affecting a specific roster across the season plan.
 */
function analyzeRosterByes(rosterIds, built, resolvePlayer) {
    if (!built.byesKnown)
        return { known: false, affectedWeeks: 0, maxPlayersOut: 0, byWeek: [] };
    const uniqueIds = [...new Set(rosterIds)];
    const byWeek = [];
    let maxPlayersOut = 0;
    for (const { week } of built.plan.weeks) {
        const out = [];
        for (const id of uniqueIds) {
            const info = resolvePlayer(id);
            const explicitBye = info.proTeamId !== null && built.effectiveByes[info.proTeamId] === week;
            const absentFromFeed = built.fromFeed.includes(week) && built.plan.playerFor(id, week) === null && info.proTeamId !== null;
            if (explicitBye || absentFromFeed)
                out.push({ playerId: id, name: info.name, proTeamId: info.proTeamId });
        }
        if (out.length) {
            byWeek.push({ week, players: out.sort((a, b) => a.name.localeCompare(b.name)) });
            if (out.length > maxPlayersOut)
                maxPlayersOut = out.length;
        }
    }
    return { known: true, affectedWeeks: byWeek.length, maxPlayersOut, byWeek };
}
/**
 * @description A future week's copy of a player priced from the current week: same projection, and
 * only the injury statuses that last.
 * @param p - The player as projected this week.
 * @returns The player for a later week.
 */
function atRate(p) {
    const status = String(p.injuryStatus || '').toUpperCase();
    return { ...p, injuryStatus: LASTING_STATUSES.has(status) ? p.injuryStatus : undefined, actualStats: undefined };
}
/**
 * @description Build the season plan for the weeks that remain, current week included.
 * @param input - Feeds, byes, the season shape and the league's rules.
 * @returns The plan and the provenance of each week.
 */
function buildSeasonPlan(input) {
    const weight = input.playoffWeight ?? exports.DEFAULT_PLAYOFF_WEIGHT;
    const effectiveByes = {
        ...inferByesFromFeeds(input.feeds, input.currentWeek, input.lastWeek),
        ...extractProTeamByes(input.byes),
    };
    // The rate is this week's projection; a player on a bye THIS week is absent from it, so his rate
    // comes from the nearest other week the caller has read.
    const rateSources = [...input.feeds.entries()]
        .sort(([a], [b]) => Math.abs(a - input.currentWeek) - Math.abs(b - input.currentWeek))
        .map(([, feed]) => feed);
    const rateFor = (id) => rateSources.find((f) => f[id])?.[id] || null;
    const weeks = [];
    const fromFeed = [];
    const fromRate = [];
    for (let w = input.currentWeek; w <= input.lastWeek; w += 1) {
        weeks.push({ week: w, weight: input.playoffStart !== null && w >= input.playoffStart ? weight : 1 });
        (input.feeds.has(w) ? fromFeed : fromRate).push(w);
    }
    const planned = new Set(weeks.map((w) => w.week));
    const playerFor = (playerId, week) => {
        const own = planned.has(week) ? input.feeds.get(week) : undefined;
        if (own)
            return own[playerId] || null;
        const p = rateFor(playerId);
        if (!p)
            return null;
        const proTeam = Number(p.proTeamId);
        if (Number.isFinite(proTeam) && effectiveByes[proTeam] === week)
            return null;
        return atRate(p);
    };
    // Every rate-priced week with the same pro teams on bye has identical inputs; a read week is its own.
    const signature = (week) => {
        if (!planned.has(week))
            return null;
        if (input.feeds.has(week))
            return `feed:${week}`;
        const off = Object.entries(effectiveByes).filter(([, w]) => w === week).map(([team]) => team).sort();
        return `rate:${off.join(',')}`;
    };
    const byesKnown = Object.keys(effectiveByes).length > 0 || fromRate.length === 0;
    return { plan: { weeks, slots: input.slots, scoring: input.scoring, playerFor, signature }, fromFeed, fromRate, byesKnown, effectiveByes };
}
//# sourceMappingURL=fantasy-plan.js.map