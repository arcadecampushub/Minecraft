# TRACK GAMEPLAY (stage6): command / gameplay mods

Scope: the 21 command/gameplay mods (`commands-pack`, `gamerules-pack`, `qol-pack`, `m2-*` x 15, `m4-*` x 4) on
`/Minecraft/1.8.8/index.html` and `/Minecraft/1.12.2-fixed/index.html`. Nothing in `/home/stealzers/arcade/Minecraft` or
`site` was edited, nothing committed. Content mods (blocks-pack, items-pack, m1-*, m3-presets, mods/lib) were not touched;
they were only *loaded* for the cross-mod tests.

## Deliverables

| Path | What |
|---|---|
| `stage6/Minecraft/mods/<id>.js` (21 files) | built mods, one file per mod for both versions (branch on `ModAPI.is_1_12`) |
| `stage6/mods-gameplay.json` | manifest entries for the 21 mods (all `1.2.0`), replace same-id entries in `Minecraft/mods/mods.json` |
| `stage6/src-gameplay/` | sources: `*.src.js`, `common_server.js` (shared M2 server runtime **v5**), `common_client.js`, `build.py` |
| `stage6/src-gameplay-v4-orig/` | the v4 sources as they were before this track (diff base) |
| `stage6/src-gameplay/tests/` | Playwright test driver (`g6drv.py`), suites `t_*.py`, runners `runall.sh`, `cross.sh`, `perf_all.sh` |
| `stage6/results-gameplay/` | all result files (per-suite JSON + raw logs + perf/profile data + `SUMMARY.txt`) |
| `stage6/screenshots-gameplay/` | in-game screenshots (HUD, parkour, elevator, worldtools, all-mods, persistence before/after reload) |

Build: `cd stage6/src-gameplay && python3 build.py` (inlines the runtime, `node --check` on every output).
Tests: own headless Chromium (Playwright over CDP) against a scratch static server (`tests/serve.py`, ports 8833/8834,
loopback origins 127.0.0.x so every run has a fresh IndexedDB); `runall.sh VER HOST` = new flat world + 21 mods + all
suites, `cross.sh` = all 33 mods + persistence + Save & Quit + page reload + second world.

## Result summary (final runs, Dec 13 2026)

| Suite | 1.8.8 | 1.12.2 |
|---|---|---|
| t_cmds (commands-pack, gamerules-pack) | 17/17 | 17/17 |
| t_m2a (veinminer, timber, autosmelt, magnet, warps, kits, worldtools) | 10/10 | 10/10 |
| t_wt (worldtools copy/paste/undo) | 1/1 | 1/1 |
| t_m2b (fly, teleport, chatplus, minigames, stats, deathchest, qol, HUD) | 8/8 | 8/8 |
| t_m4 (elevators, xpbottler, mobheads, pockets) | 4/4 | 4/4 |
| t_g6 (runtime v5, /modhelp, 54 commands with bad args, overlaps, void death, far teleport, LAN op, tab completion) | 12/12 | 12/12 |
| t_unv (previously unverified features, see below) | 9/9 | 9/9 |
| t_dim (Nether: /top, /spawn, /home, warps, death chest, /back) | 4/4 | 4/4 |
| t_cross (all 21 gameplay + 12 content mods + m3-presets together) | 10/10 | 10/10 |
| t_persist2/3 (after Save & Quit + full page reload; second world isolation) | 16/16 | 16/16 |
| **total** | **91/91** | **91/91** |

Raw logs: `results-gameplay/run_*.txt`, `dim_*.txt`, `cross_*.txt`, `cross2_*.txt`; JSON per suite `res_*.json`.

## Shared runtime (M2 v5, `common_server.js`) - what changed vs v4

