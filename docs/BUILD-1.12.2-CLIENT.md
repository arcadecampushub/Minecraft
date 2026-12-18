# TRACK R5 – moddable Eaglercraft 1.12.2 that replaces /Minecraft/1.12.2-fixed

**Result:** done. All of (a)–(d) and the LAN stretch goal were tested in a real browser.

**Deliverable:** `stage5/Minecraft/1.12.2-fixed/index.html`
- Size: 87,383,891 B (83.3 MiB), under the 95 MB cap.
- sha256: `7970a4d52f7819e016de3a6bae06df9809f26a58e096f0635549ad79e29a5e8c`
- Build: unminified TeaVM JS target from `research/ws112`, then the EaglerForge injector v2.7.97.
- Same file as `stage5/build-r5/r5-1.html`. It was copied there early, and `R5-READY.txt` was written at that time.

Other files:
- Diff: `stage5/trackR5.diff` (see "Java changes" below for what it contains).
- Build script: `stage5/build-r5/build.sh <out.html>`. It runs gradle under `systemd-run --user --wait --pipe -p MemoryMax=9G`, then `MakeOfflineDownload.sh`, then the injector. A warm build takes about 1–2 minutes.
- Screenshots: `stage5/screenshots-r5/`.
- Test driver: `stage5/build-r5/tools/` (`chrome.sh`, `q.py`).

## Page head (template `javascript/OfflineDownloadTemplate.txt`)
- Title: `Minecraft 1.12.2 (fixed)`.
- `eaglercraftXOpts` settings:
  - `worldsDB:"worlds_1_12_2_fixed"`
  - `localStorageNamespace:"_eaglercraft_1_12_2_fixed"`
  - the PatentSMP server
  - `checkRelaysForUpdates:false`
  - `noInitialModGui:true`
- `?server=` becomes `joinServer` (only for `eagler.arcadecampushub`; anything else goes to PatentSMP).
- `window.achPacksVersion="1.12.2"`.
- The **ACH-BOOTFIX-V1** snippet: clears `*.showBootMenu`, sets `allowBootMenu=false`, and supports `?reset=1`. The "Enter Boot Menu" button was removed.
- Script tags:
  - In `<head>` before the client: `../client-mods-boot.js`, `../mods-boot.js`.
  - Before `</body>` (all `defer`): `../rp-bridge.js`, `../client-mods.js`, `../mods-menu.js`, `../presets.js`, `../join-gate.js`.
- Countdown screen uses the live page's dark style and honours `launchSkipCountdown`. The stage2 "Click to play" gate (needed to unlock audio) is kept. The live minified page has no gate; it only has the countdown.
- **Deviation from the live head:** `relays` uses the 1.8.8 list: `wss://relay.arcadecampushub.online/` (primary:false) plus the three public relays. A one-time `_achRelayListV1_112f` reset clears a stored `_eaglercraft_1_12_2_fixed.r`. The live 1.12 page lists only the three public relays, but it never used them because it has no LAN.
- **Data carry-over is verified.**
  - The engine always opens IndexedDB `_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_12_2_`. This is the same in the live minified build.
  - Test: on a fresh origin I created "LiveWorld" with the **live** `1.12.2-fixed` page. The new page on the same origin then:
    - went straight to the title screen with the existing settings;
    - listed LiveWorld;
    - loaded it at the same saved position (228,72,276).
  - Screenshots 44–47.

## Java changes (`trackR5.diff`)
`trackR5.diff` is `git diff HEAD` (c6e4bf4 = stage2 Track R) of `src/` plus the template, plus the untracked new files.

