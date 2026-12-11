"""Generate FICTIONAL demo companies in Screener 'Data Sheet' layout, plus the blank template.

The demo companies are invented. They exist so the site can be tried without any
real data and so the importer can be tested. Each one is built to show a
different pattern of red flags.
"""
import datetime as dt
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.comments import Comment

ROOT = Path(__file__).resolve().parent.parent
YEARS = list(range(2018, 2026))  # FY2018..FY2025


def model(spec):
    """Build consistent annual statements from a handful of drivers."""
    n = len(YEARS)
    out = {k: [] for k in ["sales", "rm", "chInv", "pf", "omfr", "emp", "sga", "oth", "oi", "dep", "int", "pbt", "tax", "pat", "div",
                           "shareCap", "reserves", "borrowings", "otherLiab", "netBlock", "cwip", "investments", "otherAssets",
                           "receivables", "inventory", "cash", "shares", "cfo", "cfi", "cff", "price"]}
    rev = spec["rev0"]
    equity = spec["equity0"]
    net_block = spec["nb0"]
    cash = spec["cash0"]
    inv_prev = None
    rec_prev = None
    for i in range(n):
        g = spec["growth"][i]
        rev = rev * (1 + g) if i else rev
        cogs_pct = spec["cogs"][i]
        cogs = rev * cogs_pct
        inv = spec["dio"][i] * cogs / 365
        rec = spec["dso"][i] * rev / 365
        ch_inv = 0.4 * (inv - inv_prev) if inv_prev is not None else 0.0  # finished-goods part
        rm = cogs * 0.86 + ch_inv
        pf = cogs * 0.06
        omfr = cogs * 0.08
        emp = rev * spec["emp"]
        sga = rev * spec["sga"][i]
        oth = rev * 0.03
        ebitda = rev - (rm + pf + omfr - ch_inv) - emp - sga - oth
        dep = net_block * 0.08
        borrow = spec["debt"][i]
        interest = borrow * spec.get("rate", 0.095)
        oi = spec["oi"][i] if isinstance(spec["oi"], list) else rev * spec["oi"]
        pbt = ebitda + oi - dep - interest
        tax = max(pbt, 0) * 0.252
        pat = pbt - tax
        div = max(pat, 0) * spec["payout"]
        equity = equity + pat - div + spec.get("issue", [0] * n)[i]
        capex = spec["capex"][i] * rev
        cwip = spec["cwip"][i] * net_block
        net_block = net_block + capex - dep - (spec["cwip"][i] - (spec["cwip"][i - 1] if i else 0)) * net_block * 0.5
        investments = spec["invest"] * rev
        d_wc = (inv - (inv_prev or inv)) + (rec - (rec_prev or rec))
        cfo = pat + dep - d_wc + spec.get("cfo_adj", [0] * n)[i]
        cfi = -capex - (oi * 0.1)
        d_debt = borrow - (spec["debt"][i - 1] if i else borrow)
        cff = d_debt - div - interest + spec.get("issue", [0] * n)[i]
        cash = max(cash + cfo + cfi + cff, rev * 0.01)
        misc = rev * 0.05
        other_assets = rec + inv + cash + misc
        total = net_block + cwip + investments + other_assets
        share_cap = spec["sharecap"][i]
        other_liab = total - equity - borrow
        floor = rev * 0.12  # trade payables and provisions
        if other_liab < floor:  # top up miscellaneous assets so the balance sheet stays sensible
            misc += floor - other_liab
            other_assets = rec + inv + cash + misc
            total = net_block + cwip + investments + other_assets
            other_liab = total - equity - borrow
        vals = dict(sales=rev, rm=rm, chInv=ch_inv, pf=pf, omfr=omfr, emp=emp, sga=sga, oth=oth, oi=oi, dep=dep, int=interest,
                    pbt=pbt, tax=tax, pat=pat, div=div, shareCap=share_cap, reserves=equity - share_cap, borrowings=borrow,
                    otherLiab=other_liab, netBlock=net_block, cwip=cwip, investments=investments, otherAssets=other_assets,
                    receivables=rec, inventory=inv, cash=cash, shares=spec["shares"][i] * 1e7, cfo=cfo, cfi=cfi, cff=cff,
                    price=spec["pe"] * max(pat, rev * 0.01) / (spec["shares"][i]))
        for k, v in vals.items():
            out[k].append(round(v, 2))
        inv_prev, rec_prev = inv, rec
    return out


def rep(v, n=len(YEARS)):
    return [v] * n


