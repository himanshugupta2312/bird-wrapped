const { parent, length, species } = window.BIRDS;
const N = parent.length;
const $ = id => document.getElementById(id);

// ---------- Tree layout on a sphere. A parent always has a smaller index than its children. ----------
const depth = new Float64Array(N), kids = Array.from({ length: N }, () => []);
for (let i = 1; i < N; i++) { depth[i] = depth[parent[i]] + length[i]; kids[parent[i]].push(i); }
const maxDepth = depth.reduce((a, b) => Math.max(a, b), 0);
const first = new Int32Array(N), last = new Int32Array(N), count = new Int32Array(N);
let tips = 0;
for (let i = 0; i < N; i++) if (!kids[i].length) { first[i] = last[i] = tips++; count[i] = 1; }
for (let i = N - 1; i > 0; i--) count[parent[i]] += count[i];
for (let i = N - 1; i >= 0; i--) if (kids[i].length) {
  first[i] = Math.min(...kids[i].map(k => first[k]));
  last[i] = Math.max(...kids[i].map(k => last[k]));
}
// Each clade gets a patch of the sphere sized by its species count.
// Patches are rectangles in (angle, height), which have equal area on a sphere.
const dir = new Array(N);
const box = [[0, 2 * Math.PI, -0.96, 0.96]];
for (let i = 0; i < N; i++) {
  const [a0, a1, z0, z1] = box[i];
  const a = (a0 + a1) / 2, z = (z0 + z1) / 2, r = Math.sqrt(1 - z * z);
  dir[i] = [r * Math.cos(a), z, r * Math.sin(a)];
  const wide = (a1 - a0) * Math.sqrt(1 - z * z) > (z1 - z0) / Math.sqrt(1 - z * z);
  let from = 0;
  for (const k of kids[i]) {
    const to = from + count[k] / count[i];
    box[k] = wide ? [a0 + (a1 - a0) * from, a0 + (a1 - a0) * to, z0, z1]
                  : [a0, a1, z0 + (z1 - z0) * from, z0 + (z1 - z0) * to];
    from = to;
  }
}
const radius = i => kids[i].length ? depth[i] / maxDepth : 1;
const at = (d, r) => [d[0] * r, d[1] * r, d[2] * r];
const norm = v => { const l = Math.hypot(...v) || 1; return at(v, 1 / l); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// ---------- Species and groups ----------
const birds = species.map(([node, sci, name, order, fam, art, mass, habitat, migration, iucn]) => ({
  art, mass, habitat, migration, iucn, seen_: null,
  node, sci, name, order, fam: fam.replace(/ \(.*/, ""), famName: (fam.match(/\((.*)\)/) || [, fam])[1],
  pos: dir[node], seen: false,
}));
function group(key, label) {
  const map = new Map();
  for (const b of birds) {
    if (!map.has(b[key])) map.set(b[key], { id: b[key], name: label(b), list: [] });
    map.get(b[key]).list.push(b);
  }
  for (const g of map.values()) {
    g.pos = norm(g.list.reduce((s, b) => [s[0] + b.pos[0], s[1] + b.pos[1], s[2] + b.pos[2]], [0, 0, 0]));
    g.spread = Math.max(...g.list.map(b => Math.acos(Math.min(1, dot(b.pos, g.pos)))));
    const t = g.list.map(b => first[b.node]);
    g.range = [Math.min(...t), Math.max(...t)];
  }
  return map;
}
const orders = group("order", b => b.order);
const families = group("fam", b => b.famName);

// ---------- Geometry: an arc at the parent's age, then a straight run outwards ----------
const lineData = [], nodeOfVertex = [];
const push = (i, p) => { lineData.push(p[0], p[1], p[2]); nodeOfVertex.push(i); };
for (let i = 1; i < N; i++) {
  const p = parent[i], r = radius(p);
  const angle = Math.acos(Math.max(-1, Math.min(1, dot(dir[p], dir[i]))));
  const steps = Math.max(1, Math.ceil(angle * r / 0.05));
  let prev = at(dir[p], r);
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const next = at(norm([0, 1, 2].map(k => dir[p][k] * (1 - t) + dir[i][k] * t)), r);
    push(i, prev); push(i, next); prev = next;
  }
  push(i, prev); push(i, at(dir[i], radius(i)));
}
const lineCount = nodeOfVertex.length;
for (const b of birds) push(b.node, b.pos);

// ---------- WebGL ----------
const glc = $("gl"), gl = glc.getContext("webgl", { preserveDrawingBuffer: true, antialias: true });
const labels = $("labels"), g2 = labels.getContext("2d");
if (!gl) $("error").textContent = "This page needs WebGL, which this browser has turned off.";

const prog = gl.createProgram();
for (const [type, src] of [[gl.VERTEX_SHADER, `
  attribute vec3 p; attribute vec2 range; attribute float seen;
  uniform mat3 rot; uniform vec2 scale; uniform float zoom, point;
  uniform vec2 hot, sel, shift;
  varying vec4 col;
  void main() {
    vec3 q = rot * p;
    gl_Position = vec4(q.xy * scale + shift, 0.0, 1.0);
    float front = smoothstep(-0.7, 0.8, q.z);
    front = mix(front, smoothstep(0.0, 0.6, q.z), clamp((zoom - 1.0) / 3.0, 0.0, 1.0));
    bool isHot = range.x >= hot.x && range.y <= hot.y;
    bool inSel = sel.x < 0.0 || (range.x >= sel.x && range.y <= sel.y);
    vec3 c = seen > 0.5 ? vec3(0.553, 0.702, 0.631) : vec3(0.60, 0.64, 0.67);
    float a = seen > 0.5 ? 0.7 : 0.08;
    if (!inSel) a *= 0.18;
    if (isHot) { c = seen > 0.5 ? vec3(0.78, 0.93, 0.85) : vec3(0.75, 0.82, 0.80); a = 0.9; }
    col = vec4(c, a * (0.12 + 0.88 * front));
    gl_PointSize = point * (seen > 0.5 ? 1.6 : 0.9) * (isHot ? 1.5 : 1.0);
  }`], [gl.FRAGMENT_SHADER, `
  precision mediump float; varying vec4 col; uniform bool dots;
  void main() {
    float a = col.a;
    if (dots) a *= smoothstep(0.5, 0.15, length(gl_PointCoord - 0.5));
    gl_FragColor = vec4(col.rgb, a);
  }`]]) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  gl.attachShader(prog, s);
}
gl.linkProgram(prog); gl.useProgram(prog);

