#!/usr/bin/env python3
"""
Build data/countries.json for Mapples from public sources.

    pip install rdata pandas                     # once
    python3 tools/build_data.py                  # composite fame score (no network beyond GitHub)
    python3 tools/build_data.py --pageviews      # + English Wikipedia page views (needs wikidata.org, wikimedia.org)

The "Refresh data" GitHub Action (.github/workflows/refresh-data.yml) runs the --pageviews build.

Sources (downloaded into tools/.cache/ and re-used; delete the folder to refresh):
  - UN World Population Prospects 2024, medium variant, via the official `wpp2024` R package
    (github.com/PPgp/wpp2024, data/popproj1dt.rda): population in 2024 and 2100. CC BY 3.0 IGO.
  - World Bank GDP, current US$ (NY.GDP.MKTP.CD), via github.com/datasets/gdp: latest year >= 2019. CC BY 4.0.
  - Natural Earth 1:50m admin-0 countries and populated places (github.com/nvkelso/natural-earth-vector):
    codes, region, subregion, names, capitals, label rank, Wikidata IDs, area. Public domain.
  - Wikidata (CC0) for each country's English Wikipedia article title, and Wikimedia page views (CC0), with --pageviews.
  - The map's own boundaries (countries-50m.json, world-atlas) define which countries exist and their names.

The output is keyed by the Natural Earth name used in countries-50m.json.
"""
import argparse, csv, datetime, json, math, os, sys, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "tools", ".cache")
OUT = os.path.join(ROOT, "data", "countries.json")
UA = "mapples-build/1.1 (https://github.com/DSOTM-RSA/mapples)"

SOURCES = {
    "wpp": "https://raw.githubusercontent.com/PPgp/wpp2024/main/data/popproj1dt.rda",
    "gdp": "https://raw.githubusercontent.com/datasets/gdp/main/data/gdp.csv",
    "ne": "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson",
    "places": "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_populated_places_simple.geojson",
}

# Map features without a usable ISO numeric id in world-atlas.
NAME_TO_N3 = {"Kosovo": "412"}
SKIP = {"Antarctica", "Somaliland", "N. Cyprus", "Siachen Glacier", "Ashmore and Cartier Is.",
        "Indian Ocean Ter.", "Br. Indian Ocean Ter.", "Fr. S. Antarctic Lands", "Heard I. and McDonald Is.",
        "S. Geo. and the Is."}
# Treated as sovereign for the game pools although Natural Earth types them otherwise (Taiwan, Kosovo, Palestine).
SOVEREIGN_EXTRA = {"158", "412", "275"}
# World Bank codes that differ from ISO alpha-3.
WB_CODE = {"412": "XKX"}
# GDP not published by the World Bank: documented outside estimates (US$ bn, year, source).
GDP_FALLBACK = {"158": (756.6, 2023, "IMF WEO (Taiwan)")}
# Natural Earth lists several "Admin-0 capital" points for some countries; use the official capital (by ADM0_A3).
# Also corrects names that are outdated or in a local spelling in the 1:50m places file.
CAPITAL = {"ZAF": "Pretoria", "BOL": "Sucre", "CIV": "Yamoussoukro", "TZA": "Dodoma", "BEN": "Porto-Novo",
           "LKA": "Sri Jayawardenepura Kotte", "MMR": "Naypyidaw", "NLD": "Amsterdam", "BDI": "Gitega",
           "KAZ": "Astana", "PLW": "Ngerulmud", "DNK": "Copenhagen", "COL": "Bogotá", "AND": "Andorra la Vella",
           "NRU": "Yaren", "PSX": "Ramallah"}
