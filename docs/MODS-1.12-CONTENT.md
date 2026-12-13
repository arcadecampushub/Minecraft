# TRACK MA: content mods on 1.12.2 (EaglerForge 1.12 client)

The 12 content mods now run on **1.8.8 and 1.12.2 from the same file**. Each file branches on `ModAPI.is_1_12`; the 1.8.8 code path is unchanged.

- Nothing was committed, and the live repo was not edited.
- Test client: `stage2/Minecraft/1.12.2/index.html`, served as `1.12.2-fixed/index.html` from a scratch copy on port 8822. `R5-READY.txt` never appeared, so the newer stage5 client was not tested.

## Deliverables
| file | what |
|---|---|
| `Minecraft/mods/{blocks-pack,items-pack,m1-ores,m1-armor-tools,m1-decor,m1-food,m1-magic,m1-explosives,m1-storage,m1-mobs,m1-tools-extra,m3-presets}.js` | Built mods, 1.8.8 + 1.12.2. These are exactly the files that were tested. |
| `src-m1-112/` | Sources: a copy of `stage2/src-m1` with the 1.12 layer added. `python3 build.py` writes to `../Minecraft/mods/`. |
| `mods-112-content.json` | Full manifest entries for the 12 ids, with `versions: ["1.8.8","1.12.2"]`. Merge by id. |
| `mods-boot-files.patch` | `files[version]` support, plus version detection from `location.pathname`. The live working copy of `mods-boot.js` **already contains it** (uncommitted); the patch is that diff against HEAD. None of my mods need `files`, because they are all single-file. |
| `screenshots-ma/` | Evidence: `112-*` for 1.12.2, `188-*` for the 1.8.8 regression check. |

Notes on the other files in `stage5/Minecraft/mods`:
- `m2-*`, `m4-*`, `commands-pack`, `gamerules-pack` and `qol-pack` belong to other agents and were not touched.
- `commands-pack`, `gamerules-pack` and `qol-pack` rebuild byte-identical from these sources.

## What changed (the 1.12 layer, mainly in `common_m1s.js`)
- **Fixed numeric ids on 1.12** (`ID112` table). On 1.8 the code still uses `ModAPI.keygen`.
  - Blocks are 3000-3085; items are 4200-4299.
  - `blocks-pack` and `items-pack` carry the same numbers.
  - **Never renumber these.** 1.12 chunks store numeric block ids.
- **Names that differ on 1.12:**
  - Materials are upper case (`ROCK`, …).
  - Block sounds use `setSoundType(ModAPI.blockSounds.X)`.
  - Creative tabs: `BUILDING_BLOCKS`, `MISC`, … are mapped from the 1.8 names.
  - `ModAPI.items` / `ModAPI.blocks` are keyed by field name (`STICK`, `PLANKS`). The new `VI()` / `VB()` helpers handle this.
  - Classes moved: `util.math.BlockPos`, `util.math.AxisAlignedBB`, `TextComponentString`, `BlockRenderLayer`.
- **Recipes:** 1.12 uses JSON recipes via `CraftingManager.func_193376_a` (parse) and `func_193379_a` (register).
  - 1.12 rejects legend symbols that the pattern does not use, so unused keys are dropped.
  - Recipe names are `arcade_*` / `arcade_m1_*`.
  - Smelting uses the same `FurnaceRecipes` API as 1.8.
- **Method signatures handled:**
  - `onItemRightClick(world, player, hand)` returns `ActionResult`.
  - `onBlockActivated(…, hand, facing, …)`.
  - `neighborChanged`.
  - `onBlockDestroyed(stack, world, state, pos, entity)`.
  - Hardness and material now take the block state.
  - `canSustainBush(state)` for the berry bush.
  - `getBoundingBox` replaces `setBlockBounds` for lanterns.
  - `PotionEffect` objects for food effects.
  - `EntityEquipmentSlot` for armor.
  - `EntityLiving.dropLoot` is hooked for mob drops (dropFewItems is never called for loot-table mobs).
  - Worldgen hooks: `generateOres(this, world, rand)` and `ChunkGeneratorOverworld.populate(this, x, z)`.
- **Bugs found on 1.12 (TeaVM / table quirks), all fixed:**
  - `ItemAxe` reads `ATTACK_DAMAGES[material.ordinal]` from a 5-entry table. Custom materials got NaN damage, so damage and speed are now set explicitly.
  - Armor was **invisible** because `LayerArmorBase` switches on a 5-entry table by `ArmorMaterial.ordinal`. The ordinal must stay in 1..4, as the 1.8 code already did.
  - The armor reduction array must be in **feet, legs, chest, head** order on 1.12 (it is reversed relative to 1.8).
- **Client asset changes:**
  - 1.12 item models use `item/generated` / `item/handheld` instead of the 1.8 `thirdperson` display blocks.
  - The texture-animation guard also wraps `TextureMap.tick`, which exists on 1.12.
