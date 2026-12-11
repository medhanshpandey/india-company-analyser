"""Browser test: serves a temp copy of site/ (with one synthetic SEC company), drives it with Playwright."""
import asyncio, json, shutil, subprocess, sys, time
from pathlib import Path
from playwright.async_api import async_playwright
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT)); sys.path.insert(0, str(ROOT / "tests"))
from updater import directory, sec_fetch
from updater.seed_directory import SEED
import test_updater as T

NM = Path("/home/claude/wcos_web/node_modules")
LIBS = {"plotly-basic.min.js": NM / "plotly.js-dist-min/plotly.min.js", "exceljs.min.js": NM / "exceljs/dist/exceljs.min.js", "jszip.min.js": NM / "jszip/dist/jszip.min.js"}
SHOTS = Path("/tmp/ia_shots"); SHOTS.mkdir(exist_ok=True)

def build():
    tmp = Path("/tmp/ia_site"); shutil.rmtree(tmp, ignore_errors=True); shutil.copytree(ROOT / "site", tmp)
    facts = T.facts.__wrapped__() if hasattr(T.facts, "__wrapped__") else None
    return tmp

async def lib(route):
    u = route.request.url
    for k, p in LIBS.items():
        if u.endswith(k): return await route.fulfill(path=str(p), content_type="application/javascript")
    if "fonts.g" in u: return await route.abort()
    await route.continue_()