# Common names that Natural Earth doesn't list, so Silhouette accepts them (keyed by map name).
ALT_EXTRA = {
    "United Kingdom": ["UK", "Britain", "Great Britain"], "United States of America": ["US", "USA", "America", "United States"],
    "Dem. Rep. Congo": ["DRC", "DR Congo", "Congo Kinshasa", "Zaire"], "Congo": ["Republic of the Congo", "Congo Brazzaville"],
    "Netherlands": ["Holland"], "Myanmar": ["Burma"], "Cabo Verde": ["Cape Verde"], "Czechia": ["Czech Republic"],
    "Macedonia": ["North Macedonia"], "Turkey": ["Türkiye", "Turkiye"], "United Arab Emirates": ["UAE", "Emirates"],
    "South Korea": ["Korea", "Republic of Korea"], "North Korea": ["DPRK"], "Russia": ["Russian Federation"],
    "Vatican": ["Holy See", "Vatican City"], "Bosnia and Herz.": ["Bosnia", "Bosnia and Herzegovina"],
    "Central African Rep.": ["CAR", "Central African Republic"], "Dominican Rep.": ["Dominican Republic"],
    "Eq. Guinea": ["Equatorial Guinea"], "S. Sudan": ["South Sudan"], "W. Sahara": ["Western Sahara"],
    "Solomon Is.": ["Solomon Islands"], "Laos": ["Lao PDR"], "Vietnam": ["Viet Nam"], "Iran": ["Persia"],
    "Sri Lanka": ["Ceylon"], "Taiwan": ["Republic of China", "Formosa"], "Belarus": ["Byelorussia"],
}


def fetch(key):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, os.path.basename(urllib.parse.urlparse(SOURCES[key]).path))
    if not os.path.exists(path):
        print(f"  downloading {SOURCES[key]}", file=sys.stderr)
        with urllib.request.urlopen(urllib.request.Request(SOURCES[key], headers={"User-Agent": UA}), timeout=120) as r, open(path, "wb") as f:
            f.write(r.read())
    return path


def get_json(url, tries=3):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 404 or i == tries - 1:
                raise
            time.sleep(2 * (i + 1))


def pct_rank(values):
    """Map {k: v} to {k: percentile 0..1}."""
    items = sorted((v, k) for k, v in values.items() if v is not None)
    n = len(items)
    return {k: (i / (n - 1) if n > 1 else 1.0) for i, (v, k) in enumerate(items)}


def area_km2(geom):
    """Spherical area of a GeoJSON (Multi)Polygon: shoelace in the Lambert cylindrical equal-area projection."""
    R = 6371.0088

    def ring(c):
        s = 0.0
        for (x1, y1), (x2, y2) in zip(c, c[1:] + c[:1]):
            s += math.radians(x1) * math.sin(math.radians(y2)) - math.radians(x2) * math.sin(math.radians(y1))
        return abs(s) / 2 * R * R

    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    return sum(ring(p[0]) - sum(ring(h) for h in p[1:]) for p in polys)


def wiki_titles(qids):
    """{QID: English Wikipedia title} via Wikidata sitelinks, 50 per request."""
    out, ids = {}, sorted(set(qids))
    for i in range(0, len(ids), 50):
        q = urllib.parse.urlencode({"action": "wbgetentities", "ids": "|".join(ids[i:i + 50]), "props": "sitelinks",
                                    "sitefilter": "enwiki", "format": "json"})
        data = get_json("https://www.wikidata.org/w/api.php?" + q)
        for qid, ent in data.get("entities", {}).items():
            t = ent.get("sitelinks", {}).get("enwiki", {}).get("title")
            if t:
                out[qid] = t
    return out


