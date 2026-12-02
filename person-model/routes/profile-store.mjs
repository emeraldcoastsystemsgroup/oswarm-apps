/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Keep profile and card data in the caller's kernel store and import the legacy file only for the installation root.
 */
import fs from 'node:fs';
import path from 'node:path';

const COLLECTION = 'profile-cards';
const RECORD = 'profile-v1';
const LEGACY_NAME = 'person-model-cards.json';
const MAX_LEGACY_BYTES = 512 * 1024;

export function ownProfileActor(req) {
  const actor = req.principal;
  if (!actor?.id || !actor.tenant || actor.state !== 'active' || !['person', 'root'].includes(actor.kind)) return null;
  return actor;
}

export function emptyProfile() {
  return {
    selfProfile: { profileId: 'self-profile', fullName: '', address: '', email: '', phone: '', role: '',
      organization: '', clearance: '', education: '', continuousLearningEnabled: true, updatedAt: null, facts: [] },
    cards: [],
  };
}

function validState(value) {
  return value?.selfProfile && Array.isArray(value.selfProfile.facts) && Array.isArray(value.cards);
}

function legacyFile(ctx) {
  const directory = ctx.dataDir || process.env.OSHAL_PACKAGE_DATA_DIR;
  return directory && path.isAbsolute(directory) ? path.join(directory, LEGACY_NAME) : null;
}

function fileMetadata(file) {
  return file ? fs.lstatSync(file, { throwIfNoEntry: false }) : null;
}

function readLegacy(file) {
  const metadata = fileMetadata(file);
  if (!metadata) return null;
  if (!metadata.isFile() || metadata.size > MAX_LEGACY_BYTES) throw new Error('Unsupported legacy profile file');
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const bytes = Buffer.alloc(MAX_LEGACY_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const gained = fs.readSync(fd, bytes, length, bytes.length - length, null);
      if (gained === 0) break;
      length += gained;
    }
    if (length > MAX_LEGACY_BYTES) throw new Error('Legacy profile is too large');
    const value = JSON.parse(bytes.toString('utf8', 0, length));
    if (!validState(value)) throw new Error('Unsupported legacy profile record');
    return { selfProfile: value.selfProfile, cards: value.cards };
  } finally {
    fs.closeSync(fd);
  }
}

/** The native host resolves store calls against the current admitted person on every request. */
export function createProfileStore(ctx) {
  const file = legacyFile(ctx);
  const writes = new Map();
  return {
    async own() {
      const records = await ctx.store.query(COLLECTION);
      const state = records.find(record => record?.id === RECORD);
      if (state && !validState(state)) throw new Error('Invalid private profile record');
      return state && { selfProfile: state.selfProfile, cards: state.cards };
    },
    put(state) {
      return ctx.store.put(COLLECTION, RECORD, { ...state, id: RECORD });
    },
    legacyAvailable(actor) {
      return actor.kind === 'root' && Boolean(fileMetadata(file));
    },
    legacy(actor) {
      return actor.kind === 'root' ? readLegacy(file) : null;
    },
    async serialize(actor, operation) {
      const key = `${actor.tenant}/${actor.id}`;
      const pending = writes.get(key) || Promise.resolve();
      const current = pending.then(operation, operation);
      writes.set(key, current);
      try {
        return await current;
      } finally {
        if (writes.get(key) === current) writes.delete(key);
      }
    },
  };
}