async def main():
    tmp = Path("/tmp/ia_site"); shutil.rmtree(tmp, ignore_errors=True); shutil.copytree(ROOT / "site", tmp)
    # synthetic SEC company (test only, never shipped)
    import inspect
    facts = inspect.unwrap(T.facts)()
    sec = sec_fetch.normalise(facts, {"us": "INFY", "nse": "INFY", "name": "Infosys", "industry": "IT Services"})
    sec["name"] = "Infosys"; (tmp / "data/companies").mkdir(exist_ok=True)
    (tmp / "data/companies/sec-infy.json").write_text(json.dumps(sec))
    rows = directory.merge(SEED, [], [{"id": "sec-infy", "name": "Infosys", "symbol": "INFY", "industry": "IT Services"}])
    d = json.loads((tmp / "data/directory.json").read_text()); d["companies"] = rows
    (tmp / "data/directory.json").write_text(json.dumps(d))
    srv = subprocess.Popen([sys.executable, "-m", "http.server", "8765", "-d", str(tmp)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    bad = []
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
            ctx = await b.new_context(viewport={"width": 1400, "height": 1800}); pg = await ctx.new_page(); errs = []
            pg.on("pageerror", lambda e: errs.append("PAGEERROR " + str(e)))
            pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "fonts" not in m.text else None)
            await pg.route("**/*", lib)
            async def go(h, wait=700, shot=None):
                await pg.evaluate(f"location.hash={json.dumps(h)}"); await pg.wait_for_timeout(wait)
                t = await pg.inner_text("main")
                for w in ["NaN", "undefined", "Infinity", "[object"]:
                    if w in t: bad.append((h, w))
                if shot: await pg.screenshot(path=str(SHOTS / f"{shot}.png"), full_page=True)
                return t
            await pg.goto("http://localhost:8765/"); await pg.wait_for_timeout(1500)
            t = await go("#/", shot="home"); print("home:", "Companies in directory" in t)
            await pg.click('button[data-act="demoOn"]'); await pg.wait_for_timeout(800)
            t = await pg.inner_text("main"); print("demo chips:", t.count("Fictional demo"))
            for tab in ["overview", "flags", "improve", "wc", "trends", "peers", "data"]:
                t = await go(f"#/c/demo-nilgiri/{tab}", 900, shot=f"nilgiri_{tab}")
                print("nilgiri", tab, len(t))
            t = await go("#/c/demo-sahyadri/flags", 700, shot="sahyadri_flags"); print("sahyadri critical:", t.upper().count("CRITICAL"))
            t = await go("#/c/demo-kaveri/improve", 700); print("kaveri at benchmark:", "at benchmark" in t)
            t = await go("#/c/infy", 900, shot="infy"); print("auto infy:", "Auto-updated" in t, "Health" in t)
            t = await go("#/c/infy/improve", 700); print("infy improve ok:", "Cash released" in t)
            t = await go("#/c/hdfcbank", 600); print("bank no-data page:", "Export to Excel" in t)
            # upload a Screener-format file for TCS
            t = await go("#/c/tcs", 600, shot="nodata")
            await pg.set_input_files("#file", str(ROOT / "tests/fixtures/screener_kaveri.xlsx")); await pg.wait_for_timeout(2500)
            prev = await pg.inner_text("#preview"); print("preview:", "Read:" in prev, "8 years" in prev)
            v = await pg.input_value("#link"); print("linked to:", v)
            await pg.click("#preview button[type=submit]"); await pg.wait_for_timeout(1200)
            t = await pg.inner_text("main"); print("tcs uploaded:", "Your upload" in t, await pg.evaluate("location.hash"))
            # payables edit
            await go("#/c/tcs/data", 600)
            inputs = await pg.query_selector_all("[data-pay]")
            for i, el in enumerate(inputs): await el.fill(str(300 + 40 * i))
            await pg.click('button[data-act="savePay"]'); await pg.wait_for_timeout(800)
            t = await go("#/c/tcs/wc", 800, shot="tcs_wc"); print("DPO after payables:", "Cash conversion cycle" in t)
            # whatif slider
            await pg.eval_on_selector("#wi", "e=>{e.value=10;e.dispatchEvent(new Event('input'))}"); await pg.wait_for_timeout(200)
            print("whatif:", await pg.inner_text("#wiv"))
            # industry override
            await pg.select_option("#indsel", "Chemicals"); await pg.wait_for_timeout(600)
            print("override:", "Chemicals" in await pg.inner_text("main"))
            await pg.select_option("#indsel", "IT Services"); await pg.wait_for_timeout(500)
            # search
            await pg.fill("#q", "asian"); await pg.wait_for_timeout(300)
            print("search:", (await pg.inner_text("#qres")).split("\n")[0])
            await pg.keyboard.press("Enter"); await pg.wait_for_timeout(700)
            print("search nav:", await pg.evaluate("location.hash"))
            t = await go("#/industry/FMCG - Personal & Household", 900, shot="industry"); print("industry table rows:", t.count("Fictional demo"))
            t = await go("#/industry/IT Services", 900); print("IT industry has infy+tcs:", "Infosys" in t)
            t = await go("#/c/tcs/peers", 800, shot="tcs_peers"); print("tcs peers:", "Peer median" in t)
            await go("#/industries", 500); await go("#/sector/Materials", 600); await go("#/method", 500, shot="method"); await go("#/upload", 500, shot="upload")
            # bad file
            await pg.set_input_files("#file", str(ROOT / "site/data/benchmarks.json")); await pg.wait_for_timeout(1500)
            print("bad file msg:", (await pg.inner_text("#dropmsg"))[:70])
            # persistence
            await pg.reload(); await pg.wait_for_timeout(1500); t = await go("#/c/tcs", 700); print("persisted:", "Your upload" in t)
            # mobile
            await pg.set_viewport_size({"width": 390, "height": 1600}); t = await go("#/c/demo-nilgiri/improve", 900, shot="mobile_improve")
            sw = await pg.evaluate("document.documentElement.scrollWidth"); print("mobile scrollWidth:", sw)
            await pg.set_viewport_size({"width": 1400, "height": 1800})
            ctx2 = await b.new_context(viewport={"width": 1400, "height": 1800}, color_scheme="dark"); p2 = await ctx2.new_page(); await p2.route("**/*", lib)
            await p2.goto("http://localhost:8765/#/c/infy"); await p2.wait_for_timeout(1800); await p2.screenshot(path=str(SHOTS / "dark_infy.png"), full_page=True)
            print("errors:", errs[:10]); print("bad text:", bad[:10])
            await b.close()
    finally:
        srv.terminate()

asyncio.run(main())
