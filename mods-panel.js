/* Arcade Campus Hub: in-game Mods panel for the Eaglercraft clients (1.8.8 and 1.12.2).
 *
 * What it does (and does not):
 *  - Browses Modrinth resource/texture packs for this client's Minecraft version and
 *    downloads one on click.
 *  - Hands the file to the game's OWN "Open resource pack" importer by answering that
 *    importer's <input type=file> click. The game then stores and manages the pack as usual.
 *  - Saves named profiles (a set of packs, plus an optional world note) in localStorage.
 *  - It does NOT run Forge/Fabric .jar mods; browser Eaglercraft cannot load those.
 *
 * Everything is rendered inside a shadow root with textContent only. Download URLs are
 * limited to cdn.modrinth.com. */
(function () {
  "use strict";
  if (window.__achMods) return;
  window.__achMods = true;

  var API = "https://api.modrinth.com/v2";
  var m = /\/(1\.8\.8|1\.12\.2)(\/|$)/.exec(location.pathname);
  var VER = m ? m[1] : (/12/.test(document.title) ? "1.12.2" : "1.8.8");
  var LS = "achMods.v1";
  var MAX_MB = 60;
  var OPENBTN = VER === "1.12.2" ? "Open Resource Pack Folder" : "Open resource pack";

  /* ---------- storage ---------- */
  function load() {
    try { var d = JSON.parse(localStorage.getItem(LS) || "{}"); return { installed: d.installed || [], profiles: d.profiles || [] }; }
    catch (e) { return { installed: [], profiles: [] }; }
  }
  function save(d) { try { localStorage.setItem(LS, JSON.stringify(d)); } catch (e) {} }
  var store = load();

  /* ---------- file-chooser bridge ---------- */
  var queue = [];
  var nativeClick = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () {
    if (this.type === "file" && queue.length && /zip/i.test(this.accept || "")) {
      var f = queue.shift(), el = this;
      try {
        var dt = new DataTransfer(); dt.items.add(f); el.files = dt.files;
        /* The game attaches its handler right after click(); give it a beat. */
        setTimeout(function () { el.dispatchEvent(new Event("change", { bubbles: true })); }, 80);
        toast("Added " + f.name + " to the game. " + (queue.length ? queue.length + " more waiting: press " + OPENBTN + " again." : "Select it on the left to turn it on."));
      } catch (e) { queue.unshift(f); return nativeClick.apply(this, arguments); }
      render();
      return;
    }
    return nativeClick.apply(this, arguments);
  };

  /* ---------- helpers ---------- */
  function cdn(u) { try { var x = new URL(u); return x.protocol === "https:" && x.hostname === "cdn.modrinth.com" ? x.href : ""; } catch (e) { return ""; } }
  function fmt(n) { return n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n); }
  function mb(b) { return (b / 1048576).toFixed(b < 1048576 * 10 ? 1 : 0) + " MB"; }
  function h(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  /* ---------- UI shell ---------- */
  var host = document.createElement("div");
  host.id = "ach-mods-host";
  /* !important: the 1.12.2 page restyles top-level elements (absolute + full size). */
  [["position", "fixed"], ["top", "8px"], ["right", "8px"], ["left", "auto"], ["bottom", "auto"], ["width", "auto"], ["height", "auto"],
   ["margin", "0"], ["pointer-events", "none"], ["z-index", "2147483000"], ["font", "13px system-ui,-apple-system,Segoe UI,Roboto,sans-serif"]]
    .forEach(function (kv) { host.style.setProperty(kv[0], kv[1], "important"); });
  var root = host.attachShadow({ mode: "open" });
  var css = document.createElement("style");
  css.textContent = [
    "*{box-sizing:border-box}",
    ".fab{position:absolute;top:8px;right:8px;pointer-events:auto;background:#2d6a3e;color:#fff;border:2px solid #0b2514;border-radius:6px;padding:7px 14px;font:700 13px system-ui;cursor:pointer;box-shadow:0 2px 0 #0b2514}",
    ".fab:hover{background:#3a8a51}.fab .n{background:#e0a43a;color:#111;border-radius:9px;padding:0 6px;margin-left:6px}",
    ".panel{pointer-events:auto;position:absolute;top:48px;right:8px;width:min(440px,94vw);max-height:calc(100vh - 70px);display:flex;flex-direction:column;background:#15171c;color:#e8eaf0;border:1px solid #333a47;border-radius:10px;box-shadow:0 10px 40px rgba(0,0,0,.6);overflow:hidden}",
    ".panel[hidden]{display:none}",
    ".hd{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #2a303b}.hd b{flex:1;font-size:14px}",
    ".x{background:none;border:0;color:#9aa3b2;font-size:18px;cursor:pointer}",
    ".tabs{display:flex;gap:4px;padding:8px 10px 0}.tab{background:#1f232b;color:#b4bccb;border:1px solid #2a303b;border-bottom:0;border-radius:6px 6px 0 0;padding:6px 12px;cursor:pointer}.tab[aria-selected=true]{background:#262b36;color:#fff}",
    ".body{padding:10px;overflow:auto;background:#262b36;flex:1;min-height:200px}",
    ".row{display:flex;gap:6px;margin-bottom:8px}.row>*{min-width:0}",
    "input,select{background:#12141a;color:#e8eaf0;border:1px solid #3a4150;border-radius:6px;padding:6px 8px;font:inherit}input{flex:1}",
    "button.b{background:#3b4a63;color:#fff;border:0;border-radius:6px;padding:6px 10px;cursor:pointer;font:inherit}button.b:hover{background:#4a5c7b}button.b.go{background:#2d6a3e}button.b.go:hover{background:#3a8a51}button.b:disabled{opacity:.5;cursor:wait}button.b.del{background:#6a2d2d}",
    ".card{display:flex;gap:9px;padding:8px;background:#1b1e26;border:1px solid #333a47;border-radius:8px;margin-bottom:7px}",
    ".ic{flex:0 0 44px;width:44px;height:44px;border-radius:6px;background:#333a47;object-fit:cover}",
    ".cb{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}.cb b{overflow-wrap:anywhere}.d{color:#9aa3b2;font-size:12px;line-height:1.35}",
    ".m{color:#8a93a4;font-size:11px}.t{padding:7px 10px;background:#1f3a29;border-left:3px solid #3ba55d;border-radius:4px;margin:0 0 8px;font-size:12px}.t[hidden]{display:none}.t.err{background:#3a1f1f;border-color:#c84a4a}",
    ".note{color:#9aa3b2;font-size:12px;line-height:1.5}.note b{color:#e8eaf0}",
    "ol{margin:6px 0 0;padding-left:18px;line-height:1.6}code{background:#12141a;padding:1px 5px;border-radius:4px}a{color:#8fb6ff}"
  ].join("");
  root.appendChild(css);

  var fab = h("button", "fab"); fab.type = "button";
  var panel = h("div", "panel"); panel.hidden = true;
  root.appendChild(fab); root.appendChild(panel);

  var hd = h("div", "hd"); hd.appendChild(h("b", "", "Mods for " + VER));
  var close = h("button", "x", "×"); close.type = "button"; close.setAttribute("aria-label", "Close"); hd.appendChild(close);
  var tabs = h("div", "tabs");
  var body = h("div", "body");
  var toastEl = h("div", "t"); toastEl.hidden = true;
  panel.appendChild(hd); panel.appendChild(tabs); panel.appendChild(body);

  var TABS = [["packs", "Packs"], ["queue", "My packs"], ["profiles", "Profiles"], ["mods", "Mods"]];
  var tab = "packs", tabBtns = {};
  TABS.forEach(function (t) {
    var b = h("button", "tab", t[1]); b.type = "button"; b.setAttribute("role", "tab");
    b.addEventListener("click", function () { tab = t[0]; render(); });
    tabs.appendChild(b); tabBtns[t[0]] = b;
  });

  /* Keep game key handlers from stealing typing, and the panel from leaking clicks to the game. */
  ["keydown", "keyup", "keypress", "mousedown", "mouseup", "wheel", "contextmenu", "pointerdown"].forEach(function (ev) {
    host.addEventListener(ev, function (e) { e.stopPropagation(); }, false);
  });

  var toastTimer;
  function toast(msg, err) {
    toastEl.textContent = msg; toastEl.className = "t" + (err ? " err" : ""); toastEl.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastEl.hidden = true; }, 9000);
  }

  function setOpen(o) {
    panel.hidden = !o;
    if (o && document.exitPointerLock) try { document.exitPointerLock(); } catch (e) {}
    render();
  }
  fab.addEventListener("click", function () { setOpen(panel.hidden); });
  close.addEventListener("click", function () { setOpen(false); });

  /* ---------- Packs tab ---------- */
  var S = { q: "", sort: "downloads", hits: [], total: 0, offset: 0, busy: false, loaded: false, seq: 0 };
  function search(reset) {
    var my = ++S.seq;
    if (reset) { S.offset = 0; S.hits = []; }
    S.busy = true; render();
    var f = JSON.stringify([["versions:" + VER], ["project_type:resourcepack"]]);
    var u = API + "/search?limit=15&offset=" + S.offset + "&index=" + S.sort + "&facets=" + encodeURIComponent(f) + (S.q ? "&query=" + encodeURIComponent(S.q) : "");
    fetch(u).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
      if (my !== S.seq) return;
      S.hits = S.hits.concat(d.hits); S.total = d.total_hits; S.offset += d.hits.length; S.loaded = true; S.err = false;
    }).catch(function () { if (my === S.seq) { S.err = true; S.loaded = true; } })
      .then(function () { if (my === S.seq) { S.busy = false; render(); } });
  }

  function install(proj, btn) {
    btn.disabled = true; var old = btn.textContent; btn.textContent = "Downloading…";
    var u = API + "/project/" + encodeURIComponent(proj.project_id || proj.id) + "/version?game_versions=" + encodeURIComponent(JSON.stringify([VER]));
    fetch(u).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (vs) {
      var file = null;
      for (var i = 0; i < vs.length && !file; i++) { var fl = vs[i].files || []; file = fl.filter(function (x) { return x.primary; })[0] || fl[0]; }
      var url = file && cdn(file.url);
      if (!url || !/\.zip$/i.test(file.filename)) throw new Error("This pack has no zip for " + VER + ".");
      if (file.size > MAX_MB * 1048576) throw new Error("That pack is " + mb(file.size) + ". Over " + MAX_MB + " MB can freeze the browser, so it's blocked.");
      return fetch(url).then(function (r) { if (!r.ok) throw 0; return r.blob(); }).then(function (b) {
        var name = file.filename.replace(/[^\w .()+\-]/g, "_");
        queue.push(new File([b], name, { type: "application/zip" }));
        if (!store.installed.some(function (x) { return x.id === (proj.project_id || proj.id); }))
          store.installed.push({ id: proj.project_id || proj.id, title: proj.title, slug: proj.slug, icon: proj.icon_url || proj.icon || "" });
        save(store);
        toast(proj.title + " is ready. In the game: Options > Resource Packs > Open resource pack. It will be added automatically.");
      });
    }).catch(function (e) { toast((e && e.message) || "Download failed. Check your connection.", true); })
      .then(function () { btn.disabled = false; btn.textContent = old; render(); });
  }

  function card(p, actions) {
    var c = h("div", "card"), ic = cdn(p.icon_url || p.icon);
    var im = h("img", "ic"); im.alt = ""; im.loading = "lazy"; if (ic) im.src = ic; else im.style.visibility = "hidden";
    var cb = h("div", "cb");
    cb.appendChild(h("b", "", p.title));
    if (p.description) cb.appendChild(h("div", "d", p.description));
    if (p.downloads != null) cb.appendChild(h("div", "m", "by " + p.author + "  ·  ⇩ " + fmt(p.downloads)));
    var row = h("div", "row"); row.style.margin = "4px 0 0"; actions.forEach(function (a) { row.appendChild(a); }); cb.appendChild(row);
    c.appendChild(im); c.appendChild(cb); return c;
  }
  function btn(label, cls, fn) { var b = h("button", "b" + (cls ? " " + cls : ""), label); b.type = "button"; b.addEventListener("click", function () { fn(b); }); return b; }

  function viewPacks() {
    var bar = h("div", "row");
    var q = h("input"); q.type = "search"; q.placeholder = "Search packs (faithful, dark, pvp…)"; q.value = S.q;
    var go = btn("Search", "", function () { S.q = q.value.trim(); search(true); });
    q.addEventListener("keydown", function (e) { if (e.key === "Enter") go.click(); });
    var sel = h("select"); [["downloads", "Popular"], ["follows", "Followed"], ["updated", "Updated"], ["relevance", "Match"]].forEach(function (o) {
      var op = h("option", "", o[1]); op.value = o[0]; if (o[0] === S.sort) op.selected = true; sel.appendChild(op);
    });
    sel.addEventListener("change", function () { S.sort = sel.value; search(true); });
    bar.appendChild(q); bar.appendChild(go); bar.appendChild(sel);
    body.appendChild(bar);
    body.appendChild(h("div", "note", "Resource and texture packs for " + VER + " from Modrinth. Click Add, then open the pack menu in-game."));
    body.appendChild(document.createElement("br"));
    if (!S.loaded && !S.busy) { search(true); }
    if (S.err) body.appendChild(h("div", "t err", "Couldn't reach Modrinth. Try again in a moment."));
    S.hits.forEach(function (p) {
      body.appendChild(card(p, [btn("Add to game", "go", function (b) { install(p, b); }),
        (function () { var a = h("a", "b", "Details"); a.href = "https://modrinth.com/resourcepack/" + encodeURIComponent(p.slug); a.target = "_blank"; a.rel = "noopener noreferrer"; a.style.cssText = "background:#3b4a63;color:#fff;border-radius:6px;padding:6px 10px;text-decoration:none"; return a; })()]));
    });
    if (S.busy) body.appendChild(h("div", "note", "Loading…"));
    else if (S.loaded && !S.hits.length && !S.err) body.appendChild(h("div", "note", "No packs matched."));
    if (!S.busy && S.hits.length < S.total) { var more = btn("Load more", "", function () { search(false); }); body.appendChild(more); }
  }

  /* ---------- My packs ---------- */
  function viewQueue() {
    body.appendChild(h("div", "note", queue.length
      ? queue.length + " pack(s) waiting. Next steps in the game: Options > Resource Packs > " + OPENBTN + " (once per waiting pack)."
      : "Nothing waiting. Packs you add get handed to the game the next time you press " + OPENBTN + "."));
    body.appendChild(document.createElement("br"));
    queue.forEach(function (f, i) {
      var c = h("div", "card"), cb = h("div", "cb"); cb.appendChild(h("b", "", f.name)); cb.appendChild(h("div", "m", mb(f.size)));
      var row = h("div", "row"); row.appendChild(btn("Remove", "del", function () { queue.splice(i, 1); render(); })); cb.appendChild(row);
      c.appendChild(cb); body.appendChild(c);
    });
    body.appendChild(h("div", "note", "Added before on this device (the game keeps the packs themselves in its own list):"));
    store.installed.forEach(function (p, i) {
      body.appendChild(card({ title: p.title, icon: p.icon }, [btn("Forget", "del", function () { store.installed.splice(i, 1); save(store); render(); })]));
    });
    if (!store.installed.length) body.appendChild(h("div", "m", "None yet."));
  }

  /* ---------- Profiles ---------- */
  function viewProfiles() {
    body.appendChild(h("div", "note", "A profile is a saved set of packs, like \"PvP\" or \"Survival world\". Save the packs you've added as a profile, then load it to queue them all again (on a new device, or after clearing your browser)."));
    body.appendChild(document.createElement("br"));
    var row = h("div", "row"), nm = h("input"); nm.placeholder = "Profile name"; nm.maxLength = 40;
    var wd = h("input"); wd.placeholder = "World (optional)"; wd.maxLength = 40;
    row.appendChild(nm); row.appendChild(wd); body.appendChild(row);
    var sv = btn("Save current packs as profile", "go", function () {
      var name = nm.value.trim();
      if (!name) { toast("Give the profile a name.", true); return; }
      if (!store.installed.length) { toast("Add at least one pack first.", true); return; }
      store.profiles = store.profiles.filter(function (p) { return p.name !== name; });
      store.profiles.push({ name: name, world: wd.value.trim(), ver: VER, packs: store.installed.map(function (x) { return { id: x.id, title: x.title, slug: x.slug, icon: x.icon }; }) });
      save(store); toast("Saved profile " + name + "."); render();
    });
    body.appendChild(sv); body.appendChild(document.createElement("br")); body.appendChild(document.createElement("br"));
    store.profiles.filter(function (p) { return p.ver === VER; }).forEach(function (p) {
      var c = h("div", "card"), cb = h("div", "cb");
      cb.appendChild(h("b", "", p.name + (p.world ? "  ·  world: " + p.world : "")));
      cb.appendChild(h("div", "m", p.packs.length + " pack(s): " + p.packs.map(function (x) { return x.title; }).join(", ")));
      var r = h("div", "row");
      r.appendChild(btn("Load all", "go", function (b) {
        b.disabled = true; b.textContent = "Downloading…";
        var left = p.packs.length, fail = 0;
        p.packs.forEach(function (pk) {
          var fake = h("button");
          install({ project_id: pk.id, title: pk.title, slug: pk.slug, icon: pk.icon }, fake);
          var t = setInterval(function () { if (!fake.disabled) { clearInterval(t); if (--left === 0) { b.disabled = false; b.textContent = "Load all"; } } }, 300);
        });
      }));
      r.appendChild(btn("Delete", "del", function () { store.profiles = store.profiles.filter(function (x) { return x !== p; }); save(store); render(); }));
      cb.appendChild(r); c.appendChild(cb); body.appendChild(c);
    });
    if (!store.profiles.some(function (p) { return p.ver === VER; })) body.appendChild(h("div", "m", "No profiles for " + VER + " yet."));
  }

  /* ---------- Mods tab ---------- */
  function viewMods() {
    var n = h("div", "note");
    n.appendChild(h("b", "", "Code mods (Forge/Fabric .jar)"));
    n.appendChild(document.createElement("br"));
    n.appendChild(document.createTextNode("Browser Minecraft can't run .jar mods: the game is compiled to JavaScript, so there's nothing for a mod loader to attach to. Real mods work in the Java launcher."));
    body.appendChild(n); body.appendChild(document.createElement("br"));
    var a = h("a", "b", "Open the Mod Hub"); a.href = "https://arcadecampushub.online/mods.html?v=" + VER; a.target = "_blank"; a.rel = "noopener noreferrer";
    a.style.cssText = "display:inline-block;background:#2d6a3e;color:#fff;border-radius:6px;padding:7px 12px;text-decoration:none";
    body.appendChild(a);
    body.appendChild(document.createElement("br")); body.appendChild(document.createElement("br"));
    var n2 = h("div", "note");
    n2.appendChild(h("b", "", "Shaders"));
    n2.appendChild(document.createElement("br"));
    n2.appendChild(document.createTextNode(VER === "1.8.8" ? "This client has built-in shaders: Options > Shaders." : "Shaders aren't built into this client version."));
    body.appendChild(n2);
  }

  /* ---------- render ---------- */
  function render() {
    fab.textContent = "";
    fab.appendChild(document.createTextNode("⚒ Mods"));
    if (queue.length) fab.appendChild(h("span", "n", String(queue.length)));
    Object.keys(tabBtns).forEach(function (k) { tabBtns[k].setAttribute("aria-selected", String(k === tab)); });
    if (panel.hidden) return;
    var sc = body.scrollTop;
    body.textContent = "";
    body.appendChild(toastEl);
    if (tab === "packs") viewPacks(); else if (tab === "queue") viewQueue(); else if (tab === "profiles") viewProfiles(); else viewMods();
    body.scrollTop = sc;
  }

  function mount() { if (!document.body) return setTimeout(mount, 50); document.body.appendChild(host); render(); }
  mount();
  /* The game takes the whole page and sometimes rebuilds body; keep the button alive. */
  setInterval(function () { if (!host.isConnected && document.body) document.body.appendChild(host); }, 2000);
})();
