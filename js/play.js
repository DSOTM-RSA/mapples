"use strict";
// Mapples: Play mode. A classic script that shares globals with app.js
// (FEAT, svg, stage, size, R, S, METRICS, PALETTE, tip, formatters, render/fit/setSelection).

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const ROUNDS = 10;
const DIFFS = {
  easy:   { label: "Easy",   n: 50,       note: "about 50 of the best-known countries" },
  medium: { label: "Medium", n: 120,      note: "about 120 countries" },
  hard:   { label: "Hard",   n: Infinity, note: "every country, microstates included" },
};
const DAILY_QUEUE = ["sil", "hl", "fit", "pin", "rank", "sil", "hl", "fit", "pin", "rank"];
const METRIC_Q = {
  area:    { name: "area",                          rank: "largest area" },
  pop:     { name: "population (2024)",             rank: "most people (2024)" },
  pop2100: { name: "population in 2100 (UN projection)", rank: "most people in 2100 (UN projection)" },
  gdp:     { name: "GDP",                           rank: "largest economy (GDP)" },
  gdppc:   { name: "GDP per person",                rank: "highest GDP per person" },
  dens:    { name: "population density",            rank: "most densely populated" },
};
const C1 = "#4f46e5", C2 = "#e11d48", GOOD = "#059669";

// ---------------------------------------------------------------------------
// State, storage, randomness
// ---------------------------------------------------------------------------
const P = { phase: "pick", gameId: null, diff: "medium", daily: false, date: null,
            round: 0, total: 0, log: [], streak: 0, q: null, prevB: null, used: new Set(),
            rng: Math.random, zoom: null, worldT: null };

const STORE_KEY = "mapples.v1";
function loadStore(){ try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { return {}; } }
function saveStore(d){ try { localStorage.setItem(STORE_KEY, JSON.stringify(d)); } catch (e) {} }

