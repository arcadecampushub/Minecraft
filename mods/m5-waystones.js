/* m5-waystones: Waystone block + Warp Scroll (1.8.8 and 1.12.2, one file).
 * - Place a Waystone (rename it on an anvil first, or use /waystone name <name> later). Right-click it: it is "discovered" by you and a
 *   menu (vanilla chest GUI) lists every waystone you have discovered; click one to travel there.
 * - Travel costs XP levels in survival (1 + 1 per 1000 blocks, max 3; another dimension = 3), free in creative; 10 s cooldown.
 *   Cross-dimension travel (Overworld / Nether / End) uses the vanilla dimension change without building a portal.
 * - Warp Scroll: opens the same menu anywhere; one scroll is used up per trip instead of XP.
 * - Data (waystones, who discovered what, settings) is stored IN THE WORLD (level.dat, game rule "arcadeWaystones"), so it is per
 *   world, saved together with the blocks, and travels with world export / import.
 * - Breaking a waystone with a pickaxe drops it with its name; /setblock, explosions, world edits just remove it from the list.
 * Cost: one tick handler that returns at once unless a menu click / arrival check is pending; nothing per block or per entity. */
(function M5WaystonesMod() {
  try {
    ModAPI.meta.title("M5 Waystones");
    ModAPI.meta.version("1.0.0");
    ModAPI.meta.description("Waystones: discover, name and travel between them (XP cost, cooldown, all dimensions). Warp Scroll.");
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


  function M5WaystonesRegister(isServer) {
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
    var IDS = G.__arcadeIdTable || (G.__arcadeIdTable = {"blocks":{"ruby_ore":{"mod":"blocks-pack","v112":3000,"v188":198},"ruby_block":{"mod":"blocks-pack","v112":3001,"v188":1578},"glow_block":{"mod":"blocks-pack","v112":3002,"v188":1574},"bounce_block":{"mod":"blocks-pack","v112":3003,"v188":1579},"marble":{"mod":"blocks-pack","v112":3004,"v188":253},"marble_bricks":{"mod":"blocks-pack","v112":3005,"v188":1677},"neon_brick":{"mod":"blocks-pack","v112":3006,"v188":314},"tin_ore":{"mod":"m1-ores","v112":3010,"v188":199},"tin_block":{"mod":"m1-ores","v112":3011,"v188":1580},"copper_ore":{"mod":"m1-ores","v112":3012,"v188":3733},"copper_block":{"mod":"m1-ores","v112":3013,"v188":1575},"silver_ore":{"mod":"m1-ores","v112":3014,"v188":200},"silver_block":{"mod":"m1-ores","v112":3015,"v188":1581},"sapphire_ore":{"mod":"m1-ores","v112":3016,"v188":3734},"sapphire_block":{"mod":"m1-ores","v112":3017,"v188":1576},"lamp_white":{"mod":"m1-decor","v112":3020,"v188":3772},"lamp_orange":{"mod":"m1-decor","v112":3021,"v188":1733},"lamp_magenta":{"mod":"m1-decor","v112":3022,"v188":2493},"lamp_light_blue":{"mod":"m1-decor","v112":3023,"v188":1606},"lamp_yellow":{"mod":"m1-decor","v112":3024,"v188":201},"lamp_lime":{"mod":"m1-decor","v112":3025,"v188":651},"lamp_pink":{"mod":"m1-decor","v112":3026,"v188":236},"lamp_gray":{"mod":"m1-decor","v112":3027,"v188":203},"lamp_silver":{"mod":"m1-decor","v112":3028,"v188":1264},"lamp_cyan":{"mod":"m1-decor","v112":3029,"v188":1488},"lamp_purple":{"mod":"m1-decor","v112":3030,"v188":3658},"lamp_blue":{"mod":"m1-decor","v112":3031,"v188":2813},"lamp_brown":{"mod":"m1-decor","v112":3032,"v188":660},"lamp_green":{"mod":"m1-decor","v112":3033,"v188":752},"lamp_red":{"mod":"m1-decor","v112":3034,"v188":2013},"lamp_black":{"mod":"m1-decor","v112":3035,"v188":3179},"concrete_white":{"mod":"m1-decor","v112":3036,"v188":2693},"concrete_orange":{"mod":"m1-decor","v112":3037,"v188":1605},"concrete_magenta":{"mod":"m1-decor","v112":3038,"v188":1734},"concrete_light_blue":{"mod":"m1-decor","v112":3039,"v188":1607},"concrete_yellow":{"mod":"m1-decor","v112":3040,"v188":202},"concrete_lime":{"mod":"m1-decor","v112":3041,"v188":3722},"concrete_pink":{"mod":"m1-decor","v112":3042,"v188":3819},"concrete_gray":{"mod":"m1-decor","v112":3043,"v188":204},"concrete_silver":{"mod":"m1-decor","v112":3044,"v188":1776},"concrete_cyan":{"mod":"m1-decor","v112":3045,"v188":1489},"concrete_purple":{"mod":"m1-decor","v112":3046,"v188":3659},"concrete_blue":{"mod":"m1-decor","v112":3047,"v188":1608},"concrete_brown":{"mod":"m1-decor","v112":3048,"v188":532},"concrete_green":{"mod":"m1-decor","v112":3049,"v188":496},"concrete_red":{"mod":"m1-decor","v112":3050,"v188":989},"concrete_black":{"mod":"m1-decor","v112":3051,"v188":3178},"glass_bricks":{"mod":"m1-decor","v112":3052,"v188":2189},"charred_planks":{"mod":"m1-decor","v112":3053,"v188":3397},"bleached_planks":{"mod":"m1-decor","v112":3054,"v188":3653},"cherry_planks":{"mod":"m1-decor","v112":3055,"v188":3654},"mossy_planks":{"mod":"m1-decor","v112":3056,"v188":3655},"polished_stone":{"mod":"m1-decor","v112":3057,"v188":280},"stone_tiles":{"mod":"m1-decor","v112":3058,"v188":2787},"sandstone_bricks":{"mod":"m1-decor","v112":3059,"v188":2190},"dark_bricks":{"mod":"m1-decor","v112":3060,"v188":1678},"charred_planks_stairs":{"mod":"m1-decor","v112":3061,"v188":2914},"bleached_planks_stairs":{"mod":"m1-decor","v112":3062,"v188":2915},"cherry_planks_stairs":{"mod":"m1-decor","v112":3063,"v188":2916},"mossy_planks_stairs":{"mod":"m1-decor","v112":3064,"v188":2917},"polished_stone_stairs":{"mod":"m1-decor","v112":3065,"v188":2402},"stone_tiles_stairs":{"mod":"m1-decor","v112":3066,"v188":2918},"sandstone_bricks_stairs":{"mod":"m1-decor","v112":3067,"v188":2919},"dark_bricks_stairs":{"mod":"m1-decor","v112":3068,"v188":2920},"lantern_warm":{"mod":"m1-decor","v112":3069,"v188":1639},"lantern_cold":{"mod":"m1-decor","v112":3070,"v188":205},"berry_bush":{"mod":"m1-food","v112":3075,"v188":3995},"mega_tnt":{"mod":"m1-explosives","v112":3080,"v188":2342},"nuke_tnt":{"mod":"m1-explosives","v112":3081,"v188":2340},"dirt_tnt":{"mod":"m1-explosives","v112":3082,"v188":2343},"bounce_tnt":{"mod":"m1-explosives","v112":3083,"v188":2344},"ender_crate":{"mod":"m1-storage","v112":3085,"v188":2437},"waystone":{"mod":"m5-waystones","v112":3090,"v188":3090}},"items":{"ruby":{"mod":"items-pack","id":4200},"ruby_sword":{"mod":"items-pack","id":4201},"ruby_pickaxe":{"mod":"items-pack","id":4202},"ruby_axe":{"mod":"items-pack","id":4203},"ruby_shovel":{"mod":"items-pack","id":4204},"ruby_apple":{"mod":"items-pack","id":4205},"tin_ingot":{"mod":"m1-ores","id":4210},"tin_nugget":{"mod":"m1-ores","id":4211},"copper_ingot":{"mod":"m1-ores","id":4212},"copper_nugget":{"mod":"m1-ores","id":4213},"silver_ingot":{"mod":"m1-ores","id":4214},"silver_nugget":{"mod":"m1-ores","id":4215},"sapphire":{"mod":"m1-ores","id":4216},"copper_sword":{"mod":"m1-armor-tools","id":4220},"copper_pickaxe":{"mod":"m1-armor-tools","id":4221},"copper_axe":{"mod":"m1-armor-tools","id":4222},"copper_shovel":{"mod":"m1-armor-tools","id":4223},"copper_hoe":{"mod":"m1-armor-tools","id":4224},"copper_helmet":{"mod":"m1-armor-tools","id":4225},"copper_chestplate":{"mod":"m1-armor-tools","id":4226},"copper_leggings":{"mod":"m1-armor-tools","id":4227},"copper_boots":{"mod":"m1-armor-tools","id":4228},"tin_sword":{"mod":"m1-armor-tools","id":4230},"tin_pickaxe":{"mod":"m1-armor-tools","id":4231},"tin_axe":{"mod":"m1-armor-tools","id":4232},"tin_shovel":{"mod":"m1-armor-tools","id":4233},"tin_hoe":{"mod":"m1-armor-tools","id":4234},"tin_helmet":{"mod":"m1-armor-tools","id":4235},"tin_chestplate":{"mod":"m1-armor-tools","id":4236},"tin_leggings":{"mod":"m1-armor-tools","id":4237},"tin_boots":{"mod":"m1-armor-tools","id":4238},"silver_sword":{"mod":"m1-armor-tools","id":4240},"silver_pickaxe":{"mod":"m1-armor-tools","id":4241},"silver_axe":{"mod":"m1-armor-tools","id":4242},"silver_shovel":{"mod":"m1-armor-tools","id":4243},"silver_hoe":{"mod":"m1-armor-tools","id":4244},"silver_helmet":{"mod":"m1-armor-tools","id":4245},"silver_chestplate":{"mod":"m1-armor-tools","id":4246},"silver_leggings":{"mod":"m1-armor-tools","id":4247},"silver_boots":{"mod":"m1-armor-tools","id":4248},"sapphire_sword":{"mod":"m1-armor-tools","id":4250},"sapphire_pickaxe":{"mod":"m1-armor-tools","id":4251},"sapphire_axe":{"mod":"m1-armor-tools","id":4252},"sapphire_shovel":{"mod":"m1-armor-tools","id":4253},"sapphire_hoe":{"mod":"m1-armor-tools","id":4254},"sapphire_helmet":{"mod":"m1-armor-tools","id":4255},"sapphire_chestplate":{"mod":"m1-armor-tools","id":4256},"sapphire_leggings":{"mod":"m1-armor-tools","id":4257},"sapphire_boots":{"mod":"m1-armor-tools","id":4258},"ruby_hoe":{"mod":"m1-armor-tools","id":4264},"ruby_helmet":{"mod":"m1-armor-tools","id":4265},"ruby_chestplate":{"mod":"m1-armor-tools","id":4266},"ruby_leggings":{"mod":"m1-armor-tools","id":4267},"ruby_boots":{"mod":"m1-armor-tools","id":4268},"cheese":{"mod":"m1-food","id":4280},"toast":{"mod":"m1-food","id":4281},"cheese_sandwich":{"mod":"m1-food","id":4282},"berry_pie":{"mod":"m1-food","id":4283},"golden_cheese":{"mod":"m1-food","id":4284},"golden_berries":{"mod":"m1-food","id":4285},"berries":{"mod":"m1-food","id":4286},"berry_juice":{"mod":"m1-food","id":4287},"fireball_wand":{"mod":"m1-magic","id":4290},"lightning_wand":{"mod":"m1-magic","id":4291},"teleport_wand":{"mod":"m1-magic","id":4292},"healing_staff":{"mod":"m1-magic","id":4293},"ender_pouch":{"mod":"m1-storage","id":4295},"boss_summoner":{"mod":"m1-mobs","id":4296},"hammer":{"mod":"m1-tools-extra","id":4297},"excavator":{"mod":"m1-tools-extra","id":4298},"giant_pickaxe":{"mod":"m1-tools-extra","id":4299},"leather_backpack":{"mod":"m5-backpacks","id":4420},"iron_backpack":{"mod":"m5-backpacks","id":4421},"diamond_backpack":{"mod":"m5-backpacks","id":4422},"warp_scroll":{"mod":"m5-waystones","id":4410},"frost_wand":{"mod":"m6-wands-elemental","id":4400},"leap_wand":{"mod":"m6-wands-arcane","id":4406},"gravity_wand":{"mod":"m6-wands-arcane","id":4407},"golem_wand":{"mod":"m6-wands-arcane","id":4408},"swiftness_wand":{"mod":"m6-wands-support","id":4403},"guardian_wand":{"mod":"m6-wands-support","id":4404},"purify_wand":{"mod":"m6-wands-support","id":4405},"wind_wand":{"mod":"m6-wands-elemental","id":4401},"storm_wand":{"mod":"m6-wands-elemental","id":4402}},"itemblock188":{"ruby_ore":4300,"ruby_block":4301,"glow_block":4302,"bounce_block":4303,"marble":4304,"marble_bricks":4305,"neon_brick":4306,"tin_ore":4307,"tin_block":4308,"copper_ore":4309,"copper_block":4310,"silver_ore":4311,"silver_block":4312,"sapphire_ore":4313,"sapphire_block":4314,"lamp_white":4315,"lamp_orange":4316,"lamp_magenta":4317,"lamp_light_blue":4318,"lamp_yellow":4319,"lamp_lime":4320,"lamp_pink":4321,"lamp_gray":4322,"lamp_silver":4323,"lamp_cyan":4324,"lamp_purple":4325,"lamp_blue":4326,"lamp_brown":4327,"lamp_green":4328,"lamp_red":4329,"lamp_black":4330,"concrete_white":4331,"concrete_orange":4332,"concrete_magenta":4333,"concrete_light_blue":4334,"concrete_yellow":4335,"concrete_lime":4336,"concrete_pink":4337,"concrete_gray":4338,"concrete_silver":4339,"concrete_cyan":4340,"concrete_purple":4341,"concrete_blue":4342,"concrete_brown":4343,"concrete_green":4344,"concrete_red":4345,"concrete_black":4346,"glass_bricks":4347,"charred_planks":4348,"bleached_planks":4349,"cherry_planks":4350,"mossy_planks":4351,"polished_stone":4352,"stone_tiles":4353,"sandstone_bricks":4354,"dark_bricks":4355,"charred_planks_stairs":4356,"bleached_planks_stairs":4357,"cherry_planks_stairs":4358,"mossy_planks_stairs":4359,"polished_stone_stairs":4360,"stone_tiles_stairs":4361,"sandstone_bricks_stairs":4362,"dark_bricks_stairs":4363,"lantern_warm":4364,"lantern_cold":4365,"mega_tnt":4366,"nuke_tnt":4367,"dirt_tnt":4368,"bounce_tnt":4369,"ender_crate":4370,"waystone":4371},"legacy188":{"_doc":"pre-stage6 1.8.8 keygen registration order (used to migrate chunks of old 1.8.8 worlds)","order":{"blocks-pack":["ruby_ore","ruby_block","glow_block","bounce_block","marble","marble_bricks","neon_brick"],"m1-ores":["tin_ore","tin_block","copper_ore","copper_block","silver_ore","silver_block","sapphire_ore","sapphire_block"],"m1-decor":["lamp_white","concrete_white","lamp_orange","concrete_orange","lamp_magenta","concrete_magenta","lamp_light_blue","concrete_light_blue","lamp_yellow","concrete_yellow","lamp_lime","concrete_lime","lamp_pink","concrete_pink","lamp_gray","concrete_gray","lamp_silver","concrete_silver","lamp_cyan","concrete_cyan","lamp_purple","concrete_purple","lamp_blue","concrete_blue","lamp_brown","concrete_brown","lamp_green","concrete_green","lamp_red","concrete_red","lamp_black","concrete_black","glass_bricks","charred_planks","charred_planks_stairs","bleached_planks","bleached_planks_stairs","cherry_planks","cherry_planks_stairs","mossy_planks","mossy_planks_stairs","polished_stone","polished_stone_stairs","stone_tiles","stone_tiles_stairs","sandstone_bricks","sandstone_bricks_stairs","dark_bricks","dark_bricks_stairs","lantern_warm","lantern_cold"],"m1-explosives":["mega_tnt","nuke_tnt","dirt_tnt","bounce_tnt"],"m1-food":["berry_bush"],"m1-storage":["ender_crate"]},"deps":{"items-pack":["blocks-pack"],"m1-armor-tools":["m1-ores","items-pack"]}}});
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

    // ---- M5 shared helpers (inlined INSIDE the stringified register function after common_m1s.js; client realm AND server worker) ----
    // 1) the fixed id table: the first content mod that runs creates G.__arcadeIdTable from ITS copy of ids.json; mods built
    //    before stage7 do not know the m5 ids, so every m5 mod merges the entries it needs (never renumbers existing ones).
    (function mergeIds(full) {
      ["blocks", "items", "itemblock188"].forEach(function (k) {
        var dst = IDS[k] || (IDS[k] = {}), src = full[k] || {};
        Object.keys(src).forEach(function (n) { if (!dst.hasOwnProperty(n)) dst[n] = src[n]; });
      });
    })({"blocks":{"ruby_ore":{"mod":"blocks-pack","v112":3000,"v188":198},"ruby_block":{"mod":"blocks-pack","v112":3001,"v188":1578},"glow_block":{"mod":"blocks-pack","v112":3002,"v188":1574},"bounce_block":{"mod":"blocks-pack","v112":3003,"v188":1579},"marble":{"mod":"blocks-pack","v112":3004,"v188":253},"marble_bricks":{"mod":"blocks-pack","v112":3005,"v188":1677},"neon_brick":{"mod":"blocks-pack","v112":3006,"v188":314},"tin_ore":{"mod":"m1-ores","v112":3010,"v188":199},"tin_block":{"mod":"m1-ores","v112":3011,"v188":1580},"copper_ore":{"mod":"m1-ores","v112":3012,"v188":3733},"copper_block":{"mod":"m1-ores","v112":3013,"v188":1575},"silver_ore":{"mod":"m1-ores","v112":3014,"v188":200},"silver_block":{"mod":"m1-ores","v112":3015,"v188":1581},"sapphire_ore":{"mod":"m1-ores","v112":3016,"v188":3734},"sapphire_block":{"mod":"m1-ores","v112":3017,"v188":1576},"lamp_white":{"mod":"m1-decor","v112":3020,"v188":3772},"lamp_orange":{"mod":"m1-decor","v112":3021,"v188":1733},"lamp_magenta":{"mod":"m1-decor","v112":3022,"v188":2493},"lamp_light_blue":{"mod":"m1-decor","v112":3023,"v188":1606},"lamp_yellow":{"mod":"m1-decor","v112":3024,"v188":201},"lamp_lime":{"mod":"m1-decor","v112":3025,"v188":651},"lamp_pink":{"mod":"m1-decor","v112":3026,"v188":236},"lamp_gray":{"mod":"m1-decor","v112":3027,"v188":203},"lamp_silver":{"mod":"m1-decor","v112":3028,"v188":1264},"lamp_cyan":{"mod":"m1-decor","v112":3029,"v188":1488},"lamp_purple":{"mod":"m1-decor","v112":3030,"v188":3658},"lamp_blue":{"mod":"m1-decor","v112":3031,"v188":2813},"lamp_brown":{"mod":"m1-decor","v112":3032,"v188":660},"lamp_green":{"mod":"m1-decor","v112":3033,"v188":752},"lamp_red":{"mod":"m1-decor","v112":3034,"v188":2013},"lamp_black":{"mod":"m1-decor","v112":3035,"v188":3179},"concrete_white":{"mod":"m1-decor","v112":3036,"v188":2693},"concrete_orange":{"mod":"m1-decor","v112":3037,"v188":1605},"concrete_magenta":{"mod":"m1-decor","v112":3038,"v188":1734},"concrete_light_blue":{"mod":"m1-decor","v112":3039,"v188":1607},"concrete_yellow":{"mod":"m1-decor","v112":3040,"v188":202},"concrete_lime":{"mod":"m1-decor","v112":3041,"v188":3722},"concrete_pink":{"mod":"m1-decor","v112":3042,"v188":3819},"concrete_gray":{"mod":"m1-decor","v112":3043,"v188":204},"concrete_silver":{"mod":"m1-decor","v112":3044,"v188":1776},"concrete_cyan":{"mod":"m1-decor","v112":3045,"v188":1489},"concrete_purple":{"mod":"m1-decor","v112":3046,"v188":3659},"concrete_blue":{"mod":"m1-decor","v112":3047,"v188":1608},"concrete_brown":{"mod":"m1-decor","v112":3048,"v188":532},"concrete_green":{"mod":"m1-decor","v112":3049,"v188":496},"concrete_red":{"mod":"m1-decor","v112":3050,"v188":989},"concrete_black":{"mod":"m1-decor","v112":3051,"v188":3178},"glass_bricks":{"mod":"m1-decor","v112":3052,"v188":2189},"charred_planks":{"mod":"m1-decor","v112":3053,"v188":3397},"bleached_planks":{"mod":"m1-decor","v112":3054,"v188":3653},"cherry_planks":{"mod":"m1-decor","v112":3055,"v188":3654},"mossy_planks":{"mod":"m1-decor","v112":3056,"v188":3655},"polished_stone":{"mod":"m1-decor","v112":3057,"v188":280},"stone_tiles":{"mod":"m1-decor","v112":3058,"v188":2787},"sandstone_bricks":{"mod":"m1-decor","v112":3059,"v188":2190},"dark_bricks":{"mod":"m1-decor","v112":3060,"v188":1678},"charred_planks_stairs":{"mod":"m1-decor","v112":3061,"v188":2914},"bleached_planks_stairs":{"mod":"m1-decor","v112":3062,"v188":2915},"cherry_planks_stairs":{"mod":"m1-decor","v112":3063,"v188":2916},"mossy_planks_stairs":{"mod":"m1-decor","v112":3064,"v188":2917},"polished_stone_stairs":{"mod":"m1-decor","v112":3065,"v188":2402},"stone_tiles_stairs":{"mod":"m1-decor","v112":3066,"v188":2918},"sandstone_bricks_stairs":{"mod":"m1-decor","v112":3067,"v188":2919},"dark_bricks_stairs":{"mod":"m1-decor","v112":3068,"v188":2920},"lantern_warm":{"mod":"m1-decor","v112":3069,"v188":1639},"lantern_cold":{"mod":"m1-decor","v112":3070,"v188":205},"berry_bush":{"mod":"m1-food","v112":3075,"v188":3995},"mega_tnt":{"mod":"m1-explosives","v112":3080,"v188":2342},"nuke_tnt":{"mod":"m1-explosives","v112":3081,"v188":2340},"dirt_tnt":{"mod":"m1-explosives","v112":3082,"v188":2343},"bounce_tnt":{"mod":"m1-explosives","v112":3083,"v188":2344},"ender_crate":{"mod":"m1-storage","v112":3085,"v188":2437},"waystone":{"mod":"m5-waystones","v112":3090,"v188":3090}},"items":{"ruby":{"mod":"items-pack","id":4200},"ruby_sword":{"mod":"items-pack","id":4201},"ruby_pickaxe":{"mod":"items-pack","id":4202},"ruby_axe":{"mod":"items-pack","id":4203},"ruby_shovel":{"mod":"items-pack","id":4204},"ruby_apple":{"mod":"items-pack","id":4205},"tin_ingot":{"mod":"m1-ores","id":4210},"tin_nugget":{"mod":"m1-ores","id":4211},"copper_ingot":{"mod":"m1-ores","id":4212},"copper_nugget":{"mod":"m1-ores","id":4213},"silver_ingot":{"mod":"m1-ores","id":4214},"silver_nugget":{"mod":"m1-ores","id":4215},"sapphire":{"mod":"m1-ores","id":4216},"copper_sword":{"mod":"m1-armor-tools","id":4220},"copper_pickaxe":{"mod":"m1-armor-tools","id":4221},"copper_axe":{"mod":"m1-armor-tools","id":4222},"copper_shovel":{"mod":"m1-armor-tools","id":4223},"copper_hoe":{"mod":"m1-armor-tools","id":4224},"copper_helmet":{"mod":"m1-armor-tools","id":4225},"copper_chestplate":{"mod":"m1-armor-tools","id":4226},"copper_leggings":{"mod":"m1-armor-tools","id":4227},"copper_boots":{"mod":"m1-armor-tools","id":4228},"tin_sword":{"mod":"m1-armor-tools","id":4230},"tin_pickaxe":{"mod":"m1-armor-tools","id":4231},"tin_axe":{"mod":"m1-armor-tools","id":4232},"tin_shovel":{"mod":"m1-armor-tools","id":4233},"tin_hoe":{"mod":"m1-armor-tools","id":4234},"tin_helmet":{"mod":"m1-armor-tools","id":4235},"tin_chestplate":{"mod":"m1-armor-tools","id":4236},"tin_leggings":{"mod":"m1-armor-tools","id":4237},"tin_boots":{"mod":"m1-armor-tools","id":4238},"silver_sword":{"mod":"m1-armor-tools","id":4240},"silver_pickaxe":{"mod":"m1-armor-tools","id":4241},"silver_axe":{"mod":"m1-armor-tools","id":4242},"silver_shovel":{"mod":"m1-armor-tools","id":4243},"silver_hoe":{"mod":"m1-armor-tools","id":4244},"silver_helmet":{"mod":"m1-armor-tools","id":4245},"silver_chestplate":{"mod":"m1-armor-tools","id":4246},"silver_leggings":{"mod":"m1-armor-tools","id":4247},"silver_boots":{"mod":"m1-armor-tools","id":4248},"sapphire_sword":{"mod":"m1-armor-tools","id":4250},"sapphire_pickaxe":{"mod":"m1-armor-tools","id":4251},"sapphire_axe":{"mod":"m1-armor-tools","id":4252},"sapphire_shovel":{"mod":"m1-armor-tools","id":4253},"sapphire_hoe":{"mod":"m1-armor-tools","id":4254},"sapphire_helmet":{"mod":"m1-armor-tools","id":4255},"sapphire_chestplate":{"mod":"m1-armor-tools","id":4256},"sapphire_leggings":{"mod":"m1-armor-tools","id":4257},"sapphire_boots":{"mod":"m1-armor-tools","id":4258},"ruby_hoe":{"mod":"m1-armor-tools","id":4264},"ruby_helmet":{"mod":"m1-armor-tools","id":4265},"ruby_chestplate":{"mod":"m1-armor-tools","id":4266},"ruby_leggings":{"mod":"m1-armor-tools","id":4267},"ruby_boots":{"mod":"m1-armor-tools","id":4268},"cheese":{"mod":"m1-food","id":4280},"toast":{"mod":"m1-food","id":4281},"cheese_sandwich":{"mod":"m1-food","id":4282},"berry_pie":{"mod":"m1-food","id":4283},"golden_cheese":{"mod":"m1-food","id":4284},"golden_berries":{"mod":"m1-food","id":4285},"berries":{"mod":"m1-food","id":4286},"berry_juice":{"mod":"m1-food","id":4287},"fireball_wand":{"mod":"m1-magic","id":4290},"lightning_wand":{"mod":"m1-magic","id":4291},"teleport_wand":{"mod":"m1-magic","id":4292},"healing_staff":{"mod":"m1-magic","id":4293},"ender_pouch":{"mod":"m1-storage","id":4295},"boss_summoner":{"mod":"m1-mobs","id":4296},"hammer":{"mod":"m1-tools-extra","id":4297},"excavator":{"mod":"m1-tools-extra","id":4298},"giant_pickaxe":{"mod":"m1-tools-extra","id":4299},"leather_backpack":{"mod":"m5-backpacks","id":4420},"iron_backpack":{"mod":"m5-backpacks","id":4421},"diamond_backpack":{"mod":"m5-backpacks","id":4422},"warp_scroll":{"mod":"m5-waystones","id":4410},"frost_wand":{"mod":"m6-wands-elemental","id":4400},"leap_wand":{"mod":"m6-wands-arcane","id":4406},"gravity_wand":{"mod":"m6-wands-arcane","id":4407},"golem_wand":{"mod":"m6-wands-arcane","id":4408},"swiftness_wand":{"mod":"m6-wands-support","id":4403},"guardian_wand":{"mod":"m6-wands-support","id":4404},"purify_wand":{"mod":"m6-wands-support","id":4405},"wind_wand":{"mod":"m6-wands-elemental","id":4401},"storm_wand":{"mod":"m6-wands-elemental","id":4402}},"itemblock188":{"ruby_ore":4300,"ruby_block":4301,"glow_block":4302,"bounce_block":4303,"marble":4304,"marble_bricks":4305,"neon_brick":4306,"tin_ore":4307,"tin_block":4308,"copper_ore":4309,"copper_block":4310,"silver_ore":4311,"silver_block":4312,"sapphire_ore":4313,"sapphire_block":4314,"lamp_white":4315,"lamp_orange":4316,"lamp_magenta":4317,"lamp_light_blue":4318,"lamp_yellow":4319,"lamp_lime":4320,"lamp_pink":4321,"lamp_gray":4322,"lamp_silver":4323,"lamp_cyan":4324,"lamp_purple":4325,"lamp_blue":4326,"lamp_brown":4327,"lamp_green":4328,"lamp_red":4329,"lamp_black":4330,"concrete_white":4331,"concrete_orange":4332,"concrete_magenta":4333,"concrete_light_blue":4334,"concrete_yellow":4335,"concrete_lime":4336,"concrete_pink":4337,"concrete_gray":4338,"concrete_silver":4339,"concrete_cyan":4340,"concrete_purple":4341,"concrete_blue":4342,"concrete_brown":4343,"concrete_green":4344,"concrete_red":4345,"concrete_black":4346,"glass_bricks":4347,"charred_planks":4348,"bleached_planks":4349,"cherry_planks":4350,"mossy_planks":4351,"polished_stone":4352,"stone_tiles":4353,"sandstone_bricks":4354,"dark_bricks":4355,"charred_planks_stairs":4356,"bleached_planks_stairs":4357,"cherry_planks_stairs":4358,"mossy_planks_stairs":4359,"polished_stone_stairs":4360,"stone_tiles_stairs":4361,"sandstone_bricks_stairs":4362,"dark_bricks_stairs":4363,"lantern_warm":4364,"lantern_cold":4365,"mega_tnt":4366,"nuke_tnt":4367,"dirt_tnt":4368,"bounce_tnt":4369,"ender_crate":4370,"waystone":4371},"legacy188":{"_doc":"pre-stage6 1.8.8 keygen registration order (used to migrate chunks of old 1.8.8 worlds)","order":{"blocks-pack":["ruby_ore","ruby_block","glow_block","bounce_block","marble","marble_bricks","neon_brick"],"m1-ores":["tin_ore","tin_block","copper_ore","copper_block","silver_ore","silver_block","sapphire_ore","sapphire_block"],"m1-decor":["lamp_white","concrete_white","lamp_orange","concrete_orange","lamp_magenta","concrete_magenta","lamp_light_blue","concrete_light_blue","lamp_yellow","concrete_yellow","lamp_lime","concrete_lime","lamp_pink","concrete_pink","lamp_gray","concrete_gray","lamp_silver","concrete_silver","lamp_cyan","concrete_cyan","lamp_purple","concrete_purple","lamp_blue","concrete_blue","lamp_brown","concrete_brown","lamp_green","concrete_green","lamp_red","concrete_red","lamp_black","concrete_black","glass_bricks","charred_planks","charred_planks_stairs","bleached_planks","bleached_planks_stairs","cherry_planks","cherry_planks_stairs","mossy_planks","mossy_planks_stairs","polished_stone","polished_stone_stairs","stone_tiles","stone_tiles_stairs","sandstone_bricks","sandstone_bricks_stairs","dark_bricks","dark_bricks_stairs","lantern_warm","lantern_cold"],"m1-explosives":["mega_tnt","nuke_tnt","dirt_tnt","bounce_tnt"],"m1-food":["berry_bush"],"m1-storage":["ender_crate"]},"deps":{"items-pack":["blocks-pack"],"m1-armor-tools":["m1-ores","items-pack"]}}});
    var M5 = G.__m5 || (G.__m5 = {});
    var U = ModAPI.util;
    // TeaVM method key for a Java method name + arity, e.g. ("$onItemUse", 8) -> "$onItemUse0" on 1.8.8 / "$onItemUse" on 1.12.2.
    // Overloads get numeric suffixes that differ between the two clients, so look them up once per class and cache.
    var MK = M5.mk || (M5.mk = {});
    // EaglerForge also puts "prototypeInjectedMethod(...args)" wrappers (length 0) on prototypes for methods TeaVM calls directly;
    // "$name" there stands for ModAPI.hooks.methods["<class>_name"] (first parameter = this)
    function arity(obj, k, f) {
      if (f.name !== "prototypeInjectedMethod") return f.length;
      for (var p = obj; p; p = Object.getPrototypeOf(p)) {
        var cn = p.hasOwnProperty(k) && p.constructor && p.constructor.name, h = cn && H[cn + "_" + k.slice(1)];
        if (typeof h === "function") return h.length - 1;
      }
      return -1;
    }
    function mkey(obj, base, argc) {
      var c = obj && obj.constructor, ck = ((c && c.name) || "?") + "|" + base + "|" + argc, k = MK[ck];
      if (k !== undefined) return k;
      var re = new RegExp("^\\" + base + "\\d*$"), best = null, bestInj = true;
      for (var p in obj) {
        if (!re.test(p) || typeof obj[p] !== "function") continue;
        if (argc != null && arity(obj, p, obj[p]) !== argc) continue;
        // prefer the real TeaVM vtable entry (virtual dispatch, the key to override) over an EaglerForge injected wrapper
        var inj = obj[p].name === "prototypeInjectedMethod";
        if (best === null || (bestInj && !inj) || (inj === bestInj && p === base)) { best = p; bestInj = inj; }
      }
      return (MK[ck] = best);
    }
    // Item method overrides {javaName: fn} -> {teavmKey: fn} (arity = fn.length), for plainItem()
    function itemOver(o) {
      var P = ItemClass.class.prototype, r = {};
      Object.keys(o).forEach(function (k) { var kk = mkey(P, "$" + k, o[k].length); if (!kk) console.warn("[m5] Item has no method " + k + "/" + o[k].length); r[(kk || "$" + k).slice(1)] = o[k]; });
      return r;
    }
    function mcall(obj, base, args) { var k = mkey(obj, base, args.length); if (!k) throw new Error("no method " + base + "/" + args.length + " on " + (obj && obj.constructor && obj.constructor.name)); return obj[k].apply(obj, args); }
    // field by (approximate) name, cached per class (prop() of common_m1s caches per NAME only and flips between classes)
    var FK = M5.fk || (M5.fk = {});
    function fkey(obj, name) { var c = obj && obj.constructor, ck = ((c && c.name) || "?") + "|" + name, k = FK[ck]; if (k === undefined || !(k in obj)) k = FK[ck] = U.getNearestProperty(obj, name); return k; }
    function fget(obj, name) { return obj[fkey(obj, name)]; }
    function fset(obj, name, v) { obj[fkey(obj, name)] = v; }
    function jstr(s) { try { return s == null ? "" : U.ustr(s.getRef ? s.getRef() : s); } catch (e) { return ""; } }

    // ---- item stacks (raw objects) ----
    var ISc = C("net.minecraft.item.ItemStack"), EMPTY = null;
    function emptyStack() { if (!IS112) return null; if (!EMPTY) EMPTY = ISc.staticVariables.field_190927_a; return EMPTY; }
    function isEmpty(st) { return !st || (IS112 ? (st === emptyStack() || !!st.$func_190926_b()) : stackSize(st) <= 0); }
    function mkStack(item, n, meta) { return ISc.constructors[5](item, n || 1, meta || 0); } // (Item, count, meta) on both versions
    function damageOf(st) { return st.$getItemDamage(); }
    var NBTc = null, NBTLc = null, fromNbt = null;
    function newTag() { NBTc = NBTc || C("net.minecraft.nbt.NBTTagCompound").constructors[0]; return NBTc(); }
    function newList() { NBTLc = NBTLc || C("net.minecraft.nbt.NBTTagList").constructors[0]; return NBTLc(); }
    function stackFromNbt(tag) { // 1.8: ItemStack.loadItemStackFromNBT; 1.12: the ItemStack(NBTTagCompound) constructor
      if (!fromNbt) {
        if (!IS112) { var l = ISc.staticMethods.loadItemStackFromNBT.method; fromNbt = function (t) { return l(t); }; }
        else {
          var cands = ISc.constructors.filter(function (c) { return c.length === 1; }), pick = null;
          cands.forEach(function (c) {
            var m = /(\w+__init_\w*)\(var_1/.exec(String(c)), f = m && (globalThis[m[1]] || null);
            if (f && /NBTTagCompound_getString|NBTTagCompound_getByte/.test(String(f))) pick = c;
          });
          fromNbt = pick || cands[cands.length - 1];
        }
      }
      var st = fromNbt(tag);
      return isEmpty(st) ? null : st;
    }
    function tagOf(st, create) { // the stack's NBT compound (created when asked)
      var t = st.$hasTagCompound() ? st.$getTagCompound() : null;
      if (!t && create) { t = newTag(); st.$setTagCompound(t); }
      return t;
    }
    function hasKey(t, k) { return !!mcall(t, "$hasKey", [S(k)]); }
    function subTag(t, k, create) { // child compound (created + attached when asked)
      if (hasKey(t, k)) return mcall(t, "$getCompoundTag", [S(k)]);
      if (!create) return null;
      var c = newTag(); mcall(t, "$setTag", [S(k), c]); return c;
    }
    function getStr(t, k) { return jstr(mcall(t, "$getString", [S(k)])); }
    function setStr(t, k, v) { mcall(t, "$setString", [S(k), S(v)]); }
    function getInt(t, k) { return mcall(t, "$getInteger", [S(k)]) | 0; }
    function setInt(t, k, v) { mcall(t, "$setInteger", [S(k), v | 0]); }

    // ---- players ----
    function invOf(p) { return fget(p, "$inventory"); }
    function worldOf(e) { return fget(e, IS112 ? "$world" : "$worldObj"); }
    function isRemote(w) { return !!fget(w, "$isRemote"); }
    function creative(p) { try { return !!fget(fget(p, "$capabilities"), "$isCreativeMode"); } catch (e) { return false; } }
    function pname(p) { try { return jstr(p.$getName()); } catch (e) { return "?"; } }
    function alive(p) { try { return !fget(p, "$isDead") && p.$getHealth() > 0; } catch (e) { return true; } }
    var INV_SLOTS = IS112 ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 40] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35];
    function slotStack(inv, i) { var st = inv.$getStackInSlot(i); return isEmpty(st) ? null : st; }
    function give(p, st) { // into the inventory, the rest is dropped at the player's feet
      var inv = invOf(p);
      try { inv.$addItemStackToInventory(st); } catch (e) { }
      if (!isEmpty(st)) { try { p.$entityDropItem(st, 0.5); } catch (e) { console.error("[m5] drop failed", e); } }
    }
    function syncInv(p) { try { p.$inventoryContainer.$detectAndSendChanges(); } catch (e) { } try { var oc = p.$openContainer; if (oc && oc !== p.$inventoryContainer) oc.$detectAndSendChanges(); } catch (e) { } }
    var CHATc = null, ABc = null, ABtype = null;
    function chat(p, msg) { try { CHATc = CHATc || chatText; p.$addChatMessage(CHATc(msg)); } catch (e) { say(p, msg); } }
    function actionBar(p, msg) { // above the hotbar (S02PacketChat type 2 / SPacketChat GAME_INFO); chat as fallback
      try {
        var h = fget(p, IS112 ? "$connection" : "$playerNetServerHandler");
        if (!ABc) {
          var PC = C(IS112 ? "net.minecraft.network.play.server.SPacketChat" : "net.minecraft.network.play.server.S02PacketChat");
          ABc = PC.constructors.find(function (c) { return c.length === 2; });
          if (IS112) ABtype = C("net.minecraft.util.text.ChatType").staticVariables.GAME_INFO;
        }
        H.nmn_NetHandlerPlayServer_sendPacket(h, ABc(chatText(msg), IS112 ? ABtype : 2));
      } catch (e) { chat(p, msg); }
    }
    function itemName(it, meta) { try { return jstr(mkStack(it, 1, meta || 0).$getDisplayName()); } catch (e) { return "?"; } }
    // server command without the gameplay runtime (and registered into its /modhelp + tab completion when that is loaded)
    function serverCommand(owner, title, name, help, fn) {
      if (!isServer) return;
      var Mx = M5.cmds || (M5.cmds = {});
      if (Mx[name]) return; Mx[name] = fn;
      ModAPI.addEventListener("processcommand", function (ev) {
        var raw = String(ev.command || "").trim(); if (raw.charAt(0) === "/") raw = raw.slice(1);
        var parts = raw.split(/\s+/), n = (parts.shift() || "").toLowerCase();
        if (n !== name) return;
        if (G.M2 && G.M2.cmds && G.M2.cmds[name] && G.M2.cmds[name].owner === owner) return; // the runtime answers it
        ev.preventDefault = true;
        var p = null; try { p = ev.sender.getCommandSenderEntity(); } catch (e) { }
        var raw2 = p && p.getRef ? p.getRef() : p;
        if (!raw2 || !C("net.minecraft.entity.player.EntityPlayerMP").instanceOf(raw2)) { try { ev.sender.addChatMessage(chatText("/" + name + " can only be used by a player.")); } catch (e) { } return; }
        try { fn(raw2, parts); } catch (e) { console.error("[" + owner + "] /" + name + " failed", e); chat(raw2, "\u00a7c/" + name + " failed: " + (e && e.message)); }
      });
      var tries = 0;
      (function link() { // join /modhelp + tab completion of the M2 gameplay runtime when it is (or gets) loaded
        try {
          if (G.M2 && G.M2.cmd && G.M2.ver >= 5) {
            G.M2.cmd(owner, [name], { help: help }, function (sender, a, pw) { fn(pw.getRef ? pw.getRef() : pw, a); });
            if (title) G.M2.addHelp(owner, title, []);
            return;
          }
        } catch (e) { }
        if (++tries < 40) setTimeout(link, 1500);
      })();
    }

    var WS = M5.ws || (M5.ws = { sessions: [], cooldown: {}, arrivals: [], stats: { xfers: 0, resumes: 0 } });
    var RULE = "arcadeWaystones", MAXW = 200, MAXNAME = 32;
    var DIMN = { "-1": "Nether", "0": "Overworld", "1": "End" };
    function dimName(d) { return DIMN[String(d)] || ("dim " + d); }
    function clean(n) { return String(n || "").replace(/\u00a7./g, "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, MAXNAME); }

    // ---------- per-world data in the overworld's game rules (level.dat) ----------
    function server() { try { var s = ModAPI.server; return s && s.getRef ? s.getRef() : null; } catch (e) { return null; } }
    function worlds() { var s = server(); if (!s) return null; var a = fget(s, "$worldServers"); return a && a.data ? a.data : null; }
    // worldServers = [Overworld, Nether, End] on both versions
    var DIMS = [0, -1, 1];
    function worldFor(dim) { var a = worlds(), i = DIMS.indexOf(dim | 0); return a && i >= 0 ? a[i] || null : null; }
    function dimOfWorld(w) { var a = worlds(); if (a) for (var i = 0; i < a.length; i++) if (a[i] === w) return DIMS[i]; return 0; }
    var DATA = { srv: null, d: null };
    function blank() { return { v: 1, n: 1, w: {}, p: {}, c: { xp: true, cd: 10, all: false } }; }
    function data() {
      var s = server();
      if (DATA.d && DATA.srv === s) return DATA.d;
      var d = null, w0 = worlds() && worlds()[0];
      if (w0) { try { var txt = ruleGet(w0, RULE); if (txt) d = JSON.parse(txt); } catch (e) { console.error("[m5-waystones] could not read the waystone data, starting empty", e); } }
      if (!d || typeof d !== "object" || !d.w) d = blank();
      var b = blank(); d.c = d.c || b.c; Object.keys(b.c).forEach(function (k) { if (!(k in d.c)) d.c[k] = b.c[k]; });
      d.p = d.p || {}; d.n = d.n || 1;
      DATA.d = d; DATA.srv = s;
      return d;
    }
    function save() {
      var d = data(), w0 = worlds() && worlds()[0]; if (!w0) return;
      Object.keys(d.p).forEach(function (pn) { d.p[pn] = d.p[pn].filter(function (id) { return d.w[id]; }); if (!d.p[pn].length) delete d.p[pn]; }); // drop removed waystones
      try { ModAPI.util.wrap(w0).getGameRules().setOrCreateGameRule(S(RULE), S(JSON.stringify(d))); }
      catch (e) { console.error("[m5-waystones] save failed", e); }
    }
    function recAt(dim, x, y, z) { var d = data(); for (var id in d.w) { var r = d.w[id]; if (r.x === x && r.y === y && r.z === z && r.d === dim) return id; } return null; }
    function autoName() { var d = data(), used = {}; Object.keys(d.w).forEach(function (id) { used[d.w[id].n.toLowerCase()] = 1; }); for (var i = 1; ; i++) if (!used["waystone " + i]) return "Waystone " + i; }
    function addRec(dim, x, y, z, name, owner) {
      var d = data(), id = recAt(dim, x, y, z);
      if (id) return id;
      if (Object.keys(d.w).length >= MAXW) return null;
      id = String(d.n++);
      d.w[id] = { n: clean(name) || autoName(), x: x, y: y, z: z, d: dim, o: owner || "" };
      save(); return id;
    }
    function knows(pn, id) { var l = data().p[pn]; return !!(l && l.indexOf(id) >= 0); }
    function discover(p, id) {
      var d = data(), pn = pname(p), l = d.p[pn] || (d.p[pn] = []);
      if (l.indexOf(id) >= 0) return false;
      l.push(id); save(); return true;
    }

    // ---------- small helpers ----------
    function posOf(pos) { return [pos.$getX(), pos.$getY(), pos.$getZ()]; }
    function dimOf(e) { return fget(e, "$dimension") | 0; }
    function isPlayerMP(e) { try { return !!e && C("net.minecraft.entity.player.EntityPlayerMP").instanceOf(e); } catch (er) { return false; } }
    function wsBlockId() { return BlockClass.staticMethods.getIdFromBlock.method(ref(G.__arcade.blocks.waystone)); }
    function W2(raw) { return ModAPI.util.wrap(raw); }
    function bar(p, msg) { actionBar(p, msg); }
    var PFX = "\u00a7b[Waystones] \u00a7r";
    function tell(p, msg) { chat(p, PFX + msg); }
    function nbtString(s) { var c = C("net.minecraft.nbt.NBTTagString").constructors.find(function (x) { return x.length === 1; }); return c(S(s)); }
    function setLore(st, lines) {
      var t = tagOf(st, true), disp = subTag(t, "display", true), list = newList();
      lines.forEach(function (l) { mcall(list, "$appendTag", [nbtString(l)]); });
      mcall(disp, "$setTag", [S("Lore"), list]);
    }
    function xpLevel(p) { return fget(p, "$experienceLevel") | 0; }
    function addLevels(p, n) { var k = typeof H.nmep_EntityPlayerMP_addExperienceLevel === "function" ? "nmep_EntityPlayerMP_addExperienceLevel" : "nmep_EntityPlayer_addExperienceLevel"; H[k](p, n | 0); }
    function dist(p, r) { var dx = fget(p, "$posX") - r.x, dz = fget(p, "$posZ") - r.z; return Math.sqrt(dx * dx + dz * dz); }
    function costOf(p, r) {
      var c = data().c;
      if (!c.xp || creative(p)) return 0;
      if (r.d !== dimOf(p)) return 3;
      return Math.min(3, 1 + Math.floor(dist(p, r) / 1000));
    }
    function cdLeft(p) { var t = WS.cooldown[pname(p)], cd = data().c.cd | 0; if (!t || creative(p)) return 0; var left = cd - (Date.now() - t) / 1000; return left > 0 ? Math.ceil(left) : 0; }
    // the waystone block still there? (only asked for loaded chunks: never read unloaded chunks)
    function stillThere(r) {
      var w = worldFor(r.d); if (!w) return null;
      if (!G.M2.loaded(w, r.x, r.z)) return null;
      return G.M2.idAt(w, r.x, r.y, r.z) === wsBlockId();
    }
    var PASS = { 0: 1, 6: 1, 31: 1, 32: 1, 37: 1, 38: 1, 50: 1, 55: 1, 59: 1, 63: 1, 68: 1, 69: 1, 70: 1, 72: 1, 75: 1, 76: 1, 77: 1, 78: 1, 83: 1, 106: 1, 141: 1, 142: 1, 143: 1, 147: 1, 148: 1, 171: 1, 175: 1 };
    function standSpot(r) { // feet position next to / on top of the waystone (loaded chunks only; otherwise on top)
      var w = worldFor(r.d), M2 = G.M2;
      var top = [r.x + 0.5, r.y + 1, r.z + 0.5];
      if (!w || !M2.loaded(w, r.x, r.z)) return top;
      function free(x, y, z) { return PASS[M2.idAt(w, x, y, z)] === 1; }
      var cands = [[r.x, r.z + 1], [r.x + 1, r.z], [r.x, r.z - 1], [r.x - 1, r.z]];
      for (var i = 0; i < cands.length; i++) {
        var x = cands[i][0], z = cands[i][1];
        if (!M2.loaded(w, x, z)) continue;
        for (var dy = 0; dy >= -1; dy--) { var y = r.y + dy; if (free(x, y, z) && free(x, y + 1, z) && !free(x, y - 1, z)) return [x + 0.5, y, z + 0.5]; }
      }
      return top;
    }

    // ---------- the menu: InventoryBasic + vanilla chest GUI; clicks are refused and turned into actions ----------
    var WSInv = null;
    function invClass() {
      if (WSInv) return WSInv;
      var proto = C("net.minecraft.inventory.InventoryBasic").class.prototype, over = {};
      over[mkey(proto, "$closeInventory", 1).slice(1)] = function ($player) { var s = this.__ws; if (s) { s.closed = true; var i = WS.sessions.indexOf(s); if (i >= 0) WS.sessions.splice(i, 1); } };
      over[mkey(proto, IS112 ? "$isUsableByPlayer" : "$isUseableByPlayer", 1).slice(1)] = function ($player) {
        var s = this.__ws; if (!s) return 1;
        if (s.closed || !alive($player) || dimOf($player) !== s.dim) return 0;
        if (s.from) { var r = data().w[s.from]; if (!r) return 0; var dx = fget($player, "$posX") - r.x - 0.5, dy = fget($player, "$posY") - r.y, dz = fget($player, "$posZ") - r.z - 0.5; if (dx * dx + dy * dy + dz * dz > 64) return 0; }
        return 1;
      };
      WSInv = subclass("net.minecraft.inventory.InventoryBasic", 3, over);
      return WSInv;
    }
    function entries(p, s) { // [{id, r}] sorted: this dimension first, nearest first
      var d = data(), pn = pname(p), all = d.c.all || creative(p), me = dimOf(p), out = [];
      Object.keys(d.w).forEach(function (id) { if (id !== s.from && (all || knows(pn, id))) out.push({ id: id, r: d.w[id] }); });
      out.sort(function (a, b) { var da = a.r.d === me ? 0 : 1, db = b.r.d === me ? 0 : 1; if (da !== db) return da - db; if (da) return a.r.d - b.r.d || (a.r.n.toLowerCase() < b.r.n.toLowerCase() ? -1 : 1); return dist(p, a.r) - dist(p, b.r) || (a.r.n < b.r.n ? -1 : 1); });
      return out;
    }
    function icon(r, here) {
      var it = r.d === -1 ? VB("netherrack") : r.d === 1 ? VB(IS112 ? "END_STONE" : "end_stone") : G.__arcade.blocks.waystone;
      var st = mkStack(ItemClass.staticMethods.getItemFromBlock.method(ref(it)), 1, 0);
      return st;
    }
    function fill(s) {
      var p = s.player, list = s.list, per = s.paged ? 45 : s.size, start = s.page * per, inv = s.inv, i;
      for (i = 0; i < s.size; i++) inv.$setInventorySlotContents(i, emptyStack());
      s.map = {};
      var slot = 0;
      if (s.from && s.page === 0 && data().w[s.from]) { // the waystone you stand at
        var hr = data().w[s.from], hs = icon(hr, true);
        hs.$setStackDisplayName(S("\u00a7a" + hr.n + " \u00a77(here)"));
        setLore(hs, ["\u00a77" + hr.x + " " + hr.y + " " + hr.z + " \u00a78| \u00a77" + dimName(hr.d), "\u00a78Placed by " + (hr.o || "?")]);
        inv.$setInventorySlotContents(slot++, hs);
      }
      var cd = cdLeft(p);
      for (i = start; i < list.length && slot < per; i++) {
        var e = list[i], r = e.r, st = icon(r, false), c = costOf(p, r), other = r.d !== dimOf(p);
        st.$setStackDisplayName(S((other ? "\u00a7d" : "\u00a7b") + r.n));
        var lore = ["\u00a77" + r.x + " " + r.y + " " + r.z + " \u00a78| \u00a77" + dimName(r.d) + (other ? "" : " \u00a78| \u00a77" + Math.round(dist(p, r)) + " blocks")];
        if (s.scroll && !creative(p)) lore.push("\u00a7eUses 1 Warp Scroll");
        else lore.push(c ? "\u00a7eCost: " + c + " level" + (c > 1 ? "s" : "") + (xpLevel(p) < c ? " \u00a7c(you have " + xpLevel(p) + ")" : "") : "\u00a7aFree");
        if (cd) lore.push("\u00a7cCooldown: " + cd + " s");
        lore.push("\u00a78Click to travel");
        setLore(st, lore);
        inv.$setInventorySlotContents(slot, st); s.map[slot] = e.id; slot++;
      }
      if (s.paged) {
        var pages = Math.ceil(list.length / 45);
        if (s.page > 0) { var pv = mkStack(ref(VI("arrow")), 1, 0); pv.$setStackDisplayName(S("\u00a7ePrevious page")); inv.$setInventorySlotContents(45, pv); s.map[45] = "<"; }
        if (s.page < pages - 1) { var nx = mkStack(ref(VI("arrow")), 1, 0); nx.$setStackDisplayName(S("\u00a7eNext page")); inv.$setInventorySlotContents(53, nx); s.map[53] = ">"; }
        var pg = mkStack(ref(VI("paper")), 1, 0); pg.$setStackDisplayName(S("\u00a77Page " + (s.page + 1) + " / " + pages)); inv.$setInventorySlotContents(49, pg);
      }
    }
    function openMenu(p, fromId, scroll) {
      if (!alive(p)) return;
      // an already open menu of this player is replaced
      var title = fromId && data().w[fromId] ? data().w[fromId].n : "Waystones";
      var s = { player: p, from: fromId, scroll: !!scroll, dim: dimOf(p), page: 0, closed: false, pending: null };
      s.list = entries(p, s);
      var n = s.list.length + (fromId ? 1 : 0);
      s.paged = n > 54;
      s.size = s.paged ? 54 : Math.max(9, Math.ceil(n / 9) * 9);
      var IC = invClass(); s.inv = new IC(S(title), 1, s.size); s.inv.__ws = s;
      fill(s);
      p.$displayGUIChest(s.inv);
      var cont = p.$openContainer;
      if (!cont || cont === p.$inventoryContainer) { s.closed = true; return; }
      cont.__ws = s; s.cont = cont;
      WS.sessions.push(s);
      if (!s.list.length) bar(p, "\u00a77No other waystones discovered yet. Right-click waystones to discover them.");
    }
    if (isServer && !WS.clickHooked) { // Container.slotClick is a plain function call in both clients: one hook sees every click
      WS.clickHooked = true;
      var kSC = "nmi_Container_slotClick", oSC = H[kSC], CT = null;
      if (typeof oSC === "function") H[kSC] = function ($this, $slotId, $btn, $mode, $player) {
        var s = $this && $this.__ws;
        if (!s) return oSC.apply(this, arguments);
        try {
          var mode = $mode;
          if (IS112) { if (!CT) CT = C("net.minecraft.inventory.ClickType").staticVariables; mode = ["PICKUP", "QUICK_MOVE", "SWAP", "CLONE", "THROW", "QUICK_CRAFT", "PICKUP_ALL"].findIndex(function (k) { return CT[k] === $mode; }); }
          // never let anything move: the menu items are icons. The action runs on the next server tick (closing the GUI inside the
          // click handler would make the server lock the player's own inventory container, see TRACK-M5.md)
          if (!s.closed && (mode === 0 || mode === 1) && $slotId >= 0 && $slotId < s.size && s.map && s.map[$slotId] !== undefined && !s.pending) s.pending = s.map[$slotId];
        } catch (e) { console.error("[m5-waystones] click", e); }
        // the client moved the icon itself (prediction); 1.12 shift-clicks would not be corrected: send the real contents back
        try { $player.$sendContainerToPlayer($this); } catch (e2) { }
        return IS112 ? emptyStack() : null;
      };
      else console.warn("[m5-waystones] " + kSC + " not found: the menu cannot be clicked");
    }

    // ---------- travel ----------
    function travel(s, id) {
      var p = s.player, d = data(), r = d.w[id];
      if (!r) { tell(p, "\u00a7cThat waystone no longer exists."); return false; }
      if (!creative(p) && !d.c.all && !knows(pname(p), id)) { tell(p, "\u00a7cYou have not discovered that waystone."); return false; }
      var cd = cdLeft(p); if (cd) { bar(p, "\u00a7cWaystones are recharging: " + cd + " s"); return false; }
      var gone = stillThere(r);
      if (gone === false) { delete d.w[id]; save(); tell(p, "\u00a7cThe waystone '" + r.n + "' was destroyed. Removed it from the list."); return false; }
      var cost = 0, scroll = -1;
      if (s.scroll && !creative(p)) { scroll = findScroll(p); if (scroll < 0) { tell(p, "\u00a7cYou need a Warp Scroll."); return false; } }
      else { cost = costOf(p, r); if (cost && xpLevel(p) < cost) { tell(p, "\u00a7cYou need " + cost + " XP level" + (cost > 1 ? "s" : "") + " to travel to '" + r.n + "' (you have " + xpLevel(p) + ")."); return false; } }
      var spot = standSpot(r), wp = W2(p);
      if (r.d === dimOf(p)) {
        if (G.M2 && G.M2.rememberBack) G.M2.rememberBack(wp);
        fset(p, "$fallDistance", 0);
        wp.setPositionAndUpdate(spot[0], spot[1], spot[2]);
      } else {
        if (!crossDimReady()) { tell(p, "\u00a7cTravel to another dimension is not available in this game version."); return false; }
        if (G.M2 && G.M2.rememberBack) G.M2.rememberBack(wp);
        p.__wsXfer = { dim: r.d, x: spot[0], y: spot[1], z: spot[2], yaw: fget(p, "$rotationYaw"), step: 0 };
      }
      if (scroll >= 0) { var inv = invOf(p), st = inv.$getStackInSlot(scroll); shrink(st, 1); if (stackSize(st) <= 0) inv.$setInventorySlotContents(scroll, emptyStack()); syncInv(p); }
      if (cost) addLevels(p, -cost);
      WS.cooldown[pname(p)] = Date.now();
      WS.arrivals.push({ p: p, id: id, t: 0, spot: spot, dim: r.d });
      bar(p, "\u00a7bTraveled to \u00a7f" + r.n + (cost ? " \u00a77(-" + cost + " level" + (cost > 1 ? "s" : "") + ")" : scroll >= 0 ? " \u00a77(-1 Warp Scroll)" : ""));
      return true;
    }
    function findScroll(p) {
      var inv = invOf(p), it = ref(G.__arcade.items.warp_scroll);
      var cur = fget(inv, "$currentItem"), order = [cur].concat(INV_SLOTS);
      for (var i = 0; i < order.length; i++) { var st = slotStack(inv, order[i]); if (st && stackItem(st) === it) return order[i]; }
      return -1;
    }
    // Cross-dimension travel = the vanilla dimension change (EntityPlayerMP.travelToDimension / changeDimension), started from inside the
    // player's own update (a Java call chain): it loads the target chunk with async I/O, which must not suspend inside a mod event handler.
    // The hook is re-entrant: while the TeaVM thread resumes, the same call is made again first thing (see TRACK-M5.md).
    var XFER = IS112 ? "nmep_EntityPlayerMP_changeDimension" : "nmep_EntityPlayerMP_travelToDimension";
    function crossDimReady() { return typeof H[XFER] === "function" && WS.updHooked; }
    if (isServer && !WS.updHooked) {
      var kU = "nmep_EntityPlayerMP_onUpdate", oU = H[kU];
      if (typeof oU === "function" && typeof H[XFER] === "function") {
        WS.updHooked = true;
        H[kU] = function ($this) {
          var job = $this && $this.__wsXfer;
          if (!job) return oU.apply(this, arguments);
          if (ModAPI.util.isCritical()) { // resuming a suspended dimension change: make the same call again first thing
            job.resumes = (job.resumes || 0) + 1;
            H[XFER]($this, job.dim);
            if (ModAPI.util.isCritical()) return;
            return xferDone($this, job);
          }
          if (job.running) return oU.apply(this, arguments);                   // (a nested update during the change)
          job.running = true; WS.xfer = job; job.p = $this;
          H[XFER]($this, job.dim);
          if (ModAPI.util.isCritical()) return;                                 // suspended (chunk I/O): we are called again on resume
          return xferDone($this, job);
        };
        var xferDone = function ($this, job) {
          WS.xfer = null; $this.__wsXfer = null;
          WS.stats.xfers++; WS.stats.resumes += job.resumes || 0;
          try { finishXfer($this, job); } catch (e) { console.error("[m5-waystones] after dimension change", e); }
        };
        // no portal: while our change runs, the teleporter only puts the player on the target spot
        ["nmw_Teleporter_placeInExistingPortal", "nmw_Teleporter_placeInPortal"].forEach(function (k) {
          var o = H[k]; if (typeof o !== "function") return;
          H[k] = function ($this, $entity) {
            var j = WS.xfer;
            if (!j || $entity !== j.p) return o.apply(this, arguments);
            $entity.$setLocationAndAngles(j.x, j.y, j.z, j.yaw, 0);
            fset($entity, "$motionX", 0); fset($entity, "$motionY", 0); fset($entity, "$motionZ", 0);
            return 1;
          };
        });
      } else console.warn("[m5-waystones] player update / dimension change not found: no cross-dimension travel");
    }
    function finishXfer(p, job) {
      if (dimOf(p) !== job.dim) { tell(p, "\u00a7cThe dimension change failed."); return; }
      fset(p, "$fallDistance", 0);
      W2(p).setPositionAndUpdate(job.x, job.y, job.z);
    }

    // ---------- tick: pending menu clicks + arrival checks (returns at once when there is nothing to do) ----------
    function tick() {
      if (WS.sessions.length) {
        for (var i = WS.sessions.length - 1; i >= 0; i--) {
          var s = WS.sessions[i];
          if (s.closed || !s.pending) continue;
          var act = s.pending; s.pending = null;
          try {
            if (act === "<" || act === ">") { s.page += act === ">" ? 1 : -1; s.list = entries(s.player, s); fill(s); continue; }
            var p = s.player;
            p.$closeScreen();
            travel(s, act);
          } catch (e) { console.error("[m5-waystones] menu action", e); }
        }
      }
      if (WS.arrivals.length) { // after a trip: once the target chunk is loaded, check the waystone is still there
        for (var j = WS.arrivals.length - 1; j >= 0; j--) {
          var a = WS.arrivals[j];
          if (++a.t > 400) { WS.arrivals.splice(j, 1); continue; }
          // the client simulates the player before the target chunk has arrived and lets them sink into the ground (seen in
          // headless tests after long trips): for 3 s, put a player who sank below the target spot back on it
          if (a.t <= 60 && a.spot && dimOf(a.p) === a.dim && !a.p.__wsXfer) {
            var py = fget(a.p, "$posY"), hx = fget(a.p, "$posX") - a.spot[0], hz = fget(a.p, "$posZ") - a.spot[2];
            if (py < a.spot[1] - 0.3 && hx * hx + hz * hz < 4) { fset(a.p, "$fallDistance", 0); W2(a.p).setPositionAndUpdate(a.spot[0], a.spot[1], a.spot[2]); a.pins = (a.pins || 0) + 1; }
          }
          if (a.t % 10) continue;
          var r = data().w[a.id]; if (!r) { WS.arrivals.splice(j, 1); continue; }
          if (a.checked) { if (a.t > 60) WS.arrivals.splice(j, 1); continue; }
          var ok = stillThere(r);
          if (ok === null) continue;
          a.checked = true;
          if (!ok) { delete data().w[a.id]; save(); tell(a.p, "\u00a7cThe waystone '" + r.n + "' was destroyed; removed it from the list."); }
        }
      }
    }

    // ---------- block + item ----------
    var LAST_BROKEN = {};
    function blockOver(o) { var P = BlockClass.class.prototype, r = {}; Object.keys(o).forEach(function (k) { var kk = mkey(P, "$" + k, o[k].length); if (!kk) console.warn("[m5-waystones] Block has no method " + k + "/" + o[k].length); r[(kk || "$" + k).slice(1)] = o[k]; }); return r; }
    function register() {
      attempt("waystone", function () {
        var over = {
          onBlockActivated: IS112 ? function ($world, $pos, $state, $player, $hand, $side, $hx, $hy, $hz) { return activated($world, $pos, $player); }
            : function ($world, $pos, $state, $player, $side, $hx, $hy, $hz) { return activated($world, $pos, $player); },
          onBlockPlacedBy: function ($world, $pos, $state, $placer, $stack) {
            try {
              if (isRemote($world) || !isPlayerMP($placer)) return;
              var name = ""; try { if ($stack && !isEmpty($stack) && $stack.$hasDisplayName()) name = jstr($stack.$getDisplayName()); } catch (e) { }
              var xyz = posOf($pos), id = addRec(dimOf($placer), xyz[0], xyz[1], xyz[2], name, pname($placer));
              if (!id) { tell($placer, "\u00a7cToo many waystones in this world (max " + MAXW + ")."); return; }
              discover($placer, id);
              tell($placer, "Waystone \u00a7f'" + data().w[id].n + "'\u00a7r placed. Right-click it to travel; \u00a7e/waystone name <name>\u00a7r renames it.");
            } catch (e) { console.error("[m5-waystones] placed", e); }
          },
          breakBlock: function ($world, $pos, $state) {
            try {
              if (!isServer || isRemote($world)) return;
              var xyz = posOf($pos), id = recAt(dimOfWorld($world), xyz[0], xyz[1], xyz[2]);
              if (id) { LAST_BROKEN[xyz.join(",")] = data().w[id].n; delete data().w[id]; save(); }
            } catch (e) { console.error("[m5-waystones] break", e); }
          }
        };
        // survival harvest: drop the waystone WITH its name (the record is already gone, see breakBlock)
        over.harvestBlock = IS112 ? function ($world, $player, $pos, $state, $te, $tool) { harvested($world, $pos); } : function ($world, $player, $pos, $state, $te) { harvested($world, $pos); };
        plainBlock("waystone", "rock", { hard: 3.0, res: 2000.0, snd: "stone", tab: TABS.tabTransport, light: 0.35 }, blockOver(over));
      });
      attempt("warp_scroll", function () {
        var o = {};
        if (IS112) o.onItemRightClick = function ($world, $player, $hand) { var st = heldItem($player, $hand); try { if (!isRemote($world)) scrollUse($player); } catch (e) { console.error("[m5-waystones] scroll", e); } return actionResult(st); };
        else o.onItemRightClick = function ($stack, $world, $player) { try { if (!isRemote($world)) scrollUse($player); } catch (e) { console.error("[m5-waystones] scroll", e); } return $stack; };
        o.addInformation = function ($stack, $x, $list, $adv) { try { $list.$add(S("\u00a77Right-click: travel to a discovered waystone")); } catch (e) { } };
        var it = plainItem("warp_scroll", TABS.tabTransport, itemOver(o), false);
        it.$maxStackSize = 16;
      });
      attempt("fixup", function () { fixupBlockIds(["waystone"]); });
      setNames({ "tile.waystone.name": "Waystone", "item.warp_scroll.name": "Warp Scroll" });
      console.log("[m5-waystones] registered");
    }
    function harvested($world, $pos) {
      try {
        if (!isServer || isRemote($world)) return;
        var xyz = posOf($pos), k = xyz.join(","), name = LAST_BROKEN[k]; delete LAST_BROKEN[k];
        var st = mkStack(ItemClass.staticMethods.getItemFromBlock.method(ref(G.__arcade.blocks.waystone)), 1, 0);
        if (name && !/^Waystone \d+$/.test(name)) st.$setStackDisplayName(S(name));
        BlockClass.staticMethods.spawnAsEntity.method($world, $pos, st);
      } catch (e) { console.error("[m5-waystones] harvest drop", e); }
    }
    function activated($world, $pos, $player) {
      if (isRemote($world)) return 1;
      try {
        var xyz = posOf($pos), dim = dimOf($player), id = recAt(dim, xyz[0], xyz[1], xyz[2]);
        if (!id) id = addRec(dim, xyz[0], xyz[1], xyz[2], "", ""); // placed by /setblock, a structure, an older save ...
        if (!id) { tell($player, "\u00a7cToo many waystones in this world (max " + MAXW + ")."); return 1; }
        if (discover($player, id)) tell($player, "Discovered \u00a7f'" + data().w[id].n + "'\u00a7r!");
        openMenu($player, id, false);
      } catch (e) { console.error("[m5-waystones] activate", e); }
      return 1;
    }
    function scrollUse(p) {
      var d = data(), pn = pname(p), n = Object.keys(d.w).filter(function (id) { return d.c.all || creative(p) || knows(pn, id); }).length;
      if (!n) { tell(p, "\u00a77You have not discovered any waystone yet."); return; }
      openMenu(p, null, true);
    }
    function recipes() {
      var K = recipeKit(), A = G.__arcade, n = 0;
      if (A.blocks.waystone) attempt("waystone recipe", function () { K.shaped(A.blocks.waystone, 1, ["BBB", "BEB", "OOO"], { B: { i: VB(IS112 ? "STONEBRICK" : "stonebrick"), m: 0 }, E: VI("ender_pearl"), O: VB("obsidian") }); n++; });
      if (A.items.warp_scroll) attempt("scroll recipe", function () { K.shapeless(A.items.warp_scroll, 2, [VI("paper"), VI("paper"), VI("ender_pearl"), VI("redstone")]); n++; });
      console.log("[m5-waystones] registered " + n + " recipes");
    }

    // ---------- commands (/modhelp via the M2 runtime) ----------
    function nearest(p, maxD) {
      var d = data(), best = null, bd = maxD * maxD, me = dimOf(p), x = fget(p, "$posX"), y = fget(p, "$posY"), z = fget(p, "$posZ");
      Object.keys(d.w).forEach(function (id) { var r = d.w[id]; if (r.d !== me) return; var dd = Math.pow(r.x + 0.5 - x, 2) + Math.pow(r.y + 0.5 - y, 2) + Math.pow(r.z + 0.5 - z, 2); if (dd <= bd) { bd = dd; best = id; } });
      return best;
    }
    function byName(p, name, onlyKnown) {
      var d = data(), want = clean(name).toLowerCase(), pn = pname(p), hit = null;
      Object.keys(d.w).forEach(function (id) { if (hit) return; if (onlyKnown && !knows(pn, id)) return; if (d.w[id].n.toLowerCase() === want) hit = id; });
      return hit;
    }
    function commands() {
      var M2 = G.M2; if (!M2 || !M2.cmd) { console.warn("[m5-waystones] M2 runtime missing: no /waystone command"); return; }
      var ID = "m5-waystones";
      var HELP = [["/waystone [list]", "the waystones you have discovered"], ["/waystone name <name>", "rename the waystone next to you (owner / op)"],
        ["/waystone forget <name>", "remove one from your list"], ["/waystone config [xp on|off] [cooldown <s>] [all on|off]", "settings of this world (op on LAN)"],
        ["right-click a waystone", "discover it + open the travel menu"], ["Warp Scroll", "right-click: the travel menu anywhere, 1 scroll per trip"],
        ["crafting", "Waystone = 5 stone bricks + ender pearl + 3 obsidian (BBB / BEB / OOO); 2 Warp Scrolls = 2 paper + ender pearl + redstone"]];
      M2.addHelp(ID, "Waystones", HELP);
      M2.cmd(ID, ["waystone", "waystones"], { player: true, tab: function (a, sender) {
        if (a.length <= 1) return ["list", "name", "forget", "config", "help"];
        if (a[0] === "forget") { var d = data(); return Object.keys(d.w).map(function (id) { return d.w[id].n; }); }
        if (a[0] === "config") return ["xp", "cooldown", "all"];
        return [];
      } }, function (sender, a, pw) {
        var p = pw.getRef ? pw.getRef() : pw, sub = (a[0] || "list").toLowerCase(), d = data(), pn = pname(p), rest = a.slice(1).join(" ");
        if (sub === "list") {
          var ids = Object.keys(d.w).filter(function (id) { return d.c.all || knows(pn, id); });
          if (!ids.length) return tell(p, "You have not discovered any waystone yet. " + (Object.keys(d.w).length ? Object.keys(d.w).length + " exist in this world." : "Craft one: 5 stone bricks + ender pearl + 3 obsidian."));
          tell(p, ids.length + " waystone" + (ids.length > 1 ? "s" : "") + ":");
          ids.forEach(function (id) { var r = d.w[id]; chat(p, " \u00a7f" + r.n + " \u00a77" + r.x + " " + r.y + " " + r.z + " (" + dimName(r.d) + ")" + (r.d === dimOf(p) ? ", " + Math.round(dist(p, r)) + " blocks" : "")); });
          return;
        }
        if (sub === "help") { HELP.forEach(function (l) { chat(p, "\u00a7e" + l[0] + " \u00a77- " + l[1]); }); return; }
        if (sub === "name" || sub === "rename") {
          var nn = clean(rest);
          if (!nn) return tell(p, "\u00a7cUsage: /waystone name <name>  (stand next to the waystone, max " + MAXNAME + " characters)");
          var id = nearest(p, 6);
          if (!id) return tell(p, "\u00a7cNo waystone within 6 blocks.");
          var r = d.w[id];
          if (r.o && r.o !== pn && !M2.canConfig(sender)) return tell(p, "\u00a7cOnly " + r.o + " (or an op) can rename this waystone.");
          var old = r.n; r.n = nn; save();
          return tell(p, "Renamed '" + old + "' to \u00a7f'" + nn + "'\u00a7r.");
        }
        if (sub === "forget") {
          var fid = byName(p, rest, true);
          if (!fid) return tell(p, "\u00a7cYou do not know a waystone named '" + clean(rest) + "'.");
          d.p[pn] = (d.p[pn] || []).filter(function (x) { return x !== fid; }); save();
          return tell(p, "Forgot '" + d.w[fid].n + "'.");
        }
        if (sub === "config") {
          var c = d.c;
          if (a.length < 3) return tell(p, "XP cost " + (c.xp ? "\u00a7aon" : "\u00a7coff") + "\u00a7r, cooldown " + c.cd + " s, all waystones known to everyone " + (c.all ? "\u00a7aon" : "\u00a7coff") + "\u00a7r. Change: /waystone config xp on|off | cooldown <0-600> | all on|off");
          if (M2.denyConfig(sender)) return;
          var key = a[1].toLowerCase(), v = a[2];
          if (key === "xp" || key === "all") { var b = M2.onoff(v, c[key]); if (b === null) return tell(p, "\u00a7cUse on or off."); c[key] = b; }
          else if (key === "cooldown" || key === "cd") { var sec = parseInt(v, 10); if (!(sec >= 0 && sec <= 600)) return tell(p, "\u00a7cCooldown must be 0-600 seconds."); c.cd = sec; }
          else return tell(p, "\u00a7cUnknown setting '" + key + "' (xp, cooldown, all).");
          save(); return tell(p, "Saved: " + key + " = " + c[key === "cooldown" ? "cd" : key]);
        }
        tell(p, "\u00a7cUsage: /waystone [list] | name <name> | forget <name> | config | help");
      });
      M2.tick("m5-waystones", tick);
      M2.onReset("m5-waystones", function () { DATA.d = null; DATA.srv = null; WS.sessions.length = 0; WS.cooldown = {}; WS.arrivals.length = 0; WS.xfer = null; });
    }
    defineMod("m5-waystones", [], function () { register(); recipes(); if (isServer) attempt("waystone commands", commands); });
    M5.wsData = data; M5.wsOpen = openMenu; M5.wsTravel = travel;
    return true;
  }
  // ---- M2 common server runtime v5 (runs ONLY inside the integrated-server worker; self-contained; idempotent) ----
// v5 (track GAMEPLAY, stage6): per-world stores (v4 keyed every store "world|id" because the worker starts before a world
// exists -> warps/settings leaked between worlds), one cached IndexedDB connection (v4 opened a new one on every flush),
// time-budgeted block jobs, cached reflection, raw fast paths for block reads, entity queries by bounding box,
// session reset when the world changes, shared /modhelp registry, server-side tab completion for mod commands.
function M2Common() {
  var G = globalThis;
  if (G.M2 && G.M2.ver >= 5) return;
  var H = ModAPI.hooks.methods;
  var M2 = G.M2 = G.M2 || {};
  M2.ver = 5;
  // ---------- version layer (EaglercraftX 1.8.8 vs the moddable Eaglercraft 1.12.2 build) ----------
  var V12 = M2.is12 = !!ModAPI.is_1_12;
  var CLS = {};
  M2.cls = function (n) { if (!(n in CLS)) { try { CLS[n] = ModAPI.reflect.getClassById(n) || null; } catch (e) { CLS[n] = null; } } return CLS[n]; };
  M2.isA = function (n, raw) { var c = M2.cls(n); return !!(c && raw && c.instanceOf(raw)); };
  M2.N = {
    harvest: V12 ? "nmsm_PlayerInteractionManager_tryHarvestBlock" : "nmsm_ItemInWorldManager_tryHarvestBlock",
    chat: V12 ? "net.minecraft.util.text.TextComponentString" : "net.minecraft.util.ChatComponentText",
    blockPos: V12 ? "net.minecraft.util.math.BlockPos" : "net.minecraft.util.BlockPos",
    aabb: V12 ? "net.minecraft.util.math.AxisAlignedBB" : "net.minecraft.util.AxisAlignedBB",
    entWorld: V12 ? "$world" : "$worldObj",
    iimWorld: "$theWorld",
    iimPlayer: "$thisPlayerMP",
    iimOfPlayer: V12 ? "$interactionManager" : "$theItemInWorldManager",
    attr: function (n) { // movementSpeed / maxHealth -> MOVEMENT_SPEED / MAX_HEALTH on 1.12
      var sv = M2.cls("net.minecraft.entity.SharedMonsterAttributes").staticVariables;
      return V12 ? sv[n.replace(/([A-Z])/g, "_$1").toUpperCase()] : sv[n];
    }
  };
  M2.setFlySpeed = function (cap, v) { if (V12) cap.flySpeed = v; else cap.setFlySpeed(v); }; // setFlySpeed is stripped from the 1.12 build
  M2.invSlots = V12 ? 41 : 40; // 36 main + 4 armor (+ 1 off-hand on 1.12)
  var EMPTY_ = null;
  M2.EMPTY = function () { // what an empty inventory slot holds: null on 1.8, ItemStack.EMPTY on 1.12
    if (!V12) return null;
    if (!EMPTY_) EMPTY_ = M2.cls("net.minecraft.item.ItemStack").staticVariables.field_190927_a;
    return EMPTY_;
  };
  M2.empty = function (st) { // true for null / ItemStack.EMPTY / 0-sized stacks
    if (!st) return true;
    var r = st.getRef ? st.getRef() : st;
    if (!r) return true;
    if (V12) { if (r === M2.EMPTY() || r.$stackSize <= 0 || r.$field_190928_g) return true; }
    return false;
  };
  M2.heldItem = function (p) { var st = null; try { st = p.inventory.getCurrentItem(); } catch (e) { } return M2.empty(st) ? null : st; };
  M2.biomeName = function (W, pos) {
    if (V12) { var b = W.getBiome(pos); return M2.js(b.getBiomeName()); }
    return M2.js(W.getBiomeGenForCoords(pos).biomeName);
  };
  M2.prefix = "\u00a7b[Arcade] \u00a7r";
  M2.onOther = M2.onOther || {}; // id -> fn(name, args, ev) called for commands that are not ours (vanilla /tp etc.)
  M2.cmds = M2.cmds || {};       // name -> {fn, opts, owner}
  M2.ticks = M2.ticks || {};     // id -> fn
  M2.chain = M2.chain || {};     // hooked method -> {orig,list}
  M2.stores = M2.stores || {};   // "<world>|<id>" -> slot
  M2.handles = M2.handles || {}; // id -> store handle
  M2.help = M2.help || {};       // owner -> {title, lines:[[usage, text]]}
  M2.resets = M2.resets || {};   // id -> fn() called when the server/world changes (drop session state)
  M2.tickCount = M2.tickCount || 0;
  M2.errs = M2.errs || {};

  // ---------- string / reply ----------
  M2.js = function (s) { return ModAPI.util.ustr(s && s.getRef ? s.getRef() : s); };
  var CCT = null;
  M2.text = function (msg) {
    CCT = CCT || M2.cls(M2.N.chat).constructors[0];
    return CCT(ModAPI.util.str(String(msg)));
  };
  M2.say = function (target, msg) { try { target.addChatMessage(M2.text(msg)); } catch (e) { console.error("[M2] say", e); } };
  M2.reply = function (sender, msg, bad) { M2.say(sender, M2.prefix + (bad ? "\u00a7c" : "\u00a7a") + msg); };
  M2.usage = function (sender, u) { M2.say(sender, M2.prefix + "\u00a7cUsage: \u00a7e" + u); };
  var NAMES = typeof WeakMap === "function" ? new WeakMap() : null;
  M2.pname = function (p) {
    try {
      var r = p.getRef ? p.getRef() : p, n = NAMES && NAMES.get(r);
      if (n) return n;
      n = M2.js((p.getRef ? p : ModAPI.util.wrap(r)).getName());
      if (NAMES && n) NAMES.set(r, n);
      return n;
    } catch (e) { return "?"; }
  };
  M2.log = function (a, b) { try { console.log("[M2]", a, b === undefined ? "" : b); } catch (e) { } };
  M2.onoff = function (v, cur) { v = String(v || "").toLowerCase(); return (v === "on" || v === "true" || v === "1" || v === "yes") ? true : (v === "off" || v === "false" || v === "0" || v === "no") ? false : v === "toggle" ? !cur : null; };

  // ---------- players / world ----------
  M2.server = function () { try { var s = ModAPI.server; return s && s.getRef ? s : null; } catch (e) { return null; } };
  M2.players = function () {
    var out = [];
    try {
      var S = ModAPI.server, l = (V12 ? S.playerList : S.serverConfigManager).playerEntityList;
      for (var i = 0, n = l.size(); i < n; i++) out.push(l.get(i));
    } catch (e) { }
    return out;
  };
  var PT = -1, PL = null;
  M2.tickPlayers = function () { // cached once per server tick (for tick handlers)
    if (PT !== M2.tickCount || !PL) { PL = M2.players(); PT = M2.tickCount; }
    return PL;
  };
  M2.worldOf = function (p) { return V12 ? p.getServerWorld() : p.getServerForPlayer(); };
  M2.alive = function (p) { try { return !!p.isEntityAlive(); } catch (e) { try { return p.getHealth() > 0; } catch (e2) { return false; } } };
  // world key = save folder name (unique per world; the display name is not)
  var WK = null, WKsrv = null;
  M2.worldKey = function () {
    var S = M2.server();
    if (!S) return null;
    var raw = S.getRef();
    if (raw === WKsrv && WK) return WK;
    var name = null;
    try {
      var ws = S.worldServers || S.worlds, w0 = ws && ws[0];
      var sh = w0 && (w0.getRef ? w0 : ModAPI.util.wrap(w0)).getSaveHandler().getRef();
      if (sh) { var k = M2.propOf(sh, "$saveDirectoryName"); if (k && sh[k]) name = ModAPI.util.ustr(sh[k]); }
    } catch (e) { }
    if (!name) {
      try { var k2 = Object.keys(raw).find(function (x) { return /^\$worldName/.test(x); }); if (k2 && raw[k2]) name = ModAPI.util.ustr(raw[k2]); } catch (e) { }
    }
    if (!name) return null; // not ready yet (do not cache)
    WK = name; WKsrv = raw;
    return WK;
  };
  M2.allowed = function (sender) {
    try { var ok = sender.canCommandSenderUseCommand(2, ModAPI.util.str("")); return ok === undefined ? true : !!ok; } catch (e) { return true; }
  };
  // world-wide mod settings: anyone in singleplayer, only ops/cheats when other players are online (LAN)
  M2.canConfig = function (sender) { return M2.allowed(sender) || M2.players().length <= 1; };
  M2.denyConfig = function (sender) { if (M2.canConfig(sender)) return false; M2.reply(sender, "Only an op / the host (cheats) can change this setting while others are online.", true); return true; };
  M2.prop = function (obj, name) { return ModAPI.util.getNearestProperty(obj, name); };
  var PROPS = {};
  M2.propOf = function (raw, name) { // getNearestProperty, cached per class
    var c = raw && raw.constructor, key = ((c && c.name) || "?") + "|" + name, k = PROPS[key];
    if (k === undefined || !(k in raw)) { k = PROPS[key] = ModAPI.util.getNearestProperty(raw, name); }
    return k;
  };
  M2.gameRule = function (W, name) { // boolean game rule (keepInventory ...)
    try { return !!H.nmw_GameRules_getBoolean(H.nmw_World_getGameRules(W.getRef ? W.getRef() : W), ModAPI.util.str(name)); } catch (e) { return false; }
  };

  // ---------- blocks ----------
  var BPc = M2.cls(M2.N.blockPos).constructors.find(function (x) { return x.length === 3; });
  M2.bp = function (x, y, z) { return BPc(x | 0, y | 0, z | 0); };
  M2.getState = function (W, x, y, z) { return W.getBlockState(M2.bp(x, y, z)); };
  M2.bid = function (st) { return ModAPI.util.getIdFromBlock(st.getBlock().getRef()); };
  M2.meta = function (st) { return st.getBlock().getMetaFromState(st.getRef()); };
  // raw fast path (no proxies): block id at x,y,z.  Callers must have checked M2.loaded for that chunk.
  var GBS = H.nmw_World_getBlockState, GID = ModAPI.util.getIdFromBlock, FAST = true;
  M2.idAt = function (W, x, y, z) {
    var wr = W.getRef ? W.getRef() : W;
    if (FAST) {
      var st;
      try { st = GBS(wr, BPc(x | 0, y | 0, z | 0)); } catch (e) { st = undefined; if (typeof GBS !== "function") { FAST = false; console.warn("[M2] fast block read unavailable", e); } }
      if (FAST) return st ? GID(st.$getBlock()) : -1; // no state = the chunk was not loaded (callers check M2.loaded first)
    }
    return M2.bid(M2.getState(ModAPI.util.wrap(wr), x, y, z));
  };
  M2.rawState = function (W, x, y, z) { var wr = W.getRef ? W.getRef() : W; return GBS(wr, BPc(x | 0, y | 0, z | 0)); };
  // Is the chunk at block x,z loaded? MUST be a pure in-memory check: on 1.12 World.getChunkFromBlockCoordsIfLoaded calls
  // ChunkProviderServer.isChunkGeneratedAt (reads the region storage = async I/O) and then LOADS the chunk; a suspension
  // like that inside mod JavaScript corrupts the server thread ("Invalid recorded state") and the world hangs.
  // ChunkProviderServer.chunkExists only looks at the loaded-chunk map on both versions.
  var GCL = H.nmw_World_getChunkFromBlockCoordsIfLoaded, CPE = H.nmwg_ChunkProviderServer_chunkExists, CPK = null;
  M2.loaded = function (W, x, z) {
    var wr = W.getRef ? W.getRef() : W;
    try {
      if (typeof CPE === "function") {
        var cp = wr[CPK || (CPK = M2.propOf(wr, "$chunkProvider"))];
        if (cp && cp.$id2ChunkMap !== undefined) return !!CPE(cp, x >> 4, z >> 4);
      }
      if (!V12) return GCL(wr, BPc(x | 0, 64, z | 0)) != null; // 1.8: chunkExists + provideChunk, memory only
      return false; // 1.12 without a safe check: treat as unloaded rather than risk a hang
    } catch (e) { return false; }
  };
  // per-call chunk cache: var ok = M2.loadedCache(); ok(W, x, z)
  M2.loadedCache = function () {
    var c = {};
    return function (W, x, z) { var k = (x >> 4) + "," + (z >> 4); var v = c[k]; if (v === undefined) v = c[k] = M2.loaded(W, x, z); return v; };
  };
  var STATES = {};
  M2.mkState = function (id, meta) {
    var b = ModAPI.util.wrap(ModAPI.util.getBlockById(id));
    return meta ? b.getStateFromMeta(meta | 0) : b.getDefaultState();
  };
  M2.stateRef = function (id, meta) { var k = id + ":" + (meta | 0); return STATES[k] || (STATES[k] = M2.mkState(id, meta).getRef()); };
  M2.setState = function (W, x, y, z, stRef, flags) { return W.setBlockState(M2.bp(x, y, z), stRef, flags === undefined ? 2 : flags); };
  M2.nameToBlock = function (tok) { // "stone", "minecraft:stone", "stone:2", "35:14", "wool#14" -> {id, meta} | null
    tok = String(tok || "").toLowerCase().replace(/^minecraft:/, "");
    var meta = 0, m = tok.match(/^(.+?)[:#](\d+)$/);
    if (m) { tok = m[1]; meta = parseInt(m[2], 10); }
    if (!tok || meta < 0 || meta > 15) return null;
    var id = -1;
    if (/^\d+$/.test(tok)) id = parseInt(tok, 10);
    else {
      var b = null;
      try { b = ModAPI.blocks[tok]; } catch (e) { }
      if (!b) { var alias = { wood: "planks", grassblock: "grass", grass_block: "grass" }; if (alias[tok]) try { b = ModAPI.blocks[alias[tok]]; } catch (e) { } }
      if (!b || !b.getRef) return null;
      id = GID(b.getRef());
    }
    if (!(id >= 0 && id < 4096)) return null;
    try { var blk = ModAPI.util.getBlockById(id); if (!blk) return null; if (id !== 0 && GID(blk.getRef ? blk.getRef() : blk) !== id) return null; } catch (e) { return null; }
    return { id: id, meta: meta };
  };

  // ---------- entities ----------
  var AABBc = null, CLSOBJ = {}, GEW = null;
  // raw entities of class n (e.g. "net.minecraft.entity.item.EntityItem") inside the box around x,y,z (chunk-local lookup, not a full scan)
  M2.entitiesNear = function (W, n, x, y, z, r, ry) {
    var wr = W.getRef ? W.getRef() : W, out = [];
    AABBc = AABBc || M2.cls(M2.N.aabb).constructors.find(function (c) { return c.length === 6; });
    var co = CLSOBJ[n] || (CLSOBJ[n] = ModAPI.util.asClass(M2.cls(n).class));
    ry = ry === undefined ? r : ry;
    if (!GEW) { // the (World, Class, AABB) overload: "...AABB" on 1.8, "...AABB0" on 1.12 (the other one takes a filter)
      GEW = ["nmw_World_getEntitiesWithinAABB", "nmw_World_getEntitiesWithinAABB0"].filter(function (n) { return typeof H[n] === "function" && H[n].length === 3; })[0] || (V12 ? "nmw_World_getEntitiesWithinAABB0" : "nmw_World_getEntitiesWithinAABB");
    }
    var l = H[GEW](wr, co, AABBc(x - r, y - ry, z - r, x + r, y + ry, z + r));
    for (var i = 0, s = l.$size(); i < s; i++) out.push(l.$get(i));
    return out;
  };

  // ---------- items ----------
  var ISc = null;
  M2.stack = function (itemName, count, meta) {
    ISc = ISc || M2.cls("net.minecraft.item.ItemStack").constructors; // index 5 = (Item, count, meta) on both versions
    var it = ModAPI.items[itemName];
    if (!it) { var b = ModAPI.blocks[itemName]; if (b) it = ModAPI.util.getItemFromBlock(b.getRef ? b.getRef() : b); }
    if (!it) return null;
    var ref = it.getRef ? it.getRef() : it;
    return ISc[5](ref, count || 1, meta || 0);
  };
  M2.give = function (p, stackRef) {
    var wst = ModAPI.util.wrap(stackRef);
    p.inventory.addItemStackToInventory(stackRef);
    if (wst.stackSize > 0 && !M2.empty(wst)) { try { p.entityDropItem(stackRef, 0.5); } catch (e) { } }
  };
  M2.syncInv = function (p) { try { p.inventoryContainer.detectAndSendChanges(); } catch (e) { } };

  // ---------- commands + /modhelp registry ----------
  // M2.cmd(owner, name(s), {player:true, cheats:false, skip:fn, tab:fn(args, sender)->[strings], help:[usage, text]}, fn(sender, args, p, name))
  M2.cmd = function (owner, names, opts, fn) {
    names = Array.isArray(names) ? names : [names];
    opts = opts || {};
    names.forEach(function (n, i) {
      var e = { fn: fn, opts: opts, owner: owner, alias: i > 0 }, old = M2.cmds[n];
      // two mods may offer the same name (m2-fly answers /fly and /speed only without the Chat Commands pack):
      // the entry without a skip() condition wins, the other one is kept as fallback
      if (old && old.owner !== owner) { if (opts.skip && !old.opts.skip) { old.fallback = e; return; } e.fallback = old; }
      M2.cmds[n] = e;
    });
    if (opts.help) M2.addHelp(owner, null, Array.isArray(opts.help[0]) ? opts.help : [opts.help]);
  };
  M2.addHelp = function (owner, title, lines) {
    var h = M2.help[owner] || (M2.help[owner] = { title: title || owner, lines: [] });
    if (title) h.title = title;
    (lines || []).forEach(function (l) { var i = h.lines.findIndex(function (x) { return x[0] === l[0]; }); if (i >= 0) h.lines[i] = l; else h.lines.push(l); });
  };
  M2.cmd("m2", ["modhelp", "arcadehelp"], { player: false, tab: function (a) { return a.length <= 1 ? Object.keys(M2.help) : []; } }, function (sender, a) {
    var ids = Object.keys(M2.help).sort(), want = (a[0] || "").toLowerCase();
    if (want) {
      var hit = ids.filter(function (k) { return k.indexOf(want) >= 0 || M2.help[k].title.toLowerCase().indexOf(want) >= 0; });
      if (!hit.length) return M2.reply(sender, "No mod matches '" + want + "'. Loaded: " + ids.join(", "), true);
      ids = hit;
    }
    M2.say(sender, "\u00a7b\u00a7l== Arcade mod commands ==\u00a7r \u00a77" + (want ? "(" + want + ")" : "(/modhelp <mod> shows one mod)"));
    ids.forEach(function (k) {
      var h = M2.help[k];
      if (!want && ids.length > 4) { // compact: one line per mod
        var cmds = []; h.lines.forEach(function (l) { (l[0].match(/\/[a-z0-9\-]+/g) || []).forEach(function (c) { if (cmds.indexOf(c) < 0) cmds.push(c); }); });
        M2.say(sender, "\u00a76" + h.title + ": \u00a7e" + cmds.join(" "));
      } else {
        M2.say(sender, "\u00a76" + h.title + ":");
        h.lines.forEach(function (l) { M2.say(sender, "  \u00a7e" + l[0] + " \u00a77- " + l[1]); });
      }
    });
    if (!want && ids.length > 4) M2.say(sender, "\u00a77Type \u00a7f/modhelp <mod>\u00a77 (e.g. /modhelp warps) for details. Client commands are listed by the client mods themselves (/hud ...).");
  });
  if (!M2.cmdInstalled) {
    M2.cmdInstalled = true;
    ModAPI.addEventListener("processcommand", function (ev) {
      var raw = String(ev.command || "").trim();
      if (raw.charAt(0) === "/") raw = raw.slice(1);
      var parts = raw.split(/\s+/).filter(function (x) { return x !== ""; });
      var name = (parts.shift() || "").toLowerCase();
      var c = Object.prototype.hasOwnProperty.call(M2.cmds, name) ? M2.cmds[name] : null;
      if (!c) { for (var ok in M2.onOther) { try { M2.onOther[ok](name, parts, ev); } catch (e) { } } return; }
      while (c && c.opts.skip && c.opts.skip()) c = c.fallback; // let another mod / vanilla handle it
      if (!c) return;
      ev.preventDefault = true;
      var sender = ev.sender;
      try {
        if (c.opts.cheats && !M2.allowed(sender)) return M2.reply(sender, "You do not have permission to use /" + name + " (needs cheats / op).", true);
        var p = null;
        if (c.opts.player !== false) {
          try { p = sender.getCommandSenderEntity(); } catch (e) { }
          if (!p || !p.getRef || !M2.isA("net.minecraft.entity.player.EntityPlayerMP", p.getRef())) return M2.reply(sender, "/" + name + " can only be used by a player.", true);
        }
        c.fn(sender, parts, p, name);
      } catch (e) {
        console.error("[M2] command /" + name + " failed", e);
        try { M2.reply(sender, "/" + name + " failed: " + (e && e.message), true); } catch (e2) { }
      }
    });
  }
  // ---------- tab completion for mod commands (server side: merged into the vanilla answer packet) ----------
  M2.completions = function (text, sender) { // text = what the player typed ("/war", "/warp s", "/veinminer ")
    if (!text || text.charAt(0) !== "/") return [];
    var body = text.slice(1), sp = body.indexOf(" ");
    if (sp < 0) {
      var pre = body.toLowerCase();
      return Object.keys(M2.cmds).filter(function (n) { var c = M2.cmds[n]; return n.indexOf(pre) === 0 && !(c.opts.skip && c.opts.skip()); }).sort().map(function (n) { return "/" + n; });
    }
    var name = body.slice(0, sp).toLowerCase(), c = Object.prototype.hasOwnProperty.call(M2.cmds, name) ? M2.cmds[name] : null;
    if (!c || !c.opts.tab || (c.opts.skip && c.opts.skip())) return [];
    var args = body.slice(sp + 1).split(" "), last = (args[args.length - 1] || "").toLowerCase(), opts = [];
    try { opts = c.opts.tab(args, sender) || []; } catch (e) { }
    return opts.map(String).filter(function (o) { return o.toLowerCase().indexOf(last) === 0; });
  };
  if (!M2.tabInstalled) {
    M2.tabInstalled = true;
    try {
      var TAB = V12 ? "nmnpc_CPacketTabComplete_processPacket" : "nmnpc_C14PacketTabComplete_processPacket";
      var SENDP = "nmn_NetHandlerPlayServer_sendPacket";
      var SPK = V12 ? "net.minecraft.network.play.server.SPacketTabComplete" : "net.minecraft.network.play.server.S3APacketTabComplete";
      var otab = H[TAB], osend = H[SENDP], pending = null;
      if (typeof otab === "function" && typeof osend === "function") {
        H[TAB] = function (pkt, handler) {
          if (ModAPI.util.isCritical()) return otab.apply(this, arguments);
          var text = null;
          try { text = ModAPI.util.ustr(pkt[M2.propOf(pkt, "$message")]); } catch (e) { }
          pending = text ? { text: text, handler: handler } : null;
          try { return otab.apply(this, arguments); } finally { pending = null; }
        };
        H[SENDP] = function (handler, pkt) {
          if (pending && pending.handler === handler && pkt && M2.isA(SPK, pkt)) {
            try {
              var pl = null; try { pl = ModAPI.util.wrap(handler[M2.propOf(handler, "$playerEntity")]); } catch (e) { }
              var add = M2.completions(pending.text, pl);
              if (add.length) {
                var k = M2.propOf(pkt, "$matches"), old = pkt[k], have = {}, merged = [];
                var od = old && old.data ? old.data : [];
                for (var i = 0; i < od.length; i++) { var s = ModAPI.util.ustr(od[i]); if (!have[s]) { have[s] = 1; merged.push(s); } }
                add.forEach(function (s) { if (!have[s]) { have[s] = 1; merged.push(s); } });
                merged.sort();
                pkt[k] = ModAPI.array.object("java.lang.String", merged.map(function (s) { return ModAPI.util.str(s); }));
              }
            } catch (e) { console.error("[M2] tab", e); }
          }
          return osend.apply(this, arguments);
        };
      }
    } catch (e) { console.error("[M2] tab completion hook", e); }
  }

  // ---------- ticks ----------
  M2.tick = function (id, fn) { M2.ticks[id] = fn; M2.errs[id] = 0; };
  M2.untick = function (id) { delete M2.ticks[id]; };
  M2.onReset = function (id, fn) { M2.resets[id] = fn; };
  M2.jobs = M2.jobs || [];
  M2.breakJobs = M2.breakJobs || [];
  var lastSrv = null;
  function resetSession(why) {
    M2.jobs.length = 0; M2.breakJobs.length = 0; M2.breaking = false; PL = null; M2.lastPos = {};
    for (var id in M2.resets) { try { M2.resets[id](why); } catch (e) { console.error("[M2] reset " + id, e); } }
    for (var t in M2.ticks) if (/^tmp:/.test(t)) delete M2.ticks[t];
  }
  if (!M2.tickInstalled) {
    M2.tickInstalled = true;
    ModAPI.addEventListener("tick", function () {
      if (ModAPI.util.isCritical()) return;
      var S = null; try { S = ModAPI.server; S = S && S.getRef ? S.getRef() : null; } catch (e) { }
      if (S !== lastSrv) { if (lastSrv) resetSession("server changed"); lastSrv = S; WK = null; try { M2.preload(); } catch (e) { } }
      M2.tickCount++;
      for (var id in M2.ticks) {
        if (M2.errs[id] > 20) continue;
        try { M2.ticks[id](M2.tickCount); } catch (e) { M2.errs[id]++; console.error("[M2] tick " + id, e); }
      }
    });
    try { ModAPI.addEventListener("serverstop", function () { try { M2.flushAll(); } catch (e) { } }); } catch (e) { }
  }

  // ---------- method hook chain (several mods can hook the same method) ----------
  M2.around = function (name, id, fn) { // fn(call, args) ; call([newArgs]) runs the rest of the chain
    var c = M2.chain[name];
    if (!c) {
      var orig = H[name];
      if (typeof orig !== "function") { console.error("[M2] hook target missing: " + name); return false; }
      c = M2.chain[name] = { orig: orig, list: [] };
      H[name] = function () {
        var self = this, args = arguments, i = 0, list = c.list;
        if (!list.length || ModAPI.util.isCritical()) return c.orig.apply(self, args);
        function next(a) {
          var cur = a || args;
          var h = list[i++];
          if (!h) return c.orig.apply(self, cur);
          return h.fn(function (b) { return next(b || cur); }, cur);
        }
        return next();
      };
    }
    var ex = c.list.findIndex(function (h) { return h.id === id; });
    if (ex >= 0) c.list[ex].fn = fn; else c.list.push({ id: id, fn: fn });
    return true;
  };

  // ---------- persistence: IndexedDB inside the worker (ONE cached connection), per world, memory cache ----------
  var DB = "arcade_m2", STORE = "kv", dbConn = null, dbWait = null;
  function idb(cb) {
    if (dbConn) { try { cb(dbConn); return; } catch (e) { dbConn = null; } }
    if (dbWait) { dbWait.push(cb); return; }
    dbWait = [cb];
    try {
      var req = indexedDB.open(DB, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
      req.onsuccess = function () {
        dbConn = req.result;
        dbConn.onversionchange = function () { try { dbConn.close(); } catch (e) { } dbConn = null; };
        dbConn.onclose = function () { dbConn = null; };
        var w = dbWait; dbWait = null;
        w.forEach(function (f) { try { f(dbConn); } catch (e) { console.error("[M2] idb", e); } });
      };
      req.onerror = function () { dbWait = null; console.warn("[M2] indexedDB unavailable, data will not persist"); };
    } catch (e) { dbWait = null; console.warn("[M2] indexedDB unavailable"); }
  }
  M2.idb = idb;
  function plain(o) { return o && typeof o === "object" && !Array.isArray(o); }
  function mergeLoaded(cur, loaded, def) { // cur wins where it differs from the default; nested maps are merged
    for (var k in loaded) {
      if (!(k in cur)) { cur[k] = loaded[k]; continue; }
      if (plain(cur[k]) && plain(loaded[k])) { mergeLoaded(cur[k], loaded[k], plain(def) ? def[k] : undefined); continue; }
      if (plain(def) && k in def && JSON.stringify(cur[k]) === JSON.stringify(def[k])) cur[k] = loaded[k];
    }
  }
  M2.preload = function () { for (var id in M2.handles) slotFor(M2.handles[id]); }; // start the IndexedDB reads as soon as a world runs
  function slotFor(h) {
    var wk = M2.worldKey();
    var key = (wk || "\u0000nowhere") + "|" + h.id;
    var s = M2.stores[key];
    if (s) return s;
    s = M2.stores[key] = { key: key, data: JSON.parse(JSON.stringify(h.defaults)), ready: !wk, dirty: false };
    if (!wk) return s; // no world yet: in-memory only
    idb(function (db) {
      var r = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
      r.onsuccess = function () {
        var found = r.result;
        var apply = function (txt, migrated) {
          if (txt) {
            try {
              var d = typeof txt === "string" ? JSON.parse(txt) : txt;
              if (!s.dirty) { for (var k in d) s.data[k] = d[k]; }
              else mergeLoaded(s.data, d, h.defaults); // changed before the load finished: keep those changes
              if (migrated) s.dirty = true;
            } catch (e) { }
          }
          s.ready = true;
        };
        if (found || !h.legacy) return apply(found, false);
        // one-time migration from the v4 key (v4 stored everything under "world|<id>", shared by all worlds)
        var r2 = db.transaction(STORE, "readonly").objectStore(STORE).get("world|" + h.id);
        // legacy "copy": settings, copied into every world; legacy "move": world-bound data (warps, stats...), taken by the first world opened
        r2.onsuccess = function () {
          apply(r2.result, !!r2.result);
          if (r2.result && h.legacy === "move") { try { db.transaction(STORE, "readwrite").objectStore(STORE).delete("world|" + h.id); } catch (e) { } }
        };
        r2.onerror = function () { s.ready = true; };
      };
      r.onerror = function () { s.ready = true; };
    });
    return s;
  }
  // M2.store("warps", {warps:{}}, {legacy:false}) -> handle; handle.data always belongs to the CURRENT world
  M2.store = function (id, defaults, opts) {
    var h = M2.handles[id];
    if (h) return h;
    h = M2.handles[id] = { id: id, defaults: defaults || {}, legacy: opts && opts.legacy ? opts.legacy : false };
    Object.defineProperty(h, "data", { get: function () { return slotFor(h).data; } });
    Object.defineProperty(h, "ready", { get: function () { return slotFor(h).ready; } });
    Object.defineProperty(h, "key", { get: function () { return slotFor(h).key; } });
    h.save = function () { slotFor(h).dirty = true; };
    return h;
  };
  function flush(s) {
    if (!s.dirty || !s.ready || s.key.charAt(0) === "\u0000") return;
    s.dirty = false;
    var snap = JSON.stringify(s.data);
    idb(function (db) { try { db.transaction(STORE, "readwrite").objectStore(STORE).put(snap, s.key); } catch (e) { s.dirty = true; dbConn = null; } });
  }
  M2.flushAll = function () { for (var k in M2.stores) flush(M2.stores[k]); };
  M2.tick("m2:storeflush", function (t) { if (t % 40 === 0) M2.flushAll(); });

  // ---------- batched block-change jobs: time-budgeted (M2.jobMs per tick), loaded chunks only ----------
  // job: {W (wrapped world), list: [{x,y,z,id,meta} or {x,y,z,st:rawState}], record:bool, filter(e,j), onDone(j)}
  M2.jobMs = 12;
  M2.queueSet = function (job) { job.i = 0; job.undo = job.record ? [] : null; job.changed = 0; job.skipped = 0; M2.jobs.push(job); return job; };
  M2.tick("m2:jobs", function () {
    if (!M2.jobs.length) return;
    var t0 = Date.now(), n = 0;
    while (M2.jobs.length) {
      var j = M2.jobs[0], ok = M2.loadedCache(), wr = j.W.getRef();
      while (j.i < j.list.length) {
        if ((++n & 31) === 0 && Date.now() - t0 >= M2.jobMs) return;
        var e = j.list[j.i++];
        try {
          if (!ok(wr, e.x, e.z)) { j.skipped++; continue; }
          if (j.filter && !j.filter(e, j)) continue;
          var pos = BPc(e.x, e.y, e.z);
          if (j.undo) j.undo.push({ x: e.x, y: e.y, z: e.z, st: GBS(wr, pos) });
          j.W.setBlockState(pos, e.st || M2.stateRef(e.id, e.meta), 2);
          j.changed++;
        } catch (err) { console.error("[M2] job set", err); }
      }
      M2.jobs.shift();
      try { if (j.onDone) j.onDone(j); } catch (e3) { console.error("[M2] job done", e3); }
    }
  });
  M2.busy = function (sender) { if (M2.jobs.length) { M2.reply(sender, "Another block job is still running (" + Math.round(100 * M2.jobs[0].i / Math.max(1, M2.jobs[0].list.length)) + "%), wait a moment.", true); return true; } return false; };

  // ---------- chain-breaking jobs (veinminer / timber): harvest via the vanilla path so tools wear and drops spawn ----------
  M2.breaking = false;     // true while we harvest on behalf of a job (so our own hooks ignore it)
  M2.breakPerTick = 8;
  M2.queueBreak = function (job) { job.i = 0; job.broken = 0; M2.breakJobs.push(job); };
  M2.tick("m2:breakjobs", function () {
    if (!M2.breakJobs.length) return;
    var left = M2.breakPerTick;
    while (left > 0 && M2.breakJobs.length) {
      var j = M2.breakJobs[0], stop = false;
      if (j.player && !M2.alive(j.player)) stop = true;
      while (!stop && j.i < j.list.length && left > 0) {
        var e = j.list[j.i++];
        try {
          if (!M2.loaded(j.W, e.x, e.z)) continue;
          if (M2.idAt(j.W, e.x, e.y, e.z) !== e.id) continue;
          left--;
          if (j.ok && !j.ok(j)) { stop = true; break; }
          M2.breaking = true;
          try {
            if (e.destroy) H.nmw_World_destroyBlock(j.W.getRef(), M2.bp(e.x, e.y, e.z), 1);
            else { H[M2.N.harvest](j.iim, M2.bp(e.x, e.y, e.z)); }
            j.broken++;
          } finally { M2.breaking = false; }
        } catch (err) { M2.breaking = false; console.error("[M2] break job", err); stop = true; break; }
      }
      if (stop || j.i >= j.list.length) { M2.breakJobs.shift(); try { if (j.onDone) j.onDone(j); } catch (e3) { console.error("[M2] break done", e3); } }
    }
  });
  // 26-neighbour flood fill over blocks accepted by match(id) (loaded chunks only), capped
  M2.flood = function (W, x0, y0, z0, match, cap, maxDist) {
    var seen = {}, out = [], q = [[x0, y0, z0]], qi = 0, ok = M2.loadedCache(), wr = W.getRef ? W.getRef() : W;
    seen[x0 + "," + y0 + "," + z0] = 1;
    while (qi < q.length && out.length < cap) {
      var c = q[qi++];
      for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) for (var dz = -1; dz <= 1; dz++) {
        if (!dx && !dy && !dz) continue;
        var x = c[0] + dx, y = c[1] + dy, z = c[2] + dz;
        if (y < 0 || y > 255) continue;
        if (maxDist && (Math.abs(x - x0) > maxDist || Math.abs(z - z0) > maxDist || Math.abs(y - y0) > maxDist)) continue;
        var k = x + "," + y + "," + z;
        if (seen[k]) continue; seen[k] = 1;
        if (!ok(wr, x, z)) continue;
        var id = M2.idAt(wr, x, y, z);
        if (match(id)) { out.push({ x: x, y: y, z: z, id: id }); q.push([x, y, z]); if (out.length >= cap) return out; }
      }
    }
    return out;
  };

  // teleport + "back" bookkeeping
  M2.lastPos = M2.lastPos || {};
  M2.rememberBack = function (p) {
    try { M2.lastPos[M2.pname(p)] = { x: p.posX, y: p.posY, z: p.posZ, yaw: p.rotationYaw, pitch: p.rotationPitch, dim: p.dimension }; } catch (e) { }
  };
  M2.teleport = function (p, x, y, z) { M2.rememberBack(p); p.fallDistance = 0; p.setPositionAndUpdate(x, y, z); };
  // find a standing spot (feet y) near (x,z): 2 free blocks above a solid block, scanning down from startY
  var NOSOLID = { 0: 1, 8: 1, 9: 1, 10: 1, 11: 1, 31: 1, 32: 1, 37: 1, 38: 1, 39: 1, 40: 1, 50: 1, 51: 1, 55: 1, 59: 1, 78: 1, 106: 1, 175: 1, 18: 0 };
  M2.safeY = function (W, x, z, startY, minY) {
    if (!M2.loaded(W, x, z)) return null;
    for (var y = Math.min(254, startY); y >= (minY || 1); y--) {
      var a = M2.idAt(W, x, y, z), b = M2.idAt(W, x, y + 1, z), g = M2.idAt(W, x, y - 1, z);
      if ((a === 0 || NOSOLID[a] === 1 && a !== 10 && a !== 11 && a !== 8 && a !== 9) && (b === 0 || NOSOLID[b] === 1 && b !== 10 && b !== 11) && !NOSOLID[g] && g !== 18) return y;
    }
    return null;
  };
  // action bar message (above the hotbar) instead of chat spam; falls back to chat
  var ABc = null, ABtype = null;
  M2.actionBar = function (p, msg) {
    try {
      var raw = p.getRef(), h = raw[M2.propOf(raw, V12 ? "$connection" : "$playerNetServerHandler")];
      if (!ABc) {
        var C = M2.cls(V12 ? "net.minecraft.network.play.server.SPacketChat" : "net.minecraft.network.play.server.S02PacketChat");
        ABc = C.constructors.find(function (c) { return c.length === 2; });
        if (V12) ABtype = M2.cls("net.minecraft.util.text.ChatType").staticVariables.GAME_INFO;
      }
      var comp = M2.text(msg); comp = comp && comp.getRef ? comp.getRef() : comp;
      H.nmn_NetHandlerPlayServer_sendPacket(h, ABc(comp, V12 ? ABtype : 2));
    } catch (e) { M2.say(p, msg); }
  };
  // server tick time meter (MSPT) for /lag and /ping
  M2.perf = M2.perf || { ema: 0, ring: [], max: 0 };
  if (!M2.perfInstalled && typeof H.nms_MinecraftServer_tick === "function") {
    M2.perfInstalled = true;
    var otick = H.nms_MinecraftServer_tick, NOW = (typeof performance !== "undefined" && performance.now) ? function () { return performance.now(); } : Date.now;
    H.nms_MinecraftServer_tick = function () {
      var t0 = NOW(), r = otick.apply(this, arguments);
      if (ModAPI.util.isCritical()) return r; // the tick suspended (async I/O): do not touch anything
      var d = NOW() - t0, P = M2.perf;
      P.ema = P.ema ? P.ema * 0.95 + d * 0.05 : d;
      P.ring.push(d); if (P.ring.length > 200) P.ring.shift();
      return r;
    };
  }
  M2.cmd("m2", ["lag", "mspt", "tps"], { player: false, help: ["/lag", "server tick time (MSPT), TPS, entities and running mod jobs"] }, function (sender) {
    var P = M2.perf, a = P.ring.slice(), mx = 0, s = 0;
    a.forEach(function (v) { s += v; if (v > mx) mx = v; });
    var avg = a.length ? s / a.length : 0, ents = "?";
    try { var p = sender.getCommandSenderEntity(); var W = p && p.getRef && M2.isA("net.minecraft.entity.player.EntityPlayerMP", p.getRef()) ? M2.worldOf(p) : null; if (W) ents = W.loadedEntityList.size(); } catch (e) { }
    var col = avg < 30 ? "\u00a7a" : avg < 50 ? "\u00a7e" : "\u00a7c";
    M2.reply(sender, "Server tick: " + col + avg.toFixed(1) + " ms\u00a7a avg, max " + mx.toFixed(0) + " ms (last " + a.length + " ticks) = " + Math.min(20, 1000 / Math.max(50, avg)).toFixed(1) + " TPS. Entities here: " + ents + ". Mod jobs: " + M2.jobs.length + " block, " + M2.breakJobs.length + " break.");
  });
  M2.addHelp("m2", "Arcade (core)", [["/modhelp [mod]", "list the commands of every loaded Arcade mod"]]);
  M2.fmtTime = function (sec) {
    sec = Math.max(0, Math.round(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + "h " : "") + (m ? m + "m " : "") + (h ? "" : s + "s");
  };
  M2.log("common runtime v" + M2.ver + " installed");
}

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
        if (!ids.length) { if (!C.hasServer) { ev.preventDefault = true; ModAPI.displayToChat({ msg: "\u00a7cNo client mod matches '" + want + "'." }); } return; }
        var show = function () {
          ModAPI.displayToChat({ msg: "\u00a7b\u00a7l== Client-side commands ==" });
          ids.forEach(function (k) {
            var h = C.help[k];
            ModAPI.displayToChat({ msg: "\u00a76" + h.title + ": " + h.lines.map(function (l) { return "\u00a7e" + l[0] + " \u00a77" + l[1]; }).join("\u00a78 | ") });
          });
        };
        if (!C.hasServer) { ev.preventDefault = true; show(); } // nobody on the server answers /modhelp
        else setTimeout(show, 450); // after the server's list
      } catch (e) { }
    });
  }
  if (!C.tabHooked) {
    C.tabHooked = true;
    try { // add client-side commands to the server's tab-completion answer (only for "/word" without a space)
      var H = ModAPI.hooks.methods, PN = ModAPI.is_1_12 ? "nmnps_SPacketTabComplete_processPacket" : "nmnps_S3APacketTabComplete_processPacket", o = H[PN];
      if (typeof o === "function") H[PN] = function (pkt) {
        try {
          var s = ModAPI.mc.getRef().$currentScreen, k = s && Object.keys(s).find(function (x) { return /^\$inputField/.test(x); });
          var f = k && s[k], tk = f && Object.keys(f).find(function (x) { return /^\$text\d*$/.test(x); });
          var txt = tk ? ModAPI.util.ustr(f[tk]) : "";
          if (/^\/[a-z0-9\-]*$/i.test(txt)) {
            var mine = [];
            Object.keys(C.help).forEach(function (id) { C.help[id].lines.forEach(function (l) { (l[0].match(/^\/[a-z0-9\-]+/) || []).forEach(function (c) { if (c.indexOf(txt.toLowerCase()) === 0 && mine.indexOf(c) < 0) mine.push(c); }); }); });
            if (mine.length) {
              var mk = Object.keys(pkt).find(function (x) { return /^\$matches/.test(x); }), old = pkt[mk], have = [];
              if (old && old.data) for (var i = 0; i < old.data.length; i++) have.push(ModAPI.util.ustr(old.data[i]));
              mine.forEach(function (c) { if (have.indexOf(c) < 0) have.push(c); });
              have.sort();
              pkt[mk] = ModAPI.array.object("java.lang.String", have.map(function (x) { return ModAPI.util.str(x); }));
            }
          }
        } catch (e) { }
        return o.apply(this, arguments);
      };
    } catch (e) { }
  }
  if (hasServer) C.hasServer = true;
  C.mods[owner] = true;
  if (lines && lines.length) C.help[owner] = { title: title, lines: lines };
  return C;
}

  try { M2Client("m5-waystones", "Waystones", null, true); } catch (e) { }
  try { ModAPI.dedicatedServer.appendCode(M2Common); ModAPI.dedicatedServer.appendCode(M5WaystonesRegister); M5WaystonesRegister(); } catch (e) { console.error("[m5-waystones] registration failed", e); return; }

  // ---------- textures (canvas fallbacks; tex/m5-waystones/*.png override them) ----------
  function stoneBricks(px, r, x, y) { // mossy-free stone brick pattern
    var n = (r() - 0.5) * 16, row = Math.floor(y / 4), off = row % 2 ? 4 : 0, mortar = (y % 4 === 3) || ((x + off) % 8 === 7);
    return mortar ? [70 + n * 0.3, 70 + n * 0.3, 76 + n * 0.3] : [128 + n, 128 + n, 134 + n];
  }
  function side(px, r) {
    for (var y = 0; y < 16; y++) for (var x = 0; x < 16; x++) {
      var c = stoneBricks(px, r, x, y);
      var rune = (x >= 6 && x <= 9 && y >= 3 && y <= 12) && ((x === 7 || x === 8) && (y === 3 || y === 7 || y === 12) || (y >= 4 && y <= 11 && (x === 6 || x === 9) && y % 2 === 0) || ((x === 7 || x === 8) && (y === 9 || y === 10)));
      if (x >= 5 && x <= 10 && y >= 2 && y <= 13) c = [58 + c[0] * 0.2, 54 + c[1] * 0.2, 72 + c[2] * 0.2];
      if (rune) c = [90, 230, 230];
      px(x, y, c[0], c[1], c[2]);
    }
  }
  function top(px, r) {
    for (var y = 0; y < 16; y++) for (var x = 0; x < 16; x++) {
      var c = stoneBricks(px, r, x, y), dx = x - 7.5, dy = y - 7.5, d = Math.sqrt(dx * dx + dy * dy);
      if (d < 5.5) c = [60, 56, 76];
      if (d < 3.2) c = [70, 200, 210];
      if (d < 1.8) c = [190, 255, 250];
      if (x === 0 || y === 0 || x === 15 || y === 15) c = [80, 80, 88];
      px(x, y, c[0], c[1], c[2]);
    }
  }
  function scroll(px, r) {
    var rows = ["................", "................", "...XXXXXXXXXX...", "..XWWWWWWWWWWX..", "..XLLLLLLLLLLX..", "...XPPPPPPPPX...", "...XPPPCCPPPX...", "...XPPCAACPPX...", "...XPPCAACPPX...", "...XPPPCCPPPX...", "...XPPPPPPPPX...", "..XLLLLLLLLLLX..", "..XWWWWWWWWWWX..", "...XXXXXXXXXX...", "................", "................"];
    TX.ART(px, rows, { X: [96, 70, 40], W: [150, 110, 64], L: [205, 180, 130], P: [238, 226, 190], C: [40, 150, 150], A: [120, 250, 240] }, 0, 0);
  }
  var E = [
    { kind: "tex", path: "textures/blocks/waystone_side.png", id: "waystone", file: "waystone_side.png", paint: side },
    { kind: "tex", path: "textures/blocks/waystone_top.png", id: "waystone", file: "waystone_top.png", paint: top },
    { kind: "item", id: "warp_scroll", name: "Warp Scroll", file: "warp_scroll.png", paint: scroll }
  ];
  try { ModAPI.meta.icon(ArcadeCommon.tex("m5-waystones/icon", side)); } catch (e) { }
  ArcadeCommon.onSink(async function () {
    TX.listen("m5-waystones", ["warp_scroll"], ["waystone"]);
    await TX.stage("m5-waystones", E);
    await TX.blockJson("waystone", "Waystone", { parent: "block/cube_column", textures: { end: "blocks/waystone_top", side: "blocks/waystone_side" } });
  });
})();
