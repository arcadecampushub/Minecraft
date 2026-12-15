# TRACK-WORLDCONV — in-browser World Converter

**Status: done.** All 12 version-to-version directions and .zip export/import work. Each direction was tested in the real target client.
Nothing was committed, pushed or edited in `/home/stealzers/arcade/Minecraft` or `/home/stealzers/arcade/site`.

## Deliverables

| What | Where |
|---|---|
| Converter page (same origin as the games, reads/writes their IndexedDB) | `stage7/Minecraft/tools/world-converter.html` + `.js`, `-core.js`, `-worker.js`, `-data.js`, `.css` → deploy as `Minecraft/tools/` |
| Mods-menu button (Share tab → **Convert worlds**, opens the converter with `?from=<this version>`) | `stage7/mods-menu-worldconv.patch` (regenerated against current `mods-menu.js`, main @86d2a47; `git apply --check` passes) |
| Website button (Minecraft page, "Move your worlds" section) | `stage7/site-snippets/world-converter-button.html` (the anchor lines in `site/minecraft.html` are still current) |
| Tests / harness / results | `stage7/worldconv-test/` (`t_*.py`, `res_*.json`, `run_*.log`, `dumps/`, `node_rt.js`) |
| Screenshots | `stage7/screenshots-worldconv/` |

`stage7/worlds/` is an earlier prototype called `worlds.html`. The `tools/world-converter*` files replace it, so don't deploy it.

## 64-mod id table (updated this round)

- `worldconv-test/make_ids_union.py` builds `ids_union.json` from **every** live mod in `Minecraft/mods/*.js`. It reads each mod's embedded `var IDS` table plus the per-mod `IDS.items[k]` extensions that the wand packs use. The result has 72 mod blocks and 80 mod items, including `frost/wind/storm/swiftness/guardian/purify/leap/gravity/golem_wand` = 4400-4408. The script found no id conflicts. `gen_data.py` then regenerates `world-converter-data.js` from it. Re-run both whenever a content mod is added.
- `world-converter-core.js`:
  - Mod item numeric ids are now resolved too.
  - Mod wands/staffs going to a client without mods (1.5.2, old 1.12.2) become a **blaze rod**. This used to be a stick.
- All 64 mods are listed for both 1.8.8 and 1.12.2 in `mods.json`, so the world's mod list (`achMods.v3`) is copied in full between them. Mods that are actually used are added as well (`modsUsed`), so a wand item in a chest pulls its wand pack in.

## Status per direction

Notes:
- **Tested in target client** means the converted world was opened in the real target client and checked live where a ModAPI REPL exists (1.8.8, 1.12.2 fixed), plus the data the client saved afterwards.
- Old 1.12.2 and 1.5.2 have no ModAPI. For those, the check is: the client loaded the world (screenshot) and saved it again, and the saved data matched the converted data.
- **Scene** = a test build of 357-361 checked block positions with vanilla and mod blocks, a chest, a sign, named mobs, an armor stand, the player's inventory and position, and a Nether marker.

