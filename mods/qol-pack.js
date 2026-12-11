/* qol-pack: Quality of Life  (Arcade Campus, ModAPI / EaglerForgeInjector 2.7.x, Eaglercraft 1.8.8)
 * Client side only:
 *   - coordinates HUD (top-left, under F3 text) : /hud toggles it
 *   - death point message in chat + /deathpoint prints the last death location
 *   - auto-sprint: /autosprint toggles (sprints automatically while walking forward, hunger > 6, not sneaking)
 */
(function QolPackMod() {
  try {
    ModAPI.meta.title("Quality of Life");
    ModAPI.meta.version("1.0.0");
    ModAPI.meta.description("Coordinates HUD (/hud), death point message (/deathpoint), auto-sprint (/autosprint).");
    ModAPI.meta.credits("By Arcade Campus");
  } catch (e) { }

  var state = { hud: true, autosprint: false, dead: false, death: null };
  function say(msg) { try { ModAPI.displayToChat({ msg: msg }); } catch (e) { try { ModAPI.displayToChat(msg); } catch (e2) { } } }
  function facing(yaw) {
    var y = ((yaw % 360) + 360) % 360;
    return ["S", "SW", "W", "NW", "N", "NE", "E", "SE"][Math.floor((y + 22.5) / 45) % 8];
  }

  // ---- chat commands (client-side intercept) ----
  ModAPI.addEventListener("sendchatmessage", function (ev) {
    try {
      var m = String(ev.message || "").trim().toLowerCase();
      if (m === "/hud") { ev.preventDefault = true; state.hud = !state.hud; say("\u00a7b[QoL] \u00a7rCoordinates HUD " + (state.hud ? "\u00a7aON" : "\u00a7cOFF")); }
      else if (m === "/autosprint") { ev.preventDefault = true; state.autosprint = !state.autosprint; say("\u00a7b[QoL] \u00a7rAuto-sprint " + (state.autosprint ? "\u00a7aON" : "\u00a7cOFF")); }
      else if (m === "/deathpoint") {
        ev.preventDefault = true;
        if (!state.death) say("\u00a7b[QoL] \u00a7rNo death recorded yet.");
        else say("\u00a7b[QoL] \u00a7rLast death: \u00a7e" + state.death.x + " " + state.death.y + " " + state.death.z + " \u00a7r(use /tpx " + state.death.x + " " + state.death.y + " " + state.death.z + " if commands-pack is loaded)");
      }
    } catch (e) { console.error("[qol-pack] command failed", e); }
  });

  // ---- per-tick logic: death point + auto-sprint ----
  ModAPI.addEventListener("update", function () {
    try {
      if (ModAPI.util.isCritical()) return;
      var p = ModAPI.mc && ModAPI.mc.thePlayer;
      if (!p) { state.dead = false; return; }
      var hp = p.getHealth();
      if (hp <= 0 && !state.dead) {
        state.dead = true;
        state.death = { x: Math.floor(p.posX), y: Math.floor(p.posY), z: Math.floor(p.posZ) };
        say("\u00a7b[QoL] \u00a7cYou died at \u00a7e" + state.death.x + " " + state.death.y + " " + state.death.z);
      } else if (hp > 0) { state.dead = false; }
      if (state.autosprint && hp > 0 && !p.isSneaking() && p.getFoodStats().getFoodLevel() > 6 && !p.isSprinting() && !p.isCollidedHorizontally) {
        var kb = ModAPI.mc.gameSettings.keyBindForward;
        if (kb && kb.pressed) p.setSprinting(true);
      }
    } catch (e) { /* never break the game tick */ }
  });

  // ---- coordinates HUD: draw after the vanilla in-game overlay ----
  try {
    var name = ModAPI.util.getMethodFromPackage("net.minecraft.client.gui.GuiIngame", "renderGameOverlay");
    var orig = ModAPI.hooks.methods[name];
    if (typeof orig === "function") {
      ModAPI.hooks.methods[name] = function () {
        var r = orig.apply(this, arguments);
        // the overlay may suspend the TeaVM thread (texture loads): never run game code while it is in a critical transition
        if (ModAPI.util.isCritical()) return r;
        try {
          var p = ModAPI.mc.thePlayer;
          if (state.hud && p && ModAPI.mc.gameSettings.showDebugInfo === 0) {
            var txt = "XYZ " + p.posX.toFixed(1) + " / " + p.posY.toFixed(1) + " / " + p.posZ.toFixed(1) + "   " + facing(p.rotationYaw);
            ModAPI.mc.fontRendererObj.drawStringWithShadow(ModAPI.util.str(txt), 4, 34, 0xFFFFFF);
          }
        } catch (e) { /* ignore HUD errors */ }
        return r;
      };
    } else console.warn("[qol-pack] GuiIngame.renderGameOverlay not found, HUD disabled");
  } catch (e) { console.error("[qol-pack] HUD hook failed", e); }
  console.log("[qol-pack] loaded");
})();
