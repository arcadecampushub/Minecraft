# TRACK MB – gameplay/command mods on the moddable 1.12.2 client (+ 4 new mods for both versions)

**Result:** all 17 batch-B mods run on the moddable 1.12.2 build, and 4 new mods (elevators, XP bottler, mob heads, pockets) run on **both** 1.8.8 and 1.12.2.
Each mod is **one file shared by both versions**. Version differences are handled inside the file with `ModAPI.is_1_12`, so no `files` map is needed.
The changed files were re-tested on the live 1.8.8 client and gave the same results as before.
Clients tested: **1.12.2** = `stage5/Minecraft/1.12.2-fixed/index.html` (R5 build, served at `/1.12.2-fixed/`), **1.8.8** = `Minecraft/1.8.8/index.html` (live).
Nothing in `Minecraft/` was edited, committed or pushed.

## Deliverables
| path | what |
|---|---|
| `stage5/Minecraft/mods/commands-pack.js`, `gamerules-pack.js` | ported (shared 1.8.8 + 1.12.2) |
| `stage5/Minecraft/mods/m2-*.js` (14) | ported; the M2 server runtime was bumped to **v4** and now handles both versions |
| `stage5/Minecraft/mods/m4-elevators.js`, `m4-xpbottler.js`, `m4-mobheads.js`, `m4-pockets.js` | **new**, both versions |
| `qol-pack.js` | **unchanged**: the live file already works on 1.12.2. Only its manifest entry changes (`versions`) |
| `stage5/mods-112-gameplay.json` | 21 full manifest entries (17 updated to `version 1.1.0`, `versions:["1.8.8","1.12.2"]`, plus 4 new). Replace by id and append the m4 entries |
| `stage5/src-mb/` | readable sources plus `build.py` (inlines `common_server.js` into m2-/m4-; `python3 stage5/src-mb/build.py`) |
| `stage5/src-mb/tests/` | dev-only test tooling and the raw result JSONs (`results/res_*_{1.8,1.12}.json`) |
| `stage5/screenshots-mb/` | 13 screenshots (listed at the end) |

No libs or textures (no new blocks or items), and `affectsWorld:false` for every entry. The m4 mods use vanilla blocks and items only.

## What had to change for 1.12 (this injected 1.12 build keeps many 1.8-era names)
* Chat component `net.minecraft.util.text.TextComponentString`; `BlockPos` is in `net.minecraft.util.math`.
* `ModAPI.server.playerList`; `player.getServerWorld()`; the entity world field is `$world`.
* The harvest hook is `nmsm_PlayerInteractionManager_tryHarvestBlock`.
* `World.getBiome(pos).getBiomeName()`.
* `SharedMonsterAttributes.MOVEMENT_SPEED` / `MAX_HEALTH`.
* Empty inventory slots hold `ItemStack.EMPTY` (`ItemStack.staticVariables.field_190927_a`), not `null`. There are 41 slots (off-hand).
* `PlayerCapabilities.setFlySpeed` is **dead-code-eliminated** in 1.12, so the mods write the `flySpeed` field.
* `Item.getUnlocalizedName()` needs a stack, so the mods use `stack.getUnlocalizedName()`.
* **instantMine:** `onBlockClicked` is inlined in 1.12. The 1.12 branch hooks `nmn_NetHandlerPlayServer_processPlayerDigging` (START_DESTROY_BLOCK) and then harvests.
* All of this lives in the M2 runtime (`M2.is12`, `M2.N.*`, `M2.worldOf`, `M2.empty/EMPTY`, `M2.invSlots`, `M2.heldItem`, `M2.biomeName`, `M2.setFlySpeed`) or in small `V12` branches. The 1.8.8 code paths are unchanged (diff of `commands-pack.js`: header, `V12` flag, chat class, `/speed` lines).

