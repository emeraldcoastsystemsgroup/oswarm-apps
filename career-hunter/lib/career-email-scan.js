/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Resume a bounded Gmail scan, reusing known thread metadata without opening unrelated messages.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.80.37 (production, 2026-12-01 to 2026-12-04: every 15-minute check ended "Unexpected end of JSON input", kept its window and asked it again, so no employer reply was read for three days; the kernel's log shows the message list, which has carried a `fields` mask since 2026-12-01, answered 204 with no body). A message list with no body (204 or 205, or a Response whose body is null, as the kernel's egress fetch builds an empty answer) is now an empty list, {}: no messages and no next page, so the window completes. The lists are the calls whose path starts `messages?`: the application scan's search and thread lists (page()) and the recruiter searches (lib/career-inbound-mail.js), which read through this reader. The profile or one message read in full with no body is a failed read: the check fails with words that say the mailbox could not be read, and the message stays queued (pendingIds, readAgain, interviewsToReview, the recruiter pass's unseen ids) for the next check.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: widen Gmail search keywords to include meeting, invite, invitation, phone screen, teams meeting, and schedule so employer calendar/Teams meeting invitations that omit the word "interview" or "application" are scanned and matched.
 */
'use strict';

const DAY = 86400000;
const TIME_BUDGET_MS = 42000;
const CALL_TIMEOUT_MS = 5500;
const PAGE_SIZE = 100;
const MAX_DEFERRED = 500;
const SEARCH = ' {application interview "job offer" "offer letter" meeting invite invitation "phone screen" "teams meeting" schedule}';
const OUT_OF_TIME = Symbol('mail scan deadline');

/** A message list (`messages?...`): the application scan's search and thread lists and the recruiter searches. */
const LIST = /^messages\?/;

/**
 * @description What an answer Gmail sent holds. A message list with no body lists nothing: Gmail answered this reader's
 * list, whose `fields` mask keeps only nextPageToken and messages, with 204 and no body (production's log, 2026-12-01 to
 * 2026-12-04), and the kernel's egress fetch gives such an answer a null body. The profile or one message with no body
 * was not read: that is a failed read, so the message stays queued for the next check and is never taken as read.
 * @param {string} url The call, after users/me/. @param {Response} response An answer that is ok.
 * @returns {Promise<object>|object} Its JSON, or {} for a message list with no body.
 */
function contentOf(url, response) {
  if (response.status !== 204 && response.status !== 205 && response.body !== null) return response.json();
  if (LIST.test(url)) return {};
  const error = Error('The submission mailbox could not be read: Gmail sent an empty answer (HTTP ' + response.status
    + '). The next check tries again.');
  error.status = response.status;
  throw error;
}

function reader(fetcher, monotonic, routeDeadline = Infinity) {
  const deadline = Math.min(monotonic() + TIME_BUDGET_MS, routeDeadline);
  async function api(url, gone = false) {
    const timeoutMs = Math.min(CALL_TIMEOUT_MS, Math.floor(deadline - monotonic()));
    if (timeoutMs < 100) throw OUT_OF_TIME;
    let response;
    try {
      response = await fetcher('https://gmail.googleapis.com/gmail/v1/users/me/' + url, {
        method: 'GET', timeoutMs, signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (deadline - monotonic() < 100) throw OUT_OF_TIME;
      throw error;
    }
    if (gone && response.status === 404) return null;
    if (!response.ok) {
      const error = Error([401, 403].includes(response.status)
        ? 'Connect the submission Gmail account with mail read access in Connections.'
        : 'Submission mailbox unavailable (HTTP ' + response.status + ').');
      error.status = response.status;
      throw error;
    }
    return contentOf(url, response);
  }
  return api;
}

function startWindow(state, now) {
  if (state.window) return;
  const prior = Date.parse(state.lastSuccessAt);
  // Gmail searches in whole seconds. Keep the boundary second and use the saved IDs to deduplicate it.
  const after = Math.floor((Number.isFinite(prior) ? prior : now - 7 * DAY) / 1000) - 1;
  state.window = { after, before: Math.max(after + 1, Math.floor(now / 1000) + 1) };
}

function message(api, id) {
  return api('messages/' + encodeURIComponent(id) + '?format=full', true);
}

async function page(api, window, stage, cursor, maxResults) {
  const q = 'after:' + window.after + ' before:' + window.before + (stage === 'search' ? SEARCH : '');
  const query = 'messages?maxResults=' + maxResults + '&q=' + encodeURIComponent(q)
    + '&fields=nextPageToken%2Cmessages(id%2CthreadId)';
  try {
    return await api(query + (cursor ? '&pageToken=' + encodeURIComponent(cursor) : ''));
  } catch (error) {
    if (!cursor || error.status !== 400) throw error;
    return api(query);
  }
}

function enqueue(state, response) {
  state.pendingIds = (response.messages || []).map(row => ({ id: row.id, threadId: row.threadId || '' }));
  state.pageToken = response.nextPageToken || null;
}

async function scanStage(state, api, seen, ingest, relevantThread) {
  const window = state.window;
  const deferred = new Set(window.unfiled || []);
  const search = window.stage === 'search';
  try {
    await readPages(state, api, seen, ingest, relevantThread, deferred, search);
  } finally {
    if (deferred.size) window.unfiled = Array.from(deferred).slice(-MAX_DEFERRED);
    else delete window.unfiled;
  }
}

async function readPages(state, api, seen, ingest, relevantThread, deferred, search) {
  const window = state.window;
  do {
    if (!state.pendingIds?.length) {
      const maxResults = window.legacyPage && state.pageToken ? 10 : PAGE_SIZE;
      enqueue(state, await page(api, window, window.stage, state.pageToken, maxResults));
    }
    while (state.pendingIds.length) {
      const item = state.pendingIds[0];
      const id = typeof item === 'string' ? item : item.id;
      const eligible = search ? !seen.has(id) : relevantThread(item.threadId) && (!seen.has(id) || deferred.has(id));
      if (id && eligible) {
        const full = await message(api, id);
        if (full && !ingest(full) && search && full.threadId && !relevantThread(full.threadId)) {
          // Gmail lists newest first. A later result may establish this reply's thread.
          deferred.add(id);
        } else {
          deferred.delete(id);
        }
        seen.add(id);
        state.seen.push(id);
      }
      state.pendingIds.shift();
    }
  } while (state.pageToken);
}

async function scan(state, api, now, seen, ingest, threadCount, relevantThread) {
  startWindow(state, now);
  const window = state.window;
  if (!window.stage) {
    window.stage = 'search';
    window.legacyPage = Boolean(state.pageToken);
  }
  if (window.stage === 'search') {
    await scanStage(state, api, seen, ingest, relevantThread);
    window.stage = 'threads';
    delete window.legacyPage;
  }
  if (threadCount()) await scanStage(state, api, seen, ingest, relevantThread);
  state.lastSuccessAt = new Date(window.before * 1000).toISOString();
  delete state.window;
  delete state.pendingIds;
  delete state.pageToken;
}

module.exports = { reader, scan, message, OUT_OF_TIME };
