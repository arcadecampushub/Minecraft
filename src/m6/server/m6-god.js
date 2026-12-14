/*@mod {"id":"m6-god","name":"God Mode","kind":"commands","icon":"G","short":"/god makes you invulnerable","description":"/god toggles invulnerability in survival: no damage from mobs, falls, lava or the void... (kept after respawn, saved per world). Needs cheats/op."} */
function Server() {
  var G = globalThis, M2 = G.M2, ID = "god";
  /*@M6LIB*/
  var S = M2.store(ID, { on: {} });
  function creative(p) { try { return !!p.capabilities.isCreativeMode; } catch (e) { return false; } }
  function apply(p, on) {
    var cap = p.capabilities, want = on || creative(p);
    if (!!cap.disableDamage !== want) { cap.disableDamage = want ? 1 : 0; p.sendPlayerAbilities(); }
  }
  M2.addHelp(ID, "God Mode", [["/god [on|off]", "no damage at all"]]);
  M2.cmd(ID, ["god", "godmode"], { player: true, cheats: true, tab: function () { return ["on", "off"]; } }, function (sender, a, p) {
    var n = M2.pname(p), v = M2.onoff(a[0] || "toggle", !!S.data.on[n]);
    if (v === null) return M2.usage(sender, "/god [on|off]");
    if (v) S.data.on[n] = true; else delete S.data.on[n];
    S.save(); apply(p, v);
    if (v) { try { p.setHealth(p.getMaxHealth()); } catch (e) { } }
    M2.reply(sender, "God mode " + (v ? "§aON" : "§cOFF"));
  });
  M2.tick(ID, function (t) {
    if (t % 10 || !S.ready) return;
    var any = false; for (var k in S.data.on) { any = true; break; } if (!any) return;
    M2.tickPlayers().forEach(function (p) { if (S.data.on[M2.pname(p)] && M2.alive(p)) apply(p, true); });
  });
  M2.log("god installed");
}
