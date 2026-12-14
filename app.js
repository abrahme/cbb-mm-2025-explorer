/* College basketball player value explorer. Every number is read from files written once by
   export_static.py; nothing is computed on a server. No external libraries. */
"use strict";

// ------------------------------------------------------------------ small helpers
const app = () => document.getElementById("app");
const BASE = (window.CBB_STATIC || { base: "data/" }).base;

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.appendChild(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
function put(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false)
    .map((k) => (k instanceof Node ? k : document.createTextNode(String(k)))));
  return el;
}
const fmt = (x, d = 2) => (x === null || x === undefined || Number.isNaN(x)) ? "–" : Number(x).toFixed(d);
const sgn = (x, d = 2) => (x === null || x === undefined || Number.isNaN(x)) ? "–" : (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x).toFixed(d);
const int = (x) => (x === null || x === undefined) ? "–" : Math.round(x).toLocaleString("en-US");
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

const cache = new Map();
function load(rel) {
  if (cache.has(rel)) return cache.get(rel);
  const p = (async () => {
    const r = await fetch(BASE + rel);
    if (!r.ok) throw new Error(r.status === 404 ? "not in this export: " + rel : "HTTP " + r.status);
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) {       // gzip the server did not unpack: unpack here
      if (typeof DecompressionStream === "undefined") throw new Error("this browser cannot unpack the data; try a recent Chrome, Firefox or Safari");
      return JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  })();
  cache.set(rel, p);
  p.catch(() => cache.delete(rel));
  if (cache.size > 40) cache.delete(cache.keys().next().value);
  return p;
}

// ------------------------------------------------------------------ shared data
const S = { info: null, players: null, byIdx: null, col: null, teams: null };

async function boot() {
  if (S.info) return;
  const [info, pl] = await Promise.all([load("info.json"), load("players.json.gz")]);
  S.info = info;
  S.col = Object.fromEntries(pl.cols.map((c, i) => [c, i]));
  S.players = pl.rows;
  S.byIdx = new Map(pl.rows.map((r) => [r[0], r]));
  S.teams = new Map(info.teams.map((t) => [t[0], { name: t[1], conf: t[2], srs: t[3], net: t[4] }]));
  document.getElementById("season").textContent = info.season + " season · " + int(info.n_poss) + " possessions";
}
const P = (row, c) => row[S.col[c]];
const teamName = (i) => (S.teams.get(i) || { name: "–" }).name;
const teamConf = (i) => (S.teams.get(i) || { conf: "" }).conf;

// ------------------------------------------------------------------ tooltip
const tipEl = () => document.getElementById("tip");
function showTip(ev, html) {
  const t = tipEl();
  t.innerHTML = html; t.hidden = false;
  const w = t.offsetWidth, hh = t.offsetHeight;
  t.style.left = clamp(ev.clientX + 14, 4, window.innerWidth - w - 4) + "px";
  t.style.top = clamp(ev.clientY + 14, 4, window.innerHeight - hh - 4) + "px";
}
function hideTip() { tipEl().hidden = true; }
function tipOn(el, htmlFn) {
  el.addEventListener("mousemove", (ev) => showTip(ev, htmlFn(ev)));
  el.addEventListener("mouseleave", hideTip);
  return el;
}

