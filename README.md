<p align="center"><img src="logo.svg" width="96" alt="Mapples logo"></p>

# Mapples

**Apples-to-apples country comparisons, at true size.** An interactive map for comparing countries at their true size. Pick countries, drag them over each other, rotate them, and compare area, population today and in 2100, and GDP.

Mercator maps make Greenland look as big as Africa and India look small. Here every country is drawn with its own Lambert azimuthal equal-area projection centred on itself, at one shared scale. So when you drag Nigeria over India, you see their real relative sizes.

## Features

- **Compare overlay:** drag and rotate up to 8 countries over a "base" country at true scale.
- **World picker:** a zoomable equal-area world map; tap a country to add or remove it.
- **Key stats per country:** area, population (2024 and 2100), GDP, GDP per person, and population density now and in 2100.
- **Comparison bars:** every metric shown as a % of the base country.
- **Presets:** India vs Nigeria/Pakistan/South Africa, USA vs Europe's big 4, Africa's giants, and more.
- Works on mobile (touch drag, pinch zoom) and in dark mode.

## Play mode

Switch from **Explore** to **Play** in the header (or open `#play`) for five geography games, each played over 10 rounds at Easy, Medium or Hard:

| Game | How it works |
|---|---|
| **Silhouette** | Name the country from its outline. You type the answer (no multiple choice) and get 3 tries. Optional hints (region, size and population, location) cost 25% each. |
| **Higher or lower** | Is the next country higher or lower on area, population (now or in 2100), GDP, GDP per person or density? One wrong answer ends the run; streaks multiply the points. For area questions the shapes are shown at the same size until you answer, then morph to true scale. |
| **How many fit?** | How many times does one country fit inside another? The two shapes are shown at the same size (not to scale), so you answer from what you know, on a logarithmic slider. When you lock in, they morph into their true-scale overlay; you score by how close you were. |
| **Pin it** | Drop a pin where the country is. Inside the country is full marks; points fall off with distance from its border. Borders are hidden on Medium and Hard. |
| **Rank it** | Put five countries in order by a metric. You score for every pair in the right order, ×1.5 for a perfect order. |

The **daily challenge** (`#daily`) is 10 mixed rounds on Medium, seeded by the date so everyone gets the same set; the result can be copied as a shareable emoji grid. Personal bests and daily results are kept in the browser's local storage; nothing is sent anywhere.

**Scoring by fame.** Each country has a fame score from 0 to 1, and obscure countries pay up to 5× more than household names (×1 for the USA or China). The score is built in `tools/build_data.py`: 60% from how often each country's English Wikipedia article was read in the last full year (the article is found through the country's Wikidata ID), and the rest from population, GDP, area and how prominently Natural Earth labels the country on world maps, each ranked across all countries. Without `--pageviews` the build falls back to the last four alone. Details of each game's scoring are in the app under *How scoring works*.

After each round, *Compare at true size* opens the country (or countries) in Explore.

## Project structure

```
index.html            page structure
css/app.css           styles
js/app.js             Explore mode: true-size overlay, world picker, panels
js/play.js            Play mode: games, scoring, daily challenge
data/countries.json   country figures and metadata (generated, see below)
tools/build_data.py   builds data/countries.json from the sources (not deployed)
countries-50m.json    country boundaries (TopoJSON, Natural Earth 1:50m)
logo.svg              logo / favicon
favicon-32.png        PNG favicon
apple-touch-icon.png  iOS home-screen icon
logo-512.png          large logo for social and profile images
vendor/               D3 7.9.0 and topojson-client 3.1.0 (minified); licences for them and world-atlas
.github/workflows/    refresh-data.yml: rebuilds the data with page views on GitHub
fonts/                Inter variable font (latin, latin-ext) with its licence
LICENSE               MIT licence for this project's code
wrangler.jsonc        Cloudflare Workers config (static assets)
.assetsignore         files excluded from the deployed site
```