## Per-mod status (observed game state; real game, all mods loaded together; S = survival with cheats)
PASS means the listed check was run on that client and the state changed as expected (values in `tests/results`).
| mod | check | 1.12.2 | 1.8.8 |
|---|---|---|---|
| commands-pack | `/sethome` `/tpx` (abs + `~`) `/home` `/delhome`; `/heal` 5→20; `/feed` 3→20 (sat 20); `/fly` allowFlying 0→1→0 (client too); `/speed 3` → move attr 0.3, fly 0.15, `/speed 1` resets; `/day` 1024, `/night` 13026; `/clear-weather` rain 1→0; `/gm c`/`/gm 0`; usage errors; `/modhelp` | PASS | PASS |
| gamerules-pack | rules listed by `/gamerule`; doFallDamage false 20hp / true 13hp; doHunger false 20 / true 13; mobHealthMultiplier 2.5 → pig 25, zombie 50, back to 1 → pig 10; pvp false → 0 dmg / true 20→16; instantMine via the real client dig packet (`playerController.clickBlock`): false → stone stays, true → broken; **values survive Save&Quit + page reload** | PASS | PASS |
| qol-pack (unchanged file) | `/hud`, `/autosprint` toggles, death message, `/deathpoint`, coordinates HUD in screenshot | PASS | PASS |
| m2-veinminer | 10-ore vein: harvest 1 → all 10 mined, pickaxe dmg +10, 10 drops; 6-ore vein through the real client dig packet → all gone | PASS | PASS |
| m2-timber | 6-log tree + leaves: all logs felled, axe dmg 6, leaves kept by default; leafless log pile NOT felled | PASS (replant not tested) | PASS |
| m2-autosmelt | iron ore→ingot, sand→glass, log→charcoal; off → raw ore | PASS | PASS |
| m2-magnet | 4 diamonds 5 blocks away → all 4 in the inventory after 4 s (on 1.8.8: 4 picked up, 1 entity left at 3.1 blocks) | PASS (items; XP orbs not tested) | PASS |
| m2-deathchest | 16 stacks incl. armor → chest at the death point holding 16 stacks; empty inventory after respawn; `/deathchest` shows the chest | PASS (keep mode not tested) | PASS |
| m2-warps | `/warp set/<name>/list/del`, `/back`, `/spawn` (safe Y), `/setspawn` changes the world spawn; warp survives reload | PASS | PASS |
| m2-kits | `/kit list`, `/kit starter` items, second claim → cooldown, `/kit pvp` armor in slots 36-39, `/kit reset`; cooldown survives reload | PASS | PASS |
| m2-worldtools | `/set` 120, `/replace` 120 (wool:14), `/undo` 120, `/copy`+`/paste` 120, paste `/undo` 0 left, `/sphere glass 3 hollow` 90 + `/undo`, cap message, unknown-block message, `/mobclear`, `/mobclear all`, `/clearitems` | PASS | PASS |
| m2-chatplus | `/nick &aBob` → display name `§aBob`; `/note` with colour, `/notes`, `/rules`, `/seed`, `/coords` (biome), `/ping` (TPS), `/timestamps on` → `[hh:mm]` prefix; nick and notes survive reload | PASS (`/clear chat` not checked) | PASS |
| m2-qol2 (HUD+) | `/hud` status, `/hud biome` toggle; armor/tool/facing/biome/light/clock lines visible (screenshots hud-*) | PASS | PASS |
| m2-fly | `/flight on`, `/flyspeed 2` → 0.1 (server + client), `/jetpack` → 0.2, off; `/flyspeed 99` rejected; `/nofall on` 16-block fall → 20hp, off → damage; flight re-applied after reload | PASS (jetpack hunger burn not measured) | PASS |
| m2-teleport | `/top` from y=100 → 121; `/jump` looking at a 3-high pillar 10 blocks away → on top of it; `/bed` without bed → spawn; `/back`; `/compass-target here` + HUD line | PASS | PASS |
| m2-minigames | `/parkour start` builds 200 blocks (4 gold, 32 wool) and starts the run, `/parkour remove` → 0 gold left; `/spleef-arena 9` → 81 snow, start, remove; `/arena build 9` 1470 blocks, remove | PASS (build/remove only; courses not played) | PASS |
| m2-stats | blocks broken, walked, played, `/stats top` | PASS | PASS |
| **m4-elevators** (new) | iron block at the feet, another 8 above, another 10 below: client `jump()` → y 121→129; **real keyboard Shift** → 129→121 → 111; with `/elevator off`, jumping does nothing; `/elevator block gold_block` survives reload | PASS | PASS |
| **m4-xpbottler** (new) | no bottles → error; `/xp 30L` + 16 glass bottles: `/xpbottle 5` → 5 Bottles o' Enchanting, 11 glass left, XP 1395→1345 (level 29, client synced); `/xpbottle all` → 16 bottles total; bad input rejected | PASS | PASS |
| **m4-mobheads** (new) | chance 100: zombie → skull:2, skeleton → skull:0, creeper → skull:4, pig → nothing; chance setting survives reload | PASS | PASS (zombie + creeper in the suite; skeleton in a separate run, `t_skel.py`) |
| **m4-pockets** (new) | `/ec` opens `GuiChest` / `ContainerChest` (ender inventory); `/trash` opens a chest and 5 diamonds put in it are gone after closing | PASS | PASS |

