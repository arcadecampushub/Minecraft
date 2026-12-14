/*@mod {"id":"m6-replant","name":"Auto Replant","kind":"qol","icon":"P","short":"Harvested crops replant themselves","description":"Breaking a fully grown crop (wheat, carrots, potatoes, beetroot, nether wart) harvests it and plants it again right away, so farming is one click. Sneak while breaking to remove the crop for real. /replant on|off per player."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "replant";
  /*@M6LIB*/
  var S = M2.store(ID, { off: {} });
  var H = ModAPI.hooks.methods, GBS = H.nmw_World_getBlockState, GID = ModAPI.util.getIdFromBlock;
  // block id -> mature meta
  var CROPS = { 59: 7, 141: 7, 142: 7, 115: 3, 207: 3 };
  M2.addHelp(ID, "Auto Replant", [["/replant [on|off]", "replant grown crops you harvest (sneak to skip)"]]);
  M2.cmd(ID, "replant", { player: true, tab: function () { return ["on", "off"]; } }, function (sender, a, p) {
    var n = M2.pname(p), v = M2.onoff(a[0] || "toggle", !S.data.off[n]);
    if (v === null) return M2.usage(sender, "/replant [on|off]");
    if (v) delete S.data.off[n]; else S.data.off[n] = true; S.save();
    M2.reply(sender, "Auto replant " + (v ? "§aON" : "§cOFF"));
  });
  M2.around(M2.N.harvest, ID, function (call, args) {
    var iim = args[0], pos = args[1], info = null;
    try {
      if (!M2.breaking) {
        var W = iim[M2.propOf(iim, M2.N.iimWorld)], pl = iim[M2.propOf(iim, M2.N.iimPlayer)];
        var st = GBS(W, pos), blk = st && st.$getBlock(), id = blk ? GID(blk) : -1;
        if (id in CROPS) {
          var wp = ModAPI.util.wrap(pl), n = M2.pname(wp);
          if (!S.data.off[n] && !wp.isSneaking() && blk.$getMetaFromState(st) >= CROPS[id]) info = { W: W, blk: blk };
        }
      }
    } catch (e) { info = null; }
    var r = call();
    if (!info || ModAPI.util.isCritical()) return r;
    try { if (r) H.nmw_World_setBlockState(info.W, pos, info.blk.$getStateFromMeta(0), 3); } catch (e) { console.error("[replant]", e); }
    return r;
  });
  M2.log("replant installed");
}
