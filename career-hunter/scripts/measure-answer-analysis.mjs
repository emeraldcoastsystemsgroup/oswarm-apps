/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.17 (the application-quality plan of 2026-11-30, item 4): the recorded real-model run of the AI question analysis, kept as evidence and never a CI dependency. It reads one person's Career store read-only over the installation's loopback (GET /master-record, /resume/master-section?field=years and /saved-answers with their own access token, which it never prints), keeps what it read in a private work folder (0700) outside any repository, and puts each question of a question set (the plan's 61) through Career's own chain exactly as the form's question to Career asks it: Saved answers by id, words and meaning (no model-judged pairs), the record's rules, then the never-list, then the analysis: the engine's own jobhunter.answer_analysis.run on the request lib/career-answers-analysis.js builds, with its one model call sent to a local OpenAI-compatible endpoint (the local model, one call at a time, the Career bot's persona as its system words and the rail's own composed text, the server's own sampling), and the result held to the code's checks (reader direct and inference). Saved answers kept at or after --cutoff are left out, so a question is read as it stood then. It writes one JSON record per question (outcome, rule or category, answer, quotes, reasoning, seconds) to --out (0600) and prints only counts.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | With --public-options yes, a question kept with no options takes the ones its employer's form lists publicly (Greenhouse's job-board API with its questions, Ashby's job-posting form; a yes-or-no field is Yes and No), read once a posting, so a list question is read as the form asks it. Nothing of the person's is sent there.
 */
// Usage: node scripts/measure-answer-analysis.mjs --questions <file> --out <file> [--cutoff <iso>] [--public-options yes] [--origin http://127.0.0.1:38788]
//   [--token-file <file>] [--endpoint http://127.0.0.1:8000/v1/chat/completions] [--model bot-fast] [--near "<city, ST>"] [--radius <miles>]
//   [--remote yes|no] [--city <city>] [--state <ST>] [--country <country>] [--work <dir>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import Module, { createRequire } from 'node:module';

const require = createRequire(import.meta.url), packageRoot = path.resolve(import.meta.dirname, '..');
const original = Module._load;
// The kernel's logger is a leaf the package never ships; the measurement runs Career's lib outside the kernel.
Module._load = function load(request, ...rest) {
  if (request === '@/shared/logger') return { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) };
  return original.call(this, request, ...rest);
};
const settle = require('../lib/career-answers-settle.js'), analysis = require('../lib/career-answers-analysis.js'), kinds = require('../lib/career-answers-kinds.js');
const recordPerson = require('../lib/career-apply-record-person.js'), written = require('../lib/career-apply-written.js'), answers = require('../lib/career-apply-answers.js');