* **Never reads unloaded chunks.** `M2.loaded` is a pure in-memory check (`ChunkProviderServer.chunkExists` on both
  versions). On 1.12 `World.getChunkFromBlockCoordsIfLoaded` actually *loads* the chunk (async region read); a
  suspension inside mod JS corrupted the server thread ("Invalid recorded state") and hung the world - this was the
  1.12 hang seen with `/top`, death chests and elevators far from spawn. Every area operation (worldtools jobs,
  deathchest placement, /top, /jump, /bed, elevator scan, timber replant) checks it. Verified: `/tpx 40000 ...`,
  `/top`, `/jump`, `/elevator`, `/back`, `/tpx 80000 ...` on 1.12 - server keeps ticking.
* **Per-world persistence.** v4 keyed stores by `world|id` before a world existed, so warps/homes/settings leaked
  between worlds. v5 keys by the world folder, resets session state when the world/server changes, uses one cached
  IndexedDB connection (v4 opened a new one per flush), flushes every 40 ticks and on Save & Quit.
* **Cached reflection** (`M2.cls`, block states, Java strings), raw fast paths for block reads (no ModAPI proxies),
  entity queries by bounding box instead of walking `loadedEntityList`.
* **Time-budgeted block jobs** (`M2.jobMs` per tick, loaded chunks only) for worldtools, minigame builds, vein/timber.
* **Hook chains** (`M2.around`): several mods on one Java method run in one wrapper (e.g. `tryHarvestBlock`:
  autosmelt, stats, timber, veinminer), all suspend-safe (`ModAPI.util.isCritical()` checks).
* **`/modhelp`** (all loaded Arcade mods + client-side commands, `/modhelp <mod>`), **`/lag`** (server tick ms, TPS,
  entities, pending jobs), **server-side tab completion** for every mod command, uniform usage errors
  (54 commands x bad arguments: every one answers with a usage line, none throws).
* **LAN**: world-wide settings (elevator block, mob-head chance, deathchest mode, ...) need op when others are online.

## Overlaps resolved

| Overlap | Resolution |
|---|---|
| `/fly`, `/speed` in commands-pack vs m2-fly | commands-pack owns `/fly` and `/speed`; m2-fly registers them only when commands-pack is absent and otherwise uses `/flight`, `/flyspeed`, `/nofall`, `/jetpack`. m2-fly no longer overwrites the `/speed` walk speed; `/fly` in creative no longer removes creative flight. |
| HUD: qol-pack coords line vs m2-qol2 (HUD+) | one shared "coords" element (`window.__arcadeHudCoords`); with HUD+ loaded plain `/hud` is answered once by HUD+ (full status) and `/hud coords` toggles the shared line - no double lines, no double answers (screenshot `hud-*.png`). |
| Death messages: qol-pack vs m2-deathchest | qol-pack suppresses its own death message when Death Chest is loaded; `/deathpoint` still works. |
| Teleports: commands-pack `/tpx` `/home`, m2-warps `/warp` `/spawn` `/back`, m2-teleport `/top` `/jump` `/bed` | all feed one `/back` history (also vanilla `/tp` and deaths); cross-dimension targets are refused with a message instead of dropping you at overworld coordinates in the Nether. |
| `/gamerule keepInventory` vs deathchest | deathchest does nothing when keepInventory is on. |
| Elevators vs flight | jumping off an elevator block while able to fly is judged at the top of the jump, so double-tap-to-fly does not teleport. |

## Per-mod status (both versions; all listed checks PASS on 1.8.8 and 1.12.2)

