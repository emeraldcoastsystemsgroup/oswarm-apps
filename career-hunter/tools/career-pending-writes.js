/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.82.5: treat `503` `owner has another active file request` / `published generation is changing` as retryable unrun busy refusals, lower `RETRY_MS` to `800` ms, coalesce rapid personal-row status/save/pin mutations into a single `localStorage` `POST /api/career-hunter/jobs/status-batch` entry and archive mutations into a single `POST /api/career-hunter/history/archive` entry with zero promise pileup (`careerFireAndForget` + shared batch settlement), expose synchronous `pendingOverlay()` across reloads, and render `.career-pending-writes` as a compact dismissible top-right icon pill (`×` `[data-pending-dismiss]`) that never covers the Table selection bar.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Lane CAREER-CONCURRENT (Roger, 2026-11-25: "when im batch running resumes and trying to look for jobs i cant post them .. hit save... ect.."): a change Career cannot take while it writes a résumé is kept and saved by itself. On the native kernel a résumé being written holds the person's Career files for its whole run (three minutes or so), and the kernel answers every other change of theirs 409 career_run_in_progress before Career runs it, so nothing was written; the pages said "Try saving again when it finishes" and the press was gone. Every Career page now sends its changes through this one door (career-frame.js loads it): a change refused that way is kept, in order, in the person's own browser storage, the page says "Saving — waiting for the résumé being written now…", and it is sent again every few seconds until Career takes it, then "Saved." The press that made it waits for that answer, so its own page carries on as if Career had answered slowly. Only that refusal (and the kernel's "did not run" busy answers) is retried: anything else is answered as before. A change made while another is waiting goes after it, so a later change is never overwritten by an earlier one; a page that closes hands its waiting changes to another open Career page of the same person, which sends them, and one not sent within 30 minutes is dropped with words saying so. Batch work (My jobs' bulk queue, Generate again, Fill in several) marks its own requests careerBatch and keeps its own waiting; it asks waiting() and starts no new job while a person's change is waiting, so the change goes first.
 */
