/* Map Studio — editor di mappe concettuali (nessun server, nessuna rete). */
(function () {
  "use strict";
  const MS = window.MS;
  const $ = (s, r) => (r || document).querySelector(s);
  const SVGNS = "http://www.w3.org/2000/svg";
  const el = (tag, attrs, parent) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs || {}) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
  /** icona (tratto) dentro un gruppo SVG, centrata in (x,y) */
  const icoPath = (parent, name, size, x, y, stroke, sw, cls) => {
    const g = el("g", { class: cls || "", transform: `translate(${x - size / 2},${y - size / 2}) scale(${size / 24})`, fill: "none", stroke: stroke || "currentColor", "stroke-width": sw || 2, "stroke-linecap": "round", "stroke-linejoin": "round", "pointer-events": "none" }, parent);
    el("path", { d: MS.icons[name] }, g); return g;
  };
  const H = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = MS.esc;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }, del(k) { try { localStorage.removeItem(k); } catch (e) { /* */ } } };

  /* ── colori ── */
  const PAL = [["#fde1e1", "#d96b6b"], ["#fdeecb", "#c4912a"], ["#d9f0e1", "#3f9a66"], ["#d8e8fa", "#3f84c9"], ["#e8defa", "#7f5cc4"], ["#fadfee", "#c24c8a"],
  ["#d9f1f1", "#35959b"], ["#ece7d6", "#8f845a"], ["#dfe6fb", "#5a72c0"], ["#f3e2d4", "#ad7448"]];
  const NEUTRAL = ["#f1ede4", "#a39a88"];
  const ROOTC = ["#4b3b7a", "#2f2456"];

  /* ── stato ── */
  const S = {
    p: null, mapId: null, view: "map", sel: new Set(), selEdge: null, selMap: null,
    tool: "select", labels: true, snap: false, focus: false, branch: false,
    undo: [], redo: [], last: "", dirty: false, file: null, studyMap: "all", summaryMap: null, cloze: {}, editDetail: false, editSummary: false, sumEditor: null,
    tree: null, hidden: new Set(), hover: null, space: false, q: "", openFolders: new Set(), folders: [], installPrompt: null,
  };
  const R = { nodes: {}, edges: {} };
  const cams = {};
  const svg = $("#svg"), gEdges = $("#gEdges"), gNodes = $("#gNodes"), gLabels = $("#gLabels"), gOver = $("#gOver"), world = $("#world"), stage = $("#stage"), app = $("#app");
  const mini = $("#mini");

  const curMap = () => S.p && S.p.maps.find((m) => m.id === S.mapId) || null;
  const nodeById = (m, id) => m.nodes.find((n) => n.id === id);
  const cam = () => (cams[S.mapId] = cams[S.mapId] || { x: 0, y: 0, k: 1, set: false });
  const groups = () => { const g = []; S.p.maps.forEach((m) => m.nodes.forEach((n) => n.group && !g.includes(n.group) && g.push(n.group))); return g; };
  const mapGroups = (m) => { const g = []; (m ? m.nodes : []).forEach((n) => n.group && !g.includes(n.group) && g.push(n.group)); return g; };
  const gcol = (name) => { if (!name) return NEUTRAL; const i = groups().indexOf(name); return PAL[(i < 0 ? 0 : i) % PAL.length]; };
  const mapColor = (i) => PAL[i % PAL.length][1];

  /* ── messaggi ── */
  let toastT = 0;
  function toast(msg, action, fn, ms) {
    const t = $("#toast");
    t.innerHTML = "";
    t.append(H("span", "", esc(msg)));
    if (action) { const b = H("button", "", esc(action)); b.onclick = () => { t.hidden = true; fn && fn(); }; t.append(b); }
    t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), ms || (action ? 7000 : 2600));
  }
  let hintT = 0;
  function hint(msg) { const h = $("#hint"); h.textContent = msg; h.classList.add("on"); clearTimeout(hintT); hintT = setTimeout(() => h.classList.remove("on"), 2600); }

  /* ── annulla / ripeti / salvataggio automatico ── */
  const snap = () => MS.serialize({ title: S.p.title, maps: S.p.maps, crossLinks: S.p.crossLinks, dismissed: S.p.dismissed });
  let autoT = 0;
  function commit() {
    const s = snap();
    if (s === S.last) return;
    S.undo.push(S.last); if (S.undo.length > 120) S.undo.shift();
    S.redo = []; S.last = s; setDirty(true);
    clearTimeout(autoT); autoT = setTimeout(autosave, 700);
    if (MS.ws.active) MS.ws.schedule();
    refreshPanels();
  }
  function autosave() { store.set("ms.auto.v1", MS.serialize(S.p)); }
  function restore(s) {
    const o = JSON.parse(s);
    S.p.title = o.title; S.p.maps = o.maps; S.p.crossLinks = o.crossLinks; S.p.dismissed = o.dismissed || [];
    if (!curMap()) S.mapId = S.p.maps[0] && S.p.maps[0].id;
    const m = curMap(); if (m) { const ids = new Set(m.nodes.map((n) => n.id)); S.sel = new Set([...S.sel].filter((i) => ids.has(i))); }
    S.selEdge = null; S.last = s; setDirty(true); renderAll();
  }
  function undo() { if (!S.undo.length) return; S.redo.push(S.last); restore(S.undo.pop()); hint("Annullato"); }
  function redo() { if (!S.redo.length) return; S.undo.push(S.last); restore(S.redo.pop()); hint("Ripetuto"); }
  function setDirty(d) { S.dirty = d; if (S.p) store.set("ms.auto.dirty", d ? "1" : "0"); $("#dirty").hidden = !d || MS.ws.active; document.title = (d ? "• " : "") + (S.p ? S.p.title : "") + " — Map Studio"; $("#btnUndo").disabled = !S.undo.length; $("#btnRedo").disabled = !S.redo.length; }

  /* ── camera ── */
  function applyCam() {
    const c = cam();
    world.setAttribute("transform", `translate(${c.x},${c.y}) scale(${c.k})`);
    const dots = $("#dots"); if (dots) dots.setAttribute("patternTransform", `translate(${c.x},${c.y}) scale(${c.k})`);
    $("#zoombox .z") && ($("#zoombox .z").textContent = Math.round(c.k * 100) + "%");
    drawMini();
  }
  const sw = () => stage.clientWidth, sh = () => stage.clientHeight;
  const toWorld = (e) => { const r = svg.getBoundingClientRect(); const c = cam(); return { x: (e.clientX - r.left - c.x) / c.k, y: (e.clientY - r.top - c.y) / c.k, sx: e.clientX - r.left, sy: e.clientY - r.top }; };
  function tween(ms, fn, done) {
    const t0 = performance.now();
    const step = (t) => { const u = clamp((t - t0) / ms, 0, 1), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; fn(e); if (u < 1) requestAnimationFrame(step); else done && done(); };
    requestAnimationFrame(step);
  }
  function animCam(to, ms) {
    const c = cam(), f = { x: c.x, y: c.y, k: c.k };
    tween(ms || 380, (e) => { c.x = f.x + (to.x - f.x) * e; c.y = f.y + (to.y - f.y) * e; c.k = f.k + (to.k - f.k) * e; applyCam(); });
  }
  function bounds(m, only) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    (m || curMap()).nodes.forEach((n) => { if (S.hidden.has(n.id) || (only && !only.has(n.id))) return; MS.size(m || curMap(), n); x0 = Math.min(x0, n.x - n._w / 2); x1 = Math.max(x1, n.x + n._w / 2); y0 = Math.min(y0, n.y - n._h / 2); y1 = Math.max(y1, n.y + n._h / 2); });
    return x0 > x1 ? { x0: -100, y0: -60, x1: 100, y1: 60 } : { x0, y0, x1, y1 };
  }
  function fitTarget(only) {
    const small = sw() < 640;
    const b = bounds(curMap(), only), pad = small ? 30 : 70, left = small ? 50 : 70; // spazio per la barra strumenti
    const k = clamp(Math.min((sw() - pad - left) / (b.x1 - b.x0), (sh() - pad * 1.6) / (b.y1 - b.y0)), 0.12, 1.15);
    return { k, x: left + (sw() - left - pad / 2 - (b.x1 - b.x0) * k) / 2 - b.x0 * k + pad / 4, y: (sh() - (b.y1 - b.y0) * k) / 2 - b.y0 * k };
  }
  function fit(animate, only, readable) {
    let t = fitTarget(only); const c = cam(); c.set = true; const m = curMap();
    if (readable && m && t.k < 0.75) {                       // mappa grande: parti a una dimensione leggibile, radice in vista
      const b = bounds(m), root = nodeById(m, m.root) || m.nodes[0], k = 0.8;
      t = (m.orient || "v") === "h" ? { k, x: 90 - b.x0 * k, y: sh() / 2 - root.y * k } : { k, x: sw() / 2 - root.x * k, y: 80 - b.y0 * k };
    }
    if (animate) animCam(t); else { Object.assign(c, t); applyCam(); }
  }
  function zoomAt(f, cx, cy, animate) {
    const c = cam(); if (cx == null) { cx = sw() / 2; cy = sh() / 2; }
    const k = clamp(c.k * f, 0.1, 3.5), r = k / c.k, to = { x: cx - (cx - c.x) * r, y: cy - (cy - c.y) * r, k };
    if (animate) animCam(to, 200); else { Object.assign(c, to); applyCam(); }
  }
  /** Abilita pinch-to-zoom e scorrimento a due dita su una vista SVG (#svg / #ov). */
  function attachPinch(target, getCam, apply, minK, maxK, onStart) {
    const ptrs = new Map();
    let st = null;
    const pair = () => { const a = [...ptrs.values()]; return [a[0], a[1]]; };
    const midDist = (p1, p2, r) => ({
      cx: (p1.x + p2.x) / 2 - r.left,
      cy: (p1.y + p2.y) / 2 - r.top,
      dist: Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1,
    });
    target.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 2) {
        onStart && onStart();
        const r = target.getBoundingClientRect(), c = getCam();
        if (!c) return;
        const [p1, p2] = pair(), md = midDist(p1, p2, r);
        st = { dist: md.dist, k0: c.k, wx: (md.cx - c.x) / c.k, wy: (md.cy - c.y) / c.k };
      }
    }, true);
    window.addEventListener("pointermove", (e) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!st || ptrs.size < 2) return;
      const r = target.getBoundingClientRect(), c = getCam();
      if (!c) return;
      const [p1, p2] = pair(), md = midDist(p1, p2, r);
      const k = clamp(st.k0 * (md.dist / st.dist), minK, maxK);
      c.k = k; c.x = md.cx - st.wx * k; c.y = md.cy - st.wy * k;
      apply();
    }, true);
    const end = (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) st = null; };
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
    target.addEventListener("gesturestart", (e) => e.preventDefault());
    target.addEventListener("gesturechange", (e) => e.preventDefault());
    return () => !!st;
  }
  function centerOn(id, k, animate) {
    const n = nodeById(curMap(), id); if (!n) return; const c = cam(); const kk = k || Math.max(c.k, 0.95);
    const right = app.dataset.right === "open" ? 0 : 0;
    const to = { k: kk, x: sw() / 2 - n.x * kk + right, y: sh() / 2 - n.y * kk };
    if (animate === false) { Object.assign(c, to); applyCam(); } else animCam(to, 450);
  }

  /* ── costruzione della mappa ── */
  function nodeEl(m, n) {
    const root = m.root === n.id;
    const [fill, stroke] = root ? ROOTC : gcol(n.group);
    const g = el("g", { class: "n" + (root ? " root" : ""), "data-id": n.id });
    el("rect", { class: "body", rx: root ? 16 : 11, width: n._w, height: n._h, fill, stroke }, g);
    const t = el("text", { "text-anchor": "middle", "font-size": n._size }, g);
    n._lines.forEach((ln, i) => { const s = el("tspan", { x: n._w / 2, y: n._h / 2 + (i - (n._lines.length - 1) / 2) * n._lh + n._size * 0.34 }, t); s.textContent = ln; });
    const kids = (S.tree.children[n.id] || []);
    if (String(n.detail).trim()) { const i = el("g", { class: "info", transform: `translate(${n._w - 2},-1)` }, g); el("circle", { r: 8 }, i); const tx = el("text", { "text-anchor": "middle", y: 3.6 }, i); tx.textContent = "i"; i.append(Object.assign(el("title"), { textContent: "Ha dettagli: clic per leggerli" })); }
    if (kids.length) {
      const f = el("g", { class: "fold" + (n.collapsed ? " on" : ""), transform: (m.orient || "v") === "h" ? `translate(${n._w + 1},${n._h / 2})` : `translate(${n._w / 2},${n._h + 1})` }, g);
      el("circle", { r: 9 }, f); if (n.collapsed) { const tx = el("text", { "text-anchor": "middle", y: 4 }, f); tx.textContent = "+" + MS.descendants(S.tree, n.id).length; } else icoPath(f, "minus", 12, 0, 0, "var(--ink)", 2.6);
      if (n.collapsed) { f.querySelector("circle").setAttribute("r", 13); }
    }
    const cx = MS.crossOf(S.p, m.id, n.id);
    if (cx.length) { const b = el("g", { class: "badge", transform: `translate(2,-1)` }, g); el("circle", { r: 10 }, b); icoPath(b, "external", 11, cx.length > 1 ? -2.5 : 0, 0, "#fff", 2.8); if (cx.length > 1) { const tx = el("text", { "text-anchor": "middle", x: 5.5, y: 3.5 }, b); tx.textContent = cx.length; } b.append(Object.assign(el("title"), { textContent: "Collegato ad altre mappe" })); }
    return g;
  }
  function build() {
    gEdges.textContent = ""; gNodes.textContent = ""; gLabels.textContent = ""; gOver.textContent = "";
    R.nodes = {}; R.edges = {};
    const m = curMap(); if (!m) return;
    S.tree = MS.tree(m); S.hidden = MS.hiddenSet(m, S.tree);
    m.nodes.forEach((n) => MS.size(m, n));
    m.links.forEach((l, i) => { l._side = i % 2 ? 1 : -1; });
    m.links.forEach((l) => {
      const cross = !S.tree.treeLink.has(l.id);
      const g = el("g", { class: "edge" + (cross ? " cross" : ""), "data-id": l.id }, gEdges);
      const hit = el("path", { class: "hit" }, g), line = el("path", { class: "line", "marker-end": cross ? "url(#arrx)" : "url(#arr)" }, g);
      const lg = el("g", { class: "lab" + (cross ? " cross" : "") + (l.label.trim() ? "" : " empty"), "data-id": l.id }, gLabels);
      const rect = el("rect", { rx: 10, height: 22, y: -11 }, lg), tx = el("text", { "text-anchor": "middle", y: 4 }, lg);
      R.edges[l.id] = { g, hit, line, lg, rect, tx, cross };
    });
    m.nodes.forEach((n) => { const g = nodeEl(m, n); gNodes.append(g); R.nodes[n.id] = g; });
    updateGeom(); paintSel(); applyCam(); renderLegend(m);
  }
  function renderLegend(m) {
    const lg = $("#legend"); const used = []; m.nodes.forEach((n) => n.group && !used.includes(n.group) && used.push(n.group));
    lg.textContent = ""; lg.hidden = !used.length || S.view !== "map";
    used.forEach((g) => { const c = gcol(g); lg.append(H("span", "lg", "<i style='background:" + c[0] + ";border-color:" + c[1] + "'></i>" + esc(g))); });
  }
  function updateGeom() {
    const m = curMap(); if (!m) return;
    const by = MS.byId(m);
    m.nodes.forEach((n) => { const g = R.nodes[n.id]; if (!g) return; g.setAttribute("transform", `translate(${(n.x - n._w / 2).toFixed(1)},${(n.y - n._h / 2).toFixed(1)})`); g.style.display = S.hidden.has(n.id) ? "none" : ""; });
    m.links.forEach((l) => {
      const r = R.edges[l.id], a = by[l.from], b = by[l.to]; if (!r || !a || !b) return;
      const hid = S.hidden.has(l.from) || S.hidden.has(l.to);
      r.g.style.display = hid ? "none" : ""; r.lg.style.display = hid || (!S.labels && l.label.trim() && S.selEdge !== l.id) ? "none" : "";
      if (hid) return;
      const geo = MS.edgeGeom(a, b, l, !r.cross, m.orient || "v");
      r.line.setAttribute("d", geo.d); r.hit.setAttribute("d", geo.d);
      const txt = l.label.trim();
      if (r.txt !== txt) { r.tx.textContent = txt; r.w = txt ? MS.textW(txt, 12, 400, true) + 20 : 18; r.rect.setAttribute("width", r.w); r.rect.setAttribute("x", -r.w / 2); r.rect.setAttribute("height", txt ? 22 : 18); r.rect.setAttribute("y", txt ? -11 : -9); r.lg.classList.toggle("empty", !txt); r.txt = txt; }
      r.lg.setAttribute("transform", `translate(${geo.m.x.toFixed(1)},${geo.m.y.toFixed(1)})`);
      r.geo = geo;
    });
    drawOver();
  }

  /* ── selezione ── */
  function paintSel() {
    const m = curMap(); if (!m) return;
    Object.keys(R.nodes).forEach((id) => R.nodes[id].classList.toggle("sel", S.sel.has(id)));
    Object.keys(R.edges).forEach((id) => { const r = R.edges[id]; r.g.classList.toggle("sel", S.selEdge === id); r.lg.classList.toggle("sel", S.selEdge === id); });
    const focusIds = new Set();
    if (S.focus && S.sel.size) S.sel.forEach((id) => { focusIds.add(id); m.links.forEach((l) => { if (l.from === id) focusIds.add(l.to); if (l.to === id) focusIds.add(l.from); }); });
    Object.keys(R.nodes).forEach((id) => R.nodes[id].classList.toggle("dim", S.focus && S.sel.size > 0 && !focusIds.has(id)));
    m.links.forEach((l) => { const r = R.edges[l.id]; const d = S.focus && S.sel.size > 0 && !(focusIds.has(l.from) && focusIds.has(l.to) && (S.sel.has(l.from) || S.sel.has(l.to))); r.g.classList.toggle("dim", d); r.lg.classList.toggle("dim", d); });
    updateGeom();
  }
  const isTouchUi = () => innerWidth < 900 || !!(window.matchMedia && matchMedia("(pointer: coarse)").matches);
  function select(ids, add) {
    if (S.editDetail && !(S.sel.size === 1 && [].concat(ids).length === 1 && S.sel.has([].concat(ids)[0]))) { S.dte && S.dte.flush(); S.editDetail = false; S.dte = null; }
    const ae = document.activeElement; if (ae && ae !== document.body && $("#right").contains(ae)) ae.blur();          // salva ciò che si sta scrivendo nel pannello
    if (!add) S.sel = new Set();
    (Array.isArray(ids) ? ids : [ids]).forEach((i) => i && S.sel.add(i));
    S.selEdge = null; paintSel(); refreshPanels(); if (S.sel.size && !isTouchUi()) openRight(); else syncChrome();
  }
  function clearSel() { S.sel = new Set(); S.selEdge = null; paintSel(); refreshPanels(); syncChrome(); }
  function syncChrome() {
    const top = $("#top");
    if (top) document.documentElement.style.setProperty("--top-h", top.offsetHeight + "px");
    const bd = $("#backdrop");
    if (bd) bd.hidden = !(innerWidth < 900 && (app.dataset.left === "open" || app.dataset.right === "open"));
    const bdBtn = $("#btnDetails");
    if (bdBtn) {
      const hasSel = S.view === "map" ? (S.sel.size > 0 || !!S.selEdge) : (S.view === "overview" && (!!S.selMap || !!S.ovSel));
      bdBtn.hidden = !(isTouchUi() && hasSel && app.dataset.right !== "open");
    }
  }
  function openRight() {
    if (innerWidth < 900 && app.dataset.left === "open") app.dataset.left = "closed";
    if (app.dataset.right !== "open") { app.dataset.right = "open"; syncChrome(); setTimeout(onResize, 20); }
    else syncChrome();
  }

  function drawOver() {
    gOver.textContent = "";
    const m = curMap();
    if (!m || S.sel.size !== 1 || S.view !== "map" || S.tool === "pan") return;
    const n = nodeById(m, [...S.sel][0]); if (!n || S.hidden.has(n.id)) return;
    const horiz = (m.orient || "v") === "h";
    const add = el("g", { class: "port", "data-act": "add", transform: horiz ? `translate(${n.x + n._w / 2 + 22},${n.y})` : `translate(${n.x},${n.y + n._h / 2 + 30})` }, gOver);
    el("circle", { r: 12 }, add); icoPath(add, "plus", 15, 0, 0, "var(--accent)", 2.8, "pi"); add.append(Object.assign(el("title"), { textContent: "Aggiungi un concetto figlio (Tab)" }));
    const lk = el("g", { class: "port", "data-act": "link", transform: horiz ? `translate(${n.x},${n.y + n._h / 2 + 22})` : `translate(${n.x + n._w / 2 + 22},${n.y})` }, gOver);
    el("circle", { r: 12 }, lk); icoPath(lk, "arrow", 15, 0, 0, "var(--accent)", 2.8, "pi"); lk.append(Object.assign(el("title"), { textContent: "Trascina su un altro concetto per collegarlo" }));
  }

  /* ── modifica: aggiungi / elimina / collega ── */
  function overlaps(m, x, y, w, h, skip) {
    return m.nodes.some((o) => o.id !== skip && !S.hidden.has(o.id) && Math.abs(o.x - x) < (o._w + w) / 2 + 14 && Math.abs(o.y - y) < (o._h + h) / 2 + 14);
  }
  function freeSpot(m, x, y, w, h, skip) { let i = 0; while (overlaps(m, x, y, w, h, skip) && i < 120) { x += 44; i++; } return { x, y }; }
  function addNode(x, y, label) {
    const m = curMap(); const n = MS.newNode(m, label || "", x, y); MS.size(m, n); const p = freeSpot(m, x, y, n._w, n._h, n.id); n.x = p.x; n.y = p.y; return n;
  }
  function addChild(pid, label) {
    const m = curMap(), p = nodeById(m, pid); if (!p) return null;
    if (p.collapsed) { p.collapsed = false; build(); }                 // altrimenti il nuovo figlio nascerebbe nascosto
    const kids = (S.tree.children[pid] || []).map((c) => nodeById(m, c)).filter(Boolean);
    const horiz = (m.orient || "v") === "h";
    const n = horiz
      ? MS.newNode(m, label || "", kids.length ? Math.min(...kids.map((k) => k.x - k._w / 2)) + 42 : p.x + p._w / 2 + 190, kids.length ? Math.max(...kids.map((k) => k.y + k._h / 2)) + 40 : p.y)
      : MS.newNode(m, label || "", kids.length ? Math.max(...kids.map((k) => k.x + k._w / 2)) + 110 : p.x, p.y + p._h / 2 + 118);
    n.group = p.group || ""; MS.size(m, n);
    const sp = horiz ? (() => { let y = n.y, i = 0; while (overlaps(m, n.x, y, 160, 44, n.id) && i < 80) { y += 54; i++; } return { x: n.x, y }; })() : freeSpot(m, n.x, n.y, 150, 44, n.id);
    n.x = sp.x; n.y = sp.y;
    const l = { id: MS.uid("l"), from: pid, to: n.id, label: "" }; m.links.push(l);
    build(); select(n.id); return { n, l };
  }
  function addSibling(id) {
    const m = curMap(); const par = S.tree.parent[id]; if (!par) return null; return addChild(par);
  }
  function deleteSel(branch) {
    const m = curMap(); if (!m) return;
    if (S.selEdge) { m.links = m.links.filter((l) => l.id !== S.selEdge); S.selEdge = null; build(); commit(); return; }
    const ids = new Set(S.sel); if (!ids.size) return;
    const tree = S.tree;
    if (branch === true) [...ids].forEach((i) => MS.descendants(tree, i).forEach((d) => ids.add(d)));
    if (ids.size >= m.nodes.length) { toast("Una mappa deve avere almeno un concetto."); return; }
    // senza «ramo»: i figli non restano scollegati, passano al concetto superiore più vicino che sopravvive
    const add = [];
    let newRoot = m.root;
    if (ids.has(m.root)) { const first = (tree.children[m.root] || []).find((c) => !ids.has(c)); newRoot = first || m.nodes.find((n) => !ids.has(n.id)).id; }
    const survivor = (d) => { let x = tree.parent[d]; while (x && ids.has(x)) x = tree.parent[x]; return x || null; };
    if (branch !== true) ids.forEach((d) => (tree.children[d] || []).filter((c) => !ids.has(c)).forEach((c) => {
      const dest = survivor(d) || (c !== newRoot ? newRoot : null); if (!dest || dest === c) return;
      const old = m.links.find((l) => l.from === d && l.to === c);
      if (!m.links.some((l) => l.from === dest && l.to === c) && !add.some((l) => l.from === dest && l.to === c)) add.push({ id: MS.uid("l"), from: dest, to: c, label: old ? old.label : "" });
    }));
    m.nodes = m.nodes.filter((n) => !ids.has(n.id)); m.links = m.links.filter((l) => !ids.has(l.from) && !ids.has(l.to)); m.links.push(...add);
    S.p.crossLinks = S.p.crossLinks.filter((c) => !(c.a.m === m.id && ids.has(c.a.n)) && !(c.b.m === m.id && ids.has(c.b.n)));
    if (ids.has(m.root)) m.root = newRoot;
    S.sel = new Set(); build(); commit();
    hint(ids.size + (ids.size > 1 ? " concetti eliminati" : " concetto eliminato") + (add.length ? ", i figli sono passati al concetto superiore" : "") + " — Ctrl+Z annulla");
  }
  function connect(a, b) {
    const m = curMap(); if (a === b) return null;
    if (m.links.some((l) => (l.from === a && l.to === b))) { toast("Questo collegamento esiste già."); return null; }
    const l = { id: MS.uid("l"), from: a, to: b, label: "" }; m.links.push(l); build(); return l;
  }
  function toggleFold(id) { const m = curMap(), n = nodeById(m, id); n.collapsed = !n.collapsed; build(); commit(); }

  /* ── modifica del testo sul posto ── */
  let inl = null;
  function closeInline(commitIt) {
    if (!inl) return; const x = inl; inl = null; $("#inline").hidden = true; $("#inline").textContent = "";
    if (commitIt) x.done(x.input.value); else x.cancel && x.cancel();
  }
  function openInline(wx, wy, w, value, opts) {
    closeInline(true);
    const c = cam(), box = $("#inline"); box.textContent = ""; box.hidden = false;
    const input = opts.multi ? H("textarea") : H("input"); input.value = value; input.setAttribute("aria-label", opts.label || "Modifica");
    const px = Math.max(w * c.k, opts.min || 150);
    box.style.left = c.x + wx * c.k - px / 2 + "px"; box.style.top = c.y + wy * c.k - (opts.h || 38) * c.k / 2 + "px"; box.style.width = px + "px";
    input.style.fontSize = Math.max(13, (opts.size || 14) * c.k) + "px";
    if (opts.multi) { input.rows = 1; input.style.height = "auto"; const grow = () => { input.style.height = "auto"; input.style.height = input.scrollHeight + 4 + "px"; }; input.addEventListener("input", grow); setTimeout(grow, 0); }
    box.append(input);
    let finished = false;
    inl = { input, done: (v) => { if (finished) return; finished = true; opts.done(v); }, cancel: () => { if (finished) return; finished = true; opts.cancel && opts.cancel(); } };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !(opts.multi && e.shiftKey)) { e.preventDefault(); e.stopPropagation(); const x = inl; closeInline(true); x && x.next && x.next(); opts.after && opts.after(); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeInline(false); }
      else if (e.key === "Tab" && opts.tab) { e.preventDefault(); closeInline(true); opts.tab(); }
      e.stopPropagation();
    });
    input.addEventListener("blur", () => setTimeout(() => { if (inl && inl.input === input) closeInline(true); }, 0));
    input.focus(); input.select();          // subito: chi scrive velocemente non deve perdere lettere
  }
  function editNode(id, opts) {
    const m = curMap(), n = nodeById(m, id); if (!n) return; opts = opts || {};
    openInline(n.x, n.y, Math.max(n._w, 170), n.label, {
      multi: true, label: "Testo del concetto", size: n._size, h: n._h, min: 150,
      done: (v) => { v = v.replace(/\s+/g, " ").trim(); if (!v && opts.isNew) { m.nodes = m.nodes.filter((x) => x.id !== id); m.links = m.links.filter((l) => l.from !== id && l.to !== id); S.sel = new Set(); build(); refreshPanels(); return; } if (v !== n.label) { const left = n.x - n._w / 2; n.label = v || n.label; MS.size(m, n); if ((m.orient || "v") === "h" && m.root !== n.id) n.x = left + n._w / 2; if (opts.isNew && overlaps(m, n.x, n.y, n._w, n._h, n.id)) { const sp = freeSpot(m, n.x, n.y, n._w, n._h, n.id); n.x = sp.x; n.y = sp.y; } } build(); if (opts.thenLink) { editLink(opts.thenLink, { isNew: true }); if (!inl) commit(); } else commit(); },        // concetto + frase = un solo passo di cronologia
      cancel: () => { if (opts.isNew && !n.label.trim()) { m.nodes = m.nodes.filter((x) => x.id !== id); m.links = m.links.filter((l) => l.from !== id && l.to !== id); S.sel = new Set(); build(); refreshPanels(); } },
    });
  }
  function editLink(id, opts) {
    const m = curMap(), l = m.links.find((x) => x.id === id), r = R.edges[id]; if (!l || !r) return; opts = opts || {};
    if (!r.geo) { const by = MS.byId(m); r.geo = MS.edgeGeom(by[l.from], by[l.to], l, !r.cross, m.orient || "v"); }
    S.selEdge = id; S.sel = new Set(); paintSel();
    openInline(r.geo.m.x, r.geo.m.y, 190, l.label, {
      label: "Frase del collegamento (facoltativa)", size: 13, h: 34, min: 190,
      done: (v) => { l.label = v.replace(/\s+/g, " ").trim(); build(); paintSel(); commit(); },
      cancel: () => { if (opts.isNew) { build(); paintSel(); commit(); } },                       // la frase è facoltativa: il collegamento resta anche senza
    });
  }
  function newNodeAt(wx, wy, fromId) {
    const m = curMap(); let n, l = null;
    if (fromId) { const r = addChild(fromId); n = r.n; l = r.l; n.x = wx; n.y = wy; updateGeom(); }
    else { n = addNode(wx, wy, ""); build(); select(n.id); }
    editNode(n.id, { isNew: true, thenLink: l && l.id });
  }

  /* ── interazione con il mouse / tocco ── */
  let drag = null, lpT = 0;
  const clearLP = () => { if (lpT) { clearTimeout(lpT); lpT = 0; } };
  const startLP = (e) => {
    if (e.pointerType !== "touch") return;
    clearLP();
    const cx = e.clientX, cy = e.clientY, tgt = e.target;
    lpT = setTimeout(() => {
      lpT = 0;
      if (isPinchingSvg() || (drag && drag.moved)) return;
      cancelMapDrag();
      onCtx({ target: tgt, clientX: cx, clientY: cy, preventDefault() { } });
    }, 520);
  };
  function cancelMapDrag() {
    clearLP();
    if (!drag) return;
    if (drag.type === "box") drag.rect.remove();
    else if (drag.type === "connect") { drag.line.remove(); paintSel(); }
    else if (drag.type === "node" && drag.moved) {
      const m = curMap();
      Object.keys(drag.start).forEach((i) => { const n = nodeById(m, i); if (n) { n.x = drag.start[i].x; n.y = drag.start[i].y; } });
      updateGeom(); drawMini();
    }
    drag = null; svg.classList.remove("panning");
  }
  const isPinchingSvg = attachPinch(svg, cam, applyCam, 0.1, 3.5, cancelMapDrag);
  svg.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  svg.addEventListener("dblclick", onDbl);
  svg.addEventListener("contextmenu", onCtx);
  svg.addEventListener("wheel", (e) => { if (S.view !== "map") return; e.preventDefault(); const p = toWorld(e); zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), p.sx, p.sy); }, { passive: false });
  svg.addEventListener("pointerover", (e) => { const g = e.target.closest && e.target.closest(".n"); hover(g ? g.dataset.id : null); });
  svg.addEventListener("pointerleave", () => hover(null));

  function hover(id) {
    if (S.hover === id) return; S.hover = id; const m = curMap(); if (!m) return;
    m.links.forEach((l) => { const r = R.edges[l.id]; if (r) r.g.classList.toggle("flow", !!id && (l.from === id || l.to === id)); });
  }
  function onDown(e) {
    if (S.view !== "map" || e.button === 2 || isPinchingSvg()) return;
    closeInline(true); hideMenu();
    const t = e.target, m = curMap(); if (!m) return;
    const nodeG = t.closest(".n"), labG = t.closest(".lab"), port = t.closest(".port"), edge = t.closest(".edge"), badge = t.closest(".badge"), fold = t.closest(".fold"), info = t.closest(".info");
    if ((nodeG || labG) && !port && !fold && !badge && !info) startLP(e);
    const p = toWorld(e);
    try { svg.setPointerCapture && e.pointerId != null && svg.setPointerCapture(e.pointerId); } catch (ex) { }
    if (e.button === 1 || S.tool === "pan" || S.space) { drag = { type: "pan", sx: e.clientX, sy: e.clientY, c0: { ...cam() } }; svg.classList.add("panning"); return; }
    if (port) {
      const id = [...S.sel][0];
      if (port.dataset.act === "add") { e.preventDefault(); const r = addChild(id); editNode(r.n.id, { isNew: true, thenLink: r.l.id }); drag = null; return; }
      drag = { type: "connect", from: id, p, line: el("path", { class: "tmp" }, gOver) }; return;
    }
    if (fold) { toggleFold(nodeG.dataset.id); return; }
    if (badge) { showXMenu(nodeG.dataset.id, e.clientX, e.clientY); return; }
    if (info && e.pointerType !== "touch") { select(nodeG.dataset.id); S.editDetail = false; openRight(); return; }
    if (nodeG) {
      const id = nodeG.dataset.id;
      if (S.tool === "link") { drag = { type: "connect", from: id, p, line: el("path", { class: "tmp" }, gOver) }; return; }
      if (e.shiftKey || e.ctrlKey || e.metaKey) { if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id); S.selEdge = null; paintSel(); refreshPanels(); if (!S.sel.has(id)) return; }
      else if (!S.sel.has(id)) select(id);
      else { S.selEdge = null; }
      const ids = new Set(S.sel);
      if (S.branch || e.altKey) [...ids].forEach((i) => MS.descendants(S.tree, i).forEach((d) => ids.add(d)));
      const start = {}; ids.forEach((i) => { const n = nodeById(m, i); if (n) start[i] = { x: n.x, y: n.y }; });
      drag = { type: "node", id, start, p, sx: e.clientX, sy: e.clientY, moved: false, wasInfo: !!info, shift: e.shiftKey || e.ctrlKey || e.metaKey }; return;
    }
    if (labG) {
      const id = labG.dataset.id, l = m.links.find((x) => x.id === id), r = R.edges[id];
      if (!r || !r.geo) return;
      S.selEdge = id; S.sel = new Set(); paintSel(); refreshPanels(); if (!isTouchUi()) openRight(); else syncChrome();
      drag = { type: "label", id, grab: { x: p.x - r.geo.m.x, y: p.y - r.geo.m.y }, moved: false, sx: e.clientX, sy: e.clientY }; void l; return;
    }
    if (edge) { S.selEdge = edge.dataset.id; S.sel = new Set(); paintSel(); refreshPanels(); if (!isTouchUi()) openRight(); else syncChrome(); return; }
    // sfondo
    if (S.tool === "add") { const x = S.snap ? Math.round(p.x / 20) * 20 : p.x, y = S.snap ? Math.round(p.y / 20) * 20 : p.y, from = S.sel.size === 1 ? [...S.sel][0] : null; e.preventDefault(); setTool("select"); newNodeAt(x, y, from); return; }   // preventDefault: il browser non deve togliere il focus all'editor appena aperto
    if (e.shiftKey) { drag = { type: "box", p, rect: el("rect", { class: "rubber" }, gOver), add: e.ctrlKey }; return; }
    drag = { type: "pan", sx: e.clientX, sy: e.clientY, c0: { ...cam() }, bg: true, moved: false }; svg.classList.add("panning");
    startLP(e);
  }
  function onMove(e) {
    if (!drag || isPinchingSvg()) { clearLP(); return; }
    if (e.pointerType === "mouse" && e.buttons === 0) { onUp(e); return; }          // il mouse non è più premuto: chiudi il gesto
    const slop = e.pointerType === "touch" ? 8 : 4;
    if (drag.sx != null && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > slop) clearLP();
    const m = curMap(); const p = toWorld(e);
    if (drag.type === "pan") { const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy; if (Math.hypot(dx, dy) > slop) drag.moved = true; const c = cam(); c.x = drag.c0.x + dx; c.y = drag.c0.y + dy; applyCam(); }
    else if (drag.type === "node") {
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < slop) return; drag.moved = true;
      const dx = p.x - drag.p.x, dy = p.y - drag.p.y;
      Object.keys(drag.start).forEach((i) => { const n = nodeById(m, i); let x = drag.start[i].x + dx, y = drag.start[i].y + dy; if (S.snap) { x = Math.round(x / 20) * 20; y = Math.round(y / 20) * 20; } n.x = x; n.y = y; });
      updateGeom(); drawMini();
    } else if (drag.type === "label") {
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return; drag.moved = true;
      const l = m.links.find((x) => x.id === drag.id), r = R.edges[drag.id];
      const a = nodeById(m, l.from), b = nodeById(m, l.to); const base = MS.edgeGeom(a, b, Object.assign({}, l, { off: null }), !r.cross, m.orient || "v").auto;
      l.off = { dx: p.x - drag.grab.x - base.x, dy: p.y - drag.grab.y - base.y }; updateGeom();
    } else if (drag.type === "box") {
      const x = Math.min(drag.p.x, p.x), y = Math.min(drag.p.y, p.y), w = Math.abs(p.x - drag.p.x), h = Math.abs(p.y - drag.p.y);
      drag.rect.setAttribute("x", x); drag.rect.setAttribute("y", y); drag.rect.setAttribute("width", w); drag.rect.setAttribute("height", h); drag.box = { x, y, w, h };
    } else if (drag.type === "connect") {
      const a = nodeById(m, drag.from); const s = MS.border(a, p.x, p.y);
      drag.line.setAttribute("d", `M${s.x},${s.y} L${p.x},${p.y}`);
      const tgt = nodeAt(p.x, p.y, drag.from); Object.keys(R.nodes).forEach((id) => R.nodes[id].classList.toggle("sel", S.sel.has(id) || id === (tgt && tgt.id))); drag.tgt = tgt;
    }
  }
  function nodeAt(x, y, skip) { const m = curMap(); return m.nodes.find((n) => n.id !== skip && !S.hidden.has(n.id) && Math.abs(n.x - x) <= n._w / 2 && Math.abs(n.y - y) <= n._h / 2) || null; }
  function onUp(e) {
    clearLP();
    if (!drag) return; const d = drag; drag = null; svg.classList.remove("panning");
    const m = curMap();
    if (d.type === "node") {
      if (d.moved) commit();
      else if (!d.shift && S.sel.size > 1) select(d.id);
      else if (d.wasInfo) { S.editDetail = false; openRight(); }
      else if (!d.shift && app.dataset.right !== "open" && !isTouchUi()) openRight();
    } else if (d.type === "label") { if (d.moved) commit(); }
    else if (d.type === "pan") { if (d.bg && !d.moved) clearSel(); }
    else if (d.type === "box") {
      d.rect.remove();
      if (d.box && m) { const hit = m.nodes.filter((n) => !S.hidden.has(n.id) && n.x + n._w / 2 > d.box.x && n.x - n._w / 2 < d.box.x + d.box.w && n.y + n._h / 2 > d.box.y && n.y - n._h / 2 < d.box.y + d.box.h).map((n) => n.id); select(hit, d.add); }
    } else if (d.type === "connect") {
      d.line.remove(); paintSel();
      if (d.tgt) { const l = connect(d.from, d.tgt.id); if (l) { select(d.tgt.id); editLink(l.id, { isNew: true }); } }
      else { const p = toWorld(e); if (Math.hypot(p.x - d.p.x, p.y - d.p.y) > 40) { const r = addChild(d.from); r.n.x = p.x; r.n.y = p.y; updateGeom(); editNode(r.n.id, { isNew: true, thenLink: r.l.id }); } }
      if (S.tool === "link") setTool("select");
    }
  }
  function onDbl(e) {
    if (S.view !== "map") return; const t = document.elementFromPoint(e.clientX, e.clientY) || e.target, m = curMap(); const p = toWorld(e);   // con la cattura del puntatore e.target sarebbe l'svg
    const nodeG = t.closest(".n"), labG = t.closest(".lab");
    if (t.closest(".fold,.badge,.info,.port")) return;
    if (nodeG) { select(nodeG.dataset.id); editNode(nodeG.dataset.id); }
    else if (labG) editLink(labG.dataset.id);
    else if (!t.closest(".edge")) { closeInline(true); newNodeAt(p.x, p.y, S.sel.size === 1 ? [...S.sel][0] : null); }
    void m;
  }
  function onCtx(e) {
    if (S.view !== "map") return; e.preventDefault(); const t = e.target, m = curMap(), p = toWorld(e);
    const nodeG = t.closest(".n"), labG = t.closest(".lab");
    if (nodeG) {
      const id = nodeG.dataset.id; if (!S.sel.has(id)) select(id); const n = nodeById(m, id);
      showMenu([
        ["Aggiungi figlio", () => { const r = addChild(id); editNode(r.n.id, { isNew: true, thenLink: r.l.id }); }, "Tab"],
        ["Rinomina", () => editNode(id), "F2"],
        ["Scrivi i dettagli…", () => { S.editDetail = true; openRight(); renderRight(); }],
        S.tree.children[id] && S.tree.children[id].length ? [n.collapsed ? "Espandi ramo" : "Comprimi ramo", () => toggleFold(id)] : null,
        m.root !== id ? ["Imposta come radice", () => { m.root = id; MS.layoutMap(m); build(); commit(); }] : null, null,
        ["Elimina il concetto", () => deleteSel(false), "Canc"],
        S.tree.children[id] && S.tree.children[id].length ? ["Elimina tutto il ramo", () => deleteSel(true), "Maiusc+Canc"] : null,
      ], e.clientX, e.clientY);
    } else if (labG) {
      const id = labG.dataset.id; S.selEdge = id; S.sel = new Set(); paintSel(); refreshPanels();
      showMenu([["Modifica la frase", () => editLink(id), "F2"], ["Raddrizza l'arco", () => { const l = m.links.find((x) => x.id === id); l.off = null; updateGeom(); commit(); }], ["Inverti la direzione", () => invertLink(id)], null, ["Elimina il collegamento", () => deleteSel(false), "Canc"]], e.clientX, e.clientY);
    } else {
      showMenu([["Nuovo concetto qui", () => newNodeAt(p.x, p.y, null)], ["Riordina la mappa", relayout], ["Adatta alla finestra", () => fit(true), "0"]], e.clientX, e.clientY);
    }
  }
  function invertLink(id) { const m = curMap(), l = m.links.find((x) => x.id === id); if (!l) return; const f = l.from; l.from = l.to; l.to = f; build(); paintSel(); commit(); }

  /* ── menu a comparsa ── */
  function hideMenu() { $("#menu").hidden = true; }
  function showMenu(items, x, y) {
    const mn = $("#menu"); mn.textContent = "";
    items.forEach((it) => { if (!it) { mn.append(H("hr")); return; } const b = H("button", "", esc(it[0]) + (it[2] ? "<small>" + esc(it[2]) + "</small>" : "")); b.onclick = () => { hideMenu(); it[1](); }; mn.append(b); });
    mn.hidden = false; const r = mn.getBoundingClientRect();
    mn.style.left = Math.min(x, innerWidth - r.width - 8) + "px"; mn.style.top = Math.min(y, innerHeight - r.height - 8) + "px";
  }
  window.addEventListener("pointerdown", (e) => { if (!e.target.closest("#menu") && !e.target.closest("[aria-haspopup]")) hideMenu(); }, true);
  function showXMenu(nodeId, x, y) {
    const m = curMap(); const cx = MS.crossOf(S.p, m.id, nodeId);
    showMenu(cx.map((c) => [c.map.title.replace(/^\d+\.\s*/, "") + " · " + c.node.label, () => goto(c.map.id, c.node.id)]), x, y);
  }

  /* ── cambio mappa / vista ── */
  function setMap(id, opts) {
    closeInline(true); S.mapId = id; S.summaryMap = id; S.editSummary = false; S.sel = new Set(); S.selEdge = null; build();
    const c = cam(); if (!c.set) fit(false, null, true); else applyCam();
    renderLeft(); refreshPanels();
    if (S.view !== "map") setView("map");
  }
  function goto(mapId, nodeId) {
    if (S.view !== "map") setView("map", true);
    if (S.mapId !== mapId) setMap(mapId);
    if (nodeId) { select(nodeId); centerOn(nodeId); const g = R.nodes[nodeId]; if (g) { g.classList.remove("flash"); void g.getBoundingClientRect(); g.classList.add("flash"); setTimeout(() => g.classList.remove("flash"), 2400); } }
    renderLeft();
  }
  const showEl = (e, on) => { if (on) e.removeAttribute("hidden"); else e.setAttribute("hidden", ""); };
  const VIEWS = [["map", "Mappa"], ["overview", "Panoramica"], ["frasi", "Frasi"], ["ripasso", "Ripasso"], ["riassunto", "Riassunto"]];
  function openSummary(mapId) {
    S.summaryMap = mapId || S.mapId;
    S.editSummary = false; S.sumEditor = null;
    setView("riassunto");
  }
  function setView(v, silent) {
    if (S.view === "riassunto" && v !== "riassunto" && S.sumEditor) { S.sumEditor.flush(); S.sumEditor = null; S.editSummary = false; }
    const fromMap = S.view === "map";
    S.view = v; app.dataset.view = v; closeInline(true);
    if (v === "riassunto") {
      if (fromMap && S.mapId) S.summaryMap = S.mapId;
      else if (!S.summaryMap || (S.summaryMap !== "all" && !S.p.maps.some((m) => m.id === S.summaryMap))) S.summaryMap = S.mapId || (S.p.maps[0] && S.p.maps[0].id) || "all";
    }
    if (innerWidth < 900 && v !== "map") { app.dataset.left = "closed"; app.dataset.right = "closed"; }
    showEl($("#svg"), v === "map"); showEl($("#ov"), v === "overview"); $("#legend").hidden = v !== "map" || !$("#legend").children.length; $("#study").hidden = !(v === "frasi" || v === "ripasso" || v === "riassunto");
    $("#toolbox").hidden = v !== "map"; $("#zoombox").hidden = v !== "map"; $("#mini").hidden = v !== "map";
    renderViews(); syncChrome();
    if (v === "overview") renderOverview(); else if (v === "frasi" || v === "ripasso" || v === "riassunto") renderStudy(); else { build(); applyCam(); }
    if (!silent) refreshPanels();
  }
  function renderViews() {
    const nav = $("#views"); nav.textContent = "";
    VIEWS.forEach(([k, l]) => { const b = H("button", "", l); b.setAttribute("role", "tab"); b.setAttribute("aria-selected", S.view === k); b.onclick = () => setView(k); nav.append(b); });
  }

  /* ── riordino automatico (animato) ── */
  function relayout() {
    const m = curMap(); const to = MS.layoutMap(m, true); const from = {}; m.nodes.forEach((n) => (from[n.id] = { x: n.x, y: n.y }));
    tween(520, (e) => { m.nodes.forEach((n) => { if (to[n.id]) { n.x = from[n.id].x + (to[n.id].x - from[n.id].x) * e; n.y = from[n.id].y + (to[n.id].y - from[n.id].y) * e; } }); m.links.forEach((l) => (l.off = null)); updateGeom(); drawMini(); }, () => { commit(); fit(true); });
  }

  function flipOrient() { const m = curMap(); m.orient = (m.orient || "v") === "h" ? "v" : "h"; m.links.forEach((l) => (l.off = null)); build(); relayout(); }

  /* ── minimappa ── */
  function drawMini() {
    if (S.view !== "map") return; const m = curMap(); if (!m) return; const c = mini.getContext("2d"), W = mini.width, Hh = mini.height;
    c.clearRect(0, 0, W, Hh);
    const b = bounds(m), cm = cam(), vx0 = -cm.x / cm.k, vy0 = -cm.y / cm.k, vx1 = vx0 + sw() / cm.k, vy1 = vy0 + sh() / cm.k;
    const inside = b.x0 >= vx0 && b.x1 <= vx1 && b.y0 >= vy0 && b.y1 <= vy1;       // si vede già tutto: la minimappa servirebbe solo a coprire
    mini.style.display = inside ? "none" : ""; if (inside) return;
    const x0 = Math.min(b.x0, vx0), y0 = Math.min(b.y0, vy0), x1 = Math.max(b.x1, vx1), y1 = Math.max(b.y1, vy1), pad = 8;
    const k = Math.min((W - 2 * pad) / (x1 - x0), (Hh - 2 * pad) / (y1 - y0)); mini._t = { x0, y0, k, pad };
    m.nodes.forEach((n) => { if (S.hidden.has(n.id)) return; c.fillStyle = m.root === n.id ? ROOTC[0] : gcol(n.group)[1]; c.globalAlpha = 0.85; c.fillRect(pad + (n.x - n._w / 2 - x0) * k, pad + (n.y - n._h / 2 - y0) * k, Math.max(2, n._w * k), Math.max(2, n._h * k)); });
    c.globalAlpha = 1; c.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue("--accent") || "#5b4a8a"; c.lineWidth = 2;
    c.strokeRect(pad + (vx0 - x0) * k, pad + (vy0 - y0) * k, (vx1 - vx0) * k, (vy1 - vy0) * k);
  }
  mini.addEventListener("pointerdown", (e) => {
    const t = mini._t; if (!t) return; const mv = (ev) => { const r = mini.getBoundingClientRect(); const wx = (ev.clientX - r.left) * (mini.width / r.width), wy = (ev.clientY - r.top) * (mini.height / r.height); const x = (wx - t.pad) / t.k + t.x0, y = (wy - t.pad) / t.k + t.y0; const c = cam(); c.x = sw() / 2 - x * c.k; c.y = sh() / 2 - y * c.k; applyCam(); };
    mv(e); const up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); }; window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
  });

  /* ── barre degli strumenti ── */
  function setTool(t) { S.tool = t; svg.classList.toggle("tool-add", t === "add"); svg.classList.toggle("tool-link", t === "link"); svg.classList.toggle("pan", t === "pan"); renderToolbox(); drawOver(); if (t === "add") hint("Clicca sulla mappa per creare un concetto (selezionane uno prima per collegarlo)"); if (t === "link") hint("Trascina da un concetto a un altro per collegarli"); }
  function renderToolbox() {
    const tb = $("#toolbox"); tb.textContent = "";
    const add = (ic, tip, on, fn, pressed) => { const b = H("button", "tb", MS.icon(ic, 20)); b.dataset.tip = tip; b.setAttribute("aria-label", tip); b.setAttribute("aria-pressed", !!pressed); b.onclick = fn; tb.append(b); };
    add("select", "Seleziona e sposta (V)", 1, () => setTool("select"), S.tool === "select");
    add("plus", "Aggiungi concetto (N)", 1, () => setTool(S.tool === "add" ? "select" : "add"), S.tool === "add");
    add("connect", "Collega due concetti (C)", 1, () => setTool(S.tool === "link" ? "select" : "link"), S.tool === "link");
    add("hand", "Sposta la vista (H, o tieni premuto Spazio)", 1, () => setTool(S.tool === "pan" ? "select" : "pan"), S.tool === "pan");
    tb.append(H("div", "sep"));
    add("text", "Mostra/nascondi le frasi sui collegamenti (L)", 1, () => { S.labels = !S.labels; updateGeom(); renderToolbox(); }, S.labels);
    add("focus", "Modalità focus: attenua il resto (F)", 1, () => { S.focus = !S.focus; paintSel(); renderToolbox(); }, S.focus);
    add("grid", "Aggancia alla griglia (G)", 1, () => { S.snap = !S.snap; renderToolbox(); hint(S.snap ? "Griglia attiva" : "Griglia disattivata"); }, S.snap);
    add("branch", "Sposta anche i figli quando trascini (o tieni Alt)", 1, () => { S.branch = !S.branch; renderToolbox(); hint(S.branch ? "Trascinando muovi tutto il ramo" : "Trascinando muovi solo il concetto"); }, S.branch);
    tb.append(H("div", "sep"));
    add("tidy", "Riordina automaticamente la mappa (R)", 1, relayout, false);
    add("orient", "Cambia orientamento: orizzontale / verticale (O)", 1, flipOrient, false);
  }
  function renderZoom() {
    const z = $("#zoombox"); z.textContent = "";
    const b = (t, tip, fn) => { const x = H("button", "", MS.icon(t, 18)); x.title = tip; x.setAttribute("aria-label", tip); x.onclick = fn; z.append(x); };
    b("minus", "Riduci (-)", () => zoomAt(1 / 1.25, null, null, true)); z.append(H("span", "z", "100%")); b("plus", "Ingrandisci (+)", () => zoomAt(1.25, null, null, true));
    b("fit", "Adatta alla finestra (0)", () => fit(true)); b("actual", "Dimensione reale (100%)", () => zoomAt(1 / cam().k, null, null, true));
  }

  /* ── pannello sinistro: mappe, ricerca, collegamenti suggeriti ── */
  function renderMapRow(m, i, inFolder) {
    const row = H("div", "maprow" + (inFolder ? " in-folder" : "") + (S.view === "map" && m.id === S.mapId ? " on" : ""), "<span class='dotc' style='background:" + mapColor(i) + "'></span><div style='min-width:0'><div class='t'>" + esc(m.title) + "</div><small>" + m.nodes.length + " concetti · " + m.links.length + " frasi</small></div>");
    row.onclick = () => { setView("map", true); setMap(m.id); if (innerWidth < 900) { app.dataset.left = "closed"; setTimeout(onResize, 20); } };
    const more = H("button", "more", MS.icon("more", 18)); more.title = "Opzioni mappa"; more.setAttribute("aria-haspopup", "menu");
    more.onclick = (e) => {
      e.stopPropagation(); const r = more.getBoundingClientRect();
      showMenu([["Leggi riassunto", () => openSummary(m.id)], ["Rinomina", () => renameMap(m.id)], ["Sposta nella cartella…", () => moveMapToFolder(m.id)], ["Duplica", () => dupMap(m.id)], i > 0 ? ["Sposta su", () => moveMap(i, -1)] : null, i < S.p.maps.length - 1 ? ["Sposta giù", () => moveMap(i, 1)] : null, null, ["Elimina la mappa", () => delMap(m.id)]], r.left, r.bottom + 4);
    };
    row.append(more);
    return row;
  }
  function renderLeft() {
    const L = $("#left"); if (!S.p) return; L.textContent = "";
    const s1 = H("div", "sec"); const q = H("input"); q.type = "search"; q.id = "q"; q.placeholder = "Cerca concetti e dettagli (Ctrl+F)"; q.value = S.q; q.setAttribute("aria-label", "Cerca");
    const res = H("div", ""); q.oninput = () => { S.q = q.value; renderSearch(res); }; s1.append(q, res); L.append(s1); renderSearch(res);
    const s2 = H("div", "sec"); s2.append(H("h4", "", "Mappe <span class='n'>" + S.p.maps.length + "</span>"));
    const ov = H("div", "maprow" + (S.view === "overview" ? " on" : ""), "<span class='dotc' style='background:var(--accent2)'></span><div><div class='t'>Panoramica</div><small>come sono collegate le mappe</small></div>"); ov.onclick = () => setView("overview"); s2.append(ov);
    const folders = [];
    const seenF = new Set();
    S.p.maps.forEach((m) => { const f = String(m.folder || "").trim(); if (f && !seenF.has(f)) { seenF.add(f); folders.push(f); } });
    (S.folders || []).forEach((f) => { if (f && !seenF.has(f)) { seenF.add(f); folders.push(f); } });
    S.p.maps.forEach((m, i) => { if (!String(m.folder || "").trim()) s2.append(renderMapRow(m, i, false)); });
    folders.forEach((fname) => {
      const closed = !S.openFolders.has(fname);
      const items = S.p.maps.map((m, i) => ({ m, i })).filter((x) => String(x.m.folder || "").trim() === fname);
      const fh = H("div", "folderrow" + (closed ? " closed" : ""), MS.icon("chevron", 14, "chev") + MS.icon("folder", 15) + "<span style='min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'>" + esc(fname) + "</span><span class='cnt'>" + items.length + "</span>");
      fh.onclick = () => { if (S.openFolders.has(fname)) S.openFolders.delete(fname); else S.openFolders.add(fname); renderLeft(); };
      const fmore = H("button", "more", MS.icon("more", 18)); fmore.title = "Opzioni cartella"; fmore.setAttribute("aria-haspopup", "menu");
      fmore.onclick = (e) => {
        e.stopPropagation(); const r = fmore.getBoundingClientRect();
        showMenu([["Nuova mappa qui", () => newMap(fname)], ["Rinomina cartella", () => renameFolder(fname)], null, ["Sciogli cartella (tieni le mappe)", () => dissolveFolder(fname)]], r.left, r.bottom + 4);
      };
      fh.append(fmore); s2.append(fh);
      if (!closed) {
        if (!items.length) s2.append(H("div", "folder-empty", "Cartella vuota — sposta o crea mappe qui"));
        items.forEach(({ m, i }) => s2.append(renderMapRow(m, i, true)));
      }
    });
    const btns = H("div", "grp"); btns.style.marginTop = "8px"; btns.style.flexWrap = "wrap";
    const nb = H("button", "btn sm", MS.icon("plus", 14) + "Nuova mappa"); nb.onclick = () => newMap("");
    const fb = H("button", "btn sm", MS.icon("folder", 14) + "Nuova cartella"); fb.onclick = newFolder;
    btns.append(nb, fb); s2.append(btns); L.append(s2);
    const sug = MS.suggest(S.p); S.sug = sug;
    const s3 = H("div", "sec"); s3.append(H("h4", "", "Collegamenti suggeriti <span class='n'>" + sug.length + "</span>"));
    if (!sug.length) s3.append(H("div", "kv", "Nessun nuovo collegamento da proporre."));
    sug.slice(0, 8).forEach((s) => s3.append(sugCard(s)));
    if (sug.length > 8) s3.append(H("div", "kv", "…e altri " + (sug.length - 8) + ". Aprili dalla Panoramica."));
    L.append(s3);
  }
  function sugCard(s) {
    const A = S.p.maps.find((m) => m.id === s.a.m), B = S.p.maps.find((m) => m.id === s.b.m);
    const na = nodeById(A, s.a.n), nb = nodeById(B, s.b.n);
    const d = H("div", "sug", "<span class='tag " + s.kind + "'>" + MS.KIND[s.kind] + "</span><b>" + esc(na.label) + "</b> <span style='color:var(--muted)'>(" + esc(A.title.replace(/^\d+\.\s*/, "")) + ")</span><br>↔ <b>" + esc(nb.label) + "</b> <span style='color:var(--muted)'>(" + esc(B.title.replace(/^\d+\.\s*/, "")) + ")</span><div class='why'>" + esc(s.why) + "</div>");
    const act = H("div", "act"); const ok = H("button", "btn sm primary", "Collega"), no = H("button", "btn sm", "Ignora"), go = H("button", "btn sm", "Vedi");
    ok.onclick = () => { MS.acceptSuggestion(S.p, s); commit(); rebuildSoft(); hint("Collegamento creato"); };
    no.onclick = () => { S.p.dismissed.push(s.id); commit(); renderLeft(); };
    go.onclick = () => goto(A.id, na.id);
    act.append(ok, no, go); d.append(act); return d;
  }
  function renderSearch(box) {
    box.textContent = ""; const q = S.q.trim().toLowerCase(); if (q.length < 2) return;
    let n = 0;
    S.p.maps.forEach((m) => m.nodes.forEach((nd) => {
      if (n >= 25) return; const inL = nd.label.toLowerCase().includes(q), inD = String(nd.detail).toLowerCase().includes(q); if (!inL && !inD) return; n++;
      const h = H("div", "hit", "<b>" + esc(nd.label) + "</b><small>" + esc(m.title) + (inD && !inL ? " · nei dettagli" : "") + "</small>"); h.onclick = () => goto(m.id, nd.id); box.append(h);
    }));
    if (!n) box.append(H("div", "kv", "Nessun risultato."));
  }
  function renameMap(id) { const m = S.p.maps.find((x) => x.id === id); const v = prompt("Titolo della mappa", m.title); if (v && v.trim()) { m.title = v.trim(); commit(); renderAll(); } }
  function dupMap(id) {
    const m = S.p.maps.find((x) => x.id === id), c = JSON.parse(MS.serialize(m)); c.id = MS.uid("m"); c.title = m.title + " (copia)"; c.links.forEach((l) => (l.id = MS.uid("l"))); S.p.maps.splice(S.p.maps.indexOf(m) + 1, 0, c); commit(); setMap(c.id);
  }
  function moveMap(i, d) { const a = S.p.maps; const t = a[i]; a.splice(i, 1); a.splice(i + d, 0, t); commit(); renderLeft(); }
  function delMap(id) {
    if (S.p.maps.length < 2) { toast("Il progetto deve avere almeno una mappa."); return; }
    if (!confirm(MS.ws.active ? "Eliminare la mappa? Il suo file verrà tolto dalla cartella di lavoro." : "Eliminare la mappa? Si può annullare con Ctrl+Z.")) return;
    S.p.maps = S.p.maps.filter((m) => m.id !== id); S.p.crossLinks = S.p.crossLinks.filter((c) => c.a.m !== id && c.b.m !== id);
    if (S.mapId === id) S.mapId = S.p.maps[0].id; commit(); renderAll();
  }
  function newMap(folder) { const f = typeof folder === "string" ? folder.trim() : ""; const m = MS.newMap("Nuova mappa " + (S.p.maps.length + 1), f); if (f) S.openFolders.add(f); S.p.maps.push(m); commit(); setView("map", true); setMap(m.id); fit(false); editNode(m.root); }
  function moveMapToFolder(id) {
    const m = S.p.maps.find((x) => x.id === id); if (!m) return;
    const v = prompt("Nome della cartella (lascia vuoto per toglierla dalla cartella):", m.folder || "");
    if (v === null) return;
    const f = v.trim();
    m.folder = f;
    if (f) { S.openFolders.add(f); if (!S.folders.includes(f)) S.folders.push(f); }
    commit(); renderLeft();
  }
  function newFolder() {
    const v = prompt("Nome della nuova cartella:", "Lezione " + (new Set(S.p.maps.map((m) => m.folder).filter(Boolean)).size + 1));
    if (!v || !v.trim()) return;
    const f = v.trim();
    if (!S.folders.includes(f)) S.folders.push(f);
    S.openFolders.add(f);
    renderLeft();
  }
  function renameFolder(oldName) {
    const v = prompt("Nuovo nome della cartella:", oldName);
    if (!v || !v.trim() || v.trim() === oldName) return;
    const nw = v.trim();
    S.p.maps.forEach((m) => { if (String(m.folder || "").trim() === oldName) m.folder = nw; });
    S.folders = S.folders.map((f) => (f === oldName ? nw : f));
    if (S.openFolders.has(oldName)) { S.openFolders.delete(oldName); S.openFolders.add(nw); }
    commit(); renderLeft();
  }
  function dissolveFolder(name) {
    S.p.maps.forEach((m) => { if (String(m.folder || "").trim() === name) m.folder = ""; });
    S.folders = S.folders.filter((f) => f !== name);
    S.openFolders.delete(name);
    commit(); renderLeft();
  }
  function rebuildSoft() { if (S.view === "map") { build(); paintSel(); } else if (S.view === "overview") renderOverview(); renderLeft(); refreshPanels(); }

  /* ── pannello destro: dettagli ── */
  let rightT = 0;
  function refreshPanels() { clearTimeout(rightT); rightT = setTimeout(() => { renderRight(); renderLeft(); setDirty(S.dirty); }, 0); }
  function renderRight() {
    const R_ = $("#right"); if (!S.p) return; const keepScroll = R_.scrollTop; const active = document.activeElement;
    if (S.editDetail && S.dte && S.dteHost && R_.contains(S.dteHost) && S.view === "map" && S.sel.size === 1 && S.dteFor === [...S.sel][0] && !S.selEdge) return;     // sto scrivendo: non toccare
    if (active && R_.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) && !active.dataset.sync) return;         // non interrompere chi sta scrivendo
    R_.textContent = "";
    const head = (title, sub) => { const h = H("div", "sec"); h.style.display = "flex"; h.style.gap = "8px"; h.innerHTML = "<div style='flex:1;min-width:0'><div style='font-weight:650;font-size:15px;line-height:1.3'>" + esc(title) + "</div>" + (sub ? "<div class='kv'>" + sub + "</div>" : "") + "</div>"; const x = H("button", "ib", MS.icon("close", 18)); x.title = "Chiudi il pannello"; x.setAttribute("aria-label", "Chiudi il pannello"); x.onclick = () => { app.dataset.right = "closed"; syncChrome(); setTimeout(onResize, 20); }; h.append(x); R_.append(h); };
    if (S.view === "overview") return renderRightOverview(R_, head);
    const m = curMap(); if (!m) return;
    if (S.view !== "map") { head(m.title, "Passa alla vista Mappa per modificare"); return; }
    if (S.selEdge) {
      const l = m.links.find((x) => x.id === S.selEdge); if (!l) { S.selEdge = null; return renderRight(); }
      const by = MS.byId(m); head("Collegamento", "frase che unisce due concetti");
      const s = H("div", "sec"); s.append(H("div", "sentence", "<b data-n='" + l.from + "'>" + esc(by[l.from].label) + "</b> <i>" + (l.label ? esc(l.label) : MS.icon("arrow", 13, "arr")) + "</i> <b data-n='" + l.to + "'>" + esc(by[l.to].label) + "</b>"));
      s.append(H("label", "f", "Frase (facoltativa: verbo + articolo)")); const inp = H("input"); inp.type = "text"; inp.value = l.label; inp.onchange = () => { l.label = inp.value.trim(); build(); paintSel(); commit(); }; s.append(inp);
      const row = H("div", "grp"); row.style.marginTop = "12px"; row.style.flexWrap = "wrap";
      [["Inverti", () => invertLink(l.id)], ["Raddrizza l'arco", () => { l.off = null; updateGeom(); commit(); }], ["Elimina", () => deleteSel(false), "danger"]].forEach(([t, f, c]) => { const b = H("button", "btn sm " + (c || ""), t); b.onclick = f; row.append(b); }); s.append(row);
      s.append(H("div", "kv", "<span style='margin-top:12px'>Suggerimento: trascina la pillola con la frase per piegare l'arco.</span>"));
      R_.append(s); R_.querySelectorAll("[data-n]").forEach((b) => (b.onclick = () => { select(b.dataset.n); centerOn(b.dataset.n); })); return;
    }
    if (S.sel.size === 1) return renderNodePanel(R_, head, m, nodeById(m, [...S.sel][0]), keepScroll);
    if (S.sel.size > 1) {
      head(S.sel.size + " concetti selezionati", "Maiusc o Ctrl + clic per aggiungere/togliere");
      const s = H("div", "sec"); const row = H("div", "grp"); row.style.flexWrap = "wrap";
      const al = (t, f) => { const b = H("button", "btn sm", t); b.onclick = () => { const ns = [...S.sel].map((i) => nodeById(m, i)); f(ns); updateGeom(); commit(); }; row.append(b); };
      al("Allinea in alto", (ns) => { const y = Math.min(...ns.map((n) => n.y)); ns.forEach((n) => (n.y = y)); }); al("Allinea a sinistra", (ns) => { const x = Math.min(...ns.map((n) => n.x)); ns.forEach((n) => (n.x = x)); });
      al("Centra in orizzontale", (ns) => { const x = ns.reduce((a, n) => a + n.x, 0) / ns.length; ns.forEach((n) => (n.x = x)); }); al("Centra in verticale", (ns) => { const y = ns.reduce((a, n) => a + n.y, 0) / ns.length; ns.forEach((n) => (n.y = y)); });
      al("Distribuisci in orizzontale", (ns) => { ns.sort((a, b) => a.x - b.x); const x0 = ns[0].x, x1 = ns[ns.length - 1].x; ns.forEach((n, i) => (n.x = x0 + (x1 - x0) * i / (ns.length - 1))); });
      s.append(row);
      s.append(H("label", "f", "Gruppo (colore)")); s.append(groupInput("", (v) => { [...S.sel].forEach((i) => (nodeById(m, i).group = v)); build(); paintSel(); commit(); }));
      const del = H("button", "btn sm danger", "Elimina i selezionati"); del.style.marginTop = "14px"; del.onclick = () => deleteSel(false); s.append(del); R_.append(s); return;
    }
    mapPanel(R_, head, m);
  }
  function groupInput(val, onchange) {
    const w = H("div"); const inp = H("input"); inp.type = "text"; inp.value = val; inp.setAttribute("list", "grps"); inp.placeholder = "es. Struttura, Funzione…";
    const dl = H("datalist"); dl.id = "grps"; groups().forEach((g) => dl.append(Object.assign(document.createElement("option"), { value: g }))); inp.onchange = () => onchange(inp.value.trim());
    const local = mapGroups(curMap()).slice(0, 12);
    w.append(inp, dl);
    if (local.length) {
      const sw = H("div", "swatches"); sw.style.marginTop = "8px";
      local.forEach((g) => { const c = H("div", "sw" + (g === val ? " on" : "")); c.style.background = gcol(g)[0]; c.style.borderColor = g === val ? "var(--ink)" : gcol(g)[1]; c.title = g; c.onclick = () => { inp.value = g; onchange(g); }; sw.append(c); });
      w.append(sw);
    }
    return w;
  }
  function mapPanel(R_, head, m) {
    head(m.title, m.nodes.length + " concetti · " + m.links.length + " frasi");
    const s = H("div", "sec"); s.append(H("label", "f", "Titolo")); const t = H("input"); t.type = "text"; t.value = m.title; t.onchange = () => { m.title = t.value.trim() || m.title; commit(); renderLeft(); }; s.append(t);
    s.append(H("label", "f", "Domanda guida")); const q = H("textarea"); q.rows = 2; q.value = m.question; q.placeholder = "Che cosa deve spiegare questa mappa?"; q.onchange = () => { m.question = q.value.trim(); commit(); }; s.append(q); R_.append(s);
    const sumSec = H("div", "sec");
    const sumHd = H("h4", "", "Riassunto della mappa");
    const sumBtn = H("button", "btn sm primary", "Apri riassunto"); sumBtn.style.marginLeft = "auto"; sumBtn.onclick = () => openSummary(m.id);
    sumHd.append(sumBtn); sumSec.append(sumHd);
    const hasSum = String(m.summary || "").trim().length > 0;
    const plainSum = String(m.summary || "").replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, a) => a ? "[Figura: " + a + "] " : "").replace(/==(?:[ygpb]:)?/g, "").replace(/[#*_`>\[\]]/g, "").trim();
    sumSec.append(H("div", "kv", hasSum ? esc(plainSum.slice(0, 140)) + (plainSum.length > 140 ? "…" : "") : "Riassunto generato automaticamente dai concetti (puoi anche scriverne uno tuo nella sezione Riassunto)."));
    R_.append(sumSec);
    const l = H("div", "sec"); l.append(H("h4", "", "Controlli"));
    MS.lint(m).forEach(([lv, msg]) => l.append(H("div", "lint " + lv, "<span class='ic'>" + MS.icon(lv === "OK" ? "check" : lv === "INFO" ? "info" : "alert", 16) + "</span><span>" + esc(msg) + "</span>"))); R_.append(l);
    const g = H("div", "sec"); g.append(H("h4", "", "Gruppi e colori")); const mgs = mapGroups(m); if (!mgs.length) g.append(H("div", "kv", "Nessun gruppo: assegnane uno ai concetti per colorarli."));
    const sw = H("div"); mgs.forEach((gr) => sw.append(H("div", "lint OK", "<span class='sw' style='width:14px;height:14px;background:" + gcol(gr)[0] + ";border-color:" + gcol(gr)[1] + ";flex:none'></span><span>" + esc(gr) + "</span>"))); g.append(sw); R_.append(g);
    const x = H("div", "sec"); x.append(H("h4", "", "Collegamenti con altre mappe"));
    const mine = S.p.crossLinks.filter((c) => c.a.m === m.id || c.b.m === m.id);
    if (!mine.length) x.append(H("div", "kv", "Nessuno: accetta i suggerimenti a sinistra o crea un collegamento da un concetto."));
    mine.slice(0, 12).forEach((c) => {
      const here = c.a.m === m.id ? c.a : c.b, there = c.a.m === m.id ? c.b : c.a; const tm = S.p.maps.find((z) => z.id === there.m), tn = tm && nodeById(tm, there.n), hn = nodeById(m, here.n); if (!tn || !hn) return;
      const r = H("div", "xlink", "<span class='tag " + c.kind + "'>" + MS.KIND[c.kind] + "</span><span><b>" + esc(hn.label) + "</b> " + MS.icon("arrow", 14, "inl") + " " + esc(tn.label) + "<br><small style='color:var(--muted)'>" + esc(tm.title) + "</small></span><span class='go'>" + MS.icon("external", 16) + "</span>"); r.onclick = () => goto(tm.id, tn.id); x.append(r);
    });
    R_.append(x);
    const h = H("div", "sec"); h.append(H("div", "kv", "Clic su un concetto per leggerne i dettagli. Doppio clic sullo sfondo per crearne uno. Tasto destro per altre azioni.")); R_.append(h);
  }
  function renderNodePanel(R_, head, m, n, keepScroll) {
    if (!n) return;
    const tree = S.tree, by = MS.byId(m);
    const gc = gcol(n.group);
    head(n.label || "(senza testo)", "<span class='tag' style='border-color:" + (m.root === n.id ? ROOTC[0] : gc[1]) + "'>" + (m.root === n.id ? "radice" : esc(n.group || "senza gruppo")) + "</span>" + ((tree.children[n.id] || []).length ? (tree.children[n.id].length + " figli") : ""));
    const d = H("div", "sec"); const hd = H("h4", "", "Dettagli");
    const hasDet = String(n.detail).trim().length > 0;
    const bx = H("button", "ib sm", MS.icon("expand", 16)); bx.title = "Apri l'editor grande"; bx.setAttribute("aria-label", "Apri l'editor grande"); bx.style.marginLeft = "auto"; bx.onclick = () => openDetailDialog(n.id);
    hd.append(bx);
    if (!S.editDetail) { const tg = H("button", "btn sm", hasDet ? "Modifica" : "Scrivi"); tg.onclick = () => { S.editDetail = true; renderRight(); }; hd.append(tg); }
    d.append(hd);
    if (S.editDetail) {
      const host = H("div"); d.append(host);
      S.dteHost = host; S.dteFor = n.id;
      S.dte = MS.detailEditor(host, {
        value: n.detail, labels: allLabels, onJump: wikiJump, autofocus: true,
        onChange: (v) => { if (v !== n.detail) { n.detail = v; build(); paintSel(); commit(); } },
        onDone: () => { S.editDetail = false; S.dte = null; const ae = document.activeElement; if (ae && ae !== document.body) ae.blur(); renderRight(); }
      });
    } else {
      const body = H("div", "detail", hasDet ? MS.md(n.detail) : "<span style='color:var(--muted)'>Nessun dettaglio. Usa “Scrivi” per aggiungere spiegazioni, esempi, definizioni.</span>");
      body.querySelectorAll("a.wl").forEach((a) => (a.onclick = () => wikiJump(a.dataset.wl))); d.append(body);
    }
    R_.append(d);
    const s = H("div", "sec");
    s.append(H("label", "f", "Concetto")); const t = H("input"); t.type = "text"; t.value = n.label; t.onchange = () => { n.label = t.value.trim() || n.label; MS.size(m, n); build(); paintSel(); commit(); }; s.append(t);
    s.append(H("label", "f", "Gruppo")); s.append(groupInput(n.group, (v) => { n.group = v; build(); paintSel(); commit(); }));
    R_.append(s);
    // frasi
    const sn = H("div", "sec"); sn.append(H("h4", "", "Frasi che lo riguardano"));
    const rel = m.links.filter((l) => l.from === n.id || l.to === n.id); if (!rel.length) sn.append(H("div", "kv", "Nessun collegamento."));
    rel.forEach((l) => { const a = by[l.from], b = by[l.to]; const r = H("div", "sentence", "<b data-n='" + a.id + "'>" + esc(a.label) + "</b> <i>" + (l.label ? esc(l.label) : MS.icon("arrow", 13, "arr")) + "</i> <b data-n='" + b.id + "'>" + esc(b.label) + "</b>"); r.querySelectorAll("[data-n]").forEach((x) => (x.onclick = () => { select(x.dataset.n); centerOn(x.dataset.n); })); sn.append(r); });
    R_.append(sn);
    // altre mappe
    const xs = H("div", "sec"); const cx = MS.crossOf(S.p, m.id, n.id); const sg = (S.sug || []).filter((z) => (z.a.m === m.id && z.a.n === n.id) || (z.b.m === m.id && z.b.n === n.id));
    xs.append(H("h4", "", "Nelle altre mappe <span class='n'>" + (cx.length + sg.length) + "</span>"));
    if (!cx.length && !sg.length) xs.append(H("div", "kv", "Questo concetto non compare altrove."));
    cx.forEach((c) => { const r = H("div", "xlink", "<span class='tag " + c.link.kind + "'>" + (c.dir === "in" ? "da " : "") + MS.KIND[c.link.kind] + "</span><span><b>" + esc(c.node.label) + "</b><br><small style='color:var(--muted)'>" + esc(c.map.title) + "</small></span><span class='go'>" + MS.icon("external", 16) + "</span>"); r.onclick = () => goto(c.map.id, c.node.id); const rm = H("button", "btn sm", MS.icon("close", 14)); rm.title = "Rimuovi il collegamento"; rm.setAttribute("aria-label", "Rimuovi il collegamento"); rm.onclick = (e) => { e.stopPropagation(); S.p.crossLinks = S.p.crossLinks.filter((z) => z.id !== c.link.id); S.p.dismissed.push(MS.pairKey(c.link.a, c.link.b)); commit(); rebuildSoft(); }; r.insertBefore(rm, r.lastChild); xs.append(r); });
    sg.forEach((z) => xs.append(sugCard(z)));
    const mk = H("button", "btn sm", "Collega a un concetto di un'altra mappa…"); mk.style.marginTop = "8px"; mk.onclick = () => pickTarget(m, n); xs.append(mk); R_.append(xs);
    const ac = H("div", "sec"); const row = H("div", "grp"); row.style.flexWrap = "wrap";
    [["Figlio", () => { const r = addChild(n.id); editNode(r.n.id, { isNew: true, thenLink: r.l.id }); }], [n.collapsed ? "Espandi" : "Comprimi", () => toggleFold(n.id), (tree.children[n.id] || []).length ? "" : "x"], ["Centra", () => centerOn(n.id)], m.root !== n.id ? ["Radice", () => { m.root = n.id; MS.layoutMap(m); build(); commit(); }] : null, ["Elimina", () => deleteSel(false), "danger"], (tree.children[n.id] || []).length ? ["Elimina il ramo", () => deleteSel(true), "danger"] : null].forEach((it) => { if (!it || it[2] === "x") return; const b = H("button", "btn sm " + (it[2] || ""), it[0]); b.onclick = it[1]; row.append(b); });
    ac.append(row); R_.append(ac); R_.scrollTop = keepScroll;
  }
  const allLabels = () => { const out = []; S.p.maps.forEach((mm) => mm.nodes.forEach((x) => out.push({ label: x.label, map: mm.title.replace(/^\d+\.\s*/, ""), cur: mm.id === S.mapId }))); return out.sort((p1, p2) => (p2.cur ? 1 : 0) - (p1.cur ? 1 : 0)); };
  let dlgEd = null;
  function flushPendingEdits() {
    closeInline(true);
    if (S.dte) S.dte.flush();
    if (dlgEd) dlgEd.flush();
    if (S.sumEditor) S.sumEditor.flush();
  }
  function openDetailDialog(nodeId) {
    const m = curMap(), n = nodeById(m, nodeId); if (!n) return; if (S.dte) { S.dte.flush(); S.dte = null; S.editDetail = false; }
    const dlg = $("#dlg"); dlg.textContent = ""; dlg.hidden = false;
    const card = H("div", "dlg-card"); const head = H("div", "dlg-head", "<b>" + esc(n.label) + "</b><span class='kv'>" + esc(m.title) + "</span>");
    const x = H("button", "ib", MS.icon("close", 18)); x.title = "Chiudi"; x.setAttribute("aria-label", "Chiudi"); head.append(x); card.append(head);
    const host = H("div", "dlg-body"); card.append(host); dlg.append(card);
    let ed;
    const close = () => { ed && ed.flush(); dlgEd = null; dlg.hidden = true; dlg.textContent = ""; renderRight(); };
    x.onclick = close; dlg.onmousedown = (e) => { if (e.target === dlg) close(); };
    ed = MS.detailEditor(host, {
      value: n.detail, split: true, labels: allLabels, onJump: wikiJump, autofocus: true,
      onChange: (v) => { if (v !== n.detail) { n.detail = v; build(); paintSel(); commit(); } }, onDone: close
    });
    dlgEd = ed;
  }
  function wikiJump(label) {
    const q = MS.normLabel(label); let best = null;
    S.p.maps.forEach((m) => m.nodes.forEach((n) => { if (MS.normLabel(n.label) === q && (!best || m.id === S.mapId)) best = { m, n }; }));
    if (!best) S.p.maps.forEach((m) => m.nodes.forEach((n) => { if (!best && MS.normLabel(n.label).includes(q)) best = { m, n }; }));
    if (best) goto(best.m.id, best.n.id); else toast("Nessun concetto chiamato «" + label + "»");
  }
  function pickTarget(m, n) {
    const items = []; S.p.maps.forEach((mm) => { if (mm.id === m.id) return; mm.nodes.forEach((x) => items.push([mm.title.replace(/^\d+\.\s*/, "") + " · " + x.label, () => { S.p.crossLinks.push({ id: MS.uid("x"), a: { m: m.id, n: n.id }, b: { m: mm.id, n: x.id }, kind: "related", label: "" }); commit(); rebuildSoft(); hint("Collegamento creato"); }])); });
    if (!items.length) { toast("Servono altre mappe nel progetto."); return; }
    const r = $("#right").getBoundingClientRect(); showMenu(items.slice(0, 60), r.left + 20, r.top + 120); $("#menu").style.maxHeight = "60vh"; $("#menu").style.overflow = "auto";
  }

  /* ── panoramica: come sono collegate le mappe ── */
  const ov = $("#ov");
  const isPinchingOv = attachPinch(ov, () => ov._cam, () => ov._apply && ov._apply(), 0.2, 2.5, () => { ov.onpointermove = null; ov.onpointerup = null; ov._cancelCardDrag && ov._cancelCardDrag(); });
  function ovPositions() {
    const n = S.p.maps.length; S.p.maps.forEach((m, i) => { if (!m.ov) { const a = (i / n) * Math.PI * 2 - Math.PI / 2, r = Math.max(180, n * 55); m.ov = { x: Math.cos(a) * r * 1.35, y: Math.sin(a) * r }; } });
  }
  function renderOverview() {
    ov.textContent = ""; ovPositions();
    const g = el("g", { id: "ovw" }, ov); const c = (ov._cam = ov._cam || { x: 0, y: 0, k: 1, set: false });
    const W = 232, Hh = 104; const maps = S.p.maps;
    const pairs = {}; S.p.crossLinks.forEach((x) => { const k = [x.a.m, x.b.m].sort().join("|"); (pairs[k] = pairs[k] || { n: 0, items: [] }).n++; pairs[k].items.push(x); });
    const pend = {}; MS.suggest(S.p).forEach((s) => { const k = [s.a.m, s.b.m].sort().join("|"); pend[k] = (pend[k] || 0) + 1; });
    const gl = el("g", {}, g), gm = el("g", {}, g);
    const drawEdges = () => {
      gl.textContent = "";[...new Set([...Object.keys(pairs), ...Object.keys(pend)])].forEach((k) => {
        const [ia, ib] = k.split("|"); const A = maps.find((m) => m.id === ia), B = maps.find((m) => m.id === ib); if (!A || !B) return;
        const n = pairs[k] ? pairs[k].n : 0; const dx = B.ov.x - A.ov.x, dy = B.ov.y - A.ov.y, d = Math.hypot(dx, dy) || 1; const sx = (Math.abs(dx) / (W / 2 + 8)) > (Math.abs(dy) / (Hh / 2 + 8));
        const bd = (M, tx, ty) => { const ddx = tx - M.ov.x, ddy = ty - M.ov.y; const s = Math.min(ddx ? (W / 2 + 6) / Math.abs(ddx) : 1e9, ddy ? (Hh / 2 + 6) / Math.abs(ddy) : 1e9); return { x: M.ov.x + ddx * s, y: M.ov.y + ddy * s }; }; void sx;
        const p0 = bd(A, B.ov.x, B.ov.y), p1 = bd(B, A.ov.x, A.ov.y); const mx = (p0.x + p1.x) / 2 - dy / d * 24, my = (p0.y + p1.y) / 2 + dx / d * 24;
        const path = el("path", { class: "link", d: `M${p0.x},${p0.y} Q${mx},${my} ${p1.x},${p1.y}`, "stroke-width": n ? 2 + Math.min(n, 8) * 1.4 : 2, "stroke-dasharray": n ? "" : "6 6", opacity: n ? "" : ".45" }, gl);
        path.style.cursor = "pointer"; path.onclick = () => { S.ovSel = { edge: k }; S.selMap = null; renderRight(); if (!isTouchUi()) openRight(); else syncChrome(); };
        const lx = (p0.x + 2 * mx + p1.x) / 4, ly = (p0.y + 2 * my + p1.y) / 4; const txt = n ? String(n) : "?"; const lg = el("g", { class: "lbl" }, gl); el("rect", { x: lx - 14, y: ly - 11, width: 28, height: 22, rx: 11 }, lg); const tx = el("text", { x: lx, y: ly + 4, "text-anchor": "middle" }, lg); tx.textContent = txt;
        if (!n && pend[k]) lg.append(Object.assign(el("title"), { textContent: pend[k] + " collegamenti suggeriti da confermare" }));
      });
    };
    const nodes = {};
    maps.forEach((m, i) => {
      const gg = el("g", { class: "map" + (S.selMap === m.id ? " sel" : ""), "data-id": m.id, transform: `translate(${m.ov.x - W / 2},${m.ov.y - Hh / 2})` }, gm); nodes[m.id] = gg;
      el("rect", { width: W, height: Hh, rx: 16, stroke: mapColor(i), fill: "var(--panel)" }, gg); el("rect", { width: 8, height: Hh, rx: 4, fill: mapColor(i) }, gg);
      const lines = MS.wrap(m.title.replace(/^\d+\.\s*/, ""), W - 40, 14, 650).slice(0, 3); lines.forEach((ln, j) => { const t = el("text", { x: 22, y: 28 + j * 17, "font-size": 14, "font-weight": 650 }, gg); t.textContent = ln; });
      const s = el("text", { x: 22, y: Hh - 14, "font-size": 12, fill: "var(--muted)" }, gg); s.textContent = m.nodes.length + " concetti · " + m.links.length + " frasi"; s.style.fill = "var(--muted)";
      const nx = S.p.crossLinks.filter((x) => x.a.m === m.id || x.b.m === m.id).length; if (nx) { const b = el("g", { transform: `translate(${W - 8},4)` }, gg); el("circle", { r: 11, fill: "var(--accent2)" }, b); const tt = el("text", { "text-anchor": "middle", y: 4, "font-size": 11, "font-weight": 700, fill: "#fff" }, b); tt.textContent = nx; }
      let dr = null;
      gg.addEventListener("pointerdown", (e) => { if (isPinchingOv()) return; e.stopPropagation(); dr = { x: e.clientX, y: e.clientY, ox: m.ov.x, oy: m.ov.y, moved: false }; gg.setPointerCapture(e.pointerId); ov._cancelCardDrag = () => { if (dr && dr.moved) { m.ov.x = dr.ox; m.ov.y = dr.oy; gg.setAttribute("transform", `translate(${m.ov.x - W / 2},${m.ov.y - Hh / 2})`); drawEdges(); } dr = null; }; S.selMap = m.id; S.ovSel = null; ov.querySelectorAll(".map").forEach((q) => q.classList.toggle("sel", q.dataset.id === m.id)); renderRight(); if (!isTouchUi()) openRight(); else syncChrome(); });
      gg.addEventListener("pointermove", (e) => { if (!dr || isPinchingOv()) return; const dx = (e.clientX - dr.x) / c.k, dy = (e.clientY - dr.y) / c.k; if (Math.hypot(dx, dy) > 3) dr.moved = true; if (!dr.moved) return; m.ov.x = dr.ox + dx; m.ov.y = dr.oy + dy; gg.setAttribute("transform", `translate(${m.ov.x - W / 2},${m.ov.y - Hh / 2})`); drawEdges(); });
      gg.addEventListener("pointerup", () => { if (dr && dr.moved) commit(); dr = null; });
      gg.addEventListener("dblclick", () => { setView("map", true); setMap(m.id); });
    });
    drawEdges();
    const apply = (ov._apply = () => g.setAttribute("transform", `translate(${c.x},${c.y}) scale(${c.k})`));
    if (!c.set) { const xs = maps.map((m) => m.ov.x), ys = maps.map((m) => m.ov.y); const x0 = Math.min(...xs) - W, x1 = Math.max(...xs) + W, y0 = Math.min(...ys) - Hh * 2, y1 = Math.max(...ys) + Hh * 2; const w = ov.clientWidth || 900, h = ov.clientHeight || 600; c.k = clamp(Math.min(w / (x1 - x0), h / (y1 - y0)), 0.3, 1.2); c.x = w / 2 - ((x0 + x1) / 2) * c.k; c.y = h / 2 - ((y0 + y1) / 2) * c.k; c.set = true; }
    apply();
    const t = el("text", { x: 22, y: 34, "font-size": 20, "font-weight": 700, fill: "var(--ink)" }, ov); t.textContent = "Come sono collegate le mappe"; t.style.fill = "var(--ink)";
    const t2 = el("text", { x: 22, y: 56, "font-size": 13 }, ov); t2.textContent = "Il numero sulle linee conta i concetti in comune o collegati. Trascina le mappe, doppio clic per aprirle, clic su una linea per vedere i concetti."; t2.style.fill = "var(--muted)";
    ov.onpointerdown = (e) => { if (isPinchingOv() || e.target.closest(".map") || e.target.closest(".link")) return; const d = { x: e.clientX, y: e.clientY, cx: c.x, cy: c.y, moved: false }; ov.setPointerCapture(e.pointerId); ov.onpointermove = (ev) => { if (isPinchingOv()) return; if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 3) d.moved = true; c.x = d.cx + ev.clientX - d.x; c.y = d.cy + ev.clientY - d.y; apply(); }; ov.onpointerup = () => { ov.onpointermove = null; if (!d.moved) { S.selMap = null; S.ovSel = null; ov.querySelectorAll(".map").forEach((q) => q.classList.remove("sel")); renderRight(); syncChrome(); } }; };
    ov.onwheel = (e) => { e.preventDefault(); const r = ov.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, k = clamp(c.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), 0.2, 2.5), q = k / c.k; c.x = mx - (mx - c.x) * q; c.y = my - (my - c.y) * q; c.k = k; apply(); };
    void nodes;
  }
  function renderRightOverview(R_, head) {
    const maps = S.p.maps;
    if (S.ovSel && S.ovSel.edge) {
      const [ia, ib] = S.ovSel.edge.split("|"); const A = maps.find((m) => m.id === ia), B = maps.find((m) => m.id === ib); if (!A || !B) return;
      head(A.title.replace(/^\d+\.\s*/, "") + " e " + B.title.replace(/^\d+\.\s*/, ""), "concetti collegati tra le due mappe");
      const s = H("div", "sec"); const items = S.p.crossLinks.filter((x) => (x.a.m === ia && x.b.m === ib) || (x.a.m === ib && x.b.m === ia));
      if (!items.length) s.append(H("div", "kv", "Ancora nessun collegamento confermato."));
      items.forEach((x) => { const na = nodeById(maps.find((m) => m.id === x.a.m), x.a.n), nb = nodeById(maps.find((m) => m.id === x.b.m), x.b.n); if (!na || !nb) return; const r = H("div", "xlink", "<span class='tag " + x.kind + "'>" + MS.KIND[x.kind] + "</span><span><b>" + esc(na.label) + "</b> e <b>" + esc(nb.label) + "</b></span><span class='go'>" + MS.icon("external", 16) + "</span>"); r.onclick = () => goto(x.a.m, x.a.n); s.append(r); });
      const sg = MS.suggest(S.p).filter((z) => [z.a.m, z.b.m].sort().join("|") === S.ovSel.edge); if (sg.length) { s.append(H("h4", "", "Suggeriti <span class='n'>" + sg.length + "</span>")); sg.forEach((z) => s.append(sugCard(z))); }
      R_.append(s); return;
    }
    const m = maps.find((x) => x.id === S.selMap);
    if (m) {
      head(m.title, m.nodes.length + " concetti · " + m.links.length + " frasi"); const s = H("div", "sec"); if (m.question) s.append(H("p", "", esc(m.question)));
      const b = H("button", "btn primary", "Apri la mappa"); b.onclick = () => { setView("map", true); setMap(m.id); }; s.append(b);
      const cr = S.p.crossLinks.filter((x) => x.a.m === m.id || x.b.m === m.id); s.append(H("h4", "", "<span style='display:block;margin-top:16px'>Collegamenti</span>"));
      if (!cr.length) s.append(H("div", "kv", "Nessun collegamento."));
      cr.forEach((x) => { const here = x.a.m === m.id ? x.a : x.b, there = x.a.m === m.id ? x.b : x.a; const tm = maps.find((z) => z.id === there.m), tn = nodeById(tm, there.n), hn = nodeById(m, here.n); if (!tn || !hn) return; const r = H("div", "xlink", "<span class='tag " + x.kind + "'>" + MS.KIND[x.kind] + "</span><span><b>" + esc(hn.label) + "</b> " + MS.icon("arrow", 14, "inl") + " " + esc(tn.label) + "<br><small style='color:var(--muted)'>" + esc(tm.title) + "</small></span><span class='go'>" + MS.icon("external", 16) + "</span>"); r.onclick = () => goto(tm.id, tn.id); s.append(r); });
      R_.append(s); return;
    }
    head("Panoramica", maps.length + " mappe · " + S.p.crossLinks.length + " collegamenti"); const s = H("div", "sec");
    s.append(H("p", "", "Qui vedi <b>come le mappe sono collegate tra loro</b>. Una linea piena significa che hanno concetti in comune o che una sviluppa un concetto dell'altra; una linea tratteggiata con “?” è un collegamento che l'app propone e che puoi confermare."));
    s.append(H("p", "kv", "Seleziona una mappa o una linea per i dettagli.")); R_.append(s);
  }

  /* ── frasi, ripasso e riassunto ── */
  const SUM_FONTS = {
    sans: { label: "Sistema (Sans)", css: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
    serif: { label: "Libro (Serif)", css: 'Georgia, "Charter", "Palatino Linotype", "Times New Roman", serif' },
    readable: { label: "Leggibile (Tondo)", css: 'Verdana, "Trebuchet MS", "Segoe UI", sans-serif' },
    mono: { label: "Monospace", css: 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace' },
  };
  const HL_SWATCHES = [["y", "Giallo"], ["g", "Verde"], ["p", "Rosa"], ["b", "Azzurro"]];
  const getSumPrefs = () => {
    const f = store.get("ms.sum.font");
    const rawSz = store.get("ms.sum.size");
    const sz = rawSz != null && rawSz !== "" ? Number(rawSz) : 15;
    const hl = store.get("ms.sum.hl");
    const unit = store.get("ms.sum.unit");
    return {
      font: SUM_FONTS[f] ? f : "sans",
      size: Number.isFinite(sz) ? clamp(sz, 13, 22) : 15,
      hl: HL_SWATCHES.some(([k]) => k === hl) ? hl : "y",
      unit: unit === "sentence" ? "sentence" : "word",
    };
  };
  let sumSel = null, sumMark = null, hlMode = false, hlErase = false, justHighlightedAt = 0, sumHandlersBound = false;

  function caretAtPoint(x, y) {
    if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y);
    if (document.caretPositionFromPoint) {
      const pos = document.caretPositionFromPoint(x, y);
      if (!pos) return null;
      const r = document.createRange();
      r.setStart(pos.offsetNode, pos.offset); r.collapse(true);
      return r;
    }
    return null;
  }

  function tapVisSpan(body, x, y, unit) {
    const r = caretAtPoint(x, y);
    if (!r || !body.contains(r.startContainer)) return null;
    if (r.startContainer.nodeType === 1 && r.startContainer.closest(".md-fig")) return null;
    if (r.startContainer.nodeType === 3 && r.startContainer.parentElement && r.startContainer.parentElement.closest(".md-fig")) return null;
    const br = r.getBoundingClientRect();
    if (br && br.height > 0 && (x < br.left - 28 || x > br.right + 28 || y < br.top - 16 || y > br.bottom + 16)) return null;

    const BLOCK_RE = /^(P|H[1-6]|LI|BLOCKQUOTE)$/;
    const tw = document.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => {
        if (n.nodeType === 1) return n.classList && n.classList.contains("md-fig") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
        return n.parentElement && n.parentElement.closest(".md-fig") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      },
    });
    const segs = [];
    let curSeg = null, segId = 0, vis = 0, lastBlock = null, node;
    const ensureSeg = (id) => {
      if (!curSeg || curSeg.id !== id) { curSeg = { id, text: "", visStart: vis, items: [] }; segs.push(curSeg); }
      return curSeg;
    };
    while ((node = tw.nextNode())) {
      if (node.nodeType === 1) {
        if (node.tagName === "BR" || BLOCK_RE.test(node.tagName)) segId++;
        continue;
      }
      const blk = node.parentElement ? node.parentElement.closest("p,h1,h2,h3,h4,h5,h6,li,blockquote") : null;
      if (blk !== lastBlock) { segId++; lastBlock = blk; }
      const seg = ensureSeg(segId);
      seg.items.push({ node, off: seg.text.length });
      seg.text += node.nodeValue;
      vis += node.nodeValue.length;
    }

    let hitSeg = null, posInSeg = -1;
    if (r.startContainer.nodeType === 3) {
      for (const s of segs) {
        const it = s.items.find((z) => z.node === r.startContainer);
        if (it) { hitSeg = s; posInSeg = it.off + r.startOffset; break; }
      }
    } else if (r.startContainer.nodeType === 1) {
      const blk = r.startContainer.closest("p,h1,h2,h3,h4,h5,h6,li,blockquote");
      hitSeg = segs.find((s) => s.items.some((z) => z.node.parentElement && z.node.parentElement.closest("p,h1,h2,h3,h4,h5,h6,li,blockquote") === blk)) || null;
      posInSeg = hitSeg ? 0 : -1;
    }
    if (!hitSeg || !hitSeg.text.trim()) return null;

    const txt = hitSeg.text;
    let a = posInSeg, b = posInSeg;
    if (unit === "sentence") {
      while (a > 0 && !/[.!?\n]/.test(txt[a - 1])) a--;
      while (b < txt.length && !/[.!?\n]/.test(txt[b])) b++;
      if (b < txt.length && /[.!?]/.test(txt[b])) b++;
      while (a < b && /\s/.test(txt[a])) a++;
      while (b > a && /\s/.test(txt[b - 1])) b--;
    } else {
      const isW = (c) => /[\p{L}\p{N}_'’-]/u.test(c);
      let idx = posInSeg;
      if (idx >= txt.length || !isW(txt[idx])) {
        if (idx > 0 && isW(txt[idx - 1])) idx--;
        else if (idx + 1 < txt.length && isW(txt[idx + 1])) idx++;
      }
      if (idx < 0 || idx >= txt.length || !isW(txt[idx])) return null;
      a = idx; b = idx + 1;
      while (a > 0 && isW(txt[a - 1])) a--;
      while (b < txt.length && isW(txt[b])) b++;
    }
    return b > a ? { start: hitSeg.visStart + a, end: hitSeg.visStart + b } : null;
  }

  function domSelToVis(body, range) {
    if (!body || !range || range.collapsed) return null;
    if (!body.contains(range.startContainer) || !body.contains(range.endContainer)) return null;
    const pointOffset = (container, offset) => {
      const endPos = document.createRange();
      endPos.setStart(container, offset); endPos.collapse(true);
      const tw = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => (n.parentElement && n.parentElement.closest(".md-fig") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
      });
      let total = 0, n;
      while ((n = tw.nextNode())) {
        if (n === container) return total + offset;
        if (endPos.comparePoint(n, n.length) <= 0) total += n.length;
        else if (endPos.comparePoint(n, 0) < 0) return total + offset;
        else break;
      }
      return total;
    };
    const start = pointOffset(range.startContainer, range.startOffset);
    const end = pointOffset(range.endContainer, range.endOffset);
    return end > start ? { start, end } : null;
  }

  function applySumFont(wrap) {
    const p = getSumPrefs();
    wrap.style.setProperty("--sum-font", SUM_FONTS[p.font].css);
    wrap.style.setProperty("--sum-size", p.size + "px");
    wrap.dataset.sumFont = p.font;
    return p;
  }

  function syncHlUi() {
    const box = $("#study");
    if (box) box.classList.toggle("hl-active", S.view === "riassunto" && !S.editSummary && hlMode);
    const prefs = getSumPrefs();
    document.querySelectorAll(".sum-tools .hl-sw").forEach((b, k) => {
      const on = !hlErase && HL_SWATCHES[k][0] === prefs.hl;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
    const erBtn = document.querySelector(".sum-tools .hl-er-btn");
    if (erBtn) { erBtn.classList.toggle("on", hlMode && hlErase); erBtn.setAttribute("aria-pressed", String(hlMode && hlErase)); }
    const modeBtn = document.querySelector(".sum-tools .sum-hl-btn");
    if (modeBtn) { modeBtn.classList.toggle("on", hlMode && !hlErase); modeBtn.setAttribute("aria-pressed", String(hlMode)); }
    updateHlPop();
  }

  function updateHlPop() {
    const pop = $("#hlPop");
    if (!pop) return;
    if (S.view !== "riassunto" || S.editSummary || (!sumSel && !sumMark && !hlMode)) { pop.hidden = true; return; }
    pop.textContent = "";
    const prefs = getSumPrefs();
    const mkSwatches = (activeCol, forMark) => {
      HL_SWATCHES.forEach(([col, name]) => {
        const b = H("button", "hl-sw sw-" + col + (activeCol === col ? " on" : ""), "");
        b.type = "button"; b.title = name; b.setAttribute("aria-label", (forMark ? "Cambia in " : "Evidenzia in ") + name);
        b.onmousedown = (e) => e.preventDefault();
        b.onclick = () => {
          if (forMark) recolorSumMark(sumMark.mapId, sumMark.idx, col);
          else {
            hlErase = false;
            store.set("ms.sum.hl", col);
            if (sumSel) highlightSumSel(col);
            else syncHlUi();
          }
        };
        pop.append(b);
      });
    };
    if (sumMark) {
      pop.append(H("span", "hl-pop-lbl", "Evidenziazione:"));
      mkSwatches("", true);
      const rm = H("button", "btn sm", "Rimuovi"); rm.type = "button";
      rm.onmousedown = (e) => e.preventDefault();
      rm.onclick = () => recolorSumMark(sumMark.mapId, sumMark.idx, "");
      const cls = H("button", "ib sm", MS.icon("close", 14)); cls.type = "button"; cls.title = "Chiudi"; cls.setAttribute("aria-label", "Chiudi");
      cls.onmousedown = (e) => e.preventDefault();
      cls.onclick = () => { sumMark = null; updateHlPop(); };
      pop.append(rm, cls);
    } else if (sumSel) {
      pop.append(H("span", "hl-pop-lbl", "Evidenzia:"));
      mkSwatches(prefs.hl, false);
    } else if (hlMode) {
      pop.append(H("span", "hl-pop-lbl", hlErase ? "Tocca per togliere:" : "Tocca testo:"));
      mkSwatches(hlErase ? "" : prefs.hl, false);
      const er = H("button", "btn sm hl-er-btn" + (hlErase ? " on" : ""), "Togli"); er.type = "button";
      er.setAttribute("aria-pressed", String(hlErase));
      er.onmousedown = (e) => e.preventDefault();
      er.onclick = () => { hlErase = !hlErase; syncHlUi(); };
      pop.append(er);
      if (!hlErase) {
        const uBtn = H("button", "btn sm hl-unit-btn", prefs.unit === "sentence" ? "Frase" : "Parola");
        uBtn.type = "button"; uBtn.title = "Cambia tra tocco su una parola o su un'intera frase";
        uBtn.onmousedown = (e) => e.preventDefault();
        uBtn.onclick = () => { store.set("ms.sum.unit", prefs.unit === "sentence" ? "word" : "sentence"); syncHlUi(); };
        pop.append(uBtn);
      }
      const done = H("button", "btn sm primary", "Fine"); done.type = "button";
      done.onmousedown = (e) => e.preventDefault();
      done.onclick = () => { hlMode = false; hlErase = false; syncHlUi(); };
      pop.append(done);
    }
    pop.hidden = false;
  }

  function applyVisHighlight(mapId, start, end, col) {
    const m = S.p && S.p.maps.find((x) => x.id === mapId);
    if (!m) return;
    const base = String(m.summary || "").trim() ? m.summary : MS.autoSummary(m);
    const next = MS.highlightRange(base, start, end, col || getSumPrefs().hl);
    sumSel = null; sumMark = null;
    const sel = window.getSelection(); sel && sel.removeAllRanges();
    if (next === m.summary) { syncHlUi(); return; }
    m.summary = next;
    const box = $("#study"), top = box ? box.scrollTop : 0;
    commit();
    renderStudy();
    if (box) box.scrollTop = top;
  }

  function refreshSumSelection(fromRelease) {
    if (S.view !== "riassunto" || S.editSummary) { sumSel = null; updateHlPop(); return; }
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
      if (sumSel) { sumSel = null; updateHlPop(); }
      return;
    }
    const r = sel.getRangeAt(0);
    const anc = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement;
    const body = anc && anc.closest ? anc.closest(".sum-body") : null;
    const vis = body ? domSelToVis(body, r) : null;
    if (vis && body.dataset.mapId) {
      if (fromRelease && hlMode && !hlErase) {
        justHighlightedAt = Date.now();
        applyVisHighlight(body.dataset.mapId, vis.start, vis.end, getSumPrefs().hl);
        return;
      }
      sumSel = { mapId: body.dataset.mapId, start: vis.start, end: vis.end };
      sumMark = null;
    } else sumSel = null;
    updateHlPop();
  }

  function highlightSumSel(col) {
    if (!sumSel) { hint("Seleziona il testo o attiva Evidenzia per evidenziare al tocco"); return; }
    applyVisHighlight(sumSel.mapId, sumSel.start, sumSel.end, col || getSumPrefs().hl);
  }

  function recolorSumMark(mapId, idx, col) {
    const m = S.p && S.p.maps.find((x) => x.id === mapId);
    if (!m) return;
    const base = String(m.summary || "").trim() ? m.summary : MS.autoSummary(m);
    const next = MS.editHighlight(base, idx, col);
    sumMark = null; sumSel = null;
    if (next !== m.summary) {
      m.summary = next;
      const box = $("#study"), top = box ? box.scrollTop : 0;
      commit();
      renderStudy();
      if (box) box.scrollTop = top;
    } else updateHlPop();
  }

  const READ_STATUS_UI = {
    unread: { label: "Ancora da leggere", icon: "unread", cls: "st-unread" },
    reread: { label: "Da rileggere", icon: "sync", cls: "st-reread" },
    read: { label: "Letto", icon: "check", cls: "st-read" },
  };
  let gdReadSyncT = 0;
  let gdReadSyncPending = false;
  let gdReadSyncBusy = false;
  async function flushReadStatusDriveSync() {
    clearTimeout(gdReadSyncT);
    if (!gdReadSyncPending || gdReadSyncBusy || !MS.gd || !MS.gd.active) return;
    gdReadSyncPending = false;
    if (!MS.gd.getToken()) {
      toast("Stato salvato in locale: ricollega Google Drive per sincronizzarlo sugli altri dispositivi.", "Ricollega", () => {
        flushPendingEdits(); autosave(); MS.gd.startAuth("save");
      }, 7000);
      return;
    }
    gdReadSyncBusy = true;
    try {
      await MS.gd.saveProject(S.p);
    } catch (e) {
      if (e && e.code === "AUTH_REQUIRED") {
        toast("Sessione Drive scaduta: ricollega Google Drive per sincronizzarlo sugli altri dispositivi.", "Ricollega", () => {
          flushPendingEdits(); autosave(); MS.gd.startAuth("save");
        }, 7000);
      } else {
        toast("Errore salvataggio Drive: " + (e && e.message ? e.message : e));
      }
    } finally {
      gdReadSyncBusy = false;
      if (gdReadSyncPending) flushReadStatusDriveSync();
    }
  }
  function scheduleReadStatusDriveSync() {
    if (!MS.gd || !MS.gd.active) {
      if (!MS.ws.active && !S._warnedLocalReadStatus) {
        S._warnedLocalReadStatus = true;
        toast("Stato salvato in locale. Collega Google Drive (Apri → Google Drive) per sincronizzarlo su tutti i dispositivi.", null, null, 5500);
      }
      return;
    }
    gdReadSyncPending = true;
    clearTimeout(gdReadSyncT);
    gdReadSyncT = setTimeout(() => { flushReadStatusDriveSync(); }, 600);
  }
  function updateReadStatusBtn(card, btn, st) {
    const info = READ_STATUS_UI[st] || READ_STATUS_UI.unread;
    const nextInfo = READ_STATUS_UI[MS.nextReadStatus(st)];
    btn.className = "btn sm sum-status-btn " + info.cls;
    btn.dataset.readStatus = st;
    btn.innerHTML = MS.icon(info.icon, 14) + "<span>" + esc(info.label) + "</span>";
    btn.title = "Stato lettura: " + info.label + " — clicca per cambiare in «" + nextInfo.label + "»";
    btn.setAttribute("aria-label", "Stato lettura: " + info.label + ". Cambia in " + nextInfo.label);
    if (card) {
      card.classList.remove("st-unread", "st-reread", "st-read");
      card.classList.add(info.cls);
    }
  }
  function cycleMapReadStatus(m, card, btn) {
    const next = MS.nextReadStatus(MS.readStatus(m));
    if (next === "unread") delete m.readStatus;
    else m.readStatus = next;
    updateReadStatusBtn(card, btn, next);
    commit();
    autosave();
    scheduleReadStatusDriveSync();
  }

  function renderStudy() {
    if (!sumHandlersBound) {
      sumHandlersBound = true;
      document.addEventListener("selectionchange", () => refreshSumSelection(false));
      document.addEventListener("mousedown", (e) => {
        if (S.view !== "riassunto" || !sumMark) return;
        if (!e.target.closest("#hlPop, mark.hl")) { sumMark = null; updateHlPop(); }
      });
    }
    const box = $("#study"); box.textContent = ""; const w = H("div", "wrap");
    sumSel = null; sumMark = null;
    if (S.view !== "riassunto" || S.editSummary) { hlMode = false; hlErase = false; }
    if (S.view === "riassunto") {
      if (S.sumEditor) { S.sumEditor.flush(); S.sumEditor = null; }
      const prefs = applySumFont(w);
      const curId = S.summaryMap || S.mapId || (S.p.maps[0] && S.p.maps[0].id) || "all";
      w.append(H("h2", "", "Riassunto delle mappe"), H("p", "sub", "Leggi, evidenzia o personalizza il carattere di ogni riassunto: perfetto per ripassare anche da telefono o tablet."));
      const bar = H("div", "bar");
      const sel = H("select"); sel.setAttribute("aria-label", "Scegli la mappa da riassumere");
      sel.append(Object.assign(document.createElement("option"), { value: "all", textContent: "Tutte le mappe (" + S.p.maps.length + ")" }));
      S.p.maps.forEach((m) => sel.append(Object.assign(document.createElement("option"), { value: m.id, textContent: (m.folder ? m.folder + " · " : "") + m.title })));
      sel.value = curId;
      sel.onchange = () => { S.summaryMap = sel.value; S.editSummary = false; renderStudy(); };
      bar.append(sel);
      const isSingle = curId !== "all";
      const idx = isSingle ? S.p.maps.findIndex((m) => m.id === curId) : -1;
      if (isSingle && idx >= 0) {
        const navGrp = H("div", "grp"); navGrp.style.flexWrap = "wrap";
        const prev = H("button", "btn sm", "← Precedente"); prev.disabled = idx <= 0; prev.onclick = () => { S.summaryMap = S.p.maps[idx - 1].id; S.editSummary = false; renderStudy(); };
        const goMap = H("button", "btn sm", "Apri mappa"); goMap.onclick = () => goto(S.p.maps[idx].id);
        const next = H("button", "btn sm", "Successiva →"); next.disabled = idx >= S.p.maps.length - 1; next.onclick = () => { S.summaryMap = S.p.maps[idx + 1].id; S.editSummary = false; renderStudy(); };
        navGrp.append(prev, goMap, next); bar.append(navGrp);
      }
      w.append(bar);

      /* barra lettura: font, dimensione ed evidenziatore */
      const tools = H("div", "sum-tools");
      const fontGrp = H("div", "sum-tool-grp");
      const fontSel = H("select", "sum-font-sel"); fontSel.setAttribute("aria-label", "Carattere del riassunto");
      Object.entries(SUM_FONTS).forEach(([k, info]) => fontSel.append(Object.assign(document.createElement("option"), { value: k, textContent: info.label })));
      fontSel.value = prefs.font;
      fontSel.onchange = () => { store.set("ms.sum.font", fontSel.value); applySumFont(w); };
      const szMinus = H("button", "btn sm", "A−"); szMinus.type = "button"; szMinus.title = "Riduci dimensione testo"; szMinus.setAttribute("aria-label", "Riduci dimensione testo");
      const szVal = H("span", "sum-sz", prefs.size + "px");
      const szPlus = H("button", "btn sm", "A+"); szPlus.type = "button"; szPlus.title = "Aumenta dimensione testo"; szPlus.setAttribute("aria-label", "Aumenta dimensione testo");
      const setSz = (v) => { const n = clamp(v, 13, 22); store.set("ms.sum.size", String(n)); szVal.textContent = n + "px"; szMinus.disabled = n <= 13; szPlus.disabled = n >= 22; applySumFont(w); };
      szMinus.disabled = prefs.size <= 13; szPlus.disabled = prefs.size >= 22;
      szMinus.onclick = () => setSz(getSumPrefs().size - 1);
      szPlus.onclick = () => setSz(getSumPrefs().size + 1);
      fontGrp.append(fontSel, szMinus, szVal, szPlus);

      const hlGrp = H("div", "sum-tool-grp");
      HL_SWATCHES.forEach(([col, name]) => {
        const sw = H("button", "hl-sw sw-" + col + (!hlErase && prefs.hl === col ? " on" : ""), "");
        sw.type = "button"; sw.title = "Colore evidenziazione: " + name; sw.setAttribute("aria-label", "Colore " + name);
        sw.setAttribute("aria-pressed", String(!hlErase && prefs.hl === col));
        sw.onmousedown = (e) => e.preventDefault();
        sw.onclick = () => {
          hlErase = false;
          store.set("ms.sum.hl", col);
          if (sumSel) highlightSumSel(col);
          else syncHlUi();
        };
        hlGrp.append(sw);
      });
      const erBtn = H("button", "btn sm hl-er-btn" + (hlMode && hlErase ? " on" : ""), "Togli");
      erBtn.type = "button"; erBtn.title = "Modalità gomma: tocca un'evidenziazione per toglierla";
      erBtn.setAttribute("aria-pressed", String(hlMode && hlErase));
      erBtn.onmousedown = (e) => e.preventDefault();
      erBtn.onclick = () => {
        if (hlMode && hlErase) { hlMode = false; hlErase = false; }
        else { hlMode = true; hlErase = true; }
        syncHlUi();
      };
      const hlBtn = H("button", "btn sm sum-hl-btn" + (hlMode && !hlErase ? " on" : ""), MS.icon("highlight", 15) + "<span>Modalità Evidenzia</span>");
      hlBtn.type = "button"; hlBtn.title = "Attiva/disattiva evidenziazione al tocco";
      hlBtn.setAttribute("aria-pressed", String(hlMode));
      hlBtn.onmousedown = (e) => e.preventDefault();
      hlBtn.onclick = () => {
        if (sumSel && !hlMode) { highlightSumSel(getSumPrefs().hl); return; }
        hlMode = !hlMode;
        if (!hlMode) hlErase = false;
        else hlErase = false;
        syncHlUi();
      };
      hlGrp.append(erBtn, hlBtn);
      tools.append(fontGrp, hlGrp);
      w.append(tools);

      const maps = isSingle ? S.p.maps.filter((m) => m.id === curId) : S.p.maps;
      maps.forEach((m) => {
        const st = MS.readStatus(m);
        const card = H("article", "sum-card " + READ_STATUS_UI[st].cls);
        const head = H("div", "sum-head");
        const meta = H("div", "sum-meta");
        if (m.folder) meta.append(H("span", "tag", esc(m.folder)));
        meta.append(H("h3", "", esc(m.title)));
        if (m.question) meta.append(H("p", "sum-q", esc(m.question)));
        head.append(meta);
        const acts = H("div", "grp"); acts.style.flexWrap = "wrap";
        const stBtn = H("button", "btn sm sum-status-btn"); stBtn.type = "button";
        updateReadStatusBtn(card, stBtn, st);
        stBtn.onclick = () => cycleMapReadStatus(m, card, stBtn);
        acts.append(stBtn);
        if (!isSingle) {
          const only = H("button", "btn sm", "Apri solo questa"); only.onclick = () => { S.summaryMap = m.id; S.editSummary = false; renderStudy(); };
          const gm = H("button", "btn sm", "Mappa"); gm.onclick = () => goto(m.id);
          acts.append(only, gm);
        } else if (!S.editSummary) {
          const edBtn = H("button", "btn sm primary", String(m.summary || "").trim() ? "Modifica riassunto" : "Scrivi / personalizza");
          edBtn.onclick = () => { if (!String(m.summary || "").trim()) m.summary = MS.autoSummary(m); S.editSummary = true; hlMode = false; hlErase = false; renderStudy(); };
          acts.append(edBtn);
        }
        head.append(acts);
        card.append(head);

        if (isSingle && S.editSummary) {
          const host = H("div", "sum-edit");
          card.append(host);
          S.sumEditor = MS.detailEditor(host, {
            value: m.summary || "", labels: allLabels, onJump: wikiJump, autofocus: true,
            onChange: (v) => { if (v !== m.summary) { m.summary = v; commit(); } },
            onDone: () => { S.editSummary = false; S.sumEditor = null; renderStudy(); }
          });
        } else {
          const custom = String(m.summary || "").trim();
          if (!custom) card.append(H("div", "sum-badge", "Sintesi automatica dai concetti e dai dettagli della mappa"));
          const body = H("div", "detail sum-body", MS.md(custom || MS.autoSummary(m) || "*Nessun contenuto presente.*"));
          body.dataset.mapId = m.id;
          body.querySelectorAll("a.wl").forEach((a) => (a.onclick = (e) => { if (hlMode) { e.preventDefault(); return; } wikiJump(a.dataset.wl); }));
          const marks = [...body.querySelectorAll("mark.hl")];
          marks.forEach((mk, k) => (mk.dataset.hlIdx = String(k)));
          body.addEventListener("mouseup", () => setTimeout(() => refreshSumSelection(true), 0));
          body.addEventListener("touchend", () => setTimeout(() => refreshSumSelection(true), 40));
          body.addEventListener("click", (e) => {
            if (Date.now() - justHighlightedAt < 250) return;
            const sel = window.getSelection();
            if (sel && !sel.isCollapsed) return;
            const mk = e.target.closest("mark.hl");
            if (hlMode) {
              if (e.target.closest("a[href]")) e.preventDefault();
              if (mk) {
                const activeCol = getSumPrefs().hl;
                const sameCol = mk.classList.contains("hl-" + activeCol);
                recolorSumMark(m.id, Number(mk.dataset.hlIdx), (hlErase || sameCol) ? "" : activeCol);
                return;
              }
              if (!hlErase) {
                const span = tapVisSpan(body, e.clientX, e.clientY, getSumPrefs().unit);
                if (span) applyVisHighlight(m.id, span.start, span.end, getSumPrefs().hl);
              }
              return;
            }
            if (e.target.closest("a")) return;
            if (mk) { sumSel = null; sumMark = { mapId: m.id, idx: Number(mk.dataset.hlIdx) }; updateHlPop(); }
          });
          card.append(body);
        }
        w.append(card);
      });
      box.append(w);
      const pop = H("div", "hl-pop"); pop.id = "hlPop"; pop.hidden = true;
      box.append(pop);
      syncHlUi();
      return;
    }
    const quiz = S.view === "ripasso";
    w.append(H("h2", "", quiz ? "Ripasso" : "Frasi"), H("p", "sub", quiz ? "Ogni riga è una frase della mappa con la fine nascosta: pensa alla risposta, poi clicca per controllare." : "Tutti i collegamenti come frasi complete, mappa per mappa."));
    const bar = H("div", "bar"); const sel = H("select"); sel.style.width = "auto"; sel.append(Object.assign(document.createElement("option"), { value: "all", textContent: "Tutte le mappe" })); S.p.maps.forEach((m) => sel.append(Object.assign(document.createElement("option"), { value: m.id, textContent: m.title }))); sel.value = S.studyMap; sel.onchange = () => { S.studyMap = sel.value; renderStudy(); }; bar.append(sel);
    const maps = S.studyMap === "all" ? S.p.maps : S.p.maps.filter((m) => m.id === S.studyMap);
    let total = 0, seen = 0; const items = [];
    if (quiz) {
      const p = H("div", "prog", "<div></div>"); const cnt = H("span", "", ""); const upd = () => { const t = items.length, s = items.filter((x) => x.classList.contains("on")).length; p.firstChild.style.width = (t ? s / t * 100 : 0) + "%"; cnt.textContent = s + "/" + t; };
      const all = H("button", "btn sm", "Mostra tutte"), none = H("button", "btn sm", "Nascondi tutte"), mix = H("button", "btn sm", "Rimescola"); all.onclick = () => { items.forEach((x) => x.classList.add("on")); upd(); }; none.onclick = () => { items.forEach((x) => x.classList.remove("on")); upd(); };
      mix.onclick = () => { const L = [...w.querySelectorAll(".st")].sort(() => Math.random() - 0.5); const anchor = w.querySelector(".qhost"); L.forEach((x) => anchor.append(x)); w.querySelectorAll("h3").forEach((h) => h.remove()); };
      bar.append(all, none, mix, p, cnt); w.append(bar); const host = H("div", "qhost"); w.append(host); S.upd = upd;
      maps.forEach((m) => { const by = MS.byId(m); host.append(H("h3", "", esc(m.title))); m.links.forEach((l) => { const a = by[l.from], b = by[l.to]; if (!a || !b) return; const r = H("div", "st", "<b>" + esc(a.label) + "</b> <i>" + (l.label ? esc(l.label) : MS.icon("arrow", 13, "arr")) + "</i> "); const c = H("span", "cloze", esc(b.label)); c.onclick = () => { c.classList.toggle("on"); upd(); }; r.append(c); host.append(r); items.push(c); total++; }); });
      upd();
    } else {
      w.append(bar);
      maps.forEach((m) => {
        const by = MS.byId(m); w.append(H("h3", "", esc(m.title))); const parents = []; m.links.forEach((l) => !parents.includes(l.from) && parents.push(l.from));
        parents.forEach((pid) => { m.links.filter((l) => l.from === pid).forEach((l) => { const a = by[l.from], b = by[l.to]; if (!a || !b) return; const r = H("div", "st", "<b>" + esc(a.label) + "</b> <i>" + (l.label ? esc(l.label) : MS.icon("arrow", 13, "arr")) + "</i> <b>" + esc(b.label) + "</b>"); r.style.cursor = "pointer"; r.title = "Apri nella mappa"; r.onclick = () => goto(m.id, b.id); w.append(r); }); });
      });
    }
    void total; void seen; box.append(w);
  }

  /* ── salvataggio, apertura, esportazione ── */
  const slug = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "mappe";
  function download(name, data, type) { const b = new Blob([data], { type: type || "application/octet-stream" }); const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
  async function save(as) {
    flushPendingEdits();
    clearTimeout(autoT);
    clearTimeout(gdReadSyncT);
    gdReadSyncPending = false;
    autosave();
    if (MS.ws.active && !as) { await MS.ws.flush(true); toast("Salvato nella cartella «" + MS.ws.name + "»"); return; }
    if (MS.gd && MS.gd.active && !as) {
      try { await MS.gd.saveProject(S.p); return; }
      catch (e) {
        if (e && e.code === "AUTH_REQUIRED") { openDriveDialog("save"); return; }
        toast("Errore salvataggio Drive: " + (e && e.message ? e.message : e));
        return;
      }
    }
    const text = MS.serialize(S.p, true); const name = slug(S.p.title) + ".mapstudio.json";
    if (window.showSaveFilePicker) {
      try { if (!S.file || as) S.file = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: "Progetto Map Studio", accept: { "application/json": [".json"] } }] }); const w = await S.file.createWritable(); await w.write(text); await w.close(); setDirty(false); autosave(); toast("Salvato in " + S.file.name); return; }
      catch (e) { if (e && e.name === "AbortError") return; }
    }
    download(name, text, "application/json"); setDirty(false); autosave(); toast("File scaricato: " + name);
  }
  const SKIP_DIRS = new Set([".git", "node_modules", "__pycache__", ".pytest_cache", "dist", "test-results"]);
  async function readJsonSafe(file) { try { return JSON.parse(await file.text()); } catch (e) { return undefined; } }

  async function collectFromDirHandle(rootHandle) {
    const items = [];
    async function walk(dir, prefix) {
      for await (const [name, h] of dir.entries()) {
        if (h.kind === "directory") {
          if (SKIP_DIRS.has(name) || (name.startsWith(".") && name !== ".studio")) continue;
          await walk(h, prefix ? prefix + "/" + name : name);
        } else if (h.kind === "file") {
          if (name.startsWith(".") && !(prefix.endsWith(".studio") && name === "layout.json")) continue;
          const relPath = prefix ? prefix + "/" + name : name;
          if (/\.(json|pdf)$/i.test(name)) items.push({ relPath, name, file: await h.getFile() });
        }
      }
    }
    await walk(rootHandle, "");
    return { folderName: rootHandle.name || "Lezioni", items };
  }

  function collectFromFileList(fileList) {
    const list = [...fileList];
    const rels = list.map((f) => String(f.webkitRelativePath || f.name).replace(/\\/g, "/"));
    const hasRoot = rels.some((r) => r.includes("/"));
    const folderName = hasRoot ? rels.find((r) => r.includes("/")).split("/")[0] : "Lezioni";
    const items = [];
    list.forEach((f, i) => {
      const parts = rels[i].split("/").filter(Boolean);
      if (parts.some((seg, idx) => idx < parts.length - 1 && (SKIP_DIRS.has(seg) || (seg.startsWith(".") && seg !== ".studio")))) return;
      const relPath = hasRoot && parts[0] === folderName ? parts.slice(1).join("/") : rels[i];
      if (/\.(json|pdf)$/i.test(f.name)) items.push({ relPath: relPath || f.name, name: f.name, file: f });
    });
    return { folderName, items };
  }

  async function collectDroppedItems(dt) {
    const dtItems = dt && dt.items ? [...dt.items] : [];
    const entries = dtItems.map((it) => (it.webkitGetAsEntry ? it.webkitGetAsEntry() : null)).filter(Boolean);
    if (!entries.length || !entries.some((e) => e.isDirectory)) return null;
    const readEntryFile = (fe) => new Promise((res, rej) => fe.file(res, rej));
    const readAllEntries = (reader) => new Promise((res, rej) => {
      const out = [];
      const step = () => reader.readEntries((batch) => (batch.length ? (out.push(...batch), step()) : res(out)), rej);
      step();
    });
    const items = [];
    const roots = entries.filter((e) => e.isDirectory);
    const folderName = roots.length === 1 ? roots[0].name : "Lezioni";
    async function walk(entry, prefix) {
      if (entry.isDirectory) {
        if (SKIP_DIRS.has(entry.name) || (entry.name.startsWith(".") && entry.name !== ".studio")) return;
        const children = await readAllEntries(entry.createReader());
        for (const ch of children) await walk(ch, prefix ? prefix + "/" + ch.name : ch.name);
      } else if (entry.isFile && /\.(json|pdf)$/i.test(entry.name)) {
        const file = await readEntryFile(entry);
        items.push({ relPath: prefix || entry.name, name: entry.name, file });
      }
    }
    for (const e of entries) await walk(e, roots.length === 1 && e.isDirectory ? "" : e.name);
    return { folderName, items };
  }

  function showPdfDialog(pdfItems, folderName, appendOnly) {
    const dlg = $("#dlg"); dlg.textContent = ""; dlg.hidden = false;
    const card = H("div", "dlg-card");
    const listHtml = pdfItems.slice(0, 10).map((p) => "<li><code>" + esc(p.relPath) + "</code></li>").join("") +
      (pdfItems.length > 10 ? "<li>…e altri " + (pdfItems.length - 10) + " PDF</li>" : "");
    const cmd = "python scripts/workspace.py init lavoro --title \"" + (folderName || "Corso").replace(/"/g, "") + "\" --pdf-dir \"" + (folderName || "cartella_pdf").replace(/"/g, "") + "\"";
    const wsCmd = "python scripts/workspace.py add-pdfs . pdf";
    card.innerHTML = "<div class='dlg-head'><b>Trovati " + pdfItems.length + " PDF delle lezioni</b></div>" +
      "<div class='detail'><p>Puoi generare subito mappe concettuali e riassunti discorsivi direttamente da questi PDF con la tua chiave AI, oppure usare <code>workspace.py</code> su PC o creare segnaposti.</p>" +
      "<ul>" + listHtml + "</ul></div>";
    const row = H("div", "grp"); row.style.flexWrap = "wrap"; row.style.marginTop = "12px";
    const closeDlg = () => { dlg.hidden = true; dlg.textContent = ""; };
    if (MS.ai) {
      const bAi = H("button", "btn primary", MS.icon("agent", 16) + " Genera mappe e riassunti con AI…");
      bAi.onclick = () => { closeDlg(); openPdfAiDialog(pdfItems, folderName, appendOnly); };
      row.append(bAi);
    }
    if (MS.ws.supported()) {
      const bWs = H("button", "btn" + (MS.ai ? "" : " primary"), MS.ws.active ? "Copia i PDF in pdf/ della cartella" : "Prepara cartella di lavoro…");
      bWs.onclick = async () => {
        if (!MS.ws.active) { const ok = await MS.ws.pick(); if (!ok) return; }
        const n = await MS.ws.copyPdfs(pdfItems);
        closeDlg();
        try { await navigator.clipboard.writeText(wsCmd); toast("Copiati " + n + " PDF in pdf/. Comando copiato: " + wsCmd, null, null, 7000); }
        catch (e) { toast("Copiati " + n + " PDF in pdf/. Esegui: " + wsCmd, null, null, 7000); }
      };
      row.append(bWs);
    }
    const bStubs = H("button", "btn" + (MS.ws.supported() || MS.ai ? "" : " primary"), "Crea mappe segnaposto qui");
    bStubs.onclick = () => {
      const replace = !appendOnly && !MS.ws.active && !S.dirty && S.p.maps.length <= 2;
      if (replace) {
        const p = MS.newProject(folderName || "Lezioni");
        pdfItems.forEach((it, i) => p.maps.push(MS.pdfStubMap(it.relPath, i)));
        MS.autoLink(p); loadProject(p);
      } else {
        const first = S.p.maps.length;
        pdfItems.forEach((it, i) => S.p.maps.push(MS.pdfStubMap(it.relPath, first + i)));
        MS.autoLink(S.p); commit(); renderAll(); if (S.p.maps[first]) setMap(S.p.maps[first].id);
      }
      closeDlg();
      toast("Create " + pdfItems.length + " mappe segnaposto dalle lezioni PDF.");
    };
    const bCopy = H("button", "btn", "Copia comando CLI");
    bCopy.onclick = async () => {
      const txt = MS.ws.active ? wsCmd : cmd;
      try { await navigator.clipboard.writeText(txt); toast("Comando copiato negli appunti."); }
      catch (e) { prompt("Copia il comando:", txt); }
    };
    const bClose = H("button", "btn", "Chiudi"); bClose.onclick = closeDlg;
    row.append(bStubs, bCopy, bClose); card.append(row); dlg.append(card);
    dlg.onmousedown = (e) => { if (e.target === dlg) closeDlg(); };
  }

  async function handlePdfImport(pdfItems, folderName, appendOnly) {
    if (!pdfItems.length) return;
    pdfItems.sort((a, b) => MS.natCmp(a.relPath, b.relPath));
    if (MS.ws.active) {
      const n = await MS.ws.copyPdfs(pdfItems);
      const wsCmd = "python scripts/workspace.py add-pdfs . pdf";
      toast("Copiati " + n + " PDF in «" + MS.ws.name + "/pdf/». Avvia l'agente o esegui: " + wsCmd, "Copia comando", async () => {
        try { await navigator.clipboard.writeText(wsCmd); toast("Comando copiato negli appunti."); } catch (e) { prompt("Copia:", wsCmd); }
      }, 9000);
      return;
    }
    showPdfDialog(pdfItems, folderName, appendOnly);
  }

  async function importFolderItems(items, folderName, mode) {
    const orderHints = {}, layouts = {}, jsonItems = [], pdfItems = [];
    for (const it of items) {
      const rel = String(it.relPath || it.name).replace(/\\/g, "/");
      const low = it.name.toLowerCase();
      const dir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
      if (low === "mapstudio.json") {
        const man = await readJsonSafe(it.file);
        if (man && Array.isArray(man.order)) orderHints[dir] = man.order.map(String);
        continue;
      }
      if (rel.endsWith(".studio/layout.json")) {
        const lay = await readJsonSafe(it.file);
        if (lay && typeof lay === "object") layouts[dir.replace(/\/?\.studio$/, "")] = lay;
        continue;
      }
      if (low.endsWith(".json")) {
        if (!MS.SKIP_JSON.has(low)) jsonItems.push({ relPath: rel, name: it.name, file: it.file, dir });
      } else if (low.endsWith(".pdf")) {
        pdfItems.push({ relPath: rel, name: it.name, file: it.file });
      }
    }

    let importedAnyJson = false;
    if (jsonItems.length) {
      jsonItems.sort((a, b) => {
        const dirA = a.dir.replace(/\/maps$/, ""), dirB = b.dir.replace(/\/maps$/, "");
        if (dirA !== dirB) return MS.natCmp(dirA, dirB);
        const ord = orderHints[dirA] || orderHints[a.dir] || [];
        const sa = a.name.replace(/\.json$/i, ""), sb = b.name.replace(/\.json$/i, "");
        const ia = ord.indexOf(sa), ib = ord.indexOf(sb);
        if (ia !== ib) return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
        return MS.natCmp(a.relPath, b.relPath);
      });
      const parsedEntries = [];
      for (const it of jsonItems) {
        const data = await readJsonSafe(it.file);
        if (data === undefined) continue;
        const wsDir = it.dir.replace(/\/maps$/, "");
        parsedEntries.push({ relPath: it.relPath, name: it.name, data, layout: layouts[wsDir] || layouts[it.dir] || null });
      }
      if (parsedEntries.length) {
        try {
          const { project, errors } = MS.importEntries(parsedEntries, folderName || "Lezioni importate");
          const doReplace = !MS.ws.active && mode !== "add" && (!S.dirty || confirm("Vuoi aprire «" + project.title + "» come nuovo progetto?\n\nOK = Nuovo progetto\nAnnulla = Aggiungi al progetto aperto"));
          if (doReplace) {
            loadProject(project);
          } else {
            const first = S.p.maps.length;
            MS.appendProject(S.p, project);
            MS.autoLink(S.p); commit(); renderAll();
            if (S.p.maps[first]) setMap(S.p.maps[first].id);
          }
          importedAnyJson = true;
          const skipMsg = errors.length ? " (" + errors.length + " file non di mappa saltati)" : "";
          toast("Importate " + project.maps.length + (project.maps.length === 1 ? " mappa" : " mappe") + " da «" + (folderName || "cartella") + "»" + skipMsg);
        } catch (e) {
          if (!pdfItems.length) toast("Impossibile importare la cartella: " + e.message);
        }
      } else if (!pdfItems.length) {
        toast("Nessuna mappa JSON valida trovata nella cartella.");
      }
    } else if (!pdfItems.length) {
      toast("La cartella non contiene mappe (.json) né PDF.");
    }

    if (pdfItems.length) await handlePdfImport(pdfItems, folderName, importedAnyJson);
  }

  async function openFolderDialog(mode) {
    if (window.showDirectoryPicker) {
      try {
        const dir = await window.showDirectoryPicker({ mode: "read", id: "mapstudio-import" });
        const { folderName, items } = await collectFromDirHandle(dir);
        return importFolderItems(items, folderName, mode);
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
    }
    const inp = $("#dir"); inp.value = "";
    inp.onchange = () => {
      const { folderName, items } = collectFromFileList(inp.files);
      importFolderItems(items, folderName, mode);
    };
    inp.click();
  }

  async function openFiles(files, mode) {
    const list = [...files]; if (!list.length) return;
    if (list.some((f) => f.webkitRelativePath && f.webkitRelativePath.includes("/"))) {
      const { folderName, items } = collectFromFileList(list);
      return importFolderItems(items, folderName, mode);
    }
    const pdfs = list.filter((f) => /\.pdf$/i.test(f.name)).map((f) => ({ relPath: f.name, name: f.name, file: f }));
    const jsons = list.filter((f) => !/\.pdf$/i.test(f.name));
    if (jsons.length) {
      try {
        const parsed = []; for (const f of jsons) parsed.push([f.name, JSON.parse(await f.text())]);
        const projects = parsed.filter(([, d]) => d && d.format === MS.FORMAT);
        if (projects.length === 1 && parsed.length === 1 && mode !== "add") {
          if (S.dirty && !confirm("Ci sono modifiche non salvate. Aprire comunque il nuovo progetto?")) return;
          loadProject(MS.importAny(projects[0][1], projects[0][0])); toast("Aperto «" + S.p.title + "»");
          if (pdfs.length) await handlePdfImport(pdfs, S.p.title);
          return;
        }
        let added = 0; const first = S.p.maps.length;
        parsed.forEach(([name, d]) => { added += MS.appendProject(S.p, MS.importAny(d, name)); });
        MS.autoLink(S.p); commit(); renderAll(); if (S.p.maps[first]) setMap(S.p.maps[first].id); toast(added + (added === 1 ? " mappa aggiunta" : " mappe aggiunte") + " al progetto");
      } catch (e) { toast("Impossibile aprire il file: " + e.message); }
    }
    if (pdfs.length) await handlePdfImport(pdfs, (S.p && S.p.title) || "Lezioni");
  }
  async function openDialog(mode) {
    if (window.showOpenFilePicker) {
      try { const hs = await window.showOpenFilePicker({ multiple: true, types: [{ description: "Mappe JSON o PDF", accept: { "application/json": [".json"], "application/pdf": [".pdf"] } }] }); const files = await Promise.all(hs.map((h) => h.getFile())); if (mode !== "add" && hs.length === 1 && /\.json$/i.test(files[0].name)) S.file = hs[0]; return openFiles(files, mode); }
      catch (e) { if (e && e.name === "AbortError") return; }
    }
    const inp = $("#file"); inp.value = ""; inp.onchange = () => openFiles(inp.files, mode); inp.click();
  }
  function loadProject(p, opts) {
    const keepView = !!(opts && opts.preserveView);
    const prevView = S.view, prevMapId = S.mapId, prevSummaryMap = S.summaryMap, prevStudyMap = S.studyMap;
    const prevStudyScroll = $("#study") ? $("#study").scrollTop : 0;
    clearTimeout(gdReadSyncT); gdReadSyncPending = false;
    if (MS.ws.active) MS.ws.close();                       // aprire un altro progetto scollega la cartella di lavoro
    if (MS.gd && MS.gd.active) MS.gd.detach(true);
    S.p = p;
    S.mapId = keepView && prevMapId && p.maps.some((m) => m.id === prevMapId) ? prevMapId : (p.maps[0] && p.maps[0].id);
    S.summaryMap = keepView && (prevSummaryMap === "all" || (prevSummaryMap && p.maps.some((m) => m.id === prevSummaryMap))) ? prevSummaryMap : S.mapId;
    S.studyMap = keepView && (prevStudyMap === "all" || (prevStudyMap && p.maps.some((m) => m.id === prevStudyMap))) ? prevStudyMap : "all";
    S.editSummary = false; S.sumEditor = null; S.sel = new Set(); S.selEdge = null; S.undo = []; S.redo = []; S.file = null; S.last = snap(); S.q = ""; S.folders = []; S.openFolders.clear(); Object.keys(cams).forEach((k) => delete cams[k]);
    $("#projTitle").value = p.title; setDirty(false);
    S.view = keepView ? prevView : "map";
    if (!keepView) setView("map", true);
    renderAll();
    if (!keepView || S.view === "map") fit(false, null, true);
    if (keepView && (S.view === "riassunto" || S.view === "frasi" || S.view === "ripasso") && $("#study")) $("#study").scrollTop = prevStudyScroll;
    autosave();
  }
  function svgString(m, labels) {
    const T = { edge: "#8a8174", cross: "#b4527a", pillFill: "#fffaf3", pillInk: "#6f675b", bg: "#fbf8f3", line: "#e4ded3" };
    const tree = MS.tree(m), by = MS.byId(m), hid = MS.hiddenSet(m, tree); m.nodes.forEach((n) => MS.size(m, n));
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const vis = m.nodes.filter((n) => !hid.has(n.id));
    vis.forEach((n) => { x0 = Math.min(x0, n.x - n._w / 2); x1 = Math.max(x1, n.x + n._w / 2); y0 = Math.min(y0, n.y - n._h / 2); y1 = Math.max(y1, n.y + n._h / 2); });
    m.links.forEach((l, i) => (l._side = i % 2 ? 1 : -1));
    const body = [], lab = [];
    m.links.forEach((l) => {
      const a = by[l.from], b = by[l.to]; if (!a || !b || hid.has(l.from) || hid.has(l.to)) return; const cross = !tree.treeLink.has(l.id); const g = MS.edgeGeom(a, b, l, !cross, m.orient || "v"); const col = cross ? T.cross : T.edge;
      body.push(`<path d="${g.d}" fill="none" stroke="${col}" stroke-width="1.9" stroke-linecap="round"${cross ? ' stroke-dasharray="7 5"' : ""} marker-end="url(#a${cross ? "x" : ""})"/>`);
      x0 = Math.min(x0, g.m.x - 60); x1 = Math.max(x1, g.m.x + 60); y0 = Math.min(y0, g.m.y - 14); y1 = Math.max(y1, g.m.y + 14);
      if (labels && l.label.trim()) { const w = MS.textW(l.label, 12, 400, true) + 20; lab.push(`<rect x="${(g.m.x - w / 2).toFixed(1)}" y="${(g.m.y - 11).toFixed(1)}" width="${w.toFixed(1)}" height="22" rx="10" fill="${T.pillFill}" stroke="${T.line}"/><text x="${g.m.x.toFixed(1)}" y="${(g.m.y + 4).toFixed(1)}" text-anchor="middle" font-size="12" font-style="italic" fill="${cross ? T.cross : T.pillInk}">${esc(l.label)}</text>`); }
    });
    const nodes = vis.map((n) => {
      const root = m.root === n.id; const [f, s] = root ? ROOTC : gcol(n.group); const tx = n._lines.map((ln, i) => `<text x="${n.x.toFixed(1)}" y="${(n.y + (i - (n._lines.length - 1) / 2) * n._lh + n._size * 0.34).toFixed(1)}" text-anchor="middle" font-size="${n._size}" font-weight="${root ? 700 : 550}" fill="${root ? "#fff" : "#2b2824"}">${esc(ln)}</text>`).join("");
      return `<rect x="${(n.x - n._w / 2).toFixed(1)}" y="${(n.y - n._h / 2).toFixed(1)}" width="${n._w}" height="${n._h}" rx="${root ? 16 : 11}" fill="${f}" stroke="${s}" stroke-width="1.8"/>${tx}`;
    }).join("");
    const pad = 50, W = x1 - x0 + pad * 2, Hh = y1 - y0 + pad * 2 + 30;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${(x0 - pad).toFixed(0)} ${(y0 - pad - 30).toFixed(0)} ${W.toFixed(0)} ${Hh.toFixed(0)}" width="${W.toFixed(0)}" height="${Hh.toFixed(0)}" font-family="system-ui,'Segoe UI',Roboto,Arial,sans-serif"><title>${esc(m.title)}</title>` +
      `<defs><marker id="a" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M1,1.2 L9,5 L1,8.8 z" fill="${T.edge}"/></marker><marker id="ax" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M1,1.2 L9,5 L1,8.8 z" fill="${T.cross}"/></marker></defs>` +
      `<rect x="${(x0 - pad).toFixed(0)}" y="${(y0 - pad - 30).toFixed(0)}" width="${W.toFixed(0)}" height="${Hh.toFixed(0)}" fill="${T.bg}"/><text x="${(x0 - pad + 24).toFixed(0)}" y="${(y0 - pad + 2).toFixed(0)}" font-size="22" font-weight="700" fill="#2b2824">${esc(m.title)}</text>` + body.join("") + lab.join("") + nodes + "</svg>";
  }
  function exportPNG(m) {
    const s = svgString(m, true), img = new Image(), vb = /viewBox="([^"]+)"/.exec(s)[1].split(" ").map(Number), k = Math.min(2, 8000 / Math.max(vb[2], vb[3]));
    img.onload = () => { const c = document.createElement("canvas"); c.width = Math.round(vb[2] * k); c.height = Math.round(vb[3] * k); const x = c.getContext("2d"); x.fillStyle = "#fbf8f3"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); c.toBlob((b) => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = slug(m.title) + ".png"; a.click(); }); };
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(s);
  }
  function exportMenu() {
    const r = $("#btnExport").getBoundingClientRect(), m = curMap();
    showMenu([["Salva con nome…", () => save(true), "Ctrl+Maiusc+S"], null, ["Mappa corrente come immagine SVG", () => m && download(slug(m.title) + ".svg", svgString(m, true), "image/svg+xml")], ["Mappa corrente come immagine PNG", () => m && exportPNG(m)],
    ["Tutto il progetto in Markdown", () => download(slug(S.p.title) + ".md", MS.markdown(S.p), "text/markdown")], ["Progetto come file .json", () => download(slug(S.p.title) + ".mapstudio.json", MS.serialize(S.p, true), "application/json")], null, ["Stampa la mappa", () => { fit(false); setTimeout(() => window.print(), 80); }]], r.left, r.bottom + 6);
  }
  async function installApp() {
    if (!S.installPrompt) return;
    const pr = S.installPrompt;
    S.installPrompt = null;
    try { await pr.prompt(); await pr.userChoice; } catch (e) { }
  }
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); S.installPrompt = e; });
  window.addEventListener("appinstalled", () => { S.installPrompt = null; toast("Map Studio installata come app sul dispositivo!"); });

  function openMenu() {
    const r = $("#btnOpen").getBoundingClientRect();
    const recGd = MS.gd && MS.gd.recall();
    showMenu([S.installPrompt ? ["Installa app sul dispositivo", installApp] : null,
    S.installPrompt ? null : null,
    MS.ai ? ["Genera mappe da PDF con AI…", () => openPdfAiDialog()] : null,
    MS.gd ? ["Apri / salva su Google Drive…", () => openDriveDialog()] : null,
    recGd ? ["Riprendi da Drive («" + recGd.name + "»)", () => resumeDriveFile()] : null,
    MS.gd ? null : null,
    MS.ws.supported() ? ["Apri una cartella di lavoro (con l'agente)…", () => MS.ws.pick()] : null,
    MS.ws.supported() ? ["Riprendi l'ultima cartella di lavoro", async () => { if (!(await MS.ws.resume())) toast("Nessuna cartella da riprendere: aprila di nuovo."); }] : null,
    MS.ws.supported() ? null : null,
    ["Apri un file…", () => openDialog("replace"), "Ctrl+O"],
    ["Aggiungi mappe da file…", () => openDialog("add")],
    ["Importa una cartella (mappe / PDF)…", () => openFolderDialog("replace")],
      null,
    ["Nuovo progetto vuoto", () => { if ((S.dirty || MS.ws.active) && !confirm(MS.ws.active ? "Questo scollega la cartella di lavoro. Continuare?" : "Ci sono modifiche non salvate. Continuare?")) return; const p = MS.newProject("Nuovo progetto"); p.maps.push(MS.newMap("Prima mappa")); loadProject(p); }],
    ["Progetto di esempio", () => { if (S.dirty && !confirm("Ci sono modifiche non salvate. Continuare?")) return; loadProject(MS.demo()); }],
    store.get("ms.auto.v1") ? ["Ripristina l'ultima sessione", () => { try { loadProject(MS.importAny(JSON.parse(store.get("ms.auto.v1")))); } catch (e) { toast("Sessione non leggibile"); } }] : null], r.left, r.bottom + 6);
  }

  /* ── tastiera ── */
  document.addEventListener("keydown", (e) => {
    const tag = (e.target.tagName || "").toLowerCase(); const typing = tag === "input" || tag === "textarea" || tag === "select";
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); save(e.shiftKey); return; }
    if (mod && e.key.toLowerCase() === "o") { e.preventDefault(); openDialog("replace"); return; }
    if (mod && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && e.key.toLowerCase() === "y" && !typing) { e.preventDefault(); redo(); return; }
    if (mod && e.key.toLowerCase() === "f") { e.preventDefault(); app.dataset.left = "open"; setTimeout(onResize, 20); const q = $("#q"); q && q.focus(); return; }
    if (mod && e.key.toLowerCase() === "b") { e.preventDefault(); $("#btnLeft").click(); return; }
    if (typing) return;
    if (e.key === " " && S.view === "map") { e.preventDefault(); if (!S.space) { S.space = true; svg.classList.add("pan"); } return; }
    if (S.view !== "map") return;
    const m = curMap(); if (!m) return; const one = S.sel.size === 1 ? [...S.sel][0] : null;
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); deleteSel(e.shiftKey); }
    else if (e.key === "Escape") { if (S.tool !== "select") setTool("select"); else clearSel(); hideMenu(); }
    else if (e.key === "Tab" && one) { e.preventDefault(); const r = addChild(one); editNode(r.n.id, { isNew: true, thenLink: r.l.id }); }
    else if (e.key === "Enter" && one) { e.preventDefault(); const r = addSibling(one); if (r) editNode(r.n.id, { isNew: true, thenLink: r.l.id }); else editNode(one); }
    else if (e.key === "F2" && one) { e.preventDefault(); editNode(one); } else if (e.key === "F2" && S.selEdge) { e.preventDefault(); editLink(S.selEdge); }
    else if (mod && e.key.toLowerCase() === "a") { e.preventDefault(); select(m.nodes.filter((n) => !S.hidden.has(n.id)).map((n) => n.id)); }
    else if (e.key.startsWith("Arrow") && S.sel.size) { e.preventDefault(); const st = e.shiftKey ? 40 : 10; const dx = e.key === "ArrowLeft" ? -st : e.key === "ArrowRight" ? st : 0, dy = e.key === "ArrowUp" ? -st : e.key === "ArrowDown" ? st : 0; S.sel.forEach((i) => { const n = nodeById(m, i); n.x += dx; n.y += dy; }); updateGeom(); clearTimeout(onKeyMove.t); onKeyMove.t = setTimeout(commit, 400); }
    else if (!mod) {
      const k = e.key.toLowerCase();
      if (k === "v") setTool("select"); else if (k === "n") setTool("add"); else if (k === "c") setTool("link"); else if (k === "h") setTool("pan");
      else if (k === "l") { S.labels = !S.labels; updateGeom(); renderToolbox(); } else if (k === "f") { S.focus = !S.focus; paintSel(); renderToolbox(); } else if (k === "g") { S.snap = !S.snap; renderToolbox(); }
      else if (k === "r") relayout(); else if (k === "o") flipOrient(); else if (k === "0") fit(true); else if (k === "+" || k === "=") zoomAt(1.25, null, null, true); else if (k === "-") zoomAt(1 / 1.25, null, null, true);
    }
  });
  function onKeyMove() { }
  document.addEventListener("keyup", (e) => { if (e.key === " " && S.space) { S.space = false; svg.classList.toggle("pan", S.tool === "pan"); } });

  /* ── avvio ── */
  function renderAll() { $("#projTitle").value = S.p.title; renderViews(); renderToolbox(); renderZoom(); if (S.view === "map") { build(); const c = cam(); c.set ? applyCam() : fit(false, null, true); } else setView(S.view); renderLeft(); renderRight(); setDirty(S.dirty); syncChrome(); }
  let wasNarrow = innerWidth < 900;
  function onResize() {
    const narrow = innerWidth < 900;
    if (narrow && !wasNarrow) { app.dataset.left = "closed"; app.dataset.right = "closed"; }
    else if (narrow && app.dataset.left === "open" && app.dataset.right === "open") { app.dataset.right = "closed"; }
    wasNarrow = narrow;
    syncChrome();
    if (S.view === "map") { const c = cam(); if (!c.set) fit(false); drawMini(); }
  }
  window.addEventListener("resize", onResize);
  $("#btnLeft").onclick = () => {
    const open = app.dataset.left !== "open";
    if (open && innerWidth < 900) app.dataset.right = "closed";
    app.dataset.left = open ? "open" : "closed";
    syncChrome();
    setTimeout(onResize, 20);
  };
  if ($("#backdrop")) $("#backdrop").onclick = () => { app.dataset.left = "closed"; app.dataset.right = "closed"; syncChrome(); setTimeout(onResize, 20); };
  if ($("#btnDetails")) $("#btnDetails").onclick = () => { openRight(); renderRight(); };
  $("#btnUndo").onclick = undo; $("#btnRedo").onclick = redo; $("#btnSave").onclick = () => save(false); $("#btnOpen").onclick = openMenu; $("#btnExport").onclick = exportMenu;
  if ($("#btnTopMore")) $("#btnTopMore").onclick = () => {
    const r = $("#btnTopMore").getBoundingClientRect(), m = curMap();
    showMenu([
      S.installPrompt ? ["Installa app sul dispositivo", installApp] : null,
      S.installPrompt ? null : null,
      MS.ai ? ["Genera mappe da PDF con AI…", () => openPdfAiDialog()] : null,
      ["Esporta / Scarica…", exportMenu],
      ["Salva con nome…", () => save(true)],
      m ? ["Mappa corrente (PNG)", () => exportPNG(m)] : null,
      ["Tutto il progetto (Markdown)", () => download(slug(S.p.title) + ".md", MS.markdown(S.p), "text/markdown")],
      null,
      ["Cambia tema chiaro/scuro", () => $("#btnTheme").click()],
      window.MapStudioAndroid && typeof window.MapStudioAndroid.checkForUpdates === "function"
        ? ["Controlla aggiornamenti app", () => window.MapStudioAndroid.checkForUpdates(true)]
        : null,
      ["Guida rapida", openHelp],
    ], r.left, r.bottom + 6);
  };
  $("#btnTheme").onclick = () => { const cur = document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light"); const nx = cur === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = nx; store.set("ms.theme", nx); setTimeout(drawMini, 30); };
  $("#projTitle").addEventListener("change", (e) => { S.p.title = e.target.value.trim() || "Progetto"; commit(); });
  $("#projTitle").addEventListener("keydown", (e) => { if (e.key === "Enter") e.target.blur(); });
  window.addEventListener("beforeunload", (e) => {
    flushPendingEdits();
    autosave();
    if (S.dirty) { e.preventDefault(); e.returnValue = ""; }
  });
  window.addEventListener("pagehide", () => {
    flushPendingEdits();
    autosave();
    flushReadStatusDriveSync();
    if (MS.ws.active) MS.ws.flush(true);
  });
  let dd = 0;
  window.addEventListener("dragenter", (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) { dd++; $("#drop").hidden = false; } });
  window.addEventListener("dragleave", () => { dd = Math.max(0, dd - 1); if (!dd) $("#drop").hidden = true; });
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", async (e) => {
    e.preventDefault(); dd = 0; $("#drop").hidden = true;
    const mode = e.shiftKey ? "add" : "replace";
    const droppedDir = await collectDroppedItems(e.dataTransfer);
    if (droppedDir) return importFolderItems(droppedDir.items, droppedDir.folderName, mode);
    if (e.dataTransfer.files.length) openFiles(e.dataTransfer.files, mode);
  });
  svg.addEventListener("click", (e) => { const a = e.target.closest && e.target.closest("[data-wl]"); void a; });

  MS.hydrateIcons(document);

  /* ── cartella di lavoro condivisa con l'agente: ponte verso workspace.js ── */
  function placeNewNodes(m, ids) {
    const tree = MS.tree(m); m.nodes.forEach((n) => MS.size(m, n));
    const by = MS.byId(m), set = new Set(ids), tidy = MS.layoutMap(m, true), horiz = (m.orient || "v") === "h";
    tree.order.filter((id) => set.has(id)).forEach((id) => {
      const n = by[id], par = tree.parent[id] && by[tree.parent[id]];
      if (par && Number.isFinite(par.x)) {
        const kids = (tree.children[par.id] || []).map((c) => by[c]).filter((k) => k && k.id !== id && Number.isFinite(k.x));
        if (horiz) { n.x = kids.length ? Math.min(...kids.map((k) => k.x - k._w / 2)) + n._w / 2 : par.x + par._w / 2 + 190 + n._w / 2; n.y = kids.length ? Math.max(...kids.map((k) => k.y + k._h / 2)) + 30 + n._h / 2 : par.y; }
        else { n.x = kids.length ? Math.max(...kids.map((k) => k.x + k._w / 2)) + 30 + n._w / 2 : par.x; n.y = par.y + par._h / 2 + 128 + n._h / 2; }
      } else { const t = tidy[id]; n.x = t ? t.x : 0; n.y = t ? t.y : 0; }
      const sp = freeSpot(m, n.x, n.y, n._w, n._h, id); n.x = sp.x; n.y = sp.y;
    });
  }
  const flashIds = new Set();
  const wsApi = {
    getProject: () => S.p, toast, hint, placeNew: placeNewNodes,
    isEditing: () => !!inl || !!drag || (S.editDetail && !!S.dte),
    adopt(p) {
      if (MS.gd && MS.gd.active) MS.gd.detach(true);
      S.p = p; S.mapId = p.maps[0] && p.maps[0].id; S.sel = new Set(); S.selEdge = null; S.undo = []; S.redo = []; S.file = null; S.last = snap(); S.q = ""; S.folders = []; S.openFolders.clear();
      Object.keys(cams).forEach((k) => delete cams[k]); $("#projTitle").value = p.title; setDirty(false); setView("map", true); renderAll(); fit(false, null, true);
    },
    renameMapId(o, n) {
      const mp = S.p.maps.find((x) => x.id === o); if (!mp) return; mp.id = n;
      S.p.crossLinks.forEach((c) => { if (c.a.m === o) c.a.m = n; if (c.b.m === o) c.b.m = n; });
      S.p.dismissed = (S.p.dismissed || []).map((k) => k.split(o + ":").join(n + ":"));
      if (S.mapId === o) S.mapId = n; if (cams[o]) { cams[n] = cams[o]; delete cams[o]; } if (S.studyMap === o) S.studyMap = n;
    },
    afterExternal(m, d, conflicts) {
      const parts = []; if (d.added.length) parts.push("+" + d.added.length + (d.added.length === 1 ? " concetto" : " concetti")); if (d.changed.length) parts.push(d.changed.length + (d.changed.length === 1 ? " modificato" : " modificati")); if (d.links) parts.push("+" + d.links + (d.links === 1 ? " collegamento" : " collegamenti")); if (d.removed) parts.push("-" + d.removed + " eliminati");
      if (m.id === S.mapId) [...d.added, ...d.changed].forEach((i) => flashIds.add(i));
      const msg = "L'agente ha aggiornato «" + m.title.replace(/^\d+\.\s*/, "") + "»" + (parts.length ? ": " + parts.join(", ") : "") + (conflicts ? " (" + conflicts + " concetti modificati in entrambi: ho tenuto la versione su disco)" : "");
      if (m.id === S.mapId) toast(msg); else toast(msg, "Vai", () => { setView("map", true); setMap(m.id); });
    },
    afterNewMap(m) { toast("Nuova mappa dall'agente: «" + m.title.replace(/^\d+\.\s*/, "") + "»", "Apri", () => { setView("map", true); setMap(m.id); }); },
    afterRemovedMap(stem) { if (S.mapId === stem) S.mapId = S.p.maps[0].id; toast("Una mappa è stata tolta dalla cartella."); },
    afterManifest() { $("#projTitle").value = S.p.title; },
    commitExternal() {
      if (!S.p.maps.some((m) => m.id === S.mapId)) S.mapId = S.p.maps[0].id;
      const m = curMap(); const ids = new Set(m.nodes.map((n) => n.id)); S.sel = new Set([...S.sel].filter((i) => ids.has(i))); S.selEdge = null;
      if (S.view === "map") { build(); paintSel(); const c = cam(); if (!c.set) fit(false, null, true); } else if (S.view === "overview") renderOverview(); else if (S.view === "frasi" || S.view === "ripasso" || (S.view === "riassunto" && !S.editSummary)) renderStudy();
      flashIds.forEach((i) => { const g = R.nodes[i]; if (g) { g.classList.add("flash"); setTimeout(() => g.classList.remove("flash"), 2600); } }); flashIds.clear();
      commit(); renderLeft(); renderRight();
    },
  };
  MS.ws.init(wsApi);
  function wsMenu() {
    const r = $("#wsChip").getBoundingClientRect(), ws = MS.ws;
    showMenu([["Sincronizza ora", async () => { ws.forcePoll = true; await ws.poll(); await ws.flush(true); ws.forcePoll = false; toast("Cartella sincronizzata"); }],
    ["Copia le istruzioni per l'agente", async () => { const t = "Lavoriamo nella cartella condivisa con Map Studio («" + ws.name + "»). Leggi AGENTS.md qui dentro (e, se c'è, la skill atlas-concept-map), poi crea o modifica le mappe nei file di maps/. Le modifiche compaiono nell'app in tempo reale."; try { await navigator.clipboard.writeText(t); toast("Istruzioni copiate: incollale nella sessione dell'agente."); } catch (e) { prompt("Copia queste istruzioni:", t); } }],
      null, ["Scollega la cartella (i file restano dov'è)", () => { ws.close(); toast("Cartella scollegata: ora lavori solo nel browser."); }]], r.left, r.bottom + 6);
  }
  $("#wsChip").onclick = wsMenu;
  window.addEventListener("pagehide", () => { if (MS.ws.active) MS.ws.flush(true); });

  /* ── Google Drive (.mapstudio.json) ── */
  async function resumeDriveFile() {
    const rec = MS.gd && MS.gd.recall();
    if (!rec) { toast("Nessun file Drive salvato in precedenza."); return; }
    if (S.dirty && !confirm("Ci sono modifiche locali non salvate. Aprire comunque «" + rec.name + "» da Google Drive?")) return;
    try { await MS.gd.openFileById(rec.id); }
    catch (e) { if (e && e.code === "AUTH_REQUIRED") openDriveDialog("open:" + rec.id); }
  }

  function gdMenu() {
    const r = $("#gdChip").getBoundingClientRect();
    const hasTok = !!(MS.gd && MS.gd.getToken());
    showMenu([
      !hasTok && MS.gd && MS.gd.fileId ? ["Ricollega Google Drive…", () => { flushPendingEdits(); autosave(); MS.gd.startAuth("open:" + MS.gd.fileId); }] : null,
      ["Aggiorna ora da Google Drive", async () => {
        try { await MS.gd.pullLatest(); }
        catch (e) { if (e && e.code === "AUTH_REQUIRED") openDriveDialog("open:" + MS.gd.fileId); }
      }],
      ["Salva adesso su Google Drive", () => save()],
      ["Cambia file su Google Drive…", () => openDriveDialog()],
      null,
      ["Scollega Google Drive (resta in locale)", () => { MS.gd.detach(false); toast("Google Drive scollegato."); }],
    ], r.left, r.bottom + 6);
  }
  $("#gdChip").onclick = gdMenu;

  function openDriveDialog(pendingAction) {
    if (!MS.gd) return;
    const dlg = $("#dlg"); dlg.textContent = ""; dlg.hidden = false;
    const card = H("div", "dlg-card");
    const closeDlg = () => { dlg.hidden = true; dlg.textContent = ""; };
    const head = H("div", "dlg-head", "<b>Google Drive (.mapstudio.json)</b>");
    const closeBtn = H("button", "btn ghost icon", MS.icon("close", 16));
    closeBtn.onclick = closeDlg; head.append(closeBtn);
    const body = H("div", "detail");
    if (location.protocol === "file:") {
      body.append(H("p", "muted", "Attenzione: Google Sign-In funziona solo da un indirizzo web (https://... o http://127.0.0.1:8080/studio/), non aprendo il file direttamente da file://."));
    }
    body.append(H("p", "muted", "Collega un file .mapstudio.json sul tuo Google Drive per aprirlo e salvarlo da PC e iPad senza computer acceso."));

    const cidRow = H("div", "folder-import-row");
    cidRow.innerHTML = "<label style='display:block;font-size:12px;margin-bottom:4px'><b>Google OAuth Client ID</b> <span class='muted'>(solo client web, salvato in questo browser)</span></label>";
    const cidInput = H("input"); cidInput.type = "text"; cidInput.style.width = "100%";
    cidInput.placeholder = "1234567890-xxxx.apps.googleusercontent.com";
    cidInput.value = MS.gd.getClientId();
    cidInput.onchange = () => MS.gd.setClientId(cidInput.value);
    cidRow.append(cidInput);
    const uriLine = H("div", "muted");
    uriLine.style.cssText = "font-size:11.5px;margin-top:6px;display:flex;gap:6px;align-items:center;flex-wrap:wrap";
    uriLine.innerHTML = "<span>Redirect URI da autorizzare: <code>" + esc(MS.gd.redirectUri()) + "</code></span>";
    const copyUri = H("button", "btn", "Copia URI");
    copyUri.style.cssText = "padding:2px 8px;font-size:11.5px";
    copyUri.onclick = async () => {
      try { await navigator.clipboard.writeText(MS.gd.redirectUri()); toast("Redirect URI copiato."); }
      catch (e) { prompt("Copia questo Redirect URI:", MS.gd.redirectUri()); }
    };
    uriLine.append(copyUri);
    cidRow.append(uriLine);
    body.append(cidRow);

    const authBar = H("div"); authBar.style.cssText = "display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0";
    const hasTok = !!MS.gd.getToken();
    const authBtn = H("button", "btn primary", hasTok ? "Ricollega account Google" : "Accedi con Google Drive");
    authBtn.onclick = () => {
      const cid = cidInput.value.trim();
      MS.gd.setClientId(cid);
      if (!cid) { toast("Inserisci prima il tuo Google OAuth Client ID."); cidInput.focus(); return; }
      flushPendingEdits();
      autosave();
      MS.gd.startAuth(pendingAction || "picker");
    };
    const tokState = H("span", "muted", hasTok ? "Sessione Google attiva" : "Accesso richiesto");
    authBar.append(authBtn, tokState);
    body.append(authBar);

    const filesBox = H("div");
    filesBox.hidden = !hasTok;
    const searchRow = H("div"); searchRow.style.cssText = "display:flex;gap:6px;margin:8px 0;flex-wrap:wrap";
    const qInp = H("input"); qInp.type = "search"; qInp.placeholder = "Cerca progetti (.mapstudio.json) o altre mappe…"; qInp.style.flex = "1";
    const searchBtn = H("button", "btn", "Cerca");
    const uploadBtn = H("button", "btn", "Carica progetto attuale su Drive");
    searchRow.append(qInp, searchBtn, uploadBtn);
    const listBox = H("div"); listBox.style.cssText = "max-height:240px;overflow:auto;display:flex;flex-direction:column;gap:6px;margin-top:6px";
    filesBox.append(searchRow, listBox);
    body.append(filesBox);

    async function refreshList() {
      listBox.innerHTML = "<div class='muted'>Caricamento file da Google Drive…</div>";
      try {
        const files = await MS.gd.listProjectFiles(qInp.value);
        listBox.textContent = "";
        if (!files.length) {
          listBox.append(H("div", "muted", "Nessun file .json trovato su Drive. Usa «Carica progetto attuale su Drive» per crearne uno."));
          return;
        }
        files.forEach((f) => {
          const row = H("div"); row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border:1px solid var(--line);border-radius:8px";
          const info = H("div"); info.style.minWidth = "0";
          const dt = f.modifiedTime ? new Date(f.modifiedTime).toLocaleString("it-IT") : "";
          const kind = f.name.endsWith(".mapstudio.json") ? "Progetto completo" : "Mappa singola";
          info.innerHTML = "<div style='font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'>" + esc(f.name) + "</div><div class='muted' style='font-size:11.5px'>" + kind + (dt ? " · " + esc(dt) : "") + "</div>";
          const openBtn = H("button", "btn primary", MS.gd.fileId === f.id ? "Aperto" : "Apri");
          openBtn.onclick = async () => {
            if (S.dirty && !confirm("Ci sono modifiche locali non salvate. Vuoi aprire «" + f.name + "» da Drive?")) return;
            openBtn.disabled = true;
            try {
              const ok = await MS.gd.openFileById(f.id);
              if (ok) closeDlg();
            } catch (e) {
              if (e && e.code === "AUTH_REQUIRED") { filesBox.hidden = true; tokState.textContent = "Sessione scaduta: riaccedi"; }
              else toast("Errore apertura Drive: " + (e && e.message ? e.message : e));
            } finally { openBtn.disabled = false; }
          };
          row.append(info, openBtn);
          listBox.append(row);
        });
      } catch (e) {
        if (e && e.code === "AUTH_REQUIRED") {
          filesBox.hidden = true;
          tokState.textContent = "Sessione scaduta: accedi di nuovo";
        } else {
          listBox.innerHTML = "<div class='muted'>Errore: " + esc(e && e.message ? e.message : String(e)) + "</div>";
        }
      }
    }

    searchBtn.onclick = refreshList;
    qInp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); refreshList(); } };
    uploadBtn.onclick = async () => {
      const defName = slug(S.p.title) + ".mapstudio.json";
      const name = prompt("Nome del file su Google Drive:", defName);
      if (!name) return;
      uploadBtn.disabled = true;
      try {
        const meta = await MS.gd.uploadNew(name.trim(), MS.serialize(S.p, true));
        MS.gd.attach(meta);
        setDirty(false); autosave();
        closeDlg();
        toast("Creato e collegato su Google Drive: «" + meta.name + "»");
      } catch (e) {
        if (e && e.code === "AUTH_REQUIRED") { filesBox.hidden = true; tokState.textContent = "Sessione scaduta: accedi di nuovo"; }
        else toast("Errore caricamento Drive: " + (e && e.message ? e.message : e));
      } finally { uploadBtn.disabled = false; }
    };

    if (hasTok) refreshList();
    card.append(head, body);
    dlg.append(card);
    dlg.onmousedown = (e) => { if (e.target === dlg) closeDlg(); };
  }

  /* ── Generatore mappe e riassunti da PDF con AI (iPad / telefono / desktop) ── */
  function maxMapNumber(project) {
    let maxN = 0;
    ((project && project.maps) || []).forEach((m) => {
      const hit = String(m.title || "").match(/^\s*(\d+)\s*\./);
      if (hit) maxN = Math.max(maxN, Number(hit[1]) || 0);
    });
    return maxN;
  }

  function projectFolderStyle(project) {
    const folders = [];
    let maxFolderNum = 0, pad = 2;
    ((project && project.maps) || []).forEach((m) => {
      const f = String(m.folder || "").trim();
      if (!f) return;
      if (!folders.includes(f)) folders.push(f);
      const hit = f.match(/^\s*(\d+)\s*[\.\-–:]/);
      if (hit) {
        const n = Number(hit[1]) || 0;
        if (n > maxFolderNum) maxFolderNum = n;
        if (hit[1].length > pad) pad = hit[1].length;
      }
    });
    return { folders, maxFolderNum, nextNum: maxFolderNum + 1, pad };
  }

  function applyGeneratedMaps(newMaps, targetMode, folderHint, firstFocus) {
    if (!newMaps.length) return null;
    if (targetMode === "new") {
      const p = MS.newProject(folderHint || newMaps[0].folder || MS.niceTitle(newMaps[0].title) || "Lezioni AI");
      newMaps.forEach((m) => p.maps.push(m));
      MS.autoLink(p);
      loadProject(p);
      setDirty(true);
      autosave();
      return p.maps[0] ? p.maps[0].id : null;
    }
    const used = new Set(S.p.maps.map((m) => m.id));
    let firstId = null;
    newMaps.forEach((m) => {
      if (used.has(m.id)) m.id = MS.uid("m");
      used.add(m.id);
      if (!firstId) firstId = m.id;
      S.p.maps.push(m);
    });
    MS.autoLink(S.p);
    commit();
    renderAll();
    if (firstFocus && firstId) setMap(firstId);
    return firstId;
  }

  async function afterAiMapsCreated(totalMaps) {
    const noun = totalMaps === 1 ? "mappa" : "mappe";
    if (MS.gd && MS.gd.active) {
      if (MS.gd.getToken()) {
        try {
          await MS.gd.saveProject(S.p);
          toast(`Create e salvate su Google Drive ${totalMaps} ${noun} con riassunto!`, null, null, 7000);
          return;
        } catch (e) {
          if (!e || e.code !== "AUTH_REQUIRED") {
            toast(`Create ${totalMaps} ${noun}, ma errore Drive: ` + (e && e.message ? e.message : e), "Riprova", () => save(), 9000);
            return;
          }
        }
      }
      toast(`Create ${totalMaps} ${noun}! Ricollega Google per sincronizzarle sugli altri dispositivi`, "Salva su Drive", () => save(), 9000);
    } else {
      toast(`Create ${totalMaps} ${noun} in locale. Per vederle sugli altri dispositivi:`, "Collega Drive", () => openDriveDialog(), 9000);
    }
  }

  function openPdfAiDialog(preItems, preFolder, preAppend) {
    if (!MS.ai) return;
    const dlg = $("#dlg"); dlg.textContent = ""; dlg.hidden = false;
    const card = H("div", "dlg-card ai-card");
    let running = false;
    let aborter = null;
    const closeDlg = () => {
      if (aborter) { try { aborter.abort(); } catch (e) { } aborter = null; }
      dlg.hidden = true; dlg.textContent = "";
    };

    const head = H("div", "dlg-head");
    head.innerHTML = MS.icon("agent", 18) + "<b>Genera mappe e riassunti con AI</b>";
    const closeBtn = H("button", "ib", MS.icon("close", 16));
    closeBtn.setAttribute("aria-label", "Chiudi");
    closeBtn.onclick = closeDlg;
    head.append(closeBtn);

    const body = H("div", "detail");
    const tabs = H("div", "seg ai-tabs");
    const tabPdfBtn = H("button", "active", "Da PDF con AI");
    const tabPasteBtn = H("button", "", "Incolla JSON (da chat AI)");
    tabs.append(tabPdfBtn, tabPasteBtn);
    body.append(tabs);

    /* ── Tab 1: Da PDF tramite API AI ── */
    const pdfPane = H("div");
    const pastePane = H("div");
    pastePane.hidden = true;

    tabPdfBtn.onclick = () => {
      if (running) return;
      tabPdfBtn.classList.add("active"); tabPasteBtn.classList.remove("active");
      pdfPane.hidden = false; pastePane.hidden = true;
    };
    tabPasteBtn.onclick = () => {
      if (running) return;
      tabPasteBtn.classList.add("active"); tabPdfBtn.classList.remove("active");
      pastePane.hidden = false; pdfPane.hidden = true;
    };

    pdfPane.append(H("p", "muted", "Seleziona uno o più PDF delle lezioni (anche da iPad o telefono): l'AI crea le mappe concettuali e il riassunto completo per studiare."));

    const selectedFiles = (preItems || []).map((it) => it.file).filter(Boolean);
    const fileInput = H("input");
    fileInput.type = "file";
    fileInput.accept = ".pdf,application/pdf,.txt,.md,text/plain,text/markdown";
    fileInput.multiple = true;
    fileInput.hidden = true;

    const pickRow = H("div"); pickRow.style.cssText = "display:flex;gap:8px;align-items:center;flex-wrap:wrap";
    const pickBtn = H("button", "btn primary", MS.icon("folder", 15) + " Scegli PDF delle lezioni…");
    pickBtn.onclick = () => fileInput.click();
    const clearFilesBtn = H("button", "btn", "Svuota elenco");
    clearFilesBtn.hidden = !selectedFiles.length;
    pickRow.append(pickBtn, clearFilesBtn, fileInput);

    const filesBox = H("div", "ai-files");
    function renderSelectedFiles() {
      filesBox.textContent = "";
      clearFilesBtn.hidden = !selectedFiles.length;
      if (!selectedFiles.length) {
        filesBox.append(H("div", "muted", "Nessun PDF selezionato."));
        return;
      }
      selectedFiles.forEach((f, idx) => {
        const pill = H("div", "ai-file-pill");
        const sizeTxt = f.size >= 1048576 ? (f.size / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(f.size / 1024)) + " KB";
        const info = H("span");
        info.innerHTML = "<b>" + esc(f.name) + "</b> <span class='muted'>(" + sizeTxt + ")</span>";
        const rm = H("button", "ib", MS.icon("close", 14));
        rm.title = "Rimuovi";
        rm.onclick = () => { if (running) return; selectedFiles.splice(idx, 1); renderSelectedFiles(); };
        pill.append(info, rm);
        filesBox.append(pill);
      });
    }
    clearFilesBtn.onclick = () => { if (running) return; selectedFiles.length = 0; renderSelectedFiles(); };
    fileInput.onchange = () => {
      [...(fileInput.files || [])].forEach((f) => {
        if (!selectedFiles.some((x) => x.name === f.name && x.size === f.size)) selectedFiles.push(f);
      });
      fileInput.value = "";
      renderSelectedFiles();
    };
    renderSelectedFiles();
    pdfPane.append(pickRow, filesBox);

    const optRow = H("div", "ai-row");
    const targetWrap = H("div", "ai-field");
    targetWrap.innerHTML = "<label for='aiTargetSel'>Dove inserire le mappe</label>";
    const targetSel = H("select"); targetSel.id = "aiTargetSel";
    const canDefaultAppend = !!preAppend || (S.p.maps && S.p.maps.length > 2) || S.dirty || (MS.gd && MS.gd.active);
    targetSel.innerHTML = `<option value="add">Aggiungi al progetto aperto (${esc(S.p.title)})</option>` +
      `<option value="new">Crea un nuovo progetto</option>`;
    targetSel.value = canDefaultAppend ? "add" : "new";
    targetWrap.append(targetSel);

    const fStyle = projectFolderStyle(S.p);
    const folderWrap = H("div", "ai-field");
    folderWrap.innerHTML = "<label for='aiFolderInp'>Cartella / modulo (opzionale)</label>";
    const folderInp = H("input"); folderInp.id = "aiFolderInp"; folderInp.type = "text";
    folderInp.placeholder = `Es. ${String(fStyle.nextNum).padStart(fStyle.pad, "0")}. Titolo lezione (vuoto = auto)`;
    folderInp.value = preFolder && (!S.p || preFolder !== S.p.title) ? preFolder : "";
    folderWrap.append(folderInp);

    const densityWrap = H("div", "ai-field");
    densityWrap.innerHTML = "<label for='aiDensitySel'>Mappe per PDF</label>";
    const densitySel = H("select"); densitySel.id = "aiDensitySel";
    densitySel.innerHTML = `<option value="normal">Auto (2–3 mappe per PDF · consigliato)</option>` +
      `<option value="single">Compatto (1 mappa per PDF)</option>` +
      `<option value="dense">Approfondito (3–4 mappe per PDF)</option>`;
    densityWrap.append(densitySel);

    optRow.append(targetWrap, folderWrap, densityWrap);
    pdfPane.append(optRow);

    /* ── Configurazione AI (chiave locale) ── */
    let cfg = MS.ai.getConfig();
    const cfgDetails = H("details", "ai-box");
    cfgDetails.open = !MS.ai.hasKey(cfg);
    const cfgSummary = H("summary");
    function updateCfgSummary() {
      const c = MS.ai.getConfig();
      const mod = c.provider === "openai" ? c.openaiModel : c.geminiModel;
      const pname = c.provider === "openai" ? "OpenAI" : "Google Gemini";
      cfgSummary.textContent = MS.ai.hasKey(c)
        ? `Impostazioni AI: ${pname} (${mod}) · chiave salvata in locale`
        : "Impostazioni AI: inserisci la tua chiave API (salvata solo qui)";
    }
    updateCfgSummary();
    cfgDetails.append(cfgSummary);

    const cfgRow = H("div", "ai-row");
    const provWrap = H("div", "ai-field");
    provWrap.innerHTML = "<label for='aiProvSel'>Servizio AI</label>";
    const provSel = H("select"); provSel.id = "aiProvSel";
    Object.entries(MS.ai.PROVIDERS).forEach(([k, info]) => {
      const op = H("option", "", info.label); op.value = k; provSel.append(op);
    });
    provSel.value = cfg.provider;
    provWrap.append(provSel);

    const modWrap = H("div", "ai-field");
    modWrap.innerHTML = "<label for='aiModelInp'>Modello</label>";
    const modInp = H("input"); modInp.id = "aiModelInp"; modInp.type = "text";
    modInp.setAttribute("list", "aiModelList");
    const modList = H("datalist"); modList.id = "aiModelList";
    modWrap.append(modInp, modList);

    const keyWrap = H("div", "ai-field");
    const keyHead = H("label"); keyHead.setAttribute("for", "aiKeyInp");
    const keyLink = H("a"); keyLink.target = "_blank"; keyLink.rel = "noopener";
    keyLink.style.cssText = "float:right;font-weight:500";
    keyHead.textContent = "API Key "; keyHead.append(keyLink);
    const keyGroup = H("div", "ai-key-wrap");
    const keyInp = H("input"); keyInp.id = "aiKeyInp"; keyInp.type = "password"; keyInp.autocomplete = "off";
    const keyEye = H("button", "ib", MS.icon("eye", 16)); keyEye.type = "button"; keyEye.title = "Mostra/nascondi chiave";
    keyEye.onclick = () => { keyInp.type = keyInp.type === "password" ? "text" : "password"; };
    keyGroup.append(keyInp, keyEye);
    keyWrap.append(keyHead, keyGroup);

    function syncCfgFieldsFromState(provider) {
      const c = MS.ai.getConfig();
      const meta = MS.ai.PROVIDERS[provider] || MS.ai.PROVIDERS.gemini;
      modList.textContent = "";
      meta.models.forEach((m) => { const o = H("option"); o.value = m; modList.append(o); });
      modInp.value = provider === "openai" ? c.openaiModel : c.geminiModel;
      keyInp.value = provider === "openai" ? c.openaiKey : c.geminiKey;
      keyInp.placeholder = meta.keyHint;
      keyLink.href = meta.keyUrl;
      keyLink.textContent = "Ottieni chiave";
    }
    syncCfgFieldsFromState(cfg.provider);

    function persistCfgInputs() {
      const p = provSel.value === "openai" ? "openai" : "gemini";
      const patch = { provider: p };
      if (p === "openai") { patch.openaiKey = keyInp.value; patch.openaiModel = modInp.value; }
      else { patch.geminiKey = keyInp.value; patch.geminiModel = modInp.value; }
      cfg = MS.ai.saveConfig(patch);
      updateCfgSummary();
      return cfg;
    }

    provSel.onchange = () => {
      syncCfgFieldsFromState(provSel.value);
      persistCfgInputs();
    };
    keyInp.onchange = persistCfgInputs;
    modInp.onchange = persistCfgInputs;

    cfgRow.append(provWrap, modWrap);
    cfgDetails.append(cfgRow, keyWrap);

    const cfgBtnRow = H("div"); cfgBtnRow.style.cssText = "display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px";
    const testBtn = H("button", "btn", "Salva e verifica chiave");
    const cfgMsg = H("span", "muted");
    testBtn.onclick = async () => {
      const patch = persistCfgInputs();
      testBtn.disabled = true;
      cfgMsg.textContent = "Verifica in corso…";
      try {
        const okMsg = await MS.ai.testConnection(patch);
        syncCfgFieldsFromState(provSel.value);
        updateCfgSummary();
        cfgMsg.textContent = okMsg;
        statusBox.hidden = false;
        statusBox.className = "ai-status ok";
        statusBox.textContent = okMsg;
        cfgDetails.open = false;
      } catch (e) {
        const errTxt = e && e.message ? e.message : String(e);
        cfgMsg.textContent = errTxt;
        statusBox.hidden = false;
        statusBox.className = "ai-status err";
        statusBox.textContent = errTxt;
      } finally { testBtn.disabled = false; }
    };
    cfgBtnRow.append(testBtn, cfgMsg);
    cfgDetails.append(cfgBtnRow);
    pdfPane.append(cfgDetails);

    const statusBox = H("div", "ai-status");
    statusBox.hidden = true;
    pdfPane.append(statusBox);

    const actRow = H("div", "ai-actions");
    const genBtn = H("button", "btn primary", MS.icon("agent", 16) + " Genera mappe e riassunti");
    const cancelBtn = H("button", "btn", "Chiudi");
    cancelBtn.onclick = closeDlg;
    actRow.append(genBtn, cancelBtn);
    pdfPane.append(actRow);

    genBtn.onclick = async () => {
      if (running) return;
      persistCfgInputs();
      if (!selectedFiles.length) { toast("Seleziona almeno un PDF."); return; }
      if (!MS.ai.hasKey()) {
        cfgDetails.open = true;
        statusBox.hidden = false; statusBox.className = "ai-status err";
        statusBox.textContent = "Inserisci prima la tua API Key AI qui sopra (puoi creare una chiave gratuita Google Gemini dal link «Ottieni chiave»).";
        keyInp.focus();
        return;
      }
      running = true;
      aborter = new AbortController();
      genBtn.disabled = true; pickBtn.disabled = true; clearFilesBtn.disabled = true; testBtn.disabled = true;
      cancelBtn.textContent = "Interrompi";
      statusBox.hidden = false; statusBox.className = "ai-status";

      let mode = targetSel.value;
      const curStyle = projectFolderStyle(S.p);
      let nextNum = mode === "add" ? maxMapNumber(S.p) + 1 : 1;
      let nextFolderNum = mode === "add" ? curStyle.nextNum : 1;
      let totalMaps = 0;
      let firstCreatedId = null;

      try {
        for (let i = 0; i < selectedFiles.length; i++) {
          const f = selectedFiles[i];
          const prefix = `[${i + 1}/${selectedFiles.length}] ${f.name}: `;
          statusBox.textContent = prefix + "invio all'AI…";
          const res = await MS.ai.generateFromFile(f, {
            folder: folderInp.value.trim(),
            startNum: nextNum,
            folderNum: nextFolderNum,
            folderPad: curStyle.pad,
            existingFolders: mode === "add" ? curStyle.folders : [],
            density: densitySel.value,
          }, {
            signal: aborter.signal,
            onProgress: (msg) => { statusBox.textContent = prefix + msg; },
          });
          const firstId = applyGeneratedMaps(res.maps, mode, folderInp.value.trim(), i === 0);
          if (!firstCreatedId && firstId) firstCreatedId = firstId;
          mode = "add";
          nextNum = maxMapNumber(S.p) + 1;
          nextFolderNum = projectFolderStyle(S.p).nextNum;
          totalMaps += res.maps.length;
        }
        statusBox.className = "ai-status ok";
        statusBox.textContent = `Completato: create ${totalMaps} ${totalMaps === 1 ? "mappa" : "mappe"} con riassunto pronto!`;
        if (firstCreatedId) setMap(firstCreatedId);
        closeDlg();
        await afterAiMapsCreated(totalMaps);
      } catch (e) {
        if (e && e.name === "AbortError") {
          statusBox.className = "ai-status";
          statusBox.textContent = totalMaps
            ? `Operazione interrotta. Salvate comunque ${totalMaps} mappe già generate.`
            : "Operazione annullata.";
        } else {
          statusBox.className = "ai-status err";
          statusBox.textContent = (e && e.message) ? e.message : String(e);
        }
      } finally {
        running = false;
        aborter = null;
        syncCfgFieldsFromState(provSel.value);
        updateCfgSummary();
        genBtn.disabled = false; pickBtn.disabled = false; clearFilesBtn.disabled = false; testBtn.disabled = false;
        cancelBtn.textContent = "Chiudi";
      }
    };

    /* ── Tab 2: Incolla JSON da Chat AI (senza API Key) ── */
    pastePane.append(H("p", "muted", "Se usi già l'app di Gemini, ChatGPT o Claude senza API key: copia questo prompt, allega il PDF nella chat e incolla qui il JSON ottenuto."));
    const promptRow = H("div"); promptRow.style.cssText = "display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px";
    const copyPromptBtn = H("button", "btn", MS.icon("copy", 15) + " 1. Copia prompt per Chat AI");
    copyPromptBtn.onclick = async () => {
      const pStyle = projectFolderStyle(S.p);
      const isAdd = targetSel.value === "add";
      const pTxt = MS.ai.buildPrompt({
        fileName: "Lezione.pdf",
        folder: folderInp.value.trim(),
        startNum: isAdd ? maxMapNumber(S.p) + 1 : 1,
        folderNum: isAdd ? pStyle.nextNum : 1,
        folderPad: pStyle.pad,
        existingFolders: isAdd ? pStyle.folders : [],
        density: densitySel.value,
      });
      try { await navigator.clipboard.writeText(pTxt); toast("Prompt copiato! Incollalo in Gemini/ChatGPT insieme al PDF."); }
      catch (e) { prompt("Copia il prompt:", pTxt); }
    };
    promptRow.append(copyPromptBtn);
    pastePane.append(promptRow);

    const jsonField = H("div", "ai-field");
    jsonField.innerHTML = "<label for='aiPasteArea'>2. Incolla qui la risposta JSON</label>";
    const pasteArea = H("textarea", "ai-textarea"); pasteArea.id = "aiPasteArea";
    pasteArea.placeholder = '{ "folder": "Nome lezione", "maps": [ ... ] }';
    jsonField.append(pasteArea);
    pastePane.append(jsonField);

    const pasteOpt = H("div", "ai-row");
    const pasteFolderWrap = H("div", "ai-field");
    pasteFolderWrap.innerHTML = "<label for='aiPasteFolder'>Cartella / modulo (opzionale)</label>";
    const pasteFolderInp = H("input"); pasteFolderInp.id = "aiPasteFolder"; pasteFolderInp.type = "text";
    pasteFolderInp.placeholder = "Es. 19. Nome lezione";
    pasteFolderWrap.append(pasteFolderInp);

    const pasteModeWrap = H("div", "ai-field");
    pasteModeWrap.innerHTML = "<label for='aiPasteMode'>Dove inserire le mappe</label>";
    const pasteModeSel = H("select"); pasteModeSel.id = "aiPasteMode";
    pasteModeSel.innerHTML = `<option value="add">Aggiungi al progetto aperto</option><option value="new">Crea nuovo progetto</option>`;
    pasteModeSel.value = canDefaultAppend ? "add" : "new";
    pasteModeWrap.append(pasteModeSel);
    pasteOpt.append(pasteFolderWrap, pasteModeWrap);
    pastePane.append(pasteOpt);

    const pasteStatus = H("div", "ai-status err"); pasteStatus.hidden = true;
    pastePane.append(pasteStatus);

    const pasteAct = H("div", "ai-actions");
    const impBtn = H("button", "btn primary", "Importa mappe e riassunti");
    const closeBtn2 = H("button", "btn", "Chiudi"); closeBtn2.onclick = closeDlg;
    impBtn.onclick = async () => {
      try {
        const pStyle = projectFolderStyle(S.p);
        const isAdd = pasteModeSel.value === "add";
        const res = MS.ai.parseGeneratedJson(pasteArea.value, {
          folder: pasteFolderInp.value.trim(),
          startNum: isAdd ? maxMapNumber(S.p) + 1 : 1,
          folderNum: isAdd ? pStyle.nextNum : 1,
          folderPad: pStyle.pad,
        });
        applyGeneratedMaps(res.maps, pasteModeSel.value, pasteFolderInp.value.trim(), true);
        closeDlg();
        await afterAiMapsCreated(res.maps.length);
      } catch (e) {
        pasteStatus.hidden = false;
        pasteStatus.textContent = e && e.message ? e.message : String(e);
      }
    };
    pasteAct.append(impBtn, closeBtn2);
    pastePane.append(pasteAct);

    body.append(pdfPane, pastePane);
    card.append(head, body);
    dlg.append(card);
    dlg.onmousedown = (e) => { if (e.target === dlg && !running) closeDlg(); };
  }

  /* ── guida rapida ── */
  function openHelp() {
    const dlg = $("#dlg"); dlg.textContent = ""; dlg.hidden = false;
    const card = H("div", "dlg-card");
    card.innerHTML = "<div class='dlg-head'><b>Guida rapida</b></div><div class='detail help'>" +
      "<h3>Prime mosse</h3><ul><li><b>Clic</b> su un concetto: dettagli a destra. <b>Doppio clic</b> su un concetto: lo rinomini; sullo sfondo: ne crei uno.</li>" +
      "<li><b>Trascina</b> concetti e frasi (la pillola sull'arco piega l'arco). <b>Tab</b> aggiunge un figlio, <b>Invio</b> un fratello, <b>Canc</b> elimina (Maiusc+Canc: tutto il ramo).</li>" +
      "<li>La <b>frase</b> sull'arco è facoltativa: scrivila quando serve a leggere la mappa come un testo.</li></ul>" +
      "<h3>Lavorare con un agente (Claude, Antigravity…)</h3><ol><li><b>Apri → Apri una cartella di lavoro</b> e scegli una cartella (Chrome o Edge).</li>" +
      "<li>Apri l'agente <i>in quella cartella</i> e chiedigli di creare le mappe: scrive i file in <code>maps/</code>.</li>" +
      "<li>Le mappe compaiono qui <b>in tempo reale</b>; le tue modifiche tornano nei file. Se cambiate lo stesso concetto in entrambi i posti, vince il file su disco.</li></ol>" +
      "<h3>Scorciatoie</h3><p><code>V</code> seleziona · <code>N</code> nuovo · <code>C</code> collega · <code>H</code>/Spazio sposta la vista · <code>R</code> riordina · <code>O</code> orientamento · <code>L</code> frasi · <code>F</code> focus · <code>0</code> adatta · <code>Ctrl+Z/Y</code> annulla/ripeti · <code>Ctrl+S</code> salva · <code>Ctrl+F</code> cerca</p>" +
      "<p class='muted'>Niente lascia il tuo computer: l'app non ha server né account. I progetti restano nei file che scegli tu.</p></div>";
    const x = H("button", "btn primary", "Ho capito"); x.style.marginTop = "10px"; x.onclick = () => { dlg.hidden = true; dlg.textContent = ""; };
    card.append(x); dlg.append(card); dlg.onmousedown = (e) => { if (e.target === dlg) x.onclick(); };
  }
  $("#btnHelp").onclick = openHelp;

  const savedTheme = store.get("ms.theme"); if (savedTheme) document.documentElement.dataset.theme = savedTheme;
  function handleDriveAuthResult(gdAuth) {
    if (!gdAuth) return;
    if (gdAuth.fromApk && !window.MapStudioAndroid && /Android/i.test(navigator.userAgent || "") && gdAuth.rawHash) {
      const intentUri = "intent://robbix3.github.io/mapstudio-app/" + gdAuth.rawHash + "#Intent;scheme=https;package=io.github.robbix3.mapstudio;end";
      const dlg = $("#dlg"); dlg.textContent = ""; dlg.hidden = false;
      const card = H("div", "dlg-card");
      card.innerHTML = "<div class='dlg-head'><b>Accesso Google completato</b></div>" +
        "<div class='detail'><p>Torna subito nell'app Android <b>Map Studio</b> per completare il collegamento a Google Drive.</p></div>";
      const row = H("div", "ai-actions");
      const openApk = H("a", "btn primary", "Apri app Map Studio");
      openApk.href = intentUri;
      const stayBtn = H("button", "btn", "Resta qui");
      stayBtn.onclick = () => { dlg.hidden = true; dlg.textContent = ""; };
      row.append(openApk, stayBtn); card.append(row); dlg.append(card);
      try { location.replace(intentUri); } catch (e) { }
      return;
    }
    if (gdAuth.error) { toast("Accesso Google Drive annullato: " + gdAuth.error); return; }
    if (gdAuth.ok) {
      if (gdAuth.pending === "picker") openDriveDialog();
      else if (gdAuth.pending && gdAuth.pending.startsWith("open:")) MS.gd.openFileById(gdAuth.pending.slice(5)).catch(() => { });
      else if (gdAuth.pending === "save") {
        const rec = MS.gd.recall();
        if (rec) {
          MS.gd.attach(rec);
          setDirty(true);
          MS.gd.saveProject(S.p).catch((e) => toast("Errore salvataggio Drive: " + (e && e.message ? e.message : e)));
        }
      } else {
        const rec = MS.gd.recall();
        if (rec) { MS.gd.attach(rec); MS.gd.openFileById(rec.id).catch(() => { }); }
        else toast("Google Drive collegato.");
      }
    }
  }

  let lastDriveCheckAt = 0;
  async function checkDriveRemoteUpdate(force) {
    if (!MS.gd || !MS.gd.active || !MS.gd.fileId || !MS.gd.getToken() || MS.gd.status === "busy") return false;
    const now = Date.now();
    if (!force && now - lastDriveCheckAt < 5000) return false;
    lastDriveCheckAt = now;
    try {
      const remote = await MS.gd.getMeta(MS.gd.fileId);
      if (remote && remote.modifiedTime && MS.gd.modifiedTime && remote.modifiedTime !== MS.gd.modifiedTime) {
        if (!S.dirty) {
          await MS.gd.openFileById(MS.gd.fileId, { preserveView: true });
          return true;
        }
        toast("Su Google Drive c'è una versione più recente («" + MS.gd.fileName + "»)", "Aggiorna", () => MS.gd.pullLatest(), 9000);
      }
    } catch (e) { /* offline o sessione scaduta */ }
    return false;
  }

  function start() {
    if (MS.gd) MS.gd.init({ loadProject, isDirty: () => S.dirty, markSaved: () => { setDirty(false); autosave(); }, toast });
    const wasDirty = store.get("ms.auto.dirty") === "1";
    const gdAuth = MS.gd ? MS.gd.consumeRedirect() : null;
    let p = null;
    if (window.MS_PRELOAD) { try { const pre = window.MS_PRELOAD; p = MS.importAny(pre.specs || pre, pre.__title || "Progetto"); if (pre.__title) p.title = pre.__title; } catch (e) { console.warn(e); } }
    if (!p) { const a = store.get("ms.auto.v1"); if (a) { try { p = MS.importAny(JSON.parse(a)); toast("Ho ripristinato l'ultima sessione.", "Esempio", () => loadProject(MS.demo()), 6000); } catch (e) { p = null; } } }
    if (!p) p = MS.demo();
    if (innerWidth < 900) { app.dataset.left = "closed"; app.dataset.right = "closed"; }          // su schermi stretti si parte con la mappa sola
    S.p = p; S.mapId = p.maps[0].id; S.last = snap(); setView("map", true); renderAll(); fit(false, null, true); setDirty(wasDirty);
    if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
      const sw = navigator.serviceWorker;
      let hadCtrl = !!sw.controller;
      sw.addEventListener("controllerchange", () => { if (hadCtrl && !S.dirty) { hadCtrl = false; location.reload(); } });
      sw.register("sw.js").then((reg) => reg.update().catch(() => { })).catch(() => { });
    }
    if (!store.get("ms.seenHelp") && !window.MS_PRELOAD && !gdAuth) { store.set("ms.seenHelp", "1"); setTimeout(() => toast("Prima volta qui? La guida rapida è nel pulsante ?", "Aprila", openHelp, 9000), 800); }
    window.MSApp = { ws: MS.ws, gd: MS.gd, ai: MS.ai, openDriveDialog, openPdfAiDialog, checkDriveRemoteUpdate, S, goto, select, build, fit, commit, curMap, save, setView, relayout, openFiles, importFolderItems, loadProject, svgString };     // per i test e per chi vuole estenderla
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) flushReadStatusDriveSync();
      else checkDriveRemoteUpdate(false);
    });
    window.addEventListener("focus", () => checkDriveRemoteUpdate(false));
    window.addEventListener("hashchange", () => {
      const nextAuth = MS.gd ? MS.gd.consumeRedirect() : null;
      if (nextAuth) handleDriveAuthResult(nextAuth);
    });
    if (gdAuth) handleDriveAuthResult(gdAuth);
    else if (!window.MS_PRELOAD && MS.gd && MS.gd.isLinked()) {
      const rec = MS.gd.recall();
      if (rec) {
        if (wasDirty) {
          MS.gd.attach(rec);
          setDirty(true);
          toast("Modifiche locali non salvate su Drive", "Salva ora", () => save(), 9000);
        } else if (MS.gd.getToken()) MS.gd.openFileById(rec.id).catch(() => { });
        else {
          MS.gd.attach(rec);
          toast("Sessione Drive scaduta (1h): stai lavorando sulla copia locale", "Ricollega", () => { flushPendingEdits(); autosave(); MS.gd.startAuth("open:" + rec.id); }, 7000);
        }
      }
    }
  }
  start();
})();
