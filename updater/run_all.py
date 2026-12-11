"""Refresh all data. Run from the repository root:  python -m updater.run_all

Each source is independent: if one fails, the previous data for it is kept and
the failure is recorded in site/data/meta.json (shown on the site).
"""
import sys
from datetime import datetime, timezone

from . import directory, sec_fetch
from .common import DATA_DIR, write_json


def main():
    log = lambda m: print(m, flush=True)
    started = datetime.now(timezone.utc).isoformat(timespec="seconds")
    sec_status = sec_fetch.run(log)
    dir_status = directory.run(log)
    meta = {
        "updated": started,
        "sources": {"sec": sec_status, "wikidata": dir_status},
    }
    write_json(DATA_DIR / "meta.json", meta)
    # Fail the workflow only if nothing at all could be refreshed
    if not sec_status["ok"] and not dir_status["ok"]:
        log("All sources failed")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
