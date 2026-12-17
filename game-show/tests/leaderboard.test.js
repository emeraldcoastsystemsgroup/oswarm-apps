
'use strict';

const { createRoomService } = require('../lib/room-service');

let failures = 0, checks = 0;
const check = (cond, msg) => { checks++; if (!cond) { console.error('  ✗ ' + msg); failures++; } };

async function main() {
  const calls = [];
  const rows = [
    { display_name: '🤖 Nova', team: null, score: 4200, show_id: 'whammy', updated_at: '2026-07-30T01:00:00Z' },
    { display_name: 'Ana', team: 'A', score: 180, show_id: 'family-feud', updated_at: '2026-07-29T01:00:00Z' },
  ];
  // People's seats answer Ana; the host's AI podiums (gameshow_podiums) answer Nova.
  const pool = { query: async (sql, params) => {
    calls.push({ sql, params });
    const mine = /FROM gameshow_podiums s/.test(sql) ? [rows[0]] : [rows[1]];
    return { rowCount: mine.length, rows: mine };
  } };
  const room = createRoomService({ pool });

  const result = await room.leaderboard('me-sub');
  check(result.ok === true, 'the read succeeds');
  check(calls.length === 2, 'one query per seat table');
  check(/FROM gameshow_seats s/.test(calls[0].sql) && /FROM gameshow_podiums s/.test(calls[1].sql), 'people and podiums are both read');

  for (const call of calls) {
    const sql = call.sql;
    // Caller scoping is the security property: the ONLY parameter is the caller,
    // and it gates BOTH arms (rooms I own, rooms I sat in). A query that drops
    // either arm or binds anything else would leak other tables' games.
    check(call.params.length === 1 && call.params[0] === 'me-sub', 'the caller sub is the only bound parameter');
    check(/r\.user_sub\s*=\s*\$1/.test(sql), 'the owner arm is bound to the caller');
    check(/m\.user_sub\s*=\s*\$1/.test(sql), 'the member arm is bound to the caller');
    check(/status\s*=\s*'ended'/.test(sql), 'only ENDED games are read (live scores stay in state jsonb)');
    check(/role\s*<>\s*'host'/.test(sql), 'host seats never chart');
    check(/score\s*>\s*0/.test(sql), 'zero scores are noise, not fame');
    check(/ORDER BY s\.score DESC/.test(sql), 'best first');
    check(/LIMIT 10/.test(sql), 'the panel is a top list, not a dump');
  }

  // Row mapping: the lobby renders exactly this shape.
  check(result.entries.length === 2, 'every row maps to an entry');
  check(result.entries[0].name === '🤖 Nova' && result.entries[0].score === 4200 && result.entries[0].showId === 'whammy',
    'an NPC champion maps with name/score/show intact');
  check(result.entries[1].team === 'A' && result.entries[1].endedAt === '2026-07-29T01:00:00Z',
    'team and end date travel to the panel');

  if (failures) { console.error(`\n✗ ${failures}/${checks} leaderboard checks failed`); process.exit(1); }
  console.log(`✓ Hall of fame holds — ${checks} checks green (caller-scoped read, ended games only, lobby shape)`);
}

main().catch((error) => { console.error('✗ leaderboard suite crashed:', error); process.exit(1); });
