/**
 * hello-oshal — the minimal OSHAL app-package route.
 *
 * A package route module exports a factory named in oshal-app.yaml (`factory`). The factory
 * receives the swarm's app context and returns an Express handler/router. The OSHAL loader
 * mounts it in-process at the manifest's `mountPath` (here /api/hello-oshal) when the app is
 * activated and the APP_PACKAGE_DYNAMIC_ROUTES flag is on.
 *
 * This example is intentionally self-contained — no framework (`@/...`) imports — so it works
 * with zero runtime resolution. A real app may `require("@/features/...")`; those resolve to
 * the running framework by alias (see BUILDING-EXTENSIONS.md → "Routes").
 *
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');

function readPackageVersion() {
  try {
    const manifest = fs.readFileSync(path.join(__dirname, '..', 'oshal-app.yaml'), 'utf8');
    const match = manifest.match(/^version:\s*([0-9]+\.[0-9]+\.[0-9]+)\s*$/m);
    return match ? match[1] : '1.2.10';
  } catch (_) {
    return '1.2.10';
  }
}

const PACKAGE_VERSION = readPackageVersion();

function parseRouteTarget(rawUrl) {
  const text = String(rawUrl || '/');
  const qIndex = text.indexOf('?');
  return {
    pathname: qIndex >= 0 ? text.slice(0, qIndex) : text,
    search: qIndex >= 0 ? text.slice(qIndex + 1) : '',
  };
}

function setSecurityHeaders(res, contentType, attachmentFilename) {
  res.setHeader('content-type', contentType);
  res.setHeader('cache-control', 'private, no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  if (attachmentFilename) {
    res.setHeader('content-disposition', 'attachment; filename="' + attachmentFilename + '"');
  }
}

function parseDownloadFlag(search) {
  if (!search) return { download: false };
  const params = new URLSearchParams(search);
  const values = params.getAll('download');
  if (values.length === 0) return { download: false };
  if (values.length > 1) return { error: 'invalid_download_flag', message: 'download must appear at most once', allowed: ['0', '1'] };
  const value = values[0].trim();
  if (value === '' || value === '0') return { download: false };
  if (value === '1') return { download: true };
  return { error: 'invalid_download_flag', message: 'download must be 0 or 1', allowed: ['0', '1'] };
}

function allowReadMethod(req, res) {
  const method = String(req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return method;
  res.statusCode = 405;
  res.setHeader('allow', 'GET, HEAD');
  setSecurityHeaders(res, 'application/json; charset=utf-8');
  res.end(JSON.stringify({ error: 'method_not_allowed', allowed: ['GET', 'HEAD'] }));
  return null;
}

function handleStatusJson(ctx, search, method, res) {
  const parsed = parseDownloadFlag(search);
  if (parsed.error) {
    res.statusCode = 400;
    setSecurityHeaders(res, 'application/json; charset=utf-8');
    res.end(method === 'HEAD' ? '' : JSON.stringify(parsed));
    return;
  }
  const payload = {
    schemaVersion: 1,
    app: 'hello-oshal',
    version: PACKAGE_VERSION,
    ok: true,
    contextAvailable: Boolean(ctx),
    routes: ['/app', '/ping', '/status.json'],
    checkedAt: new Date().toISOString(),
  };
  setSecurityHeaders(res, 'application/json; charset=utf-8', parsed.download ? 'hello-oshal-status.json' : undefined);
  res.end(method === 'HEAD' ? '' : JSON.stringify(payload, null, 2) + '\n');
}

/**
 * @param {object} ctx - the swarm app context (pool, services, …). Unused here.
 * @returns {import('express').RequestHandler}
 */
exports.createHelloRoutes = function createHelloRoutes(ctx) {
  return function helloRouter(req, res, next) {
    const { pathname, search } = parseRouteTarget(req.url);
    if (pathname === '/app') {
      const method = allowReadMethod(req, res);
      if (!method) return;
      setSecurityHeaders(res, 'text/html; charset=utf-8');
      res.end(method === 'HEAD' ? '' : APP_HTML);
      return;
    }
    if (pathname === '/ping') {
      const method = allowReadMethod(req, res);
      if (!method) return;
      setSecurityHeaders(res, 'application/json; charset=utf-8');
      const body = JSON.stringify({
        ok: true,
        app: 'hello-oshal',
        message: 'Hello from an installed Open Swarm app package!',
        greeting: 'Hello from Blue',
        contextAvailable: !!ctx,
        at: new Date().toISOString(),
      });
      res.end(method === 'HEAD' ? '' : body);
      return;
    }
    if (pathname === '/status.json') {
      const method = allowReadMethod(req, res);
      if (!method) return;
      handleStatusJson(ctx, search, method, res);
      return;
    }
    next();
  };
};

