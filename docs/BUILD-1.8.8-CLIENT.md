# TRACK A – modded EaglercraftX 1.8.8 (u53) client with native "Mods" buttons

Deliverable: `stage/Minecraft/1.8.8/index.html` (78,569,372 B = 74.9 MiB, single self-contained offline HTML, injector-processed, `ModAPI.version` = 2.7.97). Under GitHub's 100 MB limit; no shrinking needed.
Diff of all source changes: `stage/trackA.diff` (unified, ws1 -> ws2). Workspace: `research/ws2` (ws1 untouched).

## Build
```
cd ~/arcade/research/ws2
export JAVA_HOME=~/.local/jdk/jdk-17.0.21.1+2
systemd-run --user --scope -p MemoryMax=8G ./gradlew target_teavm_javascript:makeMainOfflineDownload --no-daemon   # ~45 s warm
cd ../inj && node cli.js ../ws2/target_teavm_javascript/javascript/EaglercraftX_1.8_Offline_en_US.html \
   ~/arcade/stage/Minecraft/1.8.8/index.html /eaglerforge
```
(ws2 keeps the ws1 recipe: obfuscated=false, generateJavaScript doLast removed, ForceReflection.)

## Files changed
- `target_teavm_javascript/javascript/OfflineDownloadTemplate.txt` (HTML template): `<script src="../mods-boot.js">` first in `<head>` (404 is harmless); our launch options; `<script src="../mods-menu.js" defer>` before `</body>`; click-to-play audio gate (`achs_play_gate`) ported into the countdown logic; `noInitialModGui:true` (hides the injector's own mod manager page).
  - Options are now `window.eaglercraftXOpts = Object.assign(window.eaglercraftXOpts||{}, {...})` so a `.Mods` array set by mods-boot.js is preserved. (The old client used `eaglercraftXOptsHints` because of its signed-bundle loader; this offline template reads `eaglercraftXOpts`.) Contents: container, `worldsDB:"worlds"` (same IndexedDB name as old client), servers [PatentSMP wss://eagler.arcadecampushub.online/], 3 relays, `?server=` -> joinServer (only `/eagler\.arcadecampushub/i` hosts, else PatentSMP), `_patentsmpEaglerOnly1` localStorage cleanup, "Enter Boot Menu" -> `eaglercraftXOpts.showBootMenuOnLaunch`.
  - NOT ported: the `_achsSrvFix2` degenerate-server-list NBT scan (only fixes lists saved by the old client; same localStorage key `_eaglercraftX.s` is used by the new client, so a stale bad list could persist for old users — port it if that matters). `checkRelaysForUpdates` set to **false** (old: true) – this build is unsigned and the update-checker would offer to replace it.
- New `src/main/.../v1_8/ModsBridge.java` (Java API: `open`, `beforePlayWorld`, `takePendingWorld`, `currentWorldFolder/Display`).
- `PlatformRuntime.java` in `teavm` (real impl, `@JSBody`), `wasm-gc-teavm` (same JSBody, uncompiled), `platform-api` (decl), `lwjgl` (stub): `modsBridge(op,a,b,c)`.
- `GuiMainMenu`: Mods button (id 16) in the vanilla Realms slot (replaces the GitLab / "Download offline" button); auto-launch of pending world.
- `GuiSelectWorld`: bottom row now Rename/Delete/Backup/**Mods**/Cancel (58 px each, Cancel 60); Mods enabled only with a selected world; gating in `func_146615_e` (Play button + double-click).
- `GuiCreateWorld`: bottom row Create / **Mods** / Cancel (98 px each; visible on both pages of the screen); gating before launch.
- `GuiIngameMenu`: full-width **Mods** button in the free row under "Statistics" (only if the server-info button isn't using that slot).
- `Minecraft.launchIntegratedServer`: records current world folder/display.
- `GuiScreenIntegratedServerStartup`: optional `Runnable onStarted` ctor (used by auto-launch).

## JS contract (what the page must provide; every call is try/caught and degrades to no-op / "true")
- `window.__achsMods(screen, folder, display)`; screen = `'main'|'worlds'|'create'|'pause'`. `main`: folder/display = null. `worlds`: selected world's FOLDER name + display name. `create`: the folder the new world will get (computed from the name field, e.g. "New World") + typed display name; world doesn't exist yet. `pause`: running world's folder/display (null on a multiplayer server).
- `window.achMods.beforePlayWorld(folder, display, createJson?)` -> `false` means "I stored a pending launch and am reloading, abort" (anything else, or the function missing = go on). For world creation the 3rd arg is a JSON string `{"seed":"123","gamemode":"creative|survival|hardcore","structures":bool,"hardcore":bool,"bonus":bool,"cheats":bool,"worldType":int,"generatorSettings":""}`; folder is the final unique folder name. Store it as `pending.create`.
- `window.achMods.takePendingWorld()` -> JSON string (or object, it is `JSON.stringify`'d) `{folder, display, create?}` or null. Should also clear the pending key. Called once per page load, at first GuiMainMenu.initGui.
- Auto-launch: on the first main-menu tick Java opens the "starting integrated server" screen, waits for the worker, then `launchIntegratedServer(folder, display, null)` (existing world) or, with `create`, builds the `WorldSettings` from the JSON and creates it with exactly that seed/folder. Failure -> back to title (stderr line `[achs] Failed to auto-launch...`).
- Mods are loaded by the page before game start (`eaglercraftXOpts.Mods`), so the gating is reload-based as specified. Note the game sets an `onbeforeunload` prompt while a world runs; JS should clear `window.onbeforeunload` before `location.reload()` (pause-menu case).

## Verified in headless Chromium (served from http://localhost:8771, test stub for mods-boot.js)
- Boots to title; `ModAPI.version` = "v2.7.97"; no injector mod manager shown; click-to-play gate appears when audio is locked.
- Main menu: Singleplayer / Multiplayer / **Mods** / Options+Edit Profile, vanilla look; click -> `__achsMods('main',null,null)`.
- World list: five buttons fit; with a world selected Mods -> `__achsMods('worlds','New World','New World')`; Play and double-click -> `beforePlayWorld('New World','New World',undefined)` then the world launches.
- Create screen: Mods -> `__achsMods('create','New World','New World')`; Create World -> `beforePlayWorld(..., '{"cheats":true,...,"seed":"738..","gamemode":"creative",...}')`, world created, entered.
- Pause menu: Mods -> `__achsMods('pause','New World','New World')`; Save and Quit to Title works; world saved and listed ("Creative Mode, Cheats").
- Auto-launch: `takePendingWorld` returning a `create` JSON auto-created a Superflat creative world (seed 12345) with no clicks; returning `{folder,display}` re-opened the same world (same coordinates). 
- Screenshots of this run were taken in the harness but are not saved to stage/ (browser tmp only).

## Known issues / not done
- `mods-boot.js` / `mods-menu.js` are not in stage (other track); tested only with a stub. Real integration (reload flow, per-world sets) untested.
- First-run Eagler screens (content warning, edit profile, default username) are vanilla and appear for new browsers.
- Not tested: GUI scale 1/3 layouts (58 px buttons assumed to fit "Rename/Delete/Backup/Mods"), other languages, LAN/multiplayer, the pause Mods button when a server-info button is configured (then no Mods there).
- Singleplayer launching from the world list with a missing/corrupt world is unchanged vanilla behaviour; gating calls `beforePlayWorld` before that check.
- HTML is 75 MiB vs 18 MiB for the old client (unminified TeaVM output). `/minify` option of the injector was not tried.
- Update-checker disabled (`checkRelaysForUpdates:false`); the "Download offline" button no longer exists.
- Don't publish `research/ws*` (decompiled Mojang sources).


## After building: split the page (required)

Run `python3 tools/split-offline-build.py <built index.html> <out folder>` and publish the folder
(`index.html` + `classes.js` + `*.epk`), not the single offline HTML. The single file keeps a 68 MB inline
script and a base64 asset string in the page: Chrome cannot stream-compile or code-cache inline scripts,
the integrated server re-copies that text into a worker, and memory roughly doubles on every reload
(1.8.8 measured 397 MB JS heap / 1.57 GB tab after one reload vs 170 MB / 0.84 GB split; 1.12.2-fixed
568 MB vs 165 MB). That is what made school Chromebooks lag or crash. The split page sets
`window.eaglercraftXClientScriptURL`, so the integrated server loads `classes.js` by URL. File names carry
`?v=<hash>` so caches (the hub serves `/Minecraft/1.8.8/*` as immutable) pick up a new build.

Then run `python3 tools/perf-patch.py 1.8.8/classes.js 1.12.2-fixed/classes.js` (exact speed patches: random numbers
without BigInt, no exception per tick in GameRules setValue; mod downloads checked and retried; it also updates the
`?v=` hash). It works on the formatted and the whitespace-stripped build. See the script for details.
