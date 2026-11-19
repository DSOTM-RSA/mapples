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

## Project structure

```
index.html            the whole app (HTML, CSS, JS and the country dataset)
countries-50m.json    country boundaries (TopoJSON, Natural Earth 1:50m)
logo.svg              logo / favicon
favicon-32.png        PNG favicon
apple-touch-icon.png  iOS home-screen icon
logo-512.png          large logo for social and profile images
vendor/               D3 7.9.0 and topojson-client 3.1.0 (minified) with their licences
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
| Population 2024 | [UN World Population Prospects 2024](https://population.un.org/wpp/), UN DESA Population Division | Estimates for mid-2024 |
| Population 2100 | [UN World Population Prospects 2024](https://population.un.org/wpp/) | Medium-variant projection, rounded |
| GDP 2024 | [IMF World Economic Outlook](https://www.imf.org/en/Publications/WEO) and [World Bank GDP (current US$)](https://data.worldbank.org/indicator/NY.GDP.MKTP.CD) | Nominal US$. Figures for countries in conflict or with unofficial exchange rates are rough estimates. Cuba, North Korea and Western Sahara are shown as n/a |
| Country boundaries | [Natural Earth](https://www.naturalearthdata.com/) 1:50m Admin 0, via [world-atlas](https://github.com/topojson/world-atlas) by Mike Bostock | De facto boundaries. Somaliland is merged into Somalia to match UN figures |
| Area | Computed from the boundaries above | Can differ by a few % from official figures (e.g. India measures 3.16M km² vs. 3.29M km² official, because of disputed territory) |

**Accuracy.** The population and GDP figures were compiled by hand from the sources above and are approximate. Check them against the source tables before relying on them. They live in the `DATA` object near the top of the `<script>` block in `index.html`, one line per country in the form `[population 2024 (M), population 2100 (M), GDP 2024 (US$ bn)]`.

## Credits and licences

- The app code is released under the [MIT licence](LICENSE).
- Natural Earth data is in the public domain.
- world-atlas, D3 and topojson-client are released under the ISC licence (copies in `vendor/`).
- Inter is released under the SIL Open Font License 1.1 (copy in `fonts/OFL.txt`).
- UN WPP data: © United Nations, DESA, Population Division, licensed under [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/).
- IMF and World Bank data are used under their respective terms of use.
