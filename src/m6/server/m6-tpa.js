/*@mod {"id":"m6-tpa","name":"Teleport Requests","kind":"commands","icon":"A","short":"/tpa /tpahere /tpaccept /tpdeny","description":"For LAN worlds: /tpa <player> asks to teleport to someone, /tpahere <player> asks them to come to you, they answer with /tpaccept or /tpdeny. Requests expire after 60 seconds. No cheats needed. Feeds /back."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "tpa";
  /*@M6LIB*/
  var req = {}; // target name -> {from, here, t}
  function find(name) { name = String(name || "").toLowerCase(); var hit = null; M2.players().forEach(function (o) { var n = M2.pname(o); if (n.toLowerCase() === name || (!hit && n.toLowerCase().indexOf(name) === 0)) hit = o; }); return hit; }
  function names(a) { return M2.players().map(M2.pname); }
  M2.addHelp(ID, "Teleport Requests", [["/tpa <player>", "ask to go to them"], ["/tpahere <player>", "ask them to come to you"], ["/tpaccept", "accept"], ["/tpdeny", "refuse"]]);
  function ask(here) {
    return function (sender, a, p) {
      var o = find(a[0]); if (!a[0]) return M2.usage(sender, here ? "/tpahere <player>" : "/tpa <player>");
      if (!o) return M2.reply(sender, "No player called '" + a[0] + "' is online.", true);
      if (o.getRef() === p.getRef()) return M2.reply(sender, "That's you!", true);
      var me = M2.pname(p), them = M2.pname(o);
      req[them] = { from: me, here: here, t: Date.now() };
      M2.reply(sender, "Request sent to " + them + ".");
      M2.say(o, "§b[Arcade] §e" + me + (here ? " wants you to teleport to them." : " wants to teleport to you.") + " §a/tpaccept§7 or §c/tpdeny§7 (60 s)");
    };
  }
  M2.cmd(ID, "tpa", { player: true, tab: names }, ask(false));
  M2.cmd(ID, "tpahere", { player: true, tab: names }, ask(true));
  M2.cmd(ID, ["tpaccept", "tpyes"], { player: true }, function (sender, a, p) {
    var me = M2.pname(p), r = req[me]; delete req[me];
    if (!r || Date.now() - r.t > 60000) return M2.reply(sender, "No teleport request (or it expired).", true);
    var o = find(r.from); if (!o) return M2.reply(sender, r.from + " is not online any more.", true);
    var who = r.here ? p : o, to = r.here ? o : p;
    if (who.dimension !== to.dimension) return M2.reply(sender, "You are in different dimensions.", true);
    M2.teleport(who, to.posX, to.posY, to.posZ);
    M2.reply(sender, "Accepted."); M2.say(o, "§b[Arcade] §a" + me + " accepted your request.");
  });
  M2.cmd(ID, ["tpdeny", "tpno"], { player: true }, function (sender, a, p) {
    var me = M2.pname(p), r = req[me]; delete req[me];
    if (!r) return M2.reply(sender, "No teleport request.", true);
    M2.reply(sender, "Refused."); var o = find(r.from); if (o) M2.say(o, "§b[Arcade] §c" + me + " refused your request.");
  });
  M2.onReset(ID, function () { req = {}; });
  M2.log("tpa installed");
}