/** @description The command line as {name: value}. @returns {object} */
function options() {
  const out = { origin: 'http://127.0.0.1:38788', endpoint: 'http://127.0.0.1:8000/v1/chat/completions', model: 'bot-fast', remote: 'yes' };
  for (let at = 2; at < process.argv.length; at += 2) out[process.argv[at].replace(/^--/, '')] = process.argv[at + 1];
  if (!out.questions || !out.out) throw Error('usage: --questions <file> --out <file> (see the header)');
  return out;
}
/** @description One read-only GET of the person's own Career store over loopback, with their token. @returns {Promise<object>} */
async function get(opts, route) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(opts.origin)) throw Error('the origin must be the installation’s loopback');
  const token = fs.readFileSync(opts['token-file'] || path.join(os.homedir(), '.config/oshal/roger-access-token'), 'utf8').trim();
  const response = await fetch(opts.origin + route, { headers: { authorization: 'Bearer ' + token } });
  if (!response.ok) throw Error(`GET ${route} answered ${response.status}`);
  return response.json();
}
/** @description career_db.json as Career keeps it, from the master record's view and the years section. @returns {object} */
function recordFrom(master, years) {
  const roles = (master.experience || []).map((role) => ({ title: role.title, org: role.org, start: role.start || null, end: role.end || null,
    deliverables: (role.bullets || []).map(String), skills: (role.skills || []).map(String) }));
  return { roles, education: master.education || [], certifications: master.certifications || [], headline: master.person?.headline || '',
    summary: master.person?.summary || '', skills: Object.fromEntries((master.skills || []).map((group) => [group.group, { items: group.items || [] }])),
    // Only the figures he set himself (a skill with none reads null): Career's counts from his roles are no statement of his.
    years_by_skill: (years.rows || []).filter((row) => typeof row.yours === 'number').map((row) => ({ skill: row.skill, years: row.yours })),
    ...(typeof years.career_yours === 'number' ? { career_years: years.career_yours } : {}),
    gaps_to_collect: master.notes?.gaps || [] };
}
/** @description apply_profile.json as Saved answers keep it, from their own read, without the answers kept at or after the cutoff. */
function savedFrom(view, cutoff) {
  const raw = { attest: { terms: view.attest?.terms === true, self_id_signature: view.attest?.selfIdSignature === true }, answers: [] };
  const fields = { workAuthorization: 'work_authorization', sponsorship: 'requires_sponsorship', heard: 'how_heard', phoneType: 'phone_type', citizenship: 'citizenship',
    travel: 'travel_for_work', website: 'website', github: 'github', relativesAtEmployer: 'relatives_at_employer', plannedTimeOff: 'planned_time_off' };
  for (const [key, field] of Object.entries(fields)) if (view.standing?.[key]) raw[field] = view.standing[key];
  raw.answers = (view.answers || []).filter((item) => !cutoff || String(item.savedAt || '') < cutoff)
    .map(({ scope: _scope, ...item }) => item);
  return raw;
}
/** @description A private work folder holding the person's files for this run only. @returns {string} */
function workFolder(opts, files) {
  const dir = opts.work || fs.mkdtempSync(path.join(os.tmpdir(), 'career-analysis-measure-'));
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.chmodSync(dir, 0o700);
  for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), JSON.stringify(value), { mode: 0o600 });
  for (const name of [analysis.RESULTS, analysis.ASKED]) fs.rmSync(path.join(dir, name), { force: true });
  return dir;
}
/** The Career bot's persona words, the system words its turns run under. */
const persona = () => /perspective:\s*\|\n([\s\S]*?)(?:\n\S|$)/.exec(fs.readFileSync(path.join(packageRoot, 'personas/career-hunter.yaml'), 'utf8'))?.[1]
  ?.split('\n').map((line) => line.replace(/^ {2}/, '')).join('\n').trim() || '';
