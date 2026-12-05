/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.2: real-Chromium proof that Career clicks and reloads inside Midnight Cockpit and Native /admin keep Career's light frame without flashing dark shell chrome, navigate cleanly through app-navigate without unneeded full reloads, clear data-career-dedicated on leaving to Portrait Studio or Workspace, skip #sheet double-rendering on My résumé load, and force AI Office (#officeFrame) into Career's light look against a midnight host.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { DESKTOP, ORIGIN, playwright, tools } from './helpers/ux-page.mjs';

const Office = createRequire(import.meta.url)('../tools/career-resume-office.js');
let browser;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

const RIBBON = [
  ['home', 'Home', 'home'],
  ['search', 'Find jobs', 'search-ui'],
  ['board', 'My jobs', 'board-native'],
  ['resume-studio', 'My résumé', 'resume-studio'],
  ['recruiters', 'Recruiters', 'recruiters-ui'],
  ['settings', 'Settings', 'settings'],
].map(([id, label, view]) => ({
  id: 'tool-career-hunter--career-' + id, label, section: 'top',
  toolUi: { iframeUrl: '/api/career-hunter/' + view, visibilityToolName: 'career-' + id },
}));

const SHARED_CSS = `
  html[data-theme="midnight"] { --bg-primary:#0f1216; --bg-secondary:#161b22; --text-primary:#eef2f7; --ds-page:#0f1216; --ds-surface:#161b22; --ds-ink:#eef2f7; }
  html[data-theme="light-blue"] { --bg-primary:#f3f5f8; --bg-secondary:#ffffff; --text-primary:#14202e; --ds-page:#f3f5f8; --ds-surface:#ffffff; --ds-ink:#14202e; }
`;
const SHARED_THEME_JS = `(function(){function sync(){var t='light-blue',w=window;try{while(w.parent&&w.parent!==w){w=w.parent;var d=w.document.documentElement.getAttribute('data-theme');if(d){t=d;break;}}}catch(_){}document.documentElement.setAttribute('data-theme',t);}sync();})();`;
const COCKPIT_HTML = (src) => `<!doctype html><html data-theme="midnight"><head><style>
  html,body{margin:0;height:100%;background:#0f1216;color:#eef2f7}.header-bar,#ribbonContainer,.tool-view-header,.status-bar{display:block;background:#0f1216}
  .cockpit-body{display:flex;height:100%}.main-content,.tool-view-container{width:100%;height:100%;background:#0f1216}iframe{width:100%;height:100%;border:0}
</style></head><body><div class="header-bar">Top</div><div id="ribbonContainer">Rail</div>
<div class="cockpit-body"><div class="main-content"><div class="tool-view-header">Bar</div>
<div class="tool-view-container"><iframe src="${src}"></iframe></div></div></div><div class="status-bar">Status</div>
<script>
window.__nav=[];window.__swap=(url)=>{document.querySelector('.tool-view-container').innerHTML='<iframe src="'+url+'"></iframe>';};
window.addEventListener('message',(e)=>{if(e.data?.type==='app-navigate'){window.__nav.push(e.data);const f=RIBBON.find(x=>x.id==='tool-'+e.data.tool);if(f)window.__swap(f.toolUi.iframeUrl+(e.data.query?'?'+e.data.query:''));}});
const RIBBON=${JSON.stringify(RIBBON)};
</script></body></html>`;
const NATIVE_HTML = (src) => `<!doctype html><html data-theme="midnight"><head><style>
  html,body{margin:0;height:100%;background:#0f1216;color:#eef2f7}#active-app-tools{display:flex;background:#0f1216}
  #surface-viewer-card{width:100%;height:100%;background:#0f1216}iframe{width:100%;height:100%;border:0}
</style></head><body><div id="active-app-tools">Tools</div><div id="surface-viewer-card"><iframe id="active-app-frame" src="${src}"></iframe></div>
<script>window.__nav=[];window.addEventListener('message',(e)=>{if(e.data?.type==='app-navigate')window.__nav.push(e.data);});</script></body></html>`;
const OFFICE_HTML = `<!doctype html><html lang="en" data-theme="light-blue"><head><link rel="stylesheet" href="/shared/ui/css/surface-themes.css"><script src="/shared/ui/js/surface-theme.js"></script><style>body{margin:0;background:var(--ds-page);color:var(--ds-ink)}</style></head><body><main id="document-canvas">Editor</main></body></html>`;

function masterDocPayload() {
  return {
    revision: 'a'.repeat(64),
    resume: { headline: 'Principal Engineer', summary: 'Systems builder.', experience: [{ id: 'm1', title: 'Principal Engineer', org: 'Northwind', span: '2020 – Present', bullets: ['Built enterprise services.'] }], skills: ['Java'] },
    cover: {}, meta: { master: true, name: 'Ada' },
  };
}

