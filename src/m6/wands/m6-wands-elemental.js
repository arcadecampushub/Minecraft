/*@mod {"id":"m6-wands-elemental","name":"Elemental Wands","kind":"items","icon":"*","short":"Frost, Wind and Storm wands","description":"Three new wands (Combat tab, right-click, with cooldowns): Frost Wand freezes mobs where you aim (Slowness IV + Weakness, puts out fire), Wind Wand blasts every mob around you away, Storm Wand calls lightning on up to 4 hostile mobs near where you aim. Craftable (snowball / feather / redstone block on gold sticks).","affectsWorld":true} */
/*@wands [["frost_wand","Frost Wand","tabCombat",{"c":[120,210,255],"l":[230,250,255],"d":[40,120,200]},4400],["wind_wand","Wind Wand","tabCombat",{"c":[210,235,225],"l":[255,255,255],"d":[140,180,170]},4401],["storm_wand","Storm Wand","tabCombat",{"c":[90,90,200],"l":[200,200,255],"d":[40,40,120]},4402]] */
//@HELPERS
    // ---- M6 wand helpers (raw engine calls; same names on 1.8.8 and 1.12.2) ----
    var POT = { speed: ["moveSpeed", "SPEED"], slow: ["moveSlowdown", "SLOWNESS"], jump: ["jump", "JUMP_BOOST"], regen: ["regeneration", "REGENERATION"],
      resist: ["resistance", "RESISTANCE"], fireres: ["fireResistance", "FIRE_RESISTANCE"], nightvision: ["nightVision", "NIGHT_VISION"], absorb: ["absorption", "ABSORPTION"],
      weakness: ["weakness", "WEAKNESS"], poison: ["poison", "POISON"], wither: ["wither", "WITHER"], blind: ["blindness", "BLINDNESS"], hunger: ["hunger", "HUNGER"],
      fatigue: ["digSlowdown", "MINING_FATIGUE"], nausea: ["confusion", "NAUSEA"], strength: ["damageBoost", "STRENGTH"], haste: ["digSpeed", "HASTE"] };
    function potion(key) {
      var k = POT[key]; if (!k) return null;
      if (IS112) return C("net.minecraft.init.MobEffects").staticVariables[k[1]] || null;
      var P = C("net.minecraft.potion.Potion").staticVariables[k[0]]; return P ? P[prop(P, "$id")] : null;
    }
    var PEC = null;
    function fx(ent, key, secs, amp) {
      var pot = potion(key); if (pot == null) return;
      PEC = PEC || C("net.minecraft.potion.PotionEffect").constructors.find(function (c) { return c.length === 3; });
      H.nme_EntityLivingBase_addPotionEffect(ent, PEC(pot, Math.round(secs * 20), amp | 0));
    }
    function unfx(ent, key) { var pot = potion(key); if (pot != null) try { H.nme_EntityLivingBase_removePotionEffect(ent, pot); } catch (e) { } }
    var AABBC = null;
    function living(world, except, x, y, z, r) { // EntityLivingBase within r of x,y,z (sphere), excluding `except`
      AABBC = AABBC || C(IS112 ? "net.minecraft.util.math.AxisAlignedBB" : "net.minecraft.util.AxisAlignedBB").constructors.find(function (c) { return c.length === 6; });
      var l = H.nmw_World_getEntitiesWithinAABBExcludingEntity(world, except, AABBC(x - r, y - r, z - r, x + r, y + r, z + r)), out = [], LB = C("net.minecraft.entity.EntityLivingBase");
      for (var i = 0; i < l.$size(); i++) {
        var e = l.$get(i);
        if (!LB.instanceOf(e) || F(e, "$isDead")) continue;
        var dx = F(e, "$posX") - x, dy = F(e, "$posY") - y, dz = F(e, "$posZ") - z;
        if (dx * dx + dy * dy + dz * dz <= r * r) out.push(e);
      }
      return out;
    }
    function isPlayerE(e) { return C("net.minecraft.entity.player.EntityPlayer").instanceOf(e); }
    function isHostile(e) { try { return C("net.minecraft.entity.monster.IMob").instanceOf(e); } catch (x) { return C("net.minecraft.entity.monster.EntityMob").instanceOf(e); } }
    function push(e, vx, vy, vz) {
      e[prop(e, "$motionX")] = vx; e[prop(e, "$motionY")] = vy; e[prop(e, "$motionZ")] = vz;
      e[prop(e, "$velocityChanged")] = 1; e[prop(e, "$isAirBorne")] = 1;
    }
    // no fall damage for a while after a wand moved you (installed once per server worker)
    var SAFE = G.__m6safe = G.__m6safe || {};
    if (!G.__m6fallHooked && typeof H.nmep_EntityPlayer_fall === "function") {
      G.__m6fallHooked = true;
      var ofall = H.nmep_EntityPlayer_fall;
      H.nmep_EntityPlayer_fall = function ($this) {
        try { var k = F($this, "$entityId"); if (SAFE[k] && Date.now() < SAFE[k]) { delete SAFE[k]; return; } } catch (e) { }
        return ofall.apply(this, arguments);
      };
    }
    function safeLanding(player, ms) { SAFE[F(player, "$entityId")] = Date.now() + (ms || 8000); player[prop(player, "$fallDistance")] = 0; }
    // aim point that also stops at the first living mob near the line of sight (rayTrace only sees blocks)
    function aimMob(world, player, dist) {
      var a = aim(player, dist), max = Math.sqrt(Math.pow(a.x - a.ex, 2) + Math.pow(a.y - a.ey, 2) + Math.pow(a.z - a.ez, 2)) || dist;
      for (var t = 1.5; t <= max + 0.5; t += 1.5) {
        var x = a.ex + a.lx * t, y = a.ey + a.ly * t, z = a.ez + a.lz * t;
        var hit = living(world, player, x, y - 1, z, 2.2).filter(function (e) { return !isPlayerE(e); });
        if (hit.length) { a.x = F(hit[0], "$posX"); a.y = F(hit[0], "$posY"); a.z = F(hit[0], "$posZ"); a.hit = true; a.mob = hit[0]; return a; }
      }
      return a;
    }