function attribute(name, size, data) {
  const buf = gl.createBuffer(), loc = gl.getAttribLocation(prog, name);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  return buf;
}
attribute("p", 3, lineData);
attribute("range", 2, nodeOfVertex.flatMap(i => [first[i], last[i]]));
const seenBuf = attribute("seen", 1, new Array(nodeOfVertex.length).fill(0));
const uni = Object.fromEntries(["rot", "scale", "zoom", "point", "hot", "sel", "shift", "dots"].map(n => [n, gl.getUniformLocation(prog, n)]));
gl.enable(gl.BLEND);
gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

// ---------- Camera ----------
let full = true;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const view = { yaw: 0, pitch: 0.25, zoom: 1 };
const embed = new URLSearchParams(location.search).has("embed");   // the globe inside the last Birding Wrapped card
if (embed) document.documentElement.classList.add("embed");
let goal = null, target = null, spinning = !calm, hover = null, focus = [];   // focus: order, family, bird
let W = 0, H = 0, R = 0, cx = 0, cy = 0, dirty = true;

function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  W = innerWidth; H = innerHeight;
  for (const c of [glc, labels]) { c.width = W * dpr; c.height = H * dpr; }
  g2.setTransform(dpr, 0, 0, dpr, 0, 0);
  gl.viewport(0, 0, glc.width, glc.height);
  layout();
}

// Puts the whole globe, at its starting size, in the largest free circle on screen: inside the page edges and
// clear of the title card, the buttons and the details panel, so nothing sits on it when the page first opens.
let settled = false, glide = null;   // until the page has finished loading the globe jumps to its place; after that it glides
function layout() {
  if (embed) { cx = W / 2; cy = H / 2; R = Math.min(W, H) / 2 * 0.94; dirty = true; return; }
  const rect = id => document.querySelector(id).getBoundingClientRect();
  const nav = rect(".nav"), head = rect("header:not(.nav)"), tools = rect("#tools"), panel = rect("#panel");
  const small = narrow();
  const m = 10;
  const box = { l: m, r: W - m, t: nav.bottom + m, b: H - m };
  const block = [head, tools];
  if (small) {
    // the sheet starts folded, so the globe is fitted above its folded bar and it never has to move
    const bar = $("grip").offsetHeight + 8;
    const side = tools.top < H / 2;   // a short, wide screen keeps the buttons in a column at the side
    const dock = side ? H - 44 : tools.top;
    $("panel").style.bottom = `${Math.max(8, H - dock + 8)}px`;
    box.b = dock - m - bar;
    if (side) box.r = tools.left - m;
    $("about").style.bottom = "";
  } else {
    $("panel").style.bottom = "";
    box.r = panel.left - m;
    block.push(rect("#about"));
  }
  // Find the largest free circle (it can be negative when the window is too small for everything), then prefer the spot nearest the middle of the free area among those almost as big.
  const spots = [];
  const steps = 48;
  for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps; j++) {
    const x = box.l + (box.r - box.l) * i / steps, y = box.t + (box.b - box.t) * j / steps;
    let r = Math.min(x - box.l, box.r - x, y - box.t, box.b - y);
    for (const k of block) {
      const dx = Math.max(k.left - x, 0, x - k.right), dy = Math.max(k.top - y, 0, y - k.bottom);
      r = Math.min(r, Math.hypot(dx, dy) - m);
    }
    spots.push({ r, x, y, mid: Math.hypot(x - (box.l + box.r) / 2, y - (box.t + box.b) / 2) });
  }
  const top = Math.max(...spots.map(s => s.r));
  const best = spots.filter(s => s.r >= top - Math.abs(top) * 0.07).sort((a, b) => a.mid - b.mid)[0];
  const to = { R: Math.max(40, best.r * 0.94), x: best.x, y: best.y };
  if (settled) glide = to; else { R = to.R; cx = to.x; cy = to.y; }
  dirty = true;
}

// Rows of the rotation matrix: yaw about the vertical axis, then pitch.
function matrix() {
  const a = Math.cos(view.yaw), b = Math.sin(view.yaw), c = Math.cos(view.pitch), d = Math.sin(view.pitch);
  return [[a, 0, -b], [-d * b, c, -d * a], [c * b, d, c * a]];
}
let m = matrix();
const project = p => [cx + dot(m[0], p) * R * view.zoom, cy - dot(m[1], p) * R * view.zoom, dot(m[2], p)];

function flyTo(pos, zoom) {
  let yaw = Math.atan2(pos[0], pos[2]);
  while (yaw - view.yaw > Math.PI) yaw -= 2 * Math.PI;
  while (view.yaw - yaw > Math.PI) yaw += 2 * Math.PI;
  goal = null;
  target = { yaw, pitch: Math.asin(pos[1]), zoom };
  if (calm) { Object.assign(view, target); target = null; }
  dirty = true;
}

// ---------- Levels ----------
const level = () => Math.max(focus.length, view.zoom > 9 ? 2 : view.zoom > 2.6 ? 1 : 0);
const groupAt = (b, l) => l === 0 ? { type: 0, ...pick(orders, b.order) } : l === 1 ? { type: 1, ...pick(families, b.fam) } : { type: 2, bird: b, name: b.name, pos: b.pos, range: [first[b.node], first[b.node]] };
const inFocus = b => !focus.length || (first[b.node] >= focus.at(-1).range[0] && first[b.node] <= focus.at(-1).range[1]);
const pick = (map, id) => { const g = map.get(id); return { group: g, id: g.id, name: g.name, pos: g.pos, range: g.range }; };

