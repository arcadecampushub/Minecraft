/*@mod {"id":"m6-afk","name":"AFK","kind":"qol","icon":"Z","short":"/afk and automatic AFK","description":"/afk marks you as away (everyone is told), moving brings you back. After 5 minutes without moving you go AFK automatically (/afk time <minutes>, 0 = off). /afk list shows who is away."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "afk";
  /*@M6LIB*/
  var S = M2.store(ID, { minutes: 5 });
  var st = {}; // name -> {afk, x,y,z,yaw,pitch, idle}
  function set(p, name, on, why) {
    var s = st[name] || (st[name] = { idle: 0 });
    if (s.afk === on) return;
    s.afk = on; s.idle = 0;
    M6.broadcast("§7* " + name + (on ? " is now AFK" + (why ? " (" + why + ")" : "") : " is no longer AFK"));
  }
  M2.addHelp(ID, "AFK", [["/afk", "toggle away"], ["/afk list", "who is away"], ["/afk time <minutes>", "auto-AFK delay (0 = off)"]]);
  M2.cmd(ID, "afk", { player: true, tab: function (a) { return a.length <= 1 ? ["list", "time"] : []; } }, function (sender, a, p) {
    var name = M2.pname(p);
    if (a[0] === "list") { var l = Object.keys(st).filter(function (k) { return st[k].afk; }); return M2.reply(sender, l.length ? "AFK: " + l.join(", ") : "Nobody is AFK."); }
    if (a[0] === "time") {
      var m = parseInt(a[1], 10); if (!(m >= 0 && m <= 120)) return M2.usage(sender, "/afk time <0-120>");
      if (M2.denyConfig(sender)) return;
      S.data.minutes = m; S.save(); return M2.reply(sender, m ? "Auto-AFK after " + m + " min." : "Auto-AFK off.");
    }
    set(p, name, !(st[name] && st[name].afk));
  });
  M2.tick(ID, function (t) {
    if (t % 20) return;
    var ps = M2.tickPlayers(), lim = (S.data.minutes || 0) * 60;
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i], n = M2.pname(p), s = st[n] || (st[n] = { idle: 0 });
      var moved = s.x === undefined || Math.abs(p.posX - s.x) > 0.1 || Math.abs(p.posZ - s.z) > 0.1 || Math.abs(p.posY - s.y) > 0.6 || Math.abs(p.rotationYaw - s.yaw) > 1 || Math.abs(p.rotationPitch - s.pitch) > 1;
      s.x = p.posX; s.y = p.posY; s.z = p.posZ; s.yaw = p.rotationYaw; s.pitch = p.rotationPitch;
      if (moved) { s.idle = 0; if (s.afk && s.seen) set(p, n, false); s.seen = true; continue; }
      s.idle++;
      if (lim > 0 && !s.afk && s.idle >= lim) set(p, n, true, "idle");
    }
  });
  M2.onReset(ID, function () { st = {}; });
  M2.log("afk installed");
}