// ------------------------------------------------------------------ colour
function hexRgb(hex) { const n = parseInt(hex.replace("#", ""), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function mix(a, b, t) { return "rgb(" + a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",") + ")"; }
function palette() {
  return { pos: hexRgb(css("--pos")), neg: hexRgb(css("--neg")), mid: hexRgb(css("--mid")),
           lo: hexRgb(css("--seq-lo")), hi: hexRgb(css("--seq-hi")) };
}
const divColor = (pal, v, vmax) => { const t = clamp(v / vmax, -1, 1); return mix(pal.mid, t >= 0 ? pal.pos : pal.neg, Math.abs(t)); };
const seqColor = (pal, v, vmax) => mix(pal.lo, pal.hi, clamp(v / vmax, 0, 1));

// ------------------------------------------------------------------ bars
// One signed bar on a shared scale: grows from the zero line, rounded at the data end.
function track(value, vmax, cls, sd) {
  const half = 50, w = clamp(Math.abs(value) / vmax, 0, 1) * half;
  const t = h("div", { class: "track" }, h("div", { class: "zero", style: { left: "50%" } }));
  t.appendChild(h("div", { class: "bar " + cls + (value >= 0 ? " r" : " l"),
    style: value >= 0 ? { left: "50%", width: w + "%" } : { left: (half - w) + "%", width: w + "%" } }));
  if (sd) {
    const a = clamp(half + (value - 2 * sd) / vmax * half, 0, 100), b = clamp(half + (value + 2 * sd) / vmax * half, 0, 100);
    t.appendChild(h("div", { class: "wh", style: { left: a + "%", width: (b - a) + "%" } }));
  }
  return t;
}

// ------------------------------------------------------------------ court
const FT = { W: 50, L: 47 };       // half court in feet: width x length
function courtCanvas(width) {
  const c = h("canvas", { class: "court" });
  const dpr = window.devicePixelRatio || 1;
  c.width = Math.round(width * dpr); c.height = Math.round(width * FT.L / FT.W * dpr);
  return c;
}
function drawCourtLines(ctx, W, H) {
  const s = W / FT.W, y = (ft) => H - ft * s, x = (ft) => ft * s;
  ctx.strokeStyle = css("--courtline"); ctx.lineWidth = Math.max(1, W / 420); ctx.lineJoin = "round";
  ctx.strokeRect(x(19), y(19), x(12), 19 * s);                                  // lane
  ctx.beginPath(); ctx.arc(x(25), y(19), 6 * s, Math.PI, 2 * Math.PI); ctx.stroke(); // free-throw circle
  ctx.beginPath(); ctx.moveTo(x(22), y(4)); ctx.lineTo(x(28), y(4)); ctx.stroke();   // backboard
  ctx.beginPath(); ctx.arc(x(25), y(5.25), 0.75 * s, 0, 2 * Math.PI); ctx.stroke();  // rim
  const r = 22.146, cx = 21.65, cy = 5.25 + Math.sqrt(r * r - cx * cx), a = Math.acos(cx / r);
  ctx.beginPath(); ctx.moveTo(x(25 - cx), y(0)); ctx.lineTo(x(25 - cx), y(cy));
  ctx.arc(x(25), y(5.25), r * s, Math.PI + a, 2 * Math.PI - a, false);               // three-point arc
  ctx.lineTo(x(25 + cx), y(0)); ctx.stroke();
}
// values: 400 numbers, bin = by * 20 + bx with bx along the court's length from the baseline.
function drawCourt(canvas, values, opts) {
  const ctx = canvas.getContext("2d"), W = canvas.width, H = canvas.height, n = 20, pal = palette();
  ctx.clearRect(0, 0, W, H);
  const cw = W / n, ch = H / n;
  for (let by = 0; by < n; by++) for (let bx = 0; bx < n; bx++) {
    const i = by * n + bx;
    if (opts.mask && !opts.mask[i]) continue;
    const v = values[i];
    if (opts.mode === "seq" && !(v > 0)) continue;
    ctx.fillStyle = opts.mode === "seq" ? seqColor(pal, v, opts.vmax) : divColor(pal, v, opts.vmax);
    ctx.fillRect(Math.floor(by * cw), Math.floor(H - (bx + 1) * ch), Math.ceil(cw), Math.ceil(ch));
  }
  drawCourtLines(ctx, W, H);
}
function courtBin(canvas, ev) {
  const r = canvas.getBoundingClientRect(), n = 20;
  const by = clamp(Math.floor((ev.clientX - r.left) / r.width * n), 0, n - 1);
  const bx = clamp(Math.floor((r.bottom - ev.clientY) / r.height * n), 0, n - 1);
  return { i: by * n + bx, ft: [((bx + 0.5) * FT.L / n).toFixed(0), Math.abs((by + 0.5) * FT.W / n - 25).toFixed(0)] };
}
function ramp(mode, lo, hi, note) {
  const g = mode === "seq" ? "linear-gradient(90deg, var(--seq-lo), var(--seq-hi))"
                           : "linear-gradient(90deg, var(--neg), var(--mid), var(--pos))";
  return h("div", { class: "ramp" }, lo, h("span", { class: "g", style: { background: g } }), hi, note ? h("span", {}, "· " + note) : null);
}
const quantile = (arr, q) => { const s = arr.filter((v) => v !== 0).map(Math.abs).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 1; };

// ------------------------------------------------------------------ canvas scatter
// pts: [{x, y, c (css var), r, data}]; returns the canvas. onHover(data) -> html, onClick(data).
function scatter(pts, o) {
  const W = o.width || 900, H = o.height || 560, dpr = window.devicePixelRatio || 1, m = { l: 52, r: 16, t: 14, b: 40 };
  const c = h("canvas", { class: "plot" }); c.width = W * dpr; c.height = H * dpr;
  const ctx = c.getContext("2d"); ctx.scale(dpr, dpr);
  const [x0, x1] = o.xr, [y0, y1] = o.yr;
  const sx = (v) => m.l + (v - x0) / (x1 - x0) * (W - m.l - m.r), sy = (v) => H - m.b - (v - y0) / (y1 - y0) * (H - m.t - m.b);
  const fg = css("--fg"), mu = css("--muted"), grid = css("--grid"), card = css("--card");
  ctx.font = "12px system-ui, sans-serif";
  const ticks = (a, b) => { const step = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].find((s) => (b - a) / s <= 9) || 100; const out = []; for (let v = Math.ceil(a / step) * step; v <= b + 1e-9; v += step) out.push(+v.toFixed(6)); return out; };
  ctx.strokeStyle = grid; ctx.lineWidth = 1; ctx.fillStyle = mu;
  for (const v of ticks(x0, x1)) { ctx.beginPath(); ctx.moveTo(sx(v), m.t); ctx.lineTo(sx(v), H - m.b); ctx.stroke(); ctx.textAlign = "center"; ctx.fillText(String(v), sx(v), H - m.b + 16); }
  for (const v of ticks(y0, y1)) { ctx.beginPath(); ctx.moveTo(m.l, sy(v)); ctx.lineTo(W - m.r, sy(v)); ctx.stroke(); ctx.textAlign = "right"; ctx.fillText(String(v), m.l - 6, sy(v) + 4); }
  ctx.strokeStyle = mu; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]);
  for (const ref of o.refs || []) { ctx.beginPath(); ctx.moveTo(sx(ref[0]), sy(ref[1])); ctx.lineTo(sx(ref[2]), sy(ref[3])); ctx.stroke(); }
  ctx.setLineDash([]);
  ctx.fillStyle = fg; ctx.textAlign = "center"; ctx.fillText(o.xlabel, (m.l + W - m.r) / 2, H - 6);
  ctx.save(); ctx.translate(13, (m.t + H - m.b) / 2); ctx.rotate(-Math.PI / 2); ctx.fillText(o.ylabel, 0, 0); ctx.restore();
  const col = {};
  for (const p of pts) {
    col[p.c] = col[p.c] || css(p.c);
    p.px = sx(clamp(p.x, x0, x1)); p.py = sy(clamp(p.y, y0, y1));
    ctx.globalAlpha = p.hi ? 1 : (o.alpha || 0.55); ctx.fillStyle = col[p.c];
    ctx.beginPath(); ctx.arc(p.px, p.py, p.r || 3, 0, 2 * Math.PI); ctx.fill();
    if (p.hi) { ctx.globalAlpha = 1; ctx.lineWidth = 2; ctx.strokeStyle = card; ctx.stroke(); ctx.lineWidth = 1.5; ctx.strokeStyle = fg; ctx.beginPath(); ctx.arc(p.px, p.py, (p.r || 3) + 2.5, 0, 2 * Math.PI); ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
  const nearest = (ev) => {
    const r = c.getBoundingClientRect(), mx = (ev.clientX - r.left) / r.width * W, my = (ev.clientY - r.top) / r.height * H;
    let best = null, bd = 14 * 14;
    for (const p of pts) { const d = (p.px - mx) ** 2 + (p.py - my) ** 2; if (d < bd) { bd = d; best = p; } }
    return best;
  };
  c.addEventListener("mousemove", (ev) => { const p = nearest(ev); if (p && o.onHover) showTip(ev, o.onHover(p.data)); else hideTip(); c.style.cursor = p && o.onClick ? "pointer" : "crosshair"; });
  c.addEventListener("mouseleave", hideTip);
  if (o.onClick) c.addEventListener("click", (ev) => { const p = nearest(ev); if (p) o.onClick(p.data); });
  return c;
}

// ------------------------------------------------------------------ routing
function parseHash() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, query] = raw.split("?");
  return { parts: path ? path.split("/").map(decodeURIComponent) : [], query: new URLSearchParams(query || "") };
}
function go(hash) { if (location.hash !== hash) location.hash = hash; else route(); }
function setNav(page) {
  const nav = page === "player" ? "players" : page;
  for (const a of document.querySelectorAll("nav a")) a.classList.toggle("active", a.dataset.nav === nav);
}
async function route() {
  const { parts, query } = parseHash();
  const page = parts[0] || "method";
  setNav(page); hideTip();
  const root = app();
  if (page === "method" && root.querySelector(".method")) { methodScroll(parts[1]); return; }
  window.scrollTo(0, 0);
  put(root, h("p", { class: "muted" }, "Loading…"));
  try {
    await boot();
    if (page === "method") await methodPage(root, parts[1]);
    else if (page === "players") playersPage(root, query);
    else if (page === "player") await playerPage(root, +parts[1], query);
    else if (page === "space") spacePage(root, query);
    else if (page === "games") await gamesPage(root, query);
    else put(root, h("p", {}, "Unknown page. ", h("a", { href: "#/" }, "Go to the start")));
  } catch (e) {
    console.error(e);
    put(root, h("div", { class: "err" }, "Could not load: " + (e && e.message ? e.message : e)));
  }
}

