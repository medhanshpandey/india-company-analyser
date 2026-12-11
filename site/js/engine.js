/* India Company Analyser - analysis engine (no DOM).
   Input: a company object  {years[], pl{}, bs{}, cf{}, industry, currency, unit, ...}
   Output: per-year metrics, red flags, health score, peer statistics and improvement targets. */
(function (root) {
  "use strict";
  const IA = {};

  // ---------- small numeric helpers ----------
  const ok = v => v !== null && v !== undefined && Number.isFinite(v);
  const div = (a, b) => (ok(a) && ok(b) && b !== 0 ? a / b : null);
  const sub = (a, b) => (ok(a) && ok(b) ? a - b : null);
  const add = (...xs) => (xs.some(ok) ? xs.reduce((s, x) => s + (ok(x) ? x : 0), 0) : null);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function avg2(arr, i) {
    if (!arr || !ok(arr[i])) return null;
    return i > 0 && ok(arr[i - 1]) ? (arr[i] + arr[i - 1]) / 2 : arr[i];
  }
  function cagr(a, b, n) {
    if (!ok(a) || !ok(b) || a <= 0 || b <= 0 || n <= 0) return null;
    return Math.pow(b / a, 1 / n) - 1;
  }
  function quantile(sorted, q) {
    if (!sorted.length) return null;
    const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }
  const median = xs => quantile(xs.filter(ok).slice().sort((a, b) => a - b), 0.5);
  IA.util = { ok, div, cagr, median, quantile, clamp };

  // ---------- metric catalogue ----------
  // unit: pct | days | x | money ; better: high | low | null
  IA.METRICS = {
    revenue: { label: "Revenue", unit: "money", better: "high" },
    revGrowth: { label: "Revenue growth (YoY)", unit: "pct", better: "high" },
    ebitda: { label: "EBITDA (operating profit)", unit: "money", better: "high" },
    ebitdaMargin: { label: "EBITDA margin", unit: "pct", better: "high" },
    patMargin: { label: "Net profit margin", unit: "pct", better: "high" },
    pat: { label: "Net profit", unit: "money", better: "high" },
    roce: { label: "ROCE", unit: "pct", better: "high" },
    roe: { label: "ROE", unit: "pct", better: "high" },
    de: { label: "Debt / equity", unit: "x", better: "low" },
    netDebtEbitda: { label: "Net debt / EBITDA", unit: "x", better: "low" },
    icr: { label: "Interest coverage", unit: "x", better: "high" },
    dso: { label: "Receivable days (DSO)", unit: "days", better: "low" },
    dio: { label: "Inventory days (DIO)", unit: "days", better: "low" },
    dpo: { label: "Payable days (DPO)", unit: "days", better: "high" },
    opCycle: { label: "Operating cycle (DSO + DIO)", unit: "days", better: "low" },
    ccc: { label: "Cash conversion cycle", unit: "days", better: "low" },
    assetTurnover: { label: "Asset turnover", unit: "x", better: "high" },
    fixedTurnover: { label: "Fixed-asset turnover", unit: "x", better: "high" },
    cfo: { label: "Cash from operations", unit: "money", better: "high" },
    cfoPat: { label: "Cash from operations / net profit", unit: "x", better: "high" },
    cfoEbitda: { label: "Cash from operations / EBITDA", unit: "pct", better: "high" },
    fcf: { label: "Free cash flow", unit: "money", better: "high" },
    otherIncShare: { label: "Other income as % of PBT", unit: "pct", better: "low" },
    taxRate: { label: "Effective tax rate", unit: "pct", better: null },
    payout: { label: "Dividend payout", unit: "pct", better: null },
    costPct: { label: "Cost of goods as % of revenue", unit: "pct", better: "low" },
    empPct: { label: "Employee cost as % of revenue", unit: "pct", better: "low" },
    borrowings: { label: "Borrowings", unit: "money", better: "low" },
    cash: { label: "Cash & bank", unit: "money", better: null },
  };

  // Groups (from updater/taxonomy.py) where working-capital and leverage analysis does not apply
  IA.isFinancial = c => c.group === "financial" ||
    ["Banks", "NBFC & Housing Finance", "Insurance", "Capital Markets"].includes(c.industry);

  // ---------- core analysis ----------
  IA.analyse = function (c) {
    const Y = c.years || [], n = Y.length;
    const pl = c.pl || {}, bs = c.bs || {}, cf = c.cf || {};
    const g = (o, k, i) => (o[k] && ok(o[k][i]) ? o[k][i] : null);
    const m = {};
    Object.keys(IA.METRICS).forEach(k => (m[k] = new Array(n).fill(null)));
    m.ebit = new Array(n).fill(null);
    m.ce = new Array(n).fill(null);
    m.fcfBasis = null;

    for (let i = 0; i < n; i++) {
      const rev = g(pl, "revenue", i), pbt = g(pl, "pbt", i), int = g(pl, "interest", i),
        dep = g(pl, "depreciation", i), oi = g(pl, "otherIncome", i), pat = g(pl, "pat", i),
        cogs = g(pl, "cogs", i);
      let ebitda = g(pl, "ebitda", i);
      if (!ok(ebitda) && ok(pbt)) ebitda = pbt + (int || 0) + (dep || 0) - (oi || 0);
      const ebit = ok(pbt) ? pbt + (int || 0) : g(pl, "ebit", i);
      const eq = g(bs, "equity", i), debt = g(bs, "borrowings", i) || 0, cash = g(bs, "cash", i);
      m.revenue[i] = rev; m.pat[i] = pat; m.ebitda[i] = ebitda; m.ebit[i] = ebit;
      m.borrowings[i] = g(bs, "borrowings", i); m.cash[i] = cash;
      m.revGrowth[i] = i > 0 ? div(sub(rev, pl.revenue[i - 1]), pl.revenue[i - 1]) : null;
      if (i > 0 && ok(pl.revenue[i - 1]) && pl.revenue[i - 1] <= 0) m.revGrowth[i] = null;
      m.ebitdaMargin[i] = div(ebitda, rev);
      m.patMargin[i] = div(pat, rev);
      m.ce[i] = ok(eq) ? eq + debt : null;
      m.roce[i] = div(ebit, avg2(m.ce, i));
      m.roe[i] = (() => { const e = avg2(bs.equity, i); return ok(e) && e > 0 ? div(pat, e) : null; })();
      m.de[i] = ok(eq) && eq > 0 ? debt / eq : null;
      m.netDebtEbitda[i] = ok(ebitda) && ebitda > 0 ? (debt - (cash || 0)) / ebitda : null;
      m.icr[i] = ok(int) && int > 0 ? div(ebit, int) : null;
      const days = (bal, flow) => { const r = ok(flow) && flow > 0 ? div(avg2(bal, i), flow) : null; return ok(r) ? r * 365 : null; };
      m.dso[i] = days(bs.receivables, rev);
      m.dio[i] = days(bs.inventory, cogs);
      m.dpo[i] = days(bs.payables, cogs);
      m.opCycle[i] = ok(m.dso[i]) ? m.dso[i] + (m.dio[i] || 0) : null;
      m.ccc[i] = ok(m.opCycle[i]) && ok(m.dpo[i]) ? m.opCycle[i] - m.dpo[i] : null;
      m.assetTurnover[i] = div(rev, avg2(bs.totalAssets, i));
      m.fixedTurnover[i] = div(rev, avg2(bs.netBlock, i));
      const cfo = g(cf, "cfo", i), capex = g(cf, "capex", i), cfi = g(cf, "cfi", i);
      m.cfo[i] = cfo;
      m.cfoPat[i] = ok(pat) && pat > 0 ? div(cfo, pat) : null;
      m.cfoEbitda[i] = ok(ebitda) && ebitda > 0 ? div(cfo, ebitda) : null;
      if (ok(cfo) && ok(capex)) { m.fcf[i] = cfo - capex; m.fcfBasis = "capex"; }
      else if (ok(cfo) && ok(cfi)) { m.fcf[i] = cfo + cfi; m.fcfBasis = m.fcfBasis || "cfi"; }
      m.otherIncShare[i] = ok(pbt) && pbt > 0 ? div(oi, pbt) : null;
      m.taxRate[i] = ok(pbt) && pbt > 0 ? div(g(pl, "tax", i), pbt) : null;
      m.payout[i] = ok(pat) && pat > 0 ? div(g(pl, "dividend", i), pat) : null;
      m.costPct[i] = div(cogs, rev);
      m.empPct[i] = div(g(pl, "employee", i), rev);
    }
    const A = { company: c, years: Y, n, L: n - 1, m, financial: IA.isFinancial(c) };
    A.flags = IA.redFlags(A);
    A.score = IA.healthScore(A);
    return A;
  };

  // value k years before the latest, and helpers over the last k years
  const at = (arr, A, k = 0) => (A.L - k >= 0 ? arr[A.L - k] : null);
  const lastK = (arr, A, k) => arr.slice(Math.max(0, A.L - k + 1), A.L + 1);
  function window3(A) { return Math.min(3, A.L); } // years back available for 3-year comparisons

  // ---------- red flags ----------
  // sev: critical | warning | watch
  IA.redFlags = function (A, peers) {
    const c = A.company, m = A.m, F = [], pl = c.pl || {}, bs = c.bs || {};
    const yr = k => A.years[A.L - k];
    const pct = v => (v * 100).toFixed(1) + "%";
    const d0 = v => Math.round(v) + " days";
    const push = (o) => F.push(o);
    const k3 = window3(A);
    const L = A.L;
    if (L < 0) return F;

    // Revenue decline
    const g1 = at(m.revGrowth, A);
    const g3 = k3 >= 2 ? cagr(at(m.revenue, A, k3), at(m.revenue, A), k3) : null;
    if (ok(g1) && g1 < -0.05) push({ id: "rev-fall", sev: g1 < -0.15 ? "critical" : "warning", area: "Growth",
      title: "Revenue fell " + pct(-g1) + " in " + yr(0),
      detail: `Revenue moved from ${IA.fmtMoney(at(m.revenue, A, 1), c)} to ${IA.fmtMoney(at(m.revenue, A), c)}.`,
      why: "A falling top line puts pressure on every fixed cost and usually precedes margin compression.",
      fix: "Check whether the fall is volume, price or a one-off (divestment, regulatory). Look at segment data in the annual report." });
    else if (ok(g3) && g3 < 0) push({ id: "rev-stagnant", sev: "warning", area: "Growth",
      title: `Revenue has shrunk over ${k3} years (${pct(g3)} a year)`, detail: `${yr(k3)} to ${yr(0)}.`,
      why: "A business that is not growing nominal sales in India (where inflation alone adds 4-6% a year) is losing ground in real terms.",
      fix: "Compare with industry growth; check market share, pricing power and product relevance." });

    // Losses
    const pat = at(m.pat, A);
    const lossYears = lastK(m.pat, A, 3).filter(v => ok(v) && v < 0).length;
    if (ok(pat) && pat < 0) push({ id: "loss", sev: "critical", area: "Profitability",
      title: `Net loss of ${IA.fmtMoney(-pat, c)} in ${yr(0)}`,
      detail: lossYears > 1 ? `Losses in ${lossYears} of the last 3 years.` : "First loss in the last three years.",
      why: "Losses erode net worth and, if they persist, the company's ability to borrow.",
      fix: "Identify whether losses are operating (EBITDA negative) or below the line (interest, depreciation, exceptional items)." });

    // Other income dependence
    const ois = at(m.otherIncShare, A);
    if (ok(ois) && ois > 0.3) push({ id: "other-income", sev: ois > 0.5 ? "critical" : "warning", area: "Earnings quality",
      title: `${pct(ois)} of pre-tax profit comes from other income`,
      detail: `Other income ${IA.fmtMoney(at(pl.otherIncome || [], A), c)} vs PBT ${IA.fmtMoney(at(pl.pbt || [], A), c)}.`,
      why: "Other income (treasury gains, one-off sales of assets, write-backs) is less repeatable than operating profit.",
      fix: "Read the other-income note: separate recurring treasury income from one-offs before judging profitability." });

    if (A.financial) return F.concat(peerFlags(A, peers));

    // Margin erosion
    const mg = at(m.ebitdaMargin, A);
    const prevM = lastK(m.ebitdaMargin, A, 4).slice(0, -1).filter(ok);
    if (ok(mg) && prevM.length >= 2) {
      const base = prevM.reduce((s, v) => s + v, 0) / prevM.length, drop = base - mg;
      if (drop > 0.03) push({ id: "margin", sev: drop > 0.06 ? "critical" : "warning", area: "Profitability",
        title: `EBITDA margin down ${(drop * 100).toFixed(1)} points`,
        detail: `${pct(mg)} in ${yr(0)} vs an average of ${pct(base)} over the previous ${prevM.length} years.`,
        why: "Shrinking margins signal input-cost pressure, price competition or rising fixed costs.",
        fix: "Break the change into material cost %, employee cost % and other expenses % to see which line moved." });
    }

    // Weak returns
    const r3 = lastK(m.roce, A, 3).filter(ok);
    if (r3.length >= 3 && r3.every(v => v < 0.12)) push({ id: "roce", sev: r3.every(v => v < 0.08) ? "critical" : "warning", area: "Returns",
      title: `ROCE below 12% for three years (latest ${pct(r3[r3.length - 1])})`,
      detail: "12% is a rough proxy for the cost of capital for an Indian company.",
      why: "Returns below the cost of capital mean growth destroys value rather than creating it.",
      fix: "Raise asset turnover (sweat existing assets, release working capital) or margins before adding capacity." });

    // Cash conversion
    const sP = lastK(m.pat, A, 3), sC = lastK(m.cfo, A, 3);
    const pairs = sP.map((p, i) => [p, sC[i]]).filter(([p, q]) => ok(p) && ok(q));
    if (pairs.length >= 2) {
      const P = pairs.reduce((s, x) => s + x[0], 0), C = pairs.reduce((s, x) => s + x[1], 0);
      if (P > 0 && C / P < 0.75) push({ id: "cash-conv", sev: C / P < 0.5 ? "critical" : "warning", area: "Cash flow",
        title: `Only ${(C / P * 100).toFixed(0)}% of profits turned into operating cash`,
        detail: `${pairs.length}-year total: cash from operations ${IA.fmtMoney(C, c)} vs net profit ${IA.fmtMoney(P, c)}.`,
        why: "Profits that do not convert into cash are often tied up in receivables and inventory - or are aggressive accounting.",
        fix: "Look at the working-capital lines in the cash-flow statement; the receivable and inventory flags below usually explain it." });
    }
    const cfo = at(m.cfo, A);
    if (ok(cfo) && cfo < 0) push({ id: "neg-cfo", sev: ok(pat) && pat > 0 ? "critical" : "warning", area: "Cash flow",
      title: `Negative cash from operations in ${yr(0)} (${IA.fmtMoney(cfo, c)})`,
      detail: ok(pat) && pat > 0 ? `Yet the company reported a profit of ${IA.fmtMoney(pat, c)}.` : "",
      why: "The business consumed cash just to operate, so growth or dividends must be funded by borrowing or equity.",
      fix: "Find the working-capital build-up driving it and whether it reverses next year." });

    // Receivables outpacing sales
    if (k3 >= 2) {
      const rg = cagr(at(bs.receivables || [], A, k3), at(bs.receivables || [], A), k3);
      const dDso = sub(at(m.dso, A), at(m.dso, A, k3));
      const gap = ok(rg) && ok(g3) ? rg - g3 : null;
      if ((ok(gap) && gap > 0.1) || (ok(dDso) && dDso > 15)) {
        const sev = (ok(gap) && gap > 0.2) || (ok(dDso) && dDso > 30) ? "critical" : "warning";
        push({ id: "receivables", sev, area: "Working capital",
          title: "Receivables growing faster than sales",
          detail: [ok(rg) ? `Receivables grew ${pct(rg)} a year vs sales ${pct(g3)} (${yr(k3)}-${yr(0)}).` : "",
            ok(dDso) ? `Receivable days moved to ${d0(at(m.dso, A))} (${dDso > 0 ? "+" : ""}${Math.round(dDso)}).` : ""].join(" "),
          why: "Customers are taking longer to pay - or sales are being pushed with easy credit. Both tie up cash and raise bad-debt risk.",
          fix: "Ask for the ageing of receivables (over 180 days) and any concentration in a few customers." });
      }
      const ig = cagr(at(bs.inventory || [], A, k3), at(bs.inventory || [], A), k3);
      const cg = cagr(at(pl.cogs || pl.revenue || [], A, k3), at(pl.cogs || pl.revenue || [], A), k3);
      const dDio = sub(at(m.dio, A), at(m.dio, A, k3));
      const igap = ok(ig) && ok(cg) ? ig - cg : null;
      if ((ok(igap) && igap > 0.1 && at(m.dio, A) > 20) || (ok(dDio) && dDio > 20)) {
        push({ id: "inventory", sev: (ok(igap) && igap > 0.2) || (ok(dDio) && dDio > 40) ? "critical" : "warning", area: "Working capital",
          title: "Inventory piling up",
          detail: [ok(ig) ? `Inventory grew ${pct(ig)} a year vs cost of goods ${pct(cg)}.` : "",
            ok(dDio) ? `Inventory days now ${d0(at(m.dio, A))} (${dDio > 0 ? "+" : ""}${Math.round(dDio)}).` : ""].join(" "),
          why: "Slow-moving stock locks up cash and risks write-downs if it becomes obsolete.",
          fix: "Check finished-goods vs raw-material split and any inventory write-downs in the notes." });
      }
      const dDpo = sub(at(m.dpo, A), at(m.dpo, A, k3));
      if (ok(dDpo) && dDpo > 20) push({ id: "payables", sev: "watch", area: "Working capital",
        title: `Supplier payments stretched by ${Math.round(dDpo)} days`,
        detail: `Payable days now ${d0(at(m.dpo, A))}.`,
        why: "Paying suppliers later can be a sign of cash stress. In India, payments to registered MSME suppliers beyond 45 days also lose their tax deduction (s.43B(h)).",
        fix: "Check MSME dues disclosed in the notes and whether the stretch is negotiated or forced." });
    }

    // Leverage and coverage
    const de = at(m.de, A), nde = at(m.netDebtEbitda, A), icr = at(m.icr, A);
    if ((ok(de) && de > 1) || (ok(nde) && nde > 3)) {
      const sev = (ok(de) && de > 2) || (ok(nde) && nde > 4) ? "critical" : "warning";
      push({ id: "leverage", sev, area: "Balance sheet",
        title: "High debt",
        detail: [ok(de) ? `Debt/equity ${de.toFixed(2)}x.` : "", ok(nde) ? `Net debt/EBITDA ${nde.toFixed(1)}x.` : ""].join(" "),
        why: "High leverage magnifies any downturn and limits the company's room to invest.",
        fix: "Check debt maturity, refinancing plans and whether the borrowed money is funding productive assets or losses." });
    }
    const debtShare = div(at(bs.borrowings || [], A), at(m.ce, A));
    if (ok(icr) && icr < 3 && ok(debtShare) && debtShare > 0.1) push({ id: "icr", sev: icr < 1.5 ? "critical" : "warning", area: "Balance sheet",
      title: `Interest coverage only ${icr.toFixed(1)}x`,
      detail: "Operating profit (EBIT) covers interest cost " + icr.toFixed(1) + " times.",
      why: "Below 1.5x a small profit dip can leave the company unable to service its debt; lenders usually want 3x or more.",
      fix: "Reduce debt (release working capital, sell non-core assets) or improve EBIT." });
    if (k3 >= 2) {
      const bg = cagr(at(bs.borrowings || [], A, k3), at(bs.borrowings || [], A), k3);
      if (ok(bg) && ok(g3) && bg - g3 > 0.15 && ok(de) && de > 0.3) push({ id: "debt-growth", sev: "warning", area: "Balance sheet",
        title: "Borrowings rising much faster than sales",
        detail: `Borrowings grew ${pct(bg)} a year vs sales ${pct(g3)}.`,
        why: "Debt-funded expansion that is not yet producing revenue raises risk if the projects are delayed.",
        fix: "Match the debt build-up to capital work-in-progress and to working-capital growth." });
    }
    const cash = at(m.cash, A), debt = at(bs.borrowings || [], A), eq = at(bs.equity || [], A);
    if (ok(cash) && ok(debt) && ok(eq) && debt > 0.5 * eq && cash > 0.5 * debt) push({ id: "cash-and-debt", sev: "watch", area: "Balance sheet",
      title: "Large cash balance alongside large borrowings",
      detail: `Cash ${IA.fmtMoney(cash, c)} vs borrowings ${IA.fmtMoney(debt, c)}.`,
      why: "Carrying both costs interest; sometimes the cash is restricted or sits in another group entity.",
      fix: "Check whether the cash is free (not pledged or held by subsidiaries) and why it is not used to repay debt." });

    // Other checks
    const tr = at(m.taxRate, A);
    if (ok(tr) && tr < 0.15 && ok(pat) && pat > 0) push({ id: "low-tax", sev: "watch", area: "Earnings quality",
      title: `Low effective tax rate (${pct(tr)})`, detail: "Indian corporate tax is about 25% under the new regime.",
      why: "A low rate can be legitimate (incentives, losses brought forward) but may not last, so future profits could be lower.",
      fix: "Read the tax reconciliation note to see why and for how long." });
    const sh = c.shares || [];
    if (k3 >= 2 && ok(at(sh, A, k3)) && ok(at(sh, A))) {
      const dil = at(sh, A) / at(sh, A, k3) - 1;
      if (dil > 0.1) push({ id: "dilution", sev: dil > 0.25 ? "warning" : "watch", area: "Shareholders",
        title: `Share count up ${pct(dil)} in ${k3} years`, detail: "New shares were issued (fund-raise, ESOPs or conversions).",
        why: "Dilution reduces each shareholder's claim on profits unless the new capital earns more than its cost.",
        fix: "Check what the new money funded and whether earnings per share kept pace." });
    }
    const cw = bs.cwip || [], nb = bs.netBlock || [];
    if (A.L >= 1 && [0, 1].every(k => ok(at(cw, A, k)) && ok(at(nb, A, k)) && at(nb, A, k) > 0 && at(cw, A, k) / at(nb, A, k) > 0.3))
      push({ id: "cwip", sev: "watch", area: "Assets",
        title: "Capital work-in-progress has been large for two years",
        detail: `CWIP is ${pct(at(cw, A) / at(nb, A))} of net fixed assets.`,
        why: "Money is spent on projects that are not yet earning. Long delays raise the risk of cost overruns or write-offs.",
        fix: "Check project timelines in the annual report and management commentary." });
    const divs = lastK(pl.dividend || [], A, 3), fcfs = lastK(m.fcf, A, 3);
    const dsum = divs.filter(ok).reduce((s, v) => s + v, 0), fsum = fcfs.filter(ok).reduce((s, v) => s + v, 0);
    if (dsum > 0 && fcfs.filter(ok).length >= 2 && dsum > fsum) push({ id: "div-fcf", sev: "watch", area: "Cash flow",
      title: "Dividends exceed free cash flow",
      detail: `3-year dividends ${IA.fmtMoney(dsum, c)} vs free cash flow ${IA.fmtMoney(fsum, c)}.`,
      why: "Paying out more than the business generates must be funded from reserves or borrowing - not sustainable for long.",
      fix: "Check whether capex was unusually high (temporary) or whether payouts need to fall." });

    return F.concat(peerFlags(A, peers));
  };

  function peerFlags(A, peers) {
    if (!peers) return [];
    const out = [];
    const keys = A.financial ? ["roe", "patMargin"] : ["roce", "ebitdaMargin", "dso", "dio", "de", "cfoPat"];
    keys.forEach(k => {
      const st = peers[k], v = A.m[k][A.L], meta = IA.METRICS[k];
      if (!st || st.n < 4 || !ok(v)) return;
      const bad = meta.better === "high" ? v < st.p25 : v > st.p75;
      if (bad) out.push({ id: "peer-" + k, sev: "watch", area: "Versus peers",
        title: `${meta.label} in the bottom quarter of ${st.n} peers`,
        detail: `${IA.fmtMetric(k, v, A.company)} vs peer median ${IA.fmtMetric(k, st.median, A.company)}.`,
        why: "Peers in the same industry face similar conditions, so a large gap usually points to something company-specific.",
        fix: "See the Improve tab for a realistic target." });
    });
    return out;
  }

  // ---------- health score (0-100) ----------
  function scale(v, pts) { // pts: [[x, score], ...] ascending x
    if (!ok(v)) return null;
    if (v <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      if (v <= pts[i][0]) {
        const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
        return y0 + (y1 - y0) * (v - x0) / (x1 - x0);
      }
    }
    return pts[pts.length - 1][1];
  }
  IA.healthScore = function (A) {
    const m = A.m, k3 = window3(A);
    const g3 = k3 >= 1 ? cagr(at(m.revenue, A, k3), at(m.revenue, A), k3) : null;
    const P = [], push = (name, v, s, basis) => P.push({ name, value: v, score: s === null ? null : Math.round(s), basis });
    push("Growth", g3, scale(g3, [[-0.05, 0], [0, 5], [0.05, 10], [0.10, 15], [0.15, 20]]), `Revenue growth a year over ${k3} years`);
    if (A.financial) {
      const roe = at(m.roe, A);
      push("Returns", roe, scale(roe, [[0, 0], [0.08, 6], [0.12, 11], [0.15, 15], [0.18, 20]]), "Return on equity");
      const pm = at(m.patMargin, A);
      push("Profitability", pm, scale(pm, [[0, 0], [0.05, 6], [0.10, 11], [0.15, 15], [0.25, 20]]), "Net profit margin");
    } else {
      const roce = at(m.roce, A);
      push("Returns", roce, scale(roce, [[0, 0], [0.08, 5], [0.12, 10], [0.18, 15], [0.25, 20]]), "ROCE");
      const sP = lastK(m.pat, A, 3), sC = lastK(m.cfo, A, 3);
      const pr = sP.map((p, i) => [p, sC[i]]).filter(([p, q]) => ok(p) && ok(q));
      const P_ = pr.reduce((s, x) => s + x[0], 0), C_ = pr.reduce((s, x) => s + x[1], 0);
      const conv = pr.length && P_ > 0 ? C_ / P_ : null;
      push("Cash quality", conv, scale(conv, [[0.3, 0], [0.5, 5], [0.7, 10], [0.85, 15], [1, 20]]), "Operating cash / net profit (3 yrs)");
      const de = at(m.de, A), icr = at(m.icr, A);
      const sDe = scale(ok(de) ? -de : null, [[-3, 0], [-2, 5], [-1, 10], [-0.5, 15], [-0.2, 20]]);
      const sIcr = ok(icr) ? scale(icr, [[1, 0], [1.5, 5], [3, 10], [5, 15], [10, 20]]) : (ok(de) ? 20 : null);
      const bsS = [sDe, sIcr].filter(ok);
      push("Balance sheet", de, bsS.length ? Math.min(...bsS) : null, "Debt/equity and interest coverage");
      const dc = k3 >= 1 ? sub(at(m.opCycle, A), at(m.opCycle, A, k3)) : null;
      push("Working capital", dc, scale(ok(dc) ? -dc : null, [[-40, 0], [-25, 3], [-10, 8], [0, 14], [10, 20]]), `Change in operating cycle over ${k3} years (days)`);
    }
    const scored = P.filter(p => ok(p.score));
    const total = scored.length ? Math.round(scored.reduce((s, p) => s + p.score, 0) / (scored.length * 20) * 100) : null;
    const band = !ok(total) ? "n/a" : total >= 75 ? "Strong" : total >= 55 ? "Fair" : total >= 35 ? "Weak" : "Stressed";
    return { total, band, pillars: P };
  };

  // ---------- peers ----------
  IA.PEER_KEYS = ["revGrowth", "ebitdaMargin", "patMargin", "roce", "roe", "de", "icr", "dso", "dio", "dpo", "opCycle", "cfoPat", "assetTurnover"];
  IA.peerStats = function (analyses, excludeId) {
    const out = {};
    IA.PEER_KEYS.forEach(k => {
      const vals = analyses.filter(a => a.company.id !== excludeId)
        .map(a => ({ id: a.company.id, name: a.company.name, v: a.m[k][a.L] })).filter(x => ok(x.v));
      const s = vals.map(x => x.v).sort((a, b) => a - b);
      out[k] = { n: s.length, median: quantile(s, 0.5), p25: quantile(s, 0.25), p75: quantile(s, 0.75), values: vals };
    });
    return out;
  };
  IA.percentile = function (k, v, st) { // share of peers this company beats, 0..1
    if (!st || !st.n || !ok(v)) return null;
    const better = IA.METRICS[k].better;
    const s = st.values.map(x => x.v);
    const beats = s.filter(x => (better === "low" ? v < x : v > x)).length;
    return beats / s.length;
  };

  // ---------- realistic improvement targets ----------
  IA.targets = function (A, peers, opts = {}) {
    const c = A.company, m = A.m, L = A.L, pl = c.pl || {}, bs = c.bs || {};
    if (A.financial || L < 0) return null;
    const rev = at(m.revenue, A), cogs = at(pl.cogs || [], A);
    const look = 5, out = [];
    function lever(key, better, flow, flowLabel, capPct, capAbs) {
      const cur = at(m[key], A);
      if (!ok(cur) || !ok(flow) || flow <= 0) return;
      const hist = lastK(m[key], A, look).map((v, i, arr) => ({ v, y: A.years[L - arr.length + 1 + i] })).filter(x => ok(x.v));
      const best = hist.reduce((b, x) => (b === null || (better === "low" ? x.v < b.v : x.v > b.v) ? x : b), null);
      const peer = peers && peers[key] && peers[key].n >= 3 ? peers[key].median : null;
      const cands = [];
      if (best && (better === "low" ? best.v < cur - 2 : best.v > cur + 2)) cands.push({ v: best.v, basis: `its own best year (${best.y})` });
      if (ok(peer) && (better === "low" ? peer < cur - 2 : peer > cur + 2)) cands.push({ v: peer, basis: `the peer median (${peers[key].n} companies)` });
      const meta = IA.METRICS[key];
      if (!cands.length) { out.push({ key, label: meta.label, cur, target: cur, change: 0, cash: 0, status: "ok",
        basis: "already at or better than its own best year and the peer median" }); return; }
      // Realistic = the LESS ambitious of the benchmarks, then capped
      let pick = cands.reduce((a, b) => (better === "low" ? (b.v > a.v ? b : a) : (b.v < a.v ? b : a)));
      let target = pick.v, capped = false;
      const lim = better === "low" ? cur * (1 - capPct) : Math.min(cur * (1 + capPct), capAbs || Infinity);
      if (better === "low" ? target < lim : target > lim) { target = lim; capped = true; }
      const change = better === "low" ? cur - target : target - cur;
      out.push({ key, label: meta.label, cur, target, change, cash: change * flow / 365, status: "improve",
        basis: pick.basis + (capped ? `, capped at a ${Math.round(capPct * 100)}% move for a 12-24 month plan` : ""), flowLabel });
    }
    lever("dso", "low", rev, "revenue", 0.3);
    lever("dio", "low", cogs, "cost of goods", 0.3);
    lever("dpo", "high", cogs, "cost of goods", 0.3, 75);

    // Margin lever (recurring)
    let margin = null;
    const mg = at(m.ebitdaMargin, A);
    if (ok(mg) && ok(rev)) {
      const hist = lastK(m.ebitdaMargin, A, look).filter(ok);
      const best = hist.length ? Math.max(...hist) : null;
      const peer = peers && peers.ebitdaMargin && peers.ebitdaMargin.n >= 3 ? peers.ebitdaMargin.median : null;
      const cands = [best, peer].filter(v => ok(v) && v > mg + 0.005);
      if (cands.length) {
        let t = Math.min(...cands), capped = false;
        if (t > mg + 0.05) { t = mg + 0.05; capped = true; }
        margin = { cur: mg, target: t, uplift: (t - mg) * rev, capped,
          basis: (t === best ? "its own best year in the last 5" : "the peer median") + (capped ? ", capped at +5 points" : "") };
      } else margin = { cur: mg, target: mg, uplift: 0, basis: "already at or above its best year and the peer median" };
    }

    const cashOnce = out.reduce((s, l) => s + (l.cash || 0), 0);
    const debt = at(bs.borrowings || [], A) || 0;
    const int = at(pl.interest || [], A);
    const avgDebt = avg2(bs.borrowings, L);
    let rate = ok(int) && ok(avgDebt) && avgDebt > 0 ? int / avgDebt : null;
    const rateSource = ok(rate) && rate >= 0.04 && rate <= 0.18 ? "company's own interest cost / average borrowings" : "default 9% (company rate not usable)";
    rate = ok(opts.rate) ? opts.rate : (ok(rate) && rate >= 0.04 && rate <= 0.18 ? rate : 0.09);
    const repay = Math.min(cashOnce, debt);
    const interestSaved = repay * rate;
    const tax = ok(at(m.taxRate, A)) ? clamp(at(m.taxRate, A), 0, 0.35) : 0.2517;
    const upl = margin ? margin.uplift : 0;
    const patGain = (upl + interestSaved) * (1 - tax);
    const ebit = at(m.ebit, A), ce = at(m.ce, A);
    const roceNow = ok(ebit) && ok(ce) && ce > 0 ? ebit / ce : null;
    const roceNew = ok(ebit) && ok(ce) && ce - repay > 0 ? (ebit + upl) / (ce - repay) : null;
    const eq = at(bs.equity || [], A);
    return {
      levers: out, margin, cashOnce, repay, surplus: cashOnce - repay, rate, rateSource, interestSaved,
      ebitdaUplift: upl, patGain, taxUsed: tax, roceNow, roceNew,
      deNow: ok(eq) && eq > 0 ? debt / eq : null, deNew: ok(eq) && eq > 0 ? (debt - repay) / eq : null,
    };
  };

  // ---------- formatting ----------
  IA.fmtNum = function (v, d = 0, cur = "INR") {
    if (!ok(v)) return "–";
    return v.toLocaleString(cur === "INR" ? "en-IN" : "en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  };
  IA.fmtMoney = function (v, c, d) {
    if (!ok(v)) return "–";
    const cur = (c && c.currency) || "INR";
    const dd = d !== undefined ? d : Math.abs(v) >= 100 ? 0 : 1;
    const s = IA.fmtNum(Math.abs(v), dd, cur);
    const sign = v < 0 ? "-" : "";
    return cur === "INR" ? `${sign}₹${s} Cr` : `${sign}$${s} M`;
  };
  IA.fmtMetric = function (k, v, c) {
    if (!ok(v)) return "–";
    const u = (IA.METRICS[k] || {}).unit;
    if (u === "pct") return (v * 100).toFixed(1) + "%";
    if (u === "days") return Math.round(v) + " d";
    if (u === "x") return v.toFixed(2) + "x";
    if (u === "money") return IA.fmtMoney(v, c);
    return String(v);
  };

  root.IA = IA;
  if (typeof module !== "undefined") module.exports = IA;
})(typeof window !== "undefined" ? window : globalThis);
