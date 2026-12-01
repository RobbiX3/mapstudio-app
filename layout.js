/* Map Studio — misura del testo, dimensioni dei nodi, riordino automatico ad albero, geometria degli archi. */
(function () {
  "use strict";
  const MS = (window.MS = window.MS || {});
  const FONT = 'system-ui,"Segoe UI",Roboto,Helvetica,Arial,sans-serif';
  const ctx = document.createElement("canvas").getContext("2d");
  const cache = new Map();

  MS.textW = (s, size, weight, italic) => {
    const key = size + "|" + weight + "|" + (italic ? 1 : 0) + "|" + s;
    let w = cache.get(key);
    if (w == null) { ctx.font = (italic ? "italic " : "") + weight + " " + size + "px " + FONT; w = ctx.measureText(s).width; if (cache.size > 6000) cache.clear(); cache.set(key, w); }
    return w;
  };

  MS.wrap = (text, maxw, size, weight) => {
    const words = String(text).trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [""];
    const lines = [];
    let cur = "";
    for (const w of words) {
      const t = cur ? cur + " " + w : w;
      if (cur && MS.textW(t, size, weight) > maxw) { lines.push(cur); cur = w; } else cur = t;
    }
    lines.push(cur);
    return lines;
  };

  MS.MAXW = 214;
  /* dimensioni (campi transitori _w,_h,_lines: non vengono salvati) */
  MS.size = (map, n) => {
    const root = map.root === n.id;
    const size = root ? 16 : 14, weight = root ? 700 : 550;
    const key = n.label + "|" + root;
    if (n._key !== key) {
      const lines = MS.wrap(n.label || " ", root ? 250 : MS.MAXW, size, weight);
      const tw = Math.max(...lines.map((l) => MS.textW(l, size, weight)));
      n._lines = lines; n._size = size; n._lh = size * 1.28;
      n._w = Math.max(root ? 120 : 84, Math.ceil(tw) + (root ? 40 : 30));
      n._h = Math.ceil(lines.length * n._lh) + (root ? 24 : 20);
      n._key = key;
    }
    return n;
  };

  /* ── riordino ad albero. Orizzontale (default, sinistra→destra: compatto e leggibile) o verticale.
        L'ordine dei figli è l'ordine dei legami nel file. ── */
  MS.layoutMap = (map, only) => {
    const tree = MS.tree(map);
    const by = MS.byId(map);
    const horiz = (map.orient || "v") === "h";
    map.nodes.forEach((n) => MS.size(map, n));
    const hidden = MS.hiddenSet(map, tree);
    const GAPB = horiz ? 20 : 40, GAPD = horiz ? 175 : 128;
    const breadth = (n) => (horiz ? n._h : n._w), thick = (n) => (horiz ? n._w : n._h);
    const sw = {};
    const kidsOf = (id) => (hidden.has(id) ? [] : (tree.children[id] || []).filter((c) => !hidden.has(c)));
    const span = (id) => { const kids = kidsOf(id); const own = breadth(by[id]) + GAPB; const sum = kids.reduce((a, c) => a + span(c), 0); return (sw[id] = Math.max(own, sum)); };
    const roots = tree.order.filter((id) => !tree.parent[id]);
    const depthOf = {}, levelT = {};
    const mark = (id, d) => { depthOf[id] = d; levelT[d] = Math.max(levelT[d] || 0, thick(by[id])); kidsOf(id).forEach((c) => mark(c, d + 1)); };
    roots.forEach((r) => mark(r, 0));
    const start = []; let acc = 0;
    for (let d = 0; levelT[d] != null; d++) { start[d] = acc; acc += levelT[d] + GAPD; }
    const pos = {};
    const place = (id, left) => {
      const kids = kidsOf(id); let b;
      if (kids.length) { let c0 = left; kids.forEach((c) => { place(c, c0); c0 += sw[c]; }); b = (pos[kids[0]].b + pos[kids[kids.length - 1]].b) / 2; }
      else b = left + sw[id] / 2;
      pos[id] = { b, d: horiz ? start[depthOf[id]] + thick(by[id]) / 2 : start[depthOf[id]] + levelT[depthOf[id]] / 2 };
    };
    let cursor = 0;
    roots.forEach((r) => { span(r); place(r, cursor); cursor += sw[r] + GAPB * 3; });
    const r0 = pos[roots[0]] ? pos[roots[0]].b : 0;
    const out = {};
    map.nodes.forEach((n) => { const q = pos[n.id]; if (q) out[n.id] = horiz ? { x: q.d, y: q.b - r0 } : { x: q.b - r0, y: q.d }; });
    if (only) return out;
    Object.keys(out).forEach((id) => { by[id].x = out[id].x; by[id].y = out[id].y; });
    return out;
  };

  /* ── geometria ── */
  MS.border = (n, tx, ty) => {            // punto del bordo del rettangolo del nodo verso (tx,ty)
    const dx = tx - n.x, dy = ty - n.y;
    if (!dx && !dy) return { x: n.x, y: n.y };
    const hw = n._w / 2 + 2, hh = n._h / 2 + 2;
    const s = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
    return { x: n.x + dx * s, y: n.y + dy * s };
  };

  /* Un arco = due curve di Bézier che passano per il punto “m” (la maniglia, cioè la pillola con la frase).
     Finché l'utente non lo tocca (nessun off) l'arco verticale padre→figlio è una S pulita. */
  MS.edgeGeom = (a, b, l, isTree, orient) => {
    const hasOff = l.off && (l.off.dx || l.off.dy);
    const ca = { x: a.x, y: a.y }, cb = { x: b.x, y: b.y };
    const dist = Math.hypot(cb.x - ca.x, cb.y - ca.y) || 1;
    if (!hasOff && isTree && orient !== "v" && cb.x - ca.x > (a._w + b._w) / 2 + 60) {
      const p0 = { x: ca.x + a._w / 2, y: ca.y }, p3 = { x: cb.x - b._w / 2 - 1, y: cb.y };
      const k = (p3.x - p0.x) * 0.5;
      const mid = { x: (p0.x + p3.x) / 2, y: (p0.y + p3.y) / 2 };
      return { d: `M${p0.x.toFixed(1)},${p0.y.toFixed(1)} C${(p0.x + k).toFixed(1)},${p0.y.toFixed(1)} ${(p3.x - k).toFixed(1)},${p3.y.toFixed(1)} ${p3.x.toFixed(1)},${p3.y.toFixed(1)}`, m: mid, auto: mid, p0, p3 };
    }
    if (!hasOff && isTree && orient === "v" && cb.y - ca.y > (a._h + b._h) / 2 + 36) {
      const p0 = { x: ca.x, y: ca.y + a._h / 2 }, p3 = { x: cb.x, y: cb.y - b._h / 2 - 1 };
      const k = (p3.y - p0.y) * 0.5;
      const mid = { x: (p0.x + p3.x) / 2, y: (p0.y + p3.y) / 2 };
      return { d: `M${p0.x.toFixed(1)},${p0.y.toFixed(1)} C${p0.x.toFixed(1)},${(p0.y + k).toFixed(1)} ${p3.x.toFixed(1)},${(p3.y - k).toFixed(1)} ${p3.x.toFixed(1)},${p3.y.toFixed(1)}`, m: mid, auto: mid, p0, p3 };
    }
    // arco libero: base = centro, spostato di lato se non è un arco padre→figlio (così non passa sopra i nodi)
    const nx = -(cb.y - ca.y) / dist, ny = (cb.x - ca.x) / dist;
    const bow = isTree ? 0 : Math.min(120, dist * 0.22) * (l._side || 1);
    const auto = { x: (ca.x + cb.x) / 2 + nx * bow, y: (ca.y + cb.y) / 2 + ny * bow };
    const m = hasOff ? { x: auto.x + l.off.dx, y: auto.y + l.off.dy } : auto;
    const p0 = MS.border(a, m.x, m.y), p3 = MS.border(b, m.x, m.y);
    const tx = (p3.x - p0.x), ty = (p3.y - p0.y), tl = Math.hypot(tx, ty) || 1;
    const ux = tx / tl, uy = ty / tl;
    const k1 = Math.hypot(m.x - p0.x, m.y - p0.y) * 0.5, k2 = Math.hypot(p3.x - m.x, p3.y - m.y) * 0.5;
    const f = (v) => v.toFixed(1);
    const c1 = { x: p0.x + (m.x - p0.x) * 0.5 - uy * 0, y: p0.y + (m.y - p0.y) * 0.5 };
    const d = `M${f(p0.x)},${f(p0.y)} C${f(c1.x)},${f(c1.y)} ${f(m.x - ux * k1 * 0.55)},${f(m.y - uy * k1 * 0.55)} ${f(m.x)},${f(m.y)} ` +
      `S${f(p3.x - (p3.x - m.x) * 0.5)},${f(p3.y - (p3.y - m.y) * 0.5)} ${f(p3.x)},${f(p3.y)}`;
    void k2;
    return { d, m, auto, p0, p3 };
  };
})();
