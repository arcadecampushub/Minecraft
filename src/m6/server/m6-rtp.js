/*@mod {"id":"m6-rtp","name":"Random Teleport","kind":"commands","icon":"R","short":"/rtp: teleport to a random safe spot","description":"/rtp [radius] teleports you to a random safe spot on dry land (default 2000 blocks from spawn, max 10000). You hover until the chunk has loaded, then land on solid ground with no fall damage. 30 s cooldown, feeds /back."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "rtp";
  /*@M6LIB*/
  var last = {}, pending = {};
  M2.addHelp(ID, "Random Teleport", [["/rtp [radius]", "random safe spot (default 2000, max 10000), 30 s cooldown"]]);
  M2.cmd(ID, ["rtp", "wild"], { player: true, tab: function () { return ["500", "1000", "2000", "5000"]; } }, function (sender, a, p) {
    var name = M2.pname(p), now = Date.now();
    if (p.dimension !== 0) return M2.reply(sender, "/rtp only works in the Overworld.", true);
    if (pending[name]) return M2.reply(sender, "Already looking for a spot...", true);
    if (last[name] && now - last[name] < 30000 && !M2.allowed(sender)) return M2.reply(sender, "Wait " + Math.ceil((30000 - (now - last[name])) / 1000) + " s before the next /rtp.", true);
    var r = a[0] ? parseInt(a[0], 10) : 2000;
    if (!(r >= 100 && r <= 10000)) return M2.usage(sender, "/rtp [100-10000]");
    last[name] = now;
    M2.rememberBack(p);
    var W = M2.worldOf(p), sp = null;
    try { var si = W.getSpawnPoint(); sp = { x: si.getX(), z: si.getZ() }; } catch (e) { sp = { x: 0, z: 0 }; }
    var job = { p: p, W: W, tries: 0, r: r, sp: sp, t: 0 };
    function pick() {
      var ang = Math.random() * Math.PI * 2, d = job.r * (0.3 + 0.7 * Math.sqrt(Math.random()));
      job.x = Math.floor(job.sp.x + Math.cos(ang) * d) + 0.5; job.z = Math.floor(job.sp.z + Math.sin(ang) * d) + 0.5; job.t = 0; job.tries++;
    }
    pick(); pending[name] = job;
    M2.reply(sender, "Searching for a safe spot...");
  });
  M2.tick(ID, function () {
    for (var n in pending) {
      var j = pending[n], p = j.p;
      try {
        if (!M2.alive(p)) { delete pending[n]; continue; }
        p.fallDistance = 0; p.motionY = 0;
        p.setPositionAndUpdate(j.x, 250, j.z); // hover while the chunk loads
        j.t++;
        if (!M2.loaded(j.W, j.x | 0, j.z | 0)) { if (j.t > 200) { delete pending[n]; M2.reply(p, "The world took too long to load there, try again.", true); } continue; }
        var y = M2.safeY(j.W, Math.floor(j.x), Math.floor(j.z), 140, 50);
        if (y == null) {
          if (j.tries >= 8) { delete pending[n]; var b = M2.lastPos[n]; if (b) p.setPositionAndUpdate(b.x, b.y, b.z); M2.reply(p, "Only water there, try again.", true); continue; }
          var ang = Math.random() * Math.PI * 2, d = j.r * (0.3 + 0.7 * Math.sqrt(Math.random()));
          j.x = Math.floor(j.sp.x + Math.cos(ang) * d) + 0.5; j.z = Math.floor(j.sp.z + Math.sin(ang) * d) + 0.5; j.t = 0; j.tries++;
          continue;
        }
        delete pending[n];
        p.fallDistance = 0; p.setPositionAndUpdate(j.x, y, j.z);
        M2.reply(p, "Teleported to " + Math.floor(j.x) + " " + y + " " + Math.floor(j.z) + ". §7(/back to return)");
      } catch (e) { delete pending[n]; console.error("[rtp]", e); }
    }
  });
  M2.onReset(ID, function () { pending = {}; });
  M2.log("rtp installed");
}
