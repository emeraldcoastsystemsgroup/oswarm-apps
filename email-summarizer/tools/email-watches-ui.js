(function () {
  'use strict';

  var API = '/api/email-watches';
  var openBtn = document.getElementById('watchesBtn');
  var dialog = document.getElementById('watchesSheet');
  if (!openBtn || !dialog) return;

  var closeBtn = document.getElementById('watchesClose');
  var statusEl = document.getElementById('watchesStatus');
  var checkBtn = document.getElementById('watchesCheckNow');
  var presetsEl = document.getElementById('watchesPresets');
  var listEl = document.getElementById('watchesList');
  var hitsEl = document.getElementById('watchesHits');
  var formEl = document.getElementById('watchCreateForm');
  var labelIn = document.getElementById('watchLabel');
  var queryIn = document.getElementById('watchQuery');
  var acctIn = document.getElementById('watchAccount');

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function say(text) {
    if (statusEl) statusEl.textContent = String(text || '');
  }

  function fmtTime(iso) {
    var ms = Date.parse(iso || '');
    if (!Number.isFinite(ms)) return 'Never checked';
    return new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  async function reqJson(url, init) {
    var r = await fetch(url, Object.assign({
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    }, init || {}));
    var body = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(body.message || body.error || ('Request failed (' + r.status + ')'));
    return body;
  }

  function openSheet() {
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    void refresh();
  }

  function closeSheet() {
    if (typeof dialog.close === 'function' && dialog.open) dialog.close();
    else dialog.removeAttribute('open');
  }

  function renderPresets(presets, watches) {
    if (!presetsEl) return;
    presetsEl.replaceChildren();
    var existing = new Set((watches || []).map(function (w) { return w.watchId; }));
    (presets || []).forEach(function (preset) {
      if (existing.has(preset.id)) return;
      var btn = el('button', 'btn secondary watch-action', '+ Enable ' + preset.label);
      btn.type = 'button';
      btn.id = 'watchesPreset_' + preset.id;
      btn.addEventListener('click', function () { void savePreset(preset, btn); });
      presetsEl.appendChild(btn);
    });
  }

  function buildWatchCard(w) {
    var card = el('div', 'watch-card');
    var head = el('div', 'watch-head');
    head.appendChild(el('strong', 'watch-title', w.label || w.watchId));
    head.appendChild(el('span', 'watch-badge ' + (w.enabled ? 'on' : 'off'), w.enabled ? 'Active' : 'Paused'));
    card.appendChild(head);
    card.appendChild(el('div', 'watch-query', w.query));
    var metaText = (w.accountHint ? w.accountHint + ' · ' : '')
      + 'Checked: ' + fmtTime(w.lastCheckedAt) + ' · ' + Number(w.hitCount || 0) + ' alert(s)';
    card.appendChild(el('div', 'watch-meta', metaText));
    var acts = el('div', 'watch-acts');
    var toggle = el('button', 'btn secondary watch-action', w.enabled ? 'Pause' : 'Resume');
    toggle.type = 'button';
    toggle.dataset.watchToggle = w.watchId;
    toggle.addEventListener('click', function () { void toggleWatch(w, toggle); });
    var del = el('button', 'btn secondary watch-action', 'Delete');
    del.type = 'button';
    del.dataset.watchDelete = w.watchId;
    del.addEventListener('click', function () { void removeWatch(w, del); });
    acts.append(toggle, del);
    card.appendChild(acts);
    return card;
  }

  function renderWatches(watches) {
    if (!listEl) return;
    if (!watches || !watches.length) {
      listEl.replaceChildren(el('p', 'watch-empty', 'No mailbox watches yet. Enable TotalConnect or add a custom search rule below.'));
      return;
    }
    listEl.replaceChildren.apply(listEl, watches.map(buildWatchCard));
  }

  function buildHitRow(h) {
    var row = el('div', 'hit-row');
    var top = el('div', 'hit-top');
    top.appendChild(el('span', 'watch-badge cat-' + (h.category || 'activity'), h.category || 'activity'));
    top.appendChild(el('span', 'hit-when', fmtTime(h.receivedAt)));
    row.appendChild(top);
    row.appendChild(el('div', 'hit-subj', h.subject || '(no subject)'));
    row.appendChild(el('div', 'hit-meta', (h.sender || 'Unknown sender') + ' · ' + (h.watchId || '')));
    if (h.snippet) row.appendChild(el('div', 'hit-snip', h.snippet));
    return row;
  }

  function renderHits(hits) {
    if (!hitsEl) return;
    if (!hits || !hits.length) {
      hitsEl.replaceChildren(el('p', 'watch-empty', 'No matched security or priority alerts recorded yet.'));
      return;
    }
    hitsEl.replaceChildren.apply(hitsEl, hits.map(buildHitRow));
  }

  async function refresh(keepStatus) {
    try {
      var data = await reqJson(API);
      renderPresets(data.presets || [], data.watches || []);
      renderWatches(data.watches || []);
      renderHits(data.recentHits || []);
      if (!keepStatus) say('');
    } catch (err) {
      say('Could not load mailbox watches: ' + err.message);
    }
  }

  async function savePreset(preset, btn) {
    btn.disabled = true;
    say('Enabling ' + preset.label + '…');
    try {
      await reqJson(API, { method: 'POST', body: JSON.stringify({ preset: preset.id, enabled: true }) });
      say('Enabled ' + preset.label + '.');
      await refresh(true);
    } catch (err) {
      say('Could not enable preset: ' + err.message);
      btn.disabled = false;
    }
  }

  async function toggleWatch(w, btn) {
    btn.disabled = true;
    var nextEnabled = !w.enabled;
    try {
      await reqJson(API, {
        method: 'POST',
        body: JSON.stringify({ watchId: w.watchId, label: w.label, query: w.query, accountHint: w.accountHint || '', enabled: nextEnabled }),
      });
      say((nextEnabled ? 'Resumed ' : 'Paused ') + (w.label || w.watchId) + '.');
      await refresh(true);
    } catch (err) {
      say('Could not update watch: ' + err.message);
      btn.disabled = false;
    }
  }

  async function removeWatch(w, btn) {
    if (btn.dataset.armed !== '1') {
      btn.dataset.armed = '1';
      btn.textContent = 'Confirm delete';
      return;
    }
    btn.disabled = true;
    try {
      await reqJson(API + '/' + encodeURIComponent(w.watchId), { method: 'DELETE' });
      say('Deleted watch "' + (w.label || w.watchId) + '".');
      await refresh(true);
    } catch (err) {
      say('Could not delete watch: ' + err.message);
      btn.disabled = false;
      btn.dataset.armed = '0';
      btn.textContent = 'Delete';
    }
  }

  async function runCheck() {
    if (!checkBtn) return;
    checkBtn.disabled = true;
    say('Checking active watches…');
    try {
      var res = await reqJson(API + '/check', { method: 'POST', body: '{}' });
      say('Checked ' + Number(res.checked || 0) + ' watch(es): ' + Number(res.newHits || 0) + ' new alert(s).');
      await refresh(true);
    } catch (err) {
      say('Watch check failed: ' + err.message);
    } finally {
      checkBtn.disabled = false;
    }
  }

  function slugId(text) {
    var s = String(text || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
    return /^[a-z0-9][a-z0-9_-]{1,63}$/.test(s) ? s : ('watch-' + Date.now().toString(36));
  }

  async function submitCreate(ev) {
    ev.preventDefault();
    var label = (labelIn && labelIn.value || '').trim();
    var query = (queryIn && queryIn.value || '').trim();
    var accountHint = (acctIn && acctIn.value || '').trim();
    if (!query) { say('Enter a Gmail search query for the watch.'); return; }
    var displayLabel = label || query.slice(0, 60);
    var watchId = slugId(displayLabel);
    try {
      var res = await reqJson(API, {
        method: 'POST',
        body: JSON.stringify({ watchId: watchId, label: displayLabel, query: query, accountHint: accountHint, enabled: true }),
      });
      if (labelIn) labelIn.value = '';
      if (queryIn) queryIn.value = '';
      if (acctIn) acctIn.value = '';
      say('Saved watch "' + ((res.watch && res.watch.label) || label || query) + '".');
      await refresh(true);
    } catch (err) {
      say('Could not save watch: ' + err.message);
    }
  }

  openBtn.addEventListener('click', openSheet);
  if (closeBtn) closeBtn.addEventListener('click', closeSheet);
  dialog.addEventListener('click', function (ev) { if (ev.target === dialog) closeSheet(); });
  if (checkBtn) checkBtn.addEventListener('click', function () { void runCheck(); });
  if (formEl) formEl.addEventListener('submit', function (ev) { void submitCreate(ev); });
})();
