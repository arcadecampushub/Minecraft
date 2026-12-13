/* m2-teleport: Teleport helpers (Arcade Campus M2, ModAPI / EaglerForgeInjector 2.7.x, Eaglercraft 1.8.8)
 *   /top                  teleport to the highest free spot above you (stand on the surface / on top of trees)
 *   /jump                 teleport to the block you are looking at (max 120 blocks), standing on top of it
 *   /bed  (alias /tphere) teleport to your bed (or the world spawn if you have none)
 *   /compass-target <x y z | here | clear>   client HUD line pointing to a target (distance + bearing)
 * Plain /tp <x y z> is vanilla (needs cheats) and is remembered for /back from the Warps mod. Server commands need cheats/op.
 */
(function M2TeleportMod() {
  try {
    ModAPI.meta.title("Teleports");
    ModAPI.meta.version("1.0.0");
    ModAPI.meta.description("/top /jump /bed /compass-target");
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
    var G = globalThis, M2 = G.M2, ID = "teleport";
    var PASS = { 0: 1, 31: 1, 32: 1, 37: 1, 38: 1, 39: 1, 40: 1, 50: 1, 51: 1, 55: 1, 59: 1, 63: 1, 68: 1, 78: 1, 106: 1, 175: 1, 8: 1, 9: 1, 65: 1, 66: 1 };
    var LIQ = { 8: 1, 9: 1, 10: 1, 11: 1 };
    var O = { player: true, cheats: true };
    M2.cmd(ID, "top", O, function (sender, a, p) {
      var W = M2.worldOf(p), x = Math.floor(p.posX), z = Math.floor(p.posZ);
      if (!M2.loaded(W, x, z)) return M2.reply(sender, "That chunk is not loaded.", true);
      for (var y = 255; y >= 1; y--) {
        var id = M2.idAt(W, x, y, z);
        if (PASS[id] && !LIQ[id]) continue;
        if (id === 10 || id === 11) return M2.reply(sender, "The surface above you is lava - refusing.", true);
        if (LIQ[id] && y + 1 > 255) break;
        var ty = y + 1;
        if (ty <= Math.floor(p.posY) && Math.abs(ty - p.posY) < 1.5) return M2.reply(sender, "You are already at the top.");
        M2.teleport(p, x + 0.5, ty, z + 0.5);
        return M2.reply(sender, "Teleported to the top: " + x + " " + ty + " " + z);
      }
      M2.reply(sender, "Nothing solid above or below you.", true);
    });
    M2.cmd(ID, "jump", O, function (sender, a, p) {
      var W = M2.worldOf(p), yaw = p.rotationYaw * Math.PI / 180, pit = p.rotationPitch * Math.PI / 180;
      var dx = -Math.sin(yaw) * Math.cos(pit), dy = -Math.sin(pit), dz = Math.cos(yaw) * Math.cos(pit);
      var ex = p.posX, ey = p.posY + 1.62, ez = p.posZ, hit = null, last = null;
      for (var d = 0.5; d <= 120; d += 0.25) {
        var x = Math.floor(ex + dx * d), y = Math.floor(ey + dy * d), z = Math.floor(ez + dz * d);
        if (y < 1 || y > 255) break;
        if (last && last.x === x && last.y === y && last.z === z) continue;
        last = { x: x, y: y, z: z };
        if (!M2.loaded(W, x, z)) break;
        var id = M2.idAt(W, x, y, z);
        if (!PASS[id]) { hit = { x: x, y: y, z: z }; break; }
      }
      if (!hit) return M2.reply(sender, "No block in sight (within 120 blocks).", true);
      for (var up = 1; up <= 4; up++) {
        if (PASS[M2.idAt(W, hit.x, hit.y + up, hit.z)] && !LIQ[M2.idAt(W, hit.x, hit.y + up, hit.z)] && PASS[M2.idAt(W, hit.x, hit.y + up + 1, hit.z)]) {
          M2.teleport(p, hit.x + 0.5, hit.y + up, hit.z + 0.5);
          return M2.reply(sender, "Jumped to " + hit.x + " " + (hit.y + up) + " " + hit.z + ".");
        }
      }
      M2.reply(sender, "No free standing spot on top of the block you are looking at.", true);
    });
    M2.cmd(ID, ["bed", "tphere"], O, function (sender, a, p) {
      var W = M2.worldOf(p), raw = p.getRef(), bed = null;
      try { var k = M2.prop(raw, "$spawnChunk"); bed = raw[k]; } catch (e) { }
      if (bed) {
        var b = ModAPI.util.wrap(bed), bx = b.getX(), by = b.getY(), bz = b.getZ();
        var sy = M2.safeY(W, bx, bz, by + 3);
        M2.teleport(p, bx + 0.5, sy === null ? by + 1 : sy, bz + 0.5);
        return M2.reply(sender, "Teleported to your bed (" + bx + " " + by + " " + bz + ").");
      }
      var sp = W.getSpawnPoint(), sx = sp.getX(), sz = sp.getZ(), s2 = M2.safeY(W, sx, sz, sp.getY() + 6);
      M2.teleport(p, sx + 0.5, s2 === null ? sp.getY() + 0.5 : s2, sz + 0.5);
      M2.reply(sender, "You have no bed - teleported to the world spawn instead.");
    });
    M2.log("teleport installed");
  }
  /*@@SERVER_END*/

  // ---------------- client: /compass-target ----------------
  (function Client() {
    var target = null, KEY = "m2.compass";
    function wkey() { try { return KEY + "." + ModAPI.util.ustr(ModAPI.mc.theWorld.getWorldInfo().getWorldName()); } catch (e) { return KEY; } }
    function say(msg) { try { ModAPI.displayToChat({ msg: "\u00a7b[Compass] \u00a7r" + msg }); } catch (e) { try { ModAPI.displayToChat("\u00a7b[Compass] \u00a7r" + msg); } catch (e2) { } } }
    var loadedFor = null;
    function load() { var k = wkey(); if (k === loadedFor) return; loadedFor = k; try { target = JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { target = null; } }
    function save() { try { if (target) localStorage.setItem(wkey(), JSON.stringify(target)); else localStorage.removeItem(wkey()); } catch (e) { } }
    ModAPI.addEventListener("sendchatmessage", function (ev) {
      try {
        var raw = String(ev.message || "").trim();
        var m = raw.toLowerCase();
        if (m !== "/compass-target" && m.indexOf("/compass-target ") !== 0 && m !== "/compasstarget" && m.indexOf("/compasstarget ") !== 0) return;
        ev.preventDefault = true; load();
        var a = raw.split(/\s+/).slice(1), p = ModAPI.mc.thePlayer;
        if (a[0] && a[0].toLowerCase() === "clear") { target = null; save(); return say("Target cleared."); }
        if (a[0] && a[0].toLowerCase() === "here") { target = { x: Math.floor(p.posX), y: Math.floor(p.posY), z: Math.floor(p.posZ) }; save(); return say("Target set to your position " + target.x + " " + target.y + " " + target.z); }
        if (a.length >= 3) {
          var x = parseFloat(a[0]), y = parseFloat(a[1]), z = parseFloat(a[2]);
          if (isNaN(x) || isNaN(y) || isNaN(z)) return say("\u00a7cUsage: /compass-target <x y z> | here | clear");
          target = { x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) }; save(); return say("Target set to " + target.x + " " + target.y + " " + target.z);
        }
        if (target) say("Current target: " + target.x + " " + target.y + " " + target.z + "  (/compass-target <x y z> | here | clear)");
        else say("No target. Usage: /compass-target <x y z> | here | clear");
      } catch (e) { console.error("[m2-teleport] compass cmd", e); }
    });
    function line() {
      var p = ModAPI.mc.thePlayer; if (!target) return null;
      var dx = target.x + 0.5 - p.posX, dz = target.z + 0.5 - p.posZ, dy = target.y - p.posY;
      var dist = Math.sqrt(dx * dx + dz * dz), brg = Math.atan2(-dx, dz) * 180 / Math.PI; // yaw that faces the target
      var rel = ((brg - p.rotationYaw) % 360 + 540) % 360 - 180; // -180..180, + = right
      var side = Math.abs(rel) < 10 ? "\u00a7aahead" : (Math.abs(rel) > 170 ? "\u00a7cbehind" : (rel > 0 ? "\u00a7e" + Math.round(rel) + "\u00b0 right" : "\u00a7e" + Math.round(-rel) + "\u00b0 left"));
      return "\u00a77Target \u00a7f" + target.x + " " + target.y + " " + target.z + " \u00a77- \u00a7f" + Math.round(dist) + "m \u00a77(" + (dy >= 0 ? "+" : "") + Math.round(dy) + "y) " + side;
    }
    try {
      var name = ModAPI.util.getMethodFromPackage("net.minecraft.client.gui.GuiIngame", "renderGameOverlay");
      var orig = ModAPI.hooks.methods[name];
      if (typeof orig !== "function") throw new Error("renderGameOverlay not found");
      ModAPI.hooks.methods[name] = function () {
        var r = orig.apply(this, arguments);
        if (ModAPI.util.isCritical()) return r;
        try {
          var mc = ModAPI.mc;
          if (mc.thePlayer && mc.theWorld && mc.gameSettings.showDebugInfo === 0) {
            load();
            var l = target && line();
            if (l) mc.fontRendererObj.drawStringWithShadow(ModAPI.util.str(l), 4, 122, 0xFFFFFF);
          }
        } catch (e) { }
        return r;
      };
    } catch (e) { console.error("[m2-teleport] hud hook failed", e); }
  })();

  try { ModAPI.dedicatedServer.appendCode(M2Common); ModAPI.dedicatedServer.appendCode(Server); } catch (e) { console.error("[m2-teleport] install failed", e); }
})();
