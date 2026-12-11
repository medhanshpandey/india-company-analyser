import json
import os
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "site" / "data"

# The SEC asks automated clients to identify themselves with a contact address.
# Set SEC_CONTACT_EMAIL as a repository variable in GitHub (see README).
CONTACT = os.environ.get("SEC_CONTACT_EMAIL", "").strip() or "not-set@example.com"
USER_AGENT = f"IndiaCompanyAnalyser/1.0 (student project; {CONTACT})"


def get_json(url, params=None, headers=None, tries=3, pause=1.0, timeout=60):
    h = {"User-Agent": USER_AGENT, "Accept": "application/json", "Accept-Encoding": "gzip, deflate"}
    if headers:
        h.update(headers)
    last = None
    for i in range(tries):
        try:
            r = requests.get(url, params=params, headers=h, timeout=timeout)
            if r.status_code == 200:
                return r.json()
            last = RuntimeError(f"HTTP {r.status_code} for {url}")
            if r.status_code in (403, 404):
                break
        except (requests.RequestException, ValueError) as e:  # ValueError: bad JSON
            last = e
        time.sleep(pause * (i + 1))
    raise last


def write_json(path, obj):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)


def read_json(path, default=None):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return default


def slug(text):
    out = "".join(ch.lower() if ch.isalnum() else "-" for ch in text)
    while "--" in out:
        out = out.replace("--", "-")
    return out.strip("-")