const ENGINE = `
import json, os, sys, time, urllib.request
sys.path.insert(0, sys.argv[1])
from jobhunter import config, enrich, answer_analysis
config.DATA_DIR = __import__('pathlib').Path(sys.argv[2])
spec = json.loads(sys.argv[3]); seconds = []; replies = []
def complete(system, prompt, max_tokens=900, json_mode=True, model=None, bot=None):
    text = system + "\\n\\n" + prompt + ("\\n\\nRespond with ONLY a single JSON object, no prose, no code fence." if json_mode else "")
    body = {"model": spec["model"], "max_tokens": max_tokens, "messages": [{"role": "system", "content": spec["persona"]}, {"role": "user", "content": text}]}
    request = urllib.request.Request(spec["endpoint"], data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    started = time.time()
    with urllib.request.urlopen(request, timeout=300) as response: out = json.loads(response.read())
    seconds.append(round(time.time() - started, 2))
    replies.append(out["choices"][0]["message"].get("content") or "")
    return replies[-1]
enrich.complete = complete
result = answer_analysis.run(os.environ["CH_ANSWER_ANALYSIS"])
print(json.dumps({"result": result, "seconds": seconds, "replies": replies}))
`;
/** @description One engine run of the analysis on one request, its model call sent to the local endpoint. @returns {object} */
function engine(opts, dir, ask) {
  const python = process.env.JOBHUNTER_PYTHON || 'python3', spec = JSON.stringify({ endpoint: opts.endpoint, model: opts.model, persona: persona() });
  const run = spawnSync(python, ['-I', '-c', ENGINE, path.join(packageRoot, 'engine'), dir, spec], { encoding: 'utf8', timeout: 600000,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, JOBHUNTER_STORE: 'sqlite', CH_ANSWER_ANALYSIS: JSON.stringify(ask) } });
  if (run.status !== 0) throw Error('engine run failed: ' + String(run.stderr).slice(-400));
  return JSON.parse(run.stdout.trim().split('\n').at(-1));
}
/** @description The person view for one question's job, from the work folder's files. @returns {object} */
function personFor(dir, opts, item, careerDb) {
  const saved = answers.read(dir), profile = { city: opts.city || '', state: opts.state || '', country: opts.country || 'United States' };
  const home = opts.near ? { near: opts.near, radiusMiles: Number(opts.radius) || 0, includeRemote: opts.remote === 'yes' } : null;
  return recordPerson.view({ profile, standing: saved.standing, saved: written.forJob(saved, item.postingId, item.employer), attest: saved.attest, careerDb, cover: null,
    posting: { id: item.postingId, company: item.employer, title: item.title || '', location: '', remote: 0 }, home });
}
/** Greenhouse boards behind an employer's own careers address (gh_jid). */
const BOARDS = { 'www.coinbase.com': 'coinbase', 'www.samsara.com': 'samsara', 'thrivemarketjobs.com': 'thrivemarket' };
const ASHBY = 'query ApiJobPosting($organizationHostedJobsPageName: String!, $jobPostingId: String!) { jobPosting(organizationHostedJobsPageName: '
  + '$organizationHostedJobsPageName, jobPostingId: $jobPostingId) { applicationForm { sections { fieldEntries { ... on FormFieldEntry { field } } } } } }';
