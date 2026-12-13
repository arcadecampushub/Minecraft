/* m2-worldtools: WorldEdit-lite (Arcade Campus M2, ModAPI / EaglerForgeInjector 2.7.x, Eaglercraft 1.8.8)
 *   /pos1 [x y z]  /pos2 [x y z]      select corners (default: the block you stand in)
 *   /set <block>                      fill the selection            /replace <from> <to>   replace one block type
 *   /sphere <block> <radius> [hollow] sphere centred on you (radius <= 20)
 *   /copy  /paste                     copy the selection (relative to you) / paste it at your feet
 *   /undo                             undo the last /set /replace /sphere /paste (single level)
 *   /clearitems  /mobclear [all]      remove dropped items / hostile mobs (all = every non-tamed, non-named living thing)
 *   /wehelp
 * Blocks: name, minecraft:name, id, or name:meta (e.g. stone, planks:2, wool:14, 35:5). Needs cheats/op.
 * Safety: selection capped at 50000 blocks, blocks are changed 1500/tick (never one big loop), only loaded chunks, no block-entity contents.
 */
(function M2WorldToolsMod() {
  try {
    ModAPI.meta.title("WorldEdit-lite");
    ModAPI.meta.version("1.0.0");
    ModAPI.meta.description("/pos1 /pos2 /set /replace /sphere /copy /paste /undo /clearitems /mobclear");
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
    var G = globalThis, M2 = G.M2, ID = "worldtools", CAP = 50000;
    var sel = {}, clip = {}, lastUndo = {};
    function name(p) { return M2.pname(p); }
    function reg(sender, p) {
      var s = sel[name(p)];
      if (!s || !s.a || !s.b) { M2.reply(sender, "Select two corners first: /pos1 and /pos2.", true); return null; }
      var r = { x0: Math.min(s.a[0], s.b[0]), x1: Math.max(s.a[0], s.b[0]), y0: Math.max(1, Math.min(s.a[1], s.b[1])), y1: Math.min(255, Math.max(s.a[1], s.b[1])), z0: Math.min(s.a[2], s.b[2]), z1: Math.max(s.a[2], s.b[2]) };
      r.n = (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1) * (r.z1 - r.z0 + 1);
      if (r.n > CAP) { M2.reply(sender, "Selection is " + r.n + " blocks; the limit is " + CAP + ".", true); return null; }
      return r;
    }
    function busy(sender) { if (M2.jobs.length) { M2.reply(sender, "Another block job is still running, wait a moment.", true); return true; } return false; }
    function block(sender, tok) {
      var b = M2.nameToBlock(tok);
      if (!b) M2.reply(sender, "Unknown block '" + tok + "'. Use a name (stone), name:meta (wool:14) or an id.", true);
      return b;
    }
    function feet(p) { return [Math.floor(p.posX), Math.floor(p.posY), Math.floor(p.posZ)]; }
    function run(sender, p, W, list, label, opts) {
      opts = opts || {};
      var uname = name(p);
      var job = M2.queueSet({ W: W, list: list, record: true, filter: opts.filter });
      job.onDone = function (j) {
        lastUndo[uname] = { W: W, list: j.undo };
        M2.reply(sender, label + ": " + (j.changed || 0) + " blocks changed" + (j.skipped ? " (" + j.skipped + " skipped: chunk not loaded)" : "") + ". /undo to revert.");
      };
      M2.reply(sender, label + ": working on " + list.length + " blocks...");
    }
    function pos(n) {
      return function (sender, a, p) {
        var c = feet(p);
        if (a.length >= 3) { c = [parseInt(a[0], 10), parseInt(a[1], 10), parseInt(a[2], 10)]; if (c.some(isNaN)) return M2.reply(sender, "Usage: /pos" + n + " [x y z]", true); }
        var s = sel[name(p)] || (sel[name(p)] = {});
        s[n === 1 ? "a" : "b"] = c;
        var extra = s.a && s.b ? " (" + ((Math.abs(s.a[0] - s.b[0]) + 1) * (Math.abs(s.a[1] - s.b[1]) + 1) * (Math.abs(s.a[2] - s.b[2]) + 1)) + " blocks selected)" : "";
        M2.reply(sender, "Position " + n + " set to " + c.join(", ") + extra);
      };
    }
    var O = { player: true, cheats: true };
    M2.cmd(ID, "pos1", O, pos(1));
    M2.cmd(ID, "pos2", O, pos(2));
    M2.cmd(ID, "set", O, function (sender, a, p) {
      if (!a[0]) return M2.reply(sender, "Usage: /set <block>   e.g. /set stone, /set wool:14", true);
      var r = reg(sender, p); if (!r) return; var b = block(sender, a[0]); if (!b || busy(sender)) return;
      var list = [];
      for (var y = r.y0; y <= r.y1; y++) for (var x = r.x0; x <= r.x1; x++) for (var z = r.z0; z <= r.z1; z++) list.push({ x: x, y: y, z: z, id: b.id, meta: b.meta });
      run(sender, p, M2.worldOf(p), list, "/set");
    });
    M2.cmd(ID, "replace", O, function (sender, a, p) {
      if (a.length < 2) return M2.reply(sender, "Usage: /replace <from> <to>   e.g. /replace dirt grass", true);
      var r = reg(sender, p); if (!r) return; var f = block(sender, a[0]); if (!f) return; var t = block(sender, a[1]); if (!t || busy(sender)) return;
      var W = M2.worldOf(p), list = [];
      for (var y = r.y0; y <= r.y1; y++) for (var x = r.x0; x <= r.x1; x++) for (var z = r.z0; z <= r.z1; z++) list.push({ x: x, y: y, z: z, id: t.id, meta: t.meta });
      var anyMeta = a[0].indexOf(":") < 0 && a[0].indexOf("#") < 0;
      run(sender, p, W, list, "/replace", { filter: function (e) { var st = M2.getState(W, e.x, e.y, e.z); return M2.bid(st) === f.id && (anyMeta || M2.meta(st) === f.meta); } });
    });
    M2.cmd(ID, "sphere", O, function (sender, a, p) {
      var rad = parseFloat(a[1]);
      if (!a[0] || !(rad >= 1 && rad <= 20)) return M2.reply(sender, "Usage: /sphere <block> <radius 1-20> [hollow]", true);
      var b = block(sender, a[0]); if (!b || busy(sender)) return;
      var hollow = (a[2] || "").toLowerCase() === "hollow", c = feet(p), list = [], R = Math.ceil(rad);
      for (var y = -R; y <= R; y++) for (var x = -R; x <= R; x++) for (var z = -R; z <= R; z++) {
        var d = x * x + y * y + z * z;
        if (d <= rad * rad + 0.5 && (!hollow || d > (rad - 1) * (rad - 1)) && c[1] + y >= 1 && c[1] + y <= 255) list.push({ x: c[0] + x, y: c[1] + y, z: c[2] + z, id: b.id, meta: b.meta });
      }
      run(sender, p, M2.worldOf(p), list, "/sphere");
    });
    M2.cmd(ID, "undo", O, function (sender, a, p) {
      var u = lastUndo[name(p)];
      if (!u || !u.list.length) return M2.reply(sender, "Nothing to undo.", true);
      if (busy(sender)) return;
      var list = u.list.slice().reverse(); lastUndo[name(p)] = null;
      var job = M2.queueSet({ W: u.W, list: list });
      job.onDone = function (j) { M2.reply(sender, "/undo: " + (j.changed || 0) + " blocks restored."); };
      M2.reply(sender, "/undo: restoring " + list.length + " blocks...");
    });
    // copy: read the region in per-tick slices into clip[name] = {dx,dy,dz sizes, cells:[{x,y,z,st}]} relative to the player's feet
    M2.cmd(ID, "copy", O, function (sender, a, p) {
      var r = reg(sender, p); if (!r) return;
      var c = feet(p), W = M2.worldOf(p), cells = [], total = r.n, idx = 0, uname = name(p), sx = r.x1 - r.x0 + 1, sy = r.y1 - r.y0 + 1, sz = r.z1 - r.z0 + 1;
      var id = "worldtools:copy:" + uname;
      M2.reply(sender, "/copy: reading " + total + " blocks...");
      M2.tick(id, function () {
        var budget = 3000;
        while (budget-- > 0 && idx < total) {
          var i = idx++, x = r.x0 + (i % sx), z = r.z0 + (Math.floor(i / sx) % sz), y = r.y0 + Math.floor(i / (sx * sz));
          if (!M2.loaded(W, x, z)) continue;
          var st = M2.getState(W, x, y, z);
          if (M2.bid(st) === 0) continue;
          cells.push({ dx: x - c[0], dy: y - c[1], dz: z - c[2], st: st.getRef() });
        }
        if (idx >= total) { delete M2.ticks[id]; clip[uname] = cells; M2.reply(sender, "/copy: " + cells.length + " non-air blocks copied. Use /paste."); }
      });
    });
    M2.cmd(ID, "paste", O, function (sender, a, p) {
      var cells = clip[name(p)];
      if (!cells) return M2.reply(sender, "Clipboard is empty. Use /copy first.", true);
      if (busy(sender)) return;
      var c = feet(p), list = cells.map(function (q) { return { x: c[0] + q.dx, y: c[1] + q.dy, z: c[2] + q.dz, st: q.st }; }).filter(function (e) { return e.y >= 1 && e.y <= 255; });
      run(sender, p, M2.worldOf(p), list, "/paste");
    });
    // entity cleanup
    M2.cmd(ID, "clearitems", O, function (sender, a, p) {
      var W = M2.worldOf(p), l = W.loadedEntityList, EI = ModAPI.reflect.getClassById("net.minecraft.entity.item.EntityItem"), kill = [];
      for (var i = 0, n = Math.min(l.size(), 5000); i < n; i++) { var e = l.get(i); if (EI.instanceOf(e.getRef())) kill.push(e); }
      kill.forEach(function (e) { e.setDead(); });
      M2.reply(sender, "Removed " + kill.length + " dropped item entities.");
    });
    M2.cmd(ID, "mobclear", O, function (sender, a, p) {
      var W = M2.worldOf(p), l = W.loadedEntityList, all = (a[0] || "").toLowerCase() === "all";
      var C = function (n) { return ModAPI.reflect.getClassById(n); };
      var MOB = C("net.minecraft.entity.monster.EntityMob"), SLM = C("net.minecraft.entity.monster.EntitySlime"), GHA = C("net.minecraft.entity.monster.EntityGhast"), LIV = C("net.minecraft.entity.EntityLiving"), TAM = C("net.minecraft.entity.passive.EntityTameable"), PL = C("net.minecraft.entity.player.EntityPlayer"), kill = [];
      for (var i = 0, n = Math.min(l.size(), 5000); i < n; i++) {
        var e = l.get(i), r = e.getRef();
        if (PL.instanceOf(r)) continue;
        var hostile = MOB.instanceOf(r) || SLM.instanceOf(r) || GHA.instanceOf(r);
        if (hostile) { kill.push(e); continue; }
        if (all && LIV.instanceOf(r)) {
          var tamed = false, named = false;
          try { tamed = TAM.instanceOf(r) && !!e.isTamed(); } catch (x) { }
          try { named = !!e.hasCustomName(); } catch (x) { }
          if (!tamed && !named) kill.push(e);
        }
      }
      kill.forEach(function (e) { e.setDead(); });
      M2.reply(sender, "Removed " + kill.length + (all ? " mobs (all non-tamed, non-named)." : " hostile mobs."));
    });
    M2.cmd(ID, ["wehelp", "worldedit"], { player: false }, function (sender) {
      M2.reply(sender, "WorldEdit-lite (cheats): /pos1 /pos2 [x y z], /set <block>, /replace <from> <to>, /sphere <block> <r> [hollow], /copy, /paste, /undo, /clearitems, /mobclear [all]");
    });
    M2.log("worldtools installed");
  }
  /*@@SERVER_END*/

  try { ModAPI.dedicatedServer.appendCode(M2Common); ModAPI.dedicatedServer.appendCode(Server); } catch (e) { console.error("[m2-worldtools] install failed", e); }
})();