function path(b, depthWanted) {
  return [groupAt(b, 0), groupAt(b, 1), groupAt(b, 2)].slice(0, depthWanted);
}
function go(items) {
  focus = items; hover = null; $("tip").hidden = true;
  const t = focus.at(-1);
  if (!t) {
    goal = null;
    target = { yaw: view.yaw, pitch: 0.25, zoom: 1 };
    if (calm) { Object.assign(view, target); target = null; }
  } else {
    const zoom = t.type === 2 ? 22 : Math.min(t.type ? 14 : 7, Math.max(t.type ? 4 : 1.6, 0.75 / Math.sin(Math.max(0.03, t.group.spread))));
    flyTo(t.pos, zoom);
  }
  crumbs(); panel();
}

// ---------- Phone sheet: the details can be folded down to a single bar ----------
const narrow = () => matchMedia("(max-width: 900px), (max-height: 520px)").matches;
function sheet(open) {
  $("panel").classList.toggle("down", !open);
  $("grip").setAttribute("aria-expanded", open);
  dirty = true;
}
$("grip").addEventListener("click", () => sheet($("panel").classList.contains("down")));

// ---------- Panel ----------
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), { textContent: text }, props);
const mya = x => `${x < 10 ? x.toFixed(1) : Math.round(x)} million years`;
const have = list => list.filter(b => b.seen).length;
const mine = () => birds.filter(b => b.seen);

function crumbs() {
  const items = [{ name: "All species" }, ...focus];
  $("crumbs").replaceChildren(...items.flatMap((f, i) => {
    const b = el("button", f.name, { onclick: () => go(focus.slice(0, i)) });
    if (i === items.length - 1) b.setAttribute("aria-current", "location");
    return i ? [el("span", "›"), b] : [b];
  }));
}

function rows(items) {
  const ul = el("ul", "");
  ul.append(...items.map(([text, seen, click]) => {
    const li = el("li", "");
    li.append(el("button", text, { className: seen ? "seen" : "", onclick: click }));
    return li;
  }));
  return ul;
}
function meter(part, whole) {
  const d = el("div", "", { className: "meter" });
  d.append(el("i", "", { style: `width:${100 * part / whole}%` }));
  return d;
}
const goBird = b => () => go(path(b, 3));

function sharedAge(a, b) {
  const up = new Set();
  for (let n = a; n >= 0; n = parent[n]) up.add(n);
  let n = b;
  while (!up.has(n)) n = parent[n];
  return maxDepth - depth[n];
}

function highlights() {
  const list = mine();
  const on = new Set();
  for (const b of list) for (let n = b.node; n >= 0 && !on.has(n); n = parent[n]) on.add(n);
  const share = [...on].reduce((s, n) => s + length[n], 0) / length.reduce((s, l) => s + l, 0);
  const fams = [...families.values()];
  const seenFams = fams.filter(f => have(f.list)).length;

  // Three separate measures, each with its own wording and bar so they are not confused.
  const stat = (part, whole, text) => [el("p", text), meter(part, whole)];
  const pct = x => `${Math.round(100 * x)}%`, num = x => x.toLocaleString("en");
  const out = [el("h2", `${num(list.length)} species`),
    ...stat(list.length, birds.length, `${pct(list.length / birds.length)} of the ${num(birds.length)} species on the checklist`),
    ...stat(seenFams, fams.length, `${pct(seenFams / fams.length)} of families (${seenFams} of ${fams.length})`),
    ...stat(share, 1, `${pct(share)} of the tree's total branch length`)];

  out.push(el("h3", "Your loneliest birds"), el("p", "Longest time on a branch of their own"),
    rows([...list].sort((a, b) => length[b.node] - length[a.node]).slice(0, 5)
      .map(b => [`${b.name}: ${mya(length[b.node])}`, true, goBird(b)])));

  // Birds sharing a group name (the last word, or a capitalised part after a hyphen) that split long ago.
  const names = new Map();
  for (const b of list) {
    const word = b.name.split(/ |-(?=[A-Z])/).at(-1);
    names.set(word, [...(names.get(word) || []), b]);
  }
  const pairs = [];
  for (const group of names.values()) {
    let best = null;
    for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
      const a = group[i], b = group[j];
      if (a.fam === b.fam) continue;
      const age = sharedAge(a.node, b.node);
      if (!best || age > best.age) best = { age, a, b };
    }
    if (best) pairs.push(best);
  }
  out.push(el("h3", "Same name, distant cousins"),
    rows(pairs.sort((x, y) => y.age - x.age).slice(0, 5)
      .map(p => [`${p.a.name} and ${p.b.name}: split ${mya(p.age)} ago`, true, goBird(p.a)])));

  const gaps = fams.filter(f => !have(f.list)).map(f => {
    let n = f.list[0].node;
    while (!on.has(n)) n = parent[n];
    return { f, age: maxDepth - depth[n] };
  }).sort((a, b) => b.age - a.age).slice(0, 6);
  out.push(el("h3", "Your biggest gaps"), el("p", "Missing families on the oldest separate branches"),
    rows(gaps.map(({ f, age }) => [`${f.name}: apart for ${mya(age)}`, false, () => go(path(f.list[0], 2))])));
  return out;
}

function panel(keepSheet) {   // keepSheet: refresh the details without opening a folded sheet
  const t = focus.at(-1), loaded = mine().length;
  let out;
  if (!t && loaded) out = highlights();
  else if (!t) {
    out = [el("h2", `${birds.length.toLocaleString("en")} species`),
      el("p", "On the 2025 eBird/Clements checklist, which includes some extinct species"),
      el("p", "Add your eBird file to light up your birds, or hover and click to explore"),
      el("h3", "Orders, largest first"),
      rows([...orders.values()].sort((a, b) => b.list.length - a.list.length)
        .map(o => [`${o.name}: ${o.list.length.toLocaleString("en")}`, false, () => go(path(o.list[0], 1))]))];
  } else if (t.type < 2) {
    const g = t.group, n = have(g.list);
    out = [el("h2", g.name), el("p", loaded ? `You have ${n} of ${g.list.length} species` : `${g.list.length} species`)];
    if (loaded) out.push(meter(n, g.list.length));
    if (t.type === 0) {
      const inside = [...new Set(g.list.map(b => b.fam))].map(id => families.get(id));
      out.push(el("h3", "Families"), rows(inside.map(f => [
        loaded ? `${f.name}: ${have(f.list)} of ${f.list.length}` : `${f.name}: ${f.list.length}`,
        have(f.list) > 0, () => go(path(f.list[0], 2))])));
    } else {
      out.push(el("h3", "Species"), rows([...g.list].sort((a, b) => b.seen - a.seen || a.name.localeCompare(b.name))
        .map(b => [b.name, b.seen, goBird(b)])));
    }
  } else {
    out = birdCard(t.bird, loaded);
  }
  $("panel").classList.toggle("card", t?.type === 2);
  $("body").replaceChildren(...out);
  $("gripTitle").textContent = out.find(n => n.tagName === "H2")?.textContent || "Details";
  $("panel").scrollTop = 0;
  if (!keepSheet) sheet(true);   // new content opens the sheet again
}

