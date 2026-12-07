/* Map Studio — editor dei dettagli: barra degli strumenti, anteprima, rimandi [[…]] con completamento, scorciatoie. */
(function () {
  "use strict";
  const MS = (window.MS = window.MS || {});
  const esc = MS.esc;

  /**
   * MS.detailEditor(host, opts) — costruisce l'editor dentro `host`.
   * opts: { value, labels: () => [{label, map}], onChange(v) (con attesa), onDone(v), onJump(label), split, autofocus }
   * Ritorna { getValue, focus, flush, destroy }.
   */
  MS.detailEditor = (host, opts) => {
    opts = opts || {};
    let value = String(opts.value || "");
    let timer = 0, preview = !!opts.split;
    host.textContent = "";
    const root = document.createElement("div");
    root.className = "dte" + (opts.split ? " split" : "");
    root.innerHTML =
      '<div class="dte-bar" role="toolbar" aria-label="Formattazione">' +
      [["bold", "Grassetto (Ctrl+B)"], ["italic", "Corsivo (Ctrl+I)"], ["highlight", "Evidenzia: ==…== (Ctrl+Shift+H)"], ["heading", "Titoletto"], ["list", "Elenco puntato"], ["olist", "Elenco numerato"], ["quote", "Citazione"], ["code", "Codice"], ["wiki", "Rimando a un concetto: [[…]] (Ctrl+K)"]]
        .map(([n, t]) => `<button type="button" class="ib sm" data-cmd="${n}" title="${t}" aria-label="${t}">${MS.icon(n, 16)}</button>`).join("") +
      '<span class="grow"></span>' +
      (opts.split ? "" : `<button type="button" class="ib sm" data-cmd="preview" title="Anteprima" aria-label="Anteprima" aria-pressed="false">${MS.icon("eye", 16)}</button>`) +
      `<button type="button" class="btn sm primary" data-cmd="done">Fatto</button></div>` +
      '<div class="dte-body"><textarea spellcheck="true" aria-label="Testo dei dettagli"></textarea><div class="dte-prev detail" hidden></div></div>' +
      '<div class="dte-ac" role="listbox" hidden></div>' +
      '<div class="dte-foot"><span class="dte-count"></span><span class="dte-state"></span></div>';
    host.append(root);
    const ta = root.querySelector("textarea"), prev = root.querySelector(".dte-prev"), ac = root.querySelector(".dte-ac"), count = root.querySelector(".dte-count"), state = root.querySelector(".dte-state");
    ta.value = value;
    ta.placeholder = "Spiega il concetto con parole tue: definizione, esempi, numeri, eccezioni.\n\n- elenchi con il trattino\n**grassetto**  *corsivo*\n[[Altro concetto]] crea un rimando cliccabile";

    const refreshPrev = () => { prev.innerHTML = value.trim() ? MS.md(value) : '<span class="muted">Niente da mostrare.</span>'; prev.querySelectorAll("a.wl").forEach((a) => (a.onclick = () => opts.onJump && opts.onJump(a.dataset.wl))); };
    const refreshMeta = () => { const w = (value.match(/\S+/g) || []).length; count.textContent = w + (w === 1 ? " parola" : " parole"); };
    const grow = () => { if (opts.split) return; ta.style.height = "auto"; ta.style.height = Math.min(Math.max(ta.scrollHeight + 4, 170), 520) + "px"; };
    const setPreview = (on) => { preview = on; ta.hidden = on && !opts.split; prev.hidden = !on; const b = root.querySelector('[data-cmd="preview"]'); if (b) b.setAttribute("aria-pressed", on); if (on) refreshPrev(); };
    setPreview(preview);
    const flush = () => { clearTimeout(timer); timer = 0; if (opts.onChange) opts.onChange(value); state.textContent = "Salvato"; };
    const changed = () => { value = ta.value; refreshMeta(); grow(); if (preview) refreshPrev(); state.textContent = "…"; clearTimeout(timer); timer = setTimeout(flush, 700); };

    /* modifica del testo selezionato */
    const sel = () => ({ s: ta.selectionStart, e: ta.selectionEnd });
    const put = (text, s, e, selStart, selEnd) => { ta.focus(); ta.setRangeText(text, s, e, "end"); if (selStart != null) ta.setSelectionRange(selStart, selEnd); changed(); };
    const wrap = (mark) => { const { s, e } = sel(), t = ta.value.slice(s, e); if (t.startsWith(mark) && t.endsWith(mark) && t.length >= 2 * mark.length) { put(t.slice(mark.length, -mark.length), s, e, s, e - 2 * mark.length); return; } put(mark + (t || "testo") + mark, s, e, s + mark.length, s + mark.length + (t || "testo").length); };
    const linePrefix = (pre, re) => {
      const { s, e } = sel(), v = ta.value, a = v.lastIndexOf("\n", s - 1) + 1; let b = v.indexOf("\n", e); if (b < 0) b = v.length;
      const lines = v.slice(a, b).split("\n"); const all = lines.every((l) => re.test(l));
      const out = lines.map((l, i) => (all ? l.replace(re, "") : (re.test(l) ? l : (pre === "1. " ? (i + 1) + ". " : pre) + l))).join("\n"); put(out, a, b, a, a + out.length);
    };
    const cmds = {
      bold: () => wrap("**"), italic: () => wrap("*"), highlight: () => wrap("=="), code: () => wrap("`"),
      heading: () => linePrefix("## ", /^#{1,3}\s+/), list: () => linePrefix("- ", /^\s*[-*•]\s+/), olist: () => linePrefix("1. ", /^\s*\d+[.)]\s+/), quote: () => linePrefix("> ", /^>\s?/),
      wiki: () => { const { s, e } = sel(), t = ta.value.slice(s, e); put("[[" + t + "]]", s, e, s + 2, s + 2 + t.length); suggest(); },
      preview: () => setPreview(!preview), done: () => { flush(); opts.onDone && opts.onDone(value); },
    };
    root.querySelector(".dte-bar").addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });          // non togliere il fuoco al testo
    root.querySelector(".dte-bar").addEventListener("click", (e) => { const b = e.target.closest("[data-cmd]"); if (b) cmds[b.dataset.cmd](); });

    /* completamento dei rimandi [[… */
    let items = [], at = 0, range = null;
    const closeAc = () => { ac.hidden = true; items = []; };
    const suggest = () => {
      const pos = ta.selectionStart, before = ta.value.slice(0, pos), i = before.lastIndexOf("[[");
      if (i < 0 || before.indexOf("]]", i) >= 0 || /\n/.test(before.slice(i))) return closeAc();
      const q = before.slice(i + 2).toLowerCase();
      items = (opts.labels ? opts.labels() : []).filter((x) => x.label.toLowerCase().includes(q)).slice(0, 8);
      if (!items.length) return closeAc();
      range = [i, pos]; at = Math.min(at, items.length - 1);
      ac.innerHTML = items.map((x, k) => `<div role="option" class="${k === at ? "on" : ""}" data-k="${k}"><b>${esc(x.label)}</b><small>${esc(x.map || "")}</small></div>`).join(""); ac.hidden = false;
    };
    const choose = (k) => { const it = items[k]; if (!it) return; const after = ta.value.slice(range[1]); const close = after.startsWith("]]") ? 2 : 0; put("[[" + it.label + "]]", range[0], range[1] + close); closeAc(); };
    ac.addEventListener("mousedown", (e) => { e.preventDefault(); const d = e.target.closest("[data-k]"); if (d) choose(Number(d.dataset.k)); });
    ta.addEventListener("input", () => { changed(); suggest(); });
    ta.addEventListener("keyup", (e) => { if (!/^(Arrow(Up|Down)|Enter|Tab|Escape)$/.test(e.key)) suggest(); });
    ta.addEventListener("blur", () => { closeAc(); flush(); });
    ta.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { flush(); return; }
      e.stopPropagation();
      if (!ac.hidden) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); at = (at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length; suggest(); return; }
        if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); choose(at); return; }
        if (e.key === "Escape") { e.preventDefault(); closeAc(); return; }
      }
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "b") { e.preventDefault(); cmds.bold(); }
      else if (mod && e.key.toLowerCase() === "i") { e.preventDefault(); cmds.italic(); }
      else if (mod && e.shiftKey && e.key.toLowerCase() === "h") { e.preventDefault(); cmds.highlight(); }
      else if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); cmds.wiki(); }
      else if (mod && e.key === "Enter") { e.preventDefault(); cmds.done(); }
      else if (e.key === "Escape") { e.preventDefault(); cmds.done(); }
      else if (e.key === "Enter" && !mod && !e.shiftKey) {                       // continua gli elenchi
        const v = ta.value, p = ta.selectionStart, a = v.lastIndexOf("\n", p - 1) + 1, line = v.slice(a, p), m = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/.exec(line);
        if (m) { e.preventDefault(); if (!m[3]) { put("", a, p); return; } const nxt = /^\d/.test(m[2]) ? (parseInt(m[2], 10) + 1) + ". " : m[2] + " "; put("\n" + m[1] + nxt, p, p); }
      }
    });
    refreshMeta(); grow();
    if (opts.autofocus) setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 0);
    return { getValue: () => value, focus: () => ta.focus(), flush, destroy: () => { flush(); host.textContent = ""; } };
  };
})();
