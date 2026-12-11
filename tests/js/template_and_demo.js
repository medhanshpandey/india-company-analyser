const fs=require("fs"),path=require("path");
globalThis.ExcelJS=require("exceljs");globalThis.JSZip=require("jszip");
const IA=require("../../site/js/engine.js");require("../../site/js/importers.js");
(async()=>{
 const t=await IA.importWorkbook(fs.readFileSync(path.join(__dirname,"../../site/template.xlsx")));
 const c=t.company; c.id="t"; const A=IA.analyse(c);
 console.log(c.name,c.industry,c.years,c.pl.pbt,c.pl.ebitda, A.m.dpo.map(v=>v&&v.toFixed(1)), A.m.ccc.map(v=>v&&v.toFixed(1)), A.score.total);
 // demo.json from recalculated fixtures
 const dir=path.join(__dirname,"../fixtures/recalc"); const demos=[];
 for(const f of fs.readdirSync(dir).sort()){const r=await IA.importWorkbook(fs.readFileSync(path.join(dir,f)));
   const co=r.company; co.id="demo-"+f.replace("screener_","").replace(".xlsx",""); co.industry="FMCG - Personal & Household";
   co.sourceLabel="Fictional demo company (Screener-format file generated for this site)"; co.demo=true; demos.push(co);}
 fs.writeFileSync(path.join(__dirname,"../../site/data/demo.json"),JSON.stringify({companies:demos}));
 console.log("demo",demos.map(d=>d.id));
})().catch(e=>{console.error(e);process.exit(1)});
