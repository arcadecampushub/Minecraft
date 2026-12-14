/*@mod {"id":"m6-near","name":"Nearby Radar","kind":"commands","icon":"N","short":"/near lists players and mobs around you","description":"/near [radius] lists the players near you with their distance and counts the mobs and animals around you by type (default 32 blocks, max 128)."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "near";
  /*@M6LIB*/
  M2.addHelp(ID, "Nearby Radar", [["/near [radius]", "players + mob counts nearby (default 32)"]]);
  M2.cmd(ID, "near", { player: true, tab: function () { return ["16", "32", "64", "128"]; } }, function (sender, a, p) {
    var r = a[0] ? parseInt(a[0], 10) : 32;
    if (!(r >= 4 && r <= 128)) return M2.usage(sender, "/near [4-128]");
    var me = p.getRef(), W = M2.worldOf(p), pl = [], counts = {};
    M2.players().forEach(function (o) { if (o.getRef() === me || o.dimension !== p.dimension) return; var d = M6.dist(o, p); if (d <= r) pl.push(M2.pname(o) + " §7(" + Math.round(d) + "m)§a"); });
    M2.entitiesNear(W, "net.minecraft.entity.EntityLiving", p.posX, p.posY, p.posZ, r, Math.min(r, 64)).forEach(function (e) {
      var n = M6.entName(e); counts[n] = (counts[n] || 0) + 1;
    });
    var mobs = Object.keys(counts).sort(function (x, y) { return counts[y] - counts[x]; }).map(function (k) { return counts[k] + " " + k; });
    M2.reply(sender, "Within " + r + " blocks:");
    M2.say(sender, "§a Players: " + (pl.length ? pl.join(", ") : "§7none"));
    M2.say(sender, "§a Mobs: " + (mobs.length ? "§f" + mobs.join(", ") : "§7none"));
  });
  M2.log("near installed");
}
