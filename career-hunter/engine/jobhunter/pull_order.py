"""The order a full pull reads its sources in.

"""
from __future__ import annotations

from datetime import datetime

from . import db
from . import source_memory as memory

# A last read this long marks a source as slow.
SLOW_SECONDS = 300


def _seconds(started, finished):
    try:
        return (datetime.fromisoformat(finished) - datetime.fromisoformat(started)).total_seconds()
    except (TypeError, ValueError):
        return 0.0


def last_read_seconds(conn):
    """How long each source's last finished read took, by company id."""
    memory.ensure(conn)
    rows = conn.execute(f"SELECT company_id,last_attempt_at,completed_at FROM {memory.table('source_pull_state')}").fetchall()
    return {row["company_id"]: _seconds(row["last_attempt_at"], row["completed_at"]) for row in rows}


def in_lane(conn):
    """Company ids that hold at least one open job in the roles Career searches."""
    rows = conn.execute(f"SELECT DISTINCT company_id FROM {db.corpus_table()} WHERE active=1 AND target_role=1").fetchall()
    return {row["company_id"] for row in rows}


def order(conn, rows):
    """Slow sources that hold no in-lane job go last, quickest first; the rest keep their order. A store that cannot
    say how long its sources took or which hold in-lane jobs is read in its usual order."""
    try:
        seconds, wanted = last_read_seconds(conn), in_lane(conn)
    except Exception as error:  # an ordering the store cannot give never fails the pull
        print(f"   read in name order: the store could not rank its sources ({type(error).__name__})", flush=True)
        return rows
    late = [row for row in rows if seconds.get(row["id"], 0.0) >= SLOW_SECONDS and row["id"] not in wanted]
    held = {row["id"] for row in late}
    return [row for row in rows if row["id"] not in held] + sorted(late, key=lambda row: seconds[row["id"]])
