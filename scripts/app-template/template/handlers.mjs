import { admittedPerson, createPlantService, PlantError } from './model.mjs';
import { html } from './surface.mjs';

export function createPlantHandlers(ctx, options) {
  const plants = createPlantService(ctx, options);
  const owned = operation => async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const actor = admittedPerson(req.principal);
      if (Object.keys(req.query || {}).length) throw new PlantError(400, 'invalid_query');
      return await operation(req, res, actor);
    } catch (error) {
      return res.status(error instanceof PlantError ? error.status : 503)
        .json({ error: error instanceof PlantError ? error.code : 'private_store_unavailable' });
    }
  };
  return {
    app: owned(async (_req, res) => res.type('text/html; charset=utf-8').send(html)),
    list: owned(async (_req, res, actor) => res.json(await plants.list(actor))),
    due: owned(async (_req, res, actor) => {
      const state = await plants.list(actor);
      return res.json({ ...state, plants: state.plants.filter(row => row.due) });
    }),
    add: owned(async (req, res, actor) => res.status(201).json(await plants.add(actor, req.body))),
    water: owned(async (req, res, actor) => res.json(await plants.water(actor, req.body))),
  };
}
