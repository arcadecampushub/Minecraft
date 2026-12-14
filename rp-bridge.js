/*!
 * rp-bridge.js  -  window.achPacks
 * Installs / enables / disables / removes resource packs straight in the Eaglercraft game's OWN pack storage
 * (the same IndexedDB records + localStorage options the game's "Resource Packs" screen reads), so nothing has to
 * be clicked inside the game.  No external libs.  Works for the EaglercraftX 1.8.8 client (modded, with ModAPI),
 * our EaglerForge 1.12.2-fixed build (ModAPI: live apply, UIFIX) and the stock 1.12.2 WASM-GC client (storage only:
 * applies on the next start).   See TRACK-RP.md for the storage format + limitations.
 *
 *   achPacks.ready()                      -> Promise<{version, canWrite, live, db, optionsKey}>
 *   achPacks.list()                       -> Promise<[{name,id,size,enabled,applied,order,description,format,compatible,icon,timestamp}]>   applied=false: enabled/disabled in storage but the running game has not loaded that yet (needs reload)
 *   achPacks.inspect(blob)                -> Promise<{ok, error?, name, description, format, files, bytes}>   (validate only)
 *   achPacks.add(blobOrBuf, filename, o?) -> Promise<{name,id,size,enabled}>   o: {replace, enable, refresh}
 *   achPacks.setEnabled(name, bool, o?)   -> Promise<{name,id,enabled,applied}>
 *   achPacks.remove(name)                 -> Promise<{name,id}>
 *   achPacks.move(name, 'up'|'down')      -> Promise<{name,id,order}>        (enabled packs only; up = higher priority = top of the game's "Selected" list)
 *   achPacks.onChange(cb)                 -> unsubscribe fn;  cb(reason)
 *   achPacks.refreshGame(o?)              -> Promise<{method, applied, needsReload}>   o: {apply, reload}
 * Errors are Error objects with .code ('too-big' | 'bad-zip' | 'no-meta' | 'bad-meta' | 'not-found' | 'unsupported' | 'storage').
 */
