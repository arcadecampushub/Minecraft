/* Arcade Campus Hub: mods-menu.js (Mods hub for the modded Eaglercraft 1.8.8 client; also usable on 1.12.2).
 * UI layer rewritten in the style of the real Minecraft GUI (game textures + bitmap font from ui/, GUI scale, vanilla widgets).
 * Loaded deferred near </body>; mods-boot.js (in <head>) decides which mod scripts run on this page load.
 *
 *  - WORLD MODS: real ModAPI scripts listed in mods/mods.json. Enabled per world (state.worlds[folder].ids).
 *    The game loads mods only at page start, so Play/Create calls achMods.beforePlayWorld/beforeCreateWorld,
 *    which reload the page once if the world needs a different mod set.
 *  - CLIENT MODS: page-side HUD/graphics mods (FPS, CPS, keystrokes, zoom, fullbright...), work everywhere.
 *  - RESOURCE PACKS: Modrinth browser (resource packs only, cdn.modrinth.com downloads) -> game's pack importer.
 *  - SHARE/JOIN: code / invite link with world mods + client mods + packs; server-mods.json gate
 *    (requireMods, requirePacks, requireWorldMods).
 * Native hooks: window.__achsMods(screen,folder,display), window.achMods.{beforePlayWorld,beforeCreateWorld,takePendingWorld,...}
 * All UI is built with textContent in a shadow root.
 * Optional modules (feature-detected): window.achPacks (rp-bridge.js), window.achClient (client-mods.js). */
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
  var OPENBTN = VER === "1.12.2" ? "Open Resource Pack Folder" : "Open resource pack";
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

  function applyFx() {
    var c = gameCanvas(); if (!c) return;
    var f = [], t = "";
    if (store.on.bright) f.push("brightness(" + (store.opt.bright || 1.4) + ") contrast(1.05)");
    if (store.on.vibrance) f.push("saturate(" + (store.opt.vibrance || 1.5) + ")");
    if (store.on.zoom && fx.zoomHeld) t = "scale(" + (store.opt.zoom || 3) + ")";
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
        kind: /^(blocks|items|commands|rules|qol)$/.test(m.kind) ? m.kind : "qol", file: String(m.file || ""),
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
      o: store.opt, p: store.packs.map(function (p) { return { id: p.id, t: p.title }; }) };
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
  function installPack(proj, cb) {
    var id = proj.project_id || proj.id;
    var u = API + "/project/" + encodeURIComponent(id) + "/version?game_versions=" + encodeURIComponent(JSON.stringify([VER]));
    fetch(u).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (vs) {
      var file = null;
      for (var i = 0; i < vs.length && !file; i++) { var fl = vs[i].files || []; file = fl.filter(function (x) { return x.primary; })[0] || fl[0]; }
      var url = file && cdn(file.url);
      if (!url || !/\.zip$/i.test(file.filename)) throw new Error("No zip for " + VER + ".");
      if (file.size > MAX_MB * 1048576) throw new Error(proj.title + " is " + mb(file.size) + ". Over " + MAX_MB + " MB can freeze the browser.");
      return fetch(url).then(function (r) { if (!r.ok) throw 0; return r.blob(); }).then(function (b) {
        var fname = file.filename.replace(/[^\w .()+\-]/g, "_");
        var rec = store.packs.filter(function (x) { return x.id === id; })[0];
        if (!rec) { rec = { id: id, title: proj.title, slug: proj.slug || "", icon: proj.icon_url || proj.icon || "" }; store.packs.push(rec); }
        rec.file = fname;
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

  var host = document.createElement("div");
  host.id = "ach-mods-host";
  pin(host, [["position", "fixed"], ["inset", "0"], ["pointer-events", "none"], ["z-index", "2147483647"], ["margin", "0"], ["width", "auto"], ["height", "auto"]]);
  var root = host.attachShadow({ mode: "open" });

  /* ================================================================== Minecraft GUI layer
   * Everything below draws with the game's own textures (ui/*.png) and its bitmap font (ui/mc.woff2, built from
   * ascii.png: one lit pixel = one square). All sizes are in GUI pixels ("em" of the .gui root = 1 GUI px). */
  var FW = [4,2,5,6,6,6,6,3,5,5,5,6,2,6,2,6,6,6,6,6,6,6,6,6,6,6,2,2,5,6,5,6,7,6,6,6,6,6,6,6,6,4,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,4,6,4,6,6,3,6,6,6,6,6,5,6,6,2,6,5,3,6,6,6,6,6,6,6,4,6,6,6,6,6,6,5,2,5,7,6,6,6,6,6,6,6,6,6,6,6,6,4,6,3,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,4,6,6,3,6,6,6,6,6,6,6,7,6,6,6,2,6,6,8,9,9,6,6,6,8,8,6,8,8,8,8,8,6,6,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,9,6,9,9,9,5,9,9,8,7,7,8,7,8,8,8,7,8,8,7,9,9,6,7,7,7,7,7,9,6,7,8,7,6,6,9,7,6,7,4]; // advance width (px) of ascii.png glyphs 32..255, computed like FontRenderer (rightmost lit column + 2)
  function cw(code) { return code >= 32 && code < 128 ? FW[code - 32] : (code < 256 || code === 0x2219 || code === 0xb7 ? 6 : 6); }
  var COL = ["000000", "0000AA", "00AA00", "00AAAA", "AA0000", "AA00AA", "FFAA00", "AAAAAA", "555555", "5555FF", "55FF55", "55FFFF", "FF5555", "FF55FF", "FFFF55", "FFFFFF"];
  function shadowOf(hex) { var n = parseInt(hex, 16); n = (n & 0xFCFCFC) >> 2; return "#" + ("000000" + n.toString(16)).slice(-6); }
  function norm(s) { return String(s == null ? "" : s).replace(/[\u2026]/g, "...").replace(/[\r\n\t]+/g, " "); }
  /* split a §-coded string into runs {t,c,b,i,u,s}; c is null for "default colour" */
  function runs(str) {
    str = norm(str);
    var out = [], c = null, b = 0, i = 0, u = 0, s = 0, buf = "";
    function flush() { if (buf) { out.push({ t: buf, c: c, b: b, i: i, u: u, s: s }); buf = ""; } }
    for (var k = 0; k < str.length; k++) {
      var ch = str.charAt(k);
      if (ch === "\u00a7" && k + 1 < str.length) {
        var code = str.charAt(++k).toLowerCase(), ci = "0123456789abcdef".indexOf(code);
        flush();
        if (ci >= 0) { c = COL[ci]; b = i = u = s = 0; }
        else if (code === "l") b = 1; else if (code === "m") s = 1; else if (code === "n") u = 1; else if (code === "o") i = 1;
        else if (code === "r") { c = null; b = i = u = s = 0; }
        continue;
      }
      buf += ch;
    }
    flush(); return out;
  }
  function sw(str) {
    str = norm(str); var w = 0, bold = 0;
    for (var k = 0; k < str.length; k++) {
      var ch = str.charAt(k);
      if (ch === "\u00a7" && k + 1 < str.length) { var cd = str.charAt(++k).toLowerCase(); if (cd === "l") bold = 1; else if (cd === "r" || "0123456789abcdef".indexOf(cd) >= 0) bold = 0; continue; }
      w += cw(str.charCodeAt(k)) + (bold ? 1 : 0);
    }
    return w;
  }
  function strip(str) { return norm(str).replace(/\u00a7./g, ""); }
  /* format state (codes) in effect after `str` */
  function fmtAfter(fmt, str) {
    for (var k = 0; k < str.length - 1; k++) if (str.charAt(k) === "\u00a7") {
      var cd = str.charAt(++k).toLowerCase();
      if ("0123456789abcdef".indexOf(cd) >= 0) fmt = "\u00a7" + cd; else if (cd === "r") fmt = ""; else if ("lmno".indexOf(cd) >= 0) fmt += "\u00a7" + cd;
    }
    return fmt;
  }
  /* like FontRenderer.listFormattedStringToWidth */
  function wrap(str, maxW, maxLines) {
    var lines = [], paras = norm(str).split(/\s*\u0001\s*/);
    var words = paras[0].split(" "), cur = "", fmt = "", startFmt = "";
    function push() { lines.push(cur); startFmt = fmt; cur = fmt; }
    words.forEach(function (word) {
      var test = cur && strip(cur) ? cur + " " + word : cur + word;
      if (sw(test) <= maxW) { cur = test; fmt = fmtAfter(fmt, word); return; }
      if (strip(cur)) push();
      /* single word longer than the line: hard split */
      while (sw(cur + word) > maxW && word.length > 1) {
        var n = 1; while (n < word.length && sw(cur + word.slice(0, n + 1)) <= maxW) n++;
        cur += word.slice(0, n); fmt = fmtAfter(fmt, word.slice(0, n)); word = word.slice(n); push();
      }
      cur += word; fmt = fmtAfter(fmt, word);
    });
    if (strip(cur) || !lines.length) lines.push(cur);
    if (maxLines && lines.length > maxLines) { lines = lines.slice(0, maxLines); lines[maxLines - 1] = trim(lines[maxLines - 1] + "\u00a7r...", maxW, true); lines.cut = true; }
    return lines;
  }
  function trim(str, maxW, dots) {
    if (sw(str) <= maxW) return str;
    var base = dots ? str.replace(/(\u00a7r)?\.\.\.$/, "") : str, e = dots ? "..." : "";
    while (base.length && sw(base + e) > maxW) base = base.slice(0, -1);
    return base + e;
  }

  var SC = 1, Wg = 320, Hg = 240, fontReady = false;
  var gui = h("div", "gui"), flayer = h("div", "layer fl"), tlayer = h("div", "layer tg");
  function a(parent, x, y, w, hh, cls) {
    var d = h("div", "a" + (cls ? " " + cls : ""));
    d.style.left = x + "em"; d.style.top = y + "em"; if (w != null) d.style.width = w + "em"; if (hh != null) d.style.height = hh + "em";
    parent.appendChild(d); return d;
  }
  function fill(el, str, base, noShadow) {
    el.textContent = "";
    runs(str).forEach(function (r) {
      var sp = document.createElement("span"); sp.textContent = r.t;
      var col = r.c || base || null, st = sp.style;
      if (col) { st.color = "#" + col; if (!noShadow) st.setProperty("--sh", shadowOf(col)); }
      if (r.b) { st.letterSpacing = "0.125em"; st.textShadow = noShadow ? "0.125em 0 0 currentColor" : "0.125em 0 0 currentColor,0.25em 0.125em 0 var(--sh,#3f3f3f),0.125em 0.125em 0 var(--sh,#3f3f3f)"; }
      if (r.i) st.fontStyle = "italic";
      if (r.u || r.s) st.textDecoration = (r.u ? "underline " : "") + (r.s ? "line-through" : "");
      if (noShadow && !r.b) st.textShadow = "none";
      el.appendChild(sp);
    });
  }
  /* text at GUI position; opt: {color(hex), center, right, noShadow} */
  function txt(parent, str, x, y, o) {
    o = o || {};
    var w = sw(str);
    if (o.center) x -= Math.floor(w / 2); else if (o.right) x -= w;
    var box = a(parent, x, y, null, 8, "ta"), t = h("div", "t"); fill(t, str, o.color, o.noShadow); box.appendChild(t); box._t = t; box._w = w; return box;
  }
  function setText(box, str, base) { fill(box._t, str, base); box._w = sw(str); }

  /* ---------------------------------------------------------------- widgets */
  function Button(parent, label, x, y, w, fn, o) {
    o = o || {};
    var b = h("button", "b"); b.type = "button";
    b.style.left = x + "em"; b.style.top = y + "em"; b.style.width = w + "em";
    var lw = Math.floor(w / 2); b.style.setProperty("--lw", lw); b.style.setProperty("--rw", w - lw);
    b.appendChild(h("i", "bl")); b.appendChild(h("i", "br"));
    var t = h("div", "t"); b.appendChild(t);
    function setLabel(l) { fill(t, l, null, false); t.style.left = (Math.floor((w - sw(l)) / 2) / 8) + "em"; b.dataset.label = l; }
    setLabel(label); b.setLabel = setLabel;
    b.dataset.fid = o.fid || ("b:" + label);
    if (o.disabled) b.disabled = true;
    if (o.tip) b._tip = o.tip;
    b.addEventListener("click", function (e) { if (b.disabled) return; e.stopPropagation(); if (fn) fn(b, e); });
    parent.appendChild(b); return b;
  }
  /* cycle button "Label: value" */
  function Cycle(parent, label, x, y, w, vals, get, set, o) {
    function text() { var v = get(); return label + ": " + (vals.filter(function (p) { return p[0] === v; })[0] || [0, String(v)])[1]; }
    var b = Button(parent, text(), x, y, w, function (bb, e) {
      var i = 0; vals.forEach(function (p, k) { if (p[0] === get()) i = k; });
      i = (i + (e && e.button === 2 ? vals.length - 1 : 1)) % vals.length; set(vals[i][0]); b.setLabel(text());
    }, o);
    b.addEventListener("contextmenu", function (e) { e.preventDefault(); b.click(); });
    return b;
  }
  function fmtNum(v, step) { var d = Math.max(0, Math.min(3, String(step || 1).indexOf(".") >= 0 ? String(step).split(".")[1].length : 0)); return Number(v).toFixed(d); }
  /* slider: GuiOptionSlider look (track = disabled button texture, handle = 8x20) */
  function Slider(parent, label, x, y, w, min, max, step, get, set, o) {
    o = o || {};
    var s = h("div", "sl"); s.tabIndex = 0; s.setAttribute("role", "slider");
    s.style.left = x + "em"; s.style.top = y + "em"; s.style.width = w + "em";
    var lw = Math.floor(w / 2); s.style.setProperty("--lw", lw); s.style.setProperty("--rw", w - lw);
    s.appendChild(h("i", "bl")); s.appendChild(h("i", "br"));
    var hd = h("div", "hd"); hd.appendChild(h("i", "hl")); hd.appendChild(h("i", "hr")); s.appendChild(hd);
    var t = h("div", "t"); s.appendChild(t);
    s.dataset.fid = o.fid || ("s:" + label);
    function frac() { var v = Number(get()); if (!isFinite(v)) v = min; return max > min ? Math.max(0, Math.min(1, (v - min) / (max - min))) : 0; }
    function draw() { var v = Number(get()); fill(t, label + ": " + fmtNum(v, step), null, false); t.style.left = (Math.floor((w - sw(label + ": " + fmtNum(v, step))) / 2) / 8) + "em"; hd.style.left = Math.round(frac() * (w - 8)) + "em"; s.setAttribute("aria-valuenow", String(v)); }
    function put(v) { v = Math.max(min, Math.min(max, v)); if (step) v = Math.round((v - min) / step) * step + min; v = Number(v.toFixed(4)); set(v); draw(); }
    var drag = false;
    function fromX(ev) { var r = s.getBoundingClientRect(), f = ((ev.clientX - r.left) / SC - 4) / (w - 8); put(min + Math.max(0, Math.min(1, f)) * (max - min)); }
    s.addEventListener("pointerdown", function (ev) { if (ev.button) return; drag = true; try { s.setPointerCapture(ev.pointerId); } catch (e) {} s.focus(); fromX(ev); ev.preventDefault(); });
    s.addEventListener("pointermove", function (ev) { if (drag) fromX(ev); });
    s.addEventListener("pointerup", function () { drag = false; });
    s.addEventListener("keydown", function (e) {
      var st = step || (max - min) / 20, v = Number(get());
      if (e.key === "ArrowLeft") { put(v - st); e.preventDefault(); e.stopPropagation(); } else if (e.key === "ArrowRight") { put(v + st); e.preventDefault(); e.stopPropagation(); }
    });
    draw(); parent.appendChild(s); return s;
  }
  /* text field: native <input> (selection, IME, clipboard) + vanilla blinking cursor drawn by us */
  function TextField(parent, x, y, w, val, placeholder, onInput, o) {
    o = o || {};
    var f = h("div", "tf"); f.style.left = x + "em"; f.style.top = y + "em"; f.style.width = w + "em"; if (o.h) f.style.height = o.h + "em";
    var inp = document.createElement("input"); inp.type = "text"; inp.value = val || ""; inp.spellcheck = false; inp.autocomplete = "off";
    if (placeholder) inp.placeholder = placeholder; if (o.max) inp.maxLength = o.max;
    inp.dataset.fid = o.fid || ("i:" + (placeholder || ""));
    var cur = h("div", "cur"); f.appendChild(inp); f.appendChild(cur);
    function pos() {
      if (document.activeElement !== host && root.activeElement !== inp) return;
      var s = inp.selectionStart == null ? inp.value.length : inp.selectionStart, end = s >= inp.value.length;
      var px = 3 + sw(inp.value.slice(0, s)) - inp.scrollLeft / SC;
      cur.className = "cur" + (end ? " us" : " bar"); cur.textContent = ""; if (end) { var ct = h("div", "t"); ct.textContent = "_"; cur.appendChild(ct); } cur.style.left = px + "em";
      cur.style.display = (px < 2 || px > (o.w || w) - 2) ? "none" : "";
      cur.style.animation = "none"; void cur.offsetWidth; cur.style.animation = "";
    }
    function later() { setTimeout(pos, 0); }
    inp.addEventListener("input", function () { if (onInput) onInput(inp.value, inp); later(); });
    ["keydown", "keyup", "click", "focus", "select", "mouseup", "scroll"].forEach(function (ev) { inp.addEventListener(ev, later); });
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter" && o.enter) { e.preventDefault(); o.enter(inp.value); } });
    parent.appendChild(f); f.input = inp; f.pos = pos; return f;
  }
  function Tooltip(lines, mx, my) {
    var tip = tlayer._tip; if (!tip) { tip = h("div", "tip"); tlayer._tip = tip; tlayer.appendChild(tip); }
    tip.textContent = "";
    var wmax = 0, ls = lines.map(function (l) { wmax = Math.max(wmax, sw(l)); return l; });
    var bx = h("div", "tipb"); tip.appendChild(bx);
    var hh = 8 + (ls.length - 1) * 10 + (ls.length > 1 ? 2 : 0);
    ls.forEach(function (l, i) { var tt = txt(bx, l, 0, i ? i * 10 + 2 : 0, { color: i ? null : "FFFFFF" }); });
    bx.style.width = wmax + "em"; bx.style.height = hh + "em";
    var x = mx + 12, y = my - 12;
    if (x + wmax + 4 > Wg) x = Math.max(4, mx - 16 - wmax);
    if (y + hh + 4 > Hg) y = Hg - hh - 4; if (y < 4) y = 4;
    tip.style.left = x + "em"; tip.style.top = y + "em"; tip.style.display = "block";
  }
  function hideTip() { if (tlayer._tip) tlayer._tip.style.display = "none"; }

  /* ---------------------------------------------------------------- scrolling list (GuiSlot) */
  var SLOT = 44;
  function makeList(parent, o) { // o: {x,w,top,bottom,entX,entW,sbX}
    var hh = o.bottom - o.top;
    var c = a(parent, o.x, o.top, o.w, hh, "list");
    var sc = h("div", "sc"); c.appendChild(sc); sc.style.height = hh + "em"; sc.style.width = o.w + "em";
    var lc = h("div", "lc"); sc.appendChild(lc);
    c.appendChild(h("div", "gt")); c.appendChild(h("div", "gb"));
    var sb = a(c, o.sbX, 0, 6, hh, "sbt"), hd = h("div", "sbh"); sb.appendChild(hd); hd.appendChild(h("i", "")); sb.style.display = "none";
    var L = { c: c, sc: sc, lc: lc, x0: o.entX, w: o.entW, y: 4, hh: hh, rows: [] };
    function sync() {
      var ch = lc.offsetHeight / SC, vh = hh;
      if (ch <= vh + 0.5) { sb.style.display = "none"; return; }
      sb.style.display = "block";
      var bh = Math.max(32, Math.min(vh - 8, Math.floor(vh * vh / ch))), maxS = ch - vh, st = sc.scrollTop / SC;
      hd.style.height = bh + "em"; hd.style.top = Math.max(0, Math.min(vh - bh, st * (vh - bh) / maxS)) + "em"; L._bh = bh;
    }
    sc.addEventListener("scroll", sync);
    L.sync = sync;
    var dr = null;
    hd.addEventListener("pointerdown", function (e) { dr = { y: e.clientY, s: sc.scrollTop }; try { hd.setPointerCapture(e.pointerId); } catch (x) {} e.preventDefault(); e.stopPropagation(); });
    hd.addEventListener("pointermove", function (e) { if (!dr) return; var ch = lc.offsetHeight / SC, vh = hh, bh = L._bh || 32; sc.scrollTop = dr.s + (e.clientY - dr.y) / SC * (ch - vh) / Math.max(1, vh - bh) * SC; });
    hd.addEventListener("pointerup", function () { dr = null; });
    sb.addEventListener("pointerdown", function (e) { if (e.target !== sb) return; var r = sb.getBoundingClientRect(); sc.scrollTop += (e.clientY < r.top + parseFloat(hd.style.top || 0) * SC ? -1 : 1) * hh * SC * 0.9; });
    L.end = function () { lc.style.height = (L.y + 4) + "em"; setTimeout(sync, 0); };
    return L;
  }
  function hdrRow(L, str, o) { // centered heading (bold underline) like GuiResourcePackList headers
    txt(L.lc, str, L.x0 + Math.floor(L.w / 2), L.y + 2, { center: true }); L.y += 14;
  }
  function noteRow(L, str, col) {
    var lines = wrap(str, L.w - 8), n = lines.length;
    lines.forEach(function (l, i) { txt(L.lc, l, L.x0 + 4, L.y + i * 10, { color: col || "AAAAAA" }); });
    L.y += n * 10 + 6;
  }
  var selKey = null;
  function iconBox(parent, o) {
    var ic = a(parent, 0, 0, 32, 32, "ic");
    if (o && o.url) { ic.style.backgroundImage = "url(\"" + o.url.replace(/["\\\n]/g, "") + "\")"; ic.classList.add("img"); }
    else { ic.classList.add("ltr"); var L = ((o && o.letter) || "?").slice(0, 2).toUpperCase(); txt(ic, L, 16, 12, { center: true }); }
    return ic;
  }
  /* one list entry. o: {key, icon:{url|letter}, name, desc, status, tip:[], btn:{label,w,fn,disabled,fid}, act, arrows} */
  function addRow(L, o) {
    var y = L.y, r = a(L.lc, L.x0, y, L.w, SLOT - 4, "row"); r.dataset.k = o.key || "";
    r.appendChild(h("div", "rh"));
    var ic = iconBox(r, o.icon);
    var bw = o.btn ? o.btn.w || 56 : 0, bw2 = o.btn2 ? o.btn2.w || 56 : 0, tw = L.w - 35 - (o.btn ? bw + bw2 + (o.btn2 ? 4 : 0) + 8 : 4);
    txt(r, trim(o.name, tw, true), 35, 1, { color: null });
    var d = wrap(o.desc || "", tw, 2); if (o.desc) d.forEach(function (l, i) { txt(r, l, 35, 12 + i * 10, { color: "808080" }); });
    var st = o.status || ""; txt(r, trim(st, tw, true), 35, 32, {});
    var tip = o.tip || (d.cut || trim(o.name, tw, true) !== o.name ? [o.name].concat(wrap(o.desc || "", 200)) : null);
    if (o.btn) { var bt = Button(r, o.btn.label, L.w - bw - 4, 10, bw, o.btn.fn, { disabled: o.btn.disabled, fid: o.btn.fid || ("rb:" + o.key) }); bt.classList.add("rbt"); }
    if (o.btn2) Button(r, o.btn2.label, L.w - bw - bw2 - 8, 10, bw2, o.btn2.fn, { disabled: o.btn2.disabled, fid: o.btn2.fid });
    if (o.arrows) {
      var ar = o.arrows, ov = a(r, 0, 0, 32, 32, "ov");
      function zone(x, y2, w, hh2, sx, cb, lab) {
        var z = a(ov, x, y2, w, hh2, "zn"); var sp = a(z, -x, -y2, 32, 32, "sp"); sp.style.backgroundPosition = "-" + sx + "em 0";
        z.setAttribute("title", ""); z.addEventListener("click", function (e) { e.stopPropagation(); cb(); }); z.dataset.lab = lab; return z;
      }
      if (ar.select) zone(0, 0, 32, 32, 0, ar.select, "select");
      if (ar.deselect) zone(0, 0, 16, 32, 32, ar.deselect, "deselect");
      if (ar.up) zone(16, 0, 16, 16, 96, ar.up, "up");
      if (ar.down) zone(16, 16, 16, 16, 64, ar.down, "down");
    }
    r.addEventListener("pointerdown", function () { selKey = o.key; markSel(); });
    r._act = o.act || (o.btn && !o.btn.disabled ? o.btn.fn : null);
    if (tip) { r.addEventListener("pointermove", function (e) { var g = gui.getBoundingClientRect(); Tooltip(tip, (e.clientX - g.left) / SC, (e.clientY - g.top) / SC); }); r.addEventListener("pointerleave", hideTip); }
    L.rows.push(r); L.y += SLOT; return r;
  }
  function markSel() { Array.prototype.forEach.call(gui.querySelectorAll(".row"), function (r) { r.classList.toggle("sel", r.dataset.k !== "" && r.dataset.k === selKey); }); }

  /* ---------------------------------------------------------------- assets + CSS */
  var P = function (f) { return "url(\"" + UI_BASE + f + "\")"; };
  function sheet() {
    var W = P("widgets.png");
    return [
      ":host{all:initial}",
      "*{box-sizing:border-box}",
      ".layer,.gui{position:fixed;left:0;top:0;margin:0;padding:0;font-size:1px;cursor:default;image-rendering:pixelated;-webkit-user-select:none;user-select:none;overflow:hidden;font-kerning:none;-webkit-font-smoothing:none;text-rendering:optimizeSpeed}",
      ".layer{pointer-events:none;width:0;height:0;overflow:visible}.layer>*{pointer-events:auto}",
      ".gui{pointer-events:auto;background:linear-gradient(rgba(0,0,0,.75),rgba(0,0,0,.75)),url(\"" + UI_BASE + "options_background.png\") 0 0/32em 32em;visibility:hidden}",
      ".gui.rdy{visibility:visible}.gui[hidden]{display:none}",
      ".gui.dim{background:linear-gradient(rgba(16,16,16,.75),rgba(16,16,16,.816))}",
      ".a{position:absolute}.ta{white-space:pre}",
      ".t{font-family:ACHMC,monospace;font-size:8em;line-height:1;height:1em;white-space:pre;color:var(--c,#fff);text-shadow:.125em .125em 0 var(--sh,#3f3f3f);font-weight:400;letter-spacing:0;font-synthesis:style;-webkit-font-smoothing:none;font-smooth:never}",
      ".t span{text-shadow:.125em .125em 0 var(--sh,#3f3f3f)}",
      /* buttons */
      ".b,.sl{position:absolute;height:20em;padding:0;margin:0;border:0;background:none;font:inherit;outline:none;--v:66;overflow:visible;cursor:default}",
      ".b .t,.sl .t{position:absolute;top:.75em;--c:#e0e0e0;--sh:#383838}",
      ".b i,.sl i{position:absolute;top:0;height:20em;background-image:" + W + ";background-size:256em 256em;background-repeat:no-repeat;image-rendering:pixelated;pointer-events:none}",
      ".bl{left:0;width:calc(var(--lw)*1em);background-position:0 calc(var(--v)*-1em)}",
      ".br{left:calc(var(--lw)*1em);width:calc(var(--rw)*1em);background-position:calc((var(--rw) - 200)*1em) calc(var(--v)*-1em)}",
      ".b:hover:not(:disabled):not([aria-selected=true]),.b:focus-visible{--v:86}",
      ".b:hover:not(:disabled):not([aria-selected=true]) .t,.b:focus-visible .t,.sl:hover .t,.sl:focus .t{--c:#ffffa0;--sh:#3f3f28}",
      ".b:disabled,.b[aria-selected=true]{--v:46}.b:disabled .t,.b[aria-selected=true] .t{--c:#a0a0a0;--sh:#282828}",
      ".sl{--v:46}.sl .hd{position:absolute;top:0;width:8em;height:20em}",
      ".sl .hl,.sl .hr{width:4em;background-position:0 -66em}.sl .hl{left:0}.sl .hr{left:4em;background-position:-196em -66em}",
      ".sl:hover .hl,.sl:focus .hl{background-position:0 -86em}.sl:hover .hr,.sl:focus .hr{background-position:-196em -86em}",
      /* text field */
      ".tf{position:absolute;height:20em;background:#000;border:1em solid #a0a0a0}.tf:focus-within{border-color:#fff}",
      ".tf input{position:absolute;left:0;top:0;width:100%;height:100%;margin:0;background:none;border:0;outline:0;font-family:ACHMC,monospace;font-size:8em;line-height:1;padding:.625em .375em 0;color:#e0e0e0;text-shadow:.125em .125em 0 #383838;caret-color:transparent;pointer-events:auto;-webkit-font-smoothing:none}",
      ".tf input::selection{background:#0000ff;color:#fff;text-shadow:none}.tf input::placeholder{color:#808080;text-shadow:.125em .125em 0 #202020}",
      ".cur{position:absolute;top:5em;display:none;animation:blink .6s steps(1) infinite;pointer-events:none}",
      ".cur .t{--c:#e0e0e0;--sh:#383838}.tf:focus-within .cur{display:block}",
      ".cur.bar{width:1em;height:9em;top:4em;background:#e0e0e0;box-shadow:1em 1em 0 #383838}",
      "@keyframes blink{0%{opacity:1}50%{opacity:0}}",
      /* list */
      ".list{overflow:hidden}.sc{position:absolute;left:0;top:0;overflow-y:scroll;overflow-x:hidden;scrollbar-width:none;background-attachment:local;background-image:linear-gradient(rgba(0,0,0,.875),rgba(0,0,0,.875)),url(\"" + UI_BASE + "options_background.png\");background-size:auto,32em 32em;background-position:0 0,0 0}",
      ".sc::-webkit-scrollbar{display:none}.lc{position:relative;width:100%}",
      ".gt,.gb{position:absolute;left:0;width:100%;height:4em;pointer-events:none}",
      ".gt{top:0;background:linear-gradient(#000,rgba(0,0,0,0))}.gb{bottom:0;background:linear-gradient(rgba(0,0,0,0),#000)}",
      ".sbt{background:#000}.sbh{position:absolute;left:0;width:6em;background:#808080}.sbh i{position:absolute;left:0;top:0;width:5em;height:calc(100% - 1em);background:#c0c0c0}",
      ".row{position:absolute}.rh{display:none;position:absolute;left:0;top:-2em;width:100%;height:" + SLOT + "em;border:1em solid #fff;background:#000;z-index:-1}",
      ".lc .row{z-index:0}.row.sel .rh{display:block}",
      ".ic{position:absolute;image-rendering:pixelated;background-size:32em 32em;background-repeat:no-repeat}",
      ".ic.ltr{background:" + P("stone.png") + " 0 0/32em 32em;box-shadow:inset 1em 1em 0 #373737,inset -1em -1em 0 #ffffff}",
      ".ov{display:none;background:rgba(144,144,144,.627)}.row:hover .ov{display:block}",
      ".zn{overflow:visible}.sp{background-image:" + P("resource_packs.png") + ";background-size:256em 256em;background-repeat:no-repeat;pointer-events:none}.zn:hover .sp{background-position-y:-32em!important}",
      /* tooltip */
      ".tip{position:absolute;display:none;pointer-events:none;z-index:50}",
      ".tipb{position:relative;margin:3em;background:rgba(16,0,16,.94);padding:0}",
      ".tipb::before{content:'';position:absolute;left:-3em;top:-3em;right:-3em;bottom:-3em;border:1em solid transparent;border-image:linear-gradient(rgba(80,0,255,.31),rgba(40,0,127,.31)) 1;background:rgba(16,0,16,.94);z-index:-1}",
      ".tipb::after{content:'';position:absolute;left:-4em;right:-4em;top:-2em;bottom:-2em;background:rgba(16,0,16,.94);z-index:-2}",
      ".tip{padding:0}.tip .a{z-index:1}",
      /* toast = vanilla achievement popup */
      ".toast{position:absolute;pointer-events:none;width:160em}.toast .tp,.toast .tm,.toast .tb{position:absolute;left:0;width:160em;background-image:" + P("achievement_bg.png") + ";background-repeat:no-repeat;image-rendering:pixelated}",
      ".toast .tp{top:0;height:12em;background-size:256em 256em;background-position:-96em -202em}",
      ".toast .tb{background-size:256em 256em;height:12em;background-position:-96em -222em}",
      /* misc */
      ".swatch{position:absolute;width:12em;height:12em;border:1em solid #000;background-clip:padding-box}.swatch.on{border-color:#fff;z-index:2}.swatch:hover{border-color:#a0a0a0}",
      ".t.sel{height:auto;white-space:normal;word-break:break-all;line-height:1.25;-webkit-user-select:text;user-select:text;cursor:text}",
      ".box{position:absolute;background:#000;border:1em solid #a0a0a0;overflow:hidden}"
    ].join("\n");
  }
  var cssEl = document.createElement("style");
  root.appendChild(cssEl);

  /* font + textures. FontFace avoids needing an @font-face rule in the page document. */
  (function () {
    var done = function () { fontReady = true; gui.classList.add("rdy"); try { render(); } catch (e) {} };
    var imgs = ["widgets.png", "options_background.png", "resource_packs.png", "stone.png", "unknown_pack.png", "achievement_bg.png"];
    imgs.forEach(function (f) { var i = new Image(); i.src = UI_BASE + f; });
    try {
      var ff = new FontFace("ACHMC", "url(" + JSON.stringify(UI_BASE + "mc.woff2") + ")");
      ff.load().then(function (f) { document.fonts.add(f); done(); }, function () { console.warn("[mods] font load failed"); done(); });
    } catch (e) { done(); }
    setTimeout(function () { if (!fontReady) done(); }, 2500);
  })();

  /* ---------------------------------------------------------------- GUI scale (like ScaledResolution, capped at 4) */
  function computeScale() {
    var dpr = window.devicePixelRatio || 1, c = gameCanvas(), W = window.innerWidth * dpr, H = window.innerHeight * dpr;
    if (c) { var r = c.getBoundingClientRect(); if (r.width > 200 && r.height > 150 && r.width > innerWidth * 0.6) { W = r.width * dpr; H = r.height * dpr; } }
    var s = 1; while (s < 4 && W / (s + 1) >= 320 && H / (s + 1) >= 240) s++;
    var forced = Number(new URLSearchParams(location.search).get("guiscale")) || window.__achGuiScale;
    if (forced >= 1 && forced <= 6) s = Math.floor(forced);
    SC = s / dpr;
    Wg = Math.ceil(window.innerWidth / SC); Hg = Math.ceil(window.innerHeight / SC);
    window.__achGuiInfo = { scale: s, dpr: dpr, w: Wg, h: Hg };
  }
  function applyScale() {
    cssEl.textContent = sheet();
    [gui, flayer, tlayer].forEach(function (l) { l.style.fontSize = SC + "px"; });
    gui.style.width = Wg + "em"; gui.style.height = Hg + "em";
  }

  var launch = null, toastTimer = 0, toastData = null;
  root.appendChild(gui); root.appendChild(flayer); root.appendChild(tlayer);
  gui.hidden = true;
  function toast(msg, err) {
    toastData = { msg: String(msg), err: !!err }; drawToast();
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastData = null; drawToast(); }, 6000);
  }
  function drawToast() {
    var old = tlayer.querySelector(".toast"); if (old) old.remove();
    if (!toastData) return;
    var lines = wrap(toastData.msg, 136), n = Math.min(lines.length, 8), hh = Math.max(32, 20 + n * 10 + 4), ex = hh - 24;
    var t = a(tlayer, Wg - 160 - 2, Math.max(TOP, Hg - 58 - hh - 2), 160, hh, "toast");
    var tp = h("div", "tp"); t.appendChild(tp);
    if (ex > 0) { var tm = h("div", "tm"); tm.style.top = "12em"; tm.style.height = ex + "em"; tm.style.backgroundSize = "256em " + (256 * ex) + "em"; tm.style.backgroundPosition = "-96em -" + (214 * ex) + "em"; t.appendChild(tm); }
    var tb = h("div", "tb"); tb.style.top = (hh - 12) + "em"; t.appendChild(tb);
    txt(t, toastData.err ? "Mods: problem" : "Mods", 8, 7, { color: toastData.err ? "FF5555" : "FFFF00" });
    lines.slice(0, n).forEach(function (l, i) { txt(t, l, 8, 18 + i * 10, { color: "FFFFFF" }); });
  }
  function drawLaunch() {
    flayer.textContent = "";
    var hide = open || !inGameMenu() || nativeBridge(); if (hide) return;
    var lab = "Mods" + (queue.length ? " (" + queue.length + ")" : ""), w = 60;
    var lb = Button(flayer, lab, 0, 0, w, function () { openMenu(); }, { fid: "launch" });
    lb.style.left = ""; lb.style.top = ""; lb.style.right = "4em"; lb.style.bottom = "4em"; lb.style.position = "fixed";
    lb.style.left = (Wg - w - 4) + "em"; lb.style.top = (Hg - 24) + "em"; lb.style.right = ""; lb.style.bottom = "";
    launch = lb;
  }

  /* keep keyboard/mouse away from the game canvas while the hub is open */
  ["keydown", "keyup", "keypress", "mousedown", "mouseup", "mousemove", "wheel", "contextmenu", "pointerdown", "pointerup", "click", "dblclick", "touchstart", "touchend"].forEach(function (ev) {
    host.addEventListener(ev, function (e) { e.stopPropagation(); }, false);
  });

  /* ---------------------------------------------------------------- screens */
  var tab = (VER === "1.8.8" ? "catalog" : "client"), open = false, requiredView = null, ctx = null, scope = "defaults", filt = { q: "", kind: "" }, confirmRm = null;
  var PK = { mode: "installed", dl: {} }, lastView = "", scrolls = {};
  var TOP = 44;
  function openMenu(t) { if (t) tab = t; open = true; requiredView = null; try { document.exitPointerLock(); } catch (e) {} layout(); catalog().then(function () { render(); }); }
  function closeMenu() { open = false; requiredView = null; confirmRm = null; hideTip(); render(); }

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

  /* ---- mod rows (catalog / this world) */
  var KC = { blocks: "b", items: "d", commands: "6", rules: "a", qol: "7" };
  function modIcon(m) {
    var u = m.iconUrl || (/\.(png|gif|webp|jpe?g|svg)$/i.test(m.icon) ? m.icon : "");
    if (u) { try { var x = new URL(u, BASE); if (x.origin === location.origin) return { url: x.href }; } catch (e) {} }
    return { letter: m.icon && m.icon.length <= 2 && !/\.\w+$/.test(m.icon) ? m.icon : m.name.charAt(0) };
  }
  function modTip(m, extra) {
    var t = ["\u00a7f" + m.name + (m.version ? " \u00a77v" + m.version : "")];
    wrap(m.description || "No description.", 200).forEach(function (l) { t.push("\u00a77" + l); });
    t.push("\u00a7" + (KC[m.kind] || "7") + m.kind + (m.affectsWorld ? " \u00a7c(changes the world)" : ""));
    if (m.needs.length) t.push("\u00a77Needs: " + m.needs.map(function (n) { var x = wmod(n); return x ? x.name : n + " (missing)"; }).join(", "));
    if (m.author) t.push("\u00a78by " + m.author);
    if (extra) t.push(extra);
    return t;
  }
  function modRow(L, m, o) {
    var kc = KC[m.kind] || "7";
    return addRow(L, { key: "m:" + m.id, icon: modIcon(m), name: m.name + (m.version ? " \u00a77v" + m.version : "") + " \u00a7" + kc + "[" + m.kind + "]",
      desc: m.description, status: o.status, tip: modTip(m, o.note), btn: o.btn });
  }
  function modBtn(m, s, ids) {
    var api = scopeApi(s), on = ids.indexOf(m.id) >= 0, can = scopeEditable(s), key = s + ":" + m.id;
    var label = !on ? "Add" : (confirmRm === key ? "Sure?" : "Remove");
    return { label: label, w: 56, disabled: !can, fid: "mb:" + m.id, fn: function () {
      if (!can) return;
      if (!on) {
        var before = ids, after = addId(ids, m.id), auto = after.filter(function (x) { return before.indexOf(x) < 0 && x !== m.id; });
        api.set(after);
        toast(m.name + " added to " + api.label + "." + (auto.length ? " Also added (needed): " + auto.map(function (x) { return wmod(x).name; }).join(", ") + "." : "") + (needsRestart(s) ? " The game restarts once when you play." : ""));
      } else {
        var dep = dependents(ids, m.id), world = [m].concat(dep.map(wmod)).filter(function (x) { return x && x.affectsWorld; });
        if ((world.length || dep.length) && confirmRm !== key && s !== "defaults") { confirmRm = key; render(); return; }
        confirmRm = null;
        api.set(removeId(ids, m.id));
        toast(m.name + " removed" + (dep.length ? " (also removed what needed it: " + dep.map(function (x) { return wmod(x).name; }).join(", ") + ")" : "") + ".", false);
      }
      render();
    } };
  }
  function modStatus(m, ids, s) {
    var on = ids.indexOf(m.id) >= 0, st = on ? "\u00a7aAdded" : "\u00a77Not added";
    if (m.affectsWorld) st += " \u00a78- \u00a7cchanges the world";
    else if (m.needs.length) st += " \u00a78- \u00a77needs " + m.needs.map(function (n) { var x = wmod(n); return x ? x.name : n; }).join(", ");
    return st;
  }
  function visibleMod(m) { return !(m.versions && m.versions.length && m.versions.indexOf(VER) < 0); }
  function restartNote(L, s) {
    if (!needsRestart(s)) return;
    noteRow(L, s === "defaults" ? "\u00a76Needs restart: \u00a77these defaults differ from the mods loaded now. They load the next time the game starts." : "\u00a76Needs restart: \u00a77this set differs from the mods loaded now. Choosing Play restarts the game once to load them.");
  }

  function viewWorld(L) {
    var s = ctx.screen === "create" ? "create" : "world", api = scopeApi(s), ids = resolveIds(api.get()), man = manifestSync();
    var title = ctx.screen === "create" ? "New world" : (ctx.display || ctx.folder || "World");
    noteRow(L, ctx.screen === "create" ? "Mods for the world you're creating. They're saved with the world when you press Create." : "Mods enabled for \"" + title + "\"" + (Object.prototype.hasOwnProperty.call(state.worlds, ctx.folder || "") ? "." : ". This world has no list of its own yet, so it uses your defaults."));
    if (ctx.screen === "pause") noteRow(L, "\u00a76This world is running, so its mods are read-only here. Changes apply next time you open the world.");
    else if (ctx.screen !== "create") restartNote(L, s);
    if (!ids.length) noteRow(L, "No mods. Open the Catalog tab to add some.");
    ids.forEach(function (id) {
      var m = wmod(id); if (!m) return;
      var by = ids.filter(function (x) { var y = wmod(x); return y && y.needs.indexOf(id) >= 0; }).map(function (x) { return wmod(x).name; });
      modRow(L, m, { status: by.length ? "\u00a7aAdded \u00a78- \u00a77needed by " + by.join(", ") : modStatus(m, ids, s), note: by.length ? "\u00a76Auto-enabled: needed by " + by.join(", ") : "", btn: modBtn(m, s, ids) });
    });
    if (confirmRm) noteRow(L, "\u00a76Press again to confirm. Removing mods that add blocks or items turns those already in this world into air or missing items.");
    var ld = loadedMods();
    noteRow(L, "Loaded this session: " + (ld.length ? ld.join(", ") : "none") + ((man && man.failed) ? "  (catalog unavailable)" : ""), "777777");
  }

  function toolbar(items, y) { // items: [{w, make(x,y)}] centered
    var tot = -4; items.forEach(function (i) { tot += i.w + 4; });
    var x = Math.floor((Wg - tot) / 2);
    items.forEach(function (i) { i.make(x, y, i.w); x += i.w + 4; });
  }
  function viewCatalog(L) {
    var man = manifestSync(), s = activeScope();
    if (hasWorldScope()) noteRow(L, s === "defaults" ? "Defaults apply to worlds that have no mod list of their own." : "Changes here apply to " + scopeApi(s).label + ".");
    else noteRow(L, "Defaults apply to worlds that have no mod list of their own.");
    if (!scopeEditable(s)) noteRow(L, "\u00a76This world is running: read-only. Changes apply next time you open the world.");
    else restartNote(L, s);
    if (!man) { noteRow(L, "Loading catalog..."); return; }
    if (man.failed || !man.mods.length) { noteRow(L, man.failed ? "The mod catalog couldn't be loaded." : "The catalog is empty."); return; }
    var ids = resolveIds(scopeApi(s).get()), n = 0, ql = filt.q.trim().toLowerCase();
    man.mods.forEach(function (m) {
      if (!visibleMod(m)) return;
      if (filt.kind && m.kind !== filt.kind) return;
      if (ql && (m.name + " " + m.description + " " + m.id + " " + m.author).toLowerCase().indexOf(ql) < 0) return;
      n++; modRow(L, m, { status: modStatus(m, ids, s), btn: modBtn(m, s, ids) });
    });
    if (!n) noteRow(L, "No mods matched.");
    if (confirmRm) noteRow(L, "\u00a76Press again to confirm. Removing mods that add blocks or items turns those already in the world into air or missing items.");
  }
  function catalogBar(y) {
    var items = [], tot = Math.min(Wg - 16, 400), kinds = [["", "All"], ["blocks", "Blocks"], ["items", "Items"], ["commands", "Commands"], ["rules", "Rules"], ["qol", "Quality of life"]];
    var wk = 112, we = hasWorldScope() ? 112 : 0, wq = tot - wk - (we ? we + 4 : 0) - 4;
    items.push({ w: wq, make: function (x, yy, w) { TextField(gui, x, yy, w, filt.q, "Search mods", function (v) { filt.q = v; render(); }, { fid: "q", max: 40 }); } });
    items.push({ w: wk, make: function (x, yy, w) { Cycle(gui, "Type", x, yy, w, kinds, function () { return filt.kind; }, function (v) { filt.kind = v; render(); }, { fid: "kind" }); } });
    if (we) items.push({ w: we, make: function (x, yy, w) { Cycle(gui, "Editing", x, yy, w, [["world", ctx && ctx.screen === "create" ? "New world" : "This world"], ["defaults", "Defaults"]], function () { return activeScope(); }, function (v) { scope = v; render(); }, { fid: "scope" }); } });
    toolbar(items, y);
  }

  /* ---- client mods (window.achClient or the built-in list) */
  var selfSet = 0, uiDrag = false, rafR = 0;
  function colorStr(v) { if (typeof v === "number") return "#" + ("000000" + (v & 0xFFFFFF).toString(16)).slice(-6).toUpperCase(); v = String(v || ""); return /^#?[0-9a-f]{6}$/i.test(v) ? "#" + v.replace("#", "").toUpperCase() : "#FFFFFF"; }
  function colorOut(str, like) { return typeof like === "number" ? parseInt(str.slice(1), 16) : str; }
  function optControl(L, def, o, x, y, w) { // returns height used
    var key = def.id + "." + o.key, get = function () { return cGet(def.id, o); };
    function put(v) { selfSet++; try { cPut(def.id, o, v); } finally { selfSet--; } }
    var type = o.type || (typeof o.def === "boolean" ? "bool" : typeof o.def === "number" ? "number" : "text");
    if (type === "bool") { Cycle(L.lc, o.label, x, y, w, [[true, "ON"], [false, "OFF"]], function () { return !!get(); }, put, { fid: "o:" + key }); return 24; }
    if (type === "choice") {
      var vals = (o.choices || []).map(function (c) { return c && typeof c === "object" ? [c.value, c.label || String(c.value)] : [c, String(c)]; });
      if (!vals.length) vals = [[get(), String(get())]];
      Cycle(L.lc, o.label, x, y, w, vals, get, put, { fid: "o:" + key }); return 24;
    }
    if (type === "number") {
      var mn = o.min != null ? o.min : 0, mx = o.max != null ? o.max : 1;
      Slider(L.lc, o.label, x, y, w, mn, mx, o.step || 0, function () { var v = Number(get()); return isFinite(v) ? v : mn; }, function (v) { uiDrag = true; put(v); setTimeout(function () { uiDrag = false; }, 400); }, { fid: "o:" + key }); return 24;
    }
    if (type === "color") {
      txt(L.lc, o.label, x, y, { color: "AAAAAA" });
      var cur = colorStr(get()), like = get(), sy = y + 10;
      var sws = [];
      COL.forEach(function (c, i) {
        var s = h("div", "swatch" + (cur === "#" + c ? " on" : "")); s.style.left = (x + i * 12) + "em"; s.style.top = sy + "em"; s.style.background = "#" + c; s.tabIndex = 0; s.dataset.fid = "c:" + key + i;
        function pick() { put(colorOut("#" + c, like)); sws.forEach(function (q) { q.classList.remove("on"); }); s.classList.add("on"); if (hex) hex.input.value = "#" + c; }
        s.addEventListener("click", pick); s.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); pick(); } });
        L.lc.appendChild(s); sws.push(s);
      });
      var hex = TextField(L.lc, x + 16 * 12 + 4, sy - 4, 58, cur, "#RRGGBB", function (v) {
        if (/^#?[0-9a-f]{6}$/i.test(v)) { put(colorOut("#" + v.replace("#", "").toUpperCase(), like)); sws.forEach(function (q, i) { q.classList.toggle("on", "#" + COL[i] === "#" + v.replace("#", "").toUpperCase()); }); }
      }, { fid: "hex:" + key, max: 7 });
      return 32;
    }
    txt(L.lc, o.label, x, y, { color: "AAAAAA" });
    TextField(L.lc, x, y + 10, Math.min(w, 200), String(get() == null ? "" : get()), "", function (v) { put(v); }, { fid: "o:" + key, max: 80 });
    return 34;
  }
  function viewClient(L) {
    var defs = clientDefs(), group = null;
    if (!hasClient()) noteRow(L, "Client mods work in singleplayer, on LAN and on any server. Turn them on or off any time.");
    if (!defs.length) noteRow(L, "No client mods available.");
    defs.forEach(function (d) {
      var g = d.group || "Client mods";
      if (g !== group) { group = g; txt(L.lc, "\u00a7n\u00a7l" + g, L.x0 + Math.floor(L.w / 2), L.y + 2, { center: true }); L.y += 14; }
      var on = cOn(d.id);
      var r = addRow(L, { key: "c:" + d.id, icon: { letter: d.name.charAt(0) }, name: d.name, desc: d.desc, status: on ? "\u00a7aEnabled" : "\u00a77Disabled",
        btn: { label: on ? "ON" : "OFF", w: 40, fid: "cm:" + d.id, fn: function () { selfSet++; try { cSet(d.id, !cOn(d.id)); } finally { selfSet--; } render(); } } });
      if (on && d.options && d.options.length) {
        var ow = Math.min(L.w - 39, 220);
        d.options.forEach(function (o) { var used = optControl(L, d, o, L.x0 + 35, L.y - 2, ow); L.y += used; });
        L.y += 4;
      }
    });
  }

  /* ---- resource packs */
  function nameOf(p) { return String(p.title || p.name || p.id || "pack").replace(/\.zip$/i, ""); }
  function packItems() {
    var out = [];
    if (hasPacks()) {
      var l = []; try { l = window.achPacks.list() || []; } catch (e) {}
      l.forEach(function (p) { out.push({ key: "p:" + (p.id || p.name), name: String(p.name), title: nameOf(p), enabled: !!p.enabled, order: p.order || 0, icon: p.icon || "", desc: p.description || "", size: p.size || 0, live: true }); });
    } else store.packs.forEach(function (p) {
      var queued = queue.some(function (f) { return f.name === p.file; });
      out.push({ key: "p:" + p.id, name: p.file || p.title, title: p.title, enabled: null, order: 0, icon: p.icon || "", desc: "", size: 0, live: false, queued: queued, sid: p.id });
    });
    return out;
  }
  function packIcon(url) { if (url) { try { var u = new URL(url, location.href); if (/^(data:image\/|blob:)/i.test(url) || u.origin === location.origin || cdn(url)) return { url: url }; } catch (e) {} } return { url: UI_BASE + "unknown_pack.png" }; }
  function packStatus(p) {
    if (!p.live) return p.queued ? "\u00a7eAdded (waiting): press " + OPENBTN : "\u00a7aAdded \u00a77- turn it on in Options > Resource Packs";
    var sz = p.size ? " \u00a78- \u00a77" + mb(p.size) : "";
    return (p.enabled ? "\u00a7aEnabled" : "\u00a7eAdded (disabled)") + sz;
  }
  function packFor(proj) {
    var rec = store.packs.filter(function (x) { return x.id === proj.project_id; })[0]; if (!rec) return null;
    if (!hasPacks()) return { live: false, rec: rec };
    var f = rec.file || "", l = []; try { l = window.achPacks.list() || []; } catch (e) {}
    var hit = l.filter(function (p) { return p.name === f || p.name === f.replace(/\.zip$/i, "") || p.id === f; })[0];
    return hit ? { live: true, rec: rec, p: hit } : null;
  }
  function viewPacksInstalled() {
    var items = packItems(), avail = items.filter(function (p) { return p.enabled !== true; }), sel = items.filter(function (p) { return p.enabled === true; }).sort(function (a2, b) { return a2.order - b.order; });
    var cwid = Math.min(200, Math.floor((Wg - 12) / 2)), lx = Math.floor(Wg / 2) - 4 - cwid, rx = Math.floor(Wg / 2) + 4, lists = [];
    function col(x, title, arr, selected) {
      var L = makeList(gui, { x: x, w: cwid, top: TOP, bottom: Hg - 58, entX: 2, entW: cwid - 12, sbX: cwid - 6 });
      txt(L.lc, "\u00a7n\u00a7l" + title, 2 + Math.floor((cwid - 12) / 2), L.y + 2, { center: true }); L.y += 14;
      if (!arr.length) noteRow(L, selected ? "No packs selected." : (hasPacks() ? "No more packs." : "Add packs from Modrinth."), "777777");
      arr.forEach(function (p, i) {
        var nm = p.name, ar = null;
        if (p.live) {
          ar = selected ? { deselect: function () { packOp("setEnabled", p, false); } } : { select: function () { packOp("setEnabled", p, true); } };
          if (selected && i > 0) ar.up = function () { packOp("move", p, "up"); };
          if (selected && i < arr.length - 1) ar.down = function () { packOp("move", p, "down"); };
        }
        var r = addRow(L, { key: p.key, icon: packIcon(p.icon), name: p.title, desc: p.desc || (p.live ? "" : ""), status: packStatus(p), arrows: ar,
          tip: sw(p.title) > cwid - 54 || wrap(p.desc || "", cwid - 54, 2).cut ? [p.title].concat(wrap("\u00a77" + (p.desc || ""), 200)) : null,
          act: p.live ? function () { packOp("setEnabled", p, !p.enabled); } : null });
        if (ar) { r._up = ar.up; r._down = ar.down; }
      });
      L.end(); lists.push(L); return L;
    }
    col(lx, "Available", avail, false); col(rx, "Selected", sel, true);
    var info = items.length || hasPacks() ? "" : "";
  }
  function packOp(op, p, arg) {
    try { var r = window.achPacks[op](p.name, arg); Promise.resolve(r).then(function () { render(); }, function (e) { toast((e && e.message) || "Pack operation failed.", true); }); } catch (e) { toast((e && e.message) || "Pack operation failed.", true); }
    setTimeout(render, 0);
  }
  var S = { q: "", sort: "downloads", hits: [], total: 0, offset: 0, busy: false, loaded: false, err: false, seq: 0 };
  function search(reset) {
    var my = ++S.seq; if (reset) { S.offset = 0; S.hits = []; }
    S.busy = true; render();
    var f = JSON.stringify([["versions:" + VER], ["project_type:resourcepack"]]);
    fetch(API + "/search?limit=15&offset=" + S.offset + "&index=" + S.sort + "&facets=" + encodeURIComponent(f) + (S.q ? "&query=" + encodeURIComponent(S.q) : ""))
      .then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
        if (my !== S.seq) return; S.hits = S.hits.concat(d.hits); S.total = d.total_hits; S.offset += d.hits.length; S.loaded = true; S.err = false;
      }).catch(function () { if (my === S.seq) { S.err = true; S.loaded = true; } })
      .then(function () { if (my === S.seq) { S.busy = false; render(); } });
  }
  function viewPacksBrowse(L) {
    if (!hasPacks()) noteRow(L, queue.length ? queue.length + " pack(s) ready. In the game press " + OPENBTN + " (Options > Resource Packs) once for each." : "Add a pack, then press " + OPENBTN + " in Options > Resource Packs. It goes in automatically.");
    if (!S.loaded && !S.busy) search(true);
    if (S.err) noteRow(L, "\u00a7cCouldn't reach Modrinth. Try again in a moment.");
    S.hits.forEach(function (p) {
      var id = p.project_id, pf = packFor(p), busy = !!PK.dl[id], st, lab, fn;
      if (busy) { st = "\u00a7bDownloading..."; lab = "..."; fn = null; }
      else if (!pf) { st = "\u00a77Not added"; lab = "Add"; fn = function () { PK.dl[id] = 1; installPack(p, function () { delete PK.dl[id]; render(); }); render(); }; }
      else if (!pf.live) { st = "\u00a7aAdded \u00a77- turn it on in Options > Resource Packs"; lab = "Added"; fn = null; }
      else if (pf.p.enabled) { st = "\u00a7aEnabled"; lab = "Disable"; fn = function () { packOp("setEnabled", pf.p, false); }; }
      else { st = "\u00a7eAdded (disabled)"; lab = "Enable"; fn = function () { packOp("setEnabled", pf.p, true); }; }
      var ic = cdn(p.icon_url);
      addRow(L, { key: "r:" + id, icon: ic ? { url: ic } : { url: UI_BASE + "unknown_pack.png" }, name: p.title, desc: p.description, status: st,
        tip: ["\u00a7f" + p.title].concat(wrap("\u00a77" + p.description, 200)).concat(["\u00a78by " + p.author + " - " + fmt(p.downloads) + " downloads"]),
        btn: { label: lab, w: 56, disabled: !fn, fn: fn, fid: "pb:" + id } });
    });
    if (S.busy) noteRow(L, "Loading...");
    else if (S.loaded && !S.hits.length && !S.err) noteRow(L, "No packs matched.");
    if (!S.busy && S.hits.length && S.hits.length < S.total) {
      Button(L.lc, "Load more", L.x0 + Math.floor((L.w - 120) / 2), L.y, 120, function () { search(false); }, { fid: "more" }); L.y += 26;
    }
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
  function copy(text, okMsg) {
    var fin = function (ok) { toast(ok ? okMsg : "Couldn't copy. Select the text and copy it by hand.", !ok); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { fin(true); }, function () { fin(false); }); else fin(false);
  }
  function viewShare(L) {
    var code = makeCode(), bw = L.w - 8;
    noteRow(L, "This code holds the mods of " + (ctx && ctx.screen && ctx.screen !== "main" ? "this world" : "your defaults") + " (" + resolveIds(shareWorldIds()).length + " world mod(s)), your client mods and resource packs. Friends who open the link are asked to add the same mods before they play.");
    var cl = Math.max(1, Math.ceil(sw(code) / (bw - 6) * 1.04)), bh = cl * 10 + 4;
    var bx = a(L.lc, L.x0 + 4, L.y, bw, bh, "box"), ct = h("div", "t sel"); ct.textContent = code; ct.style.setProperty("--c", "#55ffff"); ct.style.width = (bw - 6) / 8 + "em"; ct.style.margin = (1 / 8) + "em 0 0 " + (2 / 8) + "em"; bx.appendChild(ct);
    ct.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    L.y += bh + 6;
    var w2 = Math.min(150, Math.floor((L.w - 12) / 2));
    Button(L.lc, "Copy invite link", L.x0 + 4, L.y, w2, function () { copy(inviteLink(), "Invite link copied. Share it with whoever is joining."); }, { fid: "sh1" });
    Button(L.lc, "Copy code only", L.x0 + 8 + w2, L.y, w2, function () { copy(code, "Mod code copied."); }, { fid: "sh2" }); L.y += 28;
    noteRow(L, "LAN worlds: the host's world mods only exist on the host's game. Anyone joining over LAN should add the same world mods (use this code) and restart the game once, otherwise modded blocks and items won't show up for them.");
    noteRow(L, "Got a code or link? Paste it here:", "FFFFFF");
    var pasteV = "";
    var pf = TextField(L.lc, L.x0 + 4, L.y, L.w - 76, "", "Paste a mod code or invite link", function (v) { pasteV = v; }, { fid: "paste" });
    function applyPaste() {
      var v = pf.input.value.trim(), m = /[?&]mods=([^&#\s]+)/.exec(v), set = parseCode(m ? m[1] : v);
      if (!set) { toast("That isn't a valid mod code.", true); return; }
      openRequired(set, "Shared mod set", true);
    }
    pf.input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); applyPaste(); } });
    Button(L.lc, "Apply", L.x0 + L.w - 68, L.y, 64, applyPaste, { fid: "apply" }); L.y += 28;
    noteRow(L, "Saved sets:", "FFFFFF");
    var nmF = TextField(L.lc, L.x0 + 4, L.y, L.w - 100, "", "Name, e.g. Survival world", null, { fid: "setname", max: 40 });
    function saveSet() {
      var name = nmF.input.value.trim(); if (!name) { toast("Give the set a name.", true); return; }
      store.sets = store.sets.filter(function (s) { return s.name !== name; });
      store.sets.push({ name: name, ver: VER, code: makeCode() }); save(); toast("Saved " + name + "."); render();
    }
    nmF.input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); saveSet(); } });
    Button(L.lc, "Save current", L.x0 + L.w - 92, L.y, 88, saveSet, { fid: "saveset" }); L.y += 28;
    store.sets.filter(function (s) { return s.ver === VER; }).forEach(function (s) {
      var set = parseCode(s.code); if (!set) return;
      addRow(L, { key: "set:" + s.name, icon: { letter: "S" }, name: s.name, desc: (set.w || []).length + " world mod(s), " + set.m.length + " client mod(s), " + set.p.length + " pack(s)", status: "\u00a77Saved set",
        btn: { label: "Load", w: 44, fn: function () { openRequired(set, s.name, true); }, fid: "sl:" + s.name }, btn2: { label: "Delete", w: 52, fn: function () { store.sets = store.sets.filter(function (x) { return x !== s; }); save(); render(); }, fid: "sd:" + s.name } });
    });
    if (RULES.length) {
      noteRow(L, "Servers with required mods:", "FFFFFF");
      RULES.forEach(function (r) {
        var need = ruleSet(r), miss = missing(need), ok = !anyMissing(miss);
        var names = need.m.map(function (id) { return cdefById(id) ? cdefById(id).name : id; }).concat(need.w.map(function (id) { var x = wmod(id); return x ? x.name : id; })).concat(need.p.map(function (p) { return "pack " + p.id; }));
        addRow(L, { key: "srv:" + (r.match || r.name), icon: { letter: "!" }, name: r.name || r.match, desc: names.length ? "Needs: " + names.join(", ") : "No mods required", status: ok ? "\u00a7aReady" : "\u00a7cMissing mods",
          btn: ok ? null : { label: "Add", w: 44, fn: function () { openRequired(need, r.name || r.match, true); }, fid: "sr:" + r.match } });
      });
    }
  }

  /* ---- required / apply set dialog */
  function openRequired(set, label, voluntary) {
    open = true; requiredView = { set: set, label: label, voluntary: voluntary, added: false }; try { document.exitPointerLock(); } catch (e) {} layout();
    catalog().then(function () { render(); });
  }
  function viewRequired() {
    var rv = requiredView, miss = missing(rv.set);
    txt(gui, rv.voluntary ? "Apply mod set" : "Mods required", Math.floor(Wg / 2), 14, { center: true });
    var cwid = Math.min(Wg - 24, 300);
    var L = makeList(gui, { x: 0, w: Wg, top: 32, bottom: Hg - 40, entX: Math.floor((Wg - cwid) / 2), entW: cwid, sbX: Math.floor((Wg + cwid) / 2) + 4 });
    noteRow(L, rv.voluntary ? "\"" + rv.label + "\" includes:" : "\"" + rv.label + "\" needs these mods before you can play:", "FFFFFF");
    var any = false;
    resolveIds(rv.set.w || []).forEach(function (id) { any = true; var on = miss.world.indexOf(id) < 0; noteRow(L, (on ? "\u00a7a+ " : "\u00a77- ") + "\u00a7fWorld mod: " + wmod(id).name + (on ? " \u00a77(loaded)" : ""), "FFFFFF"); });
    miss.unknown.forEach(function (id) { any = true; noteRow(L, "\u00a76- World mod not in this catalog: " + id); });
    rv.set.m.forEach(function (id) { any = true; var d = cdefById(id), on = cOn(id); noteRow(L, (on ? "\u00a7a+ " : "\u00a77- ") + "\u00a7f" + (d ? d.name : id) + (on ? " \u00a77(already on)" : ""), "FFFFFF"); });
    rv.set.p.forEach(function (p) { any = true; var has = store.packs.some(function (x) { return x.id === p.id; }); noteRow(L, (has ? "\u00a7a+ " : "\u00a77- ") + "\u00a7fResource pack: " + p.t + (has ? " \u00a77(already added)" : ""), "FFFFFF"); });
    if (!any) noteRow(L, "Nothing to add.");
    var done = !anyMissing(miss);
    if (rv.added && miss.world.length) noteRow(L, "\u00a76World mods load when the game starts. Restart now to load them, then " + (rv.voluntary ? "play" : "join") + " again.");
    else if (!rv.voluntary && !rv.added) noteRow(L, "After adding, join again.");
    L.end();
    var y = Hg - 28, w2 = 150, x1 = Math.floor(Wg / 2) - 154, x2 = Math.floor(Wg / 2) + 4;
    if (rv.added && miss.world.length) Button(gui, "Restart game now", x1, y, w2, function () { ssSet(SS_PENDING, null); location.reload(); }, { fid: "rst" });
    else Button(gui, done ? "Continue" : (miss.packs.length ? "Add all & download" : "Add all"), x1, y, w2, function (b) {
      b.disabled = true; b.setLabel("Adding...");
      var s = rv.voluntary && ctx && hasWorldScope() && activeScope() === "world" && scopeEditable("world") ? scopeApi("world") : null;
      applySet(rv.set, true, s, function () {
        if (missing(rv.set).world.length && !(s && !rv.voluntary)) { rv.added = true; render(); return; }
        requiredView = null; open = false; render();
        toast(queue.length ? "Done. Press " + OPENBTN + " in Options > Resource Packs to finish adding " + queue.length + " pack(s)." : "Mods added. You're ready.");
      });
    }, { fid: "add" });
    Button(gui, rv.voluntary ? "Cancel" : "Close", x2, y, w2, function () { requiredView = null; open = false; render(); }, { fid: "cancel" });
  }

  function nativeBridge() {
    if (window.__achsNative === true) return true;
    return /\/1\.8\.8\//.test(location.pathname) && !!window.ModAPI; // modded build present: the game's own Mods buttons exist
  }

  /* ---- frame */
  function tabDefs() {
    var defs = [];
    if (ctx && ctx.screen === "create") defs.push(["world", "New world", "New world"]); else if (ctx && ctx.screen !== "main" && ctx.folder) defs.push(["world", "This world", "World"]);
    /* Gameplay mods (blocks, items, commands, rules) only exist for the modded 1.8.8 client. */
    if (VER === "1.8.8") defs.push(["catalog", "Catalog", "Catalog"]);
    defs.push(["client", "Client", "Client"], ["packs", "Resource Packs", "Packs"], ["share", "Share", "Share"]);
    return defs;
  }
  function render() {
    drawLaunchSoon();
    gui.hidden = !open;
    if (!open) { hideTip(); return; }
    var act = root.activeElement, saved = null;
    if (act && gui.contains(act)) saved = { fid: act.dataset && act.dataset.fid, ss: act.selectionStart, se: act.selectionEnd };
    var view = [requiredView ? "req" : tab, PK.mode, ctx && ctx.screen].join("|");
    if (view === lastView) { Array.prototype.forEach.call(gui.querySelectorAll(".sc"), function (e, i) { scrolls[i] = e.scrollTop; }); } else { scrolls = {}; lastView = view; }
    gui.textContent = ""; hideTip();
    gui.className = "gui" + (fontReady ? " rdy" : "") + (ctx && ctx.screen === "pause" ? " dim" : "");
    if (requiredView) viewRequired(); else frame();
    Array.prototype.forEach.call(gui.querySelectorAll(".sc"), function (e, i) { if (scrolls[i]) e.scrollTop = scrolls[i]; });
    markSel();
    if (saved && saved.fid) {
      var cand = Array.prototype.filter.call(gui.querySelectorAll("[data-fid]"), function (e) { return e.dataset.fid === saved.fid; })[0];
      if (cand) { cand.focus({ preventScroll: true }); if (saved.ss != null && cand.setSelectionRange) { try { cand.setSelectionRange(saved.ss, saved.se); } catch (e) {} } }
    }
  }
  function frame() {
    var defs = tabDefs();
    if (!defs.some(function (d) { return d[0] === tab; })) tab = defs[0][0];
    var sub = ctx && ctx.screen === "create" ? "New world" : (ctx && ctx.folder && ctx.screen !== "main" ? (ctx.display || ctx.folder) : "Minecraft " + VER);
    txt(gui, "Mods - " + trim(sub, Wg - 60, true), Math.floor(Wg / 2), 6, { center: true });
    /* tabs: row of buttons; the active one is drawn like a disabled button */
    var n = defs.length, avail = Wg - 8, tw = Math.min(100, Math.floor((avail - (n - 1) * 2) / n)), tot = n * tw + (n - 1) * 2, x = Math.floor((Wg - tot) / 2);
    defs.forEach(function (d) {
      var lab = sw(d[1]) + 8 <= tw ? d[1] : d[2];
      var b = Button(gui, lab, x, 18, tw, function () { tab = d[0]; confirmRm = null; selKey = null; render(); }, { fid: "tab:" + d[0] });
      b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(tab === d[0])); x += tw + 2;
    });
    var cwid = Math.min(Wg - 24, 300), L = null, installed = tab === "packs" && PK.mode === "installed";
    var barY = Hg - 52, doneY = Hg - 28;
    if (!installed) L = makeList(gui, { x: 0, w: Wg, top: TOP, bottom: Hg - 58, entX: Math.floor((Wg - cwid) / 2), entW: cwid, sbX: Math.floor((Wg + cwid) / 2) + 4 });
    if (tab === "world") viewWorld(L);
    else if (tab === "catalog") { viewCatalog(L); catalogBar(barY); }
    else if (tab === "client") {
      viewClient(L);
      if (hasClient() && typeof window.achClient.openEditor === "function") toolbar([{ w: 150, make: function (x2, yy, w) { Button(gui, "Move HUD...", x2, yy, w, function () { closeMenu(); try { window.achClient.openEditor(); } catch (e) { toast("Couldn't open the HUD editor.", true); } }, { fid: "hud" }); } }], barY);
    } else if (tab === "packs") {
      if (installed) {
        viewPacksInstalled();
        toolbar([
          { w: 100, make: function (x2, yy, w) { Button(gui, "Add file...", x2, yy, w, addFileDialog, { fid: "addf" }); } },
          { w: 130, make: function (x2, yy, w) { Button(gui, "Browse Modrinth", x2, yy, w, function () { PK.mode = "browse"; render(); }, { fid: "brw" }); } },
          { w: 80, make: function (x2, yy, w) {
            var it = packItems().filter(function (p) { return p.key === selKey; })[0];
            Button(gui, "Remove", x2, yy, w, function () {
              if (!it) return;
              if (it.live) { Promise.resolve(window.achPacks.remove(it.name)).then(function () { toast(it.title + " removed."); selKey = null; render(); }, function (e) { toast((e && e.message) || "Couldn't remove the pack.", true); }); }
              else { store.packs = store.packs.filter(function (x) { return x.id !== it.sid; }); save(); selKey = null; toast(it.title + " removed from the list."); render(); }
            }, { fid: "rmv", disabled: !it }); } }
        ], barY);
      } else {
        viewPacksBrowse(L);
        var tot2 = Math.min(Wg - 16, 360);
        toolbar([
          { w: tot2 - 40 - 100 - 8, make: function (x2, yy, w) { var f = TextField(gui, x2, yy, w, S.q, "Search resource packs", function (v) { S.q = v; }, { fid: "pq", max: 60, enter: function () { S.q = f.input.value.trim(); search(true); } }); } },
          { w: 40, make: function (x2, yy, w) { Button(gui, "Go", x2, yy, w, function () { var el = gui.querySelector("[data-fid=pq]"); S.q = (el ? el.value : S.q).trim(); search(true); }, { fid: "go" }); } },
          { w: 100, make: function (x2, yy, w) { Cycle(gui, "Sort", x2, yy, w, [["downloads", "Popular"], ["follows", "Followed"], ["updated", "Updated"], ["relevance", "Best"]], function () { return S.sort; }, function (v) { S.sort = v; search(true); }, { fid: "sort" }); } }
        ], barY);
      }
    } else viewShare(L);
    if (L) L.end();
    if (tab === "packs" && PK.mode === "browse") {
      Button(gui, "Installed packs", Math.floor(Wg / 2) - 154, doneY, 150, function () { PK.mode = "installed"; selKey = null; render(); }, { fid: "inst" });
      Button(gui, "Done", Math.floor(Wg / 2) + 4, doneY, 150, closeMenu, { fid: "done" });
    } else Button(gui, "Done", Math.floor(Wg / 2) - 100, doneY, 200, closeMenu, { fid: "done" });
  }

  /* ---- keyboard: Tab (trapped), arrows, Enter, Esc */
  function focusables() { return Array.prototype.filter.call(gui.querySelectorAll("button:not(:disabled),input,.sl,.swatch"), function (e) { return e.offsetParent !== null || e.getClientRects().length; }); }
  function moveSel(dir) {
    var rows = Array.prototype.slice.call(gui.querySelectorAll(".row[data-k]")).filter(function (r) { return r.dataset.k; });
    if (!rows.length) return;
    var i = -1; rows.forEach(function (r, k) { if (r.dataset.k === selKey) i = k; });
    i = Math.max(0, Math.min(rows.length - 1, i < 0 ? (dir > 0 ? 0 : rows.length - 1) : i + dir));
    selKey = rows[i].dataset.k; markSel();
    var sc = rows[i].closest(".sc"); if (sc) { var rt = rows[i].offsetTop * 1, rb = rt + SLOT * SC, vt = sc.scrollTop, vb = vt + sc.clientHeight; if (rt - 2 * SC < vt) sc.scrollTop = rt - 6 * SC; else if (rb > vb) sc.scrollTop = rb - sc.clientHeight + 4 * SC; }
  }
  gui.addEventListener("keydown", function (e) {
    var act = root.activeElement, tag = act && act.tagName;
    if (e.key === "Tab") {
      var f = focusables(); if (!f.length) return; e.preventDefault();
      var i = f.indexOf(act); i = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i + 1) % f.length; f[i].focus(); return;
    }
    if (tag === "INPUT") return;
    if (act && act.classList && act.classList.contains("sl")) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      var dir = e.key === "ArrowDown" ? 1 : -1;
      if (e.altKey) { var sr = gui.querySelector(".row.sel"); var fnm = sr && (dir < 0 ? sr._up : sr._down); if (fnm) { fnm(); e.preventDefault(); return; } }
      moveSel(dir); e.preventDefault(); return;
    }
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && act && /^tab:/.test(act.dataset.fid || "")) {
      var d2 = tabDefs(), k = d2.map(function (d) { return d[0]; }).indexOf(tab); k = (k + (e.key === "ArrowRight" ? 1 : d2.length - 1)) % d2.length; tab = d2[k][0]; selKey = null; render();
      var nb = gui.querySelector("[data-fid='tab:" + tab + "']"); if (nb) nb.focus(); e.preventDefault(); return;
    }
    if (e.key === "Enter" && tag !== "BUTTON") { var r = gui.querySelector(".row.sel"); if (r && r._act) { e.preventDefault(); r._act(); } }
  });
  gui.addEventListener("pointerdown", function (e) { if (e.target === gui) { selKey = null; markSel(); } });
  var hostKeys = function (ev) {
    window.addEventListener(ev, function (e) {
      if (!open) return;
      var p = e.composedPath ? e.composedPath() : [];
      if (p.indexOf(host) >= 0) return;
      if (ev === "keydown" && e.key === "Escape") { e.stopImmediatePropagation(); e.preventDefault(); closeMenu(); return; }
      e.stopImmediatePropagation(); // focus is outside the hub: the game must not see keys either
    }, true);
  };
  ["keydown", "keyup", "keypress"].forEach(hostKeys);
  document.addEventListener("keydown", function (e) { if (open && e.key === "Escape") { e.stopPropagation(); closeMenu(); } }, true);

  /* ---- layout / resize */
  var lt = 0, lastLaunch = "";
  function layout() { computeScale(); applyScale(); lastLaunch = ""; render(); drawToast(); }
  window.addEventListener("resize", function () { clearTimeout(lt); lt = setTimeout(layout, 60); });
  function drawLaunchSoon() {
    var hide = open || !inGameMenu() || nativeBridge(), key = (hide ? "h" : "s") + queue.length + "|" + Wg + "x" + Hg + "|" + SC;
    if (key === lastLaunch) return; lastLaunch = key; drawLaunch();
  }

  /* ------------------------------------------------------------------ entry points */
  function enter(screenName, folder, display) {
    try {
      var s = /^(main|worlds|create|pause)$/.test(screenName) ? screenName : "main";
      ctx = { screen: s, folder: folder == null ? null : String(folder), display: display == null ? (folder == null ? null : String(folder)) : String(display) };
      if (s === "create" && !getDraft()) ssSet(SS_DRAFT, resolveIds(state.defaults));
      scope = s === "main" ? "defaults" : "world";
      tab = VER !== "1.8.8" ? "client" : (s === "main" ? "catalog" : (s === "create" || folder != null ? "world" : "catalog"));
      filt = { q: "", kind: "" }; confirmRm = null; selKey = null; PK.mode = "installed";
      openMenu();
    } catch (e) { console.warn("[mods]", e); }
  }
  window.__achsMods = enter;

  /* ------------------------------------------------------------------ boot */
  function mount() {
    if (!document.body) return setTimeout(mount, 50);
    document.body.appendChild(host);
    CLIENT_MODS.forEach(function (m) { if (store.on[m.id] && !hasClient()) { try { cleanups[m.id] = m.start() || null; } catch (e) {} } });
    applyFx(); layout();
    catalog().then(function () {
      var code = new URLSearchParams(location.search).get("mods");
      if (code) {
        var set = parseCode(code);
        if (set && anyMissing(missing(set))) { ctx = { screen: "main", folder: null, display: null }; openRequired(set, "This invite", false); }
      }
      render();
    });
    /* optional modules: re-render when their data changes */
    try { if (window.achPacks && window.achPacks.onChange) window.achPacks.onChange(function () { if (open) schedule(); }); if (window.achPacks && window.achPacks.ready) Promise.resolve(window.achPacks.ready()).then(function () { if (open) schedule(); }, function () {}); } catch (e) {}
    try { if (window.achClient && window.achClient.onChange) window.achClient.onChange(function () { if (open && !selfSet && !uiDrag) schedule(); }); } catch (e) {}
  }
  function schedule() { if (rafR) return; rafR = setTimeout(function () { rafR = 0; render(); }, 0); }
  mount();
  document.addEventListener("pointerlockchange", function () { applyFx(); render(); });
  setInterval(function () {
    if (document.body && (!host.isConnected || (document.body.lastElementChild !== host && document.body.lastElementChild !== hud))) document.body.appendChild(host);
    if (hud && !hud.isConnected && document.body) document.body.appendChild(hud);
    drawLaunchSoon();
    applyFx();
  }, 500);

  window.achMods = {
    catalog: catalog,
    state: state,
    worldMods: worldMods, setWorldMods: setWorldMods, loadedMods: loadedMods,
    defaults: function () { return state.defaults.slice(); }, setDefaults: setDefaults,
    resolve: resolveIds,
    beforePlayWorld: beforePlayWorld, beforeCreateWorld: beforeCreateWorld, takePendingWorld: takePendingWorld,
    open: function (s) { if (/^(main|worlds|create|pause)$/.test(s || "main")) enter(s || "main", null, null); else { openMenu(s); } },
    set: function (id, on) { cSet(id, on); }, code: makeCode, link: inviteLink, parseCode: parseCode, openRequired: openRequired
  };
})();
