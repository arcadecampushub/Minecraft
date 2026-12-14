/*@mod {"id":"m6-launchpads","name":"Launch Pads","kind":"qol","icon":"^","short":"Slime blocks launch you into the air","description":"Step on a Slime Block to get launched high into the air (and a little forward, in the direction you look). Landing after a launch never hurts. Sneak to stand on slime normally. /launchpad power <1-5> changes the height."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "launchpads";
  /*@M6LIB*/
  var S = M2.store(ID, { power: 2 }), air = {}, cool = {};
  var SLIME = 165;
  M2.addHelp(ID, "Launch Pads", [["(step on a Slime Block)", "launch into the air"], ["/launchpad power <1-5>", "launch height"]]);
  M2.cmd(ID, ["launchpad", "launchpads"], { player: false, tab: function (a) { return a.length <= 1 ? ["power"] : ["1", "2", "3", "4", "5"]; } }, function (sender, a) {
    if (a[0] !== "power") return M2.reply(sender, "Launch power " + S.data.power + ". /launchpad power <1-5>");
    var v = parseInt(a[1], 10); if (!(v >= 1 && v <= 5)) return M2.usage(sender, "/launchpad power <1-5>");
    if (M2.denyConfig(sender)) return;
    S.data.power = v; S.save(); M2.reply(sender, "Launch power " + v + ".");
  });
  M2.tick(ID, function (t) {
    if (!S.ready) return;
    M2.tickPlayers().forEach(function (p) {
      try {
        var n = M2.pname(p);
        if (air[n]) { p.fallDistance = 0; if (p.onGround && air[n]++ > 5) delete air[n]; }
        if (t % 2) return;
        if (cool[n] && --cool[n] > 0) return;
        if (!p.onGround || p.isSneaking() || !M2.alive(p)) return;
        var W = M2.worldOf(p), x = Math.floor(p.posX), y = Math.floor(p.posY - 0.2), z = Math.floor(p.posZ);
        if (!M2.loaded(W, x, z) || M2.idAt(W, x, y, z) !== SLIME) return;
        var pw = S.data.power || 2, yaw = p.rotationYaw * Math.PI / 180;
        p.motionY = 0.9 + pw * 0.35; p.motionX = -Math.sin(yaw) * 0.6 * pw / 2; p.motionZ = Math.cos(yaw) * 0.6 * pw / 2;
        p.velocityChanged = 1; air[n] = 1; cool[n] = 6;
      } catch (e) { }
    });
  });
  M2.around("nmep_EntityPlayer_fall", ID, function (call, args) {
    try { var n = M2.pname(ModAPI.util.wrap(args[0])); if (air[n]) { delete air[n]; return; } } catch (e) { }
    return call();
  });
  M2.onReset(ID, function () { air = {}; cool = {}; });
  M2.log("launchpads installed");
}
