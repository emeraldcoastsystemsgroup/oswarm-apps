#!/usr/bin/env python3
# CHANGE LOG
# 1 | maintainer@emeraldcoastsystemsgroup.com | 1.62.9: measure the rows a paper tick (the default book and a named book) and the Quant desk's choice of stale names read on a throwaway kernel with production's tables (trading_paper_ticks 3,492, trading_paper_book_ticks 4,171, trading_quant_store 5,585 on 2026-12-02). Runs one package version from git against the given oshald and a disposable postgres:16 with pg_stat_statements. A measurement route is added to the copy in the throwaway installation only: it calls the package's own writeTick, listTicks and staleNames with a made-up plan and names, so nothing reaches Schwab or the SEC. Never production.
# 2 | maintainer@emeraldcoastsystemsgroup.com | Mount `--tmpfs /var/lib/postgresql/data:rw,size=256m` on the disposable PostgreSQL container so no anonymous Docker volume is created even on abrupt termination.
"""Rows the kernel reads for a paper tick and for the enrich pass's stale names, on a throwaway kernel.

Usage: tick_rows.py --oshald BIN --bridge RUNNER --node-modules DIR --platform DIR [--ref REF] [--scale 1] [--log FILE]

Prints one JSON summary. Everything it starts is stopped and removed on the way out. Each measured call follows a first
call (reported too), so it shows a tick and a pass as they run every few minutes, after any one-time work.
"""
import argparse, json, secrets, shutil, socket, subprocess, sys, tempfile, time, urllib.error, urllib.request, uuid
from pathlib import Path

HERE = Path(__file__).resolve()
STORE = HERE.parents[3]
PKG, APP, API = 'trading', 'intelligent-trades', '/api/trading/measure'
COUNTS = {'trading_paper_ticks': 3492, 'trading_paper_book_ticks': 4171, 'trading_quant_store': 5585}
BOOKS = ['measure-a', 'measure-b', 'measure-c']
FLUSH_S = 11
ROUTE = r"""'use strict';
// Throwaway measurement route, added only to the copy in a throwaway installation by ops/measure/tick_rows.py.
const express = require('express');
const { callerSub } = require('@/app/routes/trading-routes-helpers');
const store = require('./paper/store'), books = require('./paper/books'), qstore = require('./quant/store'), enrich = require('./quant/enrich');
const CONFIG = { posture: 'balanced', startingCash: 1000, maxShares: 10, maxNotional: 1000, maxOrdersPerTick: 5, maxQuoteAgeMinutes: 10, universe: ['ABC'] };
const BOOKS = ['measure-a', 'measure-b', 'measure-c'];
async function tick(p, sub, at) {
  const account = await store.loadAccount(p, sub);
  const plan = { fills: [], cash: account.cash, equity: account.equity, highWater: account.highWater, positions: [], summary: { measure: true } };
  return store.writeTick(p, sub, { window: at, trigger: 'measure', runId: 'm-' + at, at, sessionDate: at.slice(0, 10), plan, account, ids: [], previousSymbols: [] });
}
exports.createMeasureRoutes = function createMeasureRoutes(ctx) {
  const router = express.Router(), pool = ctx.pool;
  const reply = (fn) => async (req, res) => {
    try { const sub = callerSub(req); if (!sub) { res.status(401).json({ error: 'no caller' }); return; } res.json(await fn(sub, req.body || {})); }
    catch (e) { res.status(500).json({ error: String(e && e.message || e) }); }
  };
  router.post('/setup', reply(async (sub) => {
    const at = new Date(Date.now() - 3600000).toISOString();
    await store.arm(pool, sub, CONFIG, at);
    await tick(pool, sub, at);
    for (const ref of BOOKS) { await store.arm(books.bookPool(pool, ref), sub, CONFIG, at); await tick(books.bookPool(pool, ref), sub, at); }
    for (const kind of ['company', 'fund']) await qstore.putRecord(pool, sub, kind, 'S0000', { symbol: 'S0000', at: new Date().toISOString() });
    return { sub };
  }));
  router.post('/tick', reply(async (sub, b) => {
    const p = b.book ? books.bookPool(pool, b.book) : pool;
    const written = (await tick(p, sub, new Date().toISOString())).written;
    return { written, recent: (await store.listTicks(p, sub)).length };
  }));
  router.post('/stale', reply(async (sub) => {
    const deps = { pool, time: Date.now }, order = Array.from({ length: 2790 }, (_, i) => 'S' + String(i).padStart(4, '0')), out = {};
    for (const kind of ['company', 'fund']) out[kind] = (await enrich.staleNames(deps, sub, kind, order, 30 * 86400000)).length;
    return out;
  }));
  return router;
};
"""
ROUTE_DECLARATION = """
  - module: routes/zz-measure.js
    factory: createMeasureRoutes
    mountPath: /api/trading/measure
    auth: oidc
    requiresAuth: true
    requiresContext: true
    requiresAi: false
"""


def run(*args, **kw):
    return subprocess.run([str(a) for a in args], check=True, capture_output=True, text=True, **kw).stdout.strip()


