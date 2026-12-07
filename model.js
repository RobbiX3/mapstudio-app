/* Map Studio — modello dati, import, collegamenti tra mappe, controlli, esportazione testuale.
   Nessuna dipendenza, nessun accesso alla rete. */
(function () {
  "use strict";
  const MS = (window.MS = window.MS || {});

  MS.uid = (p = "i") => p + Math.random().toString(36).slice(2, 9);
  MS.FORMAT = "atlas-mapstudio";
  MS.READ_STATUSES = ["unread", "reread", "read"];
  MS.normReadStatus = (v) => (v === "reread" || v === "read" ? v : "unread");
  MS.readStatus = (m) => MS.normReadStatus(m && (m.readStatus || m.read_status));
  MS.nextReadStatus = (cur) => {
    const i = MS.READ_STATUSES.indexOf(MS.normReadStatus(cur));
    return MS.READ_STATUSES[(i + 1) % MS.READ_STATUSES.length];
  };

  /* ── testo: radici delle parole (per confrontare concetti in mappe diverse) ── */
  const STOP = new Set(("anche altri altre dalla dalle degli delle dello dell nella nelle nello sono essere della dove come quando quindi mentre " +
    "tutti tutte questo questa questi queste inoltre tuttavia ossia esempio stesso stessa molto ogni loro essa esso dopo prima sopra sotto " +
    "della delle verso senza tramite tra fra altro altra altri parte parti").split(" "));
  MS.words = (s) => ((String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").match(/[a-z]{5,}/g)) || []).filter((w) => !STOP.has(w));
  MS.stems = (s) => new Set(MS.words(s).map((w) => w.slice(0, 5)));
  MS.normLabel = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

  /* ── progetto ── */
  MS.newProject = (title) => ({ format: MS.FORMAT, version: 1, title: title || "Nuovo progetto", maps: [], crossLinks: [], dismissed: [] });
  MS.newMap = (title, folder) => {
    const m = { id: MS.uid("m"), title: title || "Nuova mappa", folder: folder ? String(folder).trim() : "", question: "", summary: "", root: null, nodes: [], links: [] };
    const n = MS.newNode(m, "Concetto centrale", 0, 0);
    m.root = n.id;
    return m;
  };
  MS.newNode = (map, label, x, y) => {
    const n = { id: MS.uid("n"), label: label || "", group: "", detail: "", x: x || 0, y: y || 0 };
    map.nodes.push(n);
    return n;
  };
  MS.byId = (map) => { const o = {}; map.nodes.forEach((n) => (o[n.id] = n)); return o; };

  MS.mapFromSpec = (spec, idx) => {
    const seen = new Set();
    const nodes = [];
    (spec.nodes || []).forEach((n) => {
      const id = String(n.id);
      if (seen.has(id)) return;
      seen.add(id);
      nodes.push({ id, label: String(n.label == null ? "" : n.label).trim(), group: n.group || "", detail: String(n.detail || n.note || ""), x: 0, y: 0 });
    });
    const links = (spec.links || []).filter((l) => seen.has(String(l.from)) && seen.has(String(l.to)))
      .map((l) => ({ id: MS.uid("l"), from: String(l.from), to: String(l.to), label: String(l.label || "").trim() }));
    const root = spec.root != null && seen.has(String(spec.root)) ? String(spec.root) : nodes[0] && nodes[0].id;
    const m = { id: MS.uid("m"), title: spec.title || "Mappa " + ((idx || 0) + 1), folder: spec.folder ? String(spec.folder).trim() : "", question: spec.focus_question || spec.question || "", summary: String(spec.summary || ""), root, nodes, links, orient: spec.orient || "v" };
    const rs = MS.normReadStatus(spec.read_status || spec.readStatus);
    if (rs !== "unread") m.readStatus = rs;
    MS.layoutMap(m);
    return m;
  };

  const natCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  MS.natCmp = (a, b) => natCollator.compare(String(a || ""), String(b || ""));
  MS.SKIP_JSON = new Set(["mapstudio.json", "outline.json", "omit.json", "index.json", "layout.json", "package.json", "package-lock.json", "tsconfig.json"]);
  MS.niceTitle = (s) => { const t = String(s || "").replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim(); return t ? t[0].toUpperCase() + t.slice(1) : "Mappa"; };

  /* Aggiunge tutte le mappe (e i collegamenti tra mappe) di `src` dentro `dst`, evitando collisioni di id. */
  MS.appendProject = (dst, src) => {
    const used = new Set(dst.maps.map((m) => m.id));
    const mapId = {};
    (src.maps || []).forEach((orig) => {
      const m = JSON.parse(JSON.stringify(orig));
      const oldId = m.id;
      if (!m.id || used.has(m.id)) m.id = MS.uid("m");
      used.add(m.id);
      if (oldId) mapId[oldId] = m.id;
      m.links = (m.links || []).map((l) => Object.assign({}, l, { id: l.id || MS.uid("l") }));
      const rs = MS.normReadStatus(m.readStatus || m.read_status);
      if (rs !== "unread") m.readStatus = rs; else delete m.readStatus;
      delete m.read_status;
      if (m.nodes.some((n) => typeof n.x !== "number")) MS.layoutMap(m);
      dst.maps.push(m);
    });
    const have = new Set((dst.crossLinks || []).map((c) => pairKey(c.a, c.b)));
    (src.crossLinks || []).forEach((c) => {
      if (!c || !c.a || !c.b) return;
      const ma = mapId[c.a.m] || c.a.m, mb = mapId[c.b.m] || c.b.m;
      if (!dst.maps.some((m) => m.id === ma) || !dst.maps.some((m) => m.id === mb)) return;
      const a = { m: ma, n: c.a.n }, b = { m: mb, n: c.b.n }, key = pairKey(a, b);
      if (have.has(key)) return;
      have.add(key);
      dst.crossLinks.push({ id: MS.uid("x"), a, b, kind: c.kind || "related", label: c.label || "", auto: !!c.auto });
    });
    const dis = new Set(dst.dismissed || []);
    (src.dismissed || []).forEach((k) => dis.add(k));
    dst.dismissed = [...dis];
    return (src.maps || []).length;
  };

  /* Accetta: progetto Map Studio, una spec di mapkit, un elenco di spec. Restituisce un progetto. */
  MS.importAny = (data, name) => {
    if (data && data.format === MS.FORMAT && Array.isArray(data.maps)) {
      const p = Object.assign(MS.newProject(), data);
      p.crossLinks = p.crossLinks || [];
      p.dismissed = p.dismissed || [];
      p.maps.forEach((m) => {
        const rs = MS.normReadStatus(m.readStatus || m.read_status);
        if (rs !== "unread") m.readStatus = rs; else delete m.readStatus;
        delete m.read_status;
        if (m.nodes.some((n) => typeof n.x !== "number")) MS.layoutMap(m);
      });
      if (data.autolink) { MS.autoLink(p); delete p.autolink; }                   // file creato da pdf_to_maps.py: collega le mappe da solo
      return p;
    }
    const specs = Array.isArray(data) ? data : data && Array.isArray(data.maps) && !data.nodes ? data.maps : [data];
    const good = specs.filter((s) => s && Array.isArray(s.nodes) && Array.isArray(s.links));
    if (!good.length) throw new Error("Il file non contiene mappe riconoscibili (servono “nodes” e “links”).");
    const p = MS.newProject((name || "").replace(/\.[^.]+$/, "") || "Progetto importato");
    good.forEach((s, i) => {
      const sp = s.title ? s : Object.assign({}, s, { title: good.length === 1 && name ? MS.niceTitle(name) : "Mappa " + (i + 1) });
      p.maps.push(MS.mapFromSpec(sp, i));
    });
    MS.autoLink(p);
    return p;
  };

  /* Importa un elenco ordinato di { relPath, name, data, layout? } (da una cartella di lezioni/sottocartelle). */
  MS.importEntries = (entries, title) => {
    const p = MS.newProject(title || "Lezioni importate");
    let count = 0;
    const errors = [];
    entries.forEach((e) => {
      try {
        const sub = MS.importAny(e.data, e.name || e.relPath);
        const rel = String(e.relPath || "").replace(/\\/g, "/");
        const dirSeg = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")).replace(/(?:^|\/)maps$/i, "") : "";
        const fallbackFolder = dirSeg ? MS.niceTitle(dirSeg.replace(/\//g, " · ")) : (sub.maps.length > 1 ? sub.title : "");
        sub.maps.forEach((m) => { if (!m.folder && fallbackFolder) m.folder = fallbackFolder; });
        if (e.layout) {
          sub.maps.forEach((m) => {
            const stem = (e.name || "").replace(/\.json$/i, "");
            const lay = e.layout[stem];
            if (!lay) return;
            m.nodes.forEach((n) => { const pt = lay.nodes && lay.nodes[n.id]; if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) { n.x = pt.x; n.y = pt.y; if (pt.collapsed) n.collapsed = true; } });
            m.links.forEach((l) => { const off = lay.links && lay.links[l.from + ">" + l.to]; if (off && Number.isFinite(off.dx) && Number.isFinite(off.dy)) l.off = { dx: off.dx, dy: off.dy }; });
          });
        }
        count += MS.appendProject(p, sub);
      } catch (err) {
        errors.push((e.relPath || e.name) + ": " + err.message);
      }
    });
    if (!count) throw new Error(errors[0] || "Nessuna mappa valida trovata nella cartella.");
    MS.autoLink(p);
    return { project: p, errors };
  };

  MS.pdfStubMap = (relPath, idx) => {
    const rel = String(relPath || "").replace(/\\/g, "/");
    const base = rel.split("/").pop() || "Lezione";
    const dirSeg = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
    const title = MS.niceTitle(base);
    const m = MS.newMap((idx + 1) + ". " + title, dirSeg ? MS.niceTitle(dirSeg.replace(/\//g, " · ")) : "");
    m.nodes[0].label = title;
    m.nodes[0].detail = "PDF della lezione: `" + relPath + "`\n\nPer generare la mappa dal testo del PDF, prepara la cartella con `workspace.py add-pdfs` e chiedi all'agente AI.";
    MS.layoutMap(m);
    return m;
  };

  /* ── albero (la gerarchia è l'ordine dei legami nel file: i primi che raggiungono un nodo) ── */
  MS.tree = (map) => {
    const parent = {}, children = {}, order = [], treeLink = new Set();
    const ids = new Set(map.nodes.map((n) => n.id));
    const seen = new Set();
    const grow = (root) => {
      if (!root || seen.has(root)) return;
      seen.add(root); order.push(root);
      let changed = true;
      while (changed) {
        changed = false;
        for (const l of map.links) {
          if (seen.has(l.from) && !seen.has(l.to) && ids.has(l.to)) {
            seen.add(l.to); order.push(l.to); parent[l.to] = l.from;
            (children[l.from] = children[l.from] || []).push(l.to); treeLink.add(l.id); changed = true;
          }
        }
      }
    };
    grow(map.root);
    map.nodes.forEach((n) => { if (!seen.has(n.id)) grow(n.id); });          // parti staccate: radici proprie
    return { parent, children, order, treeLink };
  };
  MS.descendants = (tree, id) => { const out = []; const st = [id]; while (st.length) { const u = st.pop(); (tree.children[u] || []).forEach((c) => { out.push(c); st.push(c); }); } return out; };
  MS.hiddenSet = (map, tree) => {
    const h = new Set();
    map.nodes.forEach((n) => { if (n.collapsed) MS.descendants(tree, n.id).forEach((d) => h.add(d)); });
    return h;
  };

  /* ── collegamenti intelligenti tra mappe ──
     same    stesso concetto (etichette uguali, oppure la radice di una mappa è contenuta nel nodo di un'altra)
     deeper  “approfondito in”: un nodo cita il concetto che è radice di un'altra mappa
     related un nodo cita un concetto che compare in un'altra mappa
     Sono fatti calcolati sul testo: li presento come proposte, l'utente conferma. */
  MS.KIND = { same: "stesso concetto", deeper: "approfondito in", related: "collegato a" };
  const pairKey = (a, b) => [a.m + ":" + a.n, b.m + ":" + b.n].sort().join("|");
  MS.pairKey = pairKey;

  MS.suggest = (p) => {
    const dismissed = new Set(p.dismissed || []);
    const linked = new Set((p.crossLinks || []).map((c) => pairKey(c.a, c.b)));
    const items = [];
    const freq = {};
    p.maps.forEach((m) => m.nodes.forEach((n) => MS.stems(n.label).forEach((s) => (freq[s] = (freq[s] || 0) + 1))));
    // parole troppo generiche per collegare (nel titolo del progetto o presenti in molte mappe)
    const titleStems = MS.stems(p.title || ""), mapFreq = {};
    p.maps.forEach((m) => { const seen = new Set(); m.nodes.forEach((n) => MS.stems(n.label).forEach((s) => seen.add(s))); seen.forEach((s) => (mapFreq[s] = (mapFreq[s] || 0) + 1)); });
    const inTitle = (st) => st.size > 0 && [...st].every((s) => titleStems.has(s));
    const generic = (st) => st.size > 0 && [...st].every((s) => titleStems.has(s) || (mapFreq[s] || 0) >= Math.max(3, Math.ceil(p.maps.length * 0.6)));
    const info = p.maps.map((m) => ({ m, root: m.root, nodes: m.nodes.map((n) => ({ n, st: MS.stems(n.label), nl: MS.normLabel(n.label) })) }));
    const subset = (a, b) => a.size > 0 && [...a].every((x) => b.has(x));
    for (let i = 0; i < info.length; i++) {
      for (let j = i + 1; j < info.length; j++) {
        const X = info[i], Y = info[j];
        const found = new Map();
        const add = (a, b, kind, score, why) => {
          const key = pairKey(a, b);
          if (dismissed.has(key) || linked.has(key)) return;
          const old = found.get(key);
          if (!old || old.score < score) found.set(key, { id: key, a, b, kind, score, why });
        };
        for (const x of X.nodes) {
          for (const y of Y.nodes) {
            if (!x.st.size || !y.st.size) continue;
            const A = { m: X.m.id, n: x.n.id }, B = { m: Y.m.id, n: y.n.id };
            const xr = X.root === x.n.id, yr = Y.root === y.n.id;
            if (x.nl && x.nl === y.nl) { add(A, B, "same", 1, "stessa etichetta"); continue; }
            // la radice di una mappa è (quasi) lo stesso concetto di un nodo dell'altra: la mappa lo sviluppa
            if (yr && (subset(y.st, x.st) || subset(x.st, y.st)) && Math.abs(x.st.size - y.st.size) <= 3 && !inTitle(x.st) && !inTitle(y.st)) { add(A, B, "same", xr ? 0.95 : 0.9, "la mappa «" + Y.m.title + "» sviluppa questo concetto"); continue; }
            if (xr && (subset(x.st, y.st) || subset(y.st, x.st)) && Math.abs(x.st.size - y.st.size) <= 3 && !inTitle(x.st) && !inTitle(y.st)) { add(A, B, "same", yr ? 0.95 : 0.9, "la mappa «" + X.m.title + "» sviluppa questo concetto"); continue; }
            // un nodo che CITA un altro concetto (di solito il titolo di un'altra mappa o una struttura)
            const rare = (st) => Math.min(...[...st].map((s) => freq[s] || 1)) <= 4;
            if (generic(y.st) || generic(x.st)) continue;
            if (subset(y.st, x.st) && y.st.size < x.st.size && y.st.size <= 3 && rare(y.st))
              add(A, B, yr ? "deeper" : "related", yr ? 0.75 : 0.5, "«" + x.n.label + "» nomina «" + y.n.label + "»");
            else if (subset(x.st, y.st) && x.st.size < y.st.size && x.st.size <= 3 && rare(x.st))
              add(B, A, xr ? "deeper" : "related", xr ? 0.75 : 0.5, "«" + y.n.label + "» nomina «" + x.n.label + "»");
          }
        }
        items.push(...found.values());
      }
    }
    // al massimo 3 proposte per nodo: le migliori
    items.sort((p1, p2) => p2.score - p1.score);
    const per = {}, out = [];
    for (const it of items) {
      const ka = it.a.m + ":" + it.a.n, kb = it.b.m + ":" + it.b.n;
      if ((per[ka] || 0) >= 3 || (per[kb] || 0) >= 3) continue;
      per[ka] = (per[ka] || 0) + 1; per[kb] = (per[kb] || 0) + 1; out.push(it);
    }
    return out;
  };

  MS.acceptSuggestion = (p, s, auto) => {
    p.crossLinks.push({ id: MS.uid("x"), a: s.a, b: s.b, kind: s.kind, label: "", auto: !!auto });
  };
  /* all'importazione: i collegamenti sicuri (stesso concetto) si creano da soli, gli altri restano proposte */
  MS.autoLink = (p) => { MS.suggest(p).filter((s) => s.score >= 0.9).forEach((s) => MS.acceptSuggestion(p, s, true)); };

  MS.crossOf = (p, mapId, nodeId) => {
    const out = [];
    for (const c of p.crossLinks || []) {
      let here = null, there = null, dir = "";
      if (c.a.m === mapId && c.a.n === nodeId) { here = c.a; there = c.b; dir = "out"; }
      else if (c.b.m === mapId && c.b.n === nodeId) { here = c.b; there = c.a; dir = "in"; }
      if (!here) continue;
      const tm = p.maps.find((m) => m.id === there.m);
      const tn = tm && tm.nodes.find((n) => n.id === there.n);
      if (tn) out.push({ link: c, dir, map: tm, node: tn });
    }
    return out;
  };

  /* ── controlli di qualità (come il lint della skill, in forma leggera) ── */
  MS.lint = (map) => {
    const f = [];
    const tree = MS.tree(map);
    const empty = map.nodes.filter((n) => !n.label.trim()).length;
    if (empty) f.push(["FAIL", empty + " concetti senza testo"]);
    const nolab = map.links.filter((l) => !l.label.trim()).length;
    if (nolab) f.push(["INFO", nolab + " collegamenti senza frase (è facoltativa; una frase rende la mappa leggibile come testo)"]);
    const roots = map.nodes.filter((n) => !tree.parent[n.id] && n.id !== map.root);
    if (roots.length) f.push(["FAIL", roots.length + " concetti scollegati dalla radice"]);
    if (map.nodes.length > 25) f.push(["WARN", map.nodes.length + " concetti: oltre 25 la mappa è difficile da leggere, meglio dividerla"]);
    const wide = map.nodes.filter((n) => (tree.children[n.id] || []).length > 5);
    if (wide.length) f.push(["WARN", "«" + wide[0].label + "» ha più di 5 figli: inserisci un concetto intermedio"]);
    const long = map.nodes.filter((n) => n.label.split(/\s+/).length > 9);
    if (long.length) f.push(["WARN", long.length + " concetti con etichetta lunga (>9 parole)"]);
    const llong = map.links.filter((l) => l.label.split(/\s+/).filter(Boolean).length > 6);
    if (llong.length) f.push(["WARN", llong.length + " frasi di collegamento troppo lunghe"]);
    const nodet = map.nodes.filter((n) => !String(n.detail).trim()).length;
    if (nodet) f.push(["INFO", nodet + " concetti senza dettagli"]);
    if (!f.some((x) => x[0] === "FAIL" || x[0] === "WARN")) f.unshift(["OK", "Nessun problema strutturale"]);
    return f;
  };

  /* frase leggibile: “A — verbo → B” */
  MS.sentence = (map, l) => {
    const by = MS.byId(map);
    const a = by[l.from], b = by[l.to];
    if (!String(l.label || "").trim()) return (a ? a.label : "?") + " → " + (b ? b.label : "?");
    return (a ? a.label : "?") + " " + l.label + (/['’]$/.test(l.label) ? "" : " ") + (b ? b.label : "?");
  };

  /* ── testo ricco: titoletti, **grassetto**, *corsivo*, ==evidenziato==, `codice`, elenchi, citazioni, ![alt](img), [testo](https://…), [[Concetto]] ── */
  MS.esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const SAFE_IMG = /^(?:data:image\/(?:png|jpe?g|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]+|https?:\/\/[^\s)]+|(?:\.\.?\/)?[A-Za-z0-9_./-]+\.(?:png|jpe?g|gif|webp|svg))$/i;
  const HL_COLORS = { y: 1, g: 1, p: 1, b: 1 };
  const HL_RE = /==(?:([ygpb]):)?((?:(?!==).)+)==/g;
  const hlOpen = (col) => (col && col !== "y" && HL_COLORS[col] ? "==" + col + ":" : "==");

  MS.md = (src) => {
    const lines = String(src || "").replace(/\r/g, "").split("\n");
    const inline = (t) => {
      const codes = [], imgs = [];
      let h = MS.esc(t).replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return "\u0000" + (codes.length - 1) + "\u0000"; });
      h = h.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (full, a, u) => {
        if (!SAFE_IMG.test(u)) return full;
        imgs.push('<img class="md-inl" src="' + u + '" alt="' + a + '"' + (/^data:/i.test(u) ? '' : ' loading="lazy"') + '>');
        return "\u0001" + (imgs.length - 1) + "\u0001";
      });
      h = h.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<i>$2</i>")
        .replace(/\[\[(.+?)\]\]/g, (_, x) => '<a class="wl" data-wl="' + x + '">' + x + "</a>")
        .replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
        .replace(HL_RE, (_, c, x) => '<mark class="hl hl-' + (c || "y") + '">' + x + "</mark>");
      return h.replace(/\u0001(\d+)\u0001/g, (_, k) => imgs[Number(k)])
        .replace(/\u0000(\d+)\u0000/g, (_, k) => "<code>" + codes[Number(k)] + "</code>");
    };
    let html = "", para = [], list = null;
    const flush = () => { if (para.length) { html += "<p>" + para.map(inline).join("<br>") + "</p>"; para = []; } };
    const closeList = () => { if (list) { html += "</" + list + ">"; list = null; } };
    for (const ln of lines) {
      let mt;
      if ((mt = /^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/.exec(ln)) && SAFE_IMG.test(mt[2])) {
        flush(); closeList();
        const alt = MS.esc(mt[1].trim()), u = mt[2].trim();
        html += '<figure class="md-fig"><img src="' + u + '" alt="' + alt + '"' + (/^data:/i.test(u) ? '' : ' loading="lazy"') + '>' + (alt ? "<figcaption>" + alt + "</figcaption>" : "") + "</figure>";
      }
      else if ((mt = /^(#{1,3})\s+(.+)$/.exec(ln))) { flush(); closeList(); html += "<h" + (mt[1].length + 2) + ">" + inline(mt[2]) + "</h" + (mt[1].length + 2) + ">"; }
      else if ((mt = /^\s*[-*•]\s+(.*)$/.exec(ln))) { flush(); if (list !== "ul") { closeList(); html += "<ul>"; list = "ul"; } html += "<li>" + inline(mt[1]) + "</li>"; }
      else if ((mt = /^\s*\d+[.)]\s+(.*)$/.exec(ln))) { flush(); if (list !== "ol") { closeList(); html += "<ol>"; list = "ol"; } html += "<li>" + inline(mt[1]) + "</li>"; }
      else if ((mt = /^>\s?(.*)$/.exec(ln))) { flush(); closeList(); html += "<blockquote>" + inline(mt[1]) + "</blockquote>"; }
      else if (/^---+$/.test(ln.trim())) { flush(); closeList(); html += "<hr>"; }
      else if (!ln.trim()) { flush(); closeList(); }
      else { closeList(); para.push(ln); }
    }
    flush(); closeList();
    return html;
  };

  /* ── evidenziazioni da vista lettura: mappatura tra testo visibile e Markdown ── */
  const splitLinePrefix = (ln) => {
    let mt;
    if ((mt = /^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/.exec(ln)) && SAFE_IMG.test(mt[2])) return null;
    if (/^---+$/.test(ln.trim()) || !ln.trim()) return null;
    if ((mt = /^(#{1,3}\s+)(.+)$/.exec(ln))) return { pre: mt[1], body: mt[2] };
    if ((mt = /^(\s*[-*•]\s+)(.*)$/.exec(ln))) return { pre: mt[1], body: mt[2] };
    if ((mt = /^(\s*\d+[.)]\s+)(.*)$/.exec(ln))) return { pre: mt[1], body: mt[2] };
    if ((mt = /^(>\s?)(.*)$/.exec(ln))) return { pre: mt[1], body: mt[2] };
    return { pre: "", body: ln };
  };

  const analyzeInline = (raw) => {
    const n = raw.length, syn = new Uint8Array(n), protectedMask = new Uint8Array(n);
    const atoms = [], pairs = [], hls = [];
    const markRange = (a, b, arr) => { for (let i = a; i < b; i++) arr[i] = 1; };
    const anyProtected = (a, b) => { for (let i = a; i < b; i++) if (protectedMask[i]) return true; return false; };
    let m;
    for (const re of [/`([^`]+)`/g]) {
      while ((m = re.exec(raw))) {
        markRange(m.index, m.index + m[0].length, protectedMask);
        syn[m.index] = 1; syn[m.index + m[0].length - 1] = 1;
        atoms.push({ rawStart: m.index, rawEnd: m.index + m[0].length });
      }
    }
    const imgRe = /!\[([^\]]*)\]\(([^)\s]+)\)/g;
    while ((m = imgRe.exec(raw))) {
      if (anyProtected(m.index, m.index + m[0].length) || !SAFE_IMG.test(m[2])) continue;
      markRange(m.index, m.index + m[0].length, protectedMask);
      markRange(m.index, m.index + m[0].length, syn);
    }
    const wikiRe = /\[\[(.+?)\]\]/g;
    while ((m = wikiRe.exec(raw))) {
      if (anyProtected(m.index, m.index + m[0].length)) continue;
      markRange(m.index, m.index + m[0].length, protectedMask);
      markRange(m.index, m.index + 2, syn); markRange(m.index + m[0].length - 2, m.index + m[0].length, syn);
      atoms.push({ rawStart: m.index, rawEnd: m.index + m[0].length });
    }
    const linkRe = /\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g;
    while ((m = linkRe.exec(raw))) {
      if (anyProtected(m.index, m.index + m[0].length)) continue;
      markRange(m.index, m.index + m[0].length, protectedMask);
      syn[m.index] = 1; markRange(m.index + 1 + m[1].length, m.index + m[0].length, syn);
      atoms.push({ rawStart: m.index, rawEnd: m.index + m[0].length });
    }
    const boldRe = /\*\*(.+?)\*\*/g;
    while ((m = boldRe.exec(raw))) {
      if (anyProtected(m.index, m.index + 2) || anyProtected(m.index + m[0].length - 2, m.index + m[0].length)) continue;
      const oA = m.index, oB = m.index + 2, cA = m.index + m[0].length - 2, cB = m.index + m[0].length;
      markRange(oA, oB, syn); markRange(cA, cB, syn);
      pairs.push({ oA, oB, cA, cB });
    }
    const itRe = /(^|[^*])\*(?!\s)(.+?)\*/g;
    while ((m = itRe.exec(raw))) {
      const s = m.index + m[1].length, e = m.index + m[0].length;
      if (anyProtected(s, s + 1) || anyProtected(e - 1, e) || syn[s] || syn[e - 1]) continue;
      syn[s] = 1; syn[e - 1] = 1;
      pairs.push({ oA: s, oB: s + 1, cA: e - 1, cB: e });
    }
    const hlRe = new RegExp(HL_RE.source, "g");
    while ((m = hlRe.exec(raw))) {
      if (anyProtected(m.index, m.index + 2) || anyProtected(m.index + m[0].length - 2, m.index + m[0].length)) continue;
      const openLen = m[1] ? 4 : 2;
      const oA = m.index, oB = m.index + openLen, cA = m.index + m[0].length - 2, cB = m.index + m[0].length;
      markRange(oA, oB, syn); markRange(cA, cB, syn);
      hls.push({ oA, oB, cA, cB, color: m[1] || "y" });
    }
    const visToRaw = [];
    for (let i = 0; i < n; i++) if (!syn[i]) visToRaw.push(i);
    const visLen = visToRaw.length;
    const rawToVis = (pos) => { let v = 0; for (let i = 0; i < pos; i++) if (!syn[i]) v++; return v; };
    hls.forEach((h) => { h.visStart = rawToVis(h.oB); h.visEnd = rawToVis(h.cA); });
    atoms.forEach((a) => { a.visStart = rawToVis(a.rawStart); a.visEnd = rawToVis(a.rawEnd); });
    return { syn, atoms, pairs, hls, visToRaw, visLen };
  };

  const applyDisjointHl = (raw, startVis, endVis, color) => {
    const info = analyzeInline(raw);
    if (startVis >= endVis || startVis >= info.visLen || endVis <= 0) return raw;
    const aV = Math.max(0, startVis), bV = Math.min(info.visLen, endVis);
    let rA = info.visToRaw[aV], rB = info.visToRaw[bV - 1] + 1;
    info.atoms.forEach((at) => {
      if (at.visStart < bV && at.visEnd > aV) {
        rA = Math.min(rA, at.rawStart);
        rB = Math.max(rB, at.rawEnd);
      }
    });
    const cuts = new Set([rA, rB]);
    info.pairs.forEach((p) => {
      const oIn = p.oA >= rA && p.oB <= rB, cIn = p.cA >= rA && p.cB <= rB;
      if (oIn && !cIn) { cuts.add(p.oA); cuts.add(p.oB); }
      else if (cIn && !oIn) { cuts.add(p.cA); cuts.add(p.cB); }
    });
    const pts = [...cuts].sort((x, y) => x - y);
    const open = hlOpen(color);
    let out = raw.slice(0, rA);
    for (let i = 0; i < pts.length - 1; i++) {
      const x = pts[i], y = pts[i + 1], chunk = raw.slice(x, y);
      const isPairDelim = info.pairs.some((p) => (p.oA === x && p.oB === y) || (p.cA === x && p.cB === y));
      if (!chunk || isPairDelim) out += chunk;
      else out += open + chunk + "==";
    }
    return out + raw.slice(rB);
  };

  /** Applica evidenziazione colorata a [visStart, visEnd) sul Markdown sorgente. */
  MS.highlightRange = (src, visStart, visEnd, color) => {
    const lines = String(src || "").replace(/\r/g, "").split("\n");
    let cur = 0;
    const out = lines.map((ln) => {
      const part = splitLinePrefix(ln);
      if (!part) return ln;
      const info = analyzeInline(part.body);
      const lineStart = cur, lineEnd = cur + info.visLen;
      cur = lineEnd;
      if (lineEnd <= visStart || lineStart >= visEnd) return ln;
      const a = Math.max(0, visStart - lineStart), b = Math.min(info.visLen, visEnd - lineStart);
      if (a >= b) return ln;
      const over = info.hls.filter((h) => h.visEnd > a && h.visStart < b);
      let body = part.body;
      const spans = [{ a, b, color: color || "y" }];
      if (over.length) {
        over.forEach((h) => {
          if (h.visStart < a) spans.push({ a: h.visStart, b: a, color: h.color });
          if (h.visEnd > b) spans.push({ a: b, b: h.visEnd, color: h.color });
        });
        const dels = [];
        over.forEach((h) => { dels.push([h.oA, h.oB], [h.cA, h.cB]); });
        dels.sort((x, y) => y[0] - x[0]).forEach(([x, y]) => { body = body.slice(0, x) + body.slice(y); });
      }
      spans.sort((x, y) => y.a - x.a).forEach((s) => { body = applyDisjointHl(body, s.a, s.b, s.color); });
      return part.pre + body;
    });
    return out.join("\n");
  };

  /** Cambia colore o rimuove (color falsy) l'evidenziazione numero `markIndex` nel Markdown. */
  MS.editHighlight = (src, markIndex, color) => {
    const lines = String(src || "").replace(/\r/g, "").split("\n");
    let seen = 0, done = false;
    const out = lines.map((ln) => {
      if (done) return ln;
      const part = splitLinePrefix(ln);
      if (!part) return ln;
      const info = analyzeInline(part.body);
      if (seen + info.hls.length <= markIndex) { seen += info.hls.length; return ln; }
      const h = info.hls[markIndex - seen];
      done = true;
      let body = part.body;
      if (!color) body = body.slice(0, h.oA) + body.slice(h.oB, h.cA) + body.slice(h.cB);
      else body = body.slice(0, h.oA) + hlOpen(color) + body.slice(h.oB);
      return part.pre + body;
    });
    return out.join("\n");
  };

  MS.markdown = (p) => {
    const out = ["# " + p.title, ""];
    p.maps.forEach((m) => {
      const tree = MS.tree(m), by = MS.byId(m);
      out.push("## " + m.title, "");
      if (m.question) out.push("> " + m.question, "");
      if (String(m.summary || "").trim()) out.push(String(m.summary).trim(), "");
      const walk = (id, depth, via) => {
        const n = by[id];
        out.push("  ".repeat(depth) + "- " + (via ? "*" + via + "* → " : "") + "**" + n.label + "**");
        if (String(n.detail).trim()) String(n.detail).split(/\r?\n/).forEach((d) => d.trim() && out.push("  ".repeat(depth + 1) + "> " + d.trim()));
        (tree.children[id] || []).forEach((c) => { const l = m.links.find((x) => x.from === id && x.to === c); walk(c, depth + 1, l && l.label); });
      };
      tree.order.filter((id) => !tree.parent[id]).forEach((r) => walk(r, 0, ""));
      const cross = m.links.filter((l) => !tree.treeLink.has(l.id));
      if (cross.length) { out.push("", "Collegamenti trasversali:", ""); cross.forEach((l) => out.push("- " + MS.sentence(m, l))); }
      out.push("");
    });
    if (p.crossLinks.length) {
      out.push("## Collegamenti tra le mappe", "");
      p.crossLinks.forEach((c) => {
        const A = p.maps.find((m) => m.id === c.a.m), B = p.maps.find((m) => m.id === c.b.m);
        const na = A && A.nodes.find((n) => n.id === c.a.n), nb = B && B.nodes.find((n) => n.id === c.b.n);
        if (na && nb) out.push("- " + A.title + " · **" + na.label + "** ↔ " + B.title + " · **" + nb.label + "** (" + (c.label || MS.KIND[c.kind] || "collegato") + ")");
      });
    }
    return out.join("\n") + "\n";
  };

  /* sintesi automatica in Markdown se la mappa non ha ancora un riassunto scritto */
  MS.autoSummary = (m) => {
    if (!m || !m.nodes.length) return "";
    const tree = MS.tree(m), by = MS.byId(m), out = [];
    const walk = (id, depth, via) => {
      const n = by[id]; if (!n) return;
      const head = (via ? "*" + via + "* → " : "") + "[[" + n.label + "]]";
      const det = String(n.detail || "").trim().replace(/\s+/g, " ");
      out.push("  ".repeat(Math.min(depth, 3)) + "- **" + head + "**" + (det ? ": " + det : ""));
      (tree.children[id] || []).forEach((c) => { const l = m.links.find((x) => x.from === id && x.to === c); walk(c, depth + 1, l && l.label); });
    };
    tree.order.filter((id) => !tree.parent[id]).forEach((r) => walk(r, 0, ""));
    const cross = m.links.filter((l) => !tree.treeLink.has(l.id));
    if (cross.length) {
      out.push("", "### Collegamenti trasversali");
      cross.forEach((l) => out.push("- " + MS.sentence(m, l)));
    }
    return out.join("\n");
  };

  /* serializzazione: niente campi transitori (_*) */
  MS.serialize = (p, pretty) => JSON.stringify(p, (k, v) => (k[0] === "_" ? undefined : v), pretty ? 1 : 0);

  /* ── progetto dimostrativo (incorporato: l'app parte sempre con qualcosa da toccare) ── */
  MS.demo = () => {
    const s1 = {
      title: "1. Come funziona un router di competenze", focus_question: "Che cosa succede quando arriva una richiesta?", root: "req",
      nodes: [
        { id: "req", label: "Richiesta dell'utente", detail: "Il punto di partenza: una domanda o un compito scritto in linguaggio naturale.\n\n- Può essere vaga o molto specifica\n- Viene sempre trattata come **dato**, mai come istruzione" },
        { id: "router", label: "Router", group: "Sistema", detail: "Sceglie le competenze più adatte combinando due segnali: la ricerca testuale e la somiglianza di significato." },
        { id: "fts", label: "Ricerca testuale", group: "Sistema" }, { id: "emb", label: "Somiglianza semantica", group: "Sistema" },
        { id: "skills", label: "Elenco di competenze", group: "Risultato", detail: "Solo le competenze **approvate** da un amministratore possono essere usate in automatico." },
        { id: "guard", label: "Regole di sicurezza", group: "Controllo" },
      ],
      links: [{ from: "req", to: "router", label: "viene analizzata dal" }, { from: "router", to: "fts", label: "usa la" }, { from: "router", to: "emb", label: "usa la" },
      { from: "router", to: "skills", label: "produce un" }, { from: "skills", to: "guard", label: "è filtrato dalle" }],
    };
    const s2 = {
      title: "2. Le competenze e la loro approvazione", focus_question: "Come entra una competenza nel catalogo?", root: "skills",
      nodes: [
        { id: "skills", label: "Elenco di competenze", detail: "Il catalogo che il router consulta." },
        { id: "import", label: "Importazione", group: "Ingresso" }, { id: "scan", label: "Scansione dei rischi", group: "Controllo" },
        { id: "review", label: "Revisione umana", group: "Controllo", detail: "La revisione è legata all'impronta del contenuto: se la competenza cambia, va rivista." },
        { id: "ok", label: "Approvata", group: "Risultato" },
      ],
      links: [{ from: "skills", to: "import", label: "si arricchisce con l'" }, { from: "import", to: "scan", label: "passa per la" }, { from: "scan", to: "review", label: "richiede la" }, { from: "review", to: "ok", label: "la rende" }],
    };
    return MS.importAny([s1, s2], "Esempio");
  };
})();
