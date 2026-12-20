'use strict';

const DAY = 86400000;
const TIME_BUDGET_MS = 42000;
const CALL_TIMEOUT_MS = 5500;
const PAGE_SIZE = 100;
const MAX_DEFERRED = 500;
const MAX_MESSAGE_RETRIES = 3;
const MAX_SKIPPED = 50;
const SEARCH = ' {application interview "job offer" "offer letter" meeting invite invitation "phone screen" "teams meeting" schedule}';
const OUT_OF_TIME = Symbol('mail scan deadline');
const PERMANENT_READ_ERROR = /\b(?:413|too large|exceeds?\b.*\b(?:limit|size|mib|mb|bytes)|payload_too_large|response_too_large|message_too_large)\b/i;

/** A message list (`messages?...`): the application scan's search and thread lists and the recruiter searches. */
const LIST = /^messages\?/;

/**
 * @description What an answer Gmail sent holds. A message list with no body lists nothing: Gmail answered this reader's
 * list, whose `fields` mask keeps only nextPageToken and messages, with 204 and no body (seen in production), and the kernel's egress fetch gives such an answer a null body. The profile or one message with no body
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

/** A message part that is a calendar file: its type, or its file name. */
function calendarFile(part) {
  return /^(?:text\/calendar|application\/ics)\b/i.test(part?.mimeType || '') || /\.ics$/i.test(part?.filename || '');
}

/**
 * @description Puts the words of a message's calendar files into their parts: Gmail sends an attached .ics as an
 * attachment id only. At most two files of at most 64 KiB each are fetched; a file that cannot be read is left as it was.
 * @param {Function} api The mailbox reader. @param {object|null} full A message read in full.
 * @returns {Promise<object|null>} The same message.
 */
async function calendars(api, full) {
  const wanted = [];
  (function walk(part, depth) {
    if (!part || depth > 4) return;
    if (calendarFile(part) && !part.body?.data && part.body?.attachmentId && (part.body.size || 0) <= 65536) wanted.push(part);
    for (const child of (part.parts || []).slice(0, 12)) walk(child, depth + 1);
  })(full?.payload, 0);
  for (const part of wanted.slice(0, 2)) {
    const got = await api('messages/' + encodeURIComponent(full.id) + '/attachments/' + encodeURIComponent(part.body.attachmentId), true);
    if (got?.data) part.body.data = got.data;
  }
  return full;
}

async function message(api, id) {
  return calendars(api, await api('messages/' + encodeURIComponent(id) + '?format=full', true));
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

function isBlockingReadError(error) {
  return error === OUT_OF_TIME || [401, 403, 429].includes(error?.status);
}

function isPermanentReadError(error) {
  return error?.status === 413 || PERMANENT_READ_ERROR.test(String(error?.message || ''));
}

function recordSkippedMessage(state, item, id, error, now) {
  const list = Array.isArray(state.skippedMessages) ? state.skippedMessages : [];
  if (!list.some(entry => entry && entry.id === id)) {
    list.push({
      id,
      threadId: typeof item === 'object' && item?.threadId ? String(item.threadId) : '',
      at: new Date(now).toISOString(),
      reason: String(error?.message || 'Message could not be read.').slice(0, 240),
    });
  }
  state.skippedMessages = list.slice(-MAX_SKIPPED);
  if (state.failedReads) {
    delete state.failedReads[id];
    if (!Object.keys(state.failedReads).length) delete state.failedReads;
  }
}

async function readOneMessage(state, api, item, id, now) {
  try {
    const full = await message(api, id);
    if (state.failedReads && id in state.failedReads) {
      delete state.failedReads[id];
      if (!Object.keys(state.failedReads).length) delete state.failedReads;
    }
    return { full, skipped: false };
  } catch (error) {
    if (isBlockingReadError(error)) throw error;
    if (isPermanentReadError(error)) {
      recordSkippedMessage(state, item, id, error, now);
      return { full: null, skipped: true };
    }
    const counts = state.failedReads && typeof state.failedReads === 'object' ? state.failedReads : (state.failedReads = {});
    const tries = (Number(counts[id]) || 0) + 1;
    counts[id] = tries;
    if (tries >= MAX_MESSAGE_RETRIES) {
      recordSkippedMessage(state, item, id, error, now);
      return { full: null, skipped: true };
    }
    throw error;
  }
}

async function scanStage(state, api, seen, ingest, relevantThread, now) {
  const window = state.window;
  const deferred = new Set(window.unfiled || []);
  const search = window.stage === 'search';
  try {
    await readPages(state, api, seen, ingest, relevantThread, deferred, search, now);
  } finally {
    if (deferred.size) window.unfiled = Array.from(deferred).slice(-MAX_DEFERRED);
    else delete window.unfiled;
  }
}

async function readPages(state, api, seen, ingest, relevantThread, deferred, search, now) {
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
        const read = await readOneMessage(state, api, item, id, now);
        if (!read.skipped && read.full && !ingest(read.full) && search && read.full.threadId && !relevantThread(read.full.threadId)) {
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
    await scanStage(state, api, seen, ingest, relevantThread, now);
    window.stage = 'threads';
    delete window.legacyPage;
  }
  if (threadCount()) await scanStage(state, api, seen, ingest, relevantThread, now);
  state.lastSuccessAt = new Date(window.before * 1000).toISOString();
  delete state.window;
  delete state.pendingIds;
  delete state.pageToken;
}

module.exports = { reader, scan, message, calendars, OUT_OF_TIME, MAX_MESSAGE_RETRIES, isPermanentReadError };
