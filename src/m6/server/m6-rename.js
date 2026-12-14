/*@mod {"id":"m6-rename","name":"Item Rename","kind":"commands","icon":"N","short":"/rename the held item (with colours)","description":"/rename <name> names the item in your hand, with & colour codes (&c red, &a green, &l bold...), no anvil or XP needed. /rename clear removes the name."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "rename";
  /*@M6LIB*/
  M2.addHelp(ID, "Item Rename", [["/rename <name>", "name the held item (& colours)"], ["/rename clear", "remove the name"]]);
  M2.cmd(ID, ["rename", "itemname"], { player: true }, function (sender, a, p) {
    var h = M2.heldItem(p);
    if (!h) return M2.reply(sender, "Hold the item you want to rename.", true);
    var w = M6.wrap(h);
    if (!a.length) return M2.usage(sender, "/rename <name>  or  /rename clear");
    if (a[0] === "clear" && a.length === 1) { w.clearCustomName(); M2.syncInv(p); return M2.reply(sender, "Name removed."); }
    var name = a.join(" ").slice(0, 50).replace(/&([0-9a-fk-or])/gi, "§$1");
    w.setStackDisplayName(ModAPI.util.str(name));
    M2.syncInv(p); M2.reply(sender, "Renamed to §r" + name);
  });
  M2.log("rename installed");
}
