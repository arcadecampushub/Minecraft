# TRACK B – real EaglerForge ModAPI mods (new blocks, items, commands, game rules)

Everything below was **run and measured** in a real browser (Chromium via CDP, software GL) against
`research/efi-1.8.8.html` (EaglercraftX 1.8.8 u53 + EaglerForgeInjector v2.7.97, ModAPI 2.7.97, 198 vanilla blocks).
Nothing was committed/pushed; `Minecraft/` and `site/` were not touched.

## Deliverables

```
stage/Minecraft/mods/
  mods.json                 manifest (format from the task + an extra top-level "libs" array)
  blocks-pack.js            7 blocks
  items-pack.js             6 items + 8 recipes   (needs blocks-pack)
  commands-pack.js          13 chat commands
  gamerules-pack.js         5 game rules
  qol-pack.js               coordinates HUD, death point, auto-sprint
  lib/AsyncSink.js          unmodified AsyncSink 1.x from the injector repo (examplemods/AsyncSink.js, MIT)
stage/src/                  readable sources (*.src.js + common_client.js) and build.py (inlines the shared helper)
stage/screenshots/          evidence screenshots (see list at the end)
```

Each mod is one self-contained file. No CDN. The only shared dependency is `lib/AsyncSink.js`.

### How the arcade page must load them
* Pass **absolute URLs** with the injector's own mechanism: `?mod=URL` (repeatable) or `eaglercraftXOpts.Mods = [..]`, and `noInitialModGui=true`.
* Order = manifest order, `libs` first: `mods/lib/AsyncSink.js`, `blocks-pack.js`, `items-pack.js`, `commands-pack.js`, `gamerules-pack.js`, `qol-pack.js`.
  `items-pack` must load after `blocks-pack` (server-side recipes/drops look the blocks up at `bootstrap`).
* If `AsyncSink.js` is *not* in the list, every pack that needs textures derives `<its own dir>/lib/AsyncSink.js` from its own `?mod=` URL
  (or `window.ARCADE_MODS_BASE`) and loads it itself (tested: `?mod=.../mods/blocks-pack.js` alone worked).
* `affectsWorld:true` (blocks-pack, items-pack): a world that contains these blocks/items must be opened with the same packs.
  Not tested: what vanilla does with unknown block ids if the packs are missing.
* Every registration is wrapped in try/catch per block/item/recipe/hook; failures are `console.error`ed, not fatal.

## Why the previous researcher saw `ModAPI.blocks.custom_block === undefined` (root cause)
1. `examplemods/Tutorial_Custom_Block.js` has a **typo**: `ModAPI.reflect.getSuper(blockClass, …)` (lower-case `blockClass`, only `BlockClass` is declared).
   Console: `Uncaught ReferenceError: blockClass is not defined` – the mod aborts before registering anything. (I fixed it in my own code; the tutorial itself is broken.)
2. Timing facts measured: on the **client** `Bootstrap.register` has already run when mods load, so `ModAPI.materials/blocks/items` **already exist** at mod load time → register immediately.
   On the **server worker** they do not exist yet → register in the `bootstrap` event. `ModAPI.dedicatedServer.appendCode(fn)` stringifies `fn`, so it must be 100 % self-contained.
