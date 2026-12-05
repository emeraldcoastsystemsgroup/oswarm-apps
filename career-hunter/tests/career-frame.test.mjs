/**
 * CHANGE LOG
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.2: cover parentDedicatedApp, isCareerIframeSrc, syncDedicatedHost, ensureDedicatedObserver, dedicated teardown on pagehide, #f3f5f8 host surface rules, applyOfficeSkin, and direct native/cockpit navigation hooks.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Exercise the host contract for dedicated and borrowed Career pages.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | 1.80.24, build 4 of the Career assessment of 2026-12-01: Recruiters is its own section of the bar, next to My jobs (was under Profile & contacts).
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Both host shells yield their retired rail to the shared in-app concierge, scoped only to the exact Career frame.
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career as its own application: the page frame's arithmetic (which pages a profile gives, how they become sections, which one is showing, what the cockpit is asked for) and the guard that every Career page loads the frame once, inside its head, with its change log still a comment.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.54.0: the bar's sections are a job search in a job seeker's words (Home, Find jobs, My jobs, Applications, Résumé, Profile & contacts), named in the frame; every other page is under More.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Judge's report 2026-11-11, change 9: Applications is the Job Board on the jobs a person has applied to, and My jobs is the Job Board on Saved, so both sections lead to that page with their own query; the bar marks whichever side the address is on, for every stage the stage row has; the activity page is in no menu and marks Applications; the bar's count is interviews, else the jobs applied to, else saved jobs.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Every script under tools/ must parse: a change-log line written after a script's comment had closed stopped the Job Board from loading, and only page tests timing out showed it.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | 1.57.1, T9: the cockpit's chat panel is hidden only while closed, so the Concierge button opens Career's concierge.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCompiledModules } from './helpers/career-route-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const tools = resolve(here, '..', 'tools');
const frame = createRequire(import.meta.url)('../tools/career-frame.js');

const item = (id, label, group, section, href, toolName) => ({ id, label, group, section, toolUi: { iframeUrl: href, visibilityToolName: toolName } });
/** The Intelligent Career front door's profile, in the shape the kernel answers, with a few things that must be dropped. */
const GROUP = { ribbon: { items: [
  item('tool-career-hunter--career-home', 'Home', null, 'top', '/api/career-hunter/home', 'career-home'),
  item('tool-career-hunter--career-search', 'Search Jobs', 'Job Search', 'top', '/api/career-hunter/search-ui', 'career-search'),
  item('tool-career-hunter--career-board', 'Job Board', 'Job Search', 'top', '/api/career-hunter/board-native', 'career-board'),
  item('tool-career-hunter--career-recruiters', 'Recruiters', 'Connections', 'top', '/api/career-hunter/recruiters-ui', 'career-recruiters'),
  item('tool-career-hunter--career-insights', 'Insights', 'Review', 'top', '/api/career-hunter/insights-ui', 'career-insights'),
  item('tool-career-hunter--career-strengthen', 'Strengthen', 'Resume', 'top', '/api/career-hunter/strengthen-ui', 'career-strengthen'),
  item('tool-career-hunter--career-resume-studio', 'Resume Studio', 'Resume', 'top', '/api/career-hunter/resume-studio', 'career-resume-studio'),
  item('tool-career-hunter--career-profile-studio', 'Profile Studio', 'Presence', 'top', '/api/career-hunter/profile-studio', 'career-profile-studio'),
  item('tool-portrait-studio--portrait-studio', 'Portrait Studio', 'Presence', 'top', '/api/portrait-studio/app'),
  item('tool-career-hunter--career-submission-activity', 'Submission activity', 'Activity', 'top', '/api/career-hunter/submissions', 'career-submission-activity'),
  item('tool-social--social-accounts', 'Accounts', null, 'bottom', '/utilities'),
  item('tool-career-hunter--career-settings', 'Career Settings', 'Configuration', 'top', '/api/career-hunter/settings', 'career-settings'),
  'settings',
  item('tool-elsewhere', 'Elsewhere', null, 'top', '//elsewhere.example/x'),
  item('tool-script', 'Script', null, 'top', 'javascript:alert(1)'),
  { id: 'tool-no-page', label: 'No page' },
  item('view-tickets', 'Tickets', null, 'top', '/api/tickets'),
] } };

