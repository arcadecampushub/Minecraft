/* m1-food: Cheese, Toast, Cheese Sandwich, Blueberries (plantable berry bush that also grows wild in new chunks), Berry Pie,
 * Golden Cheese, Golden Berries, Berry Juice (drink, returns the glass bottle). */
(function M1FoodMod() {
  try {
    ModAPI.meta.title("M1 Food");
    ModAPI.meta.version("1.1.0");
    ModAPI.meta.description("Cheese, toast, sandwich, berry bush crop (wild bushes in new chunks), pie, golden foods, berry juice.");
    ModAPI.meta.credits("By Arcade Campus");
  } catch (e) { }


  // ---- ArcadeCommon (client side helper, inlined into every content pack; the first pack to run creates it, the others share it) ----
  var ArcadeCommon = (globalThis.__ArcadeCommon && globalThis.__ArcadeCommon.v >= 7) ? globalThis.__ArcadeCommon : (globalThis.__ArcadeCommon = (function () {
    var AC = { v: 7 };
    AC.prng = function (seed) {
      var s = (seed >>> 0) || 1;
      return function () { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
    };
    AC.hash = function (str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
    // canvas fallback texture: paint(px, rnd, w, h) with px(x,y,r,g,b[,a]); returns a PNG data URL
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

    // mod base URL (.../mods/): prefer a URL of a file in a "mods" folder (test pages may list other scripts first)
    AC.urlList = function () {
      var urls = [];
      try { new URLSearchParams(location.search).getAll("mod").forEach(function (u) { urls.push(u); }); } catch (e) { }
      try { (eaglercraftXOpts.Mods || []).forEach(function (u) { urls.push(u); }); } catch (e) { }
      try { if (document.currentScript && document.currentScript.src) urls.push(document.currentScript.src); } catch (e) { }
      return urls.filter(function (u) { return typeof u === "string" && !/^(data|blob):/.test(u); });
    };
    AC.libUrl = function () {
      if (window.ARCADE_MODS_BASE) return window.ARCADE_MODS_BASE.replace(/\/?$/, "/") + "lib/AsyncSink.js";
      var urls = AC.urlList(), i, u, m;
      for (i = 0; i < urls.length; i++) { u = urls[i]; if (/\/lib\/AsyncSink\.js(\?|#|$)/.test(u)) return u; }
      for (i = 0; i < urls.length; i++) { u = urls[i]; m = u.match(/^(.*\/lib\/)tex-loader\.js(\?|#|$)/); if (m) return m[1] + "AsyncSink.js"; }
      for (i = 0; i < urls.length; i++) { u = urls[i]; m = u.match(/^((?:https?:)?.*\/mods\/)[^\/]+\.js(?:[?#].*)?$/); if (m) return m[1] + "lib/AsyncSink.js"; }
      for (i = 0; i < urls.length; i++) {
        u = urls[i];
        if (/^https?:|^\//.test(u)) { m = u.match(/^(.*\/)(?:lib\/)?[^\/]*\.js(?:[?#].*)?$/); if (m) return m[1] + "lib/AsyncSink.js"; }
      }
      return null;
    };

    // ---- ArcadeTex: PNG-first texture loader. tex/<modId>/<file> PNGs override the canvas fallbacks. ----
    var AT = globalThis.ArcadeTex = globalThis.ArcadeTex || { loaded: [], fallback: [] };
    AT.base = function () { var u = AC.libUrl(); return u ? u.replace(/lib\/AsyncSink\.js(\?.*)?$/, "") : null; };
    function pngSize(b) { return (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) ? { w: (b[16] << 24 | b[17] << 16 | b[18] << 8 | b[19]) >>> 0, h: (b[20] << 24 | b[21] << 16 | b[22] << 8 | b[23]) >>> 0 } : null; }
    // load(modId, fileName, fallbackFn[, w, h]) -> Promise<ArrayBuffer|dataURL>. A PNG of the right size is used as is (no decode/re-encode);
    // other sizes are resampled to w x h (default 16x16).
    AT.load = async function (modId, file, fallback, w, h) {
      w = w || 16; h = h || w;
      var base = AT.base();
      if (base) {
        try {
          var r = await fetch(base + "tex/" + modId + "/" + file);
          if (r.ok) {
            var buf = await r.arrayBuffer(), sz = pngSize(new Uint8Array(buf));
            if (sz) { // (a non-PNG 200 answer, e.g. an SPA index page, falls through to the fallback)
              AT.loaded.push(modId + "/" + file);
              if (sz.w === w && sz.h === h) return buf;
              var bmp = await createImageBitmap(new Blob([buf], { type: "image/png" }));
              var c = document.createElement("canvas"); c.width = w; c.height = h;
              var ctx = c.getContext("2d"); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
              ctx.drawImage(bmp, 0, 0, w, h);
              try { bmp.close(); } catch (e) { }
              return await new Promise(function (res) { c.toBlob(function (b) { res(b.arrayBuffer()); }, "image/png"); });
            }
          }
        } catch (e) { console.warn("[ArcadeTex] could not use " + modId + "/" + file + ", using fallback", e); }
      }
      AT.fallback.push(modId + "/" + file);
      return typeof fallback === "function" ? fallback() : fallback;
    };
    AC.png = function (modId, file, fallback, w, h) { return AT.load(modId, file, fallback, w, h); };

    // AsyncSinkLib is an in-memory pack, but the game asks it first for EVERY resource; with the stock lib each miss is an async
    // IndexedDB request (a resource reload took minutes, sounds could stall the game). lib/AsyncSink.js (stage6) answers misses from
    // memory itself; this installs the same middleware when an older AsyncSink.js is loaded.
    AC.fastMiss = function () {
      try {
        var A = globalThis.AsyncSink;
        if (!A || !A.MIDDLEWARE || A.fastMiss !== undefined) return;
        A.fastMiss = true;
        A.MIDDLEWARE.push(function (ev) {
          if (!A.fastMiss || typeof ev.file !== "string" || ev.file.indexOf("resourcepacks/AsyncSinkLib/") !== 0) return;
          var rest = ev.file.slice(27);
          if (rest === "pack.mcmeta" || rest === "pack.png") return;
          if (ev.method === "exists") { ev.shim = true; ev.shimOutput = false; } else if (ev.method === "read") { ev.shim = true; ev.shimOutput = null; }
        });
      } catch (e) { }
    };
    var sinkTimer = null;
    AC.onSink = function (cb) {
      var fired = false;
      AC.stageBegin();
      function go() {
        if (fired) return; fired = true;
        AC.fastMiss();
        var done = function () { AC.stageEnd(); };
        try { var r = cb(); if (r && r.then) r.then(done, function (e) { console.error("[arcade] asset setup failed", e); done(); }); else done(); }
        catch (e) { console.error("[arcade] asset setup failed", e); done(); }
      }
      if (globalThis.AsyncSink) { setTimeout(go, 0); return; }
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

    // ---- ONE resource reload for all content packs ----
    // Every pack's staging is counted (stageBegin/stageEnd); the reload runs once everything is staged and all mods have loaded,
    // instead of one reload per pack. A full reload costs seconds, so it must not run again and again during play.
    AC._lastRM = { t: 0, packs: "" }; AC._lastAtlas = 0; AC._pending = 0; AC._allLoaded = false; AC._reloads = 0;
    (function () { // the game logs every resource reload and every texture atlas it builds: used to wait until the game's own loading is over
      var oi = console.info;
      console.info = function () {
        try {
          var m = String(arguments[0]), r = m.match(/Reloading ResourceManager: (.*)$/);
          if (r) AC._lastRM = { t: Date.now(), packs: r[1] }; else if (/textures-atlas|Caught error stitching/.test(m)) AC._lastAtlas = Date.now();
        } catch (e) { }
        return oi.apply(this, arguments);
      };
    })();
    // "load" (all mods executed) only has to START the first reload early; a reload that already ran or runs covers it (an extra full
    // reload here was a second multi-second freeze). Items registered after a reload started request their own (__arcadeAfterRegister).
    try { ModAPI.addEventListener("load", function () { AC._allLoaded = true; if (!AC._reloads && !refreshRunning) AC.requestRefresh(); }); } catch (e) { }
    // safety: never wait for "load" forever. (Before stage6 this fired unconditionally and caused a SECOND full resource reload ~2 min
    // after page load, i.e. a multi-second freeze while playing.)
    setTimeout(function () { AC._allLoaded = true; if (!AC._reloads && !refreshRunning) AC.requestRefresh(); }, 120000);
    AC.stageBegin = function () { AC._pending++; };
    AC.stageEnd = function () { AC._pending = Math.max(0, AC._pending - 1); AC.requestRefresh(); };
    var refreshTimer = null, refreshRunning = false, refreshAgain = false, firstReq = 0;
    AC.requestRefresh = function () {
      if (!firstReq) firstReq = Date.now();
      if (refreshRunning) { if (!refreshAgain) console.log("[arcade] resources changed during the reload, one more reload afterwards"); refreshAgain = true; return; }
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(function run() {
        refreshTimer = null;
        // wait for the other packs and the "load" event (max 45 s after the first request): one reload instead of two
        if ((AC._pending > 0 || !AC._allLoaded) && Date.now() - firstReq < 45000) { refreshTimer = setTimeout(run, 500); return; }
        refreshRunning = true; refreshAgain = false;
        AC.doRefresh().catch(function (e) { console.error("[arcade] resource refresh failed", e); }).then(function () {
          refreshRunning = false;
          if (refreshAgain) { refreshAgain = false; firstReq = Date.now(); AC.requestRefresh(); }
        });
      }, 700);
    };
    function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    AC.doRefresh = async function () {
      var repo = ModAPI.mc.mcResourcePackRepository;
      var upd = ModAPI.hooks.methods[ModAPI.util.getMethodFromPackage("net.minecraft.client.resources.ResourcePackRepository", "updateRepositoryEntriesAll")];
      var setRepos = ModAPI.hooks.methods[ModAPI.util.getMethodFromPackage("net.minecraft.client.resources.ResourcePackRepository", "setRepositories")];
      var all = null, allIdx = -1, i, k;
      for (k = 0; k < 20 && !all; k++) {
        await ModAPI.promisify(upd)(repo.getRef());
        for (i = 0; i < repo.repositoryEntriesAll.size(); i++) {
          var e = repo.repositoryEntriesAll.get(i);
          if (ModAPI.util.ustr(e.reResourcePack.resourcePackFile.getRef()) === "AsyncSinkLib") { all = e; allIdx = i; break; }
        }
        if (!all) await sleep(500);
      }
      if (!all) { console.warn("[arcade] AsyncSinkLib resource pack not found; textures will be missing"); return; }
      var already = false;
      for (i = 0; i < repo.repositoryEntries.size(); i++) {
        if (ModAPI.util.ustr(repo.repositoryEntries.get(i).reResourcePack.resourcePackFile.getRef()) === "AsyncSinkLib") already = true;
      }
      if (!already) {
        var list = ModAPI.reflect.getClassById("java.util.ArrayList").constructors[0]();
        var rawCur = repo.getRef().$repositoryEntries;
        for (i = 0; i < rawCur.$size(); i++) list.$add(rawCur.$get(i));
        list.$add(repo.getRef().$repositoryEntriesAll.$get(allIdx));
        setRepos(repo.getRef(), list);
      }
      // the game must be past its startup (a screen or a world is shown) and a reload that is already running must have finished;
      // a reload that overlaps the game's own startup load fails ("Caught error stitching") and drops our pack
      function ready() { var mc = ModAPI.mc, now = Date.now(); return !!(mc.renderItem && (mc.currentScreen || mc.theWorld || mc.world) && now - AC._lastRM.t > 4000 && now - AC._lastAtlas > 4000); }
      for (k = 0; k < 240 && !ready(); k++) await sleep(500);
      try { ModAPI.mc.renderItem.itemModelMesher.simpleShapesCache.clear(); } catch (e) { }
      // while the async reload is in flight the render loop must not tick texture animations (null frame data crash)
      if (!AC._animHooked) {
        AC._animHooked = true;
        (ModAPI.is_1_12 ? ["updateAnimations", "tick"] : ["updateAnimations"]).forEach(function (mn) {
          var uaName = ModAPI.util.getMethodFromPackage("net.minecraft.client.renderer.texture.TextureMap", mn);
          var uaOrig = ModAPI.hooks.methods[uaName];
          if (typeof uaOrig !== "function") return;
          ModAPI.hooks.methods[uaName] = function () {
            if (AC._reloading && Date.now() - AC._reloading < 600000) return;
            return uaOrig.apply(this, arguments);
          };
        });
      }
      var t0 = Date.now();
      AC._reloading = t0; AC._reloads++;
      try { await ModAPI.promisify(ModAPI.mc.refreshResources)(); } finally { AC._reloading = 0; }
      AC.lastReloadMs = Date.now() - t0;
      if (!/AsyncSinkLib/.test(AC._lastRM.packs) && (AC._tries = (AC._tries || 0) + 1) < 3) {
        console.warn("[arcade] reload did not keep AsyncSinkLib (" + AC._lastRM.packs + "), retrying");
        await sleep(1000);
        return AC.doRefresh();
      }
      ModAPI.events.callEvent("custom:asyncsink_reloaded", {});
      ModAPI.events.callEvent("lib:asyncsink:registeritems", ModAPI.mc.renderItem);
      AC.rebuildSearch("reload");
      try { // AsyncSink nags about enabling its pack; we enabled it programmatically
        document.querySelectorAll("span").forEach(function (sp) { if (/enable the AsyncSink resource pack/.test(sp.innerText || "")) sp.remove(); });
      } catch (e) { }
      console.log("[arcade] resources reloaded with AsyncSinkLib enabled (" + AC.lastReloadMs + " ms, reload #" + AC._reloads + ")");
    };

    // ---- 1.12 creative search: the search tree is filled ONCE at game start (Minecraft.populateSearchTreeManager) and only re-indexed on a
    // resource reload. Items registered after that (our mods register at the "load" event, which can come after the game start when the mod
    // files download slowly) were missing from the search. Rebuild + re-index after registration and after our reload. (1.8.8 searches the
    // live item registry, nothing to do there.)
    var searchTimer = null;
    AC.rebuildSearch = function (why) {
      if (!ModAPI.is_1_12) return;
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        searchTimer = null;
        try {
          var H = ModAPI.hooks.methods, mc = ModAPI.mc.getRef();
          var pop = H.nmc_Minecraft_func_193986_ar, rel = H.nmcu_SearchTreeManager_onResourceManagerReload;
          var mgrKey = Object.keys(mc).find(function (k) { return mc[k] && mc[k].constructor && /SearchTreeManager$/.test(mc[k].constructor.name); });
          if (typeof pop !== "function" || typeof rel !== "function" || !mgrKey) { console.warn("[arcade] 1.12 search tree API not found"); return; }
          var t0 = Date.now();
          pop(mc);
          rel(mc[mgrKey], mc[Object.keys(mc).find(function (k) { return mc[k] && mc[k].constructor && /SimpleReloadableResourceManager$/.test(mc[k].constructor.name); })] || null);
          console.log("[arcade] 1.12 creative search rebuilt (" + why + ", " + (Date.now() - t0) + " ms)");
        } catch (e) { console.error("[arcade] creative search rebuild failed", e); }
      }, 50);
    };
    // ---- "Arcade Mods" creative tab (client only): a 13th CreativeTabs entry that lists every block/item of the loaded content mods
    // (they also stay in their vanilla tabs). Vanilla 1.8/1.12 have exactly 12 tab slots (6 on top, 6 below) and no tab pages, so the
    // tab is drawn as a 7th top tab right of the window: column 7 for the hit tests (x = 29*7 = 203 px, the vanilla formula), and while
    // the tab itself is drawn, column 1 (the plain tab sprite) with guiLeft shifted by +174 -> same place. getTabColumn/isTabInFirstRow
    // are devirtualized by TeaVM (called as plain functions), hence the hooks; the hooks only compare one reference.
    AC.setupTab = function () {
      if (AC._tabTried) return AC.tab || null;
      AC._tabTried = true;
      try {
        var IS12 = !!ModAPI.is_1_12, H = ModAPI.hooks.methods, R = ModAPI.reflect;
        var CTc = R.getClassById("net.minecraft.creativetab.CreativeTabs"), IC = R.getClassById("net.minecraft.item.Item");
        var IS = R.getClassById("net.minecraft.item.ItemStack");
        var arrKey = IS12 ? "CREATIVE_TAB_ARRAY" : "creativeTabArray";
        var old = CTc.staticVariables[arrKey], n = old.data.length;
        var grown = ModAPI.util.makeArray(CTc.class, Array.prototype.slice.call(old.data).concat([null]));
        CTc.staticVariables[arrKey] = grown;
        if (CTc.staticVariables[arrKey].data.length !== n + 1) throw new Error("could not grow " + arrKey);
        var sup = R.getSuper(CTc, function (x) { return x.length === 3; });
        function ArcTab() { sup(this, n, ModAPI.util.str("arcade")); }
        R.prototypeStack(CTc, ArcTab);
        function ref(x) { return (x && x.getRef) ? x.getRef() : x; }
        function idOf(it) { try { return it ? IC.staticMethods.getIdFromItem.method(it) : 0; } catch (e) { return 0; } }
        function contents() { // ItemBlocks + items of all loaded content mods, by id (= mod order: ids.json ranges)
          var A = globalThis.__arcade || { blocks: {}, items: {} }, seen = new Set(), out = [];
          Object.keys(A.blocks).forEach(function (k) { var ib = IC.staticMethods.getItemFromBlock.method(ref(A.blocks[k])); var id = idOf(ib); if (id > 0 && !seen.has(ib)) { seen.add(ib); out.push([id, ib]); } });
          Object.keys(A.items).forEach(function (k) { var it = ref(A.items[k]); var id = idOf(it); if (id > 0 && !seen.has(it)) { seen.add(it); out.push([id, it]); } });
          // 1.8.8 ItemBlocks live at 4300+ and items at 4200+: list blocks first, then items (each by id)
          out.sort(function (a, b) { var ab = a[0] >= 4300 || (a[0] >= 3000 && a[0] < 4096), bb = b[0] >= 4300 || (b[0] >= 3000 && b[0] < 4096); return ab !== bb ? (ab ? -1 : 1) : a[0] - b[0]; });
          return out.map(function (x) { return x[1]; });
        }
        function fill(list) { contents().forEach(function (it) { try { list.$add(IS.constructors[4](it, 1)); } catch (e) { } }); }
        var iconItem = null;
        function icon() {
          if (!iconItem) { var A = globalThis.__arcade || { items: {} }; iconItem = ref(A.items.ruby || A.items.sapphire || contents()[0] || ModAPI.items[IS12 ? "EMERALD" : "emerald"]); }
          return iconItem;
        }
        ArcTab.prototype.$getTabIconItem = IS12 ? function () { return IS.constructors[4](icon(), 1); } : function () { return icon(); };
        var dName = IS12 ? "displayAllRelevantItems" : "displayAllReleventItems";
        ArcTab.prototype["$" + dName] = function ($list) { fill($list); };
        var drawing = false;
        ArcTab.prototype.$getTabColumn = function () { return drawing ? 1 : 7; };
        ArcTab.prototype.$isTabInFirstRow = function () { return 1; };
        var TAB = new ArcTab();
        function hook(name, fn) {
          var o = H[name]; if (typeof o !== "function") { console.warn("[arcade] creative tab: no method " + name); return; }
          H[name] = function ($this) { return $this === TAB ? fn.apply(this, [o].concat([].slice.call(arguments))) : o.apply(this, arguments); };
        }
        hook("nmc_CreativeTabs_getTabColumn", function () { return drawing ? 1 : 7; });
        hook("nmc_CreativeTabs_isTabInFirstRow", function () { return 1; });
        hook("nmc_CreativeTabs_" + dName, function (o, $this, $list) { fill($list); });
        var drawKey = IS12 ? "nmcgi_GuiContainerCreative_drawTab" : "nmcgi_GuiContainerCreative_func_147051_a", drawOrig = H[drawKey];
        if (typeof drawOrig === "function") H[drawKey] = function ($gui, $tab) {
          if ($tab !== TAB) return drawOrig.apply(this, arguments);
          var gl = $gui.$guiLeft; drawing = true; $gui.$guiLeft = gl + 174;
          try { return drawOrig.apply(this, arguments); } finally { $gui.$guiLeft = gl; drawing = false; }
        };
        (function names() { if (globalThis.AsyncSink && AsyncSink.L10N) AsyncSink.L10N.set("itemGroup.arcade", "Arcade Mods"); else setTimeout(names, 500); })();
        AC.tab = TAB; AC.tabIndex = n;
        console.log("[arcade] creative tab 'Arcade Mods' added (index " + n + ")");
        return TAB;
      } catch (e) { console.error("[arcade] creative tab setup failed (items stay in their vanilla tabs)", e); return null; }
    };
    globalThis.__arcadeAfterRegister = function (modId) {
      AC.setupTab();
      AC.rebuildSearch("registered " + modId);
      // item models are baked at a resource reload for the items registered at that moment: if a reload already ran before our items
      // existed (very slow mod downloads), one more is needed or the items would render without model
      if (AC._reloads > 0 && !AC._postRegReload) { AC._postRegReload = true; console.warn("[arcade] items registered after the texture reload, reloading once more"); AC.requestRefresh(); }
    };

    AC.put = async function (path, data) {
      if (typeof data === "string" && data.indexOf("data:") === 0) data = await (await fetch(data)).arrayBuffer();
      AsyncSink.setFile("resourcepacks/AsyncSinkLib/assets/minecraft/" + path, data);
    };
    AC.blockAssets = async function (id, name, tex, extraModel) {
      AsyncSink.L10N.set("tile." + id + ".name", name);
      await AC.put("models/block/" + id + ".json", JSON.stringify(extraModel || { parent: "block/cube_all", textures: { all: "blocks/" + id } }));
      await AC.put("models/item/" + id + ".json", JSON.stringify(AC.blockItemModel(id)));
      await AC.put("blockstates/" + id + ".json", JSON.stringify({ variants: { normal: [{ model: id }] } }));
      await AC.put("textures/blocks/" + id + ".png", tex);
    };
    // item model of a block: 1.8 needs the old "thirdperson" display block; 1.12 inherits all display transforms from block/block
    AC.blockItemModel = function (id) {
      if (ModAPI.is_1_12) return { parent: "block/" + id };
      return { parent: "block/" + id, display: { thirdperson: { rotation: [10, -45, 170], translation: [0, 1.5, -2.75], scale: [0.375, 0.375, 0.375] } } };
    };
    AC.itemAssets = async function (id, name, tex, tool) {
      AsyncSink.L10N.set("item." + id + ".name", name);
      if (ModAPI.is_1_12) { // 1.9+ display keys differ; item/generated + item/handheld carry the right transforms
        await AC.put("models/item/" + id + ".json", JSON.stringify({ parent: tool ? "item/handheld" : "item/generated", textures: { layer0: "items/" + id } }));
        await AC.put("textures/items/" + id + ".png", tex);
        return;
      }
      var model = { parent: "builtin/generated", textures: { layer0: "items/" + id }, display: {
        thirdperson: tool ? { rotation: [0, -90, 55], translation: [0, 4.0, 0.5], scale: [0.85, 0.85, 0.85] } : { rotation: [-90, 0, 0], translation: [0, 1, -3], scale: [0.55, 0.55, 0.55] },
        firstperson: { rotation: [0, -135, 25], translation: [0, 4, 2], scale: [1.7, 1.7, 1.7] } } };
      await AC.put("models/item/" + id + ".json", JSON.stringify(model));
      await AC.put("textures/items/" + id + ".png", tex);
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
  // staging: entries = [{kind, id, name, file, w, h, paint, tool, layer, mat, model}]. All PNGs are fetched in parallel, then written.
  // (The resource reload is requested by ArcadeCommon.onSink when the staging callback finishes.)
  TX.stage = async function (modId, entries) {
    var ok = 0;
    var data = await Promise.all(entries.map(function (e) {
      var w = e.w || 16, h = e.h || w;
      return ArcadeCommon.png(modId, e.file, function () { return ArcadeCommon.tex(modId + "/" + e.file, e.paint, w, h); }, w, h).catch(function (err) { console.error("[" + modId + "] texture failed for " + e.file, err); return null; });
    }));
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i], url = data[i];
      if (url == null) continue;
      try {
        if (e.kind === "block") await ArcadeCommon.blockAssets(e.id, e.name, url, e.model);
        else if (e.kind === "item") await ArcadeCommon.itemAssets(e.id, e.name, url, !!e.tool);
        else if (e.kind === "armorlayer") await ArcadeCommon.put("textures/models/armor/" + e.mat + "_layer_" + e.layer + ".png", url);
        else if (e.kind === "tex") await ArcadeCommon.put(e.path, url);
        ok++;
      } catch (err) { console.error("[" + modId + "] asset failed for " + e.file, err); }
    }
    console.log("[" + modId + "] textures staged " + ok + "/" + entries.length);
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


  function M1FoodRegister(isServer) {
    // ---- Arcade content: shared registration helpers (inlined INSIDE the stringified server function; runs on client + server worker) ----
    // Works on 1.8.8 and 1.12.2 (ModAPI.is_1_12).
    var G = globalThis;
    G.__arcade = G.__arcade || { blocks: {}, items: {} };
    var H = ModAPI.hooks.methods;
    var IS112 = !!ModAPI.is_1_12;
    function C(id) { return ModAPI.reflect.getClassById(id); }
    var ItemClass = C("net.minecraft.item.Item"), BlockClass = C("net.minecraft.block.Block");
    var TABS = C("net.minecraft.creativetab.CreativeTabs").staticVariables;
    if (IS112) { // 1.8 tab names -> 1.12 CreativeTabs fields (lookups below keep using the 1.8 names). NB: 1.12 MATERIALS is the same tab as MISC.
      var T12 = { tabBlock: "BUILDING_BLOCKS", tabDecorations: "DECORATIONS", tabRedstone: "REDSTONE", tabTransport: "TRANSPORTATION", tabMisc: "MISC", tabFood: "FOOD", tabTools: "TOOLS", tabCombat: "COMBAT", tabBrewing: "BREWING", tabMaterials: "MATERIALS" };
      var TS = TABS; TABS = {}; Object.keys(T12).forEach(function (k) { TABS[k] = TS[T12[k]]; });
    }
    function ref(x) { return (x && x.getRef) ? x.getRef() : x; }
    function S(s) { return ModAPI.util.str(s); }
    function attempt(label, fn) { try { return fn(); } catch (e) { console.error("[arcade] " + label + " failed", e); return null; } }

    // ---- FIXED numeric ids (ids.json, inlined at build time). The SAME table on the client and in the server worker, independent of
    // which content mods are loaded and in which order. 1.12: blocks v112 (ItemBlock = same id) / items id. 1.8.8: blocks v188 (= the ids the
    // old keygen gave with all content mods loaded, so those worlds keep working), items id, ItemBlocks itemblock188 (an ordered range: the
    // 1.8.8 creative tabs list items by id, and two legacy block ids are vanilla item ids: 280 = stick, 314 = golden helmet).
    var IDS = G.__arcadeIdTable || (G.__arcadeIdTable = {"blocks":{"ruby_ore":{"mod":"blocks-pack","v112":3000,"v188":198},"ruby_block":{"mod":"blocks-pack","v112":3001,"v188":1578},"glow_block":{"mod":"blocks-pack","v112":3002,"v188":1574},"bounce_block":{"mod":"blocks-pack","v112":3003,"v188":1579},"marble":{"mod":"blocks-pack","v112":3004,"v188":253},"marble_bricks":{"mod":"blocks-pack","v112":3005,"v188":1677},"neon_brick":{"mod":"blocks-pack","v112":3006,"v188":314},"tin_ore":{"mod":"m1-ores","v112":3010,"v188":199},"tin_block":{"mod":"m1-ores","v112":3011,"v188":1580},"copper_ore":{"mod":"m1-ores","v112":3012,"v188":3733},"copper_block":{"mod":"m1-ores","v112":3013,"v188":1575},"silver_ore":{"mod":"m1-ores","v112":3014,"v188":200},"silver_block":{"mod":"m1-ores","v112":3015,"v188":1581},"sapphire_ore":{"mod":"m1-ores","v112":3016,"v188":3734},"sapphire_block":{"mod":"m1-ores","v112":3017,"v188":1576},"lamp_white":{"mod":"m1-decor","v112":3020,"v188":3772},"lamp_orange":{"mod":"m1-decor","v112":3021,"v188":1733},"lamp_magenta":{"mod":"m1-decor","v112":3022,"v188":2493},"lamp_light_blue":{"mod":"m1-decor","v112":3023,"v188":1606},"lamp_yellow":{"mod":"m1-decor","v112":3024,"v188":201},"lamp_lime":{"mod":"m1-decor","v112":3025,"v188":651},"lamp_pink":{"mod":"m1-decor","v112":3026,"v188":236},"lamp_gray":{"mod":"m1-decor","v112":3027,"v188":203},"lamp_silver":{"mod":"m1-decor","v112":3028,"v188":1264},"lamp_cyan":{"mod":"m1-decor","v112":3029,"v188":1488},"lamp_purple":{"mod":"m1-decor","v112":3030,"v188":3658},"lamp_blue":{"mod":"m1-decor","v112":3031,"v188":2813},"lamp_brown":{"mod":"m1-decor","v112":3032,"v188":660},"lamp_green":{"mod":"m1-decor","v112":3033,"v188":752},"lamp_red":{"mod":"m1-decor","v112":3034,"v188":2013},"lamp_black":{"mod":"m1-decor","v112":3035,"v188":3179},"concrete_white":{"mod":"m1-decor","v112":3036,"v188":2693},"concrete_orange":{"mod":"m1-decor","v112":3037,"v188":1605},"concrete_magenta":{"mod":"m1-decor","v112":3038,"v188":1734},"concrete_light_blue":{"mod":"m1-decor","v112":3039,"v188":1607},"concrete_yellow":{"mod":"m1-decor","v112":3040,"v188":202},"concrete_lime":{"mod":"m1-decor","v112":3041,"v188":3722},"concrete_pink":{"mod":"m1-decor","v112":3042,"v188":3819},"concrete_gray":{"mod":"m1-decor","v112":3043,"v188":204},"concrete_silver":{"mod":"m1-decor","v112":3044,"v188":1776},"concrete_cyan":{"mod":"m1-decor","v112":3045,"v188":1489},"concrete_purple":{"mod":"m1-decor","v112":3046,"v188":3659},"concrete_blue":{"mod":"m1-decor","v112":3047,"v188":1608},"concrete_brown":{"mod":"m1-decor","v112":3048,"v188":532},"concrete_green":{"mod":"m1-decor","v112":3049,"v188":496},"concrete_red":{"mod":"m1-decor","v112":3050,"v188":989},"concrete_black":{"mod":"m1-decor","v112":3051,"v188":3178},"glass_bricks":{"mod":"m1-decor","v112":3052,"v188":2189},"charred_planks":{"mod":"m1-decor","v112":3053,"v188":3397},"bleached_planks":{"mod":"m1-decor","v112":3054,"v188":3653},"cherry_planks":{"mod":"m1-decor","v112":3055,"v188":3654},"mossy_planks":{"mod":"m1-decor","v112":3056,"v188":3655},"polished_stone":{"mod":"m1-decor","v112":3057,"v188":280},"stone_tiles":{"mod":"m1-decor","v112":3058,"v188":2787},"sandstone_bricks":{"mod":"m1-decor","v112":3059,"v188":2190},"dark_bricks":{"mod":"m1-decor","v112":3060,"v188":1678},"charred_planks_stairs":{"mod":"m1-decor","v112":3061,"v188":2914},"bleached_planks_stairs":{"mod":"m1-decor","v112":3062,"v188":2915},"cherry_planks_stairs":{"mod":"m1-decor","v112":3063,"v188":2916},"mossy_planks_stairs":{"mod":"m1-decor","v112":3064,"v188":2917},"polished_stone_stairs":{"mod":"m1-decor","v112":3065,"v188":2402},"stone_tiles_stairs":{"mod":"m1-decor","v112":3066,"v188":2918},"sandstone_bricks_stairs":{"mod":"m1-decor","v112":3067,"v188":2919},"dark_bricks_stairs":{"mod":"m1-decor","v112":3068,"v188":2920},"lantern_warm":{"mod":"m1-decor","v112":3069,"v188":1639},"lantern_cold":{"mod":"m1-decor","v112":3070,"v188":205},"berry_bush":{"mod":"m1-food","v112":3075,"v188":3995},"mega_tnt":{"mod":"m1-explosives","v112":3080,"v188":2342},"nuke_tnt":{"mod":"m1-explosives","v112":3081,"v188":2340},"dirt_tnt":{"mod":"m1-explosives","v112":3082,"v188":2343},"bounce_tnt":{"mod":"m1-explosives","v112":3083,"v188":2344},"ender_crate":{"mod":"m1-storage","v112":3085,"v188":2437}},"items":{"ruby":{"mod":"items-pack","id":4200},"ruby_sword":{"mod":"items-pack","id":4201},"ruby_pickaxe":{"mod":"items-pack","id":4202},"ruby_axe":{"mod":"items-pack","id":4203},"ruby_shovel":{"mod":"items-pack","id":4204},"ruby_apple":{"mod":"items-pack","id":4205},"tin_ingot":{"mod":"m1-ores","id":4210},"tin_nugget":{"mod":"m1-ores","id":4211},"copper_ingot":{"mod":"m1-ores","id":4212},"copper_nugget":{"mod":"m1-ores","id":4213},"silver_ingot":{"mod":"m1-ores","id":4214},"silver_nugget":{"mod":"m1-ores","id":4215},"sapphire":{"mod":"m1-ores","id":4216},"copper_sword":{"mod":"m1-armor-tools","id":4220},"copper_pickaxe":{"mod":"m1-armor-tools","id":4221},"copper_axe":{"mod":"m1-armor-tools","id":4222},"copper_shovel":{"mod":"m1-armor-tools","id":4223},"copper_hoe":{"mod":"m1-armor-tools","id":4224},"copper_helmet":{"mod":"m1-armor-tools","id":4225},"copper_chestplate":{"mod":"m1-armor-tools","id":4226},"copper_leggings":{"mod":"m1-armor-tools","id":4227},"copper_boots":{"mod":"m1-armor-tools","id":4228},"tin_sword":{"mod":"m1-armor-tools","id":4230},"tin_pickaxe":{"mod":"m1-armor-tools","id":4231},"tin_axe":{"mod":"m1-armor-tools","id":4232},"tin_shovel":{"mod":"m1-armor-tools","id":4233},"tin_hoe":{"mod":"m1-armor-tools","id":4234},"tin_helmet":{"mod":"m1-armor-tools","id":4235},"tin_chestplate":{"mod":"m1-armor-tools","id":4236},"tin_leggings":{"mod":"m1-armor-tools","id":4237},"tin_boots":{"mod":"m1-armor-tools","id":4238},"silver_sword":{"mod":"m1-armor-tools","id":4240},"silver_pickaxe":{"mod":"m1-armor-tools","id":4241},"silver_axe":{"mod":"m1-armor-tools","id":4242},"silver_shovel":{"mod":"m1-armor-tools","id":4243},"silver_hoe":{"mod":"m1-armor-tools","id":4244},"silver_helmet":{"mod":"m1-armor-tools","id":4245},"silver_chestplate":{"mod":"m1-armor-tools","id":4246},"silver_leggings":{"mod":"m1-armor-tools","id":4247},"silver_boots":{"mod":"m1-armor-tools","id":4248},"sapphire_sword":{"mod":"m1-armor-tools","id":4250},"sapphire_pickaxe":{"mod":"m1-armor-tools","id":4251},"sapphire_axe":{"mod":"m1-armor-tools","id":4252},"sapphire_shovel":{"mod":"m1-armor-tools","id":4253},"sapphire_hoe":{"mod":"m1-armor-tools","id":4254},"sapphire_helmet":{"mod":"m1-armor-tools","id":4255},"sapphire_chestplate":{"mod":"m1-armor-tools","id":4256},"sapphire_leggings":{"mod":"m1-armor-tools","id":4257},"sapphire_boots":{"mod":"m1-armor-tools","id":4258},"ruby_hoe":{"mod":"m1-armor-tools","id":4264},"ruby_helmet":{"mod":"m1-armor-tools","id":4265},"ruby_chestplate":{"mod":"m1-armor-tools","id":4266},"ruby_leggings":{"mod":"m1-armor-tools","id":4267},"ruby_boots":{"mod":"m1-armor-tools","id":4268},"cheese":{"mod":"m1-food","id":4280},"toast":{"mod":"m1-food","id":4281},"cheese_sandwich":{"mod":"m1-food","id":4282},"berry_pie":{"mod":"m1-food","id":4283},"golden_cheese":{"mod":"m1-food","id":4284},"golden_berries":{"mod":"m1-food","id":4285},"berries":{"mod":"m1-food","id":4286},"berry_juice":{"mod":"m1-food","id":4287},"fireball_wand":{"mod":"m1-magic","id":4290},"lightning_wand":{"mod":"m1-magic","id":4291},"teleport_wand":{"mod":"m1-magic","id":4292},"healing_staff":{"mod":"m1-magic","id":4293},"ender_pouch":{"mod":"m1-storage","id":4295},"boss_summoner":{"mod":"m1-mobs","id":4296},"hammer":{"mod":"m1-tools-extra","id":4297},"excavator":{"mod":"m1-tools-extra","id":4298},"giant_pickaxe":{"mod":"m1-tools-extra","id":4299}},"itemblock188":{"ruby_ore":4300,"ruby_block":4301,"glow_block":4302,"bounce_block":4303,"marble":4304,"marble_bricks":4305,"neon_brick":4306,"tin_ore":4307,"tin_block":4308,"copper_ore":4309,"copper_block":4310,"silver_ore":4311,"silver_block":4312,"sapphire_ore":4313,"sapphire_block":4314,"lamp_white":4315,"lamp_orange":4316,"lamp_magenta":4317,"lamp_light_blue":4318,"lamp_yellow":4319,"lamp_lime":4320,"lamp_pink":4321,"lamp_gray":4322,"lamp_silver":4323,"lamp_cyan":4324,"lamp_purple":4325,"lamp_blue":4326,"lamp_brown":4327,"lamp_green":4328,"lamp_red":4329,"lamp_black":4330,"concrete_white":4331,"concrete_orange":4332,"concrete_magenta":4333,"concrete_light_blue":4334,"concrete_yellow":4335,"concrete_lime":4336,"concrete_pink":4337,"concrete_gray":4338,"concrete_silver":4339,"concrete_cyan":4340,"concrete_purple":4341,"concrete_blue":4342,"concrete_brown":4343,"concrete_green":4344,"concrete_red":4345,"concrete_black":4346,"glass_bricks":4347,"charred_planks":4348,"bleached_planks":4349,"cherry_planks":4350,"mossy_planks":4351,"polished_stone":4352,"stone_tiles":4353,"sandstone_bricks":4354,"dark_bricks":4355,"charred_planks_stairs":4356,"bleached_planks_stairs":4357,"cherry_planks_stairs":4358,"mossy_planks_stairs":4359,"polished_stone_stairs":4360,"stone_tiles_stairs":4361,"sandstone_bricks_stairs":4362,"dark_bricks_stairs":4363,"lantern_warm":4364,"lantern_cold":4365,"mega_tnt":4366,"nuke_tnt":4367,"dirt_tnt":4368,"bounce_tnt":4369,"ender_crate":4370},"legacy188":{"_doc":"pre-stage6 1.8.8 keygen registration order (used to migrate chunks of old 1.8.8 worlds)","order":{"blocks-pack":["ruby_ore","ruby_block","glow_block","bounce_block","marble","marble_bricks","neon_brick"],"m1-ores":["tin_ore","tin_block","copper_ore","copper_block","silver_ore","silver_block","sapphire_ore","sapphire_block"],"m1-decor":["lamp_white","concrete_white","lamp_orange","concrete_orange","lamp_magenta","concrete_magenta","lamp_light_blue","concrete_light_blue","lamp_yellow","concrete_yellow","lamp_lime","concrete_lime","lamp_pink","concrete_pink","lamp_gray","concrete_gray","lamp_silver","concrete_silver","lamp_cyan","concrete_cyan","lamp_purple","concrete_purple","lamp_blue","concrete_blue","lamp_brown","concrete_brown","lamp_green","concrete_green","lamp_red","concrete_red","lamp_black","concrete_black","glass_bricks","charred_planks","charred_planks_stairs","bleached_planks","bleached_planks_stairs","cherry_planks","cherry_planks_stairs","mossy_planks","mossy_planks_stairs","polished_stone","polished_stone_stairs","stone_tiles","stone_tiles_stairs","sandstone_bricks","sandstone_bricks_stairs","dark_bricks","dark_bricks_stairs","lantern_warm","lantern_cold"],"m1-explosives":["mega_tnt","nuke_tnt","dirt_tnt","bounce_tnt"],"m1-food":["berry_bush"],"m1-storage":["ender_crate"]},"deps":{"items-pack":["blocks-pack"],"m1-armor-tools":["m1-ores","items-pack"]}}});
    function blockId(name) {
      var e = IDS.blocks[name];
      if (!e) throw new Error("no fixed block id for '" + name + "' (add it to ids.json)");
      return IS112 ? e.v112 : e.v188;
    }
    function itemId(name) {
      var e = IDS.items[name];
      if (!e) throw new Error("no fixed item id for '" + name + "' (add it to ids.json)");
      return e.id;
    }
    var idErrors = G.__arcadeIdErrors = G.__arcadeIdErrors || [];
    function checkId(kind, name, want, got) { if (want !== got) { idErrors.push(kind + " " + name + " want " + want + " got " + got); console.error("[arcade] id mismatch: " + kind + " " + name + " want " + want + " got " + got); } }

    // display names (server worker too: chat messages like "/give"). One shared queue, flushed when AsyncSink is there.
    function setNames(dict) {
      var Q = G.__arcNamesQ || (G.__arcNamesQ = { q: {}, t: null, n: 0 });
      Object.keys(dict).forEach(function (k) { Q.q[k] = dict[k]; });
      function flush() {
        try { if (G.AsyncSink && G.AsyncSink.L10N) { Object.keys(Q.q).forEach(function (k) { G.AsyncSink.L10N.set(k, Q.q[k]); }); Q.q = {}; return true; } } catch (e) { }
        return false;
      }
      if (flush() || Q.t) return;
      Q.t = setInterval(function () { if (flush() || ++Q.n > 120) { clearInterval(Q.t); Q.t = null; } }, 500);
    }
    var propCache = {};
    function prop(obj, name) { var k = propCache[name]; if (!k || !(k in obj)) { k = ModAPI.util.getNearestProperty(obj, name); propCache[name] = k; } return k; }
    // vanilla item / block by its 1.8 registry-style name ("iron_ingot", "planks"); 1.12 ModAPI.items/blocks are keyed by the Items/Blocks field names (IRON_INGOT, PLANKS)
    var VREN = { melon_block: "MELON_BLOCK", nether_brick_item: "NETHERBRICK", speckled_melon: "SPECKLED_MELON" };
    function VI(n) { return ModAPI.items[n] || (IS112 ? (ModAPI.items[VREN[n] || n.toUpperCase()] || null) : null); }
    function VB(n) { return ModAPI.blocks[n] || (IS112 ? (ModAPI.blocks[VREN[n] || n.toUpperCase()] || null) : null); }
    function MATL(n) { return ModAPI.materials[n] || (IS112 ? ModAPI.materials[n.replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase()] : null); }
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
      var nid = itemId(id);
      item.$setUnlocalizedName(S(id));
      if (tab) item.$setCreativeTab(tab);
      ItemClass.staticMethods.registerItem.method(nid, S(id), item);
      checkId("item", id, nid, ItemClass.staticMethods.getIdFromItem.method(item));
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
    // ItemBlock: 1.12 at the block's id; 1.8.8 at its own fixed item id (itemblock188), BLOCK_TO_ITEM links block -> item
    function regItemBlock(id, block) {
      var rel = IS112 ? 0 : (IDS.itemblock188[id] | 0);
      if (!rel) { ItemClass.staticMethods.registerItemBlock0.method(block); return; }
      var ib = C("net.minecraft.item.ItemBlock").constructors[0](block);
      ItemClass.staticMethods.registerItem.method(rel, S(id), ib);
      ModAPI.util.wrap(ItemClass.staticVariables.BLOCK_TO_ITEM).put(block, ib);
      checkId("itemblock", id, rel, ItemClass.staticMethods.getIdFromItem.method(ib));
    }
    function regBlock(id, block, o) {
      o = o || {};
      var bid = blockId(id);
      setSound(block.$setHardness(o.hard == null ? 2.0 : o.hard).$setResistance(o.res == null ? 10.0 : o.res), o.snd).$setUnlocalizedName(S(id));
      if (o.light > 0) block.$setLightLevel(o.light);
      if (o.tab) block.$setCreativeTab(o.tab);
      BlockClass.staticMethods.registerBlock0.method(bid, S(id), block);
      checkId("block", id, bid, BlockClass.staticMethods.getIdFromBlock.method(block));
      if (!o.noItem) regItemBlock(id, block);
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
    function fixupBlockIds(names) {
      // Registers every state of the given mod blocks in Block.BLOCK_STATE_IDS. (The stock approach of walking blockRegistry.registryObjects.hashTableKToV
      // silently skips ~20% of the entries, those blocks then had state id -1 and could not be placed: setBlockState returned false.)
      var blockRegistry = ModAPI.util.wrap(BlockClass.staticVariables.blockRegistry || BlockClass.staticVariables.REGISTRY).getCorrective();
      var BLOCK_STATE_IDS = ModAPI.util.wrap(BlockClass.staticVariables.BLOCK_STATE_IDS).getCorrective();
      var all = G.__arcade.blocks, done = G.__arcFixed || (G.__arcFixed = {});
      (names || Object.keys(all)).forEach(function (k) {
        if (done[k] || !all[k]) return;
        try {
          var block = ModAPI.util.wrap(all[k]).getCorrective();
          var validStates = block.getBlockState().getValidStates();
          var stateArray = validStates.array || [validStates.element];
          stateArray.forEach(function (iblockstate) {
            var i = blockRegistry.getIDForObject(block.getRef()) << 4 | block.getMetaFromState(iblockstate.getRef());
            BLOCK_STATE_IDS.put(iblockstate.getRef(), i);
          });
          done[k] = 1;
        } catch (e) { console.error("[arcade] fixupBlockIds " + k, e); }
      });
    }

    // game rule value or null. GameRules.hasRule/getString are inlined away by TeaVM on 1.8.8 (not callable), so read the rule map directly.
    function ruleGet(world, key) {
      var gr = ref(ModAPI.util.wrap(world).getGameRules());
      var mk = Object.keys(gr).find(function (k) { return /^\$(theGameRules|rules)\d*$/.test(k); });
      if (!mk) return null;
      var val = ModAPI.util.wrap(gr[mk]).get(S(key)); val = ref(val);
      if (!val) return null;
      var vk = Object.keys(val).find(function (k) { return /^\$valueString\d*$/.test(k); });
      return vk ? ModAPI.util.ustr(val[vk]) : null;
    }

    // ---- 1.8.8 old-world migration (server worker only) ----
    // Before stage6 the 1.8.8 block ids came from ModAPI.keygen (name hash + linear probing over the blocks registered so far), so they
    // depended on WHICH content mods were loaded: e.g. with only m1-ores loaded Tin Ore got 198, with blocks-pack too Ruby Ore got 198 and
    // Tin Ore 199. Chunks store these numbers. Chunks written by this code carry the tag "ArcIds"; an untagged chunk is converted on load
    // from the ids the old keygen produced for the world's mod set (remembered in the world as game rule arcadeLegacyMods).
    function legacyMigration188() {
      if (IS112 || G.__arcLegacyHooked) return;
      G.__arcLegacyHooked = true;
      var kRead = "nmwcs_AnvilChunkLoader_readChunkFromNBT", kWrite = "nmwcs_AnvilChunkLoader_writeChunkToNBT";
      var oRead = H[kRead], oWrite = H[kWrite];
      if (typeof oRead !== "function" || typeof oWrite !== "function") { console.warn("[arcade] chunk loader hooks not found, no 1.8.8 id migration"); return; }
      var TAG = null, maps = {};
      function qhash(txt, used) { // ModAPI.keygen (EaglerForgeInjector 2.7.x) qhash(txt, used, 4095)
        var x = 1, i;
        for (i = 0; i < txt.length; i++) { x += txt.charCodeAt(i); x = x << txt.charCodeAt(i); x = Math.abs(x); x = x % 4095; }
        while (used[x]) x = (x + 1) % 4095;
        return x;
      }
      function legacyMap(modsCsv) { // old id -> new id (only entries that differ); null if nothing to convert
        if (maps.hasOwnProperty(modsCsv)) return maps[modsCsv];
        var L = IDS.legacy188, mods = modsCsv ? modsCsv.split(",") : [], used = {}, ran = {}, order = [], i;
        for (i = 0; i < 198; i++) used[i] = 1; // vanilla 1.8.8 blocks 0..197
        function run(m) { if (ran[m]) return; ran[m] = 1; (L.deps[m] || []).forEach(function (d) { if (mods.indexOf(d) >= 0) run(d); }); order = order.concat(L.order[m] || []); }
        mods.slice().sort().forEach(run); // EaglerML sorted the mod URLs; dependencies registered first
        var map = null;
        order.forEach(function (n) {
          var old = qhash(n, used); used[old] = 1;
          var e = IDS.blocks[n];
          if (e && e.v188 !== old) { map = map || {}; map[old] = e.v188; }
        });
        maps[modsCsv] = map;
        if (map) console.log("[arcade] 1.8.8 id migration for mod set [" + modsCsv + "]: " + JSON.stringify(map));
        return map;
      }
      function worldMods(world) {
        if (typeof world.__arcMods === "string") return world.__arcMods;
        return (world.__arcMods = worldMods0(world));
      }
      function worldMods0(world) {
        var v = ruleGet(world, "arcadeLegacyMods");
        if (v != null && /^v1:/.test(v)) return v.slice(3);
        var csv = Object.keys(G.__m1reg || {}).filter(function (m) { return IDS.legacy188.order.hasOwnProperty(m) || m === "items-pack" || m === "m1-armor-tools"; }).sort().join(",");
        ModAPI.util.wrap(world).getGameRules().setOrCreateGameRule(S("arcadeLegacyMods"), S("v1:" + csv));
        console.log("[arcade] world has untagged (pre-stage6) chunks; recorded legacy mod set [" + csv + "]");
        return csv;
      }
      function dataArray(ebs) {
        var k = G.__arcEbsData;
        if (!k || !ebs[k]) { k = Object.keys(ebs).find(function (p) { var v = ebs[p]; return v && v.data instanceof Uint16Array && v.data.length === 4096; }); G.__arcEbsData = k; }
        return k ? ebs[k].data : null;
      }
      H[kRead] = function ($this, $world, $nbt) {
        var chunk = oRead.apply(this, arguments);
        if (ModAPI.util.isCritical() || !chunk) return chunk;
        try {
          TAG = TAG || S("ArcIds");
          if (H.nmn_NBTTagCompound_hasKey($nbt, TAG)) return chunk;
          var map = legacyMap(worldMods($world));
          if (!map) return chunk;
          var secs = chunk.$storageArrays.data, changed = 0;
          for (var s = 0; s < secs.length; s++) {
            var ebs = secs[s]; if (!ebs) continue;
            var a = dataArray(ebs); if (!a) continue;
            var c0 = changed;
            for (var i = 0; i < 4096; i++) { var v = a[i]; if (v >= 3168) { var to = map[v >> 4]; if (to !== undefined) { a[i] = (to << 4) | (v & 15); changed++; } } }
            if (changed !== c0) H.nmwcs_ExtendedBlockStorage_removeInvalidBlocks(ebs);
          }
          if (changed) { chunk.$isModified = 1; console.log("[arcade] migrated " + changed + " blocks in chunk " + chunk.$xPosition + "," + chunk.$zPosition); }
        } catch (e) { chunk.__arcNoTag = true; console.error("[arcade] chunk id migration failed", e); } // stays untagged: retried next load
        return chunk;
      };
      H[kWrite] = function ($this, $chunk, $world, $nbt) {
        var r = oWrite.apply(this, arguments);
        if (ModAPI.util.isCritical()) return r;
        try { if (!$chunk.__arcNoTag) { TAG = TAG || S("ArcIds"); H.nmn_NBTTagCompound_setByte($nbt, TAG, 2); } } catch (e) { console.error("[arcade] chunk tag failed", e); }
        return r;
      };
      console.log("[arcade] 1.8.8 chunk id migration installed");
    }

    // ---- 1.12: unknown block ids in a saved chunk (block of a content mod that is not loaded now) ----
    // AnvilChunkLoader.readChunkFromNBT maps every stored id through Block.BLOCK_STATE_IDS.getByValue(); for an id nobody registered it
    // returns null, the chunk section then throws (null state) and the WHOLE CHUNK IS REGENERATED by the world generator (everything
    // built there is lost). Map unknown block-state ids to air instead, like 1.8.8 does. Only the BLOCK_STATE_IDS map is affected and the
    // extra work happens only on a miss (null), so the hot path costs one comparison.
    function unknownBlockGuard112() {
      if (!IS112 || G.__arcUnknownGuard) return;
      var k = "nmu_ObjectIntIdentityMap_getByValue", o = H[k];
      if (typeof o !== "function") { console.warn("[arcade] " + k + " not found, no unknown-block guard"); return; }
      G.__arcUnknownGuard = true;
      var BSI = null, AIR = null, warned = {};
      H[k] = function ($this, $value) {
        var r = o($this, $value);
        if (r !== null && r !== undefined) return r;
        try {
          if (!BSI) BSI = ref(BlockClass.staticVariables.BLOCK_STATE_IDS);
          if ($this !== BSI) return r;
          if (!AIR) AIR = ref(VB("air")).$getDefaultState();
          if (!warned[$value >> 4]) { warned[$value >> 4] = 1; console.warn("[arcade] unknown block id " + ($value >> 4) + " in a saved chunk (its mod is not loaded): loaded as air"); }
          return AIR;
        } catch (e) { return r; }
      };
      console.log("[arcade] 1.12 unknown-block guard installed");
    }

    // Mods may EXECUTE in any order (EaglerML runs each script when its download finishes), so every pack registers through this:
    // run once, dependencies first (G.__m1reg[dep].run()). client: at the "load" event (all mods executed); server worker: at "bootstrap".
    var REG = G.__m1reg = G.__m1reg || {};
    function defineMod(id, deps, fn) {
      var done = false;
      REG[id] = { run: function () {
        if (done) return; done = true;
        deps.forEach(function (d) { if (REG[d]) REG[d].run(); else console.warn("[" + id + "] dependency " + d + " is not loaded"); });
        try { fn(); } catch (e) { console.error("[" + id + "] registration failed", e); }
        if (isServer) { attempt("1.8.8 id migration", legacyMigration188); attempt("1.12 unknown-block guard", unknownBlockGuard112); }
        else if (G.__arcadeAfterRegister) G.__arcadeAfterRegister(id);
      } };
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
      var rx = G.__m1recipeSeq = G.__m1recipeSeq || {};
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
        var nm = /^arcade_/.test(hint) ? hint : "arcade_m1_" + hint; rx[nm] = (rx[nm] || 0) + 1; if (rx[nm] > 1) nm += "_" + rx[nm];
        CM.staticMethods.func_193379_a.method(S(nm), r);
      }
      var K = {
        stack: stack,
        shaped: function (result, n, rows, legend, name) {
          if (IS112) {
            var key = {}, used = rows.join(""); // 1.12 rejects legend symbols that the pattern does not use
            Object.keys(legend).forEach(function (k) { if (used.indexOf(k) >= 0) key[k] = jitem(legend[k], 1, false); });
            var res = jitem(result, n, true);
            add112({ type: "crafting_shaped", pattern: rows, key: key, result: res }, name || res.item.replace(/^.*:/, ""));
            return;
          }
          var args = rows.map(function (r) { return S(r); });
          Object.keys(legend).forEach(function (k) { if (rows.join("").indexOf(k) >= 0) { args.push(ch(k)); args.push(ing(legend[k])); } });
          CM.methods.addRecipe.method(cm, (result.stack ? result.stack : stack(result, n)), ModAPI.util.makeArray(ObjectClass, args));
        },
        shapeless: function (result, n, ingredients, name) {
          if (IS112) {
            var res = jitem(result, n, true);
            add112({ type: "crafting_shapeless", ingredients: ingredients.map(function (x) { return jitem(x, 1, false); }), result: res }, name || res.item.replace(/^.*:/, ""));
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
    // 1.8 / 1.12 helpers
    var BPctor = null;
    function BPos(x, y, z) {
      if (!BPctor) BPctor = G.__m1BP || (G.__m1BP = C(IS112 ? "net.minecraft.util.math.BlockPos" : "net.minecraft.util.BlockPos").constructors.find(function (c) { return c.length === 3; }));
      return BPctor(x | 0, y | 0, z | 0);
    }
    // never read blocks of unloaded chunks: that makes the server worker load/generate them synchronously (or hang)
    function loaded(world, pos) { try { return !!H.nmw_World_isBlockLoaded(world, pos); } catch (e) { console.error("[arcade] isBlockLoaded", e); return false; } }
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

    var NAMES = {};
    // id, hunger, saturation, always edible, potion [name, seconds, amp]
    var FOODS = [
      { id: "cheese", name: "Cheese", h: 4, s: 0.5 },
      { id: "toast", name: "Toast", h: 6, s: 0.7 },
      { id: "cheese_sandwich", name: "Cheese Sandwich", h: 9, s: 0.9 },
      { id: "berry_pie", name: "Berry Pie", h: 8, s: 0.8 },
      { id: "golden_cheese", name: "Golden Cheese", h: 8, s: 1.2, edible: true, fx: ["regeneration", 8, 1] },
      { id: "golden_berries", name: "Golden Berries", h: 6, s: 1.0, edible: true, fx: ["absorption", 60, 0] }
    ];
    function potionId(name) { var P = C("net.minecraft.potion.Potion").staticVariables[name]; return P ? P[prop(P, "$id")] : -1; }
    // 1.12: ItemFood.setPotionEffect(PotionEffect, probability); PotionEffect(potion, ticks, amplifier)
    var FX12 = { regeneration: "REGENERATION", absorption: "ABSORPTION", moveSpeed: "SPEED" };
    function setFx(it, name, secs, amp) {
      if (IS112) { var pot = C("net.minecraft.init.MobEffects").staticVariables[FX12[name]]; if (pot) it.$setPotionEffect(C("net.minecraft.potion.PotionEffect").constructors.find(function (c) { return c.length === 3; })(pot, secs * 20, amp), 1.0); return; }
      var id = potionId(name); if (id > 0) it.$setPotionEffect(id, secs, amp, 1.0);
    }
    function register() {
      var Food = C("net.minecraft.item.ItemFood");
      FOODS.forEach(function (f) {
        attempt(f.id, function () {
          var it = Food.constructors[0](f.h, f.s, 0);
          if (f.edible) it.$setAlwaysEdible();
          if (f.fx) setFx(it, f.fx[0], f.fx[1], f.fx[2]);
          regItem(f.id, it, TABS.tabFood); NAMES["item." + f.id + ".name"] = f.name;
        });
      });
      // berry bush (BlockCrops subclass): can stand on grass/dirt/farmland; drops berries when ripe (age 7)
      attempt("berry_bush", function () {
        var BC = C("net.minecraft.block.BlockCrops");
        var sup = ModAPI.reflect.getSuper(BC, function (x) { return x.length === 1; });
        function Bush() { sup(this); }
        ModAPI.reflect.prototypeStack(BC, Bush);
        Bush.prototype.$getSeed = function () { return ref(G.__arcade.items.berries); };
        Bush.prototype.$getCrop = function () { return ref(G.__arcade.items.berries); };
        Bush.prototype.$canPlaceBlockOn = function ($ground) {
          var B = ModAPI.blocks; return ($ground === ref(B.grass) || $ground === ref(B.dirt) || $ground === ref(B.farmland)) ? 1 : 0;
        };
        if (IS112) Bush.prototype.$canSustainBush = function ($state) { // 1.12 name, takes the IBlockState below
          var g = $state.$getBlock(); return (g === ref(VB("grass")) || g === ref(VB("dirt")) || g === ref(VB("farmland"))) ? 1 : 0;
        };
        // BlockCrops.canBlockStay calls BlockCrops.canPlaceBlockOn / canSustainBush STATICALLY (TeaVM devirtualised it), so the
        // overrides above are never used there and a bush on dirt/grass popped off on the first neighbour update or after a
        // save/reload. Override canBlockStay itself (same light rule as vanilla crops).
        (function () {
          var P = IS112 ? "net.minecraft.util.math.BlockPos" : "net.minecraft.util.BlockPos";
          var kDown = ModAPI.util.getMethodFromPackage(P, "down"), kGet = ModAPI.util.getMethodFromPackage("net.minecraft.world.World", "getBlockState");
          var kLight = ModAPI.util.getMethodFromPackage("net.minecraft.world.World", "getLight"), kSky = ModAPI.util.getMethodFromPackage("net.minecraft.world.World", "canSeeSky");
          Bush.prototype.$canBlockStay = function ($world, $pos, $state) {
            try {
              if (!(H[kLight]($world, $pos) >= 8 || H[kSky]($world, $pos))) return 0;
              var g = H[kGet]($world, H[kDown]($pos)).$block;
              return (g === ref(VB("grass")) || g === ref(VB("dirt")) || g === ref(VB("farmland"))) ? 1 : 0;
            } catch (e) { return 1; }
          };
        })();
        var bush = new Bush();
        setSound(bush.$setUnlocalizedName(S("berry_bush")), "plant");
        var bid = blockId("berry_bush");
        BlockClass.staticMethods.registerBlock0.method(bid, S("berry_bush"), bush);   // no ItemBlock: berries plant it
        checkId("block", "berry_bush", bid, BlockClass.staticMethods.getIdFromBlock.method(bush));
        G.__arcade.blocks.berry_bush = bush; ModAPI.blocks.berry_bush = bush;
        NAMES["tile.berry_bush.name"] = "Berry Bush";
      });
      attempt("berries", function () {
        var bush = G.__arcade.blocks.berry_bush; if (!bush) throw new Error("no bush");
        var it = C("net.minecraft.item.ItemSeedFood").constructors[0](2, 0.3, ref(bush), ref(VB("grass")));
        regItem("berries", it, TABS.tabFood); NAMES["item.berries.name"] = "Blueberries";
      });
      attempt("berry_juice", function () {
        var Drink = subclass("net.minecraft.item.ItemFood", 3, {
          getItemUseAction: function () { return C("net.minecraft.item.EnumAction").staticVariables.DRINK; },
          onItemUseFinish: function ($stack, $world, $player) {
            var o = H[ModAPI.util.getMethodFromPackage("net.minecraft.item.ItemFood", "onItemUseFinish")];
            var r = o(this, $stack, $world, $player);
            try {
              var bottle = C("net.minecraft.item.ItemStack").constructors[4](ref(VI("glass_bottle")), 1);
              var inv = $player[prop($player, "$inventory")];
              if (inv && !inv.$addItemStackToInventory(bottle)) { // inventory full: drop it at the player's feet
                if (IS112) $player.$dropItem(bottle, 0); else $player.$dropPlayerItemWithRandomChoice(bottle, 0);
              }
            } catch (e) { console.error("[m1-food] bottle return failed", e); }
            return r;
          }
        });
        var d = new Drink(4, 0.4, 0);
        d.$setAlwaysEdible(); setFx(d, "moveSpeed", 45, 1);
        regItem("berry_juice", d, TABS.tabFood); NAMES["item.berry_juice.name"] = "Berry Juice";
      });
      attempt("fixup", function () { fixupBlockIds(); });
      setNames(NAMES);
      console.log("[m1-food] registered");
    }
    function recipes() {
      var K = recipeKit(), A = G.__arcade.items, I = ModAPI.items, n = 0;
      if (IS112) { I = {}; ["milk_bucket", "sugar", "bread", "egg", "gold_nugget", "glass_bottle"].forEach(function (k) { I[k] = VI(k); }); }
      function t(l, fn) { attempt("recipe " + l, function () { fn(); n++; }); }
      if (A.cheese) { t("cheese", function () { K.shapeless(A.cheese, 3, [I.milk_bucket, I.sugar]); }); }
      if (A.toast) t("toast", function () { K.smelt(I.bread, A.toast, 0.35); });
      if (A.cheese_sandwich && A.cheese) t("sandwich", function () { K.shapeless(A.cheese_sandwich, 1, [I.bread, A.cheese, I.bread]); });
      if (A.berry_pie && A.berries) t("pie", function () { K.shapeless(A.berry_pie, 1, [A.berries, A.berries, A.berries, I.sugar, I.egg]); });
      if (A.golden_cheese && A.cheese) t("golden cheese", function () { K.shaped(A.golden_cheese, 1, ["NNN", "NCN", "NNN"], { N: I.gold_nugget, C: A.cheese }); });
      if (A.golden_berries && A.berries) t("golden berries", function () { K.shaped(A.golden_berries, 1, ["NNN", "NBN", "NNN"], { N: I.gold_nugget, B: A.berries }); });
      if (A.berry_juice && A.berries) t("juice", function () { K.shapeless(A.berry_juice, 1, [I.glass_bottle, A.berries, A.berries, I.sugar]); });
      console.log("[m1-food] registered " + n + " recipes");
    }
    // wild berry bushes: after a chunk is populated, ~1 in 5 chunks gets 1-3 ripe bushes on grass
    function worldgen() {
      if (!isServer) return;
      var kPop = ModAPI.util.getMethodFromPackage(IS112 ? "net.minecraft.world.gen.ChunkGeneratorOverworld" : "net.minecraft.world.gen.ChunkProviderGenerate", "populate");
      var orig = H[kPop];
      var BPc = C(IS112 ? "net.minecraft.util.math.BlockPos" : "net.minecraft.util.BlockPos");
      if (IS112) BPc = { constructors: [null, BPc.constructors.find(function (c) { return c.length === 3; })] };
      var kSet = ModAPI.util.getMethodFromPackage("net.minecraft.world.World", "setBlockState");
      var kGet = ModAPI.util.getMethodFromPackage("net.minecraft.world.World", "getBlockState");
      var kTop = ModAPI.util.getMethodFromPackage("net.minecraft.world.World", "getTopSolidOrLiquidBlock");
      H[kPop] = function ($this, $provider, $cx, $cz) {
        var r = orig.apply(this, arguments);
        if (IS112) { $cz = $cx; $cx = $provider; } // 1.12: populate(this, x, z)
        if (ModAPI.util.isCritical()) return r;
        var t0 = performance.now();
        try {
          var bush = G.__arcade.blocks.berry_bush;
          if (!bush) return r;
          var h = ((($cx * 73856093) ^ ($cz * 19349663)) >>> 0) % 5;
          if (h !== 0) return r;
          var world = $this[prop($this, "$worldObj")];
          var grass = ref(VB("grass")), cnt = 1 + ((($cx * 31 + $cz * 17) >>> 0) % 3);
          for (var i = 0; i < cnt; i++) {
            var x = $cx * 16 + 4 + ((($cx * 7 + $cz * 13 + i * 5) >>> 0) % 8), z = $cz * 16 + 4 + ((($cx * 11 + $cz * 3 + i * 9) >>> 0) % 8);
            var top = H[kTop](world, BPc.constructors[1](x, 64, z));
            var tx = top[prop(top, "$x")], ty = top[prop(top, "$y")], tz = top[prop(top, "$z")];
            var below = H[kGet](world, BPc.constructors[1](tx, ty - 1, tz));
            var air = H[kGet](world, BPc.constructors[1](tx, ty, tz));
            var bb = IS112 ? below.$getBlock() : below[prop(below, "$block")], ab = IS112 ? air.$getBlock() : air[prop(air, "$block")];
            if (bb === grass && ab === ref(VB("air"))) H[kSet](world, BPc.constructors[1](tx, ty, tz), bush.$getStateFromMeta(7), 2);
          }
        } catch (e) { console.error("[m1-food] bush generation failed", e); }
        var PERF = G.__arcadePerf = G.__arcadePerf || {}; PERF.bushMs = (PERF.bushMs || 0) + (performance.now() - t0); PERF.bushChunks = (PERF.bushChunks || 0) + 1;
        return r;
      };
      console.log("[m1-food] wild berry bush generation installed");
    }
    defineMod("m1-food", [], function () { register(); recipes(); worldgen(); });
    return true;
  }
  try { ModAPI.dedicatedServer.appendCode(M1FoodRegister); M1FoodRegister(); } catch (e) { console.error("[m1-food] registration failed", e); return; }

  // ---------- textures ----------
  function circle(px, cx, cy, r, c, l, d) { for (var y = -r; y <= r; y++) for (var x = -r; x <= r; x++) { var q = x * x + y * y; if (q > r * r + 1) continue; var col = (x + y < -r / 2) ? l : ((x + y > r / 2) ? d : c); px(cx + x, cy + y, col[0], col[1], col[2]); } }
  var YEL = { c: [245, 200, 60], l: [255, 235, 130], d: [200, 140, 30] }, GLD = { c: [255, 215, 40], l: [255, 245, 150], d: [190, 130, 10] };
  var BER = { c: [70, 80, 200], l: [150, 160, 255], d: [35, 35, 120] };
  var F = {
    cheese: function (px, r, g) { g = g || YEL; var rows = ["................", "................", "................", ".........XXX....", "......XXXLLLX...", "...XXXLLLLLLX...", "..XLLLLLLLLMX...", "..XMMMMMMMMMdX..", "..XMMXXMMMMMdX..", "..XMMXXMMMMMdX..", "..XXXXXXXXXXX..."]; TX.ART(px, rows, { X: [120, 80, 10], L: g.l, M: g.c, d: g.d }, 0, 2); px(5, 8, 150, 100, 20); px(9, 9, 150, 100, 20); px(11, 6, 150, 100, 20); },
    toast: function (px) { var rows = ["................", "...XXXX..XXXX...", "..XCCCCXXCCCCX..", "..XCCCCCCCCCCX..", "..XCCMMMMMMCCX..", "..XCMMMMMMMMCX..", "..XCMMMMMMMMCX..", "..XCMMMMMMMMCX..", "..XCCMMMMMMCCX..", "..XCCCCCCCCCCX..", "...XXXXXXXXXX..."]; TX.ART(px, rows, { X: [110, 70, 30], C: [190, 130, 60], M: [235, 200, 130] }, 0, 2); },
    cheese_sandwich: function (px) { var rows = ["................", "................", "...XXXXXXXXXX...", "..XBBBBBBBBBBX..", "..XBBBBBBBBBBX..", "..XGGGGGGGGGGX..", ".XYYYYYYYYYYYYX.", "..XHHHHHHHHHHX..", "..XBBBBBBBBBBX..", "..XBBBBBBBBBBX..", "...XXXXXXXXXX..."]; TX.ART(px, rows, { X: [100, 60, 25], B: [225, 185, 110], G: [90, 170, 60], Y: [250, 205, 60], H: [200, 90, 80] }, 0, 2); },
    berries: function (px) { circle(px, 5, 9, 3, BER.c, BER.l, BER.d); circle(px, 10, 8, 3, BER.c, BER.l, BER.d); circle(px, 8, 12, 3, BER.c, BER.l, BER.d); [[7, 4], [8, 3], [9, 4], [8, 5], [8, 6]].forEach(function (p) { px(p[0], p[1], 60, 150, 50); }); px(5, 8, 255, 255, 255); px(10, 7, 255, 255, 255); },
    berry_pie: function (px) { for (var y = 5; y <= 12; y++) for (var x = 2; x <= 13; x++) { var dx = (x - 7.5) / 6, dy = (y - 8.5) / 4; if (dx * dx + dy * dy > 1) continue; var edge = dx * dx + dy * dy > 0.7; px(x, y, edge ? 190 : 120, edge ? 130 : 50, edge ? 60 : 130); } circle(px, 6, 8, 1, BER.c, BER.l, BER.d); circle(px, 9, 9, 1, BER.c, BER.l, BER.d); circle(px, 8, 7, 1, BER.c, BER.l, BER.d); for (var xx = 3; xx <= 12; xx++) px(xx, 13, 150, 150, 160); },
    golden_cheese: function (px, r) { F.cheese(px, r, GLD); px(3, 4, 255, 255, 255); px(12, 8, 255, 255, 255); },
    golden_berries: function (px, r) { F.berries(px, r); for (var y = 0; y < 16; y++) for (var x = 0; x < 16; x++) { /* gold tint overlay is done below via palette */ } circle(px, 5, 9, 3, GLD.c, GLD.l, GLD.d); circle(px, 10, 8, 3, GLD.c, GLD.l, GLD.d); circle(px, 8, 12, 3, GLD.c, GLD.l, GLD.d); px(5, 8, 255, 255, 255); },
    berry_juice: function (px) { var rows = ["................", "......XXXX......", "......XCCX......", ".....XXXXXX.....", ".....XPPPPX.....", "....XPPPPPPX....", "....XPLPPPPX....", "....XPPPPPdX....", "....XPPPPPdX....", "....XPPPPddX....", ".....XXXXXX....."]; TX.ART(px, rows, { X: [90, 110, 120], C: [150, 100, 50], P: [130, 40, 170], L: [190, 120, 230], d: [80, 20, 110] }, 0, 2); }
  };
  var NAMES = { cheese: "Cheese", toast: "Toast", cheese_sandwich: "Cheese Sandwich", berries: "Blueberries", berry_pie: "Berry Pie", golden_cheese: "Golden Cheese", golden_berries: "Golden Berries", berry_juice: "Berry Juice" };
  var E = [], itemIds = Object.keys(NAMES);
  itemIds.forEach(function (id) { E.push({ kind: "item", id: id, name: NAMES[id], file: id + ".png", paint: function (px, r) { F[id](px, r); } }); });
  // bush growth stages (cross model, textures/blocks/berry_bush_stage_N.png)
  function bush(px, r, stage) {
    var h = 3 + Math.floor(stage * 1.6);
    for (var x = 0; x < 16; x++) for (var y = 0; y < 16; y++) {
      if (y < 16 - h) continue;
      var lean = Math.sin(x * 0.9) * 1.2, dens = 1 - (15 - y) / (h + 1) * 0.25;
      if (((x * 7 + y * 13 + stage) % 5) === 0 && stage < 3 && y < 16 - h + 2) continue;
      var gr = 90 + r() * 70 * dens, c = [40 + r() * 30, gr, 40 + r() * 20];
      if ((x + y) % 2 === 0 || stage > 1) px(x, y, c[0], c[1], c[2]);
    }
    if (stage >= 5) for (var k = 0; k < 4 + (stage - 5) * 3; k++) { var bx = 2 + Math.floor(r() * 12), by = 16 - h + 1 + Math.floor(r() * (h - 2)); px(bx, by, 60, 70, 200); px(bx + 1, by, 90, 100, 235); px(bx, by + 1, 40, 45, 140); }
  }
  for (var st = 0; st < 8; st++) (function (st) {
    E.push({ kind: "tex", path: "textures/blocks/berry_bush_stage_" + st + ".png", name: "Berry bush stage " + st, file: "berry_bush_stage_" + st + ".png", paint: function (px, r) { bush(px, r, st); } });
  })(st);
  try { ModAPI.meta.icon(ArcadeCommon.tex("m1-food/icon", function (px, r) { F.cheese(px, r); })); } catch (e) { }
  ArcadeCommon.onSink(async function () {
    TX.listen("m1-food", itemIds, []);
    AsyncSink.L10N.set("tile.berry_bush.name", "Berry Bush");
    var vars = {};
    for (var s = 0; s < 8; s++) {
      await ArcadeCommon.put("models/block/berry_bush_stage_" + s + ".json", JSON.stringify({ parent: "block/crop", textures: { crop: "blocks/berry_bush_stage_" + s } }));
      vars["age=" + s] = { model: "berry_bush_stage_" + s };
    }
    await ArcadeCommon.put("blockstates/berry_bush.json", JSON.stringify({ variants: vars }));
    await TX.stage("m1-food", E);
  });
})();
