/* Arcade Campus Hub: client-mods.js  -- this file is the source now (the old stage3/src copy was never committed).
 * window.achClient: client mods (HUD widgets, visual mods, controls) for the Eaglercraft pages.
 *   - ModAPI path:  used when window.ModAPI exists (modded 1.8.8 / future moddable 1.12.2)
 *   - page path:    WebGL hooks from client-mods-boot.js (lightmap + projection) + CSS/DOM overlays (stock 1.12.2)
 * Contract: see TRACK-CM.md.  Rendering is textContent-only; input listeners are passive capture listeners
 * (the only exception: the wheel listener while the zoom key is HELD, to scroll the zoom level instead of the hotbar). */
(function () {
  "use strict";
  if (window.achClient && window.achClient.__v) return;

  var LS = "achClient.v1", LS_RESTORE = "achClient.restore";
  var NOW = function () { return (window.performance && performance.now) ? performance.now() : Date.now(); };
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function num(v, d) { v = +v; return isFinite(v) ? v : d; }
  function isObj(o) { return o && typeof o === "object" && !Array.isArray(o); }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  function h(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function safe(fn, d) { try { var r = fn(); return r === undefined ? d : r; } catch (e) { return d; } }
  function log() { try { console.log.apply(console, ["[achClient]"].concat([].slice.call(arguments))); } catch (e) {} }
  var GL = window.__achGL || null;      // set by client-mods-boot.js when it ran before the game

  /* ---------------------------------------------------------------- store */
  var st = (function () {
    var d = null;
    try { d = JSON.parse(localStorage.getItem(LS) || "null"); } catch (e) {}
    var fresh = !isObj(d);
    if (fresh) d = { v: 1, mods: {}, hud: {}, editor: {} };
    if (!isObj(d.mods)) d.mods = {};
    if (!isObj(d.hud)) d.hud = {};
    if (!isObj(d.editor)) d.editor = {};
    d.v = 1;
    d.__fresh = fresh;
    return d;
  })();
  var saveT = 0;
  function save() {
    clearTimeout(saveT);
    saveT = setTimeout(function () {
      try { var c = {}; for (var k in st) if (k.indexOf("__") !== 0) c[k] = st[k]; localStorage.setItem(LS, JSON.stringify(c)); } catch (e) {}
    }, 120);
  }
  function saveNow() { clearTimeout(saveT); try { var c = {}; for (var k in st) if (k.indexOf("__") !== 0) c[k] = st[k]; localStorage.setItem(LS, JSON.stringify(c)); } catch (e) {} }
  var listeners = [];
  function emit(id, key, val) { listeners.slice().forEach(function (cb) { try { cb(id, key, val); } catch (e) {} }); }

  /* ---------------------------------------------------------------- registry */
  var MODS = [], BY = {};
  function O(key, label, type, def, extra) { var o = { key: key, label: label, type: type, def: def }; if (extra) for (var k in extra) o[k] = extra[k]; return o; }
  function KEYOPT(key, label, def) { return O(key, label, "text", def, { hint: "key" }); }
  function def(m) { m.options = m.options || []; m.needs = m.needs || "any"; m.group = m.group || "utility"; MODS.push(m); BY[m.id] = m; return m; }
  function modOpts(id) { var s = st.mods[id]; if (!s) s = st.mods[id] = { on: id === "fpsboost", opt: {} }; if (!isObj(s.opt)) s.opt = {}; return s; }
  function getOpt(id, key) {
    var m = BY[id]; if (!m) return undefined;
    var s = st.mods[id], v = s && s.opt ? s.opt[key] : undefined;
    if (v !== undefined) return v;
    for (var i = 0; i < m.options.length; i++) if (m.options[i].key === key) return m.options[i].def;
    return undefined;
  }
  function coerce(o, v) {
    if (o.type === "bool") return !!v;
    if (o.type === "number") { v = num(v, o.def); if (o.min != null) v = Math.max(o.min, v); if (o.max != null) v = Math.min(o.max, v); return v; }
    if (o.type === "choice") { var ok = (o.choices || []).some(function (c) { return (isObj(c) ? c.value : c) === v; }); return ok ? v : o.def; }
    if (o.type === "color") return /^#[0-9a-fA-F]{6}$/.test(v) ? String(v).toLowerCase() : o.def;
    return v == null ? "" : String(v).slice(0, 200);
  }
  function Num(id, key) { return num(getOpt(id, key), 0); }

  /* ---------------------------------------------------------------- game adapter (ModAPI) */
  var GA = {
    api: function () { try { return (window.ModAPI && ModAPI.settings && ModAPI.mc) ? window.ModAPI : null; } catch (e) { return null; } },
    reqDone: false,
    ready: function () {
      var A = GA.api(); if (!A) return false;
      if (!GA.reqDone) { try { A.require("player"); A.require("world"); A.require("network"); GA.reqDone = true; } catch (e) {} }
      return true;
    },
    player: function () { try { var p = ModAPI.player; return (p && p.getHealth && ModAPI.mc.theWorld) ? p : null; } catch (e) { return null; } },
    world: function () { try { var w = ModAPI.world; return w || null; } catch (e) { return null; } },
    prop: function (obj, name) {
      try { if (obj[name] !== undefined) return name; var k = ModAPI.util.getNearestProperty(obj, name); return k || null; } catch (e) { return null; }
    },
    str: function (jstr) { try { if (jstr == null) return ""; return ModAPI.util.ustr(jstr.getRef ? jstr.getRef() : jstr); } catch (e) { return ""; } },
    settings: function () { try { return ModAPI.settings; } catch (e) { return null; } },
    /* in-game = no GUI screen open. Without ModAPI use pointer lock (or the test override). */
    inGame: function () {
      if (window.achClient && window.achClient.editorOpen) return false;
      if (window.__achForceGame) return true;
      try { if (GA.api() && GA.player()) { var cs = ModAPI.mc.currentScreen; return !cs; } } catch (e) {}
      return !!document.pointerLockElement;
    },
    bp: null,
    blockPos: function (x, y, z) {
      try {
        if (!GA.bp) GA.bp = ModAPI.reflect.getClassById("net.minecraft.util.BlockPos").constructors.find(function (c) { return c.length === 3; });
        return GA.bp(Math.floor(x), Math.floor(y), Math.floor(z));
      } catch (e) { return null; }
    },
    stackInfo: function (s) {
      if (!s) return null;
      try {
        var name = GA.str(s.getDisplayName());
        var max = s.getMaxDamage(), dmg = s.getItemDamage();
        return { name: name, max: max, left: max - dmg, n: s.stackSize };
      } catch (e) { return null; }
    }
  };
  /* LWJGL key codes (what the game's key bindings store) -> KeyboardEvent.code */
  var LWJGL = { 1: "Escape", 15: "Tab", 28: "Enter", 29: "ControlLeft", 42: "ShiftLeft", 54: "ShiftRight", 56: "AltLeft", 57: "Space", 157: "ControlRight", 184: "AltRight",
    16: "KeyQ", 17: "KeyW", 18: "KeyE", 19: "KeyR", 20: "KeyT", 21: "KeyY", 22: "KeyU", 23: "KeyI", 24: "KeyO", 25: "KeyP", 30: "KeyA", 31: "KeyS", 32: "KeyD", 33: "KeyF", 34: "KeyG", 35: "KeyH", 36: "KeyJ", 37: "KeyK", 38: "KeyL",
    44: "KeyZ", 45: "KeyX", 46: "KeyC", 47: "KeyV", 48: "KeyB", 49: "KeyN", 50: "KeyM", 2: "Digit1", 3: "Digit2", 4: "Digit3", 5: "Digit4", 6: "Digit5", 7: "Digit6", 8: "Digit7", 9: "Digit8", 10: "Digit9", 11: "Digit0" };
  function gameKeyCode(bind, fallback) {
    try { var s = ModAPI.settings, k = GA.prop(s, bind), kb = k && s[k]; var n = kb && num(kb.keyCode, -1); if (LWJGL[n]) return LWJGL[n]; } catch (e) {}
    return fallback;
  }
  var POTIONS = { 1: "Speed", 2: "Slowness", 3: "Haste", 4: "Mining Fatigue", 5: "Strength", 6: "Instant Health", 7: "Instant Damage", 8: "Jump Boost", 9: "Nausea", 10: "Regeneration", 11: "Resistance", 12: "Fire Resistance", 13: "Water Breathing", 14: "Invisibility", 15: "Blindness", 16: "Night Vision", 17: "Hunger", 18: "Weakness", 19: "Poison", 20: "Wither", 21: "Health Boost", 22: "Absorption", 23: "Saturation" };
  var ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

  /* settings override with crash-safe restore */
  var OVR = {
    saved: {},     // field -> {orig, owner, val}
    load: function () { try { return JSON.parse(localStorage.getItem(LS_RESTORE) || "{}") || {}; } catch (e) { return {}; } },
    persist: function () {
      var o = {}; for (var f in OVR.saved) o[f] = OVR.saved[f].orig;
      try { if (Object.keys(o).length) localStorage.setItem(LS_RESTORE, JSON.stringify(o)); else localStorage.removeItem(LS_RESTORE); } catch (e) {}
    },
    set: function (owner, field, val) {
      var s = GA.settings(); if (!s) return false;
      var k = GA.prop(s, field); if (!k) return false;
      var e = OVR.saved[field];
      if (!e) { e = OVR.saved[field] = { orig: s[k], owner: owner, key: k }; OVR.persist(); }
      e.owner = owner; e.val = val;
      if (s[k] !== val) s[k] = val;
      return true;
    },
    release: function (owner, field) {
      var e = OVR.saved[field]; if (!e || e.owner !== owner) return;
      var s = GA.settings(); if (s) { try { s[e.key] = e.orig; } catch (x) {} }
      delete OVR.saved[field]; OVR.persist();
    },
    /* start-up: a previous page died while a setting was overridden: put it back */
    recover: function () {
      var o = OVR.load(), s = GA.settings(); if (!s) return;
      for (var f in o) { if (OVR.saved[f]) continue; var k = GA.prop(s, f); if (k) { try { s[k] = o[f]; } catch (e) {} } }
      try { localStorage.removeItem(LS_RESTORE); } catch (e) {}
    },
    releaseAll: function () { for (var f in OVR.saved) { var e = OVR.saved[f]; OVR.release(e.owner, f); } }
  };

  /* ---------------------------------------------------------------- canvas + visual compositor */
  var gc = null;
  function gameCanvas() {
    if (gc && gc.isConnected) return gc;
    var best = null, ba = 0, cs = document.querySelectorAll("canvas");
    for (var i = 0; i < cs.length; i++) { var a = cs[i].width * cs[i].height; if (a > ba) { ba = a; best = cs[i]; } }
    gc = best; return gc;
  }
  var FX = {
    f: {}, order: ["colorblind", "vibrance", "contrast", "brightness"], t: {},
    set: function (k, v) { if (v) FX.f[k] = v; else delete FX.f[k]; FX.apply(); },
    setT: function (k, v) { if (v) FX.t[k] = v; else delete FX.t[k]; FX.apply(); },
    apply: function () {
      var c = gameCanvas(); if (!c) return;
      var f = FX.order.map(function (k) { return FX.f[k]; }).filter(Boolean).join(" ");
      var t = Object.keys(FX.t).map(function (k) { return FX.t[k]; }).join(" ");
      if (c.__achF !== f) { c.style.filter = f || ""; c.__achF = f; }
      if (c.__achT !== t) { c.style.transform = t || ""; c.style.transformOrigin = t ? "50% 50%" : ""; c.__achT = t; }
    }
  };

  /* ---------------------------------------------------------------- runtime: tickers, frame loop, hotkeys */
  var frames = 0, TICKS = [], RAFS = [];
  var IV = null;
  /* (FX) the 20 Hz ticker and the frame loop only run while some mod uses them (they used to wake the page 80+ times a
     second forever, even with every client mod off) */
  function ticker(fn, hz) { var t = { fn: fn, per: 1000 / hz, last: 0 }; TICKS.push(t); if (!IV && booted) IV = setInterval(runTicks, 50); return function () { var i = TICKS.indexOf(t); if (i >= 0) TICKS.splice(i, 1); }; }
  function rafFn(fn) { RAFS.push(fn); if (!rafOn && booted) { rafOn = true; rawRaf(frameLoop); } return function () { var i = RAFS.indexOf(fn); if (i >= 0) RAFS.splice(i, 1); }; }
  var rafOn = false, booted = false;
  function runTicks() {
    if (!TICKS.length) { clearInterval(IV); IV = null; return; }
    var n = NOW();
    for (var i = 0; i < TICKS.length; i++) {
      var t = TICKS[i];
      if (n - t.last >= t.per - 2) { t.last = n; try { t.fn(n); } catch (e) { if (!t.err) { t.err = 1; log("ticker error", e); } } }
    }
  }
  var rawRaf = window.requestAnimationFrame ? window.requestAnimationFrame.bind(window) : function (f) { return setTimeout(function () { f(NOW()); }, 16); };
  function frameLoop(t) {
    frames++;
    if (!RAFS.length) { rafOn = false; return; }
    for (var i = 0; i < RAFS.length; i++) { try { RAFS[i](t); } catch (e) {} }
    rawRaf(frameLoop);
  }
  function own(m, fn) { m._disp.push(fn); }
  function L(m, target, type, fn, opts) {
    var o = opts || { capture: true, passive: true };
    target.addEventListener(type, fn, o);
    own(m, function () { target.removeEventListener(type, fn, o); });
  }
  function T(m, fn, hz) { own(m, ticker(fn, hz)); }
  function R(m, fn) { own(m, rafFn(fn)); }
  function status(m, state, msg) { m._st = { state: state, msg: msg || "" }; }

  function isOn(id) { var m = BY[id]; if (!m) return false; if (m.core) return true; var s = st.mods[id]; return s ? !!s.on : id === "fpsboost"; }
  function startMod(m) {
    if (m._run) return;
    if (m.needs === "modapi" && !GA.ready()) { status(m, "waiting", "needs the ModAPI client"); return; }
    m._run = true; m._disp = []; status(m, "ok", "");
    try { if (m.start) m.start(m); } catch (e) { log("start failed", m.id, e); status(m, "error", String(e && e.message || e)); }
  }
  function stopMod(m) {
    if (!m._run) return;
    m._run = false;
    (m._disp || []).splice(0).forEach(function (fn) { try { fn(); } catch (e) {} });
    try { if (m.stop) m.stop(m); } catch (e) {}
    status(m, "off", "");
  }
  function supervise() {
    var A = GA.ready();
    if (A && !GA.recovered) { GA.recovered = true; OVR.recover(); emit("*", "modapi", true); }
    MODS.forEach(function (m) {
      var on = isOn(m.id);
      if (on && !m._run) startMod(m);
      else if (!on && m._run) stopMod(m);
    });
  }

  /* hotkeys: passive capture listeners; they never stop game input */
  var tapState = { code: null, cancel: false };
  function keyEvt(e, down) {
    var code = e.code; if (!code) return;
    if (down && tapState.code && code !== tapState.code) tapState.cancel = true;
    var p = e.composedPath ? e.composedPath()[0] : e.target;
    if (p && p.tagName && /^(INPUT|TEXTAREA|SELECT)$/.test(p.tagName)) return;
    if (down && (e.altKey || e.metaKey || (e.ctrlKey && code.indexOf("Control") !== 0))) return;
    for (var i = 0; i < MODS.length; i++) {
      var m = MODS[i]; if (!m._run || !m.keys) continue;
      for (var j = 0; j < m.keys.length; j++) {
        var k = m.keys[j], c = String((k.code ? k.code(m) : getOpt(m.id, k.opt)) || "");
        if (!c || c !== code) continue;
        try {
          if (k.tap) {
            if (down) { if (!e.repeat) tapState = { code: code, cancel: false }; }
            else { var ok = tapState.code === code && !tapState.cancel; tapState.code = null; if (ok && k.down) k.down(e, m); }
            continue;
          }
          if (down) { if (e.repeat && !k.repeat) continue; if (k.gate && !GA.inGame()) continue; if (k.down) k.down(e, m); }
          else if (k.up) k.up(e, m);
        } catch (x) { log("key handler", m.id, x); }
      }
    }
  }
  var keysOn = false;
  function installKeys() {
    if (keysOn) return; keysOn = true;
    var o = { capture: true, passive: true };
    window.addEventListener("keydown", function (e) { keyEvt(e, true); }, o);
    window.addEventListener("keyup", function (e) { keyEvt(e, false); }, o);
  }

  /* pressed-state tracker shared by keystrokes / cps / toggle mods */
  var DOWN = {}, MB = { 0: false, 2: false }, CLICKS = { l: [], r: [] };
  var trackersOn = false;
  function installTrackers() {
    if (trackersOn) return; trackersOn = true;
    var o = { capture: true, passive: true };
    window.addEventListener("keydown", function (e) { DOWN[e.code] = true; }, o);
    window.addEventListener("keyup", function (e) { DOWN[e.code] = false; }, o);
    window.addEventListener("blur", function () { DOWN = {}; MB[0] = MB[2] = false; }, o);
    window.addEventListener("mousedown", function (e) {
      MB[e.button] = true;
      if (!GA.inGame()) return;
      var n = NOW(); if (e.button === 0) CLICKS.l.push(n); else if (e.button === 2) CLICKS.r.push(n);
      for (var i = 0; i < MOUSEDOWN.length; i++) { try { MOUSEDOWN[i](e); } catch (x) {} }
    }, o);
    window.addEventListener("mouseup", function (e) { MB[e.button] = false; }, o);
  }
  var MOUSEDOWN = [];
  function cps(arr) { var n = NOW(), c = 0; while (arr.length && n - arr[0] > 1000) arr.shift(); return arr.length; }

  /* tiny message at the bottom centre */
  var toastT = 0;
  function toast(text) { try { HUD.toast(text); } catch (e) {} }

  /* ================================================================= VISUAL MODS */
  var HK = {};   // ModAPI method hooks installed once; each consults a flag set by its mod
  var FLAGS = {};
  function hookMethod(cls, name, flag, ret, cond) {
    try {
      var A = ModAPI; var key = A.util.getMethodFromPackage(cls, name);
      var orig = key && A.hooks.methods[key];
      if (!orig) return false;
      if (HK[key]) return true;
      HK[key] = true;
      A.hooks.methods[key] = function () { if (FLAGS[flag] && (!cond || cond())) return ret; return orig.apply(this, arguments); };
      return true;
    } catch (e) { return false; }
  }

  /* ---- FPS Boost ---------------------------------------------------
   * Page level (every client with client-mods-boot.js): render scale = the game draws fewer pixels (devicePixelRatio
   * reported lower, see client-mods-boot.js) and the browser stretches the canvas; auto render scale steps it down
   * while FPS is under the target and back up when it recovers; new WebGL contexts ask for the fast GPU, no MSAA.
   * ModAPI clients: a fast video-settings profile (released again when the mod is turned off). When the FPS Boost
   * world mod (mods/m5-fpsboost.js) is loaded it owns the video settings and this mod only does the page-level part. */
  var FB = { fps: 0, n: 0, t0: 0, low: 0, high: 0, applied: null, profile: null };
  var FB_LOW_END = (function () { try { return /\bCrOS\b/.test(navigator.userAgent) || (navigator.deviceMemory > 0 && navigator.deviceMemory <= 4); } catch (e) { return false; } })();
  var FB_PROFILES = {
    balanced: { rd: 8, set: { fancyGraphics: 0, ambientOcclusion: 0, clouds: 0, fxaa: 2, shaders: 0, enableDynamicLights: 0, particleSetting: 1, entityShadows: 0, field_181151_V: 0, betterGrassOF: 0, connectedTexturesOF: 0, customSkyOF: 0 } },
    max: { rd: 6, set: { fancyGraphics: 0, ambientOcclusion: 0, clouds: 0, fxaa: 2, shaders: 0, enableDynamicLights: 0, particleSetting: 2, entityShadows: 0, field_181151_V: 0, betterGrassOF: 0, connectedTexturesOF: 0, customSkyOF: 0, customItemsOF: 0 } },
    potato: { rd: 4, set: { fancyGraphics: 0, ambientOcclusion: 0, clouds: 0, fxaa: 2, shaders: 0, enableDynamicLights: 0, particleSetting: 2, entityShadows: 0, field_181151_V: 0, betterGrassOF: 0, connectedTexturesOF: 0, customSkyOF: 0, customItemsOF: 0 } }
  };
  function fbWorldMod() { return !!window.__achFpsBoostWorld; }
  function fbScaleNow() {   // the scale in use: the max you picked, or lower while auto scale has stepped down
    var max = clamp(Num("fpsboost", "scale"), 25, 100);
    if (!getOpt("fpsboost", "autoscale")) return max;
    var a = num(modOpts("fpsboost").opt.autoScaleNow, FB_LOW_END ? Math.min(max, 70) : max);   // kept in the store, not a visible option
    return clamp(Math.min(a, max), Math.min(clamp(Num("fpsboost", "minscale"), 25, 100), max), max);
  }
  function fbApplyScale() { if (GL && GL.setRenderScale) { GL.setRenderScale(fbScaleNow() / 100); if (GL.setSharp) GL.setSharp(!!getOpt("fpsboost", "sharp")); } }
  function fbRebuild() {   // chunk renderers rebuild on the game's own next frame (RenderGlobal compares render distances)
    try {
      var rg = ModAPI.mc.renderGlobal, raw = rg && rg.getRef ? rg.getRef() : null;
      var k = raw && Object.keys(raw).filter(function (x) { return /^\$renderDistanceChunks\d*$/.test(x); })[0];
      if (k) raw[k] = -1;
    } catch (e) {}
  }
  function fbSettings(on) {
    var fields = [];
    Object.keys(FB_PROFILES.potato.set).concat(["renderDistanceChunks"]).forEach(function (f) { if (OVR.saved[f] && OVR.saved[f].owner === "fpsboost") fields.push(f); });
    if (!on || fbWorldMod()) { if (fields.length) { fields.forEach(function (f) { OVR.release("fpsboost", f); }); fbRebuild(); } FB.applied = null; return; }
    var name = getOpt("fpsboost", "profile"), p = FB_PROFILES[name] || FB_PROFILES.balanced;
    if (FB.applied === name) return;
    fields.forEach(function (f) { OVR.release("fpsboost", f); });
    var n = 0, s = GA.settings();
    for (var f in p.set) {
      if (f === "particleSetting" && isOn("particles")) continue;   // the Fewer Particles mod owns it
      if (OVR.set("fpsboost", f, p.set[f])) n++;
    }
    var rk = s && GA.prop(s, "renderDistanceChunks");
    if (rk && num(s[rk], 0) > p.rd) OVR.set("fpsboost", "renderDistanceChunks", p.rd);
    if (n) fbRebuild();
    FB.applied = name;
  }
  function fbFps() {   // the game's own counter on ModAPI clients, else frames the page painted last second
    /* Only once the game is fully running: calling a TeaVM static method from page JS before the game has
       initialised runs Minecraft's class initialiser outside the game thread and crashes startup
       ("$this is null" in java.util.Date.setTime, seen in Firefox). */
    try {
      if (window.ModAPI && ModAPI.mcinstance && ModAPI.mc && ModAPI.mc.theWorld !== undefined && GA.inGame && FB.gameUp) {
        var f = ModAPI.hooks && ModAPI.hooks.methods.nmc_Minecraft_getDebugFPS; if (f) { var v = f() | 0; if (v > 0) return v; }
      }
    } catch (e) {}
    return FB.fps;
  }
  def({ id: "fpsboost", name: "FPS Boost", group: "performance", needs: "any",
    desc: "Makes the game run faster. Render scale draws fewer pixels (the biggest win on Chromebooks); auto scale lowers it only while FPS is under the target. On the modded clients it also switches to fast video settings (no smooth lighting, clouds, FXAA, shaders, dynamic lights; fewer particles; render distance capped) and gives them back when turned off. Works with the FPS Boost mod in the Mods list (adaptive render distance, entity culling).",
    options: [O("scale", "Render scale (%)", "number", 100, { min: 25, max: 100, step: 5 }),
      O("autoscale", "Auto render scale", "bool", true),
      O("minscale", "Lowest auto scale (%)", "number", FB_LOW_END ? 35 : 50, { min: 25, max: 100, step: 5 }),
      O("target", "Target FPS", "number", 45, { min: 20, max: 144, step: 5 }),
      O("sharp", "Sharp pixels when scaled", "bool", true),
      O("profile", "Video settings (modded clients)", "choice", FB_LOW_END ? "max" : "balanced", { choices: ["balanced", "max", "potato"] })],
    start: function (m) {
      if (GL && GL.setBoost) GL.setBoost(true);
      FB.t0 = NOW(); FB.n = 0; FB.low = FB.high = 0; FB.applied = null;
      fbApplyScale();
      R(m, function (t) { FB.n++; if (t - FB.t0 >= 1000) { FB.fps = Math.round(FB.n * 1000 / (t - FB.t0)); FB.n = 0; FB.t0 = t; } });
      function tick() {
        var notes = [];
        /* game counts as up after it has had an instance for 3 ticks (so it is past startGame) */
        try { if (window.ModAPI && ModAPI.mcinstance) FB.upTicks = (FB.upTicks || 0) + 1; FB.gameUp = FB.upTicks >= 3; } catch (e) {}
        if (GA.ready()) { fbSettings(true); notes.push(fbWorldMod() ? "video settings: FPS Boost mod" : "video settings: " + getOpt("fpsboost", "profile")); }
        var fps = fbFps(), tg = Num("fpsboost", "target");
        if (getOpt("fpsboost", "autoscale") && GL && GL.canScale && GA.inGame() && !document.hidden && fps > 0) {
          var cur = fbScaleNow(), max = clamp(Num("fpsboost", "scale"), 25, 100), lo = Math.min(clamp(Num("fpsboost", "minscale"), 25, 100), max);
          if (fps < tg) { FB.low++; FB.high = 0; } else if (fps >= Math.min(tg + 15, tg * 1.3)) { FB.high++; FB.low = 0; } else { FB.low = FB.high = 0; }
          var next = cur;
          if (FB.low >= 3 && cur > lo) { next = Math.max(lo, cur - (fps < tg / 2 ? 20 : 10)); FB.low = 0; }
          else if (FB.high >= 10 && cur < max) { next = Math.min(max, cur + 10); FB.high = 0; }
          if (next !== cur) { modOpts("fpsboost").opt.autoScaleNow = next; save(); fbApplyScale(); }
        }
        if (GL && GL.canScale) notes.push("render " + fbScaleNow() + "%" + (getOpt("fpsboost", "autoscale") ? " (auto)" : ""));
        else if (GL) notes.push("render scale not supported on this version");
        notes.push(fps + " FPS");
        status(m, GL || GA.ready() ? "ok" : "degraded", notes.join(", "));
      }
      tick(); T(m, tick, 1);
    },
    stop: function () {
      if (GL && GL.setRenderScale) GL.setRenderScale(1);
      if (GL && GL.setBoost) GL.setBoost(false);
      if (GA.ready()) fbSettings(false);
    } });
  /* option changes apply at once (scale / profile) */
  listeners.push(function (id, key) {
    if (id !== "fpsboost" || !isOn("fpsboost")) return;
    if (key === "scale" || key === "minscale" || key === "autoscale" || key === "sharp") { if (key !== "sharp") { modOpts("fpsboost").opt.autoScaleNow = clamp(Num("fpsboost", "scale"), 25, 100); save(); } fbApplyScale(); }
    if (key === "profile" && GA.ready()) { FB.applied = null; fbSettings(true); }
  });

  /* ---- Fullbright -------------------------------------------------- */
  function fbApply(m) {
    var lvl = clamp(Num("fullbright", "level"), 0, 100) / 100, meth = getOpt("fullbright", "method");
    var useGL = meth !== "modapi" && !!GL && !!(GL.stats && GL.stats.installed);
    var useGamma = meth !== "webgl" && GA.ready();
    var notes = [];
    if (GL) { GL.setFullbright ? GL.setFullbright(useGL ? lvl : 0) : (GL.fullbright = useGL ? lvl : 0); }
    if (useGamma) {
      var g = lvl <= 0 ? null : (lvl >= 0.99 ? 1000 : 1 + lvl * 400);
      if (g == null) OVR.release("fullbright", "gammaSetting"); else OVR.set("fullbright", "gammaSetting", g);
      notes.push("ModAPI gamma");
    } else OVR.release("fullbright", "gammaSetting");
    if (useGL) notes.push("WebGL lightmap" + (GL.stats.lm16 ? " (" + GL.stats.lifted + " uploads lifted)" : " (waiting for lightmap)"));
    if (!useGL && !useGamma) status(m, "unavailable", GL ? "method not available on this client" : "client-mods-boot.js was not loaded before the game, and there is no ModAPI");
    else status(m, "ok", notes.join(" + "));
  }
  def({ id: "fullbright", name: "Fullbright", group: "visual", needs: "any",
    desc: "Removes darkness for real: the 16x16 lightmap is lifted (WebGL hook, every client) and, on the ModAPI client, Gamma is pushed to maximum. Caves and nights are fully visible, not just brighter.",
    options: [O("level", "Minimum light (%)", "number", 100, { min: 0, max: 100, step: 5 }),
      O("method", "Method", "choice", "auto", { choices: ["auto", "webgl", "modapi"] })],
    start: function (m) {
      fbApply(m); T(m, function () { fbApply(m); }, 2);
    },
    stop: function () {
      if (GL) { GL.setFullbright ? GL.setFullbright(0) : (GL.fullbright = 0); }
      OVR.release("fullbright", "gammaSetting");
    } });

  /* ---- Zoom -------------------------------------------------------- */
  var Z = { held: false, cur: 1, target: 1, base: null, baseSens: null, last: 0 };
  function zoomApply(cur, m) {
    var A = GA.ready(), s = A && GA.settings(), fk = s && GA.prop(s, "fovSetting");
    if (A && fk) {
      if (cur > 1.002) {
        if (Z.base == null) Z.base = num(s[fk], 70);
        var fov = 2 * Math.atan(Math.tan(Z.base * Math.PI / 360) / cur) * 180 / Math.PI;
        OVR.set("zoom", "fovSetting", Math.max(1, fov));
        if (getOpt("zoom", "sens") && GA.prop(s, "mouseSensitivity")) {
          if (Z.baseSens == null) Z.baseSens = num(s[GA.prop(s, "mouseSensitivity")], 0.5);
          OVR.set("zoom", "mouseSensitivity", Z.baseSens / Math.pow(cur, 0.85));
        }
        if (getOpt("zoom", "cinematic")) OVR.set("zoom", "smoothCamera", 1);
        if (GL) GL.zoom = 1; FX.setT("zoom", "");
        status(m, "ok", "FOV zoom via ModAPI");
      } else {
        OVR.release("zoom", "fovSetting"); OVR.release("zoom", "mouseSensitivity"); OVR.release("zoom", "smoothCamera");
        Z.base = Z.baseSens = null; if (GL) GL.zoom = 1; FX.setT("zoom", "");
      }
      return;
    }
    if (GL && GL.stats && GL.stats.installed) {      // page-level: scale the perspective projection matrix
      GL.zoom = cur > 1.002 ? cur : 1; FX.setT("zoom", "");
      status(m, "ok", "projection zoom via WebGL hook");
      return;
    }
    FX.setT("zoom", cur > 1.002 ? "scale(" + cur.toFixed(3) + ")" : "");   // last resort
    status(m, "degraded", "CSS scale (no FOV access)");
  }
  function zoomEnd() { Z.held = false; Z.target = 1; }
  def({ id: "zoom", name: "Zoom", group: "visual", needs: "any",
    desc: "OptiFine-style zoom: hold the key to zoom, scroll to change the level. Real FOV change via ModAPI; on other clients the projection matrix is scaled by a WebGL hook (CSS scale only as a last resort).",
    options: [KEYOPT("key", "Zoom key", "KeyC"), O("factor", "Zoom level (x)", "number", 4, { min: 1.2, max: 40, step: 0.1 }),
      O("smooth", "Smooth zoom", "bool", true), O("speed", "Zoom speed", "number", 14, { min: 2, max: 40, step: 1 }),
      O("scroll", "Scroll wheel changes zoom while held", "bool", true), O("sens", "Lower mouse sensitivity while zoomed", "bool", true),
      O("cinematic", "Cinematic camera while zoomed", "bool", false)],
    keys: [{ opt: "key", gate: true, down: function () { Z.held = true; Z.target = Math.max(1.2, Num("zoom", "factor")); }, up: zoomEnd }],
    start: function (m) {
      Z.cur = 1; Z.target = 1; Z.last = NOW();
      R(m, function (t) {
        var dt = Math.min(0.1, (t - Z.last) / 1000); Z.last = t;
        if (Z.held) Z.target = Math.max(1.2, Num("zoom", "factor"));
        if (Math.abs(Z.cur - Z.target) < 0.002) { if (Z.cur !== Z.target) { Z.cur = Z.target; zoomApply(Z.cur, m); } return; }
        Z.cur = getOpt("zoom", "smooth") ? Z.cur + (Z.target - Z.cur) * (1 - Math.exp(-Num("zoom", "speed") * dt)) : Z.target;
        zoomApply(Z.cur, m);
      });
      L(m, window, "wheel", function (e) {
        if (!Z.held || !getOpt("zoom", "scroll")) return;
        e.preventDefault(); e.stopImmediatePropagation();
        var f = clamp(Num("zoom", "factor") * (e.deltaY < 0 ? 1.12 : 1 / 1.12), 1.2, 40);
        modOpts("zoom").opt.factor = Math.round(f * 100) / 100; save(); emit("zoom", "factor", f);
        toast("Zoom " + f.toFixed(1) + "x");
      }, { capture: true, passive: false });
      L(m, window, "blur", zoomEnd);
      function msg() { status(m, "ok", GA.ready() && GA.prop(GA.settings(), "fovSetting") ? "FOV zoom via ModAPI" : (GL && GL.stats && GL.stats.installed ? "projection zoom via WebGL hook" : "CSS scale (no FOV access)")); }
      msg(); T(m, msg, 1);
    },
    stop: function (m) { zoomEnd(); Z.cur = 1; zoomApply(1, m); } });

  /* ---- No fog / weather / water / fire / particles / bobbing / hud --- */
  function settingMod(id, name, desc, field, onVal, extra) {
    var o = { id: id, name: name, group: "visual", needs: "modapi", desc: desc, options: (extra && extra.options) || [],
      start: function (m) {
        function ap() {
          var v = typeof onVal === "function" ? onVal() : onVal;
          if (!OVR.set(id, field, v)) status(m, "unavailable", "setting '" + field + "' not found on this client"); else status(m, "ok", "");
        }
        ap(); T(m, ap, 2);
      },
      stop: function () { OVR.release(id, field); } };
    return def(o);
  }
  settingMod("nofog", "No Fog", "Turns the distance fog off.", "fog", 0);
  settingMod("nobob", "No View Bobbing", "Disables the walking camera bob.", "viewBobbing", 0);
  settingMod("hidehud", "Hide Vanilla HUD", "Hides the game's own HUD (hotbar, hearts, crosshair) like F1.", "hideGUI", 1);
  settingMod("particles", "Fewer Particles", "Cuts particles down (more FPS).", "particleSetting", function () { return { decreased: 1, minimal: 2 }[getOpt("particles", "level")] || 1; },
    { options: [O("level", "Level", "choice", "minimal", { choices: ["decreased", "minimal"] })] });
  def({ id: "noweather", name: "No Rain", group: "visual", needs: "modapi", desc: "Removes rain and thunder rendering (client side).",
    start: function (m) {
      var keys = null;
      R(m, function () {
        var w = GA.world(); if (!w) return;
        if (!keys) keys = ["rainingStrength", "prevRainingStrength", "thunderingStrength", "prevThunderingStrength"].map(function (n) { return GA.prop(w, n); });
        for (var i = 0; i < keys.length; i++) if (keys[i]) try { w[keys[i]] = 0; } catch (e) {}
      });
    } });
  function hookMod(id, name, desc, cls, method, flag, ret, cond) {
    def({ id: id, name: name, group: "visual", needs: "modapi", desc: desc,
      start: function (m) {
        FLAGS[flag] = true;
        function ap() { if (hookMethod(cls, method, flag, ret, cond)) status(m, "ok", ""); else status(m, "unavailable", cls.split(".").pop() + "." + method + " is not hookable on this build"); }
        ap(); T(m, ap, 1);
      },
      stop: function () { FLAGS[flag] = false; } });
  }
  hookMod("lowfire", "Low Fire", "Hides the fire overlay when you burn.", "net.minecraft.client.renderer.ItemRenderer", "renderFireInFirstPerson", "fire");
  hookMod("clearwater", "Clear Water", "Hides the blue underwater overlay (skips the first-person overlay pass while your head is in water).", "net.minecraft.client.renderer.ItemRenderer", "renderOverlays", "water", undefined,
    function () { return safe(function () { return !!ModAPI.player.isInsideOfMaterial(ModAPI.materials.water.getRef()); }, false); });

  /* ---- Colour filters ---------------------------------------------- */
  def({ id: "vibrance", name: "Vibrance & Contrast", group: "visual", needs: "any", desc: "Richer colours and contrast (CSS filter on the game canvas).",
    options: [O("sat", "Saturation (%)", "number", 140, { min: 0, max: 300, step: 5 }), O("contrast", "Contrast (%)", "number", 100, { min: 50, max: 200, step: 5 }),
      O("bright", "Brightness (%)", "number", 100, { min: 50, max: 200, step: 5 })],
    start: function (m) {
      function ap() { FX.set("vibrance", "saturate(" + (Num("vibrance", "sat") / 100) + ")"); FX.set("contrast", Num("vibrance", "contrast") === 100 ? "" : "contrast(" + (Num("vibrance", "contrast") / 100) + ")");
        FX.set("brightness", Num("vibrance", "bright") === 100 ? "" : "brightness(" + (Num("vibrance", "bright") / 100) + ")"); }
      ap(); T(m, ap, 2);
    },
    stop: function () { FX.set("vibrance", ""); FX.set("contrast", ""); FX.set("brightness", ""); } });

  var CB = {
    protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
    deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
    tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]]
  };
  var svgEl = null, svgMat = null;
  function cbMatrix(kind, mode, k) {
    var S = CB[kind], I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], M = I;
    var Sk = S.map(function (r, i) { return r.map(function (v, j) { return I[i][j] * (1 - k) + v * k; }); });   // severity blend
    if (mode === "simulate") M = Sk;
    else {   // daltonize: c + E * (c - sim(c))
      var E = kind === "tritan" ? [[1, 0, 0.7], [0, 1, 0.7], [0, 0, 0]] : [[0, 0, 0], [0.7, 1, 0], [0.7, 0, 1]];
      var D = I.map(function (r, i) { return r.map(function (v, j) { return v - Sk[i][j]; }); });
      M = I.map(function (r, i) { return r.map(function (v, j) { var a = 0; for (var q = 0; q < 3; q++) a += E[i][q] * D[q][j]; return v + a; }); });
    }
    return M[0].concat([0, 0], M[1], [0, 0], M[2], [0, 0], [0, 0, 0, 1, 0]).map(function (v) { return (+v).toFixed(5); }).join(" ");
  }
  function ensureSvg() {
    if (svgEl && svgEl.isConnected) return;
    var NS = "http://www.w3.org/2000/svg";
    svgEl = document.createElementNS(NS, "svg"); svgEl.setAttribute("width", "0"); svgEl.setAttribute("height", "0");
    svgEl.setAttribute("style", "position:fixed;left:0;top:0;width:0;height:0;pointer-events:none");
    var f = document.createElementNS(NS, "filter"); f.setAttribute("id", "ach-cb"); f.setAttribute("color-interpolation-filters", "sRGB");
    svgMat = document.createElementNS(NS, "feColorMatrix"); svgMat.setAttribute("type", "matrix");
    f.appendChild(svgMat); svgEl.appendChild(f); (document.body || document.documentElement).appendChild(svgEl);
  }
  def({ id: "colorblind", name: "Colour-blind Filter", group: "visual", needs: "any",
    desc: "Simulates protanopia / deuteranopia / tritanopia, or shifts colours to make them easier to tell apart (assist). SVG colour matrix on the game canvas.",
    options: [O("kind", "Type", "choice", "deutan", { choices: ["protan", "deutan", "tritan"] }), O("mode", "Mode", "choice", "assist", { choices: ["assist", "simulate"] }),
      O("strength", "Strength (%)", "number", 100, { min: 10, max: 100, step: 5 })],
    start: function (m) {
      function ap() { ensureSvg(); svgMat.setAttribute("values", cbMatrix(getOpt("colorblind", "kind"), getOpt("colorblind", "mode"), Num("colorblind", "strength") / 100)); FX.set("colorblind", "url(#ach-cb)"); }
      ap(); T(m, ap, 2);
    },
    stop: function () { FX.set("colorblind", ""); } });

  /* ---- Crosshair + cinematic bars (drawn by the HUD layer) --------- */
  def({ id: "crosshair", name: "Custom Crosshair", group: "visual", needs: "any",
    desc: "An extra crosshair drawn at the centre of the game: colour, size, gap, thickness, dot, shape. Optionally hides the vanilla one (ModAPI).",
    options: [O("shape", "Shape", "choice", "cross", { choices: ["cross", "dot", "circle", "square", "x"] }), O("color", "Colour", "color", "#00ff66"),
      O("size", "Size (px)", "number", 8, { min: 1, max: 40, step: 1 }), O("thick", "Thickness (px)", "number", 2, { min: 1, max: 8, step: 1 }),
      O("gap", "Gap (px)", "number", 3, { min: 0, max: 20, step: 1 }), O("dot", "Centre dot", "bool", true), O("outline", "Black outline", "bool", true),
      O("opacity", "Opacity (%)", "number", 100, { min: 10, max: 100, step: 5 }), O("hideVanilla", "Hide vanilla crosshair (ModAPI)", "bool", false)],
    start: function (m) { HUD.cross(true); T(m, function () { HUD.cross(true); if (getOpt("crosshair", "hideVanilla") && GA.ready()) { FLAGS.cross = true; hookMethod("net.minecraft.client.gui.GuiIngame", "renderGameOverlayCrosshairs", "cross", undefined) || status(m, "degraded", "vanilla crosshair not hookable"); } else FLAGS.cross = false; }, 1); },
    stop: function () { FLAGS.cross = false; HUD.cross(false); } });
  def({ id: "cinema", name: "Cinematic Bars", group: "visual", needs: "any", desc: "Black bars top and bottom for screenshots and clips.",
    options: [O("size", "Bar height (%)", "number", 12, { min: 2, max: 30, step: 1 }), O("color", "Colour", "color", "#000000"), O("opacity", "Opacity (%)", "number", 100, { min: 10, max: 100, step: 5 })],
    start: function (m) { HUD.bars(true); T(m, function () { HUD.bars(true); }, 2); },
    stop: function () { HUD.bars(false); } });

  /* ================================================================= HUD WIDGET MODS */
  var HUDLAY = { vis: true, anchor: "tl", x: 1, y: 1, scale: 1, color: "#ffffff", bg: "#000000", bgA: 0.35, border: false, bw: 1, bc: "#ffffff", shadow: true, font: "mc", radius: 0, align: "left", pad: 4 };
  function widget(id, name, desc, needs, lay, hz, text, sample, options, extra) {
    var m = { id: id, name: name, desc: desc, group: "hud", needs: needs, options: options || [],
      hud: { lay: lay, hz: hz, text: text, sample: sample },
      start: function (mm) { HUD.attach(mm); }, stop: function (mm) { HUD.detach(mm); } };
    if (extra) for (var k in extra) m.hud[k] = extra[k];
    return def(m);
  }
  function fx(n, d) { return isFinite(n) ? n.toFixed(d) : "-"; }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function ticksClock(t, h24) {
    var d = ((t % 24000) + 24000) % 24000, hr = (Math.floor(d / 1000) + 6) % 24, mn = Math.floor((d % 1000) * 0.06);
    if (h24) return pad2(hr) + ":" + pad2(mn);
    return ((hr + 11) % 12 + 1) + ":" + pad2(mn) + (hr < 12 ? " AM" : " PM");
  }

  /* FPS */
  var FP = { f: 0, t: 0, v: 0 };
  widget("fps", "FPS Counter", "Frames per second.", "any", { anchor: "tl", x: 1, y: 1 }, 4, function () {
    var n = NOW(); if (!FP.t) { FP.t = n; FP.f = frames; }
    if (n - FP.t >= 450) { FP.v = Math.round((frames - FP.f) * 1000 / (n - FP.t)); FP.t = n; FP.f = frames; }
    return getOpt("fps", "prefix") + FP.v;
  }, "FPS: 60", [O("prefix", "Label", "text", "FPS: ")]);
  /* the FPS counter counts frames of the shared frame loop, which only runs while someone needs it (FX) */
  (function () { var m = BY.fps, s0 = m.start; m.start = function (mm) { R(mm, function () {}); return s0(mm); }; })();

  /* CPS */
  widget("cps", "CPS Counter", "Clicks per second (left | right).", "any", { anchor: "tl", x: 1, y: 5 }, 8, function () {
    var l = cps(CLICKS.l), r = cps(CLICKS.r), md = getOpt("cps", "mode");
    return md === "left" ? "CPS: " + l : md === "total" ? "CPS: " + (l + r) : "CPS: " + l + " | " + r;
  }, "CPS: 7 | 3", [O("mode", "Show", "choice", "both", { choices: ["both", "left", "total"] })]);

  /* Keystrokes */
  var KS_ROWS = {
    wasd: [[null, "KeyW", null], ["KeyA", "KeyS", "KeyD"]],
    "wasd+mouse": [[null, "KeyW", null], ["KeyA", "KeyS", "KeyD"], ["LMB", null, "RMB"]],
    full: [[null, "KeyW", null], ["KeyA", "KeyS", "KeyD"], ["LMB", null, "RMB"], ["Sneak", "Space", "Sprint"]]
  };
  var KS_LABEL = { KeyW: "W", KeyA: "A", KeyS: "S", KeyD: "D", LMB: "LMB", RMB: "RMB", Space: "\u2014\u2014", Sneak: "Sneak", Sprint: "Sprint" };
  function ksDown(c) {
    if (c === "LMB") return MB[0]; if (c === "RMB") return MB[2];
    if (c === "Sneak") return !!DOWN[gameKeyCode("keyBindSneak", "ShiftLeft")]; if (c === "Sprint") return !!DOWN[gameKeyCode("keyBindSprint", "ControlLeft")];
    return !!DOWN[c];
  }
  widget("keystrokes", "Keystrokes", "Shows WASD, mouse buttons, space, sneak and sprint as you press them.", "any",
    { anchor: "bl", x: 1, y: -2, bgA: 0.35, pad: 0, align: "center" }, 30, function () { return ""; }, "",
    [O("layout", "Layout", "choice", "wasd+mouse", { choices: ["wasd", "wasd+mouse", "full"] }), O("cell", "Key size (px)", "number", 30, { min: 16, max: 60, step: 2 }),
      O("gap", "Key gap (px)", "number", 3, { min: 0, max: 10, step: 1 }), O("pressColor", "Pressed colour", "color", "#ffffff"), O("pressText", "Pressed text colour", "color", "#000000"),
      O("cpsInKeys", "Show CPS inside mouse keys", "bool", true)],
    { cells: true, build: function (box) {
      var cur = "", grid = null, cells = {};
      function mk() {
        var lay = getOpt("keystrokes", "layout"), cs = Num("keystrokes", "cell"), gp = Num("keystrokes", "gap");
        cur = lay + "|" + cs + "|" + gp;
        while (box.firstChild) box.removeChild(box.firstChild);
        grid = h("div", "ks"); grid.style.gridTemplateColumns = "repeat(3," + cs + "px)"; grid.style.gridAutoRows = cs + "px"; grid.style.gap = gp + "px";
        cells = {};
        (KS_ROWS[lay] || KS_ROWS["wasd+mouse"]).forEach(function (row) {
          row.forEach(function (c) { var e = h("div", "kc", c ? KS_LABEL[c] : ""); if (!c) e.style.visibility = "hidden"; else cells[c] = e; grid.appendChild(e); });
        });
        box.appendChild(grid);
      }
      var last = {};
      return function (edit) {
        var sig = getOpt("keystrokes", "layout") + "|" + Num("keystrokes", "cell") + "|" + Num("keystrokes", "gap");
        if (sig !== cur) { mk(); last = {}; }
        var pc = getOpt("keystrokes", "pressColor"), pt = getOpt("keystrokes", "pressText");
        for (var c in cells) {
          var d = !edit && ksDown(c), key = d + pc + pt;
          if (last[c] !== key) { last[c] = key; cells[c].style.background = d ? pc : ""; cells[c].style.color = d ? pt : ""; }
          if ((c === "LMB" || c === "RMB") && getOpt("keystrokes", "cpsInKeys")) {
            var t = c + "\n" + (edit ? 0 : cps(c === "LMB" ? CLICKS.l : CLICKS.r)); if (cells[c].textContent !== t) cells[c].textContent = t;
          }
        }
      };
    } });

  /* Clock */
  var T0 = Date.now();
  widget("clock", "Clock & Playtime", "Real time and how long this session has run.", "any", { anchor: "tr", x: -1, y: 1, align: "right" }, 2, function () {
    var d = new Date(), s = Math.floor((Date.now() - T0) / 1000), h24 = getOpt("clock", "h24");
    var hh = h24 ? pad2(d.getHours()) : ((d.getHours() + 11) % 12 + 1), t = hh + ":" + pad2(d.getMinutes()) + (getOpt("clock", "seconds") ? ":" + pad2(d.getSeconds()) : "") + (h24 ? "" : (d.getHours() < 12 ? " AM" : " PM"));
    if (getOpt("clock", "playtime")) t += "\nPlayed " + (s >= 3600 ? Math.floor(s / 3600) + "h " : "") + Math.floor(s / 60) % 60 + "m " + pad2(s % 60) + "s";
    return t;
  }, "12:34 PM\nPlayed 12m 05s", [O("h24", "24-hour clock", "bool", false), O("seconds", "Show seconds", "bool", false), O("playtime", "Show playtime", "bool", true)]);

  /* Memory */
  widget("memory", "Memory", "JavaScript heap use (Chromium).", "any", { anchor: "tl", x: 1, y: 36 }, 1, function () {
    var pm = window.performance && performance.memory; if (!pm) return "Mem: n/a";
    return "Mem: " + Math.round(pm.usedJSHeapSize / 1048576) + " / " + Math.round(pm.jsHeapSizeLimit / 1048576) + " MB";
  }, "Mem: 412 / 4096 MB");

  /* Speed */
  var SP = { s: [], v: 0 };
  widget("speed", "Speed", "Horizontal speed in blocks per second.", "modapi", { anchor: "tl", x: 1, y: 8.5 }, 10, function () {
    var p = GA.player(); if (!p) return "Speed: -";
    var n = NOW(), x = p.posX, z = p.posZ; SP.s.push([n, x, z]);
    while (SP.s.length > 1 && n - SP.s[0][0] > 600) SP.s.shift();
    var a = SP.s[0], dt = (n - a[0]) / 1000;
    if (dt > 0.2) SP.v = Math.sqrt((x - a[1]) * (x - a[1]) + (z - a[2]) * (z - a[2])) / dt;
    return "Speed: " + fx(SP.v, 2) + " b/s";
  }, "Speed: 4.32 b/s");

  /* Coordinates */
  var DIRS = ["South (+Z)", "South-West", "West (-X)", "North-West", "North (-Z)", "North-East", "East (+X)", "South-East"];
  widget("coords", "Coordinates", "XYZ, facing direction and chunk.", "modapi", { anchor: "tl", x: 1, y: 12 }, 8, function () {
    var p = GA.player(); if (!p) return "XYZ: -";
    var d = Math.round(Num("coords", "decimals")), yaw = ((p.rotationYaw % 360) + 360) % 360;
    var t = "XYZ: " + fx(p.posX, d) + " / " + fx(p.posY, d) + " / " + fx(p.posZ, d);
    if (getOpt("coords", "facing")) t += "\nFacing: " + DIRS[Math.floor((yaw + 22.5) / 45) % 8] + " (" + fx(yaw > 180 ? yaw - 360 : yaw, 1) + "\u00b0)";
    if (getOpt("coords", "chunk")) t += "\nChunk: " + Math.floor(p.posX / 16) + ", " + Math.floor(p.posZ / 16) + "  (" + (((Math.floor(p.posX) % 16) + 16) % 16) + ", " + (((Math.floor(p.posZ) % 16) + 16) % 16) + ")";
    return t;
  }, "XYZ: 128.5 / 64.0 / -42.3\nFacing: North (-Z) (180.0\u00b0)\nChunk: 8, -3  (0, 13)",
  [O("decimals", "Decimals", "number", 1, { min: 0, max: 3, step: 1 }), O("facing", "Show facing", "bool", true), O("chunk", "Show chunk", "bool", true)]);

  /* Biome / light / world time */
  widget("biome", "Biome", "Name of the biome you are standing in.", "modapi", { anchor: "tl", x: 1, y: 22 }, 2, function () {
    var p = GA.player(), w = GA.world(); if (!p || !w) return "Biome: -";
    var bp = GA.blockPos(p.posX, p.posY, p.posZ); if (!bp) return "Biome: ?";
    return "Biome: " + (safe(function () { return GA.str(w.getBiomeGenForCoords(bp).getRef().$biomeName); }, "?") || "?");
  }, "Biome: Plains");
  widget("light", "Light Level", "Light level at your feet (sky / block).", "modapi", { anchor: "tl", x: 1, y: 25.5 }, 4, function () {
    var p = GA.player(), w = GA.world(); if (!p || !w) return "Light: -";
    var bp = GA.blockPos(p.posX, p.posY, p.posZ); if (!bp) return "Light: ?";
    var r = safe(function () { var E = ModAPI.reflect.getClassById("net.minecraft.world.EnumSkyBlock").staticVariables; return [w.getLightFromNeighbors(bp), w.getLightFor(E.SKY, bp), w.getLightFor(E.BLOCK, bp)]; }, null);
    return r ? "Light: " + r[0] + "  (sky " + r[1] + " / block " + r[2] + ")" : "Light: ?";
  }, "Light: 15  (sky 15 / block 0)");
  widget("daytime", "Day & World Time", "In-game day counter and clock.", "modapi", { anchor: "tl", x: 1, y: 29 }, 2, function () {
    var w = GA.world(); if (!w || !GA.player()) return "Day -";
    var t = safe(function () { return Number(w.getWorldTime()); }, null); if (t == null) return "Day ?";
    return "Day " + (Math.floor(t / 24000) + 1) + "  " + ticksClock(t, getOpt("daytime", "h24"));
  }, "Day 4  6:30 AM", [O("h24", "24-hour clock", "bool", false)]);

  /* Ping */
  function pingNow() {
    var p = GA.player(); if (!p) return null;
    return safe(function () {
      var it = ModAPI.network.getPlayerInfoMap().iterator(), me = GA.str(p.getName()), first = null;
      while (it.hasNext()) {
        var r = it.next().getRef(), rt = r.$responseTime, nm = "";
        try { var gp = r.$gameProfile0, nk = Object.getOwnPropertyNames(gp).filter(function (x) { return /^\$name/.test(x); })[0]; nm = GA.str(gp[nk]); } catch (e) {}
        if (first == null) first = rt; if (nm === me) return rt;
      }
      return first;
    }, null);
  }
  widget("ping", "Ping", "Round-trip time to the server (0 in singleplayer).", "modapi", { anchor: "tl", x: 1, y: 32.5 }, 1, function () {
    var v = pingNow(); return v == null ? "Ping: -" : "Ping: " + v + " ms";
  }, "Ping: 42 ms");

  /* Health / food */
  widget("vitals", "Health & Hunger", "Health, hunger and saturation numbers.", "modapi", { anchor: "tr", x: -1, y: 8, align: "right" }, 5, function () {
    var p = GA.player(); if (!p) return "HP -";
    var hp = p.getHealth(), fs = p.foodStats;
    var food = safe(function () { return fs.getFoodLevel(); }, "?"), sat = safe(function () { return fs.foodSaturationLevel; }, null);
    return "HP " + fx(hp, 1) + "/20   Food " + food + (sat != null ? "   Sat " + fx(sat, 1) : "");
  }, "HP 20.0/20   Food 18   Sat 4.2");

  /* Armor */
  var SLOT = ["Boots", "Legs", "Chest", "Helm"];
  widget("armor", "Armor Status", "Durability of your four armor pieces (numbers; icons are not available).", "modapi", { anchor: "br", x: -1, y: -2, align: "right" }, 2, function () {
    var p = GA.player(); if (!p) return "Armor: -";
    var arm = safe(function () { return p.inventory.armorInventory; }, null); if (!arm) return "Armor: ?";
    var out = [];
    for (var i = 3; i >= 0; i--) {
      var si = GA.stackInfo(arm[i]);
      out.push(si ? SLOT[i] + ": " + si.name + (si.max ? "  " + si.left + "/" + si.max : "") : SLOT[i] + ": -");
    }
    return out.join("\n");
  }, "Helm: Diamond Helmet  363/363\nChest: Iron Chestplate  200/240\nLegs: -\nBoots: Leather Boots  41/65");
  widget("held", "Held Item", "Name and durability of the item in your hand.", "modapi", { anchor: "br", x: -1, y: -19, align: "right" }, 4, function () {
    var p = GA.player(); if (!p) return "Hand: -";
    var si = safe(function () { return GA.stackInfo(p.inventory.getCurrentItem()); }, null);
    if (!si) return "Hand: empty";
    return si.name + (si.max ? "  " + si.left + "/" + si.max + " (" + Math.round(si.left * 100 / si.max) + "%)" : si.n > 1 ? "  x" + si.n : "");
  }, "Diamond Sword  1500/1561 (96%)");
  widget("itemcount", "Item Counter", "How many of the item you hold are in your inventory.", "modapi", { anchor: "br", x: -1, y: -23, align: "right" }, 4, function () {
    var p = GA.player(); if (!p) return "Count: -";
    return safe(function () {
      var inv = p.inventory, cur = inv.getCurrentItem(); if (!cur) return "Count: -";
      var item = cur.getItem().getRef(), meta = cur.getItemDamage(), n = 0, main = inv.mainInventory;
      for (var i = 0; i < main.length; i++) { var s = main[i]; if (s && s.getItem().getRef() === item && (s.getMaxDamage() > 0 || s.getItemDamage() === meta)) n += s.stackSize; }
      return GA.str(cur.getDisplayName()) + " x" + n;
    }, "Count: ?");
  }, "Arrow x 64");

  /* Potion effects */
  function fmtDur(t) { t = Math.floor(t / 20); return Math.floor(t / 60) + ":" + pad2(t % 60); }
  widget("potions", "Potion Effects", "Active effects with level and time left.", "modapi", { anchor: "tr", x: -1, y: 16, align: "right" }, 4, function () {
    var p = GA.player(); if (!p) return "";
    return safe(function () {
      var it = p.getActivePotionEffects().iterator(), out = [];
      while (it.hasNext()) { var v = it.next().getRef().$value8; out.push((POTIONS[v.$potionID] || "Effect " + v.$potionID) + " " + (ROMAN[v.$amplifier] || (v.$amplifier + 1)) + "  " + fmtDur(v.$duration)); }
      return out.join("\n") || "No effects";
    }, "Effects: ?");
  }, "Speed II  1:20\nStrength I  0:45");

  /* Toggle state */
  widget("togglestate", "Sprint / Sneak State", "Shows [Sprinting] / [Sneaking], and whether it is toggled.", "modapi", { anchor: "tr", x: -1, y: 12, align: "right" }, 6, function () {
    var p = GA.player(); if (!p) return "";
    var sp = safe(function () { return !!p.isSprinting(); }, false), sn = safe(function () { return !!p.isSneaking(); }, false), t = [];
    if (sp) t.push("[Sprinting" + (TG.sprint ? " (toggled)" : "") + "]"); if (sn) t.push("[Sneaking" + (TG.sneak ? " (toggled)" : "") + "]");
    if (!t.length) t.push(TG.sprint ? "[Sprint toggle on]" : TG.sneak ? "[Sneak toggle on]" : "[Walking]");
    return t.join(" ");
  }, "[Sprinting (toggled)]");

  /* Combo + reach */
  var CB_ = { n: 0, last: 0, reach: null, rt: 0, hurt: 0 };
  function entityHit() {
    return safe(function () {
      var mo = ModAPI.mc.objectMouseOver; if (!mo) return null;
      var r = mo.getRef(); if (!r.$entityHit) return null;
      var p = GA.player(), v = r.$hitVec; if (!p || !v) return { d: null };
      var ey = p.posY + (safe(function () { return p.isSneaking() ? 1.54 : 1.62; }, 1.62));
      var dx = v.$xCoord - p.posX, dy = v.$yCoord - ey, dz = v.$zCoord - p.posZ;
      return { d: Math.sqrt(dx * dx + dy * dy + dz * dz) };
    }, null);
  }
  var cmbOn = 0;
  function cmbClick(e) {
    if (e.button !== 0) return;
    var h_ = entityHit(); if (!h_) return;
    var n = NOW(); CB_.n = (n - CB_.last > 2500) ? 1 : CB_.n + 1; CB_.last = n;
    if (h_.d != null) { CB_.reach = h_.d; CB_.rt = n; }
  }
  function cmbTick() {
    var p = GA.player(); if (!p) return;
    var ht = safe(function () { return p.hurtTime; }, 0);
    if (ht > 0 && CB_.hurt === 0) CB_.n = 0; CB_.hurt = ht;
    if (NOW() - CB_.last > 2500) CB_.n = 0;
  }
  function cmbInstall(m) { if (!m._cmb) { m._cmb = true; MOUSEDOWN.push(cmbClick); own(m, function () { var i = MOUSEDOWN.indexOf(cmbClick); if (i >= 0) MOUSEDOWN.splice(i, 1); m._cmb = false; }); T(m, cmbTick, 10); } }
  widget("combo", "Combo Counter", "Consecutive hits on entities without getting hit (approximate: counts your clicks on an entity).", "modapi", { anchor: "c", x: 8, y: 6 }, 6, function () {
    return "Combo: " + CB_.n;
  }, "Combo: 3", [], { onAttach: cmbInstall });
  widget("reach", "Reach Display", "Distance to the entity you last hit.", "modapi", { anchor: "c", x: 8, y: 10 }, 6, function () {
    return CB_.reach == null || NOW() - CB_.rt > 8000 ? "Reach: -" : "Reach: " + fx(CB_.reach, 2) + " blocks";
  }, "Reach: 2.87 blocks", [], { onAttach: cmbInstall });

  /* ================================================================= CONTROL MODS */
  var TG = { sprint: false, sneak: false };
  function keybind(name) { var s = GA.settings(); if (!s) return null; var k = GA.prop(s, name); return k ? s[k] : null; }
  function toggleMod(id, name, desc, bind, defKey, field, withMode) {
    def({ id: id, name: name, group: "controls", needs: "modapi", desc: desc,
      options: (withMode ? [O("mode", "Mode", "choice", "toggle", { choices: ["toggle", "always"] })] : []).concat([KEYOPT("key", "Toggle key (empty = the game's own key for this action)", "")]),
      keys: [{ opt: "key", code: function () { return getOpt(id, "key") || gameKeyCode(bind, defKey); }, gate: true, down: function () {
        if (withMode && getOpt(id, "mode") === "always") return;
        TG[field] = !TG[field]; toast(name + (TG[field] ? " ON" : " OFF"));
      } }],
      start: function (m) {
        TG[field] = false; m._forced = false;
        R(m, function () {
          var kb = keybind(bind); if (!kb) { status(m, "unavailable", "key binding '" + bind + "' not found"); return; }
          var want = (withMode && getOpt(id, "mode") === "always") || TG[field];
          if (want) { if (kb.pressed !== 1) kb.pressed = 1; }
          else if (m._forced) kb.pressed = DOWN[getOpt(id, "key") || gameKeyCode(bind, defKey)] ? 1 : 0;
          m._forced = want;
        });
      },
      stop: function (m) { var kb = keybind(bind); if (kb && m._forced) kb.pressed = 0; TG[field] = false; } });
  }
  toggleMod("togglesprint", "Toggle Sprint", "Press your sprint key once to keep sprinting (or choose 'always'). Needs forward movement + hunger as in vanilla.", "keyBindSprint", "KeyR", "sprint", true);
  toggleMod("togglesneak", "Toggle Sneak", "Press your sneak key once to keep sneaking, press again to stop.", "keyBindSneak", "ShiftLeft", "sneak", false);

  def({ id: "perspective", name: "Perspective Hold", group: "controls", needs: "modapi", desc: "Hold the key to look at yourself in third person, release to go back to first person.",
    options: [KEYOPT("key", "Hold key", "KeyV"), O("view", "View", "choice", "back", { choices: ["back", "front"] })],
    keys: [{ opt: "key", gate: true, down: function () { OVR.set("perspective", "thirdPersonView", getOpt("perspective", "view") === "front" ? 2 : 1); },
      up: function () { OVR.release("perspective", "thirdPersonView"); } }],
    stop: function () { OVR.release("perspective", "thirdPersonView"); } });

  def({ id: "sensitivity", name: "Sensitivity Keys", group: "controls", needs: "modapi", desc: "Quickly raise / lower the mouse sensitivity with two keys.",
    options: [KEYOPT("up", "Raise key", "BracketRight"), KEYOPT("down", "Lower key", "BracketLeft"), O("step", "Step (%)", "number", 5, { min: 1, max: 20, step: 1 })],
    keys: [{ opt: "up", gate: true, repeat: true, down: function () { sens(1); } }, { opt: "down", gate: true, repeat: true, down: function () { sens(-1); } }] });
  function sens(d) {
    var s = GA.settings(), k = s && GA.prop(s, "mouseSensitivity"); if (!k) return;
    if (OVR.saved.mouseSensitivity) return;          // zoom is lowering it right now
    var v = clamp(Math.round((num(s[k], 0.5) + d * Num("sensitivity", "step") / 100) * 100) / 100, 0, 1);
    s[k] = v; toast("Sensitivity " + Math.round(v * 200) + "%");
  }

  /* screenshot: canvas.toBlob right after the game's frame finished (the WebGL back buffer is only valid then) */
  var shotPending = 0, shotRafWrapped = false, shotTimer = 0;
  function wrapRaf() {
    if (shotRafWrapped || !window.requestAnimationFrame) return; shotRafWrapped = true;
    var orig = window.requestAnimationFrame;
    window.requestAnimationFrame = function (cb) {
      return orig.call(window, function (t) { var r = cb(t); if (shotPending) doShot("game-frame"); return r; });
    };
  }
  function doShot(how) {
    if (!shotPending) return; shotPending = 0; clearTimeout(shotTimer);
    var c = gameCanvas(); if (!c) { toast("No game canvas"); return; }
    try {
      c.toBlob(function (b) {
        if (!b) { toast("Screenshot failed"); return; }
        var d = new Date(), name = "minecraft-" + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + "-" + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds()) + ".png";
        var a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = name; a.style.display = "none";
        document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
        API.lastShot = { name: name, bytes: b.size, how: how }; toast("Screenshot saved: " + name);
      }, "image/png");
    } catch (e) { toast("Screenshot failed"); }
  }
  function takeShot() { wrapRaf(); shotPending = 1; clearTimeout(shotTimer); shotTimer = setTimeout(function () { doShot("timeout"); }, 400); }
  def({ id: "screenshot", name: "Screenshot", group: "utility", needs: "any", core: true, desc: "Saves the game canvas as a PNG download (default key F9; the game already saves its own screenshot on F2, so F2 would give two files).",
    options: [KEYOPT("key", "Screenshot key", "F9")], keys: [{ opt: "key", down: function () { takeShot(); } }] });

  def({ id: "hudeditor", name: "HUD Editor", group: "utility", needs: "any", core: true, desc: "Tap the key to open the HUD layout editor (drag widgets, change colours/size). Default: Right Shift.",
    options: [KEYOPT("key", "Open editor key (tap)", "ShiftRight")], keys: [{ opt: "key", tap: true, down: function () { EDITOR.toggle(); } }] });

  /* ================================================================= HUD LAYER (shadow DOM) */
  var ANCH = { tl: [0, 0], tc: [0.5, 0], tr: [1, 0], ml: [0, 0.5], c: [0.5, 0.5], mr: [1, 0.5], bl: [0, 1], bc: [0.5, 1], br: [1, 1] };
  var ANCH_NAMES = ["tl", "tc", "tr", "ml", "c", "mr", "bl", "bc", "br"];
  var FONTS = {
    mc: { label: "Minecraft-ish (pixel)", css: "\"Minecraftia\",\"Minecraft\",\"Press Start 2P\",\"VT323\",\"Lucida Console\",\"Courier New\",ui-monospace,monospace", w: "700" },
    mono: { label: "Monospace", css: "ui-monospace,\"Cascadia Mono\",\"DejaVu Sans Mono\",Consolas,monospace", w: "600" },
    sans: { label: "Sans-serif", css: "system-ui,\"Segoe UI\",Roboto,Arial,sans-serif", w: "600" },
    serif: { label: "Serif", css: "Georgia,\"Times New Roman\",serif", w: "600" }
  };
  function hexA(hex, a) { var m = /^#?([0-9a-f]{6})$/i.exec(hex || ""); var n = m ? parseInt(m[1], 16) : 0; return "rgba(" + (n >> 16 & 255) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + clamp(a, 0, 1) + ")"; }
  function layoutOf(id) {
    var m = BY[id], o = {}, k;
    for (k in HUDLAY) o[k] = HUDLAY[k];
    if (m && m.hud && m.hud.lay) for (k in m.hud.lay) o[k] = m.hud.lay[k];
    var s = st.hud[id]; if (isObj(s)) for (k in s) if (k in HUDLAY) o[k] = s[k];
    return o;
  }
  function defaultLayoutOf(id) { var m = BY[id], o = {}, k; for (k in HUDLAY) o[k] = HUDLAY[k]; if (m && m.hud && m.hud.lay) for (k in m.hud.lay) o[k] = m.hud.lay[k]; return o; }
  function cleanLayout(l) {
    var o = {};
    if (!isObj(l)) return o;
    for (var k in HUDLAY) if (k in l) {
      var v = l[k], d = HUDLAY[k];
      if (typeof d === "boolean") o[k] = !!v;
      else if (typeof d === "number") o[k] = clamp(num(v, d), k === "scale" ? 0.3 : k === "bgA" ? 0 : k === "x" || k === "y" ? -300 : 0, k === "scale" ? 6 : k === "bgA" ? 1 : k === "x" || k === "y" ? 300 : k === "radius" ? 30 : k === "bw" ? 6 : 40);
      else if (k === "anchor") o[k] = ANCH[v] ? v : d;
      else if (k === "font") o[k] = FONTS[v] ? v : d;
      else if (k === "align") o[k] = /^(left|center|right)$/.test(v) ? v : d;
      else if (/^#[0-9a-fA-F]{6}$/.test(v)) o[k] = String(v).toLowerCase();
    }
    return o;
  }

  var HUD = (function () {
    var host = null, sh = null, root = null, wraps = {}, editing = false, crossC = null, crossBox = null, barT = null, barB = null, toastEl = null, toastT2 = 0, loop = null;
    var CSS = ":host{all:initial}.root{position:fixed;left:0;top:0;right:0;bottom:0;pointer-events:none;overflow:hidden;font-family:system-ui,sans-serif}" +
      ".w{position:absolute;z-index:2;width:max-content;max-width:70vw;white-space:pre;line-height:1.25;font-size:14px;box-sizing:border-box;user-select:none;-webkit-user-select:none}" +
      ".w.ghost{opacity:.55}.ks{display:grid}.kc{box-sizing:border-box;display:flex;align-items:center;justify-content:center;text-align:center;white-space:pre;font-size:11px;line-height:1.1;background:var(--bg);border:var(--bd);border-radius:var(--r);color:inherit}" +
      ".bar{position:absolute;z-index:1;left:0;right:0;pointer-events:none}.toast{position:absolute;left:50%;bottom:18%;transform:translateX(-50%);padding:5px 12px;background:rgba(0,0,0,.7);color:#fff;font:700 14px/1.2 system-ui,sans-serif;border:2px solid #555;transition:opacity .25s}" +
      ".cross{position:absolute;transform:translate(-50%,-50%)}";
    function ensure() {
      if (host && host.isConnected) return true;
      var par = document.fullscreenElement || document.body || document.documentElement; if (!par) return false;
      if (!host) {
        host = h("div"); host.id = "ach-client-hud"; host.style.cssText = "position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483000;pointer-events:none;";
        sh = host.attachShadow({ mode: "open" }); var s = document.createElement("style"); s.textContent = CSS; sh.appendChild(s);
        root = h("div", "root"); sh.appendChild(root);
      }
      par.appendChild(host); return true;
    }
    function restyle(id) {
      var w = wraps[id]; if (!w) return;
      var l = layoutOf(id), a = ANCH[l.anchor], e = w.el, F = FONTS[l.font] || FONTS.mc, cells = w.m.hud.cells;
      e.style.left = (a[0] * 100 + l.x) + "%"; e.style.top = (a[1] * 100 + l.y) + "%";
      e.style.transform = "scale(" + l.scale + ") translate(" + (-a[0] * 100) + "%," + (-a[1] * 100) + "%)";
      e.style.transformOrigin = "0 0";
      e.style.color = l.color; e.style.fontFamily = F.css; e.style.fontWeight = F.w; e.style.textAlign = l.align;
      e.style.textShadow = l.shadow ? "1px 1px 0 rgba(0,0,0,.8)" : "none";
      var bg = hexA(l.bg, l.bgA), bd = l.border ? l.bw + "px solid " + l.bc : "none";
      if (cells) { e.style.setProperty("--bg", bg); e.style.setProperty("--bd", l.border ? l.bw + "px solid " + l.bc : "1px solid " + hexA(l.color, 0.0)); e.style.setProperty("--r", l.radius + "px"); e.style.background = "none"; e.style.border = "none"; e.style.padding = "0"; e.style.textShadow = "none"; }
      else { e.style.background = bg; e.style.border = bd; e.style.borderRadius = l.radius + "px"; e.style.padding = l.pad + "px " + (l.pad + 2) + "px"; }
      e.style.display = (l.vis || editing) ? "" : "none";
      e.classList.toggle("ghost", !w.m._run || !l.vis);
    }
    function sync() {
      if (!ensure()) return;
      MODS.forEach(function (m) {
        if (!m.hud) return;
        var l = layoutOf(m.id), want = (m._run && l.vis) || editing, w = wraps[m.id];
        if (want && !w) {
          var el = h("div", "w"); el.setAttribute("data-id", m.id); var box = h("div", "t"); el.appendChild(box); root.appendChild(el);
          w = wraps[m.id] = { m: m, el: el, box: box, last: 0, txt: null, upd: m.hud.build ? m.hud.build(box) : null };
          if (m.hud.onAttach && m._run) { try { m.hud.onAttach(m); } catch (e) {} }
        } else if (!want && w) { w.el.remove(); delete wraps[m.id]; w = null; }
        if (w) { restyle(m.id); w.txt = null; w.last = 0; }
      });
    }
    function tick(n) {
      for (var id in wraps) {
        var w = wraps[id], m = w.m, hz = m.hud.hz || 4;
        if (n - w.last < 1000 / hz - 3) continue; w.last = n;
        var live = m._run && !(editing && false);
        try {
          if (w.upd) { w.upd(!live || editing); continue; }
          var t = live ? m.hud.text(editing) : m.hud.sample;
          if (live && editing && (t === "" || t == null)) t = m.hud.sample;
          if (t !== w.txt) { w.txt = t; w.box.textContent = t; }
        } catch (e) { }
      }
    }
    function toastShow(text) {
      if (!ensure()) return;
      if (!toastEl) { toastEl = h("div", "toast"); root.appendChild(toastEl); }
      toastEl.textContent = text; toastEl.style.opacity = "1"; toastEl.style.display = "";
      clearTimeout(toastT2); toastT2 = setTimeout(function () { toastEl.style.opacity = "0"; setTimeout(function () { if (toastEl.style.opacity === "0") toastEl.style.display = "none"; }, 300); }, 1600);
    }
    function center() { var c = gameCanvas(), r = c ? c.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight }; return [r.left + r.width / 2, r.top + r.height / 2, r]; }
    function drawCross() {
      if (!ensure()) return;
      var o = function (k) { return getOpt("crosshair", k); };
      if (!crossBox) { crossBox = h("div", "cross"); crossC = document.createElement("canvas"); crossBox.appendChild(crossC); root.appendChild(crossBox); }
      var S = Math.round(o("size")), T_ = Math.round(o("thick")), G = Math.round(o("gap")), dim = (S + G + T_ + 4) * 2, dpr = (window.__achRealDPR ? window.__achRealDPR() : window.devicePixelRatio) || 1, ctr = center();
      var sig = [o("shape"), o("color"), S, T_, G, o("dot"), o("outline"), o("opacity"), dpr].join("|");
      crossBox.style.left = Math.round(ctr[0]) + "px"; crossBox.style.top = Math.round(ctr[1]) + "px";
      if (crossC.__sig === sig) return; crossC.__sig = sig;
      crossC.width = dim * dpr; crossC.height = dim * dpr; crossC.style.width = dim + "px"; crossC.style.height = dim + "px";
      var g = crossC.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, dim, dim); g.globalAlpha = clamp(o("opacity") / 100, 0.1, 1);
      var c = dim / 2, col = o("color"), sh_ = o("shape");
      function bar(x, y, w, hh) { if (o("outline")) { g.fillStyle = "#000"; g.fillRect(x - 1, y - 1, w + 2, hh + 2); } g.fillStyle = col; g.fillRect(x, y, w, hh); }
      if (sh_ === "cross") { bar(c - T_ / 2, c - G - S, T_, S); bar(c - T_ / 2, c + G, T_, S); bar(c - G - S, c - T_ / 2, S, T_); bar(c + G, c - T_ / 2, S, T_); }
      else if (sh_ === "x") {
        [[1, 1], [-1, 1], [1, -1], [-1, -1]].forEach(function (d) {
          if (o("outline")) { g.strokeStyle = "#000"; g.lineWidth = T_ + 2; g.beginPath(); g.moveTo(c + d[0] * G, c + d[1] * G); g.lineTo(c + d[0] * (G + S), c + d[1] * (G + S)); g.stroke(); }
          g.strokeStyle = col; g.lineWidth = T_; g.beginPath(); g.moveTo(c + d[0] * G, c + d[1] * G); g.lineTo(c + d[0] * (G + S), c + d[1] * (G + S)); g.stroke();
        });
      }
      else if (sh_ === "circle") { var r = G + S / 2; if (o("outline")) { g.strokeStyle = "#000"; g.lineWidth = T_ + 2; g.beginPath(); g.arc(c, c, r, 0, 7); g.stroke(); } g.strokeStyle = col; g.lineWidth = T_; g.beginPath(); g.arc(c, c, r, 0, 7); g.stroke(); }
      else if (sh_ === "square") { var q = G + S / 2; if (o("outline")) { g.strokeStyle = "#000"; g.lineWidth = T_ + 2; g.strokeRect(c - q, c - q, q * 2, q * 2); } g.strokeStyle = col; g.lineWidth = T_; g.strokeRect(c - q, c - q, q * 2, q * 2); }
      if (o("dot") || sh_ === "dot") { var d = Math.max(2, T_); bar(c - d / 2, c - d / 2, d, d); }
    }
    function drawBars() {
      if (!ensure()) return;
      if (!barT) { barT = h("div", "bar"); barB = h("div", "bar"); barT.style.top = "0"; barB.style.bottom = "0"; root.appendChild(barT); root.appendChild(barB); }
      var hh = clamp(Num("cinema", "size"), 0, 45) + "%", bg = hexA(getOpt("cinema", "color"), Num("cinema", "opacity") / 100), r = center()[2];
      [barT, barB].forEach(function (b) { b.style.height = hh; b.style.background = bg; b.style.left = Math.max(0, r.left) + "px"; b.style.right = Math.max(0, innerWidth - r.right) + "px"; });
    }
    document.addEventListener("fullscreenchange", function () { if (host) { host.remove(); ensure(); } });
    return {
      sync: sync, restyle: restyle, wraps: wraps,
      attach: function (m) { if (m.hud.onAttach) try { m.hud.onAttach(m); } catch (e) {} sync(); if (!loop) loop = ticker(tick, 30); },
      detach: function () { sync(); },
      toast: toastShow,
      cross: function (on) { if (on) drawCross(); else { if (crossBox) { crossBox.remove(); crossBox = crossC = null; } } },
      bars: function (on) { if (on) drawBars(); else { if (barT) { barT.remove(); barB.remove(); barT = barB = null; } } },
      setEdit: function (on) { editing = !!on; if (!loop) loop = ticker(tick, 30); sync(); },
      rects: function () { var o = {}; for (var id in wraps) o[id] = wraps[id].el.getBoundingClientRect(); return o; },
      ensure: ensure, host: function () { return host; }
    };
  })();

  /* ================================================================= LAYOUT API + PRESETS */
  function setLayout(id, patch, silent) {
    if (!BY[id] || !BY[id].hud) return null;
    var c = cleanLayout(patch), s = st.hud[id]; if (!isObj(s)) s = st.hud[id] = {};
    for (var k in c) s[k] = c[k];
    save(); HUD.sync(); HUD.restyle(id); if (!silent) emit(id, "layout", null); return layoutOf(id);
  }
  function resetLayout(id) { delete st.hud[id]; save(); HUD.sync(); HUD.restyle(id); emit(id, "layout", null); }
  function resetAllLayouts() { st.hud = {}; save(); HUD.sync(); MODS.forEach(function (m) { if (m.hud) HUD.restyle(m.id); }); emit("*", "layout", null); }
  function hudIds() { return MODS.filter(function (m) { return m.hud; }).map(function (m) { return m.id; }); }
  var PRESETS = {
    Default: { on: ["fps", "cps", "clock"], hud: {} },
    Minimal: { on: ["fps"], hud: { fps: { bgA: 0, scale: 0.9 } } },
    PvP: { on: ["fps", "cps", "keystrokes", "armor", "held", "potions", "combo", "reach", "ping"], hud: {
      fps: { x: 0.8, y: 0.8, bgA: 0.3 }, cps: { x: 0.8, y: 4.5, bgA: 0.3 }, ping: { x: 0.8, y: 8, bgA: 0.3 },
      keystrokes: { anchor: "bl", x: 0.8, y: -1.5 }, armor: { anchor: "br", x: -0.8, y: -1.5, bgA: 0.3 }, held: { anchor: "br", x: -0.8, y: -18, bgA: 0.3 },
      potions: { anchor: "tr", x: -0.8, y: 0.8, bgA: 0.3 }, combo: { anchor: "c", x: 6, y: 5, bgA: 0, scale: 1.2 }, reach: { anchor: "c", x: -6, y: 5, align: "right", bgA: 0, scale: 1.2 } } },
    Streamer: { on: ["fps", "cps", "keystrokes", "clock"], hud: {
      keystrokes: { anchor: "bl", x: 2, y: -3, scale: 1.5, bg: "#1b1033", bgA: 0.65, border: true, bc: "#8a5cff", bw: 2, radius: 4 },
      cps: { anchor: "bl", x: 2, y: -26, bg: "#1b1033", bgA: 0.65, border: true, bc: "#8a5cff", bw: 2, radius: 4, scale: 1.2 },
      fps: { anchor: "tr", x: -1.5, y: 1.5, bg: "#1b1033", bgA: 0.65, border: true, bc: "#8a5cff", bw: 2, radius: 4, font: "sans" },
      clock: { anchor: "tl", x: 1.5, y: 1.5, bg: "#1b1033", bgA: 0.65, border: true, bc: "#8a5cff", bw: 2, radius: 4, font: "sans", scale: 1.2 } } }
  };
  function applyPreset(name) {
    var p = PRESETS[name]; if (!p) return false;
    hudIds().forEach(function (id) { modOpts(id).on = p.on.indexOf(id) >= 0; });
    st.hud = {}; for (var id in p.hud) if (BY[id]) st.hud[id] = cleanLayout(p.hud[id]);
    st.editor.preset = name; save(); supervise(); HUD.sync(); MODS.forEach(function (m) { if (m.hud) HUD.restyle(m.id); }); emit("*", "preset", name); return true;
  }
  function exportData() {
    var mods = {}; MODS.forEach(function (m) { var s = st.mods[m.id]; if (s && !m.core) mods[m.id] = { on: !!s.on, opt: copy(s.opt || {}) }; else if (s && m.core) mods[m.id] = { opt: copy(s.opt || {}) }; });
    return { format: "achClient-layout", v: 1, mods: mods, hud: copy(st.hud), editor: copy(st.editor) };
  }
  function importData(d) {
    if (typeof d === "string") d = JSON.parse(d);
    if (!isObj(d) || d.format !== "achClient-layout") throw new Error("not an achClient layout file");
    var n = 0;
    if (isObj(d.mods)) for (var id in d.mods) {
      var m = BY[id], src = d.mods[id]; if (!m || !isObj(src)) continue;
      var s = modOpts(id); if (!m.core && "on" in src) s.on = !!src.on;
      if (isObj(src.opt)) m.options.forEach(function (o) { if (o.key in src.opt) s.opt[o.key] = coerce(o, src.opt[o.key]); });
      n++;
    }
    if (isObj(d.hud)) { st.hud = {}; for (var hid in d.hud) if (BY[hid] && BY[hid].hud) st.hud[hid] = cleanLayout(d.hud[hid]); }
    if (isObj(d.editor)) { var e = st.editor; if ("grid" in d.editor) e.grid = !!d.editor.grid; if ("gridSize" in d.editor) e.gridSize = clamp(num(d.editor.gridSize, 16), 2, 64); if ("autoAnchor" in d.editor) e.autoAnchor = !!d.editor.autoAnchor; }
    save(); MODS.forEach(function (m) { if (m._run) stopMod(m); }); supervise(); HUD.sync(); MODS.forEach(function (m) { if (m.hud) HUD.restyle(m.id); }); emit("*", "import", n); return n;
  }

  /* ================================================================= EDITOR */
  var captureCb = null;
  function captureKey(cb) {
    if (captureCb) captureCb(null);
    var done = false;
    function fin(code) { if (done) return; done = true; window.removeEventListener("keydown", on, true); captureCb = null; cb(code); }
    function on(e) { e.preventDefault(); e.stopImmediatePropagation(); fin(e.code === "Escape" ? null : (e.code === "Backspace" || e.code === "Delete") ? "" : e.code); }
    captureCb = fin; window.addEventListener("keydown", on, true);
    return function () { fin(null); };
  }
  var EDITOR = (function () {
    var host = null, sh = null, isOpen = false, sel = null, drag = null, guides = null, raf = 0, ols = {}, panelSync = [], panelEl = null, listEl = null, bg = null, gv = null, gh = null, dlg = null;
    var CSS = ":host{all:initial}*{box-sizing:border-box}" +
      ".bg{position:fixed;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,.3);pointer-events:auto;cursor:default;touch-action:none}" +
      ".ol{position:fixed;border:1px dashed rgba(255,255,255,.75);pointer-events:none}.ol.sel{border:2px solid #ffd54a;box-shadow:0 0 0 1px #000}.ol.off{border-color:rgba(255,255,255,.35)}" +
      ".tag{position:absolute;left:-2px;top:-17px;background:#000c;color:#fff;font:10px/14px monospace;padding:0 4px;white-space:nowrap}.ol.sel .tag{background:#ffd54a;color:#000}" +
      ".gl{position:fixed;background:#4fc3f7;pointer-events:none;display:none}" +
      ".panel{position:fixed;background:#2b2b2bee;border:2px solid #000;color:#eee;font:12px/1.3 \"Minecraftia\",ui-monospace,Consolas,monospace;pointer-events:auto;box-shadow:inset 2px 2px 0 #5a5a5a,inset -2px -2px 0 #1a1a1a;padding:8px;overflow:auto}" +
      ".top{left:50%;top:8px;transform:translateX(-50%);display:flex;gap:6px;align-items:center;flex-wrap:wrap;max-width:96vw;justify-content:center}" +
      ".side{right:8px;top:64px;bottom:8px;width:min(290px,34vw)}.list{left:8px;top:64px;bottom:8px;width:min(190px,24vw);opacity:.92}" +
      "h3{margin:0 0 6px;font-size:13px;color:#ffd54a;font-weight:700}h4{margin:8px 0 4px;font-size:11px;color:#aaa;border-bottom:1px solid #555;font-weight:700}" +
      "button{font:inherit;color:#fff;background:#6d6d6d;border:2px solid #000;padding:3px 9px;cursor:pointer;box-shadow:inset 2px 2px 0 #aaa,inset -2px -2px 0 #3d3d3d;text-shadow:1px 1px 0 #333}button:hover{background:#7b86c9}button.on{background:#4c8a3c}button:disabled{opacity:.5;cursor:default}" +
      "input,select,textarea{font:inherit;background:#111;color:#fff;border:2px solid #555;padding:2px 4px;min-width:0}input[type=color]{padding:0;width:34px;height:22px;background:none}input[type=range]{padding:0;flex:1}input[type=number]{width:62px}input[type=checkbox]{width:16px;height:16px}" +
      ".row{display:flex;align-items:center;gap:6px;margin:3px 0}.row>label{flex:0 0 108px;color:#ccc}.row.wide>label{flex:1}" +
      ".anc{display:grid;grid-template-columns:repeat(3,22px);gap:2px}.anc button{padding:0;height:22px;width:22px}" +
      ".li{display:flex;align-items:center;gap:5px;padding:2px 3px;cursor:pointer;border:1px solid transparent}.li:hover{background:#ffffff18}.li.sel{border-color:#ffd54a;background:#ffd54a22}.li.na{color:#888}.li span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      ".muted{color:#999;font-size:11px}.dlg{left:50%;top:50%;transform:translate(-50%,-50%);width:min(620px,92vw)}textarea{width:100%;height:240px;resize:vertical;font-family:ui-monospace,monospace;font-size:11px}";
    function E(tag, cls, text) { return h(tag, cls, text); }
    function btn(text, fn, cls) { var b = E("button", cls || "", text); b.addEventListener("click", fn); return b; }
    function mkRow(label, ctl, wide) { var r = E("div", "row" + (wide ? " wide" : "")); if (label) r.appendChild(E("label", "", label)); r.appendChild(ctl); return r; }

    function ensureHost() {
      if (host && host.isConnected) return;
      host = E("div"); host.id = "ach-client-editor"; host.style.cssText = "position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483001";
      sh = host.attachShadow({ mode: "open" }); var s = document.createElement("style"); s.textContent = CSS; sh.appendChild(s);
      ["keydown", "keyup", "keypress", "wheel", "mousedown", "mouseup", "click", "contextmenu", "pointerdown", "pointerup", "dblclick"].forEach(function (t) {
        host.addEventListener(t, function (e) { e.stopPropagation(); if (t === "contextmenu" || t === "wheel") { if (!/^(TEXTAREA|SELECT)$/.test((e.composedPath()[0] || {}).tagName || "")) e.preventDefault(); } });
      });
      (document.fullscreenElement || document.body || document.documentElement).appendChild(host);
    }
    function vw() { return innerWidth; } function vh() { return innerHeight; }
    /* ---------- controls bound to getters/setters ---------- */
    function sliderRow(label, min, max, step, get, set) {
      var r = E("div", "row"), rg = E("input"), nm = E("input");
      rg.type = "range"; nm.type = "number"; [rg, nm].forEach(function (i) { i.min = min; i.max = max; i.step = step; });
      r.appendChild(E("label", "", label)); r.appendChild(rg); r.appendChild(nm);
      function ch(src) { return function () { var v = num(src.value, get()); set(v); syncPanel(); }; }
      rg.addEventListener("input", ch(rg)); nm.addEventListener("change", ch(nm));
      panelSync.push(function () { var v = get(); if (sh.activeElement !== rg) rg.value = v; if (sh.activeElement !== nm) nm.value = Math.round(v * 1000) / 1000; });
      return r;
    }
    function checkRow(label, get, set) { var c = E("input"); c.type = "checkbox"; c.addEventListener("change", function () { set(c.checked); syncPanel(); }); panelSync.push(function () { c.checked = !!get(); }); return mkRow(label, c); }
    function colorRow(label, get, set) { var c = E("input"); c.type = "color"; c.addEventListener("input", function () { set(c.value); }); panelSync.push(function () { if (sh.activeElement !== c) c.value = get(); }); return mkRow(label, c); }
    function selectRow(label, choices, get, set) {
      var s = E("select"); choices.forEach(function (c) { var o = E("option", "", isObj(c) ? c.label : c); o.value = isObj(c) ? c.value : c; s.appendChild(o); });
      s.addEventListener("change", function () { set(s.value); syncPanel(); }); panelSync.push(function () { s.value = get(); }); return mkRow(label, s);
    }
    function keyRow(label, get, set) {
      var b = btn("", function () { b.textContent = "press a key... (Esc cancel, Bksp clear)"; captureKey(function (c) { if (c != null) set(c); syncPanel(); }); });
      panelSync.push(function () { b.textContent = get() || "(none)"; }); return mkRow(label, b);
    }
    function textRow(label, get, set) { var i = E("input"); i.addEventListener("change", function () { set(i.value); }); panelSync.push(function () { if (sh.activeElement !== i) i.value = get(); }); return mkRow(label, i); }
    function syncPanel() { panelSync.forEach(function (f) { try { f(); } catch (e) {} }); drawList(); }

    function optRows(id) {
      var m = BY[id], rows = [];
      m.options.forEach(function (o) {
        var get = function () { return getOpt(id, o.key); }, set = function (v) { API.set(id, o.key, v); };
        if (o.type === "bool") rows.push(checkRow(o.label, get, set));
        else if (o.type === "number") rows.push(sliderRow(o.label, o.min != null ? o.min : 0, o.max != null ? o.max : 100, o.step || 1, get, set));
        else if (o.type === "color") rows.push(colorRow(o.label, get, set));
        else if (o.type === "choice") rows.push(selectRow(o.label, o.choices, get, set));
        else if (o.hint === "key") rows.push(keyRow(o.label, get, set));
        else rows.push(textRow(o.label, get, set));
      });
      return rows;
    }
    function buildPanel() {
      if (panelEl) panelEl.remove(); panelSync = []; panelEl = null;
      if (!sel || !BY[sel]) return;
      var id = sel, m = BY[id], p = E("div", "panel side"); panelEl = p;
      p.appendChild(E("h3", "", m.name)); p.appendChild(E("div", "muted", m.desc));
      if (m.needs === "modapi" && !GA.api()) p.appendChild(E("div", "muted", "Needs the ModAPI client: it shows sample data here and is inactive on this client."));
      p.appendChild(E("h4", "", "Position"));
      var anc = E("div", "anc"), ab = {};
      ANCH_NAMES.forEach(function (n) { var b = btn("", function () { reanchor(id, n); }); b.title = "anchor " + n; ab[n] = b; anc.appendChild(b); });
      p.appendChild(mkRow("Anchor", anc));
      panelSync.push(function () { var a = layoutOf(id).anchor; ANCH_NAMES.forEach(function (n) { ab[n].classList.toggle("on", n === a); ab[n].textContent = n === a ? "\u25a0" : ""; }); });
      var L_ = function (k) { return function () { return layoutOf(id)[k]; }; }, S_ = function (k) { return function (v) { var o = {}; o[k] = v; setLayout(id, o); }; };
      p.appendChild(sliderRow("Offset X (%)", -100, 100, 0.1, L_("x"), S_("x"))); p.appendChild(sliderRow("Offset Y (%)", -100, 100, 0.1, L_("y"), S_("y")));
      p.appendChild(sliderRow("Scale", 0.4, 4, 0.05, L_("scale"), S_("scale")));
      p.appendChild(E("h4", "", "Look"));
      p.appendChild(colorRow("Text colour", L_("color"), S_("color")));
      p.appendChild(colorRow("Background", L_("bg"), S_("bg"))); p.appendChild(sliderRow("Bg opacity", 0, 1, 0.05, L_("bgA"), S_("bgA")));
      p.appendChild(checkRow("Border", L_("border"), S_("border"))); p.appendChild(colorRow("Border colour", L_("bc"), S_("bc"))); p.appendChild(sliderRow("Border width", 1, 6, 1, L_("bw"), S_("bw")));
      p.appendChild(checkRow("Text shadow", L_("shadow"), S_("shadow")));
      p.appendChild(selectRow("Font", Object.keys(FONTS).map(function (k) { return { value: k, label: FONTS[k].label }; }), L_("font"), S_("font")));
      p.appendChild(sliderRow("Corner radius", 0, 20, 1, L_("radius"), S_("radius"))); p.appendChild(sliderRow("Padding", 0, 20, 1, L_("pad"), S_("pad")));
      p.appendChild(selectRow("Align", ["left", "center", "right"], L_("align"), S_("align")));
      p.appendChild(E("h4", "", "Widget"));
      p.appendChild(checkRow("Enabled", function () { return isOn(id); }, function (v) { API.set(id, "on", v); }));
      p.appendChild(checkRow("Visible", L_("vis"), S_("vis")));
      var oRows = optRows(id); if (oRows.length) { p.appendChild(E("h4", "", "Options")); oRows.forEach(function (r) { p.appendChild(r); }); }
      var bar = E("div", "row"); bar.appendChild(btn("Reset widget", function () { resetLayout(id); syncPanel(); })); p.appendChild(bar);
      sh.appendChild(p); syncPanel();
    }
    function drawList() {
      if (!listEl) return;
      while (listEl.children.length > 1) listEl.removeChild(listEl.lastChild);
      hudIds().forEach(function (id) {
        var m = BY[id], na = m.needs === "modapi" && !GA.api(), li = E("div", "li" + (id === sel ? " sel" : "") + (na ? " na" : ""));
        var c = E("input"); c.type = "checkbox"; c.checked = isOn(id); c.addEventListener("change", function (e) { e.stopPropagation(); API.set(id, "on", c.checked); });
        c.addEventListener("click", function (e) { e.stopPropagation(); });
        li.appendChild(c); li.appendChild(E("span", "", m.name + (na ? " (ModAPI)" : ""))); li.addEventListener("click", function () { select(id); });
        listEl.appendChild(li);
      });
    }
    var panelsHidden = false;
    function applyPanels() { if (panelEl) panelEl.style.display = panelsHidden ? "none" : ""; if (listEl) listEl.style.display = panelsHidden ? "none" : ""; }
    function select(id) { sel = id; buildPanel(); drawList(); applyPanels(); }

    /* ---------- geometry ---------- */
    function reanchor(id, a) {
      var r = HUD.rects()[id]; if (!r) return;
      var A = ANCH[a], o = { anchor: a };
      o.x = ((r.left + A[0] * r.width) - A[0] * vw()) / vw() * 100; o.y = ((r.top + A[1] * r.height) - A[1] * vh()) / vh() * 100;
      o.x = Math.round(o.x * 100) / 100; o.y = Math.round(o.y * 100) / 100; setLayout(id, o); syncPanel();
    }
    function place(id, left, top, w, hgt) {         // visual top-left -> offsets for the current anchor
      var A = ANCH[layoutOf(id).anchor];
      setLayout(id, { x: Math.round(((left + A[0] * w) - A[0] * vw()) / vw() * 10000) / 100, y: Math.round(((top + A[1] * hgt) - A[1] * vh()) / vh() * 10000) / 100 }, true);
    }
    function autoAnchor(id) {
      var r = HUD.rects()[id]; if (!r) return;
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      var col = cx < vw() / 3 ? "l" : cx > vw() * 2 / 3 ? "r" : "c", row = cy < vh() / 3 ? "t" : cy > vh() * 2 / 3 ? "b" : "m";
      var a = { tl: "tl", tc: "tc", tr: "tr", ml: "ml", mc: "c", mr: "mr", bl: "bl", bc: "bc", br: "br" }[row + col];
      if (a && a !== layoutOf(id).anchor) reanchor(id, a);
    }
    function hit(x, y) {
      var rs = HUD.rects(), best = null, ba = 1e12;
      for (var id in rs) { var r = rs[id]; if (x >= r.left - 3 && x <= r.right + 3 && y >= r.top - 3 && y <= r.bottom + 3) { var a = r.width * r.height; if (a < ba) { ba = a; best = id; } } }
      return best;
    }
    function snapAxis(pos, size, anchorF, limit, grid, g) {      // pos = visual left/top
      var gOn = grid, best = pos, bd = 9, guide = null;
      function t(c, gd) { var d = Math.abs(c - pos); if (d < bd) { bd = d; best = c; guide = gd; } }
      t(0, 0); t(limit - size, limit); t(limit / 2 - size / 2, limit / 2); t(10, null); t(limit - size - 10, null);
      if (guide === null && gOn) { var pt = pos + anchorF * size; pt = Math.round(pt / g) * g; best = pt - anchorF * size; }
      return { v: best, g: guide };
    }
    function down(e) {
      if (e.button !== 0) return;
      var id = hit(e.clientX, e.clientY);
      if (!id) { sel = null; buildPanel(); drawList(); return; }
      if (sel !== id) select(id);
      var r = HUD.rects()[id]; drag = { id: id, gx: e.clientX - r.left, gy: e.clientY - r.top, w: r.width, h: r.height, moved: false };
      try { bg.setPointerCapture(e.pointerId); } catch (x) {}
    }
    function move(e) {
      if (!drag) return;
      drag.moved = true;
      var left = e.clientX - drag.gx, top = e.clientY - drag.gy, A = ANCH[layoutOf(drag.id).anchor];
      var gOn = !!st.editor.grid && !e.altKey, g = clamp(num(st.editor.gridSize, 16), 2, 64);
      var sx = snapAxis(left, drag.w, A[0], vw(), gOn, g), sy = snapAxis(top, drag.h, A[1], vh(), gOn, g);
      guides = { x: sx.g, y: sy.g };
      place(drag.id, sx.v, sy.v, drag.w, drag.h); syncPanel();
    }
    function up() { if (!drag) return; var id = drag.id; drag = null; guides = null; if (st.editor.autoAnchor !== false) autoAnchor(id); emit(id, "layout", null); syncPanel(); }
    function nudge(dx, dy, big) {
      if (!sel) return; var r = HUD.rects()[sel]; if (!r) return;
      var s = big ? 10 : 1; place(sel, r.left + dx * s, r.top + dy * s, r.width, r.height); emit(sel, "layout", null); syncPanel();
    }
    function onKey(e) {
      if (!isOpen) return;
      var p = e.composedPath ? e.composedPath()[0] : e.target, inField = p && /^(INPUT|TEXTAREA|SELECT)$/.test(p.tagName || "") && sh.contains(p);
      if (captureCb) return;
      if (e.type === "keydown" && !inField) {
        if (e.code === "Escape") { close(); }
        else if (e.code === "ArrowLeft") nudge(-1, 0, e.shiftKey); else if (e.code === "ArrowRight") nudge(1, 0, e.shiftKey);
        else if (e.code === "ArrowUp") nudge(0, -1, e.shiftKey); else if (e.code === "ArrowDown") nudge(0, 1, e.shiftKey);
      }
      if (!inField || e.code === "Escape") { e.stopImmediatePropagation(); if (e.code && /^(Arrow|Tab|Space)/.test(e.code)) e.preventDefault(); }
    }
    function frame() {
      if (!isOpen) return;
      var rs = HUD.rects(), id;
      for (id in ols) if (!rs[id]) { ols[id].remove(); delete ols[id]; }
      for (id in rs) {
        var o = ols[id]; if (!o) { o = ols[id] = E("div", "ol"); o.appendChild(E("div", "tag", BY[id].name)); sh.insertBefore(o, bg.nextSibling); }
        var r = rs[id]; o.style.left = r.left + "px"; o.style.top = r.top + "px"; o.style.width = r.width + "px"; o.style.height = r.height + "px";
        o.className = "ol" + (id === sel ? " sel" : "") + (!BY[id]._run ? " off" : "");
      }
      gv.style.display = guides && guides.x != null ? "block" : "none"; if (guides && guides.x != null) { gv.style.left = guides.x + "px"; gv.style.top = "0"; gv.style.bottom = "0"; gv.style.width = "1px"; }
      gh.style.display = guides && guides.y != null ? "block" : "none"; if (guides && guides.y != null) { gh.style.top = guides.y + "px"; gh.style.left = "0"; gh.style.right = "0"; gh.style.height = "1px"; }
      var g = clamp(num(st.editor.gridSize, 16), 2, 64);
      bg.style.backgroundImage = st.editor.grid ? "linear-gradient(rgba(255,255,255,.09) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.09) 1px,transparent 1px)" : "none";
      bg.style.backgroundSize = g + "px " + g + "px";
      raf = requestAnimationFrame(frame);
    }
    /* ---------- dialogs ---------- */
    function dialog(title, text, actions) {
      if (dlg) dlg.remove(); dlg = E("div", "panel dlg"); dlg.appendChild(E("h3", "", title));
      var ta = E("textarea"); ta.value = text; ta.spellcheck = false; dlg.appendChild(ta);
      var row = E("div", "row"); actions(ta, row); row.appendChild(btn("Close", function () { dlg.remove(); dlg = null; })); dlg.appendChild(row);
      var msg = E("div", "muted"); msg.id = "msg"; dlg.appendChild(msg); sh.appendChild(dlg); return { msg: msg };
    }
    function openExport() {
      var d = dialog("Export layout", JSON.stringify(exportData(), null, 1), function (ta, row) {
        row.appendChild(btn("Copy", function () { ta.select(); try { document.execCommand("copy"); } catch (e) {} if (navigator.clipboard) navigator.clipboard.writeText(ta.value).catch(function () {}); }));
        row.appendChild(btn("Download .json", function () { var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([ta.value], { type: "application/json" })); a.download = "achClient-layout.json"; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000); }));
      });
    }
    function openImport() {
      var d = dialog("Import layout (paste JSON or choose a file)", "", function (ta, row) {
        var f = E("input"); f.type = "file"; f.accept = ".json,application/json"; f.addEventListener("change", function () { var fr = new FileReader(); fr.onload = function () { ta.value = String(fr.result); }; if (f.files[0]) fr.readAsText(f.files[0]); }); row.appendChild(f);
        row.appendChild(btn("Import", function () { try { var n = importData(ta.value); dlg.querySelector("#msg").textContent = "Imported " + n + " mod entries."; buildPanel(); drawList(); } catch (e) { dlg.querySelector("#msg").textContent = "Import failed: " + (e.message || e); } }));
      });
    }
    /* ---------- open / close ---------- */
    function open() {
      if (isOpen) return; isOpen = true; API.editorOpen = true;
      try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
      ensureHost(); HUD.setEdit(true);
      bg = E("div", "bg"); sh.appendChild(bg); gv = E("div", "gl"); gh = E("div", "gl"); sh.appendChild(gv); sh.appendChild(gh);
      bg.addEventListener("pointerdown", down); bg.addEventListener("pointermove", move); bg.addEventListener("pointerup", up); bg.addEventListener("pointercancel", up);
      var top = E("div", "panel top");
      top.appendChild(E("h3", "", "HUD Editor"));
      top.appendChild(checkRowInline("Grid", function () { return st.editor.grid !== false; }, function (v) { st.editor.grid = v; save(); }));
      top.appendChild(selectInline([4, 8, 16, 32, 64].map(String), function () { return String(st.editor.gridSize || 16); }, function (v) { st.editor.gridSize = num(v, 16); save(); }));
      top.appendChild(checkRowInline("Auto-anchor", function () { return st.editor.autoAnchor !== false; }, function (v) { st.editor.autoAnchor = v; save(); }));
      var ps = E("select"); Object.keys(PRESETS).forEach(function (n) { var o = E("option", "", n); o.value = n; ps.appendChild(o); }); ps.value = st.editor.preset && PRESETS[st.editor.preset] ? st.editor.preset : "Default";
      top.appendChild(ps); top.appendChild(btn("Apply preset", function () { applyPreset(ps.value); buildPanel(); drawList(); }));
      top.appendChild(btn("Reset all", function () { resetAllLayouts(); syncPanel(); })); top.appendChild(btn("Export", openExport)); top.appendChild(btn("Import", openImport));
      top.appendChild(btn("Panels", function () { panelsHidden = !panelsHidden; applyPanels(); })); top.appendChild(btn("Done", close)); sh.appendChild(top);
      listEl = E("div", "panel list"); listEl.appendChild(E("h3", "", "Widgets")); sh.appendChild(listEl);
      var hint = E("div", "muted", "Drag a widget to move it \u00b7 arrows nudge (Shift = 10px) \u00b7 Alt = no grid snap \u00b7 Esc / tap Right Shift = done");
      hint.style.cssText = "position:fixed;left:50%;bottom:8px;transform:translateX(-50%);color:#ddd;background:#000a;padding:3px 8px;pointer-events:none"; sh.appendChild(hint);
      window.addEventListener("keydown", onKey, true); window.addEventListener("keyup", onKey, true);
      select(sel && BY[sel] ? sel : (hudIds().filter(isOn)[0] || hudIds()[0])); raf = requestAnimationFrame(frame);
      emit("*", "editor", true);
    }
    function checkRowInline(label, get, set) { var w = E("label", "muted", label), c = E("input"); c.type = "checkbox"; c.checked = !!get(); c.addEventListener("change", function () { set(c.checked); }); w.insertBefore(c, w.firstChild); w.style.cssText = "display:flex;gap:4px;align-items:center;color:#ddd"; return w; }
    function selectInline(ch, get, set) { var s = E("select"); ch.forEach(function (c) { var o = E("option", "", c + "px"); o.value = c; s.appendChild(o); }); s.value = get(); s.addEventListener("change", function () { set(s.value); }); return s; }
    function close() {
      if (!isOpen) return; isOpen = false; API.editorOpen = false; cancelAnimationFrame(raf); drag = null;
      window.removeEventListener("keydown", onKey, true); window.removeEventListener("keyup", onKey, true);
      if (host) { host.remove(); host = null; sh = null; } ols = {}; panelEl = null; listEl = null; dlg = null;
      HUD.setEdit(false); saveNow(); emit("*", "editor", false);
    }
    return { open: open, close: close, toggle: function () { isOpen ? close() : open(); }, isOpen: function () { return isOpen; }, select: select };
  })();

  /* ================================================================= PUBLIC API */
  var API = {
    __v: 1, version: "1.0", editorOpen: false, lastShot: null,
    defs: function () {
      return MODS.map(function (m) {
        return { id: m.id, name: m.name, desc: m.desc, group: m.group, needs: m.needs, core: !!m.core, hud: !!m.hud, options: copy(m.options) };
      });
    },
    get: function (id, key) { if (!BY[id]) return undefined; if (key === "on") return isOn(id); return getOpt(id, key); },
    set: function (id, key, val) {
      var m = BY[id]; if (!m) return false;
      if (key === "on") {
        if (m.core) return false;
        modOpts(id).on = !!val; save(); supervise(); HUD.sync(); emit(id, "on", !!val); return true;
      }
      var o = m.options.filter(function (x) { return x.key === key; })[0]; if (!o) return false;
      var v = coerce(o, val); modOpts(id).opt[key] = v; save();
      TICKS.forEach(function (t) { t.last = 0; }); emit(id, key, v); return true;
    },
    isOn: isOn,
    toggle: function (id) { var m = BY[id]; if (!m || m.core) return isOn(id); API.set(id, "on", !isOn(id)); return isOn(id); },
    onChange: function (cb) { if (typeof cb !== "function") return function () {}; listeners.push(cb); return function () { var i = listeners.indexOf(cb); if (i >= 0) listeners.splice(i, 1); }; },
    openEditor: function () { EDITOR.open(); }, closeEditor: function () { EDITOR.close(); }, toggleEditor: function () { EDITOR.toggle(); }, isEditorOpen: function () { return EDITOR.isOpen(); },
    /* layout */
    getLayout: function (id) { return BY[id] && BY[id].hud ? layoutOf(id) : null; },
    getDefaultLayout: function (id) { return BY[id] && BY[id].hud ? defaultLayoutOf(id) : null; },
    setLayout: function (id, patch) { return setLayout(id, patch); },
    resetLayout: resetLayout, resetAll: resetAllLayouts,
    presets: function () { return Object.keys(PRESETS); }, applyPreset: applyPreset,
    exportLayout: function () { return JSON.stringify(exportData(), null, 1); }, importLayout: importData,
    /* info */
    status: function (id) { var m = BY[id]; if (!m) return null; if (!m._run) return { state: isOn(id) ? (m.needs === "modapi" && !GA.api() ? "waiting" : "starting") : "off", msg: m.needs === "modapi" && !GA.api() ? "needs the ModAPI client" : "" }; return copy(m._st || { state: "ok", msg: "" }); },
    hasModAPI: function () { return !!GA.api(); },
    hasWebGLHook: function () { return !!(GL && GL.stats && GL.stats.installed); },
    fonts: function () { return Object.keys(FONTS).map(function (k) { return { id: k, label: FONTS[k].label }; }); },
    screenshot: takeShot, captureKey: captureKey, toast: toast,
    reset: function () { MODS.forEach(function (m) { if (m._run) stopMod(m); }); st.mods = {}; st.hud = {}; st.editor = {}; saveNow(); supervise(); HUD.sync(); emit("*", "reset", true); },
    _dbg: { GA: GA, OVR: OVR, FX: FX, Z: Z, TG: TG, st: st, BY: BY, HUD: HUD, layoutOf: layoutOf, pingNow: pingNow, hookMethod: hookMethod, FLAGS: FLAGS, frames: function () { return frames; } }
  };
  window.achClient = API;

  /* one-time import of the old built-in client mods (achMods.v2 / v3) */
  function migrate() {
    if (!st.__fresh) return;
    var d = null;
    ["achMods.v3", "achMods.v2"].some(function (k) {
      try { var o = JSON.parse(localStorage.getItem(k) || "null"); if (!o) return false; d = o.clientMods && typeof o.clientMods === "object" ? o.clientMods : (o.on ? o : null); return !!d; } catch (e) { return false; }
    });
    if (!d || !isObj(d.on)) return;
    var map = { fps: "fps", cps: "cps", keys: "keystrokes", clock: "clock", zoom: "zoom", bright: "fullbright", vibrance: "vibrance", cinema: "cinema" };
    for (var k in d.on) { var id = map[k]; if (!id || !BY[id]) continue; var s = modOpts(id); s.on = !!d.on[k]; }
    var op = isObj(d.opt) ? d.opt : {};
    if (isFinite(op.zoom)) modOpts("zoom").opt.factor = clamp(+op.zoom, 1.2, 40);
    if (isFinite(op.vibrance)) modOpts("vibrance").opt.sat = clamp(Math.round(op.vibrance * 100), 0, 300);
    st.editor.migrated = "achMods";
    save();
  }

  function init() {
    migrate(); installKeys(); installTrackers();
    booted = true;
    if (RAFS.length && !rafOn) { rafOn = true; rawRaf(frameLoop); }
    if (TICKS.length && !IV) IV = setInterval(runTicks, 50);
    setInterval(function () {
      supervise();
      var need = !HUD.host() || !HUD.host().isConnected;
      if (!need) for (var i = 0; i < MODS.length; i++) { var m = MODS[i]; if (m.hud && m._run && layoutOf(m.id).vis && !HUD.wraps[m.id]) { need = true; break; } }
      if (need) HUD.sync();
    }, 500);
    supervise();
    function bye() { zoomEnd(); try { OVR.releaseAll(); } catch (e) {} saveNow(); }
    window.addEventListener("pagehide", bye); window.addEventListener("beforeunload", bye);
    document.addEventListener("visibilitychange", function () { if (document.hidden) zoomEnd(); });
  }
  init();
})();