**My changes, ported from 1.8.8 trackP/trackJ:**
- `ModsBridge` gained these methods: `presets`, `noteJoin`, `hostModsJson`, `checkJoin`, `takePendingJoin`.
- The JSBody `PlatformRuntime.modsBridge` gained these ops (same JS as 1.8.8): `presets`, `hello`, `check`, `join`.
- `GuiCreateWorld`: added a **Presets...** button (id 18, at (W/2-75, 162), hidden in More World Options). It calls `window.__achsPresets('create', folder, display)`. The existing createJson already sends `worldType` and `generatorSettings`.
- `GuiMainMenu`: `takePendingJoin()` is checked before `takePendingWorld()`. `achsJoinPending` opens `GuiScreenLANConnecting` for `lan` and `GuiConnecting` for `server`.
- Join check, host side:
  - `NetHandlerPlayClient.handleJoinGame`: when the integrated server is running, the host sends `ACH|Mods` with `{"ver":1,"ids":window.__achLoadedMods}`.
  - `NetHandlerPlayServer.processCustomPayload`: stores that list, but only if it comes from the world owner.
  - `ServerConfigurationManager`: forwards the stored list (S3F `ACH|Mods`) to every non-owner who joins.
- Join check, joiner side:
  - `NetHandlerPlayClient` handles `ACH|Mods` by calling `ModsBridge.checkJoin`.
  - On a mismatch it closes the channel, unloads the world and goes to `GuiMultiplayer`. `onDisconnect` is suppressed so no error screen appears.
  - `GuiConnecting` and `GuiScreenLANConnecting` call `noteJoin`.
  - `WebSocketNetworkManager` and `LANClientNetworkManager` stop processing the packet batch once the channel has been closed.

**Already in the working tree before R5 (not mine; found uncommitted from Dec 11 22:46–22:54, undocumented, built once into `research/efi-112f-lan1.html`):**
- The LAN / shared-world port from the 1.8 workspace:
  - `sp/lan/*`, `sp/relay/*` (+`pkt/*`), the `sp/gui` LAN/relay screens, `PlatformWebRTC`;
  - the re-enabled `LANServerController` calls in `SingleplayerServerController`;
  - `IPCPacket17ConfigureLAN` handling, the `GuiIngameMenu` Invite button, `GuiMultiplayer` Direct Connect → `GuiScreenConnectOption`;
  - relay-list loading in `Minecraft.startGame`, `Session.setLAN`, `GameSettings.relayTimeout`.
- I reviewed it, kept it and tested it (below). Those files are in the diff too.

## Tests
**Setup:**
- Scratch web root `~/.hermes/cache/scratch/r5www`: symlinks to the live `Minecraft/` tree, with the new file at `1.12.2-fixed/` and the live file at `1.12.2-live/`.
- Served with `python3 -m http.server 8821`.

**Browsers:**
- I first used browser_exec session `r5a` (127.0.0.2). Booting, the Mods buttons and the presets picker worked there (screenshots 01–08).
- That browser then restarted with a wiped profile twice. Both times this happened while the 87 MB page was loading and a CDP evaluate timed out.
- So the rest was run in two separate headless Chromium 1208 instances via CDP (ports 9361/9362, own profiles, SwiftShader, 1280×720). This is the same method stage4 Track JOIN used. Origins were 127.0.0.1, .2 and .3.

| Check | Result | Shot |
|---|---|---|
| Boots; `ModAPI.version` = v2.7.97, `ModAPI.is_1_12` = true; title "Minecraft 1.12.2 (fixed)" (the injector prefixes 🐴); `window.achMods` is the hub API; `window.achUI` is an object | ok | 01, 12 |
| Main menu **Mods** → `__achsMods('main',null,null)`, hub "Mods – Minecraft 1.12.2" opens | ok | 02 |
| Create world **Mods** → `('create','New World','New World')`; **Presets...** → `__achsPresets('create','New World','New World')`, preset picker opens; Presets hidden in More World Options | ok | 04, 05, 06, 21–23 |
| Create → `beforePlayWorld(folder, display, {"seed","gamemode","structures","hardcore","bonus","cheats","worldType","generatorSettings"})`, world created | ok | 24 |
| **Auto-launch:** `achMods.pending={folder:"VoidTest",create:{worldType:1,generatorSettings:"3;minecraft:air;1;achs_skyblock",…}}`, reload → after the play gate, world created with no clicks. It is a **void flat** world (0 chunks rendered, player "fell out of the world") | ok | 13 |
| World list **Mods** → `('worlds','VoidTest','VoidTest')`; Play with `beforePlayWorld→false` stays on the list; with true it loads the world at the saved x/z (save/reload ok) | ok | 16–19 |
| Pause menu **Mods** → `('pause','VoidTest','VoidTest')`; Save and Quit works | ok | 14, 15 |
| **LAN (stretch):** host Invite → Start LAN World; chat says "Shared world opened on ws://localhost:6699/, join code is uc45y"; pause menu shows "Sharing World / Relay URL / Join Code" | ok | 30–34 |
| Second browser (other origin/user): Multiplayer → Direct Connect → Join Shared World → code → **spawned in the host's world** (same terrain, x215 z250) | ok | 35–37 |
| Host quits → joiner gets "Connection Lost / Server closed" | ok | — |
| **Join mod check:** host's `__achLoadedMods` forced to `["blocks-pack"]`, joiner has `[]` → joiner leaves and the join-gate **"Download mods"** screen lists blocks-pack (download), code axo48 | ok | 40 |
| "Download all and play" → `achMods.pending={"join":{"target":"axo48","kind":"lan"},"ids":["blocks-pack"]}` → page reloads, pending consumed | ok; after that see the blocks-pack issue below | 41, 42 |
| `takePendingJoin` auto-rejoin (pending `{join:{target:"mh559",kind:"lan"},ids:[]}` with matching host) → after reload + play gate, the joiner lands **in the host's world with no clicks** | ok | 43 |
| Live minified `1.12.2-fixed` world/settings opened by the new build on the same origin | ok | 44–47 |

