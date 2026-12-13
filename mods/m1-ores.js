/* m1-ores: Tin, Copper, Silver, Sapphire ores (+ Ruby Ore from blocks-pack if loaded) with REAL world generation,
 * ingots/nuggets/gem, storage blocks, smelting + compacting recipes.
 * World gen: server worker hook on BiomeDecorator.generateOres -> genStandardOre1 with WorldGenMinable (vanilla ore pipeline), so ores
 * appear in every NEWLY generated chunk (already-generated chunks are untouched).
 */
(function M1OresMod() {
  try {
    ModAPI.meta.title("M1 Ores");
    ModAPI.meta.version("1.0.0");
    ModAPI.meta.description("Tin, Copper, Silver, Sapphire ores that generate in new chunks + ingots, nuggets, gems, storage blocks.");
    ModAPI.meta.credits("By Arcade Campus");
  } catch (e) { }


  // ---- ArcadeCommon (client side helper, inlined into every pack) ----
  var ArcadeCommon = globalThis.__ArcadeCommon || (globalThis.__ArcadeCommon = (function () {
    var AC = {};
    AC.prng = function (seed) {
      var s = (seed >>> 0) || 1;
      return function () { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
    };
    AC.hash = function (str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
    // paint(px, rnd, w, h): px(x,y,r,g,b[,a]) ; returns PNG data URL
    AC.tex = function (name, paint, w, h) {
      w = w || 16; h = h || 16;
      var c = document.createElement("canvas"); c.width = w; c.height = h;
      var ctx = c.getContext("2d"); var img = ctx.createImageData(w, h);
      function px(X, Y, r, g, b, a) {
        X = Math.floor(X); Y = Math.floor(Y);
        if (X < 0 || Y < 0 || X >= w || Y >= h) return;
        var i = (Y * w + X) * 4;
        img.data[i] = Math.max(0, Math.min(255, r)); img.data[i + 1] = Math.max(0, Math.min(255, g));
        img.data[i + 2] = Math.max(0, Math.min(255, b)); img.data[i + 3] = (a == null ? 255 : a);
      }
      paint(px, AC.prng(AC.hash(name)), w, h);
      ctx.putImageData(img, 0, 0);
      return c.toDataURL("image/png");
    };

    // ---- ArcadeTex: PNG-first texture loader (see lib/tex-loader.js; identical logic, inlined so every pack works alone) ----
    if (!globalThis.ArcadeTex) {
      var AT = globalThis.ArcadeTex = { loaded: [], fallback: [] };
      AT.base = function () {
        var u = AC.libUrl();
        return u ? u.replace(/lib\/AsyncSink\.js(\?.*)?$/, "") : null; // .../mods/
      };
      AT.fetchPng = async function (url) {
        var r = await fetch(url, { cache: "no-cache" });
        if (!r.ok) return null;
        var buf = await r.arrayBuffer(), b = new Uint8Array(buf);
        if (b.length < 8 || b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4E || b[3] !== 0x47) return null; // not a PNG (e.g. SPA 200 html)
        return new Blob([buf], { type: "image/png" });
      };
      // load(modId, fileName, canvasFallbackFn[, w, h]) -> Promise<dataURL>; PNG is resampled to w x h (default 16x16)
      AT.load = async function (modId, file, fallback, w, h) {
        w = w || 16; h = h || w;
        var base = AT.base();
        if (base) {
          try {
            var blob = await AT.fetchPng(base + "tex/" + modId + "/" + file);
            if (blob) {
              var bmp = await createImageBitmap(blob);
              var c = document.createElement("canvas"); c.width = w; c.height = h;
              var ctx = c.getContext("2d"); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
              ctx.clearRect(0, 0, w, h); ctx.drawImage(bmp, 0, 0, w, h);
              AT.loaded.push(modId + "/" + file);
              return c.toDataURL("image/png");
            }
          } catch (e) { console.warn("[ArcadeTex] could not use " + modId + "/" + file + ", using fallback", e); }
        }
        AT.fallback.push(modId + "/" + file);
        return typeof fallback === "function" ? fallback() : fallback;
      };
    }
    AC.png = function (modId, file, fallback, w, h) { return globalThis.ArcadeTex.load(modId, file, fallback, w, h); };
    AC.urlList = function () {
      var urls = [];
      try { new URLSearchParams(location.search).getAll("mod").forEach(function (u) { urls.push(u); }); } catch (e) { }
      try { (eaglercraftXOpts.Mods || []).forEach(function (u) { urls.push(u); }); } catch (e) { }
      try { if (document.currentScript && document.currentScript.src) urls.push(document.currentScript.src); } catch (e) { }
      return urls.filter(function (u) { return typeof u === "string" && !/^(data|blob):/.test(u); });
    };
    AC.libUrl = function () {
      if (window.ARCADE_MODS_BASE) return window.ARCADE_MODS_BASE.replace(/\/?$/, "/") + "lib/AsyncSink.js";
      var urls = AC.urlList(), i, u;
      for (i = 0; i < urls.length; i++) { u = urls[i]; if (/\/lib\/AsyncSink\.js(\?|#|$)/.test(u)) return u; }
      for (i = 0; i < urls.length; i++) { u = urls[i]; var mm = u.match(/^(.*\/lib\/)tex-loader\.js(\?|#|$)/); if (mm) return mm[1] + "AsyncSink.js"; }
      for (i = 0; i < urls.length; i++) {
        u = urls[i];
        if (/^https?:|^\//.test(u)) { var m = u.match(/^(.*\/)(?:lib\/)?[^\/]*\.js(?:[?#].*)?$/); if (m) return m[1] + "lib/AsyncSink.js"; }
      }
      return null;
    };
    var sinkTimer = null;
    AC.onSink = function (cb) {
      var fired = false;
      function go() { if (fired) return; fired = true; try { var r = cb(); if (r && r.catch) r.catch(function (e) { console.error("[arcade] asset setup failed", e); }); } catch (e) { console.error("[arcade] asset setup failed", e); } }
      if (globalThis.AsyncSink) { go(); return; }
      ModAPI.addEventListener("lib:asyncsink", go);
      if (!sinkTimer && !AC.urlList().some(function (u) { return /AsyncSink\.js(\?|#|$)/.test(u); })) {
        sinkTimer = setTimeout(function () {
          if (globalThis.AsyncSink) return;
          var u = AC.libUrl();
          if (!u) { console.warn("[arcade] AsyncSink not loaded and lib URL unknown; textures disabled"); return; }
          var s = document.createElement("script"); s.src = u; document.head.appendChild(s);
        }, 1500);
      }
    };
    // Enable the AsyncSinkLib resource pack in memory and reload resources once (debounced across all packs).
    AC._lastRM = { t: 0, packs: "" }; AC._lastAtlas = 0;
    (function () {
      var oi = console.info;
      console.info = function () {
        try {
          var m = String(arguments[0]);
          var r = m.match(/Reloading ResourceManager: (.*)$/);
          if (r) AC._lastRM = { t: Date.now(), packs: r[1] };
          else if (/textures-atlas/.test(m)) AC._lastAtlas = Date.now();
        } catch (e) { }
        return oi.apply(this, arguments);
      };
    })();
    var refreshTimer = null, refreshRunning = false;
    AC.requestRefresh = function () {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(function run() {
        refreshTimer = null;
        if (refreshRunning) { refreshTimer = setTimeout(run, 1000); return; }
        refreshRunning = true;
        AC.doRefresh().then(function () { refreshRunning = false; }, function (e) { refreshRunning = false; console.error("[arcade] resource refresh failed", e); });
      }, 1200);
    };
    AC.doRefresh = async function () {
      var repo = ModAPI.mc.mcResourcePackRepository;
      var upd = ModAPI.hooks.methods[ModAPI.util.getMethodFromPackage("net.minecraft.client.resources.ResourcePackRepository", "updateRepositoryEntriesAll")];
      var setRepos = ModAPI.hooks.methods[ModAPI.util.getMethodFromPackage("net.minecraft.client.resources.ResourcePackRepository", "setRepositories")];
      var all = null, allIdx = -1, i, k;
      for (k = 0; k < 20 && !all; k++) {
        await ModAPI.promisify(upd)(repo.getRef());
        for (i = 0; i < repo.repositoryEntriesAll.size(); i++) {
          var e = repo.repositoryEntriesAll.get(i);
          var nm = ModAPI.util.ustr(e.reResourcePack.resourcePackFile.getRef());
          if (nm === "AsyncSinkLib") { all = e; allIdx = i; break; }
        }
        if (!all) await new Promise(function (r) { setTimeout(r, 500); });
      }
      if (!all) { console.warn("[arcade] AsyncSinkLib resource pack not found; textures will be missing"); return; }
      var already = false;
      for (i = 0; i < repo.repositoryEntries.size(); i++) {
        var ee = repo.repositoryEntries.get(i);
        if (ModAPI.util.ustr(ee.reResourcePack.resourcePackFile.getRef()) === "AsyncSinkLib") already = true;
      }
      if (!already) {
        var list = ModAPI.reflect.getClassById("java.util.ArrayList").constructors[0]();
        var rawCur = repo.getRef().$repositoryEntries;
        for (i = 0; i < rawCur.$size(); i++) list.$add(rawCur.$get(i));
        list.$add(repo.getRef().$repositoryEntriesAll.$get(allIdx));
        setRepos(repo.getRef(), list);
      }
      for (k = 0; k < 240 && !(ModAPI.mc.renderItem && ModAPI.mc.currentScreen && Date.now() - AC._lastRM.t > 4000 && Date.now() - AC._lastAtlas > 4000); k++) await new Promise(function (r) { setTimeout(r, 500); });
      try { ModAPI.mc.renderItem.itemModelMesher.simpleShapesCache.clear(); } catch (e) { }
      // while the async reload is in flight the render loop must not tick texture animations (null frame data crash)
      if (!AC._animHooked) {
        AC._animHooked = true;
        (ModAPI.is_1_12 ? ["updateAnimations", "tick"] : ["updateAnimations"]).forEach(function (mn) {
          var uaName = ModAPI.util.getMethodFromPackage("net.minecraft.client.renderer.texture.TextureMap", mn);
          var uaOrig = ModAPI.hooks.methods[uaName];
          if (ModAPI.is_1_12 && typeof uaOrig !== "function") return;
          ModAPI.hooks.methods[uaName] = function () { if (AC._reloading) return; return uaOrig.apply(this, arguments); };
        });
      }
      AC._reloading = true;
      try { await ModAPI.promisify(ModAPI.mc.refreshResources)(); } finally { AC._reloading = false; }
      await new Promise(function (r) { setTimeout(r, 1500); });
      if (!/AsyncSinkLib/.test(AC._lastRM.packs) && (AC._tries = (AC._tries || 0) + 1) < 4) {
        console.warn("[arcade] reload did not keep AsyncSinkLib (" + AC._lastRM.packs + "), retrying");
        return AC.doRefresh();
      }
      ModAPI.events.callEvent("custom:asyncsink_reloaded", {});
      ModAPI.events.callEvent("lib:asyncsink:registeritems", ModAPI.mc.renderItem);
      try { // AsyncSink nags about enabling its pack; we enabled it programmatically
        document.querySelectorAll("span").forEach(function (sp) { if (/enable the AsyncSink resource pack/.test(sp.innerText || "")) sp.remove(); });
      } catch (e) { }
      console.log("[arcade] resources reloaded with AsyncSinkLib enabled");
    };
    AC.put = async function (path, dataUrlOrString) {
      var data = dataUrlOrString;
      if (typeof data === "string" && data.indexOf("data:") === 0) data = await (await fetch(data)).arrayBuffer();
      AsyncSink.setFile("resourcepacks/AsyncSinkLib/assets/minecraft/" + path, data);
    };
    AC.blockAssets = async function (id, name, texUrl, extraModel) {
      AsyncSink.L10N.set("tile." + id + ".name", name);
      await AC.put("models/block/" + id + ".json", JSON.stringify(extraModel || { parent: "block/cube_all", textures: { all: "blocks/" + id } }));
      await AC.put("models/item/" + id + ".json", JSON.stringify(AC.blockItemModel(id)));
      await AC.put("blockstates/" + id + ".json", JSON.stringify({ variants: { normal: [{ model: id }] } }));
      await AC.put("textures/blocks/" + id + ".png", texUrl);
    };
    // item model of a block: 1.8 needs the old "thirdperson" display block; 1.12 inherits all display transforms from block/block
    AC.blockItemModel = function (id) {
      if (ModAPI.is_1_12) return { parent: "block/" + id };
      return { parent: "block/" + id, display: { thirdperson: { rotation: [10, -45, 170], translation: [0, 1.5, -2.75], scale: [0.375, 0.375, 0.375] } } };
    };
    AC.itemAssets = async function (id, name, texUrl, tool) {
      AsyncSink.L10N.set("item." + id + ".name", name);
      if (ModAPI.is_1_12) { // 1.9+ display keys differ; item/generated + item/handheld carry the right transforms
        await AC.put("models/item/" + id + ".json", JSON.stringify({ parent: tool ? "item/handheld" : "item/generated", textures: { layer0: "items/" + id } }));
        await AC.put("textures/items/" + id + ".png", texUrl);
        return;
      }
      var model = { parent: "builtin/generated", textures: { layer0: "items/" + id }, display: {
        thirdperson: tool ? { rotation: [0, -90, 55], translation: [0, 4.0, 0.5], scale: [0.85, 0.85, 0.85] } : { rotation: [-90, 0, 0], translation: [0, 1, -3], scale: [0.55, 0.55, 0.55] },
        firstperson: tool ? { rotation: [0, -135, 25], translation: [0, 4, 2], scale: [1.7, 1.7, 1.7] } : { rotation: [0, -135, 25], translation: [0, 4, 2], scale: [1.7, 1.7, 1.7] } } };
      await AC.put("models/item/" + id + ".json", JSON.stringify(model));
      await AC.put("textures/items/" + id + ".png", texUrl);
    };
    return AC;
  })());

  // ---- M1 texture helpers (client only): canvas fallbacks + staging. Real PNGs in tex/<modId>/ override these. ----
  var TX = {};
  TX.PAL = {
    copper: { c: [196, 112, 68], l: [236, 162, 112], d: [128, 62, 36], e: [88, 40, 24] },
    tin: { c: [164, 184, 190], l: [208, 224, 228], d: [104, 126, 136], e: [66, 84, 94] },
    silver: { c: [226, 230, 246], l: [255, 255, 255], d: [142, 150, 188], e: [90, 96, 130] },
    sapphire: { c: [38, 92, 220], l: [140, 188, 255], d: [14, 38, 128], e: [8, 22, 84] },
    ruby: { c: [210, 24, 60], l: [255, 130, 150], d: [130, 6, 36], e: [90, 2, 24] },
    iron: { c: [200, 200, 204], l: [236, 236, 240], d: [128, 128, 136], e: [80, 80, 88] },
    diamond: { c: [80, 220, 214], l: [190, 255, 250], d: [30, 140, 140], e: [16, 90, 96] }
  };
  TX.WOOD = { c: [120, 82, 40], d: [78, 52, 22] };
  function pc(px, x, y, c) { px(x, y, c[0], c[1], c[2]); }
  TX.noise = function (px, rnd, base, amp, w, h) {
    w = w || 16; h = h || 16;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) { var n = (rnd() - 0.5) * amp; px(x, y, base[0] + n, base[1] + n, base[2] + n); }
  };
  TX.ART = function (px, rows, map, ox, oy) { // ascii art -> pixels. map: char -> [r,g,b]
    for (var y = 0; y < rows.length; y++) for (var x = 0; x < rows[y].length; x++) { var m = map[rows[y][x]]; if (m) pc(px, x + (ox || 0), y + (oy || 0), m); }
  };
  function palMap(p) { return { X: p.e, M: p.c, L: p.l, d: p.d, D: p.d, H: TX.WOOD.c, h: TX.WOOD.d }; }
  TX.ore = function (px, rnd, p, gem) {
    TX.noise(px, rnd, [128, 128, 130], 26);
    for (var k = 0; k < 6; k++) {
      var cx = 1 + Math.floor(rnd() * 13), cy = 1 + Math.floor(rnd() * 13);
      [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(function (o) { pc(px, cx + o[0], cy + o[1], p.c); });
      pc(px, cx, cy, p.l); pc(px, cx + 1, cy + 1, p.d);
      if (!gem && rnd() < 0.5) pc(px, cx + 2, cy, p.c);
    }
  };
  TX.block = function (px, rnd, p, kind) {
    for (var y = 0; y < 16; y++) for (var x = 0; x < 16; x++) {
      var n = (rnd() - 0.5) * 14, c = p.c;
      var edge = (x === 0 || y === 0 || x === 15 || y === 15);
      var r = c[0] + n, g = c[1] + n, b = c[2] + n;
      if (kind === "gem") { var d = Math.abs(((x + y) % 8) - 4) + Math.abs(((x - y + 16) % 8) - 4); r = c[0] + 35 - d * 10 + n; g = c[1] + 35 - d * 10 + n; b = c[2] + 35 - d * 8 + n; }
      else { if ((x + y) % 8 === 0) { r += 22; g += 22; b += 22; } if (y % 8 === 7 || x % 8 === 7) { r -= 28; g -= 28; b -= 28; } }
      if (edge) { r = p.e[0]; g = p.e[1]; b = p.e[2]; }
      px(x, y, r, g, b);
    }
    pc(px, 2, 2, p.l); pc(px, 3, 2, p.l); pc(px, 2, 3, p.l);
  };
  TX.ingot = function (px, rnd, p) {
    var rows = ["................", "................", "................", "....XXXXXXXXXX..", "...XLLLLLLLLLMX.", "..XLMMMMMMMMMMX.", "..XMMMMMMMMMMdX.", ".XXXXXXXXXXXXdX.", ".XLLLLLLLLLMMdX.", ".XMMMMMMMMMMdX..", ".XddddddddddX...", ".XXXXXXXXXXXX...", "................"];
    TX.ART(px, rows, palMap(p), 0, 1);
  };
  TX.nugget = function (px, rnd, p) {
    var rows = ["................", "................", "................", "................", "................", ".....XXX........", "....XLMMX...XX..", "....XMMdX..XLMX.", ".....XXX...XMdX.", "..XX.......XXX..", ".XLMX...XX......", ".XMdX..XLMX.....", "..XX...XMdX.....", "........XX......"];
    TX.ART(px, rows, palMap(p), 0, 0);
  };
  TX.gem = function (px, rnd, p) {
    var rows = ["................", "................", "................", ".....XXXXXX.....", "...XXLLLLMMXX...", "..XLLLMMMMMMdX..", ".XLLMMMMMMMMddX.", ".XLMMMMMMMMMddX.", "..XMMMMMMMMdddX.", "...XMMMMMMdddX..", "....XMMMMdddX...", ".....XMMddX.....", "......XddX......", ".......XX......."];
    TX.ART(px, rows, palMap(p), 0, 0); px(5, 5, 255, 255, 255); px(6, 5, 235, 245, 255); px(5, 6, 235, 245, 255);
  };
  // tools (diagonal handle bottom-left -> top-right)
  function handle(px, x0, y0, n) { for (var i = 0; i < n; i++) { pc(px, x0 + i, y0 - i, TX.WOOD.c); pc(px, x0 + i + 1, y0 - i, TX.WOOD.d); } }
  TX.sword = function (px, rnd, p) {
    handle(px, 1, 14, 5);
    for (var i = -2; i <= 2; i++) pc(px, 5 + i + 1, 9 + i + 1 - 2, p.d);
    for (var k = 0; k < 8; k++) { pc(px, 7 + k, 8 - k, p.c); pc(px, 8 + k, 8 - k, p.l); pc(px, 7 + k, 9 - k, p.d); }
    pc(px, 14, 1, p.l); pc(px, 15, 0, p.l);
  };
  TX.pickaxe = function (px, rnd, p) {
    handle(px, 2, 14, 10);
    for (var t = -6; t <= 5; t++) { var x = 10 + t, y = 2 + Math.floor(t * t / 9); pc(px, x, y, p.c); pc(px, x, y + 1, p.d); if (t > -4 && t < 3) pc(px, x, Math.max(0, y - 1), p.l); }
  };
  TX.axe = function (px, rnd, p) {
    handle(px, 2, 14, 10);
    for (var y = 1; y <= 7; y++) for (var x = 8; x <= 14; x++) {
      if (x - 8 + (y - 1) * 0.9 > 9.5) continue; if (x < 8 + (y > 4 ? (y - 4) : 0)) continue;
      pc(px, x, y, p.c); if (y === 1 || x === 14) pc(px, x, y, p.l); if (y === 7 || x === 8 + (y > 4 ? (y - 4) : 0)) pc(px, x, y, p.d);
    }
  };
  TX.shovel = function (px, rnd, p) {
    handle(px, 2, 14, 9);
    for (var y = 1; y <= 6; y++) for (var x = 9; x <= 14; x++) {
      var dx = x - 11.5, dy = y - 3.5; if (dx * dx / 6.5 + dy * dy / 9.5 > 1) continue;
      pc(px, x, y, (dx + dy < -1.5) ? p.l : ((dx + dy > 2) ? p.d : p.c));
    }
  };
  TX.hoe = function (px, rnd, p) {
    handle(px, 2, 14, 10);
    for (var x = 8; x <= 13; x++) { pc(px, x, 2, p.c); pc(px, x, 3, p.d); }
    pc(px, 8, 2, p.l); pc(px, 9, 2, p.l); pc(px, 8, 4, p.d); pc(px, 8, 5, p.d);
  };
  TX.hammer = function (px, rnd, p) {
    handle(px, 2, 14, 9);
    for (var y = 1; y <= 6; y++) for (var x = 7; x <= 14; x++) { pc(px, x, y, p.c); if (y === 1 || x === 7) pc(px, x, y, p.l); if (y === 6 || x === 14) pc(px, x, y, p.d); }
    for (var i = 7; i <= 14; i++) pc(px, i, 0, p.e);
  };
  TX.excavator = function (px, rnd, p) {
    handle(px, 2, 14, 8);
    for (var y = 1; y <= 7; y++) for (var x = 8; x <= 15; x++) {
      var dx = x - 11.5, dy = y - 4; if (dx * dx / 14 + dy * dy / 12 > 1) continue;
      pc(px, x, y, (dx + dy < -2) ? p.l : ((dx + dy > 2.5) ? p.d : p.c));
    }
  };
  TX.armorIcon = function (px, rnd, p, piece) {
    var rows = {
      helmet: ["................", "................", "....XXXXXXXX....", "...XLLMMMMMMX...", "..XLLMMMMMMMMX..", "..XLMMMMMMMMMX..", "..XLMMMMMMMMdX..", "..XMMMMMMMMMdX..", "..XMMMMMMMMMdX..", "..XMMXXXXXXMdX..", "..XMMX....XMdX..", "..XXXX....XXXX.."],
      chestplate: ["................", "..XXXX....XXXX..", ".XLLMMX..XMMMdX.", ".XLMMMXXXXMMMdX.", ".XMMMMMMMMMMMdX.", ".XMMXMMMMMMXMdX.", "..XXXMMMMMMXXX..", "...XLMMMMMMdX...", "...XMMMMMMMdX...", "...XMMMMMMMdX...", "...XMMMMMMMdX...", "...XMMMMMMMdX...", "...XXXXXXXXXX..."],
      leggings: ["................", "...XXXXXXXXXX...", "...XLMMMMMMdX...", "...XLMMMMMMdX...", "...XMMMMMMMdX...", "...XMMMXXMMMdX..", "...XMMX..XMMdX..", "...XMMX..XMMdX..", "...XMMX..XMMdX..", "...XMMX..XMMdX..", "...XXXX..XXXX..."],
      boots: ["................", "................", "................", "...XXXX..XXXX...", "...XLMX..XLMX...", "...XMMX..XMMX...", "...XMMX..XMMX...", "..XXMMX..XMMXX..", "..XMMMX..XMMMX..", "..XXXXX..XXXXX.."]
    }[piece];
    TX.ART(px, rows, palMap(p), 0, 2);
  };
  TX.armorLayer = function (px, rnd, p, n) { // 64x32, every UV area filled with plated metal
    for (var y = 0; y < 32; y++) for (var x = 0; x < 64; x++) {
      var v = (rnd() - 0.5) * 16, c = p.c, r = c[0] + v, g = c[1] + v, b = c[2] + v;
      if (x % 8 === 0 || y % 8 === 0) { r = p.d[0] + v * 0.5; g = p.d[1] + v * 0.5; b = p.d[2] + v * 0.5; }
      else if ((x % 8 === 1 && y % 8 === 1) || ((x + n) % 16 === 3 && y % 8 === 3)) { r = p.l[0]; g = p.l[1]; b = p.l[2]; }
      if (n === 2 && y >= 16 && y < 24 && x % 8 === 0) { r = p.e[0]; g = p.e[1]; b = p.e[2]; }
      px(x, y, r, g, b);
    }
  };
  TX.wand = function (px, rnd, p, gemPal) {
    for (var i = 0; i < 11; i++) { pc(px, 2 + i, 14 - i, TX.WOOD.c); pc(px, 3 + i, 14 - i, TX.WOOD.d); }
    var g = gemPal || p; for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) { if (Math.abs(dx) + Math.abs(dy) > 3) continue; pc(px, 12 + dx, 3 + dy, (dx + dy < 0) ? g.l : ((dx + dy > 1) ? g.d : g.c)); }
    pc(px, 11, 2, [255, 255, 255]);
  };
  TX.bucket = function (px, rnd, liquid) {
    var rows = ["................", "................", "...XXXXXXXXXX...", "...XIIIIIIIIX...", "....XLLLLLLX....", "....XLLLLLLX....", "....XIIIIIIX....", "....XIIIIIdX....", ".....XIIIIdX....", ".....XIIIddX....", "......XXXXX....."];
    TX.ART(px, rows, { X: [80, 80, 90], I: [190, 190, 200], d: [130, 130, 145], L: liquid }, 0, 2);
  };
  TX.tnt = function (px, rnd, c, part) { // part: top|side|bottom
    for (var y = 0; y < 16; y++) for (var x = 0; x < 16; x++) {
      var n = (rnd() - 0.5) * 14, r = c[0] + n, g = c[1] + n, b = c[2] + n;
      if (part === "side") { if (y < 3 || y > 12) { r = 235 + n; g = 225 + n; b = 200 + n; } if (y === 3 || y === 12) { r *= 0.6; g *= 0.6; b *= 0.6; } if (y >= 6 && y <= 9 && x > 3 && x < 12) { r = 235; g = 230; b = 215; if ((x === 5 || x === 9) || y === 7) { r = 40; g = 40; b = 40; } } }
      else if (part === "top") { var d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); if (d < 2) { r = 60; g = 60; b = 60; } if (d >= 6.5) { r *= 0.7; g *= 0.7; b *= 0.7; } }
      else { r *= 0.75; g *= 0.75; b *= 0.75; }
      px(x, y, r, g, b);
    }
  };
  TX.pack = function (px, rnd, col, accent) {
    var rows = ["................", "......XXXX......", ".....XCCCCX.....", "....XCCCCCCX....", "...XCCCCCCCCX...", "..XCCCCAACCCCX..", "..XCCCCAACCCCX..", "..XCCCCCCCCCCX..", "..XCCXXXXXXCCX..", "..XCCXBBBBXCCX..", "..XCCXBBBBXCCX..", "..XCCCXXXXCCCX..", "..XXCCCCCCCCXX..", "...XXXXXXXXXX..."];
    TX.ART(px, rows, { X: [40, 30, 25], C: col, A: accent, B: [col[0] * 0.7, col[1] * 0.7, col[2] * 0.7] }, 0, 1);
  };
  TX.egg = function (px, rnd, a, b) {
    for (var y = 0; y < 16; y++) for (var x = 0; x < 16; x++) {
      var dx = (x - 7.5) / 5, dy = (y - 8.5) / (y < 8 ? 6 : 5.5); if (dx * dx + dy * dy > 1) continue;
      var edge = dx * dx + dy * dy > 0.75, spot = ((x * 5 + y * 3) % 7 === 0);
      var c = spot ? b : a; px(x, y, edge ? c[0] * 0.6 : c[0], edge ? c[1] * 0.6 : c[1], edge ? c[2] * 0.6 : c[2]);
    }
  };
  TX.rod = function (px, rnd, tip) { for (var i = 0; i < 12; i++) { pc(px, 2 + i, 14 - i, [90, 90, 100]); pc(px, 3 + i, 14 - i, [60, 60, 70]); } for (var y = -2; y <= 2; y++) for (var x = -2; x <= 2; x++) pc(px, 12 + x, 3 + y, (x + y < 0) ? [250, 240, 120] : [210, 190, 60]); };
  // staging: entries = [{kind, id, name, file, w, h, paint, tool, layer, mat, model}]
  TX.stage = async function (modId, entries) {
    var ok = 0;
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      try {
        var w = e.w || 16, h = e.h || w;
        var url = await ArcadeCommon.png(modId, e.file, function () { return ArcadeCommon.tex(modId + "/" + e.file, e.paint, w, h); }, w, h);
        if (e.kind === "block") await ArcadeCommon.blockAssets(e.id, e.name, url, e.model);
        else if (e.kind === "item") await ArcadeCommon.itemAssets(e.id, e.name, url, !!e.tool);
        else if (e.kind === "armorlayer") await ArcadeCommon.put("textures/models/armor/" + e.mat + "_layer_" + e.layer + ".png", url);
        else if (e.kind === "tex") await ArcadeCommon.put(e.path, url);
        ok++;
      } catch (err) { console.error("[" + modId + "] asset failed for " + e.file, err); }
    }
    console.log("[" + modId + "] textures staged " + ok + "/" + entries.length);
    ArcadeCommon.requestRefresh();
  };
  TX.blockJson = async function (id, name, model) { // block with a custom model (textures staged separately with kind "tex")
    AsyncSink.L10N.set("tile." + id + ".name", name);
    await ArcadeCommon.put("models/block/" + id + ".json", JSON.stringify(model));
    await ArcadeCommon.put("models/item/" + id + ".json", JSON.stringify(ArcadeCommon.blockItemModel ? ArcadeCommon.blockItemModel(id) : { parent: "block/" + id }));
    await ArcadeCommon.put("blockstates/" + id + ".json", JSON.stringify({ variants: { normal: [{ model: id }] } }));
  };
  TX.listen = function (modId, itemIds, blockIds) {
    ModAPI.addEventListener("lib:asyncsink:registeritems", function (renderItem) {
      var A = globalThis.__arcade || { blocks: {}, items: {} };
      (itemIds || []).forEach(function (id) { var it = A.items[id]; if (it) { try { renderItem.registerItem(it, ModAPI.util.str(id)); } catch (e) { console.error("[" + modId + "] renderItem " + id, e); } } });
      (blockIds || []).forEach(function (id) { var b = A.blocks[id]; if (b) { try { renderItem.registerBlock(b, ModAPI.util.str(id)); } catch (e) { console.error("[" + modId + "] renderBlock " + id, e); } } });
    });
  };


  function M1OresRegister(isServer) {
    // ---- M1 shared registration helpers (inlined INSIDE the stringified server function; runs on client + server worker) ----
    // Works on 1.8.8 and 1.12.2 (ModAPI.is_1_12). Every 1.12 difference is behind IS112 so the 1.8.8 behaviour is unchanged.
    var G = globalThis;
    G.__arcade = G.__arcade || { blocks: {}, items: {} };
    var H = ModAPI.hooks.methods;
    var IS112 = !!ModAPI.is_1_12;
    function C(id) { return ModAPI.reflect.getClassById(id); }
    var ItemClass = C("net.minecraft.item.Item"), BlockClass = C("net.minecraft.block.Block");
    var TABS = C("net.minecraft.creativetab.CreativeTabs").staticVariables;
    if (IS112) { // 1.8 tab names -> 1.12 CreativeTabs fields (lookups below keep using the 1.8 names)
      var T12 = { tabBlock: "BUILDING_BLOCKS", tabDecorations: "DECORATIONS", tabRedstone: "REDSTONE", tabTransport: "TRANSPORTATION", tabMisc: "MISC", tabFood: "FOOD", tabTools: "TOOLS", tabCombat: "COMBAT", tabBrewing: "BREWING", tabMaterials: "MATERIALS" };
      var TS = TABS; TABS = {}; Object.keys(T12).forEach(function (k) { TABS[k] = TS[T12[k]]; });
    }
    function ref(x) { return (x && x.getRef) ? x.getRef() : x; }
    function S(s) { return ModAPI.util.str(s); }
    function attempt(label, fn) { try { return fn(); } catch (e) { console.error("[m1] " + label + " failed", e); return null; } }
    function setNames(dict) {
      function go() { try { if (G.AsyncSink && G.AsyncSink.L10N) { Object.keys(dict).forEach(function (k) { G.AsyncSink.L10N.set(k, dict[k]); }); return true; } } catch (e) { } return false; }
      if (!go()) { var t = 0, iv = setInterval(function () { if (go() || ++t > 60) clearInterval(iv); }, 250); }
    }
    var propCache = {};
    function prop(obj, name) { var k = propCache[name]; if (!k || !(k in obj)) { k = ModAPI.util.getNearestProperty(obj, name); propCache[name] = k; } return k; }
    // vanilla item / block by its 1.8 registry-style name ("iron_ingot", "planks"); 1.12 ModAPI.items/blocks are keyed by the Items/Blocks field names (IRON_INGOT, PLANKS)
    var VREN = { melon_block: "MELON_BLOCK", nether_brick_item: "NETHERBRICK", speckled_melon: "SPECKLED_MELON" };
    function VI(n) { return ModAPI.items[n] || (IS112 ? (ModAPI.items[VREN[n] || n.toUpperCase()] || null) : null); }
    function VB(n) { return ModAPI.blocks[n] || (IS112 ? (ModAPI.blocks[VREN[n] || n.toUpperCase()] || null) : null); }
    function MATL(n) { return ModAPI.materials[n] || (IS112 ? ModAPI.materials[n.replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase()] : null); }
    // fixed numeric ids on 1.12 (client and integrated server must agree; ModAPI.keygen can differ between the two realms there)
    function ID112(kind, name) {
      var B = G.__arcadeIds112;
      if (!B) {
        B = G.__arcadeIds112 = { block: {}, item: {} };
        var bl = ["ruby_ore", "ruby_block", "glow_block", "bounce_block", "marble", "marble_bricks", "neon_brick"]; // 3000.. (blocks-pack has the same table)
        bl.forEach(function (n, i) { B.block[n] = 3000 + i; });
        ["tin", "copper", "silver", "sapphire"].forEach(function (m, i) { B.block[m + "_ore"] = 3010 + i * 2; B.block[m + "_block"] = 3011 + i * 2; });
        var COL = ["white", "orange", "magenta", "light_blue", "yellow", "lime", "pink", "gray", "silver", "cyan", "purple", "blue", "brown", "green", "red", "black"];
        COL.forEach(function (c, i) { B.block["lamp_" + c] = 3020 + i; B.block["concrete_" + c] = 3036 + i; });
        B.block.glass_bricks = 3052;
        ["charred_planks", "bleached_planks", "cherry_planks", "mossy_planks", "polished_stone", "stone_tiles", "sandstone_bricks", "dark_bricks"].forEach(function (v, i) { B.block[v] = 3053 + i; B.block[v + "_stairs"] = 3061 + i; });
        B.block.lantern_warm = 3069; B.block.lantern_cold = 3070; B.block.berry_bush = 3075;
        ["mega_tnt", "nuke_tnt", "dirt_tnt", "bounce_tnt"].forEach(function (t, i) { B.block[t] = 3080 + i; });
        B.block.ender_crate = 3085;
        ["ruby", "ruby_sword", "ruby_pickaxe", "ruby_axe", "ruby_shovel", "ruby_apple"].forEach(function (n, i) { B.item[n] = 4200 + i; }); // items-pack has the same table
        ["tin_ingot", "tin_nugget", "copper_ingot", "copper_nugget", "silver_ingot", "silver_nugget", "sapphire"].forEach(function (n, i) { B.item[n] = 4210 + i; });
        ["copper", "tin", "silver", "sapphire", "ruby"].forEach(function (m, mi) {
          ["sword", "pickaxe", "axe", "shovel", "hoe", "helmet", "chestplate", "leggings", "boots"].forEach(function (k, ki) { if (B.item[m + "_" + k] == null) B.item[m + "_" + k] = 4220 + mi * 10 + ki; });
        });
        ["cheese", "toast", "cheese_sandwich", "berry_pie", "golden_cheese", "golden_berries", "berries", "berry_juice"].forEach(function (n, i) { B.item[n] = 4280 + i; });
        ["fireball_wand", "lightning_wand", "teleport_wand", "healing_staff"].forEach(function (n, i) { B.item[n] = 4290 + i; });
        B.item.ender_pouch = 4295; B.item.boss_summoner = 4296; B.item.hammer = 4297; B.item.excavator = 4298; B.item.giant_pickaxe = 4299;
      }
      var v = B[kind][name];
      if (v == null) { var h = 0; for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0; v = (kind === "block" ? 3400 : 4600) + (Math.abs(h) % 500); console.warn("[m1] no fixed 1.12 id for " + name + ", using " + v); }
      return v;
    }
    // subclass an engine class: argc = number of ctor args (excluding this); over = {methodName: fn} -> prototype["$"+methodName]
    function subclass(classId, argc, over) {
      var RC = C(classId);
      var sup = ModAPI.reflect.getSuper(RC, function (x) { return x.length === argc + 1; });
      function CI() { var a = [this]; for (var i = 0; i < arguments.length; i++) a.push(arguments[i]); sup.apply(null, a); }
      ModAPI.reflect.prototypeStack(RC, CI);
      Object.keys(over || {}).forEach(function (k) { CI.prototype["$" + k] = over[k]; });
      return CI;
    }
    function regItem(id, item, tab) {
      item.$setUnlocalizedName(S(id));
      if (tab) item.$setCreativeTab(tab);
      ItemClass.staticMethods.registerItem.method(IS112 ? ID112("item", id) : ModAPI.keygen.item(id), S(id), item);
      G.__arcade.items[id] = item; ModAPI.items[id] = item;
      return item;
    }
    // plain item with optional method overrides
    function plainItem(id, tab, over, stack1) {
      var CI = subclass("net.minecraft.item.Item", 0, over);
      var it = new CI();
      if (stack1) it.$maxStackSize = 1;
      return regItem(id, it, tab);
    }
    var SND = { stone: "soundTypeStone", metal: "soundTypeMetal", glass: "soundTypeGlass", wood: "soundTypeWood", gravel: "soundTypeGravel", cloth: "soundTypeCloth", plant: "soundTypeGrass", sand: "soundTypeSand" };
    var SND12 = { stone: "STONE", metal: "METAL", glass: "GLASS", wood: "WOOD", gravel: "GROUND", cloth: "CLOTH", plant: "PLANT", sand: "SAND", soundTypeStone: "STONE", soundTypeMetal: "METAL", soundTypeGlass: "GLASS", soundTypeWood: "WOOD", soundTypeGravel: "GROUND", soundTypeCloth: "CLOTH", soundTypeGrass: "PLANT", soundTypeSand: "SAND" };
    function setSound(block, snd) {
      if (IS112) block.$setSoundType(ref(ModAPI.blockSounds[SND12[snd || "stone"] || "STONE"]));
      else block.$setStepSound(BlockClass.staticVariables[SND[snd || "stone"] || snd]);
      return block;
    }
    function regBlock(id, block, o) {
      o = o || {};
      setSound(block.$setHardness(o.hard == null ? 2.0 : o.hard).$setResistance(o.res == null ? 10.0 : o.res), o.snd).$setUnlocalizedName(S(id));
      if (o.light > 0) block.$setLightLevel(o.light);
      if (o.tab) block.$setCreativeTab(o.tab);
      BlockClass.staticMethods.registerBlock0.method(IS112 ? ID112("block", id) : ModAPI.keygen.block(id), S(id), block);
      if (!o.noItem) ItemClass.staticMethods.registerItemBlock0.method(block);
      G.__arcade.blocks[id] = block; ModAPI.blocks[id] = block;
      return block;
    }
    // plain block of a vanilla material (rock, iron, glass, wood, ...); over = prototype overrides
    function plainBlock(id, mat, o, over) {
      var matRef = MATL(mat).getRef();
      var RC = BlockClass;
      var sup = ModAPI.reflect.getSuper(RC, function (x) { return x.length === 2; });
      function CB() { sup(this, matRef); if (!IS112) this.$defaultBlockState = this.$blockState.$getBaseState(); }
      ModAPI.reflect.prototypeStack(RC, CB);
      Object.keys(over || {}).forEach(function (k) { CB.prototype["$" + k] = over[k]; });
      return regBlock(id, new CB(), o);
    }
    function fixupBlockIds() {
      // Registers every state of every mod block in Block.BLOCK_STATE_IDS. (The stock approach of walking blockRegistry.registryObjects.hashTableKToV
      // silently skips ~20% of the entries, those blocks then had state id -1 and could not be placed: setBlockState returned false.)
      var blockRegistry = ModAPI.util.wrap(BlockClass.staticVariables.blockRegistry || BlockClass.staticVariables.REGISTRY).getCorrective();
      var BLOCK_STATE_IDS = ModAPI.util.wrap(BlockClass.staticVariables.BLOCK_STATE_IDS).getCorrective();
      var all = G.__arcade.blocks;
      Object.keys(all).forEach(function (k) {
        try {
          var block = ModAPI.util.wrap(all[k]).getCorrective();
          var validStates = block.getBlockState().getValidStates();
          var stateArray = validStates.array || [validStates.element];
          stateArray.forEach(function (iblockstate) {
            var i = blockRegistry.getIDForObject(block.getRef()) << 4 | block.getMetaFromState(iblockstate.getRef());
            BLOCK_STATE_IDS.put(iblockstate.getRef(), i);
          });
        } catch (e) { console.error("[m1] fixupBlockIds " + k, e); }
      });
    }
    // Mods may EXECUTE in any order (EaglerML runs each script when its download finishes), so every pack registers through this:
    // run once, dependencies first (G.__m1reg[dep].run()). client: at the "load" event (all mods executed); server worker: at "bootstrap".
    var REG = G.__m1reg = G.__m1reg || {};
    function defineMod(id, deps, fn) {
      var done = false;
      REG[id] = { run: function () { if (done) return; done = true; deps.forEach(function (d) { if (REG[d]) REG[d].run(); else console.warn("[" + id + "] dependency " + d + " is not loaded"); }); fn(); } };
      if (isServer) ModAPI.addEventListener("bootstrap", REG[id].run); else ModAPI.addEventListener("load", REG[id].run);
    }
    function isBlockObj(x) { try { return BlockClass.instanceOf(ref(x)); } catch (e) { return false; } }
    // ---- recipes (call inside the same moment as registration) ----
    function recipeKit() {
      var ObjectClass = C("java.lang.Object").class, CharCls = C("java.lang.Character"), ItemStack = C("net.minecraft.item.ItemStack");
      var CM = C("net.minecraft.item.crafting.CraftingManager"), cm = IS112 ? null : CM.staticMethods.getInstance.method();
      function ch(c) { return CharCls.staticMethods.valueOf.method(c.charCodeAt(0)); }
      var isBlock = isBlockObj;
      // thing: Item | Block | {i: Item|Block, m: meta}
      function stack(thing, n, meta) {
        if (thing && thing.i) { meta = thing.m; thing = thing.i; }
        if (meta) return ItemStack.constructors[5](ref(thing), n || 1, meta);
        return isBlock(thing) ? ItemStack.constructors[1](ref(thing), n || 1) : ItemStack.constructors[4](ref(thing), n || 1);
      }
      function ing(thing) { return (thing && thing.i) ? stack(thing, 1) : ref(thing); }
      // 1.12: recipes are JSON objects (CraftingManager.func_193376_a parses, func_193379_a registers under a name)
      var rn = 0, rx = G.__m1recipeSeq = G.__m1recipeSeq || {};
      function regName(thing) {
        var b = isBlock(thing), reg = b ? BlockClass.staticVariables.REGISTRY : ItemClass.staticVariables.REGISTRY;
        var rl = ModAPI.util.wrap(reg).getNameForObject(ref(thing));
        return ModAPI.util.ustr(rl.toString().getRef());
      }
      function jitem(thing, n, forResult) {
        var meta = null; if (thing && thing.i) { meta = thing.m; thing = thing.i; }
        if (!thing) throw new Error("missing ingredient");
        var o = { item: regName(thing) };
        if (meta != null) o.data = meta; else if (!forResult && isBlock(thing)) o.data = 32767; else o.data = 0;
        if (forResult) o.count = n || 1;
        return o;
      }
      function add112(json, hint) {
        var JO = ModAPI.reflect.getClassByName("JSONObject").constructors.findLast(function (x) { return x.length === 1; });
        var r = CM.staticMethods.func_193376_a.method(JO(S(JSON.stringify(json))));
        var nm = "arcade_m1_" + hint; rx[nm] = (rx[nm] || 0) + 1; if (rx[nm] > 1) nm += "_" + rx[nm];
        CM.staticMethods.func_193379_a.method(S(nm), r);
      }
      var K = {
        stack: stack,
        shaped: function (result, n, rows, legend) {
          if (IS112) {
            var key = {}, used = rows.join(""); // 1.12 rejects legend symbols that the pattern does not use
            Object.keys(legend).forEach(function (k) { if (used.indexOf(k) >= 0) key[k] = jitem(legend[k], 1, false); });
            var res = jitem(result, n, true);
            add112({ type: "crafting_shaped", pattern: rows, key: key, result: res }, res.item.replace(/^.*:/, ""));
            return;
          }
          var args = rows.map(function (r) { return S(r); });
          Object.keys(legend).forEach(function (k) { args.push(ch(k)); args.push(ing(legend[k])); });
          CM.methods.addRecipe.method(cm, (result.stack ? result.stack : stack(result, n)), ModAPI.util.makeArray(ObjectClass, args));
        },
        shapeless: function (result, n, ingredients) {
          if (IS112) {
            var res = jitem(result, n, true);
            add112({ type: "crafting_shapeless", ingredients: ingredients.map(function (x) { return jitem(x, 1, false); }), result: res }, res.item.replace(/^.*:/, ""));
            return;
          }
          CM.methods.addShapelessRecipe.method(cm, stack(result, n), ModAPI.util.makeArray(ObjectClass, ingredients.map(ing)));
        },
        smelt: function (input, output, xp) {
          var FR = C("net.minecraft.item.crafting.FurnaceRecipes"), fr = FR.staticMethods.instance.method();
          if (isBlock(input)) FR.methods.addSmeltingRecipeForBlock.method(fr, ref(input), stack(output, 1), xp || 0.5);
          else FR.methods.addSmelting.method(fr, ref(input), stack(output, 1), xp || 0.5);
        }
      };
      return K;
    }
    function V(name) { return (G.__arcade.items[name] || G.__arcade.blocks[name] || VI(name) || VB(name)); }
    function chatText(msg) { return C(IS112 ? "net.minecraft.util.text.TextComponentString" : "net.minecraft.util.ChatComponentText").constructors[0](S(msg)); }
    function say(entity, msg) {
      try { ModAPI.util.wrap(entity).addChatMessage(chatText(msg)); } catch (e) { }
    }
    // 1.12 helpers
    function BPos(x, y, z) {
      var BP = G.__m1BP || (G.__m1BP = C(IS112 ? "net.minecraft.util.math.BlockPos" : "net.minecraft.util.BlockPos").constructors.find(function (c) { return c.length === 3; }));
      return BP(x | 0, y | 0, z | 0);
    }
    function actionResult(stack) { // 1.12 Item.onItemRightClick returns ActionResult<ItemStack>
      var ER = C("net.minecraft.util.EnumActionResult").staticVariables;
      return C("net.minecraft.util.ActionResult").constructors[0](ER.SUCCESS, stack);
    }
    function heldItem(player, hand) { // 1.8: current item; 1.12: item in the given (or main) hand. Returns raw ItemStack (1.12 may be the EMPTY stack)
      if (!IS112) return player.$getCurrentEquippedItem();
      if (!hand) hand = C("net.minecraft.util.EnumHand").staticVariables.MAIN_HAND;
      return player.$getHeldItem(hand);
    }
    function stackItem(st) { if (!st) return null; return IS112 ? st.$getItem() : st[prop(st, "$item")]; }
    function stackSize(st) { return IS112 ? st.$func_190916_E() : st[prop(st, "$stackSize")]; }
    function shrink(st, n) { if (IS112) st.$func_190918_g(n || 1); else st.$stackSize = st[prop(st, "$stackSize")] - (n || 1); }

    var METALS = ["tin", "copper", "silver"];
    var ORE_GEN = [ // block id, vein size, veins per chunk, min y, max y
      { block: "copper_ore", size: 9, count: 14, min: 16, max: 80 },
      { block: "tin_ore", size: 8, count: 10, min: 8, max: 70 },
      { block: "silver_ore", size: 6, count: 4, min: 4, max: 40 },
      { block: "sapphire_ore", size: 5, count: 2, min: 2, max: 30 },
      { block: "ruby_ore", size: 4, count: 2, min: 2, max: 24, soft: true }
    ];
    var NAMES = {};
    function nm(k, v) { NAMES[k] = v; }
    function register() {
      METALS.forEach(function (m) {
        var Cap = m.charAt(0).toUpperCase() + m.slice(1);
        attempt(m + "_ore", function () { plainBlock(m + "_ore", "rock", { hard: 3.0, res: 15.0, snd: "stone", tab: TABS.tabBlock }); });
        attempt(m + "_block", function () { plainBlock(m + "_block", "iron", { hard: 5.0, res: 30.0, snd: "metal", tab: TABS.tabBlock }); });
        attempt(m + "_ingot", function () { plainItem(m + "_ingot", TABS.tabMaterials); });
        attempt(m + "_nugget", function () { plainItem(m + "_nugget", TABS.tabMaterials); });
        nm("tile." + m + "_ore.name", Cap + " Ore"); nm("tile." + m + "_block.name", "Block of " + Cap);
        nm("item." + m + "_ingot.name", Cap + " Ingot"); nm("item." + m + "_nugget.name", Cap + " Nugget");
      });
      attempt("sapphire_ore", function () {
        plainBlock("sapphire_ore", "rock", { hard: 3.0, res: 15.0, snd: "stone", tab: TABS.tabBlock }, {
          getItemDropped: function ($state, $rand, $fortune) { var g = G.__arcade.items.sapphire; return g ? ref(g) : ItemClass.staticMethods.getItemFromBlock.method(this); },
          quantityDroppedWithBonus: function ($fortune, $rand) { return ($fortune > 0 && G.__arcade.items.sapphire) ? 1 + Math.floor(Math.random() * ($fortune + 1)) : 1; }
        });
      });
      attempt("sapphire_block", function () { plainBlock("sapphire_block", "iron", { hard: 5.0, res: 30.0, snd: "metal", tab: TABS.tabBlock }); });
      attempt("sapphire", function () { plainItem("sapphire", TABS.tabMaterials); });
      nm("tile.sapphire_ore.name", "Sapphire Ore"); nm("tile.sapphire_block.name", "Block of Sapphire"); nm("item.sapphire.name", "Sapphire");
      attempt("fixup", fixupBlockIds);
      setNames(NAMES);
      console.log("[m1-ores] registered ores/blocks/items");
    }
    function recipes() {
      var K = recipeKit(), A = G.__arcade, n = 0;
      function t(label, fn) { attempt("recipe " + label, function () { fn(); n++; }); }
      METALS.concat(["sapphire"]).forEach(function (m) {
        var gem = (m === "sapphire"), unit = A.items[gem ? "sapphire" : m + "_ingot"], blk = A.blocks[m + "_block"], ore = A.blocks[m + "_ore"], nug = A.items[m + "_nugget"];
        if (unit && blk) {
          t(m + " block", function () { K.shaped(blk, 1, ["UUU", "UUU", "UUU"], { U: unit }); });
          t(m + " from block", function () { K.shapeless(unit, 9, [blk]); });
        }
        if (!gem && unit && nug) {
          t(m + " nugget->ingot", function () { K.shaped(unit, 1, ["NNN", "NNN", "NNN"], { N: nug }); });
          t(m + " ingot->nuggets", function () { K.shapeless(nug, 9, [unit]); });
        }
        if (!gem && ore && unit) t(m + " smelt", function () { K.smelt(ore, unit, 0.7); });
        if (gem && ore && unit) t("sapphire smelt", function () { K.smelt(ore, unit, 1.0); });
      });
      console.log("[m1-ores] registered " + n + " recipes");
    }
    function worldgen() {
      if (!isServer) return;
      var gens = null;
      function build() {
        gens = [];
        ORE_GEN.forEach(function (d) {
          var b = G.__arcade.blocks[d.block];
          if (!b) return;
          var WGM = C("net.minecraft.world.gen.feature.WorldGenMinable"), wgm = IS112 ? WGM.constructors.find(function (c) { return c.length === 2; }) : WGM.constructors[0];
          try { gens.push({ id: d.block, gen: wgm(b.$getDefaultState(), d.size), count: d.count, min: d.min, max: d.max }); }
          catch (e) { console.error("[m1-ores] worldgen build " + d.block, e); }
        });
        console.log("[m1-ores] world generators: " + gens.map(function (g) { return g.id; }).join(","));
      }
      var kGen = ModAPI.util.getMethodFromPackage("net.minecraft.world.biome.BiomeDecorator", "generateOres");
      var kOre = ModAPI.util.getMethodFromPackage("net.minecraft.world.biome.BiomeDecorator", "genStandardOre1");
      var orig = H[kGen];
      H[kGen] = function ($this) {
        var r = orig.apply(this, arguments);
        if (ModAPI.util.isCritical()) return r;
        try {
          if (!gens) build();
          var gso = H[kOre];
          // 1.8: generateOres(this) / genStandardOre1(this, count, gen, min, max); 1.12: generateOres(this, world, rand) / genStandardOre1(this, world, rand, count, gen, min, max)
          if (IS112) { var w12 = arguments[1], r12 = arguments[2]; for (var j = 0; j < gens.length; j++) gso($this, w12, r12, gens[j].count, gens[j].gen, gens[j].min, gens[j].max); }
          else for (var i = 0; i < gens.length; i++) gso($this, gens[i].count, gens[i].gen, gens[i].min, gens[i].max);
        } catch (e) { console.error("[m1-ores] ore generation failed", e); }
        return r;
      };
      console.log("[m1-ores] world generation hook installed");
    }
    defineMod("m1-ores", [], function () { register(); recipes(); worldgen(); });
    return true;
  }
  try { ModAPI.dedicatedServer.appendCode(M1OresRegister); M1OresRegister(); } catch (e) { console.error("[m1-ores] registration failed", e); return; }

  // ---------- textures ----------
  var P = TX.PAL, E = [], itemIds = [], blockIds = [];
  function add(e) { E.push(e); (e.kind === "block" ? blockIds : itemIds).push(e.id); }
  ["tin", "copper", "silver"].forEach(function (m) {
    var Cap = m.charAt(0).toUpperCase() + m.slice(1), p = P[m];
    add({ kind: "block", id: m + "_ore", name: Cap + " Ore", file: m + "_ore.png", paint: function (px, r) { TX.ore(px, r, p); } });
    add({ kind: "block", id: m + "_block", name: "Block of " + Cap, file: m + "_block.png", paint: function (px, r) { TX.block(px, r, p); } });
    add({ kind: "item", id: m + "_ingot", name: Cap + " Ingot", file: m + "_ingot.png", paint: function (px, r) { TX.ingot(px, r, p); } });
    add({ kind: "item", id: m + "_nugget", name: Cap + " Nugget", file: m + "_nugget.png", paint: function (px, r) { TX.nugget(px, r, p); } });
  });
  add({ kind: "block", id: "sapphire_ore", name: "Sapphire Ore", file: "sapphire_ore.png", paint: function (px, r) { TX.ore(px, r, P.sapphire, true); } });
  add({ kind: "block", id: "sapphire_block", name: "Block of Sapphire", file: "sapphire_block.png", paint: function (px, r) { TX.block(px, r, P.sapphire, "gem"); } });
  add({ kind: "item", id: "sapphire", name: "Sapphire", file: "sapphire.png", paint: function (px, r) { TX.gem(px, r, P.sapphire); } });
  try { ModAPI.meta.icon(ArcadeCommon.tex("m1-ores/icon", function (px, r) { TX.ore(px, r, P.sapphire, true); })); } catch (e) { }
  ArcadeCommon.onSink(async function () {
    TX.listen("m1-ores", itemIds, blockIds);
    await TX.stage("m1-ores", E);
  });
})();
