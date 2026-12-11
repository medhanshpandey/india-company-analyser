"""Build a self-contained preview (all JS/CSS/data inlined) - for sharing without GitHub Pages."""
import json, shutil
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
S = ROOT / "site"
OUT = ROOT / "dist" / "preview"
shutil.rmtree(OUT, ignore_errors=True); (OUT / "samples").mkdir(parents=True)
html = (S / "index.html").read_text()
embed = {}
for p in ["data/directory.json", "data/meta.json", "data/benchmarks.json", "data/demo.json"]:
    embed[p] = json.loads((S / p).read_text())
for f in sorted((S / "data/companies").glob("*.json")):
    embed[f"data/companies/{f.name}"] = json.loads(f.read_text())
html = html.replace('<link rel="stylesheet" href="css/style.css">', "<style>\n" + (S / "css/style.css").read_text() + "\n</style>")
js = "".join(f"<script>\n{(S / 'js' / n).read_text()}\n</script>\n" for n in ["engine.js", "importers.js"])
html = html.replace('<script src="js/engine.js"></script>\n<script src="js/importers.js"></script>\n<script src="js/app.js"></script>',
    "<script>window.EMBED=" + json.dumps(embed, separators=(",", ":")).replace("</", "<\\/") + ";</script>\n" + js +
    f"<script>\n{(S / 'js/app.js').read_text()}\n</script>")
assert "js/app.js" not in html
html = html.replace("<title>India Company Analyser</title>", '<title>India Company Analyser</title>\n<meta name="claude:search" content="A financial analysis site for Indian listed companies. Search a directory of companies by name or industry, load a company\'s Screener Excel export, and see its health score, red flags, working-capital days and realistic improvement targets against peers. Navy and white research-desk look with charts and tables.">', 1)
(OUT / "index.html").write_text(html)
shutil.copy(S / "template.xlsx", OUT / "template.xlsx")
shutil.copy(S / "samples/demo_screener_format_nilgiri.xlsx", OUT / "samples/demo_screener_format_nilgiri.xlsx")
print(OUT, round(len(html) / 1024), "KB")