const APP_HTML = `<!doctype html>
<html lang="en" data-theme="midnight">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Hello Open Swarm</title>
  <link rel="stylesheet" href="/shared/ui/css/surface-themes.css" />
  <script src="/shared/ui/js/surface-theme.js"></script>
  <!-- Audience view (ADR-164 D6). The Business shells open this page with ?audience=company. Hello OSHAL keeps no
       saved records, so the view shows what the package is and what its one JSON route answers, from a single plain
       GET /api/hello-oshal/ping, painted by the shared kit in the company grammar. It writes nothing and reads
       nothing else; the status script at the end of the page runs only when no view renders. Any other request
       runs the full page below unchanged. -->
  <link rel="stylesheet" href="/shared/ui/css/app-view.css" />
  <script src="/shared/ui/js/app-view.js"></script>
  <script>
  (function () {
    var A = window.AppView; if (!A) return;
    var ROUTE = 'GET /api/hello-oshal/ping';
    var KICKER = 'Engineering · Hello Open Swarm';
    var LEDE = 'The minimal example package: one JSON route and this page. It keeps no saved records and runs no background work, so what its route answers is all there is to show.';
    // One read. A network failure resolves as status 0 and an answer that is not JSON keeps body null, so every
    // outcome reaches the view as a state to name rather than a thrown error.
    function ping() {
      return fetch('/api/hello-oshal/ping', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).then(function (r) {
        return r.json().then(function (body) { return { status: r.status, ok: r.ok, body: body && typeof body === 'object' ? body : null }; },
          function () { return { status: r.status, ok: r.ok, body: null }; });
      }, function () { return { status: 0, ok: false, body: null }; });
    }
    // The route answers { ok, app, message, contextAvailable, at }; anything short of that is named, never shown as healthy.
    function verdict(res) {
      if (res.status === 0) return { value: 'Unreachable', tone: 'bad', title: 'The package route could not be reached', text: 'The request to the package route did not reach the server.' };
      if (res.status === 401) return { value: 'Refused', tone: 'warn', title: 'Sign in to check the package route', text: 'The package route refused this session (HTTP 401).' };
      if (res.status === 403) return { value: 'Refused', tone: 'warn', title: 'This account cannot open the package route', text: 'The package route refused this account (HTTP 403).' };
      if (!res.ok) return { value: 'Failing', tone: 'bad', title: 'The package route is failing', text: 'The package route answered HTTP ' + res.status + '.' };
      if (!res.body) return { value: 'Unexpected answer', tone: 'warn', title: 'The package route answered unexpectedly', text: 'The package route answered HTTP ' + res.status + ', but not with JSON.' };
      if (res.body.ok !== true || res.body.app !== 'hello-oshal') return { value: 'Unexpected answer', tone: 'warn', title: 'The package route answered unexpectedly', text: 'The answer does not carry the hello-oshal identity.' };
      return { value: 'Responding', tone: 'ok', title: 'The package route is responding', text: null, healthy: true };
    }
    function stats(res, v) {
      var b = v.healthy ? res.body : {};
      return [
        { id: 'route', label: 'Package route', value: v.value, tone: v.tone, hint: res.status ? 'HTTP ' + res.status : 'No answer' },
        { id: 'answered', label: 'Answered', value: v.healthy ? A.when(b.at) : '—', hint: v.healthy ? 'The time the route reports' : null },
        { id: 'context', label: 'Swarm context', value: v.healthy ? (b.contextAvailable === true ? 'Received' : 'Not received') : '—', hint: v.healthy ? 'As the route reports it' : null }
      ];
    }
    function routeSection(res, v) {
      var b = v.healthy ? res.body : {};
      return { kind: 'table', id: 'route', title: 'Route check', wide: true,
        columns: ['Route', 'Status', 'Package', 'Answer', 'Answered'],
        rows: [[ROUTE, { text: res.status ? 'HTTP ' + res.status : 'No answer', tone: v.tone }, v.healthy ? b.app : '—', v.healthy ? String(b.message || '—') : v.text, v.healthy ? A.when(b.at) : '—']] };
    }
    // What this version ships, as its manifest declares it (the audience-view test holds the manifest to these lines).
    function packageSection() {
      return { kind: 'list', id: 'package', title: 'What this package ships', note: 'Copy it as the starting point for a new extension.', items: [
        { title: 'One JSON route', text: 'GET /api/hello-oshal/ping answers with the package name, a greeting and the time it answered.' },
        { title: 'One ribbon surface', text: 'This page, served at /api/hello-oshal/app.' },
        { title: 'Nothing saved', text: 'No packaged bot, no migrations and no background work.' }
      ] };
    }
    function company() {
      return ping().then(function (res) {
        var v = verdict(res);
        return { kicker: KICKER, title: v.title, lede: v.healthy ? LEDE : v.text, stats: stats(res, v), sections: [routeSection(res, v), packageSection()] };
      });
    }
    // ADR-164 D6: the other shells' audience (family) paints this same account-scoped card in its own grammar; the reads and the model do not change.
    A.boot({ app: 'hello-oshal', escapeLabel: 'Open Hello Open Swarm in the cockpit', audiences: { company: company, family: company } });
  })();
  </script>
  <style>
    :root {
      --page: var(--bg-primary, #0b1020);
      --card: var(--bg-card, #121a30);
      --line: var(--border-color, #243150);
      --text: var(--text-primary, #e8edf7);
      --muted: var(--text-secondary, #8a97b4);
      --accent: var(--accent-primary, #46e5b7);
      --good: var(--status-success, #46e5b7);
      --bad: var(--status-error, #ff6b81);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; background: var(--page); color: var(--text);
      font: 15px/1.55 Inter, system-ui, -apple-system, "Segoe UI", sans-serif;
    }
    /* The centred card belongs to the full page; an audience view lays out its own root. */
    html:not([data-audience]) body { min-height: 100dvh; display: grid; place-items: center; padding: 20px; }
    .hello {
      width: min(560px, 100%); padding: clamp(22px, 6vw, 42px);
      border: 1px solid var(--line); border-radius: 18px; background: var(--card);
    }
    .mark {
      width: 48px; height: 48px; display: grid; place-items: center; border-radius: 14px;
      background: color-mix(in srgb, var(--accent) 18%, var(--card)); color: var(--accent);
      font-size: 24px;
    }
    h1 { margin: 18px 0 4px; font-size: clamp(24px, 7vw, 34px); line-height: 1.1; }
    p { margin: 0; color: var(--muted); }
    .status {
      display: flex; align-items: center; gap: 9px; margin-top: 24px; padding: 12px 14px;
      border: 1px solid var(--line); border-radius: 11px; color: var(--muted);
    }
    .dot { width: 9px; height: 9px; flex: none; border-radius: 50%; background: var(--muted); }
    .status.ok .dot { background: var(--good); }
    .status.bad .dot { background: var(--bad); }
    .diag-meta {
      display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 6px 14px;
      margin: 16px 0 0; font-size: 13px;
    }
    .diag-meta dt { color: var(--muted); }
    .diag-meta dd { margin: 0; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 18px; }
    .btn {
      display: inline-flex; align-items: center; justify-content: center; min-height: 44px;
      padding: 8px 14px; border: 1px solid var(--line); border-radius: 10px;
      background: transparent; color: var(--text); font: inherit; font-weight: 600;
      text-decoration: none; cursor: pointer;
    }
    .btn:hover { border-color: var(--accent); color: var(--accent); }
    .btn:disabled { opacity: 0.55; cursor: default; }
  </style>
</head>
<body>
  <main class="hello">
    <div class="mark" aria-hidden="true">↗</div>
    <h1>Hello from Open Swarm</h1>
    <p>This installed application route is mounted and responding through the swarm control plane.</p>
    <div class="status" id="status" role="status"><span class="dot"></span><span>Checking the package route…</span></div>
    <dl class="diag-meta" id="diag-meta" aria-label="Package route diagnostics">
      <dt>Package</dt><dd id="meta-app">—</dd>
      <dt>Context</dt><dd id="meta-context">—</dd>
      <dt>Greeting</dt><dd id="meta-greeting">—</dd>
      <dt>Checked</dt><dd id="meta-at">—</dd>
    </dl>
    <div class="actions">
      <button id="recheck" class="btn" type="button">Check route again</button>
      <a id="download-status" class="btn" href="/api/hello-oshal/status.json?download=1">Download status JSON</a>
    </div>
  </main>
  <script>
    // The full page only: under an audience view the shared kit paints instead (see the head script) and has made
    // its own read, so the route is not read a second time.
    if (!window.AppView || !AppView.active()) {
      var setText = function (id, value) {
        var node = document.getElementById(id);
        if (node) node.textContent = value;
      };
      var checkRoute = function () {
        var btn = document.getElementById('recheck');
        if (btn) btn.disabled = true;
        fetch('/api/hello-oshal/ping')
          .then(function (response) { if (!response.ok) throw new Error('HTTP ' + response.status); return response.json(); })
          .then(function (data) {
            var status = document.getElementById('status');
            status.className = 'status ok';
            status.lastElementChild.textContent = data.message;
            setText('meta-app', String(data.app || 'hello-oshal'));
            setText('meta-context', data.contextAvailable === true ? 'Received' : 'Not received');
            setText('meta-greeting', String(data.greeting || '—'));
            setText('meta-at', String(data.at || '—'));
          })
          .catch(function () {
            var status = document.getElementById('status');
            status.className = 'status bad';
            status.lastElementChild.textContent = 'The package route is unavailable.';
            setText('meta-context', 'Unavailable');
          })
          .finally(function () {
            if (btn) btn.disabled = false;
          });
      };
      var recheckBtn = document.getElementById('recheck');
      if (recheckBtn) recheckBtn.addEventListener('click', checkRoute);
      checkRoute();
    }
  </script>
</body>
</html>`;