SPECS = [
    dict(name="Kaveri Home Care Ltd (FICTIONAL DEMO)", industry="FMCG - Personal & Household",
         rev0=2400, growth=[0, .11, .12, .10, .13, .12, .11, .12], cogs=rep(.48), dso=rep(18), dio=[45, 44, 43, 41, 40, 39, 38, 37],
         emp=.08, sga=rep(.21), oi=.012, equity0=1500, nb0=900, cash0=150, debt=[150, 140, 120, 100, 80, 60, 40, 30],
         payout=.45, capex=rep(.05), cwip=rep(.06), invest=.06, sharecap=rep(40), shares=rep(20), pe=45),
    dict(name="Nilgiri Personal Care Ltd (FICTIONAL DEMO)", industry="FMCG - Personal & Household",
         rev0=1800, growth=[0, .12, .10, .08, .07, .06, .05, .04], cogs=[.50, .51, .52, .53, .55, .57, .58, .59],
         dso=[22, 25, 30, 38, 46, 55, 64, 72], dio=[50, 52, 54, 55, 57, 58, 60, 62], emp=.09,
         sga=[.20, .20, .20, .20, .20, .20, .20, .20], oi=.010, equity0=1100, nb0=700, cash0=120,
         debt=[120, 140, 170, 210, 260, 320, 380, 450], payout=.40, capex=rep(.05), cwip=rep(.05), invest=.04,
         sharecap=rep(30), shares=rep(15), pe=30, cfo_adj=[0, 0, 0, -20, -40, -60, -80, -90]),
    dict(name="Sahyadri Consumer Products Ltd (FICTIONAL DEMO)", industry="FMCG - Personal & Household",
         rev0=1500, growth=[0, .09, .15, .18, .20, .14, .10, .06], cogs=rep(.55), dso=rep(30), dio=rep(55), emp=.08,
         sga=[.22, .22, .23, .24, .24, .25, .25, .25], oi=.004, equity0=600, nb0=900, cash0=60,
         debt=[500, 650, 850, 1100, 1350, 1550, 1700, 1800], rate=.105, payout=.10,
         capex=[.10, .14, .18, .20, .18, .12, .08, .06], cwip=[.10, .20, .35, .45, .45, .40, .38, .36], invest=.01,
         sharecap=[25, 25, 25, 28, 28, 32, 32, 32], shares=[12.5, 12.5, 12.5, 14, 14, 16, 16, 16], pe=22,
         issue=[0, 0, 0, 180, 0, 220, 0, 0]),
    dict(name="Ganga Household Products Ltd (FICTIONAL DEMO)", industry="FMCG - Personal & Household",
         rev0=900, growth=[0, .05, .03, -.02, .04, .02, -.03, -.08], cogs=rep(.52), dso=rep(35),
         dio=[60, 66, 74, 84, 92, 100, 110, 122], emp=.10, sga=rep(.24),
         oi=[40, 45, 50, 55, 60, 62, 66, 70], equity0=1300, nb0=500, cash0=400, debt=rep(40),
         payout=.60, capex=rep(.03), cwip=rep(.03), invest=.35, sharecap=rep(20), shares=rep(10), pe=25),
]


def write_screener(spec, path):
    d = model(spec)
    wb = Workbook()
    ws = wb.active
    ws.title = "Data Sheet"
    r = 1

    def put(label, values=None, bold=False, dates=False):
        nonlocal r
        ws.cell(r, 1, label).font = Font(bold=bold)
        if values is not None:
            for j, v in enumerate(values):
                c = ws.cell(r, 2 + j, v)
                if dates:
                    c.number_format = "mmm-yy"
        r += 1
        return r - 1

    dates = [dt.datetime(y, 3, 31) for y in YEARS]
    put("COMPANY NAME", [spec["name"]], bold=True)
    r += 1
    put("META", bold=True)
    put("Number of shares", [d["shares"][-1]])
    put("Face Value", [2])
    put("Current Price", [d["price"][-1]])
    put("Market Capitalization", [round(d["price"][-1] * d["shares"][-1] / 1e7, 2)])
    r += 1
    put("PROFIT & LOSS", bold=True)
    put("Report Date", dates, dates=True)
    rows = {}
    for lab, k in [("Sales", "sales"), ("Raw Material Cost", "rm"), ("Change in Inventory", "chInv"), ("Power and Fuel", "pf"),
                   ("Other Mfr. Exp", "omfr"), ("Employee Cost", "emp"), ("Selling and admin", "sga"), ("Other Expenses", "oth"),
                   ("Other Income", "oi"), ("Depreciation", "dep"), ("Interest", "int"), ("Profit before tax", "pbt"),
                   ("Tax", "tax"), ("Net profit", "pat"), ("Dividend Amount", "div")]:
        rows[k] = put(lab, d[k])
    r += 1
    put("Quarters", bold=True)
    put("Report Date", [dt.datetime(2025, m, 1) for m in (6, 9, 12)], dates=True)
    put("Sales", [round(d["sales"][-1] / 4, 2)] * 3)
    r += 1
    put("BALANCE SHEET", bold=True)
    put("Report Date", dates, dates=True)
    first = r
    for lab, k in [("Equity Share Capital", "shareCap"), ("Reserves", "reserves"), ("Borrowings", "borrowings"), ("Other Liabilities", "otherLiab")]:
        put(lab, d[k])
    tl = put("Total", [None] * len(YEARS))
    for j in range(len(YEARS)):  # live SUM formulas, like the real export
        col = ws.cell(tl, 2 + j).column_letter
        ws.cell(tl, 2 + j, f"=SUM({col}{first}:{col}{tl - 1})")
    first = r
    for lab, k in [("Net Block", "netBlock"), ("Capital Work in Progress", "cwip"), ("Investments", "investments"), ("Other Assets", "otherAssets")]:
        put(lab, d[k])
    ta = put("Total", [None] * len(YEARS))
    for j in range(len(YEARS)):
        col = ws.cell(ta, 2 + j).column_letter
        ws.cell(ta, 2 + j, f"=SUM({col}{first}:{col}{ta - 1})")
    put("Receivables", d["receivables"])
    put("Inventory", d["inventory"])
    put("Cash & Bank", d["cash"])
    put("No. of Equity Shares", d["shares"])
    put("New Bonus Shares", [None] * len(YEARS))
    put("Face value", [2] * len(YEARS))
    r += 1
    put("CASH FLOW:", bold=True)
    put("Report Date", dates, dates=True)
    put("Cash from Operating Activity", d["cfo"])
    put("Cash from Investing Activity", d["cfi"])
    put("Cash from Financing Activity", d["cff"])
    put("Net Cash Flow", [round(a + b + c, 2) for a, b, c in zip(d["cfo"], d["cfi"], d["cff"])])
    r += 1
    put("PRICE:", [round(p, 2) for p in d["price"]], bold=True)
    r += 1
    put("DERIVED:", bold=True)
    put("Adjusted Equity Shares in Cr", [s / 1e7 for s in d["shares"]])
    ws["A1"].comment = Comment("Fictional demo company generated for India Company Analyser", "generator")
    wb.save(path)
    return d


