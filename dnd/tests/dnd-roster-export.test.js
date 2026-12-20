/**
 * -----------------------------------------------------------------------------
 * @module dnd-roster-export.test
 */

'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const roster = require('../lib/dnd-roster-export');
const { createDndRoutes } = require('../routes/dnd-routes');

const PKG = path.resolve(__dirname, '..');

/** @description Sample owner-scoped character records for deterministic route tests. */
function sampleRows() {
  return [
    {
      character_id: '11111111-1111-4111-8111-111111111111', user_sub: 'owner-a', slug: 'aria-nightwind',
      name: '=CMD Aria, Nightwind', xp: 900, level: 3, updated_at: '2026-12-19T12:00:00.000Z',
      sheet: {
        id: 'aria-nightwind', name: '=CMD Aria, Nightwind', race: 'Wood Elf', class: 'Ranger', level: 3,
        ac: 15, maxHp: 24, speed: 35, abilities: { str: 10, dex: 17, con: 12, int: 11, wis: 14, cha: 10 },
        actions: [{ name: 'Longbow' }, { name: 'Shortsword' }],
      },
    },
    {
      character_id: '22222222-2222-4222-8222-222222222222', user_sub: 'owner-a', slug: 'thorin-forge',
      name: '+Thorin Forge', xp: 300, level: 2, updated_at: '2026-12-18T12:00:00.000Z',
      sheet: {
        id: 'thorin-forge', name: '+Thorin Forge', race: 'Hill Dwarf', class: 'Fighter', level: 2,
        ac: 18, maxHp: 22, speed: 25, abilities: { str: 16, dex: 10, con: 16, int: 10, wis: 12, cha: 8 },
        actions: [{ name: 'Warhammer' }],
      },
    },
    {
      character_id: '33333333-3333-4333-8333-333333333333', user_sub: 'owner-b', slug: 'foreign-mage',
      name: 'Foreign Mage', xp: 100, level: 1, updated_at: '2026-12-19T13:00:00.000Z',
      sheet: { id: 'foreign-mage', name: 'Foreign Mage', race: 'Human', class: 'Wizard', level: 1, ac: 12, maxHp: 8 },
    },
  ];
}

/** @description Invoke a mounted D&D router handler in memory and return status, headers, and body. */
function invoke(router, url, sub) {
  return new Promise((resolve, reject) => {
    const headers = {};
    const req = {
      method: 'GET',
      url,
      headers: {},
      oidc: sub ? { isAuthenticated: () => true, user: { sub } } : { isAuthenticated: () => false },
    };
    const res = {
      statusCode: 0,
      setHeader(k, v) { headers[String(k).toLowerCase()] = v; },
      end(chunk) { resolve({ status: this.statusCode, headers, body: String(chunk || '') }); },
    };
    Promise.resolve(router(req, res, () => resolve({ status: 404, headers, body: '' }))).catch(reject);
  });
}

/** @description Build an in-memory owner-filtered pool matching listSavedCharacters SQL. */
function fakePool(rows) {
  return {
    async query(sql, params) {
      if (/FROM dnd_characters WHERE user_sub=\$1/.test(String(sql))) {
        return { rows: rows.filter((r) => r.user_sub === params[0]) };
      }
      return { rows: [] };
    },
  };
}

test('dnd-roster-export unit: formula neutralization, query validation, and owner-free projections', () => {
  assert.equal(roster.csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(roster.csvCell('+Elf, Hero'), `"'` + `+Elf, Hero"`);
  assert.deepEqual(roster.parseRosterExportQuery(new URLSearchParams('class=Ranger&q=aria')), {
    ok: true, className: 'Ranger', q: 'aria',
  });
  assert.equal(roster.parseRosterExportQuery(new URLSearchParams('userSub=owner-b')).ok, false);
  assert.equal(roster.parseRosterExportQuery(new URLSearchParams('class=a&class=b')).ok, false);

  const own = sampleRows().filter((r) => r.user_sub === 'owner-a');
  const csv = roster.rosterToCsv(own);
  assert.match(csv, /^Name,Race,Class,Level,XP,AC,Max HP,Speed,STR,DEX,CON,INT,WIS,CHA,Actions,Updated At\r\n/);
  assert.match(csv, /"'=CMD Aria, Nightwind",Wood Elf,Ranger,3,900,15,24,35,10,17,12,11,14,10,Longbow; Shortsword/);
  assert.equal(csv.includes('owner-a'), false);

  const json = roster.buildRosterJsonExport(own, { className: '', q: '' }, '2026-12-19T17:00:00.000Z');
  assert.equal(json.summary.characterCount, 2);
  assert.deepEqual(json.summary.classes, ['Fighter', 'Ranger']);
  assert.equal(JSON.stringify(json).includes('owner-a'), false);
});

test('compiled D&D roster export routes enforce 401/503/400 guards, owner isolation, and attachments', async () => {
  const noDbRouter = createDndRoutes({ appPackageDir: PKG, pool: null });
  assert.equal((await invoke(noDbRouter, '/characters/export.csv', null)).status, 401);
  assert.equal((await invoke(noDbRouter, '/characters/export.csv', 'owner-a')).status, 503);

  const router = createDndRoutes({ appPackageDir: PKG, pool: fakePool(sampleRows()) });
  assert.equal((await invoke(router, '/characters/export.json?ownerSub=owner-b', 'owner-a')).status, 400);

  const csvRes = await invoke(router, '/characters/export.csv?class=Ranger', 'owner-a');
  assert.equal(csvRes.status, 200);
  assert.equal(csvRes.headers['content-disposition'], 'attachment; filename="dnd-characters.csv"');
  assert.equal(csvRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(csvRes.headers['cache-control'], 'private, no-store');
  assert.match(csvRes.body, /"'=CMD Aria, Nightwind",Wood Elf,Ranger/);
  assert.doesNotMatch(csvRes.body, /Thorin Forge|Foreign Mage/);

  const jsonRes = await invoke(router, '/characters/export.json', 'owner-a');
  assert.equal(jsonRes.status, 200);
  assert.equal(jsonRes.headers['content-disposition'], 'attachment; filename="dnd-characters.json"');
  const parsed = JSON.parse(jsonRes.body);
  assert.equal(parsed.summary.characterCount, 2);
  assert.equal(jsonRes.body.includes('Foreign Mage'), false);
  assert.equal(jsonRes.body.includes('owner-a'), false);
});