## Known issues / not done
- **Presets → Skyblock island is not verified.**
  - No 1.12 `m3-presets` port exists yet (`stage5/Minecraft/mods/112/` is empty), so the island cannot appear.
  - What is verified: the Java createJson / auto-launch path creates a correct void flat world from `3;minecraft:air;1;achs_skyblock`.
- **The live `presets.js` still uses its "no hooks" path on 1.12.2.**
  - It writes NBT into IndexedDB, then auto-clicks the title screen with pixel-guessed coordinates. On this build it clicked **Multiplayer** instead of Singleplayer (screenshot 08).
  - The fix belongs in `presets.js` (I did not edit page scripts): on `/1.12.2-fixed/` with `window.ModAPI`, use the 1.8.8 `create188` path. That path sets `achMods.pending` with `{worldType:1, generatorSettings:"3;minecraft:air;1;achs_<id>"}` and reloads. Java then creates the world itself (verified above).
- **Duplicate buttons on screen.**
  - `presets.js` and `mods-menu.js` still treat 1.12.2 as a client without native buttons. They draw their floating "Mods" and "Presets" buttons bottom-right, and `presets.js` places an HTML "Presets..." overlay exactly over the native Java button.
  - Both lead to the same picker/hub, so this is harmless, but they should be switched off when `window.ModAPI` is present.
- **The hub catalog is empty** ("No mods of this type") until the 1.12 mod ports land. That is a page/mods matter, not the build.
- **A 1.8.8 mod crashes 1.12.** Loading `blocks-pack` into this 1.12 client crashes in `TextureMap.tick` ("Cannot read properties of null (reading 'data')", shot 42). So the full "Download all and play → rejoin with that mod" cycle could only be checked up to the reload and pending handoff. The rejoin itself was verified separately with a matching (empty) list. Real 1.12 mods must be used for this.
- **LAN logins are slow on this machine.** Two of the LAN join attempts failed with "Took too long to log in", and one sat on "Logging in…" for about 45 s before going through. Both tabs ran at 10–17 fps under SwiftShader on a loaded shared machine. Stage4 saw the same on 1.8.8. Not reproduced as a code bug.
- **`kind:"server"` not tested live.** The join check for a dedicated server is implemented, but there is no such server to test against.
- **Not checked:** the `wss://relay.arcadecampushub.online/` relay itself, and joins across real NATs.
- **First run still shows Eaglercraft screens.** The vanilla first-run screens (Edit Profile on first launch only, default-username prompt, "not created by lax1dude" notice) remain, as in stage2.
- **Not committed.** Nothing was committed in `research/ws112`; the LAN work and my changes are uncommitted on top of c6e4bf4. Nothing in `/home/stealzers/arcade/Minecraft` was edited.
- **Stage2 TRACK-R / TRACK-LAN are outdated on LAN.** They say "LAN not supported" for 1.12. That is no longer true for this build.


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