//@END
//@ACTIONS
      frost_wand: function (world, player, stack) {
        if (!cooldown(player, "frost_wand", 2000)) return;
        var a = aimMob(world, player, 32), n = 0;
        living(world, player, a.x, a.y, a.z, 4).forEach(function (e) { if (isPlayerE(e)) return; fx(e, "slow", 8, 3); fx(e, "weakness", 8, 0); try { H.nme_Entity_extinguish(e); } catch (x) { } n++; });
        say(player, n ? "\u00a7bFroze " + n + " mob(s)." : "\u00a77Nothing to freeze there.");
        if (!n) CD["frost_wand:" + F(player, "$entityId")] = 0;
      },
      wind_wand: function (world, player, stack) {
        if (!cooldown(player, "wind_wand", 1500)) return;
        var px = F(player, "$posX"), py = F(player, "$posY"), pz = F(player, "$posZ"), n = 0;
        living(world, player, px, py, pz, 7).forEach(function (e) {
          var dx = F(e, "$posX") - px, dz = F(e, "$posZ") - pz, d = Math.sqrt(dx * dx + dz * dz) || 1;
          push(e, dx / d * 2.2, 0.7, dz / d * 2.2); n++;
        });
        say(player, n ? "\u00a7fWhoosh! Blew away " + n + "." : "\u00a77Nothing around to blow away.");
      },
      storm_wand: function (world, player, stack) {
        if (!cooldown(player, "storm_wand", 5000)) return;
        var a = aimMob(world, player, 48), list = living(world, player, a.x, a.y, a.z, 12).filter(isHostile).slice(0, 4);
        if (!list.length) { say(player, "\u00a77No hostile mobs near where you aim."); CD["storm_wand:" + F(player, "$entityId")] = 0; return; }
        var LB = C("net.minecraft.entity.effect.EntityLightningBolt").constructors[0];
        list.forEach(function (e) { var x = F(e, "$posX"), y = F(e, "$posY"), z = F(e, "$posZ"); H.nmw_World_addWeatherEffect(world, IS112 ? LB(world, x, y, z, 0) : LB(world, x, y, z)); });
        say(player, "\u00a79Lightning struck " + list.length + " mob(s)!");
      },
//@END
//@RECIPES
      if (A.frost_wand) t("frost", function () { K.shaped(A.frost_wand, 1, ["  S", " G ", "G  "], { S: VI("snowball"), G: VI("gold_ingot") }); });
      if (A.wind_wand) t("wind", function () { K.shaped(A.wind_wand, 1, ["  F", " G ", "G  "], { F: VI("feather"), G: VI("gold_ingot") }); });
      if (A.storm_wand) t("storm", function () { K.shaped(A.storm_wand, 1, ["  R", " D ", "D  "], { R: VB("redstone_block"), D: VI("diamond") }); });
//@END
