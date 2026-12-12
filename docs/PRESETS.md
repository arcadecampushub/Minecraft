# TRACK PRESETS: "Presets" (Skyblock / OneBlock) on the Create World screen

Covers 1.8.8, 1.12.2-fixed, 1.12.2 (old WASM) and 1.5.2. 26.1.2 is intentionally not touched.
Nothing was committed or pushed, and `arcade/Minecraft` and `arcade/site` were not edited.
Tests ran against a scratch copy (`research/pserve/Minecraft`, `python3 -m http.server 8812`) in Chromium sessions `pre3`/`pre4`. Each test used a fresh `127.0.0.x` origin (empty IndexedDB).
Screenshots are in `screenshots-presets/`.

## Results per version (all observed in the browser)

| Version | Presets button | Skyblock | OneBlock |
|---|---|---|---|
| **1.8.8** (rebuilt client `Minecraft/1.8.8-presets/index.html`) | **Native Java button** "Presets..." in GuiCreateWorld (`188-01`) opens the picker (`188-02`) | **Works.** Choosing it creates the world through `achMods.pending` → Java auto-create, reloads once, and loads into the world. The `m3-presets` mod builds the island at spawn (L-island, oak tree, chest) (`188-03`). The chest holds a lava bucket, 2 ice, sapling, melon, pumpkin seeds, sugar cane, both mushrooms, and 3 bones (`188-04`). | **Works.** You spawn on one grass block (`188-06`). Breaking it regenerates the block from the phase table (dirt, then log, …) (`188-07`, `188-08`). `/oneblock` reports "2 blocks broken - phase 1/6 Plains (next: Underground at 51)" (`188-09`). |
| **1.12.2-fixed** | Page overlay: a native-looking "Presets..." button drawn into the free slot of the vanilla Create World screen (canvas pixel detection) (`112fixed-01`). A small "Presets" button also sits above the Mods button on the title screen and world list. | **Works.** A prebuilt world is written into the client's IndexedDB. The page reloads and drives Singleplayer → world → Play on its own, and you spawn on the island (`112fixed-03`). The chest contents are correct (`112fixed-04`). | **Works, with command blocks only.** The block regenerates (`112fixed-07`). The phase title "Underground" appeared after the progress counter was moved forward (`112fixed-08`). The mob dice works: forcing the dice block spawned a pig (`112fixed-09`). |
| **1.12.2** (old WASM) | Same overlay (`112old-01`, `112old-02`, `112old-03`) | **Works**, including the automatic open (`112old-04`, `112old-05`, `112old-06`) | **Works**: the same command-block machine regenerates the block (`112old-08`) and shows the phase title (`112old-09-oneblock-phase2-title`) |
| **1.5.2** | Same overlay (`152-01`). The picker shows OneBlock disabled with the reason (`152-02`). | **Works.** The 1.5.2 world format (numeric item IDs, `worlds.txt` list) is written into `_net_lax1dude_eaglercraft_sp_VirtualFilesystem_1_5_2_OFFLINE`, and you spawn on the island with the chest filled (`152-03`, `152-04`). Auto-open was verified too: the world opened without any clicks after the profile screen (`152-05`). | **Not offered.** 1.5.2 has no `/setblock`, `/clone` or repeating/chain command blocks, and there is no mod loader on the stock page, so a regenerating block can't be done there. Skyblock only. |

## How it works
- **`Minecraft/presets.js`** loads after `mods-menu.js` (`tools/add-presets-tag.py <page>` inserts the tag; it is idempotent).
  - Public API: `window.achPresets = {list, open, create(id, name, {opts:{cheats}}), buildWorld, writeWorld, detect, phases}` and `window.__achsPresets(screen, folder, display)`, which the 1.8.8 Java button calls.
  - UI: its own Minecraft-styled overlay (game font and textures from `ui/`, in a shadow DOM, with a compact layout on short screens). Toasts go through `window.achUI.toast` when that exists (feature-detected) and fall back to its own toast.
  - **1.8.8:** writes the per-world mod list (`achMods.setWorldMods(folder, [...defaults, "m3-presets"])`) and `sessionStorage achMods.pending = {folder, display, create:{worldType:1 (FLAT), generatorSettings:"3;minecraft:air;1;achs_<preset>", ...}}`, then reloads. The Java auto-create path (Track A) creates the void world with `m3-presets` loaded. If the name was not changed in the picker, the folder name from the Java screen is reused.
  - **Other versions:** writes a complete world straight into the game's own IndexedDB store, in that client's exact format:
    - `level.dat`: flat void generator, spawn, player position and pitch, game rules, version tags.
    - Chunk NBT for the island, with tile entities and tile ticks.
    - An appended line in the world list file.
    - Then it reloads, and the page drives the menus to open the newest world. It finds the first entry in the list by pixel scan, because 1.5.2 centres short lists.
  - The formats were taken from dumps of real worlds (`research/presets/dump112f`, `dump152`, and `nbt.py`).
  - Detecting the screen means reading the WebGL canvas (`preserveDrawingBuffer` is forced on non-1.8.8 pages). It does **one** `getImageData` per scan; the earlier version did one per pixel, which froze the tab.
- **OneBlock on 1.12:** about 130 command blocks: one repeating command block plus a chain that snakes through the 4 chunks around (0,0), which stay loaded while you stand on the block.
  - The phase templates are real blocks (including chests with phase loot) at y=4, with a tagged marker armor stand above each one. `execute @r[tag=p<k>] … clone` copies a random template onto the block.
  - Progress is kept as the **height of a marker armor stand**, which moves up 0.02 per block. Phase = the integer y band. This is needed because `/scoreboard players …` throws "An unknown error occurred" on the 1.12.2-fixed build. Only `scoreboard objectives` works there.
  - Phase titles fire once each, using a flag block per phase.
  - Each block has a 1/30 chance per mob type of summoning a phase mob (30 "dice" armor stands, one standing on gold).
  - Players inside the new block are lifted on top of it. An invisible barrier under the block stops sand and gravel from falling.
