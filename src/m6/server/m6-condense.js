/*@mod {"id":"m6-condense","name":"Condense","kind":"qol","icon":"C","short":"/condense ingots into blocks","description":"/condense turns every 9 iron/gold ingots, diamonds, emeralds, redstone, coal, lapis, wheat, slimeballs and melon slices you carry into their blocks (and 4 snowballs/clay balls/quartz into blocks). /condense <item> does just one kind."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "condense";
  /*@M6LIB*/
  // [item, meta, per block, block]
  var R = [["iron_ingot", 0, 9, "iron_block"], ["gold_ingot", 0, 9, "gold_block"], ["diamond", 0, 9, "diamond_block"], ["emerald", 0, 9, "emerald_block"],
    ["redstone", 0, 9, "redstone_block"], ["coal", 0, 9, "coal_block"], ["dye", 4, 9, "lapis_block"], ["wheat", 0, 9, "hay_block"],
    ["slime_ball", 0, 9, "slime"], ["melon", 0, 9, "melon_block"], ["gold_nugget", 0, 9, "gold_ingot"], ["snowball", 0, 4, "snow"],
    ["clay_ball", 0, 4, "clay"], ["quartz", 0, 4, "quartz_block"]];
  function count(p, it, meta) {
    var n = 0, size = M6.slots(p);
    for (var i = 0; i < size; i++) { var s = M6.slot(p, i); if (s && M6.itemOf(s) === it && M6.meta(s) === meta && !M6.wrap(s).hasTagCompound()) n += M6.count(s); }
    return n;
  }
  function take(p, it, meta, n) {
    var size = M6.slots(p);
    for (var i = 0; i < size && n > 0; i++) {
      var s = M6.slot(p, i); if (!s || M6.itemOf(s) !== it || M6.meta(s) !== meta || M6.wrap(s).hasTagCompound()) continue;
      var c = M6.count(s), d = Math.min(c, n); n -= d;
      if (c - d <= 0) M6.setSlot(p, i, null); else M6.setCount(s, c - d);
    }
  }
  M2.addHelp(ID, "Condense", [["/condense", "every 9 ingots/gems/... into blocks"], ["/condense <item>", "one kind, e.g. iron_ingot"]]);
  M2.cmd(ID, ["condense", "compact"], { player: true, tab: function (a) { return a.length <= 1 ? R.map(function (r) { return r[0]; }) : []; } }, function (sender, a, p) {
    var want = (a[0] || "").toLowerCase(), done = [];
    R.forEach(function (r) {
      if (want && r[0] !== want) return;
      var it = M6.item(r[0]); if (!it) return;
      var n = count(p, it, r[1]), blocks = Math.floor(n / r[2]);
      if (blocks <= 0) return;
      var out = M6.stack(r[3], 1); if (!out) return;
      take(p, it, r[1], blocks * r[2]);
      var left = blocks;
      while (left > 0) { var s = M6.stack(r[3], Math.min(64, left)); left -= Math.min(64, left); M2.give(p, s); }
      done.push(blocks + "x " + r[3].replace(/_/g, " "));
    });
    M2.syncInv(p);
    M2.reply(sender, done.length ? "Condensed: " + done.join(", ") : "Nothing to condense" + (want ? " (" + want + ")" : "") + ".", !done.length);
  });
  M2.log("condense installed");
}
