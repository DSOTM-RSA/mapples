"use strict";
// Mapples: Explore mode (true-size overlay + world picker). Loaded as a classic script; play.js shares its globals.
// Country figures come from data/countries.json (built by tools/build_data.py).
// INFO[name] = {pop, pop2100 (millions), gdp (US$ bn), gdpYear, region, subregion, capital, fame (0..1), alt[]}
let INFO = {}, DATA_META = {};
const DISPLAY = {"United States of America":"United States","Dem. Rep. Congo":"DR Congo","Central African Rep.":"Central African Republic",
"Bosnia and Herz.":"Bosnia & Herzegovina","Eq. Guinea":"Equatorial Guinea","S. Sudan":"South Sudan","Dominican Rep.":"Dominican Republic",
"Macedonia":"North Macedonia","eSwatini":"Eswatini","Solomon Is.":"Solomon Islands","W. Sahara":"Western Sahara","Congo":"Congo (Rep.)",
"Antigua and Barb.":"Antigua & Barbuda","St. Vin. and Gren.":"St Vincent & Grenadines","Falkland Is.":"Falkland Islands",
"Fr. Polynesia":"French Polynesia","Fr. S. Antarctic Lands":"French Southern Lands","N. Cyprus":"Northern Cyprus","Faeroe Is.":"Faroe Islands",
"Turkey":"Türkiye"};
const PRESETS = [
  ["India vs Nigeria, Pakistan, S. Africa",["India","Nigeria","Pakistan","South Africa"]],
  ["USA vs Europe's big 4",["United States of America","Germany","France","United Kingdom","Italy"]],
  ["Africa's most populous",["Dem. Rep. Congo","Nigeria","Ethiopia","Egypt","Tanzania"]],
  ["Africa's largest",["Dem. Rep. Congo","Algeria","Sudan","Libya","Chad"]],
  ["China vs India",["China","India"]],
  ["Germany vs Japan vs Brazil",["Brazil","Germany","Japan"]]
];
const PALETTE = ["#ea580c","#059669","#4f46e5","#e11d48","#0891b2","#ca8a04","#7c3aed","#db2777"];
const MAX = 8, R = 6371.0088, FAR_KM = 5000;

const S = { mode: "explore", sel: [], view: "compare", k: 1, fitK: 1, pan: [0,0], opacity: .4, far: false, labels: true, metric: "area" };
let FEAT = new Map(), names = [], worldG, worldPath, worldZoom;

const svg = d3.select("#svg");
const stage = document.getElementById("stage");
const tip = document.getElementById("tip");

// ---------- formatting ----------
const fPop = m => m == null ? "n/a" : m >= 1000 ? (m/1000).toFixed(2)+"B" : m >= 10 ? m.toFixed(1)+"M" : m >= 1 ? m.toFixed(2)+"M" : Math.round(m*1000)+"k";
const fPop0 = m => m == null ? "n/a" : m >= 1000 ? (m/1000).toFixed(2)+"B" : m >= 10 ? Math.round(m)+"M" : fPop(m);
const fGdp = b => b == null ? "n/a" : b >= 1000 ? "$"+(b/1000).toFixed(2)+"T" : b >= 10 ? "$"+Math.round(b)+"B" : b >= 1 ? "$"+b.toFixed(1)+"B" : "$"+Math.round(b*1000)+"M";
const fArea = a => a >= 1e6 ? (a/1e6).toFixed(2)+"M km²" : a >= 1e4 ? Math.round(a/1000).toLocaleString()+"k km²" : Math.round(a).toLocaleString()+" km²";
const fNum = n => n == null ? "n/a" : Math.round(n).toLocaleString();
const fPct = p => (p >= 10 ? Math.round(p) : p.toFixed(1)) + "%";