(function () {
  "use strict";
  if (window.achPacks) return;

  var MAX_BYTES = 60 * 1048576;          // compressed zip limit
  var MAX_UNPACKED = 400 * 1048576;      // zip-bomb guard
  var MAX_FILES = 20000;
  var FS_PREFIX = "resourcepacks/";
  var DB_BASE = "_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_";

  /* ---------------------------------------------------------------- environment */
  function detectVersion() {
    if (window.achPacksVersion === "1.8.8" || window.achPacksVersion === "1.12.2") return window.achPacksVersion;
    var o = window.eaglercraftXOpts || {};
    if (/1_12_2/.test(String(o.localStorageNamespace || "")) || /1_12_2/.test(String(o.worldsDB || ""))) return "1.12.2";
    var m = /\/(1\.8\.8|1\.12\.2)(\/|$)/.exec(location.pathname);
    if (m) return m[1];
    try { if (window.ModAPI && window.ModAPI.is_1_12) return "1.12.2"; } catch (e) {}
    return /12/.test(document.title) && !/1\.8/.test(document.title) ? "1.12.2" : "1.8.8";
  }
  var VER = detectVersion();
  var COMPAT_FORMAT = VER === "1.12.2" ? 3 : 1;   // pack_format the game treats as "compatible"
  function opts() { return window.eaglercraftXOpts || {}; }
  function lsKey() {
    var ns = typeof opts().localStorageNamespace === "string" ? opts().localStorageNamespace : (VER === "1.12.2" ? "_eaglercraft_1_12_2" : "_eaglercraftX");
    return ns + ".g";
  }
  function dbCandidates() {
    var pre = DB_BASE + (VER === "1.12.2" ? "1_12_2_" : "1_8_8_");
    var sub = typeof opts().resourcePacksDB === "string" ? [opts().resourcePacksDB] : (VER === "1.12.2" ? ["", "resourcePacks"] : ["resourcePacks"]);
    return sub.map(function (s) { return pre + s; });
  }
  function err(code, msg) { var e = new Error(msg); e.code = code; return e; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function norm(s) { return String(s == null ? "" : s).toLowerCase(); }

  /* ---------------------------------------------------------------- IndexedDB */
  var dbName = null, dbPromise = null;
  function listDbNames() {
    if (!indexedDB.databases) return Promise.resolve(null);
    return indexedDB.databases().then(function (d) { return d.map(function (x) { return x.name; }); }, function () { return null; });
  }
  function resolveDbName(createIfMissing) {
    if (dbName) return Promise.resolve(dbName);
    var cands = dbCandidates();
    return listDbNames().then(function (names) {
      if (names) for (var i = 0; i < cands.length; i++) if (names.indexOf(cands[i]) >= 0) return (dbName = cands[i]);
      if (names === null) return (dbName = cands[0]);   // cannot enumerate: assume the default
      if (createIfMissing) return (dbName = cands[0]);
      return null;
    });
  }
  function openDb(create) {
    if (dbPromise) return dbPromise;
    dbPromise = resolveDbName(create).then(function (name) {
      if (!name) { dbPromise = null; throw err("storage", "The game's pack storage does not exist yet (the game has not started)."); }
      return new Promise(function (res, rej) {
        var q = indexedDB.open(name);   // no version: never forces an upgrade of the game's DB
        q.onupgradeneeded = function () {   // only when the DB did not exist: same schema the game creates
          if (!q.result.objectStoreNames.contains("filesystem")) q.result.createObjectStore("filesystem", { keyPath: ["path"] });
        };
        q.onsuccess = function () {
          var db = q.result;
          db.onversionchange = function () { db.close(); dbPromise = null; };
          db.onclose = function () { dbPromise = null; };
          if (!db.objectStoreNames.contains("filesystem")) { db.close(); dbPromise = null; return rej(err("storage", "Pack storage has no 'filesystem' store.")); }
          res(db);
        };
        q.onerror = function () { dbPromise = null; rej(err("storage", "Cannot open pack storage: " + (q.error && q.error.message))); };
        q.onblocked = function () { /* the game never holds a version-change lock for us */ };
      });
    });
    dbPromise.catch(function () { dbPromise = null; });
    return dbPromise;
  }
  function reqP(r) { return new Promise(function (res, rej) { r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }
  function txDone(tx) { return new Promise(function (res, rej) { tx.oncomplete = function () { res(); }; tx.onabort = function () { rej(tx.error || err("storage", "transaction aborted")); }; tx.onerror = function () { rej(tx.error); }; }); }
  function dec(buf) { return new TextDecoder().decode(buf); }
  function packRange(id) { return IDBKeyRange.bound([FS_PREFIX + id + "/"], [FS_PREFIX + id + "0"]); }   // "0" is the char after "/"

  function readManifest(store) {
    return reqP(store.get([FS_PREFIX + "manifest.json"])).then(function (rec) {
      if (!rec || !rec.data) return [];
      try { var j = JSON.parse(dec(rec.data)); return Array.isArray(j.resourcePacks) ? j.resourcePacks : []; } catch (e) { return []; }
    });
  }
  function manifestRecord(arr) {
    return { path: FS_PREFIX + "manifest.json", data: new TextEncoder().encode(JSON.stringify({ resourcePacks: arr })).buffer };
  }

  /* ---------------------------------------------------------------- game options (localStorage "<ns>.g") */
  function b64ToBytes(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function bytesToB64(u) { var s = "", i = 0; for (; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
  function streamBytes(u8, ctor, fmt) {
    var s = new Blob([u8]).stream().pipeThrough(new ctor(fmt));
    return new Response(s).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  // -> {text, gz} or null when the game has not saved any options yet
  function readOptions() {
    var raw = null; try { raw = localStorage.getItem(lsKey()); } catch (e) {}
    if (!raw) return Promise.resolve(null);
    var u8; try { u8 = b64ToBytes(raw); } catch (e) { return Promise.resolve(null); }
    if (u8.length > 2 && u8[0] === 0x1f && u8[1] === 0x8b) return streamBytes(u8, DecompressionStream, "gzip").then(function (t) { return { text: dec(t), gz: true }; });
    return Promise.resolve({ text: dec(u8), gz: false });
  }
  function writeOptions(text, gz) {
    var u8 = new TextEncoder().encode(text);
    return (gz ? streamBytes(u8, CompressionStream, "gzip") : Promise.resolve(u8)).then(function (out) {
      selfWrite = true; try { localStorage.setItem(lsKey(), bytesToB64(out)); } finally { selfWrite = false; }
    });
  }
  function getLine(text, key) {
    var m = new RegExp("^" + key + ":(.*)$", "m").exec(text);
    if (!m) return [];
    try { var a = JSON.parse(m[1]); return Array.isArray(a) ? a.filter(function (x) { return typeof x === "string"; }) : []; } catch (e) { return []; }
  }
  function setLine(text, key, arr) {
    var line = key + ":" + JSON.stringify(arr), re = new RegExp("^" + key + ":.*$", "m");
    if (re.test(text)) return text.replace(re, function () { return line; });
    return text.replace(/\n*$/, "\n") + line + "\n";
  }
  function getSel() { return readOptions().then(function (o) { return o ? { enabled: getLine(o.text, "resourcePacks"), incompat: getLine(o.text, "incompatibleResourcePacks") } : { enabled: [], incompat: [] }; }); }
  function setSel(mutator) {
    return readOptions().then(function (o) {
      if (!o) o = { text: "resourcePacks:[]\nincompatibleResourcePacks:[]\n", gz: VER !== "1.12.2" };   // game never saved: minimal options, game fills defaults
      var en = getLine(o.text, "resourcePacks"), inc = getLine(o.text, "incompatibleResourcePacks");
      var r = mutator({ enabled: en, incompat: inc }) || { enabled: en, incompat: inc };
      var t = setLine(setLine(o.text, "resourcePacks", r.enabled), "incompatibleResourcePacks", r.incompat);
      return writeOptions(t, o.gz).then(function () { return r; });
    });
  }

  /* ---------------------------------------------------------------- stock-client guard
   * The stock game keeps its selection in memory and rewrites the WHOLE options record whenever it saves (leaving any options
   * screen).  A page-level write of resourcePacks would be silently reverted by that.  So when there is no live link to the game
   * (stock 1.12.2) we remember what the running game has applied ("liveSel", snapshot at ready()) and, on the game's own options
   * write, re-apply our pending selection if the player did not change the selection in the game itself. */
  var liveSel = null;            // {enabled:[], incompat:[]} as the running game has loaded it
  var guardOn = false, selfWrite = false;
  function installGuard() {
    if (guardOn || liveKind()) return;   // a live link (ModAPI: 1.8.8, 1.12.2-fixed) updates the game's memory instead
    guardOn = true;
    var orig = Storage.prototype.setItem, key = lsKey();
    Storage.prototype.setItem = function (k, v) {
      if (selfWrite || k !== key || this !== window.localStorage || !liveSel) return orig.apply(this, arguments);
      try {
        var stored = localStorage.getItem(key), cur = stored ? atob(stored) : null, mine = atob(String(v));
        if (cur !== null && !(mine.charCodeAt(0) === 0x1f && mine.charCodeAt(1) === 0x8b)) {
          var gEn = getLine(mine, "resourcePacks"), sEn = getLine(cur, "resourcePacks"), sInc = getLine(cur, "incompatibleResourcePacks");
          if (JSON.stringify(gEn) === JSON.stringify(liveSel.enabled)) {      // player did not touch the selection in the game
            if (JSON.stringify(sEn) !== JSON.stringify(gEn)) {                 // ...and we have a pending change: keep it
              mine = setLine(setLine(mine, "resourcePacks", sEn), "incompatibleResourcePacks", sInc);
              v = btoa(mine);
            }
          } else { liveSel = { enabled: gEn, incompat: getLine(mine, "incompatibleResourcePacks") }; }   // the game's own GUI changed it: authoritative
        }
      } catch (e) {}
      return orig.call(this, k, v);
    };
  }

  /* ---------------------------------------------------------------- tiny zip reader (central directory) */
  function u16(v, o) { return v.getUint16(o, true); }
  function u32(v, o) { return v.getUint32(o, true); }
  function toU8(x) {
    if (x instanceof Uint8Array) return Promise.resolve(x);
    if (x instanceof ArrayBuffer) return Promise.resolve(new Uint8Array(x));
    if (ArrayBuffer.isView(x)) return Promise.resolve(new Uint8Array(x.buffer, x.byteOffset, x.byteLength));
    if (x && typeof x.arrayBuffer === "function") return x.arrayBuffer().then(function (b) { return new Uint8Array(b); });
    return Promise.reject(err("bad-zip", "Expected a Blob/File or ArrayBuffer."));
  }
  function readZip(u8) {
    var v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), n = u8.length;
    var eocd = -1;
    for (var i = n - 22; i >= Math.max(0, n - 22 - 65535); i--) if (u32(v, i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw err("bad-zip", "Not a zip file (no end-of-central-directory).");
    var count = u16(v, eocd + 10), cdSize = u32(v, eocd + 12), cdOff = u32(v, eocd + 16);
    if (count === 0xffff || cdOff === 0xffffffff || cdSize === 0xffffffff) throw err("bad-zip", "Zip64 archives are not supported.");
    if (cdOff + cdSize > n) throw err("bad-zip", "Corrupt zip (central directory out of range).");
    var out = [], p = cdOff, td = new TextDecoder("utf-8");
    for (var k = 0; k < count; k++) {
      if (p + 46 > n || u32(v, p) !== 0x02014b50) throw err("bad-zip", "Corrupt zip (bad central directory entry).");
      var flags = u16(v, p + 8), method = u16(v, p + 10), csize = u32(v, p + 20), usize = u32(v, p + 24);
      var nl = u16(v, p + 28), el = u16(v, p + 30), cl = u16(v, p + 32), lho = u32(v, p + 42);
      var name = td.decode(u8.subarray(p + 46, p + 46 + nl)).replace(/\\/g, "/");
      out.push({ name: name, flags: flags, method: method, csize: csize, usize: usize, lho: lho, dir: /\/$/.test(name) });
      p += 46 + nl + el + cl;
    }
    return out;
  }
  function entryBytes(u8, e) {
    var v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (e.flags & 1) throw err("bad-zip", "Encrypted zip entries are not supported.");
    if (e.lho + 30 > u8.length || u32(v, e.lho) !== 0x04034b50) throw err("bad-zip", "Corrupt zip (bad local header for " + e.name + ").");
    var start = e.lho + 30 + u16(v, e.lho + 26) + u16(v, e.lho + 28);
    if (start + e.csize > u8.length) throw err("bad-zip", "Corrupt zip (truncated entry " + e.name + ").");
    var raw = u8.subarray(start, start + e.csize);
    if (e.method === 0) return Promise.resolve(raw.slice());
    if (e.method === 8) {
      if (typeof DecompressionStream === "undefined") return Promise.reject(err("unsupported", "This browser cannot unzip (no DecompressionStream)."));
      return streamBytes(raw, DecompressionStream, "deflate-raw").catch(function () { throw err("bad-zip", "Corrupt zip (cannot inflate " + e.name + ")."); });
    }
    return Promise.reject(err("bad-zip", "Unsupported zip compression method " + e.method + "."));
  }

  function stripCodes(s) { return String(s).replace(/\u00a7./g, ""); }
  function compText(c) {   // pack.mcmeta description may be a string or a JSON text component
    if (c == null) return "";
    if (typeof c === "string") return c;
    if (Array.isArray(c)) return c.map(compText).join("");
    if (typeof c === "object") return (c.text || c.translate || "") + (c.extra ? compText(c.extra) : "");
    return String(c);
  }
  function parseMeta(text) {
    var j = JSON.parse(text.replace(/^\ufeff/, ""));
    if (!j || typeof j.pack !== "object" || j.pack === null) throw err("bad-meta", "pack.mcmeta has no \"pack\" section.");
    if (typeof j.pack.pack_format !== "number") throw err("bad-meta", "pack.mcmeta has no numeric pack_format.");
    return { format: j.pack.pack_format, description: compText(j.pack.description) };
  }

  // Validate + analyse a zip.  Returns {u8, entries(kept, with .rel), prefix, meta, synthesized, domains, propFiles, potionFiles}
  function analyse(u8) {
    var all = readZip(u8), files = [], total = 0;
    all.forEach(function (e) {
      if (e.dir) return;
      if (/^__MACOSX\//.test(e.name) || /(^|\/)\.DS_Store$/.test(e.name)) return;
      if (/^\//.test(e.name) || /(^|\/)\.\.(\/|$)/.test(e.name)) throw err("bad-zip", "Unsafe path in zip: " + e.name);
      files.push(e); total += e.usize;
    });
    if (!files.length) throw err("bad-zip", "The zip is empty.");
    if (files.length > MAX_FILES) throw err("bad-zip", "Too many files in pack (" + files.length + ").");
    if (total > MAX_UNPACKED) throw err("too-big", "Pack unpacks to " + Math.round(total / 1048576) + " MB (limit " + MAX_UNPACKED / 1048576 + " MB).");
    // game rule: the shortest path ending in pack.mcmeta decides the pack root
    var prefix = null;
    files.forEach(function (e) {
      if (e.name === "pack.mcmeta" || /\/pack\.mcmeta$/.test(e.name)) { var pf = e.name.slice(0, e.name.length - 11); if (prefix === null || pf.length < prefix.length) prefix = pf; }
    });
    var metaEntry = null, synthesized = false;
    if (prefix === null) {
      // no pack.mcmeta: accept only if there is an assets/ folder (then we add a minimal pack.mcmeta, the game refuses packs without one)
      var ap = null;
      files.forEach(function (e) { var m = /^(.*\/)?assets\/[^\/]+\//.exec(e.name); if (m) { var pf = m[1] || ""; if (ap === null || pf.length < ap.length) ap = pf; } });
      if (ap === null) throw err("no-meta", "This is not a resource pack: no pack.mcmeta and no assets/ folder in the zip.");
      prefix = ap; synthesized = true;
    } else {
      metaEntry = files.filter(function (e) { return e.name === prefix + "pack.mcmeta"; })[0];
    }
    var kept = files.filter(function (e) { return e.name.indexOf(prefix) === 0 && e.name.length > prefix.length; });
    kept.forEach(function (e) { e.rel = e.name.slice(prefix.length); });
    if (!kept.some(function (e) { return /^assets\//.test(e.rel); })) throw err("no-meta", "This is not a resource pack: nothing under assets/.");
    var domains = {}, props = [], potions = [];
    kept.forEach(function (e) {
      var m = /^assets\/([^\/]+)\/(.+)$/.exec(e.rel);
      if (!m) return;
      domains[m[1]] = 1;
      if (m[1] === "minecraft") {
        var r = m[2];
        if (/\.properties$/.test(r)) props.push(r);
        else if (/^(mcpatcher\/cit\/[Pp]otion\/|optifine\/cit\/potion\/).+\.png$/.test(r)) potions.push(r);
      }
    });
    return { u8: u8, files: kept, prefix: prefix, metaEntry: metaEntry, synthesized: synthesized, domains: Object.keys(domains), propFiles: props, potionFiles: potions, total: total };
  }
  function readMetaOf(a) {
    if (!a.metaEntry) return Promise.resolve({ format: COMPAT_FORMAT, description: "" });
    return entryBytes(a.u8, a.metaEntry).then(function (b) {
      try { return parseMeta(dec(b)); } catch (e) { if (e.code) throw e; throw err("bad-meta", "pack.mcmeta is not valid JSON."); }
    });
  }
  function checkInput(blob, filename) {
    var size = blob && (blob.size != null ? blob.size : blob.byteLength);
    if (size == null) return Promise.reject(err("bad-zip", "Expected a Blob/File or ArrayBuffer."));
    if (size > MAX_BYTES) return Promise.reject(err("too-big", "Pack is " + (size / 1048576).toFixed(1) + " MB; the limit is " + MAX_BYTES / 1048576 + " MB."));
    return toU8(blob);
  }
  function baseName(filename) {
    var n = String(filename || "pack.zip").replace(/^.*[\\\/]/, ""), i = n.lastIndexOf(".");
    if (i > 0) n = n.slice(0, i);
    return n || "pack";
  }

  /* ---------------------------------------------------------------- pack listing */
  var sizeCache = (function () { try { return JSON.parse(localStorage.getItem("achPacks.sizes") || "{}") || {}; } catch (e) { return {}; } })();
  function saveSizes() { try { localStorage.setItem("achPacks.sizes", JSON.stringify(sizeCache)); } catch (e) {} }
  var iconCache = {};   // id|ts -> blob url
  function packSize(store, entry) {
    var k = entry.folder + "|" + entry.timestamp;
    if (typeof sizeCache[k] === "number") return Promise.resolve(sizeCache[k]);
    return new Promise(function (res) {
      var total = 0, c = store.openCursor(packRange(entry.folder));
      c.onsuccess = function () { var cur = c.result; if (cur) { total += (cur.value.data && cur.value.data.byteLength) || 0; cur.continue(); } else { sizeCache[k] = total; saveSizes(); res(total); } };
      c.onerror = function () { res(0); };
    });
  }
  function packInfo(store, entry) {
    var id = entry.folder;
    return Promise.all([reqP(store.get([FS_PREFIX + id + "/pack.mcmeta"])), packSize(store, entry), iconUrl(store, entry)]).then(function (r) {
      var meta = { format: null, description: "" };
      if (r[0] && r[0].data) { try { meta = parseMeta(dec(r[0].data)); } catch (e) {} }
      return { name: entry.name || id, id: id, size: r[1], description: stripCodes(meta.description), format: meta.format, compatible: meta.format === COMPAT_FORMAT, icon: r[2], timestamp: entry.timestamp || 0 };
    });
  }
  function iconUrl(store, entry) {
    var k = entry.folder + "|" + entry.timestamp;
    if (iconCache[k] !== undefined) return Promise.resolve(iconCache[k]);
    return reqP(store.get([FS_PREFIX + entry.folder + "/pack.png"])).then(function (rec) {
      return (iconCache[k] = rec && rec.data ? URL.createObjectURL(new Blob([rec.data], { type: "image/png" })) : null);
    }, function () { return null; });
  }
  function listAll() {
    return openDb(false).then(function (db) {
      var store = db.transaction("filesystem", "readonly").objectStore("filesystem");
      return readManifest(store).then(function (man) {
        return Promise.all(man.map(function (e) {
          // each lookup gets its own short tx (a tx dies when it has no pending request across promise ticks)
          return packInfo(db.transaction("filesystem", "readonly").objectStore("filesystem"), e);
        }));
      });
    }).then(function (infos) {
      return getSel().then(function (sel) {
        var out = infos.map(function (p) {
          var i = sel.enabled.indexOf(p.id);
          p.enabled = i >= 0;
          p.applied = !!liveKind() || !liveSel || ((liveSel.enabled.indexOf(p.id) >= 0) === p.enabled);   // false = stored but the running game has not loaded it yet
          p.order = i >= 0 ? sel.enabled.length - 1 - i : -1;   // 0 = top of the game's "Selected" list (highest priority)
          return p;
        });
        // game list order: enabled (top first), then the rest in install order
        var on = out.filter(function (p) { return p.enabled; }).sort(function (a, b) { return a.order - b.order; });
        // stale ids in options (pack removed behind our back) are re-numbered away by order = index among existing
        on.forEach(function (p, i) { p.order = i; });
        return on.concat(out.filter(function (p) { return !p.enabled; }));
      });
    });
  }
  function findPack(list, name) {
    var n = norm(name), i;
    for (i = 0; i < list.length; i++) if (list[i].id === name) return list[i];
    for (i = 0; i < list.length; i++) if (norm(list[i].id) === n) return list[i];
    for (i = 0; i < list.length; i++) if (norm(list[i].name) === n) return list[i];
    return null;
  }

  /* ---------------------------------------------------------------- add */
  function inflateAll(a, concurrency) {
    var out = new Array(a.files.length), next = 0;
    function worker() {
      if (next >= a.files.length) return Promise.resolve();
      var i = next++;
      return entryBytes(a.u8, a.files[i]).then(function (b) { out[i] = b; return worker(); });
    }
    var ws = []; for (var i = 0; i < concurrency; i++) ws.push(worker());
    return Promise.all(ws).then(function () { return out; });
  }
  function jsonBytes(o) { return new TextEncoder().encode(JSON.stringify(o)); }
  function toAB(u8) { return u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength ? u8.buffer : u8.slice().buffer; }

  function add(blob, filename, o) {
    o = o || {};
    return checkInput(blob, filename).then(function (u8) {
      var a = analyse(u8);
      return readMetaOf(a).then(function (meta) {
        return inflateAll(a, 6).then(function (datas) {
          var recs = [];   // {rel, data}
          a.files.forEach(function (e, i) { recs.push({ rel: e.rel, data: toAB(datas[i]) }); });
          if (a.synthesized) {
            recs.push({ rel: "pack.mcmeta", data: toAB(jsonBytes({ pack: { pack_format: COMPAT_FORMAT, description: baseName(filename) } })) });
            meta = { format: COMPAT_FORMAT, description: baseName(filename) };
          }
          // indexes the game would write on import (it reads them lazily and regenerates if absent; we write them like the game does)
          function setRec(rel, obj) { var b = toAB(jsonBytes(obj)); for (var i = 0; i < recs.length; i++) if (recs[i].rel === rel) { recs[i].data = b; return; } recs.push({ rel: rel, data: b }); }
          setRec("assets/minecraft/optifine/_property_files_index.json", { propertyFiles: a.propFiles });
          setRec("assets/minecraft/mcpatcher/cit/potion/_potions_files_index.json", { potionsFiles: a.potionFiles });
          return commitAdd(filename, recs, a, meta, o);
        });
      });
    });
  }
  function commitAdd(filename, recs, a, meta, o, attempt) {
    attempt = attempt || 0;
    return openDb(true).then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("filesystem", "readwrite"), store = tx.objectStore("filesystem"), result = null, retry = false;
        txDone(tx).then(function () { resolve(result); }, function (e) { if (retry && attempt < 3) resolve(commitAdd(filename, recs, a, meta, o, attempt + 1)); else reject(e && e.code ? e : err("storage", "Could not write the pack: " + (e && e.message))); });
        readManifest(store).then(function (man) {
          var base = baseName(filename), display = base, folder, replaced = null;
          function same(x, y) { return norm(x) === norm(y); }
          var cand = null;
          if (o.replace) { man.forEach(function (m) { if (!cand && (same(m.name, base) || same(m.folder, base.replace(/[^A-Za-z0-9\-_ \(\)]/g, "_")))) cand = m; }); }
          if (cand) { replaced = cand; display = cand.name; folder = cand.folder; }
          else {
            var n = 2;
            while (man.some(function (m) { return same(m.name, display); })) display = base + " (" + (n++) + ")";
            folder = display.replace(/[^A-Za-z0-9\-_ \(\)]/g, "_") || "pack";
            while (man.some(function (m) { return same(m.folder, folder); })) folder += "-";
          }
          function go() {
            recs.forEach(function (r) { store.put({ path: FS_PREFIX + folder + "/" + r.rel, data: r.data }); });
            var entry = { timestamp: Date.now(), name: display, folder: folder, domains: a.domains };
            var arr = man.filter(function (m) { return m !== replaced; });
            if (replaced) arr.splice(man.indexOf(replaced), 0, entry); else arr.push(entry);
            store.put(manifestRecord(arr));
            var total = 0; recs.forEach(function (r) { total += r.data.byteLength; });
            sizeCache[folder + "|" + entry.timestamp] = total; saveSizes();
            result = { name: display, id: folder, size: total, format: meta.format, compatible: meta.format === COMPAT_FORMAT, replaced: !!replaced };
          }
          if (replaced) { var d = store.delete(packRange(folder)); d.onsuccess = go; } else go();
        }).catch(function (e) { retry = false; try { tx.abort(); } catch (x) {} reject(e); });
      });
    }).then(function (res) {
      var fin = o.enable ? setEnabled(res.id, true, { refresh: false }).then(function () { res.enabled = true; }) : Promise.resolve().then(function () { res.enabled = false; });
      return fin.then(function () {
        fire("add");
        if (o.refresh === false) return res;
        return refreshGame({ apply: !!o.enable || !!res.replaced }).then(function (r) { res.refresh = r; return res; }, function () { return res; });
      });
    });
  }

  /* ---------------------------------------------------------------- enable / disable / move / remove */
  function setEnabled(name, on, o) {
    o = o || {};
    return listAll().then(function (list) {
      var p = findPack(list, name);
      if (!p) throw err("not-found", "No such pack: " + name);
      return setSel(function (s) {
        var en = s.enabled.filter(function (x) { return x !== p.id; }), inc = s.incompat.filter(function (x) { return x !== p.id; });
        if (on) { en.push(p.id); if (p.format !== COMPAT_FORMAT) inc.push(p.id); }   // game keeps "incompatible but chosen" packs in a second list
        return { enabled: en, incompat: inc };
      }).then(function () {
        fire("enabled");
        var res = { name: p.name, id: p.id, enabled: !!on, applied: false, needsReload: !liveKind() };
        if (o.refresh === false) return res;
        return refreshGame({ apply: true, reload: o.reload }).then(function (r) { res.applied = !!r.applied; res.needsReload = !!r.needsReload; res.refresh = r; return res; });
      });
    });
  }
  function move(name, dir) {
    return listAll().then(function (list) {
      var p = findPack(list, name);
      if (!p) throw err("not-found", "No such pack: " + name);
      if (!p.enabled) throw err("not-found", "Pack is not enabled: " + p.name);
      return setSel(function (s) {
        var i = s.enabled.indexOf(p.id), j = dir === "up" ? i + 1 : i - 1;   // list is bottom -> top
        if (j < 0 || j >= s.enabled.length) return s;
        var t = s.enabled[i]; s.enabled[i] = s.enabled[j]; s.enabled[j] = t;
        return s;
      }).then(function (s) {
        fire("move");
        return refreshGame({ apply: true }).then(function (r) { return { name: p.name, id: p.id, order: s.enabled.length - 1 - s.enabled.indexOf(p.id), applied: !!r.applied, needsReload: !!r.needsReload }; });
      });
    });
  }
  function remove(name, o) {
    o = o || {};
    return listAll().then(function (list) {
      var p = findPack(list, name);
      if (!p) throw err("not-found", "No such pack: " + name);
      return openDb(false).then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx = db.transaction("filesystem", "readwrite"), store = tx.objectStore("filesystem");
          txDone(tx).then(resolve, reject);
          store.delete(packRange(p.id));
          readManifest(store).then(function (man) { store.put(manifestRecord(man.filter(function (m) { return m.folder !== p.id; }))); }).catch(function () { try { tx.abort(); } catch (e) {} });
        });
      }).then(function () {
        Object.keys(iconCache).forEach(function (k) { if (k.indexOf(p.id + "|") === 0) { try { URL.revokeObjectURL(iconCache[k]); } catch (e) {} delete iconCache[k]; } });
        return setSel(function (s) { return { enabled: s.enabled.filter(function (x) { return x !== p.id; }), incompat: s.incompat.filter(function (x) { return x !== p.id; }) }; });
      }).then(function () {
        fire("remove");
        var live = !!liveKind();
        // a pack that was ENABLED in a running game without a live link stays selected in the game's memory until it reloads
        var nr = !!p.enabled && !live;
        if (o.refresh === false) return { name: p.name, id: p.id, needsReload: nr };
        return refreshGame({ apply: p.enabled }).then(function () { return { name: p.name, id: p.id, needsReload: nr }; });
      });
    });
  }

  /* ---------------------------------------------------------------- telling the running game */
  // 1.8.8 (EaglerForge): ModAPI exposes the Java objects.  The refresh runs inside the game's own tick
  // (ModAPI "frame" event) because the game's filesystem reads are green-thread @Async calls.
  function modApiLive() {
    try { var m = window.ModAPI; return !!(m && m.mcinstance && m.mcinstance.$gameSettings && m.mcinstance.$mcResourcePackRepository && m.addEventListener); } catch (e) { return false; }
  }
  /* which live link to the running game exists: "188" (EaglerForge 1.8.8: repository.reconstruct), "112" (our EaglerForge
     1.12.2-fixed build: no reconstruct, the selected list is rebuilt here from gameSettings like vanilla 1.12 does), or null
     (stock 1.12.2 WASM / 1.5.2: storage only, the change applies on the next start). */
  function liveKind() {
    if (!modApiLive()) return null;
    try {
      var mc = ModAPI.mcinstance, rp = mc.$mcResourcePackRepository;
      if (VER === "1.8.8" && typeof rp.$reconstruct === "function") return "188";
      if (VER === "1.12.2" && typeof rp.$updateRepositoryEntriesAll === "function" && rp.$repositoryEntries && rp.$repositoryEntriesAll &&
        typeof mc.$gameSettings.$loadOptions === "function" && typeof ModAPI.promisify === "function" && ModAPI.util && typeof ModAPI.util.ustr === "function") return "112";
    } catch (e) {}
    return null;
  }
  // ModAPI.promisify() starts a TeaVM green thread (the only way JS can call Java methods that do async IndexedDB reads).
  function runOnJavaThread(fn, timeoutMs) {
    return new Promise(function (res, rej) {
      var t = setTimeout(function () { rej(err("storage", "game did not answer (timeout)")); }, timeoutMs || 8000);
      ModAPI.promisify(function () {
        try { return { ok: true, v: fn() }; } catch (e) { return { ok: false, e: String(e && (e.message || e)) }; }
      })().then(function (r) { clearTimeout(t); if (r && r.ok) res(r.v); else rej(err("storage", "game call failed: " + (r && r.e))); }, function (e) { clearTimeout(t); rej(e); });
    });
  }
  // NOTE (found by experiment): each promisified thread may make exactly ONE suspending Java call; a second async call in the same JS
  // function never resumes (the JS frame cannot be restored).  So every async Java call gets its own thread, chained from JS.
  function liveApply188(apply) {
    var mc = ModAPI.mcinstance, scr = mc.$currentScreen;
    var screenName = scr && scr.constructor && scr.constructor.name;
    var onRP = screenName === "nmcg_GuiScreenResourcePacks";
    var p = Promise.resolve();
    if (apply) {
      p = p.then(function () { mc.$gameSettings.$loadOptions(); })                       // storage -> in-memory resourcePacks / incompatibleResourcePacks (sync)
           .then(function () { return runOnJavaThread(function () { mc.$mcResourcePackRepository.$reconstruct(mc.$gameSettings); }); });   // rescan + rebuild enabled list
    }
    if (onRP) p = p.then(function () { return runOnJavaThread(function () { ModAPI.mcinstance.$currentScreen.$initGui(); }); });   // rebuild both lists (changed=false -> re-reads repository)
    else if (!apply) p = p.then(function () { return runOnJavaThread(function () { mc.$mcResourcePackRepository.$updateRepositoryEntriesAll(); }); });
    return p.then(function () {
      if (apply) { try { ModAPI.mcinstance.$scheduleResourcesRefresh(); } catch (e) {} }   // game thread reloads textures on its next tick
      return screenName;
    });
  }
  // 1.12.2-fixed (EaglerForge 1.12): gameSettings.loadOptions -> rescan -> rebuild the selected entries in settings order
  // (vanilla 1.12 does this in the ResourcePackRepository constructor) -> scheduleResourcesRefresh.
  function liveApply112(apply) {
    var mc = ModAPI.mcinstance, rp = mc.$mcResourcePackRepository, scr = mc.$currentScreen;
    var screenName = scr && scr.constructor && scr.constructor.name;
    var onRP = /GuiScreenResourcePacks/.test(String(screenName || ""));
    var p = Promise.resolve();
    if (apply) p = p.then(function () { return runOnJavaThread(function () { mc.$gameSettings.$loadOptions(); }); });
    p = p.then(function () { return runOnJavaThread(function () { rp.$updateRepositoryEntriesAll(); }); });
    if (apply) p = p.then(function () {
      var ustr = ModAPI.util.ustr, gs = mc.$gameSettings, L = gs.$resourcePacks, IL = gs.$incompatibleResourcePacks, all = rp.$repositoryEntriesAll, cur = rp.$repositoryEntries;
      var names = [], inc = {}, i, j;
      for (i = 0; i < L.$size(); i++) names.push(String(ustr(L.$get(i))));
      try { for (i = 0; i < IL.$size(); i++) inc[String(ustr(IL.$get(i)))] = 1; } catch (e) {}
      var picked = [];
      for (i = 0; i < names.length; i++) for (j = 0; j < all.$size(); j++) {
        var e = all.$get(j);
        if (String(ustr(e.$getResourcePackName())) === names[i]) { var fmt = 3; try { fmt = e.$getPackFormat(); } catch (x) {} if (fmt === 3 || inc[names[i]]) picked.push(e); break; }
      }
      cur.$clear(); picked.forEach(function (e) { cur.$add(e); });
    });
    if (onRP) p = p.then(function () { return runOnJavaThread(function () { ModAPI.mcinstance.$currentScreen.$initGui(); }); }).catch(function () {});
    return p.then(function () {
      if (apply) { try { ModAPI.mcinstance.$scheduleResourcesRefresh(); } catch (e) {} }
      return getSel().then(function (s) { liveSel = s; return screenName; });
    });
  }
  // stock 1.12.2 (no ModAPI): the Resource Packs screen rebuilds its lists in initGui(), which the game calls on a window resize.
  function nudgeResize() {
    var done = false;
    try {
      var c = document.querySelector("canvas");
      var host = (c && c.parentElement) || document.body;
      var old = host.style.width;
      host.style.width = (host.clientWidth - 2) + "px";
      window.dispatchEvent(new Event("resize"));
      setTimeout(function () { host.style.width = old; window.dispatchEvent(new Event("resize")); }, 120);
      done = true;
    } catch (e) {}
    return done;
  }
  var refreshQ = Promise.resolve();
  function refreshGame(o) {
    o = o || {};
    var apply = !!o.apply;
    // a moddable client may expose its own hook: window.achPacksHook = { refresh(apply:boolean) -> Promise<any> }
    if (window.achPacksHook && typeof window.achPacksHook.refresh === "function") {
      return Promise.resolve().then(function () { return window.achPacksHook.refresh(apply); }).then(function () { return { method: "hook", applied: apply, rescanned: true, needsReload: false }; },
        function (e) { return { method: "hook-failed", applied: false, rescanned: false, needsReload: true, error: String(e && e.message || e) }; });
    }
    var lk = liveKind();
    if (lk) {
      // serialise JS-side calls (the texture reload the game then performs takes seconds; avoid starting a new one on top of it from the UI)
      var q = refreshQ.then(function () { return lk === "188" ? liveApply188(apply) : liveApply112(apply); });
      refreshQ = q.then(function () {}, function () {});
      return q.then(function () { return { method: "modapi", applied: apply, rescanned: true, needsReload: false }; }, function (e) {
        return { method: "modapi-failed", applied: false, rescanned: false, needsReload: true, error: String(e && e.message || e) };
      });
    }
    // no live access to the game's Java objects
    if (apply) {
      if (o.reload === true) {
        try { window.onbeforeunload = null; } catch (e) {}
        setTimeout(function () { location.reload(); }, 50);
        return Promise.resolve({ method: "reload", applied: true, rescanned: true, needsReload: false });
      }
      return Promise.resolve({ method: "storage", applied: false, rescanned: nudgeResize(), needsReload: true });
    }
    return Promise.resolve({ method: "resize", applied: false, rescanned: nudgeResize(), needsReload: false });
  }

  /* ---------------------------------------------------------------- change events */
  var listeners = [], pollTimer = null, lastSig = null;
  function sig() {
    return openDb(false).then(function (db) {
      return readManifest(db.transaction("filesystem", "readonly").objectStore("filesystem"));
    }).then(function (man) { return JSON.stringify(man) + "|" + (localStorage.getItem(lsKey()) || ""); }, function () { return null; });
  }
  function fire(reason) {
    sig().then(function (s) { lastSig = s; });
    listeners.slice().forEach(function (cb) { try { cb(reason); } catch (e) { console.error(e); } });
  }
  function poll() {
    sig().then(function (s) {
      if (s === null) return;
      if (lastSig === null) { lastSig = s; return; }
      if (s !== lastSig) { lastSig = s; listeners.slice().forEach(function (cb) { try { cb("external"); } catch (e) { console.error(e); } }); }
    });
  }
  function onChange(cb) {
    if (typeof cb !== "function") return function () {};
    listeners.push(cb);
    if (!pollTimer) { sig().then(function (s) { lastSig = s; }); pollTimer = setInterval(poll, 1500); }
    return function () {
      var i = listeners.indexOf(cb); if (i >= 0) listeners.splice(i, 1);
      if (!listeners.length && pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    };
  }

  /* ---------------------------------------------------------------- ready */
  var readyP = null;
  function ready() {
    if (readyP) return readyP;
    readyP = (function () {
      var can = typeof indexedDB !== "undefined" && typeof DecompressionStream !== "undefined" && typeof CompressionStream !== "undefined" && typeof Blob !== "undefined";
      if (!can) return Promise.resolve({ version: VER, canWrite: false, live: false, reason: "browser lacks IndexedDB/DecompressionStream" });
      var t0 = Date.now();
      function wait() {   // the game creates its pack DB while booting; wait for it so we never create it first with a wrong name
        return resolveDbName(false).then(function (n) {
          if (n) return n;
          if (Date.now() - t0 > (window.achPacksBootWaitMs || 8000)) return resolveDbName(true);
          return sleep(250).then(wait);
        });
      }
      return wait().then(function (n) {
        return openDb(true).then(function () { return getSel(); }).then(function (sel) {
          liveSel = sel; installGuard();
          return { version: VER, canWrite: true, live: !!liveKind() || !!window.achPacksHook, db: n, optionsKey: lsKey() }; });
      }).catch(function (e) { readyP = null; return { version: VER, canWrite: false, live: false, reason: String(e && e.message || e) }; });
    })();
    return readyP;
  }
  function guard(fn) { return function () { var a = arguments; return ready().then(function (r) { if (!r.canWrite) throw err("unsupported", "Pack storage is not available: " + (r.reason || "unknown")); return fn.apply(null, a); }); }; }

  function inspect(blob, filename) {
    return checkInput(blob, filename).then(function (u8) {
      var a = analyse(u8);
      return readMetaOf(a).then(function (meta) {
        return { ok: true, name: baseName(filename), description: stripCodes(meta.description), format: meta.format, compatible: meta.format === COMPAT_FORMAT, files: a.files.length, bytes: a.total, synthesizedMeta: a.synthesized };
      });
    }).catch(function (e) { return { ok: false, code: e.code || "bad-zip", error: e.message }; });
  }

  window.achPacks = {
    version: VER,
    ready: ready,
    list: guard(listAll),
    inspect: inspect,
    add: guard(add),
    setEnabled: guard(setEnabled),
    remove: guard(remove),
    move: guard(move),
    onChange: onChange,
    refreshGame: refreshGame,
    limits: { maxBytes: MAX_BYTES }
  };
})();
