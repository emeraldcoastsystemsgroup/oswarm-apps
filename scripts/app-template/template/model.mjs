import { randomUUID } from 'node:crypto';
import config from '../config.mjs';

const DAY = 86_400_000;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const own = (record, actor) => record?.owner === actor.id && record?.tenant === actor.tenant;
export class PlantError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}
export function admittedPerson(principal) {
  if (!principal || typeof principal.id !== 'string' || !principal.id ||
      typeof principal.tenant !== 'string' || !principal.tenant || principal.state !== 'active' ||
      !['person', 'root'].includes(principal.kind)) throw new PlantError(403, 'person_required');
  return principal;
}
function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const millis = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(millis) && new Date(millis).toISOString().slice(0, 10) === value;
}
function exactObject(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !keys.includes(key))) throw new PlantError(400, 'invalid_input');
}
const interval = value => Number.isInteger(value) && value >= 1 && value <= 365;

/** The host binds each query/put to this request's admitted person and package namespace. */
export function createPlantService(ctx, { today = () => new Date().toISOString().slice(0, 10), id = randomUUID } = {}) {
  if (typeof ctx?.store?.query !== 'function' || typeof ctx?.store?.put !== 'function') {
    throw new Error('admitted private store required');
  }
  const currentDate = () => {
    const value = today();
    if (!date(value)) throw new Error('invalid host date');
    return value;
  };
  async function list(principal) {
    const actor = admittedPerson(principal);
    const now = currentDate();
    const [records, events] = await Promise.all([ctx.store.query('plants'), ctx.store.query('waterings')]);
    if (!Array.isArray(records) || !Array.isArray(events)) throw new Error('invalid private store');
    const plants = records.filter(row => own(row, actor)).map(row => {
      if (!ID.test(row.id) || typeof row.name !== 'string' || !row.name.trim() || row.name.length > 80 ||
          !interval(row.intervalDays) || (row.initialWateredOn !== null && !date(row.initialWateredOn))) {
        throw new Error('invalid stored plant');
      }
      const wateredOn = new Set(row.initialWateredOn ? [row.initialWateredOn] : []);
      for (const event of events.filter(item => own(item, actor) && item.plantId === row.id)) {
        if (!date(event.date) || event.id !== `${row.id}:${event.date}`) throw new Error('invalid stored watering');
        wateredOn.add(event.date);
      }
      const history = [...wateredOn].sort();
      const lastWateredOn = history.at(-1) || null;
      const dueOn = lastWateredOn
        ? new Date(Date.parse(`${lastWateredOn}T00:00:00.000Z`) + row.intervalDays * DAY).toISOString().slice(0, 10)
        : null;
      return { id: row.id, name: row.name, intervalDays: row.intervalDays, wateredOn: history,
        lastWateredOn, dueOn, due: dueOn === null || dueOn <= now };
    }).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    return { today: now, plants };
  }
  async function add(principal, input) {
    const actor = admittedPerson(principal);
    exactObject(input, ['name', 'intervalDays', 'lastWateredOn']);
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const intervalDays = input.intervalDays === undefined ? config.defaultIntervalDays : input.intervalDays;
    const initialWateredOn = input.lastWateredOn === undefined ? null : input.lastWateredOn;
    if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name) || !interval(intervalDays) ||
        (input.lastWateredOn !== undefined && (!date(initialWateredOn) || initialWateredOn > currentDate()))) {
      throw new PlantError(400, 'invalid_plant');
    }
    const plantId = id();
    if (!ID.test(plantId)) throw new Error('invalid host identifier');
    await ctx.store.put('plants', plantId, { id: plantId, owner: actor.id, tenant: actor.tenant,
      name, intervalDays, initialWateredOn });
    return { id: plantId };
  }
  async function water(principal, input) {
    const actor = admittedPerson(principal);
    exactObject(input, ['plantId']);
    if (typeof input.plantId !== 'string' || !ID.test(input.plantId)) throw new PlantError(400, 'invalid_plant_id');
    const state = await list(actor);
    const plant = state.plants.find(row => row.id === input.plantId);
    if (!plant) throw new PlantError(404, 'plant_not_found');
    const eventId = `${plant.id}:${state.today}`;
    if (!plant.wateredOn.includes(state.today)) {
      await ctx.store.put('waterings', eventId, { id: eventId, owner: actor.id, tenant: actor.tenant,
        plantId: plant.id, date: state.today });
    }
    return { plantId: plant.id, wateredOn: state.today };
  }
  return { list, add, water };
}
