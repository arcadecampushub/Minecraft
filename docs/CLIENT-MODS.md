# TRACK CM: client mods that actually work + HUD layout editor

Deliverables (all under `stage3/`, nothing in `Minecraft/` or `site/` touched, nothing committed):

| file | what |
|---|---|
| `Minecraft/client-mods.js` (~95 KB, built from `src/*.js` by `build.sh`) | `window.achClient`, 38 mods, HUD layer, layout editor |
| `Minecraft/client-mods-boot.js` | **early** WebGL hooks (lightmap + projection). Must run before the game |
| `test-cm/index.html` | game-less test page (loads both scripts, fake canvas) |
| `screenshots-cm/` | evidence (see below) |

## Integration (for the UI agent / mods-boot.js)

```html
<head> ... <script src="../client-mods-boot.js"></script>   <!-- BEFORE the game script -->
<script src="../client-mods.js"></script>                   <!-- anywhere, even in <head> -->
```
Both are plain scripts, never throw, no globals except `window.__achGL` (boot) and `window.achClient`.
`client-mods-boot.js` reads the persisted fullbright/zoom state itself, so fullbright is already active on the first frame after a reload.
`client-mods.js` replaces the old CLIENT_MODS in mods-menu.js: that file's own FX code (it also writes `canvas.style.filter/transform`) must be removed or it will fight with ours. Old `achMods.v2/v3` `clientMods` are imported once (fps, cps, keys->keystrokes, clock, zoom, bright->fullbright, vibrance, cinema) when `achClient.v1` does not exist yet.

## Contract (`window.achClient`)

