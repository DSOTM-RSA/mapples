#!/usr/bin/env python3
"""
Build data/countries.json for Mapples from public sources.

    pip install rdata pandas          # once
    python3 tools/build_data.py                 # composite fame score
    python3 tools/build_data.py --pageviews     # + Wikipedia page views (needs wikimedia.org)

Sources (downloaded into tools/.cache/, re-used on later runs; delete the folder to refresh):
  - UN World Population Prospects 2024, medium variant, via the official `wpp2024` R package
    (github.com/PPgp/wpp2024, data/popproj1dt.rda): population in 2024 and 2100.
  - World Bank GDP, current US$ (NY.GDP.MKTP.CD), via github.com/datasets/gdp: latest year >= 2019.
  - Natural Earth 1:50m admin-0 (github.com/nvkelso/natural-earth-vector): ISO codes, LABELRANK.
  - mledoze/countries (github.com/mledoze/countries): region, subregion, capital, alternative names.
  - The map's own boundaries (countries-50m.json, world-atlas) define which countries exist and their names.

The output is keyed by the Natural Earth name used in countries-50m.json.
"""
import argparse, json, math, os, sys, urllib.request, urllib.parse, datetime, csv, io

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "tools", ".cache")
OUT = os.path.join(ROOT, "data", "countries.json")

SOURCES = {
    "wpp": "https://raw.githubusercontent.com/PPgp/wpp2024/main/data/popproj1dt.rda",
    "gdp": "https://raw.githubusercontent.com/datasets/gdp/main/data/gdp.csv",
    "ne": "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson",
    "mledoze": "https://raw.githubusercontent.com/mledoze/countries/master/countries.json",
}

# Map features without a usable ISO numeric id in world-atlas.
NAME_TO_N3 = {"Kosovo": "412"}
SKIP = {"Antarctica", "Somaliland", "N. Cyprus", "Siachen Glacier", "Ashmore and Cartier Is.",
        "Indian Ocean Ter.", "Br. Indian Ocean Ter.", "Fr. S. Antarctic Lands", "Heard I. and McDonald Is.",
        "S. Geo. and the Is."}
# World Bank / mledoze codes that differ from the usual ISO alpha-3.
A3_OVERRIDE = {"412": "XKX"}
# GDP not published by the World Bank: documented outside estimates (US$ bn, year, source).
GDP_FALLBACK = {"158": (756.6, 2023, "IMF WEO (Taiwan)")}
# Wikipedia article titles where the plain English name is ambiguous.
WIKI_TITLE = {"Georgia": "Georgia (country)", "Congo": "Republic of the Congo", "Dem. Rep. Congo": "Democratic Republic of the Congo",
              "Micronesia": "Federated States of Micronesia", "Palestine": "State of Palestine", "Macedonia": "North Macedonia",
              "Ireland": "Republic of Ireland", "eSwatini": "Eswatini", "Gambia": "The Gambia", "Bahamas": "The Bahamas",
              "Côte d'Ivoire": "Ivory Coast", "Timor-Leste": "East Timor", "Cabo Verde": "Cape Verde"}


def fetch(key):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, os.path.basename(urllib.parse.urlparse(SOURCES[key]).path))
    if not os.path.exists(path):
        print(f"  downloading {SOURCES[key]}", file=sys.stderr)
        req = urllib.request.Request(SOURCES[key], headers={"User-Agent": "mapples-build/1.0"})
        with urllib.request.urlopen(req, timeout=120) as r, open(path, "wb") as f:
            f.write(r.read())
    return path


def pct_rank(values):
    """Map {k: v} to {k: percentile 0..1} (ties share a rank)."""
    items = sorted((v, k) for k, v in values.items() if v is not None)
    n = len(items)
    out = {}
    for i, (v, k) in enumerate(items):
        out[k] = i / (n - 1) if n > 1 else 1.0
    return out