// ---------- geometry helpers ----------
const hav = (a,b) => d3.geoDistance(a,b)*R;
function splitPolys(geom){
  if (geom.type === "Polygon") return [geom.coordinates];
  if (geom.type === "MultiPolygon") return geom.coordinates;
  return [];
}
function buildFeature(name, geom){
  const polys = splitPolys(geom);
  const parts = polys.map(c => { const g={type:"Polygon",coordinates:c}; return {g, a:d3.geoArea(g), c:d3.geoCentroid(g)}; });
  parts.sort((a,b)=>b.a-a.a);
  const main = parts[0];
  const near = parts.filter(p => hav(p.c, main.c) <= FAR_KM);
  // centre = area-weighted centroid of the "near" parts, so e.g. Japan isn't centred on Honshu only
  const nearGeom = {type:"MultiPolygon",coordinates:near.map(p=>p.g.coordinates)};
  const fullGeom = {type:"MultiPolygon",coordinates:parts.map(p=>p.g.coordinates)};
  const area = parts.reduce((s,p)=>s+p.a,0)*R*R;
  return { name, label: DISPLAY[name] || name, nearGeom, fullGeom, center: d3.geoCentroid(nearGeom), area, d: toD(INFO[name]), info: INFO[name] || {}, hasFar: near.length < parts.length };
}

// ---------- load ----------
// [population 2024 (M), population 2100 (M), GDP (US$ bn)], the shape the panels use
function toD(r){ return r && r.pop != null ? [r.pop, r.pop2100 ?? null, r.gdp ?? null] : null; }

Promise.all([d3.json("countries-50m.json"), d3.json("data/countries.json")]).then(([topo, data]) => {
  INFO = data.countries; DATA_META = data.meta;
  const geoms = topo.objects.countries.geometries;
  const byName = n => geoms.filter(g => g.properties.name === n);
  // Fold Somaliland into Somalia (UN figures cover both)
  const som = byName("Somalia").concat(byName("Somaliland"));
  const skip = new Set(["Somaliland","Antarctica"]);
  for (const g of geoms){
    const n = g.properties.name;
    if (skip.has(n)) continue;
    const geom = n === "Somalia" ? topojson.merge(topo, som) : topojson.feature(topo, g).geometry;
    if (!geom) continue;
    FEAT.set(n, buildFeature(n, geom));
  }
  names = [...FEAT.keys()].sort((a,b)=>FEAT.get(a).label.localeCompare(FEAT.get(b).label));
  document.getElementById("loading").remove();
  initUI();
  setSelection(PRESETS[0][1]);
  if (typeof initPlay === "function") initPlay();
}).catch(e => { document.getElementById("loading").textContent = "Couldn't load map data."; console.error(e); });

// ---------- selection ----------
function nextColor(){ const used = new Set(S.sel.map(s=>s.color)); return PALETTE.find(c=>!used.has(c)) || PALETTE[S.sel.length%PALETTE.length]; }
function addCountry(n, opts={}){
  if (!FEAT.has(n) || S.sel.find(s=>s.name===n)) return;
  if (S.sel.length >= MAX){ flash(`Up to ${MAX} countries at once`); return; }
  S.sel.push({ name:n, color: nextColor(), x:0, y:0, angle:0 });
  if (!opts.silent){ placeNew(S.sel[S.sel.length-1]); fit(); render(); }
}
function removeCountry(n){ S.sel = S.sel.filter(s=>s.name!==n); fit(); render(); }
function setBase(n){ const i=S.sel.findIndex(s=>s.name===n); if(i>0){ const [s]=S.sel.splice(i,1); S.sel.unshift(s); arrange(); } }
function setSelection(list){ S.sel=[]; list.forEach(n=>addCountry(n,{silent:true})); S.sel.forEach(s=>s.angle=0); arrange(); }