test('a page has one short name whichever profile lists it', () => {
  assert.equal(frame.viewOf('tool-career-search'), 'search');
  assert.equal(frame.viewOf('tool-career-hunter--career-search', 'career-search'), 'search');
  assert.equal(frame.viewOf('tool-career-portrait-studio'), 'portrait-studio');
  assert.equal(frame.viewOf('tool-portrait-studio--portrait-studio'), 'portrait-studio');
  assert.equal(frame.viewOf('tool-social--social-workspace'), 'social-workspace');
});

test('only the profile\'s own same-origin pages become links', () => {
  const entries = frame.navEntries(GROUP);
  assert.deepEqual(entries.map((entry) => entry.view), ['home', 'search', 'board', 'recruiters', 'insights', 'strengthen', 'resume-studio',
    'profile-studio', 'portrait-studio', 'submission-activity', 'social-accounts', 'settings']);
  assert.deepEqual(entries.filter((entry) => !entry.own).map((entry) => entry.view), ['portrait-studio', 'social-accounts'], 'another application\'s page is known as one');
  assert.deepEqual(frame.navEntries(null), []);
  assert.deepEqual(frame.navEntries({ ribbon: {} }), []);
});

test('the bar follows a job search in a job seeker\'s words, and everything else is under More', () => {
  const layout = frame.sections(frame.navEntries(GROUP));
  assert.deepEqual(layout.primary.map((part) => [part.label, part.lead.view, part.pages.map((page) => page.view)]), [
    ['Home', 'home', ['home']],
    ['Find jobs', 'search', ['search']],
    ['My jobs', 'board', ['board']],
    ['Recruiters', 'recruiters', ['recruiters']],
    ['Applications', 'board', ['board']],
    ['Résumé', 'resume-studio', ['resume-studio', 'strengthen']],
    ['Profile & contacts', 'profile-studio', ['profile-studio', 'portrait-studio']],
  ]);
  assert.deepEqual(layout.more.map((entry) => entry.view), ['insights', 'social-accounts', 'settings'], 'the activity page is in no menu');
  assert.deepEqual(layout.primary.filter((part) => part.lead.view === 'board').map((part) => [part.label, part.query, part.side]), [['My jobs', 'view=saved', 'jobs'], ['Applications', 'view=status', 'applications']]);
  assert.equal(frame.isQuiet('submission-activity'), true);
  assert.equal(frame.isQuiet('board'), false);
});

test('a section shows only when the person can open one of its pages, and a tile the manifest adds later is under More', () => {
  const profile = { ribbon: { items: [
    item('tool-career-review', 'Career Review', null, 'top', '/api/career-hunter/review'),
    item('tool-career-new-thing', 'New thing', 'Later', 'top', '/api/career-hunter/new-thing'),
    item('tool-career-search', 'Search Jobs', 'Job Search', 'top', '/api/career-hunter/search-ui'),
  ] } };
  const layout = frame.sections(frame.navEntries(profile));
  assert.deepEqual(layout.primary.map((part) => part.label), ['Find jobs']);
  assert.deepEqual(layout.more.map((entry) => entry.view), ['review', 'new-thing'], 'nothing the profile lists is lost');
});

test('the page being shown is found by its address, its stage, or the screen it hosts', () => {
  const entries = frame.navEntries(GROUP), at = (path, search) => frame.activeEntry(entries, path, search)?.view ?? null;
  assert.equal(at('/api/career-hunter/search-ui', '?q=nurse'), 'search');
  assert.equal(at('/api/career-hunter/search-ui', '?view=matches'), 'board', 'recommendations are a stage of the board');
  assert.equal(at('/api/career-hunter/approvals', ''), 'board');
  assert.equal(at('/api/career-hunter/board-native/', '?view=saved'), 'board');
  assert.equal(at('/api/career-hunter/home', ''), 'home');
  assert.equal(at('/api/career-hunter/home', '?open=portrait-studio'), 'portrait-studio');
  assert.equal(at('/api/career-hunter/interview', ''), null);
  assert.equal(at('/api/career-hunter/submissions', ''), 'board', 'the activity page is a page of the Job Board\'s sections');
  const alone = frame.navEntries({ ribbon: { items: [item('tool-career-submission-activity', 'Submission activity', 'Activity', 'top', '/api/career-hunter/submissions')] } });
  assert.equal(frame.activeEntry(alone, '/api/career-hunter/submissions', '')?.view, 'submission-activity', 'with no Job Board it is still its own page');
});

