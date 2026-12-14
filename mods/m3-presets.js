/* m3-presets: Skyblock / OneBlock world presets (Arcade Campus, ModAPI / EaglerForgeInjector 2.7.x, Eaglercraft 1.8.8)
 * The page (presets.js) creates the world as a FLAT world whose generator string is a void preset with a marker:
 *     "3;minecraft:air;1;achs_skyblock"   or   "3;minecraft:air;1;achs_oneblock"
 * (unknown superflat "features" are ignored by the generator but stay in level.dat, so the marker survives reloads).
 * This mod (server side, inside the integrated-server worker):
 *   - on the first tick of a marked world that is not built yet: builds the island at the world spawn with direct
 *     setBlockState calls (spawn chunks are loaded), fills the chests, sets the world spawn, teleports players there;
 *   - every player gets a forced spawn point on the island (no death loop in the void, works after respawn);
 *   - for 30 s after a world loads, players below y=40 are rescued to the spawn (covers the join fuzz);
 *   - OneBlock: every tick, if the one block is air it is regenerated from the current phase (weighted random),
 *     chests get phase loot, every 10th block summons a phase mob, the phase name is announced.
 * State lives in the world itself as game rules (stored in level.dat):
 *     achsPresetBuilt=1, achsOneBlockPos="x,y,z", achsOneBlockCount=<n>
 * Commands: /oneblock  (shows block count + phase)
 */
