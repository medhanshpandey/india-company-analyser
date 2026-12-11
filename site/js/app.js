/* India Company Analyser - user interface */
(function () {
  "use strict";
  const IA = window.IA;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ok = IA.util.ok;
  const LS = { uploads: "ia-uploads-v1", demo: "ia-demo-v1", ind: "ia-industry-v1" };
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  };

  const S = { dir: [], byId: {}, sectors: [], meta: null, bench: null, auto: {}, uploads: store.get(LS.uploads, {}),
    demoOn: store.get(LS.demo, false), demo: [], indOverride: store.get(LS.ind, {}), cache: {} };

  // ---------------- data loading ----------------
  async function getJSON(path) {
    const E = window.EMBED || {};
    if (E[path]) return E[path];
    const r = await fetch(path, { cache: "no-cache" });
    if (!r.ok) throw new Error(path + " " + r.status);
    return r.json();
  }
  async function load() {
    const [dir, meta, bench, demo] = await Promise.all([
      getJSON("data/directory.json"), getJSON("data/meta.json").catch(() => null),
      getJSON("data/benchmarks.json").catch(() => null), getJSON("data/demo.json").catch(() => ({ companies: [] }))]);
    S.dir = dir.companies; S.sectors = dir.sectors; S.meta = meta; S.bench = bench; S.demo = demo.companies || [];
    S.dir.forEach(e => (S.byId[e.id] = e));
    const autoIds = Array.from(new Set(S.dir.filter(e => e.auto).map(e => e.auto)));
    await Promise.all(autoIds.map(id => getJSON(`data/companies/${id}.json`).then(c => (S.auto[id] = c)).catch(() => {})));
  }

  // ---------------- company access ----------------
  function entry(id) {
    if (S.byId[id]) return S.byId[id];
    if (S.uploads[id]) { const u = S.uploads[id]; return { id, name: u.name, industry: u.industry, sector: sectorOf(u.industry), src: "upload" }; }
    const d = S.demo.find(x => x.id === id);
    if (d) return { id, name: d.name, industry: d.industry, sector: sectorOf(d.industry), src: "demo" };
    return null;
  }
  function dataFor(id) {
    if (S.uploads[id]) return S.uploads[id];
    const e = S.byId[id];
    if (e && e.auto && S.auto[e.auto]) return S.auto[e.auto];
    if (S.demoOn) { const d = S.demo.find(x => x.id === id); if (d) return d; }
    return null;
  }
  const industryOf = id => S.indOverride[id] || (S.uploads[id] && S.uploads[id].industry) || (entry(id) || {}).industry || "Unclassified";
  function sectorOf(ind) { for (const s of S.sectors) if (s.industries.some(i => i.industry === ind)) return s.sector; return "Unclassified"; }
  function groupOf(ind) { for (const s of S.sectors) for (const i of s.industries) if (i.industry === ind) return i.group; return null; }
  function withData() {
    const ids = new Set(Object.keys(S.uploads));
    S.dir.forEach(e => { if (e.auto && S.auto[e.auto]) ids.add(e.id); });
    if (S.demoOn) S.demo.forEach(d => ids.add(d.id));
    return Array.from(ids);
  }
  function analysis(id) {
    const d = dataFor(id);
    if (!d) return null;
    const ind = industryOf(id);
    const key = id + "|" + ind + "|" + (d._v || 0) + "|" + (d.years || []).join();
    if (S.cache[id] && S.cache[id].key === key) return S.cache[id].A;
    const c = Object.assign({}, d, { id, industry: ind, group: groupOf(ind) });
    const A = IA.analyse(c);
    S.cache[id] = { key, A };
    return A;
  }
  function peerAnalyses(id) {
    const ind = industryOf(id);
    return withData().filter(x => x !== id && industryOf(x) === ind).map(analysis).filter(Boolean);
  }
  function sourcePill(id) {
    if (S.uploads[id]) return '<span class="pill up">Your upload</span>';
    const e = S.byId[id];
    if (e && e.auto && S.auto[e.auto]) return '<span class="pill auto">Auto-updated</span>';
    if (S.demo.some(d => d.id === id)) return '<span class="pill demo">Fictional demo</span>';
    return '<span class="pill grey">No data yet</span>';
  }

  // ---------------- charts ----------------
  const Q = [];
  function resolveColor(v) {
    const el = document.createElement("span"); el.style.color = `var(${v})`; document.body.appendChild(el);
    const c = getComputedStyle(el).color; el.remove(); return c;
  }
  function fig(id, title, traces, opts = {}) { Q.push({ id, traces, opts }); return `<div class="fig"><div class="t">${esc(title)}</div><div class="plot" id="${id}" ${opts.height ? `style="height:${opts.height}px"` : ""} role="img" aria-label="${esc(title)}"></div><div class="ph" id="${id}-ph">Loading chart…</div></div>`; }
  function drawCharts() {
    const jobs = Q.splice(0);
    if (!jobs.length) return;
    const run = () => {
      const ink = resolveColor("--soft"), line = resolveColor("--line");
      jobs.forEach(j => {
        const el = document.getElementById(j.id); if (!el) return;
        const ph = document.getElementById(j.id + "-ph"); if (ph) ph.remove();
        const traces = j.traces.map(t => {
          const col = t.colorVar ? resolveColor(t.colorVar) : t.color;
          const base = { name: t.name, x: t.x, y: t.y, hovertemplate: t.hover || `%{x}: %{y}<extra>${esc(t.name || "")}</extra>` };
          if (t.type === "bar") return Object.assign(base, { type: "bar", marker: { color: t.colors ? t.colors.map(resolveColor) : col, line: { width: 0 } }, orientation: t.orientation, text: t.text, textposition: t.text ? "outside" : undefined, cliponaxis: false });
          return Object.assign(base, { type: "scatter", mode: "lines+markers", line: { color: col, width: 2, dash: t.dash || "solid" }, marker: { size: 8, color: col }, connectgaps: false });
        });
        const L = {
          margin: { l: 56, r: 16, t: 14, b: 40 }, paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
          font: { family: "IBM Plex Sans, system-ui, sans-serif", color: ink, size: 12.5 },
          xaxis: Object.assign({ gridcolor: "rgba(0,0,0,0)", linecolor: line, type: "category", automargin: true }, j.opts.xaxis || {}),
          yaxis: Object.assign({ gridcolor: line, zerolinecolor: line, tickformat: j.opts.tick, ticksuffix: j.opts.suffix || "", automargin: true, rangemode: j.opts.rangemode || "normal" }, j.opts.yaxis || {}),
          legend: { orientation: "h", y: 1.12, x: 0 }, showlegend: traces.length > 1, hovermode: "x unified", bargap: 0.35,
          shapes: j.opts.shapes || [],
        };
        if (j.opts.horizontal) { L.hovermode = "closest"; L.xaxis = Object.assign({ gridcolor: line, tickformat: j.opts.tick, ticksuffix: j.opts.suffix || "" }, {}); L.yaxis = { type: "category", automargin: true, autorange: "reversed" }; L.margin.l = 10; }
        window.Plotly.react(el, traces, L, { displayModeBar: false, responsive: true });
      });
    };
    if (window.Plotly) run();
    else { let n = 0; const t = setInterval(() => { if (window.Plotly) { clearInterval(t); run(); } else if (++n > 100) { clearInterval(t); jobs.forEach(j => { const p = document.getElementById(j.id + "-ph"); if (p) p.textContent = "Chart library could not load (offline?)."; }); } }, 100); }
  }
  const pctY = v => (ok(v) ? +(v * 100).toFixed(2) : null);
  const rnd = (v, d = 1) => (ok(v) ? +v.toFixed(d) : null);

  // ---------------- common bits ----------------
  const fmt = (k, v, c) => IA.fmtMetric(k, v, c);
  function card(label, value, sub, cls = "") { return `<div class="card ${cls}"><div class="l">${esc(label)}</div><div class="v${String(value).includes("→") ? " wrap" : ""}">${value}</div>${sub ? `<div class="s">${sub}</div>` : ""}</div>`; }
  function delta(k, A) {
    const v = A.m[k][A.L], p = A.m[k][A.L - 1], meta = IA.METRICS[k];
    if (!ok(v) || !ok(p)) return "";
    let d, txt;
    if (meta.unit === "pct") { d = (v - p) * 100; txt = `${d >= 0 ? "+" : ""}${d.toFixed(1)} pts vs ${A.years[A.L - 1]}`; }
    else if (meta.unit === "days") { d = v - p; txt = `${d >= 0 ? "+" : ""}${Math.round(d)} days vs ${A.years[A.L - 1]}`; }
    else if (meta.unit === "x") { d = v - p; txt = `${d >= 0 ? "+" : ""}${d.toFixed(2)}x vs ${A.years[A.L - 1]}`; }
    else { d = p ? (v - p) / Math.abs(p) : 0; txt = `${d >= 0 ? "+" : ""}${(d * 100).toFixed(1)}% vs ${A.years[A.L - 1]}`; }
    const good = meta.better === "high" ? d > 0 : meta.better === "low" ? d < 0 : null;
    const cls = good === null || Math.abs(d) < 1e-9 ? "mutedc" : good ? "good" : "bad";
    return `<span class="${cls}">${good === null ? "" : good ? "▲ " : "▼ "}${txt}</span>`;
  }
  function setNav(r) { document.querySelectorAll("#nav a").forEach(a => { if (a.dataset.r === r) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }); }
  function render(html, nav) {
    const m = $("#main"); m.innerHTML = html; setNav(nav);
    drawCharts();
    m.querySelectorAll("[data-act]").forEach(el => el.addEventListener(el.tagName === "FORM" ? "submit" : "click", ev => actions[el.dataset.act](ev, el)));
  }
  function benchFor(ind) {
    const g = groupOf(ind), B = S.bench; if (!B) return null;
    const grp = g && B.groups[g]; return grp ? { grp, studies: B.studies } : null;
  }
  const studyLink = (B, id) => { const s = (B.studies || []).find(x => x.id === id); return s ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">RBI, ${esc(s.published.slice(0, 4))}</a>` : "RBI"; };

  // ---------------- pages ----------------
  function pageHome() {
    const wd = withData();
    const meta = S.meta;
    const upd = meta && meta.updated ? new Date(meta.updated).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "not yet run";
    const counts = {}; S.dir.forEach(e => { counts[e.sector] = (counts[e.sector] || 0) + 1; });
    const indCounts = {}; S.dir.forEach(e => { indCounts[e.industry] = (indCounts[e.industry] || 0) + 1; });
    const sectors = S.sectors.map(s => `<div class="sector"><h3><a href="#/sector/${encodeURIComponent(s.sector)}">${esc(s.sector)}</a><span class="pill grey">${counts[s.sector] || 0}</span></h3><ul>${s.industries.map(i => `<li><a href="#/industry/${encodeURIComponent(i.industry)}">${esc(i.industry)}</a><span class="note">${indCounts[i.industry] || 0}</span></li>`).join("")}</ul></div>`).join("");
    const unc = counts["Unclassified"] ? `<div class="sector"><h3><a href="#/industry/Unclassified">Unclassified</a><span class="pill grey">${counts["Unclassified"]}</span></h3><p class="note">Listed companies whose industry is not yet recorded in Wikidata.</p></div>` : "";
    const chips = wd.map(id => { const A = analysis(id); const e = entry(id); return `<a class="chip" href="#/c/${encodeURIComponent(id)}">${esc(e ? e.name : id)} ${sourcePill(id)}${A && ok(A.score.total) ? `<b>${A.score.total}</b>` : ""}</a>`; }).join("");
    const autoN = Object.keys(S.auto).length;
    render(`
      <h1>Analyse any Indian listed company</h1>
      <p class="sub">Pick a company from the directory, load its financials, and see its working capital, profitability, cash quality and debt - with red flags and realistic, peer-based improvement targets.</p>
      <div class="cards">
        ${card("Companies in directory", IA.fmtNum(S.dir.length), "Hand-built starter list + Wikidata (refreshed weekly)", "hero")}
        ${card("Auto-updated financials", autoN, "Indian companies that file with the US SEC")}
        ${card("Your companies", Object.keys(S.uploads).length, "Loaded from your Screener exports (kept in this browser)")}
        ${card("Last data refresh", upd, meta && meta.sources ? statusLine(meta) : "")}
      </div>
      <div class="box"><b>How to analyse any company:</b> search for it above, open it, and drop in its Screener “Export to Excel” file. The file is read inside your browser - nothing is uploaded. <a href="#/method">Why it works this way</a>.</div>
      <h2>Companies with data</h2>
      ${wd.length ? `<div class="chips">${chips}</div>` : `<p class="note">None yet.</p>`}
      <div class="row" style="margin-top:10px">${S.demoOn ? `<button class="btn ghost small" data-act="demoOff">Hide fictional demo companies</button>` : `<button class="btn small" data-act="demoOn">Try it with 4 fictional demo companies</button>`}<a class="btn ghost small" href="#/upload">Add a company's data</a></div>
      <h2>Browse by industry</h2>
      <div class="sectors">${sectors}${unc}</div>`, "home");
  }
  function statusLine(meta) {
    const s = meta.sources || {}, bits = [];
    if (s.sec) bits.push(s.sec.failed && s.sec.failed.length ? `SEC: ${s.sec.ok.length} ok, ${s.sec.failed.length} failed` : `SEC: ${(s.sec.ok || []).length} ok`);
    if (s.wikidata) bits.push(s.wikidata.ok ? "Wikidata ok" : "Wikidata failed - last list kept");
    return esc(bits.join(" · "));
  }

  function companyRows(ids) {
    const rows = ids.map(id => {
      const e = entry(id), A = analysis(id);
      const m = k => (A ? fmt(k, A.m[k][A.L], A.company) : "");
      return `<tr class="click" data-href="#/c/${encodeURIComponent(id)}"><td><a href="#/c/${encodeURIComponent(id)}">${esc(e.name)}</a> ${e.nse ? `<span class="note">${esc(e.nse)}</span>` : ""}</td>
        <td class="l">${sourcePill(id)}</td><td>${A && ok(A.score.total) ? `<b>${A.score.total}</b> <span class="note">${A.score.band}</span>` : ""}</td>
        <td>${A ? esc(A.years[A.L]) : ""}</td><td>${m("revenue")}</td><td>${m("ebitdaMargin")}</td><td>${m("roce")}</td><td>${m("de")}</td><td>${m("opCycle")}</td><td>${A ? A.flags.filter(f => f.sev === "critical").length || "" : ""}</td></tr>`;
    }).join("");
    return `<div class="tw"><table><thead><tr><th>Company</th><th style="text-align:left">Data</th><th>Health</th><th>Latest</th><th>Revenue</th><th>EBITDA margin</th><th>ROCE</th><th>Debt/equity</th><th>Op. cycle</th><th>Critical flags</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }
  function pageIndustries() {
    render(`<h1>Industries</h1><p class="sub">${S.dir.length} companies in ${S.sectors.reduce((s, x) => s + x.industries.length, 0)} industries. Companies are grouped by what they mainly do today; you can change a company's industry from its page.</p>
      <div class="sectors">${S.sectors.map(s => `<div class="sector"><h3><a href="#/sector/${encodeURIComponent(s.sector)}">${esc(s.sector)}</a></h3><ul>${s.industries.map(i => `<li><a href="#/industry/${encodeURIComponent(i.industry)}">${esc(i.industry)}</a><span class="note">${S.dir.filter(e => e.industry === i.industry).length}</span></li>`).join("")}</ul></div>`).join("")}</div>`, "industries");
  }
  function pageSector(sec) {
    const s = S.sectors.find(x => x.sector === sec);
    if (!s) return pageNotFound();
    render(`<p class="note"><a href="#/industries">Industries</a> ›</p><h1>${esc(sec)}</h1>
      ${s.industries.map(i => { const ids = idsInIndustry(i.industry); return `<h2><a href="#/industry/${encodeURIComponent(i.industry)}">${esc(i.industry)}</a> <span class="pill grey">${ids.length}</span></h2>${companyRows(ids.slice(0, 12))}${ids.length > 12 ? `<p class="note"><a href="#/industry/${encodeURIComponent(i.industry)}">All ${ids.length} companies →</a></p>` : ""}`; }).join("")}`, "industries");
    bindRows();
  }
  function idsInIndustry(ind) {
    const ids = new Set(S.dir.filter(e => (S.indOverride[e.id] || e.industry) === ind).map(e => e.id));
    withData().forEach(id => { if (industryOf(id) === ind) ids.add(id); });
    const arr = Array.from(ids);
    arr.sort((a, b) => (dataFor(b) ? 1 : 0) - (dataFor(a) ? 1 : 0) || entry(a).name.localeCompare(entry(b).name));
    return arr;
  }
  function pageIndustry(ind) {
    const ids = idsInIndustry(ind);
    const withD = ids.filter(id => dataFor(id));
    const As = withD.map(analysis);
    const B = benchFor(ind);
    let peerBlock = "";
    if (As.length >= 2) {
      const metricSel = S.indMetric || "roce";
      const rows = As.map(A => ({ n: entry(A.company.id).name, v: A.m[metricSel][A.L] })).filter(r => ok(r.v)).sort((a, b) => b.v - a.v);
      const unit = IA.METRICS[metricSel].unit;
      peerBlock = `<h2>Compare companies with data</h2>
        <div class="row"><label class="f" for="im">Metric</label><select id="im">${IA.PEER_KEYS.map(k => `<option value="${k}" ${k === metricSel ? "selected" : ""}>${esc(IA.METRICS[k].label)}</option>`).join("")}</select></div>
        ${fig("ind-bar", IA.METRICS[metricSel].label + " - latest year", [{ type: "bar", orientation: "h", name: IA.METRICS[metricSel].label, x: rows.map(r => unit === "pct" ? pctY(r.v) : rnd(r.v, 2)), y: rows.map(r => r.n), colorVar: "--s1", hover: "%{y}: %{x}<extra></extra>" }], { horizontal: true, height: 70 + rows.length * 38, suffix: unit === "pct" ? "%" : unit === "days" ? " d" : "" })}`;
    }
    render(`<p class="note"><a href="#/industries">Industries</a> › <a href="#/sector/${encodeURIComponent(sectorOf(ind))}">${esc(sectorOf(ind))}</a> ›</p>
      <h1>${esc(ind)}</h1>
      <p class="sub">${ids.length} companies · ${withD.length} with financial data loaded. Load more companies in this industry to build a stronger peer benchmark (peer medians need at least 3 companies).</p>
      ${B ? `<div class="box"><b>Official sector reference (${esc(B.grp.label)}):</b> ${["ebitdaMargin", "revGrowth", "costPct"].filter(k => B.grp[k]).map(k => `${esc(B.grp[k].label)} ${(B.grp[k].value * 100).toFixed(1)}%`).join(" · ")} - ${studyLink(S.bench, "listed-ngnf-2024-25")}, FY2024-25.</div>` : ""}
      ${peerBlock}
      <h2>Companies</h2>${companyRows(ids)}`, "industries");
    const im = $("#im"); if (im) im.addEventListener("change", () => { S.indMetric = im.value; pageIndustry(ind); });
    bindRows();
  }
  function bindRows() { document.querySelectorAll("tr.click").forEach(tr => tr.addEventListener("click", ev => { if (ev.target.tagName !== "A") location.hash = tr.dataset.href; })); }

  // ---------------- company page ----------------
  const TABS = [["overview", "Overview"], ["flags", "Red flags"], ["improve", "Improve"], ["wc", "Working capital"], ["trends", "Trends"], ["peers", "Peers"], ["data", "Data"]];
  function pageCompany(id, tab) {
    const e = entry(id);
    if (!e) return pageNotFound();
    const d = dataFor(id);
    const ind = industryOf(id);
    const indSel = `<select id="indsel" aria-label="Industry">${S.sectors.map(s => `<optgroup label="${esc(s.sector)}">${s.industries.map(i => `<option ${i.industry === ind ? "selected" : ""}>${esc(i.industry)}</option>`).join("")}</optgroup>`).join("")}<option ${ind === "Unclassified" ? "selected" : ""}>Unclassified</option></select>`;
    const sym = e.nse || (d && d.symbol);
    const links = [sym ? `<a href="https://www.screener.in/company/${encodeURIComponent(sym)}/consolidated/" target="_blank" rel="noopener">Screener page ↗</a>` : "",
      d && d.sourceUrl ? `<a href="${esc(d.sourceUrl)}" target="_blank" rel="noopener">SEC filings ↗</a>` : ""].filter(Boolean).join(" · ");
    const head = `<p class="note"><a href="#/industry/${encodeURIComponent(ind)}">${esc(ind)}</a> ›</p>
      <div class="chead"><div><h1>${esc(e.name)}</h1>
        <div class="meta">${sym ? `NSE: <b>${esc(sym)}</b> · ` : ""}${e.bse ? `BSE: ${esc(e.bse)} · ` : ""}${sourcePill(id)} ${d ? `· ${esc(d.sourceLabel || "")} · ${esc(d.years[0])}-${esc(d.years[d.years.length - 1])} · ${d.currency === "INR" ? "₹ crore" : "US$ million"}` : ""}</div>
        <div class="meta">${links}</div></div>
        <div><label class="f" for="indsel">Industry</label>${indSel}</div></div>`;
    if (!d) return renderNoData(id, e, head);
    const A = analysis(id);
    const peers = peerAnalyses(id);
    const PS = IA.peerStats(peers.concat([A]), id);
    const flags = IA.redFlags(A, PS);
    const crit = flags.filter(f => f.sev !== "watch").length;
    tab = tab || "overview";
    const tabs = `<nav class="tabs" aria-label="Company sections">${TABS.map(([k, l]) => `<a href="#/c/${encodeURIComponent(id)}/${k}" ${k === tab ? 'aria-current="page"' : ""}>${l}${k === "flags" && crit ? ` <span class="count">${crit}</span>` : ""}</a>`).join("")}</nav>`;
    const body = { overview: tOverview, flags: tFlags, improve: tImprove, wc: tWC, trends: tTrends, peers: tPeers, data: tData }[tab] || tOverview;
    render(head + tabs + body(A, PS, flags, peers, id), "");
    $("#indsel").addEventListener("change", ev => {
      const v = ev.target.value;
      if (S.uploads[id]) { S.uploads[id].industry = v; store.set(LS.uploads, S.uploads); }
      else { S.indOverride[id] = v; store.set(LS.ind, S.indOverride); }
      route();
    });
    if (tab === "improve") { const r = $("#rate"); if (r) r.addEventListener("change", () => { S.rate = r.value === "" ? null : +r.value / 100; route(); }); }
    if (tab === "wc") bindWhatIf(A);
    if (tab === "peers") { const pm = $("#pm"); if (pm) pm.addEventListener("change", () => { S.peerMetric = pm.value; route(); }); }
  }
  function renderNoData(id, e, head) {
    const sym = e.nse;
    const B = benchFor(industryOf(id));
    render(head + `
      <div class="panel"><h2 style="margin-top:0">Load this company's financials</h2>
      <p>Automatic financials are only available for Indian companies that also file with the US SEC. For every other company, use your own Screener download - it takes about a minute:</p>
      <ol class="steps">
        <li>Open ${sym ? `<a href="https://www.screener.in/company/${encodeURIComponent(sym)}/consolidated/" target="_blank" rel="noopener">${esc(e.name)} on Screener ↗</a>` : "the company on Screener.in"} and log in (a free account is enough).</li>
        <li>Click <b>Export to Excel</b> (near the top of the company page) and save the file.</li>
        <li>Drop the file below. It is read inside this browser and saved only here.</li>
      </ol>
      ${dropzone(id)}<div id="preview"></div>
      <p class="note">No Screener account? Fill in <a href="template.xlsx" download>this template</a> from the company's annual report instead.</p></div>
      ${B ? `<div class="box">While you're here: for ${esc(B.grp.label.toLowerCase())}, the RBI's latest study puts the operating profit margin at ${(B.grp.ebitdaMargin.value * 100).toFixed(1)}% (${studyLink(S.bench, B.grp.ebitdaMargin.study)}, FY2024-25).</div>` : ""}`, "");
    bindDrop(id);
    $("#indsel").addEventListener("change", ev => { S.indOverride[id] = ev.target.value; store.set(LS.ind, S.indOverride); route(); });
  }

  function tOverview(A, PS, flags, peers) {
    const c = A.company, sc = A.score;
    const col = sc.total >= 75 ? "--good" : sc.total >= 55 ? "--s1" : sc.total >= 35 ? "--warn" : "--bad";
    const pillars = sc.pillars.map(p => `<div class="pillar"><span>${esc(p.name)}</span><div class="meter" title="${esc(p.basis)}"><i style="width:${ok(p.score) ? p.score * 5 : 0}%"></i></div><span>${ok(p.score) ? p.score + "/20" : "n/a"}</span></div>`).join("");
    const top = flags.slice().sort((a, b) => sevRank(a.sev) - sevRank(b.sev)).slice(0, 3);
    const B = benchFor(c.industry);
    const g3 = A.L >= 3 ? IA.util.cagr(A.m.revenue[A.L - 3], A.m.revenue[A.L], 3) : null;
    const cards = A.financial ? [
      card("Revenue " + A.years[A.L], fmt("revenue", A.m.revenue[A.L], c), delta("revenue", A)),
      card("Net profit", fmt("pat", A.m.pat[A.L], c), delta("pat", A)),
      card("ROE", fmt("roe", A.m.roe[A.L], c), delta("roe", A)),
      card("Net profit margin", fmt("patMargin", A.m.patMargin[A.L], c), delta("patMargin", A)),
    ] : [
      card("Revenue " + A.years[A.L], fmt("revenue", A.m.revenue[A.L], c), delta("revenue", A)),
      card("EBITDA margin", fmt("ebitdaMargin", A.m.ebitdaMargin[A.L], c), delta("ebitdaMargin", A)),
      card("ROCE", fmt("roce", A.m.roce[A.L], c), delta("roce", A)),
      card("Debt / equity", fmt("de", A.m.de[A.L], c), delta("de", A)),
      card("Cash from ops / profit", fmt("cfoPat", A.m.cfoPat[A.L], c), delta("cfoPat", A)),
      card("Operating cycle", fmt("opCycle", A.m.opCycle[A.L], c), delta("opCycle", A)),
    ];
    return `${A.financial ? `<div class="wbox">This is a financial company (${esc(c.industry)}). Working-capital, leverage and cash-conversion tests are designed for operating companies and are skipped - banks and lenders borrow by design and are judged on asset quality, capital adequacy and margins instead.</div>` : ""}
      <div class="grid21"><div class="panel"><div class="score"><div class="dial" style="--p:${sc.total || 0};--c:var(${col})"><div><span>Health</span><b>${ok(sc.total) ? sc.total : "–"}</b><span>${esc(sc.band)}</span></div></div><div style="flex:1">${pillars}</div></div>
        <p class="note">Score out of 100 from five pillars, each scored 0-20 on transparent thresholds (<a href="#/method">method</a>). A starting point for questions, not a rating.</p></div>
      <div class="panel"><h3 style="margin-top:0">Summary</h3><p>${summary(A, g3)}</p>
        ${top.length ? `<h3>Top red flags</h3>${top.map(f => `<p><span class="sev ${f.sev}">${f.sev}</span> ${esc(f.title)}</p>`).join("")}<p><a href="#/c/${encodeURIComponent(c.id)}/flags">All ${flags.length} flags →</a></p>` : `<p class="good">✓ No red flags triggered.</p>`}
      </div></div>
      <div class="cards">${cards.join("")}</div>
      ${B && !A.financial ? benchLine(A, B) : ""}
      <div class="grid2">${fig("ov-rev", "Revenue and net profit", [{ type: "bar", name: "Revenue", x: A.years, y: A.m.revenue.map(v => rnd(v, 0)), colorVar: "--s1" }, { type: "bar", name: "Net profit", x: A.years, y: A.m.pat.map(v => rnd(v, 0)), colorVar: "--s2" }], {})}
      ${A.financial ? fig("ov-roe", "Return on equity", [{ name: "ROE", x: A.years, y: A.m.roe.map(pctY), colorVar: "--s1" }], { suffix: "%" }) : fig("ov-roce", "Return on capital employed (ROCE)", [{ name: "ROCE", x: A.years, y: A.m.roce.map(pctY), colorVar: "--s1" }], { suffix: "%", shapes: [hline(12, "12% ≈ cost of capital")] })}</div>
      ${(c.notes || []).length ? `<p class="note">${c.notes.map(esc).join(" ")}</p>` : ""}`;
  }
  function hline(y, label) { return { type: "line", xref: "paper", x0: 0, x1: 1, y0: y, y1: y, line: { dash: "dot", width: 1.5, color: resolveColor("--soft") }, label: { text: label, textposition: "end", font: { size: 11, color: resolveColor("--soft") } } }; }
  function benchLine(A, B) {
    const v = A.m.ebitdaMargin[A.L], b = B.grp.ebitdaMargin && B.grp.ebitdaMargin.value;
    if (!ok(v) || !ok(b)) return "";
    const diff = (v - b) * 100;
    return `<div class="box">EBITDA margin ${fmt("ebitdaMargin", v, A.company)} vs ${(b * 100).toFixed(1)}% for ${esc(B.grp.label.toLowerCase())} (${studyLink(S.bench, B.grp.ebitdaMargin.study)}, FY2024-25): <b class="${diff >= 0 ? "good" : "bad"}">${diff >= 0 ? "+" : ""}${diff.toFixed(1)} points</b>. Sector averages mix very different businesses - the peer comparison is the sharper test.</div>`;
  }
  const sevRank = s => ({ critical: 0, warning: 1, watch: 2 }[s]);
  function summary(A, g3) {
    const c = A.company, m = A.m, L = A.L, bits = [];
    bits.push(`In ${A.years[L]} ${esc(c.name)} reported revenue of ${fmt("revenue", m.revenue[L], c)}${ok(g3) ? `, growing ${(g3 * 100).toFixed(1)}% a year over three years` : ""}.`);
    if (!A.financial) {
      if (ok(m.ebitdaMargin[L])) bits.push(`It keeps ${(m.ebitdaMargin[L] * 100).toFixed(1)}% of sales as operating profit${ok(m.roce[L]) ? ` and earns ${(m.roce[L] * 100).toFixed(1)}% on the capital it employs` : ""}.`);
      if (ok(m.opCycle[L])) bits.push(`Cash is tied up for about ${Math.round(m.opCycle[L])} days between buying inventory and collecting from customers${ok(m.dpo[L]) ? `, of which suppliers fund ${Math.round(m.dpo[L])}` : ""}.`);
      if (ok(m.de[L])) bits.push(m.de[L] < 0.3 ? "Debt is low." : m.de[L] < 1 ? `Debt is moderate at ${m.de[L].toFixed(2)}x equity.` : `Debt is high at ${m.de[L].toFixed(2)}x equity.`);
    } else if (ok(m.roe[L])) bits.push(`Return on equity was ${(m.roe[L] * 100).toFixed(1)}%.`);
    return bits.join(" ");
  }

  const CHECKS = [["rev-fall|rev-stagnant", "Revenue not falling"], ["loss", "Profitable"], ["other-income", "Profit not reliant on other income"],
    ["margin", "Margins stable"], ["roce", "Returns above ~12% cost of capital"], ["cash-conv", "Profits convert into cash"], ["neg-cfo", "Positive cash from operations"],
    ["receivables", "Receivables in line with sales"], ["inventory", "Inventory in line with costs"], ["payables", "Suppliers not being stretched"],
    ["leverage", "Debt at a manageable level"], ["icr", "Interest comfortably covered"], ["debt-growth", "Debt not outrunning sales"],
    ["cash-and-debt", "No large idle cash alongside debt"], ["low-tax", "Normal tax rate"], ["dilution", "No heavy share dilution"], ["cwip", "Projects not stuck in CWIP"], ["div-fcf", "Dividends covered by free cash flow"]];
  function tFlags(A, PS, flags) {
    const sorted = flags.slice().sort((a, b) => sevRank(a.sev) - sevRank(b.sev));
    const ids = new Set(flags.map(f => f.id));
    const checks = A.financial ? CHECKS.slice(0, 3) : CHECKS;
    const passed = checks.filter(([k]) => !k.split("|").some(x => ids.has(x)));
    const by = s => sorted.filter(f => f.sev === s).length;
    return `<p class="sub">${flags.length ? `${by("critical")} critical · ${by("warning")} warning · ${by("watch")} to watch.` : "No red flags triggered."} Each flag shows the evidence, why it matters, and what to check next in the annual report.</p>
      ${sorted.map(f => `<div class="flag ${f.sev}"><h4><span class="sev ${f.sev}">${f.sev === "critical" ? "⛔ critical" : f.sev === "warning" ? "⚠ warning" : "◉ watch"}</span>${esc(f.title)} <span class="pill grey">${esc(f.area)}</span></h4>
        ${f.detail ? `<p>${esc(f.detail)}</p>` : ""}<p class="why"><b>Why it matters:</b> ${esc(f.why)}</p><p class="why"><b>What to check:</b> ${esc(f.fix)}</p></div>`).join("")}
      <h2>Checks not triggered</h2><div class="panel">${passed.map(([, t]) => `<div class="pass"><span class="good" aria-hidden="true">✓</span>${esc(t)}</div>`).join("")}
      <p class="note">“Not triggered” can also mean there wasn't enough data for the test (for example, payables are not in Screener exports).</p></div>`;
  }

  function tImprove(A, PS) {
    if (A.financial) return `<div class="wbox">Improvement levers here are working-capital and margin levers for operating companies; they don't apply to ${esc(A.company.industry)}.</div>`;
    const T = IA.targets(A, PS, { rate: S.rate });
    const c = A.company, money = v => IA.fmtMoney(v, c);
    if (!T) return "<p>Not enough data.</p>";
    const unitFlow = l => (l.key === "dso" ? "revenue" : "cost of goods");
    const how = {
      dso: "Tighten credit terms for slow payers, offer a small early-payment discount, invoice promptly, and use receivables financing (factoring, or TReDS where buyers are large companies).",
      dio: "Cut slow-moving SKUs, improve demand forecasting, move to smaller and more frequent purchase lots, and use vendor-managed inventory with key suppliers.",
      dpo: "Negotiate longer terms with large suppliers or use supply-chain finance - but pay registered MSME suppliers within 45 days (MSMED Act; s.43B(h) disallows the deduction otherwise).",
    };
    const rows = T.levers.map(l => `<tr><td>${esc(l.label)}</td><td>${Math.round(l.cur)} d</td><td>${l.status === "ok" ? "–" : Math.round(l.target) + " d"}</td><td>${l.status === "ok" ? '<span class="good">✓ at benchmark</span>' : Math.round(l.change) + " d"}</td><td>${l.status === "ok" ? "–" : "<b>" + money(l.cash) + "</b>"}</td><td class="l">${esc(l.basis)}</td></tr>`).join("");
    const M = T.margin;
    const gap = T.levers.filter(l => l.status === "improve");
    return `<p class="sub">“Realistic” here means a target the company has already achieved in one of its last five years, or that the median company in its industry achieves today - whichever is <b>less</b> ambitious - and no more than a 30% change in 12-24 months.</p>
      <div class="cards">
        ${card("Cash released (one-time)", money(T.cashOnce), "From working-capital levers", "hero")}
        ${card("Interest saved a year", money(T.interestSaved), T.repay > 0 ? `If ${money(T.repay)} of debt is repaid at ${(T.rate * 100).toFixed(1)}%` : "No debt to repay")}
        ${card("EBITDA uplift a year", money(T.ebitdaUplift), M ? `Margin ${(M.cur * 100).toFixed(1)}% → ${(M.target * 100).toFixed(1)}%` : "")}
        ${card("Net profit gain a year", money(T.patGain), `After ${(T.taxUsed * 100).toFixed(0)}% tax`)}
        ${card("ROCE now → after", `${ok(T.roceNow) ? (T.roceNow * 100).toFixed(1) + "%" : "–"} → ${ok(T.roceNew) ? (T.roceNew * 100).toFixed(1) + "%" : "–"}`, "Latest-year EBIT on year-end capital")}
        ${card("Debt / equity now → after", `${ok(T.deNow) ? T.deNow.toFixed(2) : "–"} → ${ok(T.deNew) ? T.deNew.toFixed(2) : "–"}x`, "")}
      </div>
      <h2>Working-capital levers</h2>
      <div class="tw"><table><thead><tr><th>Lever</th><th>${esc(A.years[A.L])}</th><th>Target</th><th>Improvement</th><th>Cash released</th><th style="text-align:left">Target based on</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="note">Cash released = days improved × annual ${gap.map(unitFlow).filter((v, i, a) => a.indexOf(v) === i).join(" or ")} ÷ 365. It is a one-time release of cash, not extra profit; the recurring gain is the interest saved (or earned) on it.
      ${T.levers.some(l => l.key === "dpo") ? "" : " Payable days are not available from Screener exports, so the payables lever is skipped (add payables on the Data tab)."}</p>
      <div class="grid2">${gap.map(l => `<div class="panel"><h3 style="margin-top:0">${esc(l.label)}: ${Math.round(l.cur)} → ${Math.round(l.target)} days</h3><p>${esc(how[l.key])}</p></div>`).join("")}
      ${M && M.uplift > 0 ? `<div class="panel"><h3 style="margin-top:0">EBITDA margin: ${(M.cur * 100).toFixed(1)}% → ${(M.target * 100).toFixed(1)}%</h3><p>Target based on ${esc(M.basis)}. Typical routes: price increases where the brand allows, better product mix, procurement savings, and holding fixed costs flat while sales grow (operating leverage).</p></div>` : ""}</div>
      <div class="panel"><div class="row"><label class="f" for="rate">Interest rate on debt repaid (%)</label><input id="rate" type="number" step="0.1" min="0" max="30" style="width:110px" value="${(T.rate * 100).toFixed(1)}"><span class="note">Default: ${esc(T.rateSource)}.</span></div></div>
      <div class="wbox"><b>Limits of this estimate.</b> Targets come from history and peers, not from inside knowledge of the business. A peer median can hide different business models (exporters vs domestic, B2B vs retail). Tightening credit can cost sales; cutting stock can cost availability. Treat the numbers as the size of the prize, then test each lever with management commentary and the annual report.</div>`;
  }

  function tWC(A, PS) {
    if (A.financial) return `<div class="wbox">Working-capital metrics don't apply to ${esc(A.company.industry)}.</div>`;
    const c = A.company, m = A.m, Y = A.years;
    const series = [{ name: "Receivable days", x: Y, y: m.dso.map(v => rnd(v, 0)), colorVar: "--s1" }, { name: "Inventory days", x: Y, y: m.dio.map(v => rnd(v, 0)), colorVar: "--s2" }];
    if (m.dpo.some(ok)) series.push({ name: "Payable days", x: Y, y: m.dpo.map(v => rnd(v, 0)), color: "#00a888" });
    const rec = c.bs.receivables[A.L], inv = c.bs.inventory[A.L];
    const tied = (rec || 0) + (inv || 0) - (c.bs.payables && ok(c.bs.payables[A.L]) ? c.bs.payables[A.L] : 0);
    const rows = ["dso", "dio", "dpo", "opCycle", "ccc"].filter(k => m[k].some(ok)).map(k => `<tr><td>${esc(IA.METRICS[k].label)}</td>${Y.map((_, i) => `<td>${ok(m[k][i]) ? Math.round(m[k][i]) : "–"}</td>`).join("")}<td>${PS[k] && PS[k].n ? Math.round(PS[k].median) : "–"}</td></tr>`).join("");
    return `<div class="cards">
        ${card("Receivable days (DSO)", fmt("dso", m.dso[A.L], c), delta("dso", A))}
        ${card("Inventory days (DIO)", fmt("dio", m.dio[A.L], c), delta("dio", A))}
        ${card("Payable days (DPO)", ok(m.dpo[A.L]) ? fmt("dpo", m.dpo[A.L], c) : "n/a", ok(m.dpo[A.L]) ? delta("dpo", A) : "Payables not in data")}
        ${card(ok(m.ccc[A.L]) ? "Cash conversion cycle" : "Operating cycle", ok(m.ccc[A.L]) ? fmt("ccc", m.ccc[A.L], c) : fmt("opCycle", m.opCycle[A.L], c), ok(m.ccc[A.L]) ? delta("ccc", A) : "DSO + DIO", "hero")}
        ${card("Cash tied up in trade working capital", IA.fmtMoney(tied, c), "Receivables + inventory" + (ok((c.bs.payables || [])[A.L]) ? " − payables" : ""))}
      </div>
      ${fig("wc-days", "Working-capital days", series, { suffix: " d", rangemode: "tozero" })}
      <h2>Days by year</h2><div class="tw"><table><thead><tr><th>Days</th>${Y.map(y => `<th>${esc(y)}</th>`).join("")}<th>Peer median</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="note">Days use the average of opening and closing balances (closing only for the first year). DSO = receivables ÷ revenue × 365; DIO and DPO use cost of goods.</p>
      <h2>What if receivables were collected faster?</h2>
      <div class="panel"><div class="row"><label class="f" for="wi">Reduce receivable days by</label><input id="wi" type="range" min="0" max="${Math.max(5, Math.round((m.dso[A.L] || 30) * 0.6))}" value="${Math.min(10, Math.round((m.dso[A.L] || 0) * 0.3))}" style="flex:1"><b id="wiv"></b></div>
      <div class="cards" id="wio"></div></div>`;
  }
  function bindWhatIf(A) {
    const r = $("#wi"); if (!r) return;
    const c = A.company, rev = A.m.revenue[A.L];
    const T = IA.targets(A, null) || { rate: 0.09 };
    const upd = () => {
      const d = +r.value, cash = d * rev / 365;
      $("#wiv").textContent = d + " days";
      $("#wio").innerHTML = card("Cash released (one-time)", IA.fmtMoney(cash, c), `${Math.round(A.m.dso[A.L])} → ${Math.round(A.m.dso[A.L] - d)} days`, "hero") +
        card("Interest saved a year", IA.fmtMoney(cash * T.rate, c), `At ${(T.rate * 100).toFixed(1)}%`) +
        card("Working capital requirement", "−" + IA.fmtMoney(cash, c), "Lower funding need every year after");
    };
    r.addEventListener("input", upd); upd();
  }

  function tTrends(A) {
    const Y = A.years, m = A.m, c = A.company;
    const f = [];
    f.push(fig("tr-margin", "Margins", [{ name: "EBITDA margin", x: Y, y: m.ebitdaMargin.map(pctY), colorVar: "--s1" }, { name: "Net profit margin", x: Y, y: m.patMargin.map(pctY), colorVar: "--s2" }], { suffix: "%" }));
    f.push(fig("tr-ret", "Returns", [{ name: "ROCE", x: Y, y: m.roce.map(pctY), colorVar: "--s1" }, { name: "ROE", x: Y, y: m.roe.map(pctY), colorVar: "--s2" }], { suffix: "%" }));
    f.push(fig("tr-cash", "Net profit vs cash from operations", [{ type: "bar", name: "Net profit", x: Y, y: m.pat.map(v => rnd(v, 0)), colorVar: "--s1" }, { type: "bar", name: "Cash from operations", x: Y, y: m.cfo.map(v => rnd(v, 0)), colorVar: "--s2" }], {}));
    if (!A.financial) {
      f.push(fig("tr-debt", "Borrowings and cash", [{ type: "bar", name: "Borrowings", x: Y, y: m.borrowings.map(v => rnd(v, 0)), colorVar: "--s1" }, { type: "bar", name: "Cash & bank", x: Y, y: m.cash.map(v => rnd(v, 0)), colorVar: "--s2" }], {}));
      f.push(fig("tr-growth", "Revenue growth (YoY)", [{ type: "bar", name: "Revenue growth", x: Y, y: m.revGrowth.map(pctY), colorVar: "--s1" }], { suffix: "%" }));
      f.push(fig("tr-costs", "Cost structure (% of revenue)", [{ name: "Cost of goods", x: Y, y: m.costPct.map(pctY), colorVar: "--s1" }, { name: "Employee cost", x: Y, y: m.empPct.map(pctY), colorVar: "--s2" }], { suffix: "%" }));
    }
    const keys = A.financial ? ["revenue", "revGrowth", "pat", "patMargin", "roe", "otherIncShare", "taxRate", "payout"] :
      ["revenue", "revGrowth", "ebitda", "ebitdaMargin", "patMargin", "roce", "roe", "de", "netDebtEbitda", "icr", "assetTurnover", "fixedTurnover", "cfo", "cfoPat", "cfoEbitda", "fcf", "otherIncShare", "taxRate", "payout"];
    const tbl = `<div class="tw"><table><thead><tr><th>Metric</th>${Y.map(y => `<th>${esc(y)}</th>`).join("")}</tr></thead><tbody>${keys.map(k => `<tr><td>${esc(IA.METRICS[k].label)}${k === "fcf" && m.fcfBasis === "cfi" ? " (after all investing)" : ""}</td>${Y.map((_, i) => `<td>${fmt(k, m[k][i], c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    return `<div class="grid2">${f.join("")}</div><h2>Ratios by year</h2>${tbl}`;
  }

  function tPeers(A, PS, flags, peers, id) {
    const n = peers.length, c = A.company;
    if (!n) return `<div class="box">No other company in <b>${esc(c.industry)}</b> has data loaded yet. Open other companies in this industry (<a href="#/industry/${encodeURIComponent(c.industry)}">list</a>) and drop in their Screener exports - with 3 or more peers you get peer medians, percentile ranks and peer-based targets.</div>`;
    const keys = A.financial ? ["revGrowth", "patMargin", "roe"] : IA.PEER_KEYS;
    const rows = keys.map(k => {
      const v = A.m[k][A.L], st = PS[k], p = IA.percentile(k, v, st);
      return `<tr><td>${esc(IA.METRICS[k].label)}</td><td><b>${fmt(k, v, c)}</b></td><td>${st.n ? fmt(k, st.median, c) : "–"}</td><td>${st.n >= 3 ? fmt(k, st.p25, c) + " – " + fmt(k, st.p75, c) : "–"}</td><td>${ok(p) ? `${Math.round(p * 100)}%` : "–"}</td><td>${st.n}</td></tr>`;
    }).join("");
    const sel = S.peerMetric && keys.includes(S.peerMetric) ? S.peerMetric : keys.includes("roce") ? "roce" : keys[0];
    const all = peers.concat([A]).map(a => ({ id: a.company.id, n: entry(a.company.id).name, v: a.m[sel][a.L] })).filter(r => ok(r.v)).sort((a, b) => b.v - a.v);
    const unit = IA.METRICS[sel].unit;
    return `<p class="sub">Compared with ${n} other compan${n === 1 ? "y" : "ies"} in ${esc(c.industry)} that have data loaded (latest year of each). “Beats” = share of peers this company is better than.</p>
      ${n < 3 ? `<div class="wbox">With fewer than 3 peers, medians are not used for targets or flags. Load more companies from this industry.</div>` : ""}
      <div class="tw"><table><thead><tr><th>Metric</th><th>${esc(c.name)}</th><th>Peer median</th><th>Middle half of peers</th><th>Beats</th><th>Peers</th></tr></thead><tbody>${rows}</tbody></table></div>
      <h2>Ranking</h2><div class="row"><label class="f" for="pm">Metric</label><select id="pm">${keys.map(k => `<option value="${k}" ${k === sel ? "selected" : ""}>${esc(IA.METRICS[k].label)}</option>`).join("")}</select></div>
      ${fig("peer-bar", IA.METRICS[sel].label, [{ type: "bar", orientation: "h", name: IA.METRICS[sel].label, x: all.map(r => unit === "pct" ? pctY(r.v) : rnd(r.v, 2)), y: all.map(r => r.n), colors: all.map(r => (r.id === id ? "--s1" : "--peer")), hover: "%{y}: %{x}<extra></extra>" }], { horizontal: true, height: 70 + all.length * 38, suffix: unit === "pct" ? "%" : unit === "days" ? " d" : "" })}
      <p class="note">Your company is the blue bar.</p>`;
  }

  const DATA_ROWS = [["Profit & loss", null], ["Revenue", "pl.revenue"], ["Cost of goods", "pl.cogs"], ["Employee cost", "pl.employee"], ["EBITDA", "pl.ebitda"],
    ["Other income", "pl.otherIncome"], ["Depreciation", "pl.depreciation"], ["Interest", "pl.interest"], ["Profit before tax", "pl.pbt"], ["Tax", "pl.tax"],
    ["Net profit", "pl.pat"], ["Dividends", "pl.dividend"], ["Balance sheet", null], ["Equity", "bs.equity"], ["Borrowings", "bs.borrowings"],
    ["Trade receivables", "bs.receivables"], ["Inventory", "bs.inventory"], ["Trade payables", "bs.payables"], ["Cash & bank", "bs.cash"],
    ["Net fixed assets", "bs.netBlock"], ["Capital work in progress", "bs.cwip"], ["Investments", "bs.investments"], ["Total assets", "bs.totalAssets"],
    ["Cash flow", null], ["Cash from operations", "cf.cfo"], ["Capital expenditure", "cf.capex"], ["Cash from investing", "cf.cfi"], ["Cash from financing", "cf.cff"]];
  function tData(A, PS, flags, peers, id) {
    const c = dataFor(id), Y = c.years, up = !!S.uploads[id];
    const get = p => { const [a, b] = p.split("."); return (c[a] && c[a][b]) || []; };
    const cell = v => (ok(v) ? IA.fmtNum(v, Math.abs(v) < 100 ? 1 : 0, c.currency) : "–");
    const rows = DATA_ROWS.map(([l, p]) => {
      if (!p) return `<tr class="sec"><td colspan="${Y.length + 1}">${esc(l)}</td></tr>`;
      const arr = get(p);
      if (up && p === "bs.payables") return `<tr><td>${esc(l)} <span class="pill up">editable</span></td>${Y.map((_, i) => `<td><input type="number" step="any" data-pay="${i}" value="${ok(arr[i]) ? arr[i] : ""}" style="width:90px;min-height:32px;font-size:14px" aria-label="Trade payables ${esc(Y[i])}"></td>`).join("")}</tr>`;
      if (!arr.some(ok)) return "";
      return `<tr><td>${esc(l)}</td>${Y.map((_, i) => `<td>${cell(arr[i])}</td>`).join("")}</tr>`;
    }).join("");
    return `<p class="sub">${esc(c.sourceLabel || "")} · ${c.currency === "INR" ? "₹ crore" : "US$ million"}.</p>
      <div class="tw"><table><thead><tr><th>Line item</th>${Y.map(y => `<th>${esc(y)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>
      ${up ? `<div class="row" style="margin-top:12px"><button class="btn small" data-act="savePay" data-id="${esc(id)}">Save payables</button><span class="note">Add trade payables from the balance sheet in the annual report to unlock payable days and the cash conversion cycle.</span></div>
        <div class="row" style="margin-top:16px"><a class="btn ghost small" href="#/upload/${encodeURIComponent(id)}">Replace with a newer file</a><button class="btn danger small" data-act="remove" data-id="${esc(id)}">Remove this company's data</button></div>` : ""}`;
  }

  // ---------------- upload ----------------
  function dropzone(forId) {
    return `<div class="drop" id="drop"><p style="margin:0 0 10px"><b>Drop the Excel file here</b> or</p><label class="btn" for="file">Choose file</label><input id="file" type="file" accept=".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" data-for="${esc(forId || "")}"><p class="note" id="dropmsg" role="status" aria-live="polite" style="margin:10px 0 0"></p></div>`;
  }
  function pageUpload(forId) {
    const e = forId ? entry(forId) : null;
    render(`<h1>Add a company's financials</h1>
      <p class="sub">${e ? `For <b>${esc(e.name)}</b>. ` : ""}Use a Screener.in “Export to Excel” file, or this site's <a href="template.xlsx" download>template</a> filled from an annual report. The file is read in your browser and saved only in this browser.</p>
      <div class="grid21"><div>${dropzone(forId)}<div id="preview"></div></div>
      <div class="panel"><h3 style="margin-top:0">Getting the Screener file</h3><ol class="steps"><li>Search the company on screener.in and open its page (log in with a free account).</li><li>Choose <b>Consolidated</b> figures if the company has subsidiaries.</li><li>Click <b>Export to Excel</b>.</li><li>Drop the downloaded file here.</li></ol>
      <p class="note">Screener allows its registered users to export data for their own analysis; this site never copies it to a server. Want to try first? <a href="samples/demo_screener_format_nilgiri.xlsx" download>Download a fictional demo file</a> in the same format.</p></div></div>`, "upload");
    bindDrop(forId);
  }
  function loadScript(src) { return new Promise((res, rej) => { if ([...document.scripts].some(s => s.src === src)) return res(); const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("Could not load " + src)); document.head.appendChild(s); }); }
  async function ensureExcel() {
    if (!window.ExcelJS) await loadScript("https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js");
    if (!window.JSZip) await loadScript("https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js");
  }
  function bindDrop(forId) {
    const dz = $("#drop"), inp = $("#file"); if (!dz) return;
    const handle = async file => {
      const msg = $("#dropmsg");
      msg.textContent = `Reading ${file.name}…`;
      try {
        await ensureExcel();
        const res = await IA.importWorkbook(await file.arrayBuffer());
        msg.textContent = "";
        showPreview(res, forId);
      } catch (e) {
        const m = /central directory|zip|signature/i.test(e.message) ? "this is not an Excel (.xlsx) file." : e.message;
        msg.innerHTML = `<span class="bad">Could not read this file: ${esc(m)}</span>`;
      }
    };
    inp.addEventListener("change", () => inp.files[0] && handle(inp.files[0]));
    ["dragenter", "dragover"].forEach(t => dz.addEventListener(t, ev => { ev.preventDefault(); dz.classList.add("over"); }));
    ["dragleave", "drop"].forEach(t => dz.addEventListener(t, ev => { ev.preventDefault(); dz.classList.remove("over"); }));
    dz.addEventListener("drop", ev => { const f = ev.dataTransfer.files[0]; if (f) handle(f); });
  }
  const nameKey = s => String(s).toLowerCase().replace(/\(.*?\)/g, " ").replace(/\b(ltd|limited|the|india|co|company|corporation|industries)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
  function guessEntry(name) {
    const k = nameKey(name); if (!k) return null;
    let best = null, bestScore = 0;
    const kt = new Set(k.split(" "));
    S.dir.forEach(e => {
      const et = nameKey(e.name).split(" ").filter(Boolean);
      if (!et.length) return;
      const inter = et.filter(t => kt.has(t)).length;
      const sc = inter / Math.max(et.length, kt.size);
      if (sc > bestScore) { bestScore = sc; best = e; }
    });
    return bestScore >= 0.6 ? best : null;
  }
  let pending = null;
  function showPreview(res, forId) {
    const c = res.company;
    const guess = forId ? entry(forId) : guessEntry(c.name);
    pending = res;
    const ind = c.industry || (guess && guess.industry) || "Unclassified";
    const opts = S.sectors.map(s => `<optgroup label="${esc(s.sector)}">${s.industries.map(i => `<option ${i.industry === ind ? "selected" : ""}>${esc(i.industry)}</option>`).join("")}</optgroup>`).join("") + `<option ${ind === "Unclassified" ? "selected" : ""}>Unclassified</option>`;
    $("#preview").innerHTML = `<div class="panel"><h3 style="margin-top:0">Read: ${esc(c.name)}</h3>
      <p>${c.years.length} years (${esc(c.years[0])}-${esc(c.years[c.years.length - 1])}) · latest revenue ${IA.fmtMoney(c.pl.revenue[c.years.length - 1], c)} · format: ${res.format === "screener" ? "Screener export" : "template"}.</p>
      ${res.warnings.map(w => `<div class="wbox">${esc(w)}</div>`).join("")}
      <form><div class="grid2">
        <div><label class="f" for="link">Which company is this?</label><input id="link" type="text" list="dirlist" value="${esc(guess ? guess.name : c.name)}" style="width:100%"><datalist id="dirlist">${S.dir.map(e => `<option value="${esc(e.name)}">`).join("")}</datalist><p class="note">Pick from the directory, or keep the file's name to add it as a new company.</p></div>
        <div><label class="f" for="uind">Industry</label><select id="uind" style="width:100%">${opts}</select></div></div>
        <button class="btn" type="submit">Save and analyse</button></form></div>`;
    document.querySelector("#preview form").addEventListener("submit", ev => actions.saveUpload(ev));
  }

  // ---------------- actions ----------------
  const actions = {
    demoOn() { S.demoOn = true; store.set(LS.demo, true); route(); },
    demoOff() { S.demoOn = false; store.set(LS.demo, false); route(); },
    saveUpload(ev) {
      ev.preventDefault();
      if (!pending) return;
      const c = pending.company, name = $("#link").value.trim();
      const match = S.dir.find(e => e.name.toLowerCase() === name.toLowerCase());
      const id = match ? match.id : "u-" + nameKey(name || c.name).replace(/ /g, "-");
      c.industry = $("#uind").value;
      c.name = match ? match.name : name || c.name;
      c.savedAt = new Date().toISOString(); c._v = Date.now();
      S.uploads[id] = c;
      if (!store.set(LS.uploads, S.uploads)) S.flash = "Saved for this visit only - this browser's storage is full or blocked.";
      delete S.cache[id];
      pending = null;
      const target = "#/c/" + encodeURIComponent(id);
      if (location.hash === target) route(); else location.hash = target;
    },
    savePay(ev, el) {
      const id = el.dataset.id, c = S.uploads[id];
      document.querySelectorAll("[data-pay]").forEach(inp => { const v = inp.value.trim(); c.bs.payables[+inp.dataset.pay] = v === "" ? null : +v; });
      c._v = Date.now(); store.set(LS.uploads, S.uploads); route();
    },
    remove(ev, el) {
      const id = el.dataset.id;
      if (el.dataset.armed !== "1") { el.dataset.armed = "1"; el.textContent = "Click again to remove"; return; }
      delete S.uploads[id]; delete S.cache[id]; store.set(LS.uploads, S.uploads);
      const target = S.byId[id] ? "#/c/" + encodeURIComponent(id) : "#/";
      if (location.hash === target) route(); else location.hash = target;
    },
  };

  function pageMethod() {
    const B = S.bench;
    render(`<h1>Method & data sources</h1>
      <div class="grid2"><div class="panel"><h2 style="margin-top:0">Where the data comes from</h2>
        <p><b>Company directory.</b> A hand-built starter list of ${S.dir.filter(e => e.src === "seed").length} major listed companies, extended automatically every week from <a href="https://www.wikidata.org" target="_blank" rel="noopener">Wikidata</a> (open data, CC0) with every company it records as listed on NSE or BSE. Industries come from the starter list or from Wikidata's “industry” field, mapped onto ${S.sectors.reduce((s, x) => s + x.industries.length, 0)} industries.</p>
        <p><b>Automatic financials.</b> Indian companies that also list in the US (Infosys, Wipro, Dr. Reddy's and others) file annual reports on Form 20-F with the US SEC. The SEC's free XBRL API is public information that may be redistributed, so these are refreshed automatically every week.</p>
        <p><b>Everything else - your download.</b> NSE's website terms prohibit automated data collection, BSE requires written permission to store or redistribute its data, and Screener's terms forbid republishing its data. So this site never copies exchange or Screener data to a server. Instead you export a company's data from Screener yourself (allowed for registered users' own analysis) and the site reads it in your browser.</p>
        <p><b>Sector benchmarks.</b> Reserve Bank of India studies of corporate finances, entered by hand once a year: ${B ? B.studies.map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>`).join("; ") : ""}.</p>
        <p><b>Peer benchmarks.</b> Medians and quartiles across every company in the same industry that has data loaded in your browser (plus auto-updated companies).</p></div>
      <div class="panel"><h2 style="margin-top:0">Key formulas</h2>
        <p>EBITDA = PBT + interest + depreciation − other income · ROCE = (PBT + interest) ÷ average (equity + borrowings) · ROE = net profit ÷ average equity</p>
        <p>DSO = average receivables ÷ revenue × 365 · DIO = average inventory ÷ cost of goods × 365 · DPO = average payables ÷ cost of goods × 365 · CCC = DSO + DIO − DPO</p>
        <p>Cash released = days improved × annual flow ÷ 365 (one-time) · Interest saved = cash used to repay debt × interest rate (recurring)</p>
        <h3>Health score</h3><p>Five pillars × 20 points: growth (3-year revenue CAGR), returns (ROCE), cash quality (3-year operating cash ÷ net profit), balance sheet (the weaker of debt/equity and interest-cover scores), and working capital (3-year change in operating cycle). Thresholds are linear between published anchor points in <code>engine.js</code>. Financial companies use growth, ROE and net margin only.</p>
        <h3>Realistic targets</h3><p>For each lever: the <b>less ambitious</b> of the company's own best year in the last five and the peer median (≥3 peers), capped at a 30% move for days and +5 points for margin. Already better than both → no target.</p>
        <h3>Red flags</h3><p>${CHECKS.length} rule-based checks (see the Red flags tab), plus “bottom quarter of peers” flags when there are at least 4 peers. Thresholds are rules of thumb used in credit and equity analysis, not legal or investment advice.</p></div></div>
      <div class="wbox">This is an educational analysis tool. It is not investment advice, and figures can contain errors from the source files - always check against the company's annual report.</div>`, "method");
  }
  function pageNotFound() { render(`<h1>Not found</h1><p><a href="#/">Back to home</a></p>`, ""); }

  // ---------------- search ----------------
  function bindSearch() {
    const q = $("#q"), box = $("#qres");
    let sel = -1, items = [];
    const all = () => {
      const list = S.dir.map(e => ({ id: e.id, name: e.name, sym: e.nse || "", ind: e.industry }));
      Object.keys(S.uploads).forEach(id => { if (!S.byId[id]) list.push({ id, name: S.uploads[id].name, sym: "", ind: S.uploads[id].industry }); });
      if (S.demoOn) S.demo.forEach(d => list.push({ id: d.id, name: d.name, sym: "", ind: d.industry }));
      return list;
    };
    const show = () => {
      const t = q.value.trim().toLowerCase();
      if (!t) { box.hidden = true; q.setAttribute("aria-expanded", "false"); return; }
      items = all().map(x => { const n = x.name.toLowerCase(), s = x.sym.toLowerCase(); const sc = s === t ? 0 : n.startsWith(t) ? 1 : s.startsWith(t) ? 2 : n.includes(" " + t) ? 3 : n.includes(t) || s.includes(t) ? 4 : 9; return Object.assign({ sc }, x); })
        .filter(x => x.sc < 9).sort((a, b) => a.sc - b.sc || a.name.localeCompare(b.name)).slice(0, 12);
      sel = -1;
      box.innerHTML = items.length ? items.map((x, i) => `<a href="#/c/${encodeURIComponent(x.id)}" role="option" id="qo${i}"><span>${esc(x.name)} ${dataFor(x.id) ? "●" : ""}</span><span class="meta">${esc(x.sym)} · ${esc(x.ind)}</span></a>`).join("") : `<a role="option" aria-disabled="true"><span>No match. Add it with your own file →</span></a>`;
      if (!items.length) box.firstChild.href = "#/upload";
      box.hidden = false; q.setAttribute("aria-expanded", "true");
    };
    q.addEventListener("input", show);
    q.addEventListener("focus", show);
    q.addEventListener("keydown", ev => {
      const opts = box.querySelectorAll("a[href]");
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp") { ev.preventDefault(); sel = (sel + (ev.key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length; opts.forEach((o, i) => o.setAttribute("aria-selected", i === sel)); }
      if (ev.key === "Enter") { const o = opts[sel >= 0 ? sel : 0]; if (o) { location.hash = o.getAttribute("href"); q.value = ""; box.hidden = true; q.blur(); } }
      if (ev.key === "Escape") { box.hidden = true; }
    });
    document.addEventListener("click", ev => { if (!ev.target.closest(".search")) box.hidden = true; else if (ev.target.closest(".qres a")) { q.value = ""; box.hidden = true; } });
  }

  // ---------------- routing ----------------
  function route() {
    const h = decodeURIComponent(location.hash.replace(/^#\/?/, ""));
    const [p, a, b] = h.split("/");
    Q.length = 0;
    window.scrollTo(0, 0);
    if (!p) pageHome();
    else if (p === "industries") pageIndustries();
    else if (p === "sector") pageSector(a);
    else if (p === "industry") pageIndustry(a);
    else if (p === "c") pageCompany(a, b);
    else if (p === "upload") pageUpload(a);
    else if (p === "method") pageMethod();
    else pageNotFound();
    if (S.flash) { $("#main").insertAdjacentHTML("afterbegin", `<div class="wbox" role="status">${esc(S.flash)}</div>`); S.flash = null; }
    document.title = ($("#main h1") ? $("#main h1").textContent + " · " : "") + "India Company Analyser";
  }
  document.addEventListener("click", ev => { const t = ev.target.closest(".tabs a"); if (t) { /* keep scroll on tab change */ } });

  (async function init() {
    try { await load(); }
    catch (e) { $("#main").innerHTML = `<h1>Could not load data</h1><p class="sub">${esc(e.message)}. If you opened the file directly from disk, run a local web server or use the hosted site.</p>`; return; }
    $("#foot").innerHTML = `Data: SEC EDGAR (public), Wikidata (CC0), RBI studies, and files you load yourself. Not investment advice. ${S.meta && S.meta.updated ? "Last refresh " + esc(new Date(S.meta.updated).toLocaleString("en-IN")) + "." : ""}`;
    bindSearch();
    window.addEventListener("hashchange", route);
    route();
  })();
})();
