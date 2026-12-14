/* qol-pack: Quality of Life  (Arcade Campus, ModAPI / EaglerForgeInjector 2.7.x, EaglercraftX 1.8.8 + Eaglercraft 1.12.2)
 * Client side only:
 *   - coordinates HUD (top-left, under the F3-less corner):  /hud  (or /hud coords when HUD+ is loaded) toggles it
 *   - death point: chat message on death + /deathpoint prints the last death location
 *   - auto-sprint: /autosprint toggles (sprints automatically while walking forward, food > 6, not sneaking)
 * v1.2.0 (stage6): settings remembered (localStorage), no duplicate death message when Death Chest is loaded,
 * shares /hud with HUD+ (no double answers), HUD text cached per frame (no per-frame garbage), /modhelp entry.
 */
(function QolPackMod() {
  try {
    ModAPI.meta.title("Quality of Life");
    ModAPI.meta.version("1.2.0");
    ModAPI.meta.description("Coordinates HUD (/hud), death point message (/deathpoint), auto-sprint (/autosprint).");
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


  var C = M2Client("qol-pack", "Quality of Life", [["/hud", "coordinates line on/off (/hud coords with HUD+)"], ["/autosprint", "auto-sprint on/off"], ["/deathpoint", "where you last died"]], false);
  var KEY = "arcade.qol";
  var state = { hud: true, autosprint: false, dead: false, death: null };
  try { var sv = JSON.parse(localStorage.getItem(KEY) || "null"); if (sv) { state.hud = sv.hud !== false; state.autosprint = !!sv.autosprint; state.death = sv.death || null; } } catch (e) { }
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ hud: state.hud, autosprint: state.autosprint, death: state.death })); } catch (e) { } }
  function say(msg) { try { ModAPI.displayToChat({ msg: "\u00a7b[QoL] \u00a7r" + msg }); } catch (e) { } }
  function facing(yaw) {
    var y = ((yaw % 360) + 360) % 360;
    return ["S", "SW", "W", "NW", "N", "NE", "E", "SE"][Math.floor((y + 22.5) / 45) % 8];
  }
  // shared with HUD+ (m2-qol2): it lists/toggles "coords" through this object
  window.__arcadeHudCoords = { get on() { return state.hud; }, set: function (v) { state.hud = !!v; save(); } };

  // ---- chat commands (client-side intercept) ----
  ModAPI.addEventListener("sendchatmessage", function (ev) {
    try {
      var m = String(ev.message || "").trim().toLowerCase();
      if (m === "/hud" || m === "/hud coords") {
        if (m === "/hud" && C.mods["m2-qol2"]) return; // HUD+ answers plain /hud with the full status
        ev.preventDefault = true; state.hud = !state.hud; save();
        say("Coordinates HUD " + (state.hud ? "\u00a7aON" : "\u00a7cOFF"));
      }
      else if (m === "/autosprint") { ev.preventDefault = true; state.autosprint = !state.autosprint; save(); say("Auto-sprint " + (state.autosprint ? "\u00a7aON" : "\u00a7cOFF")); }
      else if (m === "/deathpoint") {
        ev.preventDefault = true;
        if (!state.death) say("No death recorded yet.");
        else say("Last death: \u00a7e" + state.death.x + " " + state.death.y + " " + state.death.z + (state.death.dim ? " \u00a77(" + state.death.dim + ")" : "") + (C.mods["m2-warps"] ? " \u00a77- /back takes you there" : ""));
      }
    } catch (e) { console.error("[qol-pack] command failed", e); }
  });

  // ---- per-tick logic: death point + auto-sprint ----
  var DIMS = { "-1": "Nether", "0": "Overworld", "1": "End" };
  ModAPI.addEventListener("update", function () {
    try {
      if (ModAPI.util.isCritical()) return;
      var mc = ModAPI.mc, p = mc && mc.thePlayer;
      if (!p) { state.dead = false; return; }
      var hp = p.getHealth();
      if (hp <= 0) {
        if (!state.dead) {
          state.dead = true;
          state.death = { x: Math.floor(p.posX), y: Math.floor(p.posY), z: Math.floor(p.posZ), dim: DIMS[String(p.dimension)] || "" };
          save();
          if (!C.mods["m2-deathchest"]) say("\u00a7cYou died at \u00a7e" + state.death.x + " " + state.death.y + " " + state.death.z);
        }
        return;
      }
      state.dead = false;
      if (state.autosprint && !p.isSprinting()) {
        var kb = mc.gameSettings.keyBindForward;
        if (kb && kb.pressed && !p.isSneaking() && p.getFoodStats().getFoodLevel() > 6 && !p.isCollidedHorizontally) p.setSprinting(true);
      }
    } catch (e) { /* never break the game tick */ }
  });

  // ---- coordinates HUD: draw after the vanilla in-game overlay ----
  try {
    var name = ModAPI.util.getMethodFromPackage("net.minecraft.client.gui.GuiIngame", "renderGameOverlay");
    var orig = ModAPI.hooks.methods[name];
    var lastTxt = null, lastJ = null;
    if (typeof orig === "function") {
      ModAPI.hooks.methods[name] = function () {
        var r = orig.apply(this, arguments);
        // the overlay may suspend the TeaVM thread (texture loads): never run game code while it is in a critical transition
        if (ModAPI.util.isCritical() || !state.hud) return r;
        try {
          var mc = ModAPI.mc, p = mc.thePlayer;
          if (p && mc.gameSettings.showDebugInfo === 0) {
            var txt = "XYZ " + p.posX.toFixed(1) + " / " + p.posY.toFixed(1) + " / " + p.posZ.toFixed(1) + "   " + facing(p.rotationYaw);
            if (txt !== lastTxt) { lastTxt = txt; lastJ = ModAPI.util.str(txt); }
            mc.fontRendererObj.drawStringWithShadow(lastJ, 4, 34, 0xFFFFFF);
          }
        } catch (e) { /* ignore HUD errors */ }
        return r;
      };
    } else console.warn("[qol-pack] GuiIngame.renderGameOverlay not found, HUD disabled");
  } catch (e) { console.error("[qol-pack] HUD hook failed", e); }
  console.log("[qol-pack] loaded");
})();