// ---------- Bird card ----------
const IUCN = { LC: "Least concern", NT: "Near threatened", VU: "Vulnerable", EN: "Endangered", CR: "Critically endangered", EW: "Extinct in the wild", EX: "Extinct", DD: "Data deficient" };
const day = d => /^\d{4}-\d\d-\d\d$/.test(d) ? new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : d;

// The file itself, not Cornell's embed page, so none of that page's scripts run here.
function upload(id, name) {
  const file = `https://cdn.download.ams.birds.cornell.edu/api/v2/asset/${id}`;
  const box = el("div", "", { className: "media" });
  // If Cornell does not serve the file, a quiet note keeps the card tidy; the link and credit under it still work.
  const unavailable = () => box.replaceChildren(el("p", "Preview not available here. Open it on the Macaulay Library.", { className: "nomedia" }));
  const img = el("img", "", { src: `${file}/640`, alt: `Your upload of ${name}`, className: "mine pending" });
  img.onload = () => img.classList.remove("pending");
  // Sound recordings have no picture, so offer a player instead; if that fails too, show the note.
  img.onerror = () => {
    const audio = el("audio", "", { src: `${file}/mp3`, controls: true, preload: "metadata" });
    audio.onerror = unavailable;
    box.replaceChildren(audio);
  };
  box.append(img);
  return box;
}

function birdCard(b, loaded) {
  const out = [];
  if (b.art) {
    const img = el("img", "", { src: ART[0] + b.art, alt: b.name, className: "art" });
    img.onerror = () => { img.onerror = null; img.src = ART[1] + b.art; };
    out.push(img);
  }
  out.push(el("h2", b.name), el("p", b.sci, { className: "sci" }), el("p", b.famName));

  if (b.seen) {
    const when = (title, r) => {
      const d = el("div", "", { className: "sighting" });
      d.append(el("small", title), el("strong", day(r.date)), el("span", [r.place, r.state].filter(Boolean).join(" · ")));
      return d;
    };
    const first_ = b.records[0], latest = b.records.at(-1);
    out.push(el("h3", "Your sightings"));
    if (!full) out.push(when("On your life list", first_), el("p", "Use Download My Data to get both first and last sightings."));
    else {
      out.push(when("First seen", first_));
      if (b.records.length > 1) out.push(when("Last seen", latest));
      const places = new Set(b.records.map(r => r.place)).size;
      const most = Math.max(...b.records.map(r => +r.count || 0));
      out.push(el("p", `On ${b.records.length} checklist${b.records.length > 1 ? "s" : ""} at ${places} place${places > 1 ? "s" : ""}${most > 1 ? `, up to ${most} at once` : ""}.`));
    }
    const media = b.records.flatMap(r => r.media);
    if (media.length) out.push(el("h3", `Your photos and recordings (${media.length})`),
      upload(media.at(-1), b.name),
      el("a", "Open in Macaulay Library", { href: `https://macaulaylibrary.org/asset/${media.at(-1)}`, target: "_blank", rel: "noopener" }),
      el("p", `ML${media.at(-1)}, Macaulay Library, Cornell Lab of Ornithology. Shown only to you.`, { className: "credit" }));
  } else if (loaded) out.push(el("h3", "Not on your list yet"));

  const facts = [
    ["Weight", b.mass ? (b.mass >= 1000 ? `${(b.mass / 1000).toFixed(1)} kg` : `${b.mass} g`) : ""],
    ["Habitat", b.habitat], ["Movement", b.migration], ["Status", IUCN[b.iucn] || b.iucn],
    ["Own branch for", mya(length[b.node])],
  ].filter(f => f[1]);
  const dl = el("dl", "");
  dl.append(...facts.flatMap(([k, v]) => [el("dt", k), el("dd", String(v))]));
  const n = parent[b.node];
  const sisters = birds.filter(o => o !== b && first[o.node] >= first[n] && first[o.node] <= last[n]);
  out.push(el("h3", "About this bird"), dl, el("h3", "Closest relatives"),
    rows(sisters.slice(0, 12).map(s => [s.name, s.seen, goBird(s)])));
  return out;
}

// ---------- Portraits ----------
const ART = ["https://raw.githubusercontent.com/alchaincyf/huashu-bird-sticker/main/stickers/",
             "https://cdn.jsdelivr.net/gh/alchaincyf/huashu-bird-sticker@main/stickers/"];