def pageviews(title, year):
    t = urllib.parse.quote(title.replace(" ", "_"), safe="")
    url = (f"https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/"
           f"{t}/monthly/{year}010100/{year}123100")
    return sum(i["views"] for i in get_json(url)["items"])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pageviews", action="store_true", help="add English Wikipedia page views to the fame score")
    ap.add_argument("--year", type=int, default=datetime.date.today().year - 1, help="page-view year (default: last full year)")
    args = ap.parse_args()

    import rdata  # only needed when building

    # --- which countries exist: the map ---
    topo = json.load(open(os.path.join(ROOT, "countries-50m.json"), encoding="utf-8"))
    feats = {}
    for g in topo["objects"]["countries"]["geometries"]:
        name = g["properties"]["name"]
        n3 = NAME_TO_N3.get(name, g.get("id"))
        if name not in SKIP and n3:
            feats[name] = str(n3).zfill(3)

    # --- UN WPP 2024 ---
    wpp = rdata.read_rda(fetch("wpp"))["popproj1dt"]
    wpp["pop"] = wpp["popM"] + wpp["popF"]  # thousands
    pop = {}
    for year in (2024, 2100):
        sub = wpp[wpp["year"] == year]
        for code, v in zip(sub["country_code"], sub["pop"]):
            pop.setdefault(str(int(code)).zfill(3), {})[year] = float(v) / 1000.0  # millions

    # --- Natural Earth countries and capitals ---
    ne, geom = {}, {}
    for f in json.load(open(fetch("ne"), encoding="utf-8"))["features"]:
        p = f["properties"]
        for k in (p.get("ISO_N3_EH"), p.get("ISO_N3")):
            if k and k != "-99":
                ne.setdefault(str(k).zfill(3), p)
        ne.setdefault("name:" + p["NAME"], p)
        geom[p["NAME"]] = f["geometry"]
    caps = {}  # national capitals first, then capitals of dependencies ("region capital"), keyed by ADM0_A3 and ISO_A2
    for f in json.load(open(fetch("places"), encoding="utf-8"))["features"]:
        c = f["properties"]
        rank = 0 if c["featurecla"] == "Admin-0 capital" else 1 if c["featurecla"] == "Admin-0 region capital" else None
        if rank is not None:
            for key in (c["adm0_a3"], "a2:" + (c.get("iso_a2") or "")):
                caps.setdefault(key, []).append((rank, c))

    def capital(p):
        a3 = p.get("ADM0_A3")
        if a3 in CAPITAL:
            return CAPITAL[a3]
        cs = caps.get(a3) or caps.get("a2:" + (p.get("ISO_A2") or "-99"), [])
        cs = sorted(cs, key=lambda rc: (rc[0], -(rc[1].get("adm0cap") or 0), rc[1].get("capalt") or 0, -(rc[1].get("pop_max") or 0)))
        return " ".join(cs[0][1]["name"].split()) if cs else None

    # --- World Bank GDP ---
    gdp = {}
    for row in csv.DictReader(open(fetch("gdp"), encoding="utf-8")):
        y = int(row["Year"])
        if y >= 2019 and row["Value"]:
            a3 = row["Country Code"]
            if a3 not in gdp or y > gdp[a3][1]:
                gdp[a3] = (float(row["Value"]) / 1e9, y)

    out = {}
    for name, n3 in sorted(feats.items()):
        p = ne.get(n3) or ne.get("name:" + name) or {}
        iso3 = p.get("ISO_A3") if p.get("ISO_A3", "-99") != "-99" else p.get("ADM0_A3")
        wb = WB_CODE.get(n3, iso3)
        rec = {"n3": n3, "a3": iso3}
        if n3 in pop:
            rec["pop"] = round(pop[n3].get(2024), 4)
            rec["pop2100"] = round(pop[n3].get(2100), 4)
        if wb in gdp:
            rec["gdp"], rec["gdpYear"] = round(gdp[wb][0], 3), gdp[wb][1]
        elif n3 in GDP_FALLBACK:
            v, y, src = GDP_FALLBACK[n3]
            rec.update(gdp=v, gdpYear=y, gdpSrc=src)
        rec["region"] = p.get("REGION_UN") or p.get("CONTINENT")
        rec["subregion"] = p.get("SUBREGION")
        cap = capital(p)
        if cap:
            rec["capital"] = cap
        rec["sovereign"] = n3 in SOVEREIGN_EXTRA or (p.get("TYPE") not in ("Dependency", "Indeterminate") and p.get("ADMIN") == p.get("SOVEREIGNT"))
        alts = {x for x in (p.get("NAME_EN"), p.get("NAME_LONG"), p.get("FORMAL_EN"), p.get("NAME_ALT"),
                            p.get("BRK_NAME"), p.get("NAME_CIAWF")) if x}
        alts.update(ALT_EXTRA.get(name, []))
        alts = sorted(a for a in alts if a != name and (len(a) > 2 or a in ALT_EXTRA.get(name, [])))
        if alts:
            rec["alt"] = alts
        rec["_labelrank"] = p.get("LABELRANK")
        rec["_qid"] = p.get("WIKIDATAID")
        rec["_area"] = area_km2(geom[p["NAME"]]) if p.get("NAME") in geom else None
        out[name] = rec

    # --- fame score (0..1) ---
    keys = [k for k, r in out.items() if r.get("pop")]
    comp = {
        "pop": pct_rank({k: math.log(out[k]["pop"]) for k in keys}),
        "gdp": pct_rank({k: math.log(out[k]["gdp"]) if out[k].get("gdp") else None for k in keys}),
        "area": pct_rank({k: math.log(out[k]["_area"]) if out[k].get("_area") else None for k in keys}),
        "label": pct_rank({k: -out[k]["_labelrank"] if out[k].get("_labelrank") else None for k in keys}),
    }
    weights = {"pop": .30, "gdp": .35, "area": .15, "label": .20}
    pv_note = None
    if args.pageviews:
        titles = wiki_titles([out[k]["_qid"] for k in keys if out[k].get("_qid")])
        pv, failed = {}, []
        for k in keys:
            title = titles.get(out[k].get("_qid") or "")
            try:
                if not title:
                    raise ValueError("no English Wikipedia article found via Wikidata")
                pv[k] = pageviews(title, args.year)
                time.sleep(0.05)
            except Exception as e:
                failed.append(f"{k} ({title}): {e}")
        for line in failed:
            print("  page views failed:", line, file=sys.stderr)
        if len(failed) > 0.05 * len(keys):
            sys.exit(f"page views failed for {len(failed)} of {len(keys)} countries; not writing a partial fame score")
        top = sorted(pv.items(), key=lambda kv: -kv[1])
        print("  most viewed:", ", ".join(f"{k} {v:,}" for k, v in top[:8]), file=sys.stderr)
        print("  least viewed:", ", ".join(f"{k} {v:,}" for k, v in top[-5:]), file=sys.stderr)
        comp["pv"] = pct_rank({k: math.log(1 + v) for k, v in pv.items()})
        weights = {"pv": .60, "pop": .10, "gdp": .15, "area": .05, "label": .10}
        pv_note = f"English Wikipedia page views {args.year} (Wikimedia), {len(pv)} countries"
    raw = {}
    for k in keys:
        num = sum(w * comp[c][k] for c, w in weights.items() if k in comp[c])
        den = sum(w for c, w in weights.items() if k in comp[c])
        raw[k] = num / den if den else 0
    fame = pct_rank(raw)
    for k in out:
        out[k]["fame"] = round(fame.get(k, 0.0), 3)
        for tmp in ("_labelrank", "_area", "_qid"):
            out[k].pop(tmp, None)

    meta = {
        "built": datetime.date.today().isoformat(),
        "fame": {"method": "percentile rank of a weighted mix of percentile ranks", "weights": weights,
                 **({"pageviews": pv_note} if pv_note else {})},
        "units": {"pop": "millions", "pop2100": "millions", "gdp": "US$ billions, current"},
        "sources": {
            "pop": "UN World Population Prospects 2024, medium variant (wpp2024 R package), CC BY 3.0 IGO",
            "gdp": "World Bank NY.GDP.MKTP.CD (latest year >= 2019), CC BY 4.0; Taiwan: IMF WEO",
            "meta": "Natural Earth 1:50m admin-0 countries and populated places, public domain",
            **({"fame": "Wikidata (CC0) and Wikimedia page views (CC0)"} if pv_note else {}),
        },
        "licence": "Compiled from the sources above; see README 'Data sources'. Attribution required for UN and World Bank data (CC BY).",
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"meta": meta, "countries": out}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"wrote {OUT}: {len(out)} countries, {sum(1 for r in out.values() if 'pop' in r)} with population, "
          f"{sum(1 for r in out.values() if 'gdp' in r)} with GDP; fame weights {weights}", file=sys.stderr)


if __name__ == "__main__":
    main()