test('the bar marks My jobs or Applications by the stage the address is on, and the stage row agrees', () => {
  const entries = frame.navEntries(GROUP), layout = frame.sections(entries);
  const marked = (path, search) => {
    const active = frame.activeEntry(entries, path, search), side = frame.sideOf(path, search);
    return layout.primary.filter((part) => frame.isCurrent(part, active, side)).map((part) => part.label);
  };
  const board = '/api/career-hunter/board-native';
  for (const search of ['', '?view=saved', '?view=queue', '?view=matches', '?view=dismissed', '?view=approve', '?view=queue&application=7']) assert.deepEqual(marked(board, search), ['My jobs'], search || 'no query');
  for (const search of ['?view=status', '?view=interviewing', '?view=offer', '?view=closed', '?view=status&application=7']) assert.deepEqual(marked(board, search), ['Applications'], search);
  assert.deepEqual(marked('/api/career-hunter/submissions', ''), ['Applications']);
  assert.deepEqual(marked('/api/career-hunter/approvals', ''), ['My jobs']);
  assert.deepEqual(marked('/api/career-hunter/search-ui', '?view=matches'), ['My jobs']);
  assert.deepEqual(marked('/api/career-hunter/search-ui', ''), ['Find jobs']);
  assert.deepEqual(marked('/api/career-hunter/home', ''), ['Home']);
  // The stage row (career-stages.js) and the bar are two files; every stage's own address must land on the side it names.
  globalThis.window = undefined;
  createRequire(import.meta.url)('../tools/career-stages.js');
  for (const stage of globalThis.CareerStages.STAGES) {
    const url = new URL(stage.href, 'http://career.test');
    assert.equal(frame.sideOf(url.pathname, url.search), stage.side, `${stage.label} is on the ${stage.side} side in both files`);
  }
});

test('the bar counts the furthest stage reached: interviews, else the jobs applied to, else saved jobs, else nothing', () => {
  assert.deepEqual(frame.stageChip({ saved: 7, interviewing: 0 }), { count: 7, label: 'saved', query: 'view=saved' });
  assert.deepEqual(frame.stageChip({ saved: 7, applied: 3, interviewing: 0 }), { count: 3, label: 'applied', query: 'view=status' });
  // 1.68.18: bar chip reflects active Applied count (excluding Closed/Interviewing/Offer in tracked).
  assert.deepEqual(frame.stageChip({ saved: 7, applied: 3, tracked: 5, interviewing: 0 }), { count: 3, label: 'applied', query: 'view=status' }, 'the number the Applied stage shows');
  assert.deepEqual(frame.stageChip({ saved: 7, applied: 0, tracked: 5, interviewing: 0 }), { count: 7, label: 'saved', query: 'view=saved' }, 'closed-only tracked records do not show as applied');
  assert.deepEqual(frame.stageChip({ saved: 7, applied: 3, interviewing: 2 }), { count: 2, label: 'interviewing', query: 'view=interviewing' });
  assert.equal(frame.stageChip({ saved: 0 }), null);
  assert.equal(frame.stageChip(null), null);
});

test('a query for the cockpit is percent-encoded with no plus sign, and empty values are left out', () => {
  const query = frame.strictQuery([['q', 'program manager (remote)'], ['near', ''], ['title', "o'neil & co"]]);
  assert.equal(query, 'q=program%20manager%20%28remote%29&title=o%27neil%20%26%20co');
  assert.match(query, /^[A-Za-z0-9_.~%-]+=[A-Za-z0-9_.~%-]*(?:&[A-Za-z0-9_.~%-]+=[A-Za-z0-9_.~%-]*)*$/, 'the shape the cockpit passes on');
});

