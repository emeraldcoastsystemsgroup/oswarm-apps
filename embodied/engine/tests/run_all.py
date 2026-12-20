"""
"""
from __future__ import annotations

import os
import re
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
PASS_RE = re.compile(r"(?:^|\n)(\d+)\s+passed,\s+(\d+)\s+failed\b")
UNIT_RE = re.compile(r"(?:^|\n)Ran\s+(\d+)\s+tests?\s+in\b")


def discover_suites(argv: list[str]) -> list[str]:
    all_suites = sorted(
        name for name in os.listdir(HERE) if name.startswith("test_") and name.endswith(".py")
    )
    if not argv:
        return all_suites
    selected: list[str] = []
    for arg in argv:
        base = os.path.basename(arg)
        if base not in all_suites:
            raise SystemExit(f"FAIL: unknown engine test suite {arg!r}")
        if base not in selected:
            selected.append(base)
    return selected


def count_cases(output: str) -> tuple[int, int]:
    match = PASS_RE.search(output)
    if match:
        return int(match.group(1)), int(match.group(2))
    unit = UNIT_RE.search(output)
    if unit:
        total = int(unit.group(1))
        ok = "\nOK" in output or output.strip().endswith("OK")
        return (total, 0) if ok else (0, total)
    return (0, 0)


def run_suite(name: str) -> tuple[bool, int, int, float, str]:
    path = os.path.join(HERE, name)
    started = time.monotonic()
    proc = subprocess.run([sys.executable, path], capture_output=True, text=True)
    elapsed = time.monotonic() - started
    combined = (proc.stdout or "") + ("\n" + proc.stderr if proc.stderr else "")
    passed, failed = count_cases(combined)
    ok = proc.returncode == 0 and failed == 0 and passed > 0
    return ok, passed, failed, elapsed, combined


def main(argv: list[str]) -> int:
    suites = discover_suites(argv)
    if not suites:
        print("FAIL: no test_*.py suites discovered", file=sys.stderr)
        return 2
    total_pass = 0
    total_fail = 0
    failed_suites: list[str] = []
    for name in suites:
        ok, passed, failed, elapsed, output = run_suite(name)
        total_pass += passed
        total_fail += failed
        status = "PASS" if ok else "FAIL"
        print(f"{status} {name}: {passed} passed, {failed} failed ({elapsed:.2f}s)", flush=True)
        if not ok:
            failed_suites.append(name)
            print(output.rstrip(), file=sys.stderr, flush=True)
    print(f"SUMMARY: {len(suites) - len(failed_suites)}/{len(suites)} suites passed ({total_pass} passed, {total_fail} failed)")
    return 1 if failed_suites else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
