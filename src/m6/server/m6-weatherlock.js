/*@mod {"id":"m6-weatherlock","name":"Weather Lock","kind":"rules","icon":"W","short":"/weatherlock clear|rain|thunder|off","description":"/weatherlock clear keeps the sky clear forever (no more rain interrupting builds), /weatherlock rain or thunder keeps it stormy, /weatherlock off lets the weather change again. Saved per world. Needs cheats/op."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "weatherlock";
  /*@M6LIB*/
  var S = M2.store(ID, { mode: "off" });
  M2.addHelp(ID, "Weather Lock", [["/weatherlock <clear|rain|thunder|off>", "keep the weather"]]);
  M2.cmd(ID, "weatherlock", { player: false, cheats: true, tab: function (a) { return a.length <= 1 ? ["clear", "rain", "thunder", "off"] : []; } }, function (sender, a) {
    var m = (a[0] || "").toLowerCase();
    if (["clear", "rain", "thunder", "off"].indexOf(m) < 0) return M2.reply(sender, "Weather lock: " + S.data.mode + ". Usage: /weatherlock <clear|rain|thunder|off>", S.data.mode === "off");
    S.data.mode = m; S.save();
    if (m !== "off") M6.vanilla(sender, "weather " + m + " 1000000");
    M2.reply(sender, m === "off" ? "Weather changes normally again." : "Weather locked: " + m + ".");
  });
  M2.tick(ID, function (t) {
    if (t % 100 || !S.ready) return;
    var m = S.data.mode; if (m === "off") return;
    try {
      var srv = M2.server(), ws = srv.worldServers || srv.worlds, w = M6.wrap(ws[0]), info = w.getWorldInfo();
      var rain = !!info.isRaining(), thun = !!info.isThundering();
      var wantRain = m !== "clear", wantThun = m === "thunder";
      if (rain !== wantRain) info.setRaining(wantRain ? 1 : 0);
      if (thun !== wantThun) info.setThundering(wantThun ? 1 : 0);
      info.setRainTime(1000000); info.setThunderTime(1000000);
      if (!wantRain) { try { info.setCleanWeatherTime(1000000); } catch (e) { } }
    } catch (e) { }
  });
  M2.log("weatherlock installed");
}
