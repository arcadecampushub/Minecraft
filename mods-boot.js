/* Arcade Campus Hub: mods-boot.js. Loaded in <head> BEFORE the game. Never throws.
 * Decides which world-mod scripts this page load must run and hands them to EaglerForge:
 *   - eaglercraftXOpts.Mods = [absolute same-origin URLs]   (read by core/modloader.js)
 *   - eaglercraftXOptsHints.Mods = same (kept even if the page assigns the hints object later)
 *   - window.__achLoadedMods = [ids, in load order]
 *   - window.__achManifest = parsed manifest (or null), window.__achModsInfo = {base, manifestUrl}
 * Rules: sessionStorage['achMods.pending'] ({folder,display}) -> that world's mods (or defaults when the
 * world has no entry); {join:{target,kind}, ids:[...]} (join-gate.js) -> exactly those ids;
 * otherwise state.defaults (default []). `needs` is resolved topologically.
 * Mod base dir = the script's own directory, or <script data-base="...">. Manifest = <base>mods/mods.json.
 * `file` in the manifest is resolved against base (or base+"mods/" if it has no slash).
 * ?nomods in the page URL loads nothing. */
(function () {
  "use strict";
  var loaded = [], manifest = null, info = { base: "", manifestUrl: "" };
  try {
    var cs = document.currentScript, src = (cs && cs.src) || location.href;
    var baseAttr = cs && cs.getAttribute && cs.getAttribute("data-base");
    var base = new URL(baseAttr || ".", baseAttr ? location.href : src).href;
    if (!/\/$/.test(base)) base = base.replace(/[^\/]*$/, "");
    info.base = base; info.manifestUrl = new URL("mods/mods.json", base).href;
    window.__achModsInfo = info;

    var state = {};
    try { state = JSON.parse(localStorage.getItem("achMods.v3") || "{}") || {}; } catch (e) {}
    var pending = null;
    try { pending = JSON.parse(sessionStorage.getItem("achMods.pending") || "null"); } catch (e) {}
    var want = [];
    if (pending && pending.join && Array.isArray(pending.ids)) {
      // join-gate.js "Download all and play": exactly the host's world mods, in the host's order
      want = pending.ids;
    } else if (pending && typeof pending.folder === "string") {
      var w = state.worlds && Object.prototype.hasOwnProperty.call(state.worlds, pending.folder) ? state.worlds[pending.folder] : null;
      want = w && Array.isArray(w.ids) ? w.ids : (Array.isArray(state.defaults) ? state.defaults : []);
    } else if (Array.isArray(state.defaults)) want = state.defaults;
    want = want.filter(function (x) { return typeof x === "string"; });

    if (!/[?&]nomods(=|&|$)/.test(location.search) && !(window.__achBoot && window.__achBoot.safeLevel >= 1)) {
      try {
        var x = new XMLHttpRequest();
        x.open("GET", info.manifestUrl, false); // blocking on purpose: Mods must be set before the game starts
        x.send(null);
        if (x.status >= 200 && x.status < 300) manifest = JSON.parse(x.responseText);
      } catch (e) { manifest = null; }
    }
    var mods = manifest && Array.isArray(manifest.mods) ? manifest.mods : [];
    var byId = {};
    /* Game version from the page path: /1.8.8/, /1.12.2/, /1.12.2-fixed/, /1.5.2/ */
    var vm = /\/(1\.8\.8|1\.12\.2|1\.5\.2)(-[a-z]+)?\//.exec(location.pathname);
    var GV = vm ? vm[1] : "1.8.8";
    window.__achGameVersion = GV;
    /* only our EaglerForge builds can load gameplay mods; the old /1.12.2/ and /1.5.2/ pages have no mod loader */
    if (!(GV === "1.8.8" || /\/1\.12\.2-fixed\//.test(location.pathname))) mods = [];
    mods.forEach(function (m) {
      if (!m || typeof m.id !== "string") return;
      if (Array.isArray(m.versions) && m.versions.length && m.versions.indexOf(GV) < 0) return; // not for this version
      var f = (m.files && typeof m.files[GV] === "string") ? m.files[GV] : m.file;
      if (typeof f === "string") byId[m.id] = { file: f, needs: m.needs };
    });
    var seen = {}, order = [];
    function visit(id, depth) {
      if (seen[id] || !byId[id] || depth > 50) return;
      seen[id] = true;
      var needs = Array.isArray(byId[id].needs) ? byId[id].needs : [];
      needs.forEach(function (n) { visit(n, depth + 1); });
      order.push(id);
    }
    want.forEach(function (id) { visit(id, 0); });

    var urls = [];
    order.forEach(function (id) {
      try {
        var f = byId[id].file, u = new URL(f, /\//.test(f) ? base : base + "mods/");
        if (u.origin !== location.origin) return; // same origin only
        urls.push(u.href); loaded.push(id);
      } catch (e) {}
    });

    window.eaglercraftXOpts = window.eaglercraftXOpts || {};
    window.eaglercraftXOpts.Mods = (Array.isArray(window.eaglercraftXOpts.Mods) ? window.eaglercraftXOpts.Mods : []).concat(urls);
    // The page may later do `window.eaglercraftXOptsHints = {...}`: re-inject Mods through an accessor.
    var hints = window.eaglercraftXOptsHints;
    function inject(o) { try { if (o && typeof o === "object") o.Mods = urls.slice(); } catch (e) {} return o; }
    inject(hints);
    try {
      Object.defineProperty(window, "eaglercraftXOptsHints", {
        configurable: true, enumerable: true,
        get: function () { return hints; },
        set: function (v) { hints = inject(v); }
      });
    } catch (e) {}
  } catch (e) { try { console.warn("[mods-boot]", e); } catch (_) {} loaded = []; }
  window.__achManifest = manifest;
  window.__achLoadedMods = loaded;
})();
