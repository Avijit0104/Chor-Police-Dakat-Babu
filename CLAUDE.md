# CPDB: project notes for Claude

**Keep this file current.** Whenever you change a rule, a screen, a file, how it is run or hosted, or a decision below, update the matching section in the same change and add a line to the Changelog. A new session should be able to pick up from this file alone. Keep `README.md` (the player-facing guide) in sync too, and retake its screenshots with `node scripts/screenshots.js` when a screen changes visibly.

## What this is

CPDB (Chor Police Dakat Babu) is a 4-player chit game the owner designed to play with friends on their phones:

- on the same Wi-Fi, and
- online from different networks, joining with a room code.

It has to cost nothing to build, host and play.

Since 2026-12-31 there are two game styles, picked when a room is created (and changeable by the host in the lobby):
- **Normal**: the original game, exactly as before (HTML screens, chits dealt by the server).
- **Animated** (default on the start screen): a 3D table in an old Bengali room. Each player picks one of the nine kids from the owner's Double Take game (Avijit, Titun, Vombol, Lullu, Bisu, Kanu, Munu, Suvo, Guddu, with their MakeHuman faces and hair). The four kids sit on chairs round the table. Each round a kid's hands mix the four folded chits, then everyone picks a chit one by one (tap a chit; it flies into your kid's hand and opens on screen for you). Babu and Police then open theirs for all to see; the Babu taps Find Chor / Find Dakat and shouts the order; the camera goes over the Police's shoulder, the Chor and Dakat fidget and look away, and the Police taps a suspect and presses **Complete guess**. After the shuffle each chit flashes open for its owner for about 2 s, then lies folded on the table in front of them (tap your own to peek again); only the Babu's chit is then turned face up for everyone (the Police's stays folded, but the board still names the Police). The Police accuses by tapping a kid at the table (both suspects glow until one is chosen) and then **Complete guess**; there are no name buttons. A 15 s countdown shows for everyone while the Police thinks (just for the tension: nothing happens at 0, it reads "Time's up!"), and everyone but the Police sees the camera circle the table. At the round's end all four chits flip together, the kids react (right guess: Police cheers, the caught one slumps on the table; wrong guess: Police slumps, Chor and Dakat cheer), and each kid's points fly from their head into the scoreboard, whose totals count up. The host picks the match length in the lobby: 5, 10 or 15 rounds, or "Till we vote" (the stop vote, as in Normal); after the last round the button reads "See the winner 🏆" and the top three stand on a podium with a trophy and confetti, 4th claps from the table. Scoring, bots, rooms, stop votes and play again are the same as Normal.

## Game rules (as the owner specified them)

- **Names:** any person's name the game or its docs use (kids, examples, tests) comes only from Avijit/Avi, Kanu, Vombol, Titun, Lullu, Koli, Bisu, Guddu, and then Munu, Suvo, Priyanka. Use no other names unless it's necessary (owner, 2026-12-31).

- Exactly 4 players. Each round every player gets a random role (chit):
  - Babu 1200
  - Police 900
  - Dakat 600
  - Chor 400 (was 300 until 2026-11-10)
