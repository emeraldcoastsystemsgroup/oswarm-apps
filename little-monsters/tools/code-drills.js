/**
 * Little Monsters Code drills: the practice type for a study class's coding tasks.
 *
 * -----------------------------------------------------------------------------
 */
(function () {
  'use strict';

  /** The worker program. It locks the global scope before it reads any message, then runs one drill per message. */
  var HARNESS = [
    "'use strict';",
    '(function () {',
    '  var post = self.postMessage.bind(self);',
    '  var AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;',
    '  var blockedError = function (what) { return function () { throw new Error(what + " is not available in drills: they run with no network"); }; };',
    '  var NETWORK = ["fetch", "XMLHttpRequest", "importScripts", "WebSocket", "WebSocketStream", "EventSource", "WebTransport",',
    '    "Worker", "SharedWorker", "BroadcastChannel", "indexedDB", "caches", "Request", "Response", "Headers", "Cache", "CacheStorage",',
    '    "FileReaderSync", "RTCPeerConnection", "postMessage", "close"];',
    '  function seal(owner, name, value, ownOnly) {',
    '    for (var o = owner; o; o = ownOnly ? null : Object.getPrototypeOf(o)) {',
    '      if (!Object.prototype.hasOwnProperty.call(o, name)) continue;',
    '      try { Object.defineProperty(o, name, { value: value, writable: false, configurable: false }); }',
    '      catch (e) { try { delete o[name]; } catch (e2) { /* left as the platform made it */ } }',
    '    }',
    '  }',
    '  NETWORK.forEach(function (name) { seal(self, name, blockedError(name)); });',
    '  if (self.navigator && "sendBeacon" in self.navigator) seal(self.navigator, "sendBeacon", blockedError("sendBeacon"));',
    '  var noCode = blockedError("Building code from text");',
    '  [function () {}, async function () {}, function* () {}, async function* () {}].forEach(function (f) {',
    '    var proto = Object.getPrototypeOf(f), original = proto.constructor;',
    '    var blocked = blockedError("Building code from text");',
    // Checks may read a function's kind (fn.constructor.name === "AsyncFunction"); the stand-in keeps the name.
    '    Object.defineProperty(blocked, "name", { value: original.name });',
    '    seal(proto, "constructor", blocked, true);',
    '  });',
    '  var blockedFunction = blockedError("Building code from text"); Object.defineProperty(blockedFunction, "name", { value: "Function" });',
    '  seal(self, "eval", noCode); seal(self, "Function", blockedFunction);',
    '  ["setTimeout", "setInterval"].forEach(function (name) {',
    '    var original = self[name];',
    '    seal(self, name, function (fn) { if (typeof fn !== "function") throw new Error("Timers take a function in drills"); return original.apply(self, arguments); });',
    '  });',
    '  function same(a, b) {',
    '    if (Object.is(a, b)) return true;',
    '    if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;',
    '    if (Array.isArray(a) !== Array.isArray(b)) return false;',
    '    var ka = Object.keys(a), kb = Object.keys(b);',
    '    if (ka.length !== kb.length) return false;',
    '    return ka.every(function (k) { return same(a[k], b[k]); });',
    '  }',
    '  function show(v) { try { return typeof v === "string" ? JSON.stringify(v) : JSON.stringify(v) || String(v); } catch (e) { return String(v); } }',
    '  function fail(msg, fallback) { var e = new Error(msg || fallback); e.name = "AssertionError"; throw e; }',
    '  function assert(v, msg) { if (!v) fail(msg, "Expected a true value, got " + show(v)); }',
    '  assert.ok = assert;',
    '  assert.equal = function (a, b, msg) { if (a != b) fail(msg, "Expected " + show(b) + ", got " + show(a)); };',
    '  assert.strictEqual = function (a, b, msg) { if (!Object.is(a, b)) fail(msg, "Expected " + show(b) + ", got " + show(a)); };',
    '  assert.notEqual = function (a, b, msg) { if (a == b) fail(msg, "Expected a value other than " + show(b)); };',
    '  assert.notStrictEqual = function (a, b, msg) { if (Object.is(a, b)) fail(msg, "Expected a value other than " + show(b)); };',
    '  assert.deepEqual = assert.deepStrictEqual = function (a, b, msg) { if (!same(a, b)) fail(msg, "Expected " + show(b) + ", got " + show(a)); };',
    '  assert.throws = function (fn, msg) { try { fn(); } catch (e) { return; } fail(typeof msg === "string" ? msg : "", "Expected the call to throw"); };',
    '  assert.rejects = async function (p, msg) { try { await (typeof p === "function" ? p() : p); } catch (e) { return; } fail(typeof msg === "string" ? msg : "", "Expected a rejection"); };',
    '  var running = false;',
    '  self.onmessage = async function (event) {',
    '    var job = event.data || {};',
    '    if (running || typeof job.token !== "string") return;',
    '    running = true;',
    '    var output = [], token = job.token;',
    '    var logger = { log: function () { if (output.length < 200) output.push(Array.prototype.map.call(arguments, function (a) { return typeof a === "string" ? a : show(a); }).join(" ")); } };',
    '    logger.info = logger.warn = logger.error = logger.debug = logger.log;',
    '    try {',
    '      var source = String(job.code) + "\\n;\\n" + String(job.tests);',
    '      if (/\\bimport\\s*[(.]|^\\s*import\\s|^\\s*export\\s/m.test(source)) throw new Error("import and export are not available in drills");',
    '      var run = new AsyncFunction("assert", "console", source);',
    '      await run(assert, logger);',
    '      post({ token: token, ok: true, output: output });',
    '    } catch (e) {',
    '      post({ token: token, ok: false, output: output, error: (e && e.name ? e.name + ": " : "") + (e && e.message ? e.message : String(e)) });',
    '    }',
    '  };',
    '})();',
  ].join('\n');

  var LIMIT_MS = 2000;

  /**
   * Run code and its assertions in a fresh sandboxed worker.
   * @param {string} code The learner's code.
   * @param {string} tests The drill's assertions.
   * @returns {Promise<{ok:boolean,error?:string,output:string[],timedOut?:boolean}>}
   */
  function runInSandbox(code, tests) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(new Blob([HARNESS], { type: 'text/javascript' }));
      var worker = new Worker(url);
      URL.revokeObjectURL(url);
      var token = (self.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Math.random()).slice(2);
      var finished = false;
      function done(result) { if (finished) return; finished = true; clearTimeout(timer); worker.terminate(); resolve(result); }
      var timer = setTimeout(function () { done({ ok: false, timedOut: true, output: [], error: 'Stopped after 2 seconds. Is there a loop that never ends?' }); }, LIMIT_MS);
      worker.onmessage = function (event) {
        var data = event.data || {};
        if (data.token !== token) return;
        done({ ok: data.ok === true, error: data.error ? String(data.error) : '', output: Array.isArray(data.output) ? data.output.map(String) : [] });
      };
      worker.onerror = function (event) { event.preventDefault(); done({ ok: false, output: [], error: event.message || 'The code could not run' }); };
      worker.postMessage({ token: token, code: String(code || ''), tests: String(tests || '') });
    });
  }

  /**
   * A line diff (longest common subsequence) of two texts.
   * @returns {Array<{type:'same'|'mine'|'model', text:string}>}
   */
  function lineDiff(mine, model) {
    var a = String(mine || '').replace(/\s+$/, '').split('\n'), b = String(model || '').replace(/\s+$/, '').split('\n');
    if (a.length > 600 || b.length > 600) return a.map(function (t) { return { type: 'mine', text: t }; }).concat(b.map(function (t) { return { type: 'model', text: t }; }));
    var n = a.length, m = b.length, i, j, L = [];
    var norm = function (s) { return s.replace(/\s+$/, ''); };
    for (i = 0; i <= n; i++) { L.push(new Array(m + 1).fill(0)); }
    for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--) L[i][j] = norm(a[i]) === norm(b[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    var out = []; i = 0; j = 0;
    while (i < n && j < m) {
      if (norm(a[i]) === norm(b[j])) { out.push({ type: 'same', text: b[j] }); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) out.push({ type: 'mine', text: a[i++] });
      else out.push({ type: 'model', text: b[j++] });
    }
    while (i < n) out.push({ type: 'mine', text: a[i++] });
    while (j < m) out.push({ type: 'model', text: b[j++] });
    return out;
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /** Two aligned columns: the learner's lines on the left, the model answer on the right, changed lines marked. */
  function diffHtml(ops) {
    var rows = [], pendingMine = [], pendingModel = [];
    function flush() {
      var k = Math.max(pendingMine.length, pendingModel.length);
      for (var x = 0; x < k; x++) rows.push([pendingMine[x], pendingModel[x]]);
      pendingMine = []; pendingModel = [];
    }
    ops.forEach(function (op) {
      if (op.type === 'same') { flush(); rows.push([op, op]); }
      else if (op.type === 'mine') pendingMine.push(op); else pendingModel.push(op);
    });
    flush();
    var cell = function (op, side) {
      if (!op) return '<td class="cd-gap" aria-hidden="true"></td>';
      var cls = op.type === 'same' ? 'cd-same' : (side === 'mine' ? 'cd-mine' : 'cd-model');
      var mark = op.type === 'same' ? '' : (side === 'mine' ? '<span class="cd-sr">Only in yours: </span>' : '<span class="cd-sr">Only in the answer: </span>');
      return '<td class="' + cls + '">' + mark + (esc(op.text) || '&nbsp;') + '</td>';
    };
    return '<table class="cd-diff"><thead><tr><th scope="col">Your code</th><th scope="col">Model answer</th></tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + cell(r[0], 'mine') + cell(r[1], 'model') + '</tr>'; }).join('') + '</tbody></table>';
  }

  var STYLE = [
    '.cd-list{display:grid;gap:12px}',
    '.cd-topic{margin:18px 0 6px;font-size:15px;color:var(--lm-muted);font-weight:700}',
    '.cd-task{white-space:pre-wrap;line-height:1.6;margin:8px 0 12px}',
    '.cd-code{width:100%;min-height:200px;font:13.5px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;padding:12px;border-radius:var(--lm-radius,12px);border:1px solid var(--lm-line-strong);background:var(--lm-card);color:var(--lm-ink);tab-size:4;resize:vertical;box-sizing:border-box}',
    '.cd-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}',
    '.cd-result{margin-top:12px;white-space:pre-wrap;font:13px/1.5 ui-monospace,Menlo,Consolas,monospace}',
    '.cd-diff{width:100%;border-collapse:collapse;table-layout:fixed;font:12.5px/1.5 ui-monospace,Menlo,Consolas,monospace;margin-top:12px}',
    '.cd-diff th{text-align:left;font:700 12px/1.4 inherit;padding:6px 8px;color:var(--lm-muted);border-bottom:1px solid var(--lm-line)}',
    '.cd-diff td{vertical-align:top;padding:1px 8px;white-space:pre-wrap;overflow-wrap:anywhere;border-left:1px solid var(--lm-line)}',
    '.cd-mine{background:color-mix(in srgb,var(--lm-danger) 14%,transparent)}',
    '.cd-model{background:color-mix(in srgb,var(--lm-success) 16%,transparent)}',
    '.cd-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}',
    '@media (max-width:640px){.cd-diff{font-size:11.5px}.cd-code{min-height:160px}}',
  ].join('\n');

  function injectStyle() {
    if (document.getElementById('cd-style')) return;
    var el = document.createElement('style'); el.id = 'cd-style'; el.textContent = STYLE; document.head.appendChild(el);
  }

  function draftKey(id) { return 'lm-drill:' + id; }
  function readDraft(id) { try { return localStorage.getItem(draftKey(id)); } catch (e) { return null; } }
  function writeDraft(id, v) { try { localStorage.setItem(draftKey(id), v); } catch (e) { /* private browsing keeps no draft */ } }

  async function jsonFetch(url, options) {
    var resp = await fetch(url, Object.assign({ credentials: 'same-origin' }, options || {}));
    var data = await resp.json().catch(function () { return {}; });
    if (!resp.ok) throw new Error(data.error || ('HTTP ' + resp.status));
    return data;
  }

  /** Tab and Shift+Tab indent in the code box instead of leaving it. */
  function codeKeys(event) {
    if (event.key !== 'Tab') return;
    var box = event.target, start = box.selectionStart, end = box.selectionEnd, v = box.value;
    event.preventDefault();
    if (event.shiftKey) {
      var lineStart = v.lastIndexOf('\n', start - 1) + 1;
      var strip = v.slice(lineStart, lineStart + 4).match(/^ {1,4}/);
      if (strip) { box.value = v.slice(0, lineStart) + v.slice(lineStart + strip[0].length); box.selectionStart = box.selectionEnd = Math.max(lineStart, start - strip[0].length); }
    } else {
      box.value = v.slice(0, start) + '    ' + v.slice(end);
      box.selectionStart = box.selectionEnd = start + 4;
    }
    box.dispatchEvent(new Event('input'));
  }

  /**
   * Mount the Code drills practice list.
   * @param {HTMLElement} container Where the drills go.
   * @param {Array} topics The study plan's topics, each with its drills.
   * @param {{onDone?:Function, openDrill?:string}} options Callbacks and the drill to open first.
   */
  function mount(container, topics, options) {
    injectStyle();
    options = options || {};
    var html = '';
    topics.forEach(function (t) {
      if (!t.drills || !t.drills.length) return;
      html += '<h3 class="cd-topic">' + esc(t.title) + '</h3><div class="cd-list">';
      t.drills.forEach(function (d) {
        var done = t.progressDone && t.progressDone[d.drillId];
        html += '<article class="lm-card" data-drill="' + esc(d.drillId) + '">' +
          '<div class="lm-row is-wrap" style="gap:8px;align-items:center"><span class="lm-pill is-neutral">' + esc(d.language) + '</span>' +
          (d.check === 'js-tests' ? '<span class="lm-pill is-info">Runs tests</span>' : '<span class="lm-pill is-neutral">Compare with the answer</span>') +
          '<span class="lm-pill is-success cd-done' + (done ? '' : ' lm-hide') + '">✓ Done</span></div>' +
          '<p class="cd-task">' + esc(d.task) + '</p>' +
          '<label class="lm-help" for="cd-code-' + esc(d.drillId) + '">Your code</label>' +
          '<textarea class="cd-code" id="cd-code-' + esc(d.drillId) + '" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off"></textarea>' +
          '<div class="cd-actions">' +
          (d.check === 'js-tests' ? '<button type="button" class="lm-btn lm-btn-primary" data-cd="run">▶ Run</button>' : '') +
          '<button type="button" class="lm-btn lm-btn-soft" data-cd="reveal">Reveal answer</button>' +
          '<button type="button" class="lm-btn lm-btn-ghost" data-cd="done">Mark done</button>' +
          '<button type="button" class="lm-btn lm-btn-quiet" data-cd="reset">Start over</button></div>' +
          '<div class="cd-result" role="status" aria-live="polite"></div><div class="cd-compare"></div></article>';
      });
      html += '</div>';
    });
    container.innerHTML = html || '<div class="lm-empty"><div class="lm-empty-icon">⌨️</div><strong>No code drills in this class.</strong></div>';
    var byId = {};
    topics.forEach(function (t) { (t.drills || []).forEach(function (d) { byId[d.drillId] = d; }); });
    container.querySelectorAll('article[data-drill]').forEach(function (card) {
      var d = byId[card.getAttribute('data-drill')], box = card.querySelector('.cd-code');
      var draft = readDraft(d.drillId);
      box.value = draft !== null ? draft : (d.starter || '');
      box.addEventListener('keydown', codeKeys);
      box.addEventListener('input', function () { writeDraft(d.drillId, box.value); });
    });
    container.onclick = function (event) {
      var btn = event.target.closest && event.target.closest('[data-cd]');
      if (!btn) return;
      var card = btn.closest('article[data-drill]');
      act(btn.getAttribute('data-cd'), byId[card.getAttribute('data-drill')], card, btn, options);
    };
    if (options.openDrill) {
      var target = container.querySelector('article[data-drill="' + CSS.escape(options.openDrill) + '"]');
      if (target) { target.scrollIntoView({ block: 'start' }); target.querySelector('.cd-code').focus(); }
    }
  }

  var detailCache = {};
  function detail(drillId) {
    if (!detailCache[drillId]) detailCache[drillId] = jsonFetch('/api/education/study-packages/drills/' + encodeURIComponent(drillId)).catch(function (e) { delete detailCache[drillId]; throw e; });
    return detailCache[drillId];
  }

  async function markDone(d, card, result, options) {
    var saved = await jsonFetch('/api/education/study-packages/drills/' + encodeURIComponent(d.drillId) + '/done', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ result: result }) });
    if (saved.recorded) card.querySelector('.cd-done').classList.remove('lm-hide');
    if (options.onDone) options.onDone(d, saved);
    return saved;
  }

  async function act(kind, d, card, btn, options) {
    var box = card.querySelector('.cd-code'), out = card.querySelector('.cd-result'), compare = card.querySelector('.cd-compare');
    try {
      if (kind === 'reset') { box.value = d.starter || ''; writeDraft(d.drillId, box.value); out.textContent = ''; compare.innerHTML = ''; return; }
      if (kind === 'reveal') {
        var full = await detail(d.drillId);
        compare.innerHTML = diffHtml(lineDiff(box.value, full.answer));
        btn.textContent = 'Compare again';
        return;
      }
      if (kind === 'done') { await markDone(d, card, 'compared', options); out.textContent = 'Saved as done.'; return; }
      if (kind === 'run') {
        btn.disabled = true; out.textContent = 'Running…';
        var drill = await detail(d.drillId);
        var result = await runInSandbox(box.value, drill.check ? drill.check.code : '');
        var log = result.output && result.output.length ? '\n\nOutput:\n' + result.output.join('\n') : '';
        out.textContent = result.ok ? '✓ Pass. Every check passed.' + log : '✗ Fail. ' + (result.error || 'A check did not pass.') + log;
        out.className = 'cd-result ' + (result.ok ? 'lm-callout is-success' : 'lm-callout is-warning');
        if (result.ok) await markDone(d, card, 'passed', options);
      }
    } catch (e) {
      out.textContent = 'Could not ' + (kind === 'reveal' ? 'load the answer' : kind === 'run' ? 'run the checks' : 'save') + ': ' + e.message;
    } finally { btn.disabled = false; }
  }

  window.LMCodeDrills = { mount: mount, runInSandbox: runInSandbox, lineDiff: lineDiff, diffHtml: diffHtml, LIMIT_MS: LIMIT_MS };
})();
