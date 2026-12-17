import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const framework = process.env.OSHAL_FRAMEWORK || path.resolve(here, '../../oshal');

export default {
  resolve: {
    alias: [
      { find: /^@\//, replacement: path.join(framework, 'src') + '/' },
      { find: /^express$/, replacement: path.join(framework, 'node_modules/express/index.js') },
      { find: /^js-yaml$/, replacement: path.join(framework, 'node_modules/js-yaml/index.js') },
      { find: /^acorn$/, replacement: path.join(framework, 'node_modules/acorn/dist/acorn.mjs') },
      { find: /^\.\/(trading-archive-quotes|trading-paper-routes)$/, replacement: path.join(here, 'routes') + '/$1.js' },
      { find: /^\.\/paper\/([a-z-]+)$/, replacement: path.join(here, 'routes', 'paper') + '/$1.js' },
    ],
  },
  test: { include: ['tests/**/*.spec.ts'], environment: 'node', globals: true },
};
