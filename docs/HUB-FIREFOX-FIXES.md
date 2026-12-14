# TRACK FX — Firefox: Share tab, Modrinth resource-pack browser, page-side lag

Status: **done and verified**. All three issues were reproduced in real Firefox (Playwright Firefox 1586, temporary profile, its own X display, never the user's profile or desktop). The fixes are in `stage6/Minecraft/` and were re-verified in Firefox and Chromium.
Nothing in `/home/stealzers/arcade/Minecraft` or `/site` was edited. Nothing was committed. `stage6/Minecraft/mods/*` was not touched.

## Delivered files (mirror repo paths)

| file | FX change |
|---|---|
| `Minecraft/mods-menu.js` | Modrinth browser rewritten (see 2). Share code box: one click selects the whole code. Firefox-safe selection helpers (`ShadowRoot.getSelection` exists only in Chromium). Per-version pack filter `MR_VERS` is used by search, download and the "fits" check. |
| `Minecraft/client-mods.js` | The 20 Hz ticker and the rAF frame loop now run only while at least one mod needs them. Before, they ran forever, even with every mod off. The FPS widget registers itself on the frame loop. |
| `Minecraft/client-mods-boot.js` | The hot WebGL calls are no longer wrapped: `bindTexture`/`activeTexture` used to do a WeakMap lookup per call, and `uniformMatrix4fv` was wrapped even with zoom off. The lightmap is now detected only inside `texImage2D`/`texStorage2D`/16x16 uploads (bound texture via `getParameter`). The `uniformMatrix4fv` hook exists only while zoom > 1. |

`rp-bridge.js`, `presets.js`, `join-gate.js` and `mods-boot.js` in stage6 are the UIFIX versions, unchanged by FX. Their UIFIX changes include the pack-list render-loop fix that FX depends on, the presets.js "scan only after input" change (it used to read the whole GL frame back every 700 ms), and the removal of the mods-menu 500 ms interval. FX measured and verified these in Firefox.

## 1. "Clicking Share breaks the entire thing": root cause, confirmed in Firefox

`research/fxqa/probe-tabs.js` was run on the **unmodified live page** (www.arcadecampushub.online/play.html?id=eaglercraft-1-12-2-fixed, real cross-origin game iframe), Firefox:

```
tab:client  click OK  mutations 19   -> selected client
tab:share   click OK  mutations 38   -> selected share
tab:packs   click OK  mutations 2642 -> selected packs        <- render loop starts
tab:share   pointerdown/mousedown/pointerup/mouseup, NO click, mutations 5218 -> still packs
tab:catalog same, NO click, mutations 9586 -> still packs
```

- **Cause:** opening Resource Packs starts an endless re-render loop. Live `mods-menu.js` called `achPacks.list()` on every render and scheduled another render when it resolved.
- **Effect:** every pass replaces every button, so mousedown and mouseup land on different nodes and the browser never fires `click`. After visiting Packs, Share and every other tab "do nothing", lists can't scroll and a CPU core stays busy.
- **Firefox vs Chromium:** the loop shows up as roughly 2.5–5k DOM mutations per second and 420–570 ms/s of main thread in Firefox, versus 250 ms/s in Chromium (perf data below), which is why it hurt most in Firefox.

Same probe against the stage6 files: every click fires, every tab switches, and 66–101 mutations total come only from the actual tab switches.

On the live page, the same harness (`fx-hub.js … live`) fails 15 of its checks (tabs, Share copy, Browse with 0 rows). `hub-live-orig-ff-112.txt` holds that output.

## 2. Resource Packs > Browse Modrinth

- **Version filter per client.** The Modrinth search facets, the version download and the "fits" marker all use one list:
  - 1.8.8 → 1.8, 1.8.1 … 1.8.9 (2.8k packs)
  - 1.12.2 / 1.12.2-fixed → 1.12, 1.12.1, 1.12.2 (3.3k)
  - 1.5.2 → 1.5, 1.5.1, 1.5.2 (269)

  When a download is picked, a version made for exactly this client is preferred, and only `.zip` files are taken.
- **Continuous scroll.** Pages of 40 are fetched about two screens before the end. The new rows are appended in place with no full re-render, so wheel, trackpad or touch momentum and scrollbar drags are not interrupted. The tail of the list shows a spinner, an error with "Try again", "Load more" as a fallback, or "That's all N packs." The footer shows "N of total".
- **Search.** Results update as you type (450 ms debounce) or on Enter. Sort re-queries. Requests time out after 20 s, and errors are explained (rate limit, offline). Rows that are already loaded are kept on error.
- **Add.** Uses `window.achPacks.add`. Only the clicked row re-renders: Downloading… → Added → Use/Disable. On 1.5.2 the pack is queued for the game's Texture Packs chooser, and the hint text says "Options > Texture Packs".

## 3. Page-side lag: measured before and after

`research/fxqa/perf.js` (Firefox, in a world, 20 s sample; ms/s = main-thread time spent in our scripts' callbacks, attributed by call stack):

| scenario | live files (orig) | stage6 (fx) |
|---|---|---|
| 1.8.8 in-world, hub closed | 1.9–2.1 ms/s | 1.7 ms/s |
| 1.8.8, hub open on Resource Packs (7 real Modrinth packs installed) | **475 ms/s** (mods-menu timeouts 295/s, rAF 306/s, ResizeObserver 171/s) | **1.85 ms/s** |
| 1.12.2-fixed, Resource Packs (menu) | **573 ms/s** | **1.75 ms/s** |
| 1.12.2-fixed, Resource Packs (in world) | **424 ms/s** | **0.6 ms/s** |
| 1.12.2-fixed in-world, hub closed | 1.65 ms/s | 1.2 ms/s |
| Chromium 1.8.8, Resource Packs | **251 ms/s** | **0.9 ms/s** |
| baseline: all hub scripts replaced by empty files (1.8.8) | 0 | — |

WebGL per-call cost in ns (`bench.html`, 1M calls, best of 5, two rounds):

| call | Firefox: none / orig / fx | Chromium: none / orig / fx |
|---|---|---|
| activeTexture + bindTexture | 122–132 / 163–164 / 131–140 | 65–68 / 72–78 / 66–68 |

In-world the game makes about 1.7k `activeTexture` and 1.4k `bindTexture` calls per second. The hook overhead was therefore real but small, about 0.05 ms/s. **The big lag source was the Packs render loop, not the GL hooks.**

Fullbright and zoom still work after the hook rewrite (`fxgl.js`, in world):

| browser / client | lightmap uploads lifted | zoom 3 | zoom 1 |
|---|---|---|---|
| Firefox 1.8.8 | 74 | matrices zoomed, hook installed | hook removed |
| Firefox 1.12.2-fixed | 43 | same | same |
| Chromium 1.8.8 | 52 | same | same |

`bindTexture` is never wrapped now.

Caveat: FPS and stall numbers in `perf.jsonl` are **not** meaningful. The host had load 25–50 from other agents and software WebGL, and FPS swung from 7 to 60 between identical runs. Only the ms/s numbers, which count our own scripts' time, are reliable.

## Test matrix (hub end-to-end, real mouse/keyboard, cross-origin iframe)

`research/fxqa/fx-hub.js <browser> <ver> <target> <WxH>`. It checks:
- every tab: selected state, and idle (no DOM churn)
- Share: Copy link and Copy code with a real clipboard read-back, click-to-select the code, Ctrl+C, paste code + Enter opens the Apply dialog, Cancel, Esc, keys reach the game afterwards
- Browse Modrinth: rows load, wheel scrolling 90×300px keeps adding rows with no scroll jump-back, search, sort
- Add "Low On Fire" (or "PvP Crosshair" on 1.5.2): `achPacks.list()` contains it, and on 1.8.8/1.12.2-fixed the game's own **Options > Resource Packs** screen (`GuiScreenResourcePacks`) lists it in the game's repository
- no page errors

| target | Firefox 1366x768 | Firefox 1920x1080 | Chromium 1366x768 | Chromium 1920x1080 |
|---|---|---|---|---|
| 1.8.8 (stage6, local cross-origin iframe) | 23/23 | 23/23 | 23/23 | 23/23 |
| 1.12.2-fixed | 23/23 | 23/23 | 23/23 | 23/23 |
| 1.5.2 | 21/21 | 21/21 | 21/21 (scroll via scrollTop, no screenshots) | 16/16 up to endless scroll, then the screenshot timed out (see below) |
| **live arcade page + live iframe, our scripts swapped in** (`livefx`), 1.8.8 | 23/23 | – | – | – |
| same, 1.12.2-fixed | 23/23 | – | – | – |
| live page, unmodified files, 1.12.2-fixed (before) | 2 pass / 15 fail, then crash | – | – | – |

- Screenshots: `stage6/screenshots-fx/` (`fx-<browser>-<ver>-<target>-<WxH>-*.png`, `gl-*.png`). Visually checked: browse list at 1920, scrolled list, and the game's Resource Packs screen listing `LowOnFire_1.12` on 1.12.2-fixed.
- Chromium + 1.5.2: the wheel test times out under Playwright. Every `mouse.wheel` waits 5–50 s for the compositor acknowledgement, **with the hub closed too**, while the frame's main thread answers in 0 ms (`probe-152.js`). That makes it an artifact of SwiftShader software GL plus the 1.5.2 client in this headless setup, not our code. The 1.5.2 Chromium run was repeated with the scroll driven through `scrollTop` (`SCROLLJS=1`); results are in `research/fxqa/fx-matrix-152.log`.
  - At 1366x768 with screenshots off (`NOSHOT=1`): 21/21 PASS, endless scroll 40 → 240 rows, Add PvP Crosshair → "Added - Options > Texture Packs".
  - At 1920x1080: every check up to and including endless scroll (40 → 200 rows) passed, then Playwright's screenshot timed out (the same compositor stall).
  - Under this load, the "search 'dark'" titles on Chromium 1.5.2 were captured before the debounced results replaced the list. That check only asserts that rows exist.

## Not verified / limits

- 1.5.2 has no ModAPI, so "Add" there can only be checked up to "queued for the Texture Packs chooser". The game-side import on 1.5.2 was not driven.
- In-world perf on 1.5.2 was not measured.
- FX did not touch the stock /1.12.2/ (non-fixed) client.
- The `livefx` runs swap our scripts into the real live iframe through a Playwright route. They prove the fix works in the real embed context (origin, consent dialog, iframe sizing). They are not a deploy.
- Firefox here is Playwright's Firefox build (Juggler), on X11 (Xvnc :78), with WebGL forced on. The user's Firefox version, GPU and extensions may differ.

## How to rerun

```
# scratch server: research/fxqa/site (fx = live repo symlinks + stage6 overrides, orig = live copy), port 8841
cd research/fxqa/site && python3 -m http.server 8841 --bind 0.0.0.0 &
Xvnc :78 -geometry 1920x1200 -depth 24 -SecurityTypes None -localhost -rfbport 5978 &
cd research/fxqa && ./sync-fx.sh
node fx-hub.js firefox 1.12.2-fixed fx 1366x768          # or livefx | live | orig
node probe-tabs.js firefox 1.12.2-fixed live             # the Share/tab-click root cause
bash run-perf.sh "firefox 1.8.8 orig packs" "firefox 1.8.8 fx packs"
bash run-matrix.sh                                       # full matrix -> fx-matrix.log
```
