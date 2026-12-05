/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Open the REAL editor screen served by the real compiled Video routes over a disposable PostgreSQL, with the core's real shared theme code, in real Chromium. Every request that leaves the loopback origin is refused and recorded; the named fixture prober and encoder stand in for ffprobe and FFmpeg (real FFmpeg is proved in video-edit-export.test.mjs).
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Serve kernel shared document handoff code beside the actual editor routes in browser proofs.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | A proof may open the editor as a touch phone (options.device: isMobile, hasTouch, deviceScaleFactor).
 * 4 | maintainer@emeraldcoastsystemsgroup.com | A proof may add its own routes after the shared assets (options.extend): the concierge proof serves the kernel's one chat window there (kernel 00c62f98 made the editor's concierge pane frame it), from the same loopback server.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Run the original-file handoff with the production probe and encoder.
 */
import { resolve } from 'node:path';
import { express, requireCore, packageRoot, startApi, fixtureEncoder, loadCompiled } from './video-editor.fixture.mjs';

export const { chromium } = requireCore('playwright');
export const PALETTES = ['midnight', 'daylight', 'ocean', 'sakura', 'forest', 'gray', 'black', 'light-blue', 'aurora', 'graphite', 'amber', 'workspace'];

/** @description Add the core's shared theme stylesheet, bootstrap and palette files; nothing else from core is served. */
function sharedAssets(app) {
  const platform = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(packageRoot, '../../oshal-kernel/platform'));
  app.use('/shared/ui/css', express.static(resolve(platform, 'src/shared/ui/css')));
  app.use('/shared/ui/js', express.static(resolve(platform, 'src/shared/ui/js')));
  app.use('/cockpit/css/themes', express.static(resolve(platform, 'src/pages/cockpit/css/themes')));
}

/**
 * @description Start the editor on loopback and open it in a fresh browser context.
 * @param {object} t Test context. @param {object} browser Chromium. @param {object} database Postgres fixture. @param {object} options denied, viewport, theme, extend (more routes after the shared assets).
 * @returns {Promise<object>} page, api, encoder, errors, external and requests.
 */
export async function openEditor(t, browser, database, options = {}) {
  const encoder = fixtureEncoder();
  const probe = options.realMedia ? loadCompiled('video-editor-media.js').probeWithFfprobe : undefined;
  const adapter = options.realMedia ? loadCompiled('video-edit-ffmpeg-adapter.js') : undefined;
  const api = await startApi(t, database.pool, {
    denied: options.denied, prober: probe,
    exports: adapter ? { encoder: adapter.spawnEncoder, prober: adapter.probeOutput } : encoder,
    extend: app => { sharedAssets(app); options.extend?.(app); },
  });
  const context = await browser.newContext({ viewport: options.viewport ?? { width: 1440, height: 1000 }, ...(options.device ?? {}) });
  const errors = [], external = [], requests = [];
  t.after(async () => { await context.close(); });
  await context.addInitScript(theme => { try { if (!localStorage.getItem('cockpit-theme')) localStorage.setItem('cockpit-theme', theme); } catch { /* storage off */ } }, options.theme ?? 'workspace');
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== api.origin) { external.push(url.href); return route.abort(); }
    requests.push(`${route.request().method()} ${url.pathname}`); return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${api.origin}/api/video/editor${options.query ?? ''}`, { waitUntil: 'domcontentloaded' });
  await page.locator('html[data-editor-ready="true"]').waitFor();
  return { page, context, api, encoder, errors, external, requests };
}
