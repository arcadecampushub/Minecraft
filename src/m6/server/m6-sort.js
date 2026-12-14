/*@mod {"id":"m6-sort","name":"Inventory Sort","kind":"qol","icon":"S","short":"/sort tidies your inventory","description":"/sort tidies your backpack: stacks of the same item are merged and everything is ordered by item. Your hotbar and armor are left alone (/sort all includes the hotbar)."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "sort";
  /*@M6LIB*/
  function key(st) { return M6.itemId(M6.itemOf(st)) * 65536 + M6.meta(st); }
  function hasTag(st) { try { return !!M6.wrap(st).hasTagCompound(); } catch (e) { return true; } }
  M2.addHelp(ID, "Inventory Sort", [["/sort", "merge + order the backpack (slots above the hotbar)"], ["/sort all", "include the hotbar"]]);
  M2.cmd(ID, ["sort", "sortinv"], { player: true, tab: function (a) { return a.length <= 1 ? ["all"] : []; } }, function (sender, a, p) {
    var from = a[0] === "all" ? 0 : 9, to = 36, list = [];
    for (var i = from; i < to; i++) { var s = M6.slot(p, i); if (s) list.push(s); }
    // merge equal, tag-less stacks
    var merged = 0;
    for (var x = 0; x < list.length; x++) {
      var A = list[x]; if (!A || hasTag(A)) continue;
      var max = M6.wrap(A).getMaxStackSize();
      for (var y = x + 1; y < list.length && M6.count(A) < max; y++) {
        var B = list[y]; if (!B || hasTag(B) || key(B) !== key(A)) continue;
        var mv = Math.min(max - M6.count(A), M6.count(B));
        M6.setCount(A, M6.count(A) + mv); M6.setCount(B, M6.count(B) - mv); merged++;
        if (M6.count(B) <= 0) list[y] = null;
      }
    }
    list = list.filter(function (s) { return s && M6.count(s) > 0; });
    list.sort(function (u, v) { return key(u) - key(v) || M6.count(v) - M6.count(u); });
    for (var k = from; k < to; k++) M6.setSlot(p, k, list[k - from] || null);
    M2.syncInv(p);
    M2.reply(sender, "Sorted " + list.length + " stack(s)" + (merged ? ", merged " + merged : "") + ".");
  });
  M2.log("sort installed");
}
