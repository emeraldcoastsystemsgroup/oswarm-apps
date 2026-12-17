"""The years claims of a job's generated documents that are not the person's own figures, read against their record."""
from __future__ import annotations

import json
import sys

from . import years_truth

MAX_REQUEST = 8 * 1024 * 1024


def years(generated, record) -> list:
    """@description The corrections years_truth would make to a generated packet's person-level text (the résumé's
    headline, summary, competencies and skills, and the cover letter) under the person's record as it is now; each is
    a claim that is not their figure. Role bullets are left out, as generation leaves them.
    @param generated - application.json's generated {resume, cover}. @param record - The person's career_db.json.
    @returns [{path, from, to, skill}]; empty when every claim is the person's own."""
    if not isinstance(generated, dict) or not isinstance(record, dict):
        return []
    _, changes = years_truth.enforce(generated, record, ())
    return [{"path": str(item.get("path") or ""), "from": str(item.get("from") or ""), "to": str(item.get("to") or ""),
             "skill": str(item.get("skill") or "")} for item in changes if isinstance(item, dict)]


def main() -> int:
    """@description Read {generated, record} on stdin and print the years claims that are not the person's figures.
    @returns 0 when the request was read, 2 when it was not."""
    raw = sys.stdin.read(MAX_REQUEST + 1)
    if len(raw) > MAX_REQUEST:
        print(json.dumps({"ok": False, "error": "request_too_large"}))
        return 2
    try:
        request = json.loads(raw or "{}")
    except ValueError:
        print(json.dumps({"ok": False, "error": "request_invalid"}))
        return 2
    print(json.dumps({"ok": True, "years": years(request.get("generated"), request.get("record"))}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