| From → To | Status | Verified | What is lost / changed |
|---|---|---|---|
| 1.8.8 → 1.12.2 fixed | **works** | A: scene 357/357 live, chest/sign/inv/named mobs/armor stand live, mod list copied, Nether via portal. **W (new): all 9 wands + ruby + ruby_block live in chest/inventory, ids 4400-4408** | Nothing. `concrete_*` mod blocks become real vanilla concrete. |
| 1.12.2 fixed → 1.8.8 | **works** | C1: live scene 361/361 | 1.9-1.12 blocks become the closest block: concrete → the concrete mod block (when mods are on) or stained clay; shulker box → chest; purpur/end rod/magma/bone/observer etc. → similar blocks. 1.9+ items become similar items (elytra → leather chestplate, shulker shell → dye, magma → netherrack); totem of undying is dropped. |
| **1.8.8 → 1.12.2 → 1.8.8 round trip** | **works** | B: chest, sign, inventory and named mobs identical to the original, Nether marker live. **W (new): wands and mod blocks identical after the round trip, opened live in 1.8.8 with the wand packs loaded.** node_rt: 0 block/TE/entity diffs | Nothing. |
| 1.8.8 → 1.5.2 | **works** | D1 + N: saved data = converted data (357/357); opened in 1.5.2 incl. the Nether (`N188to152-6-nether-manual.png`) | 1.5.2 has no mods: mod blocks/items become vanilla (ruby → emerald, wands → blaze rod, mod lamps → glowstone …). 1.7/1.8 blocks become close 1.5.2 ones (granite/diorite/andesite → stone, prismarine/slime/hay/stained clay → wool, stained glass → glass, red sandstone → sandstone, acacia/dark oak → other woods). Lost entirely: carpets, banners, armor stands, horse armor. Mob names stay in the data, but 1.5.2 does not show them (it has no name tags). Sign colours/JSON become plain text. |
| 1.12.2 fixed → 1.5.2 | **works** | C2: opened in 1.5.2, saved data = converted (359/359) | Same as 1.8.8 → 1.5.2, plus the 1.12.2 → 1.8 losses. |
| 1.5.2 → 1.8.8 | **works** | D3: live scene 361/361 | Nothing (1.5.2 is a subset). |
| 1.5.2 → 1.12.2 fixed | **works** | F5 (and D2): opened, saved data = converted (359/359) | Nothing. |
| 1.5.2 → 1.12.2 old | **works** | F4: opened, saved = converted | Nothing. |
| 1.8.8 → 1.12.2 old | **works** | F1: opened (screenshot), saved = converted (359/359); W: data check, wands → blaze rods | No mods: mod blocks/items become vanilla (closest). Vanilla content is kept (concrete becomes real concrete). |
| 1.12.2 old → 1.8.8 | **works** | F2: live scene 361/361 | Same as 1.12.2 fixed → 1.8.8. |
| 1.12.2 old → 1.12.2 fixed (and back) | **works** | C3/C4: opened, saved = converted, live 361/361 | Nothing. Both clients share one IndexedDB world list, so the converter copies the world under a new name and fixes up mod/vanilla ids. |
| 1.12.2 old → 1.5.2 | **works** | F3: saved = converted (359/359). **Re-tested this round: loads and plays in 1.5.2** (`FOldto152-8-ingame-verified.png`, integrated-server log: "logged in … at (-166.5, 94, 258.5)") | Same as 1.12.2 → 1.5.2. |
| 1.12.2 fixed → 1.12.2 old | **works** | C3: opened in old 1.12.2, saved = converted | Mod blocks/items become vanilla. |
| **.zip export** (any version) | **works** | E: a normal Java Edition Anvil world (`region/*.mca`, `level.dat`, `players`/`playerdata`, `DIM-1`) + `arcade-world.json` (mods, source version). "Vanilla blocks only" option for real Java Edition. W: exported the wands world (831 KB) | The vanilla-only export replaces mod blocks/items. |
| **.zip import** (to any version) | **works** | E: import into 1.8.8, 0 diffs vs original, opened live, mod list restored; into 1.12.2. **W (new): wands zip → 1.12.2 fixed, wands + full mod list restored** | Other players' `.dat` files are not copied. |

The converter never touches the source world. It never overwrites a world either: if the name is already taken it refuses and asks for another name (shown in red in the UI). No direction had to be disabled.

## Fixed / found this round

- "Old 1.12.2 → 1.5.2 doesn't open" was a **test-harness timing bug**, not a converter bug. The harness clicked the world list before 1.5.2 had finished drawing it, so the click landed on nothing.
  - The offline comparison already showed the output matched the working 1.12.2 fixed → 1.5.2 output.
  - With worker-console capture (`t_open152w.py`), the 1.5.2 integrated server loads the world and the player spawns in the scene.
- The scratch test site (`worldconv-test/www`) was refreshed for the current repo state:
  - All 64 live mods are now linked.
  - `mods.json` is the current one + the test-only `zz-dev-probe`.
  - `mods-menu.js` is the current file + the patch.
- Patch verified in the real clients: the Share tab shows **Convert worlds** in 1.8.8 and 1.5.2. It opens `tools/world-converter.html?from=188` / `?from=152` with that source tab preselected (`menu-*.png`).

## Known limits (honest)

- Player data of other players and `data/` files (maps, scoreboards, villages) are not copied between different versions. The report lists them under "Not copied".
- Headless screenshots show mod item icons as dark placeholders, both in the source world and in the converted one. That's the headless renderer, not the converter. The item ids and names were checked through the game's item registry.
- The old 1.12.2 and 1.5.2 clients have no ModAPI. For those targets, "live" means: the world loaded and played (screenshot / server log), and the data the client saved again matched the converted data.
