/* Arcade Campus Hub: in-game Mods menu for the Eaglercraft clients (1.8.8 and 1.12.2).
 *
 * What is real here:
 *  - CLIENT MODS: small HUD/graphics mods that run in the page around the game (FPS, CPS,
 *    keystrokes, zoom, brightness...). They work in singleplayer, LAN and on any server
 *    because they never touch the game's code.
 *  - RESOURCE PACKS: browsed on Modrinth and fed to the game's own pack importer.
 *  - SHARE/JOIN: a mod set becomes a short code / invite link. Opening one asks the joiner to
 *    add the same mods first. Servers listed in server-mods.json can REQUIRE mods: the
 *    connection is refused until the player has them.
 *  - It does NOT run Forge/Fabric .jar mods; the browser clients are compiled JavaScript with
 *    no mod loader, so that is not possible without rebuilding the clients.
 *
 * All UI is built with textContent in a shadow root; download URLs are limited to
 * cdn.modrinth.com. */
(function () {
  "use strict";
  if (window.__achMods) return;
  window.__achMods = true;

  var API = "https://api.modrinth.com/v2";
  var SCRIPT_SRC = (document.currentScript && document.currentScript.src) || "";
  var BASE = SCRIPT_SRC ? SCRIPT_SRC.replace(/[^\/]*$/, "") : "";
  var VER = (/\/(1\.8\.8|1\.12\.2)(\/|$)/.exec(location.pathname) || [0, /12/.test(document.title) ? "1.12.2" : "1.8.8"])[1];
  var OPENBTN = VER === "1.12.2" ? "Open Resource Pack Folder" : "Open resource pack";
  var LS = "achMods.v2";
  var MAX_MB = 60;

  /* ------------------------------------------------------------------ storage */
  var store = (function () {
    var d = {};
    try { d = JSON.parse(localStorage.getItem(LS) || "{}"); } catch (e) {}
    return { on: d.on || {}, opt: d.opt || {}, packs: d.packs || [], sets: d.sets || [] };
  })();
  function save() { try { localStorage.setItem(LS, JSON.stringify(store)); } catch (e) {} }

  /* ------------------------------------------------------------------ helpers */
  function h(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function cdn(u) { try { var x = new URL(u); return x.protocol === "https:" && x.hostname === "cdn.modrinth.com" ? x.href : ""; } catch (e) { return ""; } }
  function fmt(n) { return n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n); }
  function mb(b) { return (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + " MB"; }
  function gameCanvas() { return document.querySelector("#game_frame canvas") || document.querySelector("canvas"); }
  function inGameMenu() { return !document.pointerLockElement; }
  function pin(el, props) { props.forEach(function (kv) { el.style.setProperty(kv[0], kv[1], "important"); }); }

  /* ------------------------------------------------------------------ client mods */
  var hud = null;
  var fx = { zoomHeld: false };
  var cleanups = {};

  function hudBox(id, corner) {
    if (!hud) {
      hud = document.createElement("div");
      pin(hud, [["position", "fixed"], ["inset", "0"], ["pointer-events", "none"], ["z-index", "2147482000"], ["margin", "0"], ["width", "auto"], ["height", "auto"]]);
      var r = hud.attachShadow({ mode: "open" });
      var st = document.createElement("style");
      st.textContent = ".w{position:absolute;font:700 14px ui-monospace,Menlo,Consolas,monospace;color:#fff;text-shadow:2px 2px 0 #3f3f3f;background:rgba(0,0,0,.38);padding:3px 7px;white-space:pre}" +
        ".tl{top:6px;left:6px}.tr{top:6px;right:6px}.bl{bottom:6px;left:6px}.br{bottom:6px;right:6px}" +
        ".k{display:grid;grid-template-columns:repeat(3,32px);gap:3px;padding:0;background:none;text-shadow:none}.k i{display:block;height:32px;line-height:32px;text-align:center;font-style:normal;background:rgba(0,0,0,.4);border:2px solid rgba(0,0,0,.6);color:#fff;font-size:12px}.k i.d{background:rgba(255,255,255,.75);color:#000}" +
        ".bar{position:fixed;left:0;right:0;height:11vh;background:#000}.bar.t{top:0}.bar.b{bottom:0}";
      r.appendChild(st);
      (document.body || document.documentElement).appendChild(hud);
    }
    var root = hud.shadowRoot, found = root.querySelector("[data-id='" + id + "']");
    if (found) return found;
    var el = h("div", "w " + (corner || "tl")); el.dataset.id = id; root.appendChild(el); return el;
  }
  function removeHud(id) { if (!hud) return; var e = hud.shadowRoot.querySelector("[data-id='" + id + "']"); if (e) e.remove(); }

  function applyFx() {
    var c = gameCanvas(); if (!c) return;
    var f = [], t = "";
    if (store.on.bright) f.push("brightness(" + (store.opt.bright || 1.4) + ") contrast(1.05)");
    if (store.on.vibrance) f.push("saturate(" + (store.opt.vibrance || 1.5) + ")");
    if (store.on.zoom && fx.zoomHeld) t = "scale(" + (store.opt.zoom || 3) + ")";
    c.style.setProperty("filter", f.join(" ") || "none");
    c.style.setProperty("transform", t || "none");
    c.style.setProperty("transform-origin", "center center");
    c.style.setProperty("transition", store.on.zoom ? "transform .12s" : "none");
  }

  var CLIENT_MODS = [
    { id: "fps", name: "FPS Counter", desc: "Shows your frames per second in the corner.",
      start: function () {
        var el = hudBox("fps", "tl"), n = 0, last = performance.now(), run = true;
        (function loop(t) { if (!run) return; n++; if (t - last >= 500) { el.textContent = "FPS: " + Math.round(n * 1000 / (t - last)); n = 0; last = t; } requestAnimationFrame(loop); })(last);
        return function () { run = false; removeHud("fps"); };
      } },
    { id: "cps", name: "CPS Counter", desc: "Clicks per second, left and right.",
      start: function () {
        var el = hudBox("cps", "tl"), L = [], R = [];
        el.style.top = "34px";
        function dn(e) { (e.button === 2 ? R : L).push(performance.now()); }
        window.addEventListener("mousedown", dn, true);
        var iv = setInterval(function () { var n = performance.now(); L = L.filter(function (x) { return n - x < 1000; }); R = R.filter(function (x) { return n - x < 1000; }); el.textContent = "CPS: " + L.length + " | " + R.length; }, 150);
        return function () { window.removeEventListener("mousedown", dn, true); clearInterval(iv); removeHud("cps"); };
      } },
    { id: "keys", name: "Keystrokes", desc: "Shows W A S D, space and mouse buttons as you press them.",
      start: function () {
        var el = hudBox("keys", "bl"); el.classList.add("k");
        var layout = [null, "KeyW", null, "KeyA", "KeyS", "KeyD", "LMB", "Space", "RMB"], label = { KeyW: "W", KeyA: "A", KeyS: "S", KeyD: "D", Space: "SP", LMB: "L", RMB: "R" }, cells = {};
        layout.forEach(function (k) { var i = h("i", "", k ? label[k] : ""); if (!k) i.style.visibility = "hidden"; el.appendChild(i); if (k) cells[k] = i; });
        function set(k, on) { if (cells[k]) cells[k].classList.toggle("d", on); }
        function kd(e) { set(e.code, true); } function ku(e) { set(e.code, false); }
        function md(e) { set(e.button === 2 ? "RMB" : "LMB", true); } function mu(e) { set(e.button === 2 ? "RMB" : "LMB", false); }
        window.addEventListener("keydown", kd, true); window.addEventListener("keyup", ku, true);
        window.addEventListener("mousedown", md, true); window.addEventListener("mouseup", mu, true);
        return function () { window.removeEventListener("keydown", kd, true); window.removeEventListener("keyup", ku, true); window.removeEventListener("mousedown", md, true); window.removeEventListener("mouseup", mu, true); removeHud("keys"); };
      } },
    { id: "clock", name: "Clock & Playtime", desc: "Real time and how long this session has run.",
      start: function () {
        var el = hudBox("clock", "tr"), t0 = Date.now();
        function tick() { var s = Math.floor((Date.now() - t0) / 1000), d = new Date(); el.textContent = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + "  ·  " + Math.floor(s / 60) + "m " + (s % 60) + "s"; }
        tick(); var iv = setInterval(tick, 1000);
        return function () { clearInterval(iv); removeHud("clock"); };
      } },
    { id: "zoom", name: "Zoom (hold C)", desc: "Hold C to zoom in on what you're looking at.", opts: [{ k: "zoom", label: "Zoom", min: 1.5, max: 6, step: 0.5, def: 3 }],
      start: function () {
        function kd(e) { if (e.code === "KeyC" && !e.repeat && !e.ctrlKey && !e.metaKey) { fx.zoomHeld = true; applyFx(); } }
        function ku(e) { if (e.code === "KeyC") { fx.zoomHeld = false; applyFx(); } }
        window.addEventListener("keydown", kd, true); window.addEventListener("keyup", ku, true);
        return function () { window.removeEventListener("keydown", kd, true); window.removeEventListener("keyup", ku, true); fx.zoomHeld = false; applyFx(); };
      } },
    { id: "bright", name: "Fullbright", desc: "Brightens the whole picture so caves and nights are easier to see.", opts: [{ k: "bright", label: "Brightness", min: 1, max: 2.2, step: 0.1, def: 1.4 }],
      start: function () { applyFx(); return function () { applyFx(); }; } },
    { id: "vibrance", name: "Vibrance", desc: "Richer colours.", opts: [{ k: "vibrance", label: "Vibrance", min: 1, max: 2.5, step: 0.1, def: 1.5 }],
      start: function () { applyFx(); return function () { applyFx(); }; } },
    { id: "cinema", name: "Cinematic Bars", desc: "Black bars top and bottom for screenshots and videos.",
      start: function () {
        var t = hudBox("bar-t", ""), b = hudBox("bar-b", ""); t.className = "bar t"; b.className = "bar b";
        return function () { removeHud("bar-t"); removeHud("bar-b"); };
      } }
  ];
  function modById(id) { return CLIENT_MODS.filter(function (m) { return m.id === id; })[0]; }
  function setMod(id, on) {
    var m = modById(id); if (!m) return;
    store.on[id] = !!on; save();
    if (cleanups[id]) { try { cleanups[id](); } catch (e) {} delete cleanups[id]; }
    if (on) { try { cleanups[id] = m.start() || null; } catch (e) { console.warn("[mods]", id, e); } }
    applyFx();
  }
  function optVal(o) { return store.opt[o.k] != null ? store.opt[o.k] : o.def; }

  /* ------------------------------------------------------------------ share codes & requirements */
  function b64e(s) { return btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
  function b64d(s) { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return decodeURIComponent(escape(atob(s))); }
  function currentSet() {
    return { v: 1, ver: VER, m: CLIENT_MODS.filter(function (m) { return store.on[m.id]; }).map(function (m) { return m.id; }),
      o: store.opt, p: store.packs.map(function (p) { return { id: p.id, t: p.title }; }) };
  }
  function makeCode() { return b64e(JSON.stringify(currentSet())); }
  function parseCode(code) {
    try {
      var d = JSON.parse(b64d(String(code).trim()));
      if (!d || d.v !== 1 || !Array.isArray(d.m)) return null;
      d.m = d.m.filter(function (id) { return !!modById(id); });
      d.p = (Array.isArray(d.p) ? d.p : []).filter(function (p) { return p && /^[A-Za-z0-9]{6,12}$/.test(p.id); }).slice(0, 12)
        .map(function (p) { return { id: p.id, t: String(p.t || p.id).slice(0, 60) }; });
      d.o = (d.o && typeof d.o === "object") ? d.o : {};
      return d;
    } catch (e) { return null; }
  }
  function inviteLink() { var u = new URL(location.href); u.searchParams.set("mods", makeCode()); u.hash = ""; return u.href; }
  function missing(set) {
    return { mods: set.m.filter(function (id) { return !store.on[id]; }),
      packs: set.p.filter(function (p) { return !store.packs.some(function (x) { return x.id === p.id; }); }) };
  }
  function applySet(set, packsToo, done) {
    set.m.forEach(function (id) { setMod(id, true); });
    Object.keys(set.o).forEach(function (k) { var n = Number(set.o[k]); if (isFinite(n) && n >= 0 && n <= 10) store.opt[k] = n; });
    save(); applyFx();
    var miss = missing(set).packs;
    if (!packsToo || !miss.length) { if (done) done(); return; }
    var left = miss.length;
    miss.forEach(function (p) { installPack({ id: p.id, title: p.t }, function () { if (--left === 0 && done) done(); }); });
  }

  /* server rules */
  var RULES = [];
  fetch(BASE + "server-mods.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) { if (j && Array.isArray(j.rules)) RULES = j.rules; }).catch(function () {});
  function ruleFor(url) {
    var host = ""; try { host = new URL(url).host; } catch (e) { return null; }
    for (var i = 0; i < RULES.length; i++) if (RULES[i].match && host === RULES[i].match) return RULES[i];
    return null;
  }
  function ruleSet(r) { return { v: 1, m: (r.requireMods || []).filter(modById), p: (r.requirePacks || []).map(function (id) { return { id: id, t: id }; }), o: {} }; }

  /* Refuse connections to servers that require mods the player hasn't added. */
  (function () {
    var NativeWS = window.WebSocket;
    if (!NativeWS) return;
    function GuardedWS(url, protocols) {
      var rule = ruleFor(url);
      if (rule) {
        var need = ruleSet(rule), miss = missing(need);
        if (miss.mods.length || miss.packs.length) {
          setTimeout(function () { openRequired(need, rule.name || rule.match, false); }, 0);
          throw new DOMException("This server requires mods. Add them in the Mods menu, then join again.", "SecurityError");
        }
      }
      return protocols === undefined ? new NativeWS(url) : new NativeWS(url, protocols);
    }
    GuardedWS.prototype = NativeWS.prototype;
    ["CONNECTING", "OPEN", "CLOSING", "CLOSED"].forEach(function (k) { GuardedWS[k] = NativeWS[k]; });
    window.WebSocket = GuardedWS;
  })();

  /* ------------------------------------------------------------------ file-chooser bridge (resource packs) */
  var queue = [];
  var nativeClick = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () {
    if (this.type === "file" && queue.length && /zip/i.test(this.accept || "")) {
      var f = queue.shift(), el = this;
      try {
        var dt = new DataTransfer(); dt.items.add(f); el.files = dt.files;
        setTimeout(function () { el.dispatchEvent(new Event("change", { bubbles: true })); }, 80);
        toast("Added " + f.name + " to the game." + (queue.length ? " " + queue.length + " more waiting: press " + OPENBTN + " again." : " Select it in the list to turn it on."));
      } catch (e) { queue.unshift(f); return nativeClick.apply(this, arguments); }
      render(); return;
    }
    return nativeClick.apply(this, arguments);
  };

  function installPack(proj, cb) {
    var id = proj.project_id || proj.id;
    var u = API + "/project/" + encodeURIComponent(id) + "/version?game_versions=" + encodeURIComponent(JSON.stringify([VER]));
    fetch(u).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (vs) {
      var file = null;
      for (var i = 0; i < vs.length && !file; i++) { var fl = vs[i].files || []; file = fl.filter(function (x) { return x.primary; })[0] || fl[0]; }
      var url = file && cdn(file.url);
      if (!url || !/\.zip$/i.test(file.filename)) throw new Error("No zip for " + VER + ".");
      if (file.size > MAX_MB * 1048576) throw new Error(proj.title + " is " + mb(file.size) + ". Over " + MAX_MB + " MB can freeze the browser.");
      return fetch(url).then(function (r) { if (!r.ok) throw 0; return r.blob(); }).then(function (b) {
        queue.push(new File([b], file.filename.replace(/[^\w .()+\-]/g, "_"), { type: "application/zip" }));
        if (!store.packs.some(function (x) { return x.id === id; })) store.packs.push({ id: id, title: proj.title, slug: proj.slug || "", icon: proj.icon_url || proj.icon || "" });
        save(); toast(proj.title + " is ready. In the game press " + OPENBTN + " (Options > Resource Packs).");
      });
    }).catch(function (e) { toast((e && e.message) || "Download failed. Check your connection.", true); })
      .then(function () { render(); if (cb) cb(); });
  }

  /* ------------------------------------------------------------------ Minecraft-style UI */
  var host = document.createElement("div");
  host.id = "ach-mods-host";
  pin(host, [["position", "fixed"], ["inset", "0"], ["pointer-events", "none"], ["z-index", "2147483647"], ["margin", "0"], ["width", "auto"], ["height", "auto"]]);
  var root = host.attachShadow({ mode: "open" });

  function dirtURL() {
    var c = document.createElement("canvas"); c.width = c.height = 16;
    var x = c.getContext("2d"), seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (var j = 0; j < 16; j++) for (var i = 0; i < 16; i++) {
      var v = 70 + Math.floor(rnd() * 34); x.fillStyle = "rgb(" + (v + 22) + "," + (v + 4) + "," + (v - 24) + ")"; x.fillRect(i, j, 1, 1);
    }
    return c.toDataURL();
  }
  var css = document.createElement("style");
  css.textContent = [
    "*{box-sizing:border-box}",
    ".mc{font:700 15px ui-monospace,'DejaVu Sans Mono',Menlo,Consolas,monospace;color:#fff;text-shadow:2px 2px 0 #3f3f3f;letter-spacing:0}",
    ".btn{pointer-events:auto;cursor:pointer;display:inline-block;min-width:200px;height:38px;padding:0 14px;color:#e0e0e0;background:#757575;border:2px solid #000;box-shadow:inset 3px 3px 0 #b6b6b6,inset -3px -3px 0 #4a4a4a}",
    ".btn:hover,.btn:focus-visible{background:#6f7fb5;color:#ffffa0;outline:none}",
    ".btn:disabled{background:#4a4a4a;color:#999;cursor:default;box-shadow:inset 3px 3px 0 #666,inset -3px -3px 0 #333}",
    ".btn.sm{min-width:0;height:30px;padding:0 10px}.btn.on{color:#8dff8d}.btn.off{color:#ff9d9d}.btn.del{color:#ffb0b0}",
    ".launch{position:fixed;bottom:8px;right:8px;min-width:0;height:34px}.launch[hidden]{display:none}",
    ".launch .n{background:#e0a43a;color:#000;text-shadow:none;margin-left:8px;padding:1px 6px}",
    ".screen{position:fixed;inset:0;pointer-events:auto;display:flex;flex-direction:column;align-items:center;background:linear-gradient(rgba(0,0,0,.55),rgba(0,0,0,.55)),var(--dirt);background-size:auto,64px 64px;image-rendering:pixelated}",
    ".screen[hidden]{display:none}",
    ".title{margin:14px 0 8px;font-size:20px}",
    ".tabs{display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap;justify-content:center}",
    ".tabs .btn{min-width:150px}.tabs .btn[aria-selected=true]{background:#4b4b4b;color:#fff;box-shadow:inset 3px 3px 0 #2a2a2a,inset -3px -3px 0 #666}",
    ".list{width:min(700px,94vw);flex:1;min-height:0;overflow:auto;background:rgba(0,0,0,.62);border:2px solid #000;padding:6px}",
    ".row{display:flex;gap:10px;align-items:center;padding:7px;border:2px solid transparent;min-height:56px}",
    ".row:hover{border-color:#fff}",
    ".ic{flex:0 0 44px;width:44px;height:44px;background:#3a3a3a;border:2px solid #000;image-rendering:pixelated;object-fit:cover;display:grid;place-items:center;font-size:18px}",
    ".rb{flex:1;min-width:0}.rb b{display:block;overflow-wrap:anywhere}.d{color:#a8a8a8;font-size:12px;font-weight:400;text-shadow:none;line-height:1.35}",
    ".opt{display:flex;align-items:center;gap:8px;margin-top:4px;font-size:12px;font-weight:400}.opt input{width:140px;accent-color:#6f7fb5;pointer-events:auto}",
    ".bar{display:flex;gap:8px;width:min(700px,94vw);margin-bottom:8px}.list .bar{width:auto;padding:0 6px}",
    "input[type=text],input[type=search]{pointer-events:auto;flex:1;min-width:0;height:34px;background:#000;color:#fff;border:2px solid #a0a0a0;padding:0 8px;font:inherit;text-shadow:none}",
    "select{pointer-events:auto;height:34px;background:#000;color:#fff;border:2px solid #a0a0a0;font:inherit}",
    ".foot{padding:10px;display:flex;gap:8px;justify-content:center}",
    ".note{padding:8px;color:#c8c8c8;font-weight:400;font-size:13px;line-height:1.5;text-shadow:none}.note b{color:#fff}",
    ".toast{position:fixed;left:50%;transform:translateX(-50%);bottom:64px;max-width:min(620px,92vw);background:#000;border:2px solid #a0a0a0;padding:9px 14px;font-weight:400;font-size:13px;pointer-events:none;z-index:5}.toast.err{border-color:#ff5555;color:#ffb0b0}.toast[hidden]{display:none}",
    ".code{font-weight:400;font-size:12px;word-break:break-all;background:#000;border:2px solid #555;padding:6px;margin:4px 6px 8px;text-shadow:none;color:#bfe3ff;max-height:76px;overflow:auto}",
    ".modal{width:min(560px,92vw);margin:auto;background:rgba(0,0,0,.78);border:2px solid #fff;padding:18px;display:flex;flex-direction:column;gap:6px}"
  ].join("");
  root.appendChild(css);
  var dirt = "url(" + dirtURL() + ")";

  function btn(label, cls, fn) { var b = h("button", "btn mc" + (cls ? " " + cls : ""), label); b.type = "button"; b.addEventListener("click", function () { fn(b); }); return b; }

  var launch = btn("⚒ Mods", "launch", function () { openMenu(); });
  var screen = h("div", "screen mc"); screen.hidden = true; screen.style.setProperty("--dirt", dirt);
  var toastEl = h("div", "toast mc"); toastEl.hidden = true;
  root.appendChild(launch); root.appendChild(screen); root.appendChild(toastEl);

  ["keydown", "keyup", "keypress", "mousedown", "mouseup", "wheel", "contextmenu", "pointerdown", "click"].forEach(function (ev) {
    host.addEventListener(ev, function (e) { e.stopPropagation(); }, false);
  });

  var tab = "mods", open = false, toastTimer, requiredView = null;
  function toast(msg, err) {
    toastEl.textContent = msg; toastEl.className = "toast mc" + (err ? " err" : ""); toastEl.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastEl.hidden = true; }, 9000);
  }
  function openMenu(t) { if (t) tab = t; open = true; requiredView = null; try { document.exitPointerLock(); } catch (e) {} render(); }
  function closeMenu() { open = false; requiredView = null; render(); }

  function viewMods(list) {
    list.appendChild(h("div", "note", "Client mods work in singleplayer, on LAN and on any server. Turn them on or off any time."));
    CLIENT_MODS.forEach(function (m) {
      var row = h("div", "row"), ic = h("div", "ic", m.name.charAt(0)), rb = h("div", "rb");
      rb.appendChild(h("b", "", m.name)); rb.appendChild(h("div", "d", m.desc));
      if (m.opts && store.on[m.id]) m.opts.forEach(function (o) {
        var w = h("div", "opt"); w.appendChild(h("span", "", o.label));
        var r = document.createElement("input"); r.type = "range"; r.min = o.min; r.max = o.max; r.step = o.step; r.value = optVal(o);
        var val = h("span", "", String(r.value));
        r.addEventListener("input", function () { store.opt[o.k] = Number(r.value); val.textContent = r.value; save(); applyFx(); });
        w.appendChild(r); w.appendChild(val); rb.appendChild(w);
      });
      var on = !!store.on[m.id];
      var b = btn(on ? "ON" : "OFF", "sm " + (on ? "on" : "off"), function () { setMod(m.id, !store.on[m.id]); render(); });
      b.style.minWidth = "70px";
      row.appendChild(ic); row.appendChild(rb); row.appendChild(b); list.appendChild(row);
    });
  }

  var S = { q: "", sort: "downloads", hits: [], total: 0, offset: 0, busy: false, loaded: false, err: false, seq: 0 };
  function search(reset) {
    var my = ++S.seq; if (reset) { S.offset = 0; S.hits = []; }
    S.busy = true; render();
    var f = JSON.stringify([["versions:" + VER], ["project_type:resourcepack"]]);
    fetch(API + "/search?limit=15&offset=" + S.offset + "&index=" + S.sort + "&facets=" + encodeURIComponent(f) + (S.q ? "&query=" + encodeURIComponent(S.q) : ""))
      .then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
        if (my !== S.seq) return; S.hits = S.hits.concat(d.hits); S.total = d.total_hits; S.offset += d.hits.length; S.loaded = true; S.err = false;
      }).catch(function () { if (my === S.seq) { S.err = true; S.loaded = true; } })
      .then(function () { if (my === S.seq) { S.busy = false; render(); } });
  }
  function viewPacks(list, barHost) {
    var bar = h("div", "bar"), q = document.createElement("input"); q.type = "search"; q.placeholder = "Search resource packs"; q.value = S.q;
    var go = btn("Search", "sm", function () { S.q = q.value.trim(); search(true); });
    q.addEventListener("keydown", function (e) { if (e.key === "Enter") go.click(); });
    var sel = document.createElement("select");
    [["downloads", "Popular"], ["follows", "Followed"], ["updated", "Updated"], ["relevance", "Best match"]].forEach(function (o) { var op = document.createElement("option"); op.value = o[0]; op.textContent = o[1]; if (o[0] === S.sort) op.selected = true; sel.appendChild(op); });
    sel.addEventListener("change", function () { S.sort = sel.value; search(true); });
    bar.appendChild(q); bar.appendChild(go); bar.appendChild(sel); barHost.appendChild(bar);
    list.appendChild(h("div", "note", queue.length ? queue.length + " pack(s) ready. In the game press " + OPENBTN + " (Options > Resource Packs) once for each." : "Add a pack, then press " + OPENBTN + " in Options > Resource Packs. It goes in automatically."));
    if (!S.loaded && !S.busy) search(true);
    if (S.err) list.appendChild(h("div", "note", "Couldn't reach Modrinth. Try again in a moment."));
    S.hits.forEach(function (p) {
      var row = h("div", "row"), ic = cdn(p.icon_url), im;
      if (ic) { im = h("img", "ic"); im.src = ic; im.alt = ""; im.loading = "lazy"; } else im = h("div", "ic", "?");
      var rb = h("div", "rb"); rb.appendChild(h("b", "", p.title)); rb.appendChild(h("div", "d", p.description)); rb.appendChild(h("div", "d", "by " + p.author + "  ·  " + fmt(p.downloads) + " downloads"));
      var has = store.packs.some(function (x) { return x.id === p.project_id; });
      var b = btn(has ? "Added" : "Add", "sm", function (bb) { bb.disabled = true; bb.textContent = "…"; installPack(p); });
      b.style.minWidth = "80px"; row.appendChild(im); row.appendChild(rb); row.appendChild(b); list.appendChild(row);
    });
    if (S.busy) list.appendChild(h("div", "note", "Loading…"));
    else if (S.loaded && !S.hits.length && !S.err) list.appendChild(h("div", "note", "No packs matched."));
    if (!S.busy && S.hits.length && S.hits.length < S.total) { var more = btn("Load more", "sm", function () { search(false); }); more.style.margin = "8px auto"; more.style.display = "block"; list.appendChild(more); }
  }

  function copy(text, okMsg) {
    var fin = function (ok) { toast(ok ? okMsg : "Couldn't copy. Select the text and copy it by hand.", !ok); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { fin(true); }, function () { fin(false); }); else fin(false);
  }
  function viewShare(list) {
    var code = makeCode();
    list.appendChild(h("div", "note", "Send this to friends. When they open the link they'll be asked to add the same mods before they play, whether you're on LAN, a server or a shared world."));
    list.appendChild(h("div", "code", code));
    var r1 = h("div", "bar");
    r1.appendChild(btn("Copy invite link", "sm", function () { copy(inviteLink(), "Invite link copied. Share it with whoever is joining."); }));
    r1.appendChild(btn("Copy code only", "sm", function () { copy(code, "Mod code copied."); }));
    list.appendChild(r1);
    list.appendChild(h("div", "note", "Got a code or link? Paste it here:"));
    var r2 = h("div", "bar"), inp = document.createElement("input"); inp.type = "text"; inp.placeholder = "Paste a mod code or invite link";
    r2.appendChild(inp);
    r2.appendChild(btn("Apply", "sm", function () {
      var v = inp.value.trim(), m = /[?&]mods=([^&#\s]+)/.exec(v), set = parseCode(m ? m[1] : v);
      if (!set) { toast("That isn't a valid mod code.", true); return; }
      openRequired(set, "Shared mod set", true);
    }));
    list.appendChild(r2);

    list.appendChild(h("div", "note", "Saved sets (for example one per world):"));
    var r3 = h("div", "bar"), nm = document.createElement("input"); nm.type = "text"; nm.placeholder = "Name, e.g. Survival world"; nm.maxLength = 40;
    r3.appendChild(nm);
    r3.appendChild(btn("Save current", "sm", function () {
      var name = nm.value.trim(); if (!name) { toast("Give the set a name.", true); return; }
      store.sets = store.sets.filter(function (s) { return s.name !== name; });
      store.sets.push({ name: name, ver: VER, code: makeCode() }); save(); toast("Saved " + name + "."); render();
    }));
    list.appendChild(r3);
    store.sets.filter(function (s) { return s.ver === VER; }).forEach(function (s) {
      var set = parseCode(s.code); if (!set) return;
      var row = h("div", "row"), rb = h("div", "rb"); rb.appendChild(h("b", "", s.name));
      rb.appendChild(h("div", "d", set.m.length + " client mod(s), " + set.p.length + " pack(s)"));
      row.appendChild(rb);
      row.appendChild(btn("Load", "sm", function () { openRequired(set, s.name, true); }));
      row.appendChild(btn("Delete", "sm del", function () { store.sets = store.sets.filter(function (x) { return x !== s; }); save(); render(); }));
      list.appendChild(row);
    });
    if (RULES.length) {
      list.appendChild(h("div", "note", "Servers with required mods:"));
      RULES.forEach(function (r) {
        var need = ruleSet(r), miss = missing(need), ok = !miss.mods.length && !miss.packs.length;
        var row = h("div", "row"), rb = h("div", "rb"); rb.appendChild(h("b", "", r.name || r.match));
        rb.appendChild(h("div", "d", (need.m.length + need.p.length) ? "Needs: " + need.m.map(function (id) { return modById(id).name; }).concat(need.p.map(function (p) { return "pack " + p.id; })).join(", ") : "No mods required"));
        row.appendChild(rb); row.appendChild(h("b", "", ok ? "Ready" : "Missing"));
        if (!ok) row.appendChild(btn("Add", "sm", function () { openRequired(need, r.name || r.match, true); }));
        list.appendChild(row);
      });
    }
  }

  function openRequired(set, label, voluntary) {
    open = true; requiredView = { set: set, label: label, voluntary: voluntary }; try { document.exitPointerLock(); } catch (e) {} render();
  }
  function viewRequired(wrap) {
    var rv = requiredView, miss = missing(rv.set);
    var box = h("div", "modal");
    box.appendChild(h("div", "title", rv.voluntary ? "Apply mod set" : "Mods required"));
    box.appendChild(h("div", "note", rv.voluntary ? "\u201c" + rv.label + "\u201d includes:" : "\u201c" + rv.label + "\u201d needs these mods before you can play:"));
    var any = false;
    rv.set.m.forEach(function (id) { any = true; box.appendChild(h("div", "note", (store.on[id] ? "✔ " : "• ") + modById(id).name + (store.on[id] ? "  (already on)" : ""))); });
    rv.set.p.forEach(function (p) { any = true; var has = store.packs.some(function (x) { return x.id === p.id; }); box.appendChild(h("div", "note", (has ? "✔ " : "• ") + "Resource pack: " + p.t + (has ? "  (already added)" : ""))); });
    if (!any) box.appendChild(h("div", "note", "Nothing to add."));
    var row = h("div", "foot"), done = !miss.mods.length && !miss.packs.length;
    row.appendChild(btn(done ? "Continue" : (miss.packs.length ? "Add all & download packs" : "Add all"), "", function (b) {
      b.disabled = true; b.textContent = "Adding…";
      applySet(rv.set, true, function () {
        requiredView = null; open = false; render();
        toast(queue.length ? "Done. Press " + OPENBTN + " in Options > Resource Packs to finish adding " + queue.length + " pack(s)." : "Mods added. You're ready.");
      });
    }));
    row.appendChild(btn(rv.voluntary ? "Cancel" : "Close", "", function () { requiredView = null; open = false; render(); }));
    box.appendChild(row);
    if (!rv.voluntary) box.appendChild(h("div", "note", "After adding, join again."));
    wrap.appendChild(box);
  }

  function render() {
    launch.textContent = "⚒ Mods";
    if (queue.length) launch.appendChild(h("span", "n", String(queue.length)));
    launch.hidden = open || !inGameMenu();
    screen.hidden = !open;
    if (!open) return;
    var old = screen.querySelector(".list"), sc = old ? old.scrollTop : 0;
    screen.textContent = "";
    if (requiredView) { viewRequired(screen); return; }
    screen.appendChild(h("div", "title", "Mods  ·  Minecraft " + VER));
    var tabs = h("div", "tabs");
    [["mods", "Client Mods"], ["packs", "Resource Packs"], ["share", "Share & Join"]].forEach(function (t) {
      var b = btn(t[1], "", function () { tab = t[0]; render(); }); b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(tab === t[0])); tabs.appendChild(b);
    });
    screen.appendChild(tabs);
    var barHost = h("div"), list = h("div", "list");
    screen.appendChild(barHost);
    if (tab === "mods") viewMods(list); else if (tab === "packs") viewPacks(list, barHost); else viewShare(list);
    screen.appendChild(list);
    var foot = h("div", "foot"); foot.appendChild(btn("Done", "", closeMenu)); screen.appendChild(foot);
    list.scrollTop = sc;
  }
  document.addEventListener("keydown", function (e) { if (open && e.key === "Escape") { e.stopPropagation(); closeMenu(); } }, true);

  /* ------------------------------------------------------------------ boot */
  function mount() {
    if (!document.body) return setTimeout(mount, 50);
    document.body.appendChild(host);
    CLIENT_MODS.forEach(function (m) { if (store.on[m.id]) { try { cleanups[m.id] = m.start() || null; } catch (e) {} } });
    applyFx(); render();
    var code = new URLSearchParams(location.search).get("mods");
    if (code) {
      var set = parseCode(code);
      if (set) { var m = missing(set); if (m.mods.length || m.packs.length) openRequired(set, "This invite", false); }
    }
  }
  mount();
  document.addEventListener("pointerlockchange", function () { applyFx(); render(); });
  setInterval(function () {
    if (document.body && (!host.isConnected || (document.body.lastElementChild !== host && document.body.lastElementChild !== hud))) document.body.appendChild(host);
    if (hud && !hud.isConnected && document.body) document.body.appendChild(hud);
    var hid = open || !inGameMenu(); if (launch.hidden !== hid) launch.hidden = hid;
    applyFx();
  }, 500);

  window.achMods = { open: openMenu, set: setMod, code: makeCode, link: inviteLink };
})();
