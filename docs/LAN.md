# TRACK LAN - why "Open to LAN" fails in 1.12.2, and what we did

Tested 2026-12-11 on scratch copies in `research/lan/` (nothing in `Minecraft/` or `site/` was touched, nothing committed).

## 1. Root cause (short)
**The 1.12.2 build on the site has no LAN / shared-world feature. It is not a relay problem and not our page config.**
- In the pause menu the "Open to LAN" button is **hard-disabled** (greyed out); clicking does nothing. Screenshots `10-*`, `11-*`.
- Source evidence (`research/ws112`, the 1.12 EaglercraftX-style port this build is made from): `GuiIngameMenu.java` does
  `lanButton.enabled = false;` and the only thing that enables it is the "discord button" feature (which then re-labels it and
  changes its id from 7 to 8). The calls that would start LAN are commented out in `SingleplayerServerController.java`
  (`// LANServerController.closeLAN();`, `// PlatformWebRTC.serverLANWritePacket(...)`).
- Binary evidence: I dumped the running `loader.wasm` from the live `assets.epw` (7.96 MB). It contains **no** relay, `RTC`, `WebRTC`, or `LANServer` strings
  (only a leftover `menu.shareToLan` lang key, `IPCPacket17ConfigureLAN` and a `eagler-p2p-lan:` prefix). The JS import
  table does list `platformWebRTC.*` stubs, but the game never calls them (call-count hook while opening the pause menu: zero) and no WebSocket to any relay is ever created
  (WebSocket constructor hook in the 1.12.2 tab: no `WS new` at all while pressing the button).
- Not caused by our head scripts: the `relays`, `checkRelaysForUpdates`, `localStorageNamespace` options are read normally, and the stored relay list key does not even exist in
  1.12.2 localStorage (keys present: `_eaglercraft_1_12_2.p/.g`). `achs_play_gate`/countdown only delays launch. Same result with `mods-menu.js` removed (`s112b`).
- So no page-level change can turn LAN on in 1.12.2. Real options: (a) rebuild the 1.12 client with LAN ported from the 1.8 `LANServerController`/`PlatformWebRTC` code (large job, no guarantee, not done here), or
  (b) tell players to use the 1.8.8 version's shared worlds or PatentSMP. I did (b).

## 2. Public relays are alive (so they are NOT why anyone fails)
Raw TLS WebSocket handshake + Eaglercraft relay hello (`relay-check` = `stage3/relay/relaycheck.py`):

| relay | result 2026-12-11 |
|---|---|
| `wss://relay.deev.is/` | 101, speaks the relay protocol |
| `wss://relay.lax1dude.net/` | 101, speaks the relay protocol |
| `wss://relay.shhnowisnottheti.me/` | 101, speaks the relay protocol |
| `wss://relay.eaglercraft.net/` (found via search) | 101, speaks the relay protocol |
| `wss://eaglerrelay.glitch.me` (old community list) | 308 redirect = dead |
| `wss://eagler.arcadecampushub.online/` (PatentSMP, not a relay) | **530** at test time = tunnel/origin down |

Real-browser proof on **1.8.8** (original, unpatched page): host clicked Invite > Start Shared World, the game opened `wss://relay.shhnowisnottheti.me/`, chat showed
`Shared world opened on wss://relay.shhnowisnottheti.me/, join code is 377ic` (`18-*`). A second tab (same browser profile, other username) joined with the code and spawned in the host's world through the public relay `20/21-*`
(host code `troc1`; the relay socket closed with code 1000 once the WebRTC link formed). A first join attempt with a mistyped code gave "Could not locate" and queried all 3 public relays - expected.
Note the 1.8.8 UI names: **Invite** (pause menu) / **Direct Connect = "Join shared world"** (Multiplayer), not "Open to LAN".

## 3. Stale-relay-list finding (real, applies to 1.8.8)
The game stores the relay list in `localStorage['_eaglercraftX.r']` and that copy **overrides the page's `relays` option** (proved: a scratch page with only `ws://localhost:6699/`
still hosted on `wss://relay.shhnowisnottheti.me/` for a browser that had run the old page, `20-*`). So any relay we add/remove in the page head never reaches existing players, and
players who saved dead relays keep them forever. Fix = one-time reset (`_achRelayListV1`), same pattern as the existing `_patentsmpEaglerOnly1`. 1.12.2 has no such key (no relay code).

