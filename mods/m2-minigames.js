/* m2-minigames: small self-contained games (Arcade Campus M2, ModAPI / EaglerForgeInjector 2.7.x, EaglercraftX 1.8.8 + Eaglercraft 1.12.2)
 *   /parkour start | stop | remove | best   builds a 14-platform obstacle course in front of you (emerald start pad, gold finish),
 *                                          times your run, puts you back on the start when you fall
 *   /spleef-arena [size]                   builds a snow-floor spleef arena (glass walls, clay pit) 7-31 wide; /spleef-arena start gives
 *                                          you an iron shovel and teleports you onto it, /spleef-arena remove restores the terrain
 *   /arena build [size] | remove           stone-brick duel arena (walls, pillars, torches) 9-41 wide in front of you
 * Everything is placed in time-budgeted batches (<= 12 ms per tick) in loaded chunks and can be removed again (original blocks are
 * recorded in memory for this session). Server side only. Building needs cheats/op.
 * v1.2.0 (stage6): fall / elimination messages go to the action bar, runs end when you die, leave the dimension or the world
 * closes, a course cannot be built while another build is running, tab completion, per-world best times.
 */
(function M2MinigamesMod() {
  try {
    ModAPI.meta.title("Minigames");
    ModAPI.meta.version("1.2.0");
    ModAPI.meta.description("/parkour /spleef-arena /arena");
    ModAPI.meta.credits("By Arcade Campus");
  } catch (e) { }

  // ---- M2 common server runtime v5 (runs ONLY inside the integrated-server worker; self-contained; idempotent) ----
// v5 (track GAMEPLAY, stage6): per-world stores (v4 keyed every store "world|id" because the worker starts before a world
// exists -> warps/settings leaked between worlds), one cached IndexedDB connection (v4 opened a new one on every flush),
// time-budgeted block jobs, cached reflection, raw fast paths for block reads, entity queries by bounding box,
// session reset when the world changes, shared /modhelp registry, server-side tab completion for mod commands.
function M2Common() {
  var G = globalThis;
  if (G.M2 && G.M2.ver >= 5) return;
  var H = ModAPI.hooks.methods;
  var M2 = G.M2 = G.M2 || {};
  M2.ver = 5;
  // ---------- version layer (EaglercraftX 1.8.8 vs the moddable Eaglercraft 1.12.2 build) ----------
  var V12 = M2.is12 = !!ModAPI.is_1_12;
  var CLS = {};
  M2.cls = function (n) { if (!(n in CLS)) { try { CLS[n] = ModAPI.reflect.getClassById(n) || null; } catch (e) { CLS[n] = null; } } return CLS[n]; };
  M2.isA = function (n, raw) { var c = M2.cls(n); return !!(c && raw && c.instanceOf(raw)); };
  M2.N = {
    harvest: V12 ? "nmsm_PlayerInteractionManager_tryHarvestBlock" : "nmsm_ItemInWorldManager_tryHarvestBlock",
    chat: V12 ? "net.minecraft.util.text.TextComponentString" : "net.minecraft.util.ChatComponentText",
    blockPos: V12 ? "net.minecraft.util.math.BlockPos" : "net.minecraft.util.BlockPos",
    aabb: V12 ? "net.minecraft.util.math.AxisAlignedBB" : "net.minecraft.util.AxisAlignedBB",
    entWorld: V12 ? "$world" : "$worldObj",
    iimWorld: "$theWorld",
    iimPlayer: "$thisPlayerMP",
    iimOfPlayer: V12 ? "$interactionManager" : "$theItemInWorldManager",
    attr: function (n) { // movementSpeed / maxHealth -> MOVEMENT_SPEED / MAX_HEALTH on 1.12
      var sv = M2.cls("net.minecraft.entity.SharedMonsterAttributes").staticVariables;
      return V12 ? sv[n.replace(/([A-Z])/g, "_$1").toUpperCase()] : sv[n];
    }
  };
  M2.setFlySpeed = function (cap, v) { if (V12) cap.flySpeed = v; else cap.setFlySpeed(v); }; // setFlySpeed is stripped from the 1.12 build
  M2.invSlots = V12 ? 41 : 40; // 36 main + 4 armor (+ 1 off-hand on 1.12)
  var EMPTY_ = null;
  M2.EMPTY = function () { // what an empty inventory slot holds: null on 1.8, ItemStack.EMPTY on 1.12
    if (!V12) return null;
    if (!EMPTY_) EMPTY_ = M2.cls("net.minecraft.item.ItemStack").staticVariables.field_190927_a;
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
  M2.cmds = M2.cmds || {};       // name -> {fn, opts, owner}
  M2.ticks = M2.ticks || {};     // id -> fn
  M2.chain = M2.chain || {};     // hooked method -> {orig,list}
  M2.stores = M2.stores || {};   // "<world>|<id>" -> slot
  M2.handles = M2.handles || {}; // id -> store handle
  M2.help = M2.help || {};       // owner -> {title, lines:[[usage, text]]}
  M2.resets = M2.resets || {};   // id -> fn() called when the server/world changes (drop session state)
  M2.tickCount = M2.tickCount || 0;
  M2.errs = M2.errs || {};

  // ---------- string / reply ----------
  M2.js = function (s) { return ModAPI.util.ustr(s && s.getRef ? s.getRef() : s); };
  var CCT = null;
  M2.text = function (msg) {
    CCT = CCT || M2.cls(M2.N.chat).constructors[0];
    return CCT(ModAPI.util.str(String(msg)));
  };
  M2.say = function (target, msg) { try { target.addChatMessage(M2.text(msg)); } catch (e) { console.error("[M2] say", e); } };
  M2.reply = function (sender, msg, bad) { M2.say(sender, M2.prefix + (bad ? "\u00a7c" : "\u00a7a") + msg); };
  M2.usage = function (sender, u) { M2.say(sender, M2.prefix + "\u00a7cUsage: \u00a7e" + u); };
  var NAMES = typeof WeakMap === "function" ? new WeakMap() : null;
  M2.pname = function (p) {
    try {
      var r = p.getRef ? p.getRef() : p, n = NAMES && NAMES.get(r);
      if (n) return n;
      n = M2.js((p.getRef ? p : ModAPI.util.wrap(r)).getName());
      if (NAMES && n) NAMES.set(r, n);
      return n;
    } catch (e) { return "?"; }
  };
  M2.log = function (a, b) { try { console.log("[M2]", a, b === undefined ? "" : b); } catch (e) { } };
  M2.onoff = function (v, cur) { v = String(v || "").toLowerCase(); return (v === "on" || v === "true" || v === "1" || v === "yes") ? true : (v === "off" || v === "false" || v === "0" || v === "no") ? false : v === "toggle" ? !cur : null; };

  // ---------- players / world ----------
  M2.server = function () { try { var s = ModAPI.server; return s && s.getRef ? s : null; } catch (e) { return null; } };
  M2.players = function () {
    var out = [];
    try {
      var S = ModAPI.server, l = (V12 ? S.playerList : S.serverConfigManager).playerEntityList;
      for (var i = 0, n = l.size(); i < n; i++) out.push(l.get(i));
    } catch (e) { }
    return out;
  };
  var PT = -1, PL = null;
  M2.tickPlayers = function () { // cached once per server tick (for tick handlers)
    if (PT !== M2.tickCount || !PL) { PL = M2.players(); PT = M2.tickCount; }
    return PL;
  };
  M2.worldOf = function (p) { return V12 ? p.getServerWorld() : p.getServerForPlayer(); };
  M2.alive = function (p) { try { return !!p.isEntityAlive(); } catch (e) { try { return p.getHealth() > 0; } catch (e2) { return false; } } };
  // world key = save folder name (unique per world; the display name is not)
  var WK = null, WKsrv = null;
  M2.worldKey = function () {
    var S = M2.server();
    if (!S) return null;
    var raw = S.getRef();
    if (raw === WKsrv && WK) return WK;
    var name = null;
    try {
      var ws = S.worldServers || S.worlds, w0 = ws && ws[0];
      var sh = w0 && (w0.getRef ? w0 : ModAPI.util.wrap(w0)).getSaveHandler().getRef();
      if (sh) { var k = M2.propOf(sh, "$saveDirectoryName"); if (k && sh[k]) name = ModAPI.util.ustr(sh[k]); }
    } catch (e) { }
    if (!name) {
      try { var k2 = Object.keys(raw).find(function (x) { return /^\$worldName/.test(x); }); if (k2 && raw[k2]) name = ModAPI.util.ustr(raw[k2]); } catch (e) { }
    }
    if (!name) return null; // not ready yet (do not cache)
    WK = name; WKsrv = raw;
    return WK;
  };
  M2.allowed = function (sender) {
    try { var ok = sender.canCommandSenderUseCommand(2, ModAPI.util.str("")); return ok === undefined ? true : !!ok; } catch (e) { return true; }
  };
  // world-wide mod settings: anyone in singleplayer, only ops/cheats when other players are online (LAN)
  M2.canConfig = function (sender) { return M2.allowed(sender) || M2.players().length <= 1; };
  M2.denyConfig = function (sender) { if (M2.canConfig(sender)) return false; M2.reply(sender, "Only an op / the host (cheats) can change this setting while others are online.", true); return true; };
  M2.prop = function (obj, name) { return ModAPI.util.getNearestProperty(obj, name); };
  var PROPS = {};
  M2.propOf = function (raw, name) { // getNearestProperty, cached per class
    var c = raw && raw.constructor, key = ((c && c.name) || "?") + "|" + name, k = PROPS[key];
    if (k === undefined || !(k in raw)) { k = PROPS[key] = ModAPI.util.getNearestProperty(raw, name); }
    return k;
  };
  M2.gameRule = function (W, name) { // boolean game rule (keepInventory ...)
    try { return !!H.nmw_GameRules_getBoolean(H.nmw_World_getGameRules(W.getRef ? W.getRef() : W), ModAPI.util.str(name)); } catch (e) { return false; }
  };

  // ---------- blocks ----------
  var BPc = M2.cls(M2.N.blockPos).constructors.find(function (x) { return x.length === 3; });
  M2.bp = function (x, y, z) { return BPc(x | 0, y | 0, z | 0); };
  M2.getState = function (W, x, y, z) { return W.getBlockState(M2.bp(x, y, z)); };
  M2.bid = function (st) { return ModAPI.util.getIdFromBlock(st.getBlock().getRef()); };
  M2.meta = function (st) { return st.getBlock().getMetaFromState(st.getRef()); };
  // raw fast path (no proxies): block id at x,y,z.  Callers must have checked M2.loaded for that chunk.
  var GBS = H.nmw_World_getBlockState, GID = ModAPI.util.getIdFromBlock, FAST = true;
  M2.idAt = function (W, x, y, z) {
    var wr = W.getRef ? W.getRef() : W;
    if (FAST) {
      var st;
      try { st = GBS(wr, BPc(x | 0, y | 0, z | 0)); } catch (e) { st = undefined; if (typeof GBS !== "function") { FAST = false; console.warn("[M2] fast block read unavailable", e); } }
      if (FAST) return st ? GID(st.$getBlock()) : -1; // no state = the chunk was not loaded (callers check M2.loaded first)
    }
    return M2.bid(M2.getState(ModAPI.util.wrap(wr), x, y, z));
  };
  M2.rawState = function (W, x, y, z) { var wr = W.getRef ? W.getRef() : W; return GBS(wr, BPc(x | 0, y | 0, z | 0)); };
  // Is the chunk at block x,z loaded? MUST be a pure in-memory check: on 1.12 World.getChunkFromBlockCoordsIfLoaded calls
  // ChunkProviderServer.isChunkGeneratedAt (reads the region storage = async I/O) and then LOADS the chunk; a suspension
  // like that inside mod JavaScript corrupts the server thread ("Invalid recorded state") and the world hangs.
  // ChunkProviderServer.chunkExists only looks at the loaded-chunk map on both versions.
  var GCL = H.nmw_World_getChunkFromBlockCoordsIfLoaded, CPE = H.nmwg_ChunkProviderServer_chunkExists, CPK = null;
  M2.loaded = function (W, x, z) {
    var wr = W.getRef ? W.getRef() : W;
    try {
      if (typeof CPE === "function") {
        var cp = wr[CPK || (CPK = M2.propOf(wr, "$chunkProvider"))];
        if (cp && cp.$id2ChunkMap !== undefined) return !!CPE(cp, x >> 4, z >> 4);
      }
      if (!V12) return GCL(wr, BPc(x | 0, 64, z | 0)) != null; // 1.8: chunkExists + provideChunk, memory only
      return false; // 1.12 without a safe check: treat as unloaded rather than risk a hang
    } catch (e) { return false; }
  };
  // per-call chunk cache: var ok = M2.loadedCache(); ok(W, x, z)
  M2.loadedCache = function () {
    var c = {};
    return function (W, x, z) { var k = (x >> 4) + "," + (z >> 4); var v = c[k]; if (v === undefined) v = c[k] = M2.loaded(W, x, z); return v; };
  };
  var STATES = {};
  M2.mkState = function (id, meta) {
    var b = ModAPI.util.wrap(ModAPI.util.getBlockById(id));
    return meta ? b.getStateFromMeta(meta | 0) : b.getDefaultState();
  };
  M2.stateRef = function (id, meta) { var k = id + ":" + (meta | 0); return STATES[k] || (STATES[k] = M2.mkState(id, meta).getRef()); };
  M2.setState = function (W, x, y, z, stRef, flags) { return W.setBlockState(M2.bp(x, y, z), stRef, flags === undefined ? 2 : flags); };
  M2.nameToBlock = function (tok) { // "stone", "minecraft:stone", "stone:2", "35:14", "wool#14" -> {id, meta} | null
    tok = String(tok || "").toLowerCase().replace(/^minecraft:/, "");
    var meta = 0, m = tok.match(/^(.+?)[:#](\d+)$/);
    if (m) { tok = m[1]; meta = parseInt(m[2], 10); }
    if (!tok || meta < 0 || meta > 15) return null;
    var id = -1;
    if (/^\d+$/.test(tok)) id = parseInt(tok, 10);
    else {
      var b = null;
      try { b = ModAPI.blocks[tok]; } catch (e) { }
      if (!b) { var alias = { wood: "planks", grassblock: "grass", grass_block: "grass" }; if (alias[tok]) try { b = ModAPI.blocks[alias[tok]]; } catch (e) { } }
      if (!b || !b.getRef) return null;
      id = GID(b.getRef());
    }
    if (!(id >= 0 && id < 4096)) return null;
    try { var blk = ModAPI.util.getBlockById(id); if (!blk) return null; if (id !== 0 && GID(blk.getRef ? blk.getRef() : blk) !== id) return null; } catch (e) { return null; }
    return { id: id, meta: meta };
  };

  // ---------- entities ----------
  var AABBc = null, CLSOBJ = {}, GEW = null;
  // raw entities of class n (e.g. "net.minecraft.entity.item.EntityItem") inside the box around x,y,z (chunk-local lookup, not a full scan)
  M2.entitiesNear = function (W, n, x, y, z, r, ry) {
    var wr = W.getRef ? W.getRef() : W, out = [];
    AABBc = AABBc || M2.cls(M2.N.aabb).constructors.find(function (c) { return c.length === 6; });
    var co = CLSOBJ[n] || (CLSOBJ[n] = ModAPI.util.asClass(M2.cls(n).class));
    ry = ry === undefined ? r : ry;
    if (!GEW) { // the (World, Class, AABB) overload: "...AABB" on 1.8, "...AABB0" on 1.12 (the other one takes a filter)
      GEW = ["nmw_World_getEntitiesWithinAABB", "nmw_World_getEntitiesWithinAABB0"].filter(function (n) { return typeof H[n] === "function" && H[n].length === 3; })[0] || (V12 ? "nmw_World_getEntitiesWithinAABB0" : "nmw_World_getEntitiesWithinAABB");
    }
    var l = H[GEW](wr, co, AABBc(x - r, y - ry, z - r, x + r, y + ry, z + r));
    for (var i = 0, s = l.$size(); i < s; i++) out.push(l.$get(i));
    return out;
  };

  // ---------- items ----------
  var ISc = null;
  M2.stack = function (itemName, count, meta) {
    ISc = ISc || M2.cls("net.minecraft.item.ItemStack").constructors; // index 5 = (Item, count, meta) on both versions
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
  M2.syncInv = function (p) { try { p.inventoryContainer.detectAndSendChanges(); } catch (e) { } };

  // ---------- commands + /modhelp registry ----------
  // M2.cmd(owner, name(s), {player:true, cheats:false, skip:fn, tab:fn(args, sender)->[strings], help:[usage, text]}, fn(sender, args, p, name))
  M2.cmd = function (owner, names, opts, fn) {
    names = Array.isArray(names) ? names : [names];
    opts = opts || {};
    names.forEach(function (n, i) {
      var e = { fn: fn, opts: opts, owner: owner, alias: i > 0 }, old = M2.cmds[n];
      // two mods may offer the same name (m2-fly answers /fly and /speed only without the Chat Commands pack):
      // the entry without a skip() condition wins, the other one is kept as fallback
      if (old && old.owner !== owner) { if (opts.skip && !old.opts.skip) { old.fallback = e; return; } e.fallback = old; }
      M2.cmds[n] = e;
    });
    if (opts.help) M2.addHelp(owner, null, Array.isArray(opts.help[0]) ? opts.help : [opts.help]);
  };
  M2.addHelp = function (owner, title, lines) {
    var h = M2.help[owner] || (M2.help[owner] = { title: title || owner, lines: [] });
    if (title) h.title = title;
    (lines || []).forEach(function (l) { var i = h.lines.findIndex(function (x) { return x[0] === l[0]; }); if (i >= 0) h.lines[i] = l; else h.lines.push(l); });
  };
  M2.cmd("m2", ["modhelp", "arcadehelp"], { player: false, tab: function (a) { return a.length <= 1 ? Object.keys(M2.help) : []; } }, function (sender, a) {
    var ids = Object.keys(M2.help).sort(), want = (a[0] || "").toLowerCase();
    if (want) {
      var hit = ids.filter(function (k) { return k.indexOf(want) >= 0 || M2.help[k].title.toLowerCase().indexOf(want) >= 0; });
      if (!hit.length) return M2.reply(sender, "No mod matches '" + want + "'. Loaded: " + ids.join(", "), true);
      ids = hit;
    }
    M2.say(sender, "\u00a7b\u00a7l== Arcade mod commands ==\u00a7r \u00a77" + (want ? "(" + want + ")" : "(/modhelp <mod> shows one mod)"));
    ids.forEach(function (k) {
      var h = M2.help[k];
      if (!want && ids.length > 4) { // compact: one line per mod
        var cmds = []; h.lines.forEach(function (l) { (l[0].match(/\/[a-z0-9\-]+/g) || []).forEach(function (c) { if (cmds.indexOf(c) < 0) cmds.push(c); }); });
        M2.say(sender, "\u00a76" + h.title + ": \u00a7e" + cmds.join(" "));
      } else {
        M2.say(sender, "\u00a76" + h.title + ":");
        h.lines.forEach(function (l) { M2.say(sender, "  \u00a7e" + l[0] + " \u00a77- " + l[1]); });
      }
    });
    if (!want && ids.length > 4) M2.say(sender, "\u00a77Type \u00a7f/modhelp <mod>\u00a77 (e.g. /modhelp warps) for details. Client commands are listed by the client mods themselves (/hud ...).");
  });
  if (!M2.cmdInstalled) {
    M2.cmdInstalled = true;
    ModAPI.addEventListener("processcommand", function (ev) {
      var raw = String(ev.command || "").trim();
      if (raw.charAt(0) === "/") raw = raw.slice(1);
      var parts = raw.split(/\s+/).filter(function (x) { return x !== ""; });
      var name = (parts.shift() || "").toLowerCase();
      var c = Object.prototype.hasOwnProperty.call(M2.cmds, name) ? M2.cmds[name] : null;
      if (!c) { for (var ok in M2.onOther) { try { M2.onOther[ok](name, parts, ev); } catch (e) { } } return; }
      while (c && c.opts.skip && c.opts.skip()) c = c.fallback; // let another mod / vanilla handle it
      if (!c) return;
      ev.preventDefault = true;
      var sender = ev.sender;
      try {
        if (c.opts.cheats && !M2.allowed(sender)) return M2.reply(sender, "You do not have permission to use /" + name + " (needs cheats / op).", true);
        var p = null;
        if (c.opts.player !== false) {
          try { p = sender.getCommandSenderEntity(); } catch (e) { }
          if (!p || !p.getRef || !M2.isA("net.minecraft.entity.player.EntityPlayerMP", p.getRef())) return M2.reply(sender, "/" + name + " can only be used by a player.", true);
        }
        c.fn(sender, parts, p, name);
      } catch (e) {
        console.error("[M2] command /" + name + " failed", e);
        try { M2.reply(sender, "/" + name + " failed: " + (e && e.message), true); } catch (e2) { }
      }
    });
  }
  // ---------- tab completion for mod commands (server side: merged into the vanilla answer packet) ----------
  M2.completions = function (text, sender) { // text = what the player typed ("/war", "/warp s", "/veinminer ")
    if (!text || text.charAt(0) !== "/") return [];
    var body = text.slice(1), sp = body.indexOf(" ");
    if (sp < 0) {
      var pre = body.toLowerCase();
      return Object.keys(M2.cmds).filter(function (n) { var c = M2.cmds[n]; return n.indexOf(pre) === 0 && !(c.opts.skip && c.opts.skip()); }).sort().map(function (n) { return "/" + n; });
    }
    var name = body.slice(0, sp).toLowerCase(), c = Object.prototype.hasOwnProperty.call(M2.cmds, name) ? M2.cmds[name] : null;
    if (!c || !c.opts.tab || (c.opts.skip && c.opts.skip())) return [];
    var args = body.slice(sp + 1).split(" "), last = (args[args.length - 1] || "").toLowerCase(), opts = [];
    try { opts = c.opts.tab(args, sender) || []; } catch (e) { }
    return opts.map(String).filter(function (o) { return o.toLowerCase().indexOf(last) === 0; });
  };
  if (!M2.tabInstalled) {
    M2.tabInstalled = true;
    try {
      var TAB = V12 ? "nmnpc_CPacketTabComplete_processPacket" : "nmnpc_C14PacketTabComplete_processPacket";
      var SENDP = "nmn_NetHandlerPlayServer_sendPacket";
      var SPK = V12 ? "net.minecraft.network.play.server.SPacketTabComplete" : "net.minecraft.network.play.server.S3APacketTabComplete";
      var otab = H[TAB], osend = H[SENDP], pending = null;
      if (typeof otab === "function" && typeof osend === "function") {
        H[TAB] = function (pkt, handler) {
          if (ModAPI.util.isCritical()) return otab.apply(this, arguments);
          var text = null;
          try { text = ModAPI.util.ustr(pkt[M2.propOf(pkt, "$message")]); } catch (e) { }
          pending = text ? { text: text, handler: handler } : null;
          try { return otab.apply(this, arguments); } finally { pending = null; }
        };
        H[SENDP] = function (handler, pkt) {
          if (pending && pending.handler === handler && pkt && M2.isA(SPK, pkt)) {
            try {
              var pl = null; try { pl = ModAPI.util.wrap(handler[M2.propOf(handler, "$playerEntity")]); } catch (e) { }
              var add = M2.completions(pending.text, pl);
              if (add.length) {
                var k = M2.propOf(pkt, "$matches"), old = pkt[k], have = {}, merged = [];
                var od = old && old.data ? old.data : [];
                for (var i = 0; i < od.length; i++) { var s = ModAPI.util.ustr(od[i]); if (!have[s]) { have[s] = 1; merged.push(s); } }
                add.forEach(function (s) { if (!have[s]) { have[s] = 1; merged.push(s); } });
                merged.sort();
                pkt[k] = ModAPI.array.object("java.lang.String", merged.map(function (s) { return ModAPI.util.str(s); }));
              }
            } catch (e) { console.error("[M2] tab", e); }
          }
          return osend.apply(this, arguments);
        };
      }
    } catch (e) { console.error("[M2] tab completion hook", e); }
  }

  // ---------- ticks ----------
  M2.tick = function (id, fn) { M2.ticks[id] = fn; M2.errs[id] = 0; };
  M2.untick = function (id) { delete M2.ticks[id]; };
  M2.onReset = function (id, fn) { M2.resets[id] = fn; };
  M2.jobs = M2.jobs || [];
  M2.breakJobs = M2.breakJobs || [];
  var lastSrv = null;
  function resetSession(why) {
    M2.jobs.length = 0; M2.breakJobs.length = 0; M2.breaking = false; PL = null; M2.lastPos = {};
    for (var id in M2.resets) { try { M2.resets[id](why); } catch (e) { console.error("[M2] reset " + id, e); } }
    for (var t in M2.ticks) if (/^tmp:/.test(t)) delete M2.ticks[t];
  }
  if (!M2.tickInstalled) {
    M2.tickInstalled = true;
    ModAPI.addEventListener("tick", function () {
      if (ModAPI.util.isCritical()) return;
      var S = null; try { S = ModAPI.server; S = S && S.getRef ? S.getRef() : null; } catch (e) { }
      if (S !== lastSrv) { if (lastSrv) resetSession("server changed"); lastSrv = S; WK = null; try { M2.preload(); } catch (e) { } }
      M2.tickCount++;
      for (var id in M2.ticks) {
        if (M2.errs[id] > 20) continue;
        try { M2.ticks[id](M2.tickCount); } catch (e) { M2.errs[id]++; console.error("[M2] tick " + id, e); }
      }
    });
    try { ModAPI.addEventListener("serverstop", function () { try { M2.flushAll(); } catch (e) { } }); } catch (e) { }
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
        if (!list.length || ModAPI.util.isCritical()) return c.orig.apply(self, args);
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

  // ---------- persistence: IndexedDB inside the worker (ONE cached connection), per world, memory cache ----------
  var DB = "arcade_m2", STORE = "kv", dbConn = null, dbWait = null;
  function idb(cb) {
    if (dbConn) { try { cb(dbConn); return; } catch (e) { dbConn = null; } }
    if (dbWait) { dbWait.push(cb); return; }
    dbWait = [cb];
    try {
      var req = indexedDB.open(DB, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
      req.onsuccess = function () {
        dbConn = req.result;
        dbConn.onversionchange = function () { try { dbConn.close(); } catch (e) { } dbConn = null; };
        dbConn.onclose = function () { dbConn = null; };
        var w = dbWait; dbWait = null;
        w.forEach(function (f) { try { f(dbConn); } catch (e) { console.error("[M2] idb", e); } });
      };
      req.onerror = function () { dbWait = null; console.warn("[M2] indexedDB unavailable, data will not persist"); };
    } catch (e) { dbWait = null; console.warn("[M2] indexedDB unavailable"); }
  }
  M2.idb = idb;
  function plain(o) { return o && typeof o === "object" && !Array.isArray(o); }
  function mergeLoaded(cur, loaded, def) { // cur wins where it differs from the default; nested maps are merged
    for (var k in loaded) {
      if (!(k in cur)) { cur[k] = loaded[k]; continue; }
      if (plain(cur[k]) && plain(loaded[k])) { mergeLoaded(cur[k], loaded[k], plain(def) ? def[k] : undefined); continue; }
      if (plain(def) && k in def && JSON.stringify(cur[k]) === JSON.stringify(def[k])) cur[k] = loaded[k];
    }
  }
  M2.preload = function () { for (var id in M2.handles) slotFor(M2.handles[id]); }; // start the IndexedDB reads as soon as a world runs
  function slotFor(h) {
    var wk = M2.worldKey();
    var key = (wk || "\u0000nowhere") + "|" + h.id;
    var s = M2.stores[key];
    if (s) return s;
    s = M2.stores[key] = { key: key, data: JSON.parse(JSON.stringify(h.defaults)), ready: !wk, dirty: false };
    if (!wk) return s; // no world yet: in-memory only
    idb(function (db) {
      var r = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
      r.onsuccess = function () {
        var found = r.result;
        var apply = function (txt, migrated) {
          if (txt) {
            try {
              var d = typeof txt === "string" ? JSON.parse(txt) : txt;
              if (!s.dirty) { for (var k in d) s.data[k] = d[k]; }
              else mergeLoaded(s.data, d, h.defaults); // changed before the load finished: keep those changes
              if (migrated) s.dirty = true;
            } catch (e) { }
          }
          s.ready = true;
        };
        if (found || !h.legacy) return apply(found, false);
        // one-time migration from the v4 key (v4 stored everything under "world|<id>", shared by all worlds)
        var r2 = db.transaction(STORE, "readonly").objectStore(STORE).get("world|" + h.id);
        // legacy "copy": settings, copied into every world; legacy "move": world-bound data (warps, stats...), taken by the first world opened
        r2.onsuccess = function () {
          apply(r2.result, !!r2.result);
          if (r2.result && h.legacy === "move") { try { db.transaction(STORE, "readwrite").objectStore(STORE).delete("world|" + h.id); } catch (e) { } }
        };
        r2.onerror = function () { s.ready = true; };
      };
      r.onerror = function () { s.ready = true; };
    });
    return s;
  }
  // M2.store("warps", {warps:{}}, {legacy:false}) -> handle; handle.data always belongs to the CURRENT world
  M2.store = function (id, defaults, opts) {
    var h = M2.handles[id];
    if (h) return h;
    h = M2.handles[id] = { id: id, defaults: defaults || {}, legacy: opts && opts.legacy ? opts.legacy : false };
    Object.defineProperty(h, "data", { get: function () { return slotFor(h).data; } });
    Object.defineProperty(h, "ready", { get: function () { return slotFor(h).ready; } });
    Object.defineProperty(h, "key", { get: function () { return slotFor(h).key; } });
    h.save = function () { slotFor(h).dirty = true; };
    return h;
  };
  function flush(s) {
    if (!s.dirty || !s.ready || s.key.charAt(0) === "\u0000") return;
    s.dirty = false;
    var snap = JSON.stringify(s.data);
    idb(function (db) { try { db.transaction(STORE, "readwrite").objectStore(STORE).put(snap, s.key); } catch (e) { s.dirty = true; dbConn = null; } });
  }
  M2.flushAll = function () { for (var k in M2.stores) flush(M2.stores[k]); };
  M2.tick("m2:storeflush", function (t) { if (t % 40 === 0) M2.flushAll(); });

  // ---------- batched block-change jobs: time-budgeted (M2.jobMs per tick), loaded chunks only ----------
  // job: {W (wrapped world), list: [{x,y,z,id,meta} or {x,y,z,st:rawState}], record:bool, filter(e,j), onDone(j)}
  M2.jobMs = 12;
  M2.queueSet = function (job) { job.i = 0; job.undo = job.record ? [] : null; job.changed = 0; job.skipped = 0; M2.jobs.push(job); return job; };
  M2.tick("m2:jobs", function () {
    if (!M2.jobs.length) return;
    var t0 = Date.now(), n = 0;
    while (M2.jobs.length) {
      var j = M2.jobs[0], ok = M2.loadedCache(), wr = j.W.getRef();
      while (j.i < j.list.length) {
        if ((++n & 31) === 0 && Date.now() - t0 >= M2.jobMs) return;
        var e = j.list[j.i++];
        try {
          if (!ok(wr, e.x, e.z)) { j.skipped++; continue; }
          if (j.filter && !j.filter(e, j)) continue;
          var pos = BPc(e.x, e.y, e.z);
          if (j.undo) j.undo.push({ x: e.x, y: e.y, z: e.z, st: GBS(wr, pos) });
          j.W.setBlockState(pos, e.st || M2.stateRef(e.id, e.meta), 2);
          j.changed++;
        } catch (err) { console.error("[M2] job set", err); }
      }
      M2.jobs.shift();
      try { if (j.onDone) j.onDone(j); } catch (e3) { console.error("[M2] job done", e3); }
    }
  });
  M2.busy = function (sender) { if (M2.jobs.length) { M2.reply(sender, "Another block job is still running (" + Math.round(100 * M2.jobs[0].i / Math.max(1, M2.jobs[0].list.length)) + "%), wait a moment.", true); return true; } return false; };

  // ---------- chain-breaking jobs (veinminer / timber): harvest via the vanilla path so tools wear and drops spawn ----------
  M2.breaking = false;     // true while we harvest on behalf of a job (so our own hooks ignore it)
  M2.breakPerTick = 8;
  M2.queueBreak = function (job) { job.i = 0; job.broken = 0; M2.breakJobs.push(job); };
  M2.tick("m2:breakjobs", function () {
    if (!M2.breakJobs.length) return;
    var left = M2.breakPerTick;
    while (left > 0 && M2.breakJobs.length) {
      var j = M2.breakJobs[0], stop = false;
      if (j.player && !M2.alive(j.player)) stop = true;
      while (!stop && j.i < j.list.length && left > 0) {
        var e = j.list[j.i++];
        try {
          if (!M2.loaded(j.W, e.x, e.z)) continue;
          if (M2.idAt(j.W, e.x, e.y, e.z) !== e.id) continue;
          left--;
          if (j.ok && !j.ok(j)) { stop = true; break; }
          M2.breaking = true;
          try {
            if (e.destroy) H.nmw_World_destroyBlock(j.W.getRef(), M2.bp(e.x, e.y, e.z), 1);
            else { H[M2.N.harvest](j.iim, M2.bp(e.x, e.y, e.z)); }
            j.broken++;
          } finally { M2.breaking = false; }
        } catch (err) { M2.breaking = false; console.error("[M2] break job", err); stop = true; break; }
      }
      if (stop || j.i >= j.list.length) { M2.breakJobs.shift(); try { if (j.onDone) j.onDone(j); } catch (e3) { console.error("[M2] break done", e3); } }
    }
  });
  // 26-neighbour flood fill over blocks accepted by match(id) (loaded chunks only), capped
  M2.flood = function (W, x0, y0, z0, match, cap, maxDist) {
    var seen = {}, out = [], q = [[x0, y0, z0]], qi = 0, ok = M2.loadedCache(), wr = W.getRef ? W.getRef() : W;
    seen[x0 + "," + y0 + "," + z0] = 1;
    while (qi < q.length && out.length < cap) {
      var c = q[qi++];
      for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) for (var dz = -1; dz <= 1; dz++) {
        if (!dx && !dy && !dz) continue;
        var x = c[0] + dx, y = c[1] + dy, z = c[2] + dz;
        if (y < 0 || y > 255) continue;
        if (maxDist && (Math.abs(x - x0) > maxDist || Math.abs(z - z0) > maxDist || Math.abs(y - y0) > maxDist)) continue;
        var k = x + "," + y + "," + z;
        if (seen[k]) continue; seen[k] = 1;
        if (!ok(wr, x, z)) continue;
        var id = M2.idAt(wr, x, y, z);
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
  M2.teleport = function (p, x, y, z) { M2.rememberBack(p); p.fallDistance = 0; p.setPositionAndUpdate(x, y, z); };
  // find a standing spot (feet y) near (x,z): 2 free blocks above a solid block, scanning down from startY
  var NOSOLID = { 0: 1, 8: 1, 9: 1, 10: 1, 11: 1, 31: 1, 32: 1, 37: 1, 38: 1, 39: 1, 40: 1, 50: 1, 51: 1, 55: 1, 59: 1, 78: 1, 106: 1, 175: 1, 18: 0 };
  M2.safeY = function (W, x, z, startY, minY) {
    if (!M2.loaded(W, x, z)) return null;
    for (var y = Math.min(254, startY); y >= (minY || 1); y--) {
      var a = M2.idAt(W, x, y, z), b = M2.idAt(W, x, y + 1, z), g = M2.idAt(W, x, y - 1, z);
      if ((a === 0 || NOSOLID[a] === 1 && a !== 10 && a !== 11 && a !== 8 && a !== 9) && (b === 0 || NOSOLID[b] === 1 && b !== 10 && b !== 11) && !NOSOLID[g] && g !== 18) return y;
    }
    return null;
  };
  // action bar message (above the hotbar) instead of chat spam; falls back to chat
  var ABc = null, ABtype = null;
  M2.actionBar = function (p, msg) {
    try {
      var raw = p.getRef(), h = raw[M2.propOf(raw, V12 ? "$connection" : "$playerNetServerHandler")];
      if (!ABc) {
        var C = M2.cls(V12 ? "net.minecraft.network.play.server.SPacketChat" : "net.minecraft.network.play.server.S02PacketChat");
        ABc = C.constructors.find(function (c) { return c.length === 2; });
        if (V12) ABtype = M2.cls("net.minecraft.util.text.ChatType").staticVariables.GAME_INFO;
      }
      var comp = M2.text(msg); comp = comp && comp.getRef ? comp.getRef() : comp;
      H.nmn_NetHandlerPlayServer_sendPacket(h, ABc(comp, V12 ? ABtype : 2));
    } catch (e) { M2.say(p, msg); }
  };
  // server tick time meter (MSPT) for /lag and /ping
  M2.perf = M2.perf || { ema: 0, ring: [], max: 0 };
  if (!M2.perfInstalled && typeof H.nms_MinecraftServer_tick === "function") {
    M2.perfInstalled = true;
    var otick = H.nms_MinecraftServer_tick, NOW = (typeof performance !== "undefined" && performance.now) ? function () { return performance.now(); } : Date.now;
    H.nms_MinecraftServer_tick = function () {
      var t0 = NOW(), r = otick.apply(this, arguments);
      if (ModAPI.util.isCritical()) return r; // the tick suspended (async I/O): do not touch anything
      var d = NOW() - t0, P = M2.perf;
      P.ema = P.ema ? P.ema * 0.95 + d * 0.05 : d;
      P.ring.push(d); if (P.ring.length > 200) P.ring.shift();
      return r;
    };
  }
  M2.cmd("m2", ["lag", "mspt", "tps"], { player: false, help: ["/lag", "server tick time (MSPT), TPS, entities and running mod jobs"] }, function (sender) {
    var P = M2.perf, a = P.ring.slice(), mx = 0, s = 0;
    a.forEach(function (v) { s += v; if (v > mx) mx = v; });
    var avg = a.length ? s / a.length : 0, ents = "?";
    try { var p = sender.getCommandSenderEntity(); var W = p && p.getRef && M2.isA("net.minecraft.entity.player.EntityPlayerMP", p.getRef()) ? M2.worldOf(p) : null; if (W) ents = W.loadedEntityList.size(); } catch (e) { }
    var col = avg < 30 ? "\u00a7a" : avg < 50 ? "\u00a7e" : "\u00a7c";
    M2.reply(sender, "Server tick: " + col + avg.toFixed(1) + " ms\u00a7a avg, max " + mx.toFixed(0) + " ms (last " + a.length + " ticks) = " + Math.min(20, 1000 / Math.max(50, avg)).toFixed(1) + " TPS. Entities here: " + ents + ". Mod jobs: " + M2.jobs.length + " block, " + M2.breakJobs.length + " break.");
  });
  M2.addHelp("m2", "Arcade (core)", [["/modhelp [mod]", "list the commands of every loaded Arcade mod"]]);
  M2.fmtTime = function (sec) {
    sec = Math.max(0, Math.round(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + "h " : "") + (m ? m + "m " : "") + (h ? "" : s + "s");
  };
  M2.log("common runtime v" + M2.ver + " installed");
}


  // ---- M2 client helper (runs in the page): mod registry + client-side part of /modhelp. Idempotent. ----
function M2Client(owner, title, lines, hasServer) {
  var W = window, C = W.__m2Client;
  if (!C) {
    C = W.__m2Client = { help: {}, mods: {}, hasServer: false };
    ModAPI.addEventListener("sendchatmessage", function (ev) {
      try {
        var m = String(ev.message || "").trim().toLowerCase();
        if (!/^\/(modhelp|arcadehelp)(\s|$)/.test(m)) return;
        var want = m.split(/\s+/)[1] || "";
        var ids = Object.keys(C.help).sort().filter(function (k) { return !want || k.indexOf(want) >= 0 || C.help[k].title.toLowerCase().indexOf(want) >= 0; });
        if (!ids.length) { if (!C.hasServer) { ev.preventDefault = true; ModAPI.displayToChat({ msg: "\u00a7cNo client mod matches '" + want + "'." }); } return; }
        var show = function () {
          ModAPI.displayToChat({ msg: "\u00a7b\u00a7l== Client-side commands ==" });
          ids.forEach(function (k) {
            var h = C.help[k];
            ModAPI.displayToChat({ msg: "\u00a76" + h.title + ": " + h.lines.map(function (l) { return "\u00a7e" + l[0] + " \u00a77" + l[1]; }).join("\u00a78 | ") });
          });
        };
        if (!C.hasServer) { ev.preventDefault = true; show(); } // nobody on the server answers /modhelp
        else setTimeout(show, 450); // after the server's list
      } catch (e) { }
    });
  }
  if (!C.tabHooked) {
    C.tabHooked = true;
    try { // add client-side commands to the server's tab-completion answer (only for "/word" without a space)
      var H = ModAPI.hooks.methods, PN = ModAPI.is_1_12 ? "nmnps_SPacketTabComplete_processPacket" : "nmnps_S3APacketTabComplete_processPacket", o = H[PN];
      if (typeof o === "function") H[PN] = function (pkt) {
        try {
          var s = ModAPI.mc.getRef().$currentScreen, k = s && Object.keys(s).find(function (x) { return /^\$inputField/.test(x); });
          var f = k && s[k], tk = f && Object.keys(f).find(function (x) { return /^\$text\d*$/.test(x); });
          var txt = tk ? ModAPI.util.ustr(f[tk]) : "";
          if (/^\/[a-z0-9\-]*$/i.test(txt)) {
            var mine = [];
            Object.keys(C.help).forEach(function (id) { C.help[id].lines.forEach(function (l) { (l[0].match(/^\/[a-z0-9\-]+/) || []).forEach(function (c) { if (c.indexOf(txt.toLowerCase()) === 0 && mine.indexOf(c) < 0) mine.push(c); }); }); });
            if (mine.length) {
              var mk = Object.keys(pkt).find(function (x) { return /^\$matches/.test(x); }), old = pkt[mk], have = [];
              if (old && old.data) for (var i = 0; i < old.data.length; i++) have.push(ModAPI.util.ustr(old.data[i]));
              mine.forEach(function (c) { if (have.indexOf(c) < 0) have.push(c); });
              have.sort();
              pkt[mk] = ModAPI.array.object("java.lang.String", have.map(function (x) { return ModAPI.util.str(x); }));
            }
          }
        } catch (e) { }
        return o.apply(this, arguments);
      };
    } catch (e) { }
  }
  if (hasServer) C.hasServer = true;
  C.mods[owner] = true;
  if (lines && lines.length) C.help[owner] = { title: title, lines: lines };
  return C;
}


  /*@@SERVER_BEGIN*/
  function Server() {
    var G = globalThis, M2 = G.M2, ID = "minigames";
    var S = M2.store(ID, { best: {} }, { legacy: "move" });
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
      if (M2.busy(sender)) return;
      var W = M2.worldOf(p), key = kind + ":" + M2.pname(p);
      var job = M2.queueSet({ W: W, list: list, record: true });
      job.onDone = function (j) {
        info.dim = p.dimension;
        builds[key] = { W: W, undo: j.undo, info: info };
        M2.reply(sender, kind + " built (" + (j.changed || 0) + " blocks" + (j.skipped ? ", " + j.skipped + " skipped: unloaded chunk" : "") + "). /" + (kind === "parkour" ? "parkour" : kind === "spleef" ? "spleef-arena" : "arena") + " remove restores the terrain.");
        if (done) done(info);
      };
      M2.reply(sender, "Building " + kind + " (" + list.length + " blocks)...");
    }
    function remove(kind, sender, p) {
      var key = kind + ":" + M2.pname(p), b = builds[key];
      if (!b) return M2.reply(sender, "No " + kind + " built in this session (undo data is kept in memory only).", true);
      if (M2.busy(sender)) return;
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
    M2.addHelp(ID, "Minigames", [["/parkour start|stop|remove|best", "build + run a parkour course"], ["/spleef-arena [7-31]|start|remove", "spleef arena"], ["/arena build [9-41]|remove", "duel arena"]]);
    M2.cmd(ID, "parkour", { player: true, cheats: true, tab: function (a) { return a.length <= 1 ? ["start", "stop", "remove", "best"] : []; } }, function (sender, a, p) {
      var sub = (a[0] || "").toLowerCase(), name = M2.pname(p), key = "parkour:" + name;
      if (sub === "best") { var b = S.data.best[name]; return M2.reply(sender, b ? "Your best parkour time: " + b.toFixed(1) + " s" : "No finished run yet."); }
      if (sub === "remove") return remove("parkour", sender, p);
      if (sub === "stop") { delete runs[name]; return M2.reply(sender, "Parkour run stopped."); }
      if (sub !== "start") return M2.usage(sender, "/parkour start | stop | remove | best");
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
      var any = false; for (var rn in runs) { any = true; break; }
      if (!any) return;
      var ps = M2.tickPlayers();
      for (var i = 0; i < ps.length; i++) {
        var p = ps[i], name = M2.pname(p), r = runs[name];
        if (!r) continue;
        var c = r.course;
        if (!M2.alive(p) || (c.dim !== undefined && p.dimension !== c.dim)) { delete runs[name]; M2.say(p, M2.prefix + "\u00a7eRun ended."); continue; }
        if (c.kind === "spleef") {
          if (p.posY < c.floorY - 1.5 && p.getHealth() > 0) { M2.say(p, M2.prefix + "\u00a7cYou fell - eliminated after " + ((M2.tickCount - r.t0) / 20).toFixed(1) + " s!"); delete runs[name]; }
          continue;
        }
        if (p.posY < c.minY - 6) {
          r.falls++; p.fallDistance = 0; p.setPositionAndUpdate(c.start.x, c.start.y, c.start.z);
          M2.actionBar(p, "\u00a7eYou fell! Back to the start (falls: " + r.falls + ")");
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
    M2.cmd(ID, ["spleef-arena", "spleef"], { player: true, cheats: true, tab: function (a) { return a.length <= 1 ? ["start", "remove", "15", "21"] : []; } }, function (sender, a, p) {
      var sub = (a[0] || "").toLowerCase(), name = M2.pname(p), key = "spleef:" + name;
      if (sub === "remove") return remove("spleef", sender, p);
      if (sub === "start") {
        var B = builds[key]; if (!B) return M2.reply(sender, "Build an arena first: /spleef-arena [size].", true);
        M2.give(p, M2.stack("iron_shovel", 1, 0)); M2.syncInv(p);
        runs[name] = { t0: M2.tickCount, course: B.info };
        M2.teleport(p, B.info.cx + 0.5, B.info.floorY + 1, B.info.cz + 0.5);
        return M2.reply(sender, "Spleef started - break the snow under your opponents; don't fall into the clay pit!");
      }
      var size = a[0] ? parseInt(a[0], 10) : 15;
      if (!(size >= 7 && size <= 31)) return M2.usage(sender, "/spleef-arena [size 7-31] | start | remove");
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
    M2.cmd(ID, "arena", { player: true, cheats: true, tab: function (a) { return a.length <= 1 ? ["build", "remove"] : (a[0] === "build" ? ["21", "31"] : []); } }, function (sender, a, p) {
      var sub = (a[0] || "").toLowerCase();
      if (sub === "remove") return remove("arena", sender, p);
      if (sub !== "build") return M2.usage(sender, "/arena build [size 9-41] | remove");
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
    M2.onReset(ID, function () { builds = {}; runs = {}; });
    M2.log("minigames installed");
  }
  /*@@SERVER_END*/

  M2Client("m2-minigames", "Minigames", null, true);
  try { ModAPI.dedicatedServer.appendCode(M2Common); ModAPI.dedicatedServer.appendCode(Server); } catch (e) { console.error("[m2-minigames] install failed", e); }
})();
