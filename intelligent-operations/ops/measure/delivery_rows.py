#!/usr/bin/env python3
# CHANGE LOG
# 1 | maintainer@emeraldcoastsystemsgroup.com | 1.9.18: measure what an alert delivery and the processing tick cost on a throwaway kernel with production's row counts (operations_deliveries 2,008, operations_processing 2,008, operations_delivery_attempts 2,920 on 2026-12-02), and whether a burst of deliveries during a tick is refused "still busy". Runs one package version from git against the given oshald, a disposable postgres:16 with pg_stat_statements, and a made-up person; never production.
# 2 | maintainer@emeraldcoastsystemsgroup.com | Mount `--tmpfs /var/lib/postgresql/data:rw,size=256m` on the disposable PostgreSQL container so no anonymous Docker volume is created even on abrupt termination.
"""Rows read per alert delivery and per processing tick, and refusals during a tick, on a throwaway kernel.

Usage: delivery_rows.py --oshald BIN --bridge RUNNER --node-modules DIR --platform DIR [--ref REF] [--group 27] [--burst 6] [--scale 1]

Prints one JSON summary. Everything it starts is stopped and removed on the way out.
Rows to the kernel: the rows PostgreSQL returned for statements on `documents` (pg_stat_statements).
Rows scanned: sequential plus index rows PostgreSQL read in `documents` (pg_stat_user_tables), after the stats flush.
"""
import argparse, json, secrets, shutil, socket, subprocess, sys, tempfile, threading, time, urllib.error, urllib.request, uuid
from pathlib import Path

HERE = Path(__file__).resolve()
STORE = HERE.parents[3]
PKG, API = 'intelligent-operations', '/api/intelligent-operations'
COUNTS = {'operations_deliveries': 2008, 'operations_processing': 2008, 'operations_delivery_attempts': 2920}
SOURCE = {'name': 'Measured Alertmanager', 'source': 'urn:operations:source:measured', 'environment': 'measured'}
MAPPING = {'resourceKind': 'kubernetes-pod', 'idLabel': 'pod_uid', 'scope': 'measured-cluster'}
FLUSH_S = 11  # PostgreSQL flushes an idle backend's table statistics within 10 s.


def run(*args, **kw):
    return subprocess.run([str(a) for a in args], check=True, capture_output=True, text=True, **kw).stdout.strip()


def free_port():
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 0))
        return probe.getsockname()[1]


def call(base, token, method, path, body=None, timeout=200):
    """Status, parsed answer and seconds; an error answer is cut to 160 characters (synthetic data only)."""
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(base + path, data=data, method=method, headers={
        'authorization': f'Bearer {token}', 'content-type': 'application/json', 'user-agent': 'curl/8'})
    started = time.monotonic()
    try:
        with urllib.request.urlopen(request, timeout=timeout) as reply:
            return reply.status, json.loads(reply.read() or b'null'), round(time.monotonic() - started, 2)
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode(errors='replace')[:160], round(time.monotonic() - started, 2)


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
    """Rows PostgreSQL returned for statements on documents, and rows it scanned in documents."""
    returned = sql(name, "SELECT coalesce(sum(rows),0) FROM pg_stat_statements WHERE query ILIKE '%documents%' AND query NOT ILIKE '%pg_stat%'")
    scanned = sql(name, "SELECT coalesce(seq_tup_read,0)+coalesce(idx_tup_fetch,0) FROM pg_stat_user_tables WHERE relname='documents'")
    return int(returned), int(scanned or 0)


def measured(name, action):
    """What one action cost: rows to the kernel, rows scanned, and its own result."""
    time.sleep(FLUSH_S)
    before = counters(name)
    result = action()
    time.sleep(FLUSH_S)
    after = counters(name)
    return {'rowsToKernel': after[0] - before[0], 'rowsScanned': after[1] - before[1], 'result': result}


def alerts(group, status='firing'):
    return {'version': '4', 'status': status, 'alerts': [
        {'status': status, 'labels': {'alertname': 'MeasuredPressure', 'pod_uid': f'pod-{i}', 'severity': 'warning'},
         'startsAt': '2026-12-02T04:00:00Z', 'endsAt': '0001-01-01T00:00:00Z', 'fingerprint': f'fp{i:04d}'} for i in range(group)]}