// Each portrait is scaled and shadowed once, then only copied while the globe moves.
function disc(art) {
  const c = document.createElement("canvas"); c.width = c.height = 144;
  const g = c.getContext("2d");
  g.shadowColor = "rgba(0,0,0,.5)"; g.shadowBlur = 8; g.shadowOffsetY = 3;
  g.fillStyle = "#f1efe8";
  g.beginPath(); g.arc(72, 72, 64, 0, 2 * Math.PI); g.fill();
  g.shadowColor = "transparent";
  if (art) {
    const k = 108 / Math.max(art.width, art.height);
    g.drawImage(art, 72 - art.width * k / 2, 72 - art.height * k / 2, art.width * k, art.height * k);
  }
  return c;
}
const blank = disc(), sprites = new Map(), queue = [];
let loading = 0;
// Portraits are kept in the browser's cache storage, because GitHub only lets the plain HTTP cache hold them for 5 minutes.
const store = window.caches ? caches.open("bird-art-v1").catch(() => null) : Promise.resolve(null);
async function artFetch(url) {
  const cache = await store;
  const hit = cache && await cache.match(url).catch(() => null);
  if (hit) return hit;
  const res = await fetch(url);
  if (res.ok && cache) cache.put(url, res.clone()).catch(() => {});
  return res;
}
async function load1(path) {
  for (const base of ART) {
    try {
      const res = await artFetch(base + path);
      if (!res.ok) continue;
      const art = await createImageBitmap(await res.blob(), { resizeWidth: 160, resizeQuality: "medium" });
      sprites.set(path, { c: disc(art), t: performance.now() }); art.close(); dirty = true;
      return;
    } catch { /* try the next source; the plain disc stays if both fail */ }
  }
}
function pump() {
  // Newest requests first, so what is on screen now arrives before what has scrolled away.
  while (loading < 8 && queue.length) { loading++; load1(queue.pop()).finally(() => { loading--; pump(); }); }
}
function sprite(b) {
  const s = sprites.get(b.art);
  if (s) return s;
  if (b.art) { sprites.set(b.art, blank); queue.push(b.art); pump(); }
  return blank;
}

// Which birds get a portrait: spread out on the sphere, so the set holds still while it turns.
const chosenSets = new Map(), ranked = [];
function chosen(l) {
  const step = Math.round(Math.log(view.zoom) / Math.log(1.4));
  const size = [46, 54, 62, 62][l], g = focus.at(-1);
  const key = [l, step, Math.round(R), focus.map(f => f.name)].join("|");
  if (chosenSets.has(key)) return chosenSets.get(key);
  const gap = 2 * Math.sin(size * 1.2 / (R * Math.pow(1.4, step)) / 2);
  const loaded = mine().length > 0;
  // Group representatives first (nearest the middle of their group), then your birds, then the rest.
  if (!ranked[l]) {
    const reps = new Set([...(l === 0 ? orders : families).values()].map(gr =>
      gr.list.reduce((best, b) => (b.seen - best.seen || dot(b.pos, gr.pos) - dot(best.pos, gr.pos)) > 0 ? b : best)));
    const rank = b => (reps.has(b) && l < 2 ? 4 : 0) + (b.seen ? 2 : 0);
    ranked[l] = { reps, list: [...birds].sort((a, b) => rank(b) - rank(a)) };
  }
  const { reps, list } = ranked[l];
  const grid = new Map(), out = [];
  for (const b of g?.bird ? [g.bird, ...list] : list) {
    if (!b.art || (g && g.type < 2 && !inFocus(b))) continue;
    if (l === 0 && loaded && !b.seen && !reps.has(b)) continue;
    const [ci, cj, ck] = b.pos.map(v => Math.floor(v / gap) + 2048);
    const key1 = (ci * 4096 + cj) * 4096 + ck;
    let free = true;
    for (let i = -1; i < 2 && free; i++) for (let j = -1; j < 2 && free; j++) for (let k = -1; k < 2 && free; k++)
      for (const o of grid.get(key1 + (i * 4096 + j) * 4096 + k) || [])
        if (Math.hypot(o.pos[0] - b.pos[0], o.pos[1] - b.pos[1], o.pos[2] - b.pos[2]) < gap) { free = false; break; }
    if (!free) continue;
    const cellList = grid.get(key1);
    if (cellList) cellList.push(b); else grid.set(key1, [b]);
    out.push({ bird: b, rep: reps.has(b) });
  }
  if (chosenSets.size > 60) chosenSets.clear();
  chosenSets.set(key, out);
  return out;
}

let drawn = [];   // what can be pointed at, topmost last
const drawnAt = (x, y) => drawn.findLast(d => d.w ? Math.abs(x - d.x) < d.w && Math.abs(y - d.y) < 9 : Math.hypot(x - d.x, y - d.y) < d.r);

function portrait(b, x, y, r, faded) {
  const d = r * 2.25, s = sprite(b), ready = s !== blank;
  const fade = ready ? Math.min(1, (performance.now() - s.t) / 300) : 0;
  if (fade < 1) dirty = true;
  // Until the picture arrives, a faint disc holds its place.
const ghost = mine().length > 0 && !b.seen;
  g2.globalAlpha = faded * (ghost ? 1 : 0.3); g2.fillStyle = ghost ? "#182026" : "#f1efe8";
  g2.beginPath(); g2.arc(x, y, r, 0, 2 * Math.PI); g2.fill();
  if (ready) { g2.globalAlpha = faded * fade * (ghost ? 0.3 : 1); g2.drawImage(s.c, x - d / 2, y - d / 2, d, d); }
  g2.globalAlpha = faded;
  g2.lineWidth = b.seen ? 3 : 1;
  g2.strokeStyle = b.seen ? "#8DB3A1" : "#2c3841";
  g2.beginPath(); g2.arc(x, y, r, 0, 2 * Math.PI); g2.stroke();
  g2.globalAlpha = 1;
}

