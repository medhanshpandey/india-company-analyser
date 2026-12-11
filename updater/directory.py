"""Build the company directory: hand-compiled seed list + Wikidata (CC0, open API).

Wikidata adds every company it records as listed on NSE or BSE, with its
industry, so the list grows automatically as volunteers add companies.
"""
from .common import DATA_DIR, get_json, read_json, slug, write_json
from .seed_directory import SEED
from .taxonomy import INDUSTRY_TO_GROUP, INDUSTRY_TO_SECTOR, classify, taxonomy_json

WIKIDATA_URL = "https://query.wikidata.org/sparql"

SPARQL = """
SELECT ?c ?cLabel ?exchName ?ticker (GROUP_CONCAT(DISTINCT ?indLabel; separator="|") AS ?industries) WHERE {
  VALUES ?exchName { "National Stock Exchange of India"@en "Bombay Stock Exchange"@en "BSE Limited"@en "BSE Ltd"@en }
  ?exch rdfs:label ?exchName .
  ?c p:P414 ?st .
  ?st ps:P414 ?exch .
  OPTIONAL { ?st pq:P249 ?ticker . }
  FILTER NOT EXISTS { ?st pq:P582 ?delistedOn . }
  FILTER NOT EXISTS { ?c wdt:P576 ?dissolvedOn . }
  OPTIONAL { ?c wdt:P452 ?ind . ?ind rdfs:label ?indLabel . FILTER(LANG(?indLabel) = "en") }
  ?c rdfs:label ?cLabel . FILTER(LANG(?cLabel) = "en")
}
GROUP BY ?c ?cLabel ?exchName ?ticker
"""


def parse_wikidata(sparql_json):
    """Group SPARQL rows into one record per Wikidata item."""
    items = {}
    for b in sparql_json.get("results", {}).get("bindings", []):
        qid = b["c"]["value"].rsplit("/", 1)[-1]
        it = items.setdefault(qid, {"qid": qid, "name": b["cLabel"]["value"], "nse": None, "bse": None,
                                    "labels": set()})
        exch = b["exchName"]["value"]
        tick = b.get("ticker", {}).get("value", "").strip().upper()
        if tick.startswith("NSE:"):
            tick = tick[4:]
        if tick.startswith("BSE:"):
            tick = tick[4:]
        if tick:
            if "National" in exch:
                it["nse"] = it["nse"] or tick
            elif tick.isdigit():
                it["bse"] = it["bse"] or tick
        for lab in b.get("industries", {}).get("value", "").split("|"):
            if lab:
                it["labels"].add(lab)
    out = []
    for it in items.values():
        if it["name"] == it["qid"]:  # no English label
            continue
        it["industry"] = classify(sorted(it["labels"])) or "Unclassified"
        it["labels"] = sorted(it["labels"])
        out.append(it)
    return out


def _norm(name):
    n = name.lower().replace("&", "and")
    for w in [" limited", " ltd.", " ltd", " ltd", "(india)", " india", " the ", "the ", ".", ",", "-"]:
        n = n.replace(w, " ")
    return " ".join(n.split())


def merge(seed, wiki, sec_ids):
    """Seed entries win; Wikidata adds companies not already present."""
    rows, by_sym, by_name = [], {}, {}
    for name, sym, ind in seed:
        r = {"id": slug(sym), "name": name, "nse": sym, "bse": None, "industry": ind, "src": "seed"}
        rows.append(r)
        by_sym[sym.upper()] = r
        by_name[_norm(name)] = r
    for w in wiki:
        hit = (w["nse"] and by_sym.get(w["nse"])) or by_name.get(_norm(w["name"]))
        if hit:
            hit["bse"] = hit["bse"] or w["bse"]
            hit["qid"] = w["qid"]
            continue
        rid = slug(w["nse"] or (("bse-" + w["bse"]) if w["bse"] else w["qid"]))
        r = {"id": rid, "name": w["name"], "nse": w["nse"], "bse": w["bse"], "industry": w["industry"],
             "src": "wikidata", "qid": w["qid"]}
        rows.append(r)
        if w["nse"]:
            by_sym[w["nse"]] = r
        by_name[_norm(w["name"])] = r
    # Link companies that have automatic (SEC) data
    for sec in sec_ids:
        sym = (sec.get("symbol") or "").upper()
        target = by_sym.get(sym) if sym else by_name.get(_norm(sec["name"]))
        if target:
            target["auto"] = sec["id"]
        else:
            rows.append({"id": sec["id"], "name": sec["name"], "nse": None, "bse": None,
                         "industry": sec["industry"], "src": "sec", "auto": sec["id"]})
    seen, unique = set(), []
    for r in rows:
        if r["id"] in seen:
            r["id"] = r["id"] + "-" + (r.get("qid") or "x").lower()
        seen.add(r["id"])
        r["sector"] = INDUSTRY_TO_SECTOR.get(r["industry"], "Unclassified")
        r["group"] = INDUSTRY_TO_GROUP.get(r["industry"])
        unique.append({k: v for k, v in r.items() if v is not None})
    unique.sort(key=lambda r: r["name"].lower())
    return unique


def sec_index():
    out = []
    for p in sorted((DATA_DIR / "companies").glob("sec-*.json")):
        c = read_json(p)
        if c:
            out.append({"id": c["id"], "name": c["name"], "symbol": c.get("symbol"), "industry": c["industry"]})
    return out


def run(log):
    status = {"source": "wikidata", "ok": True, "count": 0}
    cache = DATA_DIR / "wikidata_cache.json"
    try:
        js = get_json(WIKIDATA_URL, params={"query": SPARQL, "format": "json"},
                      headers={"Accept": "application/sparql-results+json"}, timeout=120)
        wiki = parse_wikidata(js)
        write_json(cache, wiki)
        log(f"Wikidata: {len(wiki)} listed companies")
    except Exception as e:
        wiki = read_json(cache, [])
        status["ok"] = False
        status["error"] = str(e)[:200]
        log(f"Wikidata failed ({e}); using cached list of {len(wiki)}")
    rows = merge(SEED, wiki, sec_index())
    status["count"] = len(rows)
    write_json(DATA_DIR / "directory.json", {"companies": rows, **taxonomy_json()})
    return status
