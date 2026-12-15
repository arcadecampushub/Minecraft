/* Arcade Campus Hub: mods-menu.js (Mods hub for the Eaglercraft clients: 1.8.8 modded, 1.12.2, 1.12.2-fixed, 1.5.2).
 * UI2 (stage4): Minecraft-GUI look that is laid out for every screen: GUI scale from the real viewport size AND
 * devicePixelRatio (integer device pixels per GUI pixel, crisp textures + bitmap font), visualViewport + safe-area aware,
 * steps the scale down when a screen does not fit, phone portrait/landscape layouts, virtualised long lists.
 * Loaded deferred near </body>; mods-boot.js (in <head>) decides which mod scripts run on this page load.
 *
 *  - WORLD MODS: real ModAPI scripts listed in mods/mods.json. Enabled per world (state.worlds[folder].ids).
 *    The game loads mods only at page start, so Play/Create calls achMods.beforePlayWorld/beforeCreateWorld,
 *    which reload the page once if the world needs a different mod set.
 *  - CLIENT MODS: window.achClient (client-mods.js) or the small built-in fallback list.
 *  - RESOURCE PACKS: window.achPacks (rp-bridge.js) or the file-chooser queue fallback; Modrinth browser (cdn.modrinth.com only).
 *  - SHARE/JOIN: code / invite link with world mods + client mods + packs; server-mods.json gate.
 * Native hooks: window.__achsMods(screen,folder,display), window.achMods.{beforePlayWorld,beforeCreateWorld,takePendingWorld,...}
 * UI kit for other modules: window.achUI (screen, button, cycle, slider, field, text, row, list, toast, confirm, alert, spinner).
 * All UI is built with textContent in a shadow root. Assets: ui/ next to this script. */
