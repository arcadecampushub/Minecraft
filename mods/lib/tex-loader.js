/* tex-loader.js: ArcadeTex.load(modId, fileName, canvasFallbackFn[, w, h]) -> Promise<dataURL>
 * Tries <mods base>/tex/<modId>/<fileName> (a real PNG, e.g. AI generated) and resamples it to w x h; if it is missing
 * (404 / not a PNG) it uses the canvas fallback, so every mod works with zero PNG files present.
 * Base URL = directory of this script's /lib/ parent (same rule as lib/AsyncSink.js); window.ARCADE_MODS_BASE overrides.
 * The same code is inlined in every pack, so this lib is optional but recommended (one place for ArcadeTex.loaded/fallback stats). */
(function () {
  if (globalThis.ArcadeTex) return;
  var AC = {};
  AC.urlList = function () {
    var urls = [];
    try { new URLSearchParams(location.search).getAll("mod").forEach(function (u) { urls.push(u); }); } catch (e) { }
    try { (eaglercraftXOpts.Mods || []).forEach(function (u) { urls.push(u); }); } catch (e) { }
    try { if (document.currentScript && document.currentScript.src) urls.unshift(document.currentScript.src); } catch (e) { }
    return urls.filter(function (u) { return typeof u === "string" && !/^(data|blob):/.test(u); });
  };
  var SELF = (function () { try { return document.currentScript && document.currentScript.src; } catch (e) { return null; } })();
  AC.libUrl = function () {
    if (window.ARCADE_MODS_BASE) return window.ARCADE_MODS_BASE.replace(/\/?$/, "/") + "lib/AsyncSink.js";
    var urls = (SELF ? [SELF] : []).concat(AC.urlList()), i, u;
    for (i = 0; i < urls.length; i++) { u = urls[i]; var mm = u.match(/^(.*\/lib\/)(?:tex-loader|AsyncSink)\.js(\?|#|$)/); if (mm) return mm[1] + "AsyncSink.js"; }
    for (i = 0; i < urls.length; i++) { u = urls[i]; if (/^https?:|^\//.test(u)) { var m = u.match(/^(.*\/)(?:lib\/)?[^\/]*\.js(?:[?#].*)?$/); if (m) return m[1] + "lib/AsyncSink.js"; } }
    return null;
  };
    // ---- ArcadeTex: PNG-first texture loader (see lib/tex-loader.js; identical logic, inlined so every pack works alone) ----
    {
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
})();
