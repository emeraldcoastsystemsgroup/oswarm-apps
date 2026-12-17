#!/usr/bin/env node
/*
 *
 *   Mirrors the vids app's oshal-vids.js: a CLI tool that returns JSON on stdout
 *   for a bot to read. Calls the LOCAL /api/vids API (same container) with a
 *   brand-graphic job; reuses the SAME vids worker / remote-client registry (no
 *   new control-plane plumbing).
 *
 * Verbs (argv[2]) with a JSON input object (argv[3], the tool's {input}):
 *   intro     {brief?, subject?, voiceover?, music?}  -> build the full OSHAL intro
 *   graphic   {brief, voiceover?, music?}             -> graphic-only brand bumper
 */
'use strict';

const BASE = `http://localhost:${process.env.PORT || '5000'}/api/vids`;
const SECRET = (process.env.SWARM_SERVICE_SECRET || '').trim();
const USER_SUB = (process.env.OSHAL_USER_SUB || '').trim();

function authHeaders(extra) {
  const h = Object.assign({}, extra);
  if (!SECRET || !USER_SUB) throw new Error('Brand Graphics requires service credentials and an attributed user.');
  h['X-Service-Secret'] = SECRET;
  h['X-Oshal-User-Sub-B64'] = Buffer.from(USER_SUB, 'utf8').toString('base64url');
  return h;
}

function parseInput(raw) {
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

async function postJson(url, body) {
  const r = await fetch(url, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  });
  const result = await r.json();
  if (!r.ok) throw new Error(`Brand dispatch failed (HTTP ${r.status})`);
  return result;
}

// Enqueue a vids job tagged as a brand-graphic build. The worker recognizes
// kind:'brand' and routes it through src/brand/graphics.js (makeIntro/makeBrandGraphic)
// instead of the generic Veo path, so the OSHAL look + filter-safe rules apply.
function brandJob(verb, input) {
  const brief = input.brief || input.subject || input.prompt || '';
  if (!brief && verb === 'graphic') throw new Error('brief required');
  return {
    confirm: true,
    brandMode: verb === 'graphic' ? 'graphic' : 'intro',
    brief,
    subject: input.subject || brief,
    voiceover: input.voiceover,
    music: input.music,
    musicMood: input.musicMood,
    voice: input.voice,
  };
}

async function run(verb, input) {
  switch (verb) {
    case 'intro':
    case 'graphic':
      return postJson(`${BASE}/brand`, brandJob(verb, input));
    default:
      throw new Error(`unknown verb: ${verb}`);
  }
}

(async () => {
  const verb = process.argv[2];
  const input = parseInput(process.argv[3]);
  try {
    const out = await run(verb, input);
    process.stdout.write(JSON.stringify(out));
  } catch (err) {
    process.stdout.write(JSON.stringify({ error: String((err && err.message) || err) }));
    process.exitCode = 1;
  }
})();
