'use strict';

// Game rules for CPDB (Chor Police Dakat Babu). No networking here: server.js
// calls these methods and sends each player the result of viewFor().

const crypto = require('crypto');

const POINTS = { babu: 1200, police: 900, dakat: 600, chor: 400 };
const ROLES = Object.keys(POINTS);
const SEATS = 4;
const NAME_MAX = 16;
// The Animated mode's nine kids (the same kids as in Double Take, in public/3d/js/shared/cast.js's order).
const KIDS = ['Avijit', 'Titun', 'Vombol', 'Lullu', 'Bisu', 'Kanu', 'Munu', 'Suvo', 'Guddu'];
// Bot names: only the owner's friends and family (their rule). Avijit is the owner, so last.
const BOT_NAMES = ['Kanu', 'Vombol', 'Titun', 'Lullu', 'Koli', 'Bisu', 'Guddu', 'Munu', 'Suvo', 'Priyanka', 'Avijit'];
const MODES = ['normal', 'animated'];

// An error whose message is safe to show to the player.
class GameError extends Error {}

function shuffle(items) {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function cleanName(raw) {
  const name = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  if (!name) throw new GameError('Enter your name first.');
  return name;
}

class Room {
  constructor(code) {
    this.code = code;
    this.players = []; // { id, token, name, bot, connected, total, ready, stopVote, kid }
    this.hostId = null;
    this.phase = 'lobby'; // lobby -> (pick, Animated mode only) -> choose -> guess -> result -> (pick) -> choose ... -> over
    this.mode = 'normal'; // 'normal' (the quick game) or 'animated' (the 3D table): the host picks it in the lobby
    this.rounds = 0; // Animated mode: how many rounds the match lasts (5, 10 or 15); 0 = until everyone votes to stop
    this.round = null;
    this.history = [];
    this.standings = null;
    this.nextId = 1;
    this.open = false; // the host's "Let anyone join": lists the waiting room on the Friend's Night hub
    this.createdAt = Date.now();
  }

  player(id) {
    return this.players.find((p) => p.id === id);
  }

  holderOf(role) {
    return Object.keys(this.round.roles).find((id) => this.round.roles[id] === role);
  }

  // The host can drop off; whoever is still connected takes over host buttons.
  effectiveHostId() {
    const host = this.player(this.hostId);
    if (host?.connected) return host.id;
    return (this.players.find((p) => p.connected && !p.bot) ?? host)?.id ?? null;
  }

  humans() {
    return this.players.filter((p) => !p.bot);
  }

  requireHost(id) {
    if (id !== this.effectiveHostId()) throw new GameError('Only the host can do that.');
  }

  join(rawName) {
    const name = cleanName(rawName);
    const same = this.players.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (same) {
      // Same name on an empty seat: that player is coming back on a new tab or phone.
      if (same.connected) throw new GameError(`Someone called "${same.name}" is already here. Pick another name.`);
      same.token = crypto.randomUUID();
      return same;
    }
    if (this.phase !== 'lobby') throw new GameError('This game has already started.');
    if (this.players.length >= SEATS) throw new GameError('This room already has 4 players.');
    const player = this.addSeat(name, false);
    this.hostId ??= player.id;
    return player;
  }

  addSeat(name, bot) {
    const player = {
      id: `p${this.nextId++}`,
      token: crypto.randomUUID(), // a bot's token is never sent anywhere
      name,
      bot,
      connected: bot, // bots are always here, so nobody can take their seat by name
      total: 0,
      ready: false,
      stopVote: false,
      kid: null, // Animated mode: which of the nine kids this player sits at the table as (0-8)
    };
    this.players.push(player);
    return player;
  }

  // Empty seats get bots named after the owner's friends (BOT_NAMES, picked at random), skipping any name a
  // player already has. In Animated mode every seat also gets a kid: people who didn't pick one get a free
  // one, and bots are named after their kid when that name is free.
  fillWithBots() {
    const animated = this.mode === 'animated';
    if (animated) for (const p of this.players) if (p.kid == null) p.kid = this.freeKid();
    for (let n = 1; this.players.length < SEATS; ) {
      const kid = animated ? this.freeKid() : null;
      let name = kid == null ? null : KIDS[kid];
      if (!name || this.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
        const free = BOT_NAMES.filter((b) => !this.players.some((p) => p.name.toLowerCase() === b.toLowerCase()));
        if (free.length) name = free[crypto.randomInt(free.length)];
        else do name = `Bot ${n++}`; while (this.players.some((p) => p.name.toLowerCase() === name.toLowerCase()));
      }
      this.addSeat(name, true).kid = kid;
    }
  }

  freeKid() {
    const taken = new Set(this.players.map((p) => p.kid));
    const free = KIDS.map((_, i) => i).filter((i) => !taken.has(i));
    return free.length ? free[crypto.randomInt(free.length)] : null;
  }

  // Only the host picks the mode, in the lobby.
  setMode(byId, value) {
    this.requireHost(byId);
    if (this.phase !== 'lobby') throw new GameError('The mode can only be changed in the lobby.');
    if (!MODES.includes(value)) throw new GameError('Pick Animated or Normal.');
    this.mode = value;
    if (value !== 'animated') this.rounds = 0; // Normal mode always plays until the stop vote
  }

  // Animated mode: the host picks the match length in the lobby (0 = until everyone votes to stop).
  setRounds(byId, value) {
    this.requireHost(byId);
    if (this.phase !== 'lobby') throw new GameError('The match length can only be changed in the lobby.');
    if (this.mode !== 'animated') throw new GameError('Match length is for the Animated mode.');
    const n = Number(value);
    if (![0, 5, 10, 15].includes(n)) throw new GameError('Pick 5, 10 or 15 rounds, or play until you vote to stop.');
    this.rounds = n;
  }

  // True on the result of the match's last round (Animated mode with a set number of rounds).
  lastRound() {
    return !!this.rounds && !!this.round && this.round.number >= this.rounds;
  }

  // Animated mode: each person picks a kid in the lobby; two people can't be the same kid.
  setKid(byId, value) {
    if (this.phase !== 'lobby') throw new GameError('Kids are picked in the lobby.');
    const me = this.player(byId);
    if (value === null) { me.kid = null; return; }
    const kid = Number(value);
    if (!Number.isInteger(kid) || kid < 0 || kid >= KIDS.length) throw new GameError('Pick one of the kids.');
    const other = this.players.find((p) => p.id !== byId && p.kid === kid);
    if (other) throw new GameError(`${other.name} already picked ${KIDS[kid]}.`);
    me.kid = kid;
  }

  remove(id) {
    this.players = this.players.filter((p) => p.id !== id);
    if (this.hostId === id) this.hostId = this.humans()[0]?.id ?? null;
  }

  // Mid-game the seat is kept, so the player can rejoin with the same name.
  leave(id) {
    if (this.phase === 'lobby' || this.phase === 'over') this.remove(id);
  }

  kick(byId, targetId) {
    this.requireHost(byId);
    if (this.phase !== 'lobby') throw new GameError('Players can only be removed in the lobby.');
    const target = this.player(targetId);
    if (!target || target.id === byId) throw new GameError('That player is not in the room.');
    if (target.connected) throw new GameError(`${target.name} is still connected.`);
    this.remove(target.id);
  }

  // Only the host can switch "Let anyone join"; it is ignored from anyone else.
  setOpen(byId, value) {
    if (byId !== this.effectiveHostId()) return;
    this.open = !!value;
  }

  // This room's entry for /live's "open" list, or null if it shouldn't be listed: the host turned
  // "Let anyone join" on, the game hasn't started and a seat is free. (The server also checks that
  // someone is connected.) The hub opens <game url>?room=CODE with it.
  listing() {
    const humans = this.humans();
    if (!this.open || this.phase !== 'lobby' || humans.length >= SEATS) return null;
    const host = String(this.player(this.effectiveHostId())?.name ?? '')
      .replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, NAME_MAX).trim();
    return { room: this.code, host: host || 'Host', players: humans.length, max: SEATS };
  }

  start(byId) {
    this.requireHost(byId);
    if (this.phase !== 'lobby') throw new GameError('The game has already started.');
    const away = this.players.find((p) => !p.connected);
    if (away) throw new GameError(`Waiting for ${away.name} to reconnect.`);
    this.fillWithBots();
    this.newRound();
  }

  newRound() {
    const roles = shuffle(ROLES);
    this.round = { number: this.history.length + 1, roles: {}, target: null, guessId: null, correct: null, points: null };
    for (const p of this.players) p.ready = false;
    if (this.mode === 'animated') {
      // The four chits lie shuffled on the table and the players pick them one by one, starting with a
      // different player each round. A chit's role is only known to the server until someone picks it.
      const first = (this.round.number - 1) % this.players.length;
      Object.assign(this.round, {
        chits: roles,
        picks: {}, // playerId -> chit number (0-3)
        order: this.players.map((_, i) => this.players[(first + i) % this.players.length].id),
      });
      this.phase = 'pick';
      return;
    }
    this.players.forEach((p, i) => {
      this.round.roles[p.id] = roles[i];
    });
    this.phase = 'choose';
  }

  // Whose turn it is to pick a chit, or null.
  pickTurn() {
    const r = this.round;
    if (this.phase !== 'pick') return null;
    return r.order.find((id) => r.picks[id] == null) ?? null;
  }

  pick(byId, chit) {
    if (this.phase !== 'pick') throw new GameError('It is not time to pick a chit.');
    if (this.pickTurn() !== byId) throw new GameError('Wait for your turn to pick.');
    const r = this.round;
    const n = Number(chit);
    if (!Number.isInteger(n) || n < 0 || n >= r.chits.length) throw new GameError('Pick one of the chits.');
    if (Object.values(r.picks).includes(n)) throw new GameError('That chit is taken. Pick another.');
    r.picks[byId] = n;
    r.roles[byId] = r.chits[n];
    if (Object.keys(r.picks).length === this.players.length) this.phase = 'choose';
  }

  randomFreeChit() {
    const taken = new Set(Object.values(this.round.picks));
    const free = this.round.chits.map((_, i) => i).filter((i) => !taken.has(i));
    return free[crypto.randomInt(free.length)];
  }

  choose(byId, target) {
    if (this.phase !== 'choose') throw new GameError('It is not time to choose.');
    if (this.holderOf('babu') !== byId) throw new GameError('Only the Babu can choose.');
    if (target !== 'chor' && target !== 'dakat') throw new GameError('Choose Chor or Dakat.');
    this.round.target = target;
    this.phase = 'guess';
  }

  guess(byId, suspectId) {
    if (this.phase !== 'guess') throw new GameError('It is not time to guess.');
    if (this.holderOf('police') !== byId) throw new GameError('Only the Police can guess.');
    const role = this.round.roles[suspectId];
    if (role !== 'chor' && role !== 'dakat') throw new GameError('Pick one of the two hidden players.');
    this.resolve(suspectId);
  }

  resolve(suspectId) {
    const r = this.round;
    const wantedId = this.holderOf(r.target);
    r.guessId = suspectId;
    r.correct = suspectId === wantedId;
    r.points = {};
    for (const p of this.players) {
      const role = r.roles[p.id];
      // A caught Chor or Dakat loses their chit's points; a wrong Police loses 900.
      const penalised = (role === 'police' && !r.correct) || (r.correct && p.id === wantedId);
      r.points[p.id] = penalised ? -POINTS[role] : POINTS[role];
      p.total += r.points[p.id];
      if (p.bot) p.ready = true;
    }
    this.history.push({ number: r.number, roles: r.roles, points: r.points });
    this.phase = 'result';
    if (this.everyone('stopVote')) this.finish();
  }

  // Bots never vote, so only the people playing decide.
  everyone(flag) {
    return this.humans().every((p) => p[flag]);
  }

  // The move a bot has to make right now, if any, as { role, key, run }. Bots pick at
  // random, so they know no more than a person would. The server runs it after
  // a pause that depends on the role; key names the move, so the server can tell
  // when the move it is waiting for has changed.
  // Animated mode: when it's a person's turn to pick a chit, 'autopick' picks one
  // for them after a long pause, so a phone that went away can't hold the round up.
  botMove() {
    if (this.phase === 'pick') {
      const id = this.pickTurn();
      const p = this.player(id);
      const count = Object.keys(this.round.picks).length;
      const role = !p.bot ? 'autopick' : count === 0 ? 'firstpick' : 'pick';
      return { role, key: `pick:${this.round.number}:${count}`, run: () => this.pick(id, this.randomFreeChit()) };
    }
    if (this.phase === 'choose') {
      const babu = this.player(this.holderOf('babu'));
      if (babu.bot) return { role: 'babu', key: `choose:${this.round.number}`, run: () => this.choose(babu.id, crypto.randomInt(2) ? 'chor' : 'dakat') };
    }
    if (this.phase === 'guess') {
      const police = this.player(this.holderOf('police'));
      const suspects = [this.holderOf('chor'), this.holderOf('dakat')];
      if (police.bot) return { role: 'police', key: `guess:${this.round.number}`, run: () => this.guess(police.id, suspects[crypto.randomInt(2)]) };
    }
    return null;
  }

  setReady(byId, value) {
    if (this.phase !== 'result') return;
    this.player(byId).ready = !!value;
    if (this.everyone('ready')) {
      if (this.lastRound()) this.finish();
      else this.newRound();
    }
  }

  // A round in progress always finishes; the game ends once its result is in.
  voteStop(byId, value) {
    if (!['pick', 'choose', 'guess', 'result'].includes(this.phase)) return;
    this.player(byId).stopVote = !!value;
    if (this.phase === 'result' && this.everyone('stopVote')) this.finish();
  }

  finish() {
    this.phase = 'over';
    this.standings = this.players
      .map(({ id, name, total }) => ({ id, name, total }))
      .sort((a, b) => b.total - a.total);
  }

  restart(byId) {
    this.requireHost(byId);
    if (this.phase !== 'over') throw new GameError('The game is still going.');
    // Bots leave so new friends can join; empty seats are filled again at start.
    this.players = this.humans();
    for (const p of this.players) Object.assign(p, { total: 0, ready: false, stopVote: false });
    this.round = null;
    this.history = [];
    this.standings = null;
    this.phase = 'lobby';
  }

  // What one player may see. Who is Chor and who is Dakat stays off the wire
  // until the round is over; each player only learns their own chit.
  viewFor(id) {
    const r = this.round;
    let round = null;
    if (r) {
      const picking = this.phase === 'pick';
      round = {
        number: r.number,
        // While the chits are being picked, nobody knows yet who is Babu or Police.
        babuId: picking ? null : this.holderOf('babu'),
        policeId: picking ? null : this.holderOf('police'),
        yourRole: r.roles[id] ?? null,
        target: r.target,
      };
      // Animated mode: who picked which chit (just the chit's number) and whose turn it is.
      if (r.picks) Object.assign(round, { picks: r.picks, order: r.order, pickTurn: this.pickTurn() });
      if (this.phase === 'result' || this.phase === 'over') {
        Object.assign(round, { roles: r.roles, guessId: r.guessId, correct: r.correct, points: r.points });
      }
    }
    return {
      code: this.code,
      phase: this.phase,
      you: id,
      hostId: this.effectiveHostId(),
      open: !!this.open,
      mode: this.mode ?? 'normal',
      rounds: this.rounds ?? 0,
      players: this.players.map(({ id, name, bot, connected, total, ready, stopVote, kid }) => ({ id, name, bot, connected, total, ready, stopVote, kid: kid ?? null })),
      round,
      history: this.history,
      standings: this.standings,
    };
  }
}

module.exports = { Room, GameError, POINTS, SEATS, KIDS, BOT_NAMES };