def pageviews(title):
    t = urllib.parse.quote(title.replace(" ", "_"), safe="")
    y = datetime.date.today().year - 1
    url = (f"https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/"
           f"{t}/monthly/{y}0101/{y}1231")
    req = urllib.request.Request(url, headers={"User-Agent": "mapples-build/1.0 (github.com/DSOTM-RSA/mapples)"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return sum(i["views"] for i in json.load(r)["items"])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pageviews", action="store_true", help="add English Wikipedia page views to the fame score")
    args = ap.parse_args()

    import rdata  # noqa: E402  (only needed when building)

    # --- which countries exist: the map ---
    topo = json.load(open(os.path.join(ROOT, "countries-50m.json"), encoding="utf-8"))
    feats = {}
    for g in topo["objects"]["countries"]["geometries"]:
        name = g["properties"]["name"]
        if name in SKIP:
            continue
        n3 = NAME_TO_N3.get(name, g.get("id"))
        if n3:
            feats[name] = str(n3).zfill(3)

    # --- UN WPP 2024 ---
    wpp = rdata.read_rda(fetch("wpp"))["popproj1dt"]
    wpp["pop"] = wpp["popM"] + wpp["popF"]  # thousands
    pop = {}
    for year in (2024, 2100):
        sub = wpp[wpp["year"] == year]
        for code, v in zip(sub["country_code"], sub["pop"]):
            pop.setdefault(str(int(code)).zfill(3), {})[year] = float(v) / 1000.0  # millions

    # --- Natural Earth + mledoze metadata ---
    ne = {}
    for f in json.load(open(fetch("ne"), encoding="utf-8"))["features"]:
        p = f["properties"]
        for k in (p.get("ISO_N3_EH"), p.get("ISO_N3")):
            if k and k != "-99":
                ne.setdefault(str(k).zfill(3), p)
        ne.setdefault("name:" + p["NAME"], p)
    ml = {c["ccn3"]: c for c in json.load(open(fetch("mledoze"), encoding="utf-8")) if c.get("ccn3")}
    ml.setdefault("412", next((c for c in json.load(open(fetch("mledoze"), encoding="utf-8")) if c["cca3"] == "UNK"), None))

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
        m = ml.get(n3) or {}
        a3 = A3_OVERRIDE.get(n3) or m.get("cca3") or p.get("ADM0_A3")
        rec = {"n3": n3, "a3": a3}
        if n3 in pop:
            rec["pop"] = round(pop[n3].get(2024), 4)
            rec["pop2100"] = round(pop[n3].get(2100), 4)
        if a3 in gdp:
            rec["gdp"], rec["gdpYear"] = round(gdp[a3][0], 3), gdp[a3][1]
        elif n3 in GDP_FALLBACK:
            v, y, src = GDP_FALLBACK[n3]
            rec.update(gdp=v, gdpYear=y, gdpSrc=src)
        rec["region"] = m.get("region") or p.get("CONTINENT")
        rec["subregion"] = m.get("subregion") or p.get("SUBREGION")
        if m.get("capital"):
            rec["capital"] = m["capital"][0]
        rec["sovereign"] = bool(m.get("unMember") or m.get("independent")) or n3 in ("158", "412", "275")
        alts = set()
        if m:
            alts.update([m["name"]["common"], m["name"]["official"]] + m.get("altSpellings", []))
        if p:
            alts.update(x for x in (p.get("NAME_EN"), p.get("NAME_LONG"), p.get("FORMAL_EN"), p.get("NAME_ALT"), p.get("ADMIN")) if x)
        alts = sorted(a for a in alts if a and len(a) > 2 and a != name)
        if alts:
            rec["alt"] = alts
        rec["_labelrank"] = p.get("LABELRANK")
        rec["_wiki"] = WIKI_TITLE.get(name) or p.get("NAME_EN") or name
        rec["_area"] = m.get("area")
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
    if args.pageviews:
        pv = {}
        for k in keys:
            try:
                pv[k] = math.log(1 + pageviews(out[k]["_wiki"]))
            except Exception as e:  # keep going; that country just lacks the component
                print(f"  pageviews failed for {k}: {e}", file=sys.stderr)
        comp["pv"] = pct_rank(pv)
        weights = {"pv": .50, "pop": .15, "gdp": .20, "area": .05, "label": .10}
    raw = {}
    for k in keys:
        num = sum(w * comp[c][k] for c, w in weights.items() if k in comp[c])
        den = sum(w for c, w in weights.items() if k in comp[c])
        raw[k] = num / den if den else 0
    fame = pct_rank(raw)
    for k in out:
        out[k]["fame"] = round(fame.get(k, 0.0), 3)
        out[k].pop("_labelrank", None)
        out[k].pop("_area", None)
        out[k].pop("_wiki", None)

    meta = {
        "built": datetime.date.today().isoformat(),
        "fame": "pageviews+composite" if args.pageviews else "composite (population, GDP, area, Natural Earth label rank)",
        "units": {"pop": "millions", "pop2100": "millions", "gdp": "US$ billions, current"},
        "sources": {
            "pop": "UN World Population Prospects 2024, medium variant (wpp2024 R package)",
            "gdp": "World Bank NY.GDP.MKTP.CD (latest year >= 2019)",
            "meta": "Natural Earth 1:50m; mledoze/countries",
        },
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"meta": meta, "countries": out}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"wrote {OUT}: {len(out)} countries, {sum(1 for r in out.values() if 'pop' in r)} with population, "
          f"{sum(1 for r in out.values() if 'gdp' in r)} with GDP", file=sys.stderr)


if __name__ == "__main__":
    main()