// overlays start inside the base country, spread around its centre
function arrange(){
  if (!S.sel.length){ render(); return; }
  const base = S.sel[0]; base.x = 0; base.y = 0;
  const others = S.sel.slice(1);
  const br = Math.sqrt(FEAT.get(base.name).area/Math.PI);
  others.forEach((s,i) => {
    if (others.length === 1){ s.x = 0; s.y = 0; return; }
    const a = -Math.PI/2 + i*2*Math.PI/others.length;
    const r = br*0.35;
    s.x = Math.cos(a)*r; s.y = Math.sin(a)*r;
  });
  S.pan=[0,0]; fit(); render();
}
function placeNew(s){
  if (S.sel.length===1){ s.x=0; s.y=0; return; }
  const base = S.sel[0], n = S.sel.length - 1;
  const r = Math.sqrt(FEAT.get(base.name).area/Math.PI)*0.3, a = n*2.39996;
  s.x = base.x + Math.cos(a)*r; s.y = base.y + Math.sin(a)*r;
}

// ---------- compare view ----------
function size(){ const r = stage.getBoundingClientRect(); return [r.width, r.height]; }
function proj(s, k){
  const f = FEAT.get(s.name), [w,h] = size();
  return d3.geoAzimuthalEqualArea().rotate([-f.center[0], -f.center[1]]).angle(s.angle)
    .scale(k).translate([w/2 + S.pan[0] + s.x*k/R, h/2 + S.pan[1] + s.y*k/R]).precision(.3);
}
function fit(){
  if (!S.sel.length) return;
  const [w,h] = size();
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for (const s of S.sel){
    const f = FEAT.get(s.name);
    const p = d3.geoAzimuthalEqualArea().rotate([-f.center[0],-f.center[1]]).angle(s.angle).scale(R).translate([s.x, s.y]);
    const b = d3.geoPath(p).bounds(S.far ? f.fullGeom : f.nearGeom);
    x0=Math.min(x0,b[0][0]); y0=Math.min(y0,b[0][1]); x1=Math.max(x1,b[1][0]); y1=Math.max(y1,b[1][1]);
  }
  const kmW = x1-x0, kmH = y1-y0;
  const pad = w < 600 ? .86 : .8;
  const ppk = Math.min(w*pad/kmW, h*pad/kmH);
  S.k = S.fitK = ppk*R;
  S.pan = [-(x0+x1)/2*ppk, -(y0+y1)/2*ppk];
}