function officeDocPayload() {
  const m = masterDocPayload();
  return { id: 'doc-1', title: Office.TITLE, kind: 'docx', revision: 1, model: Office.resumeToModel(m.resume, m.meta, m.revision) };
}

async function mountRoutes(context, state = {}) {
  await context.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url()), p = url.pathname;
    if (p === '/cockpit/') return route.fulfill({ status: 200, contentType: 'text/html', body: COCKPIT_HTML(state.cockpitSrc || '/api/career-hunter/home') });
    if (p === '/admin') return route.fulfill({ status: 200, contentType: 'text/html', body: NATIVE_HTML('/api/career-hunter/home') });
    if (p === '/api/career-hunter/home') return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-home.html')) });
    if (p === '/api/career-hunter/settings') return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-settings.html')) });
    if (p === '/api/career-hunter/answers-to-review-ui') return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-answers-review.html')) });
    if (p === '/api/career-hunter/resume-studio') return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-resume-studio.html')) });
    if (p === '/api/career-hunter/downloads-ui' || p === '/api/career-hunter/board-native' || p === '/api/career-hunter/search-ui') {
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html data-career-surface="stub"><head><link rel="stylesheet" href="/api/career-hunter/static/career-frame.css"><script src="/api/career-hunter/static/career-frame.js"></script></head><body>Stub</body></html>' });
    }
    if (p === '/api/portrait-studio/app') return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><body>Portrait Studio</body></html>' });
    const asset = p.match(/^\/api\/career-hunter\/static\/([\w.-]+)$/);
    if (asset && existsSync(join(tools, asset[1]))) return route.fulfill({ status: 200, contentType: asset[1].endsWith('.css') ? 'text/css' : 'application/javascript', body: readFileSync(join(tools, asset[1])) });
    if (p === '/shared/ui/css/surface-themes.css') return route.fulfill({ status: 200, contentType: 'text/css', body: SHARED_CSS });
    if (p === '/shared/ui/js/surface-theme.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: SHARED_THEME_JS });
    if (p === '/shared/ui/js/document-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export async function beginDocumentHandoff(){return {};}export async function refreshOpenDocument(){}' });
    if (p === '/api/ui/profile') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ profile: { ribbon: { items: RIBBON } } }) });
    if (p === '/api/auth/user') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ displayName: 'Ada' }) });
    if (p === '/api/presentations/editor/app') return route.fulfill({ status: 200, contentType: 'text/html', body: OFFICE_HTML });
    if (p === '/api/presentations/editor/documents' && route.request().method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ documents: [officeDocPayload()] }) });
    }
    if (p === '/api/presentations/editor/documents/doc-1') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ document: officeDocPayload() }) });
    }
    if (p === '/api/career-hunter/resume/doc') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(masterDocPayload()) });
    if (p === '/api/career-hunter/resume/state') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ hasResume: true, indexing: false }) });
    if (p === '/api/career-hunter/jobs') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ jobs: [] }) });
    if (p === '/api/career-hunter/answers/queue') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ codes: [], written: [], plain: [], automatic: [], skipped: [] }) });
    if (p === '/api/career-hunter/jobs/stats') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ stages: { saved: 2, applied: 1 }, picks: 0 }) });
    if (p === '/api/career-hunter/run/refresh') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ refreshMode: 'installation-managed', observationAvailable: true, status: 'idle', running: false, lastOk: true, manualRefreshAvailable: false }) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
}