`defs()` -> `[{id,name,desc,group:'hud'|'visual'|'controls'|'utility',needs:'any'|'modapi',core,hud,options:[{key,label,type:'bool|number|color|choice|text',min,max,step,choices,def,hint?}]}]`
(`hint:'key'` on a `text` option = a hotkey; value is a `KeyboardEvent.code` such as `KeyC`; use `captureKey(cb)` for a "press a key" button; `''` = unbound.)
`get(id,key)` (`key==='on'` too) · `set(id,key,val)` (`'on'` too; values are validated/coerced) · `isOn(id)` · `toggle(id)` · `onChange(cb(id,key,val))` -> unsubscribe (also fires `("*","modapi")`, `("id","layout")`, `("*","editor",bool)`).
`openEditor()` / `closeEditor()` / `toggleEditor()` / `isEditorOpen()`.
Extras: `status(id)` -> `{state:'ok'|'off'|'waiting'|'unavailable'|'degraded'|'error', msg}` (e.g. fullbright's msg says which method is active), `hasModAPI()`, `hasWebGLHook()`, `screenshot()`, `captureKey(cb)`, `toast(text)`, layout API (`getLayout/setLayout/resetLayout/resetAll/presets/applyPreset/exportLayout/importLayout/fonts`), `reset()`.
Storage: localStorage `achClient.v1` = `{v:1, mods:{id:{on,opt}}, hud:{id:{layout overrides}}, editor:{grid,gridSize,autoAnchor,preset}}`.
`needs:'modapi'` mods are started automatically as soon as `ModAPI` shows up (it appears late on 1.8.8, after the game boots); until then `status()` = `waiting` so the UI can grey them out ("needs the ModAPI client").

Input rules: all hotkeys are *passive capture* listeners and never stop game input. Exceptions (documented): the wheel listener while the **zoom key is held** (scroll changes zoom instead of the hotbar) and the editor while it is open (it is modal and swallows keys/mouse so the game does not move). Gameplay hotkeys only fire when no GUI is open (ModAPI: `mc.currentScreen==null`; otherwise pointer lock). The editor key is a *tap* of Right Shift (ignored if another key was pressed in between, so capital letters in chat don't open it).

## How fullbright works (the part the user cared about)

Vanilla darkness = the 16x16 RGBA **lightmap** texture the game re-uploads (`texSubImage2D`) every frame/tick; every lit pixel is multiplied by it. Brightness filters on the canvas only brighten *already visible* pixels; pitch black stays black. So:

1. **WebGL method (any client, incl. stock WASM-GC 1.12.2, no ModAPI)** `client-mods-boot.js` patches `WebGL(2)RenderingContext.prototype` (`bindTexture/activeTexture/texStorage2D/texImage2D/texSubImage2D`), tracks which texture is bound, identifies the lightmap (16x16 RGBA/UNSIGNED_BYTE, 1024-byte uploads, repeated) and hands the driver a **copy** with every channel raised to a floor (`Fullbright level` 0-100 %, 100 = pure white). Changing the level re-uploads the last lightmap immediately. The game's own buffers are untouched. *Must be installed before the game boots* (the game's GlStateManager caches bindings, a late install cannot see which texture is the lightmap).
2. **ModAPI method (1.8.8 modded / future ModAPI 1.12)** `ModAPI.settings.gammaSetting = 1000` (restored to the original on disable; original is also persisted in `achClient.restore` so a crashed tab does not leave gamma at 1000).
3. `method` option: `auto` (both when both exist) / `webgl` / `modapi`.

## How zoom works

Hold `C` (rebindable), scroll = zoom level (1.2x-40x, remembered), smooth exponential easing, optional lower mouse sensitivity and cinematic camera while zoomed.
* ModAPI: real `fovSetting = 2*atan(tan(base/2)/zoom)`, base restored on release/blur/page hide (observed 70 -> 19.86 for 4x, back to exactly 70).
* No ModAPI (stock 1.12.2): the boot hook multiplies the perspective projection matrix (`uniformMatrix4fv` with `m[11]==-1, m[15]==0`, found by logging the matrices the game uploads) x/y scale by the zoom factor, a true FOV change, no blur. GUI (orthographic) is untouched; the held item is zoomed too (as in OptiFine).
* Last resort if neither exists: CSS `scale()` on the canvas.

## Mods (38)

VISUAL: **fullbright**, **zoom**, nofog (ModAPI `fog`=0), nobob, hidehud (`hideGUI`), particles (fewer), noweather (rain/thunder strength forced to 0 each frame), lowfire (hook `ItemRenderer.renderFireInFirstPerson`), clearwater (hook `ItemRenderer.renderOverlays` only while head is in water), vibrance & contrast (CSS filter), colorblind (SVG matrix: protan/deutan/tritan, simulate or assist, strength), crosshair (cross/dot/circle/square/x, colour, size, thickness, gap, dot, outline, opacity, optional hide-vanilla via hook `GuiIngame.renderGameOverlayCrosshairs`), cinema (bars: size/colour/opacity).
HUD widgets (all editable in the editor): fps, cps (both/left/total), keystrokes (wasd / +mouse / full with sneak+sprint, cell size, gap, pressed colours, CPS in mouse keys; cells use bg/border from the layout), clock+playtime, memory, speed (b/s), coords (XYZ, facing, chunk), biome, light (sky/block), daytime (day N + clock), ping, vitals (HP/food/sat), armor (names + durability), held item durability, item counter, potion effects, sprint/sneak state, combo (approximate), reach (distance to last hit entity).
CONTROLS: togglesprint (toggle on the game's own sprint key, or always), togglesneak, perspective hold (V, back/front), sensitivity keys (`[` `]`), screenshot (see below), hudeditor key.
Layout options per widget: anchor (9 points), offset X/Y in % of the viewport (survives resize), scale 0.4-4, text colour, background colour + opacity, border on/colour/width, text shadow, font (Minecraft-ish pixel stack / mono / sans / serif), corner radius (default 0), padding, align, visible, enabled.

### Editor (`openEditor()`, tap Right Shift)
Full-screen overlay in its own shadow root: live widgets (sample data for disabled/ModAPI-less ones, dashed outlines + name tags), drag with grid snap (4-64 px, Alt = off) plus edge/centre guides, auto-anchor to the nearest of 9 anchor points on drop (or pick it manually; position is re-expressed so nothing jumps), arrow-key nudge (Shift = 10 px), widget list with enable checkboxes, per-widget panel (all layout fields + the mod's own options incl. key-rebind buttons), Reset widget / Reset all, presets Default/Minimal/PvP/Streamer, Export (JSON textarea, copy, download) / Import (paste or file), Panels toggle to see the whole screen, Done/Esc.

## Evidence (screenshots-cm/)

Stock **1.12.2** (WASM-GC, no ModAPI), sealed stone box at night = pitch black:
`112-cave-fullbright-off.png` (black) -> `112-cave-fullbright-on.png` (fully lit) · `...-level40.png` (floor 40 %, dim) · `...-toggled-off-again.png` (dark again) · `112-cave-fullbright-persisted-from-reload.png` (enabled from localStorage at page load, no clicks) · `112-night-before/after-webgl.png` (open-air night) · `112-zoom-held.png` (4x projection zoom) · `112-visual-mods-combined.png` (crosshair + bars + colour-blind sim).
Modded **1.8.8** (ModAPI 2.7.97), same box: `188-room-fullbright-off.png` -> `188-room-gamma-only.png`, `188-room-webgl-only.png`, `188-room-auto.png` (each method alone lights it); natural dark terrain `188-dark-*`; `188-night-before/after-gamma1000.png`; zoom `188-zoom-before/held.png`; `188-lowfire-off/on.png`; `188-water-overlay-*.png`; `188-widgets-armor-potions.png`; `188-keystrokes-pressed.png`; `188-editor-open.png`; `testpage-editor-custom-layout.png`.

Observed numerically on 1.8.8: fov 70 -> 19.86 on hold, 70 after release; mouseSensitivity 0.5 -> 0.154 -> 0.5; scroll changed factor 4 -> 4.48; `]`/`[` changed sensitivity 0.5 -> 0.55 -> 0.5; V held -> thirdPersonView 1, released -> 0; noweather: rainingStrength forced 1 -> 0; armor/held/potions/itemcount/vitals/coords/biome/light/daytime/ping/speed text matched the game state; drag test moved a widget and auto-anchored it (`anchor:'c', x:-2.98`); export -> preset -> import round-trip and reload persistence checked.

## Limitations / honest notes

* **Not observed**: toggle-sprint actually *sprinting* (the test harness could not make the player walk: input flags change but the player stayed stuck against a tree; I verified `keyBindSprint.pressed` is forced to 1 and released, and the toggle state). Toggle-sneak was not exercised beyond the same code path. Combo/reach were not exercised against a real entity. **No-fog** was set (`fog` 1->0, status ok) but not compared visually.
* **clearwater** hides only the first-person overlay pass while the head is in water (side effect: fire/in-block overlays are skipped in that moment). Screenshots show a small difference only. `showCrosshair`/`renderWaterOverlayTexture` do not exist in this build; the names I use were found by listing `ModAPI.hooks.methods`.
* `needs:'modapi'` mods are inactive on the stock 1.12.2 (no game state there): nofog, nobob, hidehud, particles, noweather, lowfire, clearwater, all game-state HUD widgets (coords, speed, biome, light, daytime, ping, vitals, armor, held, itemcount, potions, togglestate, combo, reach), toggles, perspective, sensitivity. Page-level equivalents that work everywhere: fullbright, zoom, crosshair, cinema, vibrance, colorblind, fps, cps, keystrokes, clock, memory, screenshot, editor.
* Memory widget = JS heap (Chromium only), not WASM linear memory.
* Screenshot default key is **F9**, not F2: the game already saves its own PNG on F2 and both would download (observed two files). `achClient.screenshot()` is the button hook; the canvas is read right after the game's frame (a wrapped `requestAnimationFrame`, 400 ms timeout fallback) because the WebGL back buffer is blank otherwise; output PNG verified non-blank. It captures the canvas only, not our HUD/overlays.
* Real freelook (camera detached from the player) is not implemented; "perspective hold" is.
* Armor widget shows names + numbers (no item icons).
* Editor on a very small viewport (<800 px) is cramped; use the Panels button.
* Ping on integrated singleplayer shows whatever the game reports (60-700 ms observed), not a real network value.
* Fullscreen: widgets are re-parented into `document.fullscreenElement` on `fullscreenchange`; not tested.
* The test browser crashed the renderer a few times during long 1.8.8 sessions (75 MB page + software GL); each run was repeated, results above are from sessions that stayed up.
* Test method: scratch copy served by `python3` on 8794 which injected the two script tags into `<head>`; the live repo was not modified.