test('Career takes over only an explicitly dedicated cockpit or native application', () => {
  function host(search, { native = false, cockpit = true } = {}) {
    return {
      top: {}, self: {}, frameElement: { id: native ? 'active-app-frame' : '' },
      parent: { location: { search }, document: { querySelector: () => cockpit ? {} : null } },
    };
  }
  assert.equal(frame.hostKind(host('?app=career-hunter')), 'cockpit');
  assert.equal(frame.hostKind(host('?profile=intelligent-career')), 'cockpit');
  assert.equal(frame.hostKind(host('?app=intelligent-career', { native: true, cockpit: false })), 'native');
  assert.equal(frame.hostKind(host('?app=workspace')), 'borrowed');
  assert.equal(frame.hostKind(host('?app=workspace', { native: true, cockpit: false })), 'borrowed');
  assert.equal(frame.hostKind(host('?screen=career-board')), 'borrowed');
  assert.equal(frame.hostKind(host('', { cockpit: false })), 'other');
  const top = {};
  assert.equal(frame.hostKind({ top, self: top }), 'top');
  assert.equal(frame.hostKind({ top: {}, self: {}, frameElement: { id: 'active-app-frame' }, parent: { location: { search: '' }, document: { body: { dataset: { appFocus: 'career-hunter' } }, querySelector: () => null } } }), 'native');
  assert.equal(frame.hostKind({ top: {}, self: {}, frameElement: { id: 'active-app-frame' }, parent: { location: { search: '' }, document: { body: { dataset: { appFocus: 'workspace' } }, querySelector: () => null } } }), 'borrowed');
});

function fakeHostEnv(search, frameSrc, { native = false, appFocus = '' } = {}) {
  class FakeMutationObserver { constructor(cb) { this.cb = cb; } observe() {} disconnect() {} }
  const makeNode = (id, src) => {
    const attrs = new Map();
    if (id) attrs.set('id', id);
    if (src != null) attrs.set('src', src);
    return {
      id: id || '', style: { removeProperty() {} },
      setAttribute(k, v) { attrs.set(k, String(v)); }, getAttribute(k) { return attrs.get(k) ?? null; },
      hasAttribute(k) { return attrs.has(k); }, removeAttribute(k) { attrs.delete(k); },
      contentWindow: { location: { pathname: src || '' } },
    };
  };
  let iframe = makeNode(native ? 'active-app-frame' : '', frameSrc);
  const makeEl = () => ({ id: '', style: { setProperty() {}, removeProperty() {} }, className: '', classList: { toggle() {} }, innerHTML: '', hidden: false, offsetHeight: 0, textContent: '', attributes: {}, children: [], firstChild: null, querySelector: () => null, querySelectorAll: () => [], insertBefore() {}, appendChild() {}, append() {}, setAttribute() {}, getAttribute: () => null, hasAttribute: () => false, removeAttribute() {}, addEventListener() {}, removeEventListener() {} });
  const listeners = new Map(), htmlAttrs = new Map();
  const rootEl = { dataset: {}, hasAttribute: (k) => htmlAttrs.has(k), getAttribute: (k) => htmlAttrs.get(k) ?? null, setAttribute: (k, v) => htmlAttrs.set(k, v), removeAttribute: (k) => htmlAttrs.delete(k), appendChild() {}, style: { setProperty() {}, removeProperty() {} } };
  const pwin = {
    location: { search, origin: 'https://app.test' }, MutationObserver: FakeMutationObserver,
    document: {
      documentElement: rootEl, head: { appendChild() {} }, body: { dataset: { appFocus } },
      createElement: makeEl,
      getElementById: (id) => (native && id === 'active-app-frame' ? iframe : null),
      querySelector: () => (native ? null : {}),
      querySelectorAll: (sel) => sel === '.tool-view-container > iframe' ? (native ? [] : [iframe]) : (iframe.hasAttribute('data-career-dedicated') ? [iframe] : []),
    },
  };
  const win = {
    top: pwin, self: null, parent: pwin, frameElement: iframe,
    document: { readyState: 'complete', documentElement: rootEl, head: { appendChild() {} }, body: makeEl(), createElement: makeEl, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} },
    location: { pathname: '/api/career-hunter/home', search: '', origin: 'https://app.test' },
    fetch: () => Promise.resolve({ ok: false }), AbortSignal,
    MutationObserver: FakeMutationObserver,
    addEventListener: (ev, fn) => listeners.set(ev, fn), removeEventListener() {},
  };
  win.self = win;
  return { pwin, win, listeners, getIframe: () => iframe, setIframe: (id, src) => { iframe = makeNode(id, src); } };
}

