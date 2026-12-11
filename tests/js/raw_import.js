const fs=require("fs"),path=require("path");
globalThis.ExcelJS=require("exceljs");globalThis.JSZip=require("jszip");
const IA=require("../../site/js/engine.js");require("../../site/js/importers.js");
(async()=>{const buf=fs.readFileSync(path.join(__dirname,"../fixtures/screener_kaveri.xlsx"));
const r=await IA.importWorkbook(buf);console.log(r.warnings, r.company.bs.totalAssets.slice(0,2), r.company.years.length);})();
