/* m2-qol2: Better HUD (Arcade Campus M2, ModAPI / EaglerForgeInjector 2.7.x, EaglercraftX 1.8.8 + Eaglercraft 1.12.2) - client side only.
 * Lines drawn under the top-left corner (below the Quality-of-Life coordinates line): armor durability %, held-item durability,
 * compass heading, biome, light level, clock (real time + in-game time).
 *   /hud                       show which elements are on        /hud <armor|held|compass|biome|light|clock|coords>   toggle one
 *   /hud all | /hud none       everything on / off
 * Settings are saved in the browser (localStorage). Hidden while F3 debug is open.
 * v1.2.0 (stage6): the HUD text is rebuilt at most 10x per second (was: every frame, ~60 proxy objects + 6 Java strings per
 * frame -> GC stutter), Java strings are reused while the text is unchanged; "coords" element shared with the QoL pack.
 */
(function M2QolMod() {
  try {
    ModAPI.meta.title("HUD+");
    ModAPI.meta.version("1.2.0");
    ModAPI.meta.description("Armor/held durability, compass, biome, light, clock. /hud");
    ModAPI.meta.credits("By Arcade Campus");
  } catch (e) { }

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


  var CL = M2Client("m2-qol2", "HUD+", [["/hud", "status"], ["/hud <armor|held|compass|biome|light|clock|coords>", "toggle one"], ["/hud all|none", "everything on/off"]], false);
  var KEYS = ["armor", "held", "compass", "biome", "light", "clock"];
  var on = { armor: true, held: true, compass: true, biome: true, light: true, clock: true };
  try { var sv = JSON.parse(localStorage.getItem("m2.hud") || "null"); if (sv) KEYS.forEach(function (k) { if (typeof sv[k] === "boolean") on[k] = sv[k]; }); } catch (e) { }
  function save() { try { localStorage.setItem("m2.hud", JSON.stringify(on)); } catch (e) { } }
  function say(msg) { try { ModAPI.displayToChat({ msg: "\u00a7b[HUD+] \u00a7r" + msg }); } catch (e) { } }
  function coords() { return window.__arcadeHudCoords || null; }
  function status() {
    var c = coords();
    return (c ? (c.on ? "\u00a7a" : "\u00a78") + "coords\u00a7r " : "") + KEYS.map(function (k) { return (on[k] ? "\u00a7a" : "\u00a78") + k; }).join("\u00a7r ");
  }
  var dirty = true;

  ModAPI.addEventListener("sendchatmessage", function (ev) {
    try {
      var m = String(ev.message || "").trim().toLowerCase();
      if (m !== "/hud" && m.indexOf("/hud ") !== 0) return;
      var arg = m.slice(4).trim(), c = coords();
      if (arg === "coords" && c && !CL.mods["qol-pack"]) return; // (qol-pack answers /hud coords itself)
      if (arg === "coords") { if (!c) { ev.preventDefault = true; say("\u00a7cThe coordinates line comes from the Quality of Life mod (not loaded)."); } return; }
      ev.preventDefault = true;
      if (!arg) { say(status() + "  \u00a77(/hud <element> toggles, green = on)"); return; }
      if (arg === "all" || arg === "none") { KEYS.forEach(function (k) { on[k] = arg === "all"; }); if (c) c.set(arg === "all"); }
      else if (KEYS.indexOf(arg) >= 0) on[arg] = !on[arg];
      else { say("\u00a7cUsage: /hud <" + KEYS.join("|") + (c ? "|coords" : "") + "|all|none>"); return; }
      save(); dirty = true; say(status());
    } catch (e) { console.error("[m2-qol2] cmd", e); }
  });

  var BPc = null;
  function bp(x, y, z) { BPc = BPc || ModAPI.reflect.getClassById(ModAPI.is_1_12 ? "net.minecraft.util.math.BlockPos" : "net.minecraft.util.BlockPos").constructors.find(function (c) { return c.length === 3; }); return BPc(x | 0, y | 0, z | 0); }
  function col(frac) { return frac > 0.6 ? "\u00a7a" : (frac > 0.3 ? "\u00a7e" : "\u00a7c"); }
  function dur(stack) {
    if (!stack) return null;
    try { if (ModAPI.is_1_12 && stack.isEmpty && stack.isEmpty()) return null; } catch (e) { }
    var max = stack.getMaxDamage(); if (!(max > 0)) return null;
    return (max - stack.getItemDamage()) / max;
  }
  function heading(yaw) {
    var y = ((yaw % 360) + 360) % 360;
    var names = ["S", "SW", "W", "NW", "N", "NE", "E", "SE"];
    return names[Math.floor((y + 22.5) / 45) % 8] + " " + Math.round((y + 180) % 360) + "\u00b0";
  }
  var biomeCache = { k: null, v: "" };
  function lines(mc) {
    var out = [], p = mc.thePlayer, w = mc.theWorld;
    if (on.armor) {
      var parts = [], letters = ["B", "L", "C", "H"], arm = p.inventory.armorInventory, any = false;
      for (var i = 3; i >= 0; i--) {
        var f = dur(arm[i]);
        if (f === null) parts.push("\u00a78" + letters[i] + " --"); else { any = true; parts.push(col(f) + letters[i] + " " + Math.round(f * 100) + "%"); }
      }
      if (any) out.push("\u00a77Armor \u00a7r" + parts.join("\u00a7r  "));
    }
    if (on.held) {
      var h = ModAPI.is_1_12 ? p.getHeldItemMainhand() : p.getHeldItem(), fh = h ? dur(h) : null;
      if (fh !== null) out.push("\u00a77Tool \u00a7r" + col(fh) + Math.round(fh * 100) + "% \u00a77(" + (h.getMaxDamage() - h.getItemDamage()) + "/" + h.getMaxDamage() + ")");
    }
    if (on.compass) out.push("\u00a77Facing \u00a7f" + heading(p.rotationYaw));
    var bx = Math.floor(p.posX), by = Math.floor(p.posY), bz = Math.floor(p.posZ), pos = null;
    if (on.biome) {
      var bk = (bx >> 2) + "," + (bz >> 2);
      if (bk !== biomeCache.k) {
        try { pos = pos || bp(bx, by, bz); var bn = ModAPI.is_1_12 ? w.getBiome(pos).getBiomeName() : w.getBiomeGenForCoords(pos).biomeName; biomeCache.v = typeof bn === "string" ? bn : ModAPI.util.ustr(bn && bn.getRef ? bn.getRef() : bn); biomeCache.k = bk; } catch (e) { }
      }
      if (biomeCache.v) out.push("\u00a77Biome \u00a7f" + biomeCache.v);
    }
    if (on.light) { try { pos = pos || bp(bx, by, bz); var l = w.getLightFromNeighbors(pos); out.push("\u00a77Light \u00a7r" + (l <= 7 ? "\u00a7c" : "\u00a7a") + l + (l <= 7 ? " \u00a77(mobs can spawn)" : "")); } catch (e) { } }
    if (on.clock) {
      var d = new Date(), real = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
      var gt = "";
      try { var t = Number(w.getWorldTime()), hrs = Math.floor(((t / 1000) + 6) % 24), mins = Math.floor((t % 1000) * 0.06); gt = "  \u00a77Game \u00a7f" + ("0" + hrs).slice(-2) + ":" + ("0" + mins).slice(-2); } catch (e) { }
      out.push("\u00a77Time \u00a7f" + real + gt);
    }
    return out;
  }

  // cache: text lines rebuilt every 100 ms (or after /hud), Java strings reused while a line is unchanged
  var cache = { t: 0, txt: [], j: [] };
  try {
    var name = ModAPI.util.getMethodFromPackage("net.minecraft.client.gui.GuiIngame", "renderGameOverlay");
    var orig = ModAPI.hooks.methods[name];
    if (typeof orig !== "function") throw new Error("renderGameOverlay not found");
    ModAPI.hooks.methods[name] = function () {
      var r = orig.apply(this, arguments);
      if (ModAPI.util.isCritical()) return r;
      try {
        var mc = ModAPI.mc;
        if (mc.gameSettings.showDebugInfo !== 0) return r;
        var now = Date.now();
        if (dirty || now - cache.t >= 100) {
          var p = mc.thePlayer;
          if (!p || !mc.theWorld) return r;
          var ls = lines(mc);
          for (var i = 0; i < ls.length; i++) if (cache.txt[i] !== ls[i]) { cache.txt[i] = ls[i]; cache.j[i] = ModAPI.util.str(ls[i]); }
          cache.txt.length = cache.j.length = ls.length;
          cache.t = now; dirty = false;
        }
        if (!cache.j.length) return r;
        var fr = mc.fontRendererObj;
        for (var k = 0, y = 48; k < cache.j.length; k++, y += 10) fr.drawStringWithShadow(cache.j[k], 4, y, 0xFFFFFF);
      } catch (e) { /* never break rendering */ }
      return r;
    };
  } catch (e) { console.error("[m2-qol2] HUD hook failed", e); }
  console.log("[m2-qol2] loaded");
})();
