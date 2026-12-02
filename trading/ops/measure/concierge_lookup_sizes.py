#!/usr/bin/env python3
# CHANGE LOG
# 1 | maintainer@emeraldcoastsystemsgroup.com | 1.62.7: measure what the concierge's no-input lookups weigh as the kernel shows them to a bot. The kernel shows a bot at most 64 KiB of one tool answer, measured as {"status":..,"body":..} in compact JSON (crates/oshald/src/package_api_tools.rs, observation); over it the bot sees only "(application response exceeded the observation bound)". trading_strategies had grown to 259,518 bytes on production. This calls every GET tool in the manifest that needs no input, as the person whose token it is given, and prints each tool's name, status and size against the bound. It never prints or stores an answer body or the token.
"""Measure every no-input GET tool of a package manifest against the kernel's observation bound.

Usage: concierge_lookup_sizes.py --base URL --token-file PATH [--manifest PATH]

--base        the installation's address, for example http://127.0.0.1:38788
--token-file  a file holding the person's bearer token (read, never printed)
--manifest    the package manifest; default: this package's oshal-app.yaml

Prints one line per tool: name, HTTP status, observed bytes and the bound, then a summary line.
Exit 0: every answer is at most 60,000 bytes. Exit 1: an answer is over 60,000 bytes or a tool
could not be called at all. Exit 2: the arguments, the token file or the manifest are unusable.
"""
import argparse, json, sys, urllib.error, urllib.request
from pathlib import Path

BOUND = 64 * 1024          # the kernel's MAX_OBSERVATION
LIMIT = 60_000             # the answer this measure refuses: within reach of the bound
NON_JSON = '(non-JSON application response omitted)'
DEFAULT_MANIFEST = Path(__file__).resolve().parents[2] / 'oshal-app.yaml'


def bare_path(path):
    """The address a call with input {} reaches, or None when it cannot be called without input.
    As the kernel renders it: a path placeholder is never optional; a query placeholder for an absent
    optional input is left out."""
    route, _, query = path.partition('?')
    if '{input.' in route:
        return None
    kept = [part for part in query.split('&') if part and '{input.' not in part]
    return route + ('?' + '&'.join(kept) if kept else '')


def no_input_reads(manifest):
    """The manifest's GET route tools that need no input: no required keys and no path placeholder."""
    try:
        import yaml
    except ImportError:
        raise SystemExit('PyYAML is required to read the manifest (python3 -m pip install pyyaml).')
    tools = (yaml.safe_load(Path(manifest).read_text(encoding='utf-8')) or {}).get('tools') or []
    reads = []
    for tool in tools:
        endpoint = str(((tool.get('executor') or {}).get('apiEndpoint')) or '')
        method, _, path = endpoint.partition(' ')
        required = (tool.get('inputSchema') or {}).get('required') or []
        if method == 'GET' and path.startswith('/') and not required and bare_path(path) is not None:
            reads.append((str(tool.get('name')), bare_path(path)))
    return reads


def observed_bytes(status, raw, content_type):
    """Bytes of {"status":..,"body":..} as the kernel writes it: compact JSON, UTF-8, non-ASCII unescaped."""
    body = NON_JSON
    if 'json' in (content_type or '') or not content_type:
        try:
            body = json.loads(raw.decode('utf-8')) if raw else None
        except (UnicodeDecodeError, json.JSONDecodeError):
            body = NON_JSON
    return len(json.dumps({'status': status, 'body': body}, separators=(',', ':'), ensure_ascii=False).encode('utf-8'))


def measure(base, token, path):
    """Status and observed bytes of one read; the body is measured in memory and dropped."""
    request = urllib.request.Request(base.rstrip('/') + path, method='GET', headers={
        'authorization': f'Bearer {token}', 'accept': 'application/json', 'user-agent': 'curl/8'})
    try:
        with urllib.request.urlopen(request, timeout=90) as reply:
            return reply.status, observed_bytes(reply.status, reply.read(), reply.headers.get('content-type'))
    except urllib.error.HTTPError as error:
        return error.code, observed_bytes(error.code, error.read(), error.headers.get('content-type'))


def verdict(size):
    """What the bot sees of an answer this size."""
    if size > BOUND:
        return 'OVER THE BOUND: the bot sees only "exceeded the observation bound"'
    return f'OVER {LIMIT:,}' if size > LIMIT else 'ok'


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--base', required=True)
    parser.add_argument('--token-file', required=True)
    parser.add_argument('--manifest', default=str(DEFAULT_MANIFEST))
    args = parser.parse_args()
    try:
        token = Path(args.token_file).read_text(encoding='utf-8').strip()
        reads = no_input_reads(args.manifest)
    except OSError as error:
        print(f'cannot read {error.filename}: {error.strerror}', file=sys.stderr)
        return 2
    if not token or not reads:
        print('the token file is empty' if not token else 'the manifest declares no no-input GET tool', file=sys.stderr)
        return 2
    failed = 0
    for name, path in reads:
        try:
            status, size = measure(args.base, token, path)
        except (urllib.error.URLError, OSError, ValueError) as error:
            print(f'{name:<34} unreachable ({type(error).__name__})')
            failed += 1
            continue
        failed += size > LIMIT
        print(f'{name:<34} {status:>3} {size:>9,} bytes of {BOUND:,}  {verdict(size)}')
    print(f'{len(reads)} no-input lookups measured; {failed} over {LIMIT:,} bytes or unreachable.')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
