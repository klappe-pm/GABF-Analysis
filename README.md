<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg"><source media="(prefers-color-scheme: light)" srcset="docs/assets/banner-light.svg"><img src="docs/assets/banner-light.svg" width="200" height="200" alt="GABF Analysis: Great American Beer Festival Results, 2018 to 2026, with a gold, silver, and bronze medal podium"></picture></p>

<h1 align="center">GABF Analysis</h1>

<p align="center">An open, reproducible dataset and static dashboard site for the Great American Beer Festival awards.</p>

<p align="center"><a href="https://github.com/klappe-pm/GABF-Analysis/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/klappe-pm/GABF-Analysis/ci.yml?branch=main&label=CI&style=flat-square&labelColor=162233" alt="CI status"></a> <a href="https://gabf.beer/"><img src="https://img.shields.io/badge/live%20site-gabf.beer-5aa9ff?style=flat-square&labelColor=162233" alt="Live site at gabf.beer"></a> <a href="LICENSE"><img src="https://img.shields.io/github/license/klappe-pm/GABF-Analysis?style=flat-square&color=5aa9ff&labelColor=162233" alt="MIT license"></a> <a href="package.json"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fklappe-pm%2FGABF-Analysis%2Fmain%2Fpackage.json&query=%24.engines.node&label=node&style=flat-square&color=3ddc84&labelColor=162233" alt="Node 22 or newer"></a> <a href="data/results"><img src="https://img.shields.io/badge/medal%20rows-1%2C907-3ddc84?style=flat-square&labelColor=162233" alt="1,907 medal rows"></a> <a href="data/enriched"><img src="https://img.shields.io/badge/breweries-947-5aa9ff?style=flat-square&labelColor=162233" alt="947 breweries"></a></p>

<p align="center"><a href="#whats-inside">What's Inside</a> · <a href="#browse">Browse</a> · <a href="#how-its-built">How It's Built</a> · <a href="#data-sources-and-honesty-notes">Data Sources</a> · <a href="#contributing">Contributing</a> · <a href="#license">License</a></p>

---

The Brewers Association publishes each year's Great American Beer Festival winners as an official list of medals, category by category. Comparing breweries, styles, states or years across those lists means reading each one by hand.

GABF Analysis turns those lists into one CSV row per medal, enriches every brewery from Open Brewery DB and curated reference tables, and builds a static site with interactive Apache ECharts dashboards. Every estimate is labeled, every gap is stated and nothing is invented.

## What's Inside