test('Midnight Cockpit stays hidden with #f3f5f8 across Career clicks and reloads, returning cleanly on leave or borrow', async () => {
  const context = await browser.newContext(DESKTOP);
  await mountRoutes(context);
  const page = await context.newPage();
  try {
    await page.goto(`${ORIGIN}/cockpit/?app=intelligent-career`, { waitUntil: 'load' });
    await page.waitForSelector('.tool-view-container > iframe[data-career-dedicated]');
    await page.waitForFunction(() => window.__careerDedicatedObserverRealm === 'host');
    await page.evaluate(() => {
      window.__darkFlickers = [];
      const sample = () => {
        const ribbon = document.getElementById('ribbonContainer'), container = document.querySelector('.tool-view-container'), frame = container?.querySelector('iframe');
        if (!frame || !frame.hasAttribute('data-career-dedicated') || getComputedStyle(ribbon).display !== 'none' || getComputedStyle(container).backgroundColor !== 'rgb(243, 245, 248)') {
          window.__darkFlickers.push({ dedicated: Boolean(frame?.hasAttribute('data-career-dedicated')), ribbon: getComputedStyle(ribbon).display, bg: getComputedStyle(container).backgroundColor });
        }
      };
      new MutationObserver(sample).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-career-dedicated'] });
    });
    await page.frameLocator('.tool-view-container > iframe').locator('.cf-more-desk > summary').click();
    await page.frameLocator('.tool-view-container > iframe').locator('.cf-more-desk a[data-cf-view="settings"]').click();
    await page.waitForSelector('.tool-view-container > iframe[src*="/api/career-hunter/settings"]');
    assert.equal(await page.frameLocator('.tool-view-container > iframe').locator('#savedAnswersLink').getAttribute('data-career-tool'), null);
    await page.frameLocator('.tool-view-container > iframe').locator('.settings-home a[href="#refresh"][data-open="refresh"]').click();
    await page.frameLocator('.tool-view-container > iframe').locator('a[data-career-tool="career-board"]').click();
    await page.waitForSelector('.tool-view-container > iframe[src*="/api/career-hunter/board-native"]');
    assert.equal(await page.evaluate(() => window.__nav.at(-1).tool), 'career-hunter--career-board');
    await page.frameLocator('.tool-view-container > iframe').locator(':root').evaluate(() => { location.href = '/api/career-hunter/answers-to-review-ui'; });
    await page.frameLocator('.tool-view-container > iframe').locator('#empty a[data-career-tool="career-board"]').waitFor({ state: 'attached' });
    await page.frameLocator('.tool-view-container > iframe').locator('#empty a[data-career-tool="career-board"]').click();
    await page.waitForSelector('.tool-view-container > iframe[src*="view=didnt-go-through"]');
    assert.deepEqual(await page.evaluate(() => window.__darkFlickers), [], 'zero dark chrome flickers across app-navigate and full reload');
    await page.evaluate(() => window.__swap('/api/portrait-studio/app'));
    await page.waitForFunction(() => document.querySelectorAll('iframe[data-career-dedicated]').length === 0 && getComputedStyle(document.getElementById('ribbonContainer')).display === 'block');
    await page.goto(`${ORIGIN}/cockpit/?app=workspace`, { waitUntil: 'load' });
    await page.evaluate(() => window.__swap('/api/career-hunter/downloads-ui'));
    await page.frameLocator('.tool-view-container > iframe').locator('body').waitFor();
    assert.equal(await page.locator('iframe[data-career-dedicated]').count(), 0);
  } finally { await context.close(); }
});

test('Native /admin portal routes Career Home clicks via app-navigate and strips dedication when switching to Portrait Studio', async () => {
  const context = await browser.newContext(DESKTOP);
  await mountRoutes(context);
  const page = await context.newPage();
  try {
    await page.goto(`${ORIGIN}/admin?app=career-hunter`, { waitUntil: 'load' });
    await page.waitForSelector('#active-app-frame[data-career-dedicated]');
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('active-app-tools')).display), 'none');
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('surface-viewer-card')).backgroundColor), 'rgb(243, 245, 248)');
    const f = page.frameLocator('#active-app-frame');
    await f.locator('#find input#q').fill('staff engineer');
    await f.locator('#find button[type="submit"]').click();
    await page.waitForFunction(() => window.__nav.length === 1 && window.__nav[0].tool === 'career-hunter--career-search');
    await page.evaluate(() => { document.getElementById('active-app-frame').setAttribute('src', '/api/portrait-studio/app'); });
    await page.waitForFunction(() => !document.getElementById('active-app-frame').hasAttribute('data-career-dedicated') && getComputedStyle(document.getElementById('active-app-tools')).display !== 'none');
  } finally { await context.close(); }
});

test('My résumé skips classic #sheet render before AI Office opens and keeps #officeFrame light inside Midnight Cockpit', async () => {
  const context = await browser.newContext(DESKTOP);
  await mountRoutes(context, { cockpitSrc: '/api/career-hunter/resume-studio?id=master' });
  const page = await context.newPage();
  try {
    await page.addInitScript(() => {
      if (location.pathname !== '/api/career-hunter/resume-studio') return;
      window.__sheetFlashed = false;
      new MutationObserver(() => {
        const s = document.getElementById('sheet');
        if (s && (!s.hidden || s.querySelector('h1'))) window.__sheetFlashed = true;
      }).observe(document.documentElement, { childList: true, subtree: true, attributes: true });
    });
    await page.goto(`${ORIGIN}/cockpit/?app=intelligent-career`, { waitUntil: 'load' });
    const studio = page.frameLocator('.tool-view-container > iframe');
    await studio.locator('#officeFrame').waitFor({ state: 'attached' });
    const office = studio.frameLocator('#officeFrame');
    await office.locator('html[data-career-frame="office"][data-theme="light-blue"]').waitFor();
    assert.equal(await studio.locator(':root').evaluate(() => window.__sheetFlashed), false, 'classic #sheet never rendered before AI Office opened');
    const paint = await office.locator('body').evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color, skin: Boolean(document.getElementById('career-frame-office-skin')) }));
    assert.equal(paint.skin, true);
    assert.equal(paint.bg, 'rgb(243, 245, 248)');
    assert.equal(paint.color, 'rgb(15, 27, 45)');
  } finally { await context.close(); }
});
