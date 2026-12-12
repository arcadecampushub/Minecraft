# TRACK UI2 — Minecraft-style Mods hub for every screen size

Deliverables (live repo `Minecraft/` and `site/` untouched, nothing committed):

| File | What |
|---|---|
| `stage4/Minecraft/mods-menu.js` | Assembled hub: header + logic block of the live file (lines 15-421, unchanged API/state code; catalog kind regex also accepts `mobs`) + the new UI2 layer. `node --check` clean. |
| `stage4/Minecraft/ui/` | Assets built from the game's own 1.8.8 textures: `mc.woff2` (bitmap font as squares, em = 8 px), `button.png`, `widgets.png`, `options_background.png`, `resource_packs.png`, `unknown_pack.png`, `stone.png`, `toast.png`, `achievement_bg.png`, `icons/` + `icons.json` (32px catalog icons: `mods/tex/<id>/...` or vanilla item icons; letter tile fallback). |
| `stage4/tools/build_ui2_assets.py` | Rebuilds `ui/` from the extracted assets. |
| `stage4/tools/ui2-src/ui.js` | UI2 source. **Edit this, then run `sh stage4/tools/assemble.sh`** (rebuilds mods-menu.js and runs `node --check`). |
| `stage4/test-ui2/` | Stub test page (`index.html` + `stubs.js`). Params: `?scr=main|worlds|create|pause`, `?tab=catalog|client|packs|share|world`, `?v=12` (act as 1.12.2), `?stubs=0` (no achPacks/achClient), `?client=stub`, `?guiscale=N`, `?lat=ms`. |
| `stage4/tools/sheet.py` | Contact sheet of screenshots: `python3 sheet.py <tag> out.png [tileW] [cols]`. |
| `stage4/screenshots-ui2/` | All test screenshots (`<size>-<view>.png`, `real188-*`, `real112-*`). |

Deploy = copy `stage4/Minecraft/mods-menu.js` and `stage4/Minecraft/ui/` over `Minecraft/` (the 1.8.8 / 1.12.2 / 1.12.2-fixed index pages already load `../mods-menu.js`).

## What changed (UI only)

- **GUI scale**: integer *device* pixels per GUI pixel (`GS`), so textures and the bitmap font land on whole device pixels; CSS px per GUI px = `GS / devicePixelRatio`. Largest scale with GUI area ≥ 320×240 (touch: ≥ 200×200 and buttons ≤ ~2.25 CSS px/GUI px), one step down on ~720p screens for list room, tiny iframes kept readable, then **auto step-down** (`FIT`) while any screen overflows or a list is < 56 GUI px tall. Uses `visualViewport` (pinch zoom, on-screen keyboard), safe-area insets, re-layouts on resize/orientation/DPR (browser zoom) change. User "Hub size" setting (Auto/Smaller/Smallest/Larger/Largest, `localStorage achUI.size`); `?guiscale=N` or `window.__achGuiScale` force a scale. `window.__achGuiInfo` exposes the result.
- **Screens**: vanilla layout — dirt background, title, tab row, sticky header (search + filters) and sticky footer toolbar; body is a dark vanilla list with its own pixel scrollbar. Toolbars shrink buttons to their minimum, then wrap; a label that still doesn't fit uses a shorter variant (e.g. "Modrinth") or gets ellipsised. Phones: tabs compress ("Packs"), details become a separate screen; landscape phones/iframes hide the title and put Done into the toolbar.
- **Catalog** (1.8.8 only): mod cards with 32px icon, name + kind tag, description, status ("Not added — changes the world" / Added / Needs ...), Add/Remove button, vanilla white selection box; details pane (or details screen on narrow layouts) with version/author/needs/warnings. Search + Type filter. Long lists virtualised.
- **Client** tab: like vanilla Video Settings — two columns of ON/OFF cycle buttons, `...` settings screens (sliders, cycles, colour swatches, fields), Move HUD, Hub size. Uses `window.achClient` or the built-in fallback list. Unavailable mods are drawn disabled.
- **Resource Packs**: vanilla two-column Available / Selected (one column on portrait), pack icon, per-pack status Not added / Added / Enabled, Use/Disable, Up, Down, Remove, Add file..., Browse Modrinth (paged browser with sort + search). Uses `window.achPacks` or the file-chooser queue fallback.
- **Share**, **World** (per-world mods from the world screens), **Create**, **Pause**, confirm/required-mods dialogs, toasts (vanilla toast frame).
- Esc closes the top screen; Tab focus is trapped in the overlay; keyboard/mouse/wheel events do not reach the game while open; everything built with `textContent` in an open shadow root (`#ach-mods-host`), host CSS pinned against page styles.

## APIs kept (superset of the live file)

`window.achMods` = `{catalog, state, worldMods, setWorldMods, loadedMods, defaults, setDefaults, resolve, beforePlayWorld(folder, display, createJson), beforeCreateWorld, takePendingWorld, open(screen|tab), set, code, link, parseCode, openRequired}` + new `close()`, `isOpen()`. `window.__achsMods(screen, folder, display)`. State `localStorage achMods.v3` unchanged. VER regex unchanged from live: `/\/(1\.8\.8|1\.12\.2|1\.5\.2)(-fixed)?(\/|$)/` (so `/1.12.2-fixed/` → `1.12.2`); Catalog/World tabs only when VER is `1.8.8` (verified: 1.12.2-fixed shows Client/Packs/Share only).

