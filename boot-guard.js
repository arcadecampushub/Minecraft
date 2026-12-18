(function () {
  "use strict";
  if (window.__achBoot) return;
  var path = location.pathname;
  var versionMatch = /\/(1\.8\.8|1\.12\.2-fixed|1\.12\.2|1\.5\.2)\//.exec(path);
  var version = versionMatch ? versionMatch[1] : "game";
  var namespaces = { "1.8.8": "_eaglercraftX", "1.12.2-fixed": "_eaglercraft_1_12_2_fixed" };
  var ns = namespaces[version] || null;
  var bootKey = "achBoot." + version;
  var stuckAfterMs = 90000;
  var maxWatchMs = 15 * 60 * 1000;
  var state = { version: version, safeLevel: 0, emptyDbsRemoved: [], optionsMoved: false, finished: false };
  window.__achBoot = state;

  function readBoot() {
    try { return JSON.parse(localStorage.getItem(bootKey) || "null"); } catch (e) { return null; }
  }
  function writeBoot(v) {
    try {
      if (v) localStorage.setItem(bootKey, JSON.stringify(v));
      else localStorage.removeItem(bootKey);
    } catch (e) {}
  }

  var last = readBoot();
  var fails = 0;
  if (last && typeof last.start === "number" && typeof last.seen === "number") {
    var lastFails = typeof last.fails === "number" ? last.fails : 0;
    var age = Date.now() - last.seen;
    if (last.seen - last.start >= stuckAfterMs && age < 3 * 24 * 3600 * 1000) fails = lastFails + 1;
    else fails = lastFails;
  }
  if (/[?&]safe(=|&|$)/.test(location.search)) fails = Math.max(fails, 2);
  state.safeLevel = Math.min(fails, 2);

  if (state.safeLevel >= 1) {
    try { sessionStorage.removeItem("achMods.pending"); } catch (e) {}
  }
  if (state.safeLevel >= 2 && ns) {
    try {
      var optionsKey = ns + ".g";
      var current = localStorage.getItem(optionsKey);
      if (current != null) {
        if (localStorage.getItem(optionsKey + ".achSafe") == null) localStorage.setItem(optionsKey + ".achSafe", current);
        localStorage.removeItem(optionsKey);
        state.optionsMoved = true;
      }
    } catch (e) {}
  }

  function capped(promise, ms, fallback) {
    return Promise.race([promise, new Promise(function (resolve) { setTimeout(function () { resolve(fallback); }, ms); })]);
  }
  function inspectDb(name) {
    return new Promise(function (resolve) {
      var req;
      try { req = indexedDB.open(name); } catch (e) { resolve(null); return; }
      req.onupgradeneeded = function (e) {
        if (e.oldVersion === 0) { try { req.transaction.abort(); } catch (x) {} }
      };
      req.onsuccess = function () {
        var db = req.result, stores = db.objectStoreNames.length;
        db.close();
        resolve(stores);
      };
      req.onerror = function () { resolve(null); };
      req.onblocked = function () { resolve(null); };
    });
  }
  function dropDb(name) {
    return new Promise(function (resolve) {
      var req;
      try { req = indexedDB.deleteDatabase(name); } catch (e) { resolve(false); return; }
      req.onsuccess = function () { resolve(true); };
      req.onerror = function () { resolve(false); };
      req.onblocked = function () { resolve(false); };
    });
  }
  function fixEmptyDbs() {
    if (!window.indexedDB || typeof indexedDB.databases !== "function") return Promise.resolve([]);
    return indexedDB.databases().then(function (list) {
      var removed = [];
      return (list || []).reduce(function (chain, info) {
        return chain.then(function () {
          if (!info || typeof info.name !== "string" || !/eaglercraft|worlds|resourcePacks/i.test(info.name)) return;
          return capped(inspectDb(info.name), 2500, null).then(function (stores) {
            if (stores !== 0) return;
            return capped(dropDb(info.name), 2500, false).then(function (ok) { if (ok) removed.push(info.name); });
          });
        });
      }, Promise.resolve()).then(function () { return removed; });
    }).catch(function () { return []; });
  }

  var dbReady = capped(fixEmptyDbs(), 6000, []).then(function (removed) {
    state.emptyDbsRemoved = removed || [];
    return state.emptyDbsRemoved;
  });
  state.ready = dbReady;

  function reachedGame() {
    try {
      var mc = window.ModAPI && window.ModAPI.mcinstance;
      return !!(mc && (mc.$currentScreen || mc.$theWorld || mc.$world));
    } catch (e) { return false; }
  }

  function watch() {
    var start = Date.now();
    writeBoot({ start: start, seen: start, fails: fails });
    var timer = setInterval(function () {
      if (reachedGame()) {
        clearInterval(timer);
        state.finished = true;
        writeBoot(null);
        return;
      }
      var now = Date.now();
      if (now - start > maxWatchMs) { clearInterval(timer); return; }
      writeBoot({ start: start, seen: now, fails: fails });
    }, 3000);
  }

  state.start = function (run) {
    var started = false;
    function go() {
      if (started) return;
      started = true;
      if (ns) watch();
      run();
    }
    dbReady.then(go, go);
    setTimeout(go, 7000);
  };

  if (state.safeLevel > 0 || state.emptyDbsRemoved.length) {
    try { console.warn("[boot-guard] safe start level " + state.safeLevel); } catch (e) {}
  }
})();