- The Babu always gets 1200 points.
- Everyone sees who is Babu and who is Police. Chor and Dakat are known only to the player holding them.
- The Babu selects Chor or Dakat, and everyone is told, worded like "Babu selected Chor".
- The Police guesses which of the two hidden players holds the selected role.
  - **Right guess:** Police gets +900, the caught player gets minus their chit's points (Chor -400, Dakat -600), the unselected one keeps their points.
  - **Wrong guess:** Police gets -900, Chor and Dakat both get their points.
  - Totals can go negative. (Changed 2026-11-09 at the owner's request; before, the loser just got 0.)
- Rounds repeat. When all 4 players vote to stop, the game ends and the highest total wins.
- With fewer than 4 people, bots fill the empty seats (details below).

### Choices made where the rules were silent (the owner can change these)

- **Stop vote:** can be cast or undone at any time during play, and stays until undone. If all 4 vote mid-round, that round finishes first, then the game ends.
- **Next round:** starts when all 4 tap "Next round" on the result screen.
- **Babu's view:** the Babu does not learn who is Chor or Dakat before choosing.
- **Ties:** players share the win. Standings use 1, 2, 3, 3 style ranking.
- **Starting:** the host can start with 1 to 4 people, as long as everyone in the lobby is connected. In the lobby, the host can remove a player who is offline.
- **Bots (added at the owner's request):** at start, empty seats are filled with bots given random names from `BOT_NAMES` in `game.js` (Kanu, Vombol, Titun, Lullu, Koli, Bisu, Guddu, Munu, Suvo, Priyanka, Avijit), skipping any name a person already uses (the owner picked friends' names over `Bot 1–3` on 2026-12-31). In Animated mode a bot takes its kid's name when it's free. A bot shows a 🤖 avatar.
  - Bots take part like players: they get chits and points and can win.
  - A Babu bot picks Chor or Dakat at random, and a Police bot guesses one of the two at random, so bots know no more than a person would. A Babu bot moves 3–4.5 s after the round starts (this includes the 0.8 s shuffle screen), and a Police bot investigates for 3.5–5.5 s. The owner asked for these longer pauses on 2026-10-26 because 1.2–2.4 s felt too fast.
  - Bots are ready for the next round straight away and never vote to stop. The stop vote and "Next round" wait only for the people.
  - Bots are always "connected", so nobody can take a bot's seat by joining with its name, and a bot never becomes host.
  - Play again removes the bots, so new friends can join; empty seats are filled again at the next start.
  - A room with only bots left in it (everyone left after the game) is deleted.
- **Rejoining by name:** joining with the same name as an offline seat takes that seat back. This covers a lost or switched phone. Names are unique per room, ignoring case, max 16 characters.
- **Leaving:** leaving mid-game keeps the seat for a rejoin; leaving in the lobby or after the game frees it.
- **Play again:** the host's button resets scores and goes back to the lobby with the same players.
- **Hidden roles on screen:** Chor/Dakat players see "?" on the board even for themselves. They press and hold their chit to peek.

## Decisions and why

- **Web app (PWA), not a native APK.** The game is turn-based, so a browser is enough. Android installs it from Chrome (only over `https`). This avoids sideloading APKs and Google's developer-verification rules. Updates reach everyone instantly, and iPhones work too.
- **One Node.js server for both Wi-Fi and online play.** It serves the page and runs rooms over WebSockets. Players on the same Wi-Fi just use room codes like everyone else.
  - Trade-off: there is no offline phone-hosts-phone mode, because a browser can't run a server. For no-internet play, a PC on the same Wi-Fi or hotspot runs the server.
- **The server is authoritative.** Who holds Chor and Dakat is never sent to other phones until the round ends, so inspecting the page can't reveal it.
- **No peer-to-peer.** It often fails on mobile networks.
- **Hosting: Render free plan**, live at `https://chor-police-dakat-babu.onrender.com` (web service `Chor-Police-Dakat-Babu`, ID `srv-dbe6mt9srm7s73b3esr0`, in the owner's Render workspace). It was set up as a plain Web Service connected to the GitHub repo, not through `render.yaml`, so settings changed in the Render dashboard win over that file. Every push to `main` redeploys automatically, which restarts the server and drops any rooms in progress.
  - Catches: it sleeps after 15 minutes idle and takes about a minute to wake. Rooms live in memory and are lost when it sleeps or restarts.
  - The client fetches `/healthz` every 4 minutes during a game so it doesn't sleep mid-game.
  - Quick alternative: `cloudflared tunnel --url http://localhost:3000` gives a temporary `https` link while the PC is on.
- **Live link is now `https://cpdb.avibose000.workers.dev/` (Cloudflare), set in the README on 2026-11-09.** The Render link still exists but is no longer advertised.
- **Moving to Cloudflare Workers (free plan, no card), 2026-11-09.** Part of the owner's "Friend's Night" game hub (repo `Avijit0104/friends_night`). CPDB is the pilot; Ram Shaayam Jadu Madhu and Vault Rush follow.
  - Why: no cold start (Render takes a minute to wake), rooms survive deploys and restarts, and no 750-hour limit. Oracle Cloud was the first choice but needs a card the owner doesn't have.
  - `worker.mjs` + `wrangler.jsonc`: the Worker serves `public/` as static files; `/ws` goes to one Durable Object (`Game`, named `cpdb`, location hint `apac`) that runs every room with the unchanged `game.js`. `/healthz` answers `ok` from the Worker.
  - The object uses the WebSocket Hibernation API, so it sleeps while nobody sends anything and an open phone costs almost nothing. Because memory is lost when it sleeps, every room is saved to the object's SQLite storage (`room:<CODE>`) after each change and loaded back on demand. Bot moves that were waiting restart when the room is next loaded.
  - The client sends `ping` every 20 s; Cloudflare answers `pong` without waking the object. A connection with no ping for 150 s counts as gone (replaces server.js's 25 s server pings; generous because background tabs only run timers about once a minute). The Node server ignores `ping`.
  - Old rooms: an alarm every 30 min deletes rooms idle longer than 30 min (lobby) or 6 h (otherwise), same limits as server.js.
  - Free-plan limits (checked 2026-11-09): 100,000 requests/day (20 incoming WebSocket messages count as 1), 13,000 GB-s/day of object running time, 100,000 storage row writes/day (one per room change). Plenty for friend games.
  - `server.js` stays for local play on Wi-Fi, `npm test` and Render.
- **Plain HTML/CSS/JS, no framework or build step.** The only dependency is `ws`. The page also loads the free "Fredoka" font from Google Fonts for headings and buttons; without a connection it falls back to the system font.
- **Code lives on GitHub:** public repository `https://github.com/Avijit0104/Chor-Police-Dakat-Babu`, branch `main`. Commits use the identity `Avijit0104 <191544536+Avijit0104@users.noreply.github.com>` (GitHub's private email, set in this repo's git config only). Pushing signs in through Git Credential Manager in the browser; the GitHub CLI (`gh`) is not installed.

## Animated mode (details)

- Rules side (`game.js`): `room.mode` (`normal` default, `animated`), `player.kid` (0-8, index into `KIDS`, same order as `public/3d/js/shared/cast.js`). In Animated mode `newRound()` keeps the shuffled roles in `round.chits` (never sent) and goes to phase `pick`; `round.order` is the players rotated so a different player picks first each round; `round.picks` maps playerId → chit number. When all four have picked, phase `choose` as usual. Babu/Police stay `null` in views while picking; `yourRole` is only set once you've picked.
- At start, people without a kid get a free one, and bots are named after their kid (or Bot N if a person already has that name).
- Bot pauses (server.js and worker.mjs `BOT_PAUSE`): first pick of a round 4.7-5.6 s (the 3D shuffle takes 3.4 s, `SHUFFLE_S` in table.js), later picks 1.3-2.2 s. A person who doesn't pick within 25 s (`AUTOPICK_MS`) gets a random free chit. The bot timer is now keyed by move, so a pick made early doesn't hold up the next one.
- Client: `public/3d/table.js` is the whole 3D scene (three.js, loaded with a dynamic `import()` only for Animated rooms, from the lobby on). It sits the kids procedurally (legs and spine bent after the animation runs, arms by two-bone IK towards hand targets, head look-at), builds chairs sized per kid, the room from canvas textures (red oxide floor, distemper walls, barred window, almirah, clock, calendar, hanging lamp), the chits, the camera director (wide / table / face of the Babu / over the Police's shoulder) and HTML name tags. Weak phones (touch with ≤4 cores or ≤3 GB) get no shadows, pixel ratio 1 and small textures; a phone that keeps dropping frames switches to that too. No WebGL or a failed load → the classic HTML screens (with an HTML pick screen).
- `public/3d/js/`, `public/3d/vendor/`, `public/3d/models/` are copied from Double Take (`Avijit0104/double_take`, 2026-12-31, its HEAD f72a2df). If the kids change there, copy them again.
- `app.js`: `#stage3d` canvas, `#tags3d` name tags and `#reveal3d` (your chit opening) sit outside `#app`; `body.anim` makes `#app` a see-through overlay with a top bar, a corner chit to peek (Chor/Dakat, or any role while picking) and one prompt card at the bottom. ⛶ asks for full screen and landscape.

## Files

| File | Purpose |
|---|---|
| `game.js` | `Room` class: all rules, scoring, bots' moves (`botMove()`) and per-player views. No networking or timers. |
| `server.js` | Static file server for `public/`, WebSocket server at `/ws`, rooms map, reconnects, heartbeat, idle-room cleanup, `/healthz`, and the timer that runs bot moves. |
| `public/index.html` | Page shell, including the "Created by Avijit Bose" credit under `#app`, so it shows on every screen. |
| `public/style.css` | All styles and animations. Dark theme, mobile-first, max width 480px. |
| `public/app.js` | The whole client: connection, rendering, actions, peek, wake lock, install button. |
| `public/manifest.webmanifest`, `public/sw.js` | Make it installable. The service worker is network-first with cache `cpdb-v16` (since the Animated mode); bump the name if caching changes. |
| `public/icon-*.png` | App icons, generated by `scripts/make-icons.ps1` (Windows `System.Drawing`). |
| `public/3d/table.js` | Animated mode's 3D table (see "Animated mode"). `public/3d/js`, `vendor`, `models` come from Double Take. |
| `test/animated.js` | Animated mode on a real server (port 3998, `AUTOPICK_MS=400`): solo game with 3 bots for 2 rounds (kids, bot names, pick order rotating, secrecy, scoring), a 4-person room (kid clash, host-only mode, picking out of turn, taken chit, everyone keeps the chit they picked), autopick, and that Normal still deals as before. `npm test` runs it after `play.js`. |
| `test/play.js` | Starts the server on port 3999 (with `BOT_DELAY_MS=20`) and has 4 scripted test players play 3 rounds. It checks scoring, secrecy of Chor/Dakat, error cases, reconnect, rejoin by name, tab takeover, stop vote, play again and leaving. Then it plays 4-round games with 1 person + 3 bots and 2 people + 2 bots (one person named "Kanu"), checking bot names, scoring, that bots can't be taken over, people-only stop votes, bots leaving on play again, and room deletion. |
| `render.yaml` | Render blueprint: free plan, `npm install`, `npm start`, health check `/healthz`. |
| `worker.mjs` | Cloudflare version of `server.js`: Worker + `Game` Durable Object (see Decisions → Cloudflare). |
| `wrangler.jsonc` | Cloudflare config: worker name `cpdb`, static files from `public/`, the `GAME` Durable Object binding (SQLite storage), `nodejs_compat` for `game.js`'s `crypto`. |
| `README.md` | Player-facing guide: play link, screenshots, how to start, rules, bots, Android home screen, good-to-know. At the owner's request it says nothing about running or hosting the server (that lives here). |
| `docs/screenshots/*.png` | The 8 README screenshots of the Animated mode (1-home, 2-lobby, 3-shuffle, 4-babu, 5-police, 6-chit, 7-result, 8-over), phone-sized 404×873. Taken on 2026-12-31 in Chrome with the live site in a 390×844 frame; `scripts/screenshots.js` still makes the older Normal-mode set (and names its fifth shot `5-investigating`). |
| `scripts/screenshots.js` | Retakes those screenshots: starts the server on port 3998 (`BOT_DELAY_MS=3000`), drives headless Chrome over the DevTools protocol (no extra dependency; `CHROME` env variable overrides the path), and plays as Avijit with "Munu" on a plain WebSocket and 2 bots. Run `node scripts/screenshots.js`. |

## How it works

### Phases (in `game.js`)

`lobby` → (`pick`, Animated mode only) → `choose` (Babu picks) → `guess` (Police picks) → `result` → `choose` of the next round … → `over`

- `Room.viewFor(id)` builds what one player may see.
- `round.roles`, `guessId`, `correct` and `points` are only included in `result` and `over`.
- `standings` is frozen when the game ends.

### Messages

**Client → server:**
- `create {name, mode}` (`mode` "animated" or anything else for Normal)
- `mode {value}` (host only, lobby only)
- `kid {value}` (0-8 or null, lobby only, unique per room)
- `pick {chit}` (0-3, Animated mode, in turn)
- `rounds {value}` (host, lobby, Animated mode only: 0 = till everyone votes to stop, or 5, 10, 15)
- `join {code, name}`
- `resume {code, token}`
- `start`
- `choose {target: "chor"|"dakat"}`
- `guess {playerId}`
- `ready {value}`
- `stop {value}`
- `restart`
- `kick {playerId}`
- `open {value}` (host only; others are ignored): the lobby's "🌍 Let anyone join" switch
- `leave`

**Server → client:**
- `joined {code, token}`
- `state {state}`
- `error {message}`
- `expired` (resume failed: the room is gone)
- `left`
- `replaced` (the same seat was opened in another tab or phone; the newest one wins)

**State shape:**
- `{code, phase, you, hostId, open, mode, rounds, players, round, history, standings}` (`rounds`: Animated match length, 0 = till everyone votes)
- `players[i]`: `{id, name, bot, connected, total, ready, stopVote, kid}`
- `round`: `{number, babuId, policeId, yourRole, target}`, plus `picks`, `order`, `pickTurn` in Animated mode, plus `roles`, `guessId`, `correct`, `points` after the round
- `history[i]`: `{number, roles, points}`

### Server details

- Room codes are 4 letters, without I or O.
- Pings every 25s drop dead connections.
- Empty rooms are deleted after 30 minutes in the lobby, or 6 hours otherwise.
- Room limit: 2000. Message size limit: 4 KB.
- `PORT` env variable, default 3000. On start it prints the LAN addresses phones can use.
- Bots: after every `broadcast()`, `runBots()` checks `room.botMove()`. `botMove()` returns `{role, run}`. If a bot must move, the server waits a random pause from `BOT_PAUSE` in `server.js`: Babu 3000–4500 ms, Police 3500–5500 ms. The `BOT_DELAY_MS` env variable overrides it with a fixed pause, for tests. Then it makes the move and broadcasts again. There is one timer per room.

### Client details (`public/app.js`)

- **Seat storage:** the seat `{code, token}` is saved under the key `cpdb.session`, in `sessionStorage` first (one seat per tab) and `localStorage` second (survives the browser closing). The player's name is saved under `cpdb.name`.
- **Reconnecting:** automatic, with a 1–8s backoff. It resumes the seat on reconnect and reconnects right away when the page becomes visible again.
- **Rendering:** `render()` redraws `#app` from the latest state using template strings. The home screen is drawn once so its text boxes aren't wiped. Clicks are handled through `data-action` attributes.
- **Animations (added 2026-10-26 at the owner's request):**
  - Since every update redraws everything, `show(name, build, key)` sets `S.fresh` and the `#app.fresh` class only when `key` changes. The key is the screen, or the phase and round in a game. Entry animations in `style.css` are all scoped to `#app.fresh`, so they play once and not on every stop vote or reconnect. Looping animations (glows, bobbing, the magnifier) are not scoped.
  - Entry animations by screen:
    - Screens rise in one block after another.
    - Lobby: room-code letters pop, and seats slide in. `S.seen` makes later joiners slide in alone.
    - New round: board rows are dealt in, and the shuffle chits deal then swap.
    - Result: badges flip face up, `+points` float up, and totals count up (`countUp()`, using `data-from`). The headline lands like a stamp. "Caught!" flashes red and blue police lights (`.siren`), and the caught row shakes.
    - Game over: confetti (`confetti()`, 48 pieces, only when fresh), the trophy springs in with spinning rays, standings slide in, and first place shines. The winner's own phone says "You win! 🎉".
  - Always on:
    - Drifting role-coloured glows behind everything (`.bg` in `index.html`).
    - A shine sweep on primary buttons.
    - The acting player's row (Babu while choosing, Police while guessing) glows with a "choosing" or "investigating" tag.
    - Your own turn gets a spinning role-colour border on the stage, using `@property --spin`.
    - Rows get a stripe in the colour of their role once it is public; this never hints at hidden roles.
    - The secret chit flips over in 3D while held (`.chit-inner`).
  - Phones set to reduced motion get no animations at all, including the count-up.
- **Phone extras:**
  - The secret chit is press-and-hold (pointer events, `touch-action: none`).
  - A wake lock keeps the screen on while in a room.
  - The phone vibrates on your turn, but only after the player has tapped the page once (a Chrome rule).
- **Shuffle screen:** when a round starts (the phase goes from `lobby` or `result` to `choose`), the client shows four face-down chits swapping places for `SHUFFLE_MS` (800 ms; the owner changed it from 500) before the round screen. It is client-only, so a reload mid-round skips it.
- **Investigating screen:** during `guess`, everyone except the Police sees a 🔍 sweeping between the two suspects' names with "👮 X is investigating…". Your own name shows as "You".
- **Bots on screen:** a 🤖 avatar instead of the initial. The lobby's start button reads "Start with N bots 🤖" when seats are empty. The stop button counts only people, e.g. `(1/2)`.
- **Role emoji:** Babu 👑, Police 👮, Dakat 🗡️, Chor 🦹. Don't use 🥷: it shows as an empty box on Windows 10 and older Android.
- **Role colors:** Babu `#f6b93b`, Police `#4f8cff`, Dakat `#ff5c63`, Chor `#a07cff`. Background `#13111c`.

## Running and testing

Needs Node.js 22 or newer; the tests use Node's built-in `WebSocket`. The dev PC runs Windows 10 with Node 24.

- `npm install`: first time, and again after copying the folder, since `node_modules` isn't copied.
- `npm start`, then open `http://localhost:3000`.
  - Phones use `http://<PC's IP>:3000`; `npm start` prints it. On 2026-10-24 the PC was on wired Ethernet at `192.168.1.95`, on the network "EDENGROUP", with its Wi-Fi off. Later the same day the Wi-Fi was on too, at `192.168.1.91`; either address works. The address can change. Phones must be on the same network (a `192.168.1.x` address).
  - Windows marks that network as Public, but Windows Firewall's Public and Private profiles were off on this PC (checked 2026-10-24), so nothing should block phones. If the firewall is turned on, Node.js must be allowed for the network type in use. A router with "client isolation" (common on guest Wi-Fi) would also block phones.
- `.claude/launch.json` lets the Claude desktop app start the server in its browser pane (configuration name `cpdb`).
- `npm test`: run after any change to `game.js` or `server.js`, and update `test/play.js` when rules change.
- Cloudflare version locally: `npx wrangler@4 dev --var BOT_DELAY_MS:20 --var AUTOPICK_MS:400`, then in another terminal `TEST_URL=ws://127.0.0.1:8787/ws npm test` (PowerShell: `$env:TEST_URL='ws://127.0.0.1:8787/ws'; npm test`). Run this after any change to `game.js` or `worker.mjs`. Wrangler isn't a dependency in `package.json`, so Render's `npm install` stays small.
- **Manual check:** open 4 browser tabs on different addresses (`localhost`, `127.0.0.1`, `[::1]` and the LAN IP). Each address has its own storage, so the tabs act like 4 separate phones.

## Status

As of 2026-10-24.

**Done:**
- The full game as described above.
- `npm test` passes.
- A 4-tab browser playthrough at phone size checked: lobby, roles, peek, wrong-guess scoring, reload rejoin, stop vote, game over and score sheet.
- Bots for games with 1–3 people. `npm test` passes (5 runs in a row), and a browser playthrough of 1 person + 3 bots checked the lobby, bot moves, scoring, game over and play again.
- On GitHub and deployed to Render. A bot script played one full round against the live URL over `wss://`: pages load, scoring is right, and roles stay hidden mid-round.

**Not done or not verified yet:**
- Playing on real phones, over Wi-Fi or the live link.
- Installing on Android from the live link.
- iPhone.

**Next:** the owner plays with friends on real phones using the live link, and installs it on Android.

**Ideas not built:** sounds, Bengali/Hindi text, avatars, chat, a round timer, rooms that survive a server restart.

## Changelog

- **2026-10-24:** First version built and tested. Chor emoji changed from 🥷 to 🦹. Added the keep-awake `/healthz` ping. Project moved to `D:\Avijit\CPDB`; `node_modules` needs `npm install` there.
- **2026-10-24:** Added this CLAUDE.md.
- **2026-10-24:** Reinstalled dependencies in `D:\Avijit\CPDB`; `npm test` passes there. Recreated `.claude/launch.json`. Server started for the first phone test at `http://192.168.1.95:3000`.
- **2026-10-24:** Made the folder a git repository and pushed it to `github.com/Avijit0104/Chor-Police-Dakat-Babu`. Noted that the PC's Wi-Fi is now also on, at `192.168.1.91`.
- **2026-10-24:** Deployed to Render at `https://chor-police-dakat-babu.onrender.com` and checked it with a live bot round. Added the play link to the README.
- **2026-10-24:** Added bots: the host can start with 1–3 people and bots fill the empty seats. Tests and docs updated. Noticed Claude in Chrome on this PC could not open `localhost`/`127.0.0.1` pages (connection refused) but could open the LAN address, e.g. `http://192.168.1.95:3001`.
- **2026-10-24:** Added a small "Created by Avijit Bose" credit at the bottom of every screen, at the owner's request.
- **2026-10-24:** Added a half-second shuffle screen before each round and a "Police is investigating" screen for the other players. Pushed on the owner's request before the browser check of these screens was finished.
- **2026-10-24:** The owner set `SHUFFLE_MS` to 800.
- **2026-10-24:** Rewrote the README for players, with 8 screenshots taken by the new `scripts/screenshots.js`. Removed the server running and hosting sections from it at the owner's request; those details stay in this file. The screenshots also confirmed the shuffle and investigating screens render correctly.
- **2026-10-26:** Redesigned the UI with more styling and animations (see "Animations" under Client details) and the Fredoka font. `scripts/screenshots.js` now waits for entry animations before each shot. Screenshots retaken; `npm test` passes.
- **2026-10-26:** Slowed the bots down at the owner's request: Babu bots now take 3–4.5 s and Police bots 3.5–5.5 s, instead of 1.2–2.4 s for both. Checked with a timed local game; `npm test` passes.
- **2026-11-09:** Added the Cloudflare Workers version (`worker.mjs`, `wrangler.jsonc`) as the pilot for the Friend's Night hub. The client now sends a `ping` every 20 s and ignores `pong`. `test/play.js` accepts `TEST_URL` to test a running server; all checks pass on Node and on `wrangler dev`.
- **2026-11-09:** README play link changed to `https://cpdb.avibose000.workers.dev/` (and the "server may take a minute to wake" sentence removed). Scoring changed: a caught Chor/Dakat gets -300/-600 and a Police who guesses wrong gets -900. Client shows negative deltas in red, and the result, hint and chit texts were reworded. `npm test` passes on Node (not rerun on `wrangler dev`). README screenshots not retaken yet; the result screenshot still shows the old "gets 0" wording.
- **2026-11-10:** Chor chit changed from 300 to 400 at the owner's request (caught Chor now gets -400). Pushed the unpushed 2026-11-09 commit, so the README on GitHub now shows the Cloudflare link instead of Render. `npm test` passes on Node and on `wrangler dev`; deployed to Cloudflare. README screenshots retaken with the new scoring.
- **2026-12-15:** Added "🌍 Let anyone join" for the Friend's Night hub: a host-only switch on the lobby's room-code card (off for every new room; others see a "🌍 Open to anyone" badge), client message `open {value}`, state field `open`. `/live` (Node and Cloudflare) now also returns `open: [{room, host, players, max}]` for waiting rooms with the switch on, a free seat and someone connected (max 8, newest first), built by `Room.listing()`. Checked with a scripted test of `game.js` and of the Durable Object with stubbed storage; `npm test` not run (no `node_modules`), README screenshots not retaken.
- **2026-12-31:** Winning screen redone after the owner said it looked a little bad on their phone (card covered the podium, kids cut at the shoulders, trophy on the winner's head): the card is now small (headline, 2×2 standings with real names and "(you)", Play again, score sheet folded away), `fitPodium()` measures the card and `setSafe()` tells `table.js` which part of the screen is free, and the podium camera frames all three blocks and the kids whole in that part (above the card upright, left of it sideways). The trophy stands on the top block; softer podium light. Cache `cpdb-v16`.
- **2026-12-31:** Phones held upright put the camera above the hanging lamp, whose shade then covered the table: the lamp (shade, bulb, cord; the light stays) now hides whenever it comes near the camera's line of sight. Cache `cpdb-v9`.
- **2026-12-31:** Names rule from the owner: people's names used anywhere (kids, tests, screenshot script) come only from Avijit/Avi, Kanu, Vombol, Titun, Lullu, Koli, Bisu, Guddu, Munu, Suvo, Priyanka. The nine kids already fit; renamed the test players and the screenshot script's "Rahul" to Munu (README screenshots still show Rahul until retaken). Then, at the owner's choice, Normal mode's bots got friends' names too (`BOT_NAMES`) instead of "Bot 1–3".
- **2026-12-31:** Animated mode, at the owner's request: Police taps the kid to accuse (no name buttons); chits flash open ~2 s, then lie folded on the table (tap yours to peek); only the Babu's chit shows open; round end flips all chits together with cheers and slumps; points fly into the scoreboard; a 15 s Police countdown (no penalty) with the camera circling; match length 5/10/15/till we vote (`rounds` message and state field, `Room.setRounds`, `lastRound()`), ending on a 3D podium. Cache `cpdb-v8`. `npm test` passes (new match-length check); podium and moods checked numerically in Node.
- **2026-12-31:** Added the Animated mode (3D table with the Double Take kids; see "Animated mode"). New phase `pick`, messages `mode`, `kid`, `pick`, `create {mode}`, state fields `mode`, `kid`, `picks`, `order`, `pickTurn`; bot timer keyed by move; autopick after 25 s; service worker cache `cpdb-v7`. Normal mode unchanged. `npm test` (play.js + new animated.js) passes on Node and on `wrangler dev`; the 3D seating, reaching and camera were checked numerically in Node (no browser with WebGL here). Not tried on real phones yet. README screenshots not retaken (no headless Chrome in that session). Same day, played on the live site in desktop Chrome (landscape): raised the camera so your own kid doesn't hide the chits or the suspects, made the chits bigger exercise-book scraps, and made the lobby's kid pictures wait for their textures (they came out black); no console errors.
