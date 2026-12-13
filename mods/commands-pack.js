/* commands-pack: Chat Commands  (Arcade Campus, ModAPI / EaglerForgeInjector 2.7.x, EaglercraftX 1.8.8 + Eaglercraft 1.12.2)
 * /modhelp /sethome /home /delhome /heal /feed /fly /speed <n> /day /night /tpx x y z /gm <0-3|s|c|a|sp> /clear-weather
 * Implemented as real intercepts of the server's `processcommand` event (CommandHandler.executeCommand),
 * running inside the integrated-server worker. Works in singleplayer and when opened to LAN.
 * Needs the same permission as vanilla cheat commands (op level 2 / cheats on).
 */
(function CommandsPackMod() {
  try {
    ModAPI.meta.title("Chat Commands");
    ModAPI.meta.version("1.0.0");
    ModAPI.meta.description("/home /sethome /delhome /heal /feed /fly /speed /day /night /tpx /gm /clear-weather /modhelp");
    ModAPI.meta.credits("By Arcade Campus");
  } catch (e) { }

  // Runs ONLY inside the server worker (stringified). Must be self-contained.
  function ArcadeCommandsServer() {
    var G = globalThis;
    if (G.__arcadeCommandsInstalled) return;
    G.__arcadeCommandsInstalled = true;

    var PREFIX = "\u00a7b[Arcade] \u00a7r";
    var V12 = !!ModAPI.is_1_12; // same file runs on EaglercraftX 1.8.8 and on the moddable Eaglercraft 1.12.2
    var HELP = [
      ["/modhelp", "this list"],
      ["/sethome | /home | /delhome", "save / teleport to / delete your home (kept per world)"],
      ["/heal", "full health, extinguish fire"],
      ["/feed", "full hunger + saturation"],
      ["/fly", "toggle creative-style flight in any gamemode (double-tap jump)"],
      ["/speed <0-10>", "walking + flying speed multiplier (1 = normal)"],
      ["/day | /night", "set time of day"],
      ["/clear-weather", "stop rain and thunder"],
      ["/tpx <x> <y> <z>", "teleport, '~' means relative"],
      ["/gm <0-3|s|c|a|sp>", "change gamemode"]
    ];

    // ---------- persistence of homes: IndexedDB inside the worker, in-memory cache for sync access ----------
    var DB = "arcade_commands_pack", STORE = "kv", KEY = "homes";
    var homes = {};          // { "<worldFolder>|<player>": {x,y,z,yaw,pitch,dim} }
    var dbReady = false;
    function idb(cb) {
      try {
        var req = indexedDB.open(DB, 1);
        req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
        req.onsuccess = function () { try { cb(req.result); } catch (e) { console.error("[commands-pack] idb", e); } };
        req.onerror = function () { console.warn("[commands-pack] indexedDB unavailable, homes will not persist"); };
      } catch (e) { console.warn("[commands-pack] indexedDB unavailable, homes will not persist"); }
    }
    idb(function (db) {
      var r = db.transaction(STORE, "readonly").objectStore(STORE).get(KEY);
      r.onsuccess = function () { if (r.result) { for (var k in r.result) if (!homes[k]) homes[k] = r.result[k]; } dbReady = true; };
      r.onerror = function () { dbReady = true; };
    });
    function saveHomes() {
      idb(function (db) { db.transaction(STORE, "readwrite").objectStore(STORE).put(JSON.parse(JSON.stringify(homes)), KEY); });
    }
    function worldKey() {
      try {
        var S = ModAPI.server, k = Object.keys(S).find(function (x) { return /worldName/.test(x); });
        var v = S[k]; var name = ModAPI.util.ustr(v && v.getRef ? v.getRef() : v);
        if (name) return name;
      } catch (e) { }
      return "world";
    }

    // ---------- helpers ----------
    function reply(sender, msg, bad) {
      try {
        var comp = ModAPI.reflect.getClassById(V12 ? "net.minecraft.util.text.TextComponentString" : "net.minecraft.util.ChatComponentText").constructors[0](ModAPI.util.str(PREFIX + (bad ? "\u00a7c" : "\u00a7a") + msg));
        sender.addChatMessage(comp);
      } catch (e) { console.error("[commands-pack] reply failed", e); }
    }
    function allowed(sender) {
      try { var ok = sender.canCommandSenderUseCommand(2, ModAPI.util.str("")); return ok === undefined ? true : !!ok; } catch (e) { return true; }
    }
    function playerOf(sender, name) {
      var p = null;
      try { p = sender.getCommandSenderEntity(); } catch (e) { }
      if (!p || !p.getRef) { reply(sender, "/" + name + " can only be used by a player.", true); return null; }
      return p;
    }
    function vanilla(sender, text) {
      try { ModAPI.server.commandManager.executeCommand(sender.getRef ? sender.getRef() : sender, ModAPI.util.str(text)); return true; }
      catch (e) { console.error("[commands-pack] vanilla delegate failed", text, e); reply(sender, "Could not run '" + text + "': " + (e && e.message), true); return false; }
    }
    function num(tok, base) {
      if (tok === undefined) return NaN;
      if (tok.charAt(0) === "~") { var off = tok.length > 1 ? parseFloat(tok.slice(1)) : 0; return base + off; }
      return parseFloat(tok);
    }
    var GM = { "0": 0, s: 0, survival: 0, "1": 1, c: 1, creative: 1, "2": 2, a: 2, adventure: 2, "3": 3, sp: 3, spectator: 3 };

    var COMMANDS = {
      modhelp: function (sender, args) {
        reply(sender, "Arcade commands:");
        HELP.forEach(function (h) { reply(sender, "\u00a7e" + h[0] + " \u00a77- " + h[1]); });
      },
      sethome: function (sender, args, p) {
        var k = worldKey() + "|" + ModAPI.util.ustr(p.getName().getRef ? p.getName().getRef() : p.getName());
        homes[k] = { x: p.posX, y: p.posY, z: p.posZ, yaw: p.rotationYaw, pitch: p.rotationPitch, dim: p.dimension };
        saveHomes();
        reply(sender, "Home set at " + homes[k].x.toFixed(1) + ", " + homes[k].y.toFixed(1) + ", " + homes[k].z.toFixed(1));
      },
      delhome: function (sender, args, p) {
        var k = worldKey() + "|" + ModAPI.util.ustr(p.getName().getRef ? p.getName().getRef() : p.getName());
        if (homes[k]) { delete homes[k]; saveHomes(); reply(sender, "Home deleted."); } else reply(sender, "You have no home. Use /sethome.", true);
      },
      home: function (sender, args, p) {
        if (args[0] === "set") return COMMANDS.sethome(sender, [], p);
        if (args[0] === "del" || args[0] === "delete") return COMMANDS.delhome(sender, [], p);
        var k = worldKey() + "|" + ModAPI.util.ustr(p.getName().getRef ? p.getName().getRef() : p.getName());
        var h = homes[k];
        if (!h) return reply(sender, "You have no home. Use /sethome first.", true);
        if (h.dim !== p.dimension) return reply(sender, "Your home is in another dimension.", true);
        p.setPositionAndUpdate(h.x, h.y, h.z);
        reply(sender, "Welcome home!");
      },
      heal: function (sender, args, p) {
        p.setHealth(p.getMaxHealth());
        try { p.extinguish(); } catch (e) { }
        reply(sender, "Healed.");
      },
      feed: function (sender, args, p) {
        var fs = p.getFoodStats();
        // setFoodLevel/setFoodSaturationLevel are stripped by TeaVM in this build: write the (suffixed) fields instead
        var f = ModAPI.util.getNearestProperty ? fs.getRef() : null;
        if (f) {
          f[ModAPI.util.getNearestProperty(f, "$foodLevel")] = 20;
          f[ModAPI.util.getNearestProperty(f, "$foodSaturationLevel")] = 20.0;
        } else { fs.foodLevel = 20; fs.foodSaturationLevel = 20.0; }
        reply(sender, "Fed.");
      },
      fly: function (sender, args, p) {
        var cap = p.capabilities;
        var on = !cap.allowFlying;
        cap.allowFlying = on ? 1 : 0;
        if (!on) cap.isFlying = 0;
        p.sendPlayerAbilities();
        reply(sender, "Flight " + (on ? "enabled (double-tap jump to fly)" : "disabled") + ".");
      },
      speed: function (sender, args, p) {
        var n = parseFloat(args[0]);
        if (isNaN(n) || n < 0 || n > 10) return reply(sender, "Usage: /speed <0-10>  (1 = normal)", true);
        var cap = p.capabilities;
        if (V12) cap.flySpeed = 0.05 * n; else cap.setFlySpeed(0.05 * n); // setFlySpeed is stripped from the 1.12 build
        if (V12) { try { cap.walkSpeed = 0.1 * n; } catch (e) { } }
        else { try { cap.walkSpeed0 = 0.1 * n; } catch (e) { } }
        // walking speed in 1.8.8 is driven by the movementSpeed attribute (synced to the client)
        var SMA = ModAPI.reflect.getClassById("net.minecraft.entity.SharedMonsterAttributes").staticVariables;
        var attr = V12 ? SMA.MOVEMENT_SPEED : SMA.movementSpeed;
        p.getEntityAttribute(attr).setBaseValue(0.1 * n);
        p.sendPlayerAbilities();
        reply(sender, "Speed multiplier set to " + n + ".");
      },
      day: function (sender) { if (vanilla(sender, "time set 1000")) reply(sender, "It is now day."); },
      night: function (sender) { if (vanilla(sender, "time set 13000")) reply(sender, "It is now night."); },
      "clear-weather": function (sender) { if (vanilla(sender, "weather clear 1000000")) reply(sender, "Weather cleared."); },
      tpx: function (sender, args, p) {
        var x = num(args[0], p.posX), y = num(args[1], p.posY), z = num(args[2], p.posZ);
        if (isNaN(x) || isNaN(y) || isNaN(z) || args.length < 3) return reply(sender, "Usage: /tpx <x> <y> <z>   (use ~ for relative)", true);
        if (Math.abs(x) > 3e7 || Math.abs(z) > 3e7 || y < -64 || y > 4096) return reply(sender, "Coordinates out of range.", true);
        p.setPositionAndUpdate(x, y, z);
        reply(sender, "Teleported to " + x.toFixed(1) + ", " + y.toFixed(1) + ", " + z.toFixed(1));
      },
      gm: function (sender, args) {
        var m = GM[(args[0] || "").toLowerCase()];
        if (m === undefined) return reply(sender, "Usage: /gm <0|1|2|3|s|c|a|sp>", true);
        if (vanilla(sender, "gamemode " + m)) reply(sender, "Gamemode changed.");
      }
    };
    COMMANDS.clearweather = COMMANDS["clear-weather"];
    COMMANDS.sun = COMMANDS["clear-weather"];
    var NEEDS_PLAYER = { sethome: 1, delhome: 1, home: 1, heal: 1, feed: 1, fly: 1, speed: 1, tpx: 1 };

    ModAPI.addEventListener("processcommand", function (ev) {
      try {
        var raw = String(ev.command || "").trim();
        if (raw.charAt(0) === "/") raw = raw.slice(1);
        var parts = raw.split(/\s+/);
        var name = (parts.shift() || "").toLowerCase();
        var fn = COMMANDS[name];
        if (!fn || !Object.prototype.hasOwnProperty.call(COMMANDS, name)) return;
        ev.preventDefault = true;
        var sender = ev.sender;
        if (name !== "modhelp" && !allowed(sender)) return reply(sender, "You do not have permission to use /" + name + " (cheats are off).", true);
        var p = null;
        if (NEEDS_PLAYER[name]) { p = playerOf(sender, name); if (!p) return; }
        fn(sender, parts, p);
      } catch (e) {
        console.error("[commands-pack] command failed", e);
        try { ev.preventDefault = true; reply(ev.sender, "Command failed: " + (e && e.message), true); } catch (e2) { }
      }
    });
    console.log("[commands-pack] server commands installed");
  }

  try { ModAPI.dedicatedServer.appendCode(ArcadeCommandsServer); } catch (e) { console.error("[commands-pack] failed to install", e); }
})();
