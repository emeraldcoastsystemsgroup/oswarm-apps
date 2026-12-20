((root) => {
  'use strict';

  const API = '/api/career-hunter';
  const POLL_MS = 4000;
  const DISMISS_KEY = 'career-board.dismissedFailedRuns.v1';
  const ACTIVE_STATES = new Set(['running', 'cancelling', 'finishing']);
  const VERB_LABELS = Object.freeze({
    score: 'Scoring jobs',
    draft: 'Drafting application documents',
    pull: 'Refreshing job openings',
    refresh: 'Refreshing job openings',
    ingest: 'Reading job openings',
    generate: 'Generating application documents',
  });

  function verbLabel(verb) {
    const key = String(verb || '').trim().toLowerCase();
    return VERB_LABELS[key] || (key ? `Running ${key}` : 'Engine run');
  }

  function readDismissed() {
    try {
      const raw = root.sessionStorage?.getItem(DISMISS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []);
    } catch { return new Set(); }
  }

  function rememberDismissed(runId) {
    if (!runId) return;
    try {
      const next = [...readDismissed(), String(runId)].slice(-25);
      root.sessionStorage?.setItem(DISMISS_KEY, JSON.stringify(next));
    } catch { /* session storage may be unavailable in restricted frames */ }
  }

  function selectVisibleRun(payload, dismissed = new Set()) {
    const list = Array.isArray(payload?.runs) ? payload.runs : [];
    if (!list.length) return null;
    const active = list.find((run) => run && typeof run.runId === 'string' && ACTIVE_STATES.has(run.state));
    if (active) return { run: active, source: payload?.source === 'native' ? 'native' : 'standard' };
    const newest = list[0];
    if (newest && typeof newest.runId === 'string' && newest.state === 'failed' && !dismissed.has(newest.runId)) {
      return { run: newest, source: payload?.source === 'native' ? 'native' : 'standard' };
    }
    return null;
  }

  function cancelPathFor(runId, source) {
    const id = encodeURIComponent(String(runId || ''));
    return source === 'native' ? `${API}/_runtime/runs/${id}/cancel` : `${API}/run/${id}/cancel`;
  }

  function describeRun(run) {
    const label = verbLabel(run.verb);
    if (run.state === 'running') {
      const limitNote = Number.isSafeInteger(run.limit) ? ` (up to ${run.limit} job${run.limit === 1 ? '' : 's'})` : '';
      return {
        title: `${label} is running`,
        detail: `Your background pass is active${limitNote}. You can cancel it safely if you want to stop early.`,
        canCancel: run.canCancel !== false,
      };
    }
    if (run.state === 'cancelling') {
      return { title: `Stopping ${label.toLowerCase()}`, detail: 'Cancellation requested. Waiting for the engine run to stop…', canCancel: false };
    }
    if (run.state === 'finishing') {
      return { title: `Finishing ${label.toLowerCase()}`, detail: 'Saving the completed result. Waiting for confirmation…', canCancel: false };
    }
    if (run.reason === 'career-worker-unavailable') {
      return {
        title: 'Career worker unavailable',
        detail: `${label} could not reach the Career worker (career-worker-unavailable). Check Settings or try again once the worker is back online.`,
        canCancel: false,
      };
    }
    const why = run.reason ? ` (${String(run.reason)})` : '';
    return { title: `${label} did not finish`, detail: `The last engine run ended in a failed state${why}. You can check Settings or try again.`, canCancel: false };
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function buildRunActions(run, source, copy, handlers) {
    const actions = el('div', 'ab-actions er-actions');
    if (copy.canCancel) {
      const cancelBtn = el('button', 'ck-btn er-cancel', handlers.cancelling ? 'Stopping…' : 'Cancel run');
      cancelBtn.type = 'button';
      cancelBtn.dataset.cancelEngineRun = run.runId;
      cancelBtn.disabled = handlers.cancelling === true;
      if (handlers.cancelling) cancelBtn.setAttribute('aria-busy', 'true');
      cancelBtn.addEventListener('click', () => handlers.onCancel(run, source));
      actions.append(cancelBtn);
    }
    if (run.state === 'failed') {
      const settingsLink = el('a', 'ck-btn er-link', 'Open Settings');
      settingsLink.href = `${API}/settings`;
      settingsLink.dataset.careerTool = 'career-settings';
      const recheckBtn = el('button', 'ck-btn', 'Check again');
      recheckBtn.type = 'button';
      recheckBtn.dataset.recheckEngineRun = '';
      recheckBtn.addEventListener('click', () => handlers.onRecheck());
      const dismissBtn = el('button', 'ck-tertiary', 'Dismiss');
      dismissBtn.type = 'button';
      dismissBtn.dataset.dismissEngineRun = run.runId;
      dismissBtn.addEventListener('click', () => handlers.onDismiss(run.runId));
      actions.append(settingsLink, recheckBtn, dismissBtn);
    }
    return actions;
  }

  function renderPanel(host, view, handlers) {
    if (!view) {
      host.hidden = true;
      host.removeAttribute('data-run-state');
      host.removeAttribute('data-run-reason');
      host.replaceChildren();
      return;
    }
    const { run, source } = view;
    const copy = describeRun(run);
    host.hidden = false;
    host.dataset.runState = String(run.state || '');
    if (run.reason) host.dataset.runReason = String(run.reason);
    else host.removeAttribute('data-run-reason');
    const title = el('h2', 'er-title', copy.title);
    title.id = 'engineRunTitle';
    const detail = el('p', 'ab-line er-detail', copy.detail);
    detail.id = 'engineRunDetail';
    const actions = buildRunActions(run, source, copy, handlers);
    host.replaceChildren(...(actions.childElementCount > 0 ? [title, detail, actions] : [title, detail]));
  }

  async function requestCancel(runId, source) {
    const response = await fetch(cancelPathFor(runId, source), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      credentials: 'same-origin',
    });
    const data = await response.json().catch(() => ({}));
    return { ok: response.ok, status: response.status, data };
  }

  function cancelOutcomeMessage(res) {
    if (res.ok && res.data?.cancelled === true) return 'Engine run cancelled.';
    if (res.ok && (res.data?.state === 'cancelling' || res.data?.cancellationRequested === true)) {
      return 'Stop requested. Waiting for the engine run to stop…';
    }
    if (res.status === 409) {
      return res.data?.state === 'finishing'
        ? 'This run is already finishing. Check the updated list shortly.'
        : 'This run already finished.';
    }
    if (res.status === 404) return 'This run is no longer active.';
    return 'Could not confirm cancellation. The run may still be running.';
  }

  function mount(host, options = {}) {
    if (!host) return { refresh: async () => null, stop: () => {} };
    const say = typeof options.say === 'function' ? options.say : () => {};
    let timer = null, stopped = false, cancelling = false, current = null;
    const schedule = () => {
      clearTimeout(timer);
      if (!stopped && current && ACTIVE_STATES.has(current.run.state)) timer = setTimeout(() => { void refresh(); }, POLL_MS);
    };
    const onCancel = async (run, source) => {
      if (cancelling) return;
      cancelling = true;
      draw();
      try { say(cancelOutcomeMessage(await requestCancel(run.runId, source))); }
      catch { say('Could not confirm cancellation. The run may still be running.'); }
      finally { cancelling = false; await refresh(); }
    };
    const draw = () => renderPanel(host, current, {
      cancelling, onCancel, onRecheck: () => { void refresh(); },
      onDismiss: (runId) => { rememberDismissed(runId); current = null; draw(); },
    });
    async function refresh() {
      if (stopped) return null;
      clearTimeout(timer);
      try {
        const res = await fetch(`${API}/runs`, { cache: 'no-store', credentials: 'same-origin' });
        const data = res.ok ? await res.json().catch(() => null) : null;
        current = data ? selectVisibleRun(data, readDismissed()) : null;
      } catch { current = null; }
      draw();
      schedule();
      return current;
    }
    const stop = () => { stopped = true; clearTimeout(timer); };
    root.addEventListener?.('pagehide', stop);
    void refresh();
    return { refresh, stop };
  }

  const exported = { API, ACTIVE_STATES, cancelOutcomeMessage, cancelPathFor, describeRun, mount, selectVisibleRun, verbLabel };
  if (typeof module === 'object' && module.exports) module.exports = exported;
  if (root) root.CareerBoardRuns = exported;
})(typeof window !== 'undefined' ? window : globalThis);