// ------------------------------------------------------------------ rankings
const UNIT = "points per 100 possessions on the floor, above a replacement player";
function metricList() {
  const st = S.info.stages;
  return [["tot", "Total skill value"], ["off", "Offence"], ["def", "Defence"]]
    .concat([["now", "Value from points on the possession"], ["state", "Value from the state left behind"]],
      st.off.map(([k, l]) => [k, "Offence · " + l]), st.def.map(([k, l]) => [k, "Defence · " + l]),
      [["real", "Realized credit (outcomes vs. expectation)"], ["wpa", "Wins added (realized win probability, season total)"],
       ["rapm", "RAPM (plus-minus regression, for comparison)"]]);
}
function playersPage(root, query) {
  const st = { q: query.get("q") || "", conf: query.get("conf") || "", pos: query.get("pos") || "", min: +(query.get("min") || 1500),
               metric: query.get("m") || "tot", desc: query.get("asc") !== "1", n: 100 };
  const confs = [...new Set(S.info.teams.map((t) => t[2]).filter(Boolean))].sort();
  const metrics = metricList();
  const body = h("div", {});
  const sel = (opts, val, fn) => { const s = h("select", { onchange: (e) => { fn(e.target.value); render(); } }, opts.map(([v, l]) => h("option", { value: v, selected: String(v) === String(val) }, l))); return s; };
  const bar = h("div", { class: "toolbar" },
    h("input", { type: "search", placeholder: "Search player or team", value: st.q, oninput: (e) => { st.q = e.target.value; st.n = 100; render(); } }),
    h("label", {}, "Rank by", sel(metrics, st.metric, (v) => { st.metric = v; st.desc = true; })),
    h("label", {}, "Conference", sel([["", "All"]].concat(confs.map((c) => [c, c])), st.conf, (v) => { st.conf = v; })),
    h("label", {}, "Position", sel([["", "All"], ["G", "Guard"], ["F", "Forward"], ["C", "Center"]], st.pos, (v) => { st.pos = v; })),
    h("label", {}, "Min. possessions", sel([[100, "100"], [500, "500"], [1500, "1,500"], [3000, "3,000"]], st.min, (v) => { st.min = +v; })));
  function render() {
    const q = st.q.trim().toLowerCase(), mi = S.col[st.metric];
    let rows = S.players.filter((r) => P(r, "n") >= st.min && (!st.pos || P(r, "pos") === st.pos) && (!st.conf || teamConf(P(r, "team")) === st.conf)
      && (!q || P(r, "name").toLowerCase().includes(q) || teamName(P(r, "team")).toLowerCase().includes(q)));
    rows.sort((a, b) => (st.desc ? b[mi] - a[mi] : a[mi] - b[mi]));
    const vmax = Math.max(1e-9, ...rows.slice(0, 400).map((r) => Math.abs(r[mi])));
    const label = metrics.find((m) => m[0] === st.metric)[1];
    const cls = st.metric === "def" || S.info.stages.def.some((s) => s[0] === st.metric) ? "c2" : ["real", "rapm", "wpa"].includes(st.metric) ? "cg" : "c1";
    const head = h("tr", {}, ["#", "Player", "Team", "Pos", "Poss."].map((t, i) => h("th", { class: i === 0 || i === 4 ? "num" : "" }, t)),
      h("th", { class: "num sort", title: "Click to reverse the order", onclick: () => { st.desc = !st.desc; render(); } }, label + (st.desc ? " ↓" : " ↑")),
      h("th", {}, ""), h("th", { class: "num" }, "Off."), h("th", { class: "num" }, "Def."), h("th", { class: "num" }, "Total"),
      S.info.has_sd ? h("th", { class: "num", title: "Posterior standard deviation of the total" }, "± sd") : null,
      h("th", { class: "num", title: "Part of the total that comes from points scored on the possession itself" }, "Points now"),
      h("th", { class: "num", title: "Part of the total that comes from the state the game is left in" }, "State"),
      h("th", { class: "num" }, "Realized"),
      h("th", { class: "num", title: "Realized win probability added over the season, in wins" }, "Wins added"),
      h("th", { class: "num", title: "Ridge plus-minus regression on the same games" }, "RAPM"));
    const trs = rows.slice(0, st.n).map((r, i) => h("tr", { class: "click", onclick: () => go("#/player/" + r[0]) },
      h("td", { class: "num" }, i + 1), h("td", {}, h("a", { href: "#/player/" + r[0] }, P(r, "name"))), h("td", {}, teamName(P(r, "team"))),
      h("td", {}, P(r, "pos")), h("td", { class: "num" }, int(P(r, "n"))), h("td", { class: "num" }, sgn(r[mi])),
      h("td", {}, track(r[mi], vmax, cls, st.metric === "tot" ? P(r, "sd") : null)),
      h("td", { class: "num" }, sgn(P(r, "off"))), h("td", { class: "num" }, sgn(P(r, "def"))), h("td", { class: "num" }, sgn(P(r, "tot"))),
      S.info.has_sd ? h("td", { class: "num" }, fmt(P(r, "sd"))) : null,
      h("td", { class: "num" }, sgn(P(r, "now"))), h("td", { class: "num" }, sgn(P(r, "state"))),
      h("td", { class: "num" }, sgn(P(r, "real"))), h("td", { class: "num" }, sgn(P(r, "wpa"))), h("td", { class: "num" }, sgn(P(r, "rapm")))));
    put(body, h("p", { class: "muted small" }, rows.length.toLocaleString() + " players. Values are " + UNIT + "; wins added is a season total in wins. "
        + (st.metric === "tot" && S.info.has_sd ? "The thin line on each bar spans ± 2 posterior standard deviations." : "")),
      h("div", { class: "scroll" }, h("table", {}, h("thead", {}, head), h("tbody", {}, trs))),
      rows.length > st.n ? h("p", {}, h("button", { onclick: () => { st.n += 200; render(); } }, "Show more")) : null);
  }
  put(root, h("h1", {}, "Player rankings"), bar, body);
  render();
}