test('dedicated host observer stamps swapped Career frames, skips reloads, and clears non-Career or borrowed routes', () => {
  const { pwin, win, listeners, getIframe, setIframe } = fakeHostEnv('?app=intelligent-career', '/api/career-hunter/home');
  frame.createFrame(win);
  assert.equal(getIframe().hasAttribute('data-career-dedicated'), true);
  assert.ok(pwin.__careerDedicatedObserver, 'parent observer is installed');
  listeners.get('pagehide')();
  assert.equal(getIframe().hasAttribute('data-career-dedicated'), true, 'in-Career navigation keeps dedicated flag across pagehide');
  setIframe('', '/api/career-hunter/board-native');
  pwin.__careerDedicatedObserver.cb();
  assert.equal(getIframe().hasAttribute('data-career-dedicated'), true, 'swapped Career frame is stamped synchronously');
  setIframe('', '/api/portrait-studio/app');
  pwin.__careerDedicatedObserver.cb();
  assert.equal(getIframe().hasAttribute('data-career-dedicated'), false, 'non-Career route clears dedicated flag');
  setIframe('', '/api/career-hunter/downloads-ui');
  pwin.location.search = '?app=workspace';
  pwin.__careerDedicatedObserver.cb();
  assert.equal(getIframe().hasAttribute('data-career-dedicated'), false, 'borrowed workspace never gets dedicated flag');
  const nativeEnv = fakeHostEnv('?app=career-hunter', '/api/career-hunter/home', { native: true });
  frame.createFrame(nativeEnv.win);
  assert.equal(nativeEnv.getIframe().hasAttribute('data-career-dedicated'), true);
  nativeEnv.getIframe().setAttribute('src', '/api/portrait-studio/app');
  nativeEnv.listeners.get('pagehide')();
  assert.equal(nativeEnv.getIframe().hasAttribute('data-career-dedicated'), false, 'leaving for non-Career app clears flag on pagehide');
});

test('hostStyle paints light #f3f5f8 host frames, Office stays light under Career frame, and navigation wires avoid reloads', () => {
  const css = frame.hostStyle();
  assert.match(css, /#surface-viewer-card[^}]*background:#f3f5f8 !important/);
  assert.match(css, /:is\(\.main-content, \.tool-view-container\)[^}]*background: #f3f5f8 !important/);
  const office = createRequire(import.meta.url)('../tools/career-resume-office.js');
  const attrs = new Map([['data-theme', 'midnight']]), headLinks = [];
  let onCb = null;
  const fdoc = {
    URL: 'https://app.test/api/presentations/editor/app',
    documentElement: { getAttribute: (k) => attrs.get(k) ?? null, setAttribute: (k, v) => attrs.set(k, v) },
    head: { append: (el) => headLinks.push(el) }, createElement: () => ({}), getElementById: () => headLinks[0] || null,
  };
  const win = {
    document: { documentElement: { hasAttribute: () => true } },
    MutationObserver: class { constructor(cb) { onCb = cb; } observe() {} disconnect() {} },
  };
  const skin = office.applyOfficeSkin(win, { contentDocument: fdoc, addEventListener() {}, removeEventListener() {} });
  assert.equal(attrs.get('data-career-frame'), 'office');
  assert.equal(attrs.get('data-theme'), 'light-blue');
  assert.equal(headLinks[0].href, '/api/career-hunter/static/career-frame.css');
  attrs.set('data-theme', 'midnight'); onCb();
  assert.equal(attrs.get('data-theme'), 'light-blue', 'mutation guard restores light-blue immediately');
  skin.stop();
  const settings = readFileSync(join(tools, 'career-settings.html'), 'utf8');
  assert.match(settings, /href="\/api\/career-hunter\/search-ui" data-career-tool="career-search"/);
  assert.match(settings, /href="\/api\/career-hunter\/companies-admin" data-career-tool="career-companies"/);
  assert.match(settings, /href="\/api\/career-hunter\/board-native" data-career-tool="career-board"/);
  const review = readFileSync(join(tools, 'career-answers-review.html'), 'utf8');
  assert.match(review, /career-job-actions\.js[\s\S]*career-navigation\.js[\s\S]*career-answers-review\.js/);
  const home = readFileSync(join(tools, 'career-home.html'), 'utf8');
  assert.match(home, /frame\.kind !== 'cockpit' && frame\.kind !== 'native'/);
});

test('the cockpit\'s chrome is hidden only while it is showing a Career page', () => {
  const css = frame.hostStyle();
  const scope = 'body:has(.tool-view-container > iframe[data-career-dedicated])';
  for (const rule of css.split('}').map((part) => part.trim()).filter(Boolean)) {
    // Commas inside :is(...) and :has(...) belong to one selector.
    for (const selector of rule.split('{')[0].split(/,(?![^()]*\))/)) assert.ok(selector.trim().startsWith(scope) || selector.trim().startsWith('body:has(#active-app-frame[data-career-dedicated])'), selector.trim().slice(0, 80));
  }
  for (const part of ['.header-bar', '#ribbonContainer', '.status-bar', '.chat-panel', '.tool-view-header']) assert.ok(css.includes(scope + ' ' + part), part);
  assert.equal(/ \.chat-panel(?![.\w-])/.test(css), true, 'the retired rail yields to the shared Career assistant');
  assert.equal(css.includes('zen-mode'), false, 'no class is left on the cockpit that would outlive the Career page');
  assert.equal(/jarvis|orb/i.test(css), false, 'the floating assistant stays');
});