def free_port():
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 0))
        return probe.getsockname()[1]


def call(base, token, method, path, body=None, timeout=200):
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(base + path, data=data, method=method, headers={
        'authorization': f'Bearer {token}', 'content-type': 'application/json', 'user-agent': 'curl/8'})
    started = time.monotonic()
    try:
        with urllib.request.urlopen(request, timeout=timeout) as reply:
            return reply.status, json.loads(reply.read() or b'null'), round(time.monotonic() - started, 2)
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode(errors='replace')[:200], round(time.monotonic() - started, 2)


def wait_until(check, seconds, what):
    end = time.time() + seconds
    while time.time() < end:
        if check():
            return
        time.sleep(0.5)
    raise SystemExit(f'{what} did not happen in {seconds} s')


def sql(name, statement):
    return run('docker', 'exec', '-i', name, 'psql', '-U', 'kernel', '-d', 'kernel', '-Atq', '-v', 'ON_ERROR_STOP=1', '-c', statement)


def start_database(name):
    run('docker', 'run', '-d', '--rm', '--name', name, '--tmpfs', '/var/lib/postgresql/data:rw,size=256m',
        '-e', 'POSTGRES_USER=kernel', '-e', 'POSTGRES_PASSWORD=kernel',
        '-e', 'POSTGRES_DB=kernel', '-p', '127.0.0.1::5432', 'postgres:16',
        '-c', 'shared_preload_libraries=pg_stat_statements', '-c', 'pg_stat_statements.track=all')
    wait_until(lambda: subprocess.run(['docker', 'exec', name, 'pg_isready', '-U', 'kernel', '-d', 'kernel', '-h', '127.0.0.1'],
                                      capture_output=True).returncode == 0, 60, 'the disposable database')
    time.sleep(2)
    sql(name, 'CREATE EXTENSION IF NOT EXISTS pg_stat_statements')
    return int(run('docker', 'port', name, '5432/tcp').rsplit(':', 1)[1].split()[0])


def counters(name):
    returned = sql(name, "SELECT coalesce(sum(rows),0) FROM pg_stat_statements WHERE query ILIKE '%documents%' AND query NOT ILIKE '%pg_stat%'")
    scanned = sql(name, "SELECT coalesce(seq_tup_read,0)+coalesce(idx_tup_fetch,0) FROM pg_stat_user_tables WHERE relname='documents'")
    return int(returned), int(scanned or 0)


def measured(name, action):
    time.sleep(FLUSH_S)
    before = counters(name)
    result = action()
    time.sleep(FLUSH_S)
    after = counters(name)
    return {'rowsToKernel': after[0] - before[0], 'rowsScanned': after[1] - before[1], 'result': result}


def seed(name, scale):
    """Clone the setup's own rows to production's counts: older tick windows for the owner and each book, and company/fund records."""
    cols = sql(name, "SELECT string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_name='documents'").split(',')
    rest = [c for c in cols if c not in ('id', 'body')]
    coll = lambda table: f'pkg:{APP}:{table}'
    def clone(table, where, count, fields, key_from, key_to):
        template = sql(name, f"SELECT id FROM documents WHERE collection='{coll(table)}' AND {where} ORDER BY id LIMIT 1")
        sql(name, f"INSERT INTO documents ({','.join(rest)},id,body) SELECT {','.join('t.'+c for c in rest)},replace(t.id,{key_from},{key_to}),t.body||{fields} "
                  f"FROM documents t, generate_series(1,{count}) g WHERE t.collection='{coll(table)}' AND t.id='{template}'")
    window = "to_char(timestamp '2026-01-01' + g * interval '5 minutes','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"
    n = lambda table: max(1, int(COUNTS[table] * scale))
    clone('trading_paper_ticks', 'true', n('trading_paper_ticks') - 1, f"jsonb_build_object('tick_window',{window})", "t.body->>'tick_window'", window)
    for i, ref in enumerate(BOOKS):
        per = n('trading_paper_book_ticks') // len(BOOKS) - 1
        clone('trading_paper_book_ticks', f"body->>'book_ref'='{ref}'", per, f"jsonb_build_object('tick_window',{window})", "t.body->>'tick_window'", window)
    for kind in ('company', 'fund'):
        per = n('trading_quant_store') // 2 - 1
        symbol = "'S'||lpad(g::text,4,'0')"
        fields = (f"jsonb_build_object('id',replace(t.body->>'id','S0000',{symbol}),'payload',replace(t.body->>'payload','S0000',{symbol}))")
        clone('trading_quant_store', f"body->>'kind'='{kind}'", per, fields, "'S0000'", symbol)
    return {t: int(sql(name, f"SELECT count(*) FROM documents WHERE collection='{coll(t)}'")) for t in COUNTS}