const listed = new Map();
/** @description The questions an employer's form lists publicly, each with its options: [{label, options}]; none when it cannot be read. */
async function publicQuestions(url) {
  if (!url) return [];
  if (listed.has(url)) return listed.get(url);
  let found = [];
  try {
    const at = new URL(url), gh = /^\/([^/]+)\/jobs\/(\d+)/.exec(at.pathname), board = at.hostname.endsWith('greenhouse.io') ? gh?.[1] : BOARDS[at.hostname];
    const id = at.hostname.endsWith('greenhouse.io') ? gh?.[2] : at.searchParams.get('gh_jid');
    if (board && id) {
      const body = await (await fetch(`https://boards-api.greenhouse.io/v1/boards/${board}/jobs/${id}?questions=true`, { signal: AbortSignal.timeout(20000) })).json();
      found = (body.questions || []).map((one) => ({ label: one.label, options: (one.fields || []).flatMap((field) => (field.values || []).map((value) => value.label)) }));
    } else if (at.hostname === 'jobs.ashbyhq.com') {
      const [, org, job] = at.pathname.split('/'), response = await fetch('https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiJobPosting', { method: 'POST', signal: AbortSignal.timeout(20000),
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ operationName: 'ApiJobPosting', variables: { organizationHostedJobsPageName: org, jobPostingId: job }, query: ASHBY }) });
      const fields = ((await response.json()).data?.jobPosting?.applicationForm?.sections || []).flatMap((section) => section.fieldEntries || []).map((entry) => entry.field || {});
      found = fields.map((field) => ({ label: field.title, options: field.type === 'Boolean' ? ['Yes', 'No'] : (field.selectableValues || []).map((value) => value.label) }));
    }
  } catch (error) { console.error('public question list unread:', url, error.message); }
  listed.set(url, found);
  return found;
}
/** @description The options the employer's form lists publicly for a question, matched by its words, or none. @returns {Promise<string[]>} */
async function optionsFor(item) {
  const mine = kinds.norm(item.text), found = (await publicQuestions(item.postingUrl)).find((one) => {
    const theirs = kinds.norm(one.label || '');return theirs && (theirs === mine || theirs.length >= 20 && (mine.startsWith(theirs) || theirs.startsWith(mine)));
  });
  return (found?.options || []).filter((option) => typeof option === 'string' && option.trim());
}
/** @description One question through Career's chain: Saved answers and the record's rules, the never-list, then the analysis. @returns {Promise<object>} */
async function measure(opts, dir, careerDb, item) {
  const question = { key: null, text: item.text, options: item.options || [], ids: [], kind: kinds.kindOf(item.text, item.options || []) };
  const person = personFor(dir, opts, item, careerDb), mine = written.forJob(answers.read(dir), item.postingId, item.employer);
  const before = settle.settle(question, person, mine, null, { employer: item.employer, postingId: item.postingId, judgements: new Map() });
  if (before) return { outcome: 'settled', rule: before.rule, answer: before.value };
  if (question.kind === 'written') return { outcome: 'written', category: 'Career’s essay drafts' };
  const why = analysis.never(question, person);
  if (why) return { outcome: 'never', category: why };
  // A question Career's code reads by itself (years from his roles) needs no engine run; every other one is the model's.
  const items = analysis.unasked([{ question, person, job: { title: item.title, about: item.about || {} }, posting: item.posting || '' }], dir);
  const ask = items.length ? analysis.request(items, crypto.randomUUID()) : null, ran = ask ? engine(opts, dir, ask) : { seconds: [], replies: [] };
  const reading = analysis.reader(dir), kept = items.length ? analysis.results(dir).get(items[0].key) || {} : {};
  const direct = reading.direct(question, person), inference = direct ? null : reading.inference(question, person);
  const raw = { basis: kept.basis, answer: kept.answer, quotes: kept.quotes, reasoning: kept.reasoning, code: kept.code, reply: ran.replies?.[0] || '' };
  if (direct) return { outcome: 'direct', answer: direct.value, why: direct.why, raw, seconds: ran.seconds };
  if (inference) return { outcome: 'inference', answer: inference.value, evidence: inference.evidence, reasoning: inference.reasoning, raw, seconds: ran.seconds };
  return { outcome: 'cannot', raw, seconds: ran.seconds };
}
async function main() {
  const opts = options(), questions = JSON.parse(fs.readFileSync(opts.questions, 'utf8'));
  const [master, years, saved] = [await get(opts, '/api/career-hunter/master-record'), await get(opts, '/api/career-hunter/resume/master-section?field=years'),
    await get(opts, '/api/career-hunter/saved-answers')];
  const careerDb = recordFrom(master, years), dir = workFolder(opts, { 'career_db.json': careerDb, 'apply_profile.json': savedFrom(saved, opts.cutoff) });
  // Where the person lives, from the record's own "City, ST" when the command line does not say.
  const [city, state] = String(master.person?.location || '').split(',').map((part) => part.trim());
  opts.city = opts.city || city || ''; opts.state = opts.state || state || '';
  const out = [], counts = {};
  for (const item of questions) {
    if (opts['public-options'] === 'yes' && !(item.options || []).length) item.options = await optionsFor(item);
    const found = await measure(opts, dir, careerDb, item);
    out.push({ i: item.i, bucket: item.bucket, text: item.text, options: item.options || [], ...found });
    counts[found.outcome] = (counts[found.outcome] || 0) + 1;
    process.stdout.write(`${item.i}:${found.outcome} `);
  }
  fs.writeFileSync(opts.out, JSON.stringify({ at: new Date().toISOString(), model: opts.model, cutoff: opts.cutoff || null, counts, questions: out }, null, 1), { mode: 0o600 });
  console.log('\n' + JSON.stringify(counts));
}
await main();
