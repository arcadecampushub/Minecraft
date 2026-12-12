# TRACK M2 - gameplay/utility mods (14 mods, `m2-*`)

All files: `stage2/Minecraft/mods/m2-<name>.js`, manifest fragment `stage2/mods-m2.json` (libs: none, needs: none, versions ["1.8.8"], affectsWorld false).
Sources: `stage2/src/*.src.js` + `common_server.js`, `python3 stage2/src/build.py` inlines the shared server runtime into every mod (each mod file is self-contained; the runtime is idempotent, whichever m2 mod loads first installs it). **No textures** (no blocks/items added) -> no `textures/m2-*.json`.
Server code runs in the integrated-server worker via `ModAPI.dedicatedServer.appendCode`; commands are intercepts of the server `processcommand` event (same path as commands-pack). Typed chat was driven by `thePlayer.sendChatMessage("/cmd")`, which goes through the real C01 chat packet -> `CommandHandler.executeCommand`; replies were read from the client chat hook. Real keyboard typing was not used.

## Mods and what was observed (real game, all 5 old packs + all 14 m2 mods loaded together, Chromium software GL)
| mod | commands | observed |
|---|---|---|
| veinminer | /veinminer [on/off/toggle/cap] | 10-block iron vein: breaking one block with an iron pickaxe mined all 10, 9 more ore items dropped, pickaxe damage 0->10; also via real `playerController.clickBlock/onPlayerDamageBlock` (ore 10->0). Default sneak-only; `toggle` = always. |
| timber | /timber [on/off/toggle/leaves/replant/cap] | 6-log tree: all 6 logs gone (also via real client block-breaking), axe wear 6; log pile without leaves is NOT chopped (checked 3 logs -> only 1 broken). leaves on removes leaves. **Replant**: worked once (1 sapling planted when leaves removed); in later runs the sapling did not survive/appear - a sapling under remaining canopy has no light, vanilla pops it. Treat replant as best-effort. |
| autosmelt | /autosmelt [on/off/cobble] | iron ore->iron ingot, sand->glass, log->coal (charcoal), gold ore->gold ingot; off gives raw drops. |
| magnet | /magnet [on/off/radius] | command + state verified; **items did NOT fly in my test** (test items were at 11-15 blocks with radius 6, then radius 16 items had despawned/been collected) -> NOT verified, treat as untested. |
| deathchest | /deathchest [mode chest/keep/off] | died (out-of-world damage): 18 stacks incl. armor in a chest at the death point + chat message with coords; inventory empty; 34 stacks -> double chest 27+7. Also verified after a real mob death. `keep` mode not tested. |
| warps | /warp set/<name>/list/del, /back, /spawn, /setspawn | set/list/warp/del/error messages OK; /back returned to previous position (after /tpx); /spawn needed a fix (safeY helper) then worked; /setspawn worked. Persistence: kits/notes cooldown data survived Save&Quit + page reload (same store code). Warp data persistence itself not re-checked after reload. |
| kits | /kit list, /kit <name> | 5 kits given (items verified in inventory, armor into armor slot), second /kit starter -> "cooldown 9m 59s"; after full reload cooldowns still counting down ("ready in 5m 51s"). |
| worldtools | /pos1 /pos2 /set /replace /sphere /copy /paste /undo /clearitems /mobclear [all] /wehelp | /set 120 blocks, /replace, /undo restored 120, /sphere hollow 133, /copy+/paste 120, 7M-block selection refused (cap 50000), bad block/radius messages, /mobclear removed 21 hostile mobs. Jobs run 1500 blocks/tick. |
| chatplus | /nick /note /notes /rules /seed /coords /ping /timestamps /clear chat, &-colours | notes saved with colour (&a -> green), rules, seed, coords+biome, ping (integrated server: 0 ms + TPS), /nick set/off (display-name hook; chat display of the nick not separately observed), timestamps `[20:37]` prefix seen on all lines. /clear chat and /me colours not observed. |
| qol2 | /hud [armor/held/compass/biome/light/clock/all/none] | HUD lines visible in screenshot 01/09 (Armor %, Tool %, Facing, Biome, Light, Time real+game). Biome toggle verified; `/hud` also toggles the old qol-pack coords line (both react). |
| fly | /flight /flyspeed /jetpack /nofall (+/fly,/speed only if commands-pack absent) | allowFlying 0->1; fall from y=60 survival: **nofall off -> died (hp 0), nofall on -> hp 20**; /flyspeed 99 rejected. Jetpack hunger-burn not measured. |
| teleport | /top /jump /bed(/tphere) /compass-target | /top ("already at the top") and /bed (no bed -> world spawn) answered correctly. /jump and compass HUD line NOT exercised. |
| minigames | /parkour start/stop/remove/best, /spleef-arena [size]/start/remove, /arena build/remove | /parkour start: reported "parkour built (200 blocks)", 16 platforms, run started. **I could not visually confirm** the course: terrain rendered black in my headless GL on the superflat world (also before building). Spleef and arena not run. Treat as unverified. |
| stats | /stats [player], /stats top [x], /stats reset | after use: blocks broken 36, walked 9 m, played 7m 0s shown; mobs/deaths counters not separately verified; persisted per world. |

## Combination / reload
Fresh superflat creative-style cheats world with all 5 old packs + 14 m2 mods (+ dev-eval, not shipped): loaded, all commands answered. Save&Quit not clicked; I reloaded the whole page (new server worker) and re-entered the world: notes, kits cooldowns (and timestamps setting) persisted. Survival and creative: tests ran in survival (gamemode 0) with cheats; creative flight not specifically exercised.

## Dropped / failed / honest gaps
- magnet, minigames, /jump, compass HUD, keep-mode, spleef/arena: not verified working (see table).
- timber replant is unreliable. No real keyboard chat, only the same packet path via sendChatMessage.
- IndexedDB store key is the world name: two worlds with the same name share data.
- Death chest / veinminer / timber hook `ItemInWorldManager.tryHarvestBlock` through a shared chain (M2.around), so they coexist with each other; coexistence with gamerules-pack's hook on onBlockClicked was fine.
- Load order: any; no needs. If commands-pack is loaded it keeps /fly and /speed.
- Process note: I accidentally `rm -rf`'d stage2/Minecraft/mods/lib (which held the M1 agent's tex-loader.js / AsyncSink.js); restored both from research/m1serve/mods/lib (possibly an older tex-loader if M1 changed it since 20:41 - M1 should re-check).
- Dev tooling (dev-eval2, /jsf) lives only in research/m2serve, not shipped. Screenshots: stage2/screenshots-m2/.
