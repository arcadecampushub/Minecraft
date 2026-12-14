/*@mod {"id":"m6-timelock","name":"Time Lock","kind":"rules","icon":"T","short":"/timelock freezes the time of day","description":"/timelock <day|noon|sunset|night|midnight> freezes the sun at that time, /timelock off lets time run again. Uses the vanilla doDaylightCycle rule, so it is saved in the world. Needs cheats/op."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "timelock";
  /*@M6LIB*/
  var T = { day: 1000, morning: 1000, noon: 6000, sunset: 12000, dusk: 12500, night: 14000, midnight: 18000, sunrise: 23000 };
  M2.addHelp(ID, "Time Lock", [["/timelock <day|noon|sunset|night|midnight>", "freeze the time"], ["/timelock off", "time runs again"]]);
  M2.cmd(ID, "timelock", { player: false, cheats: true, tab: function (a) { return a.length <= 1 ? Object.keys(T).concat(["off"]) : []; } }, function (sender, a) {
    var k = (a[0] || "").toLowerCase();
    if (k === "off" || k === "unlock") { M6.vanilla(sender, "gamerule doDaylightCycle true"); return M2.reply(sender, "Time runs normally again."); }
    if (!(k in T)) return M2.usage(sender, "/timelock <" + Object.keys(T).join("|") + "|off>");
    M6.vanilla(sender, "time set " + T[k]); M6.vanilla(sender, "gamerule doDaylightCycle false");
    M2.reply(sender, "Time locked at " + k + ". §7(/timelock off to unlock)");
  });
  M2.log("timelock installed");
}
