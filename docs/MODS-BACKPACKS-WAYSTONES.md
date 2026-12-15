# TRACK M5: Backpacks + Waystones (stage7)

Status: **done on 1.8.8 and 1.12.2-fixed.** Tested with all 64 mods from live main (@86d2a47, which has the same ids as
d4c5ab2: that commit only adds textures/icons) plus these 2, so 66 mods. Nothing was committed and `/home/stealzers/arcade/Minecraft` was not edited.

## Deliverables
| file | what |
|---|---|
| `stage7/Minecraft/mods/m5-backpacks.js` (158 KB) | built mod, one file for both versions |
| `stage7/Minecraft/mods/m5-waystones.js` (168 KB) | built mod, one file for both versions |
| `stage7/Minecraft/mods/tex/m5-backpacks/*.png` (6), `tex/m5-waystones/*.png` (3) | Gemini textures copied from `tex-out/` (16x16 RGBA). Copy them to `Minecraft/mods/tex/` |
| `stage7/mods-m5.json` | the 2 full mods.json entries to append (`versions: ["1.8.8","1.12.2"]`) |
| `stage7/src-m5/` | sources + `build.py` + `ids.json` (union table). Build with `python3 build.py [--to dir]`. It validates ids and runs `node --check` |
| `stage7/test-m5/` | Playwright/CDP harness + results (`res_*_{i112,j188,pi112,pj188}.json` = the final runs) |
| `stage7/screenshots-m5/` | `j188-*`, `pj188-*` (1.8.8, canvas fallback textures), `i112-*`, `pi112-*` (1.12, see note), `g188-*` (Gemini PNGs) |

## Fixed-id de-confliction (done in this resume)
* The live repo's M6 wand packs register items with **fixed ids 4400-4408**. These ids come from the `/*@wands*/` headers
  and get merged into the shared table. The old M5 build had **leather/iron/diamond_backpack at 4400-4402**, which was a real collision.
* New ids: **backpacks 4420 / 4421 / 4422**. Unchanged: `warp_scroll` 4410, and the `waystone` block (v112 3090, v188 3090, 1.8.8 ItemBlock 4371).
  The backpacks were never shipped, so no existing item changed id. Stage6 ids are unchanged, and `build.py` checks this.
* `src-m5/ids.json` is now the union table: stage6 (73 blocks / 71 items) + the 9 wands + the 4 m5 items = 84 items. `build.py` now reads
  the live `Minecraft/src/m6/wands/*.js` headers and fails if a wand id is missing or different, so a future wand renumber is caught.
  This replaces the old "4405-4408 reserved" rule.
* Each m5 mod merges only the entries that are missing into `globalThis.__arcadeIdTable`, and never overwrites. Load order does not matter.
* Verified in-game with all 66 mods, on the client and the server worker, on both versions: every arcade item/block is at its table id,
  `getItemById(id) === item`, **`__arcadeIdErrors` = [] / []**, 0 duplicate ids, 0 missing, 0 console errors (`res_all_i112.json`, `res_all_j188.json`).

## Per-feature status (final runs: 1.12 = i112/pi112, 1.8.8 = j188/pj188; all with 66 mods)
| feature | 1.8.8 | 1.12.2 | notes |
|---|---|---|---|
| Backpacks: 3 tiers (9/18/27 slots), real container GUI | PASS | PASS | vanilla chest GUI; 45/54/63 slots incl. player inv |
| Contents in item NBT (`ArcBP`: Id, Size, Items, Used, Color), write on change | PASS | PASS | `nbt_written`, `nbt_roundtrip`, `close_reopen` |
| Dupe safety: can't move/drop/hotkey/shift-click the open backpack, no backpack-in-backpack, forced insert ejected, GUI auto-closes when the backpack leaves the inv (death drop), copied backpacks get a new Id | PASS | PASS | `no_self`, `eject`, `auto_close`, `death_drop` |
| Recipes: craft, wrong recipe refused, dye + dye mixing, upgrade L→I→D keeps contents/colour, plain dye recipe not stolen | PASS | PASS | `craft *` |
| Persistence: Save & Quit + **page reload**: backpacks in inv, in a chest, on the ground; waystone blocks + data | PASS | PASS | `res_persist_p*.json` (`same` all true), then GUI travel + backpack GUI after reload |
| Waystones: place named (anvil name) / auto-named, discovery, per-world storage (level.dat game rule) | PASS | PASS | |
| Travel menu (real GUI click), same-dim travel | PASS | PASS | |
| XP cost (refused w/o XP, charged), cooldown, Warp Scroll consumed | PASS | PASS | |
| Cross-dimension Overworld↔Nether (target chunk unloaded), no portal built, records kept, TPS normal | PASS | PASS | `res_dim_*` |
| `/waystone` list/name/forget/config/usage, `/modhelp` (+ `/modhelp backpacks`), `/backpack` | PASS | PASS | |
| Pickaxe harvest keeps the name, removed from the list | PASS | PASS | |
| Waystone menu dupe probe (every click type on menu slots) | PASS | PASS | inventory + menu unchanged, no cursor items |
| Creative "Arcade Mods" tab (156 entries) + search by name | PASS | PASS | backpack→3, waystone→2, scroll→1 |
| Textures: `mods/tex/m5-*/*.png` override, canvas fallback when missing | PASS | PASS | probe PNGs: 9/9 loaded (1.12). No PNGs: 9 fallbacks (1.8.8). Gemini PNGs: see below |
| Gemini PNGs from `tex-out/` in-game | PASS | (override path PASS) | 1.8.8 with 66 mods: `ArcadeTex.loaded` 9/9, 0 fallbacks. Screenshots `g188-*`: tinted backpacks, scroll, waystone block. The 6 backpack bases are greyscale, so leather-style dye tinting works. Same run: a real Shift-click on the iron backpack into the open diamond backpack was refused, and the warp scroll moved in |
| Tick cost (server, 30 s profile) | 1.6 µs/tick | 1.5 µs/tick | m5 tick handler; max 0.1 ms; avg MSPT 2-3 ms with 66 mods |

## Honest caveats
* **Harness, not the mod:** in this headless Chromium, the synthetic canvas right-click is often not delivered as a "use" in these runs. That
  happened on both versions and also after a page reload. When no GUI opened, the tests fell back to the client's own `Minecraft.rightClickMouse()`,
  which is the same code path and sends the same packet to the server. Every fallback is counted in the result files
  (`_harness_*fallback*`). Menu slot clicks, shift-clicks and inventory clicks are real mouse events. Earlier runs (Dec 13/14,
  res_ws_w112, res_ws_fin188) passed with real canvas right-clicks only.
* t_ws was changed to use a 30 s cooldown during its own test, and it records `secondsAfterPaidTrip`. The reason: the slow right-click retries plus
  slow headless screenshots took longer than the 10 s default, which made the earlier "cooldown FAIL" a false failure. The cooldown logic itself was not changed.
* A `waystonex0` stack in the 1.8.8 results is a harness artifact: the test places by calling `onItemUse` directly, and the vanilla packet handler,
  which clears 0-size stacks, is skipped.
* The `i112-*` screenshots show magenta probe textures. That is deliberate: it is the PNG-override test. The final Gemini-texture check is `g188-*`.
* Not tested: LAN multiplayer with two real clients (only single-player + integrated server), the End dimension (same code path as the Nether),
  and Firefox (all runs used headless Chromium/SwiftShader).
