/* Read a company's financials from a spreadsheet the user downloaded themselves.
   Supported: Screener.in "Export to Excel" (sheet "Data Sheet") and this site's own template.
   Everything runs in the browser; files are never uploaded anywhere. */
(function (root) {
  "use strict";
  const IA = root.IA;

  const norm = s => String(s == null ? "" : s).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();

  function cellValue(v) {
    if (v === null || v === undefined) return null;
    if (v instanceof Date) return v;
    if (typeof v === "object") {
      if ("result" in v) return cellValue(v.result);
      if ("formula" in v || "sharedFormula" in v) return null; // formula without a cached result
      if (v.richText) return v.richText.map(r => r.text).join("");
      if ("text" in v) return v.text;
      if ("error" in v) return null;
      return null;
    }
    return v;
  }
  const num = v => {
    v = cellValue(v);
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string") { const t = v.replace(/[,₹\s]/g, ""); if (t !== "" && !isNaN(+t)) return +t; }
    return null;
  };
  function toDate(v) {
    v = cellValue(v);
    if (v instanceof Date) return v;
    if (typeof v === "number" && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400000)); // Excel serial
    if (typeof v === "string") {
      const m = v.match(/^(?:FY)?\s*(\d{4})$/i); if (m) return new Date(Date.UTC(+m[1], 2, 31));
      const d = new Date(v); if (!isNaN(d)) return d;
    }
    return null;
  }
  // Label the fiscal year by the calendar year in which it ends (Mar-2025 -> FY2025)
  const fyLabel = d => "FY" + d.getUTCFullYear();

  // ExcelJS worksheet -> 2-D array of raw values (1-based columns become 0-based)
  IA.sheetToGrid = function (ws) {
    const grid = [];
    ws.eachRow({ includeEmpty: true }, (row, r) => {
      const arr = [];
      row.eachCell({ includeEmpty: true }, (cell, c) => { arr[c - 1] = cell.value; });
      grid[r - 1] = arr;
    });
    for (let i = 0; i < grid.length; i++) if (!grid[i]) grid[i] = [];
    return grid;
  };

  // ---------------- Screener "Data Sheet" ----------------
  const SECTIONS = { "profit and loss": "pl", "quarters": "q", "balance sheet": "bs", "cash flow": "cf", "price": "price", "derived": "derived", "meta": "meta" };
  const PL_MAP = {
    "sales": "sales", "revenue": "sales", "raw material cost": "rm", "change in inventory": "chInv", "power and fuel": "pf",
    "other mfr exp": "omfr", "employee cost": "emp", "selling and admin": "sga", "other expenses": "oth",
    "other income": "oi", "depreciation": "dep", "interest": "int", "profit before tax": "pbt", "tax": "tax",
    "net profit": "pat", "dividend amount": "div",
  };
  const BS_MAP = {
    "equity share capital": "shareCap", "reserves": "reserves", "borrowings": "borrowings", "other liabilities": "otherLiab",
    "net block": "netBlock", "capital work in progress": "cwip", "investments": "investments", "other assets": "otherAssets",
    "receivables": "receivables", "inventory": "inventory", "cash and bank": "cash", "no of equity shares": "shares",
    "new bonus shares": "bonus", "face value": "faceValue",
  };
  const CF_MAP = {
    "cash from operating activity": "cfo", "cash from investing activity": "cfi", "cash from financing activity": "cff", "net cash flow": "net",
  };

  IA.looksLikeScreener = grid => grid.some(r => norm(cellValue(r[0])) === "profit and loss") &&
    grid.some(r => norm(cellValue(r[0])) === "report date");

  IA.parseScreenerGrid = function (grid) {
    const warn = [];
    let name = null, section = null, cols = null;
    const raw = { pl: {}, bs: {}, cf: {}, price: null, meta: {} };
    const yearsBySec = {};
    let totals = 0;
    for (let r = 0; r < grid.length; r++) {
      const row = grid[r] || [];
      const lab = norm(cellValue(row[0]));
      if (!lab) continue;
      if (lab === "company name") { name = String(cellValue(row[1]) || "").trim(); continue; }
      if (SECTIONS[lab] !== undefined) {
        section = SECTIONS[lab]; cols = null;
        if (section === "price" && cols === null) raw._priceRow = r; // PRICE values may sit on the header row itself
        continue;
      }
      if (lab === "report date") {
        cols = [];
        for (let c = 1; c < row.length; c++) { const d = toDate(row[c]); if (d) cols.push({ c, y: fyLabel(d), d }); }
        if (section) yearsBySec[section] = cols;
        continue;
      }
      if (section === "meta") {
        raw.meta[lab] = num(row[1]);
        continue;
      }
      if (!cols || !["pl", "bs", "cf"].includes(section)) continue;
      let key = null;
      if (section === "pl") key = PL_MAP[lab];
      if (section === "bs") {
        if (lab === "total") { key = totals === 0 ? "totalLiab" : "totalAssets"; totals++; }
        else key = BS_MAP[lab];
      }
      if (section === "cf") key = CF_MAP[lab];
      if (!key) continue;
      const vals = {};
      cols.forEach(({ c, y }) => { vals[y] = num(row[c]); });
      if (key !== "totalLiab" && key !== "totalAssets" && Object.values(vals).every(v => v === null) && row.slice(1).some(v => v && typeof v === "object" && ("formula" in v || "sharedFormula" in v)))
        warn.push(`"${cellValue(row[0])}" has formulas without saved values - open the file in Excel and save it once, then try again.`);
      raw[section][key] = vals;
    }
    // META can also appear as loose rows before the first section
    grid.forEach(row => {
      const lab = norm(cellValue((row || [])[0]));
      if (["number of shares", "face value", "current price", "market capitalization"].includes(lab) && raw.meta[lab] == null) raw.meta[lab] = num(row[1]);
    });
    if (raw._priceRow !== undefined && yearsBySec.pl) {
      const row = grid[raw._priceRow];
      raw.price = {};
      yearsBySec.pl.forEach(({ c, y }) => { raw.price[y] = num(row[c]); });
    }
    if (!yearsBySec.pl || !yearsBySec.pl.length) throw new Error("Could not find the profit & loss years in this file.");

    const years = Array.from(new Set([...(yearsBySec.pl || []), ...(yearsBySec.bs || [])].map(x => x.y)))
      .sort((a, b) => +a.slice(2) - +b.slice(2));
    const col = (sec, k) => years.map(y => { const s = raw[sec][k]; return s && s[y] !== undefined ? s[y] : null; });
    const P = {}; Object.values(PL_MAP).forEach(k => (P[k] = col("pl", k)));
    const B = {}; [...Object.values(BS_MAP), "totalLiab", "totalAssets"].forEach(k => (B[k] = col("bs", k)));
    const C = {}; Object.values(CF_MAP).forEach(k => (C[k] = col("cf", k)));

    // Tax may be stored as an amount or as a percentage of PBT: test against net profit
    let tax = P.tax.slice();
    const tests = years.map((_, i) => [P.pbt[i], P.tax[i], P.pat[i]]).filter(t => t.every(v => v !== null) && Math.abs(t[0]) > 1);
    if (tests.length) {
      const errAmt = tests.map(([p, t, n]) => Math.abs(p - t - n) / Math.abs(p)).sort()[Math.floor(tests.length / 2)];
      const errPct = tests.map(([p, t, n]) => Math.abs(p * (1 - t / 100) - n) / Math.abs(p)).sort()[Math.floor(tests.length / 2)];
      if (errPct < errAmt) tax = years.map((_, i) => (P.pbt[i] !== null && P.tax[i] !== null ? P.pbt[i] * P.tax[i] / 100 : null));
    }
    // Change-in-inventory sign: pick the sign that makes the P&L add up
    const add = (...xs) => (xs.some(v => v !== null) ? xs.reduce((s, v) => s + (v || 0), 0) : null);
    const base = years.map((_, i) => add(P.rm[i], P.pf[i], P.omfr[i]));
    const otherCost = years.map((_, i) => add(P.emp[i], P.sga[i], P.oth[i]));
    function idErr(sign) {
      const e = years.map((_, i) => {
        const vals = [P.sales[i], P.pbt[i]];
        if (vals.some(v => v === null) || !P.sales[i]) return null;
        const cost = (base[i] || 0) + sign * (P.chInv[i] || 0) + (otherCost[i] || 0);
        const pbt = P.sales[i] - cost + (P.oi[i] || 0) - (P.dep[i] || 0) - (P.int[i] || 0);
        return Math.abs(pbt - P.pbt[i]) / Math.abs(P.sales[i]);
      }).filter(v => v !== null).sort((a, b) => a - b);
      return e.length ? e[Math.floor(e.length / 2)] : Infinity;
    }
    const eMinus = idErr(-1), ePlus = idErr(1);
    const sign = ePlus < eMinus ? 1 : -1;
    if (Math.min(eMinus, ePlus) > 0.02 && Number.isFinite(Math.min(eMinus, ePlus)))
      warn.push("The expense lines do not fully add up to profit before tax (exceptional items?). EBITDA is taken as PBT + interest + depreciation - other income.");
    const cogs = years.map((_, i) => (base[i] === null ? null : base[i] + sign * (P.chInv[i] || 0)));
    const ebitda = years.map((_, i) => (P.pbt[i] === null ? null : P.pbt[i] + (P.int[i] || 0) + (P.dep[i] || 0) - (P.oi[i] || 0)));
    const equity = years.map((_, i) => add(B.shareCap[i], B.reserves[i]));
    // "Total" rows are formulas in the export; if Excel never saved their values, rebuild them from the parts
    years.forEach((_, i) => {
      if (B.totalAssets[i] === null) B.totalAssets[i] = add(B.netBlock[i], B.cwip[i], B.investments[i], B.otherAssets[i]);
      if (B.totalLiab[i] === null) B.totalLiab[i] = add(B.shareCap[i], B.reserves[i], B.borrowings[i], B.otherLiab[i]);
    });
    years.forEach((y, i) => {
      const tl = B.totalLiab[i], ta = B.totalAssets[i];
      if (tl !== null && ta !== null && Math.abs(tl - ta) > 0.01 * Math.max(Math.abs(ta), 1))
        warn.push(`${y}: balance sheet totals differ (${tl} vs ${ta}).`);
    });
    const shares = B.shares;
    const price = raw.price ? years.map(y => (raw.price[y] !== undefined ? raw.price[y] : null)) : null;
    const company = {
      name: name || "Imported company",
      source: "upload", sourceLabel: "Screener.in export (uploaded by you)", currency: "INR", unit: "crore",
      years,
      pl: { revenue: P.sales, cogs, employee: P.emp, ebitda, depreciation: P.dep, interest: P.int, otherIncome: P.oi,
        pbt: P.pbt, tax, pat: P.pat, dividend: P.div },
      bs: { equity, borrowings: B.borrowings, otherLiab: B.otherLiab, totalAssets: B.totalAssets.map((v, i) => v !== null ? v : B.totalLiab[i]),
        netBlock: B.netBlock, cwip: B.cwip, investments: B.investments, otherAssets: B.otherAssets,
        receivables: B.receivables, inventory: B.inventory, cash: B.cash, payables: years.map(() => null) },
      cf: { cfo: C.cfo, cfi: C.cfi, cff: C.cff, capex: years.map(() => null) },
      shares, price,
      marketCap: raw.meta["market capitalization"], currentPrice: raw.meta["current price"],
      notes: ["Screener exports do not separate trade payables, so payable days and the cash conversion cycle are not available unless you add payables (Data tab).",
        "Cost of goods = raw materials + power & fuel + other manufacturing expenses, adjusted for change in inventory."],
    };
    const found = { revenue: P.sales.some(v => v !== null), pbt: P.pbt.some(v => v !== null), receivables: B.receivables.some(v => v !== null),
      inventory: B.inventory.some(v => v !== null), cfo: C.cfo.some(v => v !== null), borrowings: B.borrowings.some(v => v !== null) };
    if (!found.revenue) throw new Error("No sales/revenue row found - is this a Screener 'Export to Excel' file?");
    return { company, warnings: warn, found, format: "screener" };
  };

  // ---------------- This site's template ----------------
  IA.TEMPLATE_ROWS = [
    ["Revenue", "pl.revenue"], ["Cost of goods sold", "pl.cogs"], ["Employee cost", "pl.employee"],
    ["Other operating expenses", "pl.otherExp"], ["Other income", "pl.otherIncome"], ["Depreciation", "pl.depreciation"],
    ["Interest (finance cost)", "pl.interest"], ["Profit before tax", "pl.pbt"], ["Tax", "pl.tax"], ["Net profit", "pl.pat"],
    ["Dividends paid", "pl.dividend"], ["Equity (share capital + reserves)", "bs.equity"],
    ["Borrowings (short + long term)", "bs.borrowings"], ["Trade receivables", "bs.receivables"], ["Inventory", "bs.inventory"],
    ["Trade payables", "bs.payables"], ["Cash & bank", "bs.cash"], ["Net fixed assets", "bs.netBlock"],
    ["Capital work in progress", "bs.cwip"], ["Total assets", "bs.totalAssets"], ["Cash from operations", "cf.cfo"],
    ["Capital expenditure", "cf.capex"], ["Cash from investing", "cf.cfi"], ["Cash from financing", "cf.cff"],
    ["Shares outstanding", "shares"],
  ];
  IA.looksLikeTemplate = grid => grid.some(r => norm(cellValue((r || [])[0])) === "line item");
  IA.parseTemplateGrid = function (grid) {
    const warn = [];
    const meta = {};
    let hdr = -1, cols = [];
    grid.forEach((row, r) => {
      const lab = norm(cellValue((row || [])[0]));
      if (["company name", "industry", "currency"].includes(lab)) meta[lab] = String(cellValue(row[1]) || "").trim();
      if (lab === "line item" && hdr < 0) {
        hdr = r;
        for (let c = 1; c < row.length; c++) { const d = toDate(row[c]); if (d) cols.push({ c, y: fyLabel(d) }); }
      }
    });
    if (hdr < 0 || !cols.length) throw new Error("Template header row ('Line item' + years) not found.");
    const years = cols.map(x => x.y);
    const c = { pl: {}, bs: {}, cf: {} };
    const want = {}; IA.TEMPLATE_ROWS.forEach(([l, p]) => (want[norm(l)] = p));
    for (let r = hdr + 1; r < grid.length; r++) {
      const row = grid[r] || [];
      const p = want[norm(cellValue(row[0]))];
      if (!p) continue;
      const vals = cols.map(({ c: cc }) => num(row[cc]));
      const [a, b] = p.split(".");
      if (b) c[a][b] = vals; else c[a] = vals;
    }
    const n = years.length, z = () => new Array(n).fill(null);
    ["revenue", "cogs", "employee", "otherExp", "otherIncome", "depreciation", "interest", "pbt", "tax", "pat", "dividend"].forEach(k => (c.pl[k] = c.pl[k] || z()));
    ["equity", "borrowings", "receivables", "inventory", "payables", "cash", "netBlock", "cwip", "totalAssets"].forEach(k => (c.bs[k] = c.bs[k] || z()));
    ["cfo", "capex", "cfi", "cff"].forEach(k => (c.cf[k] = c.cf[k] || z()));
    c.pl.pbt = c.pl.pbt.map((v, i) => {
      if (v !== null) return v;
      const p = c.pl, parts = [p.revenue[i], p.cogs[i], p.employee[i], p.otherExp[i]];
      if (parts[0] === null) return null;
      return p.revenue[i] - (p.cogs[i] || 0) - (p.employee[i] || 0) - (p.otherExp[i] || 0) + (p.otherIncome[i] || 0) - (p.depreciation[i] || 0) - (p.interest[i] || 0);
    });
    c.pl.ebitda = c.pl.pbt.map((v, i) => (v === null ? null : v + (c.pl.interest[i] || 0) + (c.pl.depreciation[i] || 0) - (c.pl.otherIncome[i] || 0)));
    c.pl.pat = c.pl.pat.map((v, i) => (v !== null ? v : (c.pl.pbt[i] !== null ? c.pl.pbt[i] - (c.pl.tax[i] || 0) : null)));
    const cur = /usd|\$/i.test(meta.currency || "") ? "USD" : "INR";
    if (!c.pl.revenue.some(v => v !== null)) throw new Error("No revenue figures found in the template.");
    return {
      company: { name: meta["company name"] || "Imported company", industry: meta.industry || null,
        source: "upload", sourceLabel: "Your own data (template)", currency: cur, unit: cur === "INR" ? "crore" : "million",
        years, pl: c.pl, bs: c.bs, cf: c.cf, shares: c.shares || null, notes: [] },
      warnings: warn, found: {}, format: "template",
    };
  };

  // ---------------- entry point ----------------
  IA.parseGrid = function (grid) {
    if (IA.looksLikeScreener(grid)) return IA.parseScreenerGrid(grid);
    if (IA.looksLikeTemplate(grid)) return IA.parseTemplateGrid(grid);
    throw new Error("This file doesn't look like a Screener export or this site's template.");
  };

  IA.importWorkbook = async function (buffer) {
    const ExcelJS = root.ExcelJS;
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buffer); }
    catch (e) {
      // Some exports carry comment/drawing parts ExcelJS cannot read: strip them and retry.
      if (!root.JSZip) throw e;
      const zip = await root.JSZip.loadAsync(buffer);
      for (const f of Object.keys(zip.files)) {
        if (/comments\d*\.xml$|vmlDrawing|drawings\//.test(f)) zip.remove(f);
        else if (/worksheets\/_rels\/.*\.rels$/.test(f)) {
          const t = await zip.file(f).async("string");
          zip.file(f, t.replace(/<Relationship[^>]*(comments|vmlDrawing|drawing)[^>]*\/>/g, ""));
        } else if (/worksheets\/sheet\d+\.xml$/.test(f)) {
          const t = await zip.file(f).async("string");
          zip.file(f, t.replace(/<legacyDrawing[^>]*\/>|<drawing [^>]*\/>/g, ""));
        }
      }
      await wb.xlsx.load(await zip.generateAsync({ type: "arraybuffer" }));
    }
    let ws = wb.getWorksheet("Data Sheet");
    const tryOrder = ws ? [ws] : wb.worksheets;
    let lastErr = null;
    for (const s of tryOrder) {
      const grid = IA.sheetToGrid(s);
      try { return IA.parseGrid(grid); } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error("No usable sheet found.");
  };
})(typeof window !== "undefined" ? window : globalThis);
