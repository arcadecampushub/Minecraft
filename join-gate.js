/* Arcade Campus Hub: join-gate.js  (1.8.8 client; load AFTER mods-menu.js, e.g. <script src="../join-gate.js" defer>)
 *
 * "Download mods" screen for joining a shared (LAN) world or a server whose world mods this page doesn't run.
 *
 * Flow (Java side = trackJ.diff):
 *   host page:   on joining its own world the client sends its loaded world mods ({"ver":1,"ids":[...]},
 *                window.__achLoadedMods) to its integrated server (plugin channel "ACH|Mods"); the server
 *                forwards that JSON to every player who joins (S3F "ACH|Mods", right after Join Game).
 *   joiner page: Java calls window.achMods.checkJoin(json, target, kind)  (kind "lan" = relay join code,
 *                "server" = websocket address). Returning false makes Java leave the world at once and show
 *                the Multiplayer menu; this file then shows the full-screen "Download mods" screen.
 *                "Download all and play" -> sessionStorage['achMods.pending'] = {join:{target,kind}, ids:[...]}
 *                -> reload -> mods-boot.js loads exactly those ids -> on the first title-screen tick Java calls
 *                window.achMods.takePendingJoin() and connects to the same code / server again.
 *   Servers that never send "ACH|Mods" (vanilla, PatentSMP) are not affected.
 *
 * Look: uses the hub UI kit window.achUI (mods-menu.js) when it exists, otherwise a built-in Minecraft-style
 * screen (shadow DOM, same widgets/font). window.__achJoinGateView tells which one is showing.
 * Exposes on window.achMods: checkJoin, showJoinMismatch, takePendingJoin, compareJoinMods.
 * Never throws into the game. */
