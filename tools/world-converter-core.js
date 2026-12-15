/* Arcade Campus Hub: world-converter-core.js - world format conversion between the Eaglercraft clients
 *   "188"  = 1.8.8 (EaglerForge build, content mods)       "112"  = 1.12.2-fixed (EaglerForge build, content mods)
 *   "112o" = old 1.12.2 WASM client (no mods)               "152"  = 1.5.2
 * All four store a world as: level.dat (gzip NBT), level<dim>/<hex>.dat = one gzip NBT chunk each (Anvil "Sections"
 * layout: Blocks/Add/Data nibble arrays), player files. This file has no DOM code: it runs in the Web Worker
 * (world-converter-worker.js) and can be loaded by the page too. Needs world-converter-data.js (WorldsData) loaded first.
 * Exposes self.WorldsCore. Never touches the source world: everything is built as new byte arrays. */
(function (g) {
  "use strict";
  var D = g.WorldsData;
  var TE8 = new TextEncoder(), TD8 = new TextDecoder("utf-8");

  /* ============================================================== NBT */
  /* tag = {t:type, v:value}; compound v = plain object of tags; list v = array of tags, et = element type */
  function NbtReader(u8) { this.u = u8; this.dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); this.p = 0; }
  NbtReader.prototype.str = function () {
    var n = this.dv.getUint16(this.p); this.p += 2;
    var s = TD8.decode(this.u.subarray(this.p, this.p + n)); this.p += n; return s;
  };
  NbtReader.prototype.payload = function (t) {
    var dv = this.dv, v, n, i;
    switch (t) {
      case 1: v = dv.getInt8(this.p); this.p += 1; return v;
      case 2: v = dv.getInt16(this.p); this.p += 2; return v;
      case 3: v = dv.getInt32(this.p); this.p += 4; return v;
      case 4: v = dv.getBigInt64(this.p); this.p += 8; return v;
      case 5: v = dv.getFloat32(this.p); this.p += 4; return v;
      case 6: v = dv.getFloat64(this.p); this.p += 8; return v;
      case 7: n = dv.getInt32(this.p); this.p += 4; v = this.u.slice(this.p, this.p + n); this.p += n; return v;
      case 8: return this.str();
      case 9: {
        var et = dv.getInt8(this.p); this.p += 1; n = dv.getInt32(this.p); this.p += 4;
        var arr = new Array(Math.max(0, n));
        for (i = 0; i < n; i++) arr[i] = { t: et, v: this.payload(et) };
        return { et: et, a: arr };
      }
      case 10: {
        var o = {};
        for (;;) {
          var tt = dv.getInt8(this.p); this.p += 1;
          if (tt === 0) return o;
          var k = this.str(); o[k] = { t: tt, v: this.payload(tt) };
        }
      }
      case 11: n = dv.getInt32(this.p); this.p += 4; v = new Int32Array(n); for (i = 0; i < n; i++) { v[i] = dv.getInt32(this.p); this.p += 4; } return v;
      case 12: n = dv.getInt32(this.p); this.p += 4; v = new Array(n); for (i = 0; i < n; i++) { v[i] = dv.getBigInt64(this.p); this.p += 8; } return v;
      default: throw new Error("bad NBT tag type " + t + " at " + this.p);
    }
  };
  function nbtRead(u8) {
    var r = new NbtReader(u8);
    var t = r.dv.getInt8(0); r.p = 1;
    if (t !== 10) throw new Error("NBT root is not a compound");
    var name = r.str();
    return { name: name, tag: { t: 10, v: r.payload(10) } };
  }
  function Out() { this.b = new Uint8Array(1 << 15); this.n = 0; this.dv = new DataView(this.b.buffer); }
  Out.prototype.need = function (k) {
    if (this.n + k <= this.b.length) return;
    var nb = new Uint8Array(Math.max(this.b.length * 2, this.n + k + 1024)); nb.set(this.b.subarray(0, this.n));
    this.b = nb; this.dv = new DataView(nb.buffer);
  };
  Out.prototype.str = function (s) { var u = TE8.encode(s); this.need(2 + u.length); this.dv.setUint16(this.n, u.length); this.n += 2; this.b.set(u, this.n); this.n += u.length; };
  Out.prototype.payload = function (t, v) {
    var i;
    switch (t) {
      case 1: this.need(1); this.dv.setInt8(this.n, v); this.n += 1; break;
      case 2: this.need(2); this.dv.setInt16(this.n, v); this.n += 2; break;
      case 3: this.need(4); this.dv.setInt32(this.n, v); this.n += 4; break;
      case 4: this.need(8); this.dv.setBigInt64(this.n, typeof v === "bigint" ? v : BigInt(Math.trunc(v || 0))); this.n += 8; break;
      case 5: this.need(4); this.dv.setFloat32(this.n, v); this.n += 4; break;
      case 6: this.need(8); this.dv.setFloat64(this.n, v); this.n += 8; break;
      case 7: this.need(4 + v.length); this.dv.setInt32(this.n, v.length); this.n += 4; this.b.set(v, this.n); this.n += v.length; break;
      case 8: this.str(v); break;
      case 9: {
        var a = v.a || [], et = a.length ? a[0].t : (v.et || 0);
        this.need(5); this.dv.setInt8(this.n, et); this.n += 1; this.dv.setInt32(this.n, a.length); this.n += 4;
        for (i = 0; i < a.length; i++) this.payload(et, a[i].v);
        break;
      }
      case 10:
        for (var k in v) {
          if (!Object.prototype.hasOwnProperty.call(v, k) || !v[k]) continue;
          this.need(1); this.dv.setInt8(this.n, v[k].t); this.n += 1; this.str(k); this.payload(v[k].t, v[k].v);
        }
        this.need(1); this.dv.setInt8(this.n, 0); this.n += 1; break;
      case 11: this.need(4 + v.length * 4); this.dv.setInt32(this.n, v.length); this.n += 4; for (i = 0; i < v.length; i++) { this.dv.setInt32(this.n, v[i]); this.n += 4; } break;
      case 12: this.need(4 + v.length * 8); this.dv.setInt32(this.n, v.length); this.n += 4; for (i = 0; i < v.length; i++) { this.dv.setBigInt64(this.n, v[i]); this.n += 8; } break;
      default: throw new Error("bad NBT tag type " + t);
    }
  };
  function nbtWrite(tag, name) {
    var o = new Out(); o.need(1); o.dv.setInt8(0, 10); o.n = 1; o.str(name || ""); o.payload(10, tag.v);
    return o.b.slice(0, o.n);
  }
  /* tag constructors / accessors */
  var N = {
    b: function (v) { return { t: 1, v: v | 0 }; }, s: function (v) { return { t: 2, v: v | 0 }; }, i: function (v) { return { t: 3, v: v | 0 }; },
    l: function (v) { return { t: 4, v: typeof v === "bigint" ? v : BigInt(Math.trunc(v || 0)) }; }, f: function (v) { return { t: 5, v: +v }; },
    d: function (v) { return { t: 6, v: +v }; }, str: function (v) { return { t: 8, v: String(v) }; },
    list: function (arr, et) { return { t: 9, v: { et: et || (arr.length ? arr[0].t : 0), a: arr } }; },
    comp: function (o) { return { t: 10, v: o || {} }; }, bytes: function (u8) { return { t: 7, v: u8 }; }, ints: function (a) { return { t: 11, v: a }; }
  };
  function num(tag, def) { if (!tag) return def; if (tag.t === 4) return Number(tag.v); return typeof tag.v === "number" ? tag.v : def; }
  function sv(tag, def) { return tag && tag.t === 8 ? tag.v : def; }
  function listOf(tag) { return tag && tag.t === 9 ? tag.v.a : []; }
  function clone(tag) {
    if (!tag) return tag;
    switch (tag.t) {
      case 7: return { t: 7, v: tag.v.slice() };
      case 9: return { t: 9, v: { et: tag.v.et, a: tag.v.a.map(clone) } };
      case 10: { var o = {}; for (var k in tag.v) o[k] = clone(tag.v[k]); return { t: 10, v: o }; }
      case 11: return { t: 11, v: tag.v.slice() };
      case 12: return { t: 12, v: tag.v.slice() };
      default: return { t: tag.t, v: tag.v };
    }
  }

  /* ============================================================== compression */
  /* Pure-JS inflate (tinf algorithm). The games' saved files carry trailing zero padding after the gzip stream, which the
     browsers' DecompressionStream rejects ("junk after end of stream"); this decoder stops at the end of the deflate data. */
  function Tree() { this.table = new Uint16Array(16); this.trans = new Uint16Array(288); }
  var LBASE = new Uint16Array(30), LBITS = new Uint8Array(30), DBASE = new Uint16Array(30), DBITS = new Uint8Array(30);
  (function () {
    function bits(b, base, delta, first) { var i, sum; for (i = 0; i < delta; i++) b[i] = 0; for (i = 0; i < 30 - delta; i++) b[i + delta] = i / delta | 0; for (sum = first, i = 0; i < 30; i++) { base[i] = sum; sum += 1 << b[i]; } }
    bits(LBITS, LBASE, 4, 3); bits(DBITS, DBASE, 2, 1); LBITS[28] = 0; LBASE[28] = 258;
  })();
  var CLORDER = new Uint8Array([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]);
  var FIXL = new Tree(), FIXD = new Tree();
  (function () {
    var i; for (i = 0; i < 7; i++) FIXL.table[i] = 0; FIXL.table[7] = 24; FIXL.table[8] = 152; FIXL.table[9] = 112;
    for (i = 0; i < 24; i++) FIXL.trans[i] = 256 + i; for (i = 0; i < 144; i++) FIXL.trans[24 + i] = i; for (i = 0; i < 8; i++) FIXL.trans[24 + 144 + i] = 280 + i; for (i = 0; i < 112; i++) FIXL.trans[24 + 144 + 8 + i] = 144 + i;
    for (i = 0; i < 5; i++) FIXD.table[i] = 0; FIXD.table[5] = 32; for (i = 0; i < 32; i++) FIXD.trans[i] = i;
  })();
  var OFFS = new Uint16Array(16);
  function buildTree(t, lengths, off, num) {
    var i, sum; for (i = 0; i < 16; i++) t.table[i] = 0;
    for (i = 0; i < num; i++) t.table[lengths[off + i]]++;
    t.table[0] = 0;
    for (sum = 0, i = 0; i < 16; i++) { OFFS[i] = sum; sum += t.table[i]; }
    for (i = 0; i < num; i++) if (lengths[off + i]) t.trans[OFFS[lengths[off + i]]++] = i;
  }
  function InfState(src, pos) { this.s = src; this.i = pos; this.tag = 0; this.bc = 0; this.out = new Uint8Array(Math.max(1024, src.length * 4)); this.n = 0; this.lt = new Tree(); this.dt = new Tree(); }
  InfState.prototype.bit = function () { if (!this.bc--) { this.tag = this.s[this.i++]; this.bc = 7; } var b = this.tag & 1; this.tag >>>= 1; return b; };
  InfState.prototype.bits = function (num, base) { if (!num) return base; while (this.bc < 24) { this.tag |= (this.s[this.i++] | 0) << this.bc; this.bc += 8; } var v = this.tag & (0xffff >>> (16 - num)); this.tag >>>= num; this.bc -= num; return v + base; };
  InfState.prototype.sym = function (t) {
    while (this.bc < 24) { this.tag |= (this.s[this.i++] | 0) << this.bc; this.bc += 8; }
    var sum = 0, cur = 0, len = 0, tag = this.tag;
    do { cur = 2 * cur + (tag & 1); tag >>>= 1; ++len; sum += t.table[len]; cur -= t.table[len]; } while (cur >= 0);
    this.tag = tag; this.bc -= len; return t.trans[sum + cur];
  };
  InfState.prototype.put = function (b) { if (this.n >= this.out.length) { var nb = new Uint8Array(this.out.length * 2); nb.set(this.out); this.out = nb; } this.out[this.n++] = b; };
  var CL = new Uint8Array(320), CLT = new Tree();
  InfState.prototype.dyn = function () {
    var hlit = this.bits(5, 257), hdist = this.bits(5, 1), hclen = this.bits(4, 4), i, num, length;
    for (i = 0; i < 19; i++) CL[i] = 0;
    for (i = 0; i < hclen; i++) CL[CLORDER[i]] = this.bits(3, 0);
    buildTree(CLT, CL, 0, 19);
    for (num = 0; num < hlit + hdist;) {
      var sym = this.sym(CLT);
      switch (sym) {
        case 16: { var prev = CL[num - 1]; for (length = this.bits(2, 3); length; --length) CL[num++] = prev; break; }
        case 17: for (length = this.bits(3, 3); length; --length) CL[num++] = 0; break;
        case 18: for (length = this.bits(7, 11); length; --length) CL[num++] = 0; break;
        default: CL[num++] = sym;
      }
    }
    buildTree(this.lt, CL, 0, hlit); buildTree(this.dt, CL, hlit, hdist);
  };
  InfState.prototype.block = function (lt, dt) {
    for (;;) {
      var sym = this.sym(lt);
      if (sym === 256) return;
      if (sym < 256) this.put(sym);
      else {
        sym -= 257;
        var length = this.bits(LBITS[sym], LBASE[sym]), dist = this.sym(dt), offs = this.n - this.bits(DBITS[dist], DBASE[dist]);
        if (offs < 0) throw new Error("inflate: bad distance");
        for (var i = 0; i < length; i++) this.put(this.out[offs + i]);
      }
    }
  };
  InfState.prototype.stored = function () {
    while (this.bc > 8) { this.i--; this.bc -= 8; }
    var len = this.s[this.i] | (this.s[this.i + 1] << 8); this.i += 4;
    for (var k = 0; k < len; k++) this.put(this.s[this.i++]);
    this.bc = 0; this.tag = 0;
  };
  function inflateRawJS(src, pos) {
    var st = new InfState(src, pos || 0), fin;
    do {
      fin = st.bit();
      var type = st.bits(2, 0);
      if (type === 0) st.stored(); else if (type === 1) st.block(FIXL, FIXD); else if (type === 2) { st.dyn(); st.block(st.lt, st.dt); } else throw new Error("inflate: bad block type");
      if (st.i > src.length + 4) throw new Error("inflate: truncated data");
    } while (!fin);
    return st.out.slice(0, st.n);
  }
  function gunzipJS(u8) {
    if (u8[0] !== 0x1f || u8[1] !== 0x8b || u8[2] !== 8) throw new Error("not gzip data");
    var flg = u8[3], p = 10;
    if (flg & 4) p += 2 + (u8[p] | (u8[p + 1] << 8));
    if (flg & 8) { while (u8[p]) p++; p++; }
    if (flg & 16) { while (u8[p]) p++; p++; }
    if (flg & 2) p += 2;
    return inflateRawJS(u8, p);
  }

  function streamThrough(u8, ts) {
    return new Response(new Blob([u8]).stream().pipeThrough(ts)).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
  }
  function gunzip(u8) { try { return Promise.resolve(gunzipJS(u8)); } catch (e) { return Promise.reject(e); } }
  function gzip(u8) { return streamThrough(u8, new CompressionStream("gzip")); }
  function inflate(u8) { try { return Promise.resolve(inflateRawJS(u8, 2)); } catch (e) { return Promise.reject(e); } } // zlib: 2-byte header
  function inflateRaw(u8) { return streamThrough(u8, new DecompressionStream("deflate-raw")); }
  function isGzip(u8) { return u8 && u8.length > 2 && u8[0] === 0x1f && u8[1] === 0x8b; }
  function maybeGunzip(u8) { return isGzip(u8) ? gunzip(u8) : Promise.resolve(u8); }

  /* ============================================================== versions */
  var VER = {
    "188": { fam: "188", mods: true, label: "1.8.8" },
    "112": { fam: "112", mods: true, label: "1.12.2" },
    "112o": { fam: "112", mods: false, label: "1.12.2 (old)" },
    "188v": { fam: "188", mods: false, label: "1.8.8 (vanilla)" },     // only used for the vanilla Java .zip export
    "152": { fam: "152", mods: false, label: "1.5.2" }
  };
  var COLORS = ["white", "orange", "magenta", "light_blue", "yellow", "lime", "pink", "gray", "silver", "cyan", "purple", "blue", "brown", "green", "red", "black"];

  /* block name tables per family: id -> [name, validMask] and name -> id */
  function tables(fam) {
    var src = fam === "112" ? D.b112 : D.b188, byId = {}, byName = {};
    Object.keys(src).forEach(function (k) {
      var id = +k, e = src[k];
      if (fam === "152") {
        if (id > 158) return;
        if (id === 95) { byId[95] = ["locked_chest", 0x3c]; return; }   // 1.5.2: 95 = locked chest (1.7 reused it for stained glass)
      }
      byId[id] = [e[0], e[1]];
      byName[e[0]] = id;
    });
    if (fam === "152") { // metadata that 1.5.2 does not have (added 1.7/1.8): only these variants are valid
      var M = { stone: 0x1, dirt: 0x1, sand: 0x1, sponge: 0x1, planks: 0xf, sapling: 0xffff & 0x0f0f, red_flower: 0x1, wooden_slab: 0x0f0f,
        double_wooden_slab: 0xf, tallgrass: 0x7, monster_egg: 0x7, stonebrick: 0xf, leaves: 0xffff, log: 0xffff, quartz_block: 0x1f,
        cobblestone_wall: 0x3, flower_pot: 0xfff };
      for (var n in M) if (byName[n] != null) byId[byName[n]][1] = M[n];
    }
    return { byId: byId, byName: byName };
  }
  var TB = { "188": tables("188"), "112": tables("112"), "152": tables("152") };
  var MODB = D.modBlocks, MODI = D.modItems;
  var MODBY = { "188": {}, "112": {} };
  Object.keys(MODB).forEach(function (n) { MODBY["188"][MODB[n].v188] = n; MODBY["112"][MODB[n].v112] = n; });

  /* ---- closest-block fallbacks: name -> function(meta, dstFam) -> [name, meta] | null (air). Applied (repeatedly) whenever the
     target version has no block of that name. Names are the 1.8/1.12 registry names. */
  function M(n, m) { return function () { return [n, m || 0]; }; }
  function keep(n) { return function (m) { return [n, m]; }; }
  var FB = {
    /* 1.9 - 1.12 blocks -> 1.8 */
    end_rod: M("torch", 5), chorus_plant: M("stained_hardened_clay", 10), chorus_flower: M("stained_hardened_clay", 10),
    purpur_block: M("stained_hardened_clay", 2), purpur_pillar: M("stained_hardened_clay", 2), purpur_stairs: keep("quartz_stairs"),
    purpur_double_slab: M("double_stone_slab", 7), purpur_slab: function (m) { return ["stone_slab", 7 | (m & 8)]; },
    end_bricks: M("end_stone"), beetroots: function (m) { return ["wheat", [0, 2, 5, 7][m & 3]]; }, grass_path: M("dirt", 1),
    end_gateway: null, repeating_command_block: M("command_block"), chain_command_block: M("command_block"), frosted_ice: M("ice"),
    magma: M("netherrack"), nether_wart_block: M("stained_hardened_clay", 14), red_nether_brick: M("nether_brick"),
    bone_block: function (m) { return ["quartz_block", m === 4 ? 4 : m === 8 ? 3 : 2]; }, structure_void: null, structure_block: null,
    observer: function (m) { m &= 7; return ["furnace", m >= 2 && m <= 5 ? m : 2]; },
    concrete: function (m) { return ["stained_hardened_clay", m]; }, concrete_powder: function (m) { return ["wool", m]; },
    /* 1.7 / 1.8 blocks -> 1.5.2 */
    stained_hardened_clay: function (m) { return ["wool", m]; }, stained_glass: M("glass"), stained_glass_pane: M("glass_pane"),
    leaves2: function (m) { return ["leaves", (m & 12) | ((m & 3) === 0 ? 3 : 0)]; }, log2: function (m) { return ["log", (m & 12) | ((m & 3) === 0 ? 3 : 1)]; },
    acacia_stairs: keep("oak_stairs"), dark_oak_stairs: keep("spruce_stairs"), slime: M("wool", 5), barrier: M("glass"),
    iron_trapdoor: keep("trapdoor"), prismarine: M("wool", 9), sea_lantern: M("glowstone"), hay_block: M("wool", 4), carpet: null,
    hardened_clay: M("brick_block"), coal_block: M("wool", 15), packed_ice: M("ice"),
    double_plant: function (m) { if (m & 8) return null; return [[ "yellow_flower", 0 ], [ "red_flower", 0 ], [ "tallgrass", 1 ], [ "tallgrass", 2 ], [ "red_flower", 0 ], [ "red_flower", 0 ]][m & 7] || ["tallgrass", 1]; },
    standing_banner: null, wall_banner: null, daylight_detector_inverted: M("daylight_detector"),
    red_sandstone: function (m) { return ["sandstone", m & 3]; }, red_sandstone_stairs: keep("sandstone_stairs"),
    double_stone_slab2: M("double_stone_slab", 1), stone_slab2: function (m) { return ["stone_slab", 1 | (m & 8)]; },
    spruce_fence_gate: keep("fence_gate"), birch_fence_gate: keep("fence_gate"), jungle_fence_gate: keep("fence_gate"), dark_oak_fence_gate: keep("fence_gate"), acacia_fence_gate: keep("fence_gate"),
    spruce_fence: M("fence"), birch_fence: M("fence"), jungle_fence: M("fence"), dark_oak_fence: M("fence"), acacia_fence: M("fence"),
    spruce_door: keep("wooden_door"), birch_door: keep("wooden_door"), jungle_door: keep("wooden_door"), acacia_door: keep("wooden_door"), dark_oak_door: keep("wooden_door"),
    locked_chest: function (m) { return ["chest", m >= 2 && m <= 5 ? m : 2]; }
  };
  /* metadata variants that 1.5.2 lacks: (name, meta) -> replacement */
  var FB152META = {
    stone: function () { return ["stone", 0]; }, dirt: function () { return ["dirt", 0]; }, sand: function () { return ["sand", 0]; },
    sponge: function () { return ["sponge", 0]; }, planks: function (m) { return ["planks", m === 4 ? 3 : 1]; },
    sapling: function (m) { return ["sapling", (m & 8) | ((m & 7) === 4 ? 3 : 1)]; }, red_flower: function () { return ["red_flower", 0]; },
    wooden_slab: function (m) { return ["wooden_slab", (m & 8) | ((m & 7) === 4 ? 3 : 1)]; }, double_wooden_slab: function (m) { return ["double_wooden_slab", m === 4 ? 3 : 1]; },
    monster_egg: function () { return ["monster_egg", 2]; }, quartz_block: function () { return ["quartz_block", 0]; }
  };
  /* Arcade content-mod blocks -> closest vanilla block (used when the target client has no mods: 1.5.2, old 1.12.2) */
  var MODFB = {
    ruby_ore: M("redstone_ore"), ruby_block: M("redstone_block"), glow_block: M("glowstone"), bounce_block: M("slime"),
    marble: M("quartz_block"), marble_bricks: M("quartz_block", 1), neon_brick: M("sea_lantern"),
    tin_ore: M("iron_ore"), tin_block: M("iron_block"), copper_ore: M("iron_ore"), copper_block: M("stained_hardened_clay", 1),
    silver_ore: M("iron_ore"), silver_block: M("iron_block"), sapphire_ore: M("lapis_ore"), sapphire_block: M("lapis_block"),
    glass_bricks: M("glass"), charred_planks: M("planks", 5), bleached_planks: M("planks", 2), cherry_planks: M("planks", 4), mossy_planks: M("planks", 3),
    polished_stone: M("double_stone_slab", 8), stone_tiles: M("stonebrick"), sandstone_bricks: M("sandstone", 2), dark_bricks: M("nether_brick"),
    charred_planks_stairs: keep("dark_oak_stairs"), bleached_planks_stairs: keep("birch_stairs"), cherry_planks_stairs: keep("acacia_stairs"),
    mossy_planks_stairs: keep("jungle_stairs"), polished_stone_stairs: keep("stone_brick_stairs"), stone_tiles_stairs: keep("stone_brick_stairs"),
    sandstone_bricks_stairs: keep("sandstone_stairs"), dark_bricks_stairs: keep("nether_brick_stairs"),
    lantern_warm: M("glowstone"), lantern_cold: M("sea_lantern"), berry_bush: M("tallgrass", 1),
    mega_tnt: M("tnt"), nuke_tnt: M("tnt"), dirt_tnt: M("tnt"), bounce_tnt: M("tnt"), ender_crate: function () { return ["ender_chest", 2]; }
  };
  COLORS.forEach(function (c, i) {
    FB[c + "_glazed_terracotta"] = M("stained_hardened_clay", i);
    FB[c + "_shulker_box"] = function (m) { return ["chest", m >= 2 && m <= 5 ? m : 2]; };
    MODFB["lamp_" + c] = M("glowstone");
    MODFB["concrete_" + c] = function (m, fam) { return fam === "112" ? ["concrete", i] : ["stained_hardened_clay", i]; };
  });
  /* Arcade mod blocks that ARE vanilla on 1.12.2: a 1.8.8 world going to 1.12 gets the real vanilla block (no mod needed) */
  var MOD2V112 = {};
  COLORS.forEach(function (c, i) { MOD2V112["concrete_" + c] = function () { return ["concrete", i]; }; });
  /* vanilla blocks that have an Arcade mod block equivalent on the modded 1.8.8 client (option "use mod blocks") */
  var TOMOD188 = { concrete: function (m) { return "concrete_" + COLORS[m & 15]; }, concrete_powder: function (m) { return "concrete_" + COLORS[m & 15]; } };

  /* blocks that carry a tile entity: name -> canonical TE id (1.12 names) */
  var TEFOR = {
    chest: "chest", trapped_chest: "chest", furnace: "furnace", lit_furnace: "furnace", dispenser: "dispenser", dropper: "dropper", hopper: "hopper",
    standing_sign: "sign", wall_sign: "sign", mob_spawner: "mob_spawner", noteblock: "noteblock", jukebox: "jukebox", brewing_stand: "brewing_stand",
    enchanting_table: "enchanting_table", end_portal: "end_portal", command_block: "command_block", repeating_command_block: "command_block",
    chain_command_block: "command_block", beacon: "beacon", skull: "skull", daylight_detector: "daylight_detector", daylight_detector_inverted: "daylight_detector",
    unpowered_comparator: "comparator", powered_comparator: "comparator", flower_pot: "flower_pot", standing_banner: "banner", wall_banner: "banner",
    ender_chest: "ender_chest", piston_extension: "piston", bed: "bed", structure_block: "structure_block", end_gateway: "end_gateway"
  };
  COLORS.forEach(function (c) { TEFOR[c + "_shulker_box"] = "shulker_box"; });
  TEFOR.ender_crate = "ender_chest";
  /* TE ids: canonical (1.12) <-> old (1.5/1.8) */
  var TE_OLD = { furnace: "Furnace", chest: "Chest", ender_chest: "EnderChest", jukebox: "RecordPlayer", dispenser: "Trap", dropper: "Dropper", sign: "Sign",
    mob_spawner: "MobSpawner", noteblock: "Music", piston: "Piston", brewing_stand: "Cauldron", enchanting_table: "EnchantTable", end_portal: "Airportal",
    command_block: "Control", beacon: "Beacon", skull: "Skull", daylight_detector: "DLDetector", hopper: "Hopper", comparator: "Comparator",
    flower_pot: "FlowerPot", banner: "Banner" };
  var TE_FROM_OLD = {}; Object.keys(TE_OLD).forEach(function (k) { TE_FROM_OLD[TE_OLD[k]] = k; });
  var TE_152 = { furnace: 1, chest: 1, ender_chest: 1, jukebox: 1, dispenser: 1, dropper: 1, sign: 1, mob_spawner: 1, noteblock: 1, piston: 1, brewing_stand: 1,
    enchanting_table: 1, end_portal: 1, command_block: 1, beacon: 1, skull: 1, daylight_detector: 1, hopper: 1, comparator: 1 };

  /* entity ids: canonical (1.12 snake_case) <-> 1.5/1.8 CamelCase */
  var EOLD = { item: "Item", xp_orb: "XPOrb", leash_knot: "LeashKnot", painting: "Painting", arrow: "Arrow", snowball: "Snowball", fireball: "Fireball",
    small_fireball: "SmallFireball", ender_pearl: "ThrownEnderpearl", eye_of_ender_signal: "EyeOfEnderSignal", potion: "ThrownPotion", xp_bottle: "ThrownExpBottle",
    item_frame: "ItemFrame", wither_skull: "WitherSkull", tnt: "PrimedTnt", falling_block: "FallingSand", fireworks_rocket: "FireworksRocketEntity",
    armor_stand: "ArmorStand", boat: "Boat", minecart: "MinecartRideable", chest_minecart: "MinecartChest", furnace_minecart: "MinecartFurnace",
    tnt_minecart: "MinecartTNT", hopper_minecart: "MinecartHopper", spawner_minecart: "MinecartSpawner", commandblock_minecart: "MinecartCommandBlock",
    creeper: "Creeper", skeleton: "Skeleton", spider: "Spider", giant: "Giant", zombie: "Zombie", slime: "Slime", ghast: "Ghast", zombie_pigman: "PigZombie",
    enderman: "Enderman", cave_spider: "CaveSpider", silverfish: "Silverfish", blaze: "Blaze", magma_cube: "LavaSlime", ender_dragon: "EnderDragon",
    wither: "WitherBoss", bat: "Bat", witch: "Witch", endermite: "Endermite", guardian: "Guardian", pig: "Pig", sheep: "Sheep", cow: "Cow", chicken: "Chicken",
    squid: "Squid", wolf: "Wolf", mooshroom: "MushroomCow", snowman: "SnowMan", ocelot: "Ozelot", villager_golem: "VillagerGolem", horse: "EntityHorse",
    rabbit: "Rabbit", villager: "Villager", ender_crystal: "EnderCrystal" };
  var EFROM_OLD = {}; Object.keys(EOLD).forEach(function (k) { EFROM_OLD[EOLD[k]] = k; });
  EFROM_OLD.Minecart = "minecart";
  var E152 = {}; ("item xp_orb painting arrow snowball fireball small_fireball ender_pearl eye_of_ender_signal potion xp_bottle item_frame wither_skull tnt " +
    "falling_block fireworks_rocket boat minecart chest_minecart furnace_minecart tnt_minecart hopper_minecart spawner_minecart creeper skeleton spider giant " +
    "zombie slime ghast zombie_pigman enderman cave_spider silverfish blaze magma_cube ender_dragon wither bat witch pig sheep cow chicken squid wolf " +
    "mooshroom snowman ocelot villager_golem villager ender_crystal").split(" ").forEach(function (k) { E152[k] = 1; });
  /* 1.10/1.11 split variants -> 1.8 flags */
  var EVARIANT = { wither_skeleton: ["skeleton", { SkeletonType: 1 }], stray: ["skeleton", {}], husk: ["zombie", {}], zombie_villager: ["zombie", { IsVillager: 1 }],
    elder_guardian: ["guardian", { Elder: 1 }], donkey: ["horse", { Type: 1 }], mule: ["horse", { Type: 2 }], zombie_horse: ["horse", { Type: 3 }],
    skeleton_horse: ["horse", { Type: 4 }], spectral_arrow: ["arrow", {}], llama: ["horse", { Type: 1 }] };
  var EGGNUM = { creeper: 50, skeleton: 51, spider: 52, zombie: 54, slime: 55, ghast: 56, zombie_pigman: 57, enderman: 58, cave_spider: 59, silverfish: 60,
    blaze: 61, magma_cube: 62, bat: 65, witch: 66, endermite: 67, guardian: 68, pig: 90, sheep: 91, cow: 92, chicken: 93, squid: 94, wolf: 95, mooshroom: 96,
    ocelot: 98, horse: 100, rabbit: 101, villager: 120 };
  var EGGNAME = {}; Object.keys(EGGNUM).forEach(function (k) { EGGNAME[EGGNUM[k]] = k; });

  /* potions: 1.8 damage <-> 1.12 Potion tag */
  var POT = { 1: "regeneration", 2: "swiftness", 3: "fire_resistance", 4: "poison", 5: "healing", 6: "night_vision", 8: "weakness", 9: "strength",
    10: "slowness", 11: "leaping", 12: "harming", 13: "water_breathing", 14: "invisibility" };
  var POTNUM = {}; Object.keys(POT).forEach(function (k) { POTNUM[POT[k]] = +k; });

  /* items that are not blocks and do not exist in an older target: name -> [name, damage] | null (dropped) */
  var ITEMFB = {
    elytra: ["leather_chestplate", 0], shield: null, totem_of_undying: null, knowledge_book: null, shulker_shell: ["dye", 5], dragon_breath: ["glass_bottle", 0],
    tipped_arrow: ["arrow", 0], spectral_arrow: ["arrow", 0], beetroot: ["apple", 0], beetroot_seeds: ["wheat_seeds", 0], beetroot_soup: ["mushroom_stew", 0],
    chorus_fruit: ["apple", 0], chorus_fruit_popped: ["dye", 5], iron_nugget: ["gold_nugget", 0], spruce_boat: ["boat", 0], birch_boat: ["boat", 0],
    jungle_boat: ["boat", 0], acacia_boat: ["boat", 0], dark_oak_boat: ["boat", 0], end_crystal: null,
    /* 1.6 - 1.8 items -> 1.5.2 */
    iron_horse_armor: ["iron_ingot", 0], golden_horse_armor: ["gold_ingot", 0], diamond_horse_armor: ["diamond", 0], lead: ["string", 0], name_tag: ["paper", 0],
    command_block_minecart: ["minecart", 0], prismarine_shard: ["quartz", 0], prismarine_crystals: ["glowstone_dust", 0], rabbit: ["chicken", 0],
    cooked_rabbit: ["cooked_chicken", 0], rabbit_stew: ["mushroom_stew", 0], rabbit_foot: ["leather", 0], rabbit_hide: ["leather", 0], armor_stand: null,
    mutton: ["beef", 0], cooked_mutton: ["cooked_beef", 0], banner: null, spruce_door: ["wooden_door", 0], birch_door: ["wooden_door", 0],
    jungle_door: ["wooden_door", 0], acacia_door: ["wooden_door", 0], dark_oak_door: ["wooden_door", 0]
  };
  /* Arcade content-mod items -> closest vanilla item for clients without mods */
  var MODITEMFB = { ruby: "emerald", sapphire: "diamond", tin_ingot: "iron_ingot", copper_ingot: "gold_ingot", silver_ingot: "iron_ingot" };
  function modItemFallback(n) {
    if (MODITEMFB[n]) return [MODITEMFB[n], 0];
    var mat = /^(ruby|sapphire|tin|copper|silver)_/.exec(n), tool = /_(sword|pickaxe|axe|shovel|hoe|helmet|chestplate|leggings|boots)$/.exec(n);
    if (tool) return [(mat && (mat[1] === "ruby" || mat[1] === "sapphire") ? "diamond_" : "iron_") + tool[1], 0];
    if (/nugget/.test(n)) return ["gold_nugget", 0];
    if (/ingot|gem|dust/.test(n)) return ["iron_ingot", 0];
    if (/apple|cheese|juice|pie|bread|stew|soup|berr|food|cake|cookie|sandwich|burger|fries|pizza/.test(n)) return ["bread", 0];
    if (/wand|staff|rod|scepter/.test(n)) return ["blaze_rod", 0];
    return null;
  }

  /* 1.5.2 numeric item ids (from the 1.8 registry: same numbers for everything 1.5.2 has) */
  var I152 = {}, I152NAME = {};
  Object.keys(D.i188).forEach(function (n) {
    var id = D.i188[n];
    if ((id <= 158 && id !== 95) || (id >= 256 && id <= 408) || (id >= 2256 && id <= 2267)) { I152[n] = id; I152NAME[id] = n; }
  });
  /* the 1.8 registry has ItemBlock names for blocks; numeric 1.5 ids for blocks */
  Object.keys(TB["152"].byName).forEach(function (n) { var id = TB["152"].byName[n]; if (I152[n] == null && id < 256 && D.i188[n] === id) { I152[n] = id; I152NAME[id] = n; } });
  I152NAME[95] = "chest";
  var NUM188 = {}; Object.keys(D.i188).forEach(function (n) { NUM188[D.i188[n]] = n; });
  /* numeric ids of Arcade mod items (same number on 1.8.8 and 1.12.2 fixed; fixed-id union table incl. the wand packs 4400-4408) */
  Object.keys(D.modItems).forEach(function (n) { var id = D.modItems[n].id; if (NUM188[id] == null) NUM188[id] = n; });
  function itemNames(fam) { return fam === "112" ? D.i112 : fam === "188" ? D.i188 : I152; }

  /* ============================================================== converter */
  function Converter(opts) {
    this.src = opts.src; this.dst = opts.dst;
    this.S = VER[opts.src]; this.T = VER[opts.dst];
    if (!this.S || !this.T) throw new Error("unknown version " + opts.src + " / " + opts.dst);
    this.useModBlocks = opts.useModBlocks !== false && this.T.mods && this.T.fam === "188";
    this.legacy = opts.legacyMods != null ? legacyMap(opts.legacyMods) : null; // 1.8.8 chunks without ArcIds tag
    this.r = { chunks: 0, chunkErrors: 0, blocks: 0, sameBlocks: 0, remapped: {}, removed: {}, unknown: {}, te: 0, teDropped: {}, teMade: 0,
      ent: 0, entDropped: {}, entRenamed: 0, items: 0, itemsChanged: {}, itemsDropped: {}, modsUsed: {}, relit: 0, notes: [] };
    this.buildLut();
  }
  Converter.prototype.srcBlockName = function (id) {
    var f = this.S.fam;
    if (this.S.mods || id >= 256) { var mn = (MODBY[f === "152" ? "188" : f] || {})[id]; if (mn && (this.S.mods || f !== "152")) return { mod: mn }; }
    var e = TB[f].byId[id];
    return e ? { name: e[0] } : null;
  };
  /* resolve (name, meta) in the target; returns [id, meta, approx(bool)] or null (air) */
  Converter.prototype.resolve = function (name, meta, isMod) {
    var T = this.T, fam = T.fam, tb = TB[fam], approx = false;
    for (var hop = 0; hop < 6; hop++) {
      if (isMod) {
        if (fam === "112" && this.S.fam !== "112" && MOD2V112[name]) { var vv = MOD2V112[name](meta); name = vv[0]; meta = vv[1]; isMod = false; approx = true; continue; }
        if (T.mods) { var mb = MODB[name]; var tid = fam === "188" ? mb.v188 : mb.v112; if (!this._inLut) this.r.modsUsed[mb.mod] = 1; return [tid, fixMeta(meta, mb.valid), approx]; }
        var f = MODFB[name]; if (!f) return null;
        var rr = f(meta, fam); if (!rr) return null; name = rr[0]; meta = rr[1]; isMod = false; approx = true; continue;
      }
      if (this.useModBlocks && TOMOD188[name]) { name = TOMOD188[name](meta); meta = 0; isMod = true; approx = true; continue; }
      var id = tb.byName[name];
      if (id != null) {
        var mask = tb.byId[id][1];
        if ((mask >> meta) & 1) return [id, meta, approx];
        if (fam === "152" && FB152META[name]) { var q = FB152META[name](meta); name = q[0]; meta = q[1]; approx = true; continue; }
        return [id, fixMeta(meta, mask), approx];
      }
      var fb = FB[name];
      if (fb === undefined) return null;
      if (fb === null) return null;
      var r2 = fb(meta, fam); if (!r2) return null;
      name = r2[0]; meta = r2[1]; approx = true;
    }
    return null;
  };
  function fixMeta(m, mask) {
    if ((mask >> m) & 1) return m;
    var c = [m & 7, m & 3, m & 8, m & 4, 0];
    for (var i = 0; i < c.length; i++) if ((mask >> c[i]) & 1) return c[i];
    for (var k = 0; k < 16; k++) if ((mask >> k) & 1) return k;
    return 0;
  }
  Converter.prototype.buildLut = function () {
    var lut = new Int32Array(65536), kind = new Uint8Array(65536); // kind: 0 same, 1 meta fixed, 2 approx, 3 removed, 4 unknown
    this._inLut = true;
    for (var id = 0; id < 4096; id++) {
      var sn = id === 0 ? { name: "air" } : this.srcBlockName(id);
      for (var m = 0; m < 16; m++) {
        var s = (id << 4) | m;
        if (id === 0) { lut[s] = 0; continue; }
        if (!sn) { lut[s] = 0; kind[s] = 4; continue; }
        var r = this.resolve(sn.mod || sn.name, m, !!sn.mod);
        if (!r) { lut[s] = 0; kind[s] = 3; continue; }
        lut[s] = (r[0] << 4) | r[1];
        var dn = this.dstName(r[0]);
        kind[s] = r[2] ? 2 : ((dn !== (sn.mod || sn.name)) ? 2 : (r[1] !== m ? 1 : 0));
      }
    }
    this.lut = lut; this.kind = kind;
    var nt = new Uint8Array(4096);
    for (var t = 1; t < 4096; t++) { var dn = this.dstName(t); if (dn.charAt(0) !== "?" && (TEFOR[dn] || dn === "flower_pot")) nt[t] = 1; }
    this.needTE = nt;
    this._inLut = false;
    var mt = new Uint8Array(4096), mods = [""], modIdx = {};
    if (this.T.mods) Object.keys(MODBY[this.T.fam]).forEach(function (id) { var mod = MODB[MODBY[this.T.fam][id]].mod; if (!modIdx[mod]) { modIdx[mod] = mods.length; mods.push(mod); } mt[+id] = modIdx[mod]; }, this);
    this.modOfT = mt; this.modNames = mods;
  };
  Converter.prototype.dstName = function (id) {
    var f = this.T.fam;
    if (this.T.mods) { var mn = MODBY[f][id]; if (mn) return mn; }
    var e = TB[f].byId[id]; return e ? e[0] : "?" + id;
  };
  Converter.prototype.srcLabel = function (s) {
    var id = s >> 4, m = s & 15, sn = this.srcBlockName(id);
    return (sn ? (sn.mod ? sn.mod + " (mod)" : sn.name) : "unknown block " + id) + (m ? ":" + m : "");
  };
  Converter.prototype.dstLabel = function (s) {
    var id = s >> 4, m = s & 15;
    var isMod = this.T.mods && MODBY[this.T.fam][id];
    return this.dstName(id) + (isMod ? " (mod)" : "") + (m ? ":" + m : "");
  };

  /* ---------- 1.8.8 legacy (pre-stage6) mod block ids, same algorithm as the content mods' migration ---------- */
  function legacyMap(modsCsv) {
    var L = D.legacy188, mods = modsCsv ? modsCsv.split(",") : [], used = {}, ran = {}, order = [], i, map = null;
    function qhash(txt) { var x = 1; for (var j = 0; j < txt.length; j++) { x += txt.charCodeAt(j); x = x << txt.charCodeAt(j); x = Math.abs(x); x = x % 4095; } while (used[x]) x = (x + 1) % 4095; return x; }
    for (i = 0; i < 198; i++) used[i] = 1;
    function run(m) { if (ran[m]) return; ran[m] = 1; (L.deps[m] || []).forEach(function (d) { if (mods.indexOf(d) >= 0) run(d); }); order = order.concat(L.order[m] || []); }
    mods.slice().sort().forEach(run);
    order.forEach(function (n) { var old = qhash(n); used[old] = 1; var e = MODB[n]; if (e && e.v188 !== old) { map = map || {}; map[old] = e.v188; } });
    return map;
  }

  /* ---------- chunk ---------- */
  Converter.prototype.chunk = function (root) {
    var R = this.r, lvlTag = root.v.Level;
    if (!lvlTag) throw new Error("chunk has no Level");
    this.prepare152Pots(root);
    var L = lvlTag.v, src = this.S, T = this.T, self = this;
    var legacy = (this.src === "188" && !L.ArcIds) ? this.legacy : null;
    var lut = this.lut, kind = this.kind, cx = num(L.xPos, 0), cz = num(L.zPos, 0);
    var secs = listOf(L.Sections), outSecs = [], lightChanged = false;
    var placed = {}; // "x,y,z" -> dst state for TE-capable blocks
    var secData = {}; this._secData = secData;
    var counts = new Map(), modOfT = this.modOfT, modHit = new Uint8Array(this.modNames.length);
    for (var si = 0; si < secs.length; si++) {
      var sec = secs[si].v, Y = num(sec.Y, 0);
      var blocks = sec.Blocks && sec.Blocks.v, data = sec.Data && sec.Data.v, add = sec.Add && sec.Add.v;
      if (!blocks || blocks.length !== 4096) continue;
      var nb = new Uint8Array(4096), nd = new Uint8Array(2048), na = new Uint8Array(2048), anyAdd = false, any = false;
      for (var i = 0; i < 4096; i++) {
        var id = blocks[i] | (add ? ((add[i >> 1] >> ((i & 1) << 2)) & 15) << 8 : 0);
        var m = data ? (data[i >> 1] >> ((i & 1) << 2)) & 15 : 0;
        if (legacy && id >= 198 && legacy[id] !== undefined) id = legacy[id];
        var s = (id << 4) | m, t = lut[s];
        if (id !== 0) {
          var k = kind[s];
          if (k !== 0) { var key = s * 65536 + t; counts.set(key, (counts.get(key) || 0) + 1); if (k >= 2) lightChanged = true; }
          else R.sameBlocks++;
          R.blocks++;
        }
        var tid = t >> 4, tm = t & 15;
        if (tid) {
          any = true;
          if (modOfT[tid]) modHit[modOfT[tid]] = 1;
          nb[i] = tid & 255;
          if (tid > 255) { na[i >> 1] |= ((tid >> 8) & 15) << ((i & 1) << 2); anyAdd = true; }
          if (tm) nd[i >> 1] |= tm << ((i & 1) << 2);
          if (this.needTE[tid]) {
            var x = (cx << 4) | (i & 15), y = (Y << 4) | (i >> 8), z = (cz << 4) | ((i >> 4) & 15);
            placed[x + "," + y + "," + z] = t;
          }
        }
      }
      secData[Y] = nd;
      var o = { Y: N.b(Y), Blocks: N.bytes(nb), Data: N.bytes(nd) };
      if (anyAdd) o.Add = N.bytes(na);
      o.BlockLight = sec.BlockLight ? N.bytes(sec.BlockLight.v) : N.bytes(new Uint8Array(2048));
      o.SkyLight = sec.SkyLight ? N.bytes(sec.SkyLight.v) : N.bytes(new Uint8Array(2048).fill(255));
      if (any || sec.SkyLight) outSecs.push(N.comp(o));
    }
    for (var mh = 1; mh < modHit.length; mh++) if (modHit[mh]) R.modsUsed[this.modNames[mh]] = 1;
    counts.forEach(function (n, key) {
      var s = Math.floor(key / 65536), t = key % 65536, k = kind[s];
      var label = self.srcLabel(s);
      if (k === 3 || k === 4) { var bag = k === 4 ? R.unknown : R.removed; bag[label] = (bag[label] || 0) + n; }
      else if (k === 2) { var lab = label + " \u2192 " + self.dstLabel(t); R.remapped[lab] = (R.remapped[lab] || 0) + n; }
    });

    var out = {
      xPos: N.i(cx), zPos: N.i(cz), LastUpdate: N.l(num(L.LastUpdate, 0)), TerrainPopulated: N.b(num(L.TerrainPopulated, 1)),
      InhabitedTime: N.l(num(L.InhabitedTime, 0)), Sections: N.list(outSecs, 10)
    };
    if (T.fam !== "152") out.LightPopulated = N.b(lightChanged || !L.LightPopulated ? 0 : num(L.LightPopulated, 0));
    if (lightChanged) R.relit++;
    if (T.fam === "112") out.V = N.b(1);
    if (T.fam === "188") out.ArcIds = N.b(2); // written by the stage6 id scheme: never "migrated" again by the content mods
    /* biomes */
    var bio = L.Biomes && L.Biomes.t === 7 ? L.Biomes.v.slice() : new Uint8Array(256).fill(1);
    if (bio.length !== 256) bio = new Uint8Array(256).fill(1);
    if (T.fam === "152") for (var bi = 0; bi < 256; bi++) bio[bi] = biome152(bio[bi]);
    out.Biomes = N.bytes(bio);
    out.HeightMap = L.HeightMap && L.HeightMap.t === 11 && L.HeightMap.v.length === 256 ? N.ints(L.HeightMap.v.slice()) : N.ints(new Int32Array(256));
    /* tile entities */
    var tes = [], seen = {};
    listOf(L.TileEntities).forEach(function (te) {
      var r = self.tileEntity(te, placed);
      if (r) { tes.push(r.tag); seen[r.key] = 1; }
    });
    // blocks that need a tile entity that the source did not have (1.5.2 flower pots keep the plant in the block metadata)
    Object.keys(placed).forEach(function (key) {
      if (seen[key]) return;
      var t = placed[key], dn = self.dstName(t >> 4), te = null, p = key.split(",").map(Number);
      if (dn === "flower_pot" && T.fam !== "152") te = self.potFromMeta(self._potMeta && self._potMeta[key], p);
      if (te) { tes.push(te); R.teMade++; }
    });
    this._potMeta = null;
    out.TileEntities = N.list(tes, 10);
    /* entities */
    var ents = [];
    listOf(L.Entities).forEach(function (e) { var r = self.entity(e); if (r) ents.push.apply(ents, r); });
    out.Entities = N.list(ents, 10);
    /* scheduled block ticks */
    var ticks = [];
    listOf(L.TileTicks).forEach(function (tt) { var r = self.tileTick(tt); if (r) ticks.push(r); });
    if (ticks.length) out.TileTicks = N.list(ticks, 10);
    R.chunks++;
    var rootOut = { Level: N.comp(out) };
    if (T.fam === "112") rootOut.DataVersion = N.i(1343);
    return N.comp(rootOut);
  };
  function biome152(b) {
    if (b === 255 || b < 0) return b;
    if (b >= 128) b -= 128;
    if (b <= 22) return b;
    var m = { 23: 21, 24: 0, 25: 16, 26: 16, 27: 4, 28: 18, 29: 4, 30: 5, 31: 19, 32: 5, 33: 19, 34: 3, 35: 1, 36: 1, 37: 2, 38: 2, 39: 2, 127: 1 };
    return m[b] != null ? m[b] : 1;
  }
  /* pre-pass for 1.5.2 flower pots: remember the plant meta of every pot (the block meta is replaced by the LUT) */
  Converter.prototype.prepare152Pots = function (root) {
    if (this.S.fam !== "152" || this.T.fam === "152") return;
    var L = root.v.Level.v, cx = num(L.xPos, 0), cz = num(L.zPos, 0), pm = {};
    listOf(L.Sections).forEach(function (st) {
      var s = st.v, Y = num(s.Y, 0), b = s.Blocks && s.Blocks.v, d = s.Data && s.Data.v;
      if (!b) return;
      for (var i = 0; i < 4096; i++) if (b[i] === 140) {
        var m = d ? (d[i >> 1] >> ((i & 1) << 2)) & 15 : 0;
        if (m) pm[((cx << 4) | (i & 15)) + "," + ((Y << 4) | (i >> 8)) + "," + ((cz << 4) | ((i >> 4) & 15))] = m;
      }
    });
    this._potMeta = pm;
  };
  var POT152 = [null, ["red_flower", 0], ["yellow_flower", 0], ["sapling", 0], ["sapling", 1], ["sapling", 2], ["sapling", 3], ["red_mushroom", 0],
    ["brown_mushroom", 0], ["cactus", 0], ["deadbush", 0], ["tallgrass", 2]];
  Converter.prototype.potFromMeta = function (m, p) {
    var e = POT152[m || 0], o = { id: N.str(this.teId("flower_pot")), x: N.i(p[0]), y: N.i(p[1]), z: N.i(p[2]) };
    o.Item = N.str(e ? "minecraft:" + e[0] : ""); o.Data = N.i(e ? e[1] : 0);
    return N.comp(o);
  };
  Converter.prototype.teId = function (canon) {
    return this.T.fam === "112" ? "minecraft:" + canon : (TE_OLD[canon] || canon);
  };
  function canonTe(id) {
    if (!id) return "";
    if (TE_FROM_OLD[id]) return TE_FROM_OLD[id];
    return String(id).replace(/^minecraft:/, "");
  }
  /* sign text: 1.8+/1.12 = JSON text components, 1.5.2 = plain strings */
  function jsonToPlain(s) {
    if (s == null) return "";
    try {
      var o = JSON.parse(s);
      var out = "";
      (function walk(c) { if (c == null) return; if (typeof c === "string") { out += c; return; } if (Array.isArray(c)) { c.forEach(walk); return; } if (typeof c === "object") { if (c.text != null) out += c.text; if (c.extra) walk(c.extra); } })(o);
      return out;
    } catch (e) { return String(s); }
  }
  Converter.prototype.tileEntity = function (te, placed) {
    var R = this.r, T = this.T, o = te.v, canon = canonTe(sv(o.id, ""));
    var x = num(o.x, 0), y = num(o.y, 0), z = num(o.z, 0), key = x + "," + y + "," + z, self = this;
    var t = placed[key];
    if (t === undefined) { R.teDropped[canon + " (block removed)"] = (R.teDropped[canon + " (block removed)"] || 0) + 1; return null; }
    var dn = this.dstName(t >> 4), want = TEFOR[dn];
    if (T.fam === "152" && dn === "flower_pot") { // 1.5.2 keeps the plant in the block metadata
      var pit = o.Item ? (o.Item.t === 8 ? o.Item.v.replace(/^minecraft:/, "") : (NUM188[o.Item.v] || "")) : "", pdt = num(o.Data, 0), pm = 0;
      if (pit) { var pr = this.mapItemName(pit, pdt); if (pr) for (var pi = 1; pi < POT152.length; pi++) if (POT152[pi][0] === pr[0] && (POT152[pi][1] === pr[1] || pr[0] === "red_flower" || pr[0] === "yellow_flower")) { pm = pi; break; } }
      var nd2 = this._secData && this._secData[y >> 4];
      if (nd2 && pm) { var ii = ((y & 15) << 8) | ((z & 15) << 4) | (x & 15); nd2[ii >> 1] = (nd2[ii >> 1] & ((ii & 1) ? 0x0f : 0xf0)) | (pm << ((ii & 1) << 2)); }
      return null;
    }
    if (!want) { R.teDropped[canon] = (R.teDropped[canon] || 0) + 1; return null; }
    if (want !== canon) {
      if (want === "chest" && canon === "shulker_box") { canon = "chest"; R.notes.push("shulker box at " + key + " became a chest (contents kept)"); }
      else if (want === "ender_chest") { canon = "ender_chest"; }
      else if (want === "furnace" && canon !== "furnace") { canon = "furnace"; o = {}; }
      else { canon = want; o = {}; }
    }
    if (T.fam === "152" && !TE_152[canon]) { R.teDropped[canon] = (R.teDropped[canon] || 0) + 1; return null; }
    if (T.fam !== "112" && (canon === "bed" || canon === "shulker_box" || canon === "structure_block" || canon === "end_gateway")) { R.teDropped[canon] = (R.teDropped[canon] || 0) + 1; return null; }
    var n = {};
    for (var k in o) if (k !== "id" && k !== "x" && k !== "y" && k !== "z") n[k] = clone(o[k]);
    n.id = N.str(this.teId(canon)); n.x = N.i(x); n.y = N.i(y); n.z = N.i(z);
    // contents
    if (n.Items) n.Items = N.list(this.items(listOf(n.Items)), 10);
    if (canon === "sign") {
      for (var li = 1; li <= 4; li++) {
        var k2 = "Text" + li, cur = sv(n[k2], "");
        if (T.fam === "152") n[k2] = N.str(this.S.fam === "152" ? cur : jsonToPlain(cur).slice(0, 15));
        else if (this.S.fam === "152") n[k2] = N.str(JSON.stringify(cur));
        else n[k2] = N.str(cur || "\"\"");
      }
    }
    if (canon === "flower_pot" && n.Item) {
      var it = n.Item.t === 8 ? n.Item.v.replace(/^minecraft:/, "") : (I152NAME[n.Item.v] || "");
      if (it && this.T.fam !== "152") {
        var r = this.mapItemName(it, num(n.Data, 0));
        n.Item = N.str(r ? "minecraft:" + r[0] : ""); n.Data = N.i(r ? r[1] : 0);
      }
    }
    if (canon === "mob_spawner") this.spawner(n);
    if (canon === "jukebox") {
      if (n.RecordItem) { var ri = this.item(n.RecordItem.v); if (ri) n.RecordItem = ri; else delete n.RecordItem; }
      if (T.fam === "112") delete n.Record;
    }
    if (canon === "command_block" && T.fam !== "112") { delete n.auto; delete n.conditionMet; delete n.UpdateLastExecution; delete n.LastExecution; }
    if (canon === "banner" && T.fam === "152") return null;
    if (canon === "piston" && n.blockId != null) {
      var ps = (num(n.blockId, 0) << 4) | (num(n.blockData, 0) & 15), pt = this.lut[ps & 0xffff];
      n.blockId = N.i(pt >> 4); n.blockData = N.i(pt & 15);
    }
    R.te++;
    return { tag: N.comp(n), key: key };
  };
  Converter.prototype.spawner = function (n) {
    var T = this.T, self = this;
    var id = sv(n.EntityId, null);
    if (!id && n.SpawnData && n.SpawnData.v.id) id = sv(n.SpawnData.v.id, null);
    var canon = id ? canonEntity(id) : "pig";
    var out = this.entName(canon) || this.entName("pig");
    if (T.fam === "112") { delete n.EntityId; var sd = n.SpawnData ? clone(n.SpawnData) : N.comp({}); sd.v.id = N.str(out); n.SpawnData = sd; }
    else { n.EntityId = N.str(out); if (n.SpawnData) { var s2 = clone(n.SpawnData); delete s2.v.id; n.SpawnData = s2; } }
    delete n.SpawnPotentials;
  };
  Converter.prototype.tileTick = function (tt) {
    var o = tt.v, i = o.i, s;
    if (!i) return null;
    if (i.t === 8) { var nm = i.v.replace(/^minecraft:/, ""), sid = TB[this.S.fam === "152" ? "188" : this.S.fam].byName[nm]; if (sid == null) return null; s = sid << 4; }
    else s = (num(i, 0) & 4095) << 4;
    var t = this.lut[s]; if (!t) return null;
    var n = {}; for (var k in o) n[k] = clone(o[k]);
    n.i = this.T.fam === "152" ? N.i(t >> 4) : N.str("minecraft:" + this.dstName(t >> 4));
    return N.comp(n);
  };

  /* ---------- items ---------- */
  /* (name, damage) of the source -> [name, damage] in the target or null */
  Converter.prototype.mapItemName = function (name, dmg) {
    var T = this.T, fam = T.fam, names = itemNames(fam);
    if (MODI[name]) { if (T.mods) { this.r.modsUsed[MODI[name].mod] = 1; return [name, dmg]; } return modItemFallback(name); }
    if (MODB[name]) {
      if (fam === "112" && this.S.fam !== "112" && MOD2V112[name]) { var cv = MOD2V112[name](dmg); return [cv[0], cv[1]]; }
      if (T.mods) { this.r.modsUsed[MODB[name].mod] = 1; return [name, dmg]; }
      var rb = this.resolve(name, 0, true); return rb ? this.blockItem(rb) : null;
    }
    if (this.useModBlocks && TOMOD188[name]) { var mn = TOMOD188[name](dmg); this.r.modsUsed[MODB[mn].mod] = 1; return [mn, 0]; }
    var tb = TB[fam];
    var srcFam = this.S.fam === "152" ? "188" : this.S.fam;
    var isBlockItem = TB[srcFam].byName[name] != null && (D.i188[name] != null || D.i112[name] != null) && name !== "air";
    if (names[name] != null) {
      if (fam === "152" && isBlockItem && tb.byName[name] != null) { // block items: the damage is the block metadata
        var mask = tb.byId[tb.byName[name]][1];
        if (!((mask >> (dmg & 15)) & 1) && FB152META[name] && dmg < 16) { var q = FB152META[name](dmg); return [q[0], q[1]]; }
      }
      return [name, dmg];
    }
    if (isBlockItem || FB[name] !== undefined) {
      var r = this.resolve(name, dmg & 15, false); return r ? this.blockItem(r) : null;
    }
    if (ITEMFB[name] !== undefined) { var f = ITEMFB[name]; if (!f) return null; return names[f[0]] != null ? f.slice() : null; }
    return null;
  };
  Converter.prototype.blockItem = function (r) {
    var n = this.dstName(r[0]), names = itemNames(this.T.fam);
    if (MODB[n]) return [n, 0];
    var alias = { standing_sign: "sign", wall_sign: "sign", wooden_door: "wooden_door", lit_furnace: "furnace", double_stone_slab: "stone_slab", double_wooden_slab: "wooden_slab",
      unpowered_repeater: "repeater", unpowered_comparator: "comparator", lit_redstone_ore: "redstone_ore", reeds: "reeds", wheat: "wheat_seeds" };
    if (names[n] != null) return [n, r[1]];
    if (alias[n] && names[alias[n]] != null) return [alias[n], n === "double_stone_slab" || n === "double_wooden_slab" ? r[1] & 7 : 0];
    return null;
  };
  /* one item stack compound (value object) -> tag or null */
  Converter.prototype.item = function (o) {
    var R = this.r, T = this.T, idt = o.id;
    if (!idt) return null;
    var name, dmg = num(o.Damage, 0), count = num(o.Count, 1);
    if (idt.t === 8) name = idt.v.replace(/^minecraft:/, "");
    else { name = (this.S.fam === "152" ? I152NAME[num(idt, 0)] : NUM188[num(idt, 0)]) || I152NAME[num(idt, 0)] || null; if (!name) { var k0 = "#" + num(idt, 0); R.itemsDropped[k0] = (R.itemsDropped[k0] || 0) + count; return null; } }
    if (!name || name === "air") return null;
    R.items++;
    var tag = o.tag ? clone(o.tag) : null;
    // 1.9+ potions / spawn eggs keep their kind in NBT, 1.8 and 1.5 in the damage value
    var sf = this.S.fam, tf = T.fam;
    if ((name === "potion" || name === "splash_potion" || name === "lingering_potion") && sf === "112" && tf !== "112") {
      var pn = tag && tag.v.Potion ? sv(tag.v.Potion, "").replace(/^minecraft:/, "") : "water";
      var strong = /^strong_/.test(pn), long = /^long_/.test(pn), base = pn.replace(/^(strong|long)_/, "");
      var num0 = POTNUM[base] || 0;
      dmg = num0 ? (num0 | (strong ? 32 : 0) | (long ? 64 : 0) | (name === "potion" ? 8192 : 16384)) : (name === "potion" ? 0 : 16384);
      name = "potion"; if (tag) { delete tag.v.Potion; }
    } else if (name === "potion" && sf !== "112" && tf === "112") {
      var eff = POT[dmg & 15], pname = eff ? ((dmg & 32) ? "strong_" : (dmg & 64) ? "long_" : "") + eff : (dmg === 0 ? "water" : (dmg & 16) ? "awkward" : "mundane");
      if (eff && (dmg & 32) && /fire_resistance|night_vision|weakness|water_breathing|invisibility|slowness/.test(eff)) pname = eff;
      if (eff && (dmg & 64) && /healing|harming/.test(eff)) pname = eff;
      name = (dmg & 16384) ? "splash_potion" : "potion"; tag = tag || N.comp({}); tag.v.Potion = N.str("minecraft:" + pname); dmg = 0;
    } else if (name === "spawn_egg" && sf === "112" && tf !== "112") {
      var en = tag && tag.v.EntityTag && tag.v.EntityTag.v.id ? canonEntity(sv(tag.v.EntityTag.v.id, "")) : "pig";
      if (EVARIANT[en]) en = EVARIANT[en][0];
      dmg = EGGNUM[en] || 90; if (tag) delete tag.v.EntityTag;
    } else if (name === "spawn_egg" && sf !== "112" && tf === "112") {
      var nm2 = EGGNAME[dmg] || "pig"; tag = tag || N.comp({}); tag.v.EntityTag = N.comp({ id: N.str("minecraft:" + nm2) }); dmg = 0;
    } else if (name === "bed" && tf !== "112") dmg = 0;
    if (name === "spawn_egg" && tf === "152") { var ok = EGGNAME[dmg] && E152[EGGNAME[dmg]]; if (!ok) { R.itemsDropped["spawn_egg:" + dmg] = (R.itemsDropped["spawn_egg:" + dmg] || 0) + count; return null; } }
    var r = this.mapItemName(name, dmg);
    if (!r) { R.itemsDropped[name] = (R.itemsDropped[name] || 0) + count; return null; }
    if (r[0] !== name) { var lab = name + (dmg ? ":" + dmg : "") + " \u2192 " + r[0] + (r[1] ? ":" + r[1] : ""); R.itemsChanged[lab] = (R.itemsChanged[lab] || 0) + count; }
    var n = {};
    for (var k in o) if (k !== "id" && k !== "Damage" && k !== "Count" && k !== "tag") n[k] = clone(o[k]);
    n.id = tf === "152" ? N.s(I152[r[0]]) : N.str("minecraft:" + r[0]);
    n.Count = N.b(count); n.Damage = N.s(r[1]);
    if (tag && Object.keys(tag.v).length) {
      if (tag.v.BlockEntityTag && tag.v.BlockEntityTag.v.Items) { var bet = clone(tag.v.BlockEntityTag); bet.v.Items = N.list(this.items(listOf(bet.v.Items)), 10); tag.v.BlockEntityTag = bet; }
      if (tf === "152") { delete tag.v.BlockEntityTag; delete tag.v.EntityTag; delete tag.v.CanDestroy; delete tag.v.CanPlaceOn; delete tag.v.HideFlags; }
      if (Object.keys(tag.v).length) n.tag = tag;
    }
    return N.comp(n);
  };
  Converter.prototype.items = function (arr) {
    var out = [], self = this;
    arr.forEach(function (t) { if (!t || t.t !== 10 || !t.v.id) return; var r = self.item(t.v); if (r) out.push(r); });
    return out;
  };
  Converter.prototype.slots = function (arr, n) { // fixed-size equipment lists (empty compounds allowed)
    var out = [], self = this;
    for (var i = 0; i < n; i++) { var t = arr[i]; var r = t && t.v && t.v.id ? self.item(t.v) : null; out.push(r || N.comp({})); }
    return out;
  };

  /* ---------- entities ---------- */
  function canonEntity(id) {
    if (!id) return "";
    if (EFROM_OLD[id]) return EFROM_OLD[id];
    return String(id).replace(/^minecraft:/, "").toLowerCase();
  }
  Converter.prototype.entName = function (canon) {
    var f = this.T.fam;
    if (f === "112") return "minecraft:" + canon;
    if (f === "152" && !E152[canon]) return null;
    return EOLD[canon] || null;
  };
  /* returns an array of entity tags (riding chains in 1.8 become one tag per rider), or null */
  Converter.prototype.entity = function (et, noRide) {
    var R = this.r, T = this.T, S = this.S, o = et.v, self = this;
    var canon = canonEntity(sv(o.id, ""));
    var n = {};
    for (var k in o) n[k] = clone(o[k]);
    // split 1.11+ variants for 1.8/1.5, merge 1.8 flags for 1.12
    if (T.fam !== "112" && EVARIANT[canon]) { var v = EVARIANT[canon]; canon = v[0]; for (var vk in v[1]) n[vk] = N.b(v[1][vk]); if (canon === "horse") n.Type = N.i(v[1].Type); }
    if (T.fam === "112") {
      if (canon === "skeleton" && num(n.SkeletonType, 0) === 1) canon = "wither_skeleton";
      if (canon === "zombie" && num(n.IsVillager, 0) === 1) canon = "zombie_villager";
      if (canon === "guardian" && num(n.Elder, 0) === 1) canon = "elder_guardian";
      if (canon === "horse") canon = ["horse", "donkey", "mule", "zombie_horse", "skeleton_horse"][num(n.Type, 0)] || "horse";
      delete n.SkeletonType; delete n.IsVillager; delete n.Elder; delete n.Type;
    }
    var id = this.entName(canon);
    if (!id) { R.entDropped[canon || "?"] = (R.entDropped[canon || "?"] || 0) + 1; return null; }
    if (id !== sv(o.id, "")) R.entRenamed++;
    n.id = N.str(id);
    // equipment
    var hand, armor, hdc, adc;
    if (o.Equipment) { var eq = listOf(o.Equipment); hand = [eq[0]]; armor = eq.slice(1, 5); }
    if (o.HandItems || o.ArmorItems) { hand = listOf(o.HandItems); armor = listOf(o.ArmorItems); }
    if (o.DropChances) { var dc = listOf(o.DropChances); hdc = [dc[0]]; adc = dc.slice(1, 5); }
    if (o.HandDropChances || o.ArmorDropChances) { hdc = listOf(o.HandDropChances); adc = listOf(o.ArmorDropChances); }
    delete n.Equipment; delete n.HandItems; delete n.ArmorItems; delete n.DropChances; delete n.HandDropChances; delete n.ArmorDropChances;
    if (hand || armor) {
      var h = this.slots(hand || [], 2), a = this.slots(armor || [], 4);
      if (T.fam === "112") { n.HandItems = N.list(h, 10); n.ArmorItems = N.list(a, 10); }
      else n.Equipment = N.list([h[0]].concat(a), 10);
    }
    if (hdc || adc) {
      var hf = [0, 1].map(function (i) { return N.f(hdc && hdc[i] ? hdc[i].v : 0.085); }), af = [0, 1, 2, 3].map(function (i) { return N.f(adc && adc[i] ? adc[i].v : 0.085); });
      if (T.fam === "112") { n.HandDropChances = N.list(hf, 5); n.ArmorDropChances = N.list(af, 5); }
      else n.DropChances = N.list([hf[0]].concat(af), 5);
    }
    // health
    var hp = o.HealF ? o.HealF.v : (o.Health ? o.Health.v : null);
    if (hp != null) {
      if (T.fam === "112") { n.Health = N.f(hp); delete n.HealF; }
      else { n.Health = N.s(Math.round(hp)); n.HealF = N.f(hp); if (T.fam === "152") delete n.HealF; }
    }
    if (T.fam === "152") { delete n.Attributes; delete n.AbsorptionAmount; }
    // contained items
    if (n.Item && n.Item.t === 10) { var it = this.item(n.Item.v); if (!it) { if (canon === "item") { R.entDropped["item (stack not convertible)"] = (R.entDropped["item (stack not convertible)"] || 0) + 1; return null; } delete n.Item; } else n.Item = it; }
    if (n.Items) n.Items = N.list(this.items(listOf(n.Items)), 10);
    if (n.SaddleItem) { var si2 = this.item(n.SaddleItem.v); if (si2) n.SaddleItem = si2; else delete n.SaddleItem; }
    if (n.ArmorItem) { var ai = this.item(n.ArmorItem.v); if (ai) n.ArmorItem = ai; else delete n.ArmorItem; }
    if (n.Inventory) n.Inventory = N.list(this.items(listOf(n.Inventory)), 10);
    if (n.Offers && n.Offers.v.Recipes) {
      var recs = [];
      listOf(n.Offers.v.Recipes).forEach(function (rt) {
        var r = {}; for (var rk in rt.v) r[rk] = clone(rt.v[rk]);
        var ok = true;
        ["buy", "buyB", "sell"].forEach(function (f) { if (r[f]) { var x = self.item(r[f].v); if (x) r[f] = x; else if (f === "buyB") delete r[f]; else ok = false; } });
        if (ok) recs.push(N.comp(r));
      });
      n.Offers = N.comp({ Recipes: N.list(recs, 10) });
    }
    if (canon === "falling_block") {
      var bs = null;
      if (o.Block && o.Block.t === 8) { var bid = TB[S.fam === "152" ? "188" : S.fam].byName[o.Block.v.replace(/^minecraft:/, "")]; if (bid != null) bs = (bid << 4) | (num(o.Data, 0) & 15); }
      else if (o.TileID) bs = ((num(o.TileID, 0) & 4095) << 4) | (num(o.Data, 0) & 15);
      else if (o.Tile) bs = ((num(o.Tile, 0) & 255) << 4) | (num(o.Data, 0) & 15);
      var ft = bs != null ? this.lut[bs] : 0;
      if (!ft) { R.entDropped.falling_block = (R.entDropped.falling_block || 0) + 1; return null; }
      delete n.Block; delete n.TileID; delete n.Tile;
      if (T.fam === "152") n.TileID = N.i(ft >> 4); else n.Block = N.str("minecraft:" + this.dstName(ft >> 4));
      n.Data = N.b(ft & 15);
    }
    if ((canon === "item_frame" || canon === "painting") && T.fam === "152" && n.Facing) { n.Direction = N.b(num(n.Facing, 0)); n.Dir = N.b([2, 1, 0, 3][num(n.Facing, 0) & 3]); }
    if ((canon === "item_frame" || canon === "painting") && S.fam === "152" && !n.Facing && n.Direction) n.Facing = N.b(num(n.Direction, 0));
    // riding: 1.8/1.5 = rider holds "Riding" (its mount); 1.9+ = mount holds "Passengers"
    var outList = [];
    if (T.fam === "112" && n.Riding) {
      var mount = this.entity(n.Riding, true); delete n.Riding;
      if (mount && mount.length) { mount[0].v.Passengers = N.list([N.comp(n)], 10); R.ent++; return mount; }
    }
    if (T.fam !== "112" && n.Passengers) {
      var ps = listOf(n.Passengers); delete n.Passengers;
      var me = N.comp(n);
      ps.forEach(function (p) { var pr = self.entity(p, true); if (pr && pr.length) { var rider = pr[pr.length - 1]; rider.v.Riding = me; outList.push(rider); } });
      if (outList.length) { R.ent++; return outList; }
      R.ent++; return [me];
    }
    if (T.fam === "112" && n.Passengers) {
      var pl = []; listOf(n.Passengers).forEach(function (p) { var pr = self.entity(p, true); if (pr && pr.length) pl.push(pr[0]); });
      if (pl.length) n.Passengers = N.list(pl, 10); else delete n.Passengers;
    }
    if (T.fam !== "112" && n.Riding) { var m2 = this.entity(n.Riding, true); if (m2 && m2.length) n.Riding = m2[0]; else delete n.Riding; }
    if (!noRide) R.ent++;
    return [N.comp(n)];
  };


  /* ---------- one world file -> converted file (or null = not carried over). path is relative to the world folder. ---------- */
  Converter.prototype.file = function (path, u8, newName) {
    var self = this, R = this.r, T = this.T, m;
    function nbtOf(raw) { return maybeGunzip(raw).then(function (b) { return nbtRead(b).tag; }); }
    function out(p, tag) { var raw = nbtWrite(tag, ""); if (self.rawOut && p !== "level.dat" && !/^(player|playerdata)\//.test(p)) return Promise.resolve({ path: p, data: raw, raw: true }); return gzip(raw).then(function (z) { return { path: p, data: z }; }); }
    if (path === "level.dat") return nbtOf(u8).then(function (t) { return out("level.dat", self.levelDat(t, newName)); });
    if ((m = /^(level-?\d+)\/([0-9A-Fa-f]{12})\.dat$/.exec(path))) {
      return nbtOf(u8).then(function (t) { return out(m[1] + "/" + m[2].toUpperCase() + ".dat", self.chunk(t)); },
        function (e) { R.chunkErrors++; R.notes.push("unreadable chunk " + path + ": " + (e && e.message)); return null; });
    }
    if ((m = /^player\/(.+\.dat)$/.exec(path))) {
      if (T.fam === "112") { R.skipped = R.skipped || {}; R.skipped["other players' data (player/*.dat)"] = (R.skipped["other players' data (player/*.dat)"] || 0) + 1; return Promise.resolve(null); }
      return nbtOf(u8).then(function (t) { return out(path, self.player(t)); });
    }
    if ((m = /^playerdata\/(.+\.dat)$/.exec(path))) {
      if (T.fam !== "112") { R.skipped = R.skipped || {}; R.skipped["other players' data (playerdata/*.dat)"] = (R.skipped["other players' data (playerdata/*.dat)"] || 0) + 1; return Promise.resolve(null); }
      return nbtOf(u8).then(function (t) { return out(path, self.player(t)); });
    }
    if (/^data\/(map_\d+|idcounts)\.dat$/.test(path)) return Promise.resolve({ path: path, data: u8.slice() });
    R.skipped = R.skipped || {};
    var cat = path === "level.dat_old" ? "level.dat_old (backup copy)" : path.split("/")[0] + "/";
    R.skipped[cat] = (R.skipped[cat] || 0) + 1;
    return Promise.resolve(null);
  };

  /* ---------- player ---------- */
  Converter.prototype.player = function (pt) {
    var T = this.T, o = pt.v, n = {};
    for (var k in o) n[k] = clone(o[k]);
    var inv = listOf(o.Inventory);
    if (T.fam !== "112") inv = inv.filter(function (t) { var sl = num(t.v.Slot, 0); if (sl === -106) { return false; } return true; });
    n.Inventory = N.list(this.items(inv), 10);
    n.EnderItems = N.list(this.items(listOf(o.EnderItems)), 10);
    delete n.SelectedItem; delete n.Riding; delete n.RootVehicle;
    var hp = o.HealF ? o.HealF.v : (o.Health ? o.Health.v : 20);
    if (T.fam === "112") { n.Health = N.f(hp); delete n.HealF; n.DataVersion = N.i(1343); if (!n.SelectedItemSlot) n.SelectedItemSlot = N.i(0); }
    else {
      n.Health = N.s(Math.round(hp)); delete n.DataVersion; delete n.recipeBook; delete n.seenCredits; delete n.FallFlying;
      if (T.fam === "188") n.HealF = N.f(hp); else { delete n.HealF; delete n.Attributes; delete n.AbsorptionAmount; n.AttackTime = N.s(0); }
    }
    if (T.fam === "152") { delete n.Equipment; delete n.HandItems; delete n.ArmorItems; delete n.HandDropChances; delete n.ArmorDropChances; }
    var dim = num(o.Dimension, 0); if (dim !== 0 && dim !== -1 && dim !== 1) n.Dimension = N.i(0);
    return N.comp(n);
  };

  /* ---------- level.dat ---------- */
  var RULES188 = { doDaylightCycle: "true", showDeathMessages: "true", reducedDebugInfo: "false", mobGriefing: "true", colorCodes: "true", commandBlockOutput: "true",
    randomTickSpeed: "3", sendCommandFeedback: "true", doTileDrops: "true", doSignEditing: "true", logAdminCommands: "true", naturalRegeneration: "true",
    bedSpawnPoint: "true", doEntityDrops: "true", keepInventory: "false", loadSpawnChunks: "false", clickToRide: "false", clickToSit: "true", doMobSpawning: "true",
    doMobLoot: "true", doWeatherCycle: "true", doFireTick: "true" };
  var RULES112 = { maxCommandChainLength: "65536", disableElytraMovementCheck: "false", doDaylightCycle: "true", showDeathMessages: "true", reducedDebugInfo: "false",
    mobGriefing: "true", commandBlockOutput: "true", randomTickSpeed: "3", sendCommandFeedback: "true", doTileDrops: "true", spawnRadius: "10", gameLoopFunction: "-",
    doLimitedCrafting: "false", logAdminCommands: "true", naturalRegeneration: "true", doEntityDrops: "true", maxEntityCramming: "24", keepInventory: "false",
    announceAdvancements: "true", doMobSpawning: "true", doMobLoot: "true", doWeatherCycle: "true", doFireTick: "true", spectatorsGenerateChunks: "true" };
  var RULES152 = { doFireTick: "true", mobGriefing: "true", keepInventory: "false", doMobSpawning: "true", doMobLoot: "true", doTileDrops: "true", commandBlockOutput: "true" };
  Converter.prototype.flatOptions = function (s) {
    // "3;minecraft:bedrock,2*minecraft:dirt,minecraft:grass;1;village" (1.7+)  <->  "2;7,2x3,2;1;village" (1.5)
    if (!s) return s;
    var p = s.split(";"), ver = parseInt(p[0], 10);
    if (isNaN(ver) || p.length < 2) return s;
    var self = this, srcFam = this.S.fam === "152" ? "188" : this.S.fam;
    var layers = p[1].split(",").map(function (l) {
      var cnt = 1, rest = l, mm;
      if (ver >= 3) { mm = /^(\d+)\*(.*)$/.exec(l); if (mm) { cnt = +mm[1]; rest = mm[2]; } }
      else { mm = /^(\d+)x(.*)$/.exec(l); if (mm) { cnt = +mm[1]; rest = mm[2]; } }
      var parts = rest.split(":"), id, meta = 0;
      if (ver >= 3) { var nm = parts.length > 1 && parts[0] === "minecraft" ? parts[1] : parts[0]; meta = +(parts[parts.length > 2 ? 2 : (parts[0] === "minecraft" ? 99 : 1)] || 0) || 0; id = TB[srcFam].byName[nm]; if (nm === "air") id = 0; }
      else { id = +parts[0]; meta = +(parts[1] || 0); }
      if (id == null || isNaN(id)) id = 0;
      var t = id ? self.lut[((id & 4095) << 4) | (meta & 15)] : 0;
      return [cnt, t >> 4, t & 15];
    });
    var outL;
    if (this.T.fam === "152") outL = "2;" + layers.map(function (l) { return (l[0] > 1 ? l[0] + "x" : "") + l[1] + (l[2] ? ":" + l[2] : ""); }).join(",");
    else outL = "3;" + layers.map(function (l) { return (l[0] > 1 ? l[0] + "*" : "") + "minecraft:" + (l[1] ? self.dstName(l[1]) : "air") + (l[2] ? ":" + l[2] : ""); }).join(",");
    return [outL].concat(p.slice(2)).join(";");
  };
  Converter.prototype.levelDat = function (root, newName) {
    var T = this.T, S = this.S, d = root.v.Data ? root.v.Data.v : {}, n = {};
    for (var k in d) n[k] = clone(d[k]);
    n.LevelName = N.str(newName);
    n.LastPlayed = N.l(BigInt(Date.now()));
    n.version = N.i(19133);
    // generator
    var gname = sv(d.generatorName, "default"), gver = num(d.generatorVersion, 1), gopt = sv(d.generatorOptions, "");
    if (gname === "default_1_1" && S.fam === "152") { gname = "default"; gver = 1; }
    if (T.fam === "152" && /^(amplified|customized|debug_all_block_states)$/.test(gname)) { this.r.notes.push("world type '" + gname + "' does not exist on 1.5.2: new chunks will use the default generator"); gname = "default"; gopt = ""; gver = 1; }
    if (gname === "flat") gopt = this.flatOptions(gopt);
    if (gname === "customized" && T.fam !== "152") { /* keep JSON settings */ }
    n.generatorName = N.str(gname); n.generatorVersion = N.i(gname === "default" ? 1 : gver); n.generatorOptions = N.str(gopt || "");
    // game rules: target defaults + every source rule (mods keep their state in rules, e.g. achsPresetBuilt / achsOneBlockCount)
    var defs = T.fam === "112" ? RULES112 : T.fam === "188" ? RULES188 : RULES152, gr = {};
    Object.keys(defs).forEach(function (r) { gr[r] = N.str(defs[r]); });
    if (d.GameRules) for (var rk in d.GameRules.v) { if (rk === "arcadeLegacyMods") continue; gr[rk] = N.str(String(d.GameRules.v[rk].v)); }
    n.GameRules = N.comp(gr);
    if (n.Player) n.Player = this.player(n.Player);
    if (T.fam === "112") {
      n.DataVersion = N.i(1343); n.Version = N.comp({ Id: N.i(1343), Name: N.str("1.12.2"), Snapshot: N.b(0) });
    } else { delete n.DataVersion; delete n.Version; delete n.DimensionData; }
    if (T.fam !== "152") {
      if (!n.eaglerVersionSerial) n.eaglerVersionSerial = N.i(1);
      var bdef = { Difficulty: N.b(2), DifficultyLocked: N.b(0), BorderCenterX: N.d(0), BorderCenterZ: N.d(0), BorderSize: N.d(60000000), BorderSafeZone: N.d(5),
        BorderWarningBlocks: N.d(5), BorderWarningTime: N.d(15), BorderSizeLerpTarget: N.d(60000000), BorderSizeLerpTime: N.l(0), BorderDamagePerBlock: N.d(0.2), clearWeatherTime: N.i(0) };
      for (var bk in bdef) if (!n[bk]) n[bk] = bdef[bk];
    } else {
      ["Difficulty", "DifficultyLocked", "BorderCenterX", "BorderCenterZ", "BorderSize", "BorderSafeZone", "BorderWarningBlocks", "BorderWarningTime",
        "BorderSizeLerpTarget", "BorderSizeLerpTime", "BorderDamagePerBlock", "clearWeatherTime", "eaglerVersionSerial"].forEach(function (x) { delete n[x]; });
      if (num(d.GameType, 0) === 3) n.GameType = N.i(1);
      if (n.Player && num(n.Player.v.playerGameType, 0) === 3) n.Player.v.playerGameType = N.i(1);
    }
    return N.comp({ Data: N.comp(n) });
  };
  Converter.prototype.report = function () {
    var R = this.r;
    function top(o, n) { return Object.keys(o).map(function (k) { return [k, o[k]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, n || 400); }
    return { chunks: R.chunks, chunkErrors: R.chunkErrors, blocks: R.blocks, sameBlocks: R.sameBlocks, remapped: top(R.remapped), removed: top(R.removed),
      unknown: top(R.unknown), te: R.te, teDropped: top(R.teDropped).filter(function (x) { return x[1]; }), teMade: R.teMade, ent: R.ent, entDropped: top(R.entDropped),
      entRenamed: R.entRenamed, items: R.items, itemsChanged: top(R.itemsChanged), itemsDropped: top(R.itemsDropped), modsUsed: Object.keys(R.modsUsed).sort(),
      relit: R.relit, notes: R.notes.slice(0, 50), skipped: top(R.skipped || {}) };
  };
  /* merge reports of several workers/batches */
  function mergeRaw(a, b) {
    ["chunks", "chunkErrors", "blocks", "sameBlocks", "te", "teMade", "ent", "entRenamed", "items", "relit"].forEach(function (k) { a[k] = (a[k] || 0) + (b[k] || 0); });
    ["remapped", "removed", "unknown", "teDropped", "entDropped", "itemsChanged", "itemsDropped", "modsUsed", "skipped"].forEach(function (k) {
      a[k] = a[k] || {}; for (var x in b[k]) a[k][x] = (a[k][x] || 0) + b[k][x];
    });
    a.notes = (a.notes || []).concat(b.notes || []).slice(0, 50);
    return a;
  }

  /* ============================================================== containers: EPK, ZIP, MCA */
  var CRC = (function () { var t = new Int32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
  function crc32(u8) { var c = -1; for (var i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ -1) | 0; }
  function ascii(u8) { var s = ""; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return s; }
  /* EPK v2 (Eaglercraft world backup) -> Promise<{type, name, files:[{name, data}]}> */
  function readEpk(u8) {
    var head = ascii(u8.subarray(0, 8));
    if (head === "EAGPKG!!") return Promise.reject(new Error("This is an old (legacy) EPK format that the games no longer import."));
    if (head !== "EAGPKG$$") return Promise.reject(new Error("Not an EPK file."));
    if (ascii(u8.subarray(u8.length - 8)) !== ":::YEE:>") return Promise.reject(new Error("EPK file is incomplete (missing end marker)."));
    var p = 8, dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    var vl = u8[p++]; var vers = ascii(u8.subarray(p, p + vl)); p += vl;
    if (!/^ver2\./.test(vers)) return Promise.reject(new Error("Unknown EPK version " + vers));
    var fl = u8[p++]; var fname = TD8.decode(u8.subarray(p, p + fl)); p += fl;
    var cl = dv.getUint16(p); p += 2 + cl; p += 8;
    var count = dv.getInt32(p); p += 4;
    var comp = String.fromCharCode(u8[p++]);
    var body = u8.subarray(p, u8.length - 8);
    var pr = comp === "G" ? gunzip(body) : comp === "Z" ? inflate(body) : comp === "0" ? Promise.resolve(body) : Promise.reject(new Error("Unsupported EPK compression " + comp));
    return pr.then(function (b) {
      var q = 0, bd = new DataView(b.buffer, b.byteOffset, b.byteLength), out = { type: "", name: fname.replace(/\.epk$/i, ""), files: [] };
      for (var i = 0; i < count + 1 && q < b.length; i++) {
        var type = ascii(b.subarray(q, q + 4)); q += 4;
        if (type === "END$") break;
        var nl = b[q++]; var name = TD8.decode(b.subarray(q, q + nl)); q += nl;
        var len = bd.getInt32(q); q += 4;
        if (type === "FILE") {
          var crc = bd.getInt32(q); q += 4; var data = b.slice(q, q + len - 5); q += len - 5;
          if (crc32(data) !== crc) throw new Error("EPK: bad checksum in " + name);
          q += 1; // ':'
          out.files.push({ name: name, data: data });
        } else {
          var hd = b.slice(q, q + len); q += len;
          if (name === "file-type") out.type = ascii(hd);
          if (name === "world-name") out.name = TD8.decode(hd);
        }
        q += 1; // '>'
      }
      return out;
    });
  }
  function writeEpk(name, owner, type, files) { // files: [{name, data}] ; uncompressed (the game's own exporter does the same)
    var parts = [], total = 0;
    function push(u8) { parts.push(u8); total += u8.length; }
    function u32(v) { var b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v); return b; }
    function rec(kind, nm, data, isFile) {
      var nb = TE8.encode(nm); push(TE8.encode(kind)); push(new Uint8Array([nb.length])); push(nb);
      if (isFile) { push(u32(data.length + 5)); push(u32(crc32(data))); push(data); push(new Uint8Array([58, 62])); }
      else { push(u32(data.length)); push(data); push(new Uint8Array([62])); }
    }
    push(TE8.encode("EAGPKG$$")); push(new Uint8Array([6])); push(TE8.encode("ver2.0"));
    var fn = TE8.encode(name + ".epk"); push(new Uint8Array([fn.length])); push(fn);
    var cm = TE8.encode("\n\n #  Eagler EPK v2.0 - converted by Arcade Campus World Converter\n #  world name: " + name + "\n\n");
    push(new Uint8Array([(cm.length >> 8) & 255, cm.length & 255])); push(cm);
    var t = new Uint8Array(8); new DataView(t.buffer).setBigInt64(0, BigInt(Date.now())); push(t);
    push(u32(files.length + 3)); push(TE8.encode("0"));
    rec("HEAD", "file-type", TE8.encode(type), false);
    rec("HEAD", "world-name", TE8.encode(name), false);
    rec("HEAD", "world-owner", TE8.encode(owner || "UNKNOWN"), false);
    files.forEach(function (f) { rec("FILE", f.name, f.data, true); });
    push(TE8.encode("END$")); push(TE8.encode(":::YEE:>"));
    var out = new Uint8Array(total), q = 0; parts.forEach(function (p) { out.set(p, q); q += p.length; });
    return out;
  }
  /* ZIP reader (central directory; stored + deflate) -> Promise<[{name, data}]> */
  function readZip(u8) {
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), e = -1;
    for (var i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) return Promise.reject(new Error("Not a ZIP file."));
    var n = dv.getUint16(e + 10, true), off = dv.getUint32(e + 16, true), list = [];
    for (var k = 0; k < n; k++) {
      if (dv.getUint32(off, true) !== 0x02014b50) break;
      var method = dv.getUint16(off + 10, true), csize = dv.getUint32(off + 20, true), nl = dv.getUint16(off + 28, true), xl = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true);
      var loff = dv.getUint32(off + 42, true), name = TD8.decode(u8.subarray(off + 46, off + 46 + nl));
      off += 46 + nl + xl + cl;
      if (/\/$/.test(name)) continue;
      var lnl = dv.getUint16(loff + 26, true), lxl = dv.getUint16(loff + 28, true), start = loff + 30 + lnl + lxl;
      list.push({ name: name, method: method, raw: u8.subarray(start, start + csize) });
    }
    return Promise.all(list.map(function (f) {
      var p = f.method === 0 ? Promise.resolve(f.raw.slice()) : f.method === 8 ? inflateRaw(f.raw) : Promise.reject(new Error("unsupported zip method " + f.method));
      return p.then(function (d) { return { name: f.name, data: d }; });
    }));
  }
  /* minimal ZIP writer (stored), for the vanilla export */
  function writeZip(files) {
    var parts = [], cd = [], off = 0;
    files.forEach(function (f) {
      var nb = TE8.encode(f.name), crc = crc32(f.data), h = new Uint8Array(30 + nb.length), dv = new DataView(h.buffer);
      dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 0x0800, true); dv.setUint16(12, 0x5821, true); dv.setUint32(14, crc, true); dv.setUint32(18, f.data.length, true); dv.setUint32(22, f.data.length, true);
      dv.setUint16(26, nb.length, true); h.set(nb, 30);
      var c = new Uint8Array(46 + nb.length), cv = new DataView(c.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(14, 0x5821, true); cv.setUint32(16, crc, true); cv.setUint32(20, f.data.length, true);
      cv.setUint32(24, f.data.length, true); cv.setUint16(28, nb.length, true); cv.setUint32(42, off, true); c.set(nb, 46);
      parts.push(h, f.data); cd.push(c); off += h.length + f.data.length;
    });
    var cdl = cd.reduce(function (a, c) { return a + c.length; }, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true); ev.setUint32(12, cdl, true); ev.setUint32(16, off, true);
    var all = parts.concat(cd, [end]), tot = all.reduce(function (a, c) { return a + c.length; }, 0), out = new Uint8Array(tot), q = 0;
    all.forEach(function (p) { out.set(p, q); q += p.length; });
    return out;
  }
  /* region file (.mca) -> [{cx, cz, comp: 1 gzip | 2 zlib, data}] */
  function readMca(u8, rx, rz) {
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), out = [];
    for (var i = 0; i < 1024; i++) {
      var loc = dv.getUint32(i * 4), off = (loc >>> 8) * 4096;
      if (!off || off + 5 > u8.length) continue;
      var len = dv.getUint32(off), comp = u8[off + 4];
      out.push({ cx: rx * 32 + (i & 31), cz: rz * 32 + (i >> 5), comp: comp, data: u8.subarray(off + 5, off + 4 + len) });
    }
    return out;
  }
  /* region file writer: chunks = [{cx, cz, data: zlib-compressed NBT}] all inside one 32x32 region */
  function writeMca(chunks) {
    var sectors = 2, places = [];
    chunks.forEach(function (c) {
      var len = c.data.length + 5, n = Math.ceil(len / 4096);
      if (n > 255) throw new Error("chunk " + c.cx + "," + c.cz + " is too big for a region file");
      places.push({ c: c, off: sectors, n: n }); sectors += n;
    });
    var out = new Uint8Array(sectors * 4096), dv = new DataView(out.buffer), now = Math.floor(Date.now() / 1000);
    places.forEach(function (p) {
      var i = (p.c.cx & 31) + (p.c.cz & 31) * 32;
      dv.setUint32(i * 4, (p.off << 8) | p.n); dv.setUint32(4096 + i * 4, now);
      var at = p.off * 4096; dv.setUint32(at, p.c.data.length + 1); out[at + 4] = 2; out.set(p.c.data, at + 5);
    });
    return out;
  }
  function deflateZlib(u8) { return streamThrough(u8, new CompressionStream("deflate")); }
  /* converted files in the Eaglercraft layout (chunks as RAW NBT, see Converter.rawOut) -> vanilla Java world .zip
     (Anvil: <root>/level.dat, region/r.X.Z.mca, DIM-1/region, DIM1/region, playerdata|players, data). extra = [{name, data}] */
  function anvilZip(files, root, extra) {
    var regions = {}, plain = [], jobs = [];
    files.forEach(function (f) {
      var m = /^level(-?\d+)\/([0-9A-Fa-f]{12})\.dat$/.exec(f.path);
      if (m) {
        var dim = +m[1], cc = chunkCoords(m[2].toUpperCase()), rx = cc[0] >> 5, rz = cc[1] >> 5;
        var dir = dim === 0 ? "region/" : dim === -1 ? "DIM-1/region/" : dim === 1 ? "DIM1/region/" : "DIM" + dim + "/region/";
        var key = dir + "r." + rx + "." + rz + ".mca", list = regions[key] || (regions[key] = []);
        var raw = isGzip(f.data) ? gunzip(f.data) : Promise.resolve(f.data);
        jobs.push(raw.then(deflateZlib).then(function (z) { list.push({ cx: cc[0], cz: cc[1], data: z }); }));
        return;
      }
      var p = f.path;
      if (/^player\//.test(p)) p = "players/" + p.slice(7);
      plain.push({ name: root + "/" + p, data: f.data });
    });
    return Promise.all(jobs).then(function () {
      var out = plain.slice();
      Object.keys(regions).sort().forEach(function (k) { out.push({ name: root + "/" + k, data: writeMca(regions[k]) }); });
      (extra || []).forEach(function (e) { out.push({ name: root + "/" + e.name, data: e.data }); });
      out.sort(function (a, b) { return (b.name === root + "/level.dat") - (a.name === root + "/level.dat"); });
      return writeZip(out);
    });
  }
  function chunkPath(cx, cz) {
    var H = "0123456789ABCDEF", ux = cx + 1900000, uz = cz + 1900000, s = "";
    for (var i = 0; i < 6; i++) s += H[(ux >> (i * 4)) & 15];
    for (var j = 0; j < 6; j++) s += H[(uz >> (j * 4)) & 15];
    return s;
  }
  function chunkCoords(name) {
    var H = "0123456789ABCDEF", x = 0, z = 0;
    for (var i = 0; i < 6; i++) { x |= H.indexOf(name[i]) << (i * 4); z |= H.indexOf(name[6 + i]) << (i * 4); }
    return [x - 1900000, z - 1900000];
  }

  /* detect the format family of a level.dat root tag (for uploaded files) */
  function detectLevel(root) {
    var d = root.v.Data ? root.v.Data.v : {};
    if (d.DataVersion) { var dvn = num(d.DataVersion, 0); return dvn > 1343 ? "new" : "112"; }
    if (d.Player && d.Player.v.Inventory) {
      var inv = listOf(d.Player.v.Inventory);
      for (var i = 0; i < inv.length; i++) if (inv[i].v.id) return inv[i].v.id.t === 8 ? "188" : "152";
    }
    if (d.eaglerVersionSerial || d.BorderSize || d.GameRules && d.GameRules.v.doDaylightCycle) return "188";
    return "152";
  }

  g.WorldsCore = {
    nbtRead: nbtRead, nbtWrite: nbtWrite, N: N, num: num, sv: sv, listOf: listOf, clone: clone,
    gzip: gzip, gunzip: gunzip, maybeGunzip: maybeGunzip, inflate: inflate, isGzip: isGzip,
    Converter: Converter, mergeRaw: mergeRaw, VER: VER, COLORS: COLORS, MODB: MODB, MODI: MODI,
    readEpk: readEpk, writeEpk: writeEpk, readZip: readZip, writeZip: writeZip, readMca: readMca, writeMca: writeMca, anvilZip: anvilZip, chunkPath: chunkPath, chunkCoords: chunkCoords,
    detectLevel: detectLevel, legacyMap: legacyMap, crc32: crc32, jsonToPlain: jsonToPlain
  };
})(typeof self !== "undefined" ? self : this);
