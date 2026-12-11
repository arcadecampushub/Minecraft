# Minecraft

Eaglercraft (browser Minecraft) builds served for Arcade Campus Hub
(https://www.arcadecampushub.online/).

| Version | Path | Notes |
| --- | --- | --- |
| EaglercraftX 1.8.8 | `/1.8.8/index.html` | Single-file build: everything it needs is in one HTML file. |
| Eaglercraft 26.1.2 | `/26.1.2/index.html` | The 369 MB asset pack lives in the [assets-26.1.2 release](https://github.com/arcadecampushub/Minecraft/releases/tag/assets-26.1.2) and is served CORS-clean through `https://mc.arcadecampushub.online/assets.epk` (Cloudflare Worker). PatentSMP is baked into the client's server list via `wss://mc.arcadecampushub.online/`. |

Worlds are kept in the browser's IndexedDB, one store per version; they do not
carry between builds. `save-bridge.html` at the repo root lets the hub back a
world up to a signed-in account.

The 26.1.2 gateway (Velocity + the EaglercraftXVelocity plugin, WS on
127.0.0.1:25560) runs on the PatentSMP machine and is exposed at
`wss://mc.arcadecampushub.online` through a Cloudflare Tunnel.

## In-game Mods menu (`mods-menu.js`)

Both clients load `../mods-menu.js`, which adds a Minecraft-styled **Mods** button (bottom-right, shown
whenever a menu is up) and a full Mods screen:

- **Client Mods**: FPS, CPS, keystrokes, clock, zoom (hold C), fullbright, vibrance, cinematic bars.
  They run in the page around the game, so they work in singleplayer, LAN and on any server.
- **Resource Packs**: Modrinth search; a pack is fed to the game's own importer
  (Options > Resource Packs > Open resource pack / Open Resource Pack Folder).
- **Share & Join**: the current set becomes a code / invite link (`?mods=...`). Opening one shows a
  "Mods required" screen first. Sets can be saved by name (e.g. per world).
- **Server rules**: `server-mods.json` lists servers that REQUIRE mods (`requireMods` = client mod ids,
  `requirePacks` = Modrinth project ids). A player who connects without them is refused with the Add
  screen. PatentSMP currently requires nothing; add ids to turn it on.

It cannot run Forge/Fabric `.jar` mods or change game rules/blocks: the clients are minified compiled
JavaScript with no mod loader (the EaglerForge injector rejects them), and rebuilding them needs the
unavailable Eaglercraft source. Tested on 1.8.8 (u41) and 1.12.2 (u2).