## 4. Deliverables
- `stage3/lan/head-1.8.8.html`, `head-1.12.2.html`, `stage3/lan/apply.py` (idempotent, marker `ACH-LAN-V1`, reads only the first 64 KB + streams the rest, so the 75 MB 1.8.8 file is fine; keeps CRLF).
  - **1.8.8**: replaces `relays: [...]` with `[our relay, deev, lax1dude, shhnowis]` and adds the one-time reset of the saved list.
    `--own-relay URL` (default `wss://relay.arcadecampushub.online/`), `--own-primary` makes ours the one worlds are hosted on.
  - **1.12.2**: adds a one-time on-screen note ("Open to LAN is not available in 1.12.2 here - use Multiplayer > PatentSMP, or the 1.8.8 version's Invite"). `--no-notice` skips it.
  - Usage: `python3 stage3/lan/apply.py Minecraft/1.8.8/index.html [--own-primary]`; same for `Minecraft/1.12.2/index.html`. Re-run = "already patched".
- `stage3/relay/` - our own relay: official `EaglerSPRelay.jar` (sha256 in folder), `relayConfig.ini`, `relays.txt`, systemd user unit, cloudflared ingress block, `relaycheck.py`, README with steps.
- **Recommendation / order**: (1) deploy the relay + tunnel (README, 10 min) and confirm `relaycheck.py wss://relay.arcadecampushub.online/`; (2) *then* run `apply.py` on 1.8.8 with `--own-primary`; (3) apply the 1.12.2 notice whenever.
  Do not apply 1.8.8 before the relay exists: an unreachable relay in the list only slows the join lookup (each dead relay costs a connection timeout), the public ones keep working meanwhile.

## 5. Owner steps in plain words
1. Copy the `relay` folder to the PatentSMP machine as `~/arcade-relay`.
2. Run the 4 commands in README step 3 (starts it now and on every boot).
3. In your Cloudflare Tunnel config add the `relay.arcadecampushub.online` block (`cloudflared-ingress.yml`), run the `route dns` command, restart cloudflared.
4. Check: `python3 relaycheck.py wss://relay.arcadecampushub.online/` shows `101`.
5. Tell me / the agent to apply the 1.8.8 patch with `--own-primary` and push.
6. How players use it: world > Esc > **Invite** > Start Shared World > give friends the 5-character code; friends: Multiplayer > **Direct Connect** (shows "Join shared world" screen) > enter code.

## 6. Test results (what was and wasn't verified)
Verified with real browser tabs (headless Chrome, two tabs, WebRTC worked locally):
- 1.12.2: button disabled, click no-op, zero relay/WebRTC activity (`10,11`). Patched head: notice shows once after the play gate (`40`).
- 1.8.8 original page: host + join through a public relay (`18, 20, 21`).
- 1.8.8 **patched** page (`apply.py ... --own-relay ws://localhost:6699/ --own-primary`) + **our relay jar running locally** (`ws://localhost:6699/`):
  Network Settings lists all 4 relays with green ping bars (`30`); the host shows `Relay URL: ws://localhost:6699/  Join Code: 3atdk` (`31`);
  a second tab (different username, "Guest77") typed `3atdk` in Direct Connect, relay frames flowed and the joiner **spawned in the host's world** (`32`); host menu shows "Sharing World" (`33`).
  The stored list had been replaced by the migration (`_achRelayListV1=1`, 4 entries decoded from `_eaglercraftX.r`).
- Relay shipped config (127.0.0.1 + `CF-Connecting-IP`) was started separately and answered both with and without the header, returning a code and the STUN list.
- Idempotency: running `apply.py` twice -> second run "already patched"; bytes after the head identical (checked tail of the 75 MB file); `node --check` passes on the patched head scripts.

Not verified:
- The systemd unit was only syntax-checked (`systemd-analyze verify`, no warnings about it); the relay was run with a plain `java -jar`.
- The Cloudflare Tunnel hop (`wss://relay.arcadecampushub.online/`) - I have no credentials/server; the ingress block follows the standard cloudflared WebSocket pattern.
- Joining across different networks / NATs (both tabs were on one machine). Symmetric-NAT players need a TURN server (not provided; see relay README).
- Live site (GitHub Pages `https`) hosting: not pushed. The 1.8.8 page is `https`, so it needs the `wss://` tunnel URL, not `ws://localhost`.
- The slow shared machine made the 2nd-tab login slow once ("Took too long to log in" on a first join attempt; a retry succeeded), so expect a few seconds of joining.

## 7. Screenshots (`stage3/screenshots-lan/`)
`10`/`11` 1.12.2 greyed Open to LAN; `18` 1.8.8 host code via public relay; `20`/`21` stale list overrides + join via public relay; `30` patched Network Settings; `31` host on own relay (code 3atdk);
`32` joiner in world; `33` host Sharing World; `40` 1.12.2 notice.
