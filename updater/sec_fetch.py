"""Download annual financials for Indian companies that file with the US SEC.

Source: SEC EDGAR XBRL "company facts" API (data.sec.gov). SEC data is public
information that may be copied and redistributed. These companies file Form
20-F under IFRS (taxonomy "ifrs-full").
"""
from datetime import date

from .common import DATA_DIR, get_json, write_json

TICKERS_URL = "https://www.sec.gov/files/company_tickers.json"
FACTS_URL = "https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json"

# US ticker -> NSE symbol, display name, industry (from updater/taxonomy.py)
SEC_COMPANIES = [
    {"us": "INFY", "nse": "INFY", "name": "Infosys", "industry": "IT Services"},
    {"us": "WIT", "nse": "WIPRO", "name": "Wipro", "industry": "IT Services"},
    {"us": "RDY", "nse": "DRREDDY", "name": "Dr. Reddy's Laboratories", "industry": "Pharmaceuticals"},
    {"us": "MMYT", "nse": None, "name": "MakeMyTrip", "industry": "Hotels & Travel"},
    {"us": "YTRA", "nse": None, "name": "Yatra Online", "industry": "Hotels & Travel"},
    {"us": "SIFY", "nse": None, "name": "Sify Technologies", "industry": "Telecom Services"},
]

ANNUAL_FORMS = {"20-F", "20-F/A", "10-K", "10-K/A", "40-F"}

# Our field -> candidate XBRL concepts, tried in order (first with data wins per year)
FLOW = {
    "revenue": ["Revenue", "RevenueFromContractsWithCustomers", "Revenues"],
    "cogs": ["CostOfSales", "CostOfRevenue", "CostOfGoodsAndServicesSold"],
    "employee": ["EmployeeBenefitsExpense"],
    "depreciation": ["DepreciationAndAmortisationExpense",
                     "DepreciationAmortisationAndImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss",
                     "DepreciationExpense"],
    "ebit": ["ProfitLossFromOperatingActivities", "OperatingIncomeLoss"],
    "interest": ["FinanceCosts", "InterestExpense"],
    "otherIncome": ["FinanceIncome", "OtherIncome"],
    "pbt": ["ProfitLossBeforeTax"],
    "tax": ["IncomeTaxExpenseContinuingOperations"],
    "pat": ["ProfitLoss", "ProfitLossAttributableToOwnersOfParent"],
    "dividend": ["DividendsPaidClassifiedAsFinancingActivities", "DividendsPaid"],
    "cfo": ["CashFlowsFromUsedInOperatingActivities"],
    "cfi": ["CashFlowsFromUsedInInvestingActivities"],
    "cff": ["CashFlowsFromUsedInFinancingActivities"],
    "capexPPE": ["PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities"],
    "capexIntang": ["PurchaseOfIntangibleAssetsClassifiedAsInvestingActivities"],
}
STOCK = {
    "equity": ["Equity", "EquityAttributableToOwnersOfParent"],
    "totalAssets": ["Assets"],
    "currentAssets": ["CurrentAssets"],
    "currentLiabilities": ["CurrentLiabilities"],
    "receivables": ["CurrentTradeReceivables", "TradeAndOtherCurrentReceivables", "TradeReceivables"],
    "inventory": ["Inventories", "CurrentInventoriesHeldForSale"],
    "payables": ["CurrentTradePayables", "TradeAndOtherCurrentPayablesToTradeSuppliers",
                 "TradeAndOtherCurrentPayables"],
    "cash": ["CashAndCashEquivalents"],
    "netBlock": ["PropertyPlantAndEquipment"],
    "stBorrow": ["ShorttermBorrowings", "CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings",
                 "CurrentBorrowings"],
    "ltBorrow": ["LongtermBorrowings", "NoncurrentPortionOfNoncurrentBorrowings", "NoncurrentBorrowings"],
    "curLTD": ["CurrentPortionOfLongtermBorrowings"],
    "leaseCur": ["CurrentLeaseLiabilities"],
    "leaseNon": ["NoncurrentLeaseLiabilities"],
}


def _days(a, b):
    return (date.fromisoformat(b) - date.fromisoformat(a)).days


def _series(facts, concept, kind):
    """Return {period_end: value, ...} and the unit used, for annual facts only."""
    node = facts.get("facts", {}).get("ifrs-full", {}).get(concept) or \
        facts.get("facts", {}).get("us-gaap", {}).get(concept)
    if not node:
        return {}, None
    units = node.get("units", {})
    unit = "INR" if "INR" in units else ("USD" if "USD" in units else None)
    if not unit:
        return {}, None
    best = {}
    for f in units[unit]:
        if f.get("form") not in ANNUAL_FORMS or "end" not in f:
            continue
        if kind == "flow":
            if "start" not in f or not (330 <= _days(f["start"], f["end"]) <= 400):
                continue
        elif "start" in f:
            continue
        prev = best.get(f["end"])
        if prev is None or f.get("filed", "") >= prev.get("filed", ""):
            best[f["end"]] = f
    return {end: f["val"] for end, f in best.items()}, unit