(function (root) {
  'use strict';
  if (root.CareerPendingWrites && root.CareerPendingWrites.door) return;
  const PREFIX = 'career-pending-write:v1:';
  const DONE_PREFIX = 'career-pending-done:v1:';
  const API = '/api/career-hunter/';
  const RETRY_MS = 800;
  const STALE_MS = 15000;
  const KEEP_MS = 30 * 60 * 1000;
  const DONE_MS = 2 * 60 * 1000;
  const LONG_MS = 2 * 60 * 1000;
  const MAX_COALESCE = 2000;
  const STATUS_KEYS = new Set(['id', 'postingId', 'status', 'favorite', 'pinned', 'interview_at']);
  const APPLIED_SET = new Set(['applied', 'interview', 'offer', 'rejected']);
  const WORDS = {
    one: 'Saving — waiting for the résumé being written now. Your change saves by itself when it finishes, usually within a few minutes. You can keep working.',
    many: (n) => `Saving ${n} changes — waiting for the résumé being written now. They save by themselves when it finishes, usually within a few minutes. You can keep working.`,
    long: 'Still saving — Career is finishing its work on your account. Your change is kept and saves by itself.',
    saved: 'Saved.',
    lost: (when) => `A change you made at ${when} was not saved: Career was busy and the page closed before it could save. Make it again if you still want it.`,
    refused: (why) => `A change you made earlier was not saved: ${why}`,
  };

  function newId() {
    if (root.crypto && typeof root.crypto.randomUUID === 'function') return root.crypto.randomUUID();
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  }

  /** @description Whether the kernel refused a change before Career ran it (`409 career_run_in_progress` or retryable `503` file-lock busy). */
  async function refusedBeforeRunning(response) {
    if (!response || (response.status !== 409 && response.status !== 503)) return false;
    let body;
    try { body = await response.clone().json(); } catch (_) { return false; }
    if (response.status === 409) return !!body && body.error === 'career_run_in_progress';
    return /did not run|nothing was run|owner has another active file request|published generation is changing/i.test(
      String((body && (body.detail || body.error || body.message)) || ''),
    );
  }

  function plainHeaders(headers) {
    const out = {}, pairs = [];
    if (!headers) return out;
    if (Array.isArray(headers)) pairs.push(...headers);
    else if (typeof headers.forEach === 'function' && typeof headers.get === 'function') headers.forEach((value, name) => pairs.push([name, value]));
    else pairs.push(...Object.entries(headers));
    for (const [name, value] of pairs) {
      const key = String(name).toLowerCase();
      if (key !== 'content-type' && key !== 'accept') return null;
      out[key] = String(value);
    }
    return out;
  }

  function describe(input, init, origin, base) {
    if (typeof input !== 'string' && !(typeof URL === 'function' && input instanceof URL)) return null;
    const options = init || {}, method = String(options.method || 'GET').toUpperCase();
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return null;
    let url;
    try { url = new URL(String(input), base || origin + '/'); } catch (_) { return null; }
    if (url.origin !== origin || !url.pathname.startsWith(API)) return null;
    const headers = plainHeaders(options.headers);
    if (!headers) return null;
    const body = options.body, text = body == null || typeof body === 'string';
    const resendable = text || (typeof FormData === 'function' && body instanceof FormData) || (typeof Blob === 'function' && body instanceof Blob);
    if (!resendable) return null;
    return { method, url: url.pathname + url.search, headers, body: text ? (body == null ? null : body) : null, persist: text };
  }

  function strip(init) {
    if (!init || !('careerBatch' in init || 'careerWaiting' in init || 'careerCoalesce' in init || 'careerFireAndForget' in init)) return init;
    const copy = { ...init };
    delete copy.careerBatch;
    delete copy.careerWaiting;
    delete copy.careerCoalesce;
    delete copy.careerFireAndForget;
    return copy;
  }

  function clockTime(ms) {
    try { return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch (_) { return new Date(ms).toISOString().slice(11, 16); }
  }

  function reason(response, text, error) {
    if (error) return 'Career could not be reached, so it may not have been saved. Check it before making it again.';
    try { const said = JSON.parse(text); if (said && typeof said.error === 'string') return said.error; } catch (_) { /* not JSON */ }
    return 'Career answered HTTP ' + (response && response.status) + '.';
  }

  function mergeStatusUpdate(map, raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
    for (const k of Object.keys(raw)) if (!STATUS_KEYS.has(k)) return false;
    const id = Number(raw.id ?? raw.postingId);
    if (!Number.isSafeInteger(id) || id <= 0) return false;
    const prev = { ...(map.get(id) || { id }) };
    let touched = false;
    if (typeof raw.status === 'string' && raw.status) {
      prev.status = raw.status;
      if (raw.status === 'dismissed' && raw.favorite === undefined) prev.favorite = false;
      touched = true;
    }
    if (typeof raw.favorite === 'boolean') {
      prev.favorite = raw.favorite;
      if (raw.favorite === true && !raw.status && prev.status === 'dismissed') prev.status = 'new';
      touched = true;
    }
    if (typeof raw.pinned === 'boolean') { prev.pinned = raw.pinned; touched = true; }
    if (typeof raw.interview_at === 'string') { prev.interview_at = raw.interview_at; touched = true; }
    if (!touched) return false;
    map.delete(id);
    map.set(id, prev);
    return true;
  }

  function parsePersonalWrite(request, init) {
    if (!request || request.method !== 'POST' || !request.persist || typeof request.body !== 'string') return null;
    if (init && init.signal) return null;
    let parsed;
    try { parsed = JSON.parse(request.body); } catch (_) { return null; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (request.url === API + 'jobs/status-batch') {
      const items = Array.isArray(parsed.updates)
        ? parsed.updates
        : Array.isArray(parsed.postingIds)
          ? parsed.postingIds.map((pid) => ({ id: pid, status: parsed.status, favorite: parsed.favorite, pinned: parsed.pinned, interview_at: parsed.interview_at }))
          : null;
      if (!items || !items.length) return null;
      const map = new Map();
      for (const item of items) if (!mergeStatusUpdate(map, item)) return null;
      return { kind: 'status-batch', forcedBatch: true, updates: [...map.values()].slice(0, MAX_COALESCE) };
    }
    const single = /^\/api\/career-hunter\/jobs\/(\d+)\/status$/.exec(request.url);
    if (single) {
      const id = Number(single[1]);
      const map = new Map();
      if (!mergeStatusUpdate(map, { id, ...parsed })) return null;
      const shouldCoalesce = Boolean((typeof parsed.status === 'string' && parsed.status) || typeof parsed.pinned === 'boolean' || (init && init.careerCoalesce));
      if (!shouldCoalesce) return null;
      return { kind: 'status-batch', forcedBatch: false, singleUrl: request.url, singleBody: request.body, updates: [...map.values()] };
    }
    if (request.url === API + 'history/archive') {
      const rawIds = Array.isArray(parsed.postingIds) ? parsed.postingIds : parsed.postingId != null ? [parsed.postingId] : [];
      const postingIds = [...new Set(rawIds.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))].slice(0, MAX_COALESCE);
      if (!postingIds.length) return null;
      const outcome = typeof parsed.outcome === 'string' ? parsed.outcome : '';
      return { kind: 'archive-batch', outcome, postingIds };
    }
    return null;
  }

  function extractOverlayUpdates(entry) {
    if (!entry || entry.method !== 'POST') return [];
    if (Array.isArray(entry.updates) && entry.updates.length) return entry.updates;
    if (Array.isArray(entry.postingIds) && entry.postingIds.length) {
      return entry.postingIds.map((id) => ({ id, status: 'dismissed', favorite: false, archived: true }));
    }
    if (typeof entry.body !== 'string') return [];
    let parsed;
    try { parsed = JSON.parse(entry.body); } catch (_) { return []; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
    if (entry.url === API + 'jobs/status-batch') {
      if (Array.isArray(parsed.updates)) return parsed.updates;
      if (Array.isArray(parsed.postingIds)) return parsed.postingIds.map((id) => ({ id, status: parsed.status, favorite: parsed.favorite, pinned: parsed.pinned }));
      return [];
    }
    if (entry.url === API + 'history/archive') {
      const rawIds = Array.isArray(parsed.postingIds) ? parsed.postingIds : parsed.postingId != null ? [parsed.postingId] : [];
      return rawIds.map((id) => ({ id: Number(id), status: 'dismissed', favorite: false, archived: true }));
    }
    const single = /^\/api\/career-hunter\/jobs\/(\d+)\/status$/.exec(entry.url || '');
    if (single) {
      for (const k of Object.keys(parsed)) if (!STATUS_KEYS.has(k)) return [];
      return [{ id: Number(single[1]), ...parsed }];
    }
    return [];
  }

  function buildOverlayFromEntries(entries) {
    const deletedIds = new Set(), archivedIds = new Set(), appliedIds = new Set(), savedIds = new Set(), unsavedIds = new Set(), patches = new Map();
    for (const entry of entries) {
      for (const raw of extractOverlayUpdates(entry)) {
        const id = Number(raw?.id ?? raw?.postingId);
        if (!Number.isSafeInteger(id) || id <= 0) continue;
        const cur = { ...(patches.get(id) || { id }) };
        if (raw.archived === true) { cur.archived = true; cur.status = 'dismissed'; cur.favorite = false; }
        if (typeof raw.status === 'string' && raw.status) {
          cur.status = raw.status;
          if (raw.status === 'dismissed' && raw.favorite === undefined) cur.favorite = false;
          if (raw.status === 'promoted' && raw.favorite === undefined) cur.favorite = true;
        }
        if (typeof raw.favorite === 'boolean') {
          cur.favorite = raw.favorite;
          if (raw.favorite === true && !raw.status && cur.status === 'dismissed') cur.status = 'new';
        }
        if (typeof raw.pinned === 'boolean') cur.pinned = raw.pinned;
        patches.set(id, cur);
      }
    }
    for (const [id, p] of patches) {
      if (p.archived === true) { archivedIds.add(id); deletedIds.add(id); }
      else if (p.status === 'dismissed') deletedIds.add(id);
      else if (APPLIED_SET.has(p.status)) appliedIds.add(id);
      if (!deletedIds.has(id) && !appliedIds.has(id)) {
        if (p.favorite === true || p.status === 'promoted') savedIds.add(id);
        else if (p.favorite === false) unsavedIds.add(id);
      }
    }
    const excludedIds = [...new Set([...deletedIds, ...appliedIds, ...savedIds])];
    return { excludedIds, deletedIds, archivedIds, appliedIds, savedIds, unsavedIds, patches };
  }

  function entryWeight(entry) {
    if (Array.isArray(entry?.updates) && entry.updates.length) return entry.updates.length;
    if (Array.isArray(entry?.postingIds) && entry.postingIds.length) return entry.postingIds.length;
    return 1;
  }

  function makeSharedLatch() {
    let finish;
    const promise = new Promise((res) => { finish = res; });
    return {
      finish,
      pipeTo: (other) => { if (other && typeof other.finish === 'function') void promise.then((outcome) => other.finish(outcome)); },
      attach: () => promise.then((outcome) => {
        if (outcome.error) throw outcome.error;
        const empty = [204, 205, 304].includes(outcome.status);
        return new Response(empty ? null : outcome.text, { status: outcome.status, headers: { 'content-type': outcome.type || 'application/json' } });
      }),
    };
  }

  function create(deps) {
    const tab = deps.tab || newId(), now = deps.now || (() => Date.now()), memory = new Map(), notices = [];
    let owner = null, asked = null, timer = null, pumping = null, closed = false, seq = 0, since = 0, settledBad = false, shown = '';

    const safe = (work, fallback) => { try { return work(); } catch (_) { return fallback; } };
    const key = (id) => PREFIX + owner + ':' + id;
    const doneKey = (id) => DONE_PREFIX + owner + ':' + id;
    const keys = () => safe(() => { const out = []; for (let i = 0; i < deps.storage.length; i += 1) out.push(deps.storage.key(i)); return out; }, []);
    const read = (name) => safe(() => JSON.parse(deps.storage.getItem(name) || 'null'), null);
    const write = (name, value) => safe(() => { deps.storage.setItem(name, JSON.stringify(value)); return true; }, false);
    const drop = (name) => safe(() => { deps.storage.removeItem(name); return true; }, false);

    function knowOwner() {
      if (owner !== null) return Promise.resolve(owner);
      if (!asked) asked = Promise.resolve().then(() => deps.identity()).catch(() => '').then((who) => { owner = String(who || ''); return owner; });
      return asked;
    }
    const anyStored = () => !!deps.storage && keys().some((name) => name && name.startsWith(PREFIX));
    function storedFor(who) {
      if (!who || !deps.storage) return [];
      return keys().filter((name) => name && name.startsWith(PREFIX + who + ':')).map(read).filter((entry) => entry && entry.id && entry.url);
    }
    function stored() { return storedFor(owner); }
    const unkept = () => [...memory.values()].filter((held) => !held.persisted).map((held) => held.entry);
    function waiting(who) {
      if (who && owner === null) owner = String(who);
      return stored().concat(unkept()).reduce((sum, entry) => sum + entryWeight(entry), 0);
    }
    function pendingOverlay(who) {
      let targetOwner = who ? String(who) : (owner || '');
      if (who && owner === null) owner = String(who);
      if (!targetOwner && deps.storage) {
        const owners = new Set();
        for (const k of keys()) {
          if (!k || !k.startsWith(PREFIX)) continue;
          const rest = k.slice(PREFIX.length), sep = rest.lastIndexOf(':');
          if (sep > 0) owners.add(rest.slice(0, sep));
        }
        if (owners.size === 1) targetOwner = [...owners][0];
      }
      const list = (targetOwner ? storedFor(targetOwner) : []).concat(unkept()).sort((a, b) => a.at - b.at || a.seq - b.seq);
      return buildOverlayFromEntries(list);
    }
    function later(ms) {
      if (closed || timer !== null) return;
      timer = deps.schedule(() => { timer = null; return pump(); }, ms);
    }

    function applyPersonalMerge(entry, personal) {
      if (personal.kind === 'status-batch') {
        const map = new Map((entry.updates || []).map((u) => [u.id, u]));
        for (const u of personal.updates) mergeStatusUpdate(map, u);
        entry.updates = [...map.values()].slice(0, MAX_COALESCE);
        entry.forcedBatch = Boolean(entry.forcedBatch || personal.forcedBatch || entry.updates.length > 1 || !entry.singleUrl);
        if (!entry.forcedBatch && entry.updates.length === 1 && entry.singleUrl) {
          entry.url = entry.singleUrl;
          entry.body = entry.singleBody;
        } else {
          entry.singleUrl = null;
          entry.singleBody = null;
          entry.url = API + 'jobs/status-batch';
          entry.body = JSON.stringify({ updates: entry.updates });
        }
      } else if (personal.kind === 'archive-batch') {
        entry.postingIds = [...new Set([...(entry.postingIds || []), ...personal.postingIds])].slice(0, MAX_COALESCE);
        entry.archiveOutcome = personal.outcome || '';
        entry.url = API + 'history/archive';
        entry.body = JSON.stringify({ postingIds: entry.postingIds, ...(entry.archiveOutcome ? { outcome: entry.archiveOutcome } : {}) });
      }
      entry.beat = now();
    }

    function findCoalesceTarget(personal) {
      for (const held of memory.values()) {
        if (held.sending || held.entry.coalesceKind !== personal.kind) continue;
        if (personal.kind === 'status-batch' && (held.entry.updates?.length || 0) < MAX_COALESCE) return held;
        if (personal.kind === 'archive-batch' && (held.entry.archiveOutcome || '') === personal.outcome && (held.entry.postingIds?.length || 0) < MAX_COALESCE) return held;
      }
      const t = now();
      for (const entry of stored()) {
        if (memory.has(entry.id) || entry.coalesceKind !== personal.kind) continue;
        if (entry.tab !== tab && t - (entry.beat || 0) <= STALE_MS) continue;
        if (personal.kind === 'archive-batch' && (entry.archiveOutcome || '') !== personal.outcome) continue;
        if (personal.kind === 'status-batch' && (entry.updates?.length || 0) >= MAX_COALESCE) continue;
        if (personal.kind === 'archive-batch' && (entry.postingIds?.length || 0) >= MAX_COALESCE) continue;
        Object.assign(entry, { tab, beat: t });
        const latch = makeSharedLatch();
        const held = { entry, latch, body: entry.body, signal: null, persisted: true, sending: false };
        memory.set(entry.id, held);
        return held;
      }
      return null;
    }

    function notifyQueued(init) {
      if (init && typeof init.careerWaiting === 'function') {
        try { init.careerWaiting(); } catch (_) { /* caller keeps running */ }
      }
      if (!since) since = now();
      view();
      later(RETRY_MS);
    }

    function queuedAckResponse() {
      return new Response('{"ok":true,"queued":true}', { status: 202, headers: { 'content-type': 'application/json' } });
    }

    function enqueue(request, init) {
      return knowOwner().then(() => {
        const personal = parsePersonalWrite(request, init);
        const fireAndForget = Boolean(init && init.careerFireAndForget);
        if (personal) {
          let held = findCoalesceTarget(personal);
          if (held) {
            if (held.entry.singleUrl && personal.singleUrl && held.entry.singleUrl !== personal.singleUrl) held.entry.forcedBatch = true;
            else if (held.entry.singleUrl && personal.singleUrl === held.entry.singleUrl) held.entry.forcedBatch = true;
            applyPersonalMerge(held.entry, personal);
            if (request.persist && owner) held.persisted = write(key(held.entry.id), held.entry);
            notifyQueued(init);
            return fireAndForget ? queuedAckResponse() : held.latch.attach();
          }
          const entry = {
            id: newId(), tab, seq: ++seq, at: now(), beat: now(), attempts: 1, ...request,
            coalesceKind: personal.kind, forcedBatch: Boolean(personal.forcedBatch),
            singleUrl: personal.singleUrl || null, singleBody: personal.singleBody || null,
            updates: personal.kind === 'status-batch' ? [] : undefined,
            postingIds: personal.kind === 'archive-batch' ? [] : undefined,
            archiveOutcome: personal.kind === 'archive-batch' ? (personal.outcome || '') : undefined,
          };
          applyPersonalMerge(entry, personal);
          const latch = makeSharedLatch();
          held = { entry, latch, body: entry.body, signal: null, persisted: false, sending: false };
          if (request.persist && owner) held.persisted = write(key(entry.id), entry);
          memory.set(entry.id, held);
          notifyQueued(init);
          return fireAndForget ? queuedAckResponse() : latch.attach();
        }
        return new Promise((resolve, reject) => {
          const entry = { id: newId(), tab, seq: ++seq, at: now(), beat: now(), attempts: 1, ...request };
          const held = { entry, resolve, reject, body: init && init.body, signal: init && init.signal, persisted: false, sending: false };
          if (request.persist && owner) held.persisted = write(key(entry.id), entry);
          memory.set(entry.id, held);
          if (held.signal) held.signal.addEventListener('abort', () => abandon(entry.id), { once: true });
          notifyQueued(init);
          if (fireAndForget) resolve(queuedAckResponse());
        });
      });
    }

    function abandon(id) {
      const held = memory.get(id);
      if (!held) return;
      memory.delete(id);
      drop(key(id));
      const error = typeof DOMException === 'function' ? new DOMException('The change was cancelled before Career took it.', 'AbortError') : Error('aborted');
      if (held.latch) held.latch.finish({ error });
      else if (held.reject) held.reject(error);
      view();
    }

    async function door(input, init) {
      const request = describe(input, init, deps.origin, deps.base);
      if (!request || (init && init.careerBatch)) return deps.fetch(input, strip(init));
      if (memory.size || (anyStored() && (await knowOwner()) !== null && stored().length)) return enqueue(request, init);
      const response = await deps.fetch(input, strip(init));
      if (await refusedBeforeRunning(response)) return enqueue(request, init);
      return response;
    }

    function line(t) {
      const out = [];
      for (const entry of stored()) {
        if (entry.tab !== tab && t - (entry.beat || 0) > STALE_MS) {
          if (t - entry.at > KEEP_MS) { drop(key(entry.id)); notices.push(WORDS.lost(clockTime(entry.at))); continue; }
          Object.assign(entry, { tab, beat: t, adoptedAt: t });
          write(key(entry.id), entry);
        } else if (entry.tab === tab) {
          entry.beat = t;
          write(key(entry.id), entry);
        }
        out.push(entry);
      }
      return out.concat(unkept()).sort((a, b) => a.at - b.at || a.seq - b.seq);
    }

    function deliverToHeld(held, status, type, text, error) {
      if (!held) return;
      if (held.latch) {
        held.latch.finish(error ? { error } : { status, type, text });
        return;
      }
      if (error) { held.reject(error); return; }
      const empty = [204, 205, 304].includes(status);
      held.resolve(new Response(empty ? null : text, { status, headers: { 'content-type': type || 'application/json' } }));
    }

    function collect() {
      for (const [id, held] of memory) {
        if (!held.persisted) continue;
        const done = read(doneKey(id));
        if (done) {
          memory.delete(id);
          drop(doneKey(id));
          if (done.error) { deliverToHeld(held, 0, '', '', Error(done.error)); continue; }
          deliverToHeld(held, done.status, done.type || 'application/json', done.text, null);
          if (done.status >= 400) settledBad = true;
        } else if (!read(key(id))) held.persisted = write(key(id), held.entry);
      }
      for (const name of keys()) {
        if (!name || !name.startsWith(DONE_PREFIX)) continue;
        const done = read(name);
        if (!done || now() - (done.at || 0) > DONE_MS) drop(name);
      }
    }

    function foldLaterCoalesced(entry, held) {
      for (const [otherId, other] of [...memory.entries()]) {
        if (otherId === entry.id || other.sending || other.entry.coalesceKind !== entry.coalesceKind) continue;
        if (entry.coalesceKind === 'archive-batch' && (other.entry.archiveOutcome || '') !== (entry.archiveOutcome || '')) continue;
        const currLen = entry.coalesceKind === 'status-batch' ? (entry.updates?.length || 0) : (entry.postingIds?.length || 0);
        const addLen = entry.coalesceKind === 'status-batch' ? (other.entry.updates?.length || 0) : (other.entry.postingIds?.length || 0);
        if (currLen + addLen > MAX_COALESCE) break;
        entry.forcedBatch = true;
        applyPersonalMerge(entry, entry.coalesceKind === 'status-batch'
          ? { kind: 'status-batch', forcedBatch: true, updates: other.entry.updates || [] }
          : { kind: 'archive-batch', forcedBatch: true, postingIds: other.entry.postingIds || [], outcome: entry.archiveOutcome || '' });
        if (held?.latch && other.latch) held.latch.pipeTo(other.latch);
        memory.delete(otherId);
        drop(key(otherId));
      }
    }

    function pump() {
      if (closed) return Promise.resolve();
      if (pumping) return pumping;
      let done = false;
      const run = (async () => {
        try {
          if (anyStored() || memory.size) await knowOwner();
          for (let sent = 0; sent < 20; sent += 1) {
            collect();
            const t = now(), head = line(t)[0];
            if (!head || head.tab !== tab || (head.adoptedAt && t - head.adoptedAt < RETRY_MS)) break;
            if (!(await send(head))) break;
          }
        } finally {
          done = true;
          pumping = null;
          view();
          if (waiting() || memory.size) later(RETRY_MS);
        }
      })();
      if (!done) pumping = run;
      return run;
    }

    async function send(entry) {
      const held = memory.get(entry.id);
      if (held) held.sending = true;
      const body = held && !held.persisted && !entry.coalesceKind ? held.body : entry.body == null ? undefined : entry.body;
      const init = { method: entry.method, headers: entry.headers, body, credentials: 'same-origin', cache: 'no-store' };
      if (held && held.signal) init.signal = held.signal;
      let response;
      try { response = await deps.fetch(entry.url, init); }
      catch (error) { if (held) held.sending = false; await settle(entry, held, null, error); return true; }
      if (await refusedBeforeRunning(response)) {
        if (held) held.sending = false;
        entry.attempts += 1;
        if (entry.coalesceKind) foldLaterCoalesced(entry, held);
        if (closed) entry.beat = 0;
        if (!held || held.persisted) write(key(entry.id), entry);
        return false;
      }
      if (held) held.sending = false;
      await settle(entry, held, response, null);
      return true;
    }

    async function settle(entry, held, response, error) {
      const needText = !held || Boolean(held.latch);
      const text = response && needText ? await response.clone().text().catch(() => '') : '';
      const type = response ? (response.headers && typeof response.headers.get === 'function' ? response.headers.get('content-type') : '') || 'application/json' : '';
      if (!held) {
        write(doneKey(entry.id), response ? { at: now(), status: response.status, type, text } : { at: now(), error: reason(null, '', error) });
        if (!response || !response.ok) notices.push(WORDS.refused(reason(response, text, error)));
      }
      drop(key(entry.id));
      memory.delete(entry.id);
      if (!response || !response.ok) settledBad = true;
      if (held) {
        if (held.latch) deliverToHeld(held, response ? response.status : 0, type, text, error);
        else if (error) held.reject(error);
        else held.resolve(response);
      }
    }

    function view() {
      const count = waiting(), t = now();
      let text = '', tone = 'waiting';
      if (count) {
        if (!since) since = t;
        text = t - since > LONG_MS ? WORDS.long : count === 1 ? WORDS.one : WORDS.many(count);
      } else if (since) {
        since = 0;
        text = settledBad ? '' : WORDS.saved;
        tone = 'saved';
        settledBad = false;
      }
      if (notices.length) { text = notices.splice(0).join(' '); tone = 'notice'; }
      const value = { count, text, tone };
      if (deps.onView && (text || shown)) deps.onView(value);
      shown = text;
      return value;
    }

    function handOver() {
      closed = true;
      if (timer !== null && typeof deps.cancel === 'function') { deps.cancel(timer); timer = null; }
      for (const held of memory.values()) {
        if (!held.persisted) continue;
        held.entry.beat = 0;
        write(key(held.entry.id), held.entry);
      }
      for (const entry of stored()) {
        if (entry.tab === tab && entry.beat !== 0) {
          entry.beat = 0;
          write(key(entry.id), entry);
        }
      }
    }
    const holdsUnsaved = () => unkept().length > 0;
    function resume() { closed = false; if (anyStored()) void knowOwner().then(() => { if (stored().length) later(0); }); }

    return { fetch: door, waiting, pendingOverlay, pump, handOver, holdsUnsaved, view, resume, tab: () => tab, owner: () => owner };
  }

  function buildPill(doc, onDismiss) {
    const el = doc.createElement('div');
    el.className = 'career-pending-writes';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.style.cssText = 'position:fixed;top:12px;right:16px;z-index:950;display:none;align-items:center;gap:6px;box-sizing:border-box;'
      + 'max-width:260px;padding:5px 10px;border-radius:999px;font:600 12.5px/1.2 system-ui,sans-serif;'
      + 'background:var(--ds-surface, Canvas);color:var(--ds-text, CanvasText);border:1px solid var(--ds-edge, GrayText);box-shadow:0 4px 14px rgba(0,0,0,.22);';
    const iconEl = doc.createElement('span');
    iconEl.setAttribute('aria-hidden', 'true');
    const labelEl = doc.createElement('span');
    labelEl.setAttribute('aria-hidden', 'true');
    labelEl.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    const srEl = doc.createElement('span');
    srEl.className = 'career-pending-sr';
    srEl.style.cssText = 'position:absolute;width:1px;height:1px;padding:0;margin:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0;';
    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.setAttribute('data-pending-dismiss', '');
    closeBtn.setAttribute('aria-label', 'Dismiss saving notice');
    closeBtn.title = 'Dismiss';
    closeBtn.textContent = '×';
    closeBtn.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;min-width:18px;padding:0;margin-left:2px;border:0;border-radius:999px;background:transparent;color:inherit;font:700 14px/1 inherit;opacity:.75;cursor:pointer;';
    closeBtn.addEventListener('click', onDismiss);
    el.append(iconEl, labelEl, srEl, closeBtn);
    doc.body.appendChild(el);
    return { el, iconEl, labelEl, srEl };
  }

  function line(doc) {
    let pill = null, hide = null, dismissedForCurrentWait = false;
    const setHidden = (h) => { if (pill) { pill.el.hidden = h; pill.el.style.display = h ? 'none' : 'inline-flex'; } };
    return (value) => {
      if (!doc.body) return;
      if (!value.count || value.tone !== 'waiting' || value.tone === 'bad' || value.tone === 'notice') dismissedForCurrentWait = false;
      if (!pill) {
        pill = buildPill(doc, (event) => {
          event.stopPropagation();
          if (pill && pill.el.dataset.tone === 'waiting') dismissedForCurrentWait = true;
          if (hide) { clearTimeout(hide); hide = null; }
          setHidden(true);
        });
      }
      const shouldHide = !value.text || (value.tone === 'waiting' && dismissedForCurrentWait);
      const pendingItems = value.tone === 'waiting' ? Math.max(value.count || 0, api.pendingOverlay().excludedIds.length) : (value.count || 0);
      const shortText = value.tone === 'waiting' ? (pendingItems > 1 ? `Saving (${pendingItems})` : 'Saving…') : value.tone === 'saved' ? 'Saved' : 'Not saved';
      const iconText = value.tone === 'waiting' ? '⟳' : value.tone === 'saved' ? '✓' : '⚠';
      if (pill.srEl.textContent === value.text && pill.labelEl.textContent === shortText && pill.el.dataset.tone === value.tone && pill.el.hidden === shouldHide) return;
      if (hide) { clearTimeout(hide); hide = null; }
      pill.iconEl.textContent = iconText;
      pill.labelEl.textContent = shortText;
      pill.srEl.textContent = value.text;
      pill.el.title = value.text || '';
      pill.el.dataset.tone = value.tone;
      setHidden(shouldHide);
      if (!shouldHide && value.tone !== 'waiting') hide = setTimeout(() => setHidden(true), value.tone === 'notice' || value.tone === 'bad' ? 12000 : 4000);
    };
  }

  function emptyOverlay() {
    return { excludedIds: [], deletedIds: new Set(), archivedIds: new Set(), appliedIds: new Set(), savedIds: new Set(), unsavedIds: new Set(), patches: new Map() };
  }

  function install(win) {
    if (!win || !win.document || typeof win.fetch !== 'function') return null;
    if (win.CareerPendingWrites && win.CareerPendingWrites.door) return win.CareerPendingWrites.door;
    const raw = win.fetch.bind(win);
    let storage = null;
    try { storage = win.localStorage; } catch (_) { storage = null; }
    const door = create({
      fetch: raw, storage, origin: win.location.origin, base: win.location.href, schedule: (fn, ms) => win.setTimeout(fn, ms), now: () => Date.now(), onView: line(win.document),
      identity: async () => {
        const response = await raw('/api/auth/user', { cache: 'no-store' });
        const who = await response.json();
        return response.ok && who && who.authenticated && who.tenant && who.principal_id ? who.tenant + ':' + who.principal_id : '';
      },
    });
    win.fetch = (input, init) => door.fetch(input, init);
    win.addEventListener('storage', (event) => { if (event.key && (event.key.startsWith(PREFIX) || event.key.startsWith(DONE_PREFIX))) void door.pump(); });
    win.addEventListener('pagehide', () => door.handOver());
    win.addEventListener('pageshow', (event) => { if (event && event.persisted) door.resume(); });
    win.addEventListener('beforeunload', (event) => { if (door.holdsUnsaved()) { event.preventDefault(); event.returnValue = ''; } });
    win.CareerPendingWrites.door = door;
    door.resume();
    return door;
  }

  const api = {
    create, install, refusedBeforeRunning, describe, parsePersonalWrite, WORDS, RETRY_MS, STALE_MS, KEEP_MS, PREFIX,
    waiting: (owner) => (api.door ? api.door.waiting(owner) : 0),
    pendingOverlay: (owner) => (api.door ? api.door.pendingOverlay(owner) : emptyOverlay()),
  };
  root.CareerPendingWrites = api;
  if (root.document && root.fetch) install(root);
})(typeof window === 'undefined' ? globalThis : window);
