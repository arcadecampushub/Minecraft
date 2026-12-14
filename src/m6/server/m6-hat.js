/*@mod {"id":"m6-hat","name":"Hats","kind":"commands","icon":"H","short":"/hat wears the held item","description":"/hat puts the item or block in your hand on your head (glass, pumpkins, flowers, anything). Your old helmet goes back to your hand. /hat off takes it off."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "hat";
  /*@M6LIB*/
  var HEAD = 39;
  M2.addHelp(ID, "Hats", [["/hat", "wear the held item"], ["/hat off", "take the hat off"]]);
  M2.cmd(ID, "hat", { player: true, tab: function (a) { return a.length <= 1 ? ["off"] : []; } }, function (sender, a, p) {
    var cur = p.inventory.currentItem, held = M6.slot(p, cur), head = M6.slot(p, HEAD);
    if (a[0] === "off") {
      if (!head) return M2.reply(sender, "You are not wearing anything.", true);
      M6.setSlot(p, HEAD, null); M2.give(p, head); M2.syncInv(p); return M2.reply(sender, "Hat off.");
    }
    if (!held) return M2.reply(sender, "Hold the item you want to wear.", true);
    if (M6.count(held) > 1) {
      var one = M6.wrap(held).copy(); one = M6.raw(one); M6.setCount(one, 1); M6.setCount(held, M6.count(held) - 1);
      M6.setSlot(p, HEAD, one); if (head) M2.give(p, head);
    } else { M6.setSlot(p, HEAD, held); M6.setSlot(p, cur, head); }
    M2.syncInv(p); M2.reply(sender, "Nice hat!");
  });
  M2.log("hat installed");
}
