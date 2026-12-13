/* gamerules-pack: Extra Game Rules  (Arcade Campus, ModAPI / EaglerForgeInjector 2.7.x, EaglercraftX 1.8.8 + Eaglercraft 1.12.2)
 * Adds real, per-world, level.dat-persisted game rules usable with the vanilla `/gamerule <name> <value>` command:
 *   doFallDamage        (true)   false = no fall damage for any living entity
 *   doHunger            (true)   false = players' hunger bar never drains
 *   mobHealthMultiplier (1)      number (decimals ok): newly spawned mobs get max health x N  (set 0..100)
 *   pvp                 (true)   false = players cannot damage each other
 *   instantMine         (false)  true  = survival-mode players break any breakable block instantly
 * Server-side only (runs in the integrated-server worker). Rules are created lazily in every world's GameRules
 * object the first time it is accessed, so existing worlds get them too.
 */
(function GameRulesPackMod() {
  try {
    ModAPI.meta.title("Extra Game Rules");
    ModAPI.meta.version("1.0.0");
    ModAPI.meta.description("/gamerule doFallDamage | doHunger | mobHealthMultiplier | pvp | instantMine");
    ModAPI.meta.credits("By Arcade Campus");
  } catch (e) { }

  // Runs ONLY inside the server worker (stringified). Must be self-contained.
  function ArcadeGameRulesServer() {
    var G = globalThis;
    if (G.__arcadeGameRulesInstalled) return;
    G.__arcadeGameRulesInstalled = true;
    var H = ModAPI.hooks.methods;
    var V12 = !!ModAPI.is_1_12; // same file runs on EaglercraftX 1.8.8 and on the moddable Eaglercraft 1.12.2
    var RULES = [
      { name: "doFallDamage", def: "true", type: "BOOLEAN_VALUE" },
      { name: "doHunger", def: "true", type: "BOOLEAN_VALUE" },
      { name: "mobHealthMultiplier", def: "1", type: "ANY_VALUE" },
      { name: "pvp", def: "true", type: "BOOLEAN_VALUE" },
      { name: "instantMine", def: "false", type: "BOOLEAN_VALUE" }
    ];
    var propCache = {};
    function prop(obj, name) { // TeaVM renames fields randomly ($worldObj -> $worldObj1 ...)
      var k = propCache[name];
      if (!k || !(k in obj)) { k = ModAPI.util.getNearestProperty(obj, name); propCache[name] = k; }
      return k;
    }
    function worldOf(entity) { return entity[prop(entity, V12 ? "$world" : "$worldObj")]; }
    var VT = null;
    function valueType(name) {
      if (!VT) { VT = ModAPI.reflect.getClassById("net.minecraft.world.GameRules$ValueType").staticVariables; }
      return VT[name];
    }
    function ensure(rules) {
      if (!rules || rules.__arcadeInit) return;
      rules.__arcadeInit = true;
      try {
        var have = {};
        H.nmw_GameRules_getRules(rules).data.forEach(function (s) { have[ModAPI.util.ustr(s)] = true; });
        RULES.forEach(function (r) {
          if (!have[r.name]) H.nmw_GameRules_addGameRule(rules, ModAPI.util.str(r.name), ModAPI.util.str(r.def), valueType(r.type));
        });
      } catch (e) { rules.__arcadeInit = false; console.error("[gamerules-pack] could not add rules", e); }
    }
    function rulesOf(world) { var r = H.nmw_World_getGameRules(world); ensure(r); return r; }
    function boolRule(world, name, dflt) {
      try { return !!H.nmw_GameRules_getBoolean(rulesOf(world), ModAPI.util.str(name)); } catch (e) { return dflt; }
    }
    function strRule(world, name, dflt) {
      try {
        var v = rulesOf(world)[prop(rulesOf(world), "$theGameRules")].$get(ModAPI.util.str(name));
        return ModAPI.util.ustr(v[prop(v, "$valueString")]);
      } catch (e) { return dflt; }
    }
    function hook(name, make) {
      var orig = H[name];
      if (typeof orig !== "function") { console.error("[gamerules-pack] method not found: " + name); return false; }
      H[name] = make(orig);
      return true;
    }

    // make sure rules exist in every world's GameRules (also makes them visible to /gamerule + tab completion)
    hook("nmw_World_getGameRules", function (orig) { return function () { var r = orig.apply(this, arguments); ensure(r); return r; }; });

    // doFallDamage
    ["nme_EntityLivingBase_fall", "nmep_EntityPlayer_fall"].forEach(function (n) {
      hook(n, function (orig) { return function (self) {
        try { if (!boolRule(worldOf(self), "doFallDamage", true)) return; } catch (e) { }
        return orig.apply(this, arguments);
      }; });
    });

    // doHunger
    hook("nmep_EntityPlayer_addExhaustion", function (orig) { return function (self) {
      try { if (!boolRule(worldOf(self), "doHunger", true)) return; } catch (e) { }
      return orig.apply(this, arguments);
    }; });

    // mobHealthMultiplier (applied once, when a mob initially spawns)
    hook("nme_EntityLiving_onInitialSpawn", function (orig) { return function (self) {
      var ret = orig.apply(this, arguments);
      if (ModAPI.util.isCritical()) return ret;
      try {
        var m = parseFloat(strRule(worldOf(self), "mobHealthMultiplier", "1"));
        if (isFinite(m) && m > 0 && m !== 1 && m <= 100) {
          var e = ModAPI.util.wrap(self);
          var SMA = ModAPI.reflect.getClassById("net.minecraft.entity.SharedMonsterAttributes").staticVariables;
          var attr = e.getEntityAttribute(V12 ? SMA.MAX_HEALTH : SMA.maxHealth);
          attr.setBaseValue(attr.getAttributeValue() * m);   // getBaseValue() is stripped from this build
          e.setHealth(attr.getAttributeValue());
        }
      } catch (err) { console.error("[gamerules-pack] mobHealthMultiplier failed", err); }
      return ret;
    }; });

    // pvp
    hook("nmep_EntityPlayerMP_canAttackPlayer", function (orig) { return function (self) {
      try { if (!boolRule(worldOf(self), "pvp", true)) return 0; } catch (e) { }
      return orig.apply(this, arguments);
    }; });

    // instantMine: survival players break any breakable block with the first click. The server decides the break
    // (Block.getPlayerRelativeBlockHardness is inlined by TeaVM so it cannot be hooked): after the normal
    // ItemInWorldManager.onBlockClicked we harvest the block ourselves, which also gives drops and tool wear.
    if (V12) {
      // 1.12 build: PlayerInteractionManager.onBlockClicked is inlined into NetHandlerPlayServer.processPlayerDigging,
      // so hook the packet handler and harvest after a START_DESTROY_BLOCK packet was processed.
      var DIG = null;
      hook("nmn_NetHandlerPlayServer_processPlayerDigging", function (orig) { return function (self, packet) {
        var ret = orig.apply(this, arguments);
        if (ModAPI.util.isCritical()) return ret;
        try {
          DIG = DIG || ModAPI.reflect.getClassById("net.minecraft.network.play.client.CPacketPlayerDigging$Action").staticVariables.START_DESTROY_BLOCK;
          if (packet[prop(packet, "$action")] !== DIG) return ret;
          var pos = packet[prop(packet, "$position")];
          var player = self[prop(self, "$playerEntity")];
          var im = player[prop(player, "$interactionManager")];
          var world = im[prop(im, "$theWorld")];
          if (!boolRule(world, "instantMine", false)) return ret;
          if (H.nmsm_PlayerInteractionManager_isCreative(im)) return ret;
          var GT = ModAPI.reflect.getClassById("net.minecraft.world.GameType").staticVariables;
          var gt = im[prop(im, "$gameType")];
          if (gt === GT.ADVENTURE || gt === GT.SPECTATOR) return ret;
          var blk = ModAPI.util.wrap(world).getBlockState(pos).getBlock();
          var raw = blk.getRef();
          if (ModAPI.util.getIdFromBlock(raw) === 0) return ret;                 // air (already broken)
          if (raw[prop(raw, "$blockHardness")] < 0) return ret;                   // bedrock etc. stay unbreakable
          H.nmsm_PlayerInteractionManager_tryHarvestBlock(im, pos);
        } catch (e) { console.error("[gamerules-pack] instantMine failed", e); }
        return ret;
      }; });
    } else hook("nmsm_ItemInWorldManager_onBlockClicked", function (orig) { return function (self, pos) {
      var ret = orig.apply(this, arguments);
      if (ModAPI.util.isCritical()) return ret;
      try {
        var world = self[prop(self, "$theWorld")];
        if (!boolRule(world, "instantMine", false)) return ret;
        var mgr = ModAPI.util.wrap(self);
        if (H.nmsm_ItemInWorldManager_isCreative(self)) return ret;
        var gt = mgr.getGameType();
        if (gt.isAdventure()) return ret;
        var blk = ModAPI.util.wrap(world).getBlockState(pos).getBlock();
        var raw = blk.getRef();
        if (blk.getMaterial().getRef() === ModAPI.materials.air.getRef()) return ret;
        if (raw[prop(raw, "$blockHardness")] < 0) return ret;     // bedrock etc. stay unbreakable
        H.nmsm_ItemInWorldManager_tryHarvestBlock(self, pos);
      } catch (e) { console.error("[gamerules-pack] instantMine failed", e); }
      return ret;
    }; });

    console.log("[gamerules-pack] game rules installed: " + RULES.map(function (r) { return r.name; }).join(", "));
  }

  try { ModAPI.dedicatedServer.appendCode(ArcadeGameRulesServer); } catch (e) { console.error("[gamerules-pack] failed to install", e); }
})();