3. `ModAPI.mc`, `thePlayer` etc. exist only after `startGame`; mods load right after it (so models were already baked once without the mod's textures → a resource reload is needed, see AsyncSink below).

## What I found about the build (facts)
| Topic | Result |
|---|---|
| Client/server split | Integrated server = separate realm. Client console shows only `[ModAPI] Hooked into inline integrated server`; **server-side `console.log` is not visible** in the page console (I debugged through a dev-only `/jseval` mod, not shipped). |
| IDs | `ModAPI.keygen.block/item(name)` hash → same id on client and server and across restarts as long as the same packs/names are registered. |
| AsyncSink pack | Textures/models are served from a virtual resource pack `AsyncSinkLib`. Vanilla flow needs the user to enable the pack in the options and type `.reload_tex`. **I automated it** (`ArcadeCommon.doRefresh`): `updateRepositoryEntriesAll` (promisified) → `setRepositories(list + AsyncSinkLib)` → `refreshResources` (promisified) → fire `lib:asyncsink:registeritems`. Nothing is written to options.txt. The "Please enable the AsyncSink resource pack" overlay is removed. |
| Reload crashes seen & fixed | (a) two packs refreshing at once → garbled font atlas / `ConcurrentModificationException` → refreshes are debounced through a shared singleton (`globalThis.__ArcadeCommon`) and wait until the game's own startup reload has been quiet for 4 s, then verify the log line `Reloading ResourceManager: Default, AsyncSinkLib` and retry; (b) render loop ticking texture animations during the async reload → `TypeError … reading 'data'` in `TextureMap.updateAnimations` → that method is no-op'ed while the reload is in flight. |
| 1.8.8 item models | `item/generated` and `item/handheld` parents do **not** exist in 1.8.8 (pink/black cubes); use `builtin/generated` + explicit `display` (done). |
| Hooks must not wrap suspending methods blindly | Hooking `GuiIngame.renderGameOverlay` with code after `orig()` froze the game on world join (no error). Fix: `if (ModAPI.util.isCritical()) return r;` after the original call. Same guard used in the gamerule hooks that run code after `orig()`. |
| Server events | Registering recipes in the `serverstart` event **hung** the integrated server ("Starting up integrated server… (131s)"); doing it in `bootstrap` is fine. |
| Stripped/renamed members (TeaVM) | `FoodStats.setFoodLevel`, `PlayerCapabilities.setPlayerWalkSpeed/getWalkSpeed`, `IAttributeInstance.getBaseValue`, `ModAPI.server.getCommandManager()` do not exist; fields carry random suffixes (`$worldObj1`, `$foodLevel0`, `$theGameRules0`, `$walkSpeed0`) → use `ModAPI.util.getNearestProperty`. `ModAPI.server.commandManager` (field) works. `Block.getPlayerRelativeBlockHardness` is **inlined** (hook never fires). |
| Chat input is capped at 100 characters (affects only test tooling). |
| Respawn | One death-screen "Respawn" click did not respond in a session where I had also called `thePlayer.respawnPlayer()` from JS; all other respawns (6+) worked. Not reproduced, probably my own double call; noted for honesty. |

## 1. blocks-pack – 7 blocks (all verified)
Ruby Ore, Block of Ruby, Glow Block (**light 15**, measured `getLightValue()=15`), Bounce Block, Marble, Marble Bricks, Neon Brick (light 12).
Textures are generated with `<canvas>` (seeded PRNG, 16×16 PNG) – no Mojang assets.
* Creative inventory: end of **Building Blocks** tab (screenshots 12/13) and creative search "ruby" (15).
* Placeable by a player (`rightClickMouse` against the ground, screenshot 17), `/setblock`, `/give`.
* Breakable + drops: normal blocks drop themselves (`/setblock … air 0 destroy`, screenshot 02); **Ruby Ore drops a Ruby** when items-pack is loaded (measured: `ruby x1`), otherwise itself (silk-touch behaviour is vanilla).
* **Bounce Block**: on landing `motionY = 1.15` when not sneaking and `onFallenUpon` is cancelled. Measured from y=22: oscillates y≈5…11 repeatedly, health stayed 20/20.
* **Saved in the world / reload**: placed 7 blocks, quit, reloaded the whole page (new server worker) → blocks, dropped item entities and inventory were intact and textured (screenshot 03); player-placed bounce blocks also survived (screenshot 18).
* Hardness/resistance/step sounds set per block; all in the `tabBlock` tab (no custom tab – creating a `CreativeTabs` instance at runtime was not attempted).
* World generation of Ruby Ore: **not implemented** (get it via creative/`/give`).

## 2. items-pack – needs blocks-pack (all verified)
Ruby, Ruby Sword, Ruby Pickaxe, Ruby Axe, Ruby Shovel, Ruby Apple (food).
* Custom `Item$ToolMaterial` "RUBY": harvest 3, 900 uses, efficiency 7.5, damage 2.5, enchantability 18 → tooltip "**+6.5 Attack Damage**" (screenshot 16). Pickaxe mined Ruby Ore and it dropped Ruby.
* Ruby Apple: `ItemFood(10, 1.4)`, always edible (eating itself was not exercised).
* Recipes (registered client + server): 9 Ruby → Block of Ruby (3×3), Block of Ruby → 9 Ruby (shapeless; **crafted in the 2×2 grid, result 9 Ruby**, screenshot 06), sword/pickaxe/axe/shovel (stick + ruby), Ruby Apple = apple + ruby (shapeless).
  `CraftingManager` list check: all 6 item recipes present; **smelting `FurnaceRecipes.getSmeltingResult(ruby_ore)` = `ruby x1`**, xp 1.0. Block-of-Ruby shaped recipe was fixed after that check (ItemStack(Block,int) constructor) and the 3×3 shaped crafts were *not* exercised by hand; only presence/smelting/shapeless were.
* Items in world: dropped items render as proper 3-D sprites (screenshots 07), persisted across reload.
* Display names are also registered in the server worker's AsyncSink copy, so `/give` feedback reads `Given [Ruby Sword] * 1` (checked on the final build).

## 3. commands-pack – 13 commands (all verified by observing state)
Real intercepts of the server `processcommand` event (`CommandHandler.executeCommand`), `preventDefault`, feedback via `sender.addChatMessage`. Same permission as vanilla cheats (`canCommandSenderUseCommand(2)`).
| command | measured result |
|---|---|
| `/modhelp` | prints all commands (screenshot 11) |
| `/sethome` `/home` `/delhome` | home stored in IndexedDB inside the server worker (key world folder + player); `/home` teleported back from (100,80,100) to (713.5,4,-1443.5); **home survived a full page reload** |
| `/heal` | 14 → 20 hp |
| `/feed` | food 3 → 20, saturation 20 |
| `/fly` | `allowFlying` false→true→false, abilities packet sent |
| `/speed n` | n=3: movementSpeed attribute 0.1 → 0.3, fly speed 0.05 → 0.15; n=1 resets |
| `/day` `/night` `/clear-weather` (`/clearweather`, `/sun`) | time 1039 / 13039; rain true → false (delegates to vanilla `time`/`weather`) |
| `/tpx x y z` (supports `~`) | (700,10,-1400) and relative `~5 ~ ~-5` verified |
| `/gm 0-3 / s c a sp / names` | creative flag toggled (delegates to vanilla `gamemode`) |
Clashes: `/home`, `/heal` etc. override nothing in vanilla 1.8.8 (no such commands).

## 4. gamerules-pack – 5 rules, all work, persisted in level.dat
Rules are added to every world's `GameRules` lazily (hook on `World.getGameRules`), so existing worlds get them, `/gamerule` lists/validates them (`/gamerule` with no args shows them), values are stored in the world NBT.
| rule | default | measured |
|---|---|---|
| `doFallDamage` | true | fall from 16 blocks: **false → hp 20/20, true → hp 12/20** |
| `doHunger` | true | with saturation 0 and 30 exhaustion added: **false → food 20, exhaustion 0; true → food 13** (difficulty ≥ Easy) |
| `mobHealthMultiplier` | 1 | decimals allowed (type ANY_VALUE, parsed as float, 0<x≤100). Pig 10→**25**, Zombie 20→**50** at 2.5; Pig stays 10 at 1. Applied once in `EntityLiving.onInitialSpawn` (spawn eggs/natural/`/summon`); already existing mobs are unchanged |
| `pvp` | true | single browser = one player, so tested end-to-end by the server hitting the player with a player-sourced `DamageSource` (self): **false → blocked (returns 0, hp 20), true → damage applied (20→16)**. A real 2-player test (LAN) was not possible here |
| `instantMine` | false | survival, bare hand on Marble: **false stays, true breaks at once**; bedrock stays; Ruby Ore broken instantly with Ruby Pickaxe dropped Ruby. Implemented server-side after `ItemInWorldManager.onBlockClicked` (client keeps its own progress animation) |
**Persistence:** set all five to non-default, *Save and Quit*, reload the page, `/gamerule <name>` → `2.5 / false / false / true / false`.

## 5. qol-pack (client only, all verified)
`/hud` toggles an XYZ+facing line (screenshot 18), `/deathpoint` + automatic chat message on death (`You died at 796 4 208`), `/autosprint` toggles auto-sprint (holding W: sprinting=1, 11.1 blocks in ≈2 s vs 8.6 walking).
Eagler already prints coordinates top-left, my line is below it at y=34.

## Combination test
All five packs together: loaded in one page (`[blocks-pack] registered 7/7`, `[items-pack] registered 6 items`, `registered 8 recipes`, `[qol-pack] loaded`, one `[arcade] resources reloaded with AsyncSinkLib enabled`), created a **fresh world on a cleared profile** (IndexedDB wiped) and loaded an existing one – both OK after the `isCritical()` fix (before the fix the qol HUD hook froze world join).

## Known limits / not done
* Not tested: LAN/multiplayer with these mods, joining without the packs, vanilla client joining.
* Block/item texture for the AsyncSink pack is regenerated on every boot (a few ms, canvas) – no persistence needed.
* No custom creative tab, no ore generation, no custom block states/rotations.
* First reload after mods load makes the title screen flicker once (resource refresh, ≈1–3 s on software GL).
* `mobHealthMultiplier` > 100 or ≤ 0 is ignored; `/speed` capped at 10.
* The AsyncSink overlay span is removed by text match; if AsyncSink changes its text it will reappear (harmless).
* Server worker logs are invisible from the page; to debug, use a dev mod like `research/serve2/dev-eval.js` (`/jseval`, not shipped).

## Reproduce
```
cd ~/arcade/research/serve2            # symlinks: efi-1.8.8.html -> ../efi-1.8.8.html, mods -> ../../stage/Minecraft/mods
python3 -m http.server 8772
http://localhost:8772/efi-1.8.8.html?noInitialModGui=true&mod=http://localhost:8772/mods/lib/AsyncSink.js&mod=http://localhost:8772/mods/blocks-pack.js&mod=http://localhost:8772/mods/items-pack.js&mod=http://localhost:8772/mods/commands-pack.js&mod=http://localhost:8772/mods/gamerules-pack.js&mod=http://localhost:8772/mods/qol-pack.js
# rebuild after editing sources:  python3 ~/arcade/stage/src/build.py
```
Click "Skip Countdown", Content Warning → Done, … → Create world (Creative, Allow Cheats ON), then try `/modhelp`, `/gamerule`.

## Screenshots (stage/screenshots/)
01 all 7 blocks placed · 02 ore/brick drop entity · 03 world reloaded after page reload (blocks persisted) · 04/05 items in hotbar/inventory · 06 crafting Block of Ruby → 9 Ruby · 07 ruby tools/apple dropped in world · 08 doFallDamage test · 09 instantMine test · 10 mobHealthMultiplier · 11 /modhelp · 12/13 creative Building Blocks · 14-* creative tabs · 15 creative search "ruby" (all 8 items) · 16 Ruby Sword tooltip +6.5 · 17 player-placed bounce blocks · 18 HUD + persisted placed blocks · 19 Glow Block lighting the ground at night.
