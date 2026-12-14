/*@mod {"id":"m6-itemclear","name":"Auto Item Clear","kind":"qol","icon":"L","short":"Clears dropped items every few minutes (less lag)","description":"Removes items lying on the ground every 15 minutes, with a warning 30 and 5 seconds before, so mob farms and explosions don't lag the world. Items dropped in the last 30 seconds are kept. /itemclear now, /itemclear every <minutes>, /itemclear off."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "itemclear";
  /*@M6LIB*/
  var S = M2.store(ID, { on: true, every: 15 }), next = 0, warned = 0;
  function clear() {
    var n = 0, srv = M2.server(); if (!srv) return 0;
    var ws = srv.worldServers || srv.worlds, EI = M2.cls("net.minecraft.entity.item.EntityItem");
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i]; if (!w) continue;
      var wr = w.getRef ? w.getRef() : w, list = wr[M2.propOf(wr, "$loadedEntityList")];
      for (var j = 0, sz = list.$size(); j < sz; j++) {
        var e = list.$get(j);
        if (!e || e.$isDead || !EI.instanceOf(e)) continue;
        var age = e[M2.propOf(e, "$age")] | 0;
        if (age < 600) continue; // younger than 30 s
        e.$setDead(); n++;
      }
    }
    return n;
  }
  M2.addHelp(ID, "Auto Item Clear", [["/itemclear now", "clear ground items now"], ["/itemclear every <min>", "interval"], ["/itemclear [on|off]", "automatic clearing"]]);
  M2.cmd(ID, ["itemclear", "clearlag"], { player: false, tab: function (a) { return a.length <= 1 ? ["now", "every", "on", "off"] : ["5", "10", "15", "30"]; } }, function (sender, a) {
    if (a[0] === "now") { if (M2.denyConfig(sender)) return; return M2.reply(sender, "Removed " + clear() + " item(s) from the ground."); }
    if (a[0] === "every") { var m = parseInt(a[1], 10); if (!(m >= 1 && m <= 120)) return M2.usage(sender, "/itemclear every <1-120>"); if (M2.denyConfig(sender)) return; S.data.every = m; S.save(); next = 0; return M2.reply(sender, "Ground items are cleared every " + m + " min."); }
    if (!a.length) return M2.reply(sender, "Auto item clear " + (S.data.on ? "on, every " + S.data.every + " min" : "off") + ".");
    var v = M2.onoff(a[0], !!S.data.on); if (v === null) return M2.usage(sender, "/itemclear [now|every <min>|on|off]");
    if (M2.denyConfig(sender)) return;
    S.data.on = v; S.save(); next = 0; M2.reply(sender, "Auto item clear " + (v ? "§aON" : "§cOFF"));
  });
  M2.tick(ID, function (t) {
    if (t % 20 || !S.ready || !S.data.on) return;
    var per = (S.data.every || 15) * 1200;
    if (!next) { next = t + per; warned = 0; return; }
    var left = next - t;
    if (left <= 600 && warned < 1) { warned = 1; M6.broadcast("§e[Arcade] Items on the ground will be cleared in 30 seconds."); }
    if (left <= 100 && warned < 2) { warned = 2; M6.broadcast("§c[Arcade] Clearing ground items in 5 seconds!"); }
    if (left <= 0) { var n = clear(); M6.broadcast("§a[Arcade] Cleared " + n + " item(s) from the ground."); next = t + per; warned = 0; }
  });
  M2.onReset(ID, function () { next = 0; warned = 0; });
  M2.log("itemclear installed");
}
