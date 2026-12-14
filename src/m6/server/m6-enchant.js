/*@mod {"id":"m6-enchant","name":"Enchanter","kind":"commands","icon":"E","short":"/ench any enchantment on the held item","description":"/ench <enchantment> [level] puts any enchantment on the held item, on any item and up to level 10 (sharpness, efficiency, fortune, unbreaking, protection, looting, power, infinity, mending on 1.12...). /ench list shows the names. Needs cheats/op."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "enchant";
  /*@M6LIB*/
  var H = ModAPI.hooks.methods;
  var N18 = ["protection", "fire_protection", "feather_falling", "blast_protection", "projectile_protection", "respiration", "aqua_affinity", "thorns", "depth_strider",
    "sharpness", "smite", "bane_of_arthropods", "knockback", "fire_aspect", "looting", "efficiency", "silk_touch", "unbreaking", "fortune", "power", "punch", "flame", "infinity", "luck_of_the_sea", "lure"];
  var N12 = ["frost_walker", "binding_curse", "mending", "vanishing_curse", "sweeping"];
  function list() { return M2.is12 ? N18.concat(N12) : N18; }
  var ALIAS = { sharp: "sharpness", eff: "efficiency", unb: "unbreaking", prot: "protection", loot: "looting", fort: "fortune", silk: "silk_touch", inf: "infinity", fa: "fire_aspect", kb: "knockback", ff: "feather_falling", bane: "bane_of_arthropods" };
  function ench(name) { try { return H.nme_Enchantment_getEnchantmentByLocation(ModAPI.util.str(name)); } catch (e) { return null; } }
  M2.addHelp(ID, "Enchanter", [["/ench <name> [1-10]", "enchant the held item"], ["/ench list", "enchantment names"]]);
  M2.cmd(ID, ["ench", "enchantit"], { player: true, cheats: true, tab: function (a) { return a.length <= 1 ? list().concat(["list"]) : ["1", "2", "3", "4", "5", "10"]; } }, function (sender, a, p) {
    if (!a[0] || a[0] === "list") return M2.reply(sender, "Enchantments: " + list().join(", "));
    var nm = (ALIAS[a[0].toLowerCase()] || a[0].toLowerCase()).replace(/^minecraft:/, ""), lvl = a[1] ? parseInt(a[1], 10) : 1;
    if (!(lvl >= 1 && lvl <= 10)) return M2.usage(sender, "/ench <name> [1-10]");
    var e = ench(nm); if (!e) return M2.reply(sender, "Unknown enchantment '" + nm + "'. /ench list", true);
    var h = M2.heldItem(p); if (!h) return M2.reply(sender, "Hold the item to enchant.", true);
    H.nmi_ItemStack_addEnchantment(M6.raw(h), e, lvl);
    M2.syncInv(p); M2.reply(sender, "Added " + nm.replace(/_/g, " ") + " " + lvl + ".");
  });
  M2.log("enchant installed");
}