- **`m3-presets` on 1.12:**
  - The wrapper misses `$connection0` and `$dimension`, so these are read raw.
  - `WorldProvider.getDimensionType()` **hangs the server worker**, so it is avoided.
  - `GameRules.hasRule` was removed by TeaVM dead-code elimination; `getString` returns `""` for an unknown rule and is used instead.
  - Mobs are spawned with `EntityList.createEntityByIDFromName`, because `MinecraftServer.canCommandSenderUseCommand` was also removed, so `/summon` run as the server throws.
  - Mob names use the 1.12 ids.
  - Worlds that presets.js prebuilt (island or command-block OneBlock, without our game rule) are detected by checking for blocks around spawn. The mod then only rescues and respawns players there.

## Per-mod status on 1.12.2 (everything below was observed in the browser unless marked)
| mod | status | evidence |
|---|---|---|
| blocks-pack | **works** | All 7 blocks are registered. They place with the PNG textures and are held and rendered (`112-01`). Ruby ore smelts to ruby. Bounce block behaviour was **not tested**. |
| items-pack | **works** | Ruby, 4 tools and ruby apple, with textures. 8 recipes are registered and looked up by name. Crafting Block of Ruby → 9 Ruby worked in the real inventory UI (`112-02`). Stats: sword/pickaxe 900 uses, axe damage 8.5. |
| m1-ores | **works, including worldgen** | In 9 new chunks: ruby ore 40, copper 628, tin 465, silver 158, sapphire 48 (`112-03` shows the exposed veins). 18 recipes. |
| m1-armor-tools | **works** | 41 items and 45 recipes. Armor values are correct after the order fix. Sapphire helmet and chestplate render on the Boss Zombie (`112-13`). Tool durability values are as in 1.8. |
| m1-decor | **works** | 51 blocks (lamps, concrete, glass bricks, plank/stone variants, stairs, lantern model) render (`112-05`, `112-06`). 51 recipes. |
| m1-food | **works** (planting not tested) | Golden cheese gives Regeneration 8 s. Berry juice gives Speed 45 s and returns the bottle. Hunger restored. 7 recipes. Wild bushes: berries dropped from bushes destroyed by an explosion (indirect). A direct scan was not completed. Planting berries was **not tested**. |
| m1-magic | **works** | Fireball wand: explosion and fire through the real right-click path (`112-07`). Lightning wand: a bolt was added and the cooldown message appeared. Teleport wand: moved about 18 blocks. Healing staff: healed, with a chat message. |
| m1-explosives | **works** (partly tested) | Dirt TNT lit with flint & steel through the real right-click; 181 blocks turned to dirt (`112-10`). Mega, Nuke and Bounce share that code path and were **not detonated**. Redstone ignition was **not tested**. |
| m1-storage | **works** | The Ender Pouch opens the ender-chest GUI (`112-08`). Ender Crate activation shares that code path and was **not clicked**. |
| m1-mobs | **works** | The Boss Summoner spawns a Boss Zombie with 300 HP, a sapphire sword and armor (`112-09`). On a player kill it dropped 3 sapphire and 4 gold. Ordinary zombie/pig/chicken extra drops use the same hook but were **not observed**. |
| m1-tools-extra | **works** | Hammer: `onBlockDestroyed` broke exactly the 3x3 plane (`112-11`). Excavator and Giant Pickaxe use the same code and were not tested. |
| m3-presets | **works** | Skyblock in a void flat world `3;minecraft:air;1;achs_skyblock`: island, tree and chest with the correct 9 items (`112-12`). OneBlock: the block regenerates, `/oneblock` shows progress, "Phase 2: Underground" was announced at 51, a cow was summoned at block 10, and respawn lands on the block (`112-17`). Detection of presets.js prebuilt worlds is **untested**. |

**All 12 together:**
- Every mod registers with no errors (logged recipe counts above).
- World created → blocks placed and items given → Save and Quit → **full page reload** → world re-entered → all 13 placed blocks, the stairs and the inventory were intact (`112-14` → `112-15`).

**1.8.8 regression check** (blocks-pack, items-pack, m1-ores, m1-armor-tools, m1-food, m1-decor on the live 1.8.8 client):
- Registration counts are identical to before: 7 blocks, 6 items, 8 / 18 / 41+45 / 51+51 / 7 recipes.
- Blocks and items render (`188-01`).
- Ore generation still works: ruby 15, copper 414, tin 276, silver 72, sapphire 29 in 3x2 chunks.

## Known limitations / notes for the integrator
- **Mods must be loaded on 1.12 for any world that has mod blocks.** I opened such a world once without mods by accident: mod blocks became air and mod items vanished from the inventory, and that is saved (`112-16`). The per-world mod list in mods-boot.js prevents this; 1.8 behaves the same.
- **Textures:** `ArcadeCommon.doRefresh` enables the AsyncSinkLib pack automatically on 1.12, after one retry; no manual Options step was needed. The AsyncSink "Please enable…" text still flashes at boot.
- **Old WASM `1.12.2/` page:** mods-boot also resolves `/1.12.2/` to version "1.12.2", but that page has no ModAPI, so the mods simply do nothing there. The hub may still list them for it.
- **Test harness:** the 1.12 client crashed the harness browser several times (renderer and CDP timeouts while the 86 MB page parses). I finished the tests with my own headless Chromium.
- **Not tested:** LAN or multiplayer with these mods. On 1.12 the fixed ids make a joiner's registry match the host's, provided both load the same mods.
