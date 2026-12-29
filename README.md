# Who First?

A bilingual friendship question game with a friend roster, editable questions, room links, and shared voting.

## Run locally

Use Node.js 18 or newer:

```sh
node server.js
```

Open the local address printed by the server. To share rooms across devices, run the Docker relay with `docker compose up --build` and set `ROOM_PUBLIC_URL` to an address the other devices can reach.

## Rooms and relay

Starting a game creates a room on the relay service. Friends open the room link and choose a character. The host can start after choosing a character, without waiting for everyone. Only joined friends vote; the full friend roster remains available as answer choices. Votes and results sync to every joined browser.

Rooms live in server memory and expire after six hours. Restarting the relay clears rooms, so keep one replica unless the room store is moved to shared storage.

## Game controls

Press number keys `1` through `9` to select a face, then press `Enter` to submit the vote.

## Editing site copy

Append `?edit=copy` to the site address to open the local copy editor. Changes are saved in that browser. Use **Download JSON** to keep a copy. To change the built-in defaults, edit the `COPY_DEFAULTS` object in `index.html`.

## Local K3 deployment

The manifest is in `k8s/room-service.yaml`. With Kiri installed, run `./deploy-k3.sh` to build, import, and deploy the relay. Kiri's K3 addresses are internal to that local setup; for LAN access, forward the service from the host and set `ROOM_PUBLIC_URL` to the host's reachable address.

## Public K3 deployment

Use `compose.public.yaml` on the public Docker host. Set `ROOM_PUBLIC_URL`, `PUBLIC_BIND_ADDRESS`, and `PUBLIC_BIND_PORT` in a host-only `.env` file. Keep that file out of Git; the checked-in config uses environment variables so the host address stays outside the repository.

## GitHub Pages with the K3 room API

The game is served from `https://aeirya.github.io/games/who-first/` as a static folder on the personal Pages site. New room links use the clean path `https://aeirya.github.io/games/who-first/abcd`; the room code itself is four lowercase letters. The personal site’s root `404.html` fallback loads the game for those four-letter room paths. Older `r-abcd` links and typed codes remain accepted for compatibility.

The room API is hosted on K3 behind `https://core.kmanweb.com/game/who-first-room`; the Nginx gateway proxies that path to the relay and allows CORS from `https://aeirya.github.io`. The old `/who-first-room` API path remains as an alias. Rooms remain in relay memory and expire after six hours, so restarting the relay clears active rooms.

The game Pages build workflow remains available at `.github/workflows/pages.yml`. `scripts/build-pages.mjs` accepts `PAGES_BASE_PATH`, `ROOM_API_BASE`, and `PAGES_OUTPUT_DIR` so the static app can also be built into the personal site’s `games/who-first/` folder. The proxy locations used by K3 are recorded in `deploy/nginx-who-first-room-location.conf` and belong inside the TLS `server` block for `core.kmanweb.com`.