function drawLabels() {
  g2.clearRect(0, 0, W, H);
  drawn = [];
  const l = Math.min(level(), 2), loaded = mine().length > 0, names = [];
  // Keep portraits and names out from under the title card and the buttons.
  const keepClear = [...document.querySelectorAll("header"), $("tools")].map(e => e.getBoundingClientRect());
  const clear = (x, y, w, h) => !keepClear.some(k => x + w > k.left - 8 && x - w < k.right + 8 && y + h > k.top - 8 && y - h < k.bottom + 8);
  const size = [46, 54, 62][l];
  const visible = chosen(l).map(c => [c, project(c.bird.pos)])
    .filter(([, [x, y, z]]) => z > 0.2 && x > -40 && y > -40 && x < W + 40 && y < H + 40)
    .sort((a, b) => a[1][2] - b[1][2]);
  for (const [{ bird, rep }, [x, y, z]] of visible) {
    const big = focus[2]?.bird === bird || hover?.bird === bird;
    const r = size / 2 * (0.55 + 0.45 * z) * (big ? 1.6 : rep && l < 2 ? 1.15 : 1);
    if (!clear(x, y, r, r + 24)) continue;
    portrait(bird, x, y, r, (loaded && !bird.seen ? 0.6 : 1) * Math.min(1, (z - 0.2) * 3));
    drawn.push({ bird, x, y, r, level: 2 });
    if ((l === 2 || rep) && z > 0.45)
      names.push({ bird, x, y: y + r + 9, level: l, name: l === 0 ? bird.order : l === 1 ? bird.famName : bird.name, rank: (big ? 1e6 : 0) + (l === 2 ? bird.seen : (l ? families.get(bird.fam) : orders.get(bird.order)).list.length) });
  }
  g2.textAlign = "center"; g2.textBaseline = "middle"; g2.font = "600 12px Manrope, system-ui";
  const placed = [];
  for (const n of embed ? [] : names.sort((a, b) => b.rank - a.rank)) {
    const w = g2.measureText(n.name).width / 2 + 6;
    if (placed.some(p => Math.abs(p.x - n.x) < p.w + w && Math.abs(p.y - n.y) < 18)) continue;
    placed.push({ x: n.x, y: n.y, w });
    g2.fillStyle = "rgba(17,23,27,.9)";
    g2.beginPath(); g2.roundRect(n.x - w, n.y - 9, 2 * w, 18, 9); g2.fill();
    g2.fillStyle = mine().length && !n.bird.seen ? "#6f7a82" : "#E5E7EB"; g2.fillText(n.name, n.x, n.y + 1);
    drawn.push({ ...n, w });
  }
}

function render() {
  m = matrix();
  const d = 2 * R * view.zoom * 1.04;
  Object.assign($("ball").style, { width: d + "px", height: d + "px", left: cx - d / 2 + "px", top: cy - d / 2 + "px" });
  gl.clear(gl.COLOR_BUFFER_BIT);
  // WebGL matrices are column-major.
  gl.uniformMatrix3fv(uni.rot, false, [m[0][0], m[1][0], m[2][0], m[0][1], m[1][1], m[2][1], m[0][2], m[1][2], m[2][2]]);
  const dpr = glc.width / W;
  gl.uniform2f(uni.shift, 2 * cx / W - 1, 1 - 2 * cy / H);
  gl.uniform2f(uni.scale, 2 * R * view.zoom / W, 2 * R * view.zoom / H);
  gl.uniform1f(uni.zoom, view.zoom);
  gl.uniform1f(uni.point, Math.min(14, 3 * Math.sqrt(view.zoom)) * dpr);
  gl.uniform2fv(uni.hot, hover ? hover.range : focus[2] ? focus[2].range : [1, 0]);
  gl.uniform2fv(uni.sel, focus.length ? focus[Math.min(focus.length, 2) - 1].range : [-1, -1]);
  gl.uniform1i(uni.dots, 0);
  gl.drawArrays(gl.LINES, 0, lineCount);
  gl.uniform1i(uni.dots, 1);
  gl.drawArrays(gl.POINTS, lineCount, birds.length);
  drawLabels();
}

let then = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - then) / 1000); then = now;
  if (glide) {
    const k = 1 - Math.exp(-dt * 8);
    R += (glide.R - R) * k; cx += (glide.x - cx) * k; cy += (glide.y - cy) * k; dirty = true;
    if (Math.abs(glide.R - R) + Math.abs(glide.x - cx) + Math.abs(glide.y - cy) < 0.3) { R = glide.R; cx = glide.x; cy = glide.y; glide = null; }
  }
  if (target) {
    const k = 1 - Math.exp(-dt * 5);
    for (const key of ["yaw", "pitch"]) view[key] += (target[key] - view[key]) * k;
    view.zoom *= Math.pow(target.zoom / view.zoom, k);
    if (Math.abs(target.zoom / view.zoom - 1) < 0.002 && Math.abs(target.yaw - view.yaw) * view.zoom < 0.004 && Math.abs(target.pitch - view.pitch) * view.zoom < 0.004) target = null;
    dirty = true;
  } else if (goal) {
    view.zoom *= Math.pow(goal / view.zoom, calm ? 1 : 1 - Math.exp(-dt * 14));
    if (Math.abs(goal / view.zoom - 1) < 0.003) { view.zoom = goal; goal = null; }
    dirty = true;
  } else if (spinning && !hover && !focus.length && !pointers.size && view.zoom < 1.6) {
    view.yaw += dt * 0.07; dirty = true;
  }
  if (dirty) { dirty = false; render(); }
  requestAnimationFrame(frame);
}

// ---------- Input ----------
function birdUnder(x, y) {
  let best = null, near = Infinity;
  for (const b of birds) {
    const [px, py, z] = project(b.pos);
    const real = (px - x) ** 2 + (py - y) ** 2;
    if (real >= 26 * 26) continue;
    const d = real + (inFocus(b) ? 0 : 26 * 26);
    if (z > 0.15 && d < near) { near = d; best = b; }
  }
  return best;
}
function point(x, y) {
  const hit = drawnAt(x, y);
  const b = hit ? hit.bird : birdUnder(x, y);
  const next = b && groupAt(b, hit ? hit.level : level());
  stage.style.cursor = next ? "pointer" : "";
  hover = next;
  const tip = $("tip");
  tip.hidden = !next;
  if (next) {
    const loaded = mine().length;
    const sub = next.type === 2 ? (loaded ? (b.seen ? "On your list" : "Not on your list") : b.famName)
      : loaded ? `${have(next.group.list)} of ${next.group.list.length} species seen` : `${next.group.list.length} species`;
    tip.replaceChildren(el("strong", next.name), el("div", sub));
    tip.style.left = Math.min(x + 14, W - 250) + "px";
    tip.style.top = Math.min(y + 14, H - 80) + "px";
  }
  dirty = true;
}