(function () {
  "use strict";
  if (window.__achMods) return;
  window.__achMods = true;

  var API = "https://api.modrinth.com/v2";
  var CS = document.currentScript;
  var SCRIPT_SRC = (CS && CS.src) || "";
  var BASE = (window.__achModsInfo && window.__achModsInfo.base) || (CS && CS.getAttribute("data-base") && new URL(CS.getAttribute("data-base"), location.href).href) || (SCRIPT_SRC ? SCRIPT_SRC.replace(/[^\/]*$/, "") : location.href.replace(/[^\/]*$/, ""));
  if (!/\/$/.test(BASE)) BASE += "/";
  var UI_BASE = (SCRIPT_SRC ? SCRIPT_SRC.replace(/[?#].*$/, "").replace(/[^\/]*$/, "") : BASE) + "ui/";
  var MANIFEST_URL = (window.__achModsInfo && window.__achModsInfo.manifestUrl) || new URL("mods/mods.json", BASE).href;
  var VER = (/\/(1\.8\.8|1\.12\.2|1\.5\.2)(-fixed)?(\/|$)/.exec(location.pathname) || [0, /12/.test(document.title) ? "1.12.2" : "1.8.8"])[1];
  /* clients with real gameplay mods (EaglerForge): 1.8.8 and our 1.12.2-fixed build */
  var MODDABLE = VER === "1.8.8" || /\/1\.12\.2-fixed\//.test(location.pathname);
  var OPENBTN = VER === "1.12.2" ? "Open Resource Pack Folder" : VER === "1.5.2" ? "Open texture pack folder" : "Open resource pack";
  /* Minecraft versions whose packs this client can use (same pack format): Modrinth search filter + pack download + "fits".
     1.8.8: every 1.8.x (pack_format 1), 1.12.2: 1.12.x (pack_format 3), 1.5.2: 1.5.x (old texture packs). (FX) */
  var MR_VERS = VER === "1.12.2" ? ["1.12.2", "1.12.1", "1.12"] : VER === "1.8.8" ? ["1.8.9", "1.8.8", "1.8.7", "1.8.6", "1.8.5", "1.8.4", "1.8.3", "1.8.2", "1.8.1", "1.8"] : VER === "1.5.2" ? ["1.5.2", "1.5.1", "1.5"] : [VER];
  var LS = "achMods.v3", LS_OLD = "achMods.v2", SS_PENDING = "achMods.pending", SS_DRAFT = "achMods.createDraft", SS_GUARD = "achMods.guard";
  var MAX_MB = 60;
  var ID_RE = /^[A-Za-z0-9_.\-]{1,48}$/;

  /* ------------------------------------------------------------------ storage */
  var state = (function () {
    var d = null;
    try { d = JSON.parse(localStorage.getItem(LS) || "null"); } catch (e) {}
    var fresh = !d || typeof d !== "object";
    if (fresh) {
      d = {};
      try { var o = JSON.parse(localStorage.getItem(LS_OLD) || "null"); if (o && typeof o === "object") d = { clientMods: { on: o.on, opt: o.opt }, packs: o.packs, sets: o.sets }; } catch (e) {}
    }
    var cm = d.clientMods && typeof d.clientMods === "object" ? d.clientMods : {};
    var worlds = {};
    if (d.worlds && typeof d.worlds === "object") Object.keys(d.worlds).forEach(function (k) {
      var w = d.worlds[k]; if (w && Array.isArray(w.ids)) worlds[k] = { ids: w.ids.filter(function (x) { return typeof x === "string"; }), display: String(w.display || k) };
    });
    return { worlds: worlds, defaults: (Array.isArray(d.defaults) ? d.defaults : []).filter(function (x) { return typeof x === "string"; }),
      clientMods: { on: cm.on && typeof cm.on === "object" ? cm.on : {}, opt: cm.opt && typeof cm.opt === "object" ? cm.opt : {} },
      packs: Array.isArray(d.packs) ? d.packs : [], sets: Array.isArray(d.sets) ? d.sets : [] };
  })();
  function save() { try { localStorage.setItem(LS, JSON.stringify(state)); } catch (e) {} }
  /* `store` is a facade so the client-mod / pack code can keep using store.on / store.opt / store.packs / store.sets */
  var store = { on: state.clientMods.on, opt: state.clientMods.opt };
  Object.defineProperty(store, "packs", { get: function () { return state.packs; }, set: function (v) { state.packs = v; } });
  Object.defineProperty(store, "sets", { get: function () { return state.sets; }, set: function (v) { state.sets = v; } });
  function ssGet(k) { try { return JSON.parse(sessionStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function ssSet(k, v) { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }


  /* ------------------------------------------------------------------ helpers */
  function h(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function cdn(u) { try { var x = new URL(u); return x.protocol === "https:" && x.hostname === "cdn.modrinth.com" ? x.href : ""; } catch (e) { return ""; } }
  function fmt(n) { return n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n); }
  function mb(b) { return (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + " MB"; }
  function gameCanvas() { return document.querySelector("#game_frame canvas") || document.querySelector("canvas"); }
  function inGameMenu() { return !document.pointerLockElement; }
  function pin(el, props) { props.forEach(function (kv) { el.style.setProperty(kv[0], kv[1], "important"); }); }

  /* ------------------------------------------------------------------ client mods */
  var hud = null;
  var fx = { zoomHeld: false };
  var cleanups = {};

  function hudBox(id, corner) {
    if (!hud) {
      hud = document.createElement("div");
      pin(hud, [["position", "fixed"], ["inset", "0"], ["pointer-events", "none"], ["z-index", "2147482000"], ["margin", "0"], ["width", "auto"], ["height", "auto"]]);
      var r = hud.attachShadow({ mode: "open" });
      var st = document.createElement("style");
      st.textContent = ".w{position:absolute;font:700 14px ui-monospace,Menlo,Consolas,monospace;color:#fff;text-shadow:2px 2px 0 #3f3f3f;background:rgba(0,0,0,.38);padding:3px 7px;white-space:pre}" +
        ".tl{top:6px;left:6px}.tr{top:6px;right:6px}.bl{bottom:6px;left:6px}.br{bottom:6px;right:6px}" +
        ".k{display:grid;grid-template-columns:repeat(3,32px);gap:3px;padding:0;background:none;text-shadow:none}.k i{display:block;height:32px;line-height:32px;text-align:center;font-style:normal;background:rgba(0,0,0,.4);border:2px solid rgba(0,0,0,.6);color:#fff;font-size:12px}.k i.d{background:rgba(255,255,255,.75);color:#000}" +
        ".bar{position:fixed;left:0;right:0;height:11vh;background:#000}.bar.t{top:0}.bar.b{bottom:0}";
      r.appendChild(st);
      (document.body || document.documentElement).appendChild(hud);
    }
    var root = hud.shadowRoot, found = root.querySelector("[data-id='" + id + "']");
    if (found) return found;
    var el = h("div", "w " + (corner || "tl")); el.dataset.id = id; root.appendChild(el); return el;
  }
  function removeHud(id) { if (!hud) return; var e = hud.shadowRoot.querySelector("[data-id='" + id + "']"); if (e) e.remove(); }

  /* Built-in fallback effects, only when client-mods.js (window.achClient) is NOT on the page. (UIFIX) It used to run
     every 500 ms unconditionally and reset the canvas filter/transform to "none", wiping client-mods.js's own
     zoom / vibrance / colour filters; now it only writes when its own value changes. */
  var fxLast = "";
  function applyFx() {
    if (hasClient()) return;
    var c = gameCanvas(); if (!c) return;
    var f = [], t = "";
    if (store.on.bright) f.push("brightness(" + (store.opt.bright || 1.4) + ") contrast(1.05)");
    if (store.on.vibrance) f.push("saturate(" + (store.opt.vibrance || 1.5) + ")");
    if (store.on.zoom && fx.zoomHeld) t = "scale(" + (store.opt.zoom || 3) + ")";
    var key = f.join(" ") + "|" + t + "|" + !!store.on.zoom;
    if (key === fxLast && c.__achMm === key) return; fxLast = key; c.__achMm = key;
    if (key === "||false" && !c.style.filter && !c.style.transform) return;   // nothing on and nothing set: never touch the canvas
    c.style.setProperty("filter", f.join(" ") || "none");
    c.style.setProperty("transform", t || "none");
    c.style.setProperty("transform-origin", "center center");
    c.style.setProperty("transition", store.on.zoom ? "transform .12s" : "none");
  }

  var CLIENT_MODS = [
    { id: "fps", name: "FPS Counter", desc: "Shows your frames per second in the corner.",
      start: function () {
        var el = hudBox("fps", "tl"), n = 0, last = performance.now(), run = true;
        (function loop(t) { if (!run) return; n++; if (t - last >= 500) { el.textContent = "FPS: " + Math.round(n * 1000 / (t - last)); n = 0; last = t; } requestAnimationFrame(loop); })(last);
        return function () { run = false; removeHud("fps"); };
      } },
    { id: "cps", name: "CPS Counter", desc: "Clicks per second, left and right.",
      start: function () {
        var el = hudBox("cps", "tl"), L = [], R = [];
        el.style.top = "34px";
        function dn(e) { (e.button === 2 ? R : L).push(performance.now()); }
        window.addEventListener("mousedown", dn, true);
        var iv = setInterval(function () { var n = performance.now(); L = L.filter(function (x) { return n - x < 1000; }); R = R.filter(function (x) { return n - x < 1000; }); el.textContent = "CPS: " + L.length + " | " + R.length; }, 150);
        return function () { window.removeEventListener("mousedown", dn, true); clearInterval(iv); removeHud("cps"); };
      } },
    { id: "keys", name: "Keystrokes", desc: "Shows W A S D, space and mouse buttons as you press them.",
      start: function () {
        var el = hudBox("keys", "bl"); el.classList.add("k");
        var layout = [null, "KeyW", null, "KeyA", "KeyS", "KeyD", "LMB", "Space", "RMB"], label = { KeyW: "W", KeyA: "A", KeyS: "S", KeyD: "D", Space: "SP", LMB: "L", RMB: "R" }, cells = {};
        layout.forEach(function (k) { var i = h("i", "", k ? label[k] : ""); if (!k) i.style.visibility = "hidden"; el.appendChild(i); if (k) cells[k] = i; });
        function set(k, on) { if (cells[k]) cells[k].classList.toggle("d", on); }
        function kd(e) { set(e.code, true); } function ku(e) { set(e.code, false); }
        function md(e) { set(e.button === 2 ? "RMB" : "LMB", true); } function mu(e) { set(e.button === 2 ? "RMB" : "LMB", false); }
        window.addEventListener("keydown", kd, true); window.addEventListener("keyup", ku, true);
        window.addEventListener("mousedown", md, true); window.addEventListener("mouseup", mu, true);
        return function () { window.removeEventListener("keydown", kd, true); window.removeEventListener("keyup", ku, true); window.removeEventListener("mousedown", md, true); window.removeEventListener("mouseup", mu, true); removeHud("keys"); };
      } },
    { id: "clock", name: "Clock & Playtime", desc: "Real time and how long this session has run.",
      start: function () {
        var el = hudBox("clock", "tr"), t0 = Date.now();
        function tick() { var s = Math.floor((Date.now() - t0) / 1000), d = new Date(); el.textContent = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + "  ·  " + Math.floor(s / 60) + "m " + (s % 60) + "s"; }
        tick(); var iv = setInterval(tick, 1000);
        return function () { clearInterval(iv); removeHud("clock"); };
      } },
    { id: "zoom", name: "Zoom (hold C)", desc: "Hold C to zoom in on what you're looking at.", opts: [{ k: "zoom", label: "Zoom", min: 1.5, max: 6, step: 0.5, def: 3 }],
      start: function () {
        function kd(e) { if (e.code === "KeyC" && !e.repeat && !e.ctrlKey && !e.metaKey) { fx.zoomHeld = true; applyFx(); } }
        function ku(e) { if (e.code === "KeyC") { fx.zoomHeld = false; applyFx(); } }
        window.addEventListener("keydown", kd, true); window.addEventListener("keyup", ku, true);
        return function () { window.removeEventListener("keydown", kd, true); window.removeEventListener("keyup", ku, true); fx.zoomHeld = false; applyFx(); };
      } },
    { id: "bright", name: "Fullbright", desc: "Brightens the whole picture so caves and nights are easier to see.", opts: [{ k: "bright", label: "Brightness", min: 1, max: 2.2, step: 0.1, def: 1.4 }],
      start: function () { applyFx(); return function () { applyFx(); }; } },
    { id: "vibrance", name: "Vibrance", desc: "Richer colours.", opts: [{ k: "vibrance", label: "Vibrance", min: 1, max: 2.5, step: 0.1, def: 1.5 }],
      start: function () { applyFx(); return function () { applyFx(); }; } },
    { id: "cinema", name: "Cinematic Bars", desc: "Black bars top and bottom for screenshots and videos.",
      start: function () {
        var t = hudBox("bar-t", ""), b = hudBox("bar-b", ""); t.className = "bar t"; b.className = "bar b";
        return function () { removeHud("bar-t"); removeHud("bar-b"); };
      } }
  ];
  function modById(id) { return CLIENT_MODS.filter(function (m) { return m.id === id; })[0]; }
  /* window.achClient (client-mods.js) when present, else the built-in CLIENT_MODS above */
  function hasClient() { return !!(window.achClient && typeof window.achClient.defs === "function"); }
  function clientDefs() {
    if (hasClient()) { try { var d = window.achClient.defs(); if (Array.isArray(d)) return d; } catch (e) {} }
    return CLIENT_MODS.map(function (m) {
      return { id: m.id, name: m.name, desc: m.desc, group: "Client mods", builtin: true,
        options: (m.opts || []).map(function (o) { return { key: o.k, label: o.label, type: "number", min: o.min, max: o.max, step: o.step, def: o.def }; }) };
    });
  }
  function cdefById(id) { return clientDefs().filter(function (m) { return m.id === id; })[0]; }
  function cOn(id) {
    if (hasClient()) { try { return !!window.achClient.isOn(id); } catch (e) { return false; } }
    return !!store.on[id];
  }
  function cSet(id, on) {
    if (hasClient()) { try { if (!!window.achClient.isOn(id) !== !!on) window.achClient.toggle(id); } catch (e) {} return; }
    setMod(id, on);
  }
  function cGet(id, o) {
    if (hasClient()) { try { var v = window.achClient.get(id, o.key); return v == null ? o.def : v; } catch (e) { return o.def; } }
    return store.opt[o.key] != null ? store.opt[o.key] : o.def;
  }
  function cPut(id, o, v) {
    if (hasClient()) { try { window.achClient.set(id, o.key, v); } catch (e) {} return; }
    store.opt[o.key] = v; save(); applyFx();
  }
  function setMod(id, on) {
    var m = modById(id); if (!m) return;
    store.on[id] = !!on; save();
    if (cleanups[id]) { try { cleanups[id](); } catch (e) {} delete cleanups[id]; }
    if (on) { try { cleanups[id] = m.start() || null; } catch (e) { console.warn("[mods]", id, e); } }
    applyFx();
  }
  function optVal(o) { return store.opt[o.k] != null ? store.opt[o.k] : o.def; }


  /* ------------------------------------------------------------------ catalog + per-world mod sets */
  var MAN = null, manPromise = null;
  function cleanManifest(j) {
    var out = { version: 1, mods: [] }, seen = {};
    if (j && Array.isArray(j.mods)) j.mods.forEach(function (m) {
      if (!m || typeof m.id !== "string" || !ID_RE.test(m.id) || seen[m.id]) return;
      seen[m.id] = 1;
      out.mods.push({ id: m.id, name: String(m.name || m.id).slice(0, 60), description: String(m.description || "").slice(0, 400), version: String(m.version || ""),
        kind: /^(blocks|items|commands|rules|qol|mobs)$/.test(m.kind) ? m.kind : "qol", file: String(m.file || ""),
        needs: (Array.isArray(m.needs) ? m.needs : []).filter(function (x) { return typeof x === "string"; }), icon: String(m.icon || ""), iconUrl: typeof m.iconUrl === "string" ? m.iconUrl : "", versions: Array.isArray(m.versions) ? m.versions.filter(function (x) { return typeof x === "string"; }) : null,
        affectsWorld: !!m.affectsWorld, author: String(m.author || "") });
    });
    return out;
  }
  function manifestSync() {
    if (MAN) return MAN;
    if (window.__achManifest) { MAN = cleanManifest(window.__achManifest); return MAN; }
    try { var x = new XMLHttpRequest(); x.open("GET", MANIFEST_URL, false); x.send(null); if (x.status >= 200 && x.status < 300) MAN = cleanManifest(JSON.parse(x.responseText)); } catch (e) {}
    return MAN;
  }
  function catalog() {
    if (MAN) return Promise.resolve(MAN);
    if (window.__achManifest) { MAN = cleanManifest(window.__achManifest); return Promise.resolve(MAN); }
    if (!manPromise) manPromise = fetch(MANIFEST_URL, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (j) { MAN = cleanManifest(j); return MAN; }).catch(function () { MAN = { version: 1, mods: [], failed: true }; return MAN; });
    return manPromise;
  }
  function wmod(id) { var m = manifestSync(); return m ? m.mods.filter(function (x) { return x.id === id; })[0] : null; }
  /* topological closure over `needs`; unknown ids dropped */
  function resolveIds(ids) {
    var seen = {}, out = [];
    function visit(id, d) { var m = wmod(id); if (!m || seen[id] || d > 50) return; seen[id] = 1; m.needs.forEach(function (n) { visit(n, d + 1); }); out.push(id); }
    (ids || []).forEach(function (id) { visit(id, 0); });
    return out;
  }
  function sameSet(a, b) { if (a.length !== b.length) return false; var s = {}; a.forEach(function (x) { s[x] = 1; }); return b.every(function (x) { return s[x]; }); }
  function loadedMods() { return Array.isArray(window.__achLoadedMods) ? window.__achLoadedMods.slice() : []; }
  function worldMods(folder) {
    var w = Object.prototype.hasOwnProperty.call(state.worlds, folder) ? state.worlds[folder] : null;
    return (w ? w.ids : state.defaults).slice();
  }
  function setWorldMods(folder, ids, display) {
    var prev = Object.prototype.hasOwnProperty.call(state.worlds, folder) ? state.worlds[folder] : null;
    state.worlds[folder] = { ids: resolveIds(ids), display: String(display || (prev && prev.display) || folder) };
    save(); return state.worlds[folder].ids.slice();
  }
  function setDefaults(ids) { state.defaults = resolveIds(ids); save(); }
  /* ids that (transitively) need `id` within `ids` */
  function dependents(ids, id) {
    var out = {}, ch = true; out[id] = 1;
    while (ch) { ch = false; ids.forEach(function (x) { if (!out[x]) { var m = wmod(x); if (m && m.needs.some(function (n) { return out[n]; })) { out[x] = 1; ch = true; } } }); }
    delete out[id]; return Object.keys(out);
  }
  function addId(ids, id) { return resolveIds(ids.concat([id])); }
  function removeId(ids, id) { var d = dependents(ids, id); return ids.filter(function (x) { return x !== id && d.indexOf(x) < 0; }); }

  /* reload hand-off. Returns true when the loaded mods already match (game may proceed). */
  function ensureLoadedFor(folder, display, extra) {
    var need = resolveIds(worldMods(folder)), have = loadedMods();
    if (sameSet(need, have)) { ssSet(SS_GUARD, null); return true; }
    var g = ssGet(SS_GUARD), now = Date.now();
    if (g && g.folder === folder && now - g.t < 20000) { // we already reloaded for this world just now: don't loop
      ssSet(SS_GUARD, null);
      try { console.warn("[mods] could not load the expected mods for", folder, "; continuing without them"); } catch (e) {}
      return true;
    }
    ssSet(SS_GUARD, { folder: folder, t: now });
    var p = { folder: String(folder), display: String(display == null ? folder : display) };
    if (extra) for (var k in extra) p[k] = extra[k];
    ssSet(SS_PENDING, p);
    /* The game installs a "leave site?" prompt while a world runs; it would block our reload. */
    try { window.onbeforeunload = null; window.addEventListener("beforeunload", function (ev) { ev.stopImmediatePropagation(); }, true); } catch (e) {}
    try { location.reload(); } catch (e) {}
    return false;
  }
  function beforePlayWorld(folder, display, createJson) {
    /* The game's Java side sends world CREATION through this same call, with the creation
       settings as a JSON string. Treat that as "create": move the draft mod list onto the new
       world, and carry the settings through the reload so the game can create it identically. */
    if (createJson) {
      try {
        var cj = typeof createJson === "string" ? JSON.parse(createJson) : createJson;
        folder = String(folder);
        var dd = getDraft();
        if (dd) { setWorldMods(folder, dd, display); ssSet(SS_DRAFT, null); }
        return ensureLoadedFor(folder, display, { create: cj });
      } catch (e) { return true; }
    }
    try { folder = String(folder); if (display != null && Object.prototype.hasOwnProperty.call(state.worlds, folder)) { state.worlds[folder].display = String(display); save(); } return ensureLoadedFor(folder, display); }
    catch (e) { return true; }
  }
  function getDraft() { var d = ssGet(SS_DRAFT); return Array.isArray(d) ? d.filter(function (x) { return typeof x === "string"; }) : null; }
  function beforeCreateWorld(folder, display) {
    try {
      folder = String(folder);
      var d = getDraft();
      if (d) { setWorldMods(folder, d, display); ssSet(SS_DRAFT, null); }
      return ensureLoadedFor(folder, display, { create: true });
    } catch (e) { return true; }
  }
  function takePendingWorld() {
    try {
      var p = ssGet(SS_PENDING); ssSet(SS_PENDING, null);
      if (!p || typeof p.folder !== "string") return null;
      var out = { folder: p.folder, display: typeof p.display === "string" ? p.display : p.folder };
      if (p.create && typeof p.create === "object") out.create = p.create;
      return JSON.stringify(out);
    } catch (e) { return null; }
  }

  /* ------------------------------------------------------------------ share codes & requirements */
  function b64e(s) { return btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
  function b64d(s) { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "=" ; return decodeURIComponent(escape(atob(s))); }
  function shareWorldIds() { return ctx && ctx.folder && ctx.screen !== "create" ? worldMods(ctx.folder) : (ctx && ctx.screen === "create" ? (getDraft() || state.defaults) : state.defaults); }
  function currentSet() {
    return { v: 2, ver: VER, w: resolveIds(shareWorldIds()), m: clientDefs().filter(function (m) { return cOn(m.id); }).map(function (m) { return m.id; }),
      o: store.opt, p: packsHere().map(function (p) { return { id: p.id, t: String(p.title || p.id).slice(0, 30) }; }) };
  }
  function makeCode() { return b64e(JSON.stringify(currentSet())); }
  function parseCode(code) {
    try {
      var d = JSON.parse(b64d(String(code).trim()));
      if (!d || (d.v !== 1 && d.v !== 2) || !Array.isArray(d.m)) return null;
      d.m = d.m.filter(function (id) { return typeof id === "string" && !!cdefById(id); });
      d.w = (d.v === 2 && Array.isArray(d.w) ? d.w : []).filter(function (id) { return typeof id === "string" && ID_RE.test(id); }).slice(0, 64);
      d.p = (Array.isArray(d.p) ? d.p : []).filter(function (p) { return p && /^[A-Za-z0-9]{6,12}$/.test(p.id); }).slice(0, 12)
        .map(function (p) { return { id: p.id, t: String(p.t || p.id).slice(0, 60) }; });
      d.o = (d.o && typeof d.o === "object") ? d.o : {};
      return d;
    } catch (e) { return null; }
  }
  function inviteLink() { var u = new URL(location.href); u.searchParams.set("mods", makeCode()); u.hash = ""; return u.href; }
  /* world ids missing: not in the set loaded this page load (that is what actually runs) */
  function missing(set) {
    var have = loadedMods(), wm = resolveIds(set.w || []);
    return { mods: set.m.filter(function (id) { return !cOn(id); }),
      packs: set.p.filter(function (p) { return !store.packs.some(function (x) { return x.id === p.id; }); }),
      world: wm.filter(function (id) { return have.indexOf(id) < 0; }),
      unknown: (set.w || []).filter(function (id) { return !wmod(id); }) };
  }
  function anyMissing(m) { return m.mods.length || m.packs.length || m.world.length; }
  function applySet(set, packsToo, scopeIds, done) {
    set.m.forEach(function (id) { cSet(id, true); });
    Object.keys(set.o).forEach(function (k) { var n = Number(set.o[k]); if (isFinite(n) && n >= 0 && n <= 10) store.opt[k] = n; });
    if (set.w && set.w.length) {
      if (scopeIds && scopeIds.set) scopeIds.set(resolveIds(scopeIds.get().concat(set.w))); else setDefaults(state.defaults.concat(set.w));
    }
    save(); applyFx();
    var miss = missing(set).packs;
    if (!packsToo || !miss.length) { if (done) done(); return; }
    var left = miss.length;
    miss.forEach(function (p) { installPack({ id: p.id, title: p.t }, function () { if (--left === 0 && done) done(); }); });
  }

  /* server rules */
  var RULES = [];
  fetch(new URL("server-mods.json", BASE.replace(/mods\/$/, "")).href, { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) { if (j && Array.isArray(j.rules)) RULES = j.rules; }).catch(function () {});
  function ruleFor(url) {
    var host = ""; try { host = new URL(url).host; } catch (e) { return null; }
    for (var i = 0; i < RULES.length; i++) if (RULES[i].match && host === RULES[i].match) return RULES[i];
    return null;
  }
  function ruleSet(r) { return { v: 2, m: (r.requireMods || []).filter(cdefById), w: (r.requireWorldMods || []).filter(function (x) { return typeof x === "string" && ID_RE.test(x); }), p: (r.requirePacks || []).map(function (id) { return { id: id, t: id }; }), o: {} }; }
  window.__achRules = function (r) { RULES = r; }; // test hook

  /* Refuse connections to servers that require mods the player hasn't added/loaded. */
  (function () {
    var NativeWS = window.WebSocket;
    if (!NativeWS) return;
    function GuardedWS(url, protocols) {
      var rule = ruleFor(url);
      if (rule) {
        var need = ruleSet(rule), miss = missing(need);
        if (anyMissing(miss)) {
          setTimeout(function () { openRequired(need, rule.name || rule.match, false); }, 0);
          throw new DOMException("This server requires mods. Add them in the Mods menu, then join again.", "SecurityError");
        }
      }
      return protocols === undefined ? new NativeWS(url) : new NativeWS(url, protocols);
    }
    GuardedWS.prototype = NativeWS.prototype;
    ["CONNECTING", "OPEN", "CLOSING", "CLOSED"].forEach(function (k) { GuardedWS[k] = NativeWS[k]; });
    window.WebSocket = GuardedWS;
  })();

  /* ------------------------------------------------------------------ file-chooser bridge (resource packs) */
  var queue = [];
  var nativeClick = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () {
    if (this.type === "file" && queue.length && /zip/i.test(this.accept || "")) {
      var f = queue.shift(), el = this;
      try {
        var dt = new DataTransfer(); dt.items.add(f); el.files = dt.files;
        setTimeout(function () { el.dispatchEvent(new Event("change", { bubbles: true })); }, 80);
        toast("Added " + f.name + " to the game." + (queue.length ? " " + queue.length + " more waiting: press " + OPENBTN + " again." : " Select it in the list to turn it on."));
      } catch (e) { queue.unshift(f); return nativeClick.apply(this, arguments); }
      render(); return;
    }
    return nativeClick.apply(this, arguments);
  };

  function hasPacks() { return !!(window.achPacks && typeof window.achPacks.list === "function"); }
  /* Packs are remembered per game version: rec.gv = Minecraft versions the pack supports (from Modrinth).
     Only packs that support THIS client's version are listed, shared or re-installed here. */
  function packFits(p) { return !p || !Array.isArray(p.gv) ? true : p.gv.some(function (v) { return MR_VERS.indexOf(v) >= 0; }); }
  function packsHere() { return store.packs.filter(packFits); }
  var gvBusy = false;
  function checkPackVersions() {
    if (gvBusy) return; var need = store.packs.filter(function (p) { return p && p.id && !Array.isArray(p.gv); });
    if (!need.length) return; gvBusy = true;
    fetch(API + "/projects?ids=" + encodeURIComponent(JSON.stringify(need.map(function (p) { return p.id; }))))
      .then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (arr) { (arr || []).forEach(function (pr) { store.packs.forEach(function (p) { if (p.id === pr.id && Array.isArray(pr.game_versions)) p.gv = pr.game_versions; }); }); save(); if (open) render(); })
      .catch(function () {}).then(function () { gvBusy = false; });
  }
  setTimeout(checkPackVersions, 1500);
  function installPack(proj, cb) {
    var id = proj.project_id || proj.id;
    var u = API + "/project/" + encodeURIComponent(id) + "/version?game_versions=" + encodeURIComponent(JSON.stringify(MR_VERS));
    fetch(u).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (vs) {
      var file = null;
      /* newest version made for exactly this game version first, then the newest one for a compatible version (FX) */
      vs = (Array.isArray(vs) ? vs : []).slice().sort(function (a, b) { return ((b.game_versions || []).indexOf(VER) >= 0) - ((a.game_versions || []).indexOf(VER) >= 0); });
      for (var i = 0; i < vs.length && !file; i++) { var fl = (vs[i].files || []).filter(function (x) { return /\.zip$/i.test(x.filename || ""); }); file = fl.filter(function (x) { return x.primary; })[0] || fl[0]; }
      var url = file && cdn(file.url);
      if (!url || !/\.zip$/i.test(file.filename)) throw new Error("No zip for " + VER + ".");
      if (file.size > MAX_MB * 1048576) throw new Error(proj.title + " is " + mb(file.size) + ". Over " + MAX_MB + " MB can freeze the browser.");
      return fetch(url).then(function (r) { if (!r.ok) throw 0; return r.blob(); }).then(function (b) {
        var fname = file.filename.replace(/[^\w .()+\-]/g, "_");
        var rec = store.packs.filter(function (x) { return x.id === id; })[0];
        if (!rec) { rec = { id: id, title: proj.title, slug: proj.slug || "", icon: proj.icon_url || proj.icon || "" }; store.packs.push(rec); }
        rec.file = fname;
        if (Array.isArray(proj.versions)) rec.gv = proj.versions.slice(); else if (!Array.isArray(rec.gv)) rec.gv = [VER]; else if (rec.gv.indexOf(VER) < 0) rec.gv.push(VER);
        setTimeout(checkPackVersions, 500);
        if (hasPacks() && typeof window.achPacks.add === "function") {
          return Promise.resolve(window.achPacks.add(b, fname)).then(function () {
            save(); toast(proj.title + " was added to the game. Enable it in the pack list.");
          });
        }
        queue.push(new File([b], fname, { type: "application/zip" }));
        save(); toast(proj.title + " is ready. In the game press " + OPENBTN + " (Options > Resource Packs).");
      });
    }).catch(function (e) { toast((e && e.message) || "Download failed. Check your connection.", true); })
      .then(function () { render(); if (cb) cb(); });
  }

  /* ==================================================================================================
   * UI2: Minecraft GUI kit (window.achUI) + the Mods hub screens.
   * Units: the .root element has font-size = 1 GUI pixel (in CSS px), so every size below is "Nem" = N GUI px.
   * GUI pixel = integer number of DEVICE pixels (scale `GS`), chosen from the real viewport size and
   * devicePixelRatio (like ScaledResolution), so the game textures and the bitmap font stay crisp.
   * Text elements (.t) use font-size 8em (= 8 GUI px, one font pixel = one GUI px); inside a .t, 1em = 8 GUI px.
   * Rendering is textContent only.
   * ================================================================================================== */
  var FW = [4,2,5,6,6,6,6,3,5,5,5,6,2,6,2,6,6,6,6,6,6,6,6,6,6,6,2,2,5,6,5,6,7,6,6,6,6,6,6,6,6,4,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,4,6,4,6,6,3,6,6,6,6,6,5,6,6,2,6,5,3,6,6,6,6,6,6,6,4,6,6,6,6,6,6,5,2,5,7,6,6,6,6,6,6,6,6,6,6,6,6,4,6,3,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,4,6,6,3,6,6,6,6,6,6,6,7,6,6,6,2,6,6,8,9,9,6,6,6,8,8,6,8,8,8,8,8,6,6,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,6,9,9,9,5,9,9,8,7,7,8,7,8,8,8,7,8,8,7,9,9,6,7,7,7,7,7,9,6,7,8,7,6,6,9,7,6,7,4]; // advance widths of ascii.png glyphs 32..255 (FontRenderer: rightmost lit column + 2)
  var HI = "\u00c7\u00fc\u00e9\u00e2\u00e4\u00e0\u00e5\u00e7\u00ea\u00eb\u00e8\u00ef\u00ee\u00ec\u00c4\u00c5\u00c9\u00e6\u00c6\u00f4\u00f6\u00f2\u00fb\u00f9\u00ff\u00d6\u00dc\u00f8\u00a3\u00d8\u00d7\u0192\u00e1\u00ed\u00f3\u00fa\u00f1\u00d1\u00aa\u00ba\u00bf\u00ae\u00ac\u00bd\u00bc\u00a1\u00ab\u00bb\u2591\u2592\u2593\u2502\u2524\u2561\u2562\u2556\u2555\u2563\u2551\u2557\u255d\u255c\u255b\u2510\u2514\u2534\u252c\u251c\u2500\u253c\u255e\u255f\u255a\u2554\u2569\u2566\u2560\u2550\u256c\u2567\u2568\u2564\u2565\u2559\u2558\u2552\u2553\u256b\u256a\u2518\u250c\u2588\u2584\u258c\u2590\u2580\u03b1\u03b2\u0393\u03c0\u03a3\u03c3\u03bc\u03c4\u03a6\u0398\u03a9\u03b4\u221e\u2205\u2208\u2229\u2261\u00b1\u2265\u2264\u2320\u2321\u00f7\u2248\u00b0\u2219\u00b7\u221a\u207f\u00b2\u25a0\u00a0";
  var CWM = (function () {
    var m = {}, i;
    for (i = 32; i < 127; i++) m[String.fromCharCode(i)] = FW[i - 32];
    for (i = 0; i < HI.length; i++) m[HI.charAt(i)] = FW[128 + i - 32];
    m["\u00a0"] = 4; m["\u2026"] = 6; m["\u2018"] = m["\u2019"] = m["'"]; m["\u201c"] = m["\u201d"] = m["\""]; m["\u2013"] = m["\u2014"] = m["-"]; m["\u2022"] = m["\u2219"];
    return m;
  })();
  var mctx = null, mcache = {};
  /* width of one character in GUI px: table for the bitmap font, canvas measurement for fallback-font characters */
  function cwc(ch) {
    var w = CWM[ch]; if (w != null) return w;
    if (mcache[ch] != null) return mcache[ch];
    try { if (!mctx) mctx = document.createElement("canvas").getContext("2d"); mctx.font = "8px ACHMC, " + FALLBACK; w = Math.ceil(mctx.measureText(ch).width) || 8; } catch (e) { w = 8; }
    if (fontReady) mcache[ch] = w;
    return w;
  }
  var FALLBACK = "\"Noto Sans\", \"Segoe UI\", \"DejaVu Sans\", Arial, sans-serif";
  var COL = ["000000", "0000AA", "00AA00", "00AAAA", "AA0000", "AA00AA", "FFAA00", "AAAAAA", "555555", "5555FF", "55FF55", "55FFFF", "FF5555", "FF55FF", "FFFF55", "FFFFFF"];
  function shadowOf(hex) { var n = parseInt(hex, 16); n = (n & 0xFCFCFC) >> 2; return "#" + ("000000" + n.toString(16)).slice(-6); }
  function norm(s) { return String(s == null ? "" : s).replace(/[\r\n\t]+/g, " "); }
  /* split a \u00a7-coded string into runs {t,c,b,i,u,s}; c null = default colour */
  function runs(str) {
    str = norm(str);
    var out = [], c = null, b = 0, it = 0, u = 0, s = 0, buf = "";
    function flush() { if (buf) { out.push({ t: buf, c: c, b: b, i: it, u: u, s: s }); buf = ""; } }
    for (var k = 0; k < str.length; k++) {
      var ch = str.charAt(k);
      if (ch === "\u00a7" && k + 1 < str.length) {
        var code = str.charAt(++k).toLowerCase(), ci = "0123456789abcdef".indexOf(code);
        flush();
        if (ci >= 0) { c = COL[ci]; b = it = u = s = 0; }
        else if (code === "l") b = 1; else if (code === "m") s = 1; else if (code === "n") u = 1; else if (code === "o") it = 1;
        else if (code === "r") { c = null; b = it = u = s = 0; }
        continue;
      }
      buf += ch;
    }
    flush(); return out;
  }
  /* string width in GUI px (like FontRenderer.getStringWidth, bold = +1 per char) */
  function sw(str) {
    var w = 0;
    runs(str).forEach(function (r) { Array.from(r.t).forEach(function (ch) { w += cwc(ch) + (r.b ? 1 : 0); }); });
    return w;
  }
  function strip(str) { return norm(str).replace(/\u00a7./g, ""); }
  /* shorten to maxW GUI px with "..." (keeps colour codes) */
  function trimW(str, maxW) {
    str = norm(str);
    if (sw(str) <= maxW) return str;
    var chars = Array.from(str), n = chars.length;
    while (n > 0 && sw(chars.slice(0, n).join("") + "...") > maxW) n--;
    return chars.slice(0, n).join("").replace(/\u00a7$/, "") + "...";
  }
  function fill(el, str, base) {
    el.textContent = "";
    if (base) { el.style.setProperty("--c", "#" + base); el.style.setProperty("--sh", shadowOf(base)); }
    var rs = runs(str);
    if (rs.length === 1 && rs[0].c == null && !rs[0].b && !rs[0].i && !rs[0].u && !rs[0].s) { el.textContent = rs[0].t; return el; }
    rs.forEach(function (r) {
      var sp = document.createElement("span"); sp.textContent = r.t;
      var st = sp.style;
      if (r.c) { st.setProperty("--c", "#" + r.c); st.setProperty("--sh", shadowOf(r.c)); st.color = "#" + r.c; }
      if (r.b) sp.className = "bo";
      if (r.i) st.fontStyle = "italic";
      if (r.u || r.s) st.textDecoration = (r.u ? "underline " : "") + (r.s ? "line-through" : "");
      el.appendChild(sp);
    });
    return el;
  }
  /* text element; cls: "one" (single line, ellipsis), "wrap" (paragraph), "c" (centered) */
  function T(str, cls, color) { var d = h("div", "t" + (cls ? " " + cls : "")); fill(d, str, color); return d; }
  function em(n) { return n + "em"; }
  function safeCssUrl(u) { return "url(\"" + String(u).replace(/["\\\n\r]/g, "") + "\")"; }

  /* ---------------------------------------------------------------- scale + viewport */
  var SC = 1, GS = 1, DPR = 1, Wg = 320, Hg = 240, SAFE = { t: 0, r: 0, b: 0, l: 0 }, SG = { t: 0, r: 0, b: 0, l: 0 }, VP = { x: 0, y: 0, w: 320, h: 240, z: 1 };
  var COARSE = false, FIT = 0, fontReady = false;
  var LS_UI = "achUI.size";
  var sizePref = (function () { try { var v = parseInt(localStorage.getItem(LS_UI) || "0", 10); return v >= -2 && v <= 2 ? v : 0; } catch (e) { return 0; } })();
  function forcedScale() { var f = Number(new URLSearchParams(location.search).get("guiscale")) || Number(window.__achGuiScale) || 0; return f >= 1 && f <= 16 ? Math.floor(f) : 0; }
  function mq(q) { try { return !!(window.matchMedia && window.matchMedia(q).matches); } catch (e) { return false; } }
  function vpRect() {
    var vv = window.visualViewport;
    if (vv && vv.width > 0 && vv.height > 0) return { x: vv.offsetLeft || 0, y: vv.offsetTop || 0, w: vv.width, h: vv.height, z: vv.scale || 1 };
    var de = document.documentElement;
    return { x: 0, y: 0, w: window.innerWidth || (de && de.clientWidth) || 320, h: window.innerHeight || (de && de.clientHeight) || 240, z: 1 };
  }
  function readSafe() {
    try {
      var cs = getComputedStyle(probe);
      SAFE = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
    } catch (e) { SAFE = { t: 0, r: 0, b: 0, l: 0 }; }
  }
  function computeScale() {
    VP = vpRect(); DPR = ((window.__achRealDPR ? window.__achRealDPR() : window.devicePixelRatio) || 1) * (VP.z || 1);
    COARSE = mq("(pointer: coarse)");
    readSafe();
    var aw = Math.max(1, VP.w - SAFE.l - SAFE.r), ah = Math.max(1, VP.h - SAFE.t - SAFE.b);
    var Wd = aw * DPR, Hd = ah * DPR, minW = COARSE ? 200 : 320, minH = COARSE ? 200 : 240, s = 1;
    while (s < 24 && Wd / (s + 1) >= minW && Hd / (s + 1) >= minH && !(COARSE && (s + 1) / DPR > 2.25)) s++; // touch: buttons ~33-45 CSS px tall, not bigger
    if (!COARSE && s > 2 && Hd / s < 256 && (s - 1) / DPR >= 2) s--;              // a little more room for lists on 720p-ish screens
    if (s / DPR < 1.5) while (Wd / (s + 1) >= 300 && Hd / (s + 1) >= 170 && (s + 1) / DPR <= 2) s++; // tiny windows/iframes: keep text readable
    s += sizePref;                                                                 // user "Hub size" setting
    while (s > 1 && (Wd / s < 160 || Hd / s < 120)) s--;
    s = Math.max(1, s - FIT);                                                      // content didn't fit: step down
    var f = forcedScale(); if (f) s = f;
    GS = s; SC = s / DPR;
    SG = { t: Math.ceil(SAFE.t / SC), r: Math.ceil(SAFE.r / SC), b: Math.ceil(SAFE.b / SC), l: Math.ceil(SAFE.l / SC) };
    Wg = Math.max(100, Math.floor(VP.w / SC) - SG.l - SG.r); Hg = Math.max(80, Math.floor(VP.h / SC) - SG.t - SG.b);
    window.__achGuiInfo = { scale: s, dpr: DPR, cssPerGuiPx: SC, w: Wg, h: Hg, coarse: COARSE, safe: SG };
  }

  /* ---------------------------------------------------------------- DOM roots */
  var host = document.createElement("div");
  host.id = "ach-mods-host";
  pin(host, [["position", "fixed"], ["inset", "0"], ["pointer-events", "none"], ["z-index", "2147483647"], ["margin", "0"], ["padding", "0"], ["border", "0"], ["width", "auto"], ["height", "auto"], ["display", "block"], ["transform", "none"], ["filter", "none"], ["opacity", "1"], ["visibility", "visible"]]);
  var root = host.attachShadow({ mode: "open" });
  var cssEl = document.createElement("style"); root.appendChild(cssEl);
  var rootEl = h("div", "root"), layerScr = h("div", "lyr"), layerTop = h("div", "lyr ly2"), probe = h("div", "probe");
  rootEl.appendChild(layerScr); rootEl.appendChild(layerTop); root.appendChild(probe); root.appendChild(rootEl);

  var P = function (f) { return safeCssUrl(UI_BASE + f); };
  function sheet() {
    var DIRT = P("options_background.png");
    return [
      ":host{all:initial}",
      "*{box-sizing:border-box}",
      ".probe{position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)}",
      ".root{position:fixed;left:0;top:0;width:100vw;height:100vh;margin:0;padding:0;overflow:hidden;font-size:1px;line-height:1;pointer-events:none;color:#fff;cursor:default;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;-webkit-touch-callout:none;-webkit-text-size-adjust:none;text-size-adjust:none;image-rendering:pixelated;font-kerning:none;font-synthesis:none;text-rendering:optimizeSpeed;-webkit-font-smoothing:none}",
      ".lyr{position:absolute;inset:0;pointer-events:none}",
      ".scr{position:absolute;inset:0;pointer-events:auto;touch-action:manipulation;animation:achIn .12s ease-out}",
      ".scr.under{visibility:hidden}",
      "@keyframes achIn{from{opacity:0}to{opacity:1}}",
      ".bg{position:absolute;inset:0;background:linear-gradient(rgba(0,0,0,.75),rgba(0,0,0,.75))," + DIRT + " 0 0/32em 32em;image-rendering:pixelated}",
      ".bg.dim{background:linear-gradient(rgba(16,16,16,.753),rgba(16,16,16,.816))}",
      ".frm{position:absolute;display:flex;flex-direction:column;overflow:hidden}",
      ".hd{flex:none;display:flex;flex-direction:column;align-items:center;padding-top:6em}",
      ".hd.cmp{padding-top:3em}",
      ".ttl{height:10em;max-width:100%;display:flex;justify-content:center}",
      ".ext{display:flex;flex-direction:column;align-items:center;width:100%}",
      ".ext>*{margin-top:4em}",
      ".bd{flex:1 1 auto;min-height:0;display:flex;position:relative;margin-top:6em}",
      ".ft{flex:none;display:flex;flex-direction:column;align-items:center;padding:4em 0 5em}",
      ".ft>*{margin-top:4em}.ft>:first-child{margin-top:0}.ft:empty{display:none}",
      ".tb{display:flex;justify-content:center;flex:none;gap:4em;max-width:100%}",
      ".tb.tabs{gap:2em}",
      /* text */
      ".t{font-family:ACHMC," + FALLBACK + ";font-size:8em;line-height:1.25;height:1.25em;white-space:pre;color:var(--c,#fff);text-shadow:.125em .125em 0 var(--sh,#3f3f3f);font-weight:400;letter-spacing:0;-webkit-font-smoothing:none;font-smooth:never;font-synthesis:none;font-variant-ligatures:none}",
      ".t span{text-shadow:.125em .125em 0 var(--sh,#3f3f3f)}",
      ".t .bo{letter-spacing:.125em;text-shadow:.125em 0 0 currentColor,.25em .125em 0 var(--sh,#3f3f3f),.125em .125em 0 var(--sh,#3f3f3f)}",
      ".t.one{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis}",
      ".t.wrap{display:block;height:auto;white-space:pre-wrap;overflow-wrap:anywhere;word-break:normal}",
      ".t.c{text-align:center}",
      ".t.sel{-webkit-user-select:text;user-select:text;cursor:text}",
      ".p{flex:none;margin:0 0 6em}.t.p{margin:0 0 .75em}",
      /* buttons (vanilla 200x20 texture drawn as left half + right half, so any width 1..400 is pixel exact) */
      ".b,.sl{position:relative;display:block;flex:none;height:20em;max-width:400em;padding:0;margin:0;border:0;background:none;font:inherit;color:inherit;outline:none;--y:0em;cursor:default;-webkit-appearance:none;appearance:none;touch-action:manipulation}",
      ".b::before,.b::after,.sl::before,.sl::after{content:'';position:absolute;top:0;height:20em;background-image:" + P("button.png") + ";background-size:200em 60em;background-repeat:no-repeat;image-rendering:pixelated;pointer-events:none}",
      ".b::before,.sl::before{left:0;width:100%;max-width:200em;background-position:left 0 top var(--y)}",
      ".b::after,.sl::after{right:0;width:50%;background-position:right 0 top var(--y)}",
      ".b .lb,.sl .lb{position:absolute;left:0;right:0;top:.625em;text-align:center;overflow:hidden;--c:#e0e0e0;--sh:#383838;z-index:1;pointer-events:none}",
      "@media (hover:hover){.b:hover:not(:disabled):not([aria-selected=true]){--y:-20em}.b:hover:not(:disabled):not([aria-selected=true]) .lb,.sl:hover .lb{--c:#ffffa0;--sh:#3f3f28}}",
      ".b:focus-visible:not(:disabled){--y:-20em}.b:focus-visible .lb,.sl:focus-visible .lb{--c:#ffffa0;--sh:#3f3f28}",
      ".b:active:not(:disabled)::before,.b:active:not(:disabled)::after{filter:brightness(.82)}",
      ".b:active:not(:disabled) .lb{top:.75em}",
      ".b:disabled,.b[aria-selected=true]{--y:-40em}.b:disabled .lb,.b[aria-selected=true] .lb{--c:#a0a0a0;--sh:#282828}",
      ".b.sq .lb{top:.625em}",
      /* slider: track = disabled button, handle = 8x20 */
      ".sl{--y:-40em;touch-action:none}",
      ".sl .hd8{position:absolute;top:0;width:8em;height:20em;z-index:1;pointer-events:none}",
      ".sl .hd8 i{position:absolute;top:0;width:4em;height:20em;background-image:" + P("button.png") + ";background-size:200em 60em;background-repeat:no-repeat}",
      ".sl .hd8 .h1{left:0;background-position:0 0}.sl .hd8 .h2{left:4em;background-position:-196em 0}",
      "@media (hover:hover){.sl:hover .hd8 .h1{background-position:0 -20em}.sl:hover .hd8 .h2{background-position:-196em -20em}}",
      ".sl:focus-visible .hd8 .h1{background-position:0 -20em}.sl:focus-visible .hd8 .h2{background-position:-196em -20em}",
      ".sl .lb{z-index:2}",
      /* text field */
      ".tf{position:relative;flex:none;height:20em;background:#000;border:1em solid #a0a0a0}",
      ".tf:focus-within{border-color:#fff}",
      ".tf input{position:absolute;left:0;top:0;width:100%;height:100%;margin:0;background:none;border:0;outline:0;border-radius:0;font-family:ACHMC," + FALLBACK + ";font-size:8em;line-height:1;padding:0 .375em;color:#e0e0e0;text-shadow:.125em .125em 0 #383838;caret-color:transparent;-webkit-font-smoothing:none;-webkit-user-select:text;user-select:text;-webkit-appearance:none;appearance:none}",
      ".tf input::selection{background:#0000ff;color:#fff;text-shadow:none}",
      ".tf input::placeholder{color:#707070;text-shadow:.125em .125em 0 #1c1c1c;opacity:1}",
      ".cur{position:absolute;top:4em;left:0;display:none;pointer-events:none;animation:achBlink 1s steps(1) infinite}",
      ".tf:focus-within .cur.on{display:block}",
      ".cur .t{--c:#e0e0e0;--sh:#383838}",
      ".cur.bar{width:1em;height:10em;top:3em;background:#d0d0d0}",
      "@keyframes achBlink{0%{opacity:1}50%{opacity:0}}",
      /* lists (GuiSlot): darker dirt that scrolls with the content, 4 px shade at the edges, vanilla scrollbar */
      ".lst{position:relative;flex:1 1 auto;min-width:0;min-height:0;overflow:hidden}",
      ".lst::before,.lst::after{content:'';position:absolute;left:0;right:0;height:4em;z-index:3;pointer-events:none}",
      ".lst::before{top:0;background:linear-gradient(#000,rgba(0,0,0,0))}.lst::after{bottom:0;background:linear-gradient(rgba(0,0,0,0),#000)}",
      ".sc{position:absolute;inset:0;overflow-x:hidden;overflow-y:auto;scrollbar-width:none;-ms-overflow-style:none;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y;outline:none;background:linear-gradient(rgba(0,0,0,.875),rgba(0,0,0,.875))," + DIRT + " 0 0/32em 32em;background-attachment:local,local}",
      ".sc::-webkit-scrollbar{display:none;width:0;height:0}",
      ".col{position:relative;padding:4em 0 6em}",
      ".sb{position:absolute;top:0;bottom:0;width:6em;background:#000;z-index:4;display:none;touch-action:none}",
      ".sb.on{display:block}",
      ".sb i{position:absolute;left:0;top:0;width:6em;background:#c0c0c0;box-shadow:inset -1em -1em 0 #808080}",
      ".lh{position:sticky;top:0;z-index:2;height:16em;padding-top:4em;display:flex;justify-content:center;background:linear-gradient(rgba(10,7,5,.97) 70%,rgba(10,7,5,0))}",
      ".sp6{height:6em}",
      /* rows */
      ".row{position:relative;height:36em;display:flex;align-items:center;padding:0 2em;isolation:isolate}",
      ".row::before{content:'';position:absolute;inset:0;z-index:-1;border:1em solid transparent;pointer-events:none}",
      "@media (hover:hover){.row:hover::before{background:rgba(255,255,255,.045)}}",
      ".row.sel::before{border-color:#808080;background:#000}",
      ".lst.foc .row.sel::before{border-color:#fff}",
      ".vb{position:relative}.vb>.row{position:absolute;left:0;right:0}",
      ".rtx{flex:1 1 auto;min-width:0;margin-left:3em;display:flex;flex-direction:column;height:32em;justify-content:space-between;padding-top:1em}",
      ".rnl{display:flex;align-items:center;min-width:0;height:10em}",
      ".rnl>.t{flex:0 1 auto}",
      ".row>.b{margin-left:4em}",
      ".tag{flex:none;margin-left:4em;height:10em;padding:0 2em;border:1em solid var(--tb,#555);background:rgba(0,0,0,.55);display:flex;align-items:center}",
      ".tag .t{line-height:1;height:1em}",
      /* icons: 32x32; mod icons sit in an inventory slot */
      ".ic{position:relative;flex:none;width:32em;height:32em;image-rendering:pixelated}",
      ".ic .im{position:absolute;inset:0;background-size:100% 100%;background-repeat:no-repeat;image-rendering:pixelated}",
      ".ic.slot{background:#8b8b8b;box-shadow:inset 1em 1em 0 #373737,inset -1em -1em 0 #fff}",
      ".ic.slot .im{inset:0}",
      ".ic.ltr{background:" + P("stone.png") + " 0 0/32em 32em;box-shadow:inset 1em 1em 0 #373737,inset -1em -1em 0 #a8a8a8;display:flex;align-items:center;justify-content:center}",
      ".ic.ltr .t{padding-left:.125em}",
      ".ic .ov{position:absolute;inset:0;display:none;background:rgba(144,144,144,.63)}",
      "@media (hover:hover){.row:hover .ic .ov{display:block}}",
      ".ov .zn{position:absolute;overflow:hidden}.ov .ar{position:absolute;width:32em;height:32em;background-image:" + P("resource_packs.png") + ";background-size:256em 256em;background-repeat:no-repeat;pointer-events:none}",
      ".ov .zn:hover .ar{background-position-y:-32em!important}",
      /* details pane */
      ".det{flex:none;position:relative;display:flex;flex-direction:column;border-left:1em solid #000}",
      ".dh{display:flex;align-items:center;margin-bottom:6em}",
      ".dh .dtx{margin-left:6em;min-width:0;flex:1}",
      ".kv{margin:0 0 4em}",
      ".warn{border:1em solid #aa0000;background:rgba(80,0,0,.55);padding:3em 4em 2em;margin:2em 0 6em}",
      ".empty{display:flex;flex-direction:column;align-items:center;padding:14em 6em 8em;gap:8em}",
      /* client settings grid (Video Settings style) */
      ".grid{display:grid;gap:4em;justify-content:center;margin:0 auto 8em}",
      ".cell{display:flex;gap:4em}",
      ".gh{display:flex;justify-content:center;margin:6em 0 6em}",
      ".info{height:20em;overflow:hidden;display:flex;flex-direction:column;justify-content:center}",
      ".sws{display:flex;flex-wrap:wrap;gap:0;align-items:center}",
      ".sw{width:12em;height:12em;border:1em solid #000;flex:none;outline:none}",
      ".sw.on{border-color:#fff}.sw:focus-visible{border-color:#ffffa0}",
      "@media (hover:hover){.sw:hover{border-color:#a0a0a0}}",
      ".box{background:#000;border:1em solid #a0a0a0;padding:2em 3em}",
      ".frow{display:flex;gap:4em;margin:0 0 6em}",
      /* spinner: vanilla LAN-scan "O o o" */
      ".spin::after{content:'O o o';animation:achSpin 1.2s steps(1) infinite}",
      "@keyframes achSpin{0%{content:'O o o'}25%{content:'o O o'}50%{content:'o o O'}75%{content:'o O o'}}",
      /* tooltip (vanilla: #100010 f0 + purple 1 px gradient frame) */
      ".tip{position:absolute;z-index:60;display:none;pointer-events:none;padding:3em 3em 2em;background:rgba(16,0,16,.94);border:1em solid;border-image:linear-gradient(rgba(80,0,255,.31),rgba(40,0,127,.31)) 1;box-shadow:0 0 0 1em rgba(16,0,16,.94)}",
      ".tip .t{line-height:1.25}",
      ".tip .t:first-child{margin-bottom:.25em}",
      /* toast = vanilla achievement popup frame */
      ".toasts{position:absolute;display:flex;flex-direction:column;align-items:flex-end;gap:2em;pointer-events:none;z-index:70}",
      ".toast{border:4em solid transparent;border-image:" + P("toast.png") + " 4 fill/4em stretch;padding:2em 3em 2em;image-rendering:pixelated;animation:achToast .25s ease-out}",
      ".toast .t+.t{margin-top:0}",
      "@keyframes achToast{from{transform:translateX(110%)}to{transform:none}}",
      ".launch{position:absolute;pointer-events:auto}",
      "@media (prefers-reduced-motion:reduce){.scr,.toast{animation:none}.cur{animation:none}.spin::after{animation:none;content:'Loading...'}}"
    ].join("\n");
  }

  /* ---------------------------------------------------------------- widgets */
  /* button. o: {w, disabled, fid, tip, cls, sel} */
  function Btn(label, fn, o) {
    o = o || {};
    var w = Math.max(8, Math.round(o.w || Math.max(40, sw(label) + 16)));
    var b = h("button", "b" + (o.cls ? " " + o.cls : "")); b.type = "button"; b.style.width = em(w); b._w = w;
    var lb = h("div", "t lb"); b.appendChild(lb);
    b.setLabel = function (l) {
      var t = trimW(l, w - 6); fill(lb, t, o.color || null);
      lb.style.paddingRight = (w - sw(t)) % 2 ? ".125em" : "0"; // keep the label on whole GUI pixels (vanilla floors the x)
      b._tip = t !== norm(l) ? [l] : (o.tip || null);
      b.setAttribute("aria-label", strip(l));
    };
    b.setLabel(label);
    b.dataset.fid = o.fid || ("b:" + strip(label));
    if (o.disabled) b.disabled = true;
    if (o.sel) b.setAttribute("aria-selected", "true");
    if (o.info) b._info = o.info;
    b.addEventListener("click", function (e) { if (b.disabled) return; e.stopPropagation(); hideTip(); if (fn) fn(b, e); });
    return b;
  }
  /* cycle button "Label: value" (right click / Shift = back) */
  function Cycle(label, vals, get, set, o) {
    o = o || {};
    function text() { var v = get(); var p = vals.filter(function (x) { return x[0] === v; })[0]; return (label ? label + ": " : "") + (p ? p[1] : String(v)); }
    var b = Btn(text(), function (bb, e) {
      var i = 0; vals.forEach(function (p, k) { if (p[0] === get()) i = k; });
      i = (i + ((e && (e.button === 2 || e.shiftKey)) ? vals.length - 1 : 1)) % vals.length;
      set(vals[i][0]); b.setLabel(text());
    }, o);
    b.addEventListener("contextmenu", function (e) { e.preventDefault(); e.stopPropagation(); var i = 0; vals.forEach(function (p, k) { if (p[0] === get()) i = k; }); set(vals[(i + vals.length - 1) % vals.length][0]); b.setLabel(text()); });
    b.refresh = function () { b.setLabel(text()); };
    return b;
  }
  function fmtNum(v, step) { var d = Math.max(0, Math.min(3, String(step || 1).indexOf(".") >= 0 ? String(step).split(".")[1].length : 0)); return Number(v).toFixed(d); }
  /* slider (GuiOptionSlider) */
  function Slider(label, min, max, step, get, set, o) {
    o = o || {};
    var w = Math.round(o.w || 150);
    var s = h("div", "sl"); s.tabIndex = 0; s.setAttribute("role", "slider"); s.style.width = em(w);
    s.setAttribute("aria-valuemin", String(min)); s.setAttribute("aria-valuemax", String(max)); s.setAttribute("aria-label", strip(label));
    var hd = h("div", "hd8"); hd.appendChild(h("i", "h1")); hd.appendChild(h("i", "h2")); s.appendChild(hd);
    var lb = h("div", "t lb"); s.appendChild(lb);
    s.dataset.fid = o.fid || ("s:" + label);
    if (o.info) s._info = o.info;
    function frac() { var v = Number(get()); if (!isFinite(v)) v = min; return max > min ? Math.max(0, Math.min(1, (v - min) / (max - min))) : 0; }
    function draw() {
      var v = Number(get()), str = trimW(label + ": " + (o.fmt ? o.fmt(v) : fmtNum(v, step)), w - 6);
      fill(lb, str, null); lb.style.paddingRight = (w - sw(str)) % 2 ? ".125em" : "0";
      hd.style.left = em(Math.round(frac() * (w - 8))); s.setAttribute("aria-valuenow", String(v));
    }
    function put(v) { v = Math.max(min, Math.min(max, v)); if (step) v = Math.round((v - min) / step) * step + min; v = Number(v.toFixed(4)); set(v); draw(); }
    var drag = false;
    function fromX(ev) { var r = s.getBoundingClientRect(), f = ((ev.clientX - r.left) / SC - 4) / (w - 8); put(min + Math.max(0, Math.min(1, f)) * (max - min)); }
    s.addEventListener("pointerdown", function (ev) { if (ev.button) return; drag = true; try { s.setPointerCapture(ev.pointerId); } catch (e) {} s.focus({ preventScroll: true }); fromX(ev); ev.preventDefault(); });
    s.addEventListener("pointermove", function (ev) { if (drag) fromX(ev); });
    s.addEventListener("pointerup", function () { drag = false; });
    s.addEventListener("pointercancel", function () { drag = false; });
    s.addEventListener("keydown", function (e) {
      var st = step || (max - min) / 20, v = Number(get());
      if (e.key === "ArrowLeft" || e.key === "ArrowDown") { put(v - st); e.preventDefault(); e.stopPropagation(); }
      else if (e.key === "ArrowRight" || e.key === "ArrowUp") { put(v + st); e.preventDefault(); e.stopPropagation(); }
      else if (e.key === "Home") { put(min); e.preventDefault(); } else if (e.key === "End") { put(max); e.preventDefault(); }
    });
    draw(); s.refresh = draw; return s;
  }
  /* text field: native <input> (selection, IME, clipboard, mobile keyboard) + the vanilla blinking cursor */
  function Field(val, placeholder, onInput, o) {
    o = o || {};
    var w = Math.round(o.w || 200);
    var f = h("div", "tf"); f.style.width = em(w);
    var inp = document.createElement("input"); inp.type = o.type || "text"; inp.value = val || ""; inp.spellcheck = false; inp.autocomplete = "off";
    inp.setAttribute("autocapitalize", "off"); inp.setAttribute("autocorrect", "off"); inp.setAttribute("enterkeyhint", o.enter ? "go" : "done");
    if (placeholder) { inp.placeholder = placeholder; inp.setAttribute("aria-label", placeholder); }
    if (o.max) inp.maxLength = o.max;
    inp.dataset.fid = o.fid || ("i:" + (placeholder || ""));
    var cur = h("div", "cur"); f.appendChild(inp); f.appendChild(cur);
    function pos() {
      if (root.activeElement !== inp) return;
      var s = inp.selectionStart == null ? inp.value.length : inp.selectionStart, end = s >= inp.value.length;
      var px = 4 + sw(inp.value.slice(0, s)) - Math.round(inp.scrollLeft / SC);
      cur.className = "cur" + (end ? "" : " bar"); cur.textContent = "";
      if (end) cur.appendChild(T("_"));
      cur.style.left = em(px - 1 - (end ? 0 : 1));
      cur.classList.toggle("on", px >= 2 && px <= w - 3 && inp.selectionStart === inp.selectionEnd);
      cur.style.animation = "none"; void cur.offsetWidth; cur.style.animation = "";
    }
    function later() { setTimeout(pos, 0); }
    inp.addEventListener("input", function () { if (onInput) onInput(inp.value, inp); later(); });
    ["keydown", "keyup", "click", "focus", "select", "pointerup", "scroll"].forEach(function (ev) { inp.addEventListener(ev, later); });
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter" && o.enter) { e.preventDefault(); o.enter(inp.value); } });
    f.input = inp; f.pos = pos; return f;
  }
  function Para(str, color, cls) { var p = T(str, "wrap" + (cls ? " " + cls : ""), color || null); p.classList.add("p"); return p; }
  function Spinner(label) { var d = h("div", "empty"); d.appendChild(T(label || "Loading", "c", "FFFFFF")); d.appendChild(h("div", "t spin")); return d; }
  /* coloured kind tag */
  var KC = { blocks: "b", items: "d", commands: "6", rules: "a", qol: "7", mobs: "c" };
  function Tag(text, code) {
    var col = COL["0123456789abcdef".indexOf(code || "7")] || "AAAAAA", t = h("div", "tag");
    t.style.setProperty("--tb", shadowOf(col).replace(/^#/, "#")); t.appendChild(T(text, "", col)); return t;
  }
  /* 32x32 icon. o: {url, letter, slot, fallbackLetter} */
  function Icon(o) {
    o = o || {};
    var ic = h("div", "ic");
    function letter(L) { ic.className = "ic ltr"; ic.textContent = ""; ic.appendChild(T(String(L || "?").slice(0, 2).toUpperCase(), "", "FFFFFF")); }
    if (o.url) {
      if (o.slot) ic.classList.add("slot");
      var im = h("i", "im"); im.style.backgroundImage = safeCssUrl(o.url); ic.appendChild(im);
      if (o.letter) { var pr = new Image(); pr.onerror = function () { letter(o.letter); }; pr.src = o.url; }
    } else letter(o.letter);
    return ic;
  }
  /* list entry (fixed 36 px). o: {key, icon, name, tag:[text,code], desc, status, btn:{label,fn,disabled,w,fid}, tip, act, open, arrows} */
  function Row(o) {
    var r = h("div", "row"); r.dataset.k = o.key || "";
    var ic = Icon(o.icon || {}); r.appendChild(ic);
    var tx = h("div", "rtx"), nl = h("div", "rnl");
    nl.appendChild(T(o.name || "", "one")); if (o.tag) nl.appendChild(Tag(o.tag[0], o.tag[1]));
    tx.appendChild(nl); tx.appendChild(T(o.desc || "", "one", "808080")); tx.appendChild(T(o.status || "", "one", "AAAAAA"));
    r.appendChild(tx);
    if (o.btn) r.appendChild(Btn(o.btn.label, o.btn.fn, { w: o.btn.w || 46, disabled: o.btn.disabled, fid: o.btn.fid || ("rb:" + o.key) }));
    if (o.arrows) {
      var ar = o.arrows, ov = h("div", "ov"); ic.appendChild(ov);
      var zone = function (x, y, w, hh, sx, cb, lab) {
        var z = h("div", "zn"); z.style.left = em(x); z.style.top = em(y); z.style.width = em(w); z.style.height = em(hh);
        var a2 = h("i", "ar"); a2.style.left = em(-x); a2.style.top = em(-y); a2.style.backgroundPosition = "-" + sx + "em 0"; z.appendChild(a2);
        z.dataset.lab = lab; z.addEventListener("click", function (e) { e.stopPropagation(); cb(); }); ov.appendChild(z);
      };
      if (ar.select) zone(0, 0, 32, 32, 0, ar.select, "select");
      if (ar.deselect) zone(0, 0, 16, 32, 32, ar.deselect, "deselect");
      if (ar.up) zone(16, 0, 16, 16, 96, ar.up, "up");
      if (ar.down) zone(16, 16, 16, 16, 64, ar.down, "down");
      r._up = ar.up; r._down = ar.down;
    }
    r._act = o.act || (o.btn && !o.btn.disabled ? o.btn.fn : null);
    r._open = o.open || null;
    r._tip = o.tip || null;
    return r;
  }

  /* ---------------------------------------------------------------- scrolling list panel */
  var VTHRESH = 50, lists = [];
  /* o: {w (panel width, GUI px), colW, rowH, cls} */
  function List(o) {
    o = o || {};
    var el = h("div", "lst" + (o.cls ? " " + o.cls : "")), sc = h("div", "sc"), col = h("div", "col"), sb = h("div", "sb"), th = h("i");
    sc.tabIndex = 0; sc.setAttribute("role", "listbox"); sc.setAttribute("aria-label", o.label || "list");
    sb.appendChild(th); sc.appendChild(col); el.appendChild(sc); el.appendChild(sb);
    var w = o.w || Wg, cwid = Math.min(o.colW || w, w - 2), left = Math.floor((w - cwid) / 2);
    if (o.w) el.style.width = em(w), el.style.flex = "none";
    col.style.width = em(cwid); col.style.marginLeft = em(left);
    sb.style.left = em(Math.min(w - 6, left + cwid + (o.sbGap != null ? o.sbGap : 4)));
    var L = { el: el, sc: sc, col: col, sb: sb, w: w, colW: cwid, keys: [], rowH: 36, onScroll: null, id: o.id || "" };
    el._L = L;
    var pend = 0;
    function sync() {
      pend = 0;
      var ch = sc.scrollHeight, vh = sc.clientHeight;
      if (!vh || ch <= vh + 1) { sb.classList.remove("on"); return; }
      sb.classList.add("on");
      var vhg = Math.round(vh / SC), chg = ch / SC, bh = Math.max(32, Math.min(vhg - 8, Math.floor(vhg * vhg / chg))), maxS = ch - vh;
      th.style.height = em(bh); th.style.top = em(Math.round(Math.max(0, Math.min(vhg - bh, (sc.scrollTop / maxS) * (vhg - bh)))));
      L._bh = bh; L._vhg = vhg;
    }
    L.sync = function () { if (!pend) pend = requestAnimationFrame(sync); };
    sc.addEventListener("scroll", function () { L.sync(); if (L.onScroll) L.onScroll(); hideTip(); }, { passive: true });
    if (window.ResizeObserver) { try { var ro = new ResizeObserver(function () { L.sync(); if (L.onScroll) L.onScroll(); }); ro.observe(sc); ro.observe(col); } catch (e) {} }
    var dr = null;
    th.addEventListener("pointerdown", function (e) { dr = { y: e.clientY, s: sc.scrollTop }; try { th.setPointerCapture(e.pointerId); } catch (x) {} e.preventDefault(); e.stopPropagation(); });
    th.addEventListener("pointermove", function (e) { if (!dr) return; var k = (sc.scrollHeight - sc.clientHeight) / Math.max(1, ((L._vhg || 1) - (L._bh || 32)) * SC); sc.scrollTop = dr.s + (e.clientY - dr.y) * k; });
    th.addEventListener("pointerup", function () { dr = null; });
    sb.addEventListener("pointerdown", function (e) { if (e.target !== sb) return; var r = th.getBoundingClientRect(); sc.scrollTop += (e.clientY < r.top ? -1 : 1) * sc.clientHeight * 0.9; e.preventDefault(); });
    sc.addEventListener("focus", function () { el.classList.add("foc"); activeList = L; });
    sc.addEventListener("blur", function () { el.classList.remove("foc"); });
    el.addEventListener("pointerdown", function () { activeList = L; }, true);
    lists.push(L);
    setTimeout(L.sync, 0);
    return L;
  }
  var activeList = null;
  /* sticky centered header inside a list (bold underlined, like the pack screen) */
  function listHead(L, str) { var d = h("div", "lh"); d.appendChild(T("\u00a7n\u00a7l" + str, "", "FFFFFF")); L.col.appendChild(d); return d; }
  /* rows: rendered directly, or virtualised (only visible rows exist) when there are many */
  function fillRows(L, items, mk) {
    var rh = L.rowH;
    items.forEach(function (it) { L.keys.push(it.key); });
    if (items.length <= VTHRESH) { var fr = document.createDocumentFragment(); items.forEach(function (it, i) { fr.appendChild(mk(it, i)); }); L.col.appendChild(fr); return; }
    var box = h("div", "vb"); box.style.height = em(items.length * rh); L.col.appendChild(box);
    var shown = {}, last = "";
    function upd() {
      var sr = L.sc.getBoundingClientRect(), br = box.getBoundingClientRect();
      var top = (sr.top - br.top) / SC, a0 = Math.max(0, Math.floor(top / rh) - 4), a1 = Math.min(items.length, Math.ceil((top + sr.height / SC) / rh) + 4);
      var k = a0 + ":" + a1; if (k === last) return; last = k;
      Object.keys(shown).forEach(function (i) { if (i < a0 || i >= a1) { shown[i].remove(); delete shown[i]; } });
      for (var i = a0; i < a1; i++) if (!shown[i]) { var r = mk(items[i], i); r.style.top = em(i * rh); box.appendChild(r); shown[i] = r; }
      markSel();
    }
    L.onScroll = function () { if (!L._raf) L._raf = requestAnimationFrame(function () { L._raf = 0; upd(); }); };
    L.vbox = box;
    setTimeout(upd, 0);
  }

  /* ---------------------------------------------------------------- toolbar: rows of buttons, shrink then wrap */
  /* specs: [{w, min, make(w) -> element}] ; maxW defaults to the frame width - 8 */
  function toolbar(parent, specs, o) {
    o = o || {};
    var maxW = Math.min(o.maxW || (Wg - 8), Wg - 8), outer = o.outer || Wg, rows = [], cur = [], tot = 0;
    specs.filter(Boolean).forEach(function (sp) {
      var mw = Math.min(sp.min || sp.w, maxW);
      if (cur.length && (sp.br || tot + 4 + mw > maxW)) { rows.push(cur); cur = []; tot = 0; }
      cur.push(sp); tot += (cur.length > 1 ? 4 : 0) + mw;
    });
    if (cur.length) rows.push(cur);
    rows.forEach(function (r) {
      var gaps = (r.length - 1) * 4, want = 0;
      r.forEach(function (sp) { want += Math.min(sp.w, maxW); });
      var ws;
      if (want + gaps <= maxW) ws = r.map(function (sp) { return Math.min(sp.w, maxW); });
      else { // start from the minimum widths, share the remaining space in proportion to what each item wanted extra
        var mins = r.map(function (sp) { return Math.min(sp.min || sp.w, sp.w, maxW); }), smin = 0, sext = 0;
        r.forEach(function (sp, i) { smin += mins[i]; sext += Math.min(sp.w, maxW) - mins[i]; });
        var k = sext > 0 ? Math.max(0, (maxW - gaps - smin) / sext) : 0;
        ws = r.map(function (sp, i) { return mins[i] + Math.floor((Math.min(sp.w, maxW) - mins[i]) * k); });
      }
      var total = gaps; ws.forEach(function (x) { total += x; });
      if ((outer - total) % 2) { var j = ws.length - 1; ws[j] += total < maxW ? 1 : -1; }
      var row = h("div", "tb" + (o.cls ? " " + o.cls : ""));
      r.forEach(function (sp, i) { row.appendChild(sp.make(ws[i])); });
      parent.appendChild(row);
    });
  }
  function bspec(label, fn, w, o) { o = o || {}; return { w: w, min: o.min || Math.min(w, Math.max(30, sw(label) + 10)), br: o.br, make: function (ww) { var oo = {}; for (var k in o) oo[k] = o[k]; oo.w = ww; return Btn(o.alt && ww < sw(label) + 10 ? o.alt : label, fn, oo); } }; }

  /* ---------------------------------------------------------------- tooltip */
  var tipEl = h("div", "tip"); layerTop.appendChild(tipEl);
  function showTip(lines, cx, cy) {
    tipEl.textContent = "";
    var maxW = Math.min(220, Wg - 16), wmax = 0;
    lines.forEach(function (l, i) {
      wrapLines(l, maxW).forEach(function (ln) { wmax = Math.max(wmax, sw(ln)); var t = T(ln, "", i ? "AAAAAA" : "FFFFFF"); tipEl.appendChild(t); });
    });
    tipEl.style.width = em(wmax + 8); tipEl.style.display = "block";
    var th2 = tipEl.offsetHeight / SC, x = Math.round(cx + 12), y = Math.round(cy - 12);
    if (x + wmax + 12 > Wg + SG.l) x = Math.max(2, Math.round(cx - 16 - wmax - 8));
    if (y + th2 + 2 > Hg + SG.t) y = Math.round(Hg + SG.t - th2 - 2); if (y < 2) y = 2;
    tipEl.style.left = em(x); tipEl.style.top = em(y);
  }
  function hideTip() { tipEl.style.display = "none"; }
  /* wrap for tooltips (listFormattedStringToWidth, carries colour codes) */
  function fmtAfter(fmt, str) {
    for (var k = 0; k < str.length - 1; k++) if (str.charAt(k) === "\u00a7") {
      var cd = str.charAt(++k).toLowerCase();
      if ("0123456789abcdef".indexOf(cd) >= 0) fmt = "\u00a7" + cd; else if (cd === "r") fmt = ""; else if ("lmno".indexOf(cd) >= 0) fmt += "\u00a7" + cd;
    }
    return fmt;
  }
  function wrapLines(str, maxW) {
    var lines = [], words = norm(str).split(" "), cur = "", fmt = "";
    words.forEach(function (word) {
      var test = strip(cur) ? cur + " " + word : cur + word;
      if (sw(test) <= maxW) { cur = test; fmt = fmtAfter(fmt, word); return; }
      if (strip(cur)) { lines.push(cur); cur = fmt; }
      while (sw(cur + word) > maxW && word.length > 1) {
        var n = 1; while (n < word.length && sw(cur + word.slice(0, n + 1)) <= maxW) n++;
        cur += word.slice(0, n); fmt = fmtAfter(fmt, word.slice(0, n)); word = word.slice(n); lines.push(cur); cur = fmt;
      }
      cur += word; fmt = fmtAfter(fmt, word);
    });
    if (strip(cur) || !lines.length) lines.push(cur);
    return lines;
  }
  rootEl.addEventListener("pointermove", function (e) {
    if (e.pointerType && e.pointerType !== "mouse") return;
    var n = e.target, tip = null;
    while (n && n !== rootEl) { if (n._tip) { tip = n._tip; break; } n = n.parentNode; }
    if (!tip) { hideTip(); return; }
    var r = rootEl.getBoundingClientRect();
    showTip(tip, (e.clientX - r.left) / SC, (e.clientY - r.top) / SC);
  });
  rootEl.addEventListener("pointerleave", hideTip);

  /* ---------------------------------------------------------------- toasts */
  var toastBox = h("div", "toasts"); layerTop.appendChild(toastBox);
  function toast(msg, err, title) {
    var w = Math.min(160, Wg - 4), t = h("div", "toast");
    t.style.width = em(w);
    t.appendChild(T(title || (err ? "Mods: problem" : "Mods"), "one", err ? "FF5555" : "FFFF00"));
    wrapLines(String(msg), w - 14).slice(0, 7).forEach(function (l) { t.appendChild(T(l, "", "FFFFFF")); });
    t.setAttribute("role", "status"); t.style.pointerEvents = "auto";
    t.addEventListener("click", function (e) { e.stopPropagation(); t.remove(); }); // tap to dismiss
    toastBox.appendChild(t);
    while (toastBox.children.length > (err ? 1 : 2)) toastBox.firstChild.remove();
    setTimeout(function () { t.remove(); }, err ? 8000 : 6000);
    placeToasts();
  }
  /* top-right like vanilla achievements, but below the open screen's header (titles/tabs stay readable); centred on narrow screens */
  function placeToasts() {
    var st = toastBox.style, top = SG.t + 2, s = topScreen();
    if (s && s.bd.isConnected) { var r0 = rootEl.getBoundingClientRect(), rb = s.bd.getBoundingClientRect(); if (rb.height) top = Math.round((rb.top - r0.top) / SC) + 4; }
    st.top = em(top); st.bottom = "";
    if (Wg >= 400) { st.right = em(SG.r + 10); st.left = ""; st.width = ""; st.alignItems = "flex-end"; }
    else { st.left = em(SG.l); st.right = ""; st.width = em(Wg); st.alignItems = "center"; }
  }

  /* ---------------------------------------------------------------- screens (stack) */
  var stack = [];
  function topScreen() { return stack[stack.length - 1] || null; }
  function Screen(o) {
    o = o || {};
    var s = { o: o, el: h("div", "scr"), bg: h("div", "bg" + (o.dim ? " dim" : "")), frm: h("div", "frm"), hd: h("div", "hd"), ttl: h("div", "ttl"), ext: h("div", "ext"), bd: h("div", "bd"), ft: h("div", "ft") };
    s.el.setAttribute("role", "dialog"); s.el.setAttribute("aria-modal", "true");
    s.hd.appendChild(s.ttl); s.hd.appendChild(s.ext);
    s.frm.appendChild(s.hd); s.frm.appendChild(s.bd); s.frm.appendChild(s.ft);
    s.el.appendChild(s.bg); s.el.appendChild(s.frm);
    s.prevFocus = root.activeElement;
    s.setTitle = function (t, sub) {
      s.ttl.textContent = ""; s.el.setAttribute("aria-label", strip(t));
      s.ttl.appendChild(T(trimW(t + (sub ? " \u00a77- " + sub : ""), Wg - 8), "", "FFFFFF"));
    };
    s.clear = function () { s.ext.textContent = ""; s.bd.textContent = ""; s.ft.textContent = ""; lists = lists.filter(function (L) { return L.el.isConnected; }); };
    s.place = function () {
      s.frm.style.left = em(SG.l); s.frm.style.top = em(SG.t); s.frm.style.width = em(Wg); s.frm.style.height = em(Hg);
      s.hd.classList.toggle("cmp", Hg < 250);
    };
    s.close = function () {
      var i = stack.indexOf(s); if (i < 0) return;
      stack.splice(i, 1); s.el.remove(); updStack(); hideTip();
      if (o.onClose) try { o.onClose(); } catch (e) {}
      var t = topScreen();
      if (t) { if (t.refresh) t.refresh(); var pf = s.prevFocus; if (pf && pf.isConnected) try { pf.focus({ preventScroll: true }); } catch (e) {} }
    };
    s.place();
    layerScr.appendChild(s.el); stack.push(s); updStack();
    return s;
  }
  function updStack() {
    stack.forEach(function (s, i) { s.el.classList.toggle("under", i < stack.length - 1); });
    rootEl.classList.toggle("on", stack.length > 0);
    if (stack.length) { try { document.exitPointerLock(); } catch (e) {} }
    drawLaunchSoon();
  }
  /* after building a screen: if it does not fit (list too short / overflow) step the GUI scale down once and re-layout */
  var fitT = 0;
  function fitCheck(s) {
    if (forcedScale() || !s || !s.el.isConnected) return;
    clearTimeout(fitT);
    fitT = setTimeout(function () {
      var f = s.frm, bad = f.scrollHeight > f.clientHeight + 1 || f.scrollWidth > f.clientWidth + 1 || s.bd.scrollWidth > s.bd.clientWidth + 1;
      var ls = s.bd.querySelectorAll(".lst"); for (var i = 0; i < ls.length; i++) if (ls[i].clientHeight < 56 * SC) bad = true;
      if (!ls.length && s.bd.clientHeight < 40 * SC && s.bd.scrollHeight > s.bd.clientHeight + 1) bad = true;
      if (bad && GS > 1 && FIT < 8) { FIT++; layout(true); }
    }, 0);
  }

  /* generic kit screen (achUI.screen). opts: {title, subtitle, body: Node|Node[]|fn(screen,metrics)->Node[], buttons:[{label,onClick,disabled,width}],
     list:true (body inside a scrolling dark list), width (content column), onClose, dim, closeOnEsc:true} */
  function KitScreen(opts) {
    opts = opts || {};
    var s = Screen(opts);
    s.kit = true;
    s.refresh = function () {
      s.clear(); s.place(); s.setTitle(opts.title || "", opts.subtitle || "");
      var body = typeof opts.body === "function" ? opts.body(handle, metrics()) : opts.body;
      var nodes = body == null ? [] : (Array.isArray(body) ? body : [body]);
      if (opts.list !== false) {
        var L = List({ colW: Math.min(opts.width || 300, Wg - 20), label: opts.title });
        nodes.forEach(function (n) { if (n) L.col.appendChild(typeof n === "string" ? Para(n) : n); });
        s.bd.appendChild(L.el); s.list = L;
      } else nodes.forEach(function (n) { if (n) s.bd.appendChild(typeof n === "string" ? Para(n) : n); });
      var btns = typeof opts.buttons === "function" ? opts.buttons(handle) : opts.buttons;
      if (!btns || !btns.length) btns = [{ label: "Done" }];
      var two = btns.length === 2;
      toolbar(s.ft, btns.map(function (b) {
        return bspec(b.label, function (el, e) { if (b.onClick) { if (b.onClick(handle, el, e) === false) return; } if (b.keepOpen !== true) handle.close(); }, b.width || (btns.length === 1 ? 200 : two ? 150 : 98), { disabled: b.disabled, fid: "kb:" + b.label, min: 40 });
      }));
      fitCheck(s);
      if (!root.activeElement || !s.el.contains(root.activeElement)) { var f0 = s.ft.querySelector("button:not(:disabled)"); if (f0 && !COARSE) f0.focus({ preventScroll: true }); }
    };
    var handle = {
      el: s.el, get body() { return s.list ? s.list.col : s.bd; },
      close: function () { s.close(); },
      refresh: function () { s.refresh(); },
      setTitle: function (t, sub) { opts.title = t; if (sub !== undefined) opts.subtitle = sub; s.setTitle(opts.title, opts.subtitle); },
      setBody: function (b) { opts.body = b; s.refresh(); },
      setButtons: function (b) { opts.buttons = b; s.refresh(); },
      isOpen: function () { return stack.indexOf(s) >= 0; }
    };
    s.handle = handle;
    s.refresh();
    return handle;
  }
  function metrics() { return { width: Wg, height: Hg, scale: GS, cssPerGuiPx: SC, compact: Hg < 250, narrow: Wg < 300, touch: COARSE, colW: Math.min(320, Wg - 20) }; }
  function confirmDlg(o) {
    o = o || {};
    return new Promise(function (res) {
      var done = false;
      KitScreen({ title: o.title || "Are you sure?", width: 300, dim: o.dim,
        body: function () { var out = []; String(o.message || "").split("\n").forEach(function (l) { out.push(Para(l, "A0A0A0", "c")); }); if (o.warning) out.push(Para(o.warning, "FF5555", "c")); return out; },
        buttons: [{ label: o.yes || "Yes", onClick: function () { done = true; res(true); } }, { label: o.no || "Cancel", onClick: function () { done = true; res(false); } }],
        onClose: function () { if (!done) res(false); } });
    });
  }
  function alertDlg(o) {
    o = o || {};
    return new Promise(function (res) {
      KitScreen({ title: o.title || "", width: 300, body: function () { return String(o.message || "").split("\n").map(function (l) { return Para(l, "A0A0A0", "c"); }); }, buttons: [{ label: o.ok || "Done" }], onClose: function () { res(); } });
    });
  }

  /* ---------------------------------------------------------------- font + textures */
  (function () {
    var done = function () { if (fontReady) return; fontReady = true; mcache = {}; try { layout(); } catch (e) {} };
    ["button.png", "options_background.png", "resource_packs.png", "stone.png", "unknown_pack.png", "toast.png"].forEach(function (f) { var i = new Image(); i.src = UI_BASE + f; });
    try {
      var ff = new FontFace("ACHMC", "url(" + JSON.stringify(UI_BASE + "mc.woff2") + ")");
      ff.load().then(function (f) { document.fonts.add(f); try { root.fonts && root.fonts.add && root.fonts.add(f); } catch (e) {} done(); }, function () { console.warn("[mods] font load failed"); done(); });
    } catch (e) { done(); }
    setTimeout(done, 2500);
  })();
  /* icons.json: catalog icons (mods/tex/<id>/... textures or vanilla item icons) */
  var ICONS = {};
  fetch(UI_BASE + "icons.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (j && j.mods) { ICONS = j.mods; if (open) schedule(); } }).catch(function () {});

  /* ---------------------------------------------------------------- layout */
  var lastSize = "";
  function layout(keepFit) {
    if (!keepFit) FIT = 0;
    computeScale();
    cssEl.textContent = cssEl.textContent || sheet();
    var st = rootEl.style;
    st.left = VP.x + "px"; st.top = VP.y + "px"; st.width = VP.w + "px"; st.height = VP.h + "px"; st.fontSize = SC + "px";
    lastSize = [VP.w, VP.h, DPR, SAFE.t, SAFE.b, SAFE.l, SAFE.r, COARSE].join("|");
    placeToasts();
    lastLaunch = "";
    stack.forEach(function (s) { s.place(); if (s.refresh) s.refresh(); });
    drawLaunchSoon();
  }
  var lt = 0;
  function onViewport() {
    var vp = vpRect(), key = [vp.w, vp.h, ((window.__achRealDPR ? window.__achRealDPR() : window.devicePixelRatio) || 1) * (vp.z || 1)].join("|");
    rootEl.style.left = vp.x + "px"; rootEl.style.top = vp.y + "px";
    clearTimeout(lt); lt = setTimeout(function () { var v2 = vpRect(); if ([v2.w, v2.h, ((window.__achRealDPR ? window.__achRealDPR() : window.devicePixelRatio) || 1) * (v2.z || 1)].join("|") + "" !== lastSize.split("|").slice(0, 3).join("|")) layout(); }, 80);
  }
  window.addEventListener("resize", onViewport);
  if (window.visualViewport) { window.visualViewport.addEventListener("resize", onViewport); window.visualViewport.addEventListener("scroll", onViewport); }
  window.addEventListener("orientationchange", function () { setTimeout(function () { layout(); }, 120); });
  (function watchDpr() { try { var m = matchMedia("(resolution: " + ((window.__achRealDPR ? window.__achRealDPR() : window.devicePixelRatio) || 1) + "dppx)"); var f = function () { m.removeEventListener("change", f); layout(); watchDpr(); }; m.addEventListener("change", f); } catch (e) {} })();
  try { var mqc = matchMedia("(pointer: coarse)"); mqc.addEventListener("change", function () { layout(); }); } catch (e) {}

  /* ---------------------------------------------------------------- floating launcher (only without the game's own Mods buttons) */
  var lastLaunch = "", launchEl = null;
  function drawLaunch() {
    if (launchEl) { launchEl.remove(); launchEl = null; }
    if (open || stack.length || !inGameMenu() || nativeBridge()) return;
    var lab = "Mods" + (queue.length ? " (" + queue.length + ")" : ""), w = Math.max(60, sw(lab) + 16);
    launchEl = Btn(lab, function () { openMenu(); }, { w: w, fid: "launch" });
    launchEl.classList.add("launch");
    launchEl.style.left = em(SG.l + Wg - w - 4); launchEl.style.top = em(SG.t + Hg - 24);
    layerTop.appendChild(launchEl);
  }
  function drawLaunchSoon() {
    var hide = open || stack.length || !inGameMenu() || nativeBridge(), key = (hide ? "h" : "s") + queue.length + "|" + Wg + "x" + Hg + "|" + SC;
    if (key === lastLaunch) return; lastLaunch = key; drawLaunch();
  }
  function nativeBridge() {
    if (window.__achsNative === true) return true;
    return (/\/1\.8\.8\//.test(location.pathname) || /\/1\.12\.2-fixed\//.test(location.pathname)) && !!window.ModAPI;
  }

  /* ---------------------------------------------------------------- input isolation + keyboard */
  ["keydown", "keyup", "keypress", "mousedown", "mouseup", "mousemove", "wheel", "contextmenu", "pointerdown", "pointerup", "pointermove", "click", "dblclick", "touchstart", "touchmove", "touchend", "touchcancel", "input", "paste", "copy", "cut"].forEach(function (ev) {
    host.addEventListener(ev, function (e) { e.stopPropagation(); }, false);
  });
  host.addEventListener("contextmenu", function (e) { if (stack.length) e.preventDefault(); });
  function focusables(s) {
    return Array.prototype.filter.call(s.el.querySelectorAll("button:not(:disabled),input,.sl,.sw,.sc"), function (e) { return e.getClientRects().length && !e.closest(".under"); });
  }
  var keyCap = null; // "press a key" capture for key-binding options
  rootEl.addEventListener("keydown", function (e) {
    var s = topScreen(); if (!s) return;
    if (keyCap) { e.preventDefault(); e.stopPropagation(); var kc = keyCap; keyCap = null; kc(e.code === "Escape" ? "" : e.code); return; }
    var act = root.activeElement, tag = act && act.tagName;
    if (e.key === "Escape") { e.preventDefault(); escTop(); return; }
    if (e.key === "Tab") {
      var f = focusables(s); if (!f.length) return; e.preventDefault();
      var i = f.indexOf(act); i = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i + 1) % f.length; f[i].focus(); return;
    }
    if (tag === "INPUT") return;
    if (act && act.classList && act.classList.contains("sl")) return;
    if (s.onKey && s.onKey(e, act) === true) { e.preventDefault(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "PageDown" || e.key === "PageUp" || e.key === "Home" || e.key === "End") {
      var L = listFor(s, act); if (!L) return;
      if (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) { var sr = selectedRow(L), fnm = sr && (e.key === "ArrowUp" ? sr._up : sr._down); if (fnm) { fnm(); e.preventDefault(); return; } }
      if (!L.keys.length) { if (e.key === "ArrowDown") L.sc.scrollTop += 20 * SC; else if (e.key === "ArrowUp") L.sc.scrollTop -= 20 * SC; e.preventDefault(); return; }
      var page = Math.max(1, Math.floor(L.sc.clientHeight / SC / L.rowH) - 1);
      moveSel(L, e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : e.key === "PageDown" ? page : e.key === "PageUp" ? -page : e.key === "Home" ? -1e6 : 1e6);
      e.preventDefault(); return;
    }
    if (e.key === "Enter" && tag !== "BUTTON") {
      var L2 = listFor(s, act), r = L2 && selectedRow(L2);
      if (r && (r._act || r._open)) { e.preventDefault(); (r._act || r._open)(); }
    }
  });
  function listFor(s, act) {
    var L = act && act.closest && act.closest(".lst"); if (L && L._L) return L._L;
    if (activeList && activeList.el.isConnected && s.el.contains(activeList.el)) return activeList;
    var l2 = s.bd.querySelector(".lst"); return l2 ? l2._L : null;
  }
  function escTop() {
    var s = topScreen(); if (!s) return;
    if (s.o.closeOnEsc === false) return;
    if (s === hubScr) closeMenu(); else s.close();
  }
  /* keys typed while focus is outside the hub must not reach the game either */
  ["keydown", "keyup", "keypress"].forEach(function (ev) {
    window.addEventListener(ev, function (e) {
      if (!stack.length) return;
      var p = e.composedPath ? e.composedPath() : [];
      if (p.indexOf(host) >= 0) return;
      if (ev === "keydown" && e.key === "Escape") { e.stopImmediatePropagation(); e.preventDefault(); escTop(); return; }
      e.stopImmediatePropagation();
    }, true);
  });

  /* ---------------------------------------------------------------- list selection */
  var selKey = null;
  function rowsIn(L) { return Array.prototype.filter.call(L.col.querySelectorAll(".row"), function (r) { return r.dataset.k; }); }
  function selectedRow(L) { var r = rowsIn(L).filter(function (x) { return x.dataset.k === selKey; })[0]; return r || null; }
  function markSel() { var rs = rootEl.querySelectorAll(".row"); for (var i = 0; i < rs.length; i++) rs[i].classList.toggle("sel", !!selKey && rs[i].dataset.k === selKey); }
  function setSel(k, why) { selKey = k; markSel(); if (onSelect) onSelect(k, why); }
  var onSelect = null;
  function moveSel(L, d) {
    var ks = L.keys; if (!ks.length) return;
    var i = ks.indexOf(selKey); i = Math.max(0, Math.min(ks.length - 1, i < 0 ? (d > 0 ? 0 : ks.length - 1) : i + d));
    setSel(ks[i], "key");
    scrollToKey(L, ks[i]);
  }
  function scrollToKey(L, k) {
    var r = rowsIn(L).filter(function (x) { return x.dataset.k === k; })[0], sc = L.sc;
    var top;
    if (r) { var rr = r.getBoundingClientRect(), sr = sc.getBoundingClientRect(); top = rr.top - sr.top + sc.scrollTop; }
    else if (L.vbox) { top = L.vbox.offsetTop + L.keys.indexOf(k) * L.rowH * SC; }
    else return;
    var hgt = L.rowH * SC;
    if (top - 4 * SC < sc.scrollTop) sc.scrollTop = top - 6 * SC; else if (top + hgt > sc.scrollTop + sc.clientHeight) sc.scrollTop = top + hgt - sc.clientHeight + 6 * SC;
  }
  /* row clicks (delegated): select; on narrow screens rows with details open them */
  rootEl.addEventListener("click", function (e) {
    var r = e.target.closest && e.target.closest(".row"); if (!r || !r.dataset.k) return;
    if (e.target.closest("button") || e.target.closest(".zn")) return;
    var was = selKey === r.dataset.k;
    setSel(r.dataset.k, "click");
    var L = r.closest(".lst"); if (L && L._L) activeList = L._L;
    if (r._open && (r._openAlways || was)) r._open();
  });
  rootEl.addEventListener("dblclick", function (e) { var r = e.target.closest && e.target.closest(".row"); if (r && !e.target.closest("button") && r._act) r._act(); });

  /* ================================================================== the hub */
  var tab = (MODDABLE ? "catalog" : "client"), open = false, requiredView = null, ctx = null, scope = "defaults", filt = { q: "", kind: "" };
  var PK = { mode: "installed", dl: {}, busy: {}, cache: null, loading: false, again: false, err: null, sig: "", at: 0, unsub: null }, hubScr = null, lastView = "", scrolls = {}, rafR = 0;
  function openMenu(t) {
    if (t) tab = t;
    open = true; requiredView = null; packsWatch(true);
    try { document.exitPointerLock(); } catch (e) {}
    if (!hubScr || stack.indexOf(hubScr) < 0) {
      hubScr = Screen({ dim: !!(ctx && ctx.screen === "pause"), closeOnEsc: true });
      hubScr.refresh = render;
    }
    hubScr.bg.className = "bg" + (ctx && ctx.screen === "pause" ? " dim" : "");
    render();
    catalog().then(function () { render(); });
  }
  function closeMenu() {
    open = false; requiredView = null; hideTip(); keyCap = null; packsWatch(false);
    while (stack.length) { var s = topScreen(); if (s === hubScr) { stack.pop(); s.el.remove(); break; } s.close(); }
    hubScr = null; updStack();
    try { var c = gameCanvas(); if (c && c.focus) c.focus({ preventScroll: true }); } catch (e) {}
  }
  function schedule() { if (rafR) return; rafR = setTimeout(function () { rafR = 0; render(); }, 0); }

  /* scopes: "world" (existing world, editable unless running), "create" (draft), "defaults" */
  function hasWorldScope() { return !!(ctx && (ctx.screen === "worlds" || ctx.screen === "pause" || ctx.screen === "create")); }
  function scopeEditable(s) { return !(s === "world" && ctx && ctx.screen === "pause"); }
  function scopeApi(s) {
    if (s === "world" && ctx && ctx.screen === "create") s = "create";
    if (s === "world" && ctx && ctx.folder) return { get: function () { return worldMods(ctx.folder); }, set: function (ids) { setWorldMods(ctx.folder, ids, ctx.display); }, label: "this world" };
    if (s === "create") return { get: function () { return getDraft() || resolveIds(state.defaults); }, set: function (ids) { ssSet(SS_DRAFT, resolveIds(ids)); }, label: "the new world" };
    return { get: function () { return state.defaults.slice(); }, set: function (ids) { setDefaults(ids); }, label: "the defaults" };
  }
  function activeScope() { return hasWorldScope() && scope === "world" ? "world" : "defaults"; }
  function needsRestart(s) { return !sameSet(resolveIds(scopeApi(s).get()), loadedMods()); }

  function tabDefs() {
    var defs = [];
    /* world mods only exist on the moddable clients (UIFIX: the old /1.12.2/ and /1.5.2/ pages showed an empty "This world" tab) */
    if (MODDABLE) { if (ctx && ctx.screen === "create") defs.push(["world", "New world", "World"]); else if (ctx && ctx.screen !== "main" && ctx.folder) defs.push(["world", "This world", "World"]); }
    /* Gameplay mods (blocks, items, commands, rules) only exist for the modded 1.8.8 client. */
    if (MODDABLE) defs.push(["catalog", "Catalog", "Catalog"]);
    defs.push(["client", "Client", "Client"], ["packs", "Resource Packs", "Packs"], ["share", "Share", "Share"]);
    return defs;
  }
  function render() {
    drawLaunchSoon();
    if (!open || !hubScr) { hideTip(); return; }
    var s = hubScr, act = root.activeElement, saved = null;
    if (act && s.el.contains(act)) saved = { fid: act.dataset && act.dataset.fid, ss: act.selectionStart, se: act.selectionEnd };
    var view = [requiredView ? "req" : tab, PK.mode, ctx && ctx.screen, scope].join("|");
    var sv = {};
    Array.prototype.forEach.call(s.bd.querySelectorAll(".lst"), function (e, i) { sv[i] = e._L ? e._L.sc.scrollTop : 0; });
    if (view === lastView) scrolls = sv; else { scrolls = {}; lastView = view; }
    s.clear(); s.place(); hideTip(); onSelect = null; activeList = null;
    if (requiredView) viewRequired(s); else frame(s);
    Array.prototype.forEach.call(s.bd.querySelectorAll(".lst"), function (e, i) { if (scrolls[i] && e._L) { e._L.sc.scrollTop = scrolls[i]; if (e._L.onScroll) e._L.onScroll(); } });
    markSel();
    if (saved && saved.fid) {
      var cand = Array.prototype.filter.call(s.el.querySelectorAll("[data-fid]"), function (e) { return e.dataset.fid === saved.fid; })[0];
      if (cand) { try { cand.focus({ preventScroll: true }); if (saved.ss != null && cand.setSelectionRange) cand.setSelectionRange(saved.ss, saved.se); } catch (e) {} }
    } else if (!COARSE && (!root.activeElement || !s.el.contains(root.activeElement))) {
      var first = s.bd.querySelector(".sc"); if (first) try { first.focus({ preventScroll: true }); } catch (e) {}
    }
    fitCheck(s);
  }

  /* ---- header: title + tabs (row of buttons, short labels, or a cycle control when too narrow) */
  function tabsRow(s, defs) {
    var maxW = Wg - 8, n = defs.length, gap = 2, tw = Math.min(100, Math.floor((maxW - (n - 1) * gap) / n));
    var fits = function (k) { return defs.every(function (d) { return sw(d[k]) + 8 <= tw; }); };
    var k = fits(1) ? 1 : fits(2) && tw >= 44 ? 2 : 0;
    var row = h("div", "tb tabs");
    if (k) {
      var tot = n * tw + (n - 1) * gap;
      defs.forEach(function (d, i) {
        var w = tw + (i === n - 1 && (Wg - tot) % 2 ? 1 : 0);
        var b = Btn(d[k], function () { if (tab !== d[0]) { tab = d[0]; selKey = null; render(); } }, { w: w, fid: "tab:" + d[0], sel: tab === d[0] });
        b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(tab === d[0])); row.appendChild(b);
      });
    } else {
      var idx = defs.map(function (d) { return d[0]; }).indexOf(tab), go = function (dd) { tab = defs[(idx + dd + n) % n][0]; selKey = null; render(); };
      var mw = Math.min(160, maxW - 48); if ((Wg - mw - 48) % 2) mw--;
      row.appendChild(Btn("<", function () { go(-1); }, { w: 20, fid: "tabprev" }));
      var mid = Btn(defs[idx][1] + " \u00a77(" + (idx + 1) + "/" + n + ")", function () { go(1); }, { w: mw, fid: "tabcycle" }); mid.setAttribute("aria-label", "Section: " + defs[idx][1] + ". Click for next");
      row.appendChild(mid);
      row.appendChild(Btn(">", function () { go(1); }, { w: 20, fid: "tabnext" }));
    }
    s.ext.appendChild(row);
  }
  function frame(s) {
    var defs = tabDefs();
    if (!defs.some(function (d) { return d[0] === tab; })) tab = defs[0][0];
    var sub = ctx && ctx.screen === "create" ? "New world" : (ctx && ctx.folder && ctx.screen !== "main" ? (ctx.display || ctx.folder) : "Minecraft " + VER);
    s.setTitle("Mods", sub);
    s.ttl.style.display = Hg < 200 ? "none" : "";
    tabsRow(s, defs);
    if (tab === "world") viewMods(s, "world");
    else if (tab === "catalog") viewMods(s, "catalog");
    else if (tab === "client") viewClient(s);
    else if (tab === "packs") { if (PK.mode === "browse") viewBrowse(s); else viewPacks(s); }
    else viewShare(s);
  }
  function doneSpec(w) { return bspec("Done", closeMenu, w || 200, { fid: "done", min: 60 }); }
  function compact() { return Hg < 250; }

  /* ---- mods (Catalog + This world) */
  function modIcon(m) {
    var u = m.iconUrl || (/\.(png|gif|webp|jpe?g)$/i.test(m.icon) ? m.icon : "") || "";
    var letter = m.icon && m.icon.length <= 2 && !/\.\w+$/.test(m.icon) ? m.icon : m.name.charAt(0);
    if (!u && ICONS[m.id]) u = /^ui:/.test(ICONS[m.id]) ? UI_BASE + ICONS[m.id].slice(3) : ICONS[m.id];
    if (u) { try { var x = new URL(u, BASE); if (x.origin === location.origin) return { url: x.href, slot: true, letter: letter }; } catch (e) {} }
    return { letter: letter };
  }
  function modNeeds(m) { return m.needs.map(function (n) { var x = wmod(n); return x ? x.name : n + " (missing)"; }); }
  function modStatus(m, ids) {
    var on = ids.indexOf(m.id) >= 0, by = ids.filter(function (x) { var y = wmod(x); return y && y.needs.indexOf(m.id) >= 0; }).map(function (x) { return wmod(x).name; });
    var st = on ? "\u00a7aAdded" : "\u00a77Not added";
    if (on && by.length) st += " \u00a78- \u00a77needed by " + by.join(", ");
    else if (m.affectsWorld) st += " \u00a78- \u00a7cchanges the world";
    else if (m.needs.length) st += " \u00a78- \u00a77needs " + modNeeds(m).join(", ");
    return st;
  }
  function modTip(m) {
    var t = ["\u00a7f" + m.name + (m.version ? " \u00a77v" + m.version : ""), "\u00a77" + (m.description || "No description.")];
    if (m.needs.length) t.push("\u00a7eNeeds: " + modNeeds(m).join(", "));
    if (m.affectsWorld) t.push("\u00a7cChanges the world (adds blocks/items)");
    if (m.author) t.push("\u00a78by " + m.author);
    return t;
  }
  function visibleMod(m) { return !(m.versions && m.versions.length && m.versions.indexOf(VER) < 0); }
  /* add/remove one mod in a scope, with the vanilla-style confirmation for world-changing removals */
  function toggleMod(m, s) {
    var api = scopeApi(s), ids = resolveIds(api.get()), on = ids.indexOf(m.id) >= 0;
    if (!scopeEditable(s)) return;
    if (!on) {
      var after = addId(ids, m.id), auto = after.filter(function (x) { return ids.indexOf(x) < 0 && x !== m.id; });
      api.set(after);
      toast(m.name + " added to " + api.label + "." + (auto.length ? " Also added (needed): " + auto.map(function (x) { return wmod(x).name; }).join(", ") + "." : "") + (needsRestart(s) ? " The game restarts once when you play." : ""));
      render(); return;
    }
    var dep = dependents(ids, m.id), world = [m].concat(dep.map(wmod)).filter(function (x) { return x && x.affectsWorld; });
    function doRemove() {
      api.set(removeId(resolveIds(api.get()), m.id));
      toast(m.name + " removed" + (dep.length ? " (also removed what needed it: " + dep.map(function (x) { return wmod(x).name; }).join(", ") + ")" : "") + ".");
      render();
    }
    if ((world.length || dep.length) && s !== "defaults") {
      confirmDlg({ title: "Remove " + m.name + "?", dim: ctx && ctx.screen === "pause",
        message: "From " + api.label + "." + (dep.length ? "\nThis also removes: " + dep.map(function (x) { return wmod(x).name; }).join(", ") + " (they need it)." : ""),
        warning: world.length ? "Blocks and items these mods added turn into air or missing items in this world." : "",
        yes: "Remove", no: "Cancel" }).then(function (ok) { if (ok) doRemove(); });
      return;
    }
    doRemove();
  }
  function modBtn(m, s, ids, w) {
    var on = ids.indexOf(m.id) >= 0, can = scopeEditable(s);
    return { label: on ? "Remove" : "Add", w: w || 46, disabled: !can, fid: "mb:" + m.id, fn: function () { toggleMod(m, s); } };
  }
  /* the details pane / page for one mod */
  function modDetails(m, s, ids, width, withButton) {
    var out = [], on = ids.indexOf(m.id) >= 0, api = scopeApi(s);
    var hd = h("div", "dh"); hd.appendChild(Icon(modIcon(m)));
    var dt = h("div", "dtx"); dt.appendChild(T(m.name, "one", "FFFFFF"));
    dt.appendChild(T((m.version ? "v" + m.version : "") + (m.author ? (m.version ? " - " : "") + "by " + m.author : ""), "one", "808080"));
    var tg = h("div", "rnl"); tg.style.marginTop = "1em"; tg.appendChild(Tag(m.kind, KC[m.kind])); tg.firstChild.style.marginLeft = "0"; dt.appendChild(tg);
    hd.appendChild(dt); out.push(hd);
    out.push(Para(modStatus(m, ids).replace(" \u00a78- \u00a7cchanges the world", ""), "AAAAAA"));
    out.push(Para(m.description || "No description.", "E0E0E0"));
    if (m.needs.length) out.push(Para("\u00a7eNeeds: \u00a7f" + modNeeds(m).join(", ") + (on ? "" : " \u00a77(added with it)")));
    var by = ids.filter(function (x) { var y = wmod(x); return y && y.needs.indexOf(m.id) >= 0; }).map(function (x) { return wmod(x).name; });
    if (by.length) out.push(Para("\u00a76Needed by: \u00a7f" + by.join(", ")));
    if (m.affectsWorld) { var wb = h("div", "warn"); wb.appendChild(T("\u00a7cChanges the world", "wrap")); wb.appendChild(T("It adds blocks or items. Removing it later turns them into air or missing items.", "wrap", "E0A0A0")); out.push(wb); }
    if (withButton) {
      var row = h("div", "tb"); row.style.justifyContent = "flex-start";
      var can = scopeEditable(s);
      row.appendChild(Btn(on ? "Remove from " + api.label : "Add to " + api.label, function () { toggleMod(m, s); }, { w: Math.min(width, 200), disabled: !can, fid: "dmb:" + m.id }));
      out.push(row);
      if (!can) out.push(Para("\u00a76This world is running: read-only.", null));
    }
    return out;
  }
  function openModPage(m, s) {
    var h2 = KitScreen({ title: m.name, width: 300, dim: ctx && ctx.screen === "pause",
      body: function () { var ids = resolveIds(scopeApi(s).get()); return modDetails(m, s, ids, Math.min(300, Wg - 20), false); },
      buttons: function () {
        var ids = resolveIds(scopeApi(s).get()), on = ids.indexOf(m.id) >= 0;
        return [{ label: on ? "Remove" : "Add", disabled: !scopeEditable(s), keepOpen: true, onClick: function () { toggleMod(m, s); setTimeout(function () { if (h2.isOpen()) h2.refresh(); }, 0); } }, { label: "Back" }];
      } });
  }
  function viewMods(s, mode) {
    var man = manifestSync(), sc = mode === "world" ? (ctx.screen === "create" ? "create" : "world") : activeScope();
    var ids = resolveIds(scopeApi(sc).get()), editable = scopeEditable(sc);
    var wide = Wg >= 430, detW = wide ? Math.max(150, Math.min(240, Math.floor(Wg * 0.38))) : 0, lw = Wg - detW;
    /* filter bar (catalog) */
    if (mode === "catalog") {
      var kinds = [["", "All"], ["blocks", "Blocks"], ["items", "Items"], ["mobs", "Mobs"], ["commands", "Commands"], ["rules", "Rules"], ["qol", "QoL"]];
      var specs = [{ w: 220, min: 90, make: function (w) { return Field(filt.q, "Search mods...", function (v) { filt.q = v; refillList(); }, { w: w, fid: "q", max: 40 }); } },
        { w: 100, min: 76, make: function (w) { return Cycle("Type", kinds, function () { return filt.kind; }, function (v) { filt.kind = v; refillList(); }, { w: w, fid: "kind" }); } }];
      if (Hg < 200) specs.push(doneSpec(60));
      if (hasWorldScope()) specs.push({ w: 130, min: 96, make: function (w) { return Cycle("Edit", [["world", ctx && ctx.screen === "create" ? "New world" : "This world"], ["defaults", "Defaults"]], function () { return activeScope(); }, function (v) { scope = v; selKey = null; render(); }, { w: w, fid: "scope" }); } });
      var bar = h("div", "ext2"); toolbar(bar, specs, { maxW: Math.min(Wg - 8, 460) }); Array.prototype.slice.call(bar.children).forEach(function (c) { s.ext.appendChild(c); });
    }
    var L = List({ w: lw, colW: Math.min(lw - 20, 320), label: mode === "world" ? "World mods" : "Mod catalog" });
    s.bd.appendChild(L.el);
    var det = null;
    if (wide) { det = List({ w: detW, colW: detW - 16, label: "Details", sbGap: 2 }); det.el.classList.add("det"); s.bd.appendChild(det.el); }
    var notes = [];
    if (mode === "world") {
      var title = ctx.screen === "create" ? "the new world" : "\"" + (ctx.display || ctx.folder || "World") + "\"";
      notes.push([ctx.screen === "create" ? "Mods for the world you're creating. They're saved with it when you press Create." : "Mods enabled for " + title + (Object.prototype.hasOwnProperty.call(state.worlds, ctx.folder || "") ? "." : ". It has no list of its own yet, so it uses your defaults."), "A0A0A0"]);
      if (ctx.screen === "pause") notes.push(["\u00a76This world is running, so its mods are read-only here. Changes apply next time you open it.", null]);
    } else {
      notes.push([sc === "defaults" ? "Defaults apply to worlds that have no mod list of their own." : "Changes here apply to " + scopeApi(sc).label + ".", "A0A0A0"]);
      if (!editable) notes.push(["\u00a76This world is running: read-only. Changes apply next time you open it.", null]);
    }
    if (editable && !(mode === "world" && ctx.screen === "create") && needsRestart(sc)) notes.push([sc === "defaults" ? "\u00a76Needs restart: \u00a77these defaults differ from the mods loaded now. They load the next time the game starts." : "\u00a76Needs restart: \u00a77this set differs from the mods loaded now. Play restarts the game once to load them.", null]);
    var noteBox = h("div", ""); noteBox.style.padding = "2em 2em 0"; notes.forEach(function (n) { noteBox.appendChild(Para(n[0], n[1])); }); L.col.appendChild(noteBox);
    var listBox = h("div", ""); L.col.appendChild(listBox);
    var shownMods = [];
    function showDetails(k) {
      if (!det) return;
      det.col.textContent = "";
      var m = k && /^m:/.test(k) ? wmod(k.slice(2)) : null;
      if (!m) { var e = h("div", "empty"); e.appendChild(T("Select a mod", "c", "A0A0A0")); e.appendChild(T("to see what it does.", "c", "707070")); det.col.appendChild(e); det.sync(); return; }
      var pad = h("div", ""); pad.style.padding = "4em 0 0";
      modDetails(m, sc, resolveIds(scopeApi(sc).get()), det.colW, true).forEach(function (n) { pad.appendChild(n); });
      det.col.appendChild(pad); det.sync();
    }
    function refillList() {
      listBox.textContent = ""; L.keys = []; L.vbox = null; L.onScroll = null;
      if (!man) { listBox.appendChild(Spinner("Loading catalog")); return; }
      if (man.failed || !man.mods.length) { var e0 = h("div", "empty"); e0.appendChild(T(man.failed ? "The mod catalog couldn't be loaded." : "The catalog is empty.", "c", "A0A0A0")); listBox.appendChild(e0); return; }
      var ql = filt.q.trim().toLowerCase();
      var list = mode === "world" ? ids.map(wmod).filter(Boolean) : man.mods.filter(function (m) {
        if (!visibleMod(m)) return false;
        if (filt.kind && m.kind !== filt.kind) return false;
        return !ql || (m.name + " " + m.description + " " + m.id + " " + m.author + " " + m.kind).toLowerCase().indexOf(ql) >= 0;
      });
      shownMods = list;
      if (!list.length) {
        var e = h("div", "empty");
        if (mode === "world") {
          e.appendChild(T("No mods in this world yet.", "c", "A0A0A0"));
          if (MODDABLE && editable) e.appendChild(Btn("Open Catalog", function () { tab = "catalog"; scope = "world"; render(); }, { w: 120, fid: "gocat" }));
        } else {
          e.appendChild(T(ql ? trimW("No mods match \"" + filt.q.trim() + "\"", L.colW - 8) : "No mods of this type.", "c", "A0A0A0"));
          e.appendChild(Btn("Clear filters", function () { filt = { q: "", kind: "" }; render(); }, { w: 120, fid: "clr" }));
        }
        listBox.appendChild(e); L.sync(); return;
      }
      var bw = L.colW >= 250 ? 50 : 46;
      var tmp = { col: listBox, keys: L.keys, rowH: L.rowH, sc: L.sc };
      fillRows(tmp, list.map(function (m) { return { key: "m:" + m.id, m: m }; }), function (it) {
        var m = it.m;
        var r = Row({ key: it.key, icon: modIcon(m), name: m.name, tag: L.colW >= 230 ? [m.kind, KC[m.kind]] : null, desc: m.description, status: modStatus(m, ids),
          tip: wide ? null : modTip(m), btn: modBtn(m, sc, ids, bw), open: function () { openModPage(m, sc); } });
        if (!wide) r._openAlways = true; else r._open = null;
        return r;
      });
      if (tmp.vbox) { L.vbox = tmp.vbox; L.onScroll = tmp.onScroll; }
      markSel(); L.sync();
      if (det && (!selKey || !list.some(function (m) { return "m:" + m.id === selKey; }))) showDetails(selKey);
    }
    onSelect = function (k) { showDetails(k); };
    refillList();
    showDetails(selKey);
    if (mode === "world") {
      var ld = loadedMods();
      L.col.appendChild(Para("Loaded this session: " + (ld.length ? ld.map(function (id) { var x = wmod(id); return x ? x.name : id; }).join(", ") : "none") + ((man && man.failed) ? "  (catalog unavailable)" : ""), "606060"));
    }
    if (!(mode === "catalog" && Hg < 200)) toolbar(s.ft, [doneSpec()]);
  }

  /* ---- client mods (window.achClient or the built-in list): Video Settings style two-column buttons */
  var selfSet = 0, uiDrag = false;
  var GROUPS = { performance: "Performance", visual: "Visual", hud: "HUD", controls: "Controls", utility: "Utility" };
  function colorStr(v) { if (typeof v === "number") return "#" + ("000000" + (v & 0xFFFFFF).toString(16)).slice(-6).toUpperCase(); v = String(v || ""); return /^#?[0-9a-f]{6}$/i.test(v) ? "#" + v.replace("#", "").toUpperCase() : "#FFFFFF"; }
  function colorOut(str, like) { return typeof like === "number" ? parseInt(str.slice(1), 16) : str; }
  function cstatus(id) { try { return window.achClient && window.achClient.status ? window.achClient.status(id) : null; } catch (e) { return null; } }
  function keyName(code) { if (!code) return "None"; return String(code).replace(/^Key/, "").replace(/^Digit/, "").replace(/^Arrow/, "").replace(/Left$|Right$/, function (x) { return " " + x; }); }
  function optControl(def, o, w, info) {
    var key = def.id + "." + o.key, get = function () { return cGet(def.id, o); };
    function put(v) { selfSet++; try { cPut(def.id, o, v); } finally { selfSet--; } }
    var type = o.type || (typeof o.def === "boolean" ? "bool" : typeof o.def === "number" ? "number" : "text");
    var inf = o.label + (o.desc ? ": " + o.desc : "");
    if (type === "bool") return Cycle(o.label, [[true, "ON"], [false, "OFF"]], function () { return !!get(); }, put, { w: w, fid: "o:" + key, info: inf });
    if (type === "choice") {
      var vals = (o.choices || []).map(function (c) { return c && typeof c === "object" ? [c.value, c.label || String(c.value)] : [c, String(c)]; });
      if (!vals.length) vals = [[get(), String(get())]];
      return Cycle(o.label, vals, get, put, { w: w, fid: "o:" + key, info: inf });
    }
    if (type === "number") {
      var mn = o.min != null ? o.min : 0, mx = o.max != null ? o.max : 1;
      return Slider(o.label, mn, mx, o.step || 0, function () { var v = Number(get()); return isFinite(v) ? v : mn; }, function (v) { uiDrag = true; put(v); setTimeout(function () { uiDrag = false; }, 400); }, { w: w, fid: "o:" + key, info: inf });
    }
    if (type === "text" && o.hint === "key") {
      var kb = Btn(o.label + ": " + keyName(get()), function () {
        kb.setLabel("> " + o.label + ": ? <"); keyCap = function (code) { put(code); kb.setLabel(o.label + ": " + keyName(get())); };
      }, { w: w, fid: "o:" + key, info: inf + " (click, then press a key; Esc = none)" });
      return kb;
    }
    var wrap = h("div", ""); wrap.style.width = em(w);
    if (type === "color") {
      var cur = colorStr(get()), like = get(), sws = [], hex;
      var lab = h("div", "frow"); lab.style.margin = "0 0 2em"; lab.appendChild(T(o.label + ": ", "", "A0A0A0")); var prev = h("div", "sw"); prev.style.background = cur; prev.style.width = prev.style.height = "10em"; lab.appendChild(prev); wrap.appendChild(lab);
      var row = h("div", "frow"); row.style.alignItems = "center"; row.style.margin = "0";
      var swb = h("div", "sws"); swb.style.width = em(Math.min(192, Math.floor((w - 64) / 12) * 12) || 96);
      COL.forEach(function (c, i) {
        var s2 = h("div", "sw" + (cur === "#" + c ? " on" : "")); s2.style.background = "#" + c; s2.tabIndex = 0; s2.dataset.fid = "c:" + key + i; s2.setAttribute("role", "button"); s2.setAttribute("aria-label", "#" + c);
        function pick() { put(colorOut("#" + c, like)); sws.forEach(function (q) { q.classList.remove("on"); }); s2.classList.add("on"); prev.style.background = "#" + c; if (hex) hex.input.value = "#" + c; }
        s2.addEventListener("click", pick); s2.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); pick(); } });
        swb.appendChild(s2); sws.push(s2);
      });
      row.appendChild(swb);
      hex = Field(cur, "#RRGGBB", function (v) {
        if (/^#?[0-9a-f]{6}$/i.test(v)) { var c2 = "#" + v.replace("#", "").toUpperCase(); put(colorOut(c2, like)); prev.style.background = c2; sws.forEach(function (q, i) { q.classList.toggle("on", "#" + COL[i] === c2); }); }
      }, { w: 60, fid: "hex:" + key, max: 7 });
      row.appendChild(hex); wrap.appendChild(row); wrap._span = true; wrap._info = inf;
      return wrap;
    }
    var lab2 = T(o.label, "one", "A0A0A0"); lab2.style.marginBottom = ".25em"; wrap.appendChild(lab2);
    wrap.appendChild(Field(String(get() == null ? "" : get()), "", function (v) { put(v); }, { w: w, fid: "o:" + key, max: 80 }));
    wrap._span = true; wrap._info = inf;
    return wrap;
  }
  function gridOf(nodes, cellW, cols) {
    var g = h("div", "grid"); g.style.gridTemplateColumns = "repeat(" + cols + "," + cellW + "em)";
    nodes.forEach(function (n) { if (n._span && cols > 1) n.style.gridColumn = "1 / span " + cols; if (n._span) n.style.width = em(cols * cellW + (cols - 1) * 4); g.appendChild(n); });
    return g;
  }
  function cellMetrics(colW) { var two = colW >= 250, cw2 = two ? Math.min(150, Math.floor((colW - 4) / 2)) : Math.min(310, colW); return { cols: two ? 2 : 1, w: cw2 }; }
  function infoLine(box, str) {
    box.textContent = "";
    wrapLines(str, Math.min(Wg - 16, 400)).slice(0, 2).forEach(function (l) { var t = T(l, "c", "A0A0A0"); box.appendChild(t); });
  }
  function bindInfo(container, box, dflt) {
    function upd(e) { var n = e.target; while (n && n !== container) { if (n._info) { infoLine(box, n._info); return; } n = n.parentNode; } }
    container.addEventListener("pointerover", upd); container.addEventListener("focusin", upd);
    container.addEventListener("pointerleave", function () { infoLine(box, dflt); });
    infoLine(box, dflt);
  }
  function openClientOptions(d) {
    var defs0 = d;
    var h2 = KitScreen({ title: d.name, subtitle: "Settings", list: true, width: 310, dim: ctx && ctx.screen === "pause",
      body: function () {
        var d2 = cdefById(defs0.id) || defs0, cm = cellMetrics(Math.min(310, Wg - 20)), nodes = [];
        var on = cOn(d2.id);
        nodes.push(Cycle(d2.name, [[true, "ON"], [false, "OFF"]], function () { return cOn(d2.id); }, function (v) { selfSet++; try { cSet(d2.id, v); } finally { selfSet--; } }, { w: cm.w, fid: "en:" + d2.id, info: d2.desc }));
        (d2.options || []).forEach(function (o) { nodes.push(optControl(d2, o, cm.w)); });
        var out = [Para(d2.desc || "", "A0A0A0", "c")];
        var st = cstatus(d2.id); if (st && (st.state === "waiting" || st.state === "unavailable" || st.state === "error" || st.state === "degraded")) out.push(Para((st.state === "error" ? "\u00a7c" : "\u00a76") + (st.msg || st.state), null, "c"));
        else if (d2.needs === "modapi" && window.achClient && window.achClient.hasModAPI && !window.achClient.hasModAPI()) out.push(Para("\u00a76Needs the modded 1.8.8 client (ModAPI). Does nothing here.", null, "c"));
        out.push(gridOf(nodes, cm.w, cm.cols));
        return out;
      },
      buttons: [{ label: "Done" }] });
    return h2;
  }
  function viewClient(s) {
    var defs = clientDefs(), lw = Wg, colW = Math.min(lw - 20, 310), cm = cellMetrics(colW);
    var L = List({ w: lw, colW: cm.cols * cm.w + (cm.cols - 1) * 4, label: "Client mods" });
    s.bd.appendChild(L.el);
    var groups = [], gi = {};
    defs.forEach(function (d) { var g = GROUPS[d.group] || d.group || "Client mods"; if (!(g in gi)) { gi[g] = groups.length; groups.push({ name: g, defs: [] }); } groups[gi[g]].defs.push(d); });
    if (!defs.length) { var e = h("div", "empty"); e.appendChild(T("No client mods available.", "c", "A0A0A0")); L.col.appendChild(e); }
    var hasApi = !(window.achClient && window.achClient.hasModAPI) || window.achClient.hasModAPI();
    groups.forEach(function (g) {
      var gh = h("div", "gh"); gh.appendChild(T("\u00a7n" + g.name, "", "FFFFFF")); L.col.appendChild(gh);
      var cells = g.defs.map(function (d) {
        var on = cOn(d.id), hasOpt = d.options && d.options.length, st = cstatus(d.id), dim = !hasApi && d.needs === "modapi";
        var inf = "\u00a7f" + d.name + "\u00a77: " + (d.desc || "") + (dim ? " \u00a76(needs the modded 1.8.8 client)" : st && st.state === "waiting" ? " \u00a76(waiting for the game)" : "");
        var cell = h("div", "cell"); cell._info = inf;
        var tb = Btn(d.name + ": " + (on ? "ON" : "OFF"), function () { selfSet++; try { cSet(d.id, !cOn(d.id)); } finally { selfSet--; } render(); },
          { w: cm.w - (hasOpt ? 24 : 0), fid: "cm:" + d.id, info: inf, color: dim ? "A0A0A0" : null });
        cell.appendChild(tb);
        if (hasOpt) { var ob = Btn("...", function () { openClientOptions(d); }, { w: 20, fid: "co:" + d.id, tip: [d.name + " settings"], info: inf + " \u00a7e[... = settings]" }); ob.setAttribute("aria-label", d.name + " settings"); cell.appendChild(ob); }
        return cell;
      });
      L.col.appendChild(gridOf(cells, cm.w, cm.cols));
    });
    var info = h("div", "info"); info.style.width = em(Math.min(Wg - 16, 400));
    if (Hg >= 200) s.ft.appendChild(info);
    bindInfo(s.bd, info, hasClient() ? "Works in singleplayer, LAN and on servers. \u00a7e...\u00a77 = settings." : "Client mods work in singleplayer, on LAN and on any server.");
    var specs = [];
    if (hasClient() && typeof window.achClient.openEditor === "function") specs.push(bspec("Move HUD...", function () { closeMenu(); try { window.achClient.openEditor(); } catch (e) { toast("Couldn't open the HUD editor.", true); } }, 150, { fid: "hud", min: 70 }));
    specs.push({ w: 150, min: 90, make: function (w) { return Cycle("Hub size", [[0, "Auto"], [1, "Larger"], [2, "Largest"], [-2, "Smallest"], [-1, "Smaller"]], function () { return sizePref; }, function (v) { sizePref = v; try { localStorage.setItem(LS_UI, String(v)); } catch (e) {} layout(); }, { w: w, fid: "hubsize", info: "Size of this menu. Auto picks the largest size that fits your screen." }); } });
    if (compact()) specs.push(doneSpec(100)); 
    toolbar(s.ft, specs);
    if (!compact()) toolbar(s.ft, [doneSpec()]);
  }

  /* ---- resource packs */
  function nameOf(p) { return String(p.title || p.name || p.id || "pack").replace(/\.zip$/i, ""); }
  /* The installed-pack list is read from the game's storage ASYNCHRONOUSLY and cached in PK.cache.
     (UIFIX) It used to call achPacks.list() on EVERY render and schedule another render when it resolved: an endless
     render loop while the Resource Packs tab was open. Every loop rebuilt all buttons, so clicks whose mousedown and
     mouseup landed on different (replaced) buttons were lost - Browse Modrinth / Share / tabs "did nothing" - lists
     could not be scrolled or dragged, and a CPU core stayed busy. Now: load once when the tab is shown, again on a
     pack change event or after an operation, and re-render only when the result actually changed. */
  function packsLoad() {
    if (!hasPacks()) return;
    if (PK.loading) { PK.again = true; return; }
    PK.loading = true; PK.at = Date.now();
    var p; try { p = Promise.resolve(window.achPacks.list()); } catch (e) { p = Promise.reject(e); }
    p.then(function (arr) {
      arr = Array.isArray(arr) ? arr : [];
      var sig = JSON.stringify(arr.map(function (x) { return [x.id, x.name, x.enabled, x.applied, x.order, x.size, x.compatible, x.icon ? 1 : 0, x.description]; }));
      var ch = PK.cache === null || PK.err !== null || sig !== PK.sig; PK.sig = sig; PK.cache = arr; PK.err = null; return ch;
    }, function (e) {
      var m = String((e && e.message) || e || "unknown error"), ch = PK.err !== m || PK.cache === null; PK.err = m; if (PK.cache === null) PK.cache = []; return ch;
    }).then(function (ch) {
      PK.loading = false; PK.at = Date.now();
      if (PK.again) { PK.again = false; packsLoad(); }
      if (ch && open) schedule();
    });
  }
  function packsWatch(on) {
    try {
      if (on && !PK.unsub && window.achPacks && typeof window.achPacks.onChange === "function") PK.unsub = window.achPacks.onChange(function () { packsLoad(); });
      else if (!on && PK.unsub) { PK.unsub(); PK.unsub = null; }
    } catch (e) {}
  }
  function packItems() {
    var out = [];
    if (hasPacks()) {
      if (PK.cache === null || (!PK.loading && Date.now() - PK.at > 5000)) packsLoad();
      var l = PK.cache || [];
      l.forEach(function (p) { out.push({ key: "p:" + (p.id || p.name), name: String(p.name), title: nameOf(p), enabled: !!p.enabled, applied: p.applied !== false, order: p.order || 0, icon: p.icon || "", desc: p.description || "", size: p.size || 0, compatible: p.compatible !== false, live: true }); });
    } else packsHere().forEach(function (p) {
      var queued = queue.some(function (f) { return f.name === p.file; });
      out.push({ key: "p:" + p.id, name: p.file || p.title, title: p.title, enabled: null, order: 0, icon: p.icon || "", desc: "", size: 0, live: false, queued: queued, sid: p.id });
    });
    return out;
  }
  function packIcon(url) { if (url) { try { var u = new URL(url, location.href); if (/^(data:image\/|blob:)/i.test(url) || u.origin === location.origin || cdn(url)) return { url: url }; } catch (e) {} } return { url: UI_BASE + "unknown_pack.png" }; }
  function packStatus(p) {
    if (!p.live) return p.queued ? "\u00a7eAdded (waiting): press " + OPENBTN : "\u00a7aAdded \u00a77- turn it on in Options > " + (VER === "1.5.2" ? "Texture Packs" : "Resource Packs");
    if (PK.busy[p.name]) return "\u00a7bWorking...";
    var sz = p.size ? " \u00a78- \u00a77" + mb(p.size) : "";
    var st = p.enabled ? (p.applied ? "\u00a7aEnabled" : "\u00a7aEnabled \u00a76- reload to apply") : "\u00a7eAdded";
    if (!p.compatible) st += " \u00a7c(old format)";
    return st + sz;
  }
  function packFor(proj) {
    var rec = store.packs.filter(function (x) { return x.id === proj.project_id; })[0]; if (!rec) return null;
    if (!hasPacks()) return { live: false, rec: rec };
    var f = rec.file || "", l = PK.cache || []; if (PK.cache === null) packsLoad();
    var hit = (Array.isArray(l) ? l : []).filter(function (p) { return p.name === f || p.name === f.replace(/\.zip$/i, "") || p.id === f || p.id === f.replace(/\.zip$/i, ""); })[0];
    return hit ? { live: true, rec: rec, p: hit } : null;
  }
  function packOp(op, p, arg) {
    PK.busy[p.name] = 1; schedule();
    var fin = function () { delete PK.busy[p.name]; packsLoad(); render(); };
    try { Promise.resolve(window.achPacks[op](p.name, arg)).then(function (r) { if (r && r.needsReload) toast("Reload the game to apply the pack change.", false, "Resource Packs"); fin(); }, function (e) { toast((e && e.message) || "Pack operation failed.", true); fin(); }); }
    catch (e) { toast((e && e.message) || "Pack operation failed.", true); fin(); }
  }
  function removePack(it) {
    if (!it) return;
    confirmDlg({ title: "Remove " + it.title + "?", message: "The pack is deleted from this game. You can add it again later.", yes: "Remove", no: "Cancel", dim: ctx && ctx.screen === "pause" }).then(function (ok) {
      if (!ok) return;
      if (it.live) { Promise.resolve(window.achPacks.remove(it.name)).then(function () { toast(it.title + " removed."); selKey = null; packsLoad(); render(); }, function (e) { toast((e && e.message) || "Couldn't remove the pack.", true); }); }
      else { store.packs = store.packs.filter(function (x) { return x.id !== it.sid; }); save(); selKey = null; toast(it.title + " removed from the list."); render(); }
    });
  }
  function viewPacks(s) {
    var items = packItems(), avail = items.filter(function (p) { return p.enabled !== true; }), sel = items.filter(function (p) { return p.enabled === true; }).sort(function (a2, b) { return a2.order - b.order; });
    var two = Wg >= 400, cw2 = two ? Math.min(200, Math.floor((Wg - 16) / 2)) : Math.min(Wg - 20, 320);
    function rowFor(p, i, arr, selected) {
      var ar = null;
      if (p.live && !PK.busy[p.name]) {
        ar = selected ? { deselect: function () { packOp("setEnabled", p, false); } } : { select: function () { packOp("setEnabled", p, true); } };
        if (selected && i > 0) ar.up = function () { packOp("move", p, "up"); };
        if (selected && i < arr.length - 1) ar.down = function () { packOp("move", p, "down"); };
      }
      return Row({ key: p.key, icon: packIcon(p.icon), name: p.title, desc: p.desc, status: packStatus(p), arrows: ar,
        tip: [p.title].concat(p.desc ? ["\u00a77" + p.desc] : []), act: p.live ? function () { packOp("setEnabled", p, !p.enabled); } : null });
    }
    function empty(L, a, b) { var e = h("div", "empty"); e.style.paddingTop = "8em"; e.appendChild(T(a, "c", "A0A0A0")); if (b) e.appendChild(T(b, "c", "606060")); L.col.appendChild(e); }
    function section(L, title, arr, selected) {
      listHead(L, title);
      if (hasPacks() && PK.cache === null) { L.col.appendChild(Spinner("Reading the game's packs")); return; }
      if (PK.err && !selected) { var er = h("div", "empty"); er.style.paddingTop = "2em"; er.appendChild(T("\u00a7cCouldn't read the game's packs.", "c")); er.appendChild(T(PK.err.slice(0, 120), "c wrap", "808080")); L.col.appendChild(er); }
      if (!arr.length) { if (selected) empty(L, "No packs selected.", COARSE ? "Select one, then Use." : "Click a pack's icon to use it."); else empty(L, hasPacks() ? "No more packs." : "No packs added yet.", "Add file... or Browse Modrinth"); return; }
      fillRows(L, arr.map(function (p, i) { return { key: p.key, p: p, i: i }; }), function (it) { return rowFor(it.p, it.i, arr, selected); });
    }
    if (two) {
      var gapL = Math.floor((Wg - 2 * cw2 - 8) / 2);
      var wrapL = h("div", ""); wrapL.style.cssText = "display:flex;gap:8em;flex:1;min-height:0;margin-left:" + gapL + "em";
      var La = List({ w: cw2, colW: cw2 - 8, label: "Available packs", sbGap: 1 }), Ls = List({ w: cw2, colW: cw2 - 8, label: "Selected packs", sbGap: 1 });
      La.col.style.marginLeft = "0"; Ls.col.style.marginLeft = "0";
      wrapL.appendChild(La.el); wrapL.appendChild(Ls.el); s.bd.appendChild(wrapL);
      section(La, "Available", avail, false); section(Ls, "Selected", sel, true);
    } else {
      var L = List({ w: Wg, colW: cw2, label: "Resource packs" }); s.bd.appendChild(L.el);
      section(L, "Selected", sel, true); var sp = h("div", "sp6"); L.col.appendChild(sp); section(L, "Available", avail, false);
    }
    var it = items.filter(function (p) { return p.key === selKey; })[0];
    var selIdx = it && it.enabled ? sel.indexOf(sel.filter(function (p) { return p.key === it.key; })[0]) : -1;
    var row1 = [bspec("Add file...", addFileDialog, 100, { fid: "addf", min: 60 }), bspec("Browse Modrinth", function () { PK.mode = "browse"; selKey = null; render(); }, 120, { fid: "brw", min: 70, alt: "Modrinth" })];
    var acts = [
      bspec(it && it.enabled ? "Disable" : "Use", function () { if (it && it.live) packOp("setEnabled", it, !it.enabled); }, 70, { fid: "pen", disabled: !it || !it.live, min: 40, br: !compact() }),
      bspec("Up", function () { if (it) packOp("move", it, "up"); }, 40, { fid: "pup", disabled: !it || !it.live || !it.enabled || selIdx <= 0, min: 28 }),
      bspec("Down", function () { if (it) packOp("move", it, "down"); }, 44, { fid: "pdn", disabled: !it || !it.live || !it.enabled || selIdx < 0 || selIdx >= sel.length - 1, min: 30 }),
      bspec("Remove", function () { removePack(it); }, 60, { fid: "rmv", disabled: !it, min: 44 })
    ];
    if (compact()) toolbar(s.ft, row1.concat(acts).concat([doneSpec(80)]));
    else { toolbar(s.ft, row1.concat(acts)); toolbar(s.ft, [doneSpec()]); }
    onSelect = function () { schedule(); };
  }
  /* Modrinth browse (FX): packs for THIS game version only (MR_VERS), one continuous list. The next page is fetched
     before you reach the end (about two screens ahead) and its rows are APPENDED to the open list in place - no
     re-render, so wheel / trackpad / touch momentum and the scrollbar drag are never interrupted. Search runs as you
     type (debounced) or on Enter; Sort re-queries. Clear loading / empty / error states; errors keep what was loaded. */
  var S = { q: "", sort: "downloads", hits: [], total: 0, per: 40, busy: false, loaded: false, err: "", seq: 0, more: false, view: null, qT: 0 };
  function mrUrl(off) {
    var f = JSON.stringify([MR_VERS.map(function (v) { return "versions:" + v; }), ["project_type:resourcepack"]]);
    return API + "/search?limit=" + S.per + "&offset=" + off + "&index=" + encodeURIComponent(S.sort) + "&facets=" + encodeURIComponent(f) + (S.q ? "&query=" + encodeURIComponent(S.q) : "");
  }
  function search(append) {
    if (append && (S.busy || S.err || S.hits.length >= S.total)) return;
    var my = ++S.seq, off = append ? S.hits.length : 0;
    S.busy = true; S.more = !!append; S.err = "";
    if (!append) { S.hits = []; S.total = 0; S.loaded = false; }
    if (append && browseLive()) browseTail(); else schedule();
    var ctl = typeof AbortController === "function" ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, 20000);
    fetch(mrUrl(off), ctl ? { signal: ctl.signal } : undefined)
      .then(function (r) { if (!r.ok) throw new Error(r.status === 429 ? "Modrinth is busy (rate limit). Wait a moment." : "Modrinth answered HTTP " + r.status + "."); return r.json(); })
      .then(function (d) {
        if (my !== S.seq) return;
        var seen = {}, add = []; S.hits.forEach(function (x) { seen[x.project_id] = 1; });
        (d && Array.isArray(d.hits) ? d.hits : []).forEach(function (x) { if (x && x.project_id && !seen[x.project_id]) { seen[x.project_id] = 1; S.hits.push(x); add.push(x); } });
        S.total = Math.max(Number(d && d.total_hits) || 0, S.hits.length);
        if (!add.length) S.total = S.hits.length;   // the API ran out early: stop asking
        S.loaded = true; S.busy = false; S.more = false;
        if (append && browseLive()) { browseAppend(add); return; }
        render();
        if (!append) { var V = S.view; if (V && V.L.sc.isConnected) V.L.sc.scrollTop = 0; }
      })
      .catch(function (e) {
        if (my !== S.seq) return;
        S.err = e && e.name === "AbortError" ? "Modrinth did not answer in time." : String((e && e.message) || "Couldn't reach Modrinth.");
        if (/NetworkError|Failed to fetch|Load failed/i.test(S.err)) S.err = "Couldn't reach Modrinth. Check your connection.";
        S.loaded = true; S.busy = false; S.more = false;
        if (append && browseLive()) browseTail(); else render();
      })
      .then(function () { clearTimeout(to); });
  }
  function browseLive() { var V = S.view; return !!(V && open && tab === "packs" && PK.mode === "browse" && !requiredView && V.L.el.isConnected); }
  function browseRow(p) {
    var id = p.project_id, pf = packFor(p), busy = !!PK.dl[id], st, lab, fn, V = S.view;
    if (busy) { st = "\u00a7bDownloading..."; lab = "..."; fn = null; }
    else if (!pf) { st = "\u00a77Not added"; lab = "Add"; fn = function () { PK.dl[id] = 1; browseRefreshRow(id); installPack(p, function () { delete PK.dl[id]; if (browseLive()) browseRefreshRow(id); else render(); }); }; }
    else if (!pf.live) { st = "\u00a7aAdded \u00a77- " + (VER === "1.5.2" ? "Options > Texture Packs" : "Options > Resource Packs"); lab = "Added"; fn = null; }
    else if (PK.busy[pf.p.name]) { st = "\u00a7bWorking..."; lab = "..."; fn = null; }
    else if (pf.p.enabled) { st = "\u00a7aEnabled"; lab = "Disable"; fn = function () { packOp("setEnabled", pf.p, false); }; }
    else { st = "\u00a7eAdded"; lab = "Use"; fn = function () { packOp("setEnabled", pf.p, true); }; }
    var ic = cdn(p.icon_url);
    return Row({ key: "r:" + id, icon: ic ? { url: ic } : { url: UI_BASE + "unknown_pack.png" }, name: p.title, desc: p.description, status: st + " \u00a78- \u00a77" + fmt(p.downloads || 0) + " downloads",
      tip: ["\u00a7f" + p.title, "\u00a77" + (p.description || ""), "\u00a78by " + p.author + " - " + fmt(p.downloads || 0) + " downloads"],
      btn: { label: lab, w: V ? V.bw : 56, disabled: !fn, fn: fn, fid: "pb:" + id } });
  }
  function browseRefreshRow(id) {
    var V = S.view; if (!V) return;
    var old = V.L.col.querySelector('.row[data-k="r:' + id + '"]'), p = S.hits.filter(function (x) { return x.project_id === id; })[0];
    if (!old || !p) return;
    var r = browseRow(p); old.replaceWith(r); markSel();
  }
  function browseAppend(add) {
    var V = S.view, fr = document.createDocumentFragment();
    add.forEach(function (p) { var r = browseRow(p); fr.appendChild(r); V.L.keys.push("r:" + p.project_id); });
    V.L.col.insertBefore(fr, V.tail);
    browseTail(); markSel(); V.L.sync();
    setTimeout(V.near, 30);
  }
  /* the end of the list: spinner while loading, retry on error, "that's all" at the end */
  function browseTail() {
    var V = S.view; if (!V) return;
    var t = V.tail; t.textContent = "";
    if (S.busy && S.more) t.appendChild(Spinner("Loading more"));
    else if (S.err) { t.appendChild(T("\u00a7c" + S.err.slice(0, 80), "c wrap")); t.appendChild(Btn("Try again", function () { S.err = ""; search(true); }, { w: 100, fid: "retry2" })); }
    else if (S.hits.length < S.total) t.appendChild(Btn("Load more", function () { search(true); }, { w: 100, fid: "more" }));
    else if (S.hits.length) t.appendChild(T("\u00a78That's all " + S.hits.length + " " + VER + " pack" + (S.hits.length === 1 ? "" : "s") + ".", "c"));
    if (V.info) V.info.setLabel(S.hits.length ? S.hits.length + " of " + fmt(S.total) : (S.busy ? "Searching..." : "Modrinth"));
  }
  function viewBrowse(s) {
    if (!S.loaded && !S.busy) setTimeout(function () { if (!S.loaded && !S.busy) search(false); }, 0);
    var fld, V = { L: null, tail: null, info: null, bw: 56, near: null }; S.view = V;
    var go = function () { clearTimeout(S.qT); var v = (fld ? fld.input.value : S.q).trim(); if (v !== S.q || !S.loaded || S.err) { S.q = v; search(false); } };
    toolbar(s.ext, [
      { w: 200, min: 90, make: function (w) { fld = Field(S.q, "Search " + VER + " resource packs...", function (v) { clearTimeout(S.qT); S.qT = setTimeout(go, 450); }, { w: w, fid: "pq", max: 60, enter: go }); return fld; } },
      bspec("Search", go, 56, { fid: "go", min: 44 }),
      { w: 110, min: 80, make: function (w) { return Cycle("Sort", [["downloads", "Popular"], ["follows", "Followed"], ["updated", "Updated"], ["newest", "Newest"], ["relevance", "Best match"]], function () { return S.sort; }, function (v) { S.sort = v; search(false); }, { w: w, fid: "sort" }); } }
    ], { maxW: Math.min(Wg - 8, 420) });
    var L = List({ w: Wg, colW: Math.min(Wg - 20, 320), label: "Modrinth resource packs for " + VER }); s.bd.appendChild(L.el); V.L = L;
    if (!hasPacks()) L.col.appendChild(Para(VER === "1.5.2" ? "Minecraft 1.5.2 uses old texture packs: Modrinth packs made for 1.6+ load but change little or nothing. Added packs go in when you press " + OPENBTN + " in Options > Texture Packs." : queue.length ? queue.length + " pack(s) ready. In the game press " + OPENBTN + " (Options > Resource Packs) once for each." : "Added packs go in when you press " + OPENBTN + " in Options > Resource Packs.", "A0A0A0"));
    if (S.busy && !S.more) L.col.appendChild(Spinner(S.q ? "Searching Modrinth for \"" + S.q.slice(0, 24) + "\"" : "Loading " + VER + " packs from Modrinth"));
    else if (S.err && !S.hits.length) { var e = h("div", "empty"); e.appendChild(T("\u00a7c" + S.err.slice(0, 80), "c wrap")); e.appendChild(Btn("Try again", function () { S.err = ""; search(false); }, { w: 100, fid: "retry" })); L.col.appendChild(e); }
    else if (S.loaded && !S.hits.length) {
      var e2 = h("div", "empty");
      if (S.q) { e2.appendChild(T("No " + VER + " packs match \"" + S.q.slice(0, 30) + "\".", "c", "A0A0A0")); e2.appendChild(Btn("Clear search", function () { S.q = ""; search(false); }, { w: 100, fid: "clrq" })); }
      else { e2.appendChild(T("Modrinth has no resource packs for Minecraft " + VER + ".", "c", "A0A0A0")); e2.appendChild(T("Use Add file... with a .zip you trust.", "c wrap", "808080")); }
      L.col.appendChild(e2);
    }
    else if (S.hits.length) {
      V.bw = L.colW >= 250 ? 56 : 48;
      var fr = document.createDocumentFragment();
      S.hits.forEach(function (p) { fr.appendChild(browseRow(p)); L.keys.push("r:" + p.project_id); });
      L.col.appendChild(fr);
      V.tail = h("div", "empty"); V.tail.style.padding = "4em 0 6em"; L.col.appendChild(V.tail);
      /* endless scroll: prefetch when less than ~2 screens are left below (also when the first page does not fill the list) */
      V.near = function () {
        var sc = L.sc; if (!browseLive() || S.view !== V || !sc.clientHeight) return;
        if (!S.busy && !S.err && S.hits.length < S.total && sc.scrollHeight - sc.scrollTop - sc.clientHeight < Math.max(2 * sc.clientHeight, 300 * SC)) search(true);
      };
      L.onScroll = V.near;
      setTimeout(V.near, 60);
    }
    var foot = [{ w: 110, min: 60, make: function (w) { V.info = Btn("Modrinth", null, { w: w, fid: "pinfo", disabled: true }); return V.info; } },
      bspec("Installed packs", function () { PK.mode = "installed"; selKey = null; S.view = null; render(); }, 130, { fid: "inst", min: 70 }), doneSpec(130)];
    toolbar(s.ft, foot);
    if (V.tail) browseTail(); else if (V.info) V.info.setLabel(S.busy ? "Searching..." : "Modrinth");
  }
  function addFileDialog() {
    var inp = document.createElement("input"); inp.type = "file"; inp.accept = ".zip,application/zip"; inp.multiple = true;
    inp.addEventListener("change", function () {
      Array.prototype.forEach.call(inp.files, function (f) {
        if (!/\.zip$/i.test(f.name)) { toast(f.name + " is not a .zip resource pack.", true); return; }
        if (f.size > MAX_MB * 1048576) { toast(f.name + " is " + mb(f.size) + ". Over " + MAX_MB + " MB can freeze the browser.", true); return; }
        var fname = f.name.replace(/[^\w .()+\-]/g, "_");
        if (hasPacks() && typeof window.achPacks.add === "function") Promise.resolve(window.achPacks.add(f, fname)).then(function () { toast(fname + " was added to the game."); render(); }, function (e) { toast((e && e.message) || "Couldn't add the pack.", true); });
        else { queue.push(new File([f], fname, { type: "application/zip" })); toast(fname + " is ready. In the game press " + OPENBTN + "."); render(); }
      });
    });
    nativeClick.call(inp);
  }

  /* ---- share */
  /* Clipboard API first; inside the arcade's frame it can be blocked, so fall back to a hidden textarea +
     execCommand("copy") (allowed during a click), and finally select the code on screen for Ctrl+C. */
  function copyLegacy(text) {
    /* the helper textarea lives INSIDE the hub's shadow root: focusing it does not blur the hub into the game page,
       and the hub keeps keyboard focus afterwards (UIFIX: focus used to end up on <body>, so the next keys went to the game) */
    var back = root.activeElement;
    var ta = document.createElement("textarea"); ta.value = text; ta.setAttribute("readonly", ""); ta.setAttribute("aria-hidden", "true"); ta.tabIndex = -1;
    ta.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none;border:0;padding:0;margin:0";
    rootEl.appendChild(ta);
    var ok = false; try { ta.focus({ preventScroll: true }); ta.select(); ta.setSelectionRange(0, text.length); ok = document.execCommand("copy"); } catch (e) {}
    ta.remove();
    try { if (back && back.isConnected) back.focus({ preventScroll: true }); } catch (e) {}
    return ok;
  }
  /* selection helpers: ShadowRoot.getSelection exists only in Chromium; Firefox/Safari keep shadow-DOM selections in
     window.getSelection() (FX) */
  function docSel() { try { return (typeof root.getSelection === "function" && root.getSelection()) || window.getSelection(); } catch (e) { return null; } }
  function selectText(el) { try { var r = document.createRange(); r.selectNodeContents(el); var sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(r); return true; } catch (e) { return false; } }
  function copy(text, okMsg, selEl) {
    var done = false;
    var fin = function (ok) {
      if (done) return; done = true;
      if (!ok && selEl) selectText(selEl);
      toast(ok ? okMsg : "Your browser blocked copying. The code is selected: press Ctrl+C (Cmd+C on Mac).", !ok);
    };
    if (copyLegacy(text)) { fin(true); return; }
    try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(function () { fin(true); }, function () { fin(false); }); return; } } catch (e) {}
    fin(false);
  }
  function viewShare(s) {
    try { viewShareInner(s); } catch (e) {
      try { console.error("[mods] share view failed", e); } catch (x) {}
      s.bd.textContent = ""; s.bd.appendChild(Para("Share couldn\u2019t be shown (" + String(e && e.message || e).slice(0, 80) + "). Your mods are unaffected.", "FF5555"));
      toolbar(s.ft, [doneSpec()]);
    }
  }
  function viewShareInner(s) {
    var L = List({ w: Wg, colW: Math.min(Wg - 20, 320), label: "Share" }); s.bd.appendChild(L.el);
    var c = L.col, cwid = L.colW, code = makeCode();
    c.appendChild(Para("This code holds the mods of " + (ctx && ctx.screen && ctx.screen !== "main" ? "this world" : "your defaults") + " (" + resolveIds(shareWorldIds()).length + " world mod(s)), your client mods and resource packs. Friends who open the link are asked to add the same mods before they play.", "A0A0A0"));
    var bx = h("div", "box p"); var ct = T(code, "wrap sel", "55FFFF"); ct.style.wordBreak = "break-all"; bx.style.maxHeight = em(60); bx.style.overflowY = "auto"; bx.appendChild(ct); c.appendChild(bx);
    ct.dataset.fid = "code"; ct.title = "Click to select the whole code";
    ct.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    /* a plain click selects the whole code (then Ctrl+C works everywhere); a drag still selects just a part (FX) */
    ct.addEventListener("click", function (e) { e.stopPropagation(); var sl = docSel(); if (!sl || sl.isCollapsed || !String(sl)) selectText(ct); });
    var r1 = h("div", ""); toolbar(r1, [bspec("Copy invite link", function () { copy(inviteLink(), "Invite link copied. Share it with whoever is joining.", ct); }, 150, { fid: "sh1", min: 60 }), bspec("Copy code only", function () { copy(code, "Mod code copied.", ct); }, 150, { fid: "sh2", min: 60 })], { maxW: cwid, outer: cwid });
    r1.style.marginBottom = "8em"; c.appendChild(r1);
    /* World Converter (stage7 TRACK-WORLDCONV): move/convert worlds between 1.8.8, 1.12.2 and 1.5.2, export/import .zip */
    c.appendChild(Para("Worlds: copy a world to another Minecraft version (1.8.8, 1.12.2, 1.5.2) or export it as a .zip for another device.", "A0A0A0"));
    var rw = h("div", ""); toolbar(rw, [bspec("Convert worlds", function () {
      var from = VER === "1.8.8" ? "188" : VER === "1.5.2" ? "152" : "112";
      var u = new URL("../tools/world-converter.html?from=" + from, location.href).href;
      var w = null; try { w = window.open(u, "_blank"); if (w) w.opener = null; } catch (e) {}
      if (!w) toast("Open " + u + " in a new tab to convert worlds.");
    }, 150, { fid: "wconv", min: 80 })], { maxW: cwid, outer: cwid });
    rw.style.marginBottom = "8em"; c.appendChild(rw);
    c.appendChild(Para("LAN worlds: the host's world mods only exist in the host's game. Anyone joining over LAN should add the same world mods (use this code) and restart once, otherwise modded blocks and items won't show up for them.", "808080"));
    c.appendChild(Para("Got a code or link? Paste it here:", "FFFFFF"));
    var pf;
    function applyPaste() {
      var v = pf.input.value.trim(), m = /[?&]mods=([^&#\s]+)/.exec(v), set = parseCode(m ? m[1] : v);
      if (!set) { toast("That isn't a valid mod code.", true); return; }
      openRequired(set, "Shared mod set", true);
    }
    var r2 = h("div", ""); toolbar(r2, [{ w: cwid - 60, min: 80, make: function (w) { pf = Field("", "Paste a mod code or invite link", null, { w: w, fid: "paste", enter: applyPaste }); return pf; } }, bspec("Apply", applyPaste, 56, { fid: "apply", min: 40 })], { maxW: cwid, outer: cwid });
    r2.style.marginBottom = "8em"; c.appendChild(r2);
    c.appendChild(Para("Saved sets:", "FFFFFF"));
    var nmF;
    function saveSet() {
      var name = nmF.input.value.trim(); if (!name) { toast("Give the set a name.", true); return; }
      store.sets = store.sets.filter(function (x) { return x.name !== name; });
      store.sets.push({ name: name, ver: VER, code: makeCode() }); save(); toast("Saved " + name + "."); render();
    }
    var r3 = h("div", ""); toolbar(r3, [{ w: cwid - 92, min: 80, make: function (w) { nmF = Field("", "Name, e.g. Survival world", null, { w: w, fid: "setname", max: 40, enter: saveSet }); return nmF; } }, bspec("Save current", saveSet, 88, { fid: "saveset", min: 60 })], { maxW: cwid, outer: cwid });
    r3.style.marginBottom = "6em"; c.appendChild(r3);
    var sets = store.sets.filter(function (x) { return x.ver === VER; });
    sets.forEach(function (st) {
      var set = parseCode(st.code); if (!set) return;
      var r = Row({ key: "set:" + st.name, icon: { letter: "S" }, name: st.name, desc: (set.w || []).length + " world mod(s), " + set.m.length + " client mod(s), " + set.p.length + " pack(s)", status: "\u00a77Saved set",
        btn: { label: "Load", w: 40, fn: function () { openRequired(set, st.name, true); }, fid: "sl:" + st.name } });
      r.appendChild(Btn("Delete", function () { confirmDlg({ title: "Delete \"" + st.name + "\"?", message: "The saved set is removed. Mods stay as they are.", yes: "Delete", no: "Cancel" }).then(function (ok) { if (ok) { store.sets = store.sets.filter(function (x) { return x !== st; }); save(); render(); } }); }, { w: 44, fid: "sd:" + st.name }));
      r.lastChild.style.marginLeft = "4em";
      c.appendChild(r); L.keys.push(r.dataset.k);
    });
    if (!sets.length) c.appendChild(Para("No saved sets yet.", "606060"));
    if (RULES.length) {
      c.appendChild(Para("Servers with required mods:", "FFFFFF"));
      RULES.forEach(function (r) {
        var need = ruleSet(r), miss = missing(need), ok = !anyMissing(miss);
        var names = need.m.map(function (id) { return cdefById(id) ? cdefById(id).name : id; }).concat(need.w.map(function (id) { var x = wmod(id); return x ? x.name : id; })).concat(need.p.map(function (p) { return "pack " + p.id; }));
        var row = Row({ key: "srv:" + (r.match || r.name), icon: { letter: "!" }, name: r.name || r.match, desc: names.length ? "Needs: " + names.join(", ") : "No mods required", status: ok ? "\u00a7aReady" : "\u00a7cMissing mods",
          btn: ok ? null : { label: "Add", w: 40, fn: function () { openRequired(need, r.name || r.match, true); }, fid: "sr:" + r.match } });
        c.appendChild(row); L.keys.push(row.dataset.k);
      });
    }
    toolbar(s.ft, [doneSpec()]);
  }

  /* ---- required / apply set dialog */
  function openRequired(set, label, voluntary) {
    if (!open) { if (!ctx) ctx = { screen: "main", folder: null, display: null }; openMenu(); }
    requiredView = { set: set, label: label, voluntary: voluntary, added: false }; try { document.exitPointerLock(); } catch (e) {}
    render();
    catalog().then(function () { render(); });
  }
  function viewRequired(s) {
    var rv = requiredView, miss = missing(rv.set);
    s.setTitle(rv.voluntary ? "Apply mod set" : "Mods required", "");
    var L = List({ w: Wg, colW: Math.min(Wg - 20, 300), label: "Required mods" }); s.bd.appendChild(L.el);
    var c = L.col;
    c.appendChild(Para(rv.voluntary ? "\"" + rv.label + "\" includes:" : "\"" + rv.label + "\" needs these mods before you can play:", "FFFFFF"));
    var any = false;
    function line(ok, str) { any = true; c.appendChild(Para((ok ? "\u00a7a+ " : "\u00a77- ") + "\u00a7f" + str)); }
    resolveIds(rv.set.w || []).forEach(function (id) { var on = miss.world.indexOf(id) < 0, m = wmod(id); line(on, "World mod: " + (m ? m.name : id) + (on ? " \u00a77(loaded)" : "")); });
    miss.unknown.forEach(function (id) { any = true; c.appendChild(Para("\u00a76- World mod not in this catalog: " + id)); });
    rv.set.m.forEach(function (id) { var d = cdefById(id), on = cOn(id); line(on, (d ? d.name : id) + (on ? " \u00a77(already on)" : "")); });
    rv.set.p.forEach(function (p) { var has = store.packs.some(function (x) { return x.id === p.id; }); line(has, "Resource pack: " + p.t + (has ? " \u00a77(already added)" : "")); });
    if (!any) c.appendChild(Para("Nothing to add.", "A0A0A0"));
    var done = !anyMissing(miss);
    if (rv.added && miss.world.length) c.appendChild(Para("\u00a76World mods load when the game starts. Restart now to load them, then " + (rv.voluntary ? "play" : "join") + " again."));
    else if (!rv.voluntary && !rv.added) c.appendChild(Para("After adding, join again.", "A0A0A0"));
    var first;
    if (rv.added && miss.world.length) first = bspec("Restart game now", function () { ssSet(SS_PENDING, null); location.reload(); }, 150, { fid: "rst", min: 80 });
    else first = bspec(done ? "Continue" : (miss.packs.length ? "Add all & download" : "Add all"), function (b) {
      b.disabled = true; b.setLabel("Adding...");
      var sco = rv.voluntary && ctx && hasWorldScope() && activeScope() === "world" && scopeEditable("world") ? scopeApi("world") : null;
      applySet(rv.set, true, sco, function () {
        if (missing(rv.set).world.length && !(sco && !rv.voluntary)) { rv.added = true; render(); return; }
        requiredView = null; closeMenu();
        toast(queue.length ? "Done. Press " + OPENBTN + " in Options > Resource Packs to finish adding " + queue.length + " pack(s)." : "Mods added. You're ready.");
      });
    }, 150, { fid: "add", min: 80 });
    toolbar(s.ft, [first, bspec(rv.voluntary ? "Cancel" : "Close", function () { requiredView = null; closeMenu(); }, 150, { fid: "cancel", min: 60 })]);
  }

  /* ------------------------------------------------------------------ entry points */
  function enter(screenName, folder, display) {
    try {
      var sn = /^(main|worlds|create|pause)$/.test(screenName) ? screenName : "main";
      ctx = { screen: sn, folder: folder == null ? null : String(folder), display: display == null ? (folder == null ? null : String(folder)) : String(display) };
      if (sn === "create" && !getDraft()) ssSet(SS_DRAFT, resolveIds(state.defaults));
      scope = sn === "main" ? "defaults" : "world";
      tab = !MODDABLE ? "client" : (sn === "main" ? "catalog" : (sn === "create" || folder != null ? "world" : "catalog"));
      filt = { q: "", kind: "" }; selKey = null; PK.mode = "installed";
      if (hubScr) { closeMenu(); }
      openMenu();
    } catch (e) { console.warn("[mods]", e); }
  }
  window.__achsMods = enter;

  /* ------------------------------------------------------------------ public UI kit for other hub modules (join-gate.js, presets, ...) */
  window.achUI = {
    version: 1,
    /* full-screen Minecraft-style screen on top of everything. Returns {el, body, close, refresh, setTitle, setBody, setButtons, isOpen} */
    screen: function (opts) { if (!host.isConnected && document.body) document.body.appendChild(host); return KitScreen(opts || {}); },
    button: function (label, onClick, o) { o = o || {}; return Btn(String(label), onClick ? function (b, e) { onClick(e, b); } : null, { w: o.width, disabled: o.disabled, tip: o.tip ? [].concat(o.tip) : null, fid: o.id }); },
    cycle: function (label, values, get, set, o) { o = o || {}; return Cycle(String(label), (values || []).map(function (v) { return Array.isArray(v) ? v : [v, String(v)]; }), get, set, { w: o.width || 150, fid: o.id }); },
    slider: function (label, r, get, set, o) { o = o || {}; r = r || {}; return Slider(String(label), r.min || 0, r.max != null ? r.max : 1, r.step || 0, get, set, { w: o.width || 150, fid: o.id }); },
    field: function (o) { o = o || {}; return Field(o.value || "", o.placeholder || "", o.onInput || null, { w: o.width || 200, max: o.maxLength, enter: o.onEnter, fid: o.id }); },
    text: function (str, o) { o = o || {}; var t = T(String(str == null ? "" : str), o.wrap ? "wrap" : o.oneLine ? "one" : "", o.color ? String(o.color).replace(/^#/, "") : null); if (o.center) t.classList.add("c"); if (o.wrap) t.classList.add("p"); return t; },
    paragraph: function (str, color) { return Para(String(str), color ? String(color).replace(/^#/, "") : "A0A0A0"); },
    row: function (o) { o = o || {}; return Row({ key: o.key || "", icon: o.icon || { letter: (o.title || "?").charAt(0) }, name: o.title || "", desc: o.desc || "", status: o.status || "", tag: o.tag || null, tip: o.tip || null, btn: o.button ? { label: o.button.label, fn: o.button.onClick, disabled: o.button.disabled, w: o.button.width } : null, act: o.onActivate || null }); },
    /* list of rows inside a screen body: items [{key,title,desc,status,icon,button}] ; virtualised when long */
    list: function (items, o) {
      o = o || {};
      var box = h("div", ""), L = { col: box, keys: [], rowH: 36, sc: null };
      var mk = function (it) { return window.achUI.row(it); };
      (items || []).forEach(function (it) { var r = mk(it); box.appendChild(r); L.keys.push(r.dataset.k); });
      return box;
    },
    spinner: function (label) { return Spinner(label); },
    toast: function (msg, o) { o = o || {}; toast(String(msg), !!o.error, o.title); },
    confirm: function (o) { return confirmDlg(o || {}); },
    alert: function (o) { return alertDlg(o || {}); },
    isOpen: function () { return stack.length > 0; },
    metrics: metrics,
    textWidth: function (s) { return sw(String(s)); }
  };

  /* ------------------------------------------------------------------ boot */
  function mount() {
    if (!document.body) return setTimeout(mount, 50);
    document.body.appendChild(host);
    /* built-in fallback client mods only when client-mods.js is not on the page. (UIFIX) On /1.12.2/ this script is not
       deferred but client-mods.js is, so window.achClient did not exist yet here and BOTH ran (doubled HUD, an extra
       rAF loop every frame). Decide after the deferred scripts have run. */
    var startFallback = function () { CLIENT_MODS.forEach(function (m) { if (store.on[m.id] && !hasClient() && !cleanups[m.id]) { try { cleanups[m.id] = m.start() || null; } catch (e) {} } }); applyFx(); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(startFallback, 0); }); else setTimeout(startFallback, 0);
    applyFx(); layout();
    catalog().then(function () {
      var code = new URLSearchParams(location.search).get("mods");
      if (code) {
        var set = parseCode(code);
        if (set && anyMissing(missing(set))) { ctx = { screen: "main", folder: null, display: null }; openRequired(set, "This invite", false); }
      }
      render();
    });
    /* pack change events are subscribed only while the hub is open (packsWatch): rp-bridge polls storage while anyone listens */
    try { if (window.achPacks && window.achPacks.ready) Promise.resolve(window.achPacks.ready()).then(function () { if (open) schedule(); }, function () {}); } catch (e) {}
    try { if (window.achClient && window.achClient.onChange) window.achClient.onChange(function () { if (open && !selfSet && !uiDrag) { var t = topScreen(); if (t && t !== hubScr && t.refresh) t.refresh(); else schedule(); } }); } catch (e) {}
  }
  mount();
  document.addEventListener("pointerlockchange", function () { applyFx(); drawLaunchSoon(); });
  /* (UIFIX) was setInterval(500 ms) forever: re-append the host, redraw the launcher, rewrite the canvas styles.
     Now event-driven: a MutationObserver on <body>'s direct children (the game wipes <body> while it boots and may
     append its own nodes later) + pointerlockchange/resize. Idle cost when nothing changes: zero. */
  var keepT = 0;
  function keepOnTop() {
    keepT = 0;
    var b = document.body; if (!b) return;
    if (!host.isConnected) b.appendChild(host);
    /* stay on top of whatever the game appends, but never move the host while a screen is open
       (moving a node restarts its animations, resets inner scroll positions and blurs a focused field) */
    else if (!stack.length && b.lastElementChild !== host && b.lastElementChild !== hud) b.appendChild(host);
    if (hud && !hud.isConnected) b.appendChild(hud);
    drawLaunchSoon();
  }
  function watchBody() {
    if (!document.body) return setTimeout(watchBody, 100);
    try { new MutationObserver(function () { if (!keepT) keepT = setTimeout(keepOnTop, 50); }).observe(document.body, { childList: true }); } catch (e) {}
    keepOnTop();
  }
  watchBody();
  /* safety net for a replaced <body> (cheap: two property reads every 5 s) */
  setInterval(function () { if (!host.isConnected || (hud && !hud.isConnected)) keepOnTop(); }, 5000);

  window.achMods = {
    catalog: catalog,
    state: state,
    worldMods: worldMods, setWorldMods: setWorldMods, loadedMods: loadedMods,
    defaults: function () { return state.defaults.slice(); }, setDefaults: setDefaults,
    resolve: resolveIds,
    beforePlayWorld: beforePlayWorld, beforeCreateWorld: beforeCreateWorld, takePendingWorld: takePendingWorld,
    open: function (s) { if (/^(main|worlds|create|pause)$/.test(s || "main")) enter(s || "main", null, null); else { if (!ctx) ctx = { screen: "main", folder: null, display: null }; openMenu(s); } },
    close: function () { if (open) closeMenu(); },
    isOpen: function () { return open; },
    set: function (id, on) { cSet(id, on); }, code: makeCode, link: inviteLink, parseCode: parseCode, openRequired: openRequired
  };
})();
