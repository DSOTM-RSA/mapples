<p align="center"><img src="logo.svg" width="96" alt="Mapples logo"></p>

# Mapples

An interactive map for comparing countries at their true size, with a set of geography games built on top.

**[Open Mapples](https://mapples.dan-gray-07b.workers.dev/)**: it runs in the browser, on desktop and mobile.

## Why true size?

Most web maps use the Mercator projection, which enlarges countries the further they are from the equator: Greenland looks as big as Africa, and India looks small. Mapples draws every country at the same scale without that distortion, so when you drag Nigeria over India you see their real relative sizes.

## Explore

- **Overlay countries:** place up to 8 on top of each other, then drag and rotate them to compare.
- **Choose what to compare:** search by name, tap countries on the world map, or start from a preset such as USA vs Europe's big 4.
- **Compare the figures:** area, population (2024 and projected for 2100), GDP, GDP per person and population density, each shown relative to your base country.

## Play

Five games, each at Easy, Medium or Hard. A game lasts 10 rounds, except Higher or lower, which goes on until you get one wrong:

- **Silhouette:** name the country from its outline. You get three tries and optional hints.
- **Higher or lower:** does the next country rank higher or lower on area, population, GDP or density? Streaks earn extra points.
- **How many fit?:** estimate how many times one country fits inside another, then see them at true scale.
- **Pin it:** drop a pin where the country is; the closer, the better.
- **Rank it:** put five countries in order by a given figure.

The **daily challenge** is a mix of 10 rounds, the same for everyone that day, with a result you can copy and share.

Lesser-known countries are worth up to 5× more points than household names. The full rules are in the app under *How scoring works*. Your personal bests are stored only in your browser.

## About the numbers

Population figures come from the UN, GDP from the World Bank (IMF for Taiwan), and borders from Natural Earth. The 2100 populations are the UN's medium projection, not a certainty. GDP is the latest available, mostly from 2025, and shows as n/a where there is no recent figure. Areas are measured from the map's de facto borders, so they can differ by a few percent from official ones.

## Credits

Mapples is a static web page built with [D3](https://d3js.org/) and [topojson-client](https://github.com/topojson/topojson-client) (ISC) and the [Inter](https://rsms.me/inter/) font (OFL 1.1). Its own code is under the [MIT licence](LICENSE); the data is not, and stays under the terms of its sources. Figures are processed (rounded, merged, ranked) for this site.

- **Population:** [UN World Population Prospects 2024](https://population.un.org/wpp/), © United Nations, DESA, Population Division, [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/)
- **GDP:** [World Bank](https://data.worldbank.org/indicator/NY.GDP.MKTP.CD), [CC BY 4.0](https://datacatalog.worldbank.org/public-licenses), and the [IMF World Economic Outlook](https://www.imf.org/en/Publications/WEO)
- **Borders, country names, regions and capitals:** [Natural Earth](https://www.naturalearthdata.com/) (public domain); borders via [world-atlas](https://github.com/topojson/world-atlas) (ISC)
- **Fame score:** also uses [Wikimedia page views](https://wikimedia.org/api/rest_v1/) and [Wikidata](https://www.wikidata.org/) (CC0)
