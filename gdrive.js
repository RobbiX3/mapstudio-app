/* Map Studio — sincronizzazione opzionale di un file progetto (.mapstudio.json) con Google Drive.
   Usa solo le API REST ufficiali di Google Drive dal browser (nessun server, nessuna libreria esterna).
   Attivo esclusivamente quando l'utente collega un proprio OAuth Client ID di Google Cloud. */
(function () {
  "use strict";
  const MS = (window.MS = window.MS || {});
  const K_CID = "ms.gd.clientId";
  const K_TOK = "ms.gd.token";
  const K_FILE = "ms.gd.file";
  const K_LINKED = "ms.gd.linked";
  const K_PENDING = "ms.gd.pending";
  const DEFAULT_CLIENT_ID = "1016448955707-nmfjjjvsn396ooimci5pmtigge1sevsg.apps.googleusercontent.com";
  const SCOPE = "https://www.googleapis.com/auth/drive";

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { } },
  };
  const sstore = {
    get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { } },
    del(k) { try { sessionStorage.removeItem(k); } catch (e) { } },
  };

  const gd = (MS.gd = {
    active: false,
    status: "idle",
    fileId: "",
    fileName: "",
    modifiedTime: "",
    api: null,
  });

  gd.redirectUri = () => location.origin + location.pathname;
  gd.getClientId = () => store.get(K_CID) || DEFAULT_CLIENT_ID;
  gd.setClientId = (id) => { const v = String(id || "").trim(); if (v) store.set(K_CID, v); else store.del(K_CID); };

  gd.getToken = () => {
    try {
      const raw = sstore.get(K_TOK) || store.get(K_TOK);
      if (!raw) return "";
      const obj = JSON.parse(raw);
      if (!obj || !obj.token || (obj.exp && Date.now() > obj.exp - 30000)) return "";
      return obj.token;
    } catch (e) { return ""; }
  };
  gd.setToken = (token, expiresIn) => {
    const exp = Date.now() + Math.max(60, Number(expiresIn) || 3600) * 1000;
    const raw = JSON.stringify({ token, exp });
    sstore.set(K_TOK, raw);
    store.set(K_TOK, raw);
  };
  gd.clearToken = () => { sstore.del(K_TOK); store.del(K_TOK); };

  /* Riceve il token OAuth di ritorno nel fragment (#access_token=...) senza ricaricare l'app manualmente */
  gd.consumeRedirect = () => {
    const h = location.hash || "";
    if (!h.includes("access_token=") && !h.includes("error=")) return null;
    const params = new URLSearchParams(h.slice(1));
    const cleanUrl = location.pathname + location.search;
    try { history.replaceState(null, "", cleanUrl); } catch (e) { }
    const state = params.get("state") || "";
    const fromApk = state.startsWith("apk_");
    const err = params.get("error");
    if (err) return { error: err, fromApk, rawHash: h };
    const token = params.get("access_token");
    if (!token) return null;
    gd.setToken(token, params.get("expires_in"));
    const pending = sstore.get(K_PENDING);
    sstore.del(K_PENDING);
    return { ok: true, pending, fromApk, rawHash: h };
  };

  gd.startAuth = (pendingAction) => {
    const cid = gd.getClientId();
    if (!cid) throw new Error("Inserisci prima il tuo Google OAuth Client ID.");
    if (pendingAction) sstore.set(K_PENDING, pendingAction);
    const isApk = !!(window.MapStudioAndroid && typeof window.MapStudioAndroid === "object");
    const state = (isApk ? "apk_" : "web_") + Math.random().toString(36).slice(2, 12);
    const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    u.searchParams.set("client_id", cid);
    u.searchParams.set("redirect_uri", gd.redirectUri());
    u.searchParams.set("response_type", "token");
    u.searchParams.set("scope", SCOPE);
    u.searchParams.set("include_granted_scopes", "true");
    u.searchParams.set("state", state);
    location.assign(u.toString());
  };

  async function apiFetch(url, opts) {
    const tok = gd.getToken();
    if (!tok) {
      const err = new Error("AUTH_REQUIRED");
      err.code = "AUTH_REQUIRED";
      throw err;
    }
    const headers = Object.assign({ Authorization: "Bearer " + tok }, (opts && opts.headers) || {});
    const res = await fetch(url, Object.assign({ cache: "no-store" }, opts, { headers }));
    if (res.status === 401) {
      gd.clearToken();
      const err = new Error("Sessione Google scaduta: ricollega l'account.");
      err.code = "AUTH_REQUIRED";
      throw err;
    }
    if (!res.ok) {
      let msg = "Errore Google Drive (" + res.status + ")";
      try { const j = await res.json(); if (j && j.error && j.error.message) msg = j.error.message; } catch (e) { }
      throw new Error(msg);
    }
    return res;
  }

  gd.listProjectFiles = async (query) => {
    const qParts = ["trashed = false", "mimeType != 'application/vnd.google-apps.folder'"];
    const qText = String(query || "").trim().replace(/'/g, "\\'");
    if (qText) qParts.push("name contains '" + qText + "' and (name contains '.mapstudio.json' or name contains '.json')");
    else qParts.push("name contains '.mapstudio.json'");
    const runQ = async (parts) => {
      const u = new URL("https://www.googleapis.com/drive/v3/files");
      u.searchParams.set("q", parts.join(" and "));
      u.searchParams.set("orderBy", "modifiedTime desc");
      u.searchParams.set("pageSize", "50");
      u.searchParams.set("fields", "files(id,name,modifiedTime,size,parents)");
      const res = await apiFetch(u.toString());
      const data = await res.json();
      return (data && data.files) || [];
    };
    let files = await runQ(qParts);
    if (!files.length && !qText) {
      files = await runQ(["trashed = false", "mimeType != 'application/vnd.google-apps.folder'", "name contains '.json'"]);
    }
    return files.sort((a, b) => (b.name.endsWith(".mapstudio.json") - a.name.endsWith(".mapstudio.json")) || String(b.modifiedTime || "").localeCompare(String(a.modifiedTime || "")));
  };

  gd.getMeta = async (fileId) => {
    const u = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?fields=id,name,modifiedTime,size";
    const res = await apiFetch(u);
    return res.json();
  };

  gd.downloadFile = async (fileId) => {
    const meta = await gd.getMeta(fileId);
    const u = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?alt=media";
    const res = await apiFetch(u);
    const text = await res.text();
    return { meta, data: JSON.parse(text) };
  };

  gd.uploadNew = async (name, jsonText) => {
    const boundary = "ms_" + Math.random().toString(36).slice(2);
    const meta = JSON.stringify({ name, mimeType: "application/json" });
    const body = "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + meta + "\r\n--" + boundary + "\r\nContent-Type: application/json\r\n\r\n" + jsonText + "\r\n--" + boundary + "--";
    const res = await apiFetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size", {
      method: "POST",
      headers: { "Content-Type": "multipart/related; boundary=" + boundary },
      body,
    });
    return res.json();
  };

  gd.updateFile = async (fileId, jsonText) => {
    const u = "https://www.googleapis.com/upload/drive/v3/files/" + encodeURIComponent(fileId) + "?uploadType=media&fields=id,name,modifiedTime,size";
    const res = await apiFetch(u, {
      method: "PATCH",
      headers: { "Content-Type": "application/json; charset=UTF-8" },
      body: jsonText,
    });
    return res.json();
  };

  const esc = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]));

  gd.setStatus = (st, detail) => {
    gd.status = st;
    const chip = document.getElementById("gdChip");
    if (!chip) return;
    chip.hidden = !gd.active;
    chip.className = "chip" + (st === "busy" ? " busy" : st === "err" ? " err" : "");
    const label = st === "busy" ? "Sync…" : st === "err" ? "Ricollega" : "Su Drive";
    chip.innerHTML = `<i></i>${MS.icon("cloud", 14) || MS.icon("folder", 14)}<span>${esc(gd.fileName || "Google Drive")}</span><small>${label}</small>`;
    chip.title = (detail ? detail + "\n" : "") + "File sincronizzato con Google Drive";
  };

  gd.attach = (meta) => {
    gd.active = true;
    gd.fileId = meta.id;
    gd.fileName = meta.name || "progetto.mapstudio.json";
    gd.modifiedTime = meta.modifiedTime || "";
    store.set(K_FILE, JSON.stringify({ id: gd.fileId, name: gd.fileName, modifiedTime: gd.modifiedTime }));
    store.set(K_LINKED, "1");
    gd.setStatus(gd.getToken() ? "ok" : "err");
  };

  gd.isLinked = () => store.get(K_LINKED) === "1";

  gd.recall = () => {
    try {
      const raw = store.get(K_FILE);
      if (!raw) return null;
      const f = JSON.parse(raw);
      return f && f.id ? f : null;
    } catch (e) { return null; }
  };

  gd.detach = (silent) => {
    gd.active = false;
    gd.fileId = "";
    gd.fileName = "";
    gd.modifiedTime = "";
    store.del(K_LINKED);
    if (!silent) store.del(K_FILE);
    const chip = document.getElementById("gdChip");
    if (chip) chip.hidden = true;
  };

  gd.openFileById = async (fileId, opts) => {
    const api = gd.api;
    gd.setStatus("busy");
    try {
      const { meta, data } = await gd.downloadFile(fileId);
      const proj = MS.importAny(data, meta.name);
      api.loadProject(proj, opts);
      gd.attach(meta);
      if (!(opts && opts.quiet)) api.toast("Caricato da Google Drive: «" + meta.name + "»");
      return true;
    } catch (e) {
      if (e && e.code === "AUTH_REQUIRED") {
        gd.setStatus("err");
        throw e;
      }
      gd.setStatus("err", e.message);
      api.toast("Errore lettura Drive: " + e.message);
      return false;
    }
  };

  gd.pullLatest = async () => {
    if (!gd.active || !gd.fileId) return false;
    const api = gd.api;
    if (api.isDirty && api.isDirty() && !confirm("Ci sono modifiche locali non salvate su Drive. Vuoi sostituirle con l'ultima versione da Google Drive?")) return false;
    return gd.openFileById(gd.fileId, { preserveView: true });
  };

  gd.saveProject = async (p, forceOverwrite) => {
    if (!gd.active || !gd.fileId) return false;
    const api = gd.api;
    gd.setStatus("busy");
    try {
      if (!forceOverwrite && gd.modifiedTime) {
        const remote = await gd.getMeta(gd.fileId);
        if (remote && remote.modifiedTime && remote.modifiedTime !== gd.modifiedTime) {
          gd.setStatus("err", "File aggiornato su Drive");
          const takeRemote = confirm("«" + gd.fileName + "» è stato aggiornato su Drive da un altro dispositivo.\n\nOK = Scarica la versione più recente da Drive\nAnnulla = Sovrascrivi Drive con le tue modifiche locali");
          if (takeRemote) return gd.openFileById(gd.fileId);
        }
      }
      const text = MS.serialize(p, true);
      const updated = await gd.updateFile(gd.fileId, text);
      gd.attach(updated);
      api.markSaved();
      api.toast("Salvato su Google Drive: " + gd.fileName);
      return true;
    } catch (e) {
      gd.setStatus("err", e.message);
      throw e;
    }
  };

  gd.init = (api) => { gd.api = api; };
})();
