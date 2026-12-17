import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const impl = require('./audio-routes.js');

export function createAudioRoutes(ctx) {
  return impl.createAudioRoutes(ctx);
}