| Mod | Fixes / optimisations (v1.2.0) | Verified in-game |
|---|---|---|
| commands-pack | /modhelp, /lag, /home & /tpx feed /back, /fly safe in creative, homes per world, tab completion | sethome/home/delhome, tpx (abs + ~relative), heal, feed, fly, speed, day/night, clear-weather, gm + usage errors |
| gamerules-pack | rule lookups memoised per tick with cached Java strings (fall/exhaustion hooks run for every mob landing / step) | doFallDamage, doHunger, mobHealthMultiplier, pvp, instantMine; persisted in level.dat |
| qol-pack | settings in localStorage, shares /hud with HUD+, no duplicate death message, HUD text cached | coords HUD toggle, /deathpoint, /clear chat + /clearchat (client) |
| m2-veinminer | survival only (v4 wiped veins in creative without drops), content-mod ores (id >= 256), raw reads + chunk cache, stops on death/logout | vein via API and via real client digging, content-mod copper ore vein |
| m2-timber | per-world settings, survival only, raw reads, replant timers dropped on world close, replant only on loaded chunks | tree felled, log pile ignored, **replant** (sapling on the dirt), Ruby Axe (content mod) |
| m2-autosmelt | smelt result cached per item, content-mod ores with furnace recipes | iron/sand/log -> ingot/glass/charcoal, off = ore; copper ore -> copper ingot with veinminer |
| m2-magnet | v4 walked the whole entity list via proxies every 2 ticks; now one AABB query per active player every 3 ticks; leaves items you threw | item pull, **XP orb pull** (12 blocks, beyond vanilla 8), thrown items left alone, content item (ruby) |
| m2-deathchest | keep mode really returns items (v1.1 lost them), respects keepInventory, void deaths -> chest on the surface, Nether deaths, per-world data, op on LAN | chest with full inventory, **keep mode** (items back on respawn, no chest, no drops), keepInventory, void death, Nether death, content items |
| m2-warps | warps per world (v4 shared between worlds), /spawn refuses outside Overworld, tab completion | set/list/warp/del, /back after warp/death/tp, Nether warp refused from Overworld |
| m2-kits | per-world data, `/kit reset <kit> <player>`, armor only into empty slots, inventory synced | starter kit, cooldown (persists across reload) |
| m2-worldtools | /copy in time-budgeted slices, /replace without proxies, state dropped on world close, block-name completion | pos1/pos2, set, replace, undo, copy/paste/undo-paste, content block names (marble) |
| m2-chatplus | data per world, nick sanitised (no `§`, 3-24 chars), /ping shows tick time, chat hook only rebuilds `&` lines | nick, notes, rules, seed, coords |
| m2-qol2 (HUD+) | HUD text rebuilt <= 10x/s, Java strings reused (v4: ~60 proxies + 6 strings per frame -> GC stutter) | /hud elements, screenshot, no overlap with qol-pack |
| m2-fly | tick does nothing unless someone has a setting on, /nofall cancels the fall itself, safe landing after /flight off | flight, flyspeed, nofall (60-block fall, 0 damage), **jetpack** (2x speed, burns hunger, grounded at <= 6 food, back after eating) |
| m2-teleport | /top below the Nether roof with head room, /bed on 1.12 + bed/dimension checks, compass HUD cached, loaded-chunk checks | top, jump, bed, compass-target, Nether /top, far teleports |
| m2-minigames | messages on action bar, runs end on death/dimension change/world close, one build at a time, per-world best times | **parkour** (fall -> reset to start, gold block -> finish + best time), **spleef** (fall through snow = eliminated), **arena** build + remove restores exact terrain |
| m2-stats | per world, no distance from teleports/dimension changes, tab completion | blocks broken, walked, played time |
| m4-elevators | ignored while flying, action-bar floor messages, raw reads, per-world, op on LAN | jump up / sneak down (keyboard), flying over it does nothing |
| m4-xpbottler | bottles in stacks of 64 (v4 made one over-sized stack), inventory synced, refuses while dead | needs bottles message, XP -> bottles |
| m4-mobheads | **player heads really drop** (EntityPlayerMP.onDeath has its own hook), no head for self-kill, respects doMobLoot, cached class lookups | zombie/skeleton/creeper heads, player head with SkullOwner on PvP kill, none on self-kill |
| m4-pockets | refuses while dead, chat line only for /trash | /ec (ender chest GUI), /trash |

Persistence (after Save & Quit + full page reload, all 33 mods loaded): home, warp, kit cooldown, notes, game rules,
mob-head chance, elevator block, veinminer cap, timber leaves, nick, flight re-applied, placed blocks, inventory incl.
content-mod items, every command still answering. A second world created afterwards has none of that data.