def normalise(facts, cfg, max_years=10):
    raw, units = {}, set()
    for field, concepts in list(FLOW.items()) + list(STOCK.items()):
        kind = "flow" if field in FLOW else "stock"
        merged = {}
        for c in concepts:
            s, u = _series(facts, c, kind)
            if u:
                units.add(u)
            for end, v in s.items():
                merged.setdefault(end, v)
        raw[field] = merged

    # Fiscal year ends = dates where revenue is reported (annual)
    ends = sorted(raw["revenue"].keys())[-max_years:]
    if not ends:
        raise ValueError("no annual revenue found")
    currency = "INR" if "INR" in units else "USD"
    scale = 1e7 if currency == "INR" else 1e6  # -> ₹ crore or US$ million

    def col(field, sign=1):
        return [None if raw[field].get(e) is None else round(sign * raw[field][e] / scale, 2) for e in ends]

    def add(*cols):
        out = []
        for vals in zip(*cols):
            if all(v is None for v in vals):
                out.append(None)
            else:
                out.append(round(sum(v or 0 for v in vals), 2))
        return out

    pl = {k: col(k) for k in ["revenue", "cogs", "employee", "depreciation", "ebit", "interest",
                              "otherIncome", "pbt", "tax", "pat"]}
    pl["ebitda"] = [None if e is None else round(e + (d or 0), 2) for e, d in zip(pl["ebit"], pl["depreciation"])]
    pl["dividend"] = [None if v is None else abs(v) for v in col("dividend")]

    bs = {k: col(k) for k in ["equity", "totalAssets", "currentAssets", "currentLiabilities", "receivables",
                              "inventory", "payables", "cash", "netBlock"]}
    bs["borrowings"] = add(col("stBorrow"), col("ltBorrow"), col("curLTD"))
    bs["leases"] = add(col("leaseCur"), col("leaseNon"))
    cf = {k: col(k) for k in ["cfo", "cfi", "cff"]}
    capex = add(col("capexPPE"), col("capexIntang"))
    cf["capex"] = [None if v is None else abs(v) for v in capex]

    # FY label = calendar year in which the fiscal year ends (Mar-2025 -> FY2025), same as the site's importer
    years = [f"FY{e[:4]}" for e in ends]

    return {
        "id": "sec-" + cfg["us"].lower(),
        "name": cfg["name"],
        "symbol": cfg.get("nse"),
        "usTicker": cfg["us"],
        "industry": cfg["industry"],
        "source": "sec",
        "sourceLabel": "US SEC filings (Form 20-F, IFRS, consolidated)",
        "sourceUrl": f"https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK={facts.get('cik')}&type=20-F",
        "currency": currency,
        "unit": "crore" if currency == "INR" else "million",
        "periodEnds": ends,
        "years": years,
        "pl": pl, "bs": bs, "cf": cf,
        "notes": ["Figures are consolidated, as filed with the US SEC under IFRS. "
                  "Cost of sales is used as the cost base for inventory and payable days."],
    }


def resolve_ciks(tickers_json):
    out = {}
    for row in tickers_json.values():
        out[row["ticker"].upper()] = int(row["cik_str"])
    return out


def run(log):
    status = {"source": "sec", "ok": [], "failed": []}
    try:
        ciks = resolve_ciks(get_json(TICKERS_URL))
    except Exception as e:  # network or format problem: keep previous files
        status["failed"].append({"what": "ticker list", "error": str(e)[:200]})
        log(f"SEC: could not load ticker list: {e}")
        return status
    for cfg in SEC_COMPANIES:
        cik = ciks.get(cfg["us"])
        if not cik:
            status["failed"].append({"what": cfg["us"], "error": "ticker not found at SEC (delisted?)"})
            continue
        try:
            facts = get_json(FACTS_URL.format(cik=cik))
            company = normalise(facts, cfg)
            write_json(DATA_DIR / "companies" / f"{company['id']}.json", company)
            status["ok"].append({"id": company["id"], "latest": company["years"][-1]})
            log(f"SEC: {cfg['us']} ok, {company['years'][0]}..{company['years'][-1]}")
        except Exception as e:
            status["failed"].append({"what": cfg["us"], "error": str(e)[:200]})
            log(f"SEC: {cfg['us']} failed: {e}")
    return status
