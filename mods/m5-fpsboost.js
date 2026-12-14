/* m5-fpsboost: FPS Boost (Arcade Campus M5, ModAPI / EaglerForgeInjector 2.7.x, EaglercraftX 1.8.8 + Eaglercraft 1.12.2) - client side only.
 * Makes the game run as fast as it can on weak computers (school Chromebooks):
 *   - performance profile for the video settings: Fast graphics, no smooth lighting, no clouds, no FXAA, no shaders,
 *     no dynamic lights, fewer particles, no entity shadows, no OptiFine-style extras (better grass, connected textures,
 *     custom sky), render distance capped
 *   - adaptive render distance: when FPS stays under the target the render distance steps down, and back up again
 *     (never above your own setting or the profile's cap) once FPS has been comfortably above the target for a while
 *   - entity culling: mobs, items, arrows... further than N blocks are not drawn (players always are)
 *   - tile-entity culling: chests, signs, banners, skulls... further than N blocks are not drawn
 *   - render scale: draws the game at fewer pixels and lets the browser stretch it (shared with the FPS Boost client mod)
 * Settings you change yourself in Video Settings while the boost is on are respected (the boost stops touching them),
 * and everything goes back to your own values when you turn it off.
 *   /fpsboost                          status
 *   /fpsboost <balanced|max|potato>    pick a profile           /fpsboost off   back to your own settings
 *   /fpsboost adaptive <on|off>        /fpsboost target <20-240>   FPS to aim for
 *   /fpsboost entities <8-256>         entity / tile-entity draw distance in blocks
 *   /fpsboost scale <25-100>           render scale in % (needs the page's client mods)
 * Settings are saved in this browser (localStorage "m5.fpsboost").
 */
