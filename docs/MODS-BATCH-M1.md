# TRACK M1 – world-content mods (EaglercraftX 1.8.8 + EaglerForge ModAPI 2.7.97)

Everything below was run in a real Chromium (software GL) against `Minecraft/1.8.8/index.html` served from a scratch copy (`research/m1serve`, port 8781).
Nothing was committed; `Minecraft/`, `site/` and `stage/` were not modified. Server-side behaviour was driven through a dev-only `/jseval` / `/jsf` mod (`tests-m1/dev-eval.js`, NOT shipped) that runs JS in the integrated-server worker and prints results to `/tmp/m1out.log`; client behaviour with real `ModAPI.rightClickMouse()` and screenshots.

## Deliverables
```
stage2/Minecraft/mods/            m1-*.js (9 mods), blocks-pack/items-pack/commands-pack/gamerules-pack/qol-pack (converted), lib/AsyncSink.js, lib/tex-loader.js
stage2/mods-m1.json               manifest fragment: libs, 9 m1 mods, and "existing_mods_converted" (the 5 old entries + versions)
stage2/textures/<modid>.json      Gemini texture prompt manifests (one per mod, incl. the 5 old ones)
stage2/src-m1/                    readable sources + build.py (inlines common_client.js / common_tex.js / common_m1s.js) + gen_manifests.py
stage2/tests-m1/                  test driver + dev scripts (reproducibility only)
stage2/screenshots-m1/            11 screenshots (listed at the end)
```
(`stage2/src/` and the `m2-*.js` files belong to track M2 and were not touched.)

