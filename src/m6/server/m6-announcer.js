/*@mod {"id":"m6-announcer","name":"Announcer & Tips","kind":"commands","icon":"!","short":"/broadcast and helpful tips","description":"/broadcast <message> shows a big announcement to everyone (cheats/op, & colours). Every 10 minutes a helpful tip about the loaded mods appears in chat (/tips off to stop, /tips every <minutes>, /tips now)."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "announcer";
  /*@M6LIB*/
  var S = M2.store(ID, { on: true, every: 10 }), next = 0, idx = Math.floor(Math.random() * 100);
  var TIPS = ["Type /modhelp to see every command of the mods in this world.", "Lagging? Turn on the FPS Boost mod, or try /fpsboost potato.",
    "/rtp takes you somewhere new and /back brings you home.", "Sneak + pickaxe on ore mines the whole vein if Vein Miner is on.",
    "Step on a Slime Block with Launch Pads on to fly up into the sky.", "/sort tidies your backpack, /condense turns ingots into blocks.",
    "Magic wands: check the Arcade Mods tab in creative for new wands.", "/calc nether <x> <z> tells you where to build your Nether portal.",
    "/near shows how many mobs are around you.", "Stand on a Block of Gold with Power Pads on for a speed boost.",
    "/hat lets you wear any block. Try a glass block!", "Back up your world from the world list: Backup."];
  function tip() {
    var l = TIPS.filter(function (t) { return true; });
    M6.broadcast("§6[Tip] §e" + l[idx++ % l.length]);
  }
  M2.addHelp(ID, "Announcer & Tips", [["/broadcast <message>", "announcement to everyone (op)"], ["/tips [on|off|now|every <min>]", "helpful tips in chat"]]);
  M2.cmd(ID, ["broadcast", "bc", "announce"], { player: false, cheats: true }, function (sender, a) {
    if (!a.length) return M2.usage(sender, "/broadcast <message>");
    var msg = a.join(" ").replace(/&([0-9a-fk-or])/gi, "§$1");
    M6.broadcast("§8§m                                        ");
    M6.broadcast("§c§l[ANNOUNCEMENT] §r" + msg);
    M6.broadcast("§8§m                                        ");
  });
  M2.cmd(ID, "tips", { player: false, tab: function (a) { return a.length <= 1 ? ["on", "off", "now", "every"] : ["5", "10", "20", "30"]; } }, function (sender, a) {
    if (a[0] === "now") return tip();
    if (a[0] === "every") { var m = parseInt(a[1], 10); if (!(m >= 1 && m <= 120)) return M2.usage(sender, "/tips every <1-120>"); if (M2.denyConfig(sender)) return; S.data.every = m; S.save(); next = 0; return M2.reply(sender, "A tip every " + m + " min."); }
    var v = M2.onoff(a[0] || "toggle", !!S.data.on); if (v === null) return M2.usage(sender, "/tips [on|off|now|every <min>]");
    if (M2.denyConfig(sender)) return;
    S.data.on = v; S.save(); M2.reply(sender, "Tips " + (v ? "§aON" : "§cOFF"));
  });
  M2.tick(ID, function (t) {
    if (t % 20 || !S.ready || !S.data.on) return;
    if (!next) { next = t + (S.data.every || 10) * 1200; return; }
    if (t >= next) { next = t + (S.data.every || 10) * 1200; if (M2.players().length) tip(); }
  });
  M2.onReset(ID, function () { next = 0; });
  M2.log("announcer installed");
}
