/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Keep overlapping recruiter searches from adding the same person twice:
 * two deferred searches commit through separate real SQLite handles, preserving a contact saved while they waited
 * and keeping different people at the same firm. The insertion uses the finder's existing normalized identities.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const finder = require('../lib/career-recruiter-find.js');
const store = require('../lib/career-recruiter-store.js');
const TODAY = '2026-12-02';
const NOW = Date.parse(`${TODAY}T12:00:00Z`);

/** Two handles on an owned database with the shipped per-person schema and current recruiter columns. */
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'career-finder-overlap-'));
  const first = new DatabaseSync(path.join(root, 'user.db'));
  const schema = /\nUSER_SCHEMA = """([\s\S]*?)"""/.exec(fs.readFileSync(new URL('../engine/jobhunter/db.py', import.meta.url), 'utf8'));
  assert.ok(schema, 'the shipped user schema exists');
  first.exec(schema[1]);
  store.ensureColumns(first);
  const second = new DatabaseSync(path.join(root, 'user.db'));
  t.after(() => { second.close(); first.close(); fs.rmSync(root, { recursive: true, force: true }); });
  return { first, second };
}

/** A result that identifies one recruiter; non-LinkedIn pages are not read by this fixture. */
function result(name, firm = 'Example Staffing', slug = '') {
  return { title: `${name} - Recruiter - ${firm}`, url: slug ? `https://www.linkedin.com/in/${slug}` : 'https://people.example.test/team' };
}

/** Start a Finder run with its current snapshot, then hold its search until the test allows it to complete. */
function pending(db, results) {
  let release;
  const answer = new Promise((resolve) => { release = () => resolve({ results }); });
  const existing = db.prepare('SELECT firm, contact_name, contact_email, contact_link FROM recruiter_firms').all();
  const run = finder.find({ search: () => answer, read: null }, [{ query: 'synthetic recruiter', why: 'fixture' }], existing, NOW, () => NOW);
  return { release, done: run.then((found) => store.addFound(db, found.found, TODAY)) };
}

test('overlapping stale search snapshots add each person once and preserve a contact saved during the searches', async (t) => {
  const { first, second } = fixture(t);
  const shared = [result('Alex Fixture', 'New Employer', 'alex-fixture'), result('Morgan Fixture')];
  const a = pending(first, [...shared, result('Jamie Fixture')]);
  const b = pending(second, [...shared, result('Riley Fixture')]);
  first.prepare(`INSERT INTO recruiter_firms (firm, contact_name, contact_link, status, notes, intro_note)
    VALUES (?, ?, ?, 'Contacted', 'Keep the saved details', 'My own note')`)
    .run('Previous Employer', 'Alex Saved', 'HTTPS://WWW.LINKEDIN.COM/IN/ALEX-FIXTURE');
  const saved = { ...first.prepare('SELECT * FROM recruiter_firms').get() };
  a.release();
  const firstIds = await a.done;
  b.release();
  const secondIds = await b.done;
  const rows = second.prepare('SELECT * FROM recruiter_firms ORDER BY id').all();
  assert.equal(firstIds.length, 2, 'the contact saved during the search is not added again');
  assert.equal(secondIds.length, 1, 'only the different recruiter from the later completion is added');
  assert.deepEqual({ ...rows[0] }, saved, 'the existing contact is not edited');
  assert.deepEqual(rows.map((row) => row.contact_name), ['Alex Saved', 'Morgan Fixture', 'Jamie Fixture', 'Riley Fixture']);
  assert.equal(new Set([...firstIds, ...secondIds]).size, 3, 'the response names only new rows');
});

test('insertion shares Finder normalization for email, firm and name, and profile identities', (t) => {
  const { first } = fixture(t);
  const cases = [
    [{ firm: 'Email Works LLC', contact_name: 'Avery Fixture', contact_email: 'AVERY@EXAMPLE.TEST' },
      { firm: 'Email Works, Inc.', contact_name: 'Avery Different', contact_email: 'avery@example.test' }],
    [{ firm: 'Name Works LLC', contact_name: 'Taylor Fixture', contact_email: 'old@example.test' },
      { firm: 'Name Works, Inc.', contact_name: 'TAYLOR FIXTURE', contact_email: 'new@example.test' }],
    [{ firm: 'Previous Firm', contact_name: 'Robin Saved', contact_link: 'HTTPS://WWW.LINKEDIN.COM/IN/ROBIN-FIXTURE' },
      { firm: 'New Firm', contact_name: 'Robin Fixture', contact_link: 'https://www.linkedin.com/in/robin-fixture' }],
  ];
  for (const [saved, found] of cases) {
    assert.equal(store.addFound(first, [saved], TODAY).length, 1);
    assert.deepEqual(store.addFound(first, [found], TODAY), [], 'a current matching identity is already kept');
  }
  assert.equal(first.prepare('SELECT count(*) AS n FROM recruiter_firms').get().n, cases.length);
});
