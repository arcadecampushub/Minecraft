/* m2-chatplus: Chat Plus (Arcade Campus M2, ModAPI / EaglerForgeInjector 2.7.x, Eaglercraft 1.8.8)
 * Client side:  &a / &l / &r ... colour codes in any chat line are shown as real colours (vanilla servers refuse the real section
 *               sign in typed chat, so the conversion happens when the line is displayed - works for /me, /say, /nick, chat);
 *               /timestamps [on|off] prefixes chat lines with [HH:MM];   /clear chat  (or /clearchat) empties the chat window.
 * Server side:  /nick <name|off> (colour codes allowed; shown in chat + death messages),  /note <text>, /notes, /note del <n>|clear
 *               (personal notes, per world),  /rules [add <text>|del <n>|reset] (edit needs cheats),  /seed,  /coords,  /ping.
 * Vanilla /me, /say, /tell keep working (and get colours through the client conversion).
 */
(function M2ChatPlusMod() {
  try {
    ModAPI.meta.title("Chat Plus");
    ModAPI.meta.version("1.0.0");
    ModAPI.meta.description("Colour codes, /nick /note /notes /rules /seed /coords /ping /timestamps /clear chat");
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
    var G = globalThis, M2 = G.M2, H = ModAPI.hooks.methods, ID = "chatplus";
    var S = M2.store(ID, { nicks: {}, notes: {}, rules: null });
    var DEF_RULES = ["Be kind to other players.", "No griefing: don't break or steal builds that aren't yours.", "No cheating on survival worlds (cheats are for creative play).", "Ask before using TNT or lava near other people's builds.", "Have fun!"];
    function rules() { return S.data.rules || DEF_RULES; }
    function color(s) { return String(s).replace(/&([0-9a-fk-or])/gi, "\u00a7$1"); }
    function pn(p) { return M2.pname(p); }
    // ---- /nick: hook EntityPlayer.getDisplayName (used by chat, death messages) ----
    var CCT = ModAPI.reflect.getClassById(M2.N.chat).constructors[0];
    M2.around("nmep_EntityPlayer_getDisplayName", ID, function (call, args) {
      try {
        var nick = S.data.nicks[M2.pname(ModAPI.util.wrap(args[0]))];
        if (nick) return CCT(ModAPI.util.str(color(nick) + "\u00a7r"));
      } catch (e) { }
      return call();
    });
    M2.cmd(ID, "nick", { player: true }, function (sender, a, p) {
      var raw = a.join(" ").trim(), n = pn(p);
      if (!raw) return M2.reply(sender, "Usage: /nick <name>  (colour codes like &a allowed) | /nick off.  Current: " + (S.data.nicks[n] ? color(S.data.nicks[n]) : "none"), true);
      if (raw.toLowerCase() === "off" || raw.toLowerCase() === "reset") { delete S.data.nicks[n]; S.save(); return M2.reply(sender, "Nickname removed."); }
      var plain = raw.replace(/&[0-9a-fk-or]/gi, "");
      if (plain.length < 1 || plain.length > 24) return M2.reply(sender, "Nickname must be 1-24 visible characters.", true);
      S.data.nicks[n] = raw; S.save();
      M2.reply(sender, "Your nickname is now " + color(raw) + "\u00a7a.");
    });
    // ---- notes ----
    M2.cmd(ID, ["note", "notes"], { player: true }, function (sender, a, p, cmdName) {
      var n = pn(p), list = S.data.notes[n] || (S.data.notes[n] = []);
      var sub = (a[0] || "").toLowerCase();
      if (cmdName === "notes" || !a.length || sub === "list") {
        if (!list.length) return M2.reply(sender, "You have no notes. Add one with /note <text>.");
        M2.reply(sender, "Your notes:");
        list.forEach(function (t, i) { M2.say(sender, "  \u00a7e" + (i + 1) + ". \u00a7f" + color(t)); });
        return;
      }
      if (sub === "clear") { S.data.notes[n] = []; S.save(); return M2.reply(sender, "All notes deleted."); }
      if (sub === "del" || sub === "delete") {
        var i = parseInt(a[1], 10) - 1;
        if (!(i >= 0 && i < list.length)) return M2.reply(sender, "Usage: /note del <number>  (see /notes)", true);
        list.splice(i, 1); S.save(); return M2.reply(sender, "Note deleted.");
      }
      var text = a.join(" ");
      if (text.length > 200) return M2.reply(sender, "Note too long (max 200 characters).", true);
      if (list.length >= 30) return M2.reply(sender, "Too many notes (max 30). Delete some with /note del <n>.", true);
      list.push(text); S.save();
      M2.reply(sender, "Note " + list.length + " saved.");
    });
    // ---- rules ----
    M2.cmd(ID, "rules", { player: false }, function (sender, a) {
      var sub = (a[0] || "").toLowerCase();
      if (sub) {
        if (!M2.allowed(sender)) return M2.reply(sender, "You do not have permission to edit the rules (cheats are off).", true);
        var r = rules().slice();
        if (sub === "add") { var t = a.slice(1).join(" "); if (!t) return M2.reply(sender, "Usage: /rules add <text>", true); r.push(t.slice(0, 160)); }
        else if (sub === "del") { var i = parseInt(a[1], 10) - 1; if (!(i >= 0 && i < r.length)) return M2.reply(sender, "Usage: /rules del <number>", true); r.splice(i, 1); }
        else if (sub === "reset") r = null;
        else return M2.reply(sender, "Usage: /rules | /rules add <text> | /rules del <n> | /rules reset", true);
        S.data.rules = r; S.save();
      }
      M2.reply(sender, "Server rules:");
      rules().forEach(function (t, i) { M2.say(sender, "  \u00a7e" + (i + 1) + ". \u00a7f" + color(t)); });
    });
    M2.cmd(ID, "seed", { player: false }, function (sender) {
      var w = sender.getCommandSenderEntity ? sender.getCommandSenderEntity() : null, W = (w && w.getRef && (w.getServerForPlayer || w.getServerWorld)) ? M2.worldOf(w) : ModAPI.server.worldServers[0];
      M2.reply(sender, "World seed: \u00a7e" + String(W.getSeed()));
    });
    M2.cmd(ID, "coords", { player: true }, function (sender, a, p) {
      var W = M2.worldOf(p), x = Math.floor(p.posX), y = Math.floor(p.posY), z = Math.floor(p.posZ), biome = "?";
      try { biome = M2.biomeName(W, M2.bp(x, 64, z)); } catch (e) { }
      var yaw = ((p.rotationYaw % 360) + 360) % 360, dir = ["south", "south-west", "west", "north-west", "north", "north-east", "east", "south-east"][Math.floor((yaw + 22.5) / 45) % 8];
      M2.reply(sender, "XYZ \u00a7e" + x + " " + y + " " + z + "\u00a7a  facing " + dir + ", biome " + biome + ", dimension " + p.dimension);
    });
    // ---- ping: integrated server, so report the tick loop instead of a network RTT ----
    var lastT = 0, avg = 50, ema = 0;
    M2.tick(ID, function () { var t = Date.now(); if (lastT) { var dt = Math.min(1000, t - lastT); avg = avg * 0.95 + dt * 0.05; } lastT = t; });
    M2.cmd(ID, "ping", { player: false }, function (sender) {
      M2.reply(sender, "Ping: \u00a7e0 ms\u00a7a (integrated server, no network). Server tick interval " + avg.toFixed(1) + " ms = " + Math.min(20, 1000 / avg).toFixed(1) + " TPS.");
    });
    M2.log("chatplus installed");
  }
  /*@@SERVER_END*/

  // ---------------- client side ----------------
  (function Client() {
    var state = { ts: false };
    try { state.ts = localStorage.getItem("m2.chat.ts") === "1"; } catch (e) { }
    function say(msg) { try { ModAPI.displayToChat({ msg: "\u00a7b[Chat+] \u00a7r" + msg }); } catch (e) { try { ModAPI.displayToChat("\u00a7b[Chat+] \u00a7r" + msg); } catch (e2) { } } }
    ModAPI.addEventListener("sendchatmessage", function (ev) {
      try {
        var m = String(ev.message || "").trim().toLowerCase();
        if (m === "/clear chat" || m === "/clearchat") {
          ev.preventDefault = true;
          ModAPI.mc.ingameGUI.persistantChatGUI.clearChatMessages();
        } else if (m === "/timestamps" || m === "/timestamps on" || m === "/timestamps off") {
          ev.preventDefault = true;
          state.ts = m === "/timestamps" ? !state.ts : m.endsWith("on");
          try { localStorage.setItem("m2.chat.ts", state.ts ? "1" : "0"); } catch (e) { }
          say("Chat timestamps " + (state.ts ? "\u00a7aON" : "\u00a7cOFF"));
        }
      } catch (e) { console.error("[chatplus] client cmd", e); }
    });
    try {
      var name = "nmcg_GuiNewChat_printChatMessageWithOptionalDeletion", H = ModAPI.hooks.methods, orig = H[name];
      var V12 = !!ModAPI.is_1_12;
      var CCT = ModAPI.reflect.getClassById(V12 ? "net.minecraft.util.text.TextComponentString" : "net.minecraft.util.ChatComponentText").constructors[0];
      var FMT = V12 ? "nmut_TextComponentBase_getFormattedText" : "nmu_ChatComponentStyle_getFormattedText";
      var APP = V12 ? "nmut_TextComponentBase_appendSibling" : "nmu_ChatComponentStyle_appendSibling";
      if (typeof orig !== "function") throw new Error("print method missing");
      H[name] = function (self, comp, id) {
        if (ModAPI.util.isCritical()) return orig.apply(this, arguments);
        var c = comp;
        try {
          var txt = ModAPI.util.ustr(H[FMT](comp));
          if (/&[0-9a-fk-or]/i.test(txt)) c = CCT(ModAPI.util.str(txt.replace(/&([0-9a-fk-or])/gi, "\u00a7$1")));
          if (state.ts) {
            var d = new Date(), hh = ("0" + d.getHours()).slice(-2), mm = ("0" + d.getMinutes()).slice(-2);
            var pre = CCT(ModAPI.util.str("\u00a77[" + hh + ":" + mm + "] \u00a7r"));
            H[APP](pre, c);
            c = pre;
          }
        } catch (e) { c = comp; }
        return orig.apply(this, [self, c, id]);
      };
    } catch (e) { console.error("[chatplus] chat hook failed", e); }
  })();

  try { ModAPI.dedicatedServer.appendCode(M2Common); ModAPI.dedicatedServer.appendCode(Server); } catch (e) { console.error("[m2-chatplus] install failed", e); }
})();