There is no build step and no third-party requests at runtime: the libraries ([D3](https://d3js.org/), [topojson-client](https://github.com/topojson/topojson-client)) and the [Inter](https://rsms.me/inter/) font are self-hosted, so it can be deployed as-is to any static host .

## Deploy

It's deployed as a static-assets-only Cloudflare Worker. `wrangler.jsonc` serves the repo root as the site, and `.assetsignore` keeps repo-only files (README, config, `.git`) from being published. With Workers Builds connected to this repo, every push to `main` deploys; to deploy by hand, run `npx wrangler deploy`.

## Run locally

The boundaries file is loaded with `fetch`, so serve the folder over HTTP rather than opening the file directly:

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

## Data sources

| Data | Source | Notes |
|---|---|---|
| Population 2024 and 2100 | [UN World Population Prospects 2024](https://population.un.org/wpp/), UN DESA Population Division, via the official [`wpp2024`](https://github.com/PPgp/wpp2024) R package | 2024 estimate and 2100 medium-variant projection |
| GDP | [World Bank, GDP (current US$)](https://data.worldbank.org/indicator/NY.GDP.MKTP.CD), via [datasets/gdp](https://github.com/datasets/gdp) | Latest year available since 2019, mostly 2025; the year is shown in the app. Taiwan (not covered by the World Bank) uses the IMF World Economic Outlook figure for 2023. Countries without a recent World Bank figure (e.g. Venezuela, Yemen, North Korea, Eritrea, South Sudan) show n/a |
| Region, subregion, alternative names, label rank, ISO codes, Wikidata IDs | [Natural Earth](https://www.naturalearthdata.com/) 1:50m Admin 0 countries | UN regions; alternative names let Silhouette accept answers like "Ivory Coast". Common short forms it lacks (UK, DRC, Burma…) are added in the build script |
| Capitals | [Natural Earth](https://www.naturalearthdata.com/) 1:50m populated places | Where Natural Earth marks several capitals, the build picks the official one from a short documented list |
| Fame | [Wikimedia page views](https://wikimedia.org/api/rest_v1/) (English Wikipedia, last full year) and [Wikidata](https://www.wikidata.org/) for the article titles | Combined with population, GDP, area and label rank, see *Scoring by fame* |
| Country boundaries | [Natural Earth](https://www.naturalearthdata.com/) 1:50m Admin 0, via [world-atlas](https://github.com/topojson/world-atlas) by Mike Bostock | De facto boundaries. Somaliland is merged into Somalia to match UN figures |
| Area | Computed from the boundaries above | Can differ by a few % from official figures (e.g. India measures 3.16M km² vs. 3.29M km² official, because of disputed territory) |

### Rebuilding the data

```bash
pip install rdata pandas
python3 tools/build_data.py              # downloads the sources into tools/.cache/ and writes data/countries.json
python3 tools/build_data.py --pageviews  # adds Wikipedia page views (needs wikidata.org and wikimedia.org)
```

The **Refresh data** GitHub Action (`.github/workflows/refresh-data.yml`) runs the `--pageviews` build on GitHub's servers and commits `data/countries.json` to the branch. It runs when `tools/build_data.py` changes on a branch, or by hand from the Actions tab; it never runs on `main`, so new data always arrives through a pull request. The build stops without writing anything if page views fail for more than 5% of countries.

Delete `tools/.cache/` to fetch fresh copies of the sources. The output is keyed by the country names in `countries-50m.json`; each entry has `pop` and `pop2100` (millions), `gdp` (US$ billions) with `gdpYear`, `region`, `subregion`, `capital`, `fame` (0–1) and `alt` (alternative names).

## Credits and licences

- The app code (`index.html`, `css/`, `js/`, `tools/`) is released under the [MIT licence](LICENSE). Data and third-party files keep their own licences, listed below.
- `data/countries.json` is compiled from the sources in *Data sources* and is not covered by the MIT licence. Reuse it under those sources' terms: credit UN DESA (World Population Prospects 2024) and the World Bank, whose data is CC BY.
- Natural Earth data is in the public domain.
- world-atlas, D3 and topojson-client are released under the ISC licence (copies in `vendor/`).
- Wikidata and Wikimedia page-view data are CC0.
- Inter is released under the SIL Open Font License 1.1 (copy in `fonts/OFL.txt`).
- UN WPP data: © United Nations, DESA, Population Division, licensed under [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/).
- World Bank data is licensed under [CC BY 4.0](https://datacatalog.worldbank.org/public-licenses). IMF data is used under its terms of use.
