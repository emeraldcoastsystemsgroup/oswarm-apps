from pathlib import Path

MIGRATIONS = (('001-career-pipeline-order.sql', ('idx_user_queue_order', 'idx_user_tracked_order')),
              ('002-career-needs-details.sql', ('idx_user_needs_details',)))


def migrate(conn):
    folder = Path(__file__).resolve().parents[2] / 'migrations/sqlite'
    for name, indexes in MIGRATIONS:
        marks = ','.join('?' for _ in indexes)
        have = conn.execute(f"SELECT name FROM sqlite_master WHERE type='index' AND name IN ({marks})", indexes).fetchall()
        if len(have) != len(indexes):
            conn.executescript((folder / name).read_text())
