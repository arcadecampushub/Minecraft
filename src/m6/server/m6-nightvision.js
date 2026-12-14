/*@mod {"id":"m6-nightvision","name":"Night Vision","kind":"qol","icon":"V","short":"/nv permanent night vision","description":"/nv toggles permanent night vision for you (kept after death and respawn, no flickering at the end). Works in survival, no cheats needed."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "nightvision";
  /*@M6LIB*/
  var S = M2.store(ID, { on: {} });
  M2.addHelp(ID, "Night Vision", [["/nv", "toggle permanent night vision"]]);
  M2.cmd(ID, ["nv", "nightvision"], { player: true, tab: function () { return ["on", "off"]; } }, function (sender, a, p) {
    var n = M2.pname(p), v = M2.onoff(a[0] || "toggle", !!S.data.on[n]);
    if (v === null) return M2.usage(sender, "/nv [on|off]");
    if (v) { S.data.on[n] = true; M6.effect(p, "nightvision", 30, 0, true); }
    else { delete S.data.on[n]; try { p.getRef().$removePotionEffect(M6.potion("nightvision")); } catch (e) { console.error("[nv]", e); } }
    S.save(); M2.reply(sender, "Night vision " + (v ? "§aON" : "§cOFF"));
  });
  M2.tick(ID, function (t) {
    if (t % 100 || !S.ready) return;
    var any = false; for (var k in S.data.on) { any = true; break; } if (!any) return;
    M2.tickPlayers().forEach(function (p) { if (S.data.on[M2.pname(p)] && M2.alive(p)) try { M6.effect(p, "nightvision", 30, 0, true); } catch (e) { } });
  });
  M2.log("nightvision installed");
}
