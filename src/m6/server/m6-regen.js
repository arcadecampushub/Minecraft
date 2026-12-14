/*@mod {"id":"m6-regen","name":"Fast Regen","kind":"rules","icon":"+","short":"/regen faster health regeneration","description":"Health comes back faster while you are fed: /regen <1-5> sets the speed (half-hearts per second while food >= 6), /regen off for vanilla. Default 1. Saved per world."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "regen";
  /*@M6LIB*/
  var S = M2.store(ID, { level: 1 });
  M2.addHelp(ID, "Fast Regen", [["/regen <1-5|off>", "extra half-hearts per second while fed"]]);
  M2.cmd(ID, "regen", { player: false, tab: function () { return ["off", "1", "2", "3", "5"]; } }, function (sender, a) {
    if (!a.length) return M2.reply(sender, "Fast regen: " + (S.data.level ? S.data.level + " half-heart(s)/s" : "off"));
    var v = a[0] === "off" ? 0 : parseInt(a[0], 10); if (!(v >= 0 && v <= 5)) return M2.usage(sender, "/regen <1-5|off>");
    if (M2.denyConfig(sender)) return;
    S.data.level = v; S.save(); M2.reply(sender, v ? "Regenerating " + v + " half-heart(s) per second while fed." : "Fast regen off.");
  });
  M2.tick(ID, function (t) {
    if (t % 20 || !S.ready || !S.data.level) return;
    M2.tickPlayers().forEach(function (p) {
      try { if (M2.alive(p) && p.getHealth() < p.getMaxHealth() && p.getFoodStats().getFoodLevel() >= 6) p.heal(S.data.level); } catch (e) { }
    });
  });
  M2.log("regen installed");
}
