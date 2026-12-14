/*@mod {"id":"m6-wands-support","name":"Support Wands","kind":"items","icon":"+","short":"Swiftness, Guardian and Purify wands","description":"Three helper wands (Tools tab, right-click, with cooldowns) that also help the players next to you: Swiftness Wand gives Speed II + Jump Boost II for 30 s, Guardian Wand gives Resistance II, Absorption II and Fire Resistance for 20 s, Purify Wand removes poison, wither, slowness, weakness, blindness, hunger, nausea and mining fatigue, puts out fire and heals 2 hearts. Craftable (sugar / iron block / milk bucket on gold sticks).","affectsWorld":true} */
/*@wands [["swiftness_wand","Swiftness Wand","tabTools",{"c":[120,230,255],"l":[220,255,255],"d":[40,150,200]},4403],["guardian_wand","Guardian Wand","tabTools",{"c":[240,200,60],"l":[255,245,180],"d":[170,120,20]},4404],["purify_wand","Purify Wand","tabTools",{"c":[250,250,250],"l":[255,255,255],"d":[170,190,200]},4405]] */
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
      swiftness_wand: function (world, player, stack) {
        if (!cooldown(player, "swiftness_wand", 10000)) return;
        var px = F(player, "$posX"), py = F(player, "$posY"), pz = F(player, "$posZ"), who = [player].concat(living(world, player, px, py, pz, 6).filter(isPlayerE));
        who.forEach(function (e) { fx(e, "speed", 30, 1); fx(e, "jump", 30, 1); });
        say(player, "\u00a7bSwiftness for " + who.length + " player(s) (30 s).");
      },
      guardian_wand: function (world, player, stack) {
        if (!cooldown(player, "guardian_wand", 20000)) return;
        var px = F(player, "$posX"), py = F(player, "$posY"), pz = F(player, "$posZ"), who = [player].concat(living(world, player, px, py, pz, 6).filter(isPlayerE));
        who.forEach(function (e) { fx(e, "resist", 20, 1); fx(e, "absorb", 20, 1); fx(e, "fireres", 20, 0); });
        say(player, "\u00a76Guardian shield for " + who.length + " player(s) (20 s).");
      },
      purify_wand: function (world, player, stack) {
        if (!cooldown(player, "purify_wand", 8000)) return;
        var px = F(player, "$posX"), py = F(player, "$posY"), pz = F(player, "$posZ"), who = [player].concat(living(world, player, px, py, pz, 6).filter(isPlayerE));
        who.forEach(function (e) { ["poison", "wither", "slow", "weakness", "blind", "hunger", "nausea", "fatigue"].forEach(function (k) { unfx(e, k); }); try { H.nme_Entity_extinguish(e); } catch (x) { } H.nme_EntityLivingBase_heal(e, 4.0); });
        say(player, "\u00a7fPurified " + who.length + " player(s).");
      },
//@END
//@RECIPES
      if (A.swiftness_wand) t("swiftness", function () { K.shaped(A.swiftness_wand, 1, ["  S", " G ", "G  "], { S: VI("sugar"), G: VI("gold_ingot") }); });
      if (A.guardian_wand) t("guardian", function () { K.shaped(A.guardian_wand, 1, ["  I", " G ", "G  "], { I: VB("iron_block"), G: VI("gold_ingot") }); });
      if (A.purify_wand) t("purify", function () { K.shaped(A.purify_wand, 1, ["  M", " G ", "G  "], { M: VI("milk_bucket"), G: VI("gold_ingot") }); });
//@END
