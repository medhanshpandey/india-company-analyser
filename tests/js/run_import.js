const path = require("path"), fs = require("fs");
globalThis.ExcelJS = require("exceljs"); globalThis.JSZip = require("jszip");
const IA = require("../../site/js/engine.js"); require("../../site/js/importers.js");
(async () => {
  const dir = path.join(__dirname, "../fixtures/recalc");
  const res = [];
  for (const f of fs.readdirSync(dir).sort()) {
    const buf = fs.readFileSync(path.join(dir, f));
    const r = await IA.importWorkbook(buf);
    r.company.id = "demo-" + f.replace("screener_", "").replace(".xlsx", "");
    r.company.industry = "FMCG - Personal & Household";
    res.push(r);
  }
  const As = res.map(r => IA.analyse(r.company));
  const out = {};
  As.forEach((A, i) => {
    const peers = IA.peerStats(As, A.company.id);
    const flags = IA.redFlags(A, peers);
    const T = IA.targets(A, peers);
    out[A.company.id] = { name: A.company.name, years: A.years, warnings: res[i].warnings,
      score: A.score.total + " " + A.score.band, pillars: A.score.pillars.map(p => p.name + ":" + p.score).join(" "),
      flags: flags.map(f => `[${f.sev}] ${f.title}`),
      latest: Object.fromEntries(["revenue","ebitdaMargin","roce","de","icr","dso","dio","cfoPat"].map(k => [k, IA.fmtMetric(k, A.m[k][A.L], A.company)])),
      targets: T && { levers: T.levers.map(l => `${l.key} ${l.cur.toFixed(1)}->${l.target.toFixed(1)} cash ${l.cash.toFixed(1)} (${l.basis})`),
        margin: T.margin && `${(T.margin.cur*100).toFixed(1)}->${(T.margin.target*100).toFixed(1)} uplift ${T.margin.uplift.toFixed(1)}`,
        cash: T.cashOnce.toFixed(1), int: T.interestSaved.toFixed(1), rate: T.rate.toFixed(3), roce: [T.roceNow, T.roceNew].map(v=>v&&v.toFixed(3)) } };
  });
  console.log(JSON.stringify(out, null, 1));
  fs.writeFileSync(path.join(__dirname, "parsed.json"), JSON.stringify(res.map(r => r.company)));
})().catch(e => { console.error(e); process.exit(1); });
