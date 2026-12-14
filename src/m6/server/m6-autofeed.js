/*@mod {"id":"m6-autofeed","name":"Auto Feed","kind":"qol","icon":"B","short":"/autofeed eats food from your inventory","description":"/autofeed on: when your food bar drops to 7 drumsticks or less you automatically eat the best food in your inventory (never rotten flesh, spider eyes, poisonous potatoes, pufferfish or golden apples). Per player."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "autofeed";
  /*@M6LIB*/
  var S = M2.store(ID, { on: {} }), H = ModAPI.hooks.methods;
  var BAD = { rotten_flesh: 1, spider_eye: 1, poisonous_potato: 1, golden_apple: 1, chorus_fruit: 1, golden_carrot: 0 };
  var badItems = null;
  function bad(it) {
    if (!badItems) { badItems = []; Object.keys(BAD).forEach(function (n) { if (BAD[n]) { var x = M6.item(n); if (x) badItems.push(x); } }); }
    return badItems.indexOf(it) >= 0;
  }
  M2.addHelp(ID, "Auto Feed", [["/autofeed [on|off]", "eat automatically when hungry"]]);
  M2.cmd(ID, "autofeed", { player: true, tab: function () { return ["on", "off"]; } }, function (sender, a, p) {
    var n = M2.pname(p), v = M2.onoff(a[0] || "toggle", !!S.data.on[n]); if (v === null) return M2.usage(sender, "/autofeed [on|off]");
    if (v) S.data.on[n] = true; else delete S.data.on[n]; S.save();
    M2.reply(sender, "Auto feed " + (v ? "§aON" : "§cOFF"));
  });
  function eat(p) {
    var fs = p.getFoodStats(), food = fs.getFoodLevel();
    if (food > 14) return;
    var best = -1, bestHeal = 0, size = Math.min(36, M6.slots(p));
    for (var i = 0; i < size; i++) {
      var s = M6.slot(p, i), it = s && M6.itemOf(s);
      if (!it || !M2.isA("net.minecraft.item.ItemFood", it) || bad(it)) continue;
      if (M6.isA("net.minecraft.item.ItemFishFood", it) && M6.meta(s) === 3) continue; // pufferfish
      var heal = H.nmi_ItemFood_getHealAmount(it, s);
      // prefer the food that fills the gap best without wasting much
      var score = Math.min(heal, 20 - food) * 10 - Math.max(0, heal - (20 - food));
      if (score > bestHeal) { bestHeal = score; best = i; }
    }
    if (best < 0) return;
    var st = M6.slot(p, best), item = M6.itemOf(st);
    H.nmu_FoodStats_addStats(fs.getRef(), H.nmi_ItemFood_getHealAmount(item, st), H.nmi_ItemFood_getSaturationModifier(item, st));
    var c = M6.count(st); if (c <= 1) M6.setSlot(p, best, null); else M6.setCount(st, c - 1);
    M2.syncInv(p);
    try { var W = M2.worldOf(p); W.playSoundAtEntity(p.getRef(), ModAPI.util.str("random.burp"), 0.5, 1.0); } catch (e) { }
    M2.actionBar(p, "§aAuto feed: ate " + ModAPI.util.ustr(M6.wrap(st).getDisplayName().getRef ? M6.wrap(st).getDisplayName().getRef() : M6.wrap(st).getDisplayName()));
  }
  M2.tick(ID, function (t) {
    if (t % 40 || !S.ready) return;
    var any = false; for (var k in S.data.on) { any = true; break; } if (!any) return;
    M2.tickPlayers().forEach(function (p) { if (S.data.on[M2.pname(p)] && M2.alive(p)) try { eat(p); } catch (e) { console.error("[autofeed]", e); } });
  });
  M2.log("autofeed installed");
}
