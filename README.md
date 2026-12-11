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

## Modded 1.8.8 client + in-game Mods hub

`1.8.8/index.html` is **EaglercraftX u53 built from source with the EaglerForge ModAPI injected** (about 75 MB, a
single offline file). The game itself draws a native **Mods** button on the main menu, the world list, the
world-creation screen and the pause menu. `1.12.2` stays vanilla (client mods and resource packs only).

- **Real mods** (`mods/*.js`, listed in `mods/mods.json`): new blocks (ruby ore, marble, glow, bounce, neon...), new items
  (ruby tools, apple, recipes), chat commands (/home, /heal, /fly, /speed, /tpx, /gm ...), extra game rules usable with
  `/gamerule` (doFallDamage, doHunger, mobHealthMultiplier, pvp, instantMine) and QoL.
- **Per world**: each world has its own mod list (`localStorage achMods.v3`). Mods load when the page starts, so picking
  Play on a world whose mods differ reloads the page once and auto-opens the world (`mods-boot.js`, `achMods.beforePlayWorld`,
  `takePendingWorld`). Worlds without a list use your defaults. Blocks/items are flagged "world-changing".
- **Hub** (`mods-menu.js`): Catalog, This world / New world, Client mods (FPS, CPS, keystrokes, zoom, fullbright...),
  Resource Packs (Modrinth), Share (invite link / code) and the `server-mods.json` requirement gate
  (`requireMods`, `requireWorldMods`, `requirePacks`).
- Adding a mod: drop `mods/<id>.js` (a ModAPI script) and add it to `mods/mods.json`.

### Rebuilding the client
The client is not minified so the injector can patch it. Recipe, Java changes (native buttons, world gating, auto-launch)
and the exact diff are in the arcade workspace notes (`stage/TRACK-A.md`, `trackA.diff`). Source is the public
EaglercraftX u53 workspace (Gradle, JDK 17, `obfuscated=false`), then `node cli.js built.html out.html /eaglerforge`
from github.com/eaglerforge/EaglerForgeInjector.

Caveats: the first run shows the game's own content-warning/profile screens until a username is set; changing a world's
mods restarts the game once; LAN/multiplayer with custom blocks needs everyone on the same mods.