def seed(name, scale=1.0):
    """Clone the first real rows of each table up to production's counts, finished, with fresh ids."""
    cols = run('docker', 'exec', name, 'psql', '-U', 'kernel', '-d', 'kernel', '-Atq', '-c',
               "SELECT string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_name='documents'").split(',')
    rest = [c for c in cols if c not in ('id', 'body')]
    coll = lambda table: f'pkg:{PKG}:{table}'
    sql(name, f"UPDATE documents SET body=jsonb_set(body,'{{state}}','\"processed\"') WHERE collection='{coll('operations_processing')}'")
    seeded = None  # deliveries come first (dict order); processing and attempts point only at seeded deliveries
    for table, full in COUNTS.items():
        total = max(1, int(full * scale))
        have = int(sql(name, f"SELECT count(*) FROM documents WHERE collection='{coll(table)}'"))
        template = sql(name, f"SELECT id FROM documents WHERE collection='{coll(table)}' ORDER BY id LIMIT 1")
        logical = sql(name, f"SELECT body->>'id' FROM documents WHERE collection='{coll(table)}' AND id='{template}'")
        seeded = seeded or max(1, total - have)
        delivery = f"'seed-'||(1+(g-1)%{seeded})"
        fields = {'operations_deliveries': "jsonb_build_object('id','seed-'||g,'event_id','seed-'||g)",
                  'operations_processing': f"jsonb_build_object('id',{delivery},'delivery_id',{delivery},'state','processed')",
                  'operations_delivery_attempts': f"jsonb_build_object('id','seed-attempt-'||g,'delivery_id',{delivery})"}[table]
        new_id = {'operations_processing': f"replace(t.id,'{logical}',{delivery})"}.get(table, f"replace(t.id,'{logical}',(t.body||{fields})->>'id')")
        sql(name, f"INSERT INTO documents ({','.join(rest)},id,body) SELECT {','.join('t.'+c for c in rest)},{new_id},t.body||{fields} "
                  f"FROM documents t, generate_series(1,{max(0, total - have)}) g WHERE t.collection='{coll(table)}' AND t.id='{template}'")
    return {t: int(sql(name, f"SELECT count(*) FROM documents WHERE collection='{coll(t)}'")) for t in COUNTS}


def burst(base, token, source_id, group, count):
    """A processing tick, and `count` deliveries of the same re-sent group posted half a second after it starts."""
    results = {}
    def tick():
        r = call(base, token, 'POST', API + '/pipeline/process', {})
        results['tick'] = [r[0], r[2]] + ([r[1]] if r[0] >= 400 else [])
    def deliver(i):
        results[i] = call(base, token, 'POST', f'{API}/ingest/alertmanager/{source_id}', alerts(group))
    threads = [threading.Thread(target=tick)] + [threading.Thread(target=deliver, args=(i,)) for i in range(count)]
    threads[0].start()
    time.sleep(0.5)
    for t in threads[1:]:
        t.start()
    for t in threads:
        t.join()
    replies = [results[i] for i in range(count)]
    return {'tick': results['tick'], 'deliveries': [[r[0], r[2]] for r in replies],
            'refused': [r[1] for r in replies if r[0] >= 400]}


def kernel_env(root, port, database, token, options):
    return {'PATH': '/usr/bin:/bin', 'HOME': str(root / 'home'), 'OSHAL_BIND': f'127.0.0.1:{port}',
            'OSHAL_POSTGRES': f'postgres://kernel:kernel@127.0.0.1:{database}/kernel', 'OSHAL_ADMIN_TOKEN': token,
            'OSHAL_VAULT_KEY': secrets.token_hex(32), 'OSHAL_DEPLOYMENT': 'home', 'OSHAL_APPLICATIONS_DIR': str(root / 'apps'),
            'OSHAL_PACKAGE_DATA_DIR': str(root / 'package-data'), 'OSHAL_APPLICATION_FILES_DIR': str(root / 'application-files'),
            'OSHAL_JOURNAL_PATH': str(root / 'kernel/mesh.jsonl'), 'OSHAL_LEDGER_SPILL_PATH': str(root / 'kernel/spill.jsonl'),
            'OSHAL_PACKAGE_RUNTIME': '/usr/bin/node', 'OSHAL_BRIDGE_RUNNER': options.bridge,
            'OSHAL_PACKAGE_NODE_MODULES': options.node_modules, 'OSHAL_PLATFORM_DIR': options.platform}


