/* Arcade Campus Hub: world-converter.js - World Converter page (Minecraft/tools/world-converter.html).
 * Reads the worlds of every Eaglercraft client from this origin's IndexedDB (or an uploaded .zip / .epk), converts them in a
 * Web Worker (world-converter-worker.js + world-converter-core.js) and writes the result as a NEW world into the target
 * client's storage. Export writes a vanilla Java (Anvil) .zip. The source world is only ever read, never written.
 * Per-world mod lists live in localStorage "achMods.v3" (.worlds[folder] = {ids, display}) and are copied to the new world. */
(function () {
  "use strict";
  var WC = window.WorldsCore;
  var $ = function (id) { return document.getElementById(id); };
  var DB188 = "_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_8_8_worlds";
  var DB112 = "_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_12_2_";
  var DB152 = "_net_lax1dude_eaglercraft_sp_VirtualFilesystem_1_5_2_OFFLINE";
  /* the old 1.12.2 and 1.12.2-fixed clients use the SAME database and world folders on one origin */
  var CL = {
    "188": { key: "188", store: "188", label: "1.8.8", long: "Minecraft 1.8.8 (mods)", page: "../1.8.8/index.html", db: DB188, dbRe: /^_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_8_8_worlds$/, prefix: "worlds/", list: "worlds_list.txt", mods: true, epk: "epk/world188", gv: "1.8.8" },
    "112": { key: "112", store: "112", label: "1.12.2 fixed", tab: "1.12.2", long: "Minecraft 1.12.2 fixed (mods)", page: "../1.12.2-fixed/index.html", db: DB112, dbRe: /^_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_12_2_$/, prefix: "eaglercraft/worlds/", list: "worlds_list.txt", mods: true, epk: "epk/world188", gv: "1.12.2" },
    "112o": { key: "112o", store: "112", label: "1.12.2 old", long: "the old Minecraft 1.12.2 (no mods)", page: "../1.12.2/index.html", db: DB112, dbRe: /^_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_12_2_$/, prefix: "eaglercraft/worlds/", list: "worlds_list.txt", mods: false, epk: "epk/world188", gv: "1.12.2" },
    "152": { key: "152", store: "152", label: "1.5.2", long: "Minecraft 1.5.2", page: "../1.5.2/index.html", db: DB152, dbRe: /^_net_lax1dude_eaglercraft_sp_VirtualFilesystem_1_5_2_/, prefix: "worlds/", list: "worlds.txt", mods: false, epk: "epk/world152", gv: "1.5.2" }
  };
  var SRC_TABS = ["188", "112", "152", "file"], DST_TABS = ["188", "112", "112o", "152"];
  var SRC_NOTES = {
    "188": "Worlds saved by Minecraft 1.8.8 in this browser.",
    "112": "Worlds saved by Minecraft 1.12.2. The old 1.12.2 and 1.12.2 fixed share one world list, so worlds from both are here.",
    "152": "Worlds saved by Minecraft 1.5.2 in this browser.",
    "file": "Import a world from a file, e.g. one you exported on another device or site."
  };
  var NOTES = {
    "188": "1.8.8 with Arcade mods. Blocks added after 1.8 (concrete, shulker boxes, magma, purpur...) become the closest 1.8 block.",
    "112": "1.12.2 fixed with Arcade mods. Everything from 1.8.8 and 1.5.2 exists here and mod blocks keep working.",
    "112o": "The old 1.12.2 has no mods: Arcade mod blocks and items become the closest vanilla ones. It shares its world list with 1.12.2 fixed.",
    "152": "1.5.2 has no mods and fewer blocks: newer blocks (granite/diorite/andesite, prismarine, slime, red sandstone, mod blocks...) become the closest 1.5.2 block."
  };
  var state = { srcTab: "188", world: null, dst: "112", worlds: {}, manifest: null, busy: false, last: null };

  /* ------------------------------------------------------------------ IndexedDB */
  var dbNames = null;
  function listDbs() {
    if (dbNames) return Promise.resolve(dbNames);
    var p = indexedDB.databases ? indexedDB.databases().then(function (l) { return (l || []).map(function (d) { return d.name; }); }, function () { return null; }) : Promise.resolve(null);
    return p.then(function (l) { dbNames = l; return l; });
  }
  function dbNameFor(cl) {
    return listDbs().then(function (l) {
      if (!l) return cl.db;
      var m = l.filter(function (n) { return cl.dbRe.test(n); });
      return m.length ? m.sort(function (a, b) { return (b === cl.db) - (a === cl.db); })[0] : cl.db;
    });
  }
  /* create=false: never creates a database that does not exist yet (aborts the upgrade) */
  function openDb(name, create) {
    return new Promise(function (res, rej) {
      var fresh = false, q;
      try { q = indexedDB.open(name); } catch (e) { rej(e); return; }
      q.onupgradeneeded = function () {
        fresh = true;
        if (!create) { try { q.transaction.abort(); } catch (e) {} return; }
        if (!q.result.objectStoreNames.contains("filesystem")) q.result.createObjectStore("filesystem", { keyPath: ["path"] });
      };
      q.onsuccess = function () {
        var db = q.result;
        if (!db.objectStoreNames.contains("filesystem")) { db.close(); res(null); return; }
        db.onversionchange = function () { try { db.close(); } catch (e) {} };
        res(db);
      };
      q.onerror = function (e) { if (fresh && !create) { try { e.preventDefault(); } catch (x) {} res(null); } else rej(q.error); };
      q.onblocked = function () { rej(new Error("The game's storage is busy. Close the game tabs and try again.")); };
    });
  }
  function rq(r) { return new Promise(function (res, rej) { r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }
  function keyPath(k) { return Array.isArray(k) ? k[0] : k; }
  function toU8(d) { if (!d) return new Uint8Array(0); if (d instanceof Uint8Array) return d; if (d instanceof ArrayBuffer) return new Uint8Array(d); if (ArrayBuffer.isView(d)) return new Uint8Array(d.buffer, d.byteOffset, d.byteLength); return new Uint8Array(0); }
  function getMany(db, paths) {
    return new Promise(function (res, rej) {
      var tx = db.transaction("filesystem", "readonly"), os = tx.objectStore("filesystem"), out = new Array(paths.length);
      paths.forEach(function (p, i) { var r = os.get([p]); r.onsuccess = function () { out[i] = r.result ? toU8(r.result.data) : null; }; });
      tx.oncomplete = function () { res(out); };
      tx.onerror = tx.onabort = function () { rej(tx.error || new Error("read failed")); };
    });
  }
  function putMany(db, recs) {
    return new Promise(function (res, rej) {
      var tx = db.transaction("filesystem", "readwrite"), os = tx.objectStore("filesystem");
      recs.forEach(function (r) { os.put({ path: r.path, data: r.data }); });
      tx.oncomplete = function () { res(); };
      tx.onerror = tx.onabort = function () { rej(tx.error || new Error("write failed (storage full?)")); };
    });
  }
  /* only used to clean up a half-written NEW world after a failed conversion (never a source world) */
  function deletePrefix(db, prefix) {
    return new Promise(function (res) {
      var tx = db.transaction("filesystem", "readwrite"), os = tx.objectStore("filesystem");
      var r = os.openCursor(IDBKeyRange.bound([prefix], [prefix + "\uffff"]));
      r.onsuccess = function () { var c = r.result; if (c) { c.delete(); c.continue(); } };
      tx.oncomplete = tx.onerror = tx.onabort = function () { res(); };
    });
  }
  function allKeys(db) { return rq(db.transaction("filesystem").objectStore("filesystem").getAllKeys()).then(function (ks) { return ks.map(keyPath).filter(function (p) { return typeof p === "string"; }); }); }

  /* ------------------------------------------------------------------ mods (localStorage, shared by 1.8.8 and 1.12.2 fixed) */
  function modState() { try { return JSON.parse(localStorage.getItem("achMods.v3") || "{}") || {}; } catch (e) { return {}; } }
  function worldModIds(folder) {
    var s = modState(), w = s.worlds && Object.prototype.hasOwnProperty.call(s.worlds, folder) ? s.worlds[folder] : null;
    return { ids: (w && Array.isArray(w.ids) ? w.ids : (Array.isArray(s.defaults) ? s.defaults : [])).filter(function (x) { return typeof x === "string"; }), own: !!w };
  }
  function loadManifest() {
    if (state.manifest) return Promise.resolve(state.manifest);
    return fetch("../mods/mods.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
      .then(function (m) { state.manifest = m && Array.isArray(m.mods) ? m : { mods: [] }; return state.manifest; });
  }
  /* ids + their dependencies, keeping only mods that exist for that game version */
  function resolveMods(ids, gameVer) {
    var by = {}; (state.manifest ? state.manifest.mods : []).forEach(function (m) { if (m && m.id) by[m.id] = m; });
    var seen = {}, out = [];
    function visit(id, d) {
      if (seen[id] || d > 40) return; var m = by[id];
      if (m && Array.isArray(m.versions) && m.versions.length && m.versions.indexOf(gameVer) < 0) return;
      seen[id] = 1; (m && Array.isArray(m.needs) ? m.needs : []).forEach(function (n) { visit(n, d + 1); });
      out.push(id);
    }
    ids.forEach(function (id) { visit(id, 0); });
    return out;
  }
  function modTitle(id) { var m = state.manifest && state.manifest.mods.filter(function (x) { return x.id === id; })[0]; return m && m.name ? m.name : id; }

  /* ------------------------------------------------------------------ world list */
  function parseLevel(u8) { return WC.maybeGunzip(u8).then(function (b) { return WC.nbtRead(b).tag; }); }
  function levelInfo(tag) {
    var d = tag.v.Data ? tag.v.Data.v : {}, N = WC.num, S = WC.sv;
    var gr = d.GameRules ? d.GameRules.v : {};
    return { name: S(d.LevelName, ""), last: N(d.LastPlayed, 0), mode: N(d.GameType, 0), cheats: N(d.allowCommands, 0), hardcore: N(d.hardcore, 0),
      gen: S(d.generatorName, "default"), genOpts: S(d.generatorOptions, ""), legacy: gr.arcadeLegacyMods ? S(gr.arcadeLegacyMods, "") : null, fam: WC.detectLevel(tag) };
  }
  function scanWorlds(store) {
    var cl = CL[store];
    return dbNameFor(cl).then(function (name) { return openDb(name, false).then(function (db) { return { db: db, name: name }; }); }).then(function (o) {
      if (!o.db) return [];
      var db = o.db;
      return allKeys(db).then(function (keys) {
        var folders = {};
        keys.forEach(function (p) {
          if (p.indexOf(cl.prefix) !== 0) return;
          var rest = p.slice(cl.prefix.length), i = rest.indexOf("/"); if (i <= 0) return;
          var f = rest.slice(0, i), rel = rest.slice(i + 1);
          var w = folders[f] || (folders[f] = { folder: f, files: 0, chunks: 0, dims: {}, hasLevel: false });
          w.files++;
          if (rel === "level.dat") w.hasLevel = true;
          var m = /^level(-?\d+)\/[0-9A-Fa-f]{12}\.dat$/.exec(rel);
          if (m) { w.chunks++; w.dims[m[1]] = 1; }
        });
        var list = Object.keys(folders).map(function (k) { return folders[k]; }).filter(function (w) { return w.hasLevel; });
        return getMany(db, list.map(function (w) { return cl.prefix + w.folder + "/level.dat"; })).then(function (datas) {
          return Promise.all(list.map(function (w, i) {
            return parseLevel(datas[i]).then(function (t) { w.info = levelInfo(t); }, function () { w.info = { name: w.folder, last: 0, broken: true }; });
          }));
        }).then(function () {
          db.close();
          list.forEach(function (w) { w.cl = store; w.dbName = o.name; });
          list.sort(function (a, b) { return (b.info.last || 0) - (a.info.last || 0); });
          return list;
        });
      });
    }).catch(function (e) { console.warn("[world-converter] scan", store, e); return []; });
  }
  function sizeOf(w) {
    var cl = CL[w.cl];
    return openDb(w.dbName, false).then(function (db) {
      if (!db) return 0;
      return new Promise(function (res) {
        var tx = db.transaction("filesystem"), r = tx.objectStore("filesystem").openCursor(IDBKeyRange.bound([cl.prefix + w.folder + "/"], [cl.prefix + w.folder + "/\uffff"])), n = 0;
        r.onsuccess = function () { var c = r.result; if (c) { var d = c.value && c.value.data; n += d ? (d.byteLength || 0) : 0; c.continue(); } };
        tx.oncomplete = function () { db.close(); res(n); };
        tx.onerror = function () { db.close(); res(0); };
      });
    });
  }

  /* ------------------------------------------------------------------ UI helpers */
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(label, cls) { var b = el("button", "b" + (cls ? " " + cls : "")); b.type = "button"; b.appendChild(el("span", "lb t", label)); return b; }
  function fmtSize(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }
  function fmtDate(ms) { if (!ms) return "never played"; try { var d = new Date(ms); return d.toLocaleDateString() + " " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; } }
  var MODES = ["Survival", "Creative", "Adventure", "Spectator"];
  function status(msg, cls) { var s = $("status"); s.textContent = msg || ""; s.className = "t msg c" + (cls ? " " + cls : ""); }
  function progress(f) { $("bar").hidden = f == null; $("barFill").style.width = Math.round(Math.max(0, Math.min(1, f || 0)) * 100) + "%"; }
  function famLabel(f) { return f === "152" ? "1.5.2" : f === "112" ? "1.12.2" : "1.8.8"; }

  function renderTabs() {
    var st = $("srcTabs"); st.textContent = "";
    SRC_TABS.forEach(function (k) {
      var b = btn(k === "file" ? "From file" : (CL[k].tab || CL[k].label));
      b.setAttribute("role", "tab"); b.setAttribute("aria-selected", state.srcTab === k ? "true" : "false"); b.dataset.k = k;
      b.addEventListener("click", function () { if (state.busy) return; state.pickedTab = true; state.srcTab = k; state.world = null; renderTabs(); renderList(); updateGo(); });
      st.appendChild(b);
    });
    var dt = $("dstTabs"); dt.textContent = "";
    DST_TABS.forEach(function (k) {
      var b = btn(CL[k].label);
      b.setAttribute("role", "tab"); b.setAttribute("aria-selected", state.dst === k ? "true" : "false"); b.dataset.k = k;
      b.addEventListener("click", function () { if (state.busy) return; state.dst = k; renderTabs(); suggestName(); updateGo(); });
      dt.appendChild(b);
    });
    $("srcNote").textContent = SRC_NOTES[state.srcTab];
    $("dstNote").textContent = NOTES[state.dst];
    $("optModsRow").style.display = state.dst === "188" ? "" : "none";
    $("uploadBox").hidden = state.srcTab !== "file";
    $("worldList").hidden = state.srcTab === "file";
  }
  function renderList() {
    var box = $("worldList"); box.textContent = "";
    if (state.srcTab === "file") return;
    var list = state.worlds[state.srcTab];
    if (!list) { box.appendChild(el("p", "t dim empty", "Loading worlds...")); return; }
    if (!list.length) {
      box.appendChild(el("p", "t dim empty wrap", "No saved worlds of " + CL[state.srcTab].long + " in this browser. Play it once and create a world, or import a file."));
      return;
    }
    list.forEach(function (w) {
      var b = el("button", "w"); b.type = "button"; b.setAttribute("role", "option");
      b.setAttribute("aria-selected", state.world === w ? "true" : "false");
      var i = w.info || {};
      b.appendChild(el("span", "t n", i.name || w.folder));
      b.appendChild(el("span", "t m", w.folder + " (" + fmtDate(i.last) + ")"));
      var bits = [];
      if (!i.broken) { bits.push(i.hardcore ? "Hardcore" : (MODES[i.mode] || "Survival")); if (i.cheats) bits.push("Cheats"); if (i.gen === "flat") bits.push(/achs_skyblock/.test(i.genOpts) ? "Skyblock" : /achs_oneblock/.test(i.genOpts) ? "OneBlock" : "Superflat"); }
      else bits.push("level.dat unreadable");
      bits.push(w.chunks + " chunks");
      if (w.dims && (w.dims["-1"] || w.dims["1"])) bits.push((w.dims["-1"] ? "Nether" : "") + (w.dims["-1"] && w.dims["1"] ? " + " : "") + (w.dims["1"] ? "End" : ""));
      var x = el("span", "t m", bits.join(", ") + (w.size != null ? ", " + fmtSize(w.size) : ""));
      b.appendChild(x);
      if (CL[w.cl].mods) { var mi = worldModIds(w.folder); if (mi.ids.length) b.appendChild(el("span", "t x", mi.ids.length + " mod" + (mi.ids.length > 1 ? "s" : "") + ": " + mi.ids.map(modTitle).join(", "))); }
      b.addEventListener("click", function () { if (state.busy) return; state.world = w; renderList(); suggestName(); updateGo(); });
      box.appendChild(b);
      if (w.size == null && !w.sizing) { w.sizing = true; sizeOf(w).then(function (n) { w.size = n; x.textContent = bits.concat([fmtSize(n)]).join(", "); }); }
    });
  }
  function srcFam() { var w = state.world; if (!w) return null; return w.upload ? w.upload.fam : w.cl; }
  function suggestName() {
    var w = state.world, inp = $("nameIn");
    if (!w) { checkName(); return; }
    var base = (w.info && w.info.name) || w.folder || "World";
    base = base.replace(/\s*\((1\.\d+\.\d+( fixed| old)?)\)\s*$/, "");
    if (!inp.dataset.touched || !inp.value) inp.value = (base + " (" + CL[state.dst].label + ")").slice(0, 60);
    checkName();
  }
  function sanitizeFolder(name) {
    var f = String(name || "World").replace(/[\/\n\r\t\u0000\f`?*\\<>|":.]/g, "_").trim() || "World";
    if (/^(CON|COM|PRN|AUX|CLOCK\$|NUL|COM\d|LPT\d)$/i.test(f)) f = "_" + f + "_";
    return f;
  }
  /* a world of that name (folder or display name) already in the target version -> refuse */
  function nameTaken(name, dstKey) {
    var list = state.worlds[CL[dstKey].store] || [], f = sanitizeFolder(name).toLowerCase(), n = String(name).trim().toLowerCase();
    return list.some(function (w) { return w.folder.toLowerCase() === f || ((w.info && w.info.name) || "").trim().toLowerCase() === n; });
  }
  function checkName() {
    var v = ($("nameIn").value || "").trim(), msg = "";
    if (!v) msg = "Give the new world a name.";
    else if (nameTaken(v, state.dst)) msg = "There is already a world called \"" + v + "\" in " + CL[state.dst].label + ". Pick another name (the converter never overwrites a world).";
    $("nameMsg").textContent = msg;
    return !msg;
  }
  function updateGo() {
    var ok = !!state.world && !state.busy && checkName();
    $("convertBtn").disabled = !ok;
    $("exportBtn").disabled = !state.world || state.busy || !!state.world.upload;
    $("exportBox").style.display = state.srcTab === "file" ? "none" : "";
  }

  /* ------------------------------------------------------------------ worker */
  function Job() {
    this.w = new Worker("world-converter-worker.js"); this.n = 0; this.cb = {};
    var self = this;
    this.w.onmessage = function (ev) { var m = ev.data, c = self.cb[m.id]; delete self.cb[m.id]; if (c) { if (m.ok) c[0](m); else c[1](new Error(m.error)); } };
    this.w.onerror = function (e) { Object.keys(self.cb).forEach(function (k) { self.cb[k][1](new Error("worker: " + (e.message || "failed"))); }); self.cb = {}; };
  }
  Job.prototype.call = function (msg, transfer) {
    var self = this, id = ++this.n; msg.id = id;
    return new Promise(function (res, rej) { self.cb[id] = [res, rej]; self.w.postMessage(msg, transfer || []); });
  };
  Job.prototype.end = function () { try { this.w.terminate(); } catch (e) {} };

  /* ------------------------------------------------------------------ import a file */
  function onFile(file) {
    var msg = $("uploadMsg");
    if (!file) return;
    msg.className = "t msg"; msg.textContent = "Reading " + file.name + "...";
    var job = new Job();
    return file.arrayBuffer().then(function (ab) {
      var u8 = new Uint8Array(ab), isZip = u8[0] === 0x50 && u8[1] === 0x4b;
      return job.call({ op: isZip ? "readZip" : "readEpk", data: ab }, [ab]);
    }).then(function (r) {
      var w = r.world, ld = w.files.filter(function (f) { return f.path === "level.dat"; })[0];
      if (!ld) throw new Error("This file has no level.dat (it is not a singleplayer world).");
      return parseLevel(new Uint8Array(ld.data)).then(function (tag) {
        var info = levelInfo(tag), fam = info.fam, meta = w.meta && w.meta.format === "arcade-world" ? w.meta : null;
        if (w.type === "epk/world152") fam = "152";
        if (meta && /^(188|112|152)$/.test(meta.fam)) fam = meta.fam;
        if (fam === "new") throw new Error("This world is from Minecraft 1.13 or newer. Only worlds up to 1.12.2 can be converted (1.13 changed how blocks are stored).");
        var chunks = w.files.filter(function (f) { return /^level-?\d+\/[0-9A-Fa-f]{12}\.dat$/.test(f.path); }).length;
        if (!chunks) throw new Error("This world has no chunks in it.");
        var size = w.files.reduce(function (a, f) { return a + f.data.byteLength; }, 0);
        var world = { upload: { fam: fam, files: w.files, type: w.type, meta: meta }, folder: (meta && meta.folder) || file.name.replace(/\.(epk|zip)$/i, ""), info: info, chunks: chunks, size: size, cl: fam };
        if (!info.name) info.name = (meta && meta.name) || w.name || world.folder;
        state.world = world;
        msg.className = "t msg ok";
        msg.textContent = "\"" + info.name + "\": " + (meta ? meta.label || famLabel(fam) : fam === "152" ? "1.5.2" : fam === "112" ? "1.9 - 1.12.2" : "1.8") + " world, " + chunks + " chunks, " + fmtSize(size) +
          (meta && meta.mods && meta.mods.length ? ", mods: " + meta.mods.map(modTitle).join(", ") : "") + (r.world.badChunks ? " (" + r.world.badChunks + " damaged chunks skipped)" : "") + ".";
        if (state.dst === fam && fam !== "112") state.dst = fam === "188" ? "112" : "188";
        renderTabs(); suggestName(); updateGo();
      });
    }).catch(function (e) { msg.className = "t msg err"; msg.textContent = String(e && e.message || e); state.world = null; updateGo(); })
      .then(function () { job.end(); });
  }

  /* ------------------------------------------------------------------ shared: run every file of the selected world through the worker */
  function legacyFor(w, srcKey, srcIds) {
    if (srcKey !== "188") return null;
    if (w.info && w.info.legacy && /^v1:/.test(w.info.legacy)) return w.info.legacy.slice(3);
    return srcIds.ids.filter(function (m) { return WorldsData.legacy188.order[m] || m === "items-pack" || m === "m1-armor-tools"; }).sort().join(",");
  }
  function sourceIds(w) {
    if (w.upload) return { ids: w.upload.meta && Array.isArray(w.upload.meta.mods) ? w.upload.meta.mods.slice() : [], own: true };
    return CL[w.cl].mods ? worldModIds(w.folder) : { ids: [], own: false };
  }
  /* calls onOut(batchOutputs) for every converted batch; resolves with the paths */
  function pump(job, w, onOut, srcDbBox) {
    var paths;
    var p = w.upload ? Promise.resolve(w.upload.files.map(function (f) { return f.path; })) :
      openDb(w.dbName, false).then(function (db) {
        if (!db) throw new Error("The source world's storage disappeared.");
        srcDbBox.db = db;
        var pre = CL[w.cl].prefix + w.folder + "/";
        return allKeys(db).then(function (ks) { return ks.filter(function (k) { return k.indexOf(pre) === 0; }).map(function (k) { return k.slice(pre.length); }); });
      });
    return p.then(function (ps) {
      paths = ps;
      paths.sort(function (a, b) { return (b === "level.dat") - (a === "level.dat"); });
      if (paths[0] !== "level.dat") throw new Error("The world has no level.dat.");
      var total = paths.length, done = 0, i = 0, map = null;
      if (w.upload) { map = {}; w.upload.files.forEach(function (f) { map[f.path] = f.data; }); }
      function readBatch(list) {
        if (map) return Promise.resolve(list.map(function (q) { return map[q] ? new Uint8Array(map[q]).slice() : null; }));
        return getMany(srcDbBox.db, list.map(function (q) { return CL[w.cl].prefix + w.folder + "/" + q; }));
      }
      function step() {
        if (i >= total) return Promise.resolve(paths);
        var batch = [];
        while (i < total && batch.length < 48) { batch.push(paths[i]); i++; }
        return readBatch(batch).then(function (datas) {
          var files = [], tr = [];
          batch.forEach(function (q, k) { var d = datas[k]; if (!d) return; var ab = d.byteOffset === 0 && d.byteLength === d.buffer.byteLength ? d.buffer : d.slice().buffer; files.push({ path: q, data: ab }); tr.push(ab); });
          return job.call({ op: "files", files: files }, tr);
        }).then(function (r) {
          if (batch.indexOf("level.dat") >= 0 && !r.out.some(function (f) { return f.path === "level.dat"; })) throw new Error("level.dat could not be converted.");
          done += batch.length;
          return Promise.resolve(onOut(r.out, done, total));
        }).then(step);
      }
      return step();
    });
  }

  /* ------------------------------------------------------------------ convert into a game */
  function convert() {
    if (state.busy || !state.world) return;
    var w = state.world, dst = CL[state.dst], srcKey = srcFam();
    var newName = ($("nameIn").value || "").trim();
    if (!checkName()) return;
    var epk = $("optEpk").checked, useMods = $("optMods").checked;
    state.busy = true; updateGo(); $("result").hidden = true; $("result").textContent = "";
    status("Preparing...", ""); progress(0);
    var job = new Job(), src = {}, dstDb = null, folder = null, written = false, epkFiles = epk ? [] : null, levelRec = null, t0 = Date.now();
    var srcIds = sourceIds(w);
    return loadManifest().then(function () {
      return dbNameFor(dst).then(function (n) { return openDb(n, true); });
    }).then(function (db) {
      dstDb = db;
      return allKeys(db).then(function (ks) {
        var used = {}, ms = modState();
        ks.forEach(function (p) { if (p.indexOf(dst.prefix) === 0) { var f = p.slice(dst.prefix.length).split("/")[0]; if (f) used[f.toLowerCase()] = 1; } });
        folder = sanitizeFolder(newName);
        if (used[folder.toLowerCase()]) throw new Error("There is already a world called \"" + newName + "\" in " + dst.label + ". Pick another name (the converter never overwrites a world).");
        // per-world mod lists are keyed by folder for 1.8.8 AND 1.12.2: don't take over another version's world's list
        if (ms.worlds) while (Object.prototype.hasOwnProperty.call(ms.worlds, folder) || used[folder.toLowerCase()]) folder += "_";
      });
    }).then(function () {
      return job.call({ op: "init", src: srcKey, dst: state.dst, useModBlocks: useMods && state.dst === "188", legacyMods: legacyFor(w, srcKey, srcIds), newName: newName });
    }).then(function () {
      return pump(job, w, function (outs, done, total) {
        var recs = [];
        outs.forEach(function (f) {
          if (epkFiles) epkFiles.push({ path: f.path, data: f.data.slice(0) });
          if (f.path === "level.dat") { levelRec = f; return; }
          recs.push({ path: dst.prefix + folder + "/" + f.path, data: f.data });
        });
        progress(done / total * 0.97);
        status("Converting... " + done + " / " + total + " files");
        if (recs.length) { written = true; return putMany(dstDb, recs); }
      }, src);
    }).then(function () {
      return job.call({ op: "report" });
    }).then(function (rr) {
      var rep = rr.report;
      // level.dat last, then the world list: a half-written world never shows up in the game
      return putMany(dstDb, [{ path: dst.prefix + folder + "/level.dat", data: levelRec.data }]).then(function () {
        written = true;
        return getMany(dstDb, [dst.list]).then(function (d) {
          var txt = d[0] ? new TextDecoder().decode(d[0]) : "";
          var lines = txt.split(/\r?\n/).filter(function (x) { return x.trim(); });
          if (lines.indexOf(folder) < 0) lines.push(folder);
          return putMany(dstDb, [{ path: dst.list, data: new TextEncoder().encode(lines.join("\n")).buffer }]);
        });
      }).then(function () {
        var modsNote = null, newIds = [];
        if (dst.mods) {
          newIds = resolveMods(srcIds.ids.concat(rep.modsUsed || []), dst.gv);
          var ms = modState(); ms.worlds = ms.worlds || {}; ms.worlds[folder] = { ids: newIds, display: newName };
          try { localStorage.setItem("achMods.v3", JSON.stringify(ms)); } catch (e) { modsNote = "Could not save the world's mod list: " + e.message; }
        } else if (srcIds.ids.length) modsNote = dst.label + " has no mods, so this world opens without " + srcIds.ids.map(modTitle).join(", ") + ". Mod blocks and items were replaced by vanilla ones (see the list below).";
        if (!epk) return { modsNote: modsNote, newIds: newIds, rep: rep };
        return job.call({ op: "writeEpk", name: newName, type: dst.epk, files: epkFiles }).then(function (r) { return { modsNote: modsNote, newIds: newIds, rep: rep, epk: r.data }; });
      });
    }).then(function (o) {
      progress(1);
      state.last = { folder: folder, name: newName, dst: state.dst };
      showReport(o.rep, { srcLabel: famLabel(srcKey), dst: dst, name: newName, folder: folder, saved: true, mods: o.newIds, modsNote: o.modsNote, secs: (Date.now() - t0) / 1000, epk: o.epk, srcName: (w.info && w.info.name) || w.folder });
      status("Done! \"" + newName + "\" is now in the " + dst.label + " world list.", "ok");
      state.worlds[dst.store] = null; refreshAll(false);
    }).catch(function (e) {
      console.error("[world-converter]", e);
      status("Conversion failed: " + (e && e.message || e), "err"); progress(null);
      if (written && dstDb && folder) return deletePrefix(dstDb, dst.prefix + folder + "/");
    }).then(function () {
      job.end(); if (src.db) src.db.close(); if (dstDb) dstDb.close();
      state.busy = false; updateGo();
    });
  }

  /* ------------------------------------------------------------------ export as a vanilla Java (Anvil) .zip */
  function download(data, name, type) {
    var url = URL.createObjectURL(new Blob([data], { type: type || "application/octet-stream" }));
    var a = el("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    return url;
  }
  function exportZip() {
    if (state.busy || !state.world || state.world.upload) return;
    var w = state.world, srcKey = w.cl, vanilla = $("optVanilla").checked;
    var dstKey = vanilla ? (srcKey === "188" ? "188v" : srcKey === "112" ? "112o" : "152") : srcKey;
    var name = (w.info && w.info.name) || w.folder, srcIds = sourceIds(w), t0 = Date.now();
    state.busy = true; updateGo(); $("result").hidden = true; status("Exporting...", ""); progress(0);
    var job = new Job(), src = {};
    return loadManifest().then(function () {
      return job.call({ op: "init", src: srcKey, dst: dstKey, useModBlocks: false, legacyMods: legacyFor(w, srcKey, srcIds), newName: name, keep: true, rawOut: true });
    }).then(function () {
      return pump(job, w, function (outs, done, total) { progress(done / total * 0.8); status("Exporting... " + done + " / " + total + " files"); }, src);
    }).then(function () { return job.call({ op: "report" }); }).then(function (rr) {
      status("Packing the .zip...");
      var ids = vanilla || !CL[srcKey].mods ? [] : srcIds.ids;
      var meta = { format: "arcade-world", v: 1, fam: srcKey === "112" ? "112" : srcKey, label: famLabel(srcKey), name: name, folder: w.folder, mods: ids, vanilla: vanilla || !ids.length,
        exported: new Date().toISOString(), from: location.host, note: "Minecraft Java Edition world (Anvil). Import it in the Arcade World Converter to restore it into a browser version, mods included." };
      return job.call({ op: "zip", root: sanitizeFolder(name), extra: [{ name: "arcade-world.json", data: JSON.stringify(meta, null, 1) }] }).then(function (z) {
        progress(1);
        var fn = sanitizeFolder(name) + " (" + famLabel(srcKey) + ").zip";
        download(z.data, fn, "application/zip");
        var r = rr.report, repl = r.remapped.reduce(function (a, x) { return a + x[1]; }, 0);
        status("Exported \"" + name + "\" as " + fn + " (" + fmtSize(z.data.byteLength) + ", " + r.chunks + " chunks" + (repl ? ", " + repl.toLocaleString() + " mod blocks replaced" : "") + ").", "ok");
        window.__wcLastExport = { name: fn, size: z.data.byteLength, chunks: r.chunks, secs: (Date.now() - t0) / 1000 };
      });
    }).catch(function (e) { console.error("[world-converter] export", e); status("Export failed: " + (e && e.message || e), "err"); progress(null); })
      .then(function () { job.end(); if (src.db) src.db.close(); state.busy = false; updateGo(); });
  }

  /* ------------------------------------------------------------------ report */
  function showReport(r, o) {
    var box = $("result"); box.textContent = ""; box.hidden = false;
    var rep = el("div", "rep");
    rep.appendChild(el("h3", "t", "\"" + o.srcName + "\" (" + o.srcLabel + ") \u2192 \"" + o.name + "\" (" + o.dst.label + ")"));
    var sum = el("div", "sum");
    function kv(k, v, cls) { var d = el("div"); d.appendChild(el("div", "t k", k)); d.appendChild(el("div", "t v" + (cls ? " " + cls : ""), v)); sum.appendChild(d); }
    function tot(l) { return l.reduce(function (a, x) { return a + x[1]; }, 0); }
    var remapN = tot(r.remapped), remN = tot(r.removed) + tot(r.unknown), entDrop = tot(r.entDropped), itemDrop = tot(r.itemsDropped), teDrop = tot(r.teDropped);
    kv("Chunks converted", String(r.chunks) + (r.chunkErrors ? " (" + r.chunkErrors + " unreadable)" : ""), r.chunkErrors ? "warn" : "good");
    kv("Blocks unchanged", r.sameBlocks.toLocaleString() + " / " + r.blocks.toLocaleString(), "good");
    kv("Blocks replaced", remapN.toLocaleString(), remapN ? "warn" : "good");
    kv("Blocks removed", remN.toLocaleString(), remN ? "bad" : "good");
    kv("Chests, signs, etc.", r.te + " kept" + (teDrop ? ", " + teDrop + " dropped" : ""), teDrop ? "warn" : "good");
    kv("Mobs and entities", r.ent + " kept" + (entDrop ? ", " + entDrop + " dropped" : ""), entDrop ? "warn" : "good");
    kv("Item stacks", r.items + " converted" + (itemDrop ? ", " + itemDrop + " items dropped" : ""), itemDrop ? "warn" : "good");
    kv("Time", o.secs.toFixed(1) + " s");
    rep.appendChild(sum);
    function det(title, rows, fmt, open) {
      if (!rows || !rows.length) return;
      var d = el("details"); if (open) d.open = true;
      d.appendChild(el("summary", "t", title + " (" + rows.length + ")"));
      var ul = el("ul"); rows.forEach(function (x) { ul.appendChild(el("li", "t", fmt ? fmt(x) : x[0] + ": " + x[1].toLocaleString())); }); d.appendChild(ul);
      rep.appendChild(d);
    }
    function para(t, cls) { var p = el("p", "t wrap" + (cls ? " " + cls : ""), t); p.style.margin = "6px 0"; rep.appendChild(p); }
    if (o.dst.mods) para(o.mods.length ? "Mods for this world: " + o.mods.map(modTitle).join(", ") + ". They load automatically when you open it." : "This world uses no mods.", o.mods.length ? "" : "dim");
    if (o.modsNote) para(o.modsNote, "warn");
    var modRows = !o.dst.mods ? r.remapped.filter(function (x) { return / \(mod\)/.test(x[0].split(" \u2192 ")[0]); }) : [];
    var modItems = !o.dst.mods ? r.itemsChanged.filter(function (x) { var n = x[0].split(/[: ]/)[0]; return WC.MODB[n] || WC.MODI[n]; }) : [];
    det("Arcade mod blocks replaced", modRows, null, true);
    det("Arcade mod items replaced", modItems, null, true);
    det("Blocks replaced by the closest block", r.remapped.filter(function (x) { return modRows.indexOf(x) < 0; }), null, r.remapped.length && r.remapped.length < 12);
    det("Blocks removed (no equivalent)", r.removed.concat(r.unknown));
    det("Items changed", r.itemsChanged.filter(function (x) { return modItems.indexOf(x) < 0; }));
    det("Items dropped (no equivalent)", r.itemsDropped);
    det("Entities dropped", r.entDropped);
    det("Tile entities dropped", r.teDropped);
    det("Not copied", r.skipped, function (x) { return x[0] + ": " + x[1] + " file" + (x[1] > 1 ? "s" : ""); });
    det("Notes", (r.notes || []).map(function (n) { return [n, 0]; }), function (x) { return x[0]; });
    if (r.relit) para(r.relit + " chunks had light-changing replacements; the game recalculates their light when they load.", "dim");
    var row = el("div", "row");
    var open = btn("Open in " + o.dst.label, "wide");
    open.addEventListener("click", function () { openInGame(o.dst.key, o.folder, o.name); });
    row.appendChild(open);
    if (o.epk) {
      var url = download(o.epk, sanitizeFolder(o.name) + ".epk");
      var a = el("a", "b"); a.href = url; a.download = sanitizeFolder(o.name) + ".epk"; a.appendChild(el("span", "lb t", "Download .epk again"));
      row.appendChild(a);
    }
    var again = btn("Convert another");
    again.addEventListener("click", function () { $("result").hidden = true; progress(null); status(""); window.scrollTo({ top: 0, behavior: "smooth" }); });
    row.appendChild(again);
    rep.appendChild(row);
    if (o.dst.store === "112") para("The old 1.12.2 and 1.12.2 fixed share one world list: the world appears in both.", "dim");
    box.appendChild(rep);
    try { box.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {}
  }

  /* "Open in": the moddable clients take sessionStorage achMods.pending = {folder, display}: mods-boot.js loads the world's mods
     and the game opens the world by itself. The old 1.12.2 and 1.5.2 pages use presets.js autoload (title -> Singleplayer ->
     newest world -> Play); the converted world has LastPlayed = now so it is the newest. */
  function openInGame(key, folder, name) {
    var cl = CL[key];
    try {
      if (cl.mods) sessionStorage.setItem("achMods.pending", JSON.stringify({ folder: folder, display: name }));
      else sessionStorage.setItem("achPresets.autoload", JSON.stringify({ folder: folder, display: name, t: Date.now() }));
    } catch (e) {}
    location.href = cl.page;
  }

  function refreshAll(first) {
    dbNames = null;
    ["188", "112", "152"].forEach(function (k) {
      if (state.worlds[k] && !first) return;
      scanWorlds(k).then(function (l) {
        var sel = state.world && !state.world.upload && state.world.cl === k ? state.world.folder : null;
        state.worlds[k] = l;
        if (sel) state.world = l.filter(function (w) { return w.folder === sel; })[0] || null;
        if (state.srcTab === k) renderList();
        if (first) autoTab();
        updateGo();
      });
    });
  }
  function autoTab() {
    if (state.world || state.pickedTab) return;
    var ready = ["188", "112", "152"].every(function (k) { return state.worlds[k]; });
    if (!ready) return;
    var withWorlds = ["188", "112", "152"].filter(function (k) { return state.worlds[k].length; });
    if (withWorlds.length && !state.worlds[state.srcTab].length) { state.srcTab = withWorlds[0]; state.dst = state.srcTab === "112" ? "188" : "112"; renderTabs(); renderList(); suggestName(); }
  }

  function init() {
    if (!window.indexedDB || !window.Worker || !window.CompressionStream) {
      status("This browser is too old for the converter (needs IndexedDB, Web Workers and CompressionStream).", "err"); return;
    }
    var q = new URLSearchParams(location.search), from = q.get("from"), to = q.get("to");
    if (from === "112o") from = "112";
    if (from && CL[from]) { state.srcTab = from; state.pickedTab = true; state.dst = from === "188" ? "112" : "188"; }
    if (from === "file") { state.srcTab = "file"; state.pickedTab = true; }
    if (to && CL[to]) state.dst = to;
    renderTabs(); renderList();
    $("nameIn").addEventListener("input", function () { $("nameIn").dataset.touched = "1"; updateGo(); });
    $("convertBtn").addEventListener("click", convert);
    $("exportBtn").addEventListener("click", exportZip);
    $("fileIn").addEventListener("change", function () { onFile(this.files && this.files[0]); this.value = ""; });
    if (window.opener || document.referrer === "" || /[?&]embed=/.test(location.search)) { var bl = $("backLink"); if (bl) bl.parentNode.style.display = "none"; }
    refreshAll(true);
    loadManifest().then(function () { renderList(); });
    window.__worldConverter = { state: state, convert: convert, exportZip: exportZip, CL: CL, scan: scanWorlds, onFile: onFile, refresh: function () { state.worlds = {}; refreshAll(true); } };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
