/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.34 (CATALOG-CAREER-WORKER-CONFIG-DOWNLOAD-005: inside the cockpit Create and connect worker said to install the downloaded configuration, no file arrived, and each press left one more offline registration bound to the Career bot): the worker's private configuration, which carries the computer's device credential, kept so the browser can save it from Career's own link and for no longer. It is kept in the signed-in person's own folder (mode 0600) beside the registration it belongs to; its link names no secret (GET /worker-setup/config, the same address for everyone, answering only the caller's own); it answers for three minutes after it was made and never once the page said the browser was handed it, when the credential is dropped from the file and only the registration's id stays, so the next press removes that registration before it makes a new one. No log line or answer but the download itself carries the credential.
 */
'use strict';
const path = require('node:path');

/** The person's worker setup record, how long its configuration answers, and the largest credential. */
const FILE = 'worker-setup.json';
const ANSWERS_MS = 3 * 60 * 1000;
const KEYS = ['version', 'kernelUrl', 'nodeId', 'deviceToken', 'botId', 'owner', 'tenant'];
const ID = /^[A-Za-z0-9_.:-]{1,128}$/;

const refuse = (message, status = 400) => Object.assign(new Error(message), { status });

/**
 * @description The configuration the local worker installer reads, exactly its fields and nothing else.
 * @param {*} value - What the page made from its registration.
 * @param {string} origin - This installation's address, as the page sees it.
 * @returns {object} The configuration.
 */
function configOf(value, origin) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw refuse('Give the worker configuration.');
  const keys = Object.keys(value);
  if (keys.length !== KEYS.length || keys.some((key) => !KEYS.includes(key))) throw refuse('The worker configuration has fields it should not.');
  if (value.version !== 1) throw refuse('The worker configuration is not version 1.');
  if (typeof value.kernelUrl !== 'string' || !/^https?:\/\/[^\s/?#]+$/.test(value.kernelUrl) || (origin && value.kernelUrl !== origin)) {
    throw refuse('The worker configuration names another installation.');
  }
  for (const key of ['nodeId', 'botId', 'owner', 'tenant']) if (typeof value[key] !== 'string' || !ID.test(value[key])) throw refuse(`The worker configuration's ${key} is not valid.`);
  if (typeof value.deviceToken !== 'string' || !/^[\x21-\x7e]{16,4096}$/.test(value.deviceToken)) throw refuse('The worker configuration holds no valid credential.');
  return Object.fromEntries(KEYS.map((key) => [key, value[key]]));
}

/** @description The person's record as it is on disk, or null. */
function load(fs, dir) {
  try {
    const value = JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8'));
    return value && typeof value === 'object' && typeof value.nodeId === 'string' ? value : null;
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
    throw error;
  }
}

/** @description Write the record whole, readable by its owner only. */
function save(fs, dir, record) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, FILE), temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(record) + '\n', { mode: 0o600 });
  fs.renameSync(temp, file);
}

/**
 * @description The registration Career made for the person last, without its credential: the page removes it before a new one.
 * @returns {{nodeId:string, at:string, handed:boolean}|null} The registration, or null.
 */
function pending(fs, dir) {
  const record = load(fs, dir);
  return record ? { nodeId: record.nodeId, at: record.at, handed: Boolean(record.handedAt) } : null;
}

/** @description Keep a new registration's configuration for the browser to save; it replaces the record of the one before. */
function keep(fs, dir, value, origin, now) {
  const config = configOf(value, origin);
  save(fs, dir, { nodeId: config.nodeId, at: new Date(now).toISOString(), config });
  return { nodeId: config.nodeId };
}

/** @description The configuration while it answers: made under three minutes ago and not yet handed over; else null. */
function config(fs, dir, now) {
  const record = load(fs, dir);
  if (!record || !record.config || record.handedAt || !(now - Date.parse(record.at) < ANSWERS_MS)) return null;
  return record.config;
}

/** @description The page handed the browser the file: drop the credential and keep only the registration's id. */
function handed(fs, dir, now) {
  const record = load(fs, dir);
  if (!record) return false;
  save(fs, dir, { nodeId: record.nodeId, at: record.at, handedAt: new Date(now).toISOString() });
  return true;
}

/** @description Forget the record of a registration the page removed (a press that could not deliver its file). */
function forget(fs, dir, nodeId) {
  const record = load(fs, dir);
  if (record && record.nodeId === nodeId) fs.rmSync(path.join(dir, FILE), { force: true });
}

module.exports = { FILE, ANSWERS_MS, configOf, pending, keep, config, handed, forget };
