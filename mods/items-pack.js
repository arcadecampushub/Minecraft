/* items-pack: Ruby items  (Arcade Campus, ModAPI / EaglerForgeInjector 2.7.x, Eaglercraft 1.8.8)
 * needs: blocks-pack  (Ruby Ore smelts into Ruby, Ruby Block <-> 9 Rubies)
 * Adds: Ruby, Ruby Sword, Ruby Pickaxe, Ruby Axe, Ruby Shovel, Ruby Apple (food) + recipes.
 * Textures are generated at runtime with <canvas>.
 */
(function ItemsPackMod() {
  try {
    ModAPI.meta.title("Ruby Items");
    ModAPI.meta.version("1.0.0");
    ModAPI.meta.description("Ruby gem, Ruby tools (sword, pickaxe, axe, shovel), Ruby Apple and recipes. Needs blocks-pack.");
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
  function ArcadeItemsRegister(isServer) {
    var G = globalThis;
    G.__arcade = G.__arcade || { blocks: {}, items: {} };
    var NAMES = { ruby: "Ruby", ruby_sword: "Ruby Sword", ruby_pickaxe: "Ruby Pickaxe", ruby_axe: "Ruby Axe", ruby_shovel: "Ruby Shovel", ruby_apple: "Ruby Apple" };
    function setNames() {
      try { if (G.AsyncSink && G.AsyncSink.L10N) { Object.keys(NAMES).forEach(function (k) { G.AsyncSink.L10N.set("item." + k + ".name", NAMES[k]); }); return true; } } catch (e) { }
      return false;
    }
    if (!setNames()) { var tries = 0, iv = setInterval(function () { if (setNames() || ++tries > 60) clearInterval(iv); }, 250); }
    var TOOL_STATS = { harvest: 3, uses: 900, eff: 7.5, dmg: 2.5, ench: 18 };

    var IS112 = !!ModAPI.is_1_12;
    var IDS112 = { ruby: 4200, ruby_sword: 4201, ruby_pickaxe: 4202, ruby_axe: 4203, ruby_shovel: 4204, ruby_apple: 4205 }; // fixed ids on 1.12 (same table as common_m1s)
    function register() {
      var ItemClass = ModAPI.reflect.getClassById("net.minecraft.item.Item");
      var tabs = ModAPI.reflect.getClassById("net.minecraft.creativetab.CreativeTabs").staticVariables;
      if (IS112) { var T = tabs; tabs = { tabMaterials: T.MATERIALS, tabCombat: T.COMBAT, tabTools: T.TOOLS, tabFood: T.FOOD }; }
      var made = 0;

      // custom tool material (enum constructor: name, ordinal, harvestLevel, maxUses, efficiency, damage, enchantability)
      var material = null;
      try {
        var TM = ModAPI.reflect.getClassById("net.minecraft.item.Item$ToolMaterial");
        material = TM.constructors[0](ModAPI.util.str("RUBY"), 5, TOOL_STATS.harvest, TOOL_STATS.uses, TOOL_STATS.eff, TOOL_STATS.dmg, TOOL_STATS.ench);
      } catch (e) {
        console.error("[items-pack] custom ToolMaterial failed, falling back to diamond stats", e);
        try { material = ModAPI.reflect.getClassById("net.minecraft.item.Item$ToolMaterial").staticVariables.EMERALD; } catch (e2) { }
      }

      function reg(id, item) {
        item.$setUnlocalizedName(ModAPI.util.str(id));
        ItemClass.staticMethods.registerItem.method(IS112 ? IDS112[id] : ModAPI.keygen.item(id), ModAPI.util.str(id), item);
        G.__arcade.items[id] = item;
        ModAPI.items[id] = item;
        made++;
        return item;
      }
      function attempt(id, fn) { try { return fn(); } catch (e) { console.error("[items-pack] failed to register " + id, e); } }

      attempt("ruby", function () {
        var itemSuper = ModAPI.reflect.getSuper(ItemClass, function (x) { return x.length === 1; });
        function Ruby() { itemSuper(this); this.$setCreativeTab(tabs.tabMaterials); }
        ModAPI.reflect.prototypeStack(ItemClass, Ruby);
        reg("ruby", new Ruby());
      });
      if (material) {
        var C = function (n) { return ModAPI.reflect.getClassById("net.minecraft.item." + n); };
        attempt("ruby_sword", function () { reg("ruby_sword", C("ItemSword").constructors[0](material).$setCreativeTab(tabs.tabCombat)); });
        attempt("ruby_pickaxe", function () { reg("ruby_pickaxe", C("ItemPickaxe").constructors[0](material).$setCreativeTab(tabs.tabTools)); });
        attempt("ruby_axe", function () {
          var axe = C("ItemAxe").constructors[0](material);
          // 1.12 ItemAxe reads ATTACK_DAMAGES[material.ordinal] (5 vanilla entries) -> set damage / speed of the custom material ourselves
          if (IS112) { axe.$damageVsEntity = 6.0 + TOOL_STATS.dmg; axe.$attackSpeed = -3.0; }
          reg("ruby_axe", axe.$setCreativeTab(tabs.tabTools));
        });
        attempt("ruby_shovel", function () { reg("ruby_shovel", C("ItemSpade").constructors[0](material).$setCreativeTab(tabs.tabTools)); });
      }
      attempt("ruby_apple", function () {
        // ItemFood(int amount, float saturation, boolean isWolfFood)
        var food = ModAPI.reflect.getClassById("net.minecraft.item.ItemFood").constructors[0](10, 1.4, 0);
        food.$setAlwaysEdible();
        food.$setCreativeTab(tabs.tabFood);
        reg("ruby_apple", food);
      });
      console.log("[items-pack] registered " + made + " items");
    }

    function recipes112() { // 1.12: JSON recipes (CraftingManager.func_193376_a parses, func_193379_a registers)
      var A = G.__arcade, ok = 0, it = A.items, bl = A.blocks;
      var CM = ModAPI.reflect.getClassById("net.minecraft.item.crafting.CraftingManager");
      var JO = ModAPI.reflect.getClassByName("JSONObject").constructors.findLast(function (x) { return x.length === 1; });
      function add(name, json) { try { CM.staticMethods.func_193379_a.method(ModAPI.util.str("arcade_" + name), CM.staticMethods.func_193376_a.method(JO(ModAPI.util.str(JSON.stringify(json))))); ok++; } catch (e) { console.error("[items-pack] recipe " + name + " failed", e); } }
      function I(n, c) { var o = { item: "minecraft:" + n, data: 0 }; if (c) o.count = c; return o; }
      function shaped(res, n, rows, key) { var k = {}; Object.keys(key).forEach(function (c) { k[c] = I(key[c]); }); add(res + (n > 1 ? "_x" + n : ""), { type: "crafting_shaped", pattern: rows, key: k, result: I(res, n) }); }
      function shapeless(res, n, ings) { add(res + "_sl", { type: "crafting_shapeless", ingredients: ings.map(function (x) { return I(x); }), result: I(res, n) }); }
      if (it.ruby && bl.ruby_block) { shaped("ruby_block", 1, ["RRR", "RRR", "RRR"], { R: "ruby" }); shapeless("ruby", 9, ["ruby_block"]); }
      if (it.ruby) {
        if (it.ruby_sword) shaped("ruby_sword", 1, ["R", "R", "S"], { R: "ruby", S: "stick" });
        if (it.ruby_pickaxe) shaped("ruby_pickaxe", 1, ["RRR", " S ", " S "], { R: "ruby", S: "stick" });
        if (it.ruby_axe) shaped("ruby_axe", 1, ["RR", "RS", " S"], { R: "ruby", S: "stick" });
        if (it.ruby_shovel) shaped("ruby_shovel", 1, ["R", "S", "S"], { R: "ruby", S: "stick" });
        if (it.ruby_apple) shapeless("ruby_apple", 1, ["apple", "ruby"]);
      }
      if (it.ruby && bl.ruby_ore) {
        try {
          var FR = ModAPI.reflect.getClassById("net.minecraft.item.crafting.FurnaceRecipes"), fr = FR.staticMethods.instance.method();
          FR.methods.addSmeltingRecipeForBlock.method(fr, bl.ruby_ore, ModAPI.reflect.getClassById("net.minecraft.item.ItemStack").constructors[4](it.ruby, 1), 1.0); ok++;
        } catch (e) { console.error("[items-pack] smelting failed", e); }
      }
      console.log("[items-pack] registered " + ok + " recipes (1.12)");
    }
    function recipes() {
      if (IS112) return recipes112();
      var A = G.__arcade, ok = 0;
      try {
        var ObjectClass = ModAPI.reflect.getClassById("java.lang.Object").class;
        var CharCls = ModAPI.reflect.getClassById("java.lang.Character");
        var ItemStack = ModAPI.reflect.getClassById("net.minecraft.item.ItemStack");
        var CM = ModAPI.reflect.getClassById("net.minecraft.item.crafting.CraftingManager");
        var cm = CM.staticMethods.getInstance.method();
        function ch(c) { return CharCls.staticMethods.valueOf.method(c.charCodeAt(0)); }
        function ref(thing) { return (thing && thing.getRef) ? thing.getRef() : thing; }
        function isBlock(x) { return Object.keys(A.blocks).some(function (k) { return A.blocks[k] === x; }); }
        // ItemStack constructors (source order): 0 (Block) 1 (Block,int) 2 (Block,int,int) 3 (Item) 4 (Item,int) 5 (Item,int,int)
        function stack(item, n) { return isBlock(item) ? ItemStack.constructors[1](ref(item), n) : ItemStack.constructors[4](ref(item), n); }
        function shaped(result, n, rows, legend) {
          var args = rows.map(function (r) { return ModAPI.util.str(r); });
          Object.keys(legend).forEach(function (k) { args.push(ch(k)); args.push(ref(legend[k])); });
          CM.methods.addRecipe.method(cm, stack(result, n), ModAPI.util.makeArray(ObjectClass, args));
          ok++;
        }
        function shapeless(result, n, ingredients) {
          CM.methods.addShapelessRecipe.method(cm, stack(result, n), ModAPI.util.makeArray(ObjectClass, ingredients.map(ref)));
          ok++;
        }
        var it = A.items, bl = A.blocks;
        var stick = ModAPI.items.stick, apple = ModAPI.items.apple;
        function t(name, fn) { try { fn(); } catch (e) { console.error("[items-pack] recipe " + name + " failed", e); } }
        if (it.ruby && bl.ruby_block) {
          t("ruby_block", function () { shaped(bl.ruby_block, 1, ["RRR", "RRR", "RRR"], { R: it.ruby }); });
          t("ruby_from_block", function () { shapeless(it.ruby, 9, [bl.ruby_block]); });
        }
        if (it.ruby) {
          if (it.ruby_sword) t("sword", function () { shaped(it.ruby_sword, 1, ["R", "R", "S"], { R: it.ruby, S: stick }); });
          if (it.ruby_pickaxe) t("pickaxe", function () { shaped(it.ruby_pickaxe, 1, ["RRR", " S ", " S "], { R: it.ruby, S: stick }); });
          if (it.ruby_axe) t("axe", function () { shaped(it.ruby_axe, 1, ["RR", "RS", " S"], { R: it.ruby, S: stick }); });
          if (it.ruby_shovel) t("shovel", function () { shaped(it.ruby_shovel, 1, ["R", "S", "S"], { R: it.ruby, S: stick }); });
          if (it.ruby_apple) t("apple", function () { shapeless(it.ruby_apple, 1, [apple, it.ruby]); });
        }
        // smelting: Ruby Ore -> Ruby (1.0 xp)
        if (it.ruby && bl.ruby_ore) {
          t("smelting", function () {
            var FR = ModAPI.reflect.getClassById("net.minecraft.item.crafting.FurnaceRecipes");
            var fr = FR.staticMethods.instance.method();
            FR.methods.addSmeltingRecipeForBlock.method(fr, bl.ruby_ore, stack(it.ruby, 1), 1.0);
            ok++;
          });
        }
      } catch (e) { console.error("[items-pack] recipes failed", e); }
      console.log("[items-pack] registered " + ok + " recipes");
    }

    var recipesDone = false;
    function recipesOnce() { if (recipesDone) return; recipesDone = true; recipes(); }
    // mods can execute in any order: run after blocks-pack through G.__m1reg
    var REG = G.__m1reg = G.__m1reg || {}, done = false;
    REG["items-pack"] = { run: function () { if (done) return; done = true; if (REG["blocks-pack"]) REG["blocks-pack"].run(); register(); recipesOnce(); } };
    if (isServer) ModAPI.addEventListener("bootstrap", REG["items-pack"].run); else ModAPI.addEventListener("load", REG["items-pack"].run);
    return true;
  }

  try {
    ModAPI.dedicatedServer.appendCode(ArcadeItemsRegister);
    ArcadeItemsRegister();
  } catch (e) { console.error("[items-pack] registration failed", e); return; }

  // ---------- textures (client only) ----------
  function T(name, paint) { return ArcadeCommon.tex(name, paint); }
  function line(px, pts, c) { pts.forEach(function (p) { px(p[0], p[1], c[0], c[1], c[2]); }); }
  var WOOD = [120, 82, 40], WOOD_D = [78, 52, 22], RUBY = [210, 24, 60], RUBY_L = [255, 130, 150], RUBY_D = [130, 6, 36];
  function handle(px, x0, y0, n) {
    for (var i = 0; i < n; i++) { px(x0 + i, y0 - i, WOOD[0], WOOD[1], WOOD[2]); px(x0 + i + 1, y0 - i, WOOD_D[0], WOOD_D[1], WOOD_D[2]); }
  }
  function gem(px, c, rnd) {
    px(c[0], c[1], RUBY[0], RUBY[1], RUBY[2]);
  }
  var TEX = {
    ruby: function () { return T("ruby", function (px) {
      // faceted gem, 12x11
      var shape = ["....XXXXXX....", "..XXXXXXXXXX..", ".XXXXXXXXXXXX.", "XXXXXXXXXXXXXX", ".XXXXXXXXXXXX.", "..XXXXXXXXXX..", "...XXXXXXXX...", "....XXXXXX....", ".....XXXX.....", "......XX......"];
      for (var y = 0; y < shape.length; y++) for (var x = 0; x < 14; x++) {
        if (shape[y][x] !== "X") continue;
        var px0 = x + 1, py0 = y + 3;
        var light = (x + y < 9) ? 1 : (x - y > 5 ? 0 : -1);
        var c = light === 1 ? RUBY_L : (light === -1 ? RUBY_D : RUBY);
        if (x > 3 && x < 10 && y > 1 && y < 6) c = RUBY;
        var edge = (x === 0 || x === 13 || y === 0 || y === shape.length - 1 || shape[y][x - 1] === "." || shape[y][x + 1] === "." || (y > 0 && shape[y - 1][x] === ".") || (y < shape.length - 1 && shape[y + 1][x] === "."));
        if (edge) c = [96, 4, 28];
        px(px0, py0, c[0], c[1], c[2]);
      }
      px(5, 5, 255, 220, 230); px(6, 5, 255, 190, 205); px(5, 6, 255, 190, 205);
    }); },
    ruby_sword: function () { return T("ruby_sword", function (px) {
      handle(px, 1, 14, 5);               // grip
      for (var i = -2; i <= 2; i++) px(5 + i + 1, 9 + i + 1 - 2, 90, 60, 30); // guard (perpendicular)
      for (var k = 0; k < 8; k++) {       // blade
        px(7 + k, 8 - k, RUBY[0], RUBY[1], RUBY[2]);
        px(8 + k, 8 - k, RUBY_L[0], RUBY_L[1], RUBY_L[2]);
        px(7 + k, 9 - k, RUBY_D[0], RUBY_D[1], RUBY_D[2]);
      }
      px(14, 1, 255, 200, 215); px(15, 0, 255, 180, 200);
    }); },
    ruby_pickaxe: function () { return T("ruby_pickaxe", function (px) {
      handle(px, 2, 14, 10);
      for (var t = -6; t <= 5; t++) {
        var x = 10 + t, y = 2 + Math.floor(t * t / 9);
        px(x, y, RUBY[0], RUBY[1], RUBY[2]); px(x, y + 1, RUBY_D[0], RUBY_D[1], RUBY_D[2]);
        if (t > -4 && t < 3) px(x, y - 1 < 0 ? 0 : y - 1, RUBY_L[0], RUBY_L[1], RUBY_L[2]);
      }
    }); },
    ruby_axe: function () { return T("ruby_axe", function (px) {
      handle(px, 2, 14, 10);
      var rows = [[8, 12], [8, 13], [9, 13], [9, 12], [10, 12], [10, 11]];
      for (var y = 1; y <= 7; y++) for (var x = 8; x <= 14; x++) {
        if (x - 8 + (y - 1) * 0.9 > 9.5) continue; if (x < 8 + (y > 4 ? (y - 4) : 0)) continue;
        px(x, y, RUBY[0], RUBY[1], RUBY[2]);
        if (y === 1 || x === 14) px(x, y, RUBY_L[0], RUBY_L[1], RUBY_L[2]);
        if (y === 7 || x === 8 + (y > 4 ? (y - 4) : 0)) px(x, y, RUBY_D[0], RUBY_D[1], RUBY_D[2]);
      }
    }); },
    ruby_shovel: function () { return T("ruby_shovel", function (px) {
      handle(px, 2, 14, 9);
      for (var y = 1; y <= 6; y++) for (var x = 9; x <= 14; x++) {
        var dx = x - 11.5, dy = y - 3.5;
        if (dx * dx / 6.5 + dy * dy / 9.5 > 1) continue;
        var c = (dx + dy < -1.5) ? RUBY_L : ((dx + dy > 2) ? RUBY_D : RUBY);
        px(x, y, c[0], c[1], c[2]);
      }
    }); },
    ruby_apple: function () { return T("ruby_apple", function (px, rnd) {
      for (var y = 0; y < 16; y++) for (var x = 0; x < 16; x++) {
        var dx = x - 7.5, dy = y - 9.2;
        var d = Math.sqrt(dx * dx * 0.85 + dy * dy);
        if (d > 5.6) continue;
        var shade = 1 - (dx + dy + 6) / 20;
        var r = 200 + 55 * shade * 0.4, g = 18 + 30 * shade, b = 48 + 20 * shade;
        if (d > 4.8) { r = 120; g = 8; b = 30; }
        px(x, y, r, g, b);
      }
      px(7, 3, 90, 60, 25); px(7, 4, 90, 60, 25); px(8, 2, 70, 170, 60); px(9, 2, 70, 170, 60); px(10, 3, 50, 140, 45); px(9, 3, 70, 170, 60);
      // ruby sparkle
      px(5, 7, 255, 235, 240); px(5, 8, 255, 200, 215); px(6, 7, 255, 200, 215);
      px(10, 11, 255, 140, 160);
    }); }
  };
  var NAMES = { ruby: "Ruby", ruby_sword: "Ruby Sword", ruby_pickaxe: "Ruby Pickaxe", ruby_axe: "Ruby Axe", ruby_shovel: "Ruby Shovel", ruby_apple: "Ruby Apple" };
  var TOOLS = { ruby_sword: 1, ruby_pickaxe: 1, ruby_axe: 1, ruby_shovel: 1 };

  try { ModAPI.meta.icon(TEX.ruby()); } catch (e) { }

  ArcadeCommon.onSink(async function () {
    ModAPI.addEventListener("lib:asyncsink:registeritems", function (renderItem) {
      Object.keys(NAMES).forEach(function (id) {
        var it = globalThis.__arcade && globalThis.__arcade.items[id];
        if (it) { try { renderItem.registerItem(it, ModAPI.util.str(id)); } catch (e) { console.error("[items-pack] renderItem", id, e); } }
      });
    });
    var ids = Object.keys(NAMES);
    for (var i = 0; i < ids.length; i++) {
      try { await ArcadeCommon.itemAssets(ids[i], NAMES[ids[i]], await ArcadeCommon.png("items-pack", ids[i] + ".png", TEX[ids[i]], 16), !!TOOLS[ids[i]]); }
      catch (e) { console.error("[items-pack] assets failed for " + ids[i], e); }
    }
    console.log("[items-pack] textures staged");
    ArcadeCommon.requestRefresh();
  });
})();
