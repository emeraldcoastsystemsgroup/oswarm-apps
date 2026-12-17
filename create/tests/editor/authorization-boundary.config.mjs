import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const core = process.env.OSHAL_CORE_ROOT;
if (!core) throw new Error('OSHAL_CORE_ROOT must name the core checkout');
const dependencies = resolve(core, 'node_modules');
export default {
  root: dirname(fileURLToPath(import.meta.url)),
  resolve: { alias: { '@': resolve(core, 'src'),
    ...Object.fromEntries(['express', 'multer', 'sharp', 'js-yaml'].map(name => [name, resolve(dependencies, name)])),
    vitest: resolve(dependencies, 'vitest/dist/index.js'),
  } },
  test: { include: ['authorization-boundary.spec.ts', 'project-concurrency.spec.ts', 'brand-authorization.spec.ts'], environment: 'node', testTimeout: 15000, hookTimeout: 30000 },
};
