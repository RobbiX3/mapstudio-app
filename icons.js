/* Map Studio — icone SVG (disegnate per questo progetto, tratto 1.8, griglia 24). Nessuna emoji, nessun carattere speciale nell'interfaccia. */
(function () {
  "use strict";
  const MS = (window.MS = window.MS || {});
  const circ = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
  MS.icons = {
    menu: "M4 6h16M4 12h16M4 18h16",
    undo: "M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11",
    redo: "M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13",
    theme: circ(12, 12, 9) + "M12 3v18M12 3a9 9 0 0 1 0 18",
    select: "M5 3l14 7-6 2.2L10.8 19z",
    plus: "M12 5v14M5 12h14",
    minus: "M5 12h14",
    connect: "M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1.2 1.2M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1.2-1.2",
    hand: "M7 11V6.5a1.5 1.5 0 0 1 3 0V11M10 10.5V4.5a1.5 1.5 0 0 1 3 0v6M13 10.5V6a1.5 1.5 0 0 1 3 0v8.5a6 6 0 0 1-6 6h-.5a6 6 0 0 1-5-2.7L3.5 14a1.5 1.5 0 0 1 2.4-1.7L7 14",
    text: "M5 7V5h14v2M12 5v14M9 19h6",
    focus: circ(12, 12, 9) + circ(12, 12, 4),
    grid: "M4 4h16v16H4zM4 12h16M12 4v16",
    branch: "M6 3v12M18 12a6 6 0 0 1-6 6H9" + circ(6, 18, 3) + circ(18, 9, 3),
    tidy: "M10 3h4v4h-4zM3 16h5v5H3zM16 16h5v5h-5zM12 7v4M5.5 16v-3h13v3",
    orient: "M7 20V4M7 4L4 7M7 4l3 3M17 4v16M17 20l-3-3M17 20l3-3",
    fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
    actual: "M5 7h2v10M12 8l5 8M17 8l-5 8",
    external: "M8 16L16 8M9 8h7v7",
    arrow: "M5 12h14M13 6l6 6-6 6",
    close: "M6 6l12 12M18 6L6 18",
    more: "M5 12h.01M12 12h.01M19 12h.01",
    folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
    save: "M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6",
    open: "M12 16V4M8 8l4-4 4 4M5 16v4h14v-4",
    download: "M12 4v12M8 12l4 4 4-4M5 20h14",
    info: circ(12, 12, 9) + "M12 11v6M12 7.5h.01",
    trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
    bold: "M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z",
    italic: "M10 5h8M6 19h8M14 5l-4 14",
    highlight: "M9 11l-6 6v3h9l3-3M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4",
    heading: "M6 5v14M18 5v14M6 12h12",
    list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
    olist: "M10 6h10M10 12h10M10 18h10M4 5.5l1.5-1v5M4 14h3l-3 4h3",
    quote: "M5 10h4v4a3 3 0 0 1-3 3M14 10h4v4a3 3 0 0 1-3 3",
    wiki: "M9 4H6v16h3M15 4h3v16h-3",
    code: "M8 8l-4 4 4 4M16 8l4 4-4 4",
    expand: "M4 10V4h6M20 14v6h-6M4 4l7 7M20 20l-7-7",
    eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" + circ(12, 12, 3),
    edit: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
    sync: "M20 11a8 8 0 0 0-14.5-4M4 5v4h4M4 13a8 8 0 0 0 14.5 4M20 19v-4h-4",
    chevron: "M6 9l6 6 6-6",
    map: "M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14",
    cards: "M4 7h12v13H4zM8 7V4h12v13h-4",
    check: "M5 12l5 5 9-10",
    unread: circ(12, 12, 8),
    alert: "M12 4l9 16H3zM12 10v4M12 17h.01",
    agent: "M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z",
    copy: "M8 8h11v12H8zM5 16V4h11",
    cloud: "M6.5 19h11a4.5 4.5 0 0 0 .9-8.9A5.5 5.5 0 0 0 7.7 8.4 4 4 0 0 0 6.5 19z",
    help: circ(12, 12, 9) + "M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 17h.01",
  };

  /** Icona come stringa SVG inline (eredita il colore del testo). */
  MS.icon = (name, size, cls) => {
    const d = MS.icons[name] || "";
    return `<svg class="ic${cls ? " " + cls : ""}" viewBox="0 0 24 24" width="${size || 18}" height="${size || 18}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
  };
  /** Sostituisce <span data-icon="nome"> / <button data-icon> con l'icona. */
  MS.hydrateIcons = (root) => {
    (root || document).querySelectorAll("[data-icon]").forEach((e) => {
      if (e.dataset.iconDone) return;
      e.insertAdjacentHTML("afterbegin", MS.icon(e.dataset.icon, Number(e.dataset.size) || 18));
      e.dataset.iconDone = "1";
    });
  };
})();