function mulberry32(a){ return function(){ a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hashStr(s){ let h = 2166136261; for (const c of s){ h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function localDate(){ const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; }
const rnd = () => P.rng();
const pickOne = arr => arr[Math.floor(rnd() * arr.length)];
function shuffle(a){ a = a.slice(); for (let i = a.length - 1; i > 0; i--){ const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));

// ---------------------------------------------------------------------------
// Country pools and difficulty
// ---------------------------------------------------------------------------
let POOL = null;
function eligible(f){ const i = f.info; return i && i.pop != null && (i.sovereign || f.area > 20000); }
function pool(filter){
  if (!POOL) POOL = [...FEAT.values()].filter(eligible).sort((a, b) => b.info.fame - a.info.fame);
  return POOL.slice(0, DIFFS[P.diff].n).filter(f => !filter || filter(f));
}
function fresh(list){ const l = list.filter(f => !P.used.has(f.name)); return l.length ? l : list; }
const famous = f => f.info.fame ?? 0;
/** Points multiplier from fame: ×1 for the best-known countries, up to ×5 for the most obscure. */
const mult = fame => Math.round((1 + 4 * (1 - clamp(fame, 0, 1))) * 10) / 10;
const avgFame = fs => d3.mean(fs, famous);
function fameTag(f){ const m = mult(famous(f)); return m < 1.3 ? "household name" : m < 2.2 ? "well known" : m < 3.2 ? "lesser known" : "obscure"; }
const val = (m, f) => METRICS[m].v(f);
// "the United States", "the Netherlands"… for names that read better with an article
const THE = new Set(["United States of America", "United Kingdom", "Netherlands", "Philippines", "Dem. Rep. Congo", "Congo", "Central African Rep.",
  "Dominican Rep.", "Bahamas", "Gambia", "United Arab Emirates", "Maldives", "Solomon Is.", "Marshall Is.", "Comoros",
  "Seychelles", "Falkland Is.", "Faeroe Is.", "Cayman Is.", "British Virgin Is.", "U.S. Virgin Is.", "Turks and Caicos Is.", "Cook Is.", "W. Sahara"]);
const nm = f => (THE.has(f.name) ? "the " : "") + f.label;
const Nm = f => { const s = nm(f); return s[0].toUpperCase() + s.slice(1); };
const fmtv = (m, v) => METRICS[m].fmt(v);

// ---------------------------------------------------------------------------
// Stage drawing
// ---------------------------------------------------------------------------
function clearStage(){
  svg.interrupt("morph");
  svg.selectAll("*").remove();
  svg.on(".zoom", null).on("click.play", null);
  stage.querySelectorAll(".playidle").forEach(n => n.remove());
  tip.style.display = "none";
  P.zoom = null;
}

/**
 * Lay out countries either at one shared (true) scale or each fitted to its own slot.
 * items: [{f, color, cls, dash, label, sub, geom?, center?}]
 * overlay: every item centred on the first item's frame (How many fit?)
 * independent: each item scaled to fill its own equal-sized slot (hides true size)
 * Returns {base, place}: place[i] = {k (px per km), tx, ty} for an azimuthal projection centred on the item.
 */
function layoutTrue(items, { overlay = false, independent = false, pad = .78 } = {}){
  // keep clear of the round counter (top-left), zoom buttons (top-right) and the note line (bottom)
  const [SW, SH] = size(), INS = { t: 48, b: 24, l: 12, r: SW < 700 ? 56 : 12 };
  const W = SW - INS.l - INS.r, H = SH - INS.t - INS.b, n = items.length;
  const vertical = !overlay && n > 1 && H > W * 1.05;
  // compact outline (main landmass + nearby parts): far-off islands would only shrink the shape; areas still count them
  items.forEach(it => { const c = silGeom(it.f); it.geom = it.geom || c.geom; it.center = it.center || c.center; });
  const base = items.map(it => {
    const pr = d3.geoAzimuthalEqualArea().rotate([-it.center[0], -it.center[1]]).scale(R).translate([0, 0]);
    const b = d3.geoPath(pr).bounds(it.geom);
    return { it, b, w: b[1][0] - b[0][0], h: b[1][1] - b[0][1] };
  });
  const labelSpace = it => it.label ? (it.sub ? 40 : 22) : 0;
  const place = [];
  if (overlay){
    const b0 = base[0].b, k = Math.min(W * pad / base[0].w, (H - 30) * pad / base[0].h);
    const tx = W / 2 - (b0[0][0] + b0[1][0]) / 2 * k, ty = H / 2 - (b0[0][1] + b0[1][1]) / 2 * k;
    base.forEach(() => place.push({ k, tx, ty }));
  } else if (independent){
    base.forEach((d, i) => {
      const sw = vertical ? W : W / n, sh = (vertical ? H / n : H) - labelSpace(d.it);
      const k = Math.min(sw * pad / d.w, sh * pad / d.h);
      const cx = vertical ? W / 2 : sw * (i + .5), cy = vertical ? (H / n) * (i + .5) - labelSpace(d.it) / 2 : H / 2 - labelSpace(d.it) / 2;
      place.push({ k, tx: cx - (d.b[0][0] + d.b[1][0]) / 2 * k, ty: cy - (d.b[0][1] + d.b[1][1]) / 2 * k });
    });
  } else {
    const gap = .18 * d3.max(base, d => vertical ? d.h : d.w);
    const along = d3.sum(base, d => vertical ? d.h : d.w) + gap * (n - 1);
    const across = d3.max(base, d => vertical ? d.w : d.h);
    const ls = d3.max(base, d => labelSpace(d.it));
    const k = vertical ? Math.min((H - ls * n) * pad / along, W * pad / across) : Math.min(W * pad / along, (H - ls) * pad / across);
    let pos = vertical ? (H - along * k - ls * (n - 1)) / 2 : (W - along * k) / 2;
    base.forEach(d => {
      if (vertical){
        place.push({ k, tx: W / 2 - (d.b[0][0] + d.b[1][0]) / 2 * k, ty: pos - d.b[0][1] * k });
        pos += d.h * k + gap * k + ls;
      } else {
        place.push({ k, tx: pos - d.b[0][0] * k, ty: (H - ls) / 2 - (d.b[0][1] + d.b[1][1]) / 2 * k });
        pos += d.w * k + gap * k;
      }
    });
  }
  place.forEach(p => { p.tx += INS.l; p.ty += INS.t; });
  return { base, place, overlay };
}
const projAt = (it, p) => d3.geoAzimuthalEqualArea().rotate([-it.center[0], -it.center[1]]).scale(p.k * R).translate([p.tx, p.ty]).precision(.3);
function styleShape(path, it){
  path.attr("stroke-linejoin", "round");
  if (it.cls) path.attr("class", it.cls);
  else path.attr("fill", it.color).attr("fill-opacity", it.dash ? .12 : .45).attr("stroke", it.color)
           .attr("stroke-width", it.dash ? 2.2 : 1.8).attr("stroke-dasharray", it.dash ? "6 3" : null);
}
function drawLabels(layer, L){
  L.base.forEach((d, i) => {
    const { it } = d, { k, tx, ty } = L.place[i];
    if (!it.label) return;
    const x = tx + (d.b[0][0] + d.b[1][0]) / 2 * k;
    // overlay: the outer shape is labelled above (kept clear of the round counter), the inner one below
    const y = L.overlay && !i ? Math.max(62, ty + d.b[0][1] * k - 10) : ty + d.b[1][1] * k + 18;
    layer.append("text").attr("class", "plabel").attr("x", x).attr("y", y).text(it.label);
    if (it.sub) layer.append("text").attr("class", "plabel sub").attr("x", x).attr("y", y + 16).text(it.sub);
  });
}
function noteOnStage(text){
  const [W, H] = size();
  svg.append("text").attr("class", "plabel sub").attr("x", W / 2).attr("y", H - 14).text(text);
}

/** Draw countries with layoutTrue's options. */
function drawTrue(items, opts = {}){
  clearStage();
  const L = layoutTrue(items, opts);
  const g = svg.append("g");
  L.base.forEach((d, i) => styleShape(g.append("path").attr("d", d3.geoPath(projAt(d.it, L.place[i]))(d.it.geom)), d.it));
  drawLabels(svg.append("g"), L);
  return L.place;
}

/** Morph from one layout to another (e.g. equal-size shapes into their true-scale positions), then label. */
function animateTrue(items, fromOpts, toOpts, ms = 1300){
  clearStage();
  const A = layoutTrue(items, fromOpts), B = layoutTrue(items, toOpts);
  const g = svg.append("g"), labels = svg.append("g");
  const paths = A.base.map((d, i) => { const p = g.append("path").attr("d", d3.geoPath(projAt(d.it, A.place[i]))(d.it.geom)); styleShape(p, d.it); return p; });
  svg.transition("morph").delay(250).duration(ms).ease(d3.easeCubicInOut)
    .tween("morph", () => t => {
      A.base.forEach((d, i) => {
        const a = A.place[i], b = B.place[i];
        const p = { k: a.k * Math.pow(b.k / a.k, t), tx: a.tx + (b.tx - a.tx) * t, ty: a.ty + (b.ty - a.ty) * t };
        paths[i].attr("d", d3.geoPath(projAt(d.it, p))(d.it.geom));
      });
    })
    .on("end", () => drawLabels(labels, B));
}

/** Equal Earth world map with optional highlights, pin, answer line; tap handler; zoom kept across redraws of one round. */
function drawWorld({ highlights = [], borders = true, onTap = null, pin = null, line = null } = {}){
  clearStage();
  const [W, H] = size(), sphere = { type: "Sphere" };
  const pr = d3.geoEqualEarth().fitExtent([[8, 8], [W - 8, H - 8]], sphere), path = d3.geoPath(pr);
  const root = svg.append("g"), top = svg.append("g");
  root.append("path").attr("d", path(sphere)).attr("fill", "var(--panel)").attr("stroke", "var(--line)");
  root.append("path").attr("d", path(d3.geoGraticule10())).attr("fill", "none").attr("stroke", "var(--grid)").attr("stroke-width", .6);
  const hl = new Map(highlights.map(h => [h.f.name, h]));
  root.selectAll("path.land").data([...FEAT.values()]).join("path")
    .attr("class", borders ? "land b" : "land").attr("d", f => path(f.fullGeom))
    .style("fill", f => hl.get(f.name)?.color || null);
  const geoLine = line ? root.append("path").datum({ type: "LineString", coordinates: line })
    .attr("d", path).attr("fill", "none").attr("stroke", "var(--ink)").attr("stroke-dasharray", "4 3") : null;
  const place = t => {
    top.selectAll("*").remove();
    for (const h of hl.values()){
      const c = pr(h.f.center); if (!c) continue;
      const [x, y] = t.apply(c);
      if (h.f.area < 40000) top.append("circle").attr("cx", x).attr("cy", y).attr("r", 9).attr("fill", "none").attr("stroke", h.color).attr("stroke-width", 2.5);
      if (h.label){
        top.append("text").attr("class", "plabel").attr("x", x).attr("y", y - 12).text(h.label);
        if (h.sub) top.append("text").attr("class", "plabel sub").attr("x", x).attr("y", y + 22).text(h.sub);
      }
    }
    if (pin){
      const [x, y] = t.apply(pr(pin));
      top.append("path").attr("class", "pin").attr("transform", `translate(${x},${y})`)
        .attr("d", "M0 0 C-2 -6 -9 -10 -9 -17 A9 9 0 1 1 9 -17 C9 -10 2 -6 0 0Z")
        .attr("fill", C2).attr("stroke", "var(--panel)").attr("stroke-width", 1.5);
      top.append("circle").attr("cx", x).attr("cy", y - 17).attr("r", 3.2).attr("fill", "var(--panel)").attr("class", "pin");
    }
    if (geoLine) geoLine.attr("stroke-width", 2 / t.k);
    root.selectAll(".land.b").attr("stroke-width", .5 / t.k);
  };
  const zoom = d3.zoom().scaleExtent([1, 24])
    .on("zoom", ev => { root.attr("transform", ev.transform); place(ev.transform); P.worldT = ev.transform; });
  svg.call(zoom).on("dblclick.zoom", null);
  svg.call(zoom.transform, P.worldT || d3.zoomIdentity);
  P.zoom = zoom;
  if (onTap){
    svg.on("click.play", ev => {
      const t = d3.zoomTransform(svg.node()), pt = t.invert(d3.pointer(ev, svg.node()));
      const ll = pr.invert(pt);
      if (!ll || !isFinite(ll[0]) || Math.abs(ll[1]) > 90) return;
      const back = pr(ll); if (!back || Math.hypot(back[0] - pt[0], back[1] - pt[1]) > 1) return; // outside the globe
      onTap(ll);
    });
  }
}

/** A small locator map in the corner of the stage (Silhouette hint). */
function drawInset(f){
  const [W, H] = size(), w = Math.min(220, W * .42), h = w * .5, x0 = W - w - 10, y0 = H - h - 10;
  const pr = d3.geoEqualEarth().fitExtent([[x0 + 4, y0 + 4], [x0 + w - 4, y0 + h - 4]], { type: "Sphere" }), path = d3.geoPath(pr);
  const g = svg.append("g");
  g.append("rect").attr("x", x0).attr("y", y0).attr("width", w).attr("height", h).attr("rx", 10).attr("fill", "var(--panel)").attr("stroke", "var(--line)");
  g.append("path").attr("d", path({ type: "Sphere" })).attr("fill", "var(--bg)");
  g.selectAll(null).data([...FEAT.values()]).join("path").attr("d", d => path(d.fullGeom)).attr("fill", d => d === f ? C2 : "var(--land)");
  const c = pr(f.center); if (c) g.append("circle").attr("cx", c[0]).attr("cy", c[1]).attr("r", 6).attr("fill", "none").attr("stroke", C2).attr("stroke-width", 2);
}

function drawIdle(title = "Pick a game", text = "Five ways to test your geography, scored by how obscure the country is."){
  drawWorld({ borders: true });
  svg.selectAll("path.land").style("fill-opacity", .55);
  const d = document.createElement("div");
  d.className = "playidle";
  d.innerHTML = `<b>${esc(title)}</b><span>${esc(text)}</span>`;
  stage.appendChild(d);
}

/** Outline used by Silhouette: the main landmass plus nearby or sizeable parts (drops e.g. the Azores from Portugal). */
const SILG = new Map();
function silGeom(f){
  if (SILG.has(f.name)) return SILG.get(f.name);
  const parts = f.nearGeom.coordinates.map(c => { const g = { type: "Polygon", coordinates: c }; return { c, a: d3.geoArea(g), m: d3.geoCentroid(g) }; })
    .sort((a, b) => b.a - a.a);
  const main = parts[0];
  const keep = parts.filter(p => p === main || p.a >= .1 * main.a || d3.geoDistance(p.m, main.m) * R <= 900);
  const geom = { type: "MultiPolygon", coordinates: keep.map(p => p.c) };
  const out = { geom, center: d3.geoCentroid(geom) };
  SILG.set(f.name, out);
  return out;
}

// distance in km from a point to a country (0 inside), plus the nearest boundary point
function distanceTo(f, ll){
  if (d3.geoContains(f.fullGeom, ll)) return { km: 0, near: ll };
  let best = Infinity, near = null;
  for (const poly of f.fullGeom.coordinates) for (const ring of poly) for (const v of ring){
    const d = d3.geoDistance(ll, v); if (d < best){ best = d; near = v; }
  }
  return { km: best * R, near };
}

// ---------------------------------------------------------------------------
// Answer search (Silhouette)
// ---------------------------------------------------------------------------
let SEARCH = null;
const norm = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
function searchIndex(){
  if (SEARCH) return SEARCH;
  // common short names the source lists leave out (two-letter codes are dropped there to avoid noise)
  const EXTRA = { "United Kingdom": ["UK", "Britain", "Great Britain"], "United States of America": ["US", "America"],
                  "Dem. Rep. Congo": ["Congo Kinshasa"], "Congo": ["Congo Brazzaville"], "Netherlands": ["Holland"] };
  SEARCH = [...FEAT.values()].map(f => ({ f, label: f.label,
    terms: [...new Set([f.label, f.name, ...(f.info.alt || []), ...(EXTRA[f.name] || [])].map(norm))].filter(Boolean) }));
  return SEARCH;
}
function searchCountries(q){
  const t = norm(q); if (t.length < 2) return [];
  const hits = [];
  for (const e of searchIndex()){
    let s = -1;
    for (const term of e.terms){
      if (term === t) { s = 3; break; }
      if (term.startsWith(t)) s = Math.max(s, term === norm(e.label) ? 2 : 1);
      else if (term.includes(" " + t)) s = Math.max(s, 0);
    }
    if (s >= 0) hits.push({ e, s });
  }
  return hits.sort((a, b) => b.s - a.s || a.e.label.localeCompare(b.e.label)).slice(0, 8).map(h => h.e);
}

// ---------------------------------------------------------------------------
// Games
// ---------------------------------------------------------------------------
function factsHtml(f){
  const i = f.info, d = f.d;
  return `<div class="facts">
    <span>Capital <b>${esc(i.capital || "n/a")}</b></span><span>Region <b>${esc(i.subregion || i.region || "n/a")}</b></span>
    <span>Area <b>${fArea(f.area)}</b></span><span>Population <b>${d ? fPop(d[0]) : "n/a"}</b></span>
    <span>GDP <b>${d ? fGdp(d[2]) : "n/a"}</b></span><span>Fame <b>${fameTag(f)} · ×${mult(famous(f))}</b></span></div>`;
}
function fb(res, inner){
  return `<div class="fb ${res.grade === "g" ? "good" : res.grade === "o" ? "ok" : "bad"}"><span class="pts">+${res.pts.toLocaleString()}</span>${inner}</div>`;
}

const GAMES = {
  // ------------------------------------------------------------------ Silhouette
  sil: {
    title: "Silhouette", icon: "🧩", blurb: "Name the country from its outline. Type your answer: 3 tries.",
    make(){
      const list = pool(f => f.area >= (P.diff === "easy" ? 15000 : 800));
      const f = pickOne(fresh(list)); P.used.add(f.name);
      return { f, tries: [], hints: 0 };
    },
    stage(q){
      const reveal = P.phase === "reveal";
      const sg = silGeom(q.f);
      drawTrue([{ f: q.f, geom: sg.geom, center: sg.center, cls: reveal ? null : "sil", color: reveal ? (q.res.grade === "b" ? C2 : GOOD) : null,
                  label: reveal ? q.f.label : null }], { pad: .74 });
      if (q.hints >= 3 || reveal) drawInset(q.f);
    },
    panel(q){
      const f = q.f, i = f.info;
      const hintText = [`Region: <b>${esc(i.subregion || i.region)}</b>`,
                        `Area <b>${fArea(f.area)}</b> · population <b>${fPop(i.pop)}</b>`,
                        `Location shown on the map`];
      const hintsHtml = q.hints ? `<ul class="hintlist">${hintText.slice(0, q.hints).map(h => `<li>${h}</li>`).join("")}</ul>` : "";
      const triesHtml = q.tries.length ? `<div class="tries">Not ${q.tries.map(n => `<s>${esc(FEAT.get(n).label)}</s>`).join(", ")} · ${3 - q.tries.length} ${3 - q.tries.length === 1 ? "try" : "tries"} left</div>` : "";
      if (P.phase === "ask") return `
        <p class="prompt">Which country is this?<small>Type the name and pick it from the list. 3 tries; each hint costs 25%.</small></p>
        <div class="search"><input id="gq" type="search" placeholder="Type a country…" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go"><div id="gres"></div></div>
        ${triesHtml}${hintsHtml}
        <div class="hints">${q.hints < 3 ? `<button data-act="hint">Hint ${q.hints + 1}: ${["region", "size & people", "location"][q.hints]} (−25%)</button>` : ""}</div>
        <div class="actions"><button class="btn" data-act="giveup">Give up</button></div>`;
      const r = q.res;
      return `<p class="prompt">Which country is this?</p>${triesHtml}
        ${fb(r, r.grade === "b" ? `It was <b class="ans">${esc(f.label)}</b>.` : `<b class="ans">${esc(f.label)}</b>, ${q.tries.length ? `on try ${q.tries.length + 1}` : "first try"}${q.hints ? ` with ${q.hints} hint${q.hints > 1 ? "s" : ""}` : ""}.`)}
        ${factsHtml(f)}${nextButtons([f.name])}`;
    },
    guess(q, name){
      if (P.phase !== "ask" || q.tries.includes(name)) return;
      if (name === q.f.name){
        const pts = Math.round(100 * mult(famous(q.f)) * [1, .6, .35][q.tries.length] * (1 - .25 * q.hints));
        finishRound({ pts, grade: q.tries.length === 0 && q.hints === 0 ? "g" : "o", label: q.f.label });
      } else {
        q.tries.push(name);
        if (q.tries.length >= 3) finishRound({ pts: 0, grade: "b", label: q.f.label });
        else { renderPanel(); focusInput(); }
      }
    },
  },

  // ------------------------------------------------------------------ Higher or lower
  hl: {
    title: "Higher or lower", icon: "↕️", blurb: "Is the next country higher or lower on area, people or GDP? Keep the streak going.",
    endless: true,
    make(){
      const rmax = { easy: 40, medium: 12, hard: 5 }[P.diff];
      for (let attempt = 0; attempt < 60; attempt++){
        const m = pickOne(Object.keys(METRICS));
        const cands = pool(f => val(m, f) != null);
        const a = (P.prevB && val(m, P.prevB) != null && !P.daily) ? P.prevB : pickOne(fresh(cands));
        const va = val(m, a);
        const bs = cands.filter(f => f !== a && !P.used.has(f.name) && (r => r >= 1.08 && r <= rmax)(Math.max(va, val(m, f)) / Math.min(va, val(m, f))));
        if (!bs.length) continue;
        const b = pickOne(bs);
        P.used.add(a.name); P.used.add(b.name);
        return { a, b, m };
      }
      return null;
    },
    stage(q){
      const reveal = P.phase === "reveal";
      const va = fmtv(q.m, val(q.m, q.a)), vb = reveal ? fmtv(q.m, val(q.m, q.b)) : "?";
      const items = [{ f: q.a, color: C1, label: q.a.label, sub: va }, { f: q.b, color: C2, label: q.b.label, sub: vb }];
      if (q.m !== "area") return drawTrue(items);
      if (!reveal){ drawTrue(items, { independent: true }); return noteOnStage("Not to scale"); }
      if (q.animate){ q.animate = false; return animateTrue(items, { independent: true }, {}); }
      drawTrue(items);
    },
    panel(q){
      const mq = METRIC_Q[q.m], reveal = P.phase === "reveal";
      const card = `<div class="hlcard"><div><b>${esc(q.a.label)}</b><span>${fmtv(q.m, val(q.m, q.a))}</span></div><span class="vs">VS</span>
        <div><b>${esc(q.b.label)}</b><span class="${reveal ? "" : "q"}">${reveal ? fmtv(q.m, val(q.m, q.b)) : "?"}</span></div></div>`;
      const prompt = `<p class="prompt">Is the ${mq.name} of ${esc(nm(q.b))} higher or lower than ${esc(nm(q.a))}?${q.m === "area" && !reveal ? "<small>Shapes are not to scale until you answer.</small>" : ""}</p>`;
      if (!reveal) return prompt + card + `<div class="hlbtns"><button class="btn pri" data-act="hi">▲ Higher</button><button class="btn pri" data-act="lo">▼ Lower</button></div>`;
      const r = q.res, ratio = Math.max(val(q.m, q.a), val(q.m, q.b)) / Math.min(val(q.m, q.a), val(q.m, q.b));
      const msg = r.grade === "g" ? `<b class="ans">Correct.</b> ${esc(Nm(q.b))} is ${q.up ? "higher" : "lower"}, by ×${ratio.toFixed(ratio < 10 ? 2 : 0)}.`
                                  : `<b class="ans">Not quite.</b> ${esc(Nm(q.b))} is ${q.up ? "higher" : "lower"}, by ×${ratio.toFixed(ratio < 10 ? 2 : 0)}.`;
      const solo = !P.daily;
      return prompt + card + fb(r, msg + (solo && r.grade === "g" ? ` Streak: <b>${P.streak}</b>.` : ""))
        + nextButtons([q.a.name, q.b.name], solo && r.grade === "b");
    },
    answer(q, up){
      if (P.phase !== "ask") return;
      const va = val(q.m, q.a), vb = val(q.m, q.b);
      q.up = vb > va;
      q.animate = q.m === "area";
      if (up === q.up){
        const h = clamp(1 - Math.log10(Math.max(va, vb) / Math.min(va, vb)) / 1.5, 0, 1);
        const streakMult = P.daily ? 1 : Math.min(2, 1 + .1 * P.streak);
        P.streak++;
        P.prevB = q.b;
        finishRound({ pts: Math.round(25 * (1 + 3 * h) * mult(avgFame([q.a, q.b])) * streakMult), grade: "g", label: `${q.a.label} vs ${q.b.label}` });
      } else {
        P.prevB = null;
        finishRound({ pts: 0, grade: "b", label: `${q.a.label} vs ${q.b.label}` }, !P.daily);
      }
    },
  },

  // ------------------------------------------------------------------ How many fit?
  fit: {
    title: "How many fit?", icon: "📐", blurb: "How many of one country fit inside another? Estimate on a slider; closer scores more.",
    make(){
      const maxR = { easy: 40, medium: 200, hard: 800 }[P.diff];
      for (let attempt = 0; attempt < 60; attempt++){
        const big = pickOne(fresh(pool(f => f.area > 150000)));
        const smalls = pool(f => f !== big && f.area > 3000 && big.area / f.area >= 2.5 && big.area / f.area <= maxR);
        if (!smalls.length) continue;
        const small = pickOne(fresh(smalls));
        P.used.add(big.name); P.used.add(small.name);
        return { big, small, ans: big.area / small.area, s: 1 };
      }
      return null;
    },
    stage(q){
      const items = [{ f: q.big, color: "#ea580c", dash: true, label: q.big.label },
                     { f: q.small, color: C1, label: q.small.label }];
      const equal = { independent: true, pad: .7 }, truth = { overlay: true, pad: .8 };
      if (P.phase === "ask"){ drawTrue(items, equal); return noteOnStage("Not to scale"); }
      if (q.animate){ q.animate = false; return animateTrue(items, equal, truth); }
      drawTrue(items, truth);
    },
    guessOf: s => Math.pow(10, s),
    fmtGuess(g){ return g < 10 ? g.toFixed(1) : String(Math.round(g)); },
    panel(q){
      const g = this.guessOf(q.s);
      const prompt = `<p class="prompt">How many times does ${esc(nm(q.small))} fit inside ${esc(nm(q.big))}?<small>${P.phase === "ask" ? "The shapes are not to scale: use what you know. " : "Now at true scale. "}The slider is logarithmic.</small></p>`;
      const slider = `<div class="slider"><div class="val"><span id="fitv">${this.fmtGuess(g)}</span> <small>×</small></div>
        <input id="fitr" type="range" min="0" max="3" step="0.005" value="${q.s}" ${P.phase === "ask" ? "" : "disabled"} aria-label="Your estimate">
        <div class="ticks"><span>1</span><span>10</span><span>100</span><span>1,000</span></div></div>`;
      if (P.phase === "ask") return prompt + slider + `<div class="actions"><button class="btn pri big" data-act="lock">Lock in</button></div>`;
      const r = q.res, off = Math.max(g, q.ans) / Math.min(g, q.ans);
      return prompt + slider + fb(r, `<b class="ans">${esc(q.big.label)} ≈ ${this.fmtGuess(q.ans)} × ${esc(q.small.label)}</b><br>
        ${fArea(q.big.area)} vs ${fArea(q.small.area)}. You were off by ×${off.toFixed(2)}.`) + nextButtons([q.big.name, q.small.name]);
    },
    lock(q){
      if (P.phase !== "ask") return;
      const g = this.guessOf(q.s), acc = Math.max(0, 1 - Math.abs(Math.log(g / q.ans)) / Math.log(5));
      q.animate = true;
      const m = 1 + .8 * Math.log10(q.ans);
      finishRound({ pts: Math.round(100 * acc * m), grade: acc >= .8 ? "g" : acc > 0 ? "o" : "b", label: `${q.small.label} in ${q.big.label}` });
    },
  },

  // ------------------------------------------------------------------ Pin it
  pin: {
    title: "Pin it", icon: "📍", blurb: "Drop a pin where the country is. Inside it is full marks; points fall off with distance.",
    make(){
      const f = pickOne(fresh(pool(f => P.diff !== "easy" || f.area > 60000)));
      P.used.add(f.name); P.worldT = null;
      return { f, pin: null };
    },
    stage(q){
      if (P.phase === "ask") drawWorld({ borders: P.diff === "easy", pin: q.pin, onTap: ll => { q.pin = ll; this.stage(q); renderPanel(); } });
      else drawWorld({ borders: true, pin: q.pin, line: q.dist.km > 0 ? [q.pin, q.dist.near] : null,
                       highlights: [{ f: q.f, color: q.res.grade === "b" ? C2 : GOOD, label: q.f.label }] });
    },
    panel(q){
      const prompt = `<p class="prompt">Where is ${esc(nm(q.f))}?<small>Tap the map to drop a pin (tap again to move it), then lock it in. Pinch or scroll to zoom.${P.diff === "easy" ? "" : " Borders are hidden on Medium and Hard."}</small></p>`;
      if (P.phase === "ask") return prompt + `<div class="actions"><button class="btn pri big" data-act="lock" ${q.pin ? "" : "disabled"}>${q.pin ? "Lock in" : "Tap the map first"}</button></div>`;
      const r = q.res, km = q.dist.km;
      return prompt + fb(r, km === 0 ? `<b class="ans">Spot on</b>, your pin is inside ${esc(nm(q.f))}.` : `<b class="ans">${Math.round(km).toLocaleString()} km</b> from the nearest border of ${esc(nm(q.f))}.`)
        + factsHtml(q.f) + nextButtons([q.f.name]);
    },
    lock(q){
      if (P.phase !== "ask" || !q.pin) return;
      q.dist = distanceTo(q.f, q.pin);
      const km = q.dist.km;
      finishRound({ pts: Math.round(100 * Math.exp(-km / 1000) * mult(famous(q.f))), grade: km < 150 ? "g" : km < 1000 ? "o" : "b", label: q.f.label });
    },
  },

  // ------------------------------------------------------------------ Rank it
  rank: {
    title: "Rank it", icon: "🏆", blurb: "Put five countries in order by a metric. Points for every pair you get right.",
    make(){
      const step = { easy: 1.6, medium: 1.25, hard: 1.08 }[P.diff];
      for (let attempt = 0; attempt < 400; attempt++){
        const m = pickOne(Object.keys(METRICS));
        const cands = fresh(pool(f => val(m, f) != null));
        if (cands.length < 5) continue;
        const items = shuffle(cands).slice(0, 5);
        const sorted = items.slice().sort((a, b) => val(m, b) - val(m, a));
        if (sorted.slice(1).some((f, i) => val(m, sorted[i]) / val(m, f) < step)) continue;
        items.forEach(f => P.used.add(f.name));
        const colors = ["#ea580c", "#059669", "#4f46e5", "#e11d48", "#0891b2"];
        return { m, order: items.map(f => f.name), color: Object.fromEntries(items.map((f, i) => [f.name, colors[i]])),
                 correct: sorted.map(f => f.name) };
      }
      return null;
    },
    stage(q){
      const reveal = P.phase === "reveal";
      drawWorld({ borders: true, highlights: q.order.map(n => ({ f: FEAT.get(n), color: q.color[n], label: FEAT.get(n).label,
                                                               sub: reveal ? fmtv(q.m, val(q.m, FEAT.get(n))) : null })) });
    },
    panel(q){
      const reveal = P.phase === "reveal";
      const prompt = `<p class="prompt">Rank from ${METRIC_Q[q.m].rank} to least<small>${esc(METRIC_Q[q.m].name[0].toUpperCase() + METRIC_Q[q.m].name.slice(1))}: use the arrows to reorder.</small></p>`;
      const list = `<div class="ends"><span>Highest</span></div><ol class="ranklist">${q.order.map((n, i) => {
        const f = FEAT.get(n), ok = reveal && q.correct[i] === n;
        return `<li class="${reveal ? (ok ? "ok" : "no") : ""}"><span class="n">${i + 1}</span><span class="dot" style="background:${q.color[n]}"></span>
          <span>${esc(f.label)}${reveal ? ` <span class="v">${fmtv(q.m, val(q.m, f))}</span>` : ""}</span>
          ${reveal ? "<span></span><span></span>" : `<button data-act="up" data-i="${i}" ${i ? "" : "disabled"} aria-label="Move up">▲</button>
          <button data-act="down" data-i="${i}" ${i < 4 ? "" : "disabled"} aria-label="Move down">▼</button>`}</li>`;
      }).join("")}</ol><div class="ends"><span>Lowest</span></div>`;
      if (!reveal) return prompt + list + `<div class="actions"><button class="btn pri big" data-act="lock">Lock in</button></div>`;
      const r = q.res;
      return prompt + list + fb(r, `<b class="ans">${q.pairs} of 10 pairs</b> in the right order.${q.pairs === 10 ? " Perfect, ×1.5 bonus." : ""}`
        + `<br>Correct order: ${q.correct.map(n => esc(FEAT.get(n).label)).join(" › ")}`) + nextButtons(q.order);
    },
    move(q, i, d){
      const j = i + d; if (P.phase !== "ask" || j < 0 || j > 4) return;
      [q.order[i], q.order[j]] = [q.order[j], q.order[i]]; renderPanel();
    },
    lock(q){
      if (P.phase !== "ask") return;
      let pairs = 0;
      for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++)
        if (val(q.m, FEAT.get(q.order[i])) >= val(q.m, FEAT.get(q.order[j]))) pairs++;
      q.pairs = pairs;
      const frac = pairs / 10;
      finishRound({ pts: Math.round(100 * frac * mult(avgFame(q.order.map(n => FEAT.get(n)))) * (pairs === 10 ? 1.5 : 1)),
                    grade: pairs === 10 ? "g" : frac >= .6 ? "o" : "b", label: METRIC_Q[q.m].name });
    },
  },
};

// ---------------------------------------------------------------------------
// Flow
// ---------------------------------------------------------------------------
const curGame = () => GAMES[P.daily ? DAILY_QUEUE[Math.max(0, P.round - 1)] : P.gameId];
const totalRounds = () => P.daily ? DAILY_QUEUE.length : (GAMES[P.gameId].endless ? Infinity : ROUNDS);
const bestKey = () => P.daily ? null : `${P.gameId}.${P.diff}`;

function startGame(id){
  Object.assign(P, { phase: "ask", gameId: id, daily: id === "daily", round: 0, total: 0, log: [], streak: 0,
                     prevB: null, used: new Set(), worldT: null, q: null });
  if (P.daily){
    P.date = localDate();
    const done = loadStore().daily?.[P.date];
    P.diff = "medium";
    P.rng = mulberry32(hashStr("mapples-daily-" + P.date));
    if (done){ Object.assign(P, { phase: "end", total: done.total, log: done.log, round: DAILY_QUEUE.length }); renderPlay(); return; }
  } else {
    P.diff = loadStore().diff || "medium";
    P.rng = Math.random;
  }
  nextRound();
}
function nextRound(){
  if (P.round >= totalRounds()) return endGame();
  P.round++;
  let q = null;
  for (let i = 0; i < 5 && !q; i++) q = curGame().make();
  if (!q) return endGame();
  P.q = q; P.phase = "ask";
  renderPlay();
}
function finishRound(res, gameOver = false){
  P.q.res = res;
  P.total += res.pts;
  P.log.push({ g: P.daily ? DAILY_QUEUE[P.round - 1] : P.gameId, label: res.label, pts: res.pts, grade: res.grade });
  P.phase = "reveal";
  P.gameOver = gameOver;
  renderPlay();
}
function endGame(){
  P.phase = "end";
  const store = loadStore();
  if (P.daily){
    store.daily = store.daily || {};
    if (!store.daily[P.date]) store.daily[P.date] = { total: P.total, log: P.log };
  } else {
    store.best = store.best || {};
    const k = bestKey(), prev = store.best[k] || 0;
    P.newBest = P.total > prev && P.total > 0;
    if (P.newBest) store.best[k] = P.total;
  }
  saveStore(store);
  renderPlay();
}
function nextButtons(names, last = false){
  const isLast = last || (P.round >= totalRounds());
  return `<div class="actions"><button class="btn pri" data-act="${isLast ? "end" : "next"}">${isLast ? "See results" : "Next round"}</button>
    <button class="btn" data-act="explore" data-names="${esc(JSON.stringify(names))}">Compare at true size</button></div>`;
}

const EMOJI = { g: "🟩", o: "🟨", b: "⬛" };
function emojiRow(log){ return log.map(l => EMOJI[l.grade]).join(""); }
function shareText(){
  const url = location.origin + location.pathname + "#daily";
  return `Mapples daily ${P.date}\n${emojiRow(P.log)}\n${P.total.toLocaleString()} points\n${url}`;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
function renderPlay(){
  document.body.classList.toggle("picking", P.phase === "pick");
  const g = P.phase === "pick" ? null : (P.daily ? { title: "Daily challenge" } : GAMES[P.gameId]);
  document.getElementById("ptitle").textContent = g ? g.title : "Play";
  document.getElementById("pback").hidden = !g;
  renderPanel();
  renderScore();
  renderHud();
  renderStage();
}
function renderStage(){
  if (P.phase === "end") return drawIdle(`${P.total.toLocaleString()} points`, P.daily ? "That's today's challenge done." : "Play again, or try another game.");
  if (P.phase === "pick" || !P.q) return drawIdle();
  curGame().stage(P.q);
}
function renderHud(){
  const h = document.getElementById("playhud");
  if (P.phase === "pick"){ h.innerHTML = "Play"; return; }
  if (P.phase === "end"){ h.innerHTML = `${P.daily ? "Daily challenge" : GAMES[P.gameId].title} <span>· results</span>`; return; }
  const g = curGame(), tr = totalRounds();
  const roundTxt = tr === Infinity ? `streak ${P.streak}` : `round ${Math.min(P.round, tr)}/${tr}`;
  h.innerHTML = `${P.daily ? "Daily · " + g.title : g.title} <span>· ${roundTxt} · ${P.total.toLocaleString()} pts</span>`;
}
function renderPanel(){
  const body = document.getElementById("pbody");
  if (P.phase === "pick"){
    const store = loadStore(), today = store.daily?.[localDate()], best = store.best || {};
    const diff = store.diff || "medium";
    body.innerHTML = `<div class="glist">
      <button class="gbtn daily" data-act="start" data-g="daily"><span class="ico">📅</span><span><b>Daily challenge</b><span class="d">10 mixed rounds, the same for everyone today.</span></span><small>${today ? today.total.toLocaleString() + " pts" : "New"}</small></button>
      ${Object.entries(GAMES).map(([id, g]) => `<button class="gbtn" data-act="start" data-g="${id}"><span class="ico">${g.icon}</span><span><b>${g.title}</b><span class="d">${g.blurb}</span></span><small>${best[id + "." + diff] ? "Best " + best[id + "." + diff].toLocaleString() : ""}</small></button>`).join("")}
      </div>
      <div class="seg" role="tablist" aria-label="Difficulty">${Object.entries(DIFFS).map(([k, d]) => `<button data-act="diff" data-d="${k}" class="${k === diff ? "on" : ""}">${d.label}</button>`).join("")}</div>
      <p class="segnote">${DIFFS[diff].label}: ${DIFFS[diff].note}. The daily challenge is always Medium.</p>`;
    return;
  }
  if (P.phase === "end"){
    const tr = totalRounds();
    const head = P.daily ? `<p class="prompt">Daily challenge, ${P.date}<small>Come back tomorrow for a new set.</small></p>`
      : `<p class="prompt">${GAMES[P.gameId].endless ? `Streak of ${P.streak}` : "Game over"}<small>${DIFFS[P.diff].label}${P.newBest ? " · new personal best!" : ""}</small></p>`;
    body.innerHTML = head + `<div class="bignum">${P.total.toLocaleString()} <small style="font-size:14px;color:var(--muted)">points</small></div>
      <div class="emoji" aria-label="Results by round">${emojiRow(P.log)}</div>
      ${P.daily ? `<textarea class="share" id="sharetxt" rows="4" readonly>${esc(shareText())}</textarea>
        <div class="actions"><button class="btn pri" data-act="copy">Copy result</button><button class="btn" data-act="home">All games</button></div>`
        : `<div class="actions"><button class="btn pri" data-act="again">Play again</button><button class="btn" data-act="home">All games</button></div>`}`;
    return;
  }
  body.innerHTML = curGame().panel(P.q);
  if (P.phase === "ask") focusInput(false);
}
function renderScore(){
  const s = document.getElementById("sbody"), store = loadStore();
  if (P.phase === "pick"){
    const best = store.best || {}, diff = store.diff || "medium";
    const today = store.daily?.[localDate()];
    s.innerHTML = `<div class="srow"><span>Today's daily</span><b>${today ? today.total.toLocaleString() + " pts" : "not played"}</b></div>
      ${today ? `<div class="emoji">${emojiRow(today.log)}</div>` : ""}
      ${Object.entries(GAMES).map(([id, g]) => `<div class="srow"><span>${g.title} · best (${DIFFS[diff].label})</span><b>${(best[id + "." + diff] || 0).toLocaleString()}</b></div>`).join("")}`;
    return;
  }
  const k = bestKey(), best = k ? (store.best?.[k] || 0) : null, tr = totalRounds();
  s.innerHTML = `<div class="bignum">${P.total.toLocaleString()}</div>
    <div class="srow"><span>${tr === Infinity ? "Streak" : "Round"}</span><b>${tr === Infinity ? P.streak : Math.min(P.round, tr) + " / " + tr}</b></div>
    ${best != null ? `<div class="srow"><span>Best (${DIFFS[P.diff].label})</span><b>${best.toLocaleString()}</b></div>` : ""}
    ${P.log.length ? `<div class="emoji">${emojiRow(P.log)}</div>` : ""}
    <ol class="rlog">${P.log.map((l, i) => `<li><span>${i + 1}. ${P.daily ? GAMES[l.g].icon + " " : ""}${esc(l.label)}</span><b>${l.pts.toLocaleString()}</b></li>`).join("")}</ol>`;
}

function focusInput(force = true){
  const el = document.getElementById("gq");
  if (el && (force || window.matchMedia("(min-width: 861px)").matches)) el.focus({ preventScroll: true });
}

// ---------------------------------------------------------------------------
// Mode switching and wiring
// ---------------------------------------------------------------------------
function setMode(m){
  if (S.mode === m) return;
  S.mode = m;
  document.body.classList.toggle("playing", m === "play");
  for (const id of ["explore", "play"]){
    const b = document.getElementById("mode-" + id);
    b.classList.toggle("on", id === m); b.setAttribute("aria-selected", id === m);
  }
  if (m === "play"){ renderPlay(); if (location.hash !== "#play" && location.hash !== "#daily") history.replaceState(null, "", "#play"); }
  else {
    clearStage(); document.body.classList.remove("picking");
    if (S.view === "compare") fit();
    render();
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  }
}
function playResize(){ renderStage(); }
function playZoom(f){
  if (!P.zoom) return;
  if (f === 0) svg.transition().duration(300).call(P.zoom.transform, d3.zoomIdentity);
  else svg.transition().duration(250).call(P.zoom.scaleBy, f);
}
function openInExplore(names){
  setMode("explore");
  if (S.view !== "compare") switchView("compare");
  setSelection(names.filter(n => FEAT.has(n)));
}
function fromHash(){
  if (location.hash === "#daily"){ setMode("play"); startGame("daily"); }
  else if (location.hash === "#play") setMode("play");
}

function initPlay(){
  document.getElementById("mode-explore").onclick = () => setMode("explore");
  document.getElementById("mode-play").onclick = () => setMode("play");
  document.getElementById("pback").onclick = () => { P.phase = "pick"; renderPlay(); };
  const body = document.getElementById("pbody");

  body.addEventListener("click", e => {
    const b = e.target.closest("[data-act]"); if (!b || b.disabled) return;
    const g = P.phase === "ask" || P.phase === "reveal" ? curGame() : null, q = P.q;
    switch (b.dataset.act){
      case "start": startGame(b.dataset.g); break;
      case "diff": { const st = loadStore(); st.diff = b.dataset.d; saveStore(st); renderPanel(); renderScore(); break; }
      case "hint": q.hints = Math.min(3, q.hints + 1); renderPanel(); if (q.hints >= 3) g.stage(q); focusInput(); break;
      case "giveup": finishRound({ pts: 0, grade: "b", label: q.f.label }); break;
      case "hi": g.answer(q, true); break;
      case "lo": g.answer(q, false); break;
      case "lock": g.lock(q); break;
      case "up": g.move(q, +b.dataset.i, -1); break;
      case "down": g.move(q, +b.dataset.i, 1); break;
      case "next": nextRound(); break;
      case "end": endGame(); break;
      case "again": startGame(P.gameId); break;
      case "home": P.phase = "pick"; renderPlay(); break;
      case "explore": openInExplore(JSON.parse(b.dataset.names)); break;
      case "copy": {
        const ta = document.getElementById("sharetxt");
        const done = () => { b.textContent = "Copied"; setTimeout(() => b.textContent = "Copy result", 1500); };
        const fallback = () => { ta.focus(); ta.select(); try { document.execCommand("copy"); done(); } catch (err) { b.textContent = "Select the text to copy"; } };
        if (navigator.clipboard?.writeText) navigator.clipboard.writeText(shareText()).then(done, fallback); else fallback();
        break;
      }
    }
  });

  // Silhouette answer box
  let act = 0;
  const drawHits = () => {
    const inp = document.getElementById("gq"), res = document.getElementById("gres");
    if (!inp || !res) return;
    const hits = searchCountries(inp.value);
    act = 0;
    if (!inp.value.trim() || norm(inp.value).length < 2){ res.style.display = "none"; return; }
    const tried = P.q?.tries || [];
    res.innerHTML = hits.length ? hits.map((e, i) => `<div data-n="${esc(e.f.name)}" class="${i === 0 ? "act" : ""}"><span>${tried.includes(e.f.name) ? `<s>${esc(e.label)}</s>` : esc(e.label)}</span></div>`).join("")
                                : `<div style="color:var(--muted)">No match</div>`;
    res.style.display = "block";
  };
  const submit = name => { const inp = document.getElementById("gq"); if (inp) inp.value = ""; GAMES.sil.guess(P.q, name); };
  body.addEventListener("input", e => {
    if (e.target.id === "gq") drawHits();
    if (e.target.id === "fitr"){
      P.q.s = +e.target.value;
      document.getElementById("fitv").textContent = GAMES.fit.fmtGuess(GAMES.fit.guessOf(P.q.s));
    }
  });
  body.addEventListener("keydown", e => {
    if (e.target.id !== "gq") return;
    const items = [...document.querySelectorAll("#gres [data-n]")];
    if (e.key === "ArrowDown" || e.key === "ArrowUp"){
      if (!items.length) return;
      e.preventDefault(); act = (act + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items.forEach((x, i) => x.classList.toggle("act", i === act));
    } else if (e.key === "Enter"){
      e.preventDefault();
      if (items[act]) submit(items[act].dataset.n);
    } else if (e.key === "Escape"){ document.getElementById("gres").style.display = "none"; }
  });
  // pick on the completed tap so the click can't fall through to buttons underneath
  body.addEventListener("pointerdown", e => { if (e.target.closest("#gres")) e.preventDefault(); });
  body.addEventListener("mousedown", e => { if (e.target.closest("#gres")) e.preventDefault(); });
  body.addEventListener("click", e => { const d = e.target.closest("#gres [data-n]"); if (d){ e.stopPropagation(); submit(d.dataset.n); } }, true);

  window.addEventListener("hashchange", fromHash);
  fromHash();
}
