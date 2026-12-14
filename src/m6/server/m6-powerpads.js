/*@mod {"id":"m6-powerpads","name":"Power Pads","kind":"qol","icon":"*","short":"Gold, emerald, redstone and lapis blocks give buffs","description":"Standing on special blocks gives short buffs: Block of Gold = Speed II, Block of Emerald = Regeneration II, Block of Redstone = Jump Boost II, Lapis Lazuli Block = Night Vision, Block of Diamond = Haste II. Build speed lanes, healing spots and jump pads. /powerpads on|off (per world)."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "powerpads";
  /*@M6LIB*/
  var S = M2.store(ID, { on: true });
  var PADS = { 41: ["speed", 1, "Speed"], 133: ["regen", 1, "Regeneration"], 152: ["jump", 1, "Jump Boost"], 22: ["nightvision", 0, "Night Vision"], 57: ["haste", 1, "Haste"] };
  M2.addHelp(ID, "Power Pads", [["(stand on gold/emerald/redstone/lapis/diamond blocks)", "speed/regen/jump/night vision/haste"], ["/powerpads [on|off]", "switch for this world"]]);
  M2.cmd(ID, "powerpads", { player: false, tab: function () { return ["on", "off"]; } }, function (sender, a) {
    var v = M2.onoff(a[0] || "toggle", !!S.data.on); if (v === null) return M2.usage(sender, "/powerpads [on|off]");
    if (M2.denyConfig(sender)) return;
    S.data.on = v; S.save(); M2.reply(sender, "Power pads " + (v ? "§aON" : "§cOFF"));
  });
  M2.tick(ID, function (t) {
    if (t % 10 || !S.ready || !S.data.on) return;
    M2.tickPlayers().forEach(function (p) {
      try {
        if (!M2.alive(p)) return;
        var W = M2.worldOf(p), x = Math.floor(p.posX), y = Math.floor(p.posY - 0.2), z = Math.floor(p.posZ);
        if (!M2.loaded(W, x, z)) return;
        var pad = PADS[M2.idAt(W, x, y, z)];
        if (pad) M6.effect(p, pad[0], pad[0] === "nightvision" ? 12 : 3, pad[1], true);
      } catch (e) { }
    });
  });
  M2.log("powerpads installed");
}
