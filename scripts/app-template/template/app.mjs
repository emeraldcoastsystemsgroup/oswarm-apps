import { createRequire } from 'node:module';
import { createPlantHandlers } from './handlers.mjs';
const require = createRequire(import.meta.url);
const express = require('express');

export function createPlantRoutes(ctx) {
  const router = express.Router();
  const handlers = createPlantHandlers(ctx);
  router.use(express.json({ limit: '4kb' }));
  router.get('/', handlers.app);
  router.get('/app', handlers.app);
  router.get('/plants', handlers.list);
  router.get('/due', handlers.due);
  router.post('/plants', handlers.add);
  router.post('/water', handlers.water);
  return router;
}
