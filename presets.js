/* Arcade Campus Hub: presets.js  — "Presets" (Skyblock / OneBlock) for world creation.
 * Load AFTER mods-menu.js:   <script src="../presets.js" defer></script>
 *
 *  1.8.8 (moddable EaglerForge build):
 *    native "Presets..." button in GuiCreateWorld -> window.__achsPresets('create', folder, display).
 *    Choosing a preset enables the world mod "m3-presets" for that folder and hands a creation JSON
 *    (FLAT world type, void generator string with a preset marker) to the Java auto-create path
 *    (sessionStorage achMods.pending -> achMods.takePendingWorld) and reloads; the mod builds the island
 *    on the first server tick (Skyblock) or runs the regenerating block (OneBlock).
 *  1.12.2 / 1.12.2-fixed / 1.5.2 (no hooks):
 *    the page WRITES A COMPLETE PREBUILT WORLD (level.dat with void superflat generator, spawn, gamerules,
 *    player position; chunk NBT for the island; for OneBlock on 1.12 a command-block machine with
 *    armor-stand templates) straight into the game's own IndexedDB, then reloads and (best effort) drives
 *    the menus to open it: Singleplayer -> newest world -> Play.
 *    OneBlock is not offered on 1.5.2 (no /setblock, /clone or repeating command blocks there).
 *
 *  window.achPresets = { version, list(), open(ctx?), create(presetId, name) -> Promise, buildWorld(fmt, id, name) }
 *  The UI uses window.achUI when present (toast only, feature-detected), otherwise its own overlay.
 *  Never throws into the game. */
