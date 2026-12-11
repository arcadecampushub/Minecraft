/* Arcade Campus Hub: mods-menu.js (Mods hub for the modded Eaglercraft 1.8.8 client; also usable on 1.12.2).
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
 * All UI is built with textContent in a shadow root. */
(function () {
  "use strict";
  if (window.__achMods) return;
  window.__achMods = true;

  var API = "https://api.modrinth.com/v2";
  var CS = document.currentScript;
  var SCRIPT_SRC = (CS && CS.src) || "";
  var BASE = (window.__achModsInfo && window.__achModsInfo.base) || (CS && CS.getAttribute("data-base") && new URL(CS.getAttribute("data-base"), location.href).href) || (SCRIPT_SRC ? SCRIPT_SRC.replace(/[^\/]*$/, "") : location.href.replace(/[^\/]*$/, ""));
  if (!/\/$/.test(BASE)) BASE += "/";
  var MANIFEST_URL = (window.__achModsInfo && window.__achModsInfo.manifestUrl) || new URL("mods/mods.json", BASE).href;
  var VER = (/\/(1\.8\.8|1\.12\.2)(\/|$)/.exec(location.pathname) || [0, /12/.test(document.title) ? "1.12.2" : "1.8.8"])[1];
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
        needs: (Array.isArray(m.needs) ? m.needs : []).filter(function (x) { return typeof x === "string"; }), icon: String(m.icon || ""), affectsWorld: !!m.affectsWorld, author: String(m.author || "") });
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
    return { v: 2, ver: VER, w: resolveIds(shareWorldIds()), m: CLIENT_MODS.filter(function (m) { return store.on[m.id]; }).map(function (m) { return m.id; }),
      o: store.opt, p: store.packs.map(function (p) { return { id: p.id, t: p.title }; }) };
  }
  function makeCode() { return b64e(JSON.stringify(currentSet())); }
  function parseCode(code) {
    try {
      var d = JSON.parse(b64d(String(code).trim()));
      if (!d || (d.v !== 1 && d.v !== 2) || !Array.isArray(d.m)) return null;
      d.m = d.m.filter(function (id) { return !!modById(id); });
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
    return { mods: set.m.filter(function (id) { return !store.on[id]; }),
      packs: set.p.filter(function (p) { return !store.packs.some(function (x) { return x.id === p.id; }); }),
      world: wm.filter(function (id) { return have.indexOf(id) < 0; }),
      unknown: (set.w || []).filter(function (id) { return !wmod(id); }) };
  }
  function anyMissing(m) { return m.mods.length || m.packs.length || m.world.length; }
  function applySet(set, packsToo, scopeIds, done) {
    set.m.forEach(function (id) { setMod(id, true); });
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
  function ruleSet(r) { return { v: 2, m: (r.requireMods || []).filter(modById), w: (r.requireWorldMods || []).filter(function (x) { return typeof x === "string" && ID_RE.test(x); }), p: (r.requirePacks || []).map(function (id) { return { id: id, t: id }; }), o: {} }; }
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
        queue.push(new File([b], file.filename.replace(/[^\w .()+\-]/g, "_"), { type: "application/zip" }));
        if (!store.packs.some(function (x) { return x.id === id; })) store.packs.push({ id: id, title: proj.title, slug: proj.slug || "", icon: proj.icon_url || proj.icon || "" });
        save(); toast(proj.title + " is ready. In the game press " + OPENBTN + " (Options > Resource Packs).");
      });
    }).catch(function (e) { toast((e && e.message) || "Download failed. Check your connection.", true); })
      .then(function () { render(); if (cb) cb(); });
  }

  /* ------------------------------------------------------------------ Minecraft-style UI */
  var host = document.createElement("div");
  host.id = "ach-mods-host";
  pin(host, [["position", "fixed"], ["inset", "0"], ["pointer-events", "none"], ["z-index", "2147483647"], ["margin", "0"], ["width", "auto"], ["height", "auto"]]);
  var root = host.attachShadow({ mode: "open" });

  function dirtURL() {
    var c = document.createElement("canvas"); c.width = c.height = 16;
    var x = c.getContext("2d"), seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (var j = 0; j < 16; j++) for (var i = 0; i < 16; i++) {
      var v = 70 + Math.floor(rnd() * 34); x.fillStyle = "rgb(" + (v + 22) + "," + (v + 4) + "," + (v - 24) + ")"; x.fillRect(i, j, 1, 1);
    }
    return c.toDataURL();
  }
  var css = document.createElement("style");
  css.textContent = [
    "*{box-sizing:border-box}",
    ".mc{font:700 15px ui-monospace,'DejaVu Sans Mono',Menlo,Consolas,monospace;color:#fff;text-shadow:2px 2px 0 #3f3f3f;letter-spacing:0}",
    ".btn{pointer-events:auto;cursor:pointer;display:inline-block;min-width:200px;height:38px;padding:0 14px;color:#e0e0e0;background:#757575;border:2px solid #000;box-shadow:inset 3px 3px 0 #b6b6b6,inset -3px -3px 0 #4a4a4a}",
    ".btn:hover,.btn:focus-visible{background:#6f7fb5;color:#ffffa0;outline:none}",
    ".btn:disabled{background:#4a4a4a;color:#999;cursor:default;box-shadow:inset 3px 3px 0 #666,inset -3px -3px 0 #333}",
    ".btn.sm{min-width:0;height:30px;padding:0 10px}.btn.on{color:#8dff8d}.btn.off{color:#ff9d9d}.btn.del{color:#ffb0b0}",
    ".launch{position:fixed;bottom:8px;right:8px;min-width:0;height:34px}.launch[hidden]{display:none}",
    ".launch .n{background:#e0a43a;color:#000;text-shadow:none;margin-left:8px;padding:1px 6px}",
    ".screen{position:fixed;inset:0;pointer-events:auto;display:flex;flex-direction:column;align-items:center;background:linear-gradient(rgba(0,0,0,.55),rgba(0,0,0,.55)),var(--dirt);background-size:auto,64px 64px;image-rendering:pixelated}",
    ".screen[hidden]{display:none}",
    ".title{margin:14px 0 8px;font-size:20px}",
    ".tabs{display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap;justify-content:center}",
    ".tabs .btn{min-width:150px}.tabs .btn[aria-selected=true]{background:#4b4b4b;color:#fff;box-shadow:inset 3px 3px 0 #2a2a2a,inset -3px -3px 0 #666}",
    ".list{width:min(700px,94vw);flex:1;min-height:0;overflow:auto;background:rgba(0,0,0,.62);border:2px solid #000;padding:6px}",
    ".row{display:flex;gap:10px;align-items:center;padding:7px;border:2px solid transparent;min-height:56px}",
    ".row:hover{border-color:#fff}",
    ".ic{flex:0 0 44px;width:44px;height:44px;background:#3a3a3a;border:2px solid #000;image-rendering:pixelated;object-fit:cover;display:grid;place-items:center;font-size:18px}",
    ".rb{flex:1;min-width:0}.rb b{display:block;overflow-wrap:anywhere}.d{color:#a8a8a8;font-size:12px;font-weight:400;text-shadow:none;line-height:1.35}",
    ".opt{display:flex;align-items:center;gap:8px;margin-top:4px;font-size:12px;font-weight:400}.opt input{width:140px;accent-color:#6f7fb5;pointer-events:auto}",
    ".bar{display:flex;gap:8px;width:min(700px,94vw);margin-bottom:8px}.list .bar{width:auto;padding:0 6px}",
    "input[type=text],input[type=search]{pointer-events:auto;flex:1;min-width:0;height:34px;background:#000;color:#fff;border:2px solid #a0a0a0;padding:0 8px;font:inherit;text-shadow:none}",
    "select{pointer-events:auto;height:34px;background:#000;color:#fff;border:2px solid #a0a0a0;font:inherit}",
    ".foot{padding:10px;display:flex;gap:8px;justify-content:center}",
    ".note{padding:8px;color:#c8c8c8;font-weight:400;font-size:13px;line-height:1.5;text-shadow:none}.note b{color:#fff}",
    ".toast{position:fixed;left:50%;transform:translateX(-50%);bottom:64px;max-width:min(620px,92vw);background:#000;border:2px solid #a0a0a0;padding:9px 14px;font-weight:400;font-size:13px;pointer-events:none;z-index:5}.toast.err{border-color:#ff5555;color:#ffb0b0}.toast[hidden]{display:none}",
    ".code{font-weight:400;font-size:12px;word-break:break-all;background:#000;border:2px solid #555;padding:6px;margin:4px 6px 8px;text-shadow:none;color:#bfe3ff;max-height:76px;overflow:auto}",
    ".modal{width:min(560px,92vw);margin:auto;background:rgba(0,0,0,.78);border:2px solid #fff;padding:18px;display:flex;flex-direction:column;gap:6px}"
  ].join("");
  root.appendChild(css);
  var dirt = "url(" + dirtURL() + ")";

  function btn(label, cls, fn) { var b = h("button", "btn mc" + (cls ? " " + cls : ""), label); b.type = "button"; b.addEventListener("click", function () { fn(b); }); return b; }

  var css2 = document.createElement("style");
  css2.textContent = [
    ".badge{display:inline-block;padding:1px 6px;margin-left:6px;font-size:11px;font-weight:700;text-shadow:none;color:#000;background:#e0a43a}",
    ".badge.g{background:#55c155}.badge.r{background:#ff7777}.badge.b{background:#7aa7ff}",
    ".warn{color:#ffd37a}.tabs .btn{min-width:110px;padding:0 8px}.btn.sel{background:#4b4b4b;color:#fff}",
    ".row.sub{min-height:0;padding:2px 7px}"
  ].join("");
  root.appendChild(css2);
  var launch = btn("⚒ Mods", "launch", function () { openMenu(); });
  var screen = h("div", "screen mc"); screen.hidden = true; screen.style.setProperty("--dirt", dirt);
  var toastEl = h("div", "toast mc"); toastEl.hidden = true;
  root.appendChild(launch); root.appendChild(screen); root.appendChild(toastEl);

  /* keep keyboard/mouse away from the game canvas while the hub is open */
  ["keydown", "keyup", "keypress", "mousedown", "mouseup", "mousemove", "wheel", "contextmenu", "pointerdown", "pointerup", "click", "dblclick", "touchstart", "touchend"].forEach(function (ev) {
    host.addEventListener(ev, function (e) { e.stopPropagation(); }, false);
  });
  ["keydown", "keyup", "keypress"].forEach(function (ev) {
    window.addEventListener(ev, function (e) {
      if (!open) return;
      var p = e.composedPath ? e.composedPath() : [];
      if (p.indexOf(host) >= 0) return;
      if (ev === "keydown" && e.key === "Escape") { e.stopImmediatePropagation(); e.preventDefault(); closeMenu(); return; }
      e.stopImmediatePropagation(); // focus is outside the hub: the game must not see keys either
    }, true);
  });

  var tab = (VER === "1.8.8" ? "catalog" : "client"), open = false, toastTimer, requiredView = null, ctx = null, scope = "defaults", filt = { q: "", kind: "" }, confirmRm = null;
  function toast(msg, err) {
    toastEl.textContent = msg; toastEl.className = "toast mc" + (err ? " err" : ""); toastEl.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastEl.hidden = true; }, 9000);
  }
  function openMenu(t) { if (t) tab = t; open = true; requiredView = null; try { document.exitPointerLock(); } catch (e) {} render(); catalog().then(function () { render(); }); }
  function closeMenu() { open = false; requiredView = null; confirmRm = null; render(); }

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
  function needsRestart(s) {
    var ids = resolveIds(scopeApi(s).get());
    return !sameSet(ids, loadedMods());
  }

  function iconEl(m) {
    var ic = m.icon;
    if (/\.(png|gif|webp|jpe?g|svg)$/i.test(ic)) {
      try { var u = new URL(ic, BASE); if (u.origin === location.origin) { var im = h("img", "ic"); im.src = u.href; im.alt = ""; return im; } } catch (e) {}
    }
    return h("div", "ic", ic && ic.length <= 4 ? ic : m.name.charAt(0));
  }
  function kindBadge(m) { return h("span", "badge b", m.kind); }

  function modRow(list, m, opts) {
    var row = h("div", "row"), rb = h("div", "rb"), t = h("b", "", m.name + (m.version ? "  v" + m.version : ""));
    t.appendChild(kindBadge(m));
    if (m.affectsWorld) { var wb = h("span", "badge r", "world-changing"); t.appendChild(wb); }
    rb.appendChild(t);
    if (m.description) rb.appendChild(h("div", "d", m.description));
    var extra = [];
    if (m.needs.length) extra.push("needs: " + m.needs.map(function (n) { var x = wmod(n); return x ? x.name : n + " (missing)"; }).join(", "));
    if (m.author) extra.push("by " + m.author);
    if (extra.length) rb.appendChild(h("div", "d", extra.join("  ·  ")));
    if (opts.note) rb.appendChild(h("div", "d warn", opts.note));
    row.appendChild(iconEl(m)); row.appendChild(rb);
    if (opts.btn) row.appendChild(opts.btn);
    list.appendChild(row);
  }
  function toggleBtn(m, s, ids) {
    var api = scopeApi(s), on = ids.indexOf(m.id) >= 0, can = scopeEditable(s);
    var key = s + ":" + m.id;
    var label = !on ? "Add" : (confirmRm === key ? "Really remove" : "Remove");
    var b = btn(label, "sm " + (on ? "del" : "on"), function () {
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
    });
    b.style.minWidth = "96px"; if (!can) b.disabled = true;
    return b;
  }
  function restartNote(list, s) {
    var nr = needsRestart(s);
    if (!nr) return;
    var n = h("div", "note warn");
    n.appendChild(h("span", "badge", "needs restart"));
    n.appendChild(document.createTextNode(s === "defaults" ? "  These defaults differ from the mods loaded now. They load the next time the game starts." : "  This set differs from the mods loaded now. Choosing Play restarts the game once to load them."));
    list.appendChild(n);
  }

  function viewWorld(list) {
    var s = ctx.screen === "create" ? "create" : "world", api = scopeApi(s), ids = resolveIds(api.get()), man = manifestSync();
    var title = ctx.screen === "create" ? "New world" : (ctx.display || ctx.folder || "World");
    list.appendChild(h("div", "note", ctx.screen === "create" ? "Mods for the world you're creating. They're saved with the world when you press Create." : "Mods enabled for \u201c" + title + "\u201d" + (Object.prototype.hasOwnProperty.call(state.worlds, ctx.folder || "") ? "." : ". This world has no list of its own yet, so it uses your defaults.")));
    if (ctx.screen === "pause") list.appendChild(h("div", "note warn", "This world is running, so its mods are read-only here. Changes apply next time you open the world."));
    else if (ctx.screen !== "create") restartNote(list, s);
    if (!ids.length) list.appendChild(h("div", "note", "No mods. Open the Catalog tab to add some."));
    ids.forEach(function (id) {
      var m = wmod(id); if (!m) return;
      var by = ids.filter(function (x) { var y = wmod(x); return y && y.needs.indexOf(id) >= 0; }).map(function (x) { return wmod(x).name; });
      modRow(list, m, { note: by.length ? "Auto-enabled: needed by " + by.join(", ") : "", btn: toggleBtn(m, s, ids) });
    });
    if (confirmRm) list.appendChild(h("div", "note warn", "Press again to confirm. Removing mods that add blocks or items turns those already in this world into air or missing items."));
    var loadedNote = loadedMods();
    list.appendChild(h("div", "note", "Loaded this session: " + (loadedNote.length ? loadedNote.join(", ") : "none") + ((man && man.failed) ? "  (catalog unavailable)" : "")));
  }

  function viewCatalog(list, barHost) {
    var man = manifestSync();
    var bar = h("div", "bar"), q = document.createElement("input"); q.type = "search"; q.placeholder = "Search mods"; q.value = filt.q;
    q.addEventListener("input", function () { filt.q = q.value; var pos = q.selectionStart; render(); var nq = root.querySelector("input[type=search]"); if (nq) { nq.focus(); try { nq.setSelectionRange(pos, pos); } catch (e) {} } });
    var sel = document.createElement("select");
    [["", "All kinds"], ["blocks", "Blocks"], ["items", "Items"], ["commands", "Commands"], ["rules", "Rules"], ["qol", "Quality of life"]].forEach(function (o) { var op = document.createElement("option"); op.value = o[0]; op.textContent = o[1]; if (o[0] === filt.kind) op.selected = true; sel.appendChild(op); });
    sel.addEventListener("change", function () { filt.kind = sel.value; render(); });
    bar.appendChild(q); bar.appendChild(sel); barHost.appendChild(bar);
    var s = activeScope();
    if (hasWorldScope()) {
      var sw = h("div", "bar");
      sw.appendChild(btn("Editing: " + scopeApi("world").label, "sm" + (s === "world" ? " sel" : ""), function () { scope = "world"; render(); }));
      sw.appendChild(btn("Editing: defaults", "sm" + (s === "defaults" ? " sel" : ""), function () { scope = "defaults"; render(); }));
      barHost.appendChild(sw);
    }
    list.appendChild(h("div", "note", s === "defaults" ? "Defaults apply to worlds that have no mod list of their own." : "Changes here apply to " + scopeApi(s).label + "."));
    if (!scopeEditable(s)) list.appendChild(h("div", "note warn", "This world is running: read-only. Changes apply next time you open the world."));
    else restartNote(list, s);
    if (!man) { list.appendChild(h("div", "note", "Loading catalog…")); return; }
    if (man.failed || !man.mods.length) { list.appendChild(h("div", "note", man.failed ? "The mod catalog couldn't be loaded." : "The catalog is empty.")); return; }
    var ids = resolveIds(scopeApi(s).get()), n = 0, ql = filt.q.trim().toLowerCase();
    man.mods.forEach(function (m) {
      if (filt.kind && m.kind !== filt.kind) return;
      if (ql && (m.name + " " + m.description + " " + m.id + " " + m.author).toLowerCase().indexOf(ql) < 0) return;
      n++; modRow(list, m, { btn: toggleBtn(m, s, ids) });
    });
    if (!n) list.appendChild(h("div", "note", "No mods matched."));
    if (confirmRm) list.appendChild(h("div", "note warn", "Press again to confirm. Removing mods that add blocks or items turns those already in the world into air or missing items."));
  }

  function viewMods(list) {
    list.appendChild(h("div", "note", "Client mods work in singleplayer, on LAN and on any server. Turn them on or off any time."));
    CLIENT_MODS.forEach(function (m) {
      var row = h("div", "row"), ic = h("div", "ic", m.name.charAt(0)), rb = h("div", "rb");
      rb.appendChild(h("b", "", m.name)); rb.appendChild(h("div", "d", m.desc));
      if (m.opts && store.on[m.id]) m.opts.forEach(function (o) {
        var w = h("div", "opt"); w.appendChild(h("span", "", o.label));
        var r = document.createElement("input"); r.type = "range"; r.min = o.min; r.max = o.max; r.step = o.step; r.value = optVal(o);
        var val = h("span", "", String(r.value));
        r.addEventListener("input", function () { store.opt[o.k] = Number(r.value); val.textContent = r.value; save(); applyFx(); });
        w.appendChild(r); w.appendChild(val); rb.appendChild(w);
      });
      var on = !!store.on[m.id];
      var b = btn(on ? "ON" : "OFF", "sm " + (on ? "on" : "off"), function () { setMod(m.id, !store.on[m.id]); render(); });
      b.style.minWidth = "70px";
      row.appendChild(ic); row.appendChild(rb); row.appendChild(b); list.appendChild(row);
    });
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
  function viewPacks(list, barHost) {
    var bar = h("div", "bar"), q = document.createElement("input"); q.type = "search"; q.placeholder = "Search resource packs"; q.value = S.q;
    var go = btn("Search", "sm", function () { S.q = q.value.trim(); search(true); });
    q.addEventListener("keydown", function (e) { if (e.key === "Enter") go.click(); });
    var sel = document.createElement("select");
    [["downloads", "Popular"], ["follows", "Followed"], ["updated", "Updated"], ["relevance", "Best match"]].forEach(function (o) { var op = document.createElement("option"); op.value = o[0]; op.textContent = o[1]; if (o[0] === S.sort) op.selected = true; sel.appendChild(op); });
    sel.addEventListener("change", function () { S.sort = sel.value; search(true); });
    bar.appendChild(q); bar.appendChild(go); bar.appendChild(sel); barHost.appendChild(bar);
    list.appendChild(h("div", "note", queue.length ? queue.length + " pack(s) ready. In the game press " + OPENBTN + " (Options > Resource Packs) once for each." : "Add a pack, then press " + OPENBTN + " in Options > Resource Packs. It goes in automatically."));
    if (!S.loaded && !S.busy) search(true);
    if (S.err) list.appendChild(h("div", "note", "Couldn't reach Modrinth. Try again in a moment."));
    S.hits.forEach(function (p) {
      var row = h("div", "row"), ic = cdn(p.icon_url), im;
      if (ic) { im = h("img", "ic"); im.src = ic; im.alt = ""; im.loading = "lazy"; } else im = h("div", "ic", "?");
      var rb = h("div", "rb"); rb.appendChild(h("b", "", p.title)); rb.appendChild(h("div", "d", p.description)); rb.appendChild(h("div", "d", "by " + p.author + "  ·  " + fmt(p.downloads) + " downloads"));
      var has = store.packs.some(function (x) { return x.id === p.project_id; });
      var b = btn(has ? "Added" : "Add", "sm", function (bb) { bb.disabled = true; bb.textContent = "…"; installPack(p); });
      b.style.minWidth = "80px"; row.appendChild(im); row.appendChild(rb); row.appendChild(b); list.appendChild(row);
    });
    if (S.busy) list.appendChild(h("div", "note", "Loading…"));
    else if (S.loaded && !S.hits.length && !S.err) list.appendChild(h("div", "note", "No packs matched."));
    if (!S.busy && S.hits.length && S.hits.length < S.total) { var more = btn("Load more", "sm", function () { search(false); }); more.style.margin = "8px auto"; more.style.display = "block"; list.appendChild(more); }
  }

  function copy(text, okMsg) {
    var fin = function (ok) { toast(ok ? okMsg : "Couldn't copy. Select the text and copy it by hand.", !ok); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { fin(true); }, function () { fin(false); }); else fin(false);
  }

  function viewShare(list) {
    var code = makeCode(), sc = ctx && ctx.screen;
    list.appendChild(h("div", "note", "This code holds the mods of " + (ctx && ctx.screen && ctx.screen !== "main" ? "this world" : "your defaults") + " (" + resolveIds(shareWorldIds()).length + " world mod(s)), your client mods and resource packs. Friends who open the link are asked to add the same mods before they play."));
    list.appendChild(h("div", "code", code));
    var r1 = h("div", "bar");
    r1.appendChild(btn("Copy invite link", "sm", function () { copy(inviteLink(), "Invite link copied. Share it with whoever is joining."); }));
    r1.appendChild(btn("Copy code only", "sm", function () { copy(code, "Mod code copied."); }));
    list.appendChild(r1);
    list.appendChild(h("div", "note", "LAN worlds: the host's world mods only exist on the host's game. Anyone joining over LAN should add the same world mods (use this code) and restart the game once, otherwise modded blocks and items won't show up for them."));
    list.appendChild(h("div", "note", "Got a code or link? Paste it here:"));
    var r2 = h("div", "bar"), inp = document.createElement("input"); inp.type = "text"; inp.placeholder = "Paste a mod code or invite link";
    r2.appendChild(inp);
    r2.appendChild(btn("Apply", "sm", function () {
      var v = inp.value.trim(), m = /[?&]mods=([^&#\s]+)/.exec(v), set = parseCode(m ? m[1] : v);
      if (!set) { toast("That isn't a valid mod code.", true); return; }
      openRequired(set, "Shared mod set", true);
    }));
    list.appendChild(r2);

    list.appendChild(h("div", "note", "Saved sets:"));
    var r3 = h("div", "bar"), nm = document.createElement("input"); nm.type = "text"; nm.placeholder = "Name, e.g. Survival world"; nm.maxLength = 40;
    r3.appendChild(nm);
    r3.appendChild(btn("Save current", "sm", function () {
      var name = nm.value.trim(); if (!name) { toast("Give the set a name.", true); return; }
      store.sets = store.sets.filter(function (s) { return s.name !== name; });
      store.sets.push({ name: name, ver: VER, code: makeCode() }); save(); toast("Saved " + name + "."); render();
    }));
    list.appendChild(r3);
    store.sets.filter(function (s) { return s.ver === VER; }).forEach(function (s) {
      var set = parseCode(s.code); if (!set) return;
      var row = h("div", "row"), rb = h("div", "rb"); rb.appendChild(h("b", "", s.name));
      rb.appendChild(h("div", "d", (set.w || []).length + " world mod(s), " + set.m.length + " client mod(s), " + set.p.length + " pack(s)"));
      row.appendChild(rb);
      row.appendChild(btn("Load", "sm", function () { openRequired(set, s.name, true); }));
      row.appendChild(btn("Delete", "sm del", function () { store.sets = store.sets.filter(function (x) { return x !== s; }); save(); render(); }));
      list.appendChild(row);
    });
    if (RULES.length) {
      list.appendChild(h("div", "note", "Servers with required mods:"));
      RULES.forEach(function (r) {
        var need = ruleSet(r), miss = missing(need), ok = !anyMissing(miss);
        var row = h("div", "row"), rb = h("div", "rb"); rb.appendChild(h("b", "", r.name || r.match));
        var names = need.m.map(function (id) { return modById(id).name; }).concat(need.w.map(function (id) { var x = wmod(id); return x ? x.name : id; })).concat(need.p.map(function (p) { return "pack " + p.id; }));
        rb.appendChild(h("div", "d", names.length ? "Needs: " + names.join(", ") : "No mods required"));
        row.appendChild(rb); row.appendChild(h("b", "", ok ? "Ready" : "Missing"));
        if (!ok) row.appendChild(btn("Add", "sm", function () { openRequired(need, r.name || r.match, true); }));
        list.appendChild(row);
      });
    }
  }

  function openRequired(set, label, voluntary) {
    open = true; requiredView = { set: set, label: label, voluntary: voluntary, added: false }; try { document.exitPointerLock(); } catch (e) {} render();
    catalog().then(function () { render(); });
  }
  function viewRequired(wrap) {
    var rv = requiredView, miss = missing(rv.set);
    var box = h("div", "modal");
    box.appendChild(h("div", "title", rv.voluntary ? "Apply mod set" : "Mods required"));
    box.appendChild(h("div", "note", rv.voluntary ? "\u201c" + rv.label + "\u201d includes:" : "\u201c" + rv.label + "\u201d needs these mods before you can play:"));
    var any = false;
    resolveIds(rv.set.w || []).forEach(function (id) { any = true; var on = miss.world.indexOf(id) < 0; box.appendChild(h("div", "note", (on ? "✔ " : "• ") + "World mod: " + wmod(id).name + (on ? "  (loaded)" : ""))); });
    miss.unknown.forEach(function (id) { any = true; box.appendChild(h("div", "note warn", "• World mod not in this catalog: " + id)); });
    rv.set.m.forEach(function (id) { any = true; box.appendChild(h("div", "note", (store.on[id] ? "✔ " : "• ") + modById(id).name + (store.on[id] ? "  (already on)" : ""))); });
    rv.set.p.forEach(function (p) { any = true; var has = store.packs.some(function (x) { return x.id === p.id; }); box.appendChild(h("div", "note", (has ? "✔ " : "• ") + "Resource pack: " + p.t + (has ? "  (already added)" : ""))); });
    if (!any) box.appendChild(h("div", "note", "Nothing to add."));
    var row = h("div", "foot"), done = !anyMissing(miss);
    if (rv.added && miss.world.length) {
      box.appendChild(h("div", "note warn", "World mods load when the game starts. Restart now to load them, then " + (rv.voluntary ? "play" : "join") + " again."));
      row.appendChild(btn("Restart game now", "", function () { ssSet(SS_PENDING, null); location.reload(); }));
    } else row.appendChild(btn(done ? "Continue" : (miss.packs.length ? "Add all & download packs" : "Add all"), "", function (b) {
      b.disabled = true; b.textContent = "Adding…";
      var s = rv.voluntary && ctx && hasWorldScope() && activeScope() === "world" && scopeEditable("world") ? scopeApi("world") : null;
      applySet(rv.set, true, s, function () {
        if (missing(rv.set).world.length && !(s && !rv.voluntary)) { rv.added = true; render(); return; }
        requiredView = null; open = false; render();
        toast(queue.length ? "Done. Press " + OPENBTN + " in Options > Resource Packs to finish adding " + queue.length + " pack(s)." : "Mods added. You're ready.");
      });
    }));
    row.appendChild(btn(rv.voluntary ? "Cancel" : "Close", "", function () { requiredView = null; open = false; render(); }));
    box.appendChild(row);
    if (!rv.voluntary && !rv.added) box.appendChild(h("div", "note", "After adding, join again."));
    wrap.appendChild(box);
  }

  function nativeBridge() {
    if (window.__achsNative === true) return true;
    return /\/1\.8\.8\//.test(location.pathname) && !!window.ModAPI; // modded build present: the game's own Mods buttons exist
  }
  function render() {
    launch.textContent = "⚒ Mods";
    if (queue.length) launch.appendChild(h("span", "n", String(queue.length)));
    launch.hidden = open || !inGameMenu() || nativeBridge();
    screen.hidden = !open;
    if (!open) return;
    var old = screen.querySelector(".list"), sc = old ? old.scrollTop : 0;
    screen.textContent = "";
    if (requiredView) { viewRequired(screen); return; }
    var sub = ctx && ctx.screen === "create" ? "New world" : (ctx && ctx.folder && ctx.screen !== "main" ? (ctx.display || ctx.folder) : "Minecraft " + VER);
    screen.appendChild(h("div", "title", "Mods  ·  " + sub));
    var tabs = h("div", "tabs"), defs = [];
    if (ctx && (ctx.screen === "create")) defs.push(["world", "New world"]); else if (ctx && ctx.screen !== "main" && ctx.folder) defs.push(["world", "This world"]);
    /* Gameplay mods (blocks, items, commands, rules) only exist for the modded 1.8.8 client. */
    if (VER === "1.8.8") defs.push(["catalog", "Catalog"]);
    defs.push(["client", "Client"], ["packs", "Resource Packs"], ["share", "Share"]);
    if (!defs.some(function (d) { return d[0] === tab; })) tab = defs[0][0];
    defs.forEach(function (t) {
      var b = btn(t[1], "", function () { tab = t[0]; confirmRm = null; render(); }); b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(tab === t[0]));
      if (tab === t[0]) b.classList.add("sel"); tabs.appendChild(b);
    });
    screen.appendChild(tabs);
    var barHost = h("div"), list = h("div", "list");
    screen.appendChild(barHost);
    if (tab === "world") viewWorld(list); else if (tab === "catalog") viewCatalog(list, barHost); else if (tab === "client") viewMods(list); else if (tab === "packs") viewPacks(list, barHost); else viewShare(list);
    screen.appendChild(list);
    var foot = h("div", "foot"); foot.appendChild(btn("Done", "", closeMenu)); screen.appendChild(foot);
    list.scrollTop = sc;
  }
  document.addEventListener("keydown", function (e) { if (open && e.key === "Escape") { e.stopPropagation(); closeMenu(); } }, true);

  /* ------------------------------------------------------------------ entry points */
  function enter(screenName, folder, display) {
    try {
      var s = /^(main|worlds|create|pause)$/.test(screenName) ? screenName : "main";
      ctx = { screen: s, folder: folder == null ? null : String(folder), display: display == null ? (folder == null ? null : String(folder)) : String(display) };
      if (s === "create" && !getDraft()) ssSet(SS_DRAFT, resolveIds(state.defaults));
      scope = s === "main" ? "defaults" : "world";
      tab = VER !== "1.8.8" ? "client" : (s === "main" ? "catalog" : (s === "create" || folder != null ? "world" : "catalog"));
      filt = { q: "", kind: "" }; confirmRm = null;
      openMenu();
    } catch (e) { console.warn("[mods]", e); }
  }
  window.__achsMods = enter;

  /* ------------------------------------------------------------------ boot */
  function mount() {
    if (!document.body) return setTimeout(mount, 50);
    document.body.appendChild(host);
    CLIENT_MODS.forEach(function (m) { if (store.on[m.id]) { try { cleanups[m.id] = m.start() || null; } catch (e) {} } });
    applyFx(); render();
    catalog().then(function () {
      var code = new URLSearchParams(location.search).get("mods");
      if (code) {
        var set = parseCode(code);
        if (set && anyMissing(missing(set))) { ctx = { screen: "main", folder: null, display: null }; openRequired(set, "This invite", false); }
      }
      render();
    });
  }
  mount();
  document.addEventListener("pointerlockchange", function () { applyFx(); render(); });
  setInterval(function () {
    if (document.body && (!host.isConnected || (document.body.lastElementChild !== host && document.body.lastElementChild !== hud))) document.body.appendChild(host);
    if (hud && !hud.isConnected && document.body) document.body.appendChild(hud);
    var hid = open || !inGameMenu() || nativeBridge(); if (launch.hidden !== hid) launch.hidden = hid;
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
    set: setMod, code: makeCode, link: inviteLink, parseCode: parseCode, openRequired: openRequired
  };
})();
