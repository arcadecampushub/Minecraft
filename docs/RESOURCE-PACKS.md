# TRACK RP – resource packs installed straight into the game's own storage

Deliverable: `stage3/Minecraft/rp-bridge.js` (≈40 KB, no deps, `window.achPacks`). Screenshots: `stage3/screenshots-rp/`.
**No Java change was needed** – page-level writes + ModAPI (1.8.8) / a resize nudge (stock 1.12.2) are enough. Nothing in `Minecraft/` or `site/` was touched; nothing committed.

## What the game stores (verified by importing a pack through the real UI and dumping IndexedDB/localStorage)
| | 1.8.8 (our EaglerForge build) | 1.12.2 (stock WASM-GC) |
|---|---|---|
| IndexedDB | `_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_8_8_resourcePacks` | `_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_12_2_` (stock page sets no `resourcePacksDB`, so the sub-name is empty; if a build sets `eaglercraftXOpts.resourcePacksDB`, the bridge uses it) |
| store | `filesystem`, keyPath `["path"]` (array!), records `{path:string, data:ArrayBuffer}`, DB version 1 | same |
| pack files | `resourcepacks/<folder>/<path inside zip>` – the zip is **unzipped**, the part before the (shortest) `pack.mcmeta` is stripped | same |
| index | `resourcepacks/manifest.json` = `{"resourcePacks":[{"timestamp":ms,"name":"Display Name","folder":"Folder_Name","domains":["minecraft"]}]}` | same |
| extra files the game writes | `assets/minecraft/optifine/_property_files_index.json` `{"propertyFiles":[...]}` and `assets/minecraft/mcpatcher/cit/potion/_potions_files_index.json` `{"potionsFiles":[...]}` (we write them too) | same |
| folder name | display name with `[^A-Za-z0-9\-_ ()]`→`_`, `-` appended on clash (case-insensitive) | same |
| options | localStorage `_eaglercraftX.g` = base64(**gzip**(options text)) | `_eaglercraft_1_12_2.g` = base64(**plain** options text) |
| selection lines in options | `resourcePacks:["folderA","folderB"]` (**bottom→top**, last = highest priority = top of the "Selected" list) and `incompatibleResourcePacks:[...]` (packs whose `pack_format` ≠ game's (1.8.8: 1, 1.12.2: 3) but which the player chose anyway) | same |
Pack names in the selection lists are the **folder** names. `pack.png`/`pack.mcmeta` live inside the pack folder (used for icon/description).

## When the game re-reads things
* `GuiScreenResourcePacks.initGui()` (when `changed == false`) calls `repository.updateRepositoryEntriesAll()` → re-reads `manifest.json` + each pack's mcmeta/png. So **a pack written to IndexedDB appears as soon as that screen is (re)initialised**; no "Open resource pack" click.
* The enabled list lives in memory (`ResourcePackRepository.repositoryEntries`, `GameSettings.resourcePacks`) and is only built from options at boot (`reconstruct`) or when the GUI "Done" is pressed. Textures are reloaded by `Minecraft.refreshResources()`/`scheduleResourcesRefresh()`.
* The game **rewrites the whole options record from memory whenever it saves** (leaving any options screen). A page-level change to `resourcePacks:` is reverted by that (observed on stock 1.12.2).

## How a running game is refreshed (`achPacks.refreshGame`)
* **1.8.8 (live, no reload, no clicks)** – through ModAPI: `$gameSettings.$loadOptions()` (storage → memory), then `$mcResourcePackRepository.$reconstruct(gs)` (rescan + rebuild the enabled list), `$currentScreen.$initGui()` if the Resource Packs screen is open (lists redraw), `mc.$scheduleResourcesRefresh()` when selection changed (textures reload, ~2–25 s in headless software GL; game shows "Refreshing Resources…"). Finding: Java methods that do async IndexedDB reads must run on a TeaVM green thread (`ModAPI.promisify`) and **each such thread may make only one suspending call**, so every call is its own thread, chained from JS. `ModAPI` `frame` event (not `update`) is what fires reliably but is not needed any more. Calls are serialised.
* **Stock 1.12.2 (no hooks)** – *rescan*: resize nudge (host element 2 px narrower for 120 ms + `resize` events) makes the game call `initGui()`; new/removed **disabled** packs appear/disappear in the open Resource Packs screen live (screenshot 112-02/03). *Apply* (enable/disable/reorder): not possible live – the result says `needsReload:true`; `achPacks.refreshGame({apply:true, reload:true})` reloads the page (clears `onbeforeunload` first) and the game boots with the new selection (screenshots 112-04…07). To stop the game's own options save from reverting a pending change, `ready()` installs a `Storage.setItem` guard (only when version ≠ 1.8.8): it remembers the selection the running game has loaded and, if the game saves the options without the player having changed the selection in its GUI, re-applies our pending `resourcePacks`/`incompatibleResourcePacks`. If the player changes the selection in the game itself, the game wins.
* **Hook for the replacement 1.12.2 client**: if it defines `window.achPacksHook = { refresh(apply:boolean) -> Promise }`, `refreshGame` just calls it (`method:"hook"`, `live:true` in `ready()`). Implement it in Java as: load options → `reconstruct` → `initGui` of an open pack screen → `scheduleResourcesRefresh`. With that, 1.12.2 behaves like 1.8.8.

## API (`window.achPacks`, all promise based; errors are `Error` with `.code`)
```
ready()  -> {version:'1.8.8'|'1.12.2', canWrite, live, db, optionsKey}   // waits (≤8 s) for the game to create its DB; live=true when enable/disable apply without reload
list()   -> [{name,id,size,enabled,applied,order,description,format,compatible,icon,timestamp}]
            // enabled = in options; order 0 = top/highest priority, -1 = not enabled; icon = blob: URL of pack.png (or null)
            // applied=false → stored state differs from what the running game has loaded (stock 1.12.2 until reload)
            // description = pack.mcmeta description with §-codes stripped; compatible = pack_format matches this game version
add(blobOrArrayBuffer, filename, {replace?, enable?, refresh?}) -> {name,id,size,format,compatible,replaced,enabled}
setEnabled(name, bool, {refresh?, reload?}) -> {name,id,enabled,applied,needsReload}
remove(name) -> {name,id,needsReload}      // removes files + manifest + selection entries; name = display name or folder id
move(name,'up'|'down') -> {name,id,order,applied,needsReload}   // enabled packs only; 'up' = higher priority
onChange(cb) -> unsubscribe; cb(reason)    // reasons: add|enabled|move|remove|external (polls every 1.5 s, so another tab/the game's own import also fires)
refreshGame({apply?, reload?}) -> {method:'modapi'|'resize'|'storage'|'reload'|'hook', applied, rescanned, needsReload}
inspect(blob, filename) -> {ok, name, description, format, compatible, files, bytes} | {ok:false, code, error}   // validation only, for the UI before downloading/adding
```
Suggested UI status mapping: not in `list()` → **Not added**; in list, `enabled:false` → **Added**; `enabled:true` → **Enabled** (if `applied:false` show "Enabled – reload to apply"). Version via `achPacks.version`.

### Behaviour details
* Validation (own central-directory zip reader + `DecompressionStream('deflate-raw')`): rejects not-a-zip, empty, zip64, encrypted, path traversal (`bad-zip`), >60 MB compressed (`too-big`, checked before reading) or >400 MB / >20000 files unpacked, no `pack.mcmeta` **and** no `assets/` (`no-meta`), invalid `pack.mcmeta` JSON / no `pack` section / no numeric `pack_format` (`bad-meta`). A zip with `assets/` but no `pack.mcmeta` is accepted and gets a generated `pack.mcmeta` (the game refuses packs without one). A nested root folder (`MyPack/pack.mcmeta`) is stripped like the game does. `__MACOSX`/`.DS_Store` dropped.
* Duplicate names: default → `Name (2)`, `Name (3)` …; `{replace:true}` overwrites the same-named pack in place (keeps enabled state/order).
* Atomic: all file puts + manifest update in **one** IndexedDB readwrite transaction (aborts leave nothing behind); remove likewise. Opens the DB without a version number (never upgrades the game's DB). Options are only touched via a read-modify-write of the two selection lines, same encoding (gzip/plain) as the game.
* Sizes are cached in `localStorage['achPacks.sizes']` (computed once per pack by summing records).

## Tested for real (headless Chromium, http://localhost:8791, `browser_exec session="rp"`)
1.8.8 (build `Minecraft/1.8.8/index.html`):
* 188-01/02: Resource Packs screen open; `add()` → pack appears in "Available" **without any click**, with icon + description (also the real Modrinth *Default Dark Mode* zip, 74 files incl. langs).
* 188-03: `setEnabled(Green,true)` → pack moves to "Selected" and the textures reload live (GUI background turns green).
* 188-04/05: enable Red → red on top → red background; `move(Red,'down')` → Green on top → green again.
* 188-06: Done → Options screen still green (reload applied). 188-07: page reload → game boots with the pack still enabled.
* Disable/remove while running: lists update live, background returns to default; `remove` of everything leaves `manifest.json` `{"resourcePacks":[]}`.
* Validation matrix (all via `add`): not-zip, no-meta, bad-meta, 61 MB → rejected with the codes above; no-mcmeta-with-assets and format-3 pack accepted (`compatible:false` for the latter; listed with the game's red "incompatible" style).
1.12.2 (stock `Minecraft/1.12.2/index.html`):
* 112-01/02/03: `add()` while the Resource Packs screen is open → packs appear live (red rows = game's own "pack_format 1 ≠ 3, older version" style).
* 112-04…07: `setEnabled` + `refreshGame({apply:true,reload:true})` → after the reload the game starts with the pack(s) enabled, red top / green under (background red). Guard verified: pending change survived the game's own options save (storage kept `resourcePacks:["GreenTest","RedTest"]` after leaving the options screen).
* 112-08: limitation – removing an *enabled* pack: gone from storage but still shown in the game's selected list until reload; `remove()` returns `needsReload:true`. 112-09: after reload the state is clean (only Default).

## Limitations / honest notes
* Stock 1.12.2: enable/disable/move/removing-an-enabled-pack need a page reload (or the `achPacksHook` in the replacement client). Adding/removing a *disabled* pack is live.
* Reload of textures in a running 1.8.8 game takes a few seconds (the game's own "Refreshing Resources…" screen); the API resolves when the refresh is *scheduled*, not when it finishes. Don't fire many `setEnabled` calls back-to-back from a UI; wait per call (they are serialised on the JS side only).
* `refreshGame` with a pending, un-"Done" selection in the open Resource Packs screen discards that screen's unsaved changes (it re-inits from the repository).
* Packs are stored **unzipped** (that is what the game does), so IndexedDB usage ≈ unpacked size; the 60 MB limit is on the zip.
* The bridge waits for the game's DB (≤ `achPacksBootWaitMs`, default 8 s) so it never creates the DB before the game; if used on a page where the game never starts, `ready()` falls back to creating the DB with the game's schema.
* Pack `server resource packs` (`srp/`), shader packs and mods are out of scope.
* Integration TODO (not done here, per instructions): `mods-menu.js` should call `achPacks.add(blob, filename, {enable:false})` instead of queueing a File for the file chooser, load `rp-bridge.js` before it (same folder, a plain `<script>`; it self-initialises and has no dependency on mods-boot), and render status from `list()` + `onChange`. The chooser interception in `mods-menu.js` can then be removed.
* The 1.12.2 replacement build was not available; behaviour on it is predicted from the shared 1.8-lineage source (`research/ws112` has the same `EaglerFolderResourcePack`/`ResourcePackRepository`, DB/key formats confirmed against the stock client).
