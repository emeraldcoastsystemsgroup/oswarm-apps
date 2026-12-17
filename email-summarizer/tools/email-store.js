(function () {
  'use strict';
  var form = document.getElementById('storeSearch'), input = document.getElementById('storeQuery');
  var line = document.getElementById('storeLine'), items = document.getElementById('items'), countEl = document.getElementById('count');
  if (!form || !line || !items) return;
  var SCHEDULE = { app: 'email-summarizer', name: 'mail-copy' };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function day(iso) { return iso ? new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : ''; }
  function ago(iso) {
    var mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
    return mins < 1 ? 'just now' : mins < 60 ? mins + ' min ago' : mins < 1440 ? Math.round(mins / 60) + ' h ago' : day(iso);
  }
  async function json(url, init) {
    var r = await fetch(url, Object.assign({ credentials: 'same-origin', headers: { Accept: 'application/json', 'Content-Type': 'application/json' } }, init || {}));
    var body = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(body.message || body.error || ('HTTP ' + r.status));
    return body;
  }
  async function scheduleRow() {
    var list = await json('/api/v1/agent/schedules').catch(function () { return {}; });
    return (list.schedules || list.jobs || []).find(function (s) { return s.app === SCHEDULE.app && s.name === SCHEDULE.name; }) || null;
  }

  var lastStore = null;

  function describe(status, job) {
    lastStore = { status: status, job: job };
    if (window.__mailboxConnected !== true) {
      line.innerHTML = '';
      line.hidden = true;
      return;
    }
    var s = status.store, active = job && job.status === 'active', suspended = job && job.status === 'suspended';
    var stopped = Boolean(s && s.stored && (suspended || (active && status.fresh === false)));
    var stay = !active && s && s.stored;
    var copy = s && s.stored
      ? 'Searchable copy: ' + s.stored.toLocaleString() + ' messages back to ' + day(s.oldestAt) + (s.complete ? '' : ' (still filling)')
        + (stopped ? ' · stopped updating ' + ago(s.lastRunAt) : ' · updated ' + ago(s.lastRunAt))
      : 'Search reads Gmail directly (the last 30 days).';
    var why = s && s.lastError ? ' · last update failed: ' + esc(s.lastError) : '';
    var keep = active && !stopped ? ' · updates every 10 minutes' : '';
    var buttons = (stay ? '<button type="button" class="refresh" data-store="keep">Keep it up to date</button>' : '')
      + (s && s.stored ? '<button type="button" class="refresh" data-store="now">Update now</button>' : '');
    line.innerHTML = '<span>' + esc(copy) + why + esc(keep) + '</span>' + buttons;
    line.hidden = false;
  }

  window.__applyMailStore = function () {
    if (window.__mailboxConnected !== true) {
      line.innerHTML = '';
      line.hidden = true;
      return;
    }
    if (lastStore) describe(lastStore.status, lastStore.job);
  };

  async function refresh() {
    try {
      var both = await Promise.all([json('/api/email/sync/status'), scheduleRow()]);
      describe(both[0], both[1]);
      if (!tried && startsItself(both[0], both[1])) await start(both[1]);
    } catch (err) {
      line.hidden = true;
    }
  }

  var tried = false;
  /** Off because nobody ever turned it on, or because an update stopped it; never when the person stopped it. */
  function startsItself(status, job) {
    if (!job || job.status === 'active') return false;
    if (job.status === 'suspended') return job.reason !== 'owner_paused';
    return !(status.store && status.store.stored);
  }
  /** Turn the job on and store the first mail, once per page, only for a connected Gmail. */
  async function start(job) {
    tried = true;
    try {
      var box = await json('/api/email/messages?surface=1&max=1');
      if (box.connected === false) { window.__mailboxConnected = false; line.innerHTML = ''; line.hidden = true; return; }
      window.__mailboxConnected = true;
      if (box.provider !== 'google') { if (lastStore) describe(lastStore.status, lastStore.job); return; }
      if (!line.querySelector('span')) line.innerHTML = '<span></span>';
      line.hidden = false;
      line.querySelector('span').textContent = SAYING.keep;
      await json('/api/v1/agent/schedules/' + encodeURIComponent(job.id) + '/activate', { method: 'POST', body: JSON.stringify({ class: 'person' }) });
      await json('/api/email/sync', { method: 'POST', body: '{}' });
    } catch (err) {
      if (!line.querySelector('span')) line.innerHTML = '<span></span>';
      line.hidden = false;
      line.querySelector('span').textContent = 'Could not turn on your mail copy: ' + err.message;
      var again = document.createElement('button');
      again.type = 'button'; again.className = 'refresh'; again.setAttribute('data-store', 'keep'); again.textContent = 'Try again';
      line.appendChild(again);
      return;
    }
    await refresh();
    if (window.load) window.load();
  }

  var SAYING = { keep: 'Turning on your mail copy and storing the newest mail…', now: 'Storing new mail…' };
  async function act(kind, button) {
    button.disabled = true;
    if (!line.querySelector('span')) line.innerHTML = '<span></span>';
    line.querySelector('span').textContent = SAYING[kind] || SAYING.now;
    try {
      if (kind === 'keep') {
        var job = await scheduleRow();
        if (!job) throw new Error('The mail-copy job is not available on this installation.');
        if (job.status !== 'active') await json('/api/v1/agent/schedules/' + encodeURIComponent(job.id) + '/activate', { method: 'POST', body: JSON.stringify({ class: 'person' }) });
      }
      await json('/api/email/sync', { method: 'POST', body: '{}' });
    } catch (err) {
      line.querySelector('span').textContent = 'Could not update the copy: ' + err.message;
      button.disabled = false;
      return;
    }
    await refresh();
  }

  function render(found, words) {
    var more = document.getElementById('more');
    if (more) more.innerHTML = '';
    if (found.connected === false) {
      if (typeof window.showNoMailbox === 'function') { window.showNoMailbox(found); return; }
      countEl.textContent = ''; items.innerHTML = '<div class="notice">Connect a mailbox to search your mail.</div>'; return;
    }
    var messages = found.messages || [];
    var where = found.source === 'stored' ? ' in your copy' : ' in Gmail';
    countEl.textContent = messages.length + (found.matchedAll === false ? ' close matches' : ' found') + where;
    if (!messages.length) { items.innerHTML = '<div class="empty">Nothing matched “' + esc(words) + '”' + esc(where) + '.</div>'; return; }
    items.innerHTML = '';
    messages.forEach(function (m) {
      var el = document.createElement('div');
      el.className = 'item' + (m.unread ? ' unread' : '');
      el.innerHTML = '<div class="row1"><span class="from">' + esc(window.shortFrom ? window.shortFrom(m.from) : m.from) + '</span><span class="when">' + esc(window.when ? window.when(m.date) : '') + '</span></div>'
        + '<div class="subj">' + esc(m.subject) + '</div><div class="snip">' + esc(m.snippet) + '</div>';
      el.onclick = function () { window.open(m, el); };
      items.appendChild(el);
    });
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    var words = input.value.trim();
    if (!words) { if (window.load) window.load(); return; }
    items.innerHTML = '<div class="empty">Searching…</div>';
    try {
      render(await json('/api/email/messages?surface=1&max=50&days=180&q=' + encodeURIComponent(words)), words);
    } catch (err) {
      items.innerHTML = '<div class="notice">Could not search (' + esc(err.message) + ').</div>';
    }
  });
  line.addEventListener('click', function (event) {
    var button = event.target.closest('[data-store]');
    if (button) act(button.getAttribute('data-store'), button);
  });
  var reload = document.getElementById('refresh');
  if (reload && reload.addEventListener) reload.addEventListener('click', refresh);
  refresh();
})();
