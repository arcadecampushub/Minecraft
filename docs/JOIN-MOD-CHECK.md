# Track JOIN — "Download mods" screen when joining a modded world (1.8.8)

## What it does
- **Host** (the page running the integrated server, i.e. a shared/LAN world): when it joins its own world, the client sends its loaded world mods (`{"ver":1,"ids":[...]}` = `window.__achLoadedMods`) to its integrated server on the plugin channel `ACH|Mods`. Only the world owner can set this. The server stores it and sends it to every other player who joins (S3F `ACH|Mods`, right after Join Game / MC|Brand).
- **Joiner**: on `ACH|Mods`, Java calls `window.achMods.checkJoin(json, target, kind)`. Here `kind` is `lan` (relay join code) or `server` (websocket address). If mods are missing, or the world-changing mods differ / are in a different order, it returns false. Java then closes the connection right away, before chunks with unknown blocks are loaded, and opens the Multiplayer menu. join-gate.js then shows the full-screen **Download mods** screen:
  - title "Download mods"; the warning **"You don't have all the mods necessary to join this world"**; the world code or server; a list of the host's mods marked `download` / `installed` / `not available` (plus `turned off` for any extra world-changing mods the joiner runs).
  - **Download all and play**: fetches each mod file to check it exists and to warm the cache, sets `sessionStorage['achMods.pending'] = {join:{target,kind}, ids}`, clears `onbeforeunload` and reloads. mods-boot.js loads exactly those ids (resolving `needs`). On the first title-screen tick Java calls `achMods.takePendingJoin()` (which clears the key) and connects to the same code or server again.
  - **Cancel** / Esc: closes the screen and leaves you on the Multiplayer menu.
  - Unknown ids are listed as `not available`, **Download all** is disabled and the note says "Some mods are not available on this site…".
  - If a download fails, the error shows in red (e.g. `Download failed (commands-pack: HTTP 404). Try again.`) and the button works again.
- Servers that never send `ACH|Mods` (vanilla, PatentSMP) are unaffected because nothing is called. A joiner whose mods already match joins normally.
- Look: if `window.achUI` exists (the new mods-menu.js kit), the screen is built with `achUI.screen/row/paragraph`. If not, it falls back to the built-in Minecraft-style screen (shadow DOM, widgets.png and the mc font). `window.__achJoinGateView` reports `achUI` or `builtin`.

## Deliverables
- `stage4/Minecraft/1.8.8/index.html`: rebuilt client (TeaVM → EaglerForge injector → `join-postprocess.py`, which adds the head/tail script tags: client-mods-boot, mods-boot, rp-bridge, client-mods, mods-menu, join-gate).
- `stage4/Minecraft/join-gate.js`: page side; it attaches itself to `window.achMods`, even after mods-menu.js replaces that object.
- `stage4/Minecraft/mods-boot.js`: handles `pending.join` + `ids`.
- `stage4/trackJ.diff`: `git diff` of `research/wsj` against its base commit `u53`, plus untracked `ModsBridge.java` and `ForceReflection.java`. **Note:** this is the whole working-tree diff, so it also contains the earlier world-mods integration (GuiCreateWorld/GuiSelectWorld/GuiIngameMenu/OfflineDownloadTemplate/build.gradle) in the same tree. The join-gate parts are the `ACH|Mods` / `ModsBridge.checkJoin|takePendingJoin|noteJoin|hostModsJson` hunks in NetHandlerPlayClient, NetHandlerPlayServer, ServerConfigurationManager, GuiConnecting, LANClientNetworkManager, GuiScreenLANConnecting, Minecraft/GuiMainMenu and PlatformRuntime.

## Verification (done for real, 12 Dec 2026)
Setup: local EaglerSPRelay 1.4 on `ws://localhost:6699`, and two separate headless Chromium instances (CDP 9351/9352, separate profiles) driven with Playwright/CDP. Host origin `http://127.0.0.1:8797`, joiner origin `http://127.0.0.2:8797`, so their storage is separate. The test web root `research/jtools/www` symlinks the live `Minecraft/` tree (mods, client-mods, rp-bridge…) and overrides `1.8.8/index.html`, `mods-boot.js`, `join-gate.js`, `mods-menu.js` and `ui/` with the stage4 versions. stage4/Minecraft alone has no `mods/` content any more, so its mod files return 404.

| Step | Result | Screenshot |
|---|---|---|
| Host (defaults blocks-pack + commands-pack) opens world with /fill'ed ruby/marble/glow/neon blocks | ok | 01 |
| Host Invite → Start Shared World, code `q1qyw` | ok | 02 |
| Joiner (no mods) Direct Connect → Join Shared World → code | ok | 03a |
| Joiner gets `ACH|Mods`, log `host mods [blocks-pack,commands-pack] loaded [] -> MISMATCH`, Java leaves, Download mods screen | **shown** (built-in look 03; achUI look 03b) | 03, 03b |
| Cancel (real mouse click) | screen closes, Multiplayer menu, `pending` stays null, log `[join-gate] cancel` | 04 |
| Download with a mod file 404 | red error, retry possible | 05 |
| Download all and play | `achMods.pending={"join":{"target":"q1qyw","kind":"lan"},"ids":["blocks-pack","commands-pack"]}`, page reloaded, `__achLoadedMods=["blocks-pack","commands-pack"]`, after the profile screen it goes straight to `GuiScreenLANConnecting` with `pending` cleared, then in game. No gate the second time because the mods match | 06 |
| Joiner sees host's modded blocks | in-game check on the joiner: registry has ruby_block, marble… and the 25×25 area around the player contains `tile.marble_bricks`×26, `tile.glow_block`×28, `tile.neon_brick`×21, `tile.ruby_block`×5 | 06 |
| Unknown id (`achMods.showJoinMismatch({ids:['blocks-pack','secret-mod']}, …)` called directly) | `secret-mod` shows `not available`, Download disabled, red note; Esc closes | 07 |

The full download → reload → auto-rejoin cycle passed twice, once with each look.

## Known issues / not verified
- **Textures:** modded blocks render as magenta/black checkerboards (06) or as a black terrain atlas (06b, second run, after the mods' texture loader ran). This also happens on the **host**, and it comes from the blocks-pack texture pipeline in headless SwiftShader. Block identity was checked through the registry and world block states, not visually.
- After the reload the normal Eaglercraft boot screens still appear (content warning / profile "Done"). The auto-rejoin runs on the first **main-menu** tick, so the user clicks through those once.
- One join attempt (the second, right after the first mismatch kick) failed with "Took too long to log in". The next attempt and all later ones worked. This looks like a transient WebRTC/relay issue on the host; it was not reproduced.
- The `kind:"server"` path (a dedicated EaglerXServer sending `ACH|Mods`) is implemented (GuiConnecting.noteJoin + same packet handler) but was **not tested live**, because there is no such server. The live PatentSMP server was unreachable (HTTP 530), so the "server without packet → unchanged" case is checked by code review only. The hook only runs on that channel.
- Playwright `page.screenshot` hangs on this page; the tests use CDP `Page.captureScreenshot` (`research/jtools/q.py`, `flow.sh`).
- Nothing was committed or pushed. `/home/stealzers/arcade/Minecraft` and `/site` were not edited; they are only symlinked read-only into the test root.
