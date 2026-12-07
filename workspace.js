/* Map Studio — cartella di lavoro condivisa con l'agente (Claude, Antigravity, qualunque strumento che modifica file).

   La cartella è la fonte di verità:
     mapstudio.json        titolo, ordine delle mappe, collegamenti tra mappe
     maps/NN_nome.json     UNA mappa per file: {title, focus_question, root, orient, nodes:[{id,label,group,detail}], links:[{from,to,label}]}
     .studio/layout.json   posizioni dei concetti e curvature degli archi (le scrive solo l'app)
   L'app salva ogni modifica nei file (dopo mezzo secondo) e controlla ogni ~1,2 s se l'agente li ha cambiati:
   le modifiche arrivano in tempo reale; se cambiate in entrambi i posti si fa una fusione per concetto (vince il file su disco).
   Serve un browser con la File System Access API (Chrome, Edge). Altrove si lavora con Apri/Salva su file. */
(function () {
  "use strict";
  const MS = (window.MS = window.MS || {});
  const ws = (MS.ws = { active: false, name: "", status: "idle", detail: "", files: {}, manifestText: "", layoutText: "", api: null, dir: null, mapsDir: null, studioDir: null });
  const POLL_MS = 1200, WRITE_MS = 500;
  const enc = (o) => JSON.stringify(o, null, 2) + "\n";
  const pad = (n) => String(n).padStart(2, "0");
  const slug = (s) => String(s || "mappa").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "mappa";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  ws.supported = () => typeof window.showDirectoryPicker === "function";

  /* ── conversione mappa ⇄ file ── */
  ws.mapToSpec = (m) => {
    const o = {
      title: m.title, focus_question: m.question || "", root: m.root, orient: m.orient || "v",
      nodes: m.nodes.map((n) => { const x = { id: n.id, label: n.label }; if (n.group) x.group = n.group; if (String(n.detail || "").trim()) x.detail = n.detail; return x; }),
      links: m.links.map((l) => ({ from: l.from, to: l.to, label: l.label || "" })),
    };
    if (String(m.folder || "").trim()) o.folder = String(m.folder).trim();
    if (String(m.summary || "").trim()) o.summary = String(m.summary).trim();
    const rs = MS.readStatus(m);
    if (rs !== "unread") o.read_status = rs;
    return o;
  };
  /** Legge e ripulisce un file di mappa; restituisce null se non è (ancora) valido. */
  ws.normSpec = (raw) => {
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.nodes) || !Array.isArray(raw.links)) return null;
    const ids = new Set(), nodes = [];
    for (const n of raw.nodes) { if (!n || n.id == null || ids.has(String(n.id))) continue; ids.add(String(n.id)); const o = { id: String(n.id), label: String(n.label == null ? "" : n.label) }; if (n.group) o.group = String(n.group); if (n.detail || n.note) o.detail = String(n.detail || n.note); nodes.push(o); }
    if (!nodes.length) return null;
    const seen = new Set(), links = [];
    for (const l of raw.links) { if (!l || !ids.has(String(l.from)) || !ids.has(String(l.to)) || String(l.from) === String(l.to)) continue; const k = l.from + ">" + l.to; if (seen.has(k)) continue; seen.add(k); links.push({ from: String(l.from), to: String(l.to), label: String(l.label || "") }); }
    const root = raw.root != null && ids.has(String(raw.root)) ? String(raw.root) : nodes[0].id;
    const spec = { title: String(raw.title || "Mappa"), focus_question: String(raw.focus_question || raw.question || ""), root, orient: raw.orient === "h" ? "h" : "v", nodes, links };
    if (raw.folder && String(raw.folder).trim()) spec.folder = String(raw.folder).trim();
    if (raw.summary && String(raw.summary).trim()) spec.summary = String(raw.summary);
    const rs = raw.read_status || raw.readStatus;
    if (rs === "reread" || rs === "read") spec.read_status = rs;
    return spec;
  };
  const linkId = (l) => l.from + ">" + l.to;
  ws.specToMap = (spec, stem, layout) => {
    const lay = (layout && layout[stem]) || {};
    const nodes = spec.nodes.map((n) => { const p = lay.nodes && lay.nodes[n.id]; const o = { id: n.id, label: n.label, group: n.group || "", detail: n.detail || "" }; if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) { o.x = p.x; o.y = p.y; if (p.collapsed) o.collapsed = true; } return o; });
    const links = spec.links.map((l) => { const o = { id: linkId(l), from: l.from, to: l.to, label: l.label || "" }; const off = lay.links && lay.links[linkId(l)]; if (off && Number.isFinite(off.dx) && Number.isFinite(off.dy)) o.off = { dx: off.dx, dy: off.dy }; return o; });
    const m = { id: stem, title: spec.title, folder: spec.folder || "", question: spec.focus_question, summary: spec.summary || "", root: spec.root, orient: spec.orient, nodes, links };
    if (spec.read_status === "reread" || spec.read_status === "read") m.readStatus = spec.read_status;
    return m;
  };
  const layoutOf = (p) => { const out = {}; p.maps.forEach((m) => { const nodes = {}, links = {}; m.nodes.forEach((n) => { if (Number.isFinite(n.x)) { nodes[n.id] = { x: Math.round(n.x * 10) / 10, y: Math.round(n.y * 10) / 10 }; if (n.collapsed) nodes[n.id].collapsed = true; } }); m.links.forEach((l) => { if (l.off && (l.off.dx || l.off.dy)) links[linkId(l)] = { dx: Math.round(l.off.dx * 10) / 10, dy: Math.round(l.off.dy * 10) / 10 }; }); out[m.id] = { nodes, links }; });
    return out;
  };
  const manifestOf = (p) => ({ format: "atlas-mapstudio-workspace", version: 1, title: p.title, order: p.maps.map((m) => m.id), crossLinks: p.crossLinks, dismissed: p.dismissed || [] });

  /* ── fusione a tre vie (base = ultimo testo letto dal disco, local = app, disk = file nuovo) ── */
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  ws.merge3 = (base, local, disk) => {
    const out = { conflicts: [] };
    for (const k of ["title", "focus_question", "summary", "read_status", "root", "orient"]) out[k] = same(disk[k], base[k]) ? local[k] : disk[k];
    const mergeList = (key, id) => {
      const by = (a) => { const o = {}; (a || []).forEach((x) => (o[id(x)] = x)); return o; };
      const B = by(base[key]), L = by(local[key]), D = by(disk[key]);
      const order = [...(disk[key] || []).map(id), ...(local[key] || []).map(id).filter((i) => !(i in D))];
      const res = [];
      for (const i of [...new Set(order)]) {
        const b = B[i], l = L[i], d = D[i]; let pick;
        if (same(l, d)) pick = d; else if (same(l, b)) pick = d; else if (same(d, b)) pick = l; else { pick = d; out.conflicts.push(i); }
        if (pick) res.push(pick);
      }
      return res;
    };
    out.nodes = mergeList("nodes", (n) => n.id);
    const ids = new Set(out.nodes.map((n) => n.id));
    out.links = mergeList("links", linkId).filter((l) => ids.has(l.from) && ids.has(l.to));
    if (!ids.has(out.root)) out.root = out.nodes[0].id;
    return out;
  };

  /* ── accesso ai file ── */
  const readText = async (dir, name) => { try { const fh = await dir.getFileHandle(name); const f = await fh.getFile(); return { text: await f.text(), mtime: f.lastModified, size: f.size, handle: fh }; } catch (e) { if (e && e.name === "NotFoundError") return null; throw e; } };
  const writeText = async (dir, name, text) => { const fh = await dir.getFileHandle(name, { create: true }); const w = await fh.createWritable(); await w.write(text); await w.close(); const f = await fh.getFile(); return { mtime: f.lastModified, size: f.size }; };
  const listMaps = async () => { const out = []; for await (const [name, h] of ws.mapsDir.entries()) if (h.kind === "file" && /\.json$/i.test(name) && !name.startsWith(".")) out.push({ name, stem: name.replace(/\.json$/i, ""), handle: h }); return out.sort((a, b) => a.name.localeCompare(b.name)); };
  const transient = (e) => e && (e.name === "NotReadableError" || e.name === "NotFoundError" || e.name === "InvalidStateError" || e.name === "NoModificationAllowedError");
  const parseJSON = (t) => { try { return JSON.parse(t); } catch (e) { return undefined; } };

  /* ── stato visibile ── */
  ws.setStatus = (st, detail) => {
    ws.status = st; ws.detail = detail || "";
    const chip = document.getElementById("wsChip"); if (!chip) return;
    chip.hidden = !ws.active; chip.className = "chip" + (st === "busy" ? " busy" : st === "err" ? " err" : "");
    const label = st === "busy" ? "Salvataggio…" : st === "err" ? "Problema" : "Sincronizzata";
    chip.innerHTML = `<i></i>${MS.icon("folder", 14)}<span>${MS.esc(ws.name)}</span><small>${label}</small>`;
    chip.title = (detail ? detail + "\n" : "") + "Cartella di lavoro condivisa con l'agente: le modifiche passano da una parte all'altra in tempo reale.";
  };

  /* ── memoria del permesso sulla cartella (IndexedDB) ── */
  const idb = () => new Promise((res, rej) => { const r = indexedDB.open("mapstudio", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const kv = async (mode, fn) => { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction("kv", mode), s = t.objectStore("kv"); const q = fn(s); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
  ws.remember = (h) => kv("readwrite", (s) => s.put(h, "workspace")).catch(() => { });
  ws.recall = () => kv("readonly", (s) => s.get("workspace")).catch(() => null);
  ws.forget = () => kv("readwrite", (s) => s.delete("workspace")).catch(() => { });

  /* ── apertura ── */
  ws.pick = async () => {
    if (!ws.supported()) { ws.api.toast("La cartella di lavoro richiede Chrome o Edge. Qui puoi usare Apri e Salva su file."); return false; }
    try { const dir = await window.showDirectoryPicker({ mode: "readwrite", id: "mapstudio" }); await ws.open(dir); return true; } catch (e) { if (e && e.name !== "AbortError") ws.api.toast("Non riesco ad aprire la cartella: " + e.message); return false; }
  };
  ws.copyPdfs = async (pdfItems) => {
    if (!ws.active || !ws.dir || !pdfItems.length) return 0;
    const pdfRoot = await ws.dir.getDirectoryHandle("pdf", { create: true });
    let count = 0;
    for (const item of pdfItems) {
      const parts = String(item.relPath || item.file.name).replace(/\\/g, "/").split("/").filter((x) => x && x !== "." && x !== "..");
      let cur = pdfRoot;
      for (const seg of parts.slice(0, -1)) cur = await cur.getDirectoryHandle(seg, { create: true });
      const fh = await cur.getFileHandle(parts[parts.length - 1] || item.file.name, { create: true });
      const w = await fh.createWritable();
      await w.write(await item.file.arrayBuffer());
      await w.close();
      count++;
    }
    await writeAgentDoc();
    return count;
  };
  ws.resume = async () => {
    const h = await ws.recall(); if (!h) return false;
    try { let perm = await h.queryPermission({ mode: "readwrite" }); if (perm !== "granted") perm = await h.requestPermission({ mode: "readwrite" }); if (perm !== "granted") return false; await ws.open(h); return true; } catch (e) { return false; }
  };
  /** Apre una cartella (DirectoryHandle). Usato dal selettore e dai test. */
  ws.open = async (dir, opts) => {
    opts = opts || {}; const api = ws.api;
    ws.close(true);
    ws.dir = dir; ws.name = dir.name || "cartella"; ws.mapsDir = await dir.getDirectoryHandle("maps", { create: true });
    const man = await readText(dir, "mapstudio.json"); const lay = await (async () => { try { ws.studioDir = await dir.getDirectoryHandle(".studio", { create: true }); const r = await readText(ws.studioDir, "layout.json"); return r; } catch (e) { return null; } })();
    const entries = await listMaps();
    const manifest = man && parseJSON(man.text); const layout = (lay && parseJSON(lay.text)) || {};
    const cur = api.getProject();
    // cartella vuota: ci mettiamo il progetto in corso (se ha qualcosa), altrimenti una mappa di partenza
    if (!entries.length) {
      if (!opts.empty && cur && cur.maps.length) { if (!window.confirm("La cartella non contiene ancora mappe. Vuoi salvarvi il progetto aperto («" + cur.title + "»)?")) return; ws.files = {}; ws.active = true; ws.pendingInit = true; api.adopt(cur); await ws.flush(true); await writeAgentDoc(); ws.start(); ws.api.toast("Cartella pronta: ora l'agente può lavorare sui file in maps/."); return; }
      const p = MS.newProject(ws.name); p.maps.push(MS.newMap("Prima mappa")); ws.files = {}; ws.active = true; api.adopt(p); await ws.flush(true); await writeAgentDoc(); ws.start(); return;
    }
    const specs = [];
    for (const e of entries) { const r = await readText(ws.mapsDir, e.name); const spec = ws.normSpec(parseJSON(r.text)); if (!spec) { api.toast("«" + e.name + "» non è una mappa valida: la salto."); continue; } specs.push({ stem: e.stem, spec, text: r.text, mtime: r.mtime, size: r.size }); }
    if (!specs.length) { api.toast("Nessuna mappa valida nella cartella."); return; }
    const order = manifest && Array.isArray(manifest.order) ? manifest.order : [];
    specs.sort((a, b) => { const ia = order.indexOf(a.stem), ib = order.indexOf(b.stem); return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib) || a.stem.localeCompare(b.stem); });
    const p = MS.newProject((manifest && manifest.title) || ws.name);
    ws.files = {};
    specs.forEach((s) => { p.maps.push(ws.specToMap(s.spec, s.stem, layout)); ws.files[s.stem] = { text: s.text, mtime: s.mtime, size: s.size }; });
    p.crossLinks = (manifest && manifest.crossLinks) || []; p.dismissed = (manifest && manifest.dismissed) || [];
    p.crossLinks = p.crossLinks.filter((c) => c && c.a && c.b && p.maps.some((m) => m.id === c.a.m) && p.maps.some((m) => m.id === c.b.m));
    p.maps.forEach((m) => placeMissing(m));
    if (!manifest) MS.autoLink(p);
    ws.manifestText = man ? man.text : ""; ws.layoutText = lay ? lay.text : ""; ws.manifestMeta = man ? { mtime: man.mtime, size: man.size } : null;
    ws.active = true; api.adopt(p); ws.start();
    if (!man) ws.schedule();
    api.toast("Cartella «" + ws.name + "»: " + p.maps.length + (p.maps.length === 1 ? " mappa" : " mappe") + ". Le modifiche dell'agente appariranno qui in tempo reale.");
    ws.remember(dir);
  };
  const placeMissing = (m) => {
    const missing = m.nodes.filter((n) => !Number.isFinite(n.x)).map((n) => n.id); if (!missing.length) return;
    if (missing.length === m.nodes.length) { MS.layoutMap(m); return; }
    ws.api.placeNew(m, missing);
  };
  ws.start = () => { ws.active = true; clearInterval(ws.pt); ws.pt = setInterval(() => ws.poll(), POLL_MS); ws.setStatus("idle"); ws.remember(ws.dir); };
  ws.close = (silent) => { clearInterval(ws.pt); clearTimeout(ws.wt); ws.active = false; ws.dir = ws.mapsDir = ws.studioDir = null; ws.files = {}; const chip = document.getElementById("wsChip"); if (chip) chip.hidden = true; if (!silent) ws.forget(); };
  const writeAgentDoc = async () => {
    const doc = `# Cartella di lavoro Map Studio\n\nQuesta cartella è condivisa con l'app **Map Studio**: ogni file che modifichi compare nell'app in tempo reale.\n\n- Una mappa concettuale per file in \`maps/\` (JSON). Formato: \`{"title","focus_question","root","orient","nodes":[{"id","label","group","detail"}],"links":[{"from","to","label"}]}\`.\n- \`label\` dei concetti: 1-8 parole; \`label\` dei legami: frase breve (verbo + articolo) che, letta tra i due concetti, è una frase vera. \`detail\`: spiegazione con parole tue (Markdown).\n- Elenca i legami padre per padre (prima la gerarchia, poi i collegamenti trasversali). Massimo 5 figli per concetto, 15-25 concetti per mappa.\n- NON scrivere posizioni (le gestisce l'app in \`.studio/\`). Mantieni stabili gli \`id\`. Scrivi il file intero in un colpo solo e assicurati che sia JSON valido.\n- Se esiste la skill **atlas-concept-map**, leggi il suo SKILL.md: \`python <skill>/scripts/workspace.py check .\` controlla struttura e copertura del documento.\n`;
    for (const n of ["AGENTS.md", "CLAUDE.md"]) { if (!(await readText(ws.dir, n))) await writeText(ws.dir, n, doc); }
  };

  /* ── salvataggio ── */
  ws.schedule = () => { if (!ws.active) return; ws.setStatus("busy"); clearTimeout(ws.wt); ws.wt = setTimeout(() => ws.flush(), WRITE_MS); };
  const uniqueStem = (want, taken) => { let s = want, k = 2; while (taken.has(s)) s = want + "_" + k++; return s; };
  ws.flush = async (force) => {
    if (!ws.active) return;
    if (ws.writing) { clearTimeout(ws.wt); ws.wt = setTimeout(() => ws.flush(), 300); return; }
    if (ws.api.isEditing && ws.api.isEditing() && !force) { clearTimeout(ws.wt); ws.wt = setTimeout(() => ws.flush(), 400); return; }
    while (ws.busy) await sleep(40);
    ws.writing = true; const api = ws.api;
    try {
      const p = api.getProject();
      // mappe nate nell'app: danno il nome al file e quindi la loro identità
      const taken = new Set([...Object.keys(ws.files), ...p.maps.map((m) => m.id).filter((i) => ws.files[i])]);
      p.maps.forEach((m, i) => { if (!ws.files[m.id] && !/^\d\d_/.test(m.id)) { const ns = uniqueStem(pad(i + 1) + "_" + slug(m.title), taken); taken.add(ns); api.renameMapId(m.id, ns); } });
      let reread = false;
      for (const m of p.maps) {
        const text = enc(ws.mapToSpec(m)), known = ws.files[m.id];
        if (known && (known.text === text || same(ws.normSpec(parseJSON(known.text)), ws.normSpec(ws.mapToSpec(m))))) continue;        // uguale nel contenuto: non toccare il file
        if (known) { const cur = await readText(ws.mapsDir, m.id + ".json"); if (cur && cur.text !== known.text) { await ws.applyExternal(m.id, cur); reread = true; continue; } }   // l'agente ha scritto nel frattempo: prima fondi
        const info = await writeText(ws.mapsDir, m.id + ".json", text); ws.files[m.id] = { text, ...info };
      }
      for (const stem of Object.keys(ws.files)) if (!p.maps.some((m) => m.id === stem)) { try { await ws.mapsDir.removeEntry(stem + ".json"); } catch (e) { /* già assente */ } delete ws.files[stem]; }
      const mt = enc(manifestOf(p)); if (mt !== ws.manifestText || force) { const info = await writeText(ws.dir, "mapstudio.json", mt); ws.manifestText = mt; ws.manifestMeta = info; }
      const lt = enc(layoutOf(p)); if (lt !== ws.layoutText) { if (!ws.studioDir) ws.studioDir = await ws.dir.getDirectoryHandle(".studio", { create: true }); await writeText(ws.studioDir, "layout.json", lt); ws.layoutText = lt; }
      ws.setStatus(reread ? "busy" : "ok");
      if (reread) { clearTimeout(ws.wt); ws.wt = setTimeout(() => ws.flush(), 200); }
    } catch (e) { if (transient(e)) { clearTimeout(ws.wt); ws.wt = setTimeout(() => ws.flush(), 400); } else { ws.setStatus("err", "Salvataggio non riuscito: " + (e && e.message)); console.error(e); } }
    finally { ws.writing = false; }
  };
  ws.setStatusOk = () => ws.setStatus("ok");

  /* ── cambiamenti arrivati dal disco ── */
  const describe = (before, after) => {
    const B = {}, A = {}; before.nodes.forEach((n) => (B[n.id] = n)); after.nodes.forEach((n) => (A[n.id] = n));
    const added = after.nodes.filter((n) => !B[n.id]).map((n) => n.id), removed = before.nodes.filter((n) => !A[n.id]).length;
    const changed = after.nodes.filter((n) => B[n.id] && (B[n.id].label !== n.label || (B[n.id].group || "") !== (n.group || "") || (B[n.id].detail || "") !== (n.detail || ""))).map((n) => n.id);
    const bl = new Set(before.links.map(linkId)), links = after.links.filter((l) => !bl.has(linkId(l))).length;
    return { added, changed, removed, links };
  };
  ws.applyExternal = async (stem, cur) => {
    const api = ws.api, p = api.getProject(), m = p.maps.find((x) => x.id === stem); if (!m) return;
    const diskRaw = parseJSON(cur.text); const disk = diskRaw === undefined ? null : ws.normSpec(diskRaw);
    if (!disk) { ws.bad = ws.bad || {}; ws.bad[stem] = (ws.bad[stem] || 0) + 1; if (ws.bad[stem] === 3) api.toast("«" + stem + ".json» non è valido (JSON o struttura): aspetto che l'agente lo correga."); return; }
    if (ws.bad) delete ws.bad[stem];
    const known = ws.files[stem]; const base = ws.normSpec(parseJSON(known ? known.text : cur.text)) || disk;
    const local = ws.normSpec(ws.mapToSpec(m));
    const merged = same(local, base) ? disk : ws.merge3(base, local, disk);
    const before = JSON.parse(JSON.stringify({ nodes: m.nodes.map((n) => ({ id: n.id, label: n.label, group: n.group, detail: n.detail })), links: m.links.map((l) => ({ from: l.from, to: l.to })) }));
    const byOld = {}; m.nodes.forEach((n) => (byOld[n.id] = n)); const oldLinks = {}; m.links.forEach((l) => (oldLinks[linkId(l)] = l));
    const fresh = ws.specToMap({ title: merged.title, focus_question: merged.focus_question, summary: merged.summary, read_status: merged.read_status, root: merged.root, orient: merged.orient, nodes: merged.nodes, links: merged.links }, stem, null);
    fresh.nodes.forEach((n) => { const o = byOld[n.id]; if (o) { n.x = o.x; n.y = o.y; if (o.collapsed) n.collapsed = true; } });
    fresh.links.forEach((l) => { const o = oldLinks[l.id]; if (o && o.off) l.off = o.off; });
    Object.assign(m, { title: fresh.title, question: fresh.question, summary: fresh.summary, root: fresh.root, orient: fresh.orient, nodes: fresh.nodes, links: fresh.links });
    if (fresh.readStatus) m.readStatus = fresh.readStatus; else delete m.readStatus;
    placeMissing(m);
    ws.files[stem] = { text: cur.text, mtime: cur.mtime, size: cur.size };
    const d = describe(before, { nodes: fresh.nodes, links: fresh.links });
    api.afterExternal(m, d, merged.conflicts && merged.conflicts.length ? merged.conflicts.length : 0);
    if (!same(merged.nodes, disk.nodes) || !same(merged.links, disk.links)) ws.schedule();            // la fusione contiene anche modifiche mie: vanno scritte
  };
  ws.poll = async () => {
    if (!ws.active || ws.busy || ws.writing || (document.hidden && !ws.forcePoll) || (ws.api.isEditing && ws.api.isEditing())) return;
    ws.busy = true; const api = ws.api;
    try {
      const entries = await listMaps(); const names = new Set(entries.map((e) => e.stem)); const p = api.getProject(); let touched = false;
      for (const e of entries) {
        const known = ws.files[e.stem]; const f = await e.handle.getFile();
        if (known && f.lastModified === known.mtime && f.size === known.size) continue;
        const text = await f.text();
        if (known && text === known.text) { known.mtime = f.lastModified; known.size = f.size; continue; }
        const cur = { text, mtime: f.lastModified, size: f.size };
        if (!known) {                                                         // file nuovo
          const spec = ws.normSpec(parseJSON(text)); if (!spec) { ws.bad = ws.bad || {}; ws.bad[e.stem] = (ws.bad[e.stem] || 0) + 1; continue; }
          const m = ws.specToMap(spec, e.stem, null); placeMissing(m); p.maps.push(m); ws.files[e.stem] = cur; MS.autoLink(p); touched = true;
          api.afterNewMap(m);
        } else { await ws.applyExternal(e.stem, cur); touched = true; }
      }
      for (const stem of Object.keys(ws.files)) if (!names.has(stem) && p.maps.some((m) => m.id === stem)) {                  // file tolto dall'agente
        const gone = await readText(ws.mapsDir, stem + ".json"); if (gone) continue;
        if (p.maps.length > 1) { p.maps = p.maps.filter((m) => m.id !== stem); p.crossLinks = p.crossLinks.filter((c) => c.a.m !== stem && c.b.m !== stem); delete ws.files[stem]; touched = true; api.afterRemovedMap(stem); }
      }
      const man = await readText(ws.dir, "mapstudio.json");
      if (man && ws.manifestMeta && (man.mtime !== ws.manifestMeta.mtime || man.size !== ws.manifestMeta.size) && man.text !== ws.manifestText) {
        const j = parseJSON(man.text);
        if (j && typeof j === "object") {
          if (j.title) p.title = String(j.title);
          if (Array.isArray(j.crossLinks)) p.crossLinks = j.crossLinks.filter((c) => c && c.a && c.b && p.maps.some((m) => m.id === c.a.m) && p.maps.some((m) => m.id === c.b.m));
          if (Array.isArray(j.dismissed)) p.dismissed = j.dismissed;
          if (Array.isArray(j.order)) p.maps.sort((a, b) => { const ia = j.order.indexOf(a.id), ib = j.order.indexOf(b.id); return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib); });
          touched = true; api.afterManifest();
        }
        ws.manifestText = man.text; ws.manifestMeta = { mtime: man.mtime, size: man.size };
      } else if (man && ws.manifestMeta && man.text === ws.manifestText) ws.manifestMeta = { mtime: man.mtime, size: man.size };
      if (touched) { api.commitExternal(); }
      if (ws.status === "err") ws.setStatus("ok");
    } catch (e) { if (!transient(e)) ws.setStatus("err", "Lettura della cartella non riuscita: " + (e && e.message)); }
    finally { ws.busy = false; }
  };
  document.addEventListener("visibilitychange", () => { if (!document.hidden && ws.active) { ws.forcePoll = true; ws.poll().finally(() => (ws.forcePoll = false)); } });
  window.addEventListener("focus", () => { if (ws.active) ws.poll(); });
  ws.init = (api) => { ws.api = api; };
})();