**Load-all + save/reload on 1.12.2:** all 21 mods (+ the dev helper) were loaded on a fresh origin and a new survival world with cheats was created.
I set state in every mod that saves something, used **Save and Quit to Title**, reloaded the whole page (new server worker) and played the world again.
These all came back (14/14 checks): home, warp, kit cooldown (8m33s), notes, the doFallDamage/mobHealthMultiplier values in level.dat, mobheads 55 %, elevator gold_block, veinminer cap 99, timber leaves, nick, flight, placed blocks, inventory. Screenshots: persist-*.
**Real manifest boot path:** with the manifest entries merged and `achMods.v3.defaults` = the 21 ids, `mods-boot.js` on `/1.12.2-fixed/` gave `__achGameVersion=1.12.2` and loaded all 21 files. In a new world the commands answered (screenshot 03).

## Problems found and fixed
* **m4-elevators hung the 1.8.8 integrated server.** Its tick read blocks under a player who had been `/tpx`ed into an unloaded chunk. A server-side block read there loads the chunk synchronously from a JS event handler, and the server stopped processing for good (the world was not saved). Fix: `M2.loaded()` guard before any block access. Re-tested: no hang. The other tick handlers do not read blocks of unloaded chunks: worldtools, teleport and deathchest already check `M2.loaded`, and magnet, stats, fly and minigames only read positions.
* `/speed` and the m2-fly speeds failed on 1.12 (`setFlySpeed` stripped). Fixed and re-tested.

## Not done / honest gaps
* Not tested: timber replant, jetpack hunger, magnet XP orbs, deathchest `keep` mode, `/clear chat`, actually playing a parkour or spleef run, PvP player heads, the dragon head, LAN or multiplayer.
* pvp was tested as on 1.8 (player-sourced damage on self, single browser).
* **Hub note:** `mods-boot.js` maps the old *vanilla WASM* `/1.12.2/` path to the same version id `1.12.2` as `/1.12.2-fixed/`. With `versions` now including `1.12.2`, the hub could offer these mods on the non-moddable `/1.12.2/` client, where they would silently do nothing. Only `/1.12.2-fixed/` is moddable (owner of mods-boot/mods-menu: please gate on that).
* **Test harness:** the `browser_exec` sessions (mb1) were restarted twice by the harness with a fresh profile, which lost IndexedDB and the open game. For the save/reload tests I used my own headless Chromium (`--remote-debugging-port=9371`, persistent profile under `~/.hermes/cache/scratch/mbprof`) driven by Playwright (`tests/mbdrv.py`). It was served from a scratch copy, `research/mbserve`: python server on :8823 with POST `/log` and a `/qget` queue, origins 127.0.0.2–.6.
* Server-side checks go through a dev-only mod (`tests/devmb.js`) that polls code from the test server and runs it in the integrated-server worker. Commands go through the real client chat packet (`EntityPlayerSP.sendChatMessage`). Dig tests go through `PlayerControllerMP.clickBlock`. The elevator sneak used real keyboard events.
* Chunk/terrain rendering and lighting in headless software GL look normal in the screenshots.

## Screenshots (`stage5/screenshots-mb/`)
01-112-allmods-fresh-world · 02-188-allmods-fresh-world · 03-112-manifest-boot-allmods · hud-1.12 / hud-1.8 (HUD+ lines, compass target, death chest) · elevator-1.12 / elevator-1.8 (elevator chat) · parkour-1.12 / parkour-1.8 · worldtools-1.12 / worldtools-1.8 · pause-menu-112 · persist-before-quit-1.12 · persist-after-reload-1.12

## Reproduce
```
python3 stage5/src-mb/build.py                                  # -> stage5/Minecraft/mods/*.js
cd research/mbserve && python3 serve.py 8823 &                    # scratch copy: mods/ symlinked to stage5 outputs, 1.12.2-fixed -> stage5 build
chrome --headless=new --remote-debugging-port=9371 --user-data-dir=<prof> ...   (flags as in stage5/build-r5/tools/chrome.sh)
python3 -c "import mbdrv as d; d.boot('1.12.2-fixed', ['mods/commands-pack.js', ...], '127.0.0.3')"; ./newworld.sh "World"
python3 mbdrv.py tests/t_cmds.py | t_m2a.py | t_wt.py | t_m2b.py | t_m4.py | t_persist1.py (+ Save&Quit, reload) | t_persist2.py
```
