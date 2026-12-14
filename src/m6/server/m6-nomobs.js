/*@mod {"id":"m6-nomobs","name":"No Hostile Mobs","kind":"rules","icon":"!","short":"/nomobs removes hostile mobs","description":"/nomobs on removes zombies, skeletons, creepers, spiders, slimes, ghasts and other hostile mobs around players while keeping your difficulty (hunger, animals and everything else stay the same). /nomobs off brings them back. Saved per world."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "nomobs";
  /*@M6LIB*/
  var S = M2.store(ID, { on: false }), removed = 0;
  M2.addHelp(ID, "No Hostile Mobs", [["/nomobs [on|off]", "remove hostile mobs near players"]]);
  M2.cmd(ID, ["nomobs", "peacefulmobs"], { player: false, tab: function () { return ["on", "off"]; } }, function (sender, a) {
    var v = M2.onoff(a[0] || "toggle", !!S.data.on);
    if (v === null) return M2.usage(sender, "/nomobs [on|off]");
    if (M2.denyConfig(sender)) return;
    S.data.on = v; S.save(); M2.reply(sender, "Hostile mobs " + (v ? "§cremoved" : "§aallowed") + "§a." + (removed && !v ? " (" + removed + " removed so far)" : ""));
  });
  var KINDS = ["net.minecraft.entity.monster.EntityMob", "net.minecraft.entity.monster.EntitySlime", "net.minecraft.entity.monster.EntityGhast"];
  M2.tick(ID, function (t) {
    if (t % 20 || !S.ready || !S.data.on) return;
    M2.tickPlayers().forEach(function (p) {
      var W = M2.worldOf(p);
      KINDS.forEach(function (k) {
        try { M2.entitiesNear(W, k, p.posX, p.posY, p.posZ, 96, 96).forEach(function (e) { if (!e.$isDead) { e.$setDead(); removed++; } }); } catch (e) { }
      });
    });
  });
  M2.log("nomobs installed");
}
