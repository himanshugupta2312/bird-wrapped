// The "tree of life" card: every bird species on a round family tree, yours lit.
// It reads the tree data that the tree page (/birdfamilytree/) already ships, so nothing is stored twice.
(() => {
  const DATA = "/birdfamilytree/data/birds.js";
  const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
  let tree = null, loading = null, pending = Promise.resolve();

  async function loadTree() {
    const text = await (await fetch(DATA)).text();
    const T = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    const N = T.parent.length, depth = new Float64Array(N), kids = new Int32Array(N);
    for (let i = 1; i < N; i++) { depth[i] = depth[T.parent[i]] + T.length[i]; kids[T.parent[i]]++; }
    const maxDepth = depth.reduce((a, b) => Math.max(a, b), 0);
    // Tips are spread round the circle in tree order, so relatives sit side by side.
    const angle = new Float64Array(N), lo = new Float64Array(N).fill(Infinity), hi = new Float64Array(N).fill(-Infinity);
    let tip = 0;
    for (let i = 0; i < N; i++) if (!kids[i]) angle[i] = -Math.PI / 2 + 2 * Math.PI * tip++ / T.species.length;
    for (let i = N - 1; i > 0; i--) {
      if (kids[i]) angle[i] = (lo[i] + hi[i]) / 2;
      const p = T.parent[i];
      lo[p] = Math.min(lo[p], angle[i]); hi[p] = Math.max(hi[p], angle[i]);
    }
    angle[0] = (lo[0] + hi[0]) / 2;
    const bySci = new Map(T.species.map((s) => [s[1], s])), byName = new Map(T.species.map((s) => [s[2], s]));
    const famOf = (s) => s[4].replace(/ \(.*/, "");
    return { T, N, depth, kids, maxDepth, angle, bySci, byName, famOf, families: new Set(T.species.map(famOf)).size,
      total: T.length.reduce((a, b) => a + b, 0) };
  }

  function summarise(birds) {
    const { T, N, bySci, byName, famOf } = tree;
    const on = new Uint8Array(N), fams = new Set(), found = new Set();
    for (const b of birds) {
      const s = bySci.get(b.sci) || byName.get(b.en);
      if (!s || found.has(s[0])) continue;
      found.add(s[0]); fams.add(famOf(s));
      for (let n = s[0]; n >= 0 && !on[n]; n = T.parent[n]) on[n] = 1;
    }
    let lit = 0;
    for (let i = 1; i < N; i++) if (on[i]) lit += T.length[i];
    return { on, species: found.size, families: fams.size, history: lit / tree.total };
  }

  function draw(on) {
    const { T, N, depth, kids, maxDepth, angle } = tree;
    const S = 1000, c = document.createElement("canvas");
    c.width = c.height = S;
    const g = c.getContext("2d"), cx = S / 2, R = S / 2 - 8;
    const rad = (i) => (kids[i] ? R * depth[i] / maxDepth : R);
    const paint = (want) => {
      g.beginPath();
      for (let i = 1; i < N; i++) {
        if (on[i] !== want) continue;
        const p = T.parent[i], r0 = rad(p), r1 = rad(i), a = angle[i];
        g.moveTo(cx + r0 * Math.cos(angle[p]), cx + r0 * Math.sin(angle[p]));
        g.arc(cx, cx, r0, angle[p], a, a < angle[p]);
        g.lineTo(cx + r1 * Math.cos(a), cx + r1 * Math.sin(a));
      }
      g.stroke();
    };
    g.lineWidth = 1.4; g.strokeStyle = "rgba(255,255,255,.16)"; paint(0);
    g.lineWidth = 2; g.strokeStyle = "#a6e3c4"; paint(1);
    return c.toDataURL("image/png");
  }

  const pct = (x) => Math.round(100 * x) + "%";

  // Fills the card's picture and numbers. Safe to call again whenever the cards are rebuilt.
  function fill(card, birds) {
    if (!card) return;
    pending = (async () => {
      try {
        tree = tree || await (loading = loading || loadTree());
        const r = summarise(birds);
        card.querySelector(".treepic").src = draw(r.on);
        card.querySelector('[data-ts="species"]').textContent = pct(r.species / tree.T.species.length);
        card.querySelector('[data-ts="families"]').textContent = pct(r.families / tree.families);
        card.querySelector('[data-ts="history"]').textContent = pct(r.history);
      } catch {
        loading = null;
        card.querySelector(".treepic").style.visibility = "hidden";
        card.querySelectorAll("[data-ts]").forEach((e) => { e.textContent = "-"; });
      }
    })();
  }

  window.TreeCard = { BLANK, fill, settled: () => pending };
})();