// ------------------------------------------------------------------ player profile
async function playerPage(root, idx, query) {
  const row = S.byIdx.get(idx);
  if (!row) { put(root, h("p", {}, "No such player. ", h("a", { href: "#/players" }, "Back to the rankings"))); return; }
  if (P(row, "n") < S.info.min_poss_file) { put(root, h("h1", {}, P(row, "name")), h("p", { class: "muted" }, "Fewer than " + S.info.min_poss_file + " possessions on the floor: no profile is exported for this player.")); return; }
  const d = await load("player/" + idx + ".json.gz");
  const vsIdx = query.get("vs") ? +query.get("vs") : null;
  const vsRow = vsIdx !== null ? S.byIdx.get(vsIdx) : null;
  const vs = vsRow && P(vsRow, "n") >= S.info.min_poss_file ? await load("player/" + vsIdx + ".json.gz") : null;
  const info = S.info, sd = info.has_sd;
  const ranked = S.players.filter((r) => P(r, "n") >= 1500).sort((a, b) => P(b, "tot") - P(a, "tot"));
  const rank = ranked.findIndex((r) => r[0] === idx);

  const tile = (k, v, s) => h("div", { class: "tile" }, h("div", { class: "k" }, k), h("div", { class: "v" }, v), h("div", { class: "s" }, s || ""));
  const tiles = h("div", { class: "tiles" },
    tile("Total skill value", sgn(P(row, "tot")), sd ? "± " + fmt(P(row, "sd")) + " sd" + (rank >= 0 ? " · rank " + (rank + 1) + " of " + ranked.length : "") : ""),
    tile("Offence", sgn(P(row, "off")), "per 100 possessions"), tile("Defence", sgn(P(row, "def")), "per 100 possessions"),
    tile("From points now", sgn(P(row, "now")), "scored or prevented on the possession"),
    tile("From the state left behind", sgn(P(row, "state")), "what the next possession starts from"),
    tile("Realized credit", sgn(P(row, "real")), "outcomes vs. expectation"),
    P(row, "wpa") !== null ? tile("Wins added", sgn(P(row, "wpa")), "realized win probability, season") : null,
    tile("Possessions on floor", int(P(row, "n")), "offence and defence"));

  // skill by stage
  const stages = info.stages.off.map((s) => [...s, "c1"]).concat(info.stages.def.map((s) => [...s, "c2"]));
  const vmax = Math.max(0.5, ...stages.map(([k]) => Math.abs(d.skill[k][1]) + 2 * (d.skill[k][2] || 0)), ...(vs ? stages.map(([k]) => Math.abs(vs.skill[k][1])) : []));
  const bars = h("div", { class: "bars" });
  const addGroup = (title, list) => {
    bars.appendChild(h("div", { class: "grp" }, title));
    for (const [k, label, cls] of list) {
      const [season, per, s, now] = d.skill[k];
      const t = track(per, vmax, cls, s);
      t.appendChild(h("div", { class: "tick", style: { left: clamp(50 + now / vmax * 50, 0, 100) + "%" } }));
      if (vs) t.appendChild(h("div", { class: "dotm cg", style: { left: clamp(50 + vs.skill[k][1] / vmax * 50, 0, 100) + "%" } }));
      tipOn(t, () => "<b>" + label + "</b><br>" + sgn(per) + " per 100" + (s ? " (± " + fmt(s) + " sd)" : "")
        + "<br>" + sgn(now) + " from points on the possession, " + sgn(per - now) + " from the state left behind<br>" + sgn(season, 1) + " points over the season"
        + (vs ? "<br>" + P(vsRow, "name") + ": " + sgn(vs.skill[k][1]) + " per 100" : ""));
      bars.append(h("div", {}, label), t, h("div", { class: "val" }, sgn(per)));
    }
  };
  addGroup("Offence", stages.filter((s) => s[2] === "c1"));
  addGroup("Defence", stages.filter((s) => s[2] === "c2"));

  // realized by node
  const rmax = Math.max(1, ...info.real.flatMap(([k]) => d.real[k].map(Math.abs)));
  const rb = h("div", { class: "bars" });
  for (const [k, label] of info.real) {
    const [o, df] = d.real[k];
    const cell = h("div", {}, track(o, rmax, "c1"), h("div", { style: { height: "2px" } }), track(df, rmax, "c2"));
    tipOn(cell, () => "<b>" + label + "</b><br>on offence: " + sgn(o, 1) + " points<br>on defence: " + sgn(df, 1) + " points"
      + (d.wpa ? "<br>in wins: " + sgn(d.wpa[k][0], 2) + " on offence, " + sgn(d.wpa[k][1], 2) + " on defence" : ""));
    rb.append(h("div", {}, label), cell, h("div", { class: "val" }, sgn(o + df, 1)));
  }

  // court
  const state = { view: query.get("view") || "F_tend", kind: query.get("kind") || "surf" };
  const mask = info.court.n_shots.map((n) => n >= 20);
  const courts = h("div", { class: "courts" });
  const surfSel = h("select", { onchange: (e) => { state.view = e.target.value; drawAll(); } }, info.surfaces.map(([k, l]) => h("option", { value: k, selected: k === state.view }, l)));
  const kindSel = h("select", { onchange: (e) => { state.kind = e.target.value; surfSel.disabled = state.kind === "shots"; drawAll(); } },
    [["surf", "Fitted surface"], ["maps", "Where the value comes from"], ["shots", "Shot chart"]].map(([v, l]) => h("option", { value: v, selected: v === state.kind }, l)));
  function drawAll() {
    const sets = [[d, row]].concat(vs ? [[vs, vsRow]] : []);
    const meta = info.surfaces.find((s) => s[0] === state.view);
    let mode = "div", vmax = 1, note = "", lo = "", hi = "", vals, tipFn;
    if (state.kind === "shots") {
      mode = "seq"; vmax = Math.max(1, ...sets.map(([x]) => quantile(x.att, 0.98)));
      lo = "0"; hi = vmax + "+ attempts"; note = "colour = attempts from that spot";
      vals = (x) => x.att;
      tipFn = (x, b) => x.att[b.i] ? "<b>" + x.att[b.i] + " attempts</b>, " + x.made[b.i] + " made (" + Math.round(100 * x.made[b.i] / x.att[b.i]) + "%)<br>league from here: " + Math.round(100 * info.court.make[b.i]) + "% unblocked" : "no attempts";
    } else if (state.kind === "maps") {
      vmax = Math.max(1, ...sets.map(([x]) => quantile(x.maps[state.view], 0.98)));
      lo = "−" + (vmax / 100).toFixed(1); hi = "+" + (vmax / 100).toFixed(1) + " pts"; note = "season points above replacement, by shot location";
      vals = (x) => x.maps[state.view];
      tipFn = (x, b) => "<b>" + sgn(x.maps[state.view][b.i] / 100) + " points</b> over the season<br>from " + meta[1].toLowerCase() + " on shots here";
    } else {
      vmax = Math.max(20, ...sets.map(([x]) => quantile(x.surf[state.view].filter((_, i) => mask[i]), 0.98)));
      lo = "−" + (vmax / 100).toFixed(1); hi = "+" + (vmax / 100).toFixed(1); note = meta[3];
      vals = (x) => x.surf[state.view];
      tipFn = (x, b) => "<b>" + sgn(x.surf[state.view][b.i] / 100) + "</b> " + meta[3];
    }
    put(courts, sets.map(([x, r]) => {
      const c = courtCanvas(440);
      drawCourt(c, vals(x), { mode, vmax, mask: state.kind === "shots" ? null : mask });
      tipOn(c, (ev) => { const b = courtBin(c, ev); return (state.kind !== "shots" && !mask[b.i] ? "too few shots league-wide to show" : tipFn(x, b)) + "<br><span style='opacity:.7'>" + b.ft[0] + " ft out, " + b.ft[1] + " ft off centre</span>"; });
      return h("div", {}, vs ? h("div", { class: "small muted", style: { marginBottom: "4px" } }, P(r, "name")) : null, c);
    }));
    put(rampBox, ramp(mode, lo, hi, note));
  }
  const rampBox = h("div", {});
  surfSel.disabled = state.kind === "shots";

  // comparison picker
  const cmp = h("input", { type: "search", placeholder: "Compare with…", list: "cmp-list", value: vsRow ? P(vsRow, "name") : "" });
  const dl = h("datalist", { id: "cmp-list" });
  cmp.addEventListener("input", () => {
    const q = cmp.value.trim().toLowerCase();
    if (q.length < 2) return;
    const hit = S.players.filter((r) => P(r, "n") >= S.info.min_poss_file && P(r, "name").toLowerCase().includes(q)).slice(0, 12);
    put(dl, hit.map((r) => h("option", { value: P(r, "name") + " — " + teamName(P(r, "team")), "data-idx": r[0] })));
    const exact = hit.find((r) => (P(r, "name") + " — " + teamName(P(r, "team"))) === cmp.value);
    if (exact) go("#/player/" + idx + "?vs=" + exact[0]);
  });

  put(root,
    h("h1", {}, P(row, "name")),
    h("div", { class: "muted" }, [teamName(P(row, "team")), teamConf(P(row, "team")), P(row, "pos") && ({ G: "Guard", F: "Forward", C: "Center" })[P(row, "pos")],
      P(row, "height") ? Math.floor(P(row, "height") / 12) + "′" + Math.round(P(row, "height") % 12) + "″" : null].filter(Boolean).join(" · ")),
    tiles,
    h("div", { class: "toolbar" }, cmp, dl, vs ? h("a", { href: "#/player/" + idx }, "Clear comparison") : null,
      vs ? h("span", { class: "legend" }, h("span", {}, h("i", { class: "cg", style: { borderRadius: "50%" } }), P(vsRow, "name"))) : null),
    h("div", { class: "two" },
      h("div", {},
        h("div", { class: "card" }, h("h3", { style: { marginTop: 0 } }, "Skill value by stage"),
          h("div", { class: "muted small" }, UNIT + (sd ? ". Thin line: ± 2 posterior sd." : ".")),
          h("div", { class: "legend" }, h("span", {}, h("i", { class: "c1" }), "Offence"), h("span", {}, h("i", { class: "c2" }), "Defence"),
            h("span", {}, h("i", { class: "tickkey" }), "Part from points on the possession; the rest of the bar is the state left behind")), bars),
        h("div", { class: "card" }, h("h3", { style: { marginTop: 0 } }, "Realized credit by node"),
          h("div", { class: "muted small" }, "Season points: how the possessions he was involved in turned out against what the model expected at each step. Mostly outcome noise over one season; read it next to the skill value, not instead of it."),
          h("div", { class: "legend" }, h("span", {}, h("i", { class: "c1" }), "On offence"), h("span", {}, h("i", { class: "c2" }), "On defence")), rb)),
      h("div", {},
        h("div", { class: "card" }, h("h3", { style: { marginTop: 0 } }, "On the court"),
          h("div", { class: "toolbar" }, kindSel, surfSel), courts, rampBox,
          h("p", { class: "muted small" }, "Basket at the bottom. Fitted surfaces are differences from the possession-weighted average player; bins with fewer than 20 league shots are left blank.")))));
  drawAll();
}

