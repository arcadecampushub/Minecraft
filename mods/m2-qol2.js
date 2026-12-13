/* m2-qol2: Better HUD (Arcade Campus M2, ModAPI / EaglerForgeInjector 2.7.x, Eaglercraft 1.8.8) - client side only.
 * Lines drawn under the top-left corner (below the Quality-of-Life coordinates line): armor durability %, held-item durability,
 * compass heading, biome, light level, clock (real time + in-game time, independent of FPS).
 *   /hud                       show which elements are on        /hud <armor|held|compass|biome|light|clock>   toggle one
 *   /hud all | /hud none       everything on / off
 * (the Quality-of-Life pack's plain "/hud" also toggles its coordinates line; both reactions happen if both are loaded)
 * Settings are saved in the browser (localStorage). Hidden while F3 debug is open.
 */
(function M2QolMod() {
  try {
    ModAPI.meta.title("HUD+");
    ModAPI.meta.version("1.0.0");
    ModAPI.meta.description("Armor/held durability, compass, biome, light, clock. /hud");
    ModAPI.meta.credits("By Arcade Campus");
  } catch (e) { }

  var KEYS = ["armor", "held", "compass", "biome", "light", "clock"];
  var on = { armor: true, held: true, compass: true, biome: true, light: true, clock: true };
  try { var sv = JSON.parse(localStorage.getItem("m2.hud") || "null"); if (sv) KEYS.forEach(function (k) { if (typeof sv[k] === "boolean") on[k] = sv[k]; }); } catch (e) { }
  function save() { try { localStorage.setItem("m2.hud", JSON.stringify(on)); } catch (e) { } }
  function say(msg) { try { ModAPI.displayToChat({ msg: "\u00a7b[HUD+] \u00a7r" + msg }); } catch (e) { try { ModAPI.displayToChat("\u00a7b[HUD+] \u00a7r" + msg); } catch (e2) { } } }
  function status() { return KEYS.map(function (k) { return (on[k] ? "\u00a7a" : "\u00a78") + k; }).join("\u00a7r "); }

  ModAPI.addEventListener("sendchatmessage", function (ev) {
    try {
      var m = String(ev.message || "").trim().toLowerCase();
      if (m.indexOf("/hud ") === 0) {
        var arg = m.slice(5).trim();
        ev.preventDefault = true;
        if (arg === "all" || arg === "none") { KEYS.forEach(function (k) { on[k] = arg === "all"; }); }
        else if (KEYS.indexOf(arg) >= 0) on[arg] = !on[arg];
        else { say("\u00a7cUsage: /hud <" + KEYS.join("|") + "|all|none>"); return; }
        save(); say(status());
      } else if (m === "/hud") { say(status() + "  \u00a77(/hud <element> toggles)"); }
    } catch (e) { console.error("[m2-qol2] cmd", e); }
  });

  var BPc = null;
  function bp(x, y, z) { BPc = BPc || ModAPI.reflect.getClassById(ModAPI.is_1_12 ? "net.minecraft.util.math.BlockPos" : "net.minecraft.util.BlockPos").constructors.find(function (c) { return c.length === 3; }); return BPc(x | 0, y | 0, z | 0); }
  function col(frac) { return frac > 0.6 ? "\u00a7a" : (frac > 0.3 ? "\u00a7e" : "\u00a7c"); }
  function dur(stack) {
    if (!stack) return null;
    var max = stack.getMaxDamage(); if (!(max > 0)) return null;
    return (max - stack.getItemDamage()) / max;
  }
  function heading(yaw) {
    var y = ((yaw % 360) + 360) % 360;
    var names = ["S", "SW", "W", "NW", "N", "NE", "E", "SE"];
    return names[Math.floor((y + 22.5) / 45) % 8] + " " + Math.round((y + 180) % 360) + "\u00b0";
  }
  function lines() {
    var out = [], mc = ModAPI.mc, p = mc.thePlayer, w = mc.theWorld;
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
    var pos = bp(Math.floor(p.posX), Math.floor(p.posY), Math.floor(p.posZ));
    if (on.biome) { try { var bn = ModAPI.is_1_12 ? w.getBiome(pos).getBiomeName() : w.getBiomeGenForCoords(pos).biomeName; out.push("\u00a77Biome \u00a7f" + (typeof bn === "string" ? bn : ModAPI.util.ustr(bn && bn.getRef ? bn.getRef() : bn))); } catch (e) { } }
    if (on.light) { try { var l = w.getLightFromNeighbors(pos); out.push("\u00a77Light \u00a7r" + (l <= 7 ? "\u00a7c" : "\u00a7a") + l + (l <= 7 ? " \u00a77(mobs can spawn)" : "")); } catch (e) { } }
    if (on.clock) {
      var d = new Date(), real = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
      var gt = "";
      try { var t = Number(w.getWorldTime()), hrs = Math.floor(((t / 1000) + 6) % 24), mins = Math.floor((t % 1000) * 0.06); gt = "  \u00a77Game \u00a7f" + ("0" + hrs).slice(-2) + ":" + ("0" + mins).slice(-2); } catch (e) { }
      out.push("\u00a77Time \u00a7f" + real + gt);
    }
    return out;
  }

  try {
    var name = ModAPI.util.getMethodFromPackage("net.minecraft.client.gui.GuiIngame", "renderGameOverlay");
    var orig = ModAPI.hooks.methods[name];
    if (typeof orig !== "function") throw new Error("renderGameOverlay not found");
    ModAPI.hooks.methods[name] = function () {
      var r = orig.apply(this, arguments);
      if (ModAPI.util.isCritical()) return r;
      try {
        var mc = ModAPI.mc;
        if (mc.thePlayer && mc.theWorld && mc.gameSettings.showDebugInfo === 0) {
          var ls = lines(), y = 48;
          for (var i = 0; i < ls.length; i++, y += 10) mc.fontRendererObj.drawStringWithShadow(ModAPI.util.str(ls[i]), 4, y, 0xFFFFFF);
        }
      } catch (e) { /* never break rendering */ }
      return r;
    };
  } catch (e) { console.error("[m2-qol2] HUD hook failed", e); }
  console.log("[m2-qol2] loaded");
})();