const stage = $("stage"), pointers = new Map();
let moved = 0, pinch = 0;
const zoomBy = f => { target = null; goal = Math.min(40, Math.max(0.8, (goal || view.zoom) * f)); if (goal < 1.4 && focus.length) { focus = []; crumbs(); panel(true); } dirty = true; };   // zooming out must not pop the sheet open
const turn = (dx, dy) => {
  target = null;
  view.yaw -= dx / (R * view.zoom);
  view.pitch = Math.max(-1.45, Math.min(1.45, view.pitch + dy / (R * view.zoom)));
  dirty = true;
};
stage.addEventListener("pointerdown", e => {
  stage.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  moved = pointers.size > 1 ? 99 : 0; pinch = 0;
});
stage.addEventListener("pointermove", e => {
  const prev = pointers.get(e.pointerId);
  if (!prev) return point(e.clientX, e.clientY);
  const now = [e.clientX, e.clientY];
  pointers.set(e.pointerId, now);
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (pinch) zoomBy(d / pinch);
    pinch = d;
  } else {
    moved += Math.abs(now[0] - prev[0]) + Math.abs(now[1] - prev[1]);
    if (moved > 5) { hover = null; $("tip").hidden = true; turn(now[0] - prev[0], now[1] - prev[1]); }
  }
});
for (const type of ["pointerup", "pointercancel"]) stage.addEventListener(type, e => {
  pointers.delete(e.pointerId);
  if (type === "pointerup" && moved <= 5 && !pointers.size) {
    // A portrait opens that bird; a name or a bare dot goes one group deeper.
    const hit = drawnAt(e.clientX, e.clientY);
    const b = hit ? hit.bird : birdUnder(e.clientX, e.clientY);
    if (b) go(path(b, hit ? hit.level + 1 : Math.min(3, level() + 1)));
    else if (narrow()) sheet(false);   // tapping empty space folds the details away
  }
});
stage.addEventListener("pointerleave", () => { hover = null; $("tip").hidden = true; dirty = true; });
stage.addEventListener("wheel", e => { e.preventDefault(); zoomBy(Math.exp(-e.deltaY * (e.deltaMode ? 33 : 1) * 0.0022)); hover = null; $("tip").hidden = true; }, { passive: false });
addEventListener("keydown", e => {
  if (e.key === "Escape" && e.target.id !== "q") go(focus.slice(0, -1));
  if (document.activeElement !== stage) return;
  const step = { ArrowLeft: [-40, 0], ArrowRight: [40, 0], ArrowUp: [0, -40], ArrowDown: [0, 40] }[e.key];
  if (step) { e.preventDefault(); turn(...step); }
  if (e.key === "+" || e.key === "=") zoomBy(1.3);
  if (e.key === "-") zoomBy(1 / 1.3);
});
addEventListener("resize", resize);

const spinButton = $("spin");
const spinLabel = () => { spinButton.textContent = spinning ? (narrow() ? "Pause" : "Pause turning") : (narrow() ? "Turn" : "Start turning"); spinButton.setAttribute("aria-pressed", spinning); };
matchMedia("(max-width: 900px), (max-height: 520px)").addEventListener("change", spinLabel);
spinButton.addEventListener("click", () => { spinning = !spinning; spinLabel(); });

$("save").addEventListener("click", () => {
  render();
  const c = document.createElement("canvas"); c.width = glc.width; c.height = glc.height;
  const g = c.getContext("2d"), dpr = c.width / W;
  g.fillStyle = "#0B0F12"; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#131b21"; g.beginPath(); g.arc(cx * dpr, cy * dpr, R * view.zoom * 1.04 * dpr, 0, 7); g.fill();
  g.drawImage(glc, 0, 0); g.drawImage(labels, 0, 0);
  // Dark bands keep the title and credit readable over the branches.
  g.fillStyle = "rgba(11,15,18,.92)"; g.fillRect(0, 0, c.width, 46 * dpr); g.fillRect(0, c.height - 30 * dpr, c.width, 30 * dpr);
  g.fillStyle = "#E5E7EB"; g.font = `600 ${18 * dpr}px Manrope, system-ui`;
  const n = mine().length, where = focus.at(-1)?.name || "the bird family tree";
  g.fillText(n ? `My ${n.toLocaleString("en")} species · ${where}` : where, 16 * dpr, 30 * dpr);
  g.font = `${11 * dpr}px Manrope, system-ui`; g.fillStyle = "#9AA3AB";
  g.fillText("Tree: McTavish et al. 2025, CC BY 4.0 · names: eBird.org", 16 * dpr, c.height - 12 * dpr);
  c.toBlob(blob => {
    const a = el("a", "", { href: URL.createObjectURL(blob), download: "my-birds-tree.png" });
    a.click(); URL.revokeObjectURL(a.href);
  });
});

// ---------- Search ----------
// Names that start with the text come first, then words that do, then any match. Yours lead each set.
function search(text) {
  const q = text.trim().toLowerCase().replace(/[-\s]+/g, " ");
  if (!q) return [];
  const score = b => {
    const n = b.name.toLowerCase().replace(/-/g, " ");
    const s = n === q ? 0 : n.startsWith(q) ? 1 : n.includes(" " + q) ? 2 : n.includes(q) || b.sci.toLowerCase().includes(q) ? 3 : 9;
    return s === 9 ? 99 : s * 2 + (b.seen ? 0 : 1);
  };
  return birds.map(b => [score(b), b]).filter(x => x[0] < 99)
    .sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).slice(0, 12).map(x => x[1]);
}
const field = $("q");
function open_(b) { field.value = ""; $("matches").replaceChildren(); field.blur(); $("error").textContent = ""; go(path(b, 3)); }
field.addEventListener("input", e => {
  // Picking from the dropdown arrives as a replacement, not as typing: open that bird at once.
  const picked = (!e.inputType || e.inputType === "insertReplacementText") && byName.get(field.value);
  if (picked) return open_(picked);
  $("matches").replaceChildren(...search(field.value).map(b => el("option", "", { value: b.name })));
});
$("search").addEventListener("submit", e => {
  e.preventDefault();
  const b = search(field.value)[0];
  if (b) open_(b);
  else if (field.value.trim()) $("error").textContent = `No bird matches "${field.value.trim()}".`;
});