test('a name is the person\'s first name, from either shape the kernel answers', () => {
  assert.equal(frame.firstName({ displayName: 'Ada Lovelace' }), 'Ada');
  assert.equal(frame.firstName({ user: { name: 'Grace Hopper' } }), 'Grace');
  assert.equal(frame.firstName(null), '');
});

test('the shipped routes serve the home page, uncached, and it is bound to app.open', () => {
  const { modules } = loadCompiledModules({ surface: 'routes/career-surface-routes.js' });
  const routes = new Map();
  modules.surface.registerCareerSurfaceRoutes({ get: (route, handler) => routes.set(route, handler) });
  let file, cache;
  routes.get('/home')({ query: {} }, { setHeader: (name, value) => { if (name === 'Cache-Control') cache = value; }, sendFile: (value) => { file = value; } });
  assert.ok(file.endsWith(join('tools', 'career-home.html')));
  assert.match(cache, /no-store/);
  const catalog = readFileSync(resolve(here, '..', 'authorization.yaml'), 'utf8');
  assert.match(catalog, /- \{ id: home-ui, method: GET, path: \/home, allOf: \[app\.open\] \}/);
  assert.match(readFileSync(resolve(here, '..', 'src-routes', 'career-surface-routes.ts'), 'utf8'), /router\.get\('\/home', createCareerToolFileHandler\('career-home\.html'\)\)/);
});

/** Career's phone app has its own complete shell and bottom bar; it is not a tile and is opened by its own address. */
const OWN_SHELL = ['career-mobile.html'];

test('every Career page loads the frame once, in its head, after its theme, and keeps its change log a comment', () => {
  const pages = readdirSync(tools).filter((file) => file.endsWith('.html'));
  assert.ok(pages.length >= 18);
  for (const file of pages) {
    const html = readFileSync(join(tools, file), 'utf8'), head = html.slice(0, html.indexOf('</head>'));
    const scripts = html.split('src="/api/career-hunter/static/career-frame.js"').length - 1;
    if (OWN_SHELL.includes(file)) { assert.equal(scripts, 0, file); continue; }
    assert.equal(scripts, 1, `${file} loads the frame once`);
    assert.ok(head.includes('src="/api/career-hunter/static/career-frame.js"'), `${file} loads it in its head`);
    assert.ok(head.includes('href="/api/career-hunter/static/career-frame.css"'), `${file} loads the frame's stylesheet in its head`);
    assert.equal(/<script[^>]*career-frame\.js[^>]*\b(defer|async)\b/.test(html), false, `${file} runs the frame before first paint, so the skin never flashes`);
    assert.match(html, /<html\b[^>]*\bdata-career-surface=/, `${file} names its surface`);
    const body = html.slice(html.search(/<body\b/));
    assert.equal(/\d+ \| maintainer@emeraldcoastsystemsgroup\.com \|/.test(body.replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '')), false, `${file} shows no change-log line as text`);
    const uncommented = html.replace(/<!--[\s\S]*?-->/g, '');
    assert.equal(uncommented.slice(0, uncommented.search(/<html\b/)).replace(/<!doctype html>/i, '').trim(), '', `${file} has only comments before <html>`);
  }
});

test('every script a Career page loads parses, so a change-log line added after its comment closed fails here by name', () => {
  const scripts = readdirSync(tools).filter((file) => file.endsWith('.js'));
  assert.ok(scripts.length >= 10);
  for (const file of scripts) assert.doesNotThrow(() => new Script(readFileSync(join(tools, file), 'utf8'), { filename: file }), `${file} parses`);
});
