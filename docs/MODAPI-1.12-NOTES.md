# ModAPI on the moddable 1.12.2 client – working recipe + gotchas (EaglerForgeInjector 2.7.97, `ModAPI.is_1_12 === true`)

Client: `stage2/Minecraft/1.12.2/index.html` (built from the "Eaglercraft 1.12" u2 JS workspace, see TRACK-R.md).
Working reference mod (block + client command + server command + game rule): `stage2/mods-test/arcade_proof_112.js` (needs `AsyncSink.js`, copy beside it). All items below were **run and observed** in headless Chromium unless marked (untested).

## Loading mods in tests
`index.html?noInitialModGui=true&mod=<abs url AsyncSink.js>&mod=<abs url yourmod.js>` (repeatable `mod=`; absolute URLs; load order = order given). In production use `eaglercraftXOpts.Mods = [urls]` (what `mods-boot.js` sets). Mods load *before* the main menu, during a grace period; `ModAPI.materials/blocks/items` already exist at mod-load time (client-side registration right in the mod body works – no event needed).

## 1.12 vs 1.8 – what differs (concrete)
| thing | 1.8.8 | 1.12.2 |
|---|---|---|
| `ModAPI.is_1_12` | false | true (detected via `nleit_MainClass_main`) |
| block registry | `ModAPI.reflect...staticVariables.blockRegistry` | same alias exists (`REGISTRY` aliased to `blockRegistry`/`itemRegistry` by the injector) |
| register block | `registerBlock0` + `registerItemBlock0` | same, but **no** `$defaultBlockState` line (built in); `Block` ctor `blockSuper(this, material)` (`getSuper(blockClass, x=>x.length===2)`) |
| register item | `registerItem` | same (`itemSuper` = ctor with `x.length===1`) |
| creative tab | `CreativeTabs.tabBlock` / `tabMisc` | `staticVariables.tabBlock` for blocks; **`MISC`** (upper case) for misc items |
| sound type | `ModAPI.blockSounds.soundTypeX`-ish | `ModAPI.blockSounds.STONE / PLANT / ...` (1.12 `SoundType`) |
| block state ids | n/a | **must call `fixupBlockIds()`** (copy from `examplemods/custom_block_112.js`) after registering, on client AND server, else `BLOCK_STATE_IDS` lacks the block |
| chat component | `ChatComponentText` | `net.minecraft.util.text.TextComponentString` |
| player/world aliases | `thePlayer/theWorld` | injector adds `$player/$world` aliases |
| client unlocalized/L10N keys | `tile.<name>.name` | `tile.<name>.name` (AsyncSink `L10N.set`) |
| AsyncSink resource pack | file path `.../resourcepacks/AsyncSinkLib/...`, pack_format 1 | same path, pack_format 3, FS db `_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_12_2_` (the client DB; worlds live there too) |
| item/block model files | `models/item/x.json` ... | same; **also** `blockstates/<name>.json` needed for blocks (`{"variants":{"normal":[{"model":"<name>"}]}}`) and `textures/blocks/` (plural `blocks`, `items`) |

## Gotchas found the hard way
1. **Server code = separate worker.** `ModAPI.dedicatedServer.appendCode(fn)` serialises `fn.toString()` and runs `(fn)(true)` in the worker immediately: closures from the mod do NOT exist there and each call is its own IIFE. To share helpers send ONE string: `appendCode([helperA, helperB].map(f=>f.toString()).join("\n") + "\n(" + serverMain.toString() + ")();")`. Substitute constants with `.replace("__X__", value)`.
2. **Use explicit block ids on both sides** (`registerBlock0.method(3001, name, block)`, ids < 4096). With `ModAPI.keygen.block()` (hash probing over the *current* registry) the client crashed on `SPacketBlockChange` (`Cannot read properties of null (reading '$block')`) the first time the server sent the block; with a fixed id on both sides no error occurred. (I did not read back the server-side keygen id to prove the mismatch, but the symptom disappeared with fixed ids.) For many mods: keep one id table (e.g. `ids.json`) and allocate unique ids per mod there.
3. **Server events:** `bootstrap` fires on the server when registering – register blocks there. `ModAPI.server` is **not** reliably set in `serverstart`; create per-world state on the first `tick` (guard with a flag). `processcommand` (`{command, sender, preventDefault}`) must set `preventDefault=true` or vanilla answers "Unknown command". Reply with `e.sender.addChatMessage(TextComponentString.constructors[0](ModAPI.util.str(text)))`. Commands typed in the client chat reach the integrated server as normal commands; client-only commands use the `sendchatmessage` event (`e.preventDefault=true`) – verified both.
4. **Field names differ from your memory of MCP 1.12:** `MinecraftServer.worldServers` (not `worlds`), `World.getGameRules()`. Wrong name → `undefined` → `TypeError` inside the handler (the handler's exception silently aborts it). Wrap handler bodies in try/catch and echo errors to chat while developing – the server worker has no console you can see.
5. **TeaVM dead-code elimination:** methods not used by the game are removed (`GameRules.hasRule` was *not callable*). Probe with `getString(key)` (returns `""` for unknown rule) and create with `setOrCreateGameRule(key,value)`. Always check `typeof obj.method === "function"` for exotic methods.
6. **Return values from the wrapped (`ModAPI.server...`) objects are Proxies**, including Java Strings. `ModAPI.util.ustr(proxy)` throws `reading 'data'`; use `ustr(proxy.getRef())`. Arguments passed *into* Java methods must be raw Java values (`ModAPI.util.str("x")`), not JS strings.
7. **Game rule:** `rules.setOrCreateGameRule(str("arcadeRule"), str("true"))` creates a free-form rule (`ANY_VALUE`) that `/gamerule arcadeRule [value]` can read/write, and it persists in the world's level.dat (verified: value `false` survives world reload and the mod does not overwrite it because it only creates when `getString` is empty).
8. **Textures:** AsyncSink writes an in-memory resource pack into the client FS. The player (or the hub) must enable "AsyncSinkLib" once in Options → Resource Packs (hover icon → arrow → "Select this resource pack" → Done); it is then remembered. Without the pack, blocks/items exist and work but are **invisible/black** (verified: `/setblock` worked, outline visible, no texture). `.reload_tex` in chat **crashed the game** (`nmcrt_TextureMap_tick … reading 'data'`) when the pack was not enabled yet; after enabling the pack in Options (resources refresh) textures show, no `.reload_tex` needed. Texture PNG can be generated at runtime (canvas → `toBlob` → `arrayBuffer`) – verified.
9. **Autosave/worlds:** worlds containing mod blocks reload fine when the same mod set is loaded (verified: block placed, quit, page reload, world re-entered, block present). Loading such a world *without* the mod → unknown block ids (untested; expect air/missing).
10. Injector adds its own **"Mods" button bottom-left of Options** (opens the injector's mod manager, `modapi_displayModGui`). Harmless, same as 1.8.8; our native Mods buttons are separate (ids 12/16/17/18).
11. Chrome memory: the 86 MB file + game ≈ 1.3 GB renderer; the test browser crashed twice (lost its storage each time). Use fresh worlds per test.
12. Not tested: entities, custom crafting recipes, items with `useless_item_example_mod_112.js`, enchantments, LAN/multiplayer registry sync (registries are per client; joiners need the same ids), `/minify` of the injector.