(function M3PresetsMod() {
  try {
    ModAPI.meta.title("World Presets");
    ModAPI.meta.version("1.1.0");
    ModAPI.meta.description("Skyblock and OneBlock worlds (use the Presets... button on the Create World screen)");
    ModAPI.meta.credits("By Arcade Campus");
  } catch (e) { }

  function M3PresetsServer() {
    var G = globalThis;
    if (G.__m3presets) return;
    G.__m3presets = { ver: 1 };
    var U = ModAPI.util;
    var IS112 = !!ModAPI.is_1_12;
    function js(s) { return U.ustr(s && s.getRef ? s.getRef() : s); }
    function str(s) { return U.str(String(s)); }
    var BPc = ModAPI.reflect.getClassById(IS112 ? "net.minecraft.util.math.BlockPos" : "net.minecraft.util.BlockPos").constructors.find(function (x) { return x.length === 3; });
    function bp(x, y, z) { return BPc(x | 0, y | 0, z | 0); }
    var stCache = {};
    function mkState(id, meta) {   // raw IBlockState ref (wrapped proxies must not be passed back into Java methods)
      var k = id + ":" + (meta | 0);
      if (!stCache[k]) { var b = U.wrap(U.getBlockById(id)); stCache[k] = (meta ? b.getStateFromMeta(meta | 0) : b.getDefaultState()).getRef(); }
      return stCache[k];
    }
    function setB(W, x, y, z, id, meta) { return W.setBlockState(bp(x, y, z), mkState(id, meta || 0), 2); }
    function idAt(W, x, y, z) { var st = W.getBlockState(bp(x, y, z)); return U.getIdFromBlock(st.getBlock().getRef()); }
    var CCT = null;
    function say(p, msg) { try { CCT = CCT || ModAPI.reflect.getClassById(IS112 ? "net.minecraft.util.text.TextComponentString" : "net.minecraft.util.ChatComponentText").constructors[0]; p.addChatMessage(CCT(str(msg))); } catch (e) { } }
    function players() { var out = []; try { var l = IS112 ? ModAPI.server.getPlayerList().playerEntityList : ModAPI.server.serverConfigManager.playerEntityList; for (var i = 0, n = l.size(); i < n; i++) out.push(l.get(i)); } catch (e) { } return out; }
    /* the overworld, but only once a player is fully in the game (never touch the world while it is still loading
       or while the join is in progress) */
    function world0() {
      var ps = players();
      for (var i = 0; i < ps.length; i++) {
        try {
          var p = ps[i];
          if (IS112) { // wrapper misses the renamed fields ($connection0); WorldProvider.getDimensionType() hangs the worker here -> use Entity.dimension
            var pr = p.getRef(), conn = pr[U.getNearestProperty(pr, "$connection")];
            if (!conn || (pr[U.getNearestProperty(pr, "$ticksExisted")] | 0) < 10) continue;
            if ((pr[U.getNearestProperty(pr, "$dimension")] | 0) !== 0) continue;
            var w12 = p.getServerWorld();
            if (w12) return w12;
            continue;
          }
          if (!p.playerNetServerHandler || (p.ticksExisted | 0) < 10) continue;
          var w = p.getServerForPlayer();
          if (w && w.provider && w.provider.getDimensionId && w.provider.getDimensionId() !== 0) continue;
          if (w) return w;
        } catch (e) { }
      }
      return null;
    }
    var errShown = 0;
    function report(where, e) {
      try { console.error("[m3-presets] " + where, e); } catch (x) { }
      if (errShown++ < 3) players().forEach(function (p) { say(p, "\u00a7c[Presets] " + where + " failed: " + String(e && e.message || e).slice(0, 120)); });
    }
    // 1.12: GameRules.hasRule is dead-code-eliminated by TeaVM; getString returns "" for an unknown rule
    // GameRules.hasRule (and getString on 1.8.8) are inlined away by TeaVM -> read the rule map (TreeMap<String, Value>) directly.
    // (Before: on 1.8.8 rule() threw and returned null, so "achsPresetBuilt" was never seen and the island was rebuilt on every load.)
    function rule(W, k) {
      try {
        var gr = W.getGameRules(), g = gr.getRef ? gr.getRef() : gr;
        var mk = Object.keys(g).find(function (x) { return /^\$(theGameRules|rules)\d*$/.test(x); });
        if (mk) {
          var v = U.wrap(g[mk]).get(str(k)); v = v && v.getRef ? v.getRef() : v;
          if (!v) return null;
          var vk = Object.keys(v).find(function (x) { return /^\$valueString\d*$/.test(x); });
          if (vk) return U.ustr(v[vk]);
        }
        var s = js(gr.getString(str(k))); return s === "" ? null : s;
      } catch (e) { return null; }
    }
    function setRule(W, k, v) { try { W.getGameRules().setOrCreateGameRule(str(k), str(String(v))); } catch (e) { console.error("[m3-presets] rule", k, e); } }
    var ISc = null;
    function stack(name, count, meta) {
      ISc = ISc || ModAPI.reflect.getClassById("net.minecraft.item.ItemStack").constructors;
      var it = ModAPI.items[name] || (IS112 ? ModAPI.items[name.toUpperCase()] : null);
      if (!it) { var b = ModAPI.blocks[name] || (IS112 ? ModAPI.blocks[name.toUpperCase()] : null); if (b) it = U.getItemFromBlock(b.getRef ? b.getRef() : b); }
      if (!it) return null;
      return ISc[5](it.getRef ? it.getRef() : it, count || 1, meta || 0);
    }
    function fillChest(W, x, y, z, items) {
      try {
        var te = W.getTileEntity(bp(x, y, z)); if (!te) return;
        items.forEach(function (it, i) { var s = stack(it[0], it[1], it[2] || 0); if (s) te.setInventorySlotContents(i, s); });
      } catch (e) { console.error("[m3-presets] chest", e); }
    }

    var ID = { stone: 1, grass: 2, dirt: 3, cobble: 4, sand: 12, gravel: 13, gold_ore: 14, iron_ore: 15, coal_ore: 16, log: 17, leaves: 18, sponge: 19, lapis_ore: 21,
      sandstone: 24, mossy: 48, obsidian: 49, chest: 54, diamond_ore: 56, redstone_ore: 73, ice: 79, snow: 80, cactus: 81, clay: 82, pumpkin: 86, netherrack: 87,
      soul_sand: 88, glowstone: 89, melon: 103, nether_brick: 112, end_stone: 121, emerald_ore: 129, quartz_ore: 153, barrier: 166, prismarine: 168, sea_lantern: 169, packed_ice: 174 };

    var PHASES = [
      { name: "Plains", lo: 0, hi: 50, blocks: [["grass", 5], ["dirt", 4], ["log", 3], ["log:2", 1], ["pumpkin", 1], ["melon", 1], ["chest", 1]],
        loot: [["water_bucket", 1], ["sapling", 2], ["wheat_seeds", 4], ["apple", 2], ["bread", 2]], mobs: ["Pig", "Cow", "Chicken", "Sheep"] },
      { name: "Underground", lo: 51, hi: 150, blocks: [["stone", 8], ["cobble", 3], ["coal_ore", 3], ["iron_ore", 2], ["gravel", 2], ["stone:5", 1], ["stone:1", 1], ["mossy", 1], ["chest", 1]],
        loot: [["torch", 8], ["iron_ingot", 3], ["coal", 6], ["stone_pickaxe", 1], ["bucket", 1], ["string", 3]], mobs: ["Zombie", "Skeleton", "Spider"] },
      { name: "Snow & Ocean", lo: 151, hi: 250, blocks: [["sand", 4], ["sandstone", 2], ["clay", 2], ["ice", 2], ["packed_ice", 1], ["snow", 2], ["prismarine", 2], ["sponge", 1], ["sea_lantern", 1], ["chest", 1]],
        loot: [["water_bucket", 1], ["reeds", 2], ["cactus", 1], ["fish", 3], ["dye", 6, 15], ["carrot", 2]], mobs: ["Zombie", "Slime", "Chicken"] },
      { name: "Deep Mines", lo: 251, hi: 400, blocks: [["stone", 6], ["iron_ore", 3], ["gold_ore", 2], ["redstone_ore", 2], ["lapis_ore", 1], ["diamond_ore", 1], ["emerald_ore", 1], ["obsidian", 1], ["chest", 1]],
        loot: [["iron_pickaxe", 1], ["gold_ingot", 3], ["redstone", 8], ["diamond", 1], ["ender_pearl", 1]], mobs: ["Creeper", "Skeleton", "Witch"] },
      { name: "Nether", lo: 401, hi: 600, blocks: [["netherrack", 9], ["soul_sand", 2], ["glowstone", 2], ["quartz_ore", 3], ["nether_brick", 2], ["chest", 1]],
        loot: [["nether_wart", 2], ["blaze_rod", 1], ["quartz", 6], ["gold_ingot", 4], ["lava_bucket", 1]], mobs: ["PigZombie", "Blaze", "LavaSlime"] },
      { name: "The End", lo: 601, hi: 1e9, blocks: [["end_stone", 7], ["obsidian", 3], ["diamond_ore", 1], ["emerald_ore", 1], ["chest", 1]],
        loot: [["ender_pearl", 3], ["diamond", 3], ["emerald", 2], ["experience_bottle", 8]], mobs: ["Enderman"] }
    ];
    var MOB112 = { Pig: "pig", Cow: "cow", Chicken: "chicken", Sheep: "sheep", Zombie: "zombie", Skeleton: "skeleton", Spider: "spider", Slime: "slime", Creeper: "creeper", Witch: "witch", PigZombie: "zombie_pigman", Blaze: "blaze", LavaSlime: "magma_cube", Enderman: "enderman" };
    // The integrated server can not run commands as itself on either version (MinecraftServer.canCommandSenderUseCommand is
    // dead-code-eliminated by TeaVM; "summon" via the command manager threw on 1.8.8 too) -> create + spawn the entity directly.
    function summon(W, name, x, y, z) {
      try {
        var EL = ModAPI.reflect.getClassById("net.minecraft.entity.EntityList"), e;
        if (IS112) {
          var RL = ModAPI.reflect.getClassById("net.minecraft.util.ResourceLocation").constructors.find(function (c) { return c.length === 1; });
          e = EL.staticMethods.createEntityByIDFromName.method(RL(str(MOB112[name] || name.toLowerCase())), W.getRef());
        } else e = EL.staticMethods.createEntityByName.method(str(name), W.getRef());
        if (!e) { console.warn("[m3-presets] unknown mob " + name); return; }
        e.$setLocationAndAngles(x, y, z, Math.random() * 360, 0);
        W.getRef().$spawnEntityInWorld(e);
      } catch (er) { console.error("[m3-presets] summon " + name, er); }
    }
    function phaseOf(n) { for (var i = PHASES.length - 1; i >= 0; i--) if (n >= PHASES[i].lo) return i; return 0; }
    function pick(ph) {
      var tot = 0; ph.blocks.forEach(function (b) { tot += b[1]; });
      var r = Math.random() * tot;
      for (var i = 0; i < ph.blocks.length; i++) { r -= ph.blocks[i][1]; if (r < 0) return ph.blocks[i][0]; }
      return ph.blocks[0][0];
    }

    var ctx = null, tickN = 0;
    function init(W) {
      var c = { ref: W.getRef(), type: null, built: false, start: tickN, seen: {} };
      var g = "";
      try { g = js(W.getWorldInfo().getGeneratorOptions()) || ""; } catch (e) { }
      if (/achs_skyblock/.test(g)) c.type = "skyblock"; else if (/achs_oneblock/.test(g)) c.type = "oneblock";
      if (!c.type) return c;
      c.built = rule(W, "achsPresetBuilt") === "1";
      // 1.12: presets.js may have written a complete prebuilt world (island / command-block OneBlock machine) without our game rule.
      // If the spawn already has blocks under it, treat it as built and leave OneBlock to the world's own command blocks.
      if (IS112 && !c.built) {
        try {
          var sp0 = W.getSpawnPoint(), sx = sp0.getX(), sz = sp0.getZ(), solid = false;
          for (var yy = 55; yy <= 70 && !solid; yy++) for (var dx = -3; dx <= 3 && !solid; dx++) for (var dz = -3; dz <= 3 && !solid; dz++) if (idAt(W, sx + dx, yy, sz + dz) !== 0) solid = true;
          if (solid) { c.built = true; c.prebuilt = true; setRule(W, "achsPresetBuilt", "1"); if (c.type === "oneblock" && rule(W, "achsOneBlockPos") == null) c.type = "oneblock-cmd"; console.log("[m3-presets] prebuilt world detected"); }
        } catch (e) { }
      }
      if (c.type === "oneblock") {
        var p = (rule(W, "achsOneBlockPos") || "").split(",").map(Number);
        if (p.length !== 3 && IS112) p = [];
        if (p.length === 3 && p.every(function (v) { return isFinite(v); })) c.pos = p;
        c.count = parseInt(rule(W, "achsOneBlockCount") || "0", 10) || 0;
      }
      try { var sp = W.getSpawnPoint(); c.spawn = [sp.getX(), sp.getY(), sp.getZ()]; } catch (e) { c.spawn = [0, 64, 0]; }
      console.log("[m3-presets] world type " + c.type + " built=" + c.built);
      return c;
    }
    function buildSkyblock(W) {
      var s = ctx.spawn, ox = s[0] - 2, oz = s[2] - 1, y0 = 63;
      function isl(x0, x1, z0, z1) {
        for (var x = x0; x <= x1; x++) for (var z = z0; z <= z1; z++) { setB(W, ox + x, y0 - 2, oz + z, ID.dirt); setB(W, ox + x, y0 - 1, oz + z, ID.dirt); setB(W, ox + x, y0, oz + z, ID.grass); }
      }
      isl(0, 5, 0, 2); isl(0, 2, 3, 5);
      var tx = ox + 1, tz = oz + 4;
      for (var y = 66; y <= 67; y++) for (var dx = -2; dx <= 2; dx++) for (var dz = -2; dz <= 2; dz++) if (!(Math.abs(dx) === 2 && Math.abs(dz) === 2)) setB(W, tx + dx, y, tz + dz, ID.leaves);
      for (var a = -1; a <= 1; a++) for (var b = -1; b <= 1; b++) setB(W, tx + a, 68, tz + b, ID.leaves);
      [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) { setB(W, tx + d[0], 69, tz + d[1], ID.leaves); });
      for (var ty = 64; ty <= 68; ty++) setB(W, tx, ty, tz, ID.log);
      setB(W, ox + 5, 64, oz + 1, ID.chest, 4);
      fillChest(W, ox + 5, 64, oz + 1, [["lava_bucket", 1], ["ice", 2], ["sapling", 1], ["melon", 1], ["pumpkin_seeds", 1], ["reeds", 1], ["red_mushroom", 1], ["brown_mushroom", 1], ["bone", 3]]);
      // sand island 60 blocks east (sandstone first so the sand rests on it)
      for (var sx = 60; sx <= 62; sx++) for (var sz = -1; sz <= 1; sz++) setB(W, ox + sx, 61, oz + sz, ID.sandstone);
      for (var sy = 62; sy <= 63; sy++) for (sx = 60; sx <= 62; sx++) for (sz = -1; sz <= 1; sz++) setB(W, ox + sx, sy, oz + sz, ID.sand);
      setB(W, ox + 61, 64, oz, ID.cactus);
      setB(W, ox + 60, 64, oz - 1, ID.chest, 3);
      fillChest(W, ox + 60, 64, oz - 1, [["obsidian", 10], ["melon_seeds", 1], ["pumpkin_seeds", 1]]);
      ctx.spawn = [ox + 2, 64, oz + 1];
    }
    function buildOneBlock(W) {
      var s = ctx.spawn, x = s[0], z = s[2], y = 64;
      setB(W, x, y - 1, z, ID.barrier);       // invisible support so sand/gravel never fall into the void
      setB(W, x, y, z, ID.grass);
      ctx.pos = [x, y, z]; ctx.count = 0;
      setRule(W, "achsOneBlockPos", x + "," + y + "," + z); setRule(W, "achsOneBlockCount", "0");
      ctx.spawn = [x, y + 1, z];
    }
    function build(W) {
      if (ctx.type === "skyblock") buildSkyblock(W); else buildOneBlock(W);
      try { W.setSpawnPoint(bp(ctx.spawn[0], ctx.spawn[1], ctx.spawn[2])); } catch (e) { console.error("[m3-presets] spawn", e); }
      setRule(W, "achsPresetBuilt", "1");
      ctx.built = true; ctx.start = tickN;
      players().forEach(function (p) { home(p, true); });
      console.log("[m3-presets] built " + ctx.type + " at " + ctx.spawn.join(","));
    }
    function home(p, msg) {
      try { p.setPositionAndUpdate(ctx.spawn[0] + 0.5, ctx.spawn[1] + 0.05, ctx.spawn[2] + 0.5); p.fallDistance = 0; } catch (e) { console.error("[m3-presets] tp", e); }
      if (msg) say(p, "\u00a7b[Presets] \u00a7r" + (ctx.type === "oneblock" ? "OneBlock! Break the block under you - it always comes back as something new." : "Welcome to Skyblock! Check the chest - and don't fall off."));
    }
    function players_tick(W) {
      players().forEach(function (p) {
        var name = js(p.getName());
        if (!ctx.seen[name]) {
          ctx.seen[name] = 1;
          try { var bed = p.getBedLocation(); if (!bed) p.setSpawnPoint(bp(ctx.spawn[0], ctx.spawn[1], ctx.spawn[2]), true); } catch (e) { try { p.setSpawnPoint(bp(ctx.spawn[0], ctx.spawn[1], ctx.spawn[2]), true); } catch (e2) { } }
        }
        if (tickN - ctx.start < 600 && p.posY < 40) home(p, false);
      });
    }
    function oneblock_tick(W) {
      var P = ctx.pos; if (!P) return;
      if (!W.isBlockLoaded(bp(P[0], P[1], P[2]))) return; // never read blocks of an unloaded chunk (hangs the worker)
      if (idAt(W, P[0], P[1], P[2]) !== 0) return;
      ctx.count++;
      var k = phaseOf(ctx.count), ph = PHASES[k], nm = pick(ph).split(":"), id = ID[nm[0]], meta = nm[1] ? +nm[1] : 0;
      if (id === ID.chest) { setB(W, P[0], P[1], P[2], ID.chest, 2); fillChest(W, P[0], P[1], P[2], ph.loot); }
      else W.setBlockState(bp(P[0], P[1], P[2]), mkState(id, meta), 3);
      if (idAt(W, P[0], P[1] - 1, P[2]) === 0) setB(W, P[0], P[1] - 1, P[2], ID.barrier);
      setRule(W, "achsOneBlockCount", ctx.count);
      players().forEach(function (p) {   // someone standing inside the new block: lift them on top
        if (Math.floor(p.posX) === P[0] && Math.floor(p.posZ) === P[2] && p.posY >= P[1] - 1 && p.posY < P[1] + 1) { try { p.setPositionAndUpdate(p.posX, P[1] + 1.01, p.posZ); } catch (e) { } }
        if (ctx.count === ph.lo && k > 0) say(p, "\u00a76\u00a7lPhase " + (k + 1) + ": " + ph.name + "\u00a7r \u00a77(" + ctx.count + " blocks)");
      });
      if (ctx.count % 10 === 0 && ph.mobs.length) { var mob = ph.mobs[Math.floor(Math.random() * ph.mobs.length)]; summon(W, mob, P[0] + 0.5, P[1] + 1, P[2] + 0.5); }
    }
    ModAPI.addEventListener("tick", function () {
      tickN++;
      // ordinary (non-preset) world: nothing to do, only re-check once a second whether another world was opened
      if (ctx && !ctx.type && tickN % 20) return;
      try {
        var W = world0(); if (!W) return;
        if (!ctx || ctx.ref !== W.getRef()) ctx = init(W);
        if (!ctx.type) return;
        if (!ctx.built) build(W);
        if (ctx.type === "oneblock") oneblock_tick(W);
        if (tickN % 10 === 0) players_tick(W);
      } catch (e) { if (!ctx || !ctx.err) report("tick", e); if (ctx) ctx.err = (ctx.err || 0) + 1; }
    });
    ModAPI.addEventListener("processcommand", function (ev) {
      var raw = String(ev.command || "").trim().replace(/^\//, "");
      if (/^presetsdebug(\s|$)/i.test(raw)) {
        ev.preventDefault = true;
        var g = ""; try { var W0 = world0(); g = W0 ? js(W0.getWorldInfo().getGeneratorOptions()) : "no world"; } catch (e) { g = "err " + e; }
        say(ev.sender, "[Presets] gen=" + g + " ticks=" + tickN + " ctx=" + (ctx ? JSON.stringify({ type: ctx.type, built: ctx.built, spawn: ctx.spawn, pos: ctx.pos, count: ctx.count, err: ctx.err }) : "none"));
        return;
      }
      if (!/^oneblock(\s|$)/i.test(raw)) return;
      ev.preventDefault = true;
      try {
        if (!ctx || ctx.type !== "oneblock") { say(ev.sender, "\u00a7cThis is not a OneBlock world."); return; }
        var k = phaseOf(ctx.count), nx = PHASES[k + 1];
        say(ev.sender, "\u00a7b[OneBlock] \u00a7r" + ctx.count + " blocks broken - phase " + (k + 1) + "/" + PHASES.length + " " + PHASES[k].name + (nx ? " (next: " + nx.name + " at " + nx.lo + ")" : ""));
      } catch (e) { }
    });
  }

  try { ModAPI.dedicatedServer.appendCode(M3PresetsServer); } catch (e) { console.error("[m3-presets] install failed", e); }
})();