(function () {
  "use strict";
  if (window.__achJoinGate) return;
  window.__achJoinGate = true;

  var SS_PENDING = "achMods.pending", SS_JOINED = "achMods.joinedWith";
  var CS = document.currentScript;
  var SRC = (CS && CS.src) || "";
  var BASE = (window.__achModsInfo && window.__achModsInfo.base) || (SRC ? SRC.replace(/[?#].*$/, "").replace(/[^\/]*$/, "") : location.href.replace(/[^\/]*$/, ""));
  if (!/\/$/.test(BASE)) BASE += "/";
  var UI_BASE = (SRC ? SRC.replace(/[?#].*$/, "").replace(/[^\/]*$/, "") : BASE) + "ui/";
  var MANIFEST_URL = (window.__achModsInfo && window.__achModsInfo.manifestUrl) || new URL("mods/mods.json", BASE).href;
  var ID_RE = /^[A-Za-z0-9_.\-]{1,48}$/;

  function ssGet(k) { try { return JSON.parse(sessionStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function ssSet(k, v) { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function log() { try { console.log.apply(console, ["[join-gate]"].concat([].slice.call(arguments))); } catch (e) {} }

  /* ------------------------------------------------------------ catalog */
  var MAN = null;
  function manifest() {
    if (MAN) return MAN;
    var j = window.__achManifest;
    if (!j) { try { var x = new XMLHttpRequest(); x.open("GET", MANIFEST_URL, false); x.send(null); if (x.status >= 200 && x.status < 300) j = JSON.parse(x.responseText); } catch (e) {} }
    var byId = {};
    if (j && Array.isArray(j.mods)) j.mods.forEach(function (m) {
      if (m && typeof m.id === "string" && ID_RE.test(m.id) && !byId[m.id]) byId[m.id] = { id: m.id, name: String(m.name || m.id).slice(0, 60), file: typeof m.file === "string" ? m.file : "", affectsWorld: !!m.affectsWorld, needs: Array.isArray(m.needs) ? m.needs.filter(function (n) { return typeof n === "string"; }) : [] };
    });
    if (j) MAN = byId;
    return byId;
  }
  function modUrl(m) { try { return new URL(m.file, /\//.test(m.file) ? BASE : BASE + "mods/").href; } catch (e) { return ""; } }
  function loaded() { return Array.isArray(window.__achLoadedMods) ? window.__achLoadedMods.filter(function (x) { return typeof x === "string"; }) : []; }

  function parseHost(json) {
    var o = json;
    if (typeof o === "string") { try { o = JSON.parse(o); } catch (e) { o = null; } }
    if (!o || typeof o !== "object" || !Array.isArray(o.ids)) return null;
    var seen = {}, ids = [];
    o.ids.forEach(function (x) { if (typeof x === "string" && ID_RE.test(x) && !seen[x]) { seen[x] = 1; ids.push(x); } });
    return { ver: o.ver, ids: ids };
  }

  /* The joiner must run every host mod, and its world-changing (affectsWorld) mods must be exactly the
     host's, in the same order (block/item ids are assigned in load order). Extra non-world mods are fine. */
  function compareJoinMods(hostIds, have) {
    var man = manifest(), hs = {}, mine = {};
    have = have || loaded();
    hostIds.forEach(function (x) { hs[x] = 1; });
    have.forEach(function (x) { mine[x] = 1; });
    var missing = hostIds.filter(function (x) { return !mine[x]; });
    var unknown = hostIds.filter(function (x) { return !man[x] || !man[x].file; });
    var aw = function (x) { return !man[x] || man[x].affectsWorld; }; // unknown ids count as world-changing
    var hw = hostIds.filter(aw), mw = have.filter(aw);
    var extra = mw.filter(function (x) { return !hs[x]; });
    var orderOk = hw.join(",") === mw.join(",");
    return { ok: missing.length === 0 && orderOk, missing: missing, unknown: unknown, extra: extra, orderOk: orderOk };
  }

  /* ------------------------------------------------------------ Java hooks */
  function checkJoin(json, target, kind) {
    try {
      var host = parseHost(json);
      if (!host) return true; // malformed -> don't block
      var r = compareJoinMods(host.ids);
      log("host mods", host.ids, "loaded", loaded(), "->", r.ok ? "ok" : "MISMATCH", r);
      if (r.ok) { ssSet(SS_JOINED, null); return true; }
      var jt = { target: target == null ? null : String(target), kind: kind === "lan" ? "lan" : (kind ? "server" : null) };
      setTimeout(function () { showJoinMismatch(host, jt); }, 0); // let Java finish leaving the world first
      return false;
    } catch (e) { try { console.error("[join-gate]", e); } catch (_) {} return true; }
  }

  function takePendingJoin() {
    try {
      var p = ssGet(SS_PENDING);
      if (!p || !p.join || typeof p.join.target !== "string" || !p.join.target) return null;
      ssSet(SS_PENDING, null);
      ssSet(SS_JOINED, { target: p.join.target, ids: Array.isArray(p.ids) ? p.ids : [], t: Date.now() });
      return JSON.stringify({ target: p.join.target, kind: p.join.kind === "lan" ? "lan" : "server" });
    } catch (e) { return null; }
  }

  /* ------------------------------------------------------------ screen (Minecraft GUI look) */
  var hostEl = null, root = null, gui = null, view = null, fontOk = false, SC = 1, Wg = 320, Hg = 240, keyH = null, busy = false;
  function h(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function css() {
    var W = "url(\"" + UI_BASE + "widgets.png\")";
    return [
      ":host{all:initial}", "*{box-sizing:border-box}",
      ".gui{position:fixed;left:0;top:0;margin:0;padding:0;font-size:1px;cursor:default;image-rendering:pixelated;user-select:none;-webkit-user-select:none;overflow:hidden;pointer-events:auto;" +
        "background:linear-gradient(rgba(0,0,0,.75),rgba(0,0,0,.75)),url(\"" + UI_BASE + "options_background.png\") 0 0/32em 32em;background-color:#2b1e14}",
      ".a{position:absolute}",
      ".t{position:absolute;font-family:ACHMC,monospace;font-size:8em;line-height:1;height:1em;white-space:pre;color:var(--c,#fff);text-shadow:.125em .125em 0 var(--sh,#3f3f3f);font-weight:400;letter-spacing:0;-webkit-font-smoothing:none}",
      ".nf .t{font-family:monospace;font-weight:700;font-size:7.5em;letter-spacing:-.02em}",
      ".b{position:absolute;height:20em;padding:0;margin:0;border:0;background:none;font:inherit;outline:none;--v:66;cursor:default}",
      ".b .t{top:.75em;left:0;width:100%;text-align:center;--c:#e0e0e0;--sh:#383838}",
      ".b i{position:absolute;top:0;height:20em;background-image:" + W + ";background-size:256em 256em;background-repeat:no-repeat;pointer-events:none}",
      ".bl{left:0;width:calc(var(--lw)*1em);background-position:0 calc(var(--v)*-1em)}",
      ".br{left:calc(var(--lw)*1em);width:calc(var(--rw)*1em);background-position:calc((var(--rw) - 200)*1em) calc(var(--v)*-1em)}",
      ".b:hover:not(:disabled),.b:focus-visible{--v:86}.b:hover:not(:disabled) .t,.b:focus-visible .t{--c:#ffffa0;--sh:#3f3f28}",
      ".b:disabled{--v:46}.b:disabled .t{--c:#a0a0a0;--sh:#282828}",
      ".box{position:absolute;background:rgba(0,0,0,.55);border:1em solid #000;overflow-y:auto;overflow-x:hidden;scrollbar-width:none}",
      ".box::-webkit-scrollbar{display:none}"
    ].join("\n");
  }
  function computeScale() {
    var dpr = (window.__achRealDPR ? window.__achRealDPR() : window.devicePixelRatio) || 1, Wp = innerWidth * dpr, Hp = innerHeight * dpr, s = 1;
    while (s < 4 && Wp / (s + 1) >= 320 && Hp / (s + 1) >= 240) s++;
    if (window.__achGuiInfo && window.__achGuiInfo.scale >= 1) s = window.__achGuiInfo.scale;
    SC = s / dpr; Wg = Math.ceil(innerWidth / SC); Hg = Math.ceil(innerHeight / SC);
  }
  function txt(parent, s, x, y, color, center) {
    var t = h("div", "t", s); t.style.setProperty("--c", "#" + (color || "FFFFFF"));
    var sh = (color || "FFFFFF").match(/../g).map(function (c) { return ("0" + Math.floor(parseInt(c, 16) / 4).toString(16)).slice(-2); }).join("");
    t.style.setProperty("--sh", "#" + sh);
    t.style.top = (y / 8) + "em";
    if (center) { t.style.left = "0"; t.style.width = (Wg / 8) + "em"; t.style.textAlign = "center"; } else t.style.left = (x / 8) + "em";
    parent.appendChild(t); return t;
  }
  function button(parent, label, x, y, w, fn, disabled) {
    var b = h("button", "b"); b.type = "button";
    b.style.left = x + "em"; b.style.top = y + "em"; b.style.width = w + "em";
    var lw = Math.floor(w / 2); b.style.setProperty("--lw", lw); b.style.setProperty("--rw", w - lw);
    b.appendChild(h("i", "bl")); b.appendChild(h("i", "br")); b.appendChild(h("div", "t", label));
    if (disabled) b.disabled = true;
    b.addEventListener("click", function (e) { e.stopPropagation(); if (!b.disabled && fn) fn(b); });
    b.dataset.label = label;
    parent.appendChild(b); return b;
  }
  function wrapText(s, maxChars) {
    var words = String(s).split(" "), out = [], cur = "";
    words.forEach(function (w) { if ((cur + " " + w).trim().length > maxChars && cur) { out.push(cur); cur = w; } else cur = (cur ? cur + " " : "") + w; });
    if (cur) out.push(cur); return out;
  }
  function ensureHost() {
    if (hostEl && hostEl.isConnected) return;
    hostEl = document.createElement("div");
    hostEl.id = "ach-join-gate";
    ["position:fixed", "inset:0", "z-index:2147483647", "margin:0", "padding:0", "display:block"].forEach(function (kv) { var p = kv.split(":"); hostEl.style.setProperty(p[0], p.slice(1).join(":"), "important"); });
    root = hostEl.attachShadow({ mode: "open" });
    var st = h("style"); st.textContent = css(); root.appendChild(st);
    gui = h("div", "gui"); root.appendChild(gui);
    (document.body || document.documentElement).appendChild(hostEl);
    try {
      var ff = new FontFace("ACHMC", "url(" + JSON.stringify(UI_BASE + "mc.woff2") + ")");
      ff.load().then(function (f) { document.fonts.add(f); fontOk = true; if (view) render(); }, function () {});
    } catch (e) {}
  }
  function hide() {
    view = null; busy = false;
    if (hostEl) { hostEl.remove(); hostEl = null; }
    if (keyH) { window.removeEventListener("keydown", keyH, true); window.removeEventListener("keyup", keyH, true); keyH = null; }
    window.removeEventListener("resize", render);
  }

  /* ---- preferred look: the shared hub UI kit from mods-menu.js (window.achUI), when present */
  var kit = null, silentClose = false;
  function rowsFor(v) {
    var man = manifest(), rows = [];
    v.need.forEach(function (id) {
      var m = man[id];
      if (!m || !m.file) rows.push({ id: id, name: m ? m.name : id, st: "not available", c: "c" });
      else if (v.cmp.missing.indexOf(id) >= 0) rows.push({ id: id, name: m.name, st: "download", c: "e" });
      else rows.push({ id: id, name: m.name, st: "installed", c: "a" });
    });
    v.cmp.extra.forEach(function (id) { var m = man[id]; rows.push({ id: id, name: m ? m.name : id, st: "turned off", c: "7" }); });
    return rows;
  }
  function noteFor(v) {
    if (v.status) return [v.status, v.statusColor || "FFFFFF"];
    if (v.cmp.unknown.length) return ["Some mods are not available on this site, so you can't join this world.", "FF5555"];
    if (!v.join.target) return ["Unknown world address - install the mods from the Mods menu.", "FF5555"];
    return ["The game restarts once, then joins again automatically.", "A0A0A0"];
  }
  function kitOpen() {
    var ui = window.achUI;
    if (!ui || typeof ui.screen !== "function" || typeof ui.row !== "function" || typeof ui.paragraph !== "function") return false;
    try {
      kit = ui.screen({
        title: "Download mods", width: 300, closeOnEsc: true,
        body: function () {
          var v = view; if (!v) return [];
          var out = [ui.paragraph("You don't have all the mods necessary to join this world", "FFFF55"),
            ui.paragraph(v.stillMissing ? "The page was restarted, but some mods still didn't load." : "Joining without them would break the world (missing blocks and items).", "FF5555")];
          if (v.join && v.join.target) out.push(ui.paragraph((v.join.kind === "lan" ? "Shared world code: " : "Server: ") + v.join.target, "A0A0A0"));
          var rows = rowsFor(v);
          if (!rows.length) out.push(ui.paragraph("(this world uses no mods)", "AAAAAA"));
          rows.forEach(function (r) {
            var el = ui.row({ key: "jg:" + r.id, title: r.name, desc: r.id, status: "\u00a7" + r.c + r.st, icon: { letter: r.name.charAt(0) } });
            try { el.dataset.id = r.id; el.dataset.state = r.st; } catch (e) {}
            out.push(el);
          });
          var n = noteFor(v); out.push(ui.paragraph(n[0], n[1]));
          return out;
        },
        buttons: function () {
          var v = view || { cmp: { unknown: [] }, join: {} };
          return [
            { label: busy ? "Downloading..." : "Download all and play", keepOpen: true, disabled: busy || v.cmp.unknown.length > 0 || !v.join.target, onClick: function () { downloadAll(); return false; } },
            { label: "Cancel", disabled: busy }
          ];
        },
        onClose: function () { if (silentClose) return; kit = null; if (!busy) { log("cancel"); view = null; } }
      });
      return true;
    } catch (e) { try { console.warn("[join-gate] achUI failed, using built-in screen", e); } catch (_) {} kit = null; return false; }
  }

  function render() {
    if (!view) return;
    if (kit) { try { kit.refresh(); return; } catch (e) { kit = null; } }
    ensureHost(); computeScale();
    gui.textContent = ""; gui.style.fontSize = SC + "px"; gui.style.width = Wg + "em"; gui.style.height = Hg + "em";
    gui.classList.toggle("nf", !fontOk);
    var v = view, man = manifest(), y = 20;
    txt(gui, "Download mods", 0, y, "FFFFFF", true); y += 20;
    txt(gui, "You don't have all the mods necessary to join this world", 0, y, "FFFF55", true); y += 12;
    var sub = v.stillMissing ? "The page was restarted, but some mods still didn't load." :
      "Joining without them would break the world (missing blocks and items).";
    txt(gui, sub, 0, y, "FF5555", true); y += 12;
    if (v.join && v.join.target) txt(gui, (v.join.kind === "lan" ? "Shared world code: " : "Server: ") + v.join.target, 0, y, "A0A0A0", true);
    y += 16;

    var listTop = y, btnY = Hg - 52, listH = Math.max(30, btnY - 26 - listTop), boxW = Math.min(300, Wg - 20), bx = Math.floor((Wg - boxW) / 2);
    var box = h("div", "box a"); box.style.left = bx + "em"; box.style.top = listTop + "em"; box.style.width = boxW + "em"; box.style.height = listH + "em";
    gui.appendChild(box);
    var inner = h("div", "a"); inner.style.left = "0"; inner.style.top = "0"; inner.style.width = (boxW - 2) + "em"; box.appendChild(inner);
    var rows = [];
    v.need.forEach(function (id) {
      var m = man[id];
      if (!m || !m.file) rows.push([(m ? m.name : id), "not available", "FF5555", id]);
      else if (v.cmp.missing.indexOf(id) >= 0) rows.push([m.name, "download", "FFFF55", id]);
      else rows.push([m.name, "installed", "55FF55", id]);
    });
    if (v.cmp.extra.length) v.cmp.extra.forEach(function (id) { var m = man[id]; rows.push([(m ? m.name : id), "turned off", "AAAAAA", id]); });
    if (!rows.length) rows.push(["(this world uses no mods)", "", "AAAAAA", ""]);
    var ry = 4;
    rows.forEach(function (r) {
      var nameMax = Math.max(8, Math.floor((boxW - 90) / 6));
      var name = r[0].length > nameMax ? r[0].slice(0, nameMax - 1) + "\u2026" : r[0];
      var t1 = txt(inner, name, 6, ry, "FFFFFF"); t1.dataset.id = r[3];
      if (r[3] && r[3] !== r[0]) txt(inner, r[3], 6, ry + 10, "808080");
      var t2 = txt(inner, r[1], boxW - 8 - r[1].length * 6, ry, r[2]); t2.dataset.state = r[1];
      ry += 24;
    });
    inner.style.height = ry + "em";

    var noteY = listTop + listH + 6;
    if (v.status) txt(gui, v.status, 0, noteY, v.statusColor || "FFFFFF", true);
    else if (v.cmp.unknown.length) txt(gui, "Some mods are not available on this site, so you can't join this world.", 0, noteY, "FF5555", true);
    else if (!v.join.target) txt(gui, "Unknown world address - install the mods from the Mods menu.", 0, noteY, "FF5555", true);
    else txt(gui, "The game restarts once, then joins again automatically.", 0, noteY, "A0A0A0", true);

    var bw = Math.min(150, Math.floor((Wg - 30) / 2)), x0 = Math.floor(Wg / 2) - bw - 5;
    button(gui, busy ? "Downloading..." : "Download all and play", x0, btnY, bw, downloadAll, busy || v.cmp.unknown.length > 0 || !v.join.target).dataset.act = "download";
    button(gui, "Cancel", Math.floor(Wg / 2) + 5, btnY, bw, cancel, busy).dataset.act = "cancel";
  }

  function cancel() {
    log("cancel");
    hide();
    try { var c = document.querySelector("#game_frame canvas") || document.querySelector("canvas"); if (c) c.focus(); } catch (e) {}
  }

  function downloadAll() {
    if (!view || busy) return;
    var v = view, man = manifest();
    if (v.cmp.unknown.length || !v.join.target) return;
    busy = true; v.status = "Downloading mods..."; v.statusColor = "FFFFFF"; render();
    /* resolve `needs` in host order (mods-boot.js does the same, so the load order matches the host) */
    var ids = [], seen = {};
    (function visitAll() {
      function visit(id, d) { if (seen[id] || !man[id] || d > 50) return; seen[id] = 1; man[id].needs.forEach(function (n) { visit(n, d + 1); }); ids.push(id); }
      v.need.forEach(function (id) { visit(id, 0); });
    })();
    var done = 0;
    /* fetch every mod file once: checks they exist and warms the HTTP cache for the reload */
    Promise.all(ids.map(function (id) {
      return fetch(modUrl(man[id]), { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(id + ": HTTP " + r.status); return r.text(); })
        .then(function () { done++; if (view) { view.status = "Downloading mods... " + done + "/" + ids.length; render(); } });
    })).then(function () {
      ssSet(SS_PENDING, { join: { target: v.join.target, kind: v.join.kind || "server" }, ids: ids, t: Date.now() });
      if (view) { view.status = "Restarting the game..."; render(); }
      try { window.onbeforeunload = null; window.addEventListener("beforeunload", function (ev) { ev.stopImmediatePropagation(); }, true); } catch (e) {}
      log("reloading with", ids, "then joining", v.join);
      setTimeout(function () { try { location.reload(); } catch (e) {} }, 150);
    }, function (err) {
      busy = false;
      if (view) { view.status = "Download failed (" + (err && err.message || err) + "). Try again."; view.statusColor = "FF5555"; render(); }
    });
  }

  function showJoinMismatch(json, joinTarget) {
    try {
      var host = parseHost(json) || { ids: [] };
      var jt = joinTarget;
      if (typeof jt === "string") jt = { target: jt, kind: /^(wss?|https?):/i.test(jt) ? "server" : "lan" };
      jt = jt && typeof jt === "object" ? { target: jt.target == null ? null : String(jt.target), kind: jt.kind || null } : { target: null, kind: null };
      var prev = ssGet(SS_JOINED);
      view = { need: host.ids, cmp: compareJoinMods(host.ids), join: jt, stillMissing: !!(prev && prev.target === jt.target && Date.now() - prev.t < 120000) };
      ssSet(SS_JOINED, null);
      busy = false;
      try { document.exitPointerLock(); } catch (e) {}
      if (kit) { var k0 = kit; kit = null; silentClose = true; try { k0.close(); } catch (e) {} silentClose = false; }
      if (window.__achJoinGateNoKit !== true && kitOpen()) { window.__achJoinGateView = "achUI"; return true; }
      window.__achJoinGateView = "builtin";
      if (!keyH) {
        keyH = function (e) {
          if (!view) return;
          e.stopImmediatePropagation();
          if (e.type === "keydown" && e.key === "Escape" && !busy) { e.preventDefault(); cancel(); }
        };
        window.addEventListener("keydown", keyH, true); window.addEventListener("keyup", keyH, true);
        window.addEventListener("resize", render);
      }
      render();
      return true;
    } catch (e) { try { console.error("[join-gate]", e); } catch (_) {} return false; }
  }

  /* ------------------------------------------------------------ attach to window.achMods (mods-menu.js replaces the object when it loads) */
  var api = { checkJoin: checkJoin, showJoinMismatch: showJoinMismatch, takePendingJoin: takePendingJoin, compareJoinMods: function (ids, have) { return compareJoinMods(ids, have); } };
  function attach() {
    try {
      var m = window.achMods;
      if (!m || typeof m !== "object") { m = {}; window.achMods = m; }
      for (var k in api) if (m[k] !== api[k]) m[k] = api[k];
    } catch (e) {}
  }
  attach();
  /* (UIFIX) was setInterval(attach, 1000) forever. mods-menu.js assigns window.achMods once while the page loads;
     re-attach a few times after that, then stop. */
  var attachN = 0, attachIv = setInterval(function () { attach(); if (++attachN >= 30) clearInterval(attachIv); }, 1000);
  window.addEventListener("load", attach);
  window.__achJoinGateApi = api;
})();
