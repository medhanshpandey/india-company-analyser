# India Company Analyser

A static website that analyses Indian listed companies: working capital (DSO, DIO, DPO, cash conversion cycle), profitability, returns, debt and cash quality. It also gives a 0-100 health score, rule-based red flags and realistic, peer-based improvement targets.

It is hosted free on **GitHub Pages**. A **GitHub Actions** job refreshes the open data every Monday.

## Where the data comes from (and why)

| Data | Source | Updates |
|---|---|---|
| Company directory + industry | Hand-built list of ~300 major companies (`updater/seed_directory.py`) + every NSE/BSE-listed company recorded in **Wikidata** (CC0 open data) | Weekly, automatic |
| Full financials, automatic | **US SEC EDGAR** XBRL API for Indian companies that file Form 20-F (Infosys, Wipro, Dr. Reddy's, MakeMyTrip, Yatra, Sify). SEC data is public and may be redistributed. | Weekly, automatic |
| Full financials, any other company | The user's own **Screener.in "Export to Excel"** file, or the site's `template.xlsx`. The file is read in the browser and stored only in that browser (localStorage). | Whenever the user loads a newer file |
| Sector benchmarks | RBI corporate-finance studies (`site/data/benchmarks.json`) | Once a year, by hand |
| Peer benchmarks | Medians/quartiles of all companies in the same industry that have data loaded | Live |

The site deliberately does **not** scrape NSE, BSE or Screener:
- NSE's terms of use prohibit automated data collection.
- BSE requires written permission to store or redistribute its data.
- Screener's terms forbid copying its data to another server.

## Set it up on GitHub (one time, ~5 minutes)

1. Create a new **public** repository on GitHub, for example `india-company-analyser`.
2. Upload everything in this folder, keeping the folder structure: on the repository page, use **Add file → Upload files**, drag the folder contents in, and commit to `main`. (Or use `git push`.)
3. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
4. **Settings → Secrets and variables → Actions → Variables → New repository variable**:
   - Name `SEC_CONTACT_EMAIL`
   - Value: your email. The SEC asks automated clients to identify themselves.
5. **Actions → "Refresh data and deploy site" → Run workflow.** After a couple of minutes the site is live at `https://<your-username>.github.io/<repo-name>/`.

From then on it refreshes every Monday on its own. If a source is down, the previous data is kept and the home page shows which source failed.

## Use it

1. Search for a company, or browse by industry.
2. If the company has no data yet, open it on Screener (free account), click **Export to Excel**, and drop the file on the company's page.
3. Explore the analysis tabs: Overview, Red flags, Improve, Working capital, Trends, Peers and Data.
4. Load several companies from the same industry. With 3 or more peers you get peer medians, percentile ranks and peer-based targets.

The **"Try it with 4 fictional demo companies"** button loads invented companies that show different problems. They are clearly labelled and contain no real data.

## Project layout

```
site/                 the website (deployed as-is)
  index.html, css/, js/engine.js (analysis), js/importers.js (Excel readers), js/app.js (UI)
  data/directory.json, data/companies/sec-*.json, data/meta.json   <- written by the updater
  data/benchmarks.json (RBI, hand-entered), data/demo.json (fictional)
  template.xlsx, samples/
updater/              Python data refresh (python -m updater.run_all)
tests/                pytest for the updater; tests/js and tests/browser for the site
tools/make_fixtures.py  generates the fictional demo files and the template
.github/workflows/refresh-and-deploy.yml
```

## Run locally

```bash
pip install -r requirements.txt
python -m pytest -q tests          # updater tests
python -m updater.run_all          # refresh data (needs internet)
python -m http.server 8000 -d site # then open http://localhost:8000
```

## Method (short)

- **Days ratios** use average opening and closing balances:
  - DSO = receivables ÷ revenue × 365
  - DIO = inventory ÷ cost of goods × 365
  - DPO = payables ÷ cost of goods × 365
  - CCC = DSO + DIO − DPO
- **EBITDA** = PBT + interest + depreciation − other income.
- **ROCE** = (PBT + interest) ÷ average (equity + borrowings).
- **Targets:** for each lever, take the *less ambitious* of the company's best year in the last five and the peer median (needs at least 3 peers). Cap the move at 30% for days and +5 points for margin.
- **Cash released** = days improved × annual flow ÷ 365. This is one-time cash. The recurring benefit is the interest saved when the released cash repays debt.
- **Red flags:** 18 rule-of-thumb checks, plus a "bottom quarter of peers" check. They are not investment advice.

## Known limits

- Screener exports have no trade-payables line. Add payables on the Data tab to unlock DPO and the cash conversion cycle.
- Wikidata's industry tags vary in quality. Companies it can't classify show as "Unclassified", and you can reassign any company's industry from its page.
- SEC filers report consolidated IFRS figures. Infosys reports in US$, so it is shown in US$ million.