def write_template(path):
    wb = Workbook()
    ws = wb.active
    ws.title = "Data"
    ws["A1"] = "India Company Analyser template"
    ws["A1"].font = Font(bold=True, size=13)
    ws["A2"] = "Fill the yellow cells. Amounts in ₹ crore (or US$ million if Currency says USD). Leave unknown cells blank."
    ws["A4"], ws["B4"] = "Company name", "Example Industries Ltd"
    ws["A5"], ws["B5"] = "Industry", "Chemicals"
    ws["A6"], ws["B6"] = "Currency", "INR crore"
    ws["A8"] = "Line item"
    for j, y in enumerate(range(2021, 2026)):
        ws.cell(8, 2 + j, f"FY{y}").font = Font(bold=True)
    sys.path.insert(0, str(ROOT))
    rows = ["Revenue", "Cost of goods sold", "Employee cost", "Other operating expenses", "Other income", "Depreciation",
            "Interest (finance cost)", "Profit before tax", "Tax", "Net profit", "Dividends paid",
            "Equity (share capital + reserves)", "Borrowings (short + long term)", "Trade receivables", "Inventory",
            "Trade payables", "Cash & bank", "Net fixed assets", "Capital work in progress", "Total assets",
            "Cash from operations", "Capital expenditure", "Cash from investing", "Cash from financing", "Shares outstanding"]
    example = {"Revenue": [1000, 1120, 1250, 1380, 1500], "Cost of goods sold": [560, 630, 700, 770, 840],
               "Employee cost": [90, 98, 108, 118, 128], "Other operating expenses": [150, 165, 180, 196, 210],
               "Other income": [10, 12, 12, 14, 15], "Depreciation": [40, 44, 48, 52, 56], "Interest (finance cost)": [20, 21, 22, 22, 21],
               "Tax": [38, 44, 51, 59, 65], "Equity (share capital + reserves)": [700, 780, 870, 970, 1080],
               "Borrowings (short + long term)": [220, 230, 235, 230, 220], "Trade receivables": [150, 170, 195, 220, 245],
               "Inventory": [110, 125, 140, 152, 165], "Trade payables": [90, 100, 112, 122, 132], "Cash & bank": [40, 45, 52, 60, 70],
               "Net fixed assets": [500, 540, 580, 620, 650], "Total assets": [1150, 1260, 1390, 1520, 1650],
               "Cash from operations": [110, 120, 135, 150, 168], "Capital expenditure": [70, 84, 88, 92, 86]}
    yellow = PatternFill("solid", fgColor="FFF2A8")
    for i, lab in enumerate(rows):
        ws.cell(9 + i, 1, lab)
        for j in range(5):
            c = ws.cell(9 + i, 2 + j, example.get(lab, [None] * 5)[j])
            c.fill = yellow
    ws.column_dimensions["A"].width = 36
    ws["A36"] = "Example figures (row values above) are illustrative only - replace them with the company's numbers."
    wb.save(path)


if __name__ == "__main__":
    fx = ROOT / "tests" / "fixtures"
    fx.mkdir(parents=True, exist_ok=True)
    for s in SPECS:
        slug = s["name"].split()[0].lower()
        write_screener(s, fx / f"screener_{slug}.xlsx")
        print("wrote", slug)
    write_template(ROOT / "site" / "template.xlsx")
    print("wrote template")
