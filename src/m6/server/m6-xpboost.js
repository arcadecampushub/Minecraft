/*@mod {"id":"m6-xpboost","name":"XP Boost","kind":"rules","icon":"X","short":"/xpboost multiplies the XP you collect","description":"/xpboost <0.5-10> multiplies every bit of experience players collect in this world (mining, mobs, smelting, breeding, fishing). Default 2x. /xpboost 1 turns it off. Saved per world; changing it needs cheats/op when others are online."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "xpboost";
  /*@M6LIB*/
  var S = M2.store(ID, { mult: 2 }), carry = {};
  M2.addHelp(ID, "XP Boost", [["/xpboost", "current multiplier"], ["/xpboost <0.5-10>", "set it (1 = vanilla)"]]);
  M2.cmd(ID, "xpboost", { player: false, tab: function () { return ["1", "1.5", "2", "3", "5"]; } }, function (sender, a) {
    if (!a.length) return M2.reply(sender, "XP multiplier: x" + S.data.mult);
    var m = Number(a[0]); if (!(m >= 0.5 && m <= 10)) return M2.usage(sender, "/xpboost <0.5-10>");
    if (M2.denyConfig(sender)) return;
    S.data.mult = m; S.save(); M2.reply(sender, "XP multiplier x" + m + ".");
  });
  M2.around("nmep_EntityPlayer_addExperience", ID, function (call, args) {
    var m = S.ready ? S.data.mult : 1, amt = args[1] | 0;
    if (m === 1 || amt <= 0) return call();
    var k = M2.pname(ModAPI.util.wrap(args[0])), c = (carry[k] || 0) + amt * m, whole = Math.floor(c);
    carry[k] = c - whole;
    return call([args[0], whole]);
  });
  M2.onReset(ID, function () { carry = {}; });
  M2.log("xpboost installed");
}