def operator(base, admin):
    """A made-up person (invited and accepted through the kernel) with Operations' operator role; returns their token."""
    status, invite, _ = call(base, admin, 'POST', '/people/invitations', {'invitee': 'measured-person', 'tier': 'editor'})
    if status != 200:
        raise SystemExit(f'the invitation answered {status}: {invite}')
    status, person, _ = call(base, admin, 'POST', f"/people/invitations/{invite['token']}/accept", {'subject': 'measured-person'})
    if status != 200:
        raise SystemExit(f'accepting the invitation answered {status}: {str(person)[:200]}')
    status, catalog, _ = call(base, admin, 'GET', '/api/authorization/composites')
    change = {'target': person['principal'], 'assignment_id': 'measure-operator', 'action': 'assign', 'expected_revision': catalog.get('revision'),
              'selection': {'kind': 'granular', 'app': PKG, 'role': 'operator'}, 'reason': 'Throwaway measurement', 'idempotency_key': 'measure-operator'}
    status, plan, _ = call(base, admin, 'POST', '/api/authorization/composites/preview', change)
    if status != 200:
        raise SystemExit(f'the role preview answered {status}: {plan}')
    change['expected_plan_revision'] = plan.get('plan_revision')
    status, applied, _ = call(base, admin, 'POST', '/api/authorization/composites/apply', change)
    if status != 200:
        raise SystemExit(f'the role assignment answered {status}: {applied}')
    return person['token']


def measure(base, admin, name, options):
    token = operator(base, admin)
    status, source, _ = call(base, token, 'POST', API + '/sources', SOURCE)
    if status not in (200, 201):
        raise SystemExit(f'registering the source answered {status}: {source}')
    source_id = source['id']
    status, answer, _ = call(base, token, 'POST', API + '/ingest/mapping', {'sourceId': source_id, **MAPPING})
    if status not in (200, 201):
        raise SystemExit(f'mapping the source answered {status}: {answer}')
    first = call(base, token, 'POST', f'{API}/ingest/alertmanager/{source_id}', alerts(options.group))
    # The person's first admitted write starts their schedule; pause it so only the measured calls run.
    paused = call(base, token, 'PATCH', f'/api/swarm/apps/{PKG}/schedules/operations-process-recorded-alerts', {'action': 'pause'})[:2]
    if not 200 <= first[0] < 300:
        raise SystemExit(f'the first delivery answered {first[0]}: {first[1]}')
    rows = seed(name, options.scale)
    idle = measured(name, lambda: time.sleep(5) or 'idle 5 s')
    shown = lambda r: [r[0], r[2]] + ([r[1]] if r[0] >= 400 else [])
    repeat = measured(name, lambda: shown(call(base, token, 'POST', f'{API}/ingest/alertmanager/{source_id}', alerts(options.group))))
    tick = measured(name, lambda: shown(call(base, token, 'POST', API + '/pipeline/process', {})))
    return {'scheduleAutoTickPaused': paused, 'seeded': rows, 'group': options.group, 'idle5s': idle,
            'repeatDelivery': repeat, 'idleTick': tick, 'tickWithBurst': burst(base, token, source_id, options.group, options.burst)}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for flag in ('--oshald', '--bridge', '--node-modules', '--platform'):
        parser.add_argument(flag, required=True)
    parser.add_argument('--ref', default='HEAD')
    parser.add_argument('--group', type=int, default=27)
    parser.add_argument('--burst', type=int, default=6)
    parser.add_argument('--scale', type=float, default=1.0, help='fraction of production row counts (a quick plumbing check uses 0.02)')
    parser.add_argument('--log', default='', help='copy the throwaway kernel\'s log here (synthetic data only)')
    options = parser.parse_args()
    name = 'oshal-trades-lookup-pg-' + uuid.uuid4().hex[:8]
    root = Path(tempfile.mkdtemp(prefix='oshal-ops-rows-'))
    root.chmod(0o700)
    kernel = None
    try:
        for folder in ('apps', 'package-data', 'application-files', 'home', 'kernel'):
            (root / folder).mkdir(mode=0o700)
        archive = subprocess.run(['git', '-C', STORE, 'archive', options.ref, PKG], check=True, capture_output=True).stdout
        subprocess.run(['tar', '-x', '-C', root / 'apps'], input=archive, check=True)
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
        summary = {'ref': run('git', '-C', STORE, 'rev-parse', '--short', options.ref), **measure(base, token, name, options)}
        print(json.dumps(summary, indent=1))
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
