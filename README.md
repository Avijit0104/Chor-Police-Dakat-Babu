# CPDB: Chor Police Dakat Babu

The classic chit game **Chor, Police, Dakat, Babu**, made for phones. Four players, everyone on their own phone, no paper chits needed. Short of friends? Bots fill the empty seats.

### ▶ Play now: **https://cpdb.avibose000.workers.dev/**

Free, nothing to download, works in any phone browser.

<p align="center">
  <img src="docs/screenshots/1-home.png" width="200" alt="Start screen with Animated 3D picked">
  <img src="docs/screenshots/2-lobby.png" width="200" alt="Lobby: room code, game style, match length and the nine kids to pick">
  <img src="docs/screenshots/3-shuffle.png" width="200" alt="Hands mixing the chits on the table">
  <img src="docs/screenshots/4-babu.png" width="200" alt="The Babu shows their open chit and calls out who to find">
</p>
<p align="center">
  <img src="docs/screenshots/5-police.png" width="200" alt="The Police taps one of the two suspects at the table">
  <img src="docs/screenshots/6-chit.png" width="200" alt="Your chit lies folded on the table; tap to peek">
  <img src="docs/screenshots/7-result.png" width="200" alt="Round result: the Police guessed wrong and loses 900">
  <img src="docs/screenshots/8-over.png" width="200" alt="Game over: the top three on the trophy podium">
</p>

## Two ways to play

- **🎬 Animated 3D:** pick one of nine kids (Avijit, Titun, Vombol, Lullu, Bisu, Kanu, Munu, Suvo, Guddu). The four of you sit round a table in an old Bengali room. A pair of hands mixes the chits, then everyone picks a chit one by one: tap one and it opens just for you. After a quick look, your chit lies folded on the table in front of you; tap it to peek again. Only the Babu's chit stays open for everyone. The Babu calls out "Find the Chor!" or "Find the Dakat!", a 15-second clock starts, and the Police taps one of the two nervous kids and presses **Complete guess**. Then every chit flips over, the kids cheer or slump, and the points fly into the scoreboard. The host picks 5, 10 or 15 rounds, or "Till we vote", and the top three finish on a trophy podium. Turn your phone sideways and tap ⛶ for full screen.
- **🃏 Normal:** the classic chit screens, quick and light.

Pick the style on the start screen before you create a room; the host can switch it in the lobby. Scoring is the same in both.

## Start a game

1. Open the link and type your name.
2. One player taps **Create a room** and gets a 4-letter room code.
3. Everyone else types that code and taps **Join**. You can also tap **Share invite link** to send it on WhatsApp.
4. The host taps **Start game**. With fewer than 4 people the button says **Start with 2 bots** (or 1, or 3), and bots take the empty seats.

## The chits

| Chit | Points | Who knows |
|---|---|---|
| 👑 Babu | 1200 | Everyone |
| 👮 Police | 900 | Everyone |
| 🗡️ Dakat | 600 | Only the player holding it |
| 🦹 Chor | 400 | Only the player holding it |

## How a round goes

1. **Shuffle.** The chits are shuffled and everyone gets a new one at random.
2. **The Babu chooses.** The Babu gets 1200 points for free and picks who the Police must find: the Chor or the Dakat. Everyone sees the choice, like "Babu selected Chor".
3. **The Police investigates.** The Police picks which of the two hidden players has that chit. Everyone else watches the 🔍 while the Police decides.
4. **The result.**
   - **Right guess:** the Police gets +900, the caught player loses their chit's points (**-400** for the Chor, **-600** for the Dakat), and the other hidden player keeps their points.
   - **Wrong guess:** the Police gets **-900**, and the Chor and the Dakat both keep their points.
5. When everyone taps **Next round**, the next shuffle starts. Points add up round after round.

**Your secret chit:** if you're the Chor or the Dakat, your chit stays covered so nobody can read it off your screen. Press and hold it to peek.

## Ending the game

Play as many rounds as you like. Anyone can tap **Vote to stop the game** at any time, and tap again to undo. When every player has voted, the current round finishes and the game ends. The highest total wins, and players with the same score share the place. The score sheet shows every round.

The host can tap **Play again** to start a new game with the same room.

## Playing with bots

- With 1, 2 or 3 people, bots 🤖 named after friends (Kanu, Vombol, Titun, Lullu, Koli, Bisu, Guddu, Munu, Suvo, Priyanka or Avijit) fill the empty seats. In Animated mode a bot takes its kid's name.
- Bots get chits and points like everyone else, and they can win.
- A bot Babu or bot Police picks at random after a short pause, so bots never cheat.
- Bots are always ready for the next round and never vote, so the people decide when the game ends.
- **Play again** removes the bots, so more friends can join before the next game.

## Add it to your home screen (Android)

Open the link in Chrome and tap **Install CPDB on this phone** on the start screen, or **⋮ → Add to Home screen**. It gets its own icon and opens full screen like a normal app.

## Good to know

- **Phone locked or page reloaded?** The game reconnects you to your seat by itself.
- **Switched phones?** Join the same room code with the same name and you get your seat back, points and all.
- **Someone dropped out before the start?** In the lobby, the host can remove a player who went offline.
- **No cheating:** nobody's phone is told who the Chor and the Dakat are until the round is over, so even inspecting the page won't reveal them.
- The screen stays on while you're in a room, and your phone buzzes when it's your turn.

## Project files

| File | What it does |
|---|---|
| `server.js` | Web server and rooms (WebSockets) |
| `game.js` | Game rules, scoring and bots |
| `public/` | The phone app: page, styles, script, icons |
| `test/play.js` | Test players and bots play scripted games and check the rules (`npm test`) |
| `scripts/make-icons.ps1` | Redraws the app icons |
| `scripts/screenshots.js` | Retakes the screenshots above in headless Chrome |

---

<p align="center">Created by <b>Avijit Bose</b></p>

## Credits

The Animated mode's kids come from the Double Take game. Their heads, hair, eyebrows, skin and clothes are from the MakeHuman project's system assets (CC0, see `public/3d/models/MAKEHUMAN_LICENSE.txt`); the base bodies and animations are by Quaternius (CC0, see `public/3d/models/chars/`).
