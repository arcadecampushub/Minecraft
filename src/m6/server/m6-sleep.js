/*@mod {"id":"m6-sleep","name":"One Player Sleep","kind":"rules","icon":"z","short":"Skip the night when enough players sleep","description":"On LAN worlds the night is skipped when enough players are in bed (default 1 player = anyone, /sleep percent <1-100> to change). Also clears rain in the morning. Everyone is told who went to bed."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "sleep";
  /*@M6LIB*/
  var S = M2.store(ID, { percent: 0 }), wasAsleep = {}, cool = 0;
  function sleeping(p) { try { return !!p.isPlayerSleeping(); } catch (e) { return false; } }
  function fully(p) { try { return !!p.isPlayerFullyAsleep(); } catch (e) { return false; } }
  M2.addHelp(ID, "One Player Sleep", [["/sleep", "who is sleeping"], ["/sleep percent <1-100>", "share of players needed (0 = one player)"]]);
  M2.cmd(ID, "sleep", { player: false, tab: function (a) { return a.length <= 1 ? ["percent"] : ["0", "25", "50", "100"]; } }, function (sender, a) {
    if (a[0] === "percent") {
      var n = parseInt(a[1], 10); if (!(n >= 0 && n <= 100)) return M2.usage(sender, "/sleep percent <0-100>");
      if (M2.denyConfig(sender)) return;
      S.data.percent = n; S.save(); return M2.reply(sender, n ? n + "% of players must sleep." : "One sleeping player skips the night.");
    }
    var ps = M2.players(), z = ps.filter(sleeping).map(M2.pname);
    M2.reply(sender, z.length + "/" + ps.length + " sleeping" + (z.length ? ": " + z.join(", ") : "") + ". Needed: " + need(ps.length) + ".");
  });
  function need(n) { var pc = S.data.percent || 0; return pc <= 0 ? 1 : Math.max(1, Math.ceil(n * pc / 100)); }
  M2.tick(ID, function (t) {
    if (t % 10 || !S.ready) return;
    var ps = M2.tickPlayers(), over = ps.filter(function (p) { return p.dimension === 0; });
    if (!over.length) return;
    over.forEach(function (p) { var n = M2.pname(p), s = sleeping(p); if (s && !wasAsleep[n] && over.length > 1) M6.broadcast("§7☾ " + n + " went to bed (" + over.filter(sleeping).length + "/" + need(over.length) + ")"); wasAsleep[n] = s; });
    if (cool > 0) { cool--; return; }
    if (over.length < 2) return; // singleplayer: vanilla already skips the night
    var asleep = over.filter(fully).length;
    if (asleep < need(over.length)) return;
    try {
      var srv = M2.server(), ws = srv.worldServers || srv.worlds, w = M6.wrap(ws[0]);
      var tod = Number(w.getWorldTime()) % 24000;
      if (tod < 12000) return;
      M6.vanilla(srv, "time add " + (24000 - tod));
      M6.vanilla(srv, "weather clear");
      over.forEach(function (p) { try { p.wakeUpPlayer(0, 1, 1); } catch (e) { } });
      M6.broadcast("§e☀ Good morning! The night was skipped.");
      cool = 20;
    } catch (e) { console.error("[sleep]", e); cool = 20; }
  });
  M2.log("sleep installed");
}
