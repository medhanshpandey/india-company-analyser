import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from updater import directory, sec_fetch, taxonomy  # noqa: E402
from updater.seed_directory import SEED  # noqa: E402


def fact(val, end, start=None, form="20-F", filed="2025-06-01"):
    f = {"val": val, "end": end, "form": form, "filed": filed, "fy": int(end[:4]), "fp": "FY"}
    if start:
        f["start"] = start
    return f


def flow(vals_by_year, unit="INR"):
    out = []
    for y, v in vals_by_year.items():
        out.append(fact(v, f"{y}-03-31", f"{y-1}-04-01"))
        # a quarterly duplicate that must be ignored
        out.append(fact(v / 4, f"{y}-03-31", f"{y}-01-01", form="6-K"))
    return {"units": {unit: out}}


def stock(vals_by_year, unit="INR"):
    return {"units": {unit: [fact(v, f"{y}-03-31") for y, v in vals_by_year.items()]}}


@pytest.fixture
def facts():
    Y = [2022, 2023, 2024]
    cr = 1e7
    return {
        "cik": 1234,
        "facts": {"ifrs-full": {
            "Revenue": flow({y: v * cr for y, v in zip(Y, [1000, 1100, 1250])}),
            "CostOfSales": flow({y: v * cr for y, v in zip(Y, [600, 650, 720])}),
            "ProfitLossFromOperatingActivities": flow({y: v * cr for y, v in zip(Y, [200, 220, 260])}),
            "DepreciationAndAmortisationExpense": flow({y: v * cr for y, v in zip(Y, [40, 45, 50])}),
            "FinanceCosts": flow({y: v * cr for y, v in zip(Y, [10, 12, 11])}),
            "ProfitLossBeforeTax": flow({y: v * cr for y, v in zip(Y, [210, 230, 275])}),
            "IncomeTaxExpenseContinuingOperations": flow({y: v * cr for y, v in zip(Y, [50, 55, 66])}),
            "ProfitLoss": flow({y: v * cr for y, v in zip(Y, [160, 175, 209])}),
            "CashFlowsFromUsedInOperatingActivities": flow({y: v * cr for y, v in zip(Y, [150, 190, 230])}),
            "PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities": flow({y: -v * cr for y, v in zip(Y, [60, 70, 80])}),
            "Equity": stock({y: v * cr for y, v in zip(Y, [800, 900, 1020])}),
            "CurrentTradeReceivables": stock({y: v * cr for y, v in zip(Y, [180, 200, 240])}),
            "Inventories": stock({y: v * cr for y, v in zip(Y, [120, 130, 140])}),
            "CurrentTradePayables": stock({y: v * cr for y, v in zip(Y, [90, 95, 100])}),
            "LongtermBorrowings": stock({y: v * cr for y, v in zip(Y, [100, 90, 80])}),
            "ShorttermBorrowings": stock({y: v * cr for y, v in zip(Y, [20, 25, 30])}),
            "Assets": stock({y: v * cr for y, v in zip(Y, [1500, 1600, 1800])}),
        }},
    }


def test_sec_normalise(facts):
    c = sec_fetch.normalise(facts, {"us": "TEST", "nse": "TST", "name": "Test Co", "industry": "IT Services"})
    assert c["years"] == ["FY2022", "FY2023", "FY2024"]
    assert c["currency"] == "INR" and c["unit"] == "crore"
    assert c["pl"]["revenue"] == [1000, 1100, 1250]
    assert c["pl"]["ebitda"] == [240, 265, 310]
    assert c["bs"]["borrowings"] == [120, 115, 110]
    assert c["cf"]["capex"] == [60, 70, 80]
    assert c["bs"]["inventory"] == [120, 130, 140]
    assert c["pl"]["employee"] == [None, None, None]


def test_sec_prefers_latest_filing(facts):
    rev = facts["facts"]["ifrs-full"]["Revenue"]["units"]["INR"]
    rev.append(fact(1300e7, "2024-03-31", "2023-04-01", filed="2026-06-01"))  # restated later
    c = sec_fetch.normalise(facts, {"us": "T", "name": "T", "industry": "IT Services"})
    assert c["pl"]["revenue"][-1] == 1300