(function M5FpsBoostMod() {
  try {
    ModAPI.meta.title("FPS Boost");
    ModAPI.meta.version("1.0.0");
    ModAPI.meta.description("Faster video settings, adaptive render distance, entity culling. /fpsboost");
    ModAPI.meta.credits("By Arcade Campus");
  } catch (e) { }
  if (window.__achFpsBoostWorld) return; // loaded twice
  window.__achFpsBoostWorld = true;

  // ---- M2 client helper (runs in the page): mod registry + client-side part of /modhelp. Idempotent. ----
  function M2Client(owner, title, lines, hasServer) {
    var W = window, C = W.__m2Client;
    if (!C) {
      C = W.__m2Client = { help: {}, mods: {}, hasServer: false };
      ModAPI.addEventListener("sendchatmessage", function (ev) {
        try {
          var m = String(ev.message || "").trim().toLowerCase();
          if (!/^\/(modhelp|arcadehelp)(\s|$)/.test(m)) return;
          var want = m.split(/\s+/)[1] || "";
          var ids = Object.keys(C.help).sort().filter(function (k) { return !want || k.indexOf(want) >= 0 || C.help[k].title.toLowerCase().indexOf(want) >= 0; });
          if (!ids.length) { if (!C.hasServer) { ev.preventDefault = true; ModAPI.displayToChat({ msg: "§cNo client mod matches '" + want + "'." }); } return; }
          var show = function () {
            ModAPI.displayToChat({ msg: "§b§l== Client-side commands ==" });
            ids.forEach(function (k) {
              var h = C.help[k];
              ModAPI.displayToChat({ msg: "§6" + h.title + ": " + h.lines.map(function (l) { return "§e" + l[0] + " §7" + l[1]; }).join("§8 | ") });
            });
          };
          if (!C.hasServer) { ev.preventDefault = true; show(); }
          else setTimeout(show, 450);
        } catch (e) { }
      });
    }
    if (hasServer) C.hasServer = true;
    C.mods[owner] = true;
    if (lines && lines.length) C.help[owner] = { title: title, lines: lines };
    return C;
  }
  M2Client("m5-fpsboost", "FPS Boost", [["/fpsboost", "status"], ["/fpsboost <balanced|max|potato|off>", "profile"],
    ["/fpsboost adaptive <on|off>", "auto render distance"], ["/fpsboost target <fps>", "FPS to aim for"],
    ["/fpsboost entities <blocks>", "entity draw distance"], ["/fpsboost scale <25-100>", "render scale %"]], false);

  var V12 = !!ModAPI.is_1_12;
  var LS = "m5.fpsboost";

  /* ---------------------------------------------------------------- profiles */
  // value per settings field; fields a build does not have are skipped. rd = render distance cap (chunks).
  var PROFILES = {
    balanced: { rd: 8, minRd: 3, target: 45, ent: 64, tile: 48,
      set: { fancyGraphics: 0, ambientOcclusion: 0, clouds: 0, fxaa: 2, shaders: 0, enableDynamicLights: 0, particleSetting: 1,
        entityShadows: 0, field_181151_V: 0, betterGrassOF: 0, connectedTexturesOF: 0, customSkyOF: 0 } },
    max: { rd: 6, minRd: 2, target: 55, ent: 40, tile: 32,
      set: { fancyGraphics: 0, ambientOcclusion: 0, clouds: 0, fxaa: 2, shaders: 0, enableDynamicLights: 0, particleSetting: 2,
        entityShadows: 0, field_181151_V: 0, betterGrassOF: 0, connectedTexturesOF: 0, customSkyOF: 0, customItemsOF: 0 } },
    potato: { rd: 4, minRd: 2, target: 60, ent: 24, tile: 16,
      set: { fancyGraphics: 0, ambientOcclusion: 0, clouds: 0, fxaa: 2, shaders: 0, enableDynamicLights: 0, particleSetting: 2,
        entityShadows: 0, field_181151_V: 0, betterGrassOF: 0, connectedTexturesOF: 0, customSkyOF: 0, customItemsOF: 0 } }
  };
  // a change to one of these needs the chunk renderers rebuilt (leaves / block models / lighting)
  var REBUILD = { fancyGraphics: 1, ambientOcclusion: 1, betterGrassOF: 1, connectedTexturesOF: 1 };

  var cfg = { profile: "balanced", adaptive: true, target: 0, ent: 0, welcomed: false };
  try { var sv = JSON.parse(localStorage.getItem(LS) || "null"); if (sv && typeof sv === "object") for (var k in cfg) if (typeof sv[k] === typeof cfg[k]) cfg[k] = sv[k]; } catch (e) { }
  if (cfg.profile !== "off" && !PROFILES[cfg.profile]) cfg.profile = "balanced";
  function save() { try { localStorage.setItem(LS, JSON.stringify(cfg)); } catch (e) { } }
  function P() { return PROFILES[cfg.profile] || null; }
  function target() { var p = P(); return cfg.target > 0 ? cfg.target : (p ? p.target : 45); }
  function entDist() { var p = P(); return cfg.ent > 0 ? cfg.ent : (p ? p.ent : 0); }
  function tileDist() { var p = P(); return cfg.ent > 0 ? Math.min(cfg.ent, 64) : (p ? p.tile : 0); }
  function say(msg) { try { ModAPI.displayToChat({ msg: "§b[FPS Boost] §r" + msg }); } catch (e) { } }

  /* ---------------------------------------------------------------- raw game access */
  function mcRaw() { try { return ModAPI.mc && ModAPI.mc.getRef ? ModAPI.mc.getRef() : null; } catch (e) { return null; } }
  var SKEY = null;
  function gs() { // raw GameSettings
    try { var s = ModAPI.settings; return s && s.getRef ? s.getRef() : null; } catch (e) { return null; }
  }
  var KEYS = {};
  function key(obj, name) { // "$name" or "$name<digits>"
    if (name in KEYS) return KEYS[name];
    var k = null;
    if (obj) {
      if (("$" + name) in obj) k = "$" + name;
      else { var re = new RegExp("^\\$" + name + "\\d+$"); k = Object.keys(obj).filter(function (x) { return re.test(x); }).sort(function (a, b) { return a.length - b.length; })[0] || null; }
      KEYS[name] = k;
    }
    return k;
  }
  function num(v) { return typeof v === "boolean" ? (v ? 1 : 0) : +v; }

  /* ---------------------------------------------------------------- settings ownership
   * own[field] = {orig, last}. Each pass: if the game's value differs from what we wrote last, the player changed it
   * (Video Settings): the field becomes theirs (we stop touching it, and do not restore it later). */
  var own = {}, userTouched = {}, needRebuild = false;
  function want(field, val) {
    var s = gs(); if (!s || userTouched[field]) return;
    var k = key(s, field); if (!k) return;
    var cur = num(s[k]), o = own[field];
    if (o && cur !== o.last) { userTouched[field] = true; delete own[field]; return; }
    if (!o) o = own[field] = { orig: cur, last: cur, k: k };
    if (cur !== val) { s[k] = typeof s[k] === "boolean" ? !!val : val; o.last = val; if (REBUILD[field]) needRebuild = true; }
  }
  function releaseAll() {
    var s = gs();
    Object.keys(own).forEach(function (f) {
      var o = own[f];
      try { if (s && num(s[o.k]) === o.last && o.orig !== o.last) { s[o.k] = typeof s[o.k] === "boolean" ? !!o.orig : o.orig; if (REBUILD[f]) needRebuild = true; } } catch (e) { }
    });
    own = {}; userTouched = {};
    releaseRd();
    rebuild();
  }
  // Make the chunk renderers rebuild on the game's own next frame: RenderGlobal.setupTerrain calls loadRenderers() when
  // its cached render distance differs from the settings one (safe: runs on the game thread, no async call from here).
  function rebuild() {
    if (!needRebuild) return;
    try {
      var mc = mcRaw(), rg = mc && mc[key(mc, "renderGlobal")];
      var k = rg && (("$renderDistanceChunks0" in rg) ? "$renderDistanceChunks0" : Object.keys(rg).filter(function (x) { return /^\$renderDistanceChunks\d*$/.test(x); })[0]);
      if (k) { rg[k] = -1; needRebuild = false; }
    } catch (e) { }
  }

  /* ---------------------------------------------------------------- render distance (cap + adaptive) */
  var RD = { user: null, last: null, cur: null, low: 0, high: 0, cool: 0 };
  function rdField() { var s = gs(); return s ? key(s, "renderDistanceChunks") : null; }
  function applyRd(fps) {
    var s = gs(), k = rdField(), p = P(); if (!s || !k || !p) return;
    var cur = s[k] | 0;
    if (RD.last == null || cur !== RD.last) { RD.user = cur; RD.cur = Math.min(cur, p.rd); RD.low = RD.high = 0; } // player picked a new distance
    var cap = Math.min(RD.user, p.rd), lo = Math.min(p.minRd, cap);
    if (RD.cur == null || RD.cur > cap) RD.cur = cap;
    if (cfg.adaptive && fps > 0 && RD.cool <= 0) {
      var t = target();
      if (fps < t) { RD.low++; RD.high = 0; } else if (fps >= Math.min(t + 15, t * 1.3)) { RD.high++; RD.low = 0; } else { RD.low = 0; RD.high = 0; }
      if (RD.low >= 3 && RD.cur > lo) { RD.cur--; RD.low = 0; RD.cool = 5; }
      else if (RD.high >= 15 && RD.cur < cap) { RD.cur++; RD.high = 0; RD.cool = 8; }
    } else if (!cfg.adaptive) RD.cur = cap;
    if (RD.cool > 0) RD.cool--;
    if (cur !== RD.cur) s[k] = RD.cur;
    RD.last = RD.cur;
  }
  function releaseRd() {
    var s = gs(), k = rdField();
    if (s && k && RD.user != null && (s[k] | 0) === RD.last) s[k] = RD.user;
    RD.user = RD.last = RD.cur = null;
  }

  /* ---------------------------------------------------------------- culling hooks */
  var H = ModAPI.hooks.methods, PLAYER = null, isPlayerC = typeof WeakMap === "function" ? new WeakMap() : null;
  function isPlayer(raw) {
    var c = raw && raw.constructor; if (!c) return false;
    var v = isPlayerC && isPlayerC.get(c);
    if (v === undefined) {
      try { PLAYER = PLAYER || ModAPI.reflect.getClassById("net.minecraft.entity.player.EntityPlayer"); v = !!(PLAYER && PLAYER.instanceOf(raw)); } catch (e) { v = true; }
      if (isPlayerC) isPlayerC.set(c, v);
    }
    return v;
  }
  var PX = null, PY = null, PZ = null, culled = 0;
  (function () {
    var N = "nmcre_RenderManager_shouldRender", orig = H[N];
    if (typeof orig !== "function") return;
    H[N] = function ($this, e, cam, cx, cy, cz) {
      var d = P() ? entDist() : 0;
      if (d > 0 && e) {
        if (!PX) { PX = key(e, "posX"); PY = key(e, "posY"); PZ = key(e, "posZ"); }
        if (PX) {
          var dx = e[PX] - cx, dy = e[PY] - cy, dz = e[PZ] - cz;
          if (dx * dx + dy * dy + dz * dz > d * d && !isPlayer(e)) { culled++; return 0; }
        }
      }
      return orig.apply(this, arguments);
    };
  })();
  var TE = { ex: null, pos: null, bx: null, by: null, bz: null };
  (function () {
    var N = "nmcrt_TileEntityRendererDispatcher_renderTileEntity", orig = H[N];
    if (typeof orig !== "function") return;
    H[N] = function ($this, te) {
      var d = P() ? tileDist() : 0;
      if (d > 0 && te && $this) {
        try {
          if (!TE.ex) { TE.ex = key($this, "entityX"); TE.ey = key($this, "entityY"); TE.ez = key($this, "entityZ"); }
          if (!TE.pos) TE.pos = key(te, "pos");
          var p = TE.pos && te[TE.pos];
          if (p && TE.ex) {
            if (!TE.bx) { TE.bx = key(p, "x"); TE.by = key(p, "y"); TE.bz = key(p, "z"); }
            var dx = p[TE.bx] + 0.5 - $this[TE.ex], dy = p[TE.by] + 0.5 - $this[TE.ey], dz = p[TE.bz] + 0.5 - $this[TE.ez];
            if (dx * dx + dy * dy + dz * dz > d * d) return;
          }
        } catch (e) { }
      }
      return orig.apply(this, arguments);
    };
  })();

  /* ---------------------------------------------------------------- render scale (shared with the client mod) */
  function client() { return window.achClient && window.achClient.set ? window.achClient : null; }
  function scaleText() {
    var c = client(); if (!c) return "n/a";
    return c.isOn("fpsboost") ? Math.round(c.get("fpsboost", "scale")) + "%" : "100% (client mod off)";
  }

  /* ---------------------------------------------------------------- main loop (1 Hz, + a fast first pass) */
  function fpsNow() { try { var f = H.nmc_Minecraft_getDebugFPS; return f ? (f() | 0) : 0; } catch (e) { return 0; } }
  var lastFps = 0;
  function pass() {
    var p = P(), mc = mcRaw();
    if (!mc || !gs()) return;
    if (!p) return;
    for (var f in p.set) want(f, p.set[f]);
    var inWorld = false; try { inWorld = !!mc[key(mc, "theWorld") || key(mc, "world")]; } catch (e) { }
    lastFps = fpsNow();
    applyRd(inWorld ? lastFps : 0);
    rebuild();
    if (inWorld && !cfg.welcomed) { cfg.welcomed = true; save(); say("§aOn§r (" + cfg.profile + "). §e/fpsboost§r for options, §e/fpsboost potato§r if it is still slow."); }
  }
  setInterval(function () { try { pass(); } catch (e) { } }, 1000);
  try { pass(); } catch (e) { }

  /* ---------------------------------------------------------------- command */
  function status() {
    var p = P(), s = gs(), k = rdField();
    if (!p) return say("§cOff§r - your own video settings. §e/fpsboost balanced|max|potato§r to turn it on.");
    say("Profile §a" + cfg.profile + "§r, FPS §e" + fpsNow() + "§r (target " + target() + ")");
    say("Render distance §e" + (s && k ? s[k] : "?") + "§r (cap " + Math.min(p.rd, RD.user || p.rd) + ", adaptive " + (cfg.adaptive ? "§aon" : "§coff") + "§r)");
    say("Entities drawn within §e" + entDist() + "§r blocks, tile entities §e" + tileDist() + "§r, render scale §e" + scaleText());
    var mine = Object.keys(userTouched);
    if (mine.length) say("§7Left alone (you changed them): " + mine.join(", "));
  }
  ModAPI.addEventListener("sendchatmessage", function (ev) {
    try {
      var m = String(ev.message || "").trim().toLowerCase();
      if (m !== "/fpsboost" && m.indexOf("/fpsboost ") !== 0) return;
      ev.preventDefault = true;
      var a = m.split(/\s+/).slice(1), c = a[0] || "";
      if (!c || c === "status") return status();
      if (PROFILES[c]) {
        if (cfg.profile !== c) { releaseAll(); cfg.profile = c; save(); pass(); }
        say("Profile §a" + c + "§r: render distance up to " + PROFILES[c].rd + ", entities within " + entDist() + " blocks.");
        return;
      }
      if (c === "off") { releaseAll(); cfg.profile = "off"; save(); say("§cOff§r: your own video settings are back."); return; }
      if (c === "adaptive") {
        var v = a[1] === "on" ? true : a[1] === "off" ? false : !cfg.adaptive;
        cfg.adaptive = v; save(); if (!v) RD.cur = null; say("Adaptive render distance " + (v ? "§aon" : "§coff")); return;
      }
      if (c === "target") {
        var t = parseInt(a[1], 10);
        if (!(t >= 20 && t <= 240)) return say("§cUsage: /fpsboost target <20-240>");
        cfg.target = t; save(); say("Target FPS §e" + t); return;
      }
      if (c === "entities") {
        var d = parseInt(a[1], 10);
        if (!(d >= 8 && d <= 256)) return say("§cUsage: /fpsboost entities <8-256>");
        cfg.ent = d; save(); say("Entities drawn within §e" + d + "§r blocks"); return;
      }
      if (c === "scale") {
        var sc = parseInt(a[1], 10), cl = client();
        if (!cl) return say("§cRender scale needs the page's client mods (Mods > Client).");
        if (!(sc >= 25 && sc <= 100)) return say("§cUsage: /fpsboost scale <25-100>  §7(now " + scaleText() + ")");
        cl.set("fpsboost", "scale", sc); if (!cl.isOn("fpsboost")) cl.set("fpsboost", "on", true);
        say("Render scale §e" + sc + "%"); return;
      }
      say("§cUsage: /fpsboost [balanced|max|potato|off|adaptive on|off|target <fps>|entities <blocks>|scale <25-100>]");
    } catch (e) { console.error("[m5-fpsboost] cmd", e); }
  });
  console.log("[m5-fpsboost] loaded (" + (V12 ? "1.12.2" : "1.8.8") + "), profile " + cfg.profile);
})();