## Performance (server tick ms; no mods vs v4 mods vs stage6 mods)

Busy world (normal terrain, ~330-420 loaded entities: 256 dropped items + 80 animals), all mods' features switched on
(magnet r8, flight, nofall, elevators, HUD+ all elements, compass target). Sequence per version: none -> v4 mods
("base") -> stage6 mods ("new") -> none -> new, 2 x 20 s windows each (`tests/perf_all.sh`, `g6perf.py`, `g6prof.py`).

**Time spent inside the mods** (per-handler profile in the server worker, 334 ticks; the reliable number):

| | 1.8.8 v4 | 1.8.8 stage6 | 1.12.2 v4 | 1.12.2 stage6 |
|---|---|---|---|---|
| all mod tick handlers + hooks, per tick | 1.10 ms | 0.22 / 0.20 ms | 0.86 ms | 0.17 / 0.16 ms |
| magnet tick | 906 us (max 9.6 ms) | 50 / 46 us | 698 us (max 6.7 ms) | 38 / 40 us |
| elevators tick | 68 us | 48 / 61 us | 86 us | 52 / 51 us |
| fly tick | 48 us | 43 / 44 us | 36 us | 33 / 33 us |
| gamerules `getGameRules` hook (total over the window; ~19 400 calls on 1.8, ~5 500 on 1.12) | 13.6 ms | 22.1 / 8.9 ms | 5.7 ms | 8.9 / 5.1 ms |

=> stage6 mods cost ~5x less server time than v4 (magnet ~18x less); with stage6 mods the mods account for <1 % of a tick.
The gamerules hook is ~1 us/call either way (its totals vary with GC outliers: max single call 1-6 ms); memoising saves
the string/rule lookups but is not measurable at this level. The `new2-1.8.8-1` window was lost to a Playwright driver error.

**Whole server tick (MSPT mean / p95, ms)** - dominated by host load (load average 50-55 on 16 cores from other jobs during
the run), so these only show that the mods do not add a measurable cost:

| run | 1.8.8 | 1.12.2 |
|---|---|---|
| no mods | 33.9 / 58 ; 25.6 / 43 | 54.9 / 81 ; 41.2 / 56 |
| v4 mods | 24.4 / 46 ; 21.3 / 44 | 46.8 / 72 ; 42.7 / 57 |
| stage6 mods | 23.2 / 50 ; 24.8 / 48 | 29.4 / 42 ; 44.9 / 76 |
| no mods (again) | 20.8 / 37 ; 15.7 / 28 | 44.8 / 84 ; 45.7 / 87 |
| stage6 mods (again) | n/a (driver error) ; 15.6 / 32 | 29.5 / 43 ; 37.3 / 53 |

Raw data: `results-gameplay/perf.jsonl`, profiles `results-gameplay/prof-*.txt`. Client side: HUD+ rebuilds its text at
most 10x/s and reuses Java strings (v4 allocated ~60 proxies + 6 strings per frame); frame timings in `perf.jsonl` are not
meaningful in this run (headless renderer starved by host load).

## Honest limitations / not verified

* PvP player-head drop: tested with a simulated attacker (field-less `EntityPlayerMP` instance, vanilla `onDeath` stubbed for
  the call) - the real two-client LAN case was not run. LAN op checks likewise simulated (2 players).
* Death chest **keep** mode holds the items in memory between death and respawn; if the page is closed while on the death
  screen the items are lost (same as v1.1, documented in the mod header).
* 1.12: placing portal blocks one by one with `setBlockState` pops them (neighbour updates); the Nether test lights an
  obsidian frame with fire instead. Not a mod issue, noted for future tests.
* `/jump` far out in a flat world answers "No block in sight" (correct, nothing within 120 blocks).
* Tick-time numbers were taken while the host was heavily loaded by other jobs (load average ~50 on 16 cores);
  differences under ~1-2 ms are within noise. The per-handler profile (time spent inside each mod's tick handler / hook)
  is the more reliable number.
* Tests used scratch ports 8833/8834 (not 8843).