// ------------------------------------------------------------------ player space
function spacePage(root, query) {
  const st = { min: +(query.get("min") || 1500), q: "", show: { G: true, F: true, C: true } };
  const box = h("div", {});
  const colOf = { G: "--series-1", F: "--series-2", C: "--series-3" };
  function render() {
    const q = st.q.trim().toLowerCase();
    const rows = S.players.filter((r) => P(r, "n") >= st.min && st.show[P(r, "pos")]);
    const pts = rows.map((r) => ({ x: P(r, "off"), y: P(r, "def"), c: colOf[P(r, "pos")], r: 3,
      hi: q.length > 1 && P(r, "name").toLowerCase().includes(q), data: r }));
    pts.sort((a, b) => (a.hi ? 1 : 0) - (b.hi ? 1 : 0));
    const ext = (k) => { const v = rows.map((r) => P(r, k)).sort((a, b) => a - b); const a = v[Math.floor(0.002 * v.length)] || -1, b = v[Math.ceil(0.998 * v.length) - 1] || 1; const p = 0.08 * (b - a || 1); return [Math.floor((a - p) * 2) / 2, Math.ceil((b + p) * 2) / 2]; };
    const xr = ext("off"), yr = ext("def");
    const c = scatter(pts, { xr, yr, width: 1320, height: 720, xlabel: "Offensive skill value (points per 100 possessions on the floor)", ylabel: "Defensive skill value",
      refs: [[0, yr[0], 0, yr[1]], [xr[0], 0, xr[1], 0]],
      onHover: (r) => "<b>" + P(r, "name") + "</b> · " + teamName(P(r, "team")) + "<br>offence " + sgn(P(r, "off")) + " · defence " + sgn(P(r, "def")) + " · total " + sgn(P(r, "tot")) + "<br>" + int(P(r, "n")) + " possessions",
      onClick: (r) => go("#/player/" + r[0]) });
    put(box, c, h("p", { class: "muted small" }, rows.length.toLocaleString() + " players. Dashed lines mark replacement level on each side of the ball. Click a dot for the profile."));
  }
  const leg = h("div", { class: "legend" }, [["G", "Guards", "c1"], ["F", "Forwards", "c2"], ["C", "Centers", "c3"]].map(([k, l, cls]) =>
    h("label", {}, h("input", { type: "checkbox", checked: true, onchange: (e) => { st.show[k] = e.target.checked; render(); } }), h("i", { class: cls, style: { borderRadius: "50%" } }), l)));
  put(root, h("h1", {}, "Player space"),
    h("p", { class: "muted" }, "Each dot is a player, placed by the two halves of his skill value."),
    h("div", { class: "toolbar" },
      h("input", { type: "search", placeholder: "Highlight a player", oninput: (e) => { st.q = e.target.value; render(); } }),
      h("label", {}, "Min. possessions", h("select", { onchange: (e) => { st.min = +e.target.value; render(); } },
        [500, 1500, 3000].map((v) => h("option", { value: v, selected: v === st.min }, v.toLocaleString())))), leg), box);
  render();
}

