    // ---- M6 helpers (inlined into every M6 server mod by build-m6.js; runs inside the integrated-server worker) ----
    var M6 = G.M6 = G.M6 || {};
    if (!M6.ver) {
      M6.ver = 1;
      M6.raw = function (x) { return x && x.getRef ? x.getRef() : x; };
      M6.wrap = function (x) { return x && x.getRef ? x : ModAPI.util.wrap(x); };
      // vanilla item / block by 1.8 registry name; 1.12 ModAPI keys may be the Items/Blocks field names (IRON_INGOT)
      var REN12 = { slime: "SLIME", melon_block: "MELON_BLOCK", hay_block: "HAY_BLOCK", dye: "DYE", lapis_block: "LAPIS_BLOCK" };
      M6.item = function (n) {
        var it = null;
        try { it = ModAPI.items[n] || (M2.is12 ? ModAPI.items[n.toUpperCase()] : null); } catch (e) { }
        if (!it) { var b = M6.block(n); if (b) try { it = ModAPI.util.getItemFromBlock(M6.raw(b)); } catch (e) { } }
        return it ? M6.raw(it) : null;
      };
      M6.block = function (n) {
        var b = null;
        try { b = ModAPI.blocks[n] || (M2.is12 ? ModAPI.blocks[REN12[n] || n.toUpperCase()] : null); } catch (e) { }
        return b ? M6.raw(b) : null;
      };
      var ISC = null;
      M6.stack = function (n, count, meta) { // raw ItemStack or null
        var it = M6.item(n); if (!it) return null;
        ISC = ISC || M2.cls("net.minecraft.item.ItemStack").constructors;
        return ISC[5](it, count || 1, meta || 0);
      };
      // stack count (1.12 renamed stackSize to an obfuscated getter/setter)
      M6.count = function (st) { st = M6.raw(st); if (!st) return 0; if (M2.is12) return st.$func_190916_E(); return st[M2.propOf(st, "$stackSize")] | 0; };
      M6.setCount = function (st, n) { st = M6.raw(st); if (M2.is12) st.$func_190920_e(n); else st[M2.propOf(st, "$stackSize")] = n; };
      M6.itemOf = function (st) { st = M6.raw(st); if (!st || M2.empty(st)) return null; return st.$getItem(); };
      M6.itemId = function (it) { try { return M2.cls("net.minecraft.item.Item").staticMethods.getIdFromItem.method(M6.raw(it)); } catch (e) { return -1; } };
      M6.meta = function (st) { try { return M6.raw(st).$getMetadata(); } catch (e) { return 0; } };
      M6.slots = function (p) { try { return p.inventory.getSizeInventory(); } catch (e) { return M2.invSlots; } };
      M6.slot = function (p, i) { var s = null; try { s = p.inventory.getStackInSlot(i); } catch (e) { } s = M6.raw(s); return M2.empty(s) ? null : s; };
      M6.setSlot = function (p, i, st) { p.inventory.setInventorySlotContents(i, st ? M6.raw(st) : (M2.is12 ? M2.EMPTY() : null)); };
      M6.give = function (p, st) { if (st) M2.give(p, st); };
      // potion effects: key -> [1.8 Potion field, 1.12 MobEffects field]
      var POT = { speed: ["moveSpeed", "SPEED"], slow: ["moveSlowdown", "SLOWNESS"], haste: ["digSpeed", "HASTE"], strength: ["damageBoost", "STRENGTH"],
        jump: ["jump", "JUMP_BOOST"], regen: ["regeneration", "REGENERATION"], resist: ["resistance", "RESISTANCE"], fireres: ["fireResistance", "FIRE_RESISTANCE"],
        nightvision: ["nightVision", "NIGHT_VISION"], absorb: ["absorption", "ABSORPTION"], poison: ["poison", "POISON"], weakness: ["weakness", "WEAKNESS"],
        saturation: ["saturation", "SATURATION"], blind: ["blindness", "BLINDNESS"], waterbreath: ["waterBreathing", "WATER_BREATHING"], wither: ["wither", "WITHER"] };
      var PEC = null;
      M6.potion = function (key) {
        var k = POT[key]; if (!k) return null;
        if (M2.is12) return M2.cls("net.minecraft.init.MobEffects").staticVariables[k[1]] || null;
        var P = M2.cls("net.minecraft.potion.Potion").staticVariables[k[0]];
        return P ? P[M2.propOf(P, "$id")] : null;
      };
      M6.effect = function (ent, key, secs, amp, quiet) { // ent: wrapped or raw EntityLivingBase
        var pot = M6.potion(key); if (pot == null) return false;
        PEC = PEC || M2.cls("net.minecraft.potion.PotionEffect").constructors.find(function (c) { return c.length === (quiet ? 5 : 3); }) || M2.cls("net.minecraft.potion.PotionEffect").constructors.find(function (c) { return c.length === 3; });
        var pe = PEC.length === 5 ? PEC(pot, Math.round(secs * 20), amp | 0, 1, 0) : PEC(pot, Math.round(secs * 20), amp | 0);
        M6.raw(ent).$addPotionEffect(pe);
        return true;
      };
      M6.isA = function (n, e) { return M2.isA(n, M6.raw(e)); };
      M6.vanilla = function (sender, text) { // run a vanilla command as the sender
        try { ModAPI.server.commandManager.executeCommand(M6.raw(sender), ModAPI.util.str(text)); return true; }
        catch (e) { console.error("[M6] vanilla command failed", text, e); return false; }
      };
      M6.broadcast = function (msg) { M2.players().forEach(function (p) { M2.say(p, msg); }); };
      M6.dist = function (a, b) { var dx = a.posX - b.posX, dy = a.posY - b.posY, dz = a.posZ - b.posZ; return Math.sqrt(dx * dx + dy * dy + dz * dz); };
      M6.entName = function (raw) {
        try { var s = M2.cls("net.minecraft.entity.EntityList").staticMethods.getEntityString.method(raw); if (s) return ModAPI.util.ustr(s); } catch (e) { }
        try { return ModAPI.util.ustr(ModAPI.util.wrap(raw).getName().getRef ? ModAPI.util.wrap(raw).getName().getRef() : ModAPI.util.wrap(raw).getName()); } catch (e) { }
        return "?";
      };
      M6.hostile = function (raw) { return M2.isA("net.minecraft.entity.monster.IMob", raw) || M2.isA("net.minecraft.entity.monster.EntityMob", raw) || M2.isA("net.minecraft.entity.monster.EntitySlime", raw) || M2.isA("net.minecraft.entity.monster.EntityGhast", raw); };
    }