## window.achUI (UI kit for join-gate.js, presets.js, ...)

Feature-detect (`if (window.achUI && achUI.version >= 1)`); it exists once mods-menu.js has run (deferred script). All strings are rendered with textContent; `§` colour codes are honoured in text.

```js
var s = achUI.screen({
  title: "Join server", subtitle: "optional grey line",
  body: function (screen, m) { return [achUI.paragraph("Hello"), achUI.button("Go", fn)]; }, // Node | string | array | fn(handle, metrics)
  list: true,            // default: body inside a scrolling dark list (false = plain body)
  width: 300,            // content column width in GUI px (clamped to screen)
  buttons: [{ label: "Join", onClick: function (handle, el, ev) { /* return false to keep open */ }, width: 150, disabled: false, keepOpen: false },
            { label: "Cancel" }],   // default [{label:"Done"}]; 1 button = 200 wide, 2 = 150, more = 98
  onClose: function () {}, closeOnEsc: true
});
// handle: s.el, s.body (append nodes), s.close(), s.refresh(), s.setTitle(t, sub), s.setBody(b), s.setButtons(b), s.isOpen()

achUI.button(label, onClick(ev, el), {width, disabled, tip: "line" | ["l1","l2"], id})
achUI.cycle(label, [[value, "Text"], ...] | [v, ...], get(), set(v), {width, id})      // "Label: Text" cycle button
achUI.slider(label, {min, max, step}, get(), set(v), {width, id})
achUI.field({value, placeholder, onInput(v), onEnter(v), maxLength, width, id})
achUI.text(str, {color: "FFFF55", center, wrap, oneLine})
achUI.paragraph(str, color)                                   // wrapped grey paragraph
achUI.row({key, title, desc, status, icon: {letter} | {url, letter /* fallback if the image fails */}, tag, tip, button: {label, onClick, disabled, width}, onActivate})
achUI.list(items)                                             // div of rows (items as for row)
achUI.spinner(label)
achUI.toast(msg, {title, error})
achUI.confirm({title, message, warning, yes, no, dim}) -> Promise<boolean>
achUI.alert({title, message, ok}) -> Promise
achUI.isOpen(), achUI.metrics() -> {width, height, scale, cssPerGuiPx, compact, narrow, touch, colW}, achUI.textWidth(str)
```
Widths/sizes are GUI pixels (vanilla units: buttons 20 tall, 200/150/98 wide). Screens stack on top of the hub and of each other; Esc / the last button closes the top one.

## Verification (Chrome via CDP `Emulation.setDeviceMetricsOverride`)

Automated check per view: frame scrollWidth/Height == client size, no button/text/field outside the frame or its scroll column horizontally, every list ≥ 56 GUI px tall; plus a visual check of every screenshot (contact sheets).

Stub page (`test-ui2`), 13 views each — catalog, catalog+selection, client, client options screen, packs (with stub packs), Modrinth browse p1/p2, share, world, create, pause, confirm dialog, 1.12.2 mode:

| Size | GUI scale (device px) | Overflow findings |
|---|---|---|
| phone 360×740 @3 portrait (touch) | 5 | 0 |
| phone 740×360 @3 landscape (touch) | 5 | 0 |
| tablet 768×1024 @2 (touch) | 7 | 0 |
| small iframe 640×360 @1 | 2 | 0 |
| 1366×768 @1 | 3 | 0 |
| 1920×1080 @1 | 4 | 0 |
| 2560×1440 @1 | 5 | 0 |
| 3840×2160 (1920×1080 @2) | 8 | 0 |
| zoom 80% (1708×960 @0.8) | 3 | 0 |
| zoom 150% (911×512 @1.5) | 3 | 0 |
| zoom 200% (683×384 @2) | 3 | 0 |

Real clients served from a scratch copy (`~/.hermes/cache/scratch/ui2`, `python3 -m http.server 8811`, symlinks to live `Minecraft/` + this stage4 mods-menu.js and ui/), hub opened with `achMods.open('main')`, live-resized between sizes:
- **1.8.8** (`/Minecraft/1.8.8/`, real achPacks + achClient): Catalog/Client/Packs/Share at 1366×768, 360×740@3, 740×360@3, 640×360, 3840×2160@2 — 0 findings, screenshots `real188-*`. Esc closes the hub.
- **1.12.2-fixed** (`/Minecraft/1.12.2-fixed/`): VER detected as 1.12.2, tabs = Client/Packs/Share (no Catalog); same sizes + 1920×1080 — 0 findings, screenshots `real112-*`.
- Focus trap (40× Tab stays inside the shadow root) and input isolation (keydown never reaches window/document listeners while open) checked on the stub page.

## Known limitations / honest notes

- Glyph edges show a faint ≤1 device-px anti-aliasing fringe (~10% coverage) from Chrome's text rasterizer even though text boxes sit on whole device pixels; textures are exact (`image-rendering: pixelated`).
- Very long labels are ellipsised (e.g. "Vibrance & Contrast: O..." in the 2-column Client grid at scale 4); field placeholders can be cut on phones.
- Real-pack data was empty in the real-client runs (no packs installed in the fresh profile); the pack rows/status were verified with the stub `achPacks`.
- On the real 1.12.2-fixed client the host was briefly missing from the DOM once right after the first viewport change (the hub's 500 ms watchdog re-appends it; not reproduced on the re-run). Untested: real iOS/Android devices, Firefox/Safari, actual pinch-zoom, screen readers.
