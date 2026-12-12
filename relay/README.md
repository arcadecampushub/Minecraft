# Arcade LAN / shared-world relay (EaglerSPRelay)

What it is: a tiny Java program (~250 KB) that only introduces two browsers to each other. Game data goes
directly browser-to-browser (WebRTC). Players host with **Invite** (1.8.8) and friends join with
**Multiplayer > Direct Connect (the "Join shared world" screen) + the 5-character code**.

## Files
- `EaglerSPRelay.jar` - the official relay jar (same one the game offers under Network Settings > "Download JAR"; sha256 in `EaglerSPRelay.jar.sha256`)
- `relayConfig.ini` - our settings (listens on 127.0.0.1:6699, trusts Cloudflare's real-IP header)
- `relays.txt` - STUN servers given to players (Google STUN; no TURN, see Limits)
- `arcade-relay.service` - systemd user service
- `cloudflared-ingress.yml` - the one extra block for your Cloudflare Tunnel
- `relaycheck.py` - tiny tester (`python3 relaycheck.py wss://...`)

## Setup (on the machine that runs PatentSMP, ~10 minutes)
1. Copy this folder to the server as `~/arcade-relay`  (`scp -r relay user@server:arcade-relay`).
2. Java must work: `java -version` (any Java 8+; if it is not at the path in the service file, edit `ExecStart=`).
3. Install and start:
   ```
   mkdir -p ~/.config/systemd/user
   cp ~/arcade-relay/arcade-relay.service ~/.config/systemd/user/
   systemctl --user daemon-reload
   systemctl --user enable --now arcade-relay
   loginctl enable-linger $USER
   systemctl --user status arcade-relay      # should say "active (running)"
   ```
4. Local test: `python3 ~/arcade-relay/relaycheck.py ws://127.0.0.1:6699/` prints `101 Web Socket Protocol Handshake` and a reply
   starting `ff03 0016` ("Unexpected Init Packet"). That IS the relay answering (the tester sends a dummy hello).
5. Cloudflare: add the `relay.arcadecampushub.online` block from `cloudflared-ingress.yml`, run the `tunnel route dns` command, restart cloudflared.
6. Test from anywhere: `python3 relaycheck.py wss://relay.arcadecampushub.online/` -> same answer. `530`/`502` = tunnel or service not up.
7. Switch the site over: `python3 stage3/lan/apply.py Minecraft/1.8.8/index.html --own-primary` (see TRACK-LAN.md). Until then the game keeps using the public relays, which currently work.

## Day to day
- Logs: `journalctl --user -u arcade-relay -f`    Restart: `systemctl --user restart arcade-relay`
- It keeps no data and needs no updates; systemd restarts it within 5 s if it crashes.

## Limits
- A browser behind a strict "symmetric" NAT cannot connect to another one without a TURN server. The free TURN servers in the old
  default config are dead. If some players cannot join, run `coturn` and add a `[PASSWD]` block (url/username/password) to `relays.txt`.
- The 1.12.2 build on this site has no shared-world code at all (see TRACK-LAN.md); the relay only serves 1.8.8.
- The service binds 127.0.0.1 and trusts the `CF-Connecting-IP` header, so keep port 6699 reachable only through the tunnel (do not port-forward it).
- NOT verified here: the systemd unit and the Cloudflare tunnel hop (no server access / credentials). Verified: this exact jar + relays.txt, with the
  config bound to 0.0.0.0 and the real-IP header off, passed a real two-tab host + join test.