function renderCompare(){
  svg.selectAll("*").remove();
  svg.on(".zoom", null);
  const g = svg.append("g");
  const groups = g.selectAll("g.overlay").data(S.sel, d=>d.name).join("g").attr("class","overlay");
  const small = size()[0] < 600;
  groups.each(function(s, i){
    const f = FEAT.get(s.name), p = proj(s, S.k), path = d3.geoPath(p);
    const el = d3.select(this);
    el.append("path").attr("d", path(S.far ? f.fullGeom : f.nearGeom))
      .attr("fill", s.color).attr("fill-opacity", i===0 ? Math.max(.12,S.opacity*.5) : S.opacity)
      .attr("stroke", s.color).attr("stroke-width", i===0 ? 2.2 : 1.8)
      .attr("stroke-dasharray", i===0 ? "6 3" : null).attr("stroke-linejoin","round");
  });
  const lab = g.append("g").attr("class","labels");
  if (S.labels) S.sel.forEach(s => {
    const f = FEAT.get(s.name), c = proj(s, S.k)(f.center);
    const t = lab.append("g").datum(s).attr("transform",`translate(${c})`);
    const tx = t.append("text").attr("class","olabel").attr("y",small?4:-2);
    tx.append("tspan").text(f.label);
    if (!small) tx.append("tspan").attr("class","osub").attr("x",0).attr("dy","1.2em").attr("y",null).text(fArea(f.area) + (f.d ? " · "+fPop(f.d[0])+" people" : ""));
  });
  groups.call(d3.drag()
    .filter(ev => !ev.button && !(ev.touches && ev.touches.length > 1))
    .on("start", function(){ d3.select(this).raise(); svg.select("g.labels").raise(); })
    .on("drag", function(ev, s){ s.x += ev.dx*R/S.k; s.y += ev.dy*R/S.k; redrawOne(this, s); })
  );
  // wheel / pinch zooms, dragging empty space pans. S.k and S.pan stay the source of truth;
  // the zoom behaviour only supplies the change since the previous event.
  let tp;
  svg.call(d3.zoom().scaleExtent([1e-6, 1e6])
    .on("start", ev => { tp = ev.transform; })
    .on("zoom", ev => {
      const t = ev.transform, [w,h] = size();
      let f = t.k/tp.k;
      const k2 = clampK(S.k*f); f = k2/S.k;
      S.pan = [0,1].map(i => (i?t.y:t.x) + f*((i?h:w)/2 + S.pan[i] - (i?tp.y:tp.x)) - (i?h:w)/2);
      S.k = k2; tp = t;
      g.selectAll("g.overlay").each(function(s){ redrawOne(this,s); });
      updateScale();
    }))
    .on("dblclick.zoom", null);
  updateScale();
}
function redrawOne(node, s){
  const f = FEAT.get(s.name), p = proj(s, S.k);
  const el = d3.select(node);
  el.select("path").attr("d", d3.geoPath(p)(S.far ? f.fullGeom : f.nearGeom));
  svg.selectAll("g.labels > g").filter(d=>d===s).attr("transform",`translate(${p(f.center)})`);
}
function updateScale(){
  const show = S.view==="compare";
  document.getElementById("scalehud").style.display = show ? "flex" : "none";
  if (!show) return;
  const kmPerPx = R/S.k, target = 90*kmPerPx;
  const steps=[10,20,50,100,200,250,500,1000,2000,2500,5000];
  const km = steps.reduce((b,s)=> Math.abs(s-target)<Math.abs(b-target)?s:b, steps[0]);
  document.getElementById("scalebar").style.width = (km/kmPerPx)+"px";
  document.getElementById("scaletxt").textContent = km.toLocaleString()+" km";
}
function clampK(k){ return Math.max(S.fitK/25, Math.min(S.fitK*60, k)); }
function zoomBy(f){
  if (S.mode==="play"){ playZoom(f); return; }
  if (S.view==="world"){ svg.transition().duration(250).call(worldZoom.scaleBy, f); return; }
  const k2 = clampK(S.k*f); f = k2/S.k;
  S.k = k2; S.pan = S.pan.map(v=>v*f); renderCompare();
}

// ---------- world view ----------
function renderWorld(){
  svg.selectAll("*").remove();
  const [w,h] = size();
  const sphere = {type:"Sphere"};
  const p = d3.geoEqualEarth().fitExtent([[10,10],[w-10,h-10]], sphere);
  worldPath = d3.geoPath(p);
  const root = svg.append("g");
  root.append("path").attr("d", worldPath(sphere)).attr("fill","var(--panel)").attr("stroke","var(--line)");
  root.append("path").attr("d", worldPath(d3.geoGraticule10())).attr("fill","none").attr("stroke","var(--grid)").attr("stroke-width",.6);
  const selMap = new Map(S.sel.map(s=>[s.name,s.color]));
  root.selectAll("path.country").data([...FEAT.values()]).join("path").attr("class","country")
    .attr("d", f => worldPath(f.fullGeom))
    .style("fill", f => selMap.get(f.name) || null)
    .on("click", (ev,f) => { S.sel.find(s=>s.name===f.name) ? removeCountry(f.name) : addCountry(f.name); })
    .on("pointermove", (ev,f) => showTip(ev, f))
    .on("pointerleave", () => tip.style.display="none");
  worldZoom = d3.zoom().scaleExtent([1,12]).on("zoom", ev => { root.attr("transform", ev.transform); root.selectAll("path.country").attr("stroke-width", .5/ev.transform.k); });
  svg.call(worldZoom).on("dblclick.zoom", null);
  svg.call(worldZoom.transform, S.worldT || d3.zoomIdentity);
  worldZoom.on("end", ev => S.worldT = ev.transform);
}
function showTip(ev, f){
  const r = stage.getBoundingClientRect();
  const d = f.d;
  tip.innerHTML = `<b>${f.label}</b>${fArea(f.area)}<br>${d?`Pop ${fPop(d[0])} → ${fPop0(d[1])} (2100)<br>GDP ${fGdp(d[2])}`:"No data"}<br><span style="color:var(--muted)">${S.sel.find(s=>s.name===f.name)?"Click to remove":"Click to add"}</span>`;
  tip.style.display="block";
  let x = ev.clientX - r.left + 14, y = ev.clientY - r.top + 14;
  if (x + 180 > r.width) x -= 200;
  if (y + 110 > r.height) y -= 120;
  tip.style.left = x+"px"; tip.style.top = y+"px";
}

