# ai.md — Chor Police Dakat Babu (CPDB)

> Handoff note for AI agents. Read this first, then [CLAUDE.md](CLAUDE.md) (authoritative project notes) and [README.md](README.md) (player-facing). Owner: **Avijit Bose** (`Avijit0104`). See also `../ai.md` (the Friend's Night overview) and `C:\claude_work\SKILLS-AND-RULES.md`.

## What this is

CPDB (Chor Police Dakat Babu) is a **4-player chit/role-guessing game** the owner designed to play with friends on their phones — same Wi-Fi or online with a room code. Free to build, host and play.

- **Live:** https://cpdb.avibose000.workers.dev (Cloudflare Workers, the advertised link)
- **Backup:** https://chor-police-dakat-babu.onrender.com (Render free; still exists, not advertised)
- **GitHub:** `Avijit0104/Chor-Police-Dakat-Babu` (push to `main` auto-deploys to both)
- This was the **pilot** for moving all the owner's games to Cloudflare Workers.

## Status

- 2026-12-31: Animated 3D mode added beside Normal (kids from Double Take at a table, chits picked one by one; `public/3d/table.js`, phase `pick`). See CLAUDE.md → "Animated mode".

Finished and playable. First of the games moved to Cloudflare (2026-11-09).

## Game rules (as the owner specified)

Exactly 4 players; each round every player gets a random role chit:
- **Babu 1200** (always gets 1200), **Police 900**, **Dakat 600**, **Chor 400** (was 300 until 2026-11-10).
- Everyone sees who is Babu and Police; Chor/Dakat are hidden. Babu selects Chor or Dakat ("Babu selected Chor"); Police guesses which hidden player holds it.
  - **Right guess:** Police +900, caught player loses their chit's points (Chor −400 / Dakat −600), the other keeps theirs.
  - **Wrong guess:** Police −900, Chor and Dakat both keep their points.
- Totals can go negative (owner's change, 2026-11-09). Rounds repeat; when all 4 vote to stop, highest total wins. Bots fill empty seats.

Full rule detail and the choices made where rules were silent are in **CLAUDE.md** (keep it and README in sync when rules change; retake README screenshots with `node scripts/screenshots.js`).

## Stack & run

Node.js + `ws`, no build step, vanilla frontend (PWA). Server-authoritative (hidden roles never sent to other phones until the round ends).

```bash
npm install && npm start      # Node server (default port 3000)
npm test
npx wrangler@4 dev            # Cloudflare Worker version locally
```

- `worker.mjs` + `wrangler.jsonc` — Worker name `cpdb`, one Durable Object (`Game`) runs every room with the unchanged `game.js`; rooms persisted to SQLite (`room:<CODE>`) so they survive deploys/restarts; WebSocket Hibernation sleeps when idle.
- Render copy: in-memory rooms (lost on restart), sleeps after ~15 min idle; the client hits `/healthz` every 4 min during a game to avoid sleeping mid-game.

## Gotchas

- Hidden-role leaks are the #1 risk — keep Chor/Dakat holders out of other players' views until round end.
- Render dashboard settings win over `render.yaml` (it was set up as a plain Web Service, not via the blueprint).

## Sensible next steps

Nothing outstanding. Keep CLAUDE.md/README in sync and the credit line intact.

- **Friend's Night hub hooks (2026-12-12):** `/live` returns `{"rooms":n,"players":m}` (people connected; bots excluded) with `Access-Control-Allow-Origin: *`, cached 15 s per Worker instance; the hub shows "🔥 N people playing now". On load the client reads `#name=…` (set by the hub, never sent to a server) into its saved-name key, then removes it from the address bar. Keep both in Node and Cloudflare entry points.
- **Open rooms (2026-12-15):** in the lobby the host has a `🌍 Let anyone join` switch (off for every new room; client message `open {value}`, host only, others ignored; state field `open`), others see a `🌍 Open to anyone` badge. While it is on and the room is still in the lobby with a free seat and someone connected, `/live` lists it in `"open": [{room, host, players, max}]` (max 8, newest first; `room` is the `?room=CODE` code). Built by `Room.listing()` in `game.js`, used by both `worker.mjs` and `server.js`.
