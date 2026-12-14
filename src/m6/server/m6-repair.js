/*@mod {"id":"m6-repair","name":"Repair","kind":"commands","icon":"W","short":"/repair held item or everything","description":"/repair fixes the item in your hand, /repair all fixes every tool, weapon and armor piece you carry. Needs cheats/op (like /give)."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "repair";
  /*@M6LIB*/
  function fix(st) {
    if (!st) return false;
    var w = M6.wrap(st);
    try { if (w.getMaxDamage() > 0 && w.getItemDamage() > 0) { w.setItemDamage(0); return true; } } catch (e) { }
    return false;
  }
  M2.addHelp(ID, "Repair", [["/repair", "repair the held item"], ["/repair all", "repair everything you carry"]]);
  M2.cmd(ID, ["repair", "fix"], { player: true, cheats: true, tab: function (a) { return a.length <= 1 ? ["all"] : []; } }, function (sender, a, p) {
    if (a[0] === "all") {
      var n = 0, size = M6.slots(p);
      for (var i = 0; i < size; i++) if (fix(M6.slot(p, i))) n++;
      M2.syncInv(p);
      return M2.reply(sender, n ? "Repaired " + n + " item(s)." : "Nothing needed repairing.");
    }
    var h = M2.heldItem(p);
    if (!h) return M2.reply(sender, "Hold the item you want to repair (or /repair all).", true);
    if (!fix(h)) return M2.reply(sender, "That item is not damaged.", true);
    M2.syncInv(p); M2.reply(sender, "Repaired.");
  });
  M2.log("repair installed");
}
