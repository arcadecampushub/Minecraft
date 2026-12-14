/*@mod {"id":"m6-wands-arcane","name":"Arcane Wands","kind":"items","icon":"A","short":"Leap, Gravity and Golem wands","description":"Three arcane wands (Tools/Combat tabs, right-click, with cooldowns): Leap Wand throws you far in the direction you look and you land without fall damage, Gravity Wand pulls every mob near where you aim towards you, Golem Wand summons a friendly Iron Golem where you aim (1 minute cooldown). Craftable (rabbit hide or feather / ender eye / pumpkin on gold sticks).","affectsWorld":true} */
/*@wands [["leap_wand","Leap Wand","tabTools",{"c":[110,230,120],"l":[210,255,210],"d":[30,140,50]},4406],["gravity_wand","Gravity Wand","tabCombat",{"c":[160,80,200],"l":[230,190,255],"d":[80,30,120]},4407],["golem_wand","Golem Wand","tabTools",{"c":[200,200,200],"l":[245,245,245],"d":[110,110,110]},4408]] */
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
      leap_wand: function (world, player, stack) {
        if (!cooldown(player, "leap_wand", 1500)) return;
        var a = aim(player, 1), lx = a.lx, ly = a.ly, lz = a.lz;
        push(player, lx * 2.4, Math.max(0.6, ly * 2.0 + 0.6), lz * 2.4);
        safeLanding(player, 10000);
      },
      gravity_wand: function (world, player, stack) {
        if (!cooldown(player, "gravity_wand", 3000)) return;
        var a = aimMob(world, player, 32), px = F(player, "$posX"), py = F(player, "$posY"), pz = F(player, "$posZ"), n = 0;
        living(world, player, a.x, a.y, a.z, 8).forEach(function (e) {
          if (isPlayerE(e)) return;
          var dx = px - F(e, "$posX"), dy = py - F(e, "$posY"), dz = pz - F(e, "$posZ"), d = Math.sqrt(dx * dx + dz * dz) || 1;
          var sp = Math.min(2.5, 0.35 + d * 0.11);
          push(e, dx / d * sp, 0.45 + Math.max(0, dy) * 0.08, dz / d * sp); n++;
        });
        say(player, n ? "\u00a75Pulled " + n + " mob(s) towards you." : "\u00a77Nothing to pull there.");
        if (!n) CD["gravity_wand:" + F(player, "$entityId")] = 0;
      },
      golem_wand: function (world, player, stack) {
        var a = aim(player, 24);
        if (!a.hit) { say(player, "\u00a77Aim at the ground where the golem should appear."); return; }
        if (!cooldown(player, "golem_wand", 60000)) return;
        var g = C("net.minecraft.entity.monster.EntityIronGolem").constructors.find(function (c) { return c.length === 1; })(world);
        H.nmem_EntityIronGolem_setPlayerCreated(g, 1);
        H.nme_Entity_setLocationAndAngles(g, a.x - a.lx * 0.6, a.y + 0.05, a.z - a.lz * 0.6, F(player, "$rotationYaw") + 180, 0);
        H.nmw_World_spawnEntityInWorld(world, g);
        say(player, "\u00a77An Iron Golem answers your call.");
      },
//@END
//@RECIPES
      if (A.leap_wand) t("leap", function () { K.shaped(A.leap_wand, 1, ["  F", " G ", "G  "], { F: VI("rabbit_hide") || VI("feather"), G: VI("gold_ingot") }); });
      if (A.gravity_wand) t("gravity", function () { K.shaped(A.gravity_wand, 1, ["  E", " G ", "G  "], { E: VI("ender_eye"), G: VI("gold_ingot") }); });
      if (A.golem_wand) t("golem", function () { K.shaped(A.golem_wand, 1, ["  P", " I ", "I  "], { P: VB("pumpkin"), I: VI("iron_ingot") }); });
//@END
