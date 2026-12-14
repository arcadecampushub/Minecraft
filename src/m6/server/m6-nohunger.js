/*@mod {"id":"m6-nohunger","name":"No Hunger","kind":"qol","icon":"F","short":"/nohunger keeps you fed","description":"/nohunger keeps your food bar full (per player, saved per world). Needs cheats/op when other players are online, so it can't be used to get an edge on a shared LAN world."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "nohunger";
  /*@M6LIB*/
  var S = M2.store(ID, { on: {} }), H = ModAPI.hooks.methods;
  M2.addHelp(ID, "No Hunger", [["/nohunger [on|off]", "food bar stays full"]]);
  M2.cmd(ID, ["nohunger", "fullfood"], { player: true, tab: function () { return ["on", "off"]; } }, function (sender, a, p) {
    var n = M2.pname(p), v = M2.onoff(a[0] || "toggle", !!S.data.on[n]);
    if (v === null) return M2.usage(sender, "/nohunger [on|off]");
    if (v && M2.denyConfig(sender)) return;
    if (v) S.data.on[n] = true; else delete S.data.on[n];
    S.save(); M2.reply(sender, "No hunger " + (v ? "§aON" : "§cOFF"));
  });
  M2.tick(ID, function (t) {
    if (t % 20 || !S.ready) return;
    var any = false; for (var k in S.data.on) { any = true; break; } if (!any) return;
    M2.tickPlayers().forEach(function (p) {
      if (!S.data.on[M2.pname(p)] || !M2.alive(p)) return;
      try { var fs = p.getFoodStats(); if (fs.getFoodLevel() < 20 || fs.getSaturationLevel() < 5) H.nmu_FoodStats_addStats(fs.getRef(), 20, 1.0); } catch (e) { }
    });
  });
  M2.log("nohunger installed");
}