def kernel_env(root, port, database, token, options):
    return {'PATH': '/usr/bin:/bin', 'HOME': str(root / 'home'), 'OSHAL_BIND': f'127.0.0.1:{port}',
            'OSHAL_POSTGRES': f'postgres://kernel:kernel@127.0.0.1:{database}/kernel', 'OSHAL_ADMIN_TOKEN': token,
            'OSHAL_VAULT_KEY': secrets.token_hex(32), 'OSHAL_DEPLOYMENT': 'home', 'OSHAL_APPLICATIONS_DIR': str(root / 'apps'),
            'OSHAL_PACKAGE_DATA_DIR': str(root / 'package-data'), 'OSHAL_APPLICATION_FILES_DIR': str(root / 'application-files'),
            'OSHAL_JOURNAL_PATH': str(root / 'kernel/mesh.jsonl'), 'OSHAL_LEDGER_SPILL_PATH': str(root / 'kernel/spill.jsonl'),
            'OSHAL_PACKAGE_RUNTIME': '/usr/bin/node', 'OSHAL_BRIDGE_RUNNER': options.bridge,
            'OSHAL_PACKAGE_NODE_MODULES': options.node_modules, 'OSHAL_PLATFORM_DIR': options.platform}


def measure(base, token, name, options):
    first = call(base, token, 'POST', API + '/setup', {})
    if first[0] != 200:
        raise SystemExit(f'the setup answered {first[0]}: {first[1]}')
    rows = seed(name, options.scale)
    shown = lambda r: [r[0], r[2], r[1]]
    out = {'seeded': rows, 'idle5s': measured(name, lambda: time.sleep(5) or 'idle 5 s')}
    out['defaultTickFirst'] = measured(name, lambda: shown(call(base, token, 'POST', API + '/tick', {})))
    time.sleep(1.1)
    out['defaultTick'] = measured(name, lambda: shown(call(base, token, 'POST', API + '/tick', {})))
    # Every book ticks every five minutes in a session, so each one's first tick comes before the steady one measured.
    out['bookTicksFirst'] = measured(name, lambda: [shown(call(base, token, 'POST', API + '/tick', {'book': b})) for b in BOOKS])
    time.sleep(1.1)
    out['bookTick'] = measured(name, lambda: shown(call(base, token, 'POST', API + '/tick', {'book': BOOKS[0]})))
    out['staleNamesFirst'] = measured(name, lambda: shown(call(base, token, 'POST', API + '/stale', {})))
    out['staleNames'] = measured(name, lambda: shown(call(base, token, 'POST', API + '/stale', {})))
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for flag in ('--oshald', '--bridge', '--node-modules', '--platform'):
        parser.add_argument(flag, required=True)
    parser.add_argument('--ref', default='HEAD')
    parser.add_argument('--scale', type=float, default=1.0)
    parser.add_argument('--log', default='')
    options = parser.parse_args()
    name = 'oshal-trades-lookup-pg-' + uuid.uuid4().hex[:8]
    root = Path(tempfile.mkdtemp(prefix='oshal-trades-rows-'))
    root.chmod(0o700)
    kernel = None
    try:
        for folder in ('apps', 'package-data', 'application-files', 'home', 'kernel'):
            (root / folder).mkdir(mode=0o700)
        archive = subprocess.run(['git', '-C', STORE, 'archive', options.ref, PKG], check=True, capture_output=True).stdout
        subprocess.run(['tar', '-x', '-C', root / 'apps'], input=archive, check=True)
        (root / 'apps' / PKG / 'routes' / 'zz-measure.js').write_text(ROUTE)
        manifest = root / 'apps' / PKG / 'oshal-app.yaml'
        text = manifest.read_text()
        manifest.write_text(text.replace('\nroutes:\n', '\nroutes:' + ROUTE_DECLARATION + '\n', 1))
        port, token = free_port(), secrets.token_urlsafe(32)
        database = start_database(name)
        log = open(root / 'kernel.log', 'wb')
        kernel = subprocess.Popen([options.oshald, 'serve'], env=kernel_env(root, port, database, token, options),
                                  stdout=log, stderr=subprocess.STDOUT, cwd=root)
        base = f'http://127.0.0.1:{port}'
        def up():
            if kernel.poll() is not None:
                raise SystemExit(f'the kernel stopped with {kernel.returncode}: ' + (root / 'kernel.log').read_text(errors='replace')[-800:])
            try:
                return urllib.request.urlopen(base + '/readyz', timeout=2).status == 200
            except (urllib.error.URLError, OSError):
                return False
        wait_until(up, 180, 'the kernel')
        print(json.dumps({'ref': run('git', '-C', STORE, 'rev-parse', '--short', options.ref), **measure(base, token, name, options)}, indent=1))
    finally:
        if kernel and kernel.poll() is None:
            kernel.terminate()
            try:
                kernel.wait(20)
            except subprocess.TimeoutExpired:
                kernel.kill()
        subprocess.run(['docker', 'stop', '-t', '2', name], capture_output=True)
        if options.log and (root / 'kernel.log').exists():
            shutil.copy2(root / 'kernel.log', options.log)
        shutil.rmtree(root, ignore_errors=True)


if __name__ == '__main__':
    sys.exit(main())
