
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';

interface FinancePagesContext {
  appPackageDir?: string;
}

/** A page's short name: `transactions` serves tools/finance-transactions.html. */
const PAGE_NAME = /^[a-z][a-z0-9-]{0,39}$/;
/** A frame file: a stylesheet, script or mark of this package whose name starts with finance-. */
const STATIC_NAME = /^finance-[a-z0-9-]{1,40}\.(css|js|svg)$/;
const CONTENT_TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'application/javascript; charset=utf-8',
  svg: 'image/svg+xml',
};

/**
 * @description Read one file of the package's tools directory, refusing anything that resolves outside it.
 * @param toolsDir The package's tools directory.
 * @param fileName A file name already matched against a closed pattern.
 * @returns The file's bytes, or null when it is absent, not a regular file, or outside the directory.
 */
function readToolFile(toolsDir: string, fileName: string): Buffer | null {
  try {
    const root = fs.realpathSync(toolsDir);
    const resolved = fs.realpathSync(path.join(root, fileName));
    const relative = path.relative(root, resolved);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || !fs.statSync(resolved).isFile()) return null;
    return fs.readFileSync(resolved);
  } catch {
    return null;
  }
}

/**
 * @description Answer one tools file, or 404 in words when there is none by that name.
 * @param res The response.
 * @param toolsDir The package's tools directory.
 * @param fileName A file name already matched against a closed pattern, or an empty string for a refused name.
 * @returns Nothing.
 */
function sendToolFile(res: Response, toolsDir: string, fileName: string): void {
  const bytes = fileName ? readToolFile(toolsDir, fileName) : null;
  if (!bytes) {
    res.status(404).type('text/plain; charset=utf-8').send('Not found');
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).type(CONTENT_TYPES[fileName.slice(fileName.lastIndexOf('.') + 1)]).send(bytes);
}

/**
 * @description Finance's page routes: its own pages by name and the files of its page frame. Pages hold no data; each
 * reads the signed-in person's own records from Finance's other routes in the browser.
 * @param ctx The package context; `appPackageDir` is where the package is installed.
 * @returns The router, mounted at /api/finance/p.
 */
export function createFinancePagesRoutes(ctx: FinancePagesContext): Router {
  const router = Router();
  const toolsDir = path.join(ctx?.appPackageDir || process.env.OSHAL_APP_PACKAGE_DIR || path.resolve(__dirname, '..'), 'tools');

  router.get('/static/:file', (req: Request, res: Response) => {
    const file = String(req.params.file || '');
    sendToolFile(res, toolsDir, STATIC_NAME.test(file) ? file : '');
  });

  router.get('/:page', (req: Request, res: Response) => {
    const page = String(req.params.page || '');
    sendToolFile(res, toolsDir, PAGE_NAME.test(page) ? `finance-${page}.html` : '');
  });

  return router;
}