def test_sec_usd_scale(facts):
    facts["facts"]["ifrs-full"] = {"Revenue": flow({2024: 18_000_000_000}, unit="USD")}
    c = sec_fetch.normalise(facts, {"us": "T", "name": "T", "industry": "IT Services"})
    assert c["currency"] == "USD" and c["pl"]["revenue"] == [18000.0]


WIKI = {"results": {"bindings": [
    {"c": {"value": "http://www.wikidata.org/entity/Q1"}, "cLabel": {"value": "Alpha Paints Limited"},
     "exchName": {"value": "National Stock Exchange of India"}, "ticker": {"value": "ALPHAP"},
     "industries": {"value": "paint|chemical industry"}},
    {"c": {"value": "http://www.wikidata.org/entity/Q1"}, "cLabel": {"value": "Alpha Paints Limited"},
     "exchName": {"value": "Bombay Stock Exchange"}, "ticker": {"value": "500999"},
     "industries": {"value": "paint"}},
    {"c": {"value": "http://www.wikidata.org/entity/Q2"}, "cLabel": {"value": "Infosys Limited"},
     "exchName": {"value": "National Stock Exchange of India"}, "ticker": {"value": "INFY"},
     "industries": {"value": "information technology"}},
    {"c": {"value": "http://www.wikidata.org/entity/Q3"}, "cLabel": {"value": "Mystery Holdings"},
     "exchName": {"value": "Bombay Stock Exchange"}, "industries": {"value": ""}},
]}}


def test_wikidata_parse_and_merge():
    wiki = directory.parse_wikidata(WIKI)
    by = {w["qid"]: w for w in wiki}
    assert by["Q1"]["nse"] == "ALPHAP" and by["Q1"]["bse"] == "500999" and by["Q1"]["industry"] == "Paints"
    assert by["Q3"]["industry"] == "Unclassified"
    rows = directory.merge(SEED, wiki, [{"id": "sec-infy", "name": "Infosys", "symbol": "INFY",
                                         "industry": "IT Services"}])
    ids = {r["id"]: r for r in rows}
    assert ids["infy"]["auto"] == "sec-infy" and ids["infy"]["qid"] == "Q2"  # merged, not duplicated
    assert sum(1 for r in rows if r["name"].startswith("Infosys")) == 1
    assert ids["alphap"]["src"] == "wikidata" and ids["alphap"]["sector"] == "Materials"
    assert len({r["id"] for r in rows}) == len(rows)


def test_seed_integrity():
    syms = [s for _, s, _ in SEED]
    assert len(syms) == len(set(syms)), "duplicate symbols in seed"
    for _, _, ind in SEED:
        assert ind in taxonomy.INDUSTRY_TO_SECTOR, ind


def test_classify():
    assert taxonomy.classify(["automotive industry"]) == "Automobiles"
    assert taxonomy.classify(["tyre manufacturing"]) == "Auto Components"
    assert taxonomy.classify(["banking"]) == "Banks"
    assert taxonomy.classify([]) is None


def test_run_all_survives_network_failure(tmp_path, monkeypatch):
    from updater import common, run_all
    monkeypatch.setattr(common, "DATA_DIR", tmp_path)
    monkeypatch.setattr(sec_fetch, "DATA_DIR", tmp_path)
    monkeypatch.setattr(directory, "DATA_DIR", tmp_path)

    def boom(*a, **k):
        raise RuntimeError("offline")
    monkeypatch.setattr(sec_fetch, "get_json", boom)
    monkeypatch.setattr(directory, "get_json", boom)
    monkeypatch.setattr(run_all, "DATA_DIR", tmp_path)
    rc = run_all.main()
    meta = json.loads((tmp_path / "meta.json").read_text())
    d = json.loads((tmp_path / "directory.json").read_text())
    assert rc == 1 and meta["sources"]["wikidata"]["ok"] is False
    assert len(d["companies"]) == len(SEED)  # seed still published