// ---------- panels ----------
const METRICS = {
  area:{label:"Area", v:f=>f.area, fmt:fArea},
  pop:{label:"Pop 2024", v:f=>f.d?.[0], fmt:fPop},
  pop2100:{label:"Pop 2100", v:f=>f.d?.[1], fmt:fPop0},
  gdp:{label:"GDP", v:f=>f.d?.[2], fmt:fGdp},
  gdppc:{label:"GDP / person", v:f=>f.d&&f.d[2]!=null?f.d[2]*1e3/f.d[0]:null, fmt:v=>v==null?"n/a":"$"+fNum(v)},
  dens:{label:"Density", v:f=>f.d?f.d[0]*1e6/f.area:null, fmt:v=>v==null?"n/a":fNum(v)+"/km²"}
};
function renderPanels(){
  document.getElementById("selcount").textContent = `(${S.sel.length}/${MAX})`;
  const base = S.sel[0] && FEAT.get(S.sel[0].name);
  // selected list
  document.getElementById("sel").innerHTML = S.sel.length ? S.sel.map((s,i)=>`
    <div class="selrow">
      <div class="selhead"><span class="dot" style="background:${s.color}"></span><span class="nm">${FEAT.get(s.name).label}</span>
        ${i===0?'<span class="badge base">BASE</span>':`<span class="badge" data-base="${s.name}">Set as base</span>`}
        <button class="x" data-rm="${s.name}" aria-label="Remove">×</button></div>
      <div class="rot">Rotate <input type="range" min="-180" max="180" value="${s.angle}" data-rot="${s.name}" style="accent-color:${s.color}"><span>${s.angle}°</span></div>
    </div>`).join("") : `<div class="note">Nothing selected. Search, tap a preset, or tap countries in the World view.</div>`;
  // metric bars
  document.getElementById("metrics").innerHTML = Object.entries(METRICS).map(([k,m])=>`<button data-m="${k}" class="${S.metric===k?"on":""}">${m.label}</button>`).join("");
  const M = METRICS[S.metric];
  const vals = S.sel.map(s=>({s, f:FEAT.get(s.name), v:M.v(FEAT.get(s.name))}));
  const max = d3.max(vals, d=>d.v) || 1;
  document.getElementById("bars").innerHTML = vals.map(({s,f,v})=>`
    <div class="bar"><div class="lab" title="${f.label}">${f.label}</div>
    <div class="trk"><div class="fill" style="width:${v==null?0:Math.max(1.5,v/max*100)}%;background:${s.color};opacity:.55"></div>
    <div class="val">${M.fmt(v)}${base&&v!=null&&f!==base&&M.v(base)?` <span style="font-weight:500;color:var(--muted)">· ${fPct(v/M.v(base)*100)} of ${base.label}</span>`:""}</div></div></div>`).join("");
  // stat cards
  document.getElementById("stats").innerHTML = S.sel.map((s,i)=>{
    const f = FEAT.get(s.name), d = f.d;
    const chg = d && d[1]!=null ? (d[1]/d[0]-1)*100 : null;
    return `<div class="stat" style="border-left-color:${s.color}">
      <h3>${f.label}<small>${i>0&&base?fPct(f.area/base.area*100)+" of "+base.label+"'s area":"base"}</small></h3>
      <div class="kv">
        <div>Area<b>${fArea(f.area)}</b></div>
        <div>GDP${f.info.gdpYear?` (${f.info.gdpYear})`:""}<b>${d?fGdp(d[2]):"n/a"}</b></div>
        <div>Population 2024<b>${d?fPop(d[0]):"n/a"}</b></div>
        <div>Population 2100<b>${d&&d[1]!=null?fPop0(d[1]):"n/a"} ${chg!=null?`<span class="${chg>=0?"up":"down"}" style="font-size:11px">${chg>=0?"+":""}${Math.round(chg)}%</span>`:""}</b></div>
        <div>GDP per person<b>${METRICS.gdppc.fmt(METRICS.gdppc.v(f))}</b></div>
        <div>Density now → 2100<b>${d?fNum(d[0]*1e6/f.area)+(d[1]!=null?" → "+fNum(d[1]*1e6/f.area):""):"n/a"}<span style="font-size:10px;color:var(--muted);font-weight:500"> /km²</span></b></div>
      </div>${f.hasFar&&!S.far?`<div class="note" style="margin-top:6px">Overlay hides far-off territories; area includes them.</div>`:""}</div>`;
  }).join("");
}

