/* m2-minigames: small self-contained games (Arcade Campus M2, ModAPI / EaglerForgeInjector 2.7.x, Eaglercraft 1.8.8)
 *   /parkour start | stop | remove | best   builds a 14-platform obstacle course in front of you (emerald start pad, gold finish),
 *                                          times your run, puts you back on the start when you fall
 *   /spleef-arena [size]                   builds a snow-floor spleef arena (glass walls, clay pit) 7-31 wide; /spleef-arena start gives
 *                                          you an iron shovel and teleports you onto it, /spleef-arena remove restores the terrain
 *   /arena build [size] | remove           stone-brick duel arena (walls, pillars, torches) 9-41 wide in front of you
 * Everything is placed 1500 blocks per tick in loaded chunks and can be removed again (original blocks are recorded in memory).
 * Server side only. Building needs cheats/op.
 */
(function M2MinigamesMod() {
  try {
    ModAPI.meta.title("Minigames");
    ModAPI.meta.version("1.0.0");
    ModAPI.meta.description("/parkour /spleef-arena /arena");
    ModAPI.meta.credits("By Arcade Campus");
  } catch (e) { }

  // ---- M2 common server runtime (runs ONLY inside the integrated-server worker; self-contained; idempotent) ----
function M2Common() {
  var G = globalThis;
  if (G.M2 && G.M2.ver >= 4) return;
  var H = ModAPI.hooks.methods;
  var M2 = G.M2 = G.M2 || {};
  M2.ver = 4;
  // ---------- version layer (EaglercraftX 1.8.8 vs the moddable Eaglercraft 1.12.2 build) ----------
  var V12 = M2.is12 = !!ModAPI.is_1_12;
  M2.N = {
    harvest: V12 ? "nmsm_PlayerInteractionManager_tryHarvestBlock" : "nmsm_ItemInWorldManager_tryHarvestBlock",
    chat: V12 ? "net.minecraft.util.text.TextComponentString" : "net.minecraft.util.ChatComponentText",
    blockPos: V12 ? "net.minecraft.util.math.BlockPos" : "net.minecraft.util.BlockPos",
    entWorld: V12 ? "$world" : "$worldObj",
    iimWorld: "$theWorld",
    attr: function (n) { // movementSpeed / maxHealth -> MOVEMENT_SPEED / MAX_HEALTH on 1.12
      var sv = ModAPI.reflect.getClassById("net.minecraft.entity.SharedMonsterAttributes").staticVariables;
      return V12 ? sv[n.replace(/([A-Z])/g, "_$1").toUpperCase()] : sv[n];
    }
  };
  M2.setFlySpeed = function (cap, v) { if (V12) cap.flySpeed = v; else cap.setFlySpeed(v); }; // setFlySpeed is stripped from the 1.12 build
  M2.invSlots = V12 ? 41 : 40; // 36 main + 4 armor (+ 1 off-hand on 1.12)
  var EMPTY_ = null;
  M2.EMPTY = function () { // what an empty inventory slot holds: null on 1.8, ItemStack.EMPTY on 1.12
    if (!V12) return null;
    if (!EMPTY_) EMPTY_ = ModAPI.reflect.getClassById("net.minecraft.item.ItemStack").staticVariables.field_190927_a;
    return EMPTY_;
  };
  M2.empty = function (st) { // true for null / ItemStack.EMPTY / 0-sized stacks
    if (!st) return true;
    var r = st.getRef ? st.getRef() : st;
    if (!r) return true;
    if (V12) { if (r === M2.EMPTY() || r.$stackSize <= 0 || r.$field_190928_g) return true; }
    return false;
  };
  M2.heldItem = function (p) { var st = null; try { st = p.inventory.getCurrentItem(); } catch (e) { } return M2.empty(st) ? null : st; };
  M2.biomeName = function (W, pos) {
    if (V12) { var b = W.getBiome(pos); return M2.js(b.getBiomeName()); }
    return M2.js(W.getBiomeGenForCoords(pos).biomeName);
  };
  M2.prefix = "\u00a7b[Arcade] \u00a7r";
  M2.onOther = M2.onOther || {}; // id -> fn(name, args, ev) called for commands that are not ours (vanilla /tp etc.)
  M2.cmds = M2.cmds || {};       // name -> {fn, player:bool, cheats:bool, owner}
  M2.ticks = M2.ticks || {};     // id -> fn
  M2.chain = M2.chain || {};     // hooked method -> {orig,list}
  M2.stores = M2.stores || {};
  M2.tickCount = M2.tickCount || 0;
  M2.errs = M2.errs || {};

  // ---------- string / reply ----------
  M2.js = function (s) { return ModAPI.util.ustr(s && s.getRef ? s.getRef() : s); };
  var CCT = null;
  M2.text = function (msg) {
    CCT = CCT || ModAPI.reflect.getClassById(M2.N.chat).constructors[0];
    return CCT(ModAPI.util.str(String(msg)));
  };
  M2.say = function (target, msg) { try { target.addChatMessage(M2.text(msg)); } catch (e) { console.error("[M2] say", e); } };
  M2.reply = function (sender, msg, bad) { M2.say(sender, M2.prefix + (bad ? "\u00a7c" : "\u00a7a") + msg); };
  M2.pname = function (p) { try { return M2.js(p.getName()); } catch (e) { return "?"; } };
  M2.log = function (a, b) { try { console.log("[M2]", a, b === undefined ? "" : b); } catch (e) { } };

  // ---------- players / world ----------
  M2.players = function () {
    var out = [];
    try {
      var l = (V12 ? ModAPI.server.playerList : ModAPI.server.serverConfigManager).playerEntityList;
      for (var i = 0, n = l.size(); i < n; i++) out.push(l.get(i));
    } catch (e) { }
    return out;
  };
  M2.worldOf = function (p) { return V12 ? p.getServerWorld() : p.getServerForPlayer(); };
  M2.worldKey = function () {
    try {
      var S = ModAPI.server, k = Object.keys(S).find(function (x) { return /worldName/.test(x); });
      var v = S[k]; var name = ModAPI.util.ustr(v && v.getRef ? v.getRef() : v);
      if (name) return name;
    } catch (e) { }
    return "world";
  };
  M2.allowed = function (sender) {
    try { var ok = sender.canCommandSenderUseCommand(2, ModAPI.util.str("")); return ok === undefined ? true : !!ok; } catch (e) { return true; }
  };
  M2.prop = function (obj, name) { return ModAPI.util.getNearestProperty(obj, name); };

  // ---------- blocks ----------
  var BPc = ModAPI.reflect.getClassById(M2.N.blockPos).constructors.find(function (x) { return x.length === 3; });
  M2.bp = function (x, y, z) { return BPc(x | 0, y | 0, z | 0); };
  M2.getState = function (W, x, y, z) { return W.getBlockState(M2.bp(x, y, z)); };
  M2.bid = function (st) { return ModAPI.util.getIdFromBlock(st.getBlock().getRef()); };
  M2.meta = function (st) { return st.getBlock().getMetaFromState(st.getRef()); };
  M2.idAt = function (W, x, y, z) { return M2.bid(M2.getState(W, x, y, z)); };
  M2.loaded = function (W, x, z) {
    try { return H.nmw_World_getChunkFromBlockCoordsIfLoaded(W.getRef(), M2.bp(x, 64, z)) != null; } catch (e) { return false; }
  };
  M2.mkState = function (id, meta) {
    var b = ModAPI.util.wrap(ModAPI.util.getBlockById(id));
    return meta ? b.getStateFromMeta(meta | 0) : b.getDefaultState();
  };
  M2.setState = function (W, x, y, z, stRef, flags) { return W.setBlockState(M2.bp(x, y, z), stRef, flags === undefined ? 2 : flags); };
  M2.nameToBlock = function (tok) { // "stone", "minecraft:stone", "stone:2", "35:14", "wool 14" -> {id, meta} | null
    tok = String(tok || "").toLowerCase().replace(/^minecraft:/, "");
    var meta = 0, m = tok.match(/^(.+?)[:#](\d+)$/);
    if (m) { tok = m[1]; meta = parseInt(m[2], 10); }
    if (meta < 0 || meta > 15) return null;
    var id = -1;
    if (/^\d+$/.test(tok)) id = parseInt(tok, 10);
    else {
      var b = null;
      try { b = ModAPI.blocks[tok]; } catch (e) { }
      if (!b) { var alias = { planks: "planks", wood: "planks", grassblock: "grass", dirt: "dirt", water: "water", lava: "lava" }; if (alias[tok]) try { b = ModAPI.blocks[alias[tok]]; } catch (e) { } }
      if (!b || !b.getRef) return null;
      id = ModAPI.util.getIdFromBlock(b.getRef());
    }
    if (!(id >= 0 && id < 256)) return null;
    try { var blk = ModAPI.util.getBlockById(id); if (!blk) return null; } catch (e) { return null; }
    return { id: id, meta: meta };
  };

  // ---------- items ----------
  var ISc = null;
  M2.stack = function (itemName, count, meta) {
    ISc = ISc || ModAPI.reflect.getClassById("net.minecraft.item.ItemStack").constructors; // index 5 = (Item, count, meta) on both versions
    var it = ModAPI.items[itemName];
    if (!it) { var b = ModAPI.blocks[itemName]; if (b) it = ModAPI.util.getItemFromBlock(b.getRef ? b.getRef() : b); }
    if (!it) return null;
    var ref = it.getRef ? it.getRef() : it;
    return ISc[5](ref, count || 1, meta || 0);
  };
  M2.give = function (p, stackRef) {
    var wst = ModAPI.util.wrap(stackRef);
    p.inventory.addItemStackToInventory(stackRef);
    if (wst.stackSize > 0 && !M2.empty(wst)) { try { p.entityDropItem(stackRef, 0.5); } catch (e) { } }
  };

  // ---------- commands ----------
  // M2.cmd(owner, name(s), {player:true, cheats:false, usage:"..."}, fn(sender, args, p))
  M2.cmd = function (owner, names, opts, fn) {
    (Array.isArray(names) ? names : [names]).forEach(function (n) { M2.cmds[n] = { fn: fn, opts: opts || {}, owner: owner }; });
  };
  if (!M2.cmdInstalled) {
    M2.cmdInstalled = true;
    ModAPI.addEventListener("processcommand", function (ev) {
      var raw = String(ev.command || "").trim();
      if (raw.charAt(0) === "/") raw = raw.slice(1);
      var parts = raw.split(/\s+/);
      var name = (parts.shift() || "").toLowerCase();
      var c = Object.prototype.hasOwnProperty.call(M2.cmds, name) ? M2.cmds[name] : null;
      if (!c) { for (var ok in M2.onOther) { try { M2.onOther[ok](name, parts, ev); } catch (e) { } } return; }
      if (c.opts.skip && c.opts.skip()) return; // let another mod / vanilla handle it
      ev.preventDefault = true;
      var sender = ev.sender;
      try {
        if (c.opts.cheats && !M2.allowed(sender)) return M2.reply(sender, "You do not have permission to use /" + name + " (cheats are off).", true);
        var p = null;
        if (c.opts.player !== false) {
          try { p = sender.getCommandSenderEntity(); } catch (e) { }
          if (!p || !p.getRef) return M2.reply(sender, "/" + name + " can only be used by a player.", true);
        }
        c.fn(sender, parts, p, name);
      } catch (e) {
        console.error("[M2] command /" + name + " failed", e);
        try { M2.reply(sender, "/" + name + " failed: " + (e && e.message), true); } catch (e2) { }
      }
    });
  }

  // ---------- ticks ----------
  M2.tick = function (id, fn) { M2.ticks[id] = fn; M2.errs[id] = 0; };
  if (!M2.tickInstalled) {
    M2.tickInstalled = true;
    ModAPI.addEventListener("tick", function () {
      if (ModAPI.util.isCritical()) return;
      M2.tickCount++;
      for (var id in M2.ticks) {
        if (M2.errs[id] > 20) continue;
        try { M2.ticks[id](M2.tickCount); } catch (e) { M2.errs[id]++; console.error("[M2] tick " + id, e); }
      }
    });
  }

  // ---------- method hook chain (several mods can hook the same method) ----------
  M2.around = function (name, id, fn) { // fn(call, args) ; call([newArgs]) runs the rest of the chain
    var c = M2.chain[name];
    if (!c) {
      var orig = H[name];
      if (typeof orig !== "function") { console.error("[M2] hook target missing: " + name); return false; }
      c = M2.chain[name] = { orig: orig, list: [] };
      H[name] = function () {
        var self = this, args = arguments, i = 0, list = c.list;
        if (ModAPI.util.isCritical()) return c.orig.apply(self, args);
        function next(a) {
          var cur = a || args;
          var h = list[i++];
          if (!h) return c.orig.apply(self, cur);
          return h.fn(function (b) { return next(b || cur); }, cur);
        }
        return next();
      };
    }
    var ex = c.list.findIndex(function (h) { return h.id === id; });
    if (ex >= 0) c.list[ex].fn = fn; else c.list.push({ id: id, fn: fn });
    return true;
  };

  // ---------- persistence: IndexedDB inside the worker, per world, memory cache ----------
  var DB = "arcade_m2", STORE = "kv";
  function idb(cb) {
    try {
      var req = indexedDB.open(DB, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
      req.onsuccess = function () { try { cb(req.result); } catch (e) { console.error("[M2] idb", e); } };
      req.onerror = function () { console.warn("[M2] indexedDB unavailable, data will not persist"); };
    } catch (e) { console.warn("[M2] indexedDB unavailable"); }
  }
  // M2.store("warps", {warps:{}}) -> {data, save(), ready}; data is merged with defaults once loaded from IDB
  M2.store = function (id, defaults) {
    var key = M2.worldKey() + "|" + id;
    var s = M2.stores[key];
    if (s) return s;
    s = M2.stores[key] = { key: key, data: JSON.parse(JSON.stringify(defaults || {})), ready: false, dirty: false, saving: false };
    s.save = function () { s.dirty = true; };
    s.flush = function () {
      if (!s.dirty || !s.ready) return; s.dirty = false;
      var snap = JSON.stringify(s.data);
      idb(function (db) { db.transaction(STORE, "readwrite").objectStore(STORE).put(snap, key); });
    };
    idb(function (db) {
      var r = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
      r.onsuccess = function () {
        if (r.result) { try { var d = JSON.parse(r.result); for (var k in d) s.data[k] = d[k]; } catch (e) { } }
        s.ready = true;
      };
      r.onerror = function () { s.ready = true; };
    });
    return s;
  };
  M2.tick("m2:storeflush", function (t) {
    if (t % 40 !== 0) return;
    for (var k in M2.stores) M2.stores[k].flush();
  });

  // ---------- batched block-change jobs (never touches more than `budget` blocks per tick) ----------
  // job: {W (wrapped world), list: [{x,y,z,id,meta} or {x,y,z,st:wrappedRef}], i, onDone(job), undo:[...]}
  M2.jobs = M2.jobs || [];
  M2.budget = 1500;
  M2.queueSet = function (job) { job.i = 0; job.undo = job.record ? [] : null; M2.jobs.push(job); return job; };
  M2.tick("m2:jobs", function () {
    if (!M2.jobs.length) return;
    var left = M2.budget;
    while (left > 0 && M2.jobs.length) {
      var j = M2.jobs[0];
      var cache = {}, chunkOk = {};
      while (j.i < j.list.length && left > 0) {
        var e = j.list[j.i++]; left--;
        try {
          var ck = (e.x >> 4) + "," + (e.z >> 4), ok = chunkOk[ck];
          if (ok === undefined) ok = chunkOk[ck] = M2.loaded(j.W, e.x, e.z);
          if (!ok) { j.skipped = (j.skipped || 0) + 1; continue; }
          if (j.filter && !j.filter(e, j)) continue;
          if (j.undo) { var os = M2.getState(j.W, e.x, e.y, e.z); j.undo.push({ x: e.x, y: e.y, z: e.z, st: os.getRef() }); }
          var key = e.id + ":" + e.meta;
          var st = e.st || cache[key] || (cache[key] = M2.mkState(e.id, e.meta).getRef());
          M2.setState(j.W, e.x, e.y, e.z, st, 2);
          j.changed = (j.changed || 0) + 1;
        } catch (err) { console.error("[M2] job set", err); }
      }
      if (j.i >= j.list.length) { M2.jobs.shift(); try { if (j.onDone) j.onDone(j); } catch (e3) { console.error("[M2] job done", e3); } }
    }
  });

  // ---------- chain-breaking jobs (veinminer / timber): harvest via the vanilla path so tools wear and drops spawn ----------
  M2.breaking = false;     // true while we harvest on behalf of a job (so our own hook ignores it)
  M2.breakJobs = M2.breakJobs || [];
  M2.breakPerTick = 6;
  M2.queueBreak = function (job) { job.i = 0; M2.breakJobs.push(job); };
  M2.tick("m2:breakjobs", function () {
    if (!M2.breakJobs.length) return;
    var left = M2.breakPerTick;
    while (left > 0 && M2.breakJobs.length) {
      var j = M2.breakJobs[0], stop = false;
      while (j.i < j.list.length && left > 0) {
        var e = j.list[j.i++]; left--;
        try {
          if (!M2.loaded(j.W, e.x, e.z)) continue;
          var st = M2.getState(j.W, e.x, e.y, e.z);
          if (M2.bid(st) !== e.id) continue;
          if (j.ok && !j.ok(j)) { stop = true; break; }
          M2.breaking = true;
          try {
            if (e.destroy) H.nmw_World_destroyBlock(j.W.getRef(), M2.bp(e.x, e.y, e.z), 1);
            else { H[M2.N.harvest](j.iim, M2.bp(e.x, e.y, e.z)); }
            j.broken = (j.broken || 0) + 1;
          } finally { M2.breaking = false; }
        } catch (err) { M2.breaking = false; console.error("[M2] break job", err); stop = true; break; }
      }
      if (stop || j.i >= j.list.length) { M2.breakJobs.shift(); try { if (j.onDone) j.onDone(j); } catch (e3) { console.error("[M2] break done", e3); } }
    }
  });
  // 26-neighbour flood fill over blocks accepted by match(id) (loaded chunks only), capped
  M2.flood = function (W, x0, y0, z0, match, cap, maxDist) {
    var seen = {}, out = [], q = [[x0, y0, z0]];
    seen[x0 + "," + y0 + "," + z0] = 1;
    while (q.length && out.length < cap) {
      var c = q.shift();
      for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) for (var dz = -1; dz <= 1; dz++) {
        if (!dx && !dy && !dz) continue;
        var x = c[0] + dx, y = c[1] + dy, z = c[2] + dz;
        if (y < 1 || y > 255) continue;
        if (maxDist && (Math.abs(x - x0) > maxDist || Math.abs(z - z0) > maxDist || Math.abs(y - y0) > maxDist)) continue;
        var k = x + "," + y + "," + z;
        if (seen[k]) continue; seen[k] = 1;
        if (!M2.loaded(W, x, z)) continue;
        var id = M2.idAt(W, x, y, z);
        if (match(id)) { out.push({ x: x, y: y, z: z, id: id }); q.push([x, y, z]); if (out.length >= cap) return out; }
      }
    }
    return out;
  };

  // teleport + "back" bookkeeping
  M2.lastPos = M2.lastPos || {};
  M2.rememberBack = function (p) {
    try { M2.lastPos[M2.pname(p)] = { x: p.posX, y: p.posY, z: p.posZ, yaw: p.rotationYaw, pitch: p.rotationPitch, dim: p.dimension }; } catch (e) { }
  };
  M2.teleport = function (p, x, y, z) { M2.rememberBack(p); p.setPositionAndUpdate(x, y, z); };
  // find a standing spot (feet y) near (x,z): 2 free blocks above a solid block, scanning down from startY
  var NOSOLID = { 0: 1, 8: 1, 9: 1, 10: 1, 11: 1, 31: 1, 32: 1, 37: 1, 38: 1, 39: 1, 40: 1, 50: 1, 51: 1, 55: 1, 59: 1, 78: 1, 106: 1, 175: 1, 18: 0 };
  M2.safeY = function (W, x, z, startY) {
    if (!M2.loaded(W, x, z)) return null;
    for (var y = Math.min(250, startY); y >= 2; y--) {
      var a = M2.idAt(W, x, y, z), b = M2.idAt(W, x, y + 1, z), g = M2.idAt(W, x, y - 1, z);
      if ((a === 0 || NOSOLID[a] === 1 && a !== 10 && a !== 11 && a !== 8 && a !== 9) && (b === 0 || NOSOLID[b] === 1 && b !== 10 && b !== 11) && !NOSOLID[g] && g !== 18) return y;
    }
    return null;
  };
  M2.fmtTime = function (sec) {
    sec = Math.max(0, Math.round(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + "h " : "") + (m ? m + "m " : "") + (h ? "" : s + "s");
  };
  M2.log("common runtime v" + M2.ver + " installed");
}


  /*@@SERVER_BEGIN*/
  function Server() {
    var G = globalThis, M2 = G.M2, ID = "minigames";
    var S = M2.store(ID, { best: {} });
    var builds = {}; // kind:name -> {W, undo, info}
    var runs = {};   // name -> {t0, falls, course}
    function dirOf(p) { // dominant horizontal axis of the look direction
      var yaw = ((p.rotationYaw % 360) + 360) % 360;
      if (yaw >= 45 && yaw < 135) return { x: -1, z: 0 };   // west
      if (yaw >= 135 && yaw < 225) return { x: 0, z: -1 };  // north
      if (yaw >= 225 && yaw < 315) return { x: 1, z: 0 };   // east
      return { x: 0, z: 1 };                                 // south
    }
    function box(list, x0, y0, z0, x1, y1, z1, id, meta) {
      for (var y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) for (var x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) for (var z = Math.min(z0, z1); z <= Math.max(z0, z1); z++)
        if (y >= 1 && y <= 255) list.push({ x: x, y: y, z: z, id: id, meta: meta || 0 });
    }
    function build(kind, sender, p, list, info, done) {
      if (M2.jobs.length) return M2.reply(sender, "Another block job is still running, wait a moment.", true);
      var W = M2.worldOf(p), key = kind + ":" + M2.pname(p);
      var job = M2.queueSet({ W: W, list: list, record: true });
      job.onDone = function (j) {
        builds[key] = { W: W, undo: j.undo, info: info };
        M2.reply(sender, kind + " built (" + (j.changed || 0) + " blocks" + (j.skipped ? ", " + j.skipped + " skipped: unloaded chunk" : "") + "). /" + (kind === "parkour" ? "parkour" : kind === "spleef" ? "spleef-arena" : "arena") + " remove restores the terrain.");
        if (done) done(info);
      };
      M2.reply(sender, "Building " + kind + " (" + list.length + " blocks)...");
    }
    function remove(kind, sender, p) {
      var key = kind + ":" + M2.pname(p), b = builds[key];
      if (!b) return M2.reply(sender, "No " + kind + " built in this session (undo data is kept in memory only).", true);
      if (M2.jobs.length) return M2.reply(sender, "Another block job is still running, wait a moment.", true);
      var list = b.undo.slice().reverse(); delete builds[key]; delete runs[M2.pname(p)];
      var job = M2.queueSet({ W: b.W, list: list });
      job.onDone = function (j) { M2.reply(sender, kind + " removed (" + (j.changed || 0) + " blocks restored)."); };
    }
    // ---------- parkour ----------
    var PL = [[35, 14], [35, 4], [35, 11], [35, 5], [35, 1], [35, 9]]; // wool colours: red, yellow, blue, lime, orange, cyan
    var GAPS = [1, 1, 2, 1, 2, 2, 1, 2, 2, 2, 1, 2, 3, 2], DYS = [0, 0, 0, 1, 0, -1, 0, 1, 0, 0, -1, 0, 0, 0], SIDES = [0, 0, 1, 1, 0, -1, -1, 0, 1, 0, 0, -1, 0, 0];
    function makeCourse(p) {
      var d = dirOf(p), px = Math.floor(p.posX), pz = Math.floor(p.posZ), y0 = Math.floor(p.posY) - 1, side = { x: -d.z, z: d.x }, list = [];
      function cell(f, s) { return { x: px + d.x * f + side.x * s, z: pz + d.z * f + side.z * s }; }
      function pad(f, s, h, len, id, meta) {
        for (var i = 0; i < len; i++) for (var j = 0; j < len; j++) {
          var c = cell(f + i, s + j);
          box(list, c.x, h + 1, c.z, c.x, h + 4, c.z, 0, 0);       // free head room
          list.push({ x: c.x, y: h, z: c.z, id: id, meta: meta || 0 });
        }
        var c0 = cell(f, s), c1 = cell(f + len - 1, s + len - 1);
        return { x: (c0.x + c1.x) / 2 + 0.5, y: h, z: (c0.z + c1.z) / 2 + 0.5 };
      }
      var f = 3, s = 0, h = y0, minY = y0;
      var start = pad(f, s, h, 2, 133, 0), len = 2;
      for (var i = 0; i < GAPS.length; i++) {
        f += len + GAPS[i]; s = SIDES[i]; h += DYS[i]; minY = Math.min(minY, h); len = i < 6 ? 2 : 1;
        var c = PL[i % PL.length];
        pad(f, s, h, len, c[0], c[1]);
      }
      f += len + 2; s = 0;
      var fin = pad(f, s, h, 2, 41, 0);
      return { list: list, start: { x: start.x, y: y0 + 1, z: start.z }, finish: { x: fin.x - 0.5, y: h, z: fin.z - 0.5 }, minY: minY, pads: GAPS.length + 2 };
    }
    var O = { player: true, cheats: true };
    M2.cmd(ID, "parkour", O, function (sender, a, p) {
      var sub = (a[0] || "").toLowerCase(), name = M2.pname(p), key = "parkour:" + name;
      if (sub === "best") { var b = S.data.best[name]; return M2.reply(sender, b ? "Your best parkour time: " + b.toFixed(1) + " s" : "No finished run yet."); }
      if (sub === "remove") return remove("parkour", sender, p);
      if (sub === "stop") { delete runs[name]; return M2.reply(sender, "Parkour run stopped."); }
      if (sub !== "start") return M2.reply(sender, "Usage: /parkour start | stop | remove | best", true);
      var B = builds[key];
      if (B) { runs[name] = { t0: M2.tickCount, falls: 0, course: B.info }; M2.teleport(p, B.info.start.x, B.info.start.y, B.info.start.z); return M2.reply(sender, "Run started on your existing course. Reach the gold block! Falls reset you to the start."); }
      var course = makeCourse(p);
      build("parkour", sender, p, course.list, course, function (info) {
        runs[name] = { t0: M2.tickCount, falls: 0, course: info };
        M2.teleport(p, info.start.x, info.start.y, info.start.z);
        M2.reply(sender, "Run started: " + info.pads + " platforms, finish is the gold block " + Math.round(Math.abs(info.finish.x - info.start.x) + Math.abs(info.finish.z - info.start.z)) + " blocks away.");
      });
    });
    M2.tick(ID, function (t) {
      if (t % 4) return;
      var ps = M2.players();
      for (var i = 0; i < ps.length; i++) {
        var p = ps[i], name = M2.pname(p), r = runs[name];
        if (!r) continue;
        var c = r.course;
        if (c.kind === "spleef") {
          if (p.posY < c.floorY - 1.5 && p.getHealth() > 0) { M2.say(p, M2.prefix + "\u00a7cYou fell - eliminated after " + ((M2.tickCount - r.t0) / 20).toFixed(1) + " s!"); delete runs[name]; }
          continue;
        }
        if (p.posY < c.minY - 6) {
          r.falls++; p.fallDistance = 0; p.setPositionAndUpdate(c.start.x, c.start.y, c.start.z);
          M2.say(p, M2.prefix + "\u00a7eYou fell! Back to the start (falls: " + r.falls + ").");
          continue;
        }
        var f = c.finish;
        if (Math.abs(p.posX - (f.x + 0.5)) < 1.6 && Math.abs(p.posZ - (f.z + 0.5)) < 1.6 && p.posY >= f.y + 0.9 && p.posY < f.y + 2.5) {
          var secs = (M2.tickCount - r.t0) / 20, best = S.data.best[name];
          delete runs[name];
          M2.say(p, M2.prefix + "\u00a76Finished! \u00a7a" + secs.toFixed(1) + " s, " + r.falls + " falls." + (!best || secs < best ? " \u00a7eNew best!" : ""));
          if (!best || secs < best) { S.data.best[name] = secs; S.save(); }
        }
      }
    });
    // ---------- spleef ----------
    M2.cmd(ID, ["spleef-arena", "spleef"], O, function (sender, a, p) {
      var sub = (a[0] || "").toLowerCase(), name = M2.pname(p), key = "spleef:" + name;
      if (sub === "remove") return remove("spleef", sender, p);
      if (sub === "start") {
        var B = builds[key]; if (!B) return M2.reply(sender, "Build an arena first: /spleef-arena [size].", true);
        p.inventory.addItemStackToInventory(M2.stack("iron_shovel", 1, 0));
        runs[name] = { t0: M2.tickCount, course: B.info };
        M2.teleport(p, B.info.cx + 0.5, B.info.floorY + 1, B.info.cz + 0.5);
        return M2.reply(sender, "Spleef started - break the snow under your opponents; don't fall into the clay pit!");
      }
      var size = a[0] ? parseInt(a[0], 10) : 15;
      if (!(size >= 7 && size <= 31)) return M2.reply(sender, "Usage: /spleef-arena [size 7-31] | start | remove", true);
      var d = dirOf(p), half = (size - 1) >> 1, cx = Math.floor(p.posX) + d.x * (half + 3), cz = Math.floor(p.posZ) + d.z * (half + 3), fy = Math.floor(p.posY) - 1;
      var x0 = cx - half, x1 = cx + half, z0 = cz - half, z1 = cz + half, list = [];
      box(list, x0 - 1, fy + 1, z0 - 1, x1 + 1, fy + 6, z1 + 1, 0, 0);          // clear air
      box(list, x0 - 1, fy - 5, z0 - 1, x1 + 1, fy - 5, z1 + 1, 82, 0);          // clay pit bottom
      box(list, x0 - 1, fy - 4, z0 - 1, x1 + 1, fy - 1, z1 + 1, 0, 0);           // hollow under the floor
      box(list, x0, fy, z0, x1, fy, z1, 80, 0);                                   // snow floor
      box(list, x0 - 1, fy - 4, z0 - 1, x1 + 1, fy + 4, z0 - 1, 20, 0);          // glass walls
      box(list, x0 - 1, fy - 4, z1 + 1, x1 + 1, fy + 4, z1 + 1, 20, 0);
      box(list, x0 - 1, fy - 4, z0 - 1, x0 - 1, fy + 4, z1 + 1, 20, 0);
      box(list, x1 + 1, fy - 4, z0 - 1, x1 + 1, fy + 4, z1 + 1, 20, 0);
      [[x0 - 1, z0 - 1], [x1 + 1, z0 - 1], [x0 - 1, z1 + 1], [x1 + 1, z1 + 1]].forEach(function (c) { box(list, c[0], fy + 5, c[1], c[0], fy + 5, c[1], 89, 0); });
      build("spleef", sender, p, list, { kind: "spleef", cx: cx, cz: cz, floorY: fy, size: size }, function () { M2.reply(sender, "Use /spleef-arena start to play."); });
    });
    // ---------- generic duel arena ----------
    M2.cmd(ID, "arena", O, function (sender, a, p) {
      var sub = (a[0] || "").toLowerCase();
      if (sub === "remove") return remove("arena", sender, p);
      if (sub !== "build") return M2.reply(sender, "Usage: /arena build [size 9-41] | remove", true);
      var size = a[1] ? parseInt(a[1], 10) : 21;
      if (!(size >= 9 && size <= 41)) return M2.reply(sender, "Arena size must be 9-41.", true);
      var d = dirOf(p), half = (size - 1) >> 1, cx = Math.floor(p.posX) + d.x * (half + 3), cz = Math.floor(p.posZ) + d.z * (half + 3), fy = Math.floor(p.posY) - 1;
      var x0 = cx - half, x1 = cx + half, z0 = cz - half, z1 = cz + half, list = [];
      box(list, x0 - 1, fy + 1, z0 - 1, x1 + 1, fy + 8, z1 + 1, 0, 0);
      box(list, x0 - 1, fy - 1, z0 - 1, x1 + 1, fy - 1, z1 + 1, 98, 0);           // foundation
      box(list, x0, fy, z0, x1, fy, z1, 98, 3);                                    // chiselled floor
      for (var x = x0; x <= x1; x++) for (var z = z0; z <= z1; z++) if (((x + z) & 1) === 0 && ((x - cx) % 4 !== 0 || (z - cz) % 4 !== 0)) list.push({ x: x, y: fy, z: z, id: 98, meta: 0 });
      box(list, x0 - 1, fy, z0 - 1, x1 + 1, fy + 4, z0 - 1, 98, 0);               // walls
      box(list, x0 - 1, fy, z1 + 1, x1 + 1, fy + 4, z1 + 1, 98, 0);
      box(list, x0 - 1, fy, z0 - 1, x0 - 1, fy + 4, z1 + 1, 98, 0);
      box(list, x1 + 1, fy, z0 - 1, x1 + 1, fy + 4, z1 + 1, 98, 0);
      box(list, x0 - 1, fy + 5, z0 - 1, x1 + 1, fy + 5, z0 - 1, 44, 5);           // wall cap (stone brick slab)
      box(list, x0 - 1, fy + 5, z1 + 1, x1 + 1, fy + 5, z1 + 1, 44, 5);
      box(list, x0 - 1, fy + 5, z0 - 1, x0 - 1, fy + 5, z1 + 1, 44, 5);
      box(list, x1 + 1, fy + 5, z0 - 1, x1 + 1, fy + 5, z1 + 1, 44, 5);
      [[cx - 4, cz - 4], [cx + 4, cz - 4], [cx - 4, cz + 4], [cx + 4, cz + 4]].forEach(function (c) { if (Math.abs(c[0] - cx) < half && Math.abs(c[1] - cz) < half) { box(list, c[0], fy + 1, c[1], c[0], fy + 3, c[1], 98, 1); list.push({ x: c[0], y: fy + 4, z: c[1], id: 89, meta: 0 }); } });
      [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].forEach(function (c) { list.push({ x: c[0], y: fy + 1, z: c[1], id: 89, meta: 0 }); });
      build("arena", sender, p, list, { cx: cx, cz: cz, floorY: fy, size: size }, function (info) { M2.reply(sender, "Arena centre: " + info.cx + " " + (info.floorY + 1) + " " + info.cz); });
    });
    M2.log("minigames installed");
  }
  /*@@SERVER_END*/

  try { ModAPI.dedicatedServer.appendCode(M2Common); ModAPI.dedicatedServer.appendCode(Server); } catch (e) { console.error("[m2-minigames] install failed", e); }
})();