// ---------- eBird file ----------
function parseCSV(text) {
  const out = [[]]; let cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") { out.at(-1).push(cell); cell = ""; }
    else if (c === "\n") { out.at(-1).push(cell.replace(/\r$/, "")); out.push([]); cell = ""; }
    else cell += c;
  }
  out.at(-1).push(cell);
  return out;
}
const bySci = new Map(birds.map(b => [b.sci, b])), byName = new Map(birds.map(b => [b.name, b]));

// Works with both "Download My Data" and the life list export.
function load(text) {
  const table = parseCSV(text.replace(/^\uFEFF/, ""));
  // Same header names Birding Wrapped accepts, in any case, so a file that opens there opens here.
  const heads = table[0].map(h => h.trim().toLowerCase());
  const find = names => heads.findIndex(h => names.includes(h));
  const sci = find(["scientific name", "scientific_name", "latin name", "species"]);
  const name = find(["common name", "common_name", "name", "species name"]);
  if (sci < 0 && name < 0) throw new Error("This does not look like an eBird export: no name columns found.");
  const found = new Set();
  const col = n => heads.indexOf(n.toLowerCase());
  const [date, place, state, num, media, sheet] = ["Date", "Location", "State/Province", "Count", "ML Catalog Numbers", "Submission ID"].map(col);
  for (const b of birds) b.records = [];
  full = sheet >= 0;
  const clean = s => (s || "").replace(/\s*[([].*?[)\]]/g, "").trim();
  for (const r of table.slice(1)) {
    if (/ sp\.|\/| x /.test(r[sci] || "") || !(r[sci] || r[name])) continue;
    const b = bySci.get(clean(r[sci]).split(" ").slice(0, 2).join(" ")) || byName.get(clean(r[name]));
    if (!b) continue;
    found.add(b);
    b.records.push({ date: r[date] || "", place: r[place] || "", state: r[state] || "", count: r[num] || "", media: (r[media] || "").match(/\d+/g) || [] });
  }
  if (!found.size) throw new Error("No bird species found in this file.");
  for (const b of birds) b.records.sort((x, y) => x.date.localeCompare(y.date));
  chosenSets.clear(); ranked.length = 0;
  for (const b of birds) b.seen = found.has(b);
  const on = new Uint8Array(N);
  for (const b of found) for (let n = b.node; n >= 0 && !on[n]; n = parent[n]) on[n] = 1;
  gl.bindBuffer(gl.ARRAY_BUFFER, seenBuf);
  gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(nodeOfVertex, i => on[i]), gl.STATIC_DRAW);
  gl.vertexAttribPointer(gl.getAttribLocation(prog, "seen"), 1, gl.FLOAT, false, 0, 0);
}

$("file").addEventListener("change", async e => {
  const file = e.target.files[0];
  if (!file) return;
  $("error").textContent = "";
  try {
    const text = await file.text();
    load(text); go([]); if (narrow()) sheet(false);
    await saveFile(text, file.name);   // so Birding Wrapped opens this same list when you go back
    $("sourceName").textContent = file.name;
    $("source").hidden = false;
  }
  catch (err) { $("error").textContent = err.message; }
});

// Birding Wrapped keeps the file it was given in this browser; use it so nobody has to choose it twice.
function savedFile() {
  return new Promise(ok => {
    try {
      const q = indexedDB.open("birding-wrapped", 1);
      q.onupgradeneeded = () => q.result.createObjectStore("handoff");
      q.onerror = () => ok(null);
      q.onsuccess = () => {
        const db = q.result;
        if (!db.objectStoreNames.contains("handoff")) { db.close(); return ok(null); }
        const r = db.transaction("handoff").objectStore("handoff").get("file");
        r.onsuccess = () => { db.close(); ok(r.result || null); };
        r.onerror = () => { db.close(); ok(null); };
      };
    } catch { ok(null); }
  });
}
function saveFile(text, name) {
  return new Promise(ok => {
    try {
      const q = indexedDB.open("birding-wrapped", 1);
      q.onupgradeneeded = () => q.result.createObjectStore("handoff");
      q.onerror = () => ok();
      q.onsuccess = () => {
        const db = q.result;
        if (!db.objectStoreNames.contains("handoff")) { db.close(); return ok(); }
        const tx = db.transaction("handoff", "readwrite");
        tx.objectStore("handoff").put({ text, name, demo: false, saved: Date.now() }, "file");
        tx.oncomplete = tx.onerror = () => { db.close(); ok(); };
      };
    } catch { ok(); }   // storage blocked: the file still works here, it just is not carried over
  });
}
function forgetSaved() {
  return new Promise(ok => {
    const q = indexedDB.open("birding-wrapped", 1);
    q.onerror = () => ok();
    q.onsuccess = () => {
      const db = q.result;
      if (!db.objectStoreNames.contains("handoff")) { db.close(); return ok(); }
      const tx = db.transaction("handoff", "readwrite");
      tx.objectStore("handoff").delete("file");
      tx.oncomplete = () => { db.close(); ok(); };
    };
  });
}
$("forget").addEventListener("click", async () => { await forgetSaved(); location.reload(); });
// The globe appears once the file, fonts and layout have settled, so it never visibly jumps into place.
const reveal = () => { layout(); settled = true; document.body.classList.add("ready"); };
Promise.all([savedFile().then(saved => { openSaved(saved); }), document.fonts.ready]).then(reveal, reveal);
setTimeout(() => { if (!settled) reveal(); }, 2500);
function openSaved(saved) {
  if (!saved) return;
  try {
    load(saved.text); go([]);
    if (narrow()) sheet(false);   // phone: start with the whole globe showing
    $("sourceName").textContent = saved.name || "your file";
    $("source").hidden = false;
  } catch { /* an old or unreadable copy: fall back to choosing a file */ }
}

spinLabel(); crumbs(); panel();
if (narrow()) sheet(false);   // on a phone the details start folded so the whole globe shows
resize();
new ResizeObserver(layout).observe(document.querySelector("header:not(.nav)"));
new ResizeObserver(layout).observe($("tools"));
requestAnimationFrame(frame);