// ------------------------------------------------------------------ game ledger
async function gamesPage(root, query) {
  const g = await load("games.json.gz");
  const c = Object.fromEntries(g.cols.map((k, i) => [k, i]));
  const G = (r, k) => r[c[k]];
  const realized = (r) => G(r, "l1") + G(r, "shot") + G(r, "block") + G(r, "make") + G(r, "ftk") + G(r, "final");
  const expected = (r) => G(r, "skill") + G(r, "system") + G(r, "game_state");
  const st = { team: query.get("team") || "", n: 60 };
  const teamOpts = [...S.teams.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name));
  const body = h("div", {});
  const corr = (rows) => { const x = rows.map(expected), y = rows.map((r) => G(r, "margin")); const mx = x.reduce((a, b) => a + b, 0) / x.length, my = y.reduce((a, b) => a + b, 0) / y.length; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; } return sxy / Math.sqrt(sxx * syy); };
  const held = g.rows.filter((r) => G(r, "holdout")), train = g.rows.filter((r) => !G(r, "holdout"));
  const pts = train.map((r) => ({ x: expected(r), y: G(r, "margin"), c: "--series-1", r: 2.2, data: r }))
    .concat(held.map((r) => ({ x: expected(r), y: G(r, "margin"), c: "--series-2", r: 3, data: r })));
  const name = (r) => teamName(G(r, "team_a")) + " vs " + teamName(G(r, "team_b"));
  const plot = scatter(pts, { xr: [-50, 50], yr: [-60, 60], width: 660, height: 470, alpha: 0.5, refs: [[-50, -50, 50, 50]],
    xlabel: "Expected margin (skill + system + game state)", ylabel: "Actual margin",
    onHover: (r) => "<b>" + name(r) + "</b> · " + G(r, "date") + "<br>actual " + sgn(G(r, "margin"), 0) + " · expected " + sgn(expected(r), 1) + (G(r, "holdout") ? "<br>held out of the fit" : "") });
  function render() {
    const rows = g.rows.filter((r) => !st.team || String(G(r, "team_a")) === st.team || String(G(r, "team_b")) === st.team)
      .sort((a, b) => String(G(b, "date")).localeCompare(String(G(a, "date"))));
    const flip = (r) => (st.team && String(G(r, "team_b")) === st.team ? -1 : 1);
    const head = h("tr", {}, ["Date", st.team ? "Opponent" : "Game"].map((t) => h("th", {}, t)),
      ["Margin", "Skill", "System", "Game state", "Realized", "Boundary"].map((t) => h("th", { class: "num" }, t)), h("th", {}, "Expected → actual"),
      h("th", { class: "num", title: "Win probability at the opening tip, from the whole-game recursion" }, "Win prob. at tip"), h("th", {}, "Result"));
    const trs = rows.slice(0, st.n).map((r) => {
      const f = flip(r), ex = f * expected(r), ac = f * G(r, "margin"), sc = 45;
      const t = h("div", { class: "track" }, h("div", { class: "zero", style: { left: "50%" } }));
      const px = (v) => clamp(50 + v / sc * 50, 0, 100);
      t.appendChild(h("div", { class: "link", style: { left: Math.min(px(ex), px(ac)) + "%", width: Math.abs(px(ac) - px(ex)) + "%" } }));
      t.appendChild(h("div", { class: "dotm cg", style: { left: px(ex) + "%" } }));
      t.appendChild(h("div", { class: "dotm c1", style: { left: px(ac) + "%" } }));
      tipOn(t, () => "expected " + sgn(ex, 1) + " → actual " + sgn(ac, 0));
      const opp = st.team ? teamName(f === 1 ? G(r, "team_b") : G(r, "team_a")) : name(r);
      return h("tr", {}, h("td", {}, G(r, "date") + (G(r, "holdout") ? " *" : "")), h("td", {}, opp), h("td", { class: "num" }, sgn(ac, 0)),
        ["skill", "system", "game_state"].map((k) => h("td", { class: "num" }, sgn(f * G(r, k), 1))),
        h("td", { class: "num" }, sgn(f * realized(r), 1)), h("td", { class: "num" }, sgn(f * G(r, "boundary"), 1)), h("td", {}, t),
        h("td", { class: "num" }, G(r, "wp_pre") === null ? "–" : Math.round(100 * (f === 1 ? G(r, "wp_pre") : 1 - G(r, "wp_pre"))) + "%"),
        h("td", {}, G(r, "result") === null ? "" : (f === 1 ? G(r, "result") : 1 - G(r, "result")) > 0.5 ? "Won" : "Lost"));
    });
    put(body, h("div", { class: "scroll" }, h("table", {}, h("thead", {}, head), h("tbody", {}, trs))),
      rows.length > st.n ? h("p", {}, h("button", { onclick: () => { st.n += 200; render(); } }, "Show more")) : null,
      h("p", { class: "muted small" }, "Margins are from the " + (st.team ? "selected team's" : "first-named team's") + " side. * = game held out of the fit. Each row adds up exactly: margin = skill + system + game state + realized + boundary."));
  }
  put(root, h("h1", {}, "Game ledger"),
    h("p", { class: "muted" }, "Every final margin split into what the model expected and what happened. Skill is the ten players on the floor against replacement players; system is the same matchup with all ten at replacement level (home court and position mix); game state is score and clock; realized is the sum of the per-possession surprises; boundary is the small value carried across lineup changes."),
    h("div", { class: "two" },
      h("div", {}, plot, h("div", { class: "legend" }, h("span", {}, h("i", { class: "c1", style: { borderRadius: "50%" } }), "Games used in the fit (" + int(train.length) + ", r = " + fmt(corr(train)) + ")"),
        h("span", {}, h("i", { class: "c2", style: { borderRadius: "50%" } }), "Held-out games (" + int(held.length) + ", r = " + fmt(corr(held)) + ")"))),
      h("div", { class: "card" }, h("h3", { style: { marginTop: 0 } }, "How to read it"),
        h("p", {}, "The expected margin uses the lineups that were actually on the floor, so it is a description of the game, not a pre-game forecast. Dots on the dashed line are games that went as the model's matchups implied."),
        h("p", { class: "muted small" }, "Largest per-game error in the identity: " + Number(S.info.checks.ledger_game_max_abs_residual).toExponential(1) + " points."))),
    h("div", { class: "toolbar" }, h("label", {}, "Team", h("select", { onchange: (e) => { st.team = e.target.value; st.n = 60; render(); } },
      h("option", { value: "" }, "All games"), teamOpts.map(([i, t]) => h("option", { value: i, selected: String(i) === st.team }, t.name))))), body);
  render();
}