- **`Minecraft/mods/m3-presets.js`** (1.8.8 EaglerForge mod, server side via `ModAPI.dedicatedServer.appendCode`):
  - It detects the `achs_skyblock`/`achs_oneblock` marker in the generator options.
  - It builds the island at the world spawn once, using game rule `achsPresetBuilt`, then sets spawn and a forced bed spawn for each player.
  - For 30 s after load it rescues players who fall below y=40.
  - OneBlock state (`achsOneBlockPos`, `achsOneBlockCount`) is stored in level.dat game rules. Phases and loot are the same as the 1.12 version.
  - Commands: `/oneblock` (progress) and `/presetsdebug` (diagnostics).
- **`mods-m3.json`** is the manifest fragment for `mods/mods.json` (id `m3-presets`, versions ["1.8.8"], affectsWorld true). The scratch test merged it into `mods/mods.json`.
- **Prebuilt maps** in `Minecraft/maps/{skyblock-1.12.2, oneblock-1.12.2, skyblock-1.5.2}/` hold `level.dat` plus `level0/*.dat`. These are the exact files presets.js writes into IndexedDB, generated with the same code, for reference or offline import.

## Java (1.8.8)
- `trackP.diff` contains only the Presets changes on top of Track A (`ws2` → `ws5`):
  - GuiCreateWorld: button id 18 "Presets..." at (w/2-75, 162), hidden on the "More World Options" page.
  - `ModsBridge.presets()`.
  - The `presets` op in both `PlatformRuntime` JSBody bridges.
  - The `<script src="../presets.js" defer>` tag in the offline template.
- `trackP-full.diff` is the complete `git diff` of `research/ws5` (Track A plus Presets, including the untracked new files).
- It is kept separate from `research/wsj` (the join feature). Merging means applying `trackP.diff` there.
- Build: `./gradlew target_teavm_javascript:makeMainOfflineDownload` (exit 0), then EaglerForgeInjector, giving `Minecraft/1.8.8-presets/index.html` (78.6 MB, md5 `6353e149…`). It works with or without `presets.js`: without the page script the button does nothing.

## Bugs found and fixed while testing
- The `m3-presets` island did not build (the tick threw `Cannot read properties of undefined (reading '$needsRandomTick')`). Wrapped `IBlockState` proxies were being passed back into `setBlockState`. Fixed: states are now cached as raw `.getRef()` refs. Tick errors are now also reported in chat (at most 3 times).
- The 1.12 OneBlock first version did nothing on 1.12.2-fixed:
  - Its chain lay partly outside the loaded chunks.
  - It relied on `/scoreboard players`, which is broken on that build.
  - It was rewritten (see above).
- Reading pixels one at a time with `getImageData` locked up the page (CDP timeouts). It now uses one readback per scan.
- `@font-face` declared inside the shadow root was ignored, so the font is now declared on the document.
- The floating button moved from the bottom/top corners, where it covered game text, to just above the Mods button. It only shows on the title screen and world list once detection works.

## Known limitations (honest)
- **1.8.8:** the first time you open a preset world, you can watch the island appear in the first second (it is built on the server's first ticks after the player joins).
  - A world that was already opened with a broken mod build starts on the death screen once; Respawn puts you on the island.
  - The world is created with a FLAT generator, so the vanilla world list shows it as a normal survival world.
- **Non-1.8.8:** auto-open after the reload clicks through the menus by pixel detection.
  - If the user is on another screen, such as the first-run profile/skin screen, auto-open waits. After about 3 minutes it gives up with a toast: "Open Singleplayer and choose …".
  - The Create World screen's own name field can't be read on these clients, so the picker has its own World Name field.
  - The native-slot button only appears when the screen is recognised (tested at GUI scale 1 at 780×437, and the detection loops over scales 1-8). If it is not recognised, the small "Presets" button on the title screen and world list is the fallback.
- **OneBlock on 1.12** is vanilla command blocks:
  - It needs no cheats to run, but the command blocks and markers are real blocks and entities under the island (y=2..10, x/z -16..15).
  - Phase boundaries are about 50/150/250/400/600 blocks, approximate within the 0.02 step.
  - The 1/30 mob chance is per mob type, so each block spawns 0-n mobs at random. This differs from the 1.8.8 mod, which spawns one mob every 10th block.
- **OneBlock is not available on 1.5.2** (no regenerating mechanism without a mod loader). The picker shows it disabled with the reason.
- The `stage4/m152` track (ArcadeModAPI-152 rebuild of 1.5.2) belongs to another agent. presets.js does not depend on it. A OneBlock for 1.5.2 could be built on that API later; I did not do that here.
- The tests used `stage4/Minecraft/mods-menu.js` (the UI2 rewrite, with `achUI`) and `stage4/Minecraft/ui/`. presets.js only uses `achUI.toast`, and only when it exists.

## Files
- `Minecraft/presets.js`
- `Minecraft/mods/m3-presets.js`
- `mods-m3.json`
- `tools/add-presets-tag.py`
- `Minecraft/maps/`
- `Minecraft/1.8.8-presets/index.html`
- `trackP.diff`, `trackP-full.diff`
- `screenshots-presets/`
- This file
