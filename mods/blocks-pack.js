/* blocks-pack: Marble & Ruby Blocks  (Arcade Campus, ModAPI / EaglerForgeInjector 2.7.x, Eaglercraft 1.8.8)
 * Adds: Ruby Ore, Ruby Block, Glow Block (light 15), Bounce Block, Marble, Marble Bricks, Neon Brick.
 * Textures are generated at runtime with <canvas> (no external assets) and injected via AsyncSink.
 * Registration runs on BOTH the client and the integrated server worker (ModAPI.dedicatedServer.appendCode).
 */
(function BlocksPackMod() {
  try {
    ModAPI.meta.title("Marble & Ruby Blocks");
    ModAPI.meta.version("1.0.0");
    ModAPI.meta.description("Ruby Ore/Block, Glow Block, Bounce Block, Marble, Marble Bricks, Neon Brick.");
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


  // Runs in the client realm AND (stringified) in the server worker. Must be self-contained.
  function ArcadeBlocksRegister(isServer) {
    var G = globalThis;
    G.__arcade = G.__arcade || { blocks: {}, items: {} };
    var DEFS = [
      { id: "ruby_ore", name: "Ruby Ore", mat: "rock", hard: 3.0, res: 15.0, snd: "soundTypeStone", light: 0, kind: "ore" },
      { id: "ruby_block", name: "Block of Ruby", mat: "iron", hard: 5.0, res: 30.0, snd: "soundTypeMetal", light: 0 },
      { id: "glow_block", name: "Glow Block", mat: "glass", hard: 0.4, res: 1.5, snd: "soundTypeGlass", light: 1.0 },
      { id: "bounce_block", name: "Bounce Block", mat: "clay", hard: 0.5, res: 2.0, snd: "soundTypeGravel", light: 0, kind: "bounce" },
      { id: "marble", name: "Marble", mat: "rock", hard: 1.5, res: 10.0, snd: "soundTypeStone", light: 0 },
      { id: "marble_bricks", name: "Marble Bricks", mat: "rock", hard: 1.8, res: 10.0, snd: "soundTypeStone", light: 0 },
      { id: "neon_brick", name: "Neon Brick", mat: "rock", hard: 2.0, res: 10.0, snd: "soundTypeStone", light: 0.8 }
    ];

    function fixupBlockIds() {
      var BlockClass = ModAPI.reflect.getClassById("net.minecraft.block.Block");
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

    function register() {
      var ItemClass = ModAPI.reflect.getClassById("net.minecraft.item.Item");
      var BlockClass = ModAPI.reflect.getClassById("net.minecraft.block.Block");
      var blockSuper = ModAPI.reflect.getSuper(BlockClass, function (x) { return x.length === 2; });
      var IS112 = !!ModAPI.is_1_12;
      var tabBlock = ModAPI.reflect.getClassById("net.minecraft.creativetab.CreativeTabs").staticVariables[IS112 ? "BUILDING_BLOCKS" : "tabBlock"];
      // 1.12: fixed ids (client and integrated server must agree), upper-case material / sound names
      var IDS112 = { ruby_ore: 3000, ruby_block: 3001, glow_block: 3002, bounce_block: 3003, marble: 3004, marble_bricks: 3005, neon_brick: 3006 };
      var SND112 = { soundTypeStone: "STONE", soundTypeMetal: "METAL", soundTypeGlass: "GLASS", soundTypeGravel: "GROUND" };
      var made = 0;
      DEFS.forEach(function (def) {
        try {
          var material = ModAPI.materials[IS112 ? def.mat.toUpperCase() : def.mat];
          if (!material) throw new Error("unknown material " + def.mat);
          var matRef = material.getRef();
          function CustomBlock() {
            blockSuper(this, matRef);
            if (!IS112) this.$defaultBlockState = this.$blockState.$getBaseState();
            this.$setCreativeTab(tabBlock);
          }
          ModAPI.reflect.prototypeStack(BlockClass, CustomBlock);
          if (def.kind === "ore") {
            // drops Ruby (items-pack) if that mod is present, otherwise the ore block itself
            CustomBlock.prototype.$getItemDropped = function ($state, $rand, $fortune) {
              var ruby = G.__arcade.items && G.__arcade.items.ruby;
              if (ruby) return ruby;
              return ItemClass.staticMethods.getItemFromBlock.method(this);
            };
          }
          if (def.kind === "bounce") {
            CustomBlock.prototype.$onLanded = function ($world, $entity) {
              var e = ModAPI.util.wrap($entity);
              if (e.motionY < -0.08 && !e.isSneaking()) {
                e.motionY = 1.15;
                e.fallDistance = 0;
              }
            };
            CustomBlock.prototype.$onFallenUpon = function ($world, $pos, $entity, $dist) { /* no fall damage */ };
          }
          var block = (new CustomBlock())
            .$setHardness(def.hard)
            .$setResistance(def.res);
          if (IS112) block.$setSoundType(ModAPI.blockSounds[SND112[def.snd]].getRef()); else block.$setStepSound(BlockClass.staticVariables[def.snd]);
          block.$setUnlocalizedName(ModAPI.util.str(def.id));
          if (def.light > 0) block.$setLightLevel(def.light);
          BlockClass.staticMethods.registerBlock0.method(IS112 ? IDS112[def.id] : ModAPI.keygen.block(def.id), ModAPI.util.str(def.id), block);
          ItemClass.staticMethods.registerItemBlock0.method(block);
          G.__arcade.blocks[def.id] = block;
          ModAPI.blocks[def.id] = block;
          made++;
        } catch (e) {
          console.error("[blocks-pack] failed to register " + def.id, e);
        }
      });
      try { fixupBlockIds(); } catch (e) { console.error("[blocks-pack] fixupBlockIds failed", e); }
      console.log("[blocks-pack] registered " + made + "/" + DEFS.length + " blocks");
    }

    // display names for server-side chat messages (/give etc.): AsyncSink exists in the server worker too
    function setNames() {
      try { if (G.AsyncSink && G.AsyncSink.L10N) { DEFS.forEach(function (d) { G.AsyncSink.L10N.set("tile." + d.id + ".name", d.name); }); return true; } } catch (e) { }
      return false;
    }
    if (!setNames()) { var tries = 0, iv = setInterval(function () { if (setNames() || ++tries > 60) clearInterval(iv); }, 250); }
    // mods can execute in any order: register through G.__m1reg so dependants (items-pack, m1-*) can run us first
    var REG = G.__m1reg = G.__m1reg || {}, done = false;
    REG["blocks-pack"] = { run: function () { if (done) return; done = true; register(); } };
    if (isServer) ModAPI.addEventListener("bootstrap", REG["blocks-pack"].run); else ModAPI.addEventListener("load", REG["blocks-pack"].run);
    return DEFS;
  }

  var DEFS;
  try {
    ModAPI.dedicatedServer.appendCode(ArcadeBlocksRegister);
    DEFS = ArcadeBlocksRegister();
  } catch (e) { console.error("[blocks-pack] registration failed", e); return; }

  // ---------- textures (client only) ----------
  function T(name, paint) { return ArcadeCommon.tex(name, paint); }
  function noise(px, rnd, base, amp) {
    for (var y = 0; y < 16; y++) for (var x = 0; x < 16; x++) {
      var n = (rnd() - 0.5) * amp; px(x, y, base[0] + n, base[1] + n, base[2] + n);
    }
  }
  var TEX = {
    ruby_ore: function () { return T("ruby_ore", function (px, rnd) {
      noise(px, rnd, [128, 128, 130], 26);
      for (var k = 0; k < 6; k++) {
        var cx = 1 + Math.floor(rnd() * 13), cy = 1 + Math.floor(rnd() * 13);
        [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(function (o) { px(cx + o[0], cy + o[1], 205, 20, 55); });
        px(cx, cy, 255, 120, 140); px(cx + 1, cy + 1, 140, 5, 35);
      }
    }); },
    ruby_block: function () { return T("ruby_block", function (px, rnd) {
      for (var y = 0; y < 16; y++) for (var x = 0; x < 16; x++) {
        var d = Math.abs(((x + y) % 8) - 4) + Math.abs(((x - y + 16) % 8) - 4);
        var l = 175 - d * 9 + (rnd() - 0.5) * 12;
        px(x, y, l + 40, 12 + d * 2, 40 + d * 3);
        if (x === 0 || y === 0 || x === 15 || y === 15) px(x, y, 110, 5, 28);
      }
      px(3, 3, 255, 170, 185); px(4, 3, 255, 140, 160); px(3, 4, 255, 140, 160);
    }); },
    glow_block: function () { return T("glow_block", function (px, rnd) {
      for (var y = 0; y < 16; y++) for (var x = 0; x < 16; x++) {
        var d = Math.sqrt((x - 7.5) * (x - 7.5) + (y - 7.5) * (y - 7.5)) / 10.6;
        var v = 1 - d;
        px(x, y, 255, 200 + 55 * v + (rnd() - 0.5) * 10, 70 + 150 * v * v);
        if (x === 0 || y === 0 || x === 15 || y === 15) px(x, y, 190, 130, 30);
        else if (x === 1 || y === 1 || x === 14 || y === 14) px(x, y, 255, 215, 90);
      }
    }); },
    bounce_block: function () { return T("bounce_block", function (px, rnd) {
      noise(px, rnd, [86, 196, 62], 14);
      for (var y = 0; y < 16; y++) for (var x = 0; x < 16; x++) {
        if (x === 0 || y === 0 || x === 15 || y === 15) px(x, y, 38, 120, 30);
      }
      // chevrons pointing up
      [[5, 245], [10, 215]].forEach(function (r) {
        for (var i = 0; i < 5; i++) { px(7 - i + 1, r[0] + i, r[1], 255, 160); px(8 + i - 1, r[0] + i, r[1], 255, 160); }
      });
    }); },
    marble: function () { return T("marble", function (px, rnd) {
      noise(px, rnd, [236, 236, 242], 10);
      for (var v = 0; v < 3; v++) {
        var x = rnd() * 16, y = 0, dx = (rnd() - 0.5) * 1.2;
        for (var s = 0; s < 22; s++) {
          px(x, y, 150, 152, 168); if (rnd() < 0.5) px(x + 1, y, 190, 192, 205);
          y += 0.8; x += dx + (rnd() - 0.5) * 1.1; dx *= 0.9;
        }
      }
    }); },
    marble_bricks: function () { return T("marble_bricks", function (px, rnd) {
      for (var y = 0; y < 16; y++) for (var x = 0; x < 16; x++) {
        var row = Math.floor(y / 4), off = (row % 2) * 4;
        var mortar = (y % 4 === 3) || (((x + off) % 8) === 7);
        var n = (rnd() - 0.5) * 8;
        if (mortar) px(x, y, 168 + n, 170 + n, 182 + n);
        else px(x, y, 246 + n, 246 + n, 250 + n);
      }
    }); },
    neon_brick: function () { return T("neon_brick", function (px, rnd) {
      for (var y = 0; y < 16; y++) for (var x = 0; x < 16; x++) {
        var row = Math.floor(y / 4), off = (row % 2) * 4;
        var bx = Math.floor((x + off) / 8);
        var mortar = (y % 4 === 3) || (((x + off) % 8) === 7);
        var edge = !mortar && ((y % 4 === 0) || ((x + off) % 8 === 0));
        var pink = ((bx + row) % 2 === 0);
        if (mortar) px(x, y, 12, 10, 28);
        else if (edge) px(x, y, pink ? 255 : 40, pink ? 50 : 235, pink ? 210 : 255);
        else px(x, y, pink ? 70 : 20, pink ? 14 : 62, pink ? 70 : 78);
      }
    }); }
  };
  var NAMES = { ruby_ore: "Ruby Ore", ruby_block: "Block of Ruby", glow_block: "Glow Block", bounce_block: "Bounce Block",
    marble: "Marble", marble_bricks: "Marble Bricks", neon_brick: "Neon Brick" };

  var iconUrl = null;
  try { iconUrl = TEX.ruby_block(); ModAPI.meta.icon(iconUrl); } catch (e) { }

  ArcadeCommon.onSink(async function () {
    var items = {};
    DEFS.forEach(function (d) { items[d.id] = true; });
    ModAPI.addEventListener("lib:asyncsink:registeritems", function (renderItem) {
      DEFS.forEach(function (d) {
        var b = globalThis.__arcade && globalThis.__arcade.blocks[d.id];
        if (b) { try { renderItem.registerBlock(b, ModAPI.util.str(d.id)); } catch (e) { console.error("[blocks-pack] renderItem", d.id, e); } }
      });
    });
    for (var i = 0; i < DEFS.length; i++) {
      var d = DEFS[i];
      try { await ArcadeCommon.blockAssets(d.id, NAMES[d.id] || d.id, await ArcadeCommon.png("blocks-pack", d.id + ".png", TEX[d.id], 16)); }
      catch (e) { console.error("[blocks-pack] assets failed for " + d.id, e); }
    }
    console.log("[blocks-pack] textures staged");
    ArcadeCommon.requestRefresh();
  });
})();