## Texture pipeline (new requirement)
* `mods/lib/tex-loader.js` exposes `ArcadeTex.load(modId, fileName, canvasFallbackFn[, w, h]) -> Promise<dataURL>`. It fetches `<mods base>/tex/<modId>/<fileName>`; it is used only if HTTP ok **and** the bytes start with the PNG signature (so an SPA that answers 200+html cannot poison it); the PNG is resampled to `w x h` (16x16 default, 64x32 for armor layers); otherwise the canvas fallback is used. Base URL = derived exactly like the AsyncSink lib (`ARCADE_MODS_BASE`, or the script's own `?mod=` URL; `.../lib/tex-loader.js` also works).
* The same code is **inlined in every pack** (`ArcadeCommon.png(...)`) so a pack works even if `tex-loader.js` is not listed; the lib only provides the shared `ArcadeTex.loaded / .fallback` lists.
* All 14 packs (5 old + 9 new) load textures through it. Old packs were copied from `stage/` into `stage2/` and converted (`blocks-pack`: `tex/blocks-pack/<id>.png`, `items-pack`: `tex/items-pack/<id>.png`); the others have no textures.
* Tested: (a) **no `tex/` folder** – all 7 test boots: `ArcadeTex.fallback.length = 160`, `loaded = 0`, everything textured (screenshots). (b) one fixture PNG (32x32 magenta/yellow checker) at `mods/tex/m1-ores/tin_ore.png`: `ArcadeTex.loaded = ["m1-ores/tin_ore.png"]`, `fallback = 159`. I did not get a clean screenshot of the PNG-textured block (see "not done").
* Texture manifests list file / kind / size / name / prompt / transparent (armor layers are 64x32 with `armor_layer1|2`; berry-bush stages are 8 crop sprites; TNT has `_top/_side/_bottom`). File names are exactly what the mods request. Counts: m1-ores 15, m1-armor-tools 51, m1-decor 43, m1-food 16, m1-magic 4, m1-explosives 12, m1-storage 2, m1-mobs 1, m1-tools-extra 3, blocks-pack 7, items-pack 6.

## Mods (ids, what, how tested)
Order = manifest order; `libs` first (`AsyncSink`, `tex-loader`). Mods may *execute* in any order (EaglerML runs each script when its download ends – I saw `m1-armor-tools` execute before `m1-ores`), so registration is no longer done at execution time: every pack registers through `globalThis.__m1reg` (client: `load` event, server worker: `bootstrap`) and runs its dependencies first (`defineMod(id, deps, fn)`; `blocks-pack` and `items-pack` were changed the same way).

| id | needs | content | verified (observed) |
|---|---|---|---|
| **m1-ores** | – | Tin/Copper/Silver/Sapphire ore, storage blocks, ingots, nuggets, sapphire gem, 18 recipes; **world generation** | gen: counted 1540 copper, 1071 tin, 361 silver, 98 sapphire, 90 ruby ore blocks in a 81x81 column of a fresh world; smelting results (`FurnaceRecipes`) copper/tin/silver ore→ingot, sapphire ore→sapphire; breaking sapphire/ruby ore drops the gem, others drop themselves |
| **m1-armor-tools** | m1-ores, items-pack | sword/pickaxe/axe/shovel/hoe + 4 armor pieces for copper, tin, silver, sapphire; ruby: hoe + armor (other ruby tools come from items-pack); 41 items, 45 recipes | stats read back (copper pickaxe 190 uses, sapphire pickaxe 1800); armor value sapphire 20, tin 9 (matches material definition); **sapphire armor renders on the player model** (screenshot); recipe shapes inspected (pickaxe `CCC/_S_/_S_`, hoe 2x3, chestplate 3x3) |
| **m1-decor** | – | 16 lamps (light 15), 16 concretes, glass bricks (translucent), 4 plank + 4 stone/brick variants each with **stairs**, 2 lanterns (custom small model, light 13/10); 51 blocks, 51 recipes | all 71 mod blocks placeable and read back; screenshot wall; creative Building Blocks end (screenshot) |
| **m1-food** | – | cheese, toast (smelt bread), cheese sandwich, berry pie, golden cheese (regen), golden berries (absorption), berry juice (drink, returns bottle, speed), **berry bush crop** (`BlockCrops` subclass, 8 growth stages; blueberries plant it; ripe bush drops 1-3 berries; wild ripe bushes generate on grass in ~1 of 5 new chunks) | food values read; golden cheese gave regeneration; juice gave speed and returned a glass bottle; berries planted on grass → `berry_bush`; ripe bush dropped 2-3 berries. **Wild bush generation: hook installed (log line) but I did not count bushes in the world – unverified** |
| **m1-magic** | – | Fireball / Lightning / Teleport wand, Healing Staff (enchant glow, per-player cooldowns 1.5/2.5/3/6 s) | via real client `rightClickMouse()`: teleport 11.5→19.6 (stopped at a wall), healing 4→13 hp, fireball blew up the lamp wall (screenshot), lightning strike + fire (screenshot) |
| **m1-explosives** | – | Mega TNT (power 9), Nuke-lite (power 22, 5 s fuse), Dirt TNT (9x9x9 ball → dirt), Bounce TNT (launch, no block damage); flint & steel / redstone; own server tick handler detonates the vanilla `EntityTNTPrimed` | ignited through the real `onBlockActivated`; blocks removed in r=6: mega 72, nuke 222, bounce 8 (no crater), dirt TNT converted 124 blocks to dirt; fuse flashing screenshot. Redstone ignition path **not exercised** |
| **m1-storage** | – | Ender Pouch (item) + Ender Crate (block): open *your* vanilla ender chest | real "Ender Chest" GUI opened from the item (screenshot, container with 63 slots); crate right-click code path not exercised separately |
| **m1-mobs** | – | zombies: 35% (+10%/looting) copper nugget (gold nugget if m1-ores absent); pigs: extra porkchop + 25% apple; chickens: 50% egg; **Boss Summoner** item → Boss Zombie (300 hp, 8 dmg, armor, red name) with 3 sapphire + 4 gold on death | invoked the drop hook directly (20 zombies → 12 nuggets; 20 pigs → 29 chops + 4 apples); summoner spawned a 300-hp zombie named "Boss Zombie"; boss drop = 3 Sapphire + 4 Gold. Not done by killing with a sword |
| **m1-tools-extra** | – | Hammer & Excavator (3x3 in the plane facing you), Giant Pickaxe (5x5) | 7x7x7 stone cube: hammer removed 9 (z-plane and down), giant pickaxe 25, excavator on dirt 9, excavator on stone only 1 (wrong tool class → no area); survival stack damage applied (3). Not tested with a real mining click |

### Not made / dropped
* **Backpack with its own inventory and a larger placeable chest ("crates")**: need custom TileEntity/Container/NBT classes; not attempted. m1-storage offers the ender-chest based substitute only.
* **Custom creative tab "Arcade Decor"**: all 12 creative tabs exist in 1.8.8 and `CreativeTabs` instances cannot be added safely; decor sits in Building Blocks / Decorations (searchable).
* **Bucket-like items**: not done.
* **Vein/Tree "giant pickaxe" overlap with M2**: no overlap; Hammer/Excavator/Giant Pickaxe only.

## Bugs found and fixed on the way (useful for other tracks)
1. **`blocks-pack` shipped blocks that could not be placed**: `fixupBlockIds()` walks `blockRegistry.registryObjects.hashTableKToV`, which silently skips ~20% of the entries (16 of 71 blocks, e.g. `lamp_red`, `glass_bricks`: `BLOCK_STATE_IDS.get(state) == -1`, `world.setBlockState` returned false). Replaced everywhere by iterating `globalThis.__arcade.blocks` (every state of every mod block). Verified: 71/71 placeable. The old stage/ `blocks-pack` has the same bug (probably the same effect on its 7 blocks depending on ids).
2. **Custom armor invisible**: the renderer switches on `ArmorMaterial.ordinal()` through a 5-entry table; an ordinal > 4 renders nothing. Armor materials now use ordinals 1-4 (iron-like branch).
3. Raw vs wrapped objects: `ModAPI.blocks.x` / `getCommandSenderEntity()` are proxies (no `$` methods) – use `.getRef()`.
4. **Reading/writing a block in an unloaded chunk from server JS hangs the integrated server worker forever** (twice in my tests). Never do it from a mod.
5. Ore generation: hook `BiomeDecorator.generateOres` and call `genStandardOre1(this, count, new WorldGenMinable(state, size), minY, maxY)` after the original (guard `ModAPI.util.isCritical()`); that is the vanilla pipeline, so ores fill every newly generated chunk. Existing chunks are untouched.

## Tests of combinations
* All 5 existing packs + all 9 m1 mods loaded together (dev-eval, AsyncSink, tex-loader also loaded): fresh **creative** world and fresh **survival** world created; no `srv error`/`cli error` apart from the injector's known resource-bake noise; all recipes registered (130 of the 142 new items/blocks are craft outputs; the rest are ores/world blocks/crop).
* **Save & quit → page reload → load world** (survival world): all 71 mod blocks I had placed read back correctly; the loader also picked up the fixture PNG in that boot. (The player had died before saving, so inventory persistence was not checked.) A creative world from an earlier run also loaded after a hang/reload.
* Not tested: m1 mods loaded alone one by one (only the whole set), combination with the **M2** mods, LAN/multiplayer, loading a world without the packs (unknown ids), real mining with the area tools, killing mobs with a weapon, crafting by hand in the GUI (recipe objects were inspected instead), and whether wild berry bushes actually appear.

## Load-order notes
* Manifest order: `libs` (AsyncSink, tex-loader), then blocks-pack, items-pack, commands-pack, gamerules-pack, qol-pack, m1-ores, m1-armor-tools, m1-decor, m1-food, m1-magic, m1-explosives, m1-storage, m1-mobs, m1-tools-extra. Dependencies (`needs`) are resolved by `mods-boot.js`, and independently at runtime by `defineMod`, so a different order is safe.
* All m1 packs with textures take the same ~3 s resource reload as before (debounced across packs by `__ArcadeCommon`); with 160 textures the reload took a few seconds on software GL.
* World content is item/block-id hashed by `ModAPI.keygen`; ids are stable as long as the **same set of names** is registered. Worlds with these blocks need the same packs (`affectsWorld: true`); I did not test what vanilla does with unknown ids.
* Server worker facts: server-side `console.log` is invisible from the page (use the dev mod); register recipes at `bootstrap` only.

## Screenshots (stage2/screenshots-m1/)
m1-decor-wall (lamps, concretes, planks/stairs, lanterns, ores, blocks, berry bush stages in a row, wands in hotbar) · m1-creative-buildingblocks-end (creative tab with new blocks) · m1-armor-sapphire-3rdperson-survival (sapphire armor rendering, survival) · m1-storage-ender-pouch (Ender Chest GUI from the pouch) · m1-wand-fireball / m1-wand-lightning (real right-click, creative) · m1-tnt-fuse (primed TNT/explosions on the slab).
