/* m2-chatplus: Chat Plus (Arcade Campus M2, ModAPI / EaglerForgeInjector 2.7.x, EaglercraftX 1.8.8 + Eaglercraft 1.12.2)
 * Client side:  &a / &l / &r ... colour codes in any chat line are shown as real colours (vanilla refuses the section sign in typed
 *               chat, so the conversion happens when the line is displayed); /timestamps [on|off] prefixes chat lines with [HH:MM];
 *               /clear chat (or /clearchat) empties the chat window.
 * Server side:  /nick <name|off> (colour codes allowed; shown in chat + death messages), /note <text>, /notes, /note del <n>|clear
 *               (personal notes, per world), /rules [add <text>|del <n>|reset] (editing needs cheats), /seed, /coords, /ping.
 * v1.2.0 (stage6): data per world (v4 shared it between all worlds), nicknames cannot impersonate (no '\u00a7', 3-24 chars),
 * /ping shows the real server tick time, tab completion, chat hook only rebuilds lines that contain '&' codes.
 */
(function M2ChatPlusMod() {
  try {
    ModAPI.meta.title("Chat Plus");
    ModAPI.meta.version("1.2.0");
    ModAPI.meta.description("Colour codes, /nick /note /notes /rules /seed /coords /ping /timestamps /clear chat");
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
    var G = globalThis, M2 = G.M2, H = ModAPI.hooks.methods, ID = "chatplus";
    var S = M2.store(ID, { nicks: {}, notes: {}, rules: null }, { legacy: true });
    var DEF_RULES = ["Be kind to other players.", "No griefing: don't break or steal builds that aren't yours.", "No cheating on survival worlds (cheats are for creative play).", "Ask before using TNT or lava near other people's builds.", "Have fun!"];
    function rules() { return S.data.rules || DEF_RULES; }
    function color(s) { return String(s).replace(/&([0-9a-fk-or])/gi, "\u00a7$1"); }
    function pn(p) { return M2.pname(p); }
    M2.addHelp(ID, "Chat Plus", [
      ["/nick <name>|off", "nickname, &-colour codes allowed"], ["/note <text>", "save a personal note"], ["/notes", "list notes (/note del <n>, /note clear)"],
      ["/rules", "server rules (/rules add|del|reset with cheats)"], ["/seed", "world seed"], ["/coords", "position, facing, biome"], ["/ping", "server tick time"]
    ]);
    // ---- /nick: hook EntityPlayer.getDisplayName (chat, death messages) ----
    var CCT = M2.cls(M2.N.chat).constructors[0], NICKJ = {};
    M2.around("nmep_EntityPlayer_getDisplayName", ID, function (call, args) {
      try {
        var nicks = S.data.nicks;
        for (var any in nicks) { // only when somebody has a nick
          var nick = nicks[M2.pname(args[0])];
          if (nick) return CCT(NICKJ[nick] || (NICKJ[nick] = ModAPI.util.str(color(nick) + "\u00a7r")));
          break;
        }
      } catch (e) { }
      return call();
    });
    M2.cmd(ID, "nick", { player: true, tab: function () { return ["off"]; } }, function (sender, a, p) {
      var raw = a.join(" ").trim(), n = pn(p);
      if (!raw) return M2.reply(sender, "Your nickname: " + (S.data.nicks[n] ? color(S.data.nicks[n]) : "none") + "\u00a7a. Usage: /nick <name> | /nick off  (colour codes: & followed by 0-9 / a-f)");
      if (raw.toLowerCase() === "off" || raw.toLowerCase() === "reset") { delete S.data.nicks[n]; S.save(); return M2.reply(sender, "Nickname removed."); }
      if (raw.indexOf("\u00a7") >= 0) return M2.reply(sender, "Use & colour codes (e.g. &a), not the section sign.", true);
      var plain = raw.replace(/&[0-9a-fk-or]/gi, "");
      if (plain.length < 3 || plain.length > 24 || !/^[\w .\-]+$/.test(plain)) return M2.reply(sender, "Nickname must be 3-24 letters, digits, spaces, _ . or -.", true);
      var taken = M2.players().some(function (q) { var qn = M2.pname(q); return qn !== n && qn.toLowerCase() === plain.toLowerCase(); });
      if (taken) return M2.reply(sender, "That is another player's name.", true);
      S.data.nicks[n] = raw; S.save();
      M2.reply(sender, "Your nickname is now " + color(raw) + "\u00a7a.");
    });
    // ---- notes ----
    M2.cmd(ID, ["note", "notes"], { player: true, tab: function (a) { return a.length <= 1 ? ["list", "del", "clear"] : []; } }, function (sender, a, p, cmdName) {
      var n = pn(p), list = S.data.notes[n] || (S.data.notes[n] = []);
      var sub = (a[0] || "").toLowerCase();
      if (cmdName === "notes" || !a.length || sub === "list") {
        if (!list.length) return M2.reply(sender, "You have no notes. Add one with /note <text>.");
        M2.reply(sender, "Your notes (" + list.length + "):");
        list.forEach(function (t, i) { M2.say(sender, "  \u00a7e" + (i + 1) + ". \u00a7f" + color(t)); });
        return;
      }
      if (sub === "clear") { S.data.notes[n] = []; S.save(); return M2.reply(sender, "All notes deleted."); }
      if (sub === "del" || sub === "delete") {
        var i = parseInt(a[1], 10) - 1;
        if (!(i >= 0 && i < list.length)) return M2.usage(sender, "/note del <1-" + Math.max(1, list.length) + ">  (see /notes)");
        list.splice(i, 1); S.save(); return M2.reply(sender, "Note " + (i + 1) + " deleted.");
      }
      var text = a.join(" ");
      if (text.length > 200) return M2.reply(sender, "Note too long (max 200 characters).", true);
      if (list.length >= 30) return M2.reply(sender, "Too many notes (max 30). Delete some with /note del <n>.", true);
      list.push(text); S.save();
      M2.reply(sender, "Note " + list.length + " saved.");
    });
    // ---- rules ----
    M2.cmd(ID, "rules", { player: false, tab: function (a) { return a.length <= 1 ? ["add", "del", "reset"] : []; } }, function (sender, a) {
      var sub = (a[0] || "").toLowerCase();
      if (sub) {
        if (!M2.allowed(sender)) return M2.reply(sender, "You do not have permission to edit the rules (needs cheats / op).", true);
        var r = rules().slice();
        if (sub === "add") { var t = a.slice(1).join(" "); if (!t) return M2.usage(sender, "/rules add <text>"); if (r.length >= 20) return M2.reply(sender, "Max 20 rules.", true); r.push(t.slice(0, 160)); }
        else if (sub === "del") { var i = parseInt(a[1], 10) - 1; if (!(i >= 0 && i < r.length)) return M2.usage(sender, "/rules del <1-" + r.length + ">"); r.splice(i, 1); }
        else if (sub === "reset") r = null;
        else return M2.usage(sender, "/rules | /rules add <text> | /rules del <n> | /rules reset");
        S.data.rules = r; S.save();
      }
      M2.reply(sender, "Server rules:");
      rules().forEach(function (t, i) { M2.say(sender, "  \u00a7e" + (i + 1) + ". \u00a7f" + color(t)); });
    });
    M2.cmd(ID, "seed", { player: false }, function (sender) {
      var W = null;
      try { var e = sender.getCommandSenderEntity(); if (e && e.getRef && M2.isA("net.minecraft.entity.player.EntityPlayerMP", e.getRef())) W = M2.worldOf(e); } catch (x) { }
      if (!W) W = ModAPI.server.worldServers[0];
      M2.reply(sender, "World seed: \u00a7e" + String(W.getSeed()));
    });
    M2.cmd(ID, "coords", { player: true }, function (sender, a, p) {
      var W = M2.worldOf(p), x = Math.floor(p.posX), y = Math.floor(p.posY), z = Math.floor(p.posZ), biome = "?";
      try { biome = M2.biomeName(W, M2.bp(x, 64, z)); } catch (e) { }
      var yaw = ((p.rotationYaw % 360) + 360) % 360, dir = ["south", "south-west", "west", "north-west", "north", "north-east", "east", "south-east"][Math.floor((yaw + 22.5) / 45) % 8];
      var dim = { "-1": "Nether", "0": "Overworld", "1": "End" }[String(p.dimension)] || ("dim " + p.dimension);
      M2.reply(sender, "XYZ \u00a7e" + x + " " + y + " " + z + "\u00a7a  facing " + dir + ", biome " + biome + ", " + dim);
    });
    M2.cmd(ID, "ping", { player: false }, function (sender) {
      var P = M2.perf || { ema: 0 }, ms = P.ema || 0;
      M2.reply(sender, "Ping: \u00a7e0 ms\u00a7a (integrated server, no network). Server tick time " + ms.toFixed(1) + " ms = " + Math.min(20, 1000 / Math.max(50, ms)).toFixed(1) + " TPS. /lag for details.");
    });
    M2.log("chatplus installed");
  }
  /*@@SERVER_END*/

  // ---------------- client side ----------------
  (function Client() {
    M2Client("m2-chatplus", "Chat Plus", [["/timestamps [on|off]", "[HH:MM] before chat lines"], ["/clear chat", "empty the chat window"], ["(ampersand + 0-9/a-f/k-o/r)", "colour codes in chat"]], true);
    var state = { ts: false };
    try { state.ts = localStorage.getItem("m2.chat.ts") === "1"; } catch (e) { }
    function say(msg) { try { ModAPI.displayToChat({ msg: "\u00a7b[Chat+] \u00a7r" + msg }); } catch (e) { } }
    ModAPI.addEventListener("sendchatmessage", function (ev) {
      try {
        var m = String(ev.message || "").trim().toLowerCase().replace(/\s+/g, " ");
        if (m === "/clear chat" || m === "/clearchat") {
          ev.preventDefault = true;
          ModAPI.mc.ingameGUI.persistantChatGUI.clearChatMessages();
        } else if (m === "/timestamps" || m === "/timestamps on" || m === "/timestamps off") {
          ev.preventDefault = true;
          state.ts = m === "/timestamps" ? !state.ts : m.endsWith("on");
          try { localStorage.setItem("m2.chat.ts", state.ts ? "1" : "0"); } catch (e) { }
          say("Chat timestamps " + (state.ts ? "\u00a7aON" : "\u00a7cOFF"));
        } else if (m.indexOf("/timestamps ") === 0) { ev.preventDefault = true; say("\u00a7cUsage: /timestamps [on|off]"); }
      } catch (e) { console.error("[chatplus] client cmd", e); }
    });
    try {
      var name = "nmcg_GuiNewChat_printChatMessageWithOptionalDeletion", H = ModAPI.hooks.methods, orig = H[name];
      var V12 = !!ModAPI.is_1_12;
      var CCT = ModAPI.reflect.getClassById(V12 ? "net.minecraft.util.text.TextComponentString" : "net.minecraft.util.ChatComponentText").constructors[0];
      var FMT = V12 ? "nmut_TextComponentBase_getFormattedText" : "nmu_ChatComponentStyle_getFormattedText";
      var UNF = V12 ? "nmut_TextComponentBase_getUnformattedText" : "nmu_ChatComponentStyle_getUnformattedText";
      var APP = V12 ? "nmut_TextComponentBase_appendSibling" : "nmu_ChatComponentStyle_appendSibling";
      if (typeof orig !== "function") throw new Error("print method missing");
      H[name] = function (self, comp, id) {
        if (ModAPI.util.isCritical()) return orig.apply(this, arguments);
        var c = comp;
        try {
          var txt = ModAPI.util.ustr(H[FMT](comp));
          if (txt.indexOf("&") >= 0 && /&[0-9a-fk-or]/i.test(txt)) c = CCT(ModAPI.util.str(txt.replace(/&([0-9a-fk-or])/gi, "\u00a7$1")));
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