// ------------------------------------------------------------------ method page
function methodScroll(id) { const el = id && document.getElementById(id); if (el) el.scrollIntoView(); else window.scrollTo(0, 0); }
function pick(obj, path) { return path.split(".").reduce((o, k) => (o === null || o === undefined ? o : o[k]), obj); }
async function methodPage(root, section) {
  const r = await fetch("method.html");
  if (!r.ok) throw new Error("HTTP " + r.status);
  const art = h("div", { class: "article", html: await r.text() });
  const info = S.info;
  for (const el of art.querySelectorAll("[data-fill]")) {
    const v = pick(info, el.dataset.fill), f = el.dataset.fmt;
    el.textContent = v === null || v === undefined ? "–" : f === "int" ? int(v) : f === "exp" ? Number(v).toExponential(1)
      : f === "pct" ? Math.round(100 * v) + "%" : f ? Number(v).toFixed(+f).replace("-", "−") : String(v);
  }
  const fill = (name, node) => { const el = art.querySelector('[data-chart="' + name + '"]'); if (el && node) put(el, node); };

  // held-out log-likelihood
  const SITE = { l1: "Possession outcome", shot: "Shooter and location", block: "Blocked", make: "Made", and1: "And-1", assist: "Assisted",
    reb: "Offence keeps the ball", stealer: "Who stole it", to_actor: "Who lost it", blocker: "Who blocked it", assister: "Who assisted",
    oreb_actor: "Offensive rebounder", dreb_actor: "Defensive rebounder", ft_makes: "Free throws made", ft_drawer: "Who shoots the FTs",
    ft_fouler: "Who fouled", ft_reb: "FT rebound", ft_oreb_actor: "FT off. rebounder", ft_dreb_actor: "FT def. rebounder", and1_fouler: "And-1 fouler", and1_ft: "And-1 free throw" };
  const cmp = info.heldout_compare ? Object.fromEntries(info.heldout_compare.map((x) => [x.site, x])) : null;
  const bits = (a, b) => (a - b) / Math.LN2;
  const gmax = Math.max(...info.heldout.map((x) => Math.abs(bits(x.model, x.baseline))));
  fill("heldout", h("div", { class: "scroll" }, h("table", {},
    h("thead", {}, h("tr", {}, h("th", {}, "Model term"), h("th", { class: "num" }, "Held-out obs."), h("th", { class: "num" }, "Gain over rates"), h("th", {}, ""),
      h("th", { class: "num" }, "of which players"),
      cmp ? h("th", { class: "num", title: "Thousandths of a bit per observation" }, info.compare_label || "Against the other fit") : null)),
    h("tbody", {}, info.heldout.map((x) => h("tr", {}, h("td", {}, SITE[x.site] || x.site), h("td", { class: "num" }, int(x.n)),
      h("td", { class: "num" }, sgn(bits(x.model, x.baseline), 3)), h("td", {}, track(bits(x.model, x.baseline), gmax, "c1")),
      h("td", { class: "num" }, sgn(bits(x.model, x.no_players), 3)),
      cmp ? h("td", { class: "num" }, cmp[x.site] && cmp[x.site].n === x.n ? sgn(bits(x.model, cmp[x.site].model) * 1000, 2) : "–") : null))))));

  // calibration by decile
  const dec = pick(info, "checks.calibration.heldout_points_by_expected_decile") || [];
  if (dec.length) {
    const lo = Math.min(...dec.map((d) => Math.min(d.expected, d.actual))) - 0.05, hi = Math.max(...dec.map((d) => Math.max(d.expected, d.actual))) + 0.05;
    fill("calibration", scatter(dec.map((d) => ({ x: d.expected, y: d.actual, c: "--series-1", r: 5, hi: false, data: d })),
      { xr: [Math.floor(lo * 10) / 10, Math.ceil(hi * 10) / 10], yr: [Math.floor(lo * 10) / 10, Math.ceil(hi * 10) / 10], width: 560, height: 380, alpha: 1,
        refs: [[lo, lo, hi, hi]], xlabel: "Expected points per possession (tenths of held-out possessions)", ylabel: "Actual points per possession",
        onHover: (d) => "expected " + fmt(d.expected, 3) + " · actual " + fmt(d.actual, 3) + "<br>" + int(d.n) + " possessions" }));
  }
  // how a possession starts: points scored from each start, actual and expected, and its Bellman value
  const hs = pick(info, "checks.calibration.mean_h_offence_by_start_state"), ps = pick(info, "checks.calibration.points_by_start_state");
  if (hs && ps) {
    const lab = { period_start: "Start of a period", dead_ball: "Dead ball, after the opponent scored", dead_ball_turnover: "Dead-ball turnover", live_ball_steal: "Live-ball steal", defensive_rebound: "Defensive rebound", offensive_rebound: "Offensive rebound" };
    const base = hs.dead_ball, keys = Object.keys(hs).sort((a, b) => ps[b].actual_heldout - ps[a].actual_heldout);
    const m = Math.max(0.01, ...keys.map((k) => Math.abs(hs[k] - base)));
    fill("startstates", h("div", { class: "scroll" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "The possession starts from"), h("th", { class: "num" }, "Possessions"),
        h("th", { class: "num", title: "Held-out games" }, "Points scored"), h("th", { class: "num", title: "Held-out games" }, "Model expected"),
        h("th", { class: "num" }, "Value of the start"), h("th", {}, ""))),
      h("tbody", {}, keys.map((k) => h("tr", {}, h("td", {}, lab[k] || k), h("td", { class: "num" }, int(ps[k].n)),
        h("td", { class: "num" }, fmt(ps[k].actual_heldout, 3)), h("td", { class: "num" }, fmt(ps[k].expected_heldout, 3)),
        h("td", { class: "num" }, sgn(hs[k] - base, 3)), h("td", {}, track(hs[k] - base, m, "c1"))))))));
  }
  // what each way of ending a possession is worth: the points, and the state the game is left in
  const en = pick(info, "checks.endings");
  if (en) {
    const lab = { made_three: "Made three", made_two: "Made two", ft_trip: "Trip to the line", miss_off_rebound: "Miss, offence rebounds", miss_def_rebound: "Miss, defence rebounds",
      blocked: "Shot blocked", dead_ball_turnover: "Dead-ball turnover", live_ball_steal: "Live-ball steal" };
    const base = en.made_two.next_state;          // reference: the opponent takes the ball out after a made basket
    const rows = Object.keys(lab).filter((k) => en[k]).map((k) => ({ k, pts: en[k].points, st: en[k].next_state - base, n: en[k].n }));
    rows.sort((a, b) => (b.pts + b.st) - (a.pts + a.st));
    const m = Math.max(...rows.map((r) => Math.max(Math.abs(r.pts), Math.abs(r.st), Math.abs(r.pts + r.st))));
    fill("endings", h("div", { class: "scroll" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "The possession ends with"), h("th", { class: "num" }, "Points"), h("th", {}, ""),
        h("th", { class: "num" }, "State left behind"), h("th", {}, ""), h("th", { class: "num" }, "Together"))),
      h("tbody", {}, rows.map((r) => h("tr", {}, h("td", {}, lab[r.k]), h("td", { class: "num" }, fmt(r.pts, 2)), h("td", {}, track(r.pts, m, "c1")),
        h("td", { class: "num" }, sgn(r.st, 2)), h("td", {}, track(r.st, m, "c2")), h("td", { class: "num" }, sgn(r.pts + r.st, 2))))))));
  }
  // where skill value comes from, stage by stage
  const vs = info.value_split;
  if (vs) {
    const lab = Object.fromEntries(info.stages.off.concat(info.stages.def));
    const m = Math.max(...vs.stages.map((x) => x[1] + x[2]));
    const b = h("div", { class: "bars", style: { maxWidth: "640px" } });
    for (const [k, now, state] of vs.stages) {
      const t = h("div", { class: "track" },
        h("div", { class: "bar c1", style: { left: "0", width: "calc(" + (now / m * 100) + "% - 1px)" } }),
        h("div", { class: "bar c2 r", style: { left: "calc(" + (now / m * 100) + "% + 1px)", width: (state / m * 100) + "%" } }));
      tipOn(t, () => "<b>" + lab[k] + "</b><br>points on the possession: " + fmt(now, 2) + "<br>state left behind: " + fmt(state, 2) + "<br>(average size per player, per 100 possessions)");
      b.append(h("div", {}, lab[k]), t, h("div", { class: "val" }, Math.round(100 * state / (now + state)) + "% state"));
    }
    fill("split", h("div", {}, h("div", { class: "legend" }, h("span", {}, h("i", { class: "c1" }), "Points on the possession"), h("span", {}, h("i", { class: "c2" }), "State left behind")), b));
  }
  // the whole game: one start carried forward, the same play at different moments, in-game test
  const wp = info.wp;
  if (wp) {
    const cf = wp.carry_forward.steal_vs_dead_turnover, m = Math.max(...cf.map(Math.abs));
    const b = h("div", { class: "bars", style: { maxWidth: "600px" } });
    cf.forEach((v, k) => b.append(h("div", {}, k === 0 ? "The possession it starts" : k === 1 ? "The opponent's next" : "Possession +" + k), track(v, m, "c1"), h("div", { class: "val" }, sgn(v, 3))));
    b.append(h("div", { style: { fontWeight: "600" } }, "Total over these ten"), h("div", {}), h("div", { class: "val", style: { fontWeight: "600" } }, sgn(cf.reduce((x, y) => x + y, 0), 3)));
    fill("carry", b);
    const pc = (x) => sgn(100 * x, 1);
    fill("moments", h("div", { class: "scroll" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "When"), h("th", { class: "num", title: "Win probability of the team with the ball, starting from a dead ball" }, "Win prob."),
        h("th", { class: "num" }, "Live-ball steal, not a dead-ball turnover"), h("th", { class: "num" }, "Offensive rebound, not a defensive one"), h("th", { class: "num" }, "Made two, not a miss the defence rebounds"))),
      h("tbody", {}, wp.same_event_different_moments.map((x) => h("tr", {}, h("td", {}, x.moment), h("td", { class: "num" }, Math.round(100 * x.win_prob) + "%"),
        h("td", { class: "num" }, pc(x.steal_vs_dead_turnover)), h("td", { class: "num" }, pc(x.off_reb_vs_def_reb)), h("td", { class: "num" }, pc(x.made_two_vs_missed))))))));
    const t = wp.in_game_test, ph = [["all", "All possessions"], ["first_half", "First half"], ["second_half_before_5min", "Second half to 5:00"], ["last_5_minutes", "5:00 to 1:00"], ["last_minute", "Last minute"]];
    const mods = [["score_clock", "Score, clock and home court"], ["rapm", "… plus RAPM team strength"], ["bellman_strength", "… plus Bellman matchup values instead"], ["chain", "Whole-game chain (this model)"]];
    fill("ingame", h("div", { class: "scroll" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Win probability from"), ph.map(([k, l]) => h("th", { class: "num", title: int(t.phase_n[k]) + " possessions" }, l)))),
      h("tbody", {}, mods.map(([k, l]) => h("tr", {}, h("td", {}, l), ph.map(([q]) => h("td", { class: "num" }, fmt(t.models[k][q].logloss, 3)))))))));
    const rel = t.reliability;
    fill("reliability", scatter(rel.map((d) => ({ x: d.predicted, y: d.won, c: "--series-1", r: 5, data: d })),
      { xr: [0, 1], yr: [0, 1], width: 560, height: 380, alpha: 1, refs: [[0, 0, 1, 1]], xlabel: "Win probability given by the chain (tenths of held-out possessions)", ylabel: "Share of those the team went on to win",
        onHover: (d) => "predicted " + Math.round(100 * d.predicted) + "% · won " + Math.round(100 * d.won) + "%<br>" + int(d.n) + " possessions" }));
  }
  // momentum beyond the model's state
  const mo = info.momentum;
  if (mo) {
    const z = (b, se) => sgn(b, 4) + " ± " + fmt(se, 4);
    fill("momentum", h("div", { class: "scroll" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Decay of the run, λ"), h("th", { class: "num", title: "Standard deviation of the run variable, in points" }, "Typical run"),
        h("th", { class: "num" }, "Before the model"), h("th", { class: "num" }, "After the model"))),
      h("tbody", {}, mo.overall.map((r) => h("tr", {}, h("td", {}, r.lam === 0 ? "0 (last possession only)" : fmt(r.lam, 2)), h("td", { class: "num" }, fmt(r.sd_run, 1)),
        h("td", { class: "num" }, z(r.raw, r.raw_se)), h("td", { class: "num" }, z(r.after_model, r.after_model_se))))))));
    const j = mo.lambdas.indexOf(0.7), lab = { period_start: "Start of a period", dead_ball: "Dead ball", dead_ball_turnover: "Dead-ball turnover", live_ball_steal: "Live-ball steal", defensive_rebound: "Defensive rebound", offensive_rebound: "Offensive rebound" };
    fill("momentum-states", h("div", { class: "scroll" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "The possession starts from"), h("th", { class: "num" }, "Possessions"), h("th", { class: "num" }, "Slope after the model (λ = 0.7)"))),
      h("tbody", {}, Object.entries(mo.by_start_state).map(([k, rows]) => h("tr", {}, h("td", {}, lab[k] || k), h("td", { class: "num" }, int(rows[j].n)), h("td", { class: "num" }, z(rows[j].after_model, rows[j].after_model_se))))))));
  }
  // RAPM against skill value, player by player
  if (info.rapm) {
    const rows = S.players.filter((r) => P(r, "n") >= 1500 && P(r, "rapm") !== null);
    const ext = (k) => { const v = rows.map((r) => P(r, k)); return [Math.floor(Math.min(...v)), Math.ceil(Math.max(...v))]; };
    fill("rapm", scatter(rows.map((r) => ({ x: P(r, "rapm"), y: P(r, "tot"), c: "--series-1", r: 2.6, data: r })),
      { xr: ext("rapm"), yr: ext("tot"), width: 560, height: 400, alpha: 0.5, refs: [[ext("rapm")[0], 0, ext("rapm")[1], 0], [0, ext("tot")[0], 0, ext("tot")[1]]],
        xlabel: "RAPM (points per 100 possessions on the floor)", ylabel: "Skill value",
        onHover: (r) => "<b>" + P(r, "name") + "</b> · " + teamName(P(r, "team")) + "<br>skill value " + sgn(P(r, "tot")) + " · RAPM " + sgn(P(r, "rapm")),
        onClick: (r) => go("#/player/" + r[0]) }));
    const ho = info.rapm.heldout, line = (label, x) => h("tr", {}, h("td", {}, label), h("td", { class: "num" }, fmt(x.corr, 3)), h("td", { class: "num" }, fmt(x.rmse, 2)), h("td", { class: "num" }, fmt(x.slope, 2)));
    fill("rapm-heldout", h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "Expected margin from"), h("th", { class: "num" }, "Correlation"), h("th", { class: "num" }, "RMSE (points)"), h("th", { class: "num", title: "Slope of actual on expected margin; 1 is ideal" }, "Slope"))),
      h("tbody", {}, line("RAPM: lineups and home court", ho.rapm), line("Bellman matchup values (skill + system)", ho.matchup), line("… plus score and clock", ho.expected))));
  }
  // team rating vs SRS
  const tp = info.teams.filter((t) => t[3] !== null).map((t) => ({ x: t[3], y: t[4], c: "--series-1", r: 3.5, data: t }));
  if (tp.length) fill("srs", scatter(tp, { xr: [-30, 30], yr: [Math.floor(Math.min(...tp.map((p) => p.y)) - 1), Math.ceil(Math.max(...tp.map((p) => p.y)) + 1)], width: 560, height: 380, alpha: 0.7,
    xlabel: "Simple Rating System (points per game, schedule-adjusted)", ylabel: "Model net points per 100 possessions",
    onHover: (t) => "<b>" + t[1] + "</b> · " + t[2] + "<br>SRS " + sgn(t[3], 1) + " · model " + sgn(t[4], 2) }));
  // fitted scales
  const sc = info.scales || {};
  const show = (v) => !Array.isArray(v) ? fmt(v, 2) : v.length <= 5 ? v.map((x) => sgn(x, 2)).join(", ")
    : fmt(Math.min(...v), 2) + " to " + fmt(Math.max(...v), 2) + " (median " + fmt([...v].sort((a, b) => a - b)[Math.floor(v.length / 2)], 2) + ")";
  const row = (k, label) => sc[k] === undefined ? null : h("tr", {}, h("td", {}, label), h("td", { class: "num" }, show(sc[k])));
  fill("scales", h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "Quantity"), h("th", { class: "num" }, "Fitted value"))), h("tbody", {},
    row("sig_off", "Offence family field, amplitude"), row("ell_off", "… lengthscale (court half-width = 1)"),
    row("sig_def", "Defence family field, amplitude"), row("ell_def", "… lengthscale"),
    row("sig_reb", "Rebounding family field, amplitude"), row("ell_reb", "… lengthscale"),
    row("sig_make", "Finishing: own field, amplitude"), row("sig_contest", "Contest: own field, amplitude"),
    row("sig_block", "Block: own field, amplitude"), row("sig_dreb", "Def. rebounding: own field, amplitude"),
    row("kappa", "Sharing loadings κ (finishing, contest, block, def. rebounding)"),
    row("psi", "Per-skill player scale ψ (21 skills)"))));

  const toc = h("div", { class: "toc" }, h("div", {}, "Contents"),
    [...art.querySelectorAll("h2[id]")].map((el) => h("a", { href: "#/method/" + el.id }, el.textContent)));
  put(root, h("div", { class: "method" }, toc, art));
  if (section) methodScroll(section);
}

window.addEventListener("hashchange", route);
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", route);
route();