(function () {
  "use strict";
  if (window.achPresets) return;

  var CS = document.currentScript;
  var BASE = (CS && CS.src ? CS.src.replace(/[?#].*$/, "").replace(/[^\/]*$/, "") : location.href.replace(/[^\/]*$/, "../"));
  var PATH = location.pathname;
  var VER = /\/1\.5\.2(\/|-)/.test(PATH) ? "1.5.2" : /\/1\.12\.2(\/|-)/.test(PATH) ? "1.12.2" : /\/1\.8\.8(\/|-)/.test(PATH) ? "1.8.8"
    : (/1\.5\.2/.test(document.title) ? "1.5.2" : /1\.12/.test(document.title) ? "1.12.2" : "1.8.8");
  /* clients with our native Java buttons + Java auto-create (EaglerForge builds) */
  var NATIVE = VER === "1.8.8" || /\/1\.12\.2-fixed\//.test(PATH);
  var FIXED = /1\.12\.2-fixed/.test(PATH);
  var SS_AUTO = "achPresets.autoload";
  var MOD_ID = "m3-presets";

  /* ================================================================== presets */
  var PRESETS = [
    { id: "skyblock", name: "Skyblock", icon: "\u2601",
      desc: "Classic skyblock: a small L-shaped grass island with an oak tree and a chest (lava bucket, 2 ice, sapling, melon, pumpkin seeds, sugar cane, mushrooms) floating in the void. A tiny sand island with a cactus and a chest (obsidian) waits 60 blocks east. Survival, no cheats." },
    { id: "oneblock", name: "OneBlock", icon: "\u25A3",
      desc: "You stand on a single block in the void. Break it and it comes back as something new. Phases: Plains (grass, dirt, logs) \u2192 Underground (stone, coal, iron) \u2192 Snow & Ocean \u2192 Deep Mines (gold, diamonds) \u2192 Nether \u2192 The End, with loot chests and the odd mob. Survival." }
  ];
  function supported(id) {
    if (VER === "1.5.2" && id === "oneblock") return { ok: false, why: "Not available on 1.5.2: it has no /setblock, /clone or repeating command blocks to rebuild the block." };
    return { ok: true };
  }

  /* ================================================================== NBT writer */
  var TAG = { byte: 1, short: 2, int: 3, long: 4, float: 5, double: 6, bytes: 7, str: 8, list: 9, comp: 10, ints: 11 };
  function B(v) { return [1, v | 0]; } function S(v) { return [2, v | 0]; } function I(v) { return [3, v | 0]; }
  function L(v) { return [4, v]; } function F(v) { return [5, +v]; } function D(v) { return [6, +v]; }
  function BA(u8) { return [7, u8]; } function STR(v) { return [8, String(v)]; } function IA(a) { return [11, a]; }
  function LIST(t, arr) { return [9, [t, arr]]; } function C(obj) { return [10, obj]; }
  var TE = new TextEncoder();
  function Out() { this.buf = new Uint8Array(1 << 16); this.n = 0; this.dv = new DataView(this.buf.buffer); }
  Out.prototype.need = function (k) {
    if (this.n + k <= this.buf.length) return;
    var nb = new Uint8Array(Math.max(this.buf.length * 2, this.n + k + 1024)); nb.set(this.buf.subarray(0, this.n));
    this.buf = nb; this.dv = new DataView(nb.buffer);
  };
  Out.prototype.u8 = function (v) { this.need(1); this.buf[this.n++] = v & 255; };
  Out.prototype.i16 = function (v) { this.need(2); this.dv.setInt16(this.n, v); this.n += 2; };
  Out.prototype.i32 = function (v) { this.need(4); this.dv.setInt32(this.n, v); this.n += 4; };
  Out.prototype.i64 = function (v) { this.need(8); this.dv.setBigInt64(this.n, typeof v === "bigint" ? v : BigInt(Math.trunc(v))); this.n += 8; };
  Out.prototype.f32 = function (v) { this.need(4); this.dv.setFloat32(this.n, v); this.n += 4; };
  Out.prototype.f64 = function (v) { this.need(8); this.dv.setFloat64(this.n, v); this.n += 8; };
  Out.prototype.raw = function (u8) { this.need(u8.length); this.buf.set(u8, this.n); this.n += u8.length; };
  Out.prototype.str = function (s) { var u = TE.encode(s); this.need(2 + u.length); this.dv.setUint16(this.n, u.length); this.n += 2; this.raw(u); };
  function wPayload(o, t, v) {
    switch (t) {
      case 1: o.u8(v); break; case 2: o.i16(v); break; case 3: o.i32(v); break; case 4: o.i64(v); break;
      case 5: o.f32(v); break; case 6: o.f64(v); break;
      case 7: o.i32(v.length); o.raw(v); break;
      case 8: o.str(v); break;
      case 9: o.u8(v[1].length ? v[0] : (v[0] || 1)); o.i32(v[1].length); for (var i = 0; i < v[1].length; i++) wPayload(o, v[0], v[0] === 10 ? v[1][i][1] : v[1][i][1]); break;
      case 10: for (var k in v) { if (!Object.prototype.hasOwnProperty.call(v, k) || v[k] == null) continue; o.u8(v[k][0]); o.str(k); wPayload(o, v[k][0], v[k][1]); } o.u8(0); break;
      case 11: o.i32(v.length); for (var j = 0; j < v.length; j++) o.i32(v[j]); break;
      default: throw new Error("nbt tag " + t);
    }
  }
  /* list entries are full tags ([type, value]) for uniformity */
  function nbt(rootObj) { var o = new Out(); o.u8(10); o.str(""); wPayload(o, 10, rootObj); return o.buf.slice(0, o.n); }
  function gzip(u8) {
    return new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
  }

  /* ================================================================== world model */
  function World() { this.blocks = new Map(); this.tes = []; this.ents = []; this.ticks = []; }
  World.prototype.set = function (x, y, z, id, meta) { this.blocks.set(x + "," + y + "," + z, [x, y, z, id, meta || 0]); };
  World.prototype.fill = function (x0, y0, z0, x1, y1, z1, id, meta) {
    for (var x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) for (var y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) for (var z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) this.set(x, y, z, id, meta);
  };
  World.prototype.get = function (x, y, z) { var b = this.blocks.get(x + "," + y + "," + z); return b ? b[3] : 0; };

  /* block ids (same numeric ids on 1.5.2 / 1.12.2 for everything used here) */
  var BL = { stone: 1, grass: 2, dirt: 3, cobble: 4, planks: 5, sapling: 6, bedrock: 7, sand: 12, gravel: 13, gold_ore: 14, iron_ore: 15, coal_ore: 16, log: 17, leaves: 18,
    sponge: 19, lapis_ore: 21, gold_block: 41, sandstone: 24, mossy: 48, obsidian: 49, chest: 54, diamond_ore: 56, redstone_ore: 73, ice: 79, snow: 80, cactus: 81, clay: 82,
    pumpkin: 86, netherrack: 87, soul_sand: 88, glowstone: 89, melon: 103, nether_brick: 112, end_stone: 121, emerald_ore: 129, command_block: 137,
    quartz_ore: 153, barrier: 166, prismarine: 168, sea_lantern: 169, packed_ice: 174, purpur: 201, repeating_cb: 210, chain_cb: 211, magma: 213 };
  /* 1.5.2 numeric item ids (1.12 uses names) */
  var ITEM152 = { lava_bucket: 327, water_bucket: 326, ice: 79, sapling: 6, melon: 360, pumpkin_seeds: 361, melon_seeds: 362, reeds: 338, red_mushroom: 40,
    brown_mushroom: 39, obsidian: 49, bone: 352, cactus: 81 };

  /* ---- Skyblock: island top (grass) at y=63, origin (0,63,0); player at (2.5,64,1.5) facing the chest (east) */
  function buildSkyblock(w, fmt) {
    var G = BL.grass, Dt = BL.dirt;
    function island(x0, x1, z0, z1) { w.fill(x0, 61, z0, x1, 62, z1, Dt); w.fill(x0, 63, z0, x1, 63, z1, G); }
    island(0, 5, 0, 2); island(0, 2, 3, 5);               // the L
    // oak tree on the short arm
    var tx = 1, tz = 4;
    for (var y = 66; y <= 67; y++) for (var dx = -2; dx <= 2; dx++) for (var dz = -2; dz <= 2; dz++) {
      if (Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
      w.set(tx + dx, y, tz + dz, BL.leaves, 0);
    }
    for (var dx2 = -1; dx2 <= 1; dx2++) for (var dz2 = -1; dz2 <= 1; dz2++) w.set(tx + dx2, 68, tz + dz2, BL.leaves, 0);
    w.set(tx, 69, tz, BL.leaves, 0); w.set(tx + 1, 69, tz, BL.leaves, 0); w.set(tx - 1, 69, tz, BL.leaves, 0); w.set(tx, 69, tz + 1, BL.leaves, 0); w.set(tx, 69, tz - 1, BL.leaves, 0);
    for (var ty = 64; ty <= 68; ty++) w.set(tx, ty, tz, BL.log, 0);
    // chest at the end of the long arm, facing west (towards the player)
    w.set(5, 64, 1, BL.chest, 4);
    chest(w, fmt, 5, 64, 1, [["lava_bucket", 1], ["ice", 2], ["sapling", 1], ["melon", 1], ["pumpkin_seeds", 1], ["reeds", 1], ["red_mushroom", 1], ["brown_mushroom", 1], ["bone", 3]]);
    // sand island 60 blocks east: sandstone bottom (so the sand never falls), 2 layers sand, cactus + chest
    w.fill(60, 61, -1, 62, 61, 1, BL.sandstone); w.fill(60, 62, -1, 62, 63, 1, BL.sand);
    w.set(61, 64, 0, BL.cactus, 0);
    w.set(60, 64, -1, BL.chest, 3);
    chest(w, fmt, 60, 64, -1, [["obsidian", 10], ["melon_seeds", 1], ["pumpkin_seeds", 1]]);
    return { spawn: [2, 64, 1], pos: [2.5, 64, 1.5], yaw: -90, rules: { spawnRadius: "0" } };
  }
  function chest(w, fmt, x, y, z, items) {
    var list = items.map(function (it, i) {
      var c = { Slot: B(i), Count: B(it[1]), Damage: S(it[2] || 0) };
      if (fmt === "152") c.id = S(ITEM152[it[0]] || 1); else c.id = STR("minecraft:" + it[0]);
      return C(c);
    });
    w.tes.push({ id: fmt === "152" ? "Chest" : "minecraft:chest", x: x, y: y, z: z, extra: { Items: LIST(10, list) } });
  }

  /* ---- OneBlock (1.12 only): command block machine ---- */
  var OB_PHASES = [
    { name: "Plains", lo: 0, hi: 50, blocks: [["grass", 5], ["dirt", 4], ["log", 3], ["log:2", 1], ["pumpkin", 1], ["melon", 1], ["chest", 1]],
      loot: [["water_bucket", 1], ["sapling", 2], ["wheat_seeds", 4], ["apple", 2], ["bread", 2]], mobs: ["pig", "cow", "chicken", "sheep"] },
    { name: "Underground", lo: 51, hi: 150, blocks: [["stone", 8], ["cobble", 3], ["coal_ore", 3], ["iron_ore", 2], ["gravel", 2], ["stone:5", 1], ["stone:1", 1], ["mossy", 1], ["chest", 1]],
      loot: [["torch", 8], ["iron_ingot", 3], ["coal", 6], ["stone_pickaxe", 1], ["bucket", 1], ["string", 3]], mobs: ["zombie", "skeleton", "spider"] },
    { name: "Snow & Ocean", lo: 151, hi: 250, blocks: [["sand", 4], ["sandstone", 2], ["clay", 2], ["ice", 2], ["packed_ice", 1], ["snow", 2], ["prismarine", 2], ["sponge", 1], ["sea_lantern", 1], ["chest", 1]],
      loot: [["water_bucket", 1], ["reeds", 2], ["cactus", 1], ["fish", 3], ["dye", 6, 15], ["carrot", 2]], mobs: ["zombie", "slime", "chicken"] },
    { name: "Deep Mines", lo: 251, hi: 400, blocks: [["stone", 6], ["iron_ore", 3], ["gold_ore", 2], ["redstone_ore", 2], ["lapis_ore", 1], ["diamond_ore", 1], ["emerald_ore", 1], ["obsidian", 1], ["chest", 1]],
      loot: [["iron_pickaxe", 1], ["gold_ingot", 3], ["redstone", 8], ["diamond", 1], ["ender_pearl", 1]], mobs: ["creeper", "skeleton", "witch"] },
    { name: "Nether", lo: 401, hi: 600, blocks: [["netherrack", 8], ["soul_sand", 2], ["glowstone", 2], ["quartz_ore", 3], ["nether_brick", 2], ["magma", 1], ["chest", 1]],
      loot: [["nether_wart", 2], ["blaze_rod", 1], ["quartz", 6], ["gold_ingot", 4], ["lava_bucket", 1]], mobs: ["zombie_pigman", "blaze", "magma_cube"] },
    { name: "The End", lo: 601, hi: 1000000, blocks: [["end_stone", 6], ["obsidian", 2], ["purpur", 2], ["diamond_ore", 1], ["emerald_ore", 1], ["chest", 1]],
      loot: [["ender_pearl", 3], ["diamond", 2], ["emerald", 2], ["experience_bottle", 8], ["elytra", 1]], mobs: ["enderman"] }
  ];
  /* OneBlock machine, vanilla 1.12 commands only. No /scoreboard: "scoreboard players ..." throws
     "An unknown error occurred" on the 1.12.2-fixed build, so progress is kept by a marker armor stand ("cursor")
     that climbs 0.02 blocks per regenerated block; phase k = cursor inside the integer y band [B_k, B_k+1).
     Layout: all inside the 4 chunks around (0,0) (x,z in -16..15), always loaded while a player is on the block. */
  function buildOneBlock(w, fmt) {
    var OX = 0, OY = 64, OZ = 0, P = OX + " " + OY + " " + OZ;
    w.set(OX, OY, OZ, BL.grass, 0);
    w.set(OX, OY - 1, OZ, BL.barrier, 0);   // invisible support: sand/gravel never fall into the void
    var sid = 0;
    function stand(x, y, z, tag, name) {
      var e = { id: STR("minecraft:armor_stand"), Pos: LIST(6, [D(x), D(y), D(z)]), Motion: LIST(6, [D(0), D(0), D(0)]), Rotation: LIST(5, [F(0), F(0)]),
        Marker: B(1), Invisible: B(1), NoGravity: B(1), Invulnerable: B(1), Silent: B(1), Tags: LIST(8, [STR(tag)]),
        UUIDMost: L(BigInt.asIntN(64, BigInt(0x41434853) << 32n | BigInt(++sid))), UUIDLeast: L(BigInt.asIntN(64, BigInt(Date.now()) * 1000n + BigInt(sid))) };
      if (name) e.CustomName = STR(name);
      w.ents.push(e);
    }
    // block templates: phase k row at z = -8 + 2k, y = 4 (block) with a "p<k>" stand above it (y = 5)
    OB_PHASES.forEach(function (ph, k) {
      var x = -16, z = -8 + 2 * k;
      ph.blocks.forEach(function (bw) {
        var nm = bw[0].split(":"), id = BL[nm[0]], meta = nm[1] ? +nm[1] : 0;
        for (var n = 0; n < bw[1]; n++) {
          w.set(x, 4, z, id, nm[0] === "chest" ? 2 : meta);
          if (nm[0] === "chest") chest(w, fmt, x, 4, z, ph.loot.map(function (l) { return [l[0], l[1], l[2] || 0]; }));
          stand(x + 0.5, 5, z + 0.5, "p" + k);
          x++;
        }
      });
    });
    // progress cursor + dice (30 stands, one above a gold block: 1/30 per mob type per block)
    var CX = 12, CZ = 12, STEP = 0.02;
    stand(CX + 0.5, 10 - STEP / 2, CZ + 0.5, "obcur");
    for (var d = 0; d < 30; d++) { var dx = 8 + (d % 6), dz = 4 + Math.floor(d / 6); w.set(dx, 4, dz, d === 0 ? BL.gold_block : BL.stone, 0); stand(dx + 0.5, 5, dz + 0.5, "obdice"); }
    function band(k) { return Math.floor(10 + (OB_PHASES[k].lo - 0.5) * STEP) ; }   // first integer y of phase k
    var FLAG = "-16 8 15";   // gold block = "a block was regenerated this tick"
    var cmds = [];
    function cb(cmd, cond) { cmds.push([cmd, !!cond]); }
    function phaseSel(k) {
      var y0 = k === 0 ? 0 : band(k), y1 = k + 1 < OB_PHASES.length ? band(k + 1) : 400;
      return "@e[type=armor_stand,tag=obcur,x=" + CX + ",y=" + y0 + ",z=" + CZ + ",dx=0,dy=" + (y1 - y0 - 1) + ",dz=0]";
    }
    cb("testforblock " + P + " minecraft:air");                      // [0] repeating
    cb("setblock " + FLAG + " minecraft:gold_block", true);
    cb("tp @e[type=armor_stand,tag=obcur] ~ ~" + STEP + " ~", true);
    OB_PHASES.forEach(function (ph, k) {
      cb("testforblock " + FLAG + " minecraft:gold_block");
      cb("testfor " + phaseSel(k), true);
      cb("execute @r[type=armor_stand,tag=p" + k + "] ~ ~ ~ clone ~ ~-1 ~ ~ ~-1 ~ " + P, true);
      if (k > 0) {   // phase title, once (flag block per phase)
        cb("testforblock " + FLAG + " minecraft:gold_block");
        cb("testfor " + phaseSel(k), true);
        cb("testforblock " + (-16 + k) + " 8 14 minecraft:air", true);
        cb("title @a title {\"text\":\"" + ph.name + "\",\"color\":\"gold\"}", true);
        cb("setblock " + (-16 + k) + " 8 14 minecraft:stone", true);
      }
      ph.mobs.forEach(function (m) {
        cb("testforblock " + FLAG + " minecraft:gold_block");
        cb("testfor " + phaseSel(k), true);
        cb("execute @r[type=armor_stand,tag=obdice] ~ ~ ~ testforblock ~ ~-1 ~ minecraft:gold_block", true);
        cb("summon " + m + " " + OX + ".5 " + (OY + 1) + " " + OZ + ".5", true);
      });
    });
    // push players standing inside the new block up onto it
    cb("testforblock " + FLAG + " minecraft:gold_block");
    cb("tp @a[x=" + OX + ",y=" + (OY - 1) + ",z=" + OZ + ",dx=0,dy=1,dz=0] ~ " + (OY + 1) + " ~", true);
    cb("testforblock " + FLAG + " minecraft:gold_block");
    cb("setblock " + FLAG + " minecraft:air", true);
    /* The chain snakes through rows of 32 at y=2 (z from -16). A turn block's "behind" is not the previous block,
       so turns are empty no-op blocks and a conditional group never spans a turn. */
    var X0 = -16, CY = 2, Z0 = -16, ROW = 32;
    var groups = [];
    cmds.forEach(function (c) { if (!c[1] || !groups.length) groups.push([c]); else groups[groups.length - 1].push(c); });
    var cells = [], pos = 0;
    groups.forEach(function (g) {
      if (pos + g.length > ROW - 1) { while (pos < ROW) { cells.push(["", false]); pos++; } pos = 0; }
      g.forEach(function (c) { cells.push(c); pos++; });
    });
    cells.forEach(function (c, i) {
      var r = Math.floor(i / ROW), q = i % ROW, z = Z0 + r, x = (r % 2 === 0) ? X0 + q : X0 + ROW - 1 - q;
      var facing = q === ROW - 1 ? 3 : (r % 2 === 0 ? 5 : 4);   // 3 south, 5 east, 4 west
      w.set(x, CY, z, i === 0 ? BL.repeating_cb : BL.chain_cb, facing | (c[1] ? 8 : 0));
      w.tes.push({ id: "minecraft:command_block", x: x, y: CY, z: z, extra: cbNbt(c[0]) });
    });
    w.ticks.push({ i: "minecraft:repeating_command_block", x: X0, y: CY, z: Z0 });
    return { spawn: [OX, OY + 1, OZ], pos: [OX + 0.5, OY + 1, OZ + 0.5], yaw: 0, pitch: 70,
      rules: { spawnRadius: "0", commandBlockOutput: "false", sendCommandFeedback: "true", logAdminCommands: "false" }, commandBlocks: cells.length };
  }
  function cbNbt(cmd) {
    return { Command: STR(cmd), CustomName: STR("@"), auto: B(1), powered: B(0), conditionMet: B(1), TrackOutput: B(0), SuccessCount: I(0) };
  }

  /* ================================================================== chunk + level.dat encoders */
  function hexPath(cx, cz) {
    var H = "0123456789ABCDEF", ux = cx + 1900000, uz = cz + 1900000, s = "";
    for (var i = 0; i < 6; i++) s += H[(ux >> (i * 4)) & 15];
    for (var j = 0; j < 6; j++) s += H[(uz >> (j * 4)) & 15];
    return s;
  }
  function chunksOf(w, fmt) {
    var chunks = new Map();
    function ch(cx, cz) {
      var k = cx + "," + cz, c = chunks.get(k);
      if (!c) { c = { cx: cx, cz: cz, blocks: [], tes: [], ents: [], ticks: [] }; chunks.set(k, c); }
      return c;
    }
    w.blocks.forEach(function (b) { ch(b[0] >> 4, b[2] >> 4).blocks.push(b); });
    w.tes.forEach(function (t) { ch(t.x >> 4, t.z >> 4).tes.push(t); });
    w.ents.forEach(function (e) { ch(Math.floor(e.Pos[1][1][0][1]) >> 4, Math.floor(e.Pos[1][1][2][1]) >> 4).ents.push(e); });
    w.ticks.forEach(function (t) { ch(t.x >> 4, t.z >> 4).ticks.push(t); });
    var out = [];
    chunks.forEach(function (c) {
      var secs = {}, top = new Int32Array(256).fill(-1);
      c.blocks.forEach(function (b) {
        var lx = b[0] & 15, lz = b[2] & 15, y = b[1], sy = y >> 4;
        if (y < 0 || y > 255 || !b[3]) return;
        var s = secs[sy] || (secs[sy] = { blocks: new Uint8Array(4096), data: new Uint8Array(2048) });
        var idx = ((y & 15) << 8) | (lz << 4) | lx;
        s.blocks[idx] = b[3] & 255;
        if (b[4]) s.data[idx >> 1] |= (idx & 1) ? (b[4] & 15) << 4 : (b[4] & 15);
        var ci = (lz << 4) | lx; if (y > top[ci]) top[ci] = y;
      });
      var sections = Object.keys(secs).map(Number).sort(function (a, b) { return a - b; }).map(function (sy) {
        var s = secs[sy], sky = new Uint8Array(2048);
        for (var y = 0; y < 16; y++) for (var z = 0; z < 16; z++) for (var x = 0; x < 16; x++) {
          var wy = sy * 16 + y, idx = (y << 8) | (z << 4) | x;
          if (wy > top[(z << 4) | x]) sky[idx >> 1] |= (idx & 1) ? 0xF0 : 0x0F;
        }
        return C({ Y: B(sy), Blocks: BA(s.blocks), Data: BA(s.data), BlockLight: BA(new Uint8Array(2048)), SkyLight: BA(sky) });
      });
      var hm = []; for (var i = 0; i < 256; i++) hm.push(top[i] + 1);
      var level = {
        xPos: I(c.cx), zPos: I(c.cz), LastUpdate: L(0), TerrainPopulated: B(1), InhabitedTime: L(0),
        Biomes: BA(new Uint8Array(256).fill(1)), HeightMap: IA(hm), Sections: LIST(10, sections),
        Entities: LIST(10, c.ents.map(function (e) { return C(e); })),
        TileEntities: LIST(10, c.tes.map(function (t) { var o = { id: STR(t.id), x: I(t.x), y: I(t.y), z: I(t.z) }; for (var k in t.extra) o[k] = t.extra[k]; return C(o); }))
      };
      if (fmt === "112") { level.LightPopulated = B(0); level.V = B(1); }
      if (c.ticks.length) level.TileTicks = LIST(10, c.ticks.map(function (t) { return C({ i: STR(t.i), x: I(t.x), y: I(t.y), z: I(t.z), t: I(1), p: I(0) }); }));
      out.push({ name: hexPath(c.cx, c.cz) + ".dat", nbt: nbt({ Level: C(level) }) });
    });
    return out;
  }
  function randSeed() { var a = new BigInt64Array(1); crypto.getRandomValues(a); return a[0]; }
  function levelDat(fmt, name, info, genOpts, opts) {
    opts = opts || {};
    var now = Date.now();
    var rules = { doFireTick: "true", mobGriefing: "true", keepInventory: "false", doMobSpawning: "true", doMobLoot: "true", doTileDrops: "true", commandBlockOutput: "true" };
    if (fmt === "112") {
      Object.assign(rules, { doDaylightCycle: "true", showDeathMessages: "true", reducedDebugInfo: "false", randomTickSpeed: "3", sendCommandFeedback: "true",
        spawnRadius: "10", gameLoopFunction: "-", doLimitedCrafting: "false", logAdminCommands: "true", naturalRegeneration: "true", doEntityDrops: "true",
        maxEntityCramming: "24", announceAdvancements: "true", doWeatherCycle: "true", spectatorsGenerateChunks: "true", maxCommandChainLength: "65536", disableElytraMovementCheck: "false" });
    } else rules = { doFireTick: "true", mobGriefing: "true", keepInventory: "false", doMobSpawning: "true", doMobLoot: "true", doTileDrops: "true", commandBlockOutput: "true" };
    for (var k in info.rules || {}) if (fmt === "112" || rules[k] != null) rules[k] = info.rules[k];
    var gr = {}; Object.keys(rules).forEach(function (k) { gr[k] = STR(rules[k]); });
    var p = info.pos;
    var player = { Pos: LIST(6, [D(p[0]), D(p[1]), D(p[2])]), Motion: LIST(6, [D(0), D(0), D(0)]), Rotation: LIST(5, [F(info.yaw || 0), F(info.pitch || 0)]),
      OnGround: B(1), FallDistance: F(0), Fire: S(-20), Air: S(300), Dimension: I(0), playerGameType: I(0), Inventory: LIST(10, []), EnderItems: LIST(10, []),
      foodLevel: I(20), foodSaturationLevel: F(5), foodExhaustionLevel: F(0), foodTickTimer: I(0), XpLevel: I(0), XpP: F(0), XpTotal: I(0), Score: I(0),
      SpawnX: I(info.spawn[0]), SpawnY: I(info.spawn[1]), SpawnZ: I(info.spawn[2]), SpawnForced: B(1) };
    if (fmt === "112") { player.Health = F(20); player.DataVersion = I(1343); player.HurtByTimestamp = I(0); player.SelectedItemSlot = I(0); }
    else { player.Health = S(20); player.AttackTime = S(0); }
    var data = {
      version: I(19133), LevelName: STR(name), generatorName: STR("flat"), generatorVersion: I(0), generatorOptions: STR(genOpts),
      RandomSeed: L(randSeed()), MapFeatures: B(0), GameType: I(0), hardcore: B(0), allowCommands: B(opts.cheats ? 1 : 0), initialized: B(1),
      SpawnX: I(info.spawn[0]), SpawnY: I(info.spawn[1]), SpawnZ: I(info.spawn[2]),
      Time: L(0), DayTime: L(0), LastPlayed: L(now), SizeOnDisk: L(0), raining: B(0), rainTime: I(120000), thundering: B(0), thunderTime: I(150000),
      GameRules: C(gr), Player: C(player)
    };
    if (fmt === "112") Object.assign(data, { DataVersion: I(1343), Version: C({ Id: I(1343), Name: STR("1.12.2"), Snapshot: B(0) }), eaglerVersionSerial: I(1),
      clearWeatherTime: I(0), Difficulty: B(2), DifficultyLocked: B(0), BorderCenterX: D(0), BorderCenterZ: D(0), BorderSize: D(60000000), BorderSafeZone: D(5),
      BorderWarningBlocks: D(5), BorderWarningTime: D(15), BorderSizeLerpTarget: D(60000000), BorderSizeLerpTime: L(0), BorderDamagePerBlock: D(0.2) });
    return nbt({ Data: C(data) });
  }
  /* -> {files:[{path, data:Uint8Array}], info}. fmt: "112" | "152". paths relative to the world folder */
  function buildWorld(fmt, presetId, name, opts) {
    var w = new World();
    var info = presetId === "oneblock" ? buildOneBlock(w, fmt) : buildSkyblock(w, fmt);
    var gen = fmt === "112" ? "3;minecraft:air;1;" : "2;0;1;";
    var raw = [{ path: "level.dat", data: levelDat(fmt, name, info, gen, opts) }];
    chunksOf(w, fmt).forEach(function (c) { raw.push({ path: "level0/" + c.name, data: c.nbt }); });
    return Promise.all(raw.map(function (f) { return gzip(f.data).then(function (z) { return { path: f.path, data: z }; }); }))
      .then(function (files) { return { files: files, info: info }; });
  }

  /* ================================================================== IndexedDB (game storage) */
  function idbOpen(name) { return new Promise(function (res, rej) { var q = indexedDB.open(name); q.onsuccess = function () { res(q.result); }; q.onerror = function () { rej(q.error); }; q.onupgradeneeded = function () { try { q.result.createObjectStore("filesystem", { keyPath: ["path"] }); } catch (e) {} }; }); }
  function req(r) { return new Promise(function (res, rej) { r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }
  function findDb(re, fallback) {
    var p = indexedDB.databases ? indexedDB.databases() : Promise.resolve([]);
    return p.then(function (l) { var m = (l || []).filter(function (d) { return re.test(d.name); })[0]; return m ? m.name : fallback; }, function () { return fallback; });
  }
  var STORE = {
    "1.12.2": { db: function () { return findDb(/^_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_12_2_/, "_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_12_2_"); },
      prefix: "eaglercraft/worlds/", list: "worlds_list.txt", fmt: "112" },
    "1.5.2": { db: function () { return findDb(/^_net_lax1dude_eaglercraft_sp_VirtualFilesystem_1_5_2_/, "_net_lax1dude_eaglercraft_sp_VirtualFilesystem_1_5_2_OFFLINE"); },
      prefix: "worlds/", list: "worlds.txt", fmt: "152" },
    "1.8.8": { db: function () { return findDb(/^_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_8_8_worlds$/, "_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_8_8_worlds"); },
      prefix: "worlds/", list: "worlds_list.txt", fmt: "188" }
  };
  function existingFolders(st) {
    return st.db().then(idbOpen).then(function (db) {
      var os = db.transaction("filesystem").objectStore("filesystem");
      return req(os.getAllKeys()).then(function (keys) {
        db.close(); var set = {};
        keys.forEach(function (k) { var p = Array.isArray(k) ? k[0] : k; if (typeof p !== "string" || p.indexOf(st.prefix) !== 0) return; var f = p.slice(st.prefix.length).split("/")[0]; if (f) set[f.toLowerCase()] = f; });
        return set;
      });
    });
  }
  function folderFor(name, existing) {
    var f = String(name || "World").replace(/[\/\n\r\t\u0000\f`?*\\<>|":]/g, "_").trim() || "World";
    if (/^(CON|COM|PRN|AUX|CLOCK\$|NUL|COM\d|LPT\d)$/i.test(f)) f = "_" + f + "_";
    while (existing[f.toLowerCase()]) f += "-";
    return f;
  }
  function writeWorld(ver, presetId, display, opts) {
    var st = STORE[ver];
    return existingFolders(st).then(function (ex) {
      var folder = folderFor(display, ex);
      return buildWorld(st.fmt, presetId, display, opts).then(function (built) {
        return st.db().then(idbOpen).then(function (db) {
          return new Promise(function (res, rej) {
            var tx = db.transaction("filesystem", "readwrite"), os = tx.objectStore("filesystem");
            built.files.forEach(function (f) { var ab = f.data.buffer.slice(f.data.byteOffset, f.data.byteOffset + f.data.byteLength); os.put({ path: st.prefix + folder + "/" + f.path, data: ab }); });
            var g = os.get([st.list]);
            g.onsuccess = function () {
              var txt = "";
              try { if (g.result && g.result.data) txt = new TextDecoder().decode(g.result.data); } catch (e) {}
              var lines = txt.split(/\r?\n/).filter(function (x) { return x.trim(); });
              if (lines.indexOf(folder) < 0) lines.push(folder);
              os.put({ path: st.list, data: TE.encode(lines.join("\n")).buffer });
            };
            tx.oncomplete = function () { db.close(); res({ folder: folder, display: display, files: built.files.length, info: built.info }); };
            tx.onerror = tx.onabort = function () { db.close(); rej(tx.error || new Error("write failed")); };
          });
        });
      });
    });
  }

  /* ================================================================== 1.8.8: per-world mod + Java auto-create */
  function create188(presetId, folder, display) {
    var gen = "3;minecraft:air;1;achs_" + presetId;
    var cj = { seed: String(randSeed()), gamemode: "survival", structures: false, hardcore: false, bonus: false, cheats: false, worldType: 1, generatorSettings: gen };
    var man = window.__achManifest, inMan = !!(man && Array.isArray(man.mods) && man.mods.some(function (m) { return m && m.id === MOD_ID; }));
    if (!inMan) toast("Mod '" + MOD_ID + "' is missing from mods/mods.json; the world will be created but stay empty.", true);
    var lookup = VER === "1.8.8" ? existingFolders(STORE["1.8.8"]) : STORE["1.12.2"].db().then(idbOpen).then(function (db) {
      var os = db.transaction("filesystem").objectStore("filesystem");
      return req(os.getAllKeys()).then(function (keys) {
        db.close(); var set = {};
        keys.forEach(function (k) { var pth = Array.isArray(k) ? k[0] : k; if (typeof pth !== "string") return; var seg = pth.split("/"); for (var i = 0; i < seg.length - 1; i++) if (/^worlds/.test(seg[i]) && seg[i + 1]) { set[seg[i + 1].toLowerCase()] = seg[i + 1]; break; } });
        return set;
      });
    }).catch(function () { return {}; });
    var p = (folder ? Promise.resolve(folder) : lookup.then(function (ex) { return folderFor(display, ex); }));
    return p.then(function (fold) {
      var ids = [];
      try { var d = JSON.parse(sessionStorage.getItem("achMods.createDraft") || "null"); if (Array.isArray(d)) ids = d; } catch (e) {}
      if (!ids.length) { try { var s = JSON.parse(localStorage.getItem("achMods.v3") || "{}"); ids = (s && Array.isArray(s.defaults)) ? s.defaults.slice() : []; } catch (e) {} }
      if (ids.indexOf(MOD_ID) < 0) ids.push(MOD_ID);
      var M = window.achMods;
      if (M && typeof M.setWorldMods === "function") M.setWorldMods(fold, ids, display);
      else {
        try { var st = JSON.parse(localStorage.getItem("achMods.v3") || "{}") || {}; st.worlds = st.worlds || {}; st.worlds[fold] = { ids: ids, display: display }; localStorage.setItem("achMods.v3", JSON.stringify(st)); } catch (e) {}
      }
      try { sessionStorage.removeItem("achMods.createDraft"); sessionStorage.removeItem("achMods.guard"); } catch (e) {}
      sessionStorage.setItem("achMods.pending", JSON.stringify({ folder: fold, display: display, create: cj }));
      reloadPage();
      return { folder: fold, display: display, reload: true };
    });
  }
  function reloadPage() {
    try { window.onbeforeunload = null; window.addEventListener("beforeunload", function (ev) { ev.stopImmediatePropagation(); }, true); } catch (e) {}
    setTimeout(function () { location.reload(); }, 150);
  }

  /* ================================================================== create (all versions) */
  var busy = false;
  function create(presetId, display, ctx) {
    if (busy) return Promise.reject(new Error("busy"));
    var sup = supported(presetId); if (!sup.ok) return Promise.reject(new Error(sup.why));
    display = String(display || (PRESETS.filter(function (p) { return p.id === presetId; })[0] || {}).name || "World").slice(0, 60);
    busy = true;
    // the folder from the Java screen only fits if the name was not changed in the picker
    var fold188 = ctx && ctx.folder && ctx.display === display ? ctx.folder : null;
    if (NATIVE) return create188(presetId, fold188, display).finally(function () { busy = false; });
    return writeWorld(VER, presetId, display, ctx && ctx.opts).then(function (r) {
      busy = false;
      try { sessionStorage.setItem(SS_AUTO, JSON.stringify({ folder: r.folder, display: r.display, t: Date.now() })); } catch (e) {}
      return r;
    }, function (e) { busy = false; throw e; });
  }

  /* ================================================================== UI (own overlay, Minecraft-styled) */
  var host = null, root = null;
  function ui() {
    if (root) { if (!host.isConnected) { try { (document.body || document.documentElement).appendChild(host); } catch (e) {} } return root; }
    host = document.createElement("div");
    host.style.cssText = "position:fixed;inset:0;z-index:2147483000;pointer-events:none;";
    root = host.attachShadow({ mode: "open" });
    var st = document.createElement("style");
    var U = BASE + "ui/";
    st.textContent =
      "@font-face{font-family:mcp;src:url('" + U + "mc.woff2') format('woff2')}" +
      "*{box-sizing:border-box}" +
      ".scr{position:fixed;inset:0;pointer-events:auto;display:flex;align-items:center;justify-content:center;background:#0008 url('" + U + "options_background.png') repeat;background-size:64px;image-rendering:pixelated;font-family:mcp,'Lucida Console',monospace;color:#fff;text-shadow:2px 2px 0 #3f3f3f}" +
      ".scr:before{content:'';position:absolute;inset:0;background:rgba(0,0,0,.62)}" +
      ".box{position:relative;width:min(640px,94vw);max-height:94vh;overflow:auto;padding:14px 16px;text-align:center}" +
      "h1{font-size:18px;font-weight:normal;margin:0 0 12px}" +
      ".cards{display:flex;gap:12px;flex-wrap:wrap;justify-content:center}" +
      ".card{flex:1 1 260px;text-align:left;background:rgba(0,0,0,.55);border:2px solid #000;outline:2px solid #6b6b6b;padding:10px;cursor:pointer;min-height:150px}" +
      ".card:hover,.card.sel{outline-color:#fff}.card.off{opacity:.55;cursor:not-allowed}" +
      ".card b{font-size:16px;font-weight:normal;color:#ffff55}.card .ic{float:right;font-size:26px;line-height:1}" +
      ".card p{margin:6px 0 0;font-size:12px;line-height:1.45;color:#e0e0e0;text-shadow:1px 1px 0 #2a2a2a}.card .why{color:#ff7070}" +
      "label{display:block;text-align:left;margin:12px auto 4px;width:min(400px,100%);font-size:13px;color:#a0a0a0;text-shadow:none}" +
      "input{display:block;margin:0 auto;width:min(400px,100%);height:40px;background:#000;border:2px solid #a0a0a0;color:#fff;font:16px mcp,monospace;padding:0 8px;outline:none}" +
      "input:focus{border-color:#fff}" +
      ".row{display:flex;gap:8px;justify-content:center;margin-top:14px;flex-wrap:wrap}" +
      ".btn{min-width:200px;height:40px;border:2px solid #000;background:#6f6f6f;box-shadow:inset 2px 2px 0 #aaa,inset -2px -4px 0 #4a4a4a;color:#e0e0e0;font:16px mcp,monospace;text-shadow:2px 2px 0 #383838;cursor:pointer;padding:0 14px}" +
      ".btn:hover{background:#7c86c4;box-shadow:inset 2px 2px 0 #bec6ff,inset -2px -4px 0 #4b538a;color:#ffffa0}" +
      ".btn[disabled]{background:#2c2c2c;box-shadow:none;color:#a0a0a0;cursor:default}" +
      ".msg{margin-top:10px;font-size:13px;min-height:18px;color:#e0e0e0}.msg.err{color:#ff7070}" +
      ".fab{position:fixed;pointer-events:auto;height:20px;padding:0 8px;font:11px mcp,monospace;border:2px solid #000;background:#6f6f6f;box-shadow:inset 1px 1px 0 #aaa,inset -1px -2px 0 #4a4a4a;color:#e0e0e0;text-shadow:1px 1px 0 #383838;cursor:pointer}" +
      ".fab:hover{background:#7c86c4;color:#ffffa0}" +
      ".nat{position:fixed;pointer-events:auto;display:none;border:2px solid #000;background:#6f6f6f;box-shadow:inset 2px 2px 0 #aaa,inset -2px -3px 0 #555;color:#e0e0e0;font-family:mcp,monospace;text-shadow:2px 2px 0 #383838;cursor:pointer;padding:0;white-space:nowrap}" +
      ".nat:hover{background:#7c86c4;box-shadow:inset 2px 2px 0 #bec6ff,inset -2px -3px 0 #4b538a;color:#ffffa0}" +
      ".toast{position:fixed;left:50%;top:12px;transform:translateX(-50%);pointer-events:none;background:#212121ee;border:2px solid #555;padding:8px 14px;font:13px mcp,monospace;color:#fff;max-width:90vw;text-align:center}" +
      ".toast.err{border-color:#a33}" +
      "@media (max-height:560px){.box{padding:6px 12px}h1{font-size:15px;margin:0 0 6px}.card{min-height:0;padding:6px 8px}.card b{font-size:14px}" +
      ".card p{font-size:11px;line-height:1.3;margin-top:3px}label{margin:6px auto 2px;font-size:12px}input{height:30px;font-size:14px}.row{margin-top:8px}.btn{height:32px;font-size:14px}.msg{margin-top:4px}}";
    root.appendChild(st);
    // @font-face is ignored inside a shadow root: declare the font on the document
    try { if (!document.getElementById("achPresetsFont")) { var ff = document.createElement("style"); ff.id = "achPresetsFont"; ff.textContent = "@font-face{font-family:mcp;src:url('" + U + "mc.woff2') format('woff2')}"; (document.head || document.documentElement).appendChild(ff); } } catch (e) {}
    (document.body || document.documentElement).appendChild(host);
    return root;
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var toastT = 0;
  function toast(msg, bad) {
    try { if (window.achUI && typeof window.achUI.toast === "function") { window.achUI.toast(String(msg), { error: !!bad, title: "Presets" }); return; } } catch (e) {}
    var r = ui(), t = r.querySelector(".toast"); if (!t) { t = el("div", "toast"); r.appendChild(t); }
    t.textContent = msg; t.className = "toast" + (bad ? " err" : ""); t.style.display = "block";
    clearTimeout(toastT); toastT = setTimeout(function () { t.style.display = "none"; }, 6000);
  }
  var cur = null;
  function close() { if (cur) { cur.remove(); cur = null; } setFabVisible(); }
  function open(ctx) {
    ctx = ctx || {};
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    var r = ui(); close();
    var scr = el("div", "scr"), box = el("div", "box"); scr.appendChild(box);
    box.appendChild(el("h1", "", "World Presets"));
    var cards = el("div", "cards"), sel = null, nameIn = el("input");
    PRESETS.forEach(function (p) {
      var s = supported(p.id), c = el("div", "card" + (s.ok ? "" : " off"));
      c.appendChild(el("span", "ic", p.icon)); c.appendChild(el("b", "", p.name)); c.appendChild(el("p", "", p.desc));
      if (!s.ok) c.appendChild(el("p", "why", s.why));
      c.addEventListener("click", function () {
        if (!s.ok) return;
        sel = p.id; [].forEach.call(cards.children, function (x) { x.classList.remove("sel"); }); c.classList.add("sel");
        if (!nameIn.dataset.touched) nameIn.value = p.name; go.disabled = false;
        try { if (!nameIn.disabled) { nameIn.focus(); if (!nameIn.dataset.touched) nameIn.select(); } } catch (e) {}
      });
      cards.appendChild(c);
    });
    box.appendChild(cards);
    var lab = el("label", "", "World Name"); box.appendChild(lab); box.appendChild(nameIn);
    nameIn.maxLength = 60; nameIn.placeholder = "World name";
    nameIn.addEventListener("input", function () { nameIn.dataset.touched = "1"; });
    nameIn.addEventListener("focus", function () { if (!nameIn.dataset.touched) { try { nameIn.select(); } catch (e) {} } });
    nameIn.addEventListener("keydown", function (e) { e.stopPropagation(); if (e.key === "Enter" && !go.disabled) go.click(); if (e.key === "Escape") close(); });
    nameIn.addEventListener("keyup", function (e) { e.stopPropagation(); }); nameIn.addEventListener("keypress", function (e) { e.stopPropagation(); });
    if (ctx.display && ctx.display !== "New World") { nameIn.value = ctx.display; nameIn.dataset.touched = "1"; }
    if (NATIVE && ctx.folder && ctx.display && ctx.display !== "New World") { nameIn.value = ctx.display; nameIn.dataset.touched = "1"; }
    var row = el("div", "row"), go = el("button", "btn", "Create Preset World"), cancel = el("button", "btn", "Cancel");
    go.disabled = true; row.appendChild(go); row.appendChild(cancel); box.appendChild(row);
    var msg = el("div", "msg"); box.appendChild(msg);
    cancel.addEventListener("click", close);
    go.addEventListener("click", function () {
      if (!sel) return;
      go.disabled = true; cancel.disabled = true; msg.className = "msg"; msg.textContent = NATIVE ? "Preparing the world, the game reloads once..." : "Writing the world into the game's storage...";
      create(sel, nameIn.value.trim() || null, ctx).then(function (res) {
        if (NATIVE) return;
        msg.textContent = "Created \"" + res.display + "\" (" + res.files + " files). Reloading and opening it...";
        setTimeout(reloadPage, 700);
      }, function (e) { msg.className = "msg err"; msg.textContent = "Failed: " + (e && e.message || e); go.disabled = false; cancel.disabled = false; });
    });
    scr.addEventListener("keydown", function (e) { e.stopPropagation(); });
    r.appendChild(scr); cur = scr; setFabVisible();
    setTimeout(function () { try { nameIn.focus(); } catch (e) {} }, 50);
  }

  /* ---- floating "Presets" button (non-1.8.8: shown in menus, i.e. whenever the pointer is not locked) */
  var fab = null;
  function setFabVisible() {
    if (!fab) return;
    ui();   // the game may wipe <body> when it starts: re-attach our host
    // once screen detection works on this client, only show it on the title screen / world list
    var where = lastDet ? (lastDet.screen === "title" || lastDet.screen === "worlds") : !everDet;
    var show = !document.pointerLockElement && !cur && gameStarted() && !nat.shown && where;
    var disp = show ? "block" : "none";
    if (fab.style.display !== disp) fab.style.display = disp;
  }
  function gameStarted() { var c = gameCanvas(); return !!(c && c.width > 50); }
  function gameCanvas() {
    var list = document.querySelectorAll("canvas"), best = null, area = 0;
    for (var i = 0; i < list.length; i++) { var r = list[i].getBoundingClientRect(), a = r.width * r.height; if (a > area) { area = a; best = list[i]; } }
    return best;
  }
  function installFab() {
    var r = ui(); fab = el("button", "fab", "Presets");
    fab.title = "Create a Skyblock / OneBlock world";
    fab.style.right = "10px"; fab.style.bottom = "56px";   // just above the Mods hub button (bottom-right); the top corners hold game text
    fab.addEventListener("click", function () { open({}); });
    r.appendChild(fab);
    document.addEventListener("pointerlockchange", function () { setFabVisible(); arm(2500); });
    setFabVisible();
  }

  /* ================================================================== screen detection (non-1.8.8)
     The game draws to WebGL; we force preserveDrawingBuffer so the last frame can be sampled at any time.
     GUI layout is deterministic (gui scale s): the Create-World screen has a black name field at
     (W/2-100,60,200,20) and buttons at (W/2-75,115) and (W/2-75,187); the title screen has 3 wide buttons
     from y=H/4+48; the world list has its two bottom rows of buttons. */
  if (!NATIVE) {
    try {
      var gc = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, attrs) {
        if (/webgl/i.test(String(type))) { attrs = Object.assign({}, attrs || {}); attrs.preserveDrawingBuffer = true; }
        return gc.call(this, type, attrs);
      };
    } catch (e) {}
  }
  /* one GPU readback per scan: copy the frame into a 2D canvas once, then read pixels from the array */
  var probe = null, probeCtx = null;
  function sampler() {
    var c = gameCanvas(); if (!c || !c.width) return null;
    if (!probe) { probe = document.createElement("canvas"); probeCtx = probe.getContext("2d", { willReadFrequently: true }); }
    var W = c.width, H = c.height;
    if (probe.width !== W || probe.height !== H) { probe.width = W; probe.height = H; }
    var data;
    try { probeCtx.drawImage(c, 0, 0); data = probeCtx.getImageData(0, 0, W, H).data; } catch (e) { return null; }
    return {
      c: c, W: W, H: H,
      px: function (x, y) {
        x = Math.floor(x); y = Math.floor(y);
        if (x < 0 || y < 0 || x >= W || y >= H) return [0, 0, 0];
        var i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]];
      }
    };
  }
  function grey(p, lo, hi) { var m = Math.max(p[0], p[1], p[2]), n = Math.min(p[0], p[1], p[2]); return m - n < 24 && m >= lo && m <= hi; }
  function dark(p) { return Math.max(p[0], p[1], p[2]) < 90; }
  function black(p) { return Math.max(p[0], p[1], p[2]) < 12; }
  function guiScales(sm) {
    var out = [];
    for (var s = 1; s <= 8; s++) { var W = Math.floor(sm.W / s), H = Math.floor(sm.H / s); if (W >= 320 && H >= 200) out.push(s); }
    return out.reverse();
  }
  /* button face test: several points inside the face must be mid-grey (text is white/yellow: skip rows near the middle) */
  function isButton(sm, s, x, y, w, anyState) {
    if (anyState) { var e0 = sm.px(x * s + s / 2, (y + 10) * s + s / 2), f0 = sm.px((x + 3) * s + s / 2, (y + 3) * s + s / 2); return black(e0) && grey(f0, 30, 200); }
    var pts = [[x + 3, y + 3], [x + w - 4, y + 3], [x + 3, y + 16], [x + w - 4, y + 16]], ok = 0;
    for (var i = 0; i < pts.length; i++) { var p = sm.px(pts[i][0] * s + s / 2, pts[i][1] * s + s / 2); if (grey(p, 60, 200) || (p[2] > p[0] + 25 && p[2] > 110)) ok++; }
    var edge = sm.px((x) * s + s / 2, (y + 10) * s + s / 2);
    return ok >= 3 && dark(edge);
  }
  function detect() {
    var sm = sampler(); if (!sm) return null;
    var sc = guiScales(sm);
    for (var i = 0; i < sc.length; i++) {
      var s = sc[i], W = Math.floor(sm.W / s), H = Math.floor(sm.H / s), cx = Math.floor(W / 2);
      // create world (first page)
      var fieldIn = sm.px((cx + 90) * s + s / 2, 63 * s + s / 2), fieldBorder = sm.px((cx - 101) * s + s / 2, 70 * s + s / 2);
      if (black(fieldIn) && grey(fieldBorder, 140, 175) && isButton(sm, s, cx - 75, 115, 150) && isButton(sm, s, cx - 75, 187, 150) && isButton(sm, s, cx - 155, H - 28, 150)) {
        var gap = sm.px(cx * s, 170 * s);
        if (dark(gap)) return { screen: "create", s: s, W: W, H: H };
      }
      // title screen
      var ty = Math.floor(H / 4) + 48;
      if (isButton(sm, s, cx - 100, ty, 200) && isButton(sm, s, cx - 100, ty + 24, 200) && isButton(sm, s, cx - 100, ty + 84, 98) && isButton(sm, s, cx + 2, ty + 84, 98))
        return { screen: "title", s: s, W: W, H: H, ty: ty };
      // world list: bottom rows (Play / Create, 150 px each) + second row
      if (isButton(sm, s, cx + 4, H - 52, 150) && isButton(sm, s, cx + 82, H - 28, 72) && isButton(sm, s, cx - 154, H - 28, 72, true)) {
        var listBg = sm.px(cx * s, 40 * s);
        return { screen: "worlds", s: s, W: W, H: H, listBg: listBg };
      }
    }
    return null;
  }
  /* native-looking "Presets..." button in the free slot of the Create-World screen */
  var nat = { el: null, shown: false };
  function placeNative(d) {
    var r = ui();
    if (!nat.el) {
      nat.el = el("button", "nat", "Presets...");
      nat.el.addEventListener("click", function (e) { e.stopPropagation(); open({ from: "create" }); });
      nat.el.addEventListener("mousedown", function (e) { e.stopPropagation(); });
      r.appendChild(nat.el);
    }
    if (!d || d.screen !== "create" || cur) { nat.el.style.display = "none"; nat.shown = false; return; }
    var c = gameCanvas(), rc = c.getBoundingClientRect(), k = rc.width / c.width * d.s;
    var x = rc.left + (Math.floor(d.W / 2) - 75) * k, y = rc.top + 162 * k;
    nat.el.style.left = x + "px"; nat.el.style.top = y + "px"; nat.el.style.width = (150 * k) + "px"; nat.el.style.height = (20 * k) + "px";
    nat.el.style.fontSize = Math.max(9, Math.round(8 * k)) + "px";
    nat.el.style.display = "block"; nat.shown = true;
  }

  /* ---- synthetic clicks on the game canvas (GUI coordinates) */
  function clickGui(d, gx, gy, dbl) {
    var c = gameCanvas(), rc = c.getBoundingClientRect(), k = rc.width / c.width * d.s;
    var x = rc.left + gx * k, y = rc.top + gy * k;
    function ev(type, extra) {
      var o = Object.assign({ bubbles: true, cancelable: true, clientX: x, clientY: y, screenX: x, screenY: y, button: 0, buttons: type === "mousedown" ? 1 : 0, view: window }, extra || {});
      c.dispatchEvent(new MouseEvent(type, o));
    }
    ev("mousemove"); setTimeout(function () { ev("mousedown"); setTimeout(function () { ev("mouseup"); ev("click");
      if (dbl) setTimeout(function () { ev("mousedown"); setTimeout(function () { ev("mouseup"); ev("click"); ev("dblclick", { detail: 2 }); }, 40); }, 90);
    }, 60); }, 60);
  }

  /* ---- autoload after a preset world was written: title -> Singleplayer -> newest world -> Play */
  var auto = null;
  try { auto = JSON.parse(sessionStorage.getItem(SS_AUTO) || "null"); } catch (e) {}
  if (auto && Date.now() - auto.t > 10 * 60 * 1000) auto = null;
  var autoState = { step: "title", tries: 0, last: 0 };
  function autoTick(d) {
    if (!auto) return;
    var now = Date.now();
    if (now - autoState.last < 1500) return;
    if (++autoState.tries > 240) { stopAuto("Open Singleplayer and choose \"" + auto.display + "\"."); return; }
    if (document.pointerLockElement) { stopAuto(null); return; }
    if (!d) return;
    if (d.screen === "title" && autoState.step === "title") {
      autoState.last = now; autoState.step = "worlds";
      clickGui(d, Math.floor(d.W / 2), d.ty + 10);
    } else if (d.screen === "worlds") {
      autoState.last = now;
      if (autoState.step === "title" || autoState.step === "worlds") {
        // newest world is first (lists are sorted by last played); select it, then "Play Selected World".
        // Entry position differs per client (1.5.2 centres short lists): find the first white text line.
        var ey = firstEntryY(d);
        if (ey == null) return;
        autoState.step = "play";
        clickGui(d, Math.floor(d.W / 2), ey + 4);
      } else if (autoState.step === "play") {
        autoState.step = "done";
        clickGui(d, Math.floor(d.W / 2) - 154 + 75, d.H - 52 + 10);
        setTimeout(function () { stopAuto(null); }, 4000);
      }
    }
  }
  function firstEntryY(d) {
    var sm = sampler(); if (!sm) return null;
    var s = d.s, cx = Math.floor(d.W / 2);
    for (var y = 34; y < d.H - 66; y++) for (var x = cx - 100; x < cx + 110; x += 2) {
      var p = sm.px(x * s + s / 2, y * s + s / 2);
      if (p[0] > 225 && p[1] > 225 && p[2] > 225) return y;
    }
    return null;
  }
  function stopAuto(msg) { auto = null; try { sessionStorage.removeItem(SS_AUTO); } catch (e) {} if (msg) toast(msg); }

  var lastDet = null, everDet = false;
  function loop() {
    var d = null;
    try { d = gameStarted() && !document.pointerLockElement ? detect() : null; } catch (e) { d = null; }
    lastDet = d; if (d) everDet = true;
    try { placeNative(d); } catch (e) {}
    try { autoTick(d); } catch (e) {}
    setFabVisible();
  }

  /* ================================================================== wiring */
  window.__achsPresets = function (screen, folder, display) {
    try { open({ screen: screen || "create", folder: folder || null, display: display || null }); } catch (e) { try { console.error("[presets]", e); } catch (_) {} }
  };
  window.achPresets = {
    version: VER, fixed: FIXED,
    list: function () { return PRESETS.map(function (p) { var s = supported(p.id); return { id: p.id, name: p.name, desc: p.desc, available: s.ok, why: s.why || "" }; }); },
    open: open, create: create, buildWorld: buildWorld, writeWorld: writeWorld, detect: function () { return detect(); }, phases: OB_PHASES
  };
  /* (UIFIX) Screen detection used to run every 700 ms forever on 1.12.2 / 1.5.2: each run copied the WHOLE game frame
     from the GPU into a 2D canvas and read it back (getImageData of e.g. 1920x1080x4 = 8 MB), which stalls the GPU
     pipeline and costs several ms of main-thread time per run, even while the player just sat in a menu.
     The menu screen only changes after input (click/key/resize/pointer-lock change), after the game rebuilds <body>,
     or while an autoload is running. So the scan is now ARMED by those events and runs for a few seconds after them;
     an idle player costs nothing. */
  var armUntil = 0, loopT = 0;
  function arm(ms) {
    if (NATIVE) return;
    armUntil = Math.max(armUntil, Date.now() + (ms || 3000));
    if (!loopT) loopT = setTimeout(tickLoop, 200);
  }
  function tickLoop() {
    loopT = 0;
    loop();
    if (auto || Date.now() < armUntil) loopT = setTimeout(tickLoop, 700);
  }
  function armOnInput() {
    var a = function () { if (!document.pointerLockElement) arm(3000); };
    ["pointerup", "keyup", "touchend"].forEach(function (ev) { window.addEventListener(ev, a, { capture: true, passive: true }); });
    window.addEventListener("resize", function () { arm(2000); }, { passive: true });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) arm(2000); });
    function watchBody() {
      if (!document.body) return setTimeout(watchBody, 100);
      try { new MutationObserver(function () { arm(1500); }).observe(document.body, { childList: true }); } catch (e) {}
    }
    watchBody();
  }
  function start() {
    ui();
    if (!NATIVE) { installFab(); armOnInput(); arm(20000); }
    if (auto) toast("Opening \"" + auto.display + "\"...");
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