function render(){
  if (S.view==="compare") renderCompare(); else renderWorld();
  document.getElementById("empty").style.display = S.view==="compare" && !S.sel.length ? "flex" : "none";
  const narrow = size()[0] < 600;
  document.getElementById("hint").textContent = S.view==="compare"
    ? (narrow ? "Drag shapes · pinch to zoom" : "Drag shapes to move · drag background to pan · scroll to zoom")
    : (narrow ? "Tap to add/remove · pinch to zoom" : "Click countries to add/remove · scroll to zoom");
  updateScale();
  renderPanels();
}
function flash(msg){ const h=document.getElementById("hint"); const o=h.textContent; h.textContent=msg; h.style.color="#dc2626"; setTimeout(()=>{h.textContent=o;h.style.color="";},1800); }

// ---------- UI wiring ----------
function initUI(){
  const q = document.getElementById("q"), res = document.getElementById("results");
  let act = 0, hits = [];
  const draw = () => {
    const t = q.value.trim().toLowerCase();
    if (!t){ res.style.display="none"; return; }
    hits = names.filter(n => FEAT.get(n).label.toLowerCase().includes(t) || n.toLowerCase().includes(t))
      .sort((a,b)=> (FEAT.get(a).label.toLowerCase().startsWith(t)?0:1)-(FEAT.get(b).label.toLowerCase().startsWith(t)?0:1)).slice(0,12);
    act = 0;
    res.innerHTML = hits.length ? hits.map((n,i)=>`<div data-n="${n}" class="${i===0?"act":""}"><span>${FEAT.get(n).label}</span><small>${S.sel.find(s=>s.name===n)?"added":fArea(FEAT.get(n).area)}</small></div>`).join("") : `<div style="color:var(--muted)">No match</div>`;
    res.style.display="block";
  };
  const pick = n => { addCountry(n); q.value=""; res.style.display="none"; };
  q.addEventListener("input", draw);
  q.addEventListener("keydown", e => {
    const items=[...res.querySelectorAll("[data-n]")]; if(!items.length) return;
    if (e.key==="ArrowDown"||e.key==="ArrowUp"){ e.preventDefault(); act=(act+(e.key==="ArrowDown"?1:-1)+items.length)%items.length; items.forEach((x,i)=>x.classList.toggle("act",i===act)); }
    if (e.key==="Enter"){ pick(items[act].dataset.n); }
    if (e.key==="Escape"){ res.style.display="none"; }
  });
  // keep the dropdown open until the tap/click completes, so the click can't fall through to the presets underneath
  res.addEventListener("pointerdown", e => e.preventDefault());
  res.addEventListener("mousedown", e => e.preventDefault());
  res.addEventListener("click", e => { e.stopPropagation(); const d=e.target.closest("[data-n]"); if(d) pick(d.dataset.n); });
  q.addEventListener("blur", ()=> setTimeout(()=>res.style.display="none",250));

  document.getElementById("presets").innerHTML = PRESETS.map((p,i)=>`<button data-p="${i}">${p[0]}</button>`).join("");
  document.getElementById("presets").addEventListener("click", e => { const b=e.target.closest("[data-p]"); if(b){ setSelection(PRESETS[+b.dataset.p][1]); } });

  const sel = document.getElementById("sel");
  sel.addEventListener("click", e => {
    const rm=e.target.closest("[data-rm]"); if(rm) removeCountry(rm.dataset.rm);
    const b=e.target.closest("[data-base]"); if(b) setBase(b.dataset.base);
  });
  sel.addEventListener("input", e => {
    const r=e.target.closest("[data-rot]"); if(!r) return;
    const s=S.sel.find(x=>x.name===r.dataset.rot); s.angle=+r.value; r.nextElementSibling.textContent=s.angle+"°";
    if (S.view==="compare"){ svg.selectAll("g.overlay").filter(d=>d===s).each(function(){ redrawOne(this,s); }); }
  });
  document.getElementById("metrics").addEventListener("click", e => { const b=e.target.closest("[data-m]"); if(b){ S.metric=b.dataset.m; renderPanels(); }});
  document.getElementById("arrange").onclick = () => { if(S.view!=="compare") switchView("compare"); arrange(); };
  document.getElementById("resetrot").onclick = () => { S.sel.forEach(s=>s.angle=0); render(); };
  document.getElementById("clear").onclick = () => { S.sel=[]; render(); };
  document.getElementById("opacity").oninput = e => { S.opacity = e.target.value/100; if(S.view==="compare") svg.selectAll("g.overlay path").attr("fill-opacity",(d,i,n)=> S.sel.indexOf(d3.select(n[i].parentNode).datum())===0?Math.max(.12,S.opacity*.5):S.opacity); };
  document.getElementById("far").onchange = e => { S.far = e.target.checked; fit(); render(); };
  document.getElementById("labels").onchange = e => { S.labels = e.target.checked; render(); };
  document.getElementById("zin").onclick = () => zoomBy(1.4);
  document.getElementById("zout").onclick = () => zoomBy(1/1.4);
  document.getElementById("zfit").onclick = () => { if(S.mode==="play"){ playZoom(0); return; } if(S.view==="world"){ svg.transition().duration(300).call(worldZoom.transform, d3.zoomIdentity); } else { fit(); render(); } };
  const disp = document.getElementById("disp"), dbtn = document.getElementById("dispbtn");
  const setDisp = open => { disp.classList.toggle("open", open); dbtn.classList.toggle("on", open); dbtn.setAttribute("aria-expanded", open); };
  dbtn.onclick = e => { e.stopPropagation(); setDisp(!disp.classList.contains("open")); };
  document.addEventListener("pointerdown", e => { if (!disp.contains(e.target) && !dbtn.contains(e.target)) setDisp(false); });
  document.addEventListener("keydown", e => { if (e.key==="Escape") setDisp(false); });
  document.getElementById("tab-compare").onclick = () => switchView("compare");
  document.getElementById("tab-world").onclick = () => switchView("world");
  let rt; new ResizeObserver(()=>{ clearTimeout(rt); rt=setTimeout(()=>{ if(S.mode==="play"){ playResize(); return; } if(S.view==="compare") fit(); render(); },120); }).observe(stage);
}
function switchView(v){
  S.view=v; tip.style.display="none";
  document.getElementById("tab-compare").classList.toggle("on", v==="compare");
  document.getElementById("tab-world").classList.toggle("on", v==="world");
  if (v==="compare") fit();
  render();
}