- **1,907 medal rows** across 947 breweries and 177 categories. The official Brewers Association winners lists cover 2021 to 2026. 2018 and 2019 hold partial seed rows, and 2020 is pending.
- **Five dashboards** (Overview, Geography, Categories, Breweries, and Ownership and Economics) under one filter row: year, medal, classic or special category, style family, category, region, state, brewery type, ownership, distribution, ABV band and search. Filters live in the URL, so any view can be shared.
- **Geography with controls:** a US map, Census regions and divisions, Federal Reserve districts (county level for split states), medals per million residents and per $100 billion of real GDP, and demographic controls by state and district.
- **Brewery deep dives** with locations, ownership, distributors, a ten year medal trend that says plainly when a brewery did not exist yet, and estimated barrels, revenue and margins marked (E).
- **336 researched 2026 beer profiles**, one per medal, with style, ABV, IBU, hops, malts, yeast, adjuncts and source links, plus a SQLite database built from them with full text search.
- **A single file dashboard**, [gabf-dashboard.html](https://gabf.beer/gabf-dashboard.html), that embeds ECharts, the map, every medal row and the deep dives. A saved copy opens by double click, with no server and no network.
- **One command per new year:** when the Brewers Association posts the official list, `node scripts/new-year.mjs --year 2027` fetches, parses, enriches, tests and rebuilds.
- **No runtime network dependency:** ECharts is vendored at build time, and every chart has a table view and a save as PNG button.

## Browse

- The live site is at [gabf.beer](https://gabf.beer/). Its main sections are at `/dashboards/`, `/breweries/`, `/categories/`, `/beers/`, `/hops/`, `/analysis/` and `/data/`.
- The single file dashboard is at [gabf.beer/gabf-dashboard.html](https://gabf.beer/gabf-dashboard.html).

## Quick Start

Use Node 22 or newer, which is what CI runs. The test suite and the SQLite script (`build-winner-db.mjs`) use the built-in `node:sqlite` module.

```bash
git clone https://github.com/klappe-pm/GABF-Analysis.git && cd GABF-Analysis && npm ci && npm run web:install && npm run web:build && npm run web:serve
```

Then open http://127.0.0.1:4174/ for the home page and http://127.0.0.1:4174/dashboards/ for the dashboards. To skip the server, generate the single file dashboard and open it from the repository root:

```bash
npm run generate && open gabf-dashboard.html
```

Before opening a pull request, run the full gate from the repository root:

```bash
npm run web:build && npm run verify
```

## How It's Built

The pipeline starts from the official winners lists and ends in an AWS deploy. Each box below names the script or file that does the work.

```mermaid
flowchart LR
  A["Official winners list (fetch-winners.mjs)"] --> B["data/results CSV (parse-winners.mjs)"]
  B --> G["Data validation (validate-data.mjs)"]
  B --> H["Static site build (npm run web:build)"]
  C["Brewery enrichment (enrich-breweries.mjs)"] --> H
  D["Brewery websites (scrape-brewery-sites.mjs)"] --> E["2026 winner profiles (docs/2026/winner)"]
  E --> F["SQLite database (build-winner-db.mjs)"]
  E --> H
  G --> H
  H --> I["CI build check (ci.yml)"]
  I --> J["AWS CodeBuild (buildspec.yml)"]
  J --> K["S3 and CloudFront at gabf.beer"]
```

1. **Ingest.** `scripts/fetch-winners.mjs` downloads the official winners list PDF, and `scripts/parse-winners.mjs` turns it into `data/results/gabf-YYYY.csv`, one row per medal with total entrants per category, plus Brewery of the Year awards. A hand made sheet can come in through `npm run import-csv`. The awards ceremony captions can be drafted into rows with `scripts/import-ceremony-transcript.mjs` until the PDF is posted. Drafts are replaced wholesale by the official list.
2. **Enrich.** `scripts/enrich-breweries.mjs` matches every brewery in Open Brewery DB by normalized name and city, applies `data/reference/brewery-overrides.csv`, and writes `data/enriched/breweries.json`. Curated reference tables add categories and style families, states and regions, ownership and investors, distributors, production and the estimation parameters.
3. **Research profiles.** Each 2026 medal has a markdown profile under `docs/2026/winner/`. `scripts/scrape-brewery-sites.mjs` fills empty fields from each brewery's own website, and nothing is estimated. `npm run winner-db` runs `scripts/build-winner-db.mjs 2026`, which builds `data/enriched/winners-2026.sqlite` with beers, breweries, categories, ingredients, sources, full text search and rate views. The database is a build output and is not in git.
4. **Fed districts and controls.** `scripts/build-fed-districts.mjs` assigns every medal to a Federal Reserve district from Census county files, and `scripts/fetch-state-indicators.mjs` adds Census population, BEA GDP, ACS demographics, urban share, PIAAC literacy and NCHS life expectancy, so medal counts can be read per capita and per unit of output.
5. **Validate.** `npm run validate` checks every medal row (known state and medal, no duplicates, consistent entry counts), compares each year with `data/results/year-summary.csv`, and compares matched breweries' Open Brewery DB states with the printed state.
6. **Publish.** `npm run web:build` renders the Material 3 app in `web/` into `web/out`. It reads the results, enriched breweries and profiles through `scripts/lib/data-model.mjs`. `npm run build:standalone` writes `gabf-dashboard.html`. The `ci` workflow runs every gate on each pull request as the required `build` check. Every push to main is then built and published by AWS CodeBuild (`buildspec.yml`) to an S3 bucket behind CloudFront at gabf.beer. The AWS resources, caching, the URL map and DNS in Route 53 are described in [docs/deployment.md](docs/deployment.md).

The ingest-results workflow runs every two hours from October 11 to October 20 and on demand, so a new year's list lands without a manual step. The full procedure is in [docs/runbook-new-year.md](docs/runbook-new-year.md), and the design is in [docs/architecture.md](docs/architecture.md).

### Commands

All commands run from the repository root.

| command | what it does |
|---|---|
| `npm run fetch -- --year 2026` | download the official winners list PDF to data/raw/ |
| `npm run parse -- --year 2026` | parse the PDF into data/results/gabf-2026.csv and report unparsed lines |
| `npm run import-csv -- --year 2026 --input file.csv` | normalize a hand made results sheet instead |
| `npm run enrich` | Open Brewery DB lookups into data/enriched/breweries.json |
| `npm run styles -- --input guidelines.pdf --year 2026` | refresh category ABV, IBU and SRM ranges from the style guidelines |
| `npm run validate` | structural data checks; add `-- --live` to re-query Open Brewery DB |
| `npm run generate` | write the single file pages: gabf-dashboard.html and the chart gallery |
| `npm run build:standalone` | write gabf-dashboard.html |
| `npm run verify` | prose and brand checks, single file builds, tests, validation and design checks |
| `npm run web:build` | build the Material 3 app in web/ into web/out |
| `npm run web:serve` | preview web/out at http://127.0.0.1:4174/ |
| `npm run site:assemble` | assemble the deploy artifact in `_site/` from web/out and the single file dashboard |
| `npm run site:serve` | serve `_site/` with the same path rules as CloudFront at http://localhost:8090/ |
| `npm run site:dns` | check that gabf.beer and www reach the CloudFront distribution through Route 53 |
| `npm run winner-db` | build the 2026 winners SQLite database (Node 22 or newer) |
| `node scripts/new-year.mjs --year 2027` | fetch, parse, enrich, test and rebuild for a new year |
| `node scripts/scaffold-brewery.mjs --brewery "Name"` | start a brewery deep dive with a research checklist |

### Project Structure

| path | contents |
|---|---|
| `data/results/` | one normalized CSV per year, plus year totals, Brewery of the Year and World Beer Cup rows |
| `data/reference/` | categories and style families, states, Fed districts and county splits, state and district indicators, ownership, distributors, production, overrides, estimation parameters and the US competition registry |
| `data/enriched/` | generated Open Brewery DB enrichment; the 2026 winners SQLite database is built here locally and is not in git |
| `data/raw/` | text extracted from the official winners list PDFs |
| `breweries/` | local only and ignored by git: brewery deep dives in markdown, with `template-brewery.md` as the scaffold |
| `docs/2026/winner/` | 336 researched beer profiles, one per 2026 medal |
| `docs/` | architecture, data sources, data dictionary, estimation method, research playbook and runbook |
| `scripts/` | the pipeline: fetch, parse, import, enrich, validate and build, with helpers in `scripts/lib/` |
| `site/` | the single file dashboard's stylesheet, ECharts option builders, dashboard client, US states GeoJSON and template, plus the filter and rate modules the web app shares |
| `tests/` | node test runner suites with fixtures |
| `web/` | the Material 3 app (Next.js static export), which is the whole public site |
| `.github/workflows/` | ci (the required `build` check) and ingest-results (scheduled ingest); publishing runs in AWS CodeBuild from `buildspec.yml` |

## Data Sources and Honesty Notes

- **Official lists win.** 2021 to 2026 come from the Brewers Association's published winners lists. The 2026 PDF is kept at [docs/2026/GABF-2026-Winners-List.pdf](docs/2026/GABF-2026-Winners-List.pdf). The 2026 list awards 336 medals to 243 breweries and cideries from 7,267 entries.
- **Partial and pending years.** 2018 and 2019 hold only seed rows from secondary sources, marked "Partial seed" and shown as partial on the site. 2020 is pending. Streaks skip partial years instead of counting them as misses.
- **Known gap.** One 2022 medal (category 13 Honey Beer gold, Hachimitsu Mai by Deschutes Brewery) is absent because the official list prints no city for it.
- **Estimates are marked (E).** Barrels, revenue and margins are estimates traceable to [data/reference/estimation-parameters.json](data/reference/estimation-parameters.json), [data/reference/production.csv](data/reference/production.csv) or a brewery profile. The method is in [docs/estimation-method.md](docs/estimation-method.md).
- **Ownership is flagged.** Ownership rows carry a `verified` flag that is set only after checking a primary source.
- **Enrichment coverage.** 472 of 947 breweries match an Open Brewery DB record. The rest, often cideries, closures and renames, keep their printed city and state.
- **Profiles say what was not found.** In the 2026 beer profiles, `null` means the value was looked for and not published, never zero. Each profile's research notes say what was tried.

Sources in full: [docs/data-sources.md](docs/data-sources.md). Column definitions: [docs/data-dictionary.md](docs/data-dictionary.md).

## Contributing

Corrections and improvements are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). A data correction has its own [issue form](https://github.com/klappe-pm/GABF-Analysis/issues/new/choose) that asks for the year, category, medal, brewery and a source link. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md), and report security issues as described in [SECURITY.md](SECURITY.md). Release notes are in [CHANGELOG.md](CHANGELOG.md).

## Citation

If you use this dataset or site in research or writing, please cite it. GitHub shows a "Cite this repository" button generated from [CITATION.cff](CITATION.cff):

```text
Lappe, K. (2026). GABF Analysis (Version 0.1.0) [Computer software]. https://github.com/klappe-pm/GABF-Analysis
```

## License

The code is released under the [MIT License](LICENSE). Competition results are the Brewers Association's published outcomes. Style guideline ranges are used with attribution for non commercial analysis. Brewery location data comes from Open Brewery DB. Apache ECharts is Apache 2.0, and us-atlas boundaries derive from US Census Bureau data.

## Privacy

The project does not collect personal information or usage statistics. See the [privacy policy](privacy-policy.md) for browser preferences, hosting and external links.
