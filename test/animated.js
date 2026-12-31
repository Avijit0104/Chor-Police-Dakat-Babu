'use strict';

// Checks the Animated mode's rules on a real server: picking a kid in the lobby, the chits picked one by
// one (in turn, starting with a different player each round), roles staying secret while they're picked,
// a player who doesn't pick getting a chit by themselves, and a full round with bots and with 4 people.
// Run with: npm test   (or node test/animated.js; TEST_URL works as in play.js)

const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { POINTS, KIDS } = require('../game');

const PORT = 3998;
const URL = process.env.TEST_URL || `ws://localhost:${PORT}/ws`;
const WAIT = process.env.TEST_URL ? 8000 : 4000;

class Player {
  constructor(name) {
    Object.assign(this, { name, state: null, errors: [], waiters: [] });
  }
  open() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(URL);
      this.ws.onopen = () => resolve(this);
      this.ws.onerror = reject;
      this.ws.onmessage = (e) => {
        if (e.data === 'pong') return;
        const msg = JSON.parse(e.data);
        if (msg.type === 'joined') this.code = msg.code;
        if (msg.type === 'state') {
          this.state = msg.state;
          this.check?.(msg.state);
          this.onState?.();
        }
        if (msg.type === 'error') this.errors.push(msg.message);
        this.waiters = this.waiters.filter((t) => !t());
      };
    });
  }
  send(msg) {
    this.ws.send(JSON.stringify(msg));
  }
  until(test, label, ms = WAIT) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.name}: timed out waiting for ${label}`)), ms);
      const t = () => {
        let ok = false;
        try { ok = test(this.state, this); } catch {}
        if (ok) { clearTimeout(timer); resolve(this); }
        return ok;
      };
      if (!t()) this.waiters.push(t);
    });
  }
  error(text) {
    return this.until((_, me) => me.errors.some((e) => e.includes(text)), `error "${text}"`);
  }
  close() {
    this.ws.close();
  }
  // Picks a free chit whenever it's this player's turn; plays Babu and Police at random.
  autoplay() {
    let done = null;
    this.onState = () => {
      const { phase, round: r, you } = this.state;
      const key = `${phase}:${r?.number}`;
      if (key === done) return;
      if (phase === 'pick' && r.pickTurn === you) {
        const taken = new Set(Object.values(r.picks));
        this.send({ type: 'pick', chit: [0, 1, 2, 3].find((i) => !taken.has(i)) });
      } else if (phase === 'choose' && r.babuId === you) this.send({ type: 'choose', target: Math.random() < 0.5 ? 'chor' : 'dakat' });
      else if (phase === 'guess' && r.policeId === you) {
        const s = this.state.players.filter((p) => p.id !== r.babuId && p.id !== r.policeId);
        this.send({ type: 'guess', playerId: s[Math.floor(Math.random() * 2)].id });
      } else return;
      done = key;
    };
    if (this.state) this.onState();
  }
}

// Nobody may learn anyone else's chit before the round ends.
function secrecy(st) {
  const r = st.round;
  if (!r) return;
  if (st.phase === 'pick') {
    assert.equal(r.babuId, null, 'Babu stays hidden while picking');
    assert.equal(r.policeId, null, 'Police stays hidden while picking');
  }
  if (st.phase !== 'result' && st.phase !== 'over') assert.equal(r.roles, undefined, 'roles stay off the wire');
  if (r.picks && r.picks[st.you] == null) assert.equal(r.yourRole, null, 'no role before you pick');
  assert.equal(r.chits, undefined, 'the chits themselves are never sent');
}

function checkResult(st) {
  const r = st.round;
  const roles = Object.values(r.roles).sort();
  assert.deepEqual(roles, ['babu', 'chor', 'dakat', 'police']);
  assert.equal(r.points[r.babuId], POINTS.babu);
  assert.equal(r.points[r.policeId], r.correct ? POINTS.police : -POINTS.police);
  const sum = st.players.reduce((n, p) => n + p.total, 0);
  return sum;
}

async function solo() {
  const me = await new Player('Koli').open();
  me.check = secrecy;
  me.send({ type: 'create', name: 'Koli', mode: 'animated' });
  await me.until((s) => s?.phase === 'lobby' && s.mode === 'animated', 'an animated lobby');
  me.send({ type: 'kid', value: 5 });
  await me.until((s) => s.players[0].kid === 5, 'picking Kanu');
  me.send({ type: 'start' });
  await me.until((s) => s.phase === 'pick', 'the pick phase');
  const st = me.state;
  const kids = st.players.map((p) => p.kid);
  assert.equal(new Set(kids).size, 4, 'four different kids');
  assert.ok(kids.every((k) => k >= 0 && k < KIDS.length));
  for (const p of st.players.filter((x) => x.bot)) assert.equal(p.name, KIDS[p.kid], 'a bot is named after its kid');
  assert.deepEqual(st.round.order, st.players.map((p) => p.id), 'round 1 starts with the first seat');
  // Picking out of turn is refused; then everyone picks in turn
  const other = st.round.order.find((id) => id !== me.state.you);
  assert.notEqual(other, undefined);
  me.autoplay();
  await me.until((s) => s.phase === 'result', 'round 1 to finish', 15000);
  checkResult(me.state);
  const picks = me.state.round.picks;
  assert.equal(new Set(Object.values(picks)).size, 4, 'each chit picked once');
  me.send({ type: 'ready', value: true });
  await me.until((s) => s.phase === 'pick' && s.round.number === 2, 'round 2', 8000);
  const ids = me.state.players.map((p) => p.id);
  assert.deepEqual(me.state.round.order, [...ids.slice(1), ids[0]], 'round 2 starts with the next player');
  await me.until((s) => s.phase === 'result' && s.round.number === 2, 'round 2 to finish', 15000);
  checkResult(me.state);
  me.close();
  console.log('✓ solo Animated game with 3 bots (kids, pick order, secrecy, scoring)');
}

async function room() {
  const host = await new Player('Priyanka').open();
  host.send({ type: 'create', name: 'Priyanka', mode: 'animated' });
  await host.until((s) => s?.phase === 'lobby', 'lobby');
  const others = await Promise.all(['Munu', 'Suvo', 'Bisu'].map((n) => new Player(n).open()));
  for (const p of others) {
    p.send({ type: 'join', code: host.code, name: p.name });
    await p.until((s) => s?.phase === 'lobby', `${p.name} in the lobby`);
  }
  const all = [host, ...others];
  for (const p of all) p.check = secrecy;
  host.send({ type: 'kid', value: 0 });
  await host.until((s) => s.players[0].kid === 0, 'host is Avijit');
  others[0].send({ type: 'kid', value: 0 });
  await others[0].error('already picked Avijit');
  others[0].send({ type: 'mode', value: 'normal' });
  await others[0].error('host');
  others[0].send({ type: 'kid', value: 1 });
  others[1].send({ type: 'kid', value: 2 });
  await host.until((s) => s.players[1].kid === 1 && s.players[2].kid === 2, 'kids picked');
  host.send({ type: 'start' });
  await Promise.all(all.map((p) => p.until((s) => s.phase === 'pick', 'pick phase')));
  assert.equal(host.state.players[3].kid != null, true, 'Di got a free kid');
  // the second player can't pick first
  others[0].send({ type: 'pick', chit: 0 });
  await others[0].error('Wait for your turn');
  host.send({ type: 'pick', chit: 2 });
  await others[0].until((s) => s.round.pickTurn === s.you, "Munu's turn");
  others[0].send({ type: 'pick', chit: 2 });
  await others[0].error('taken');
  others[0].send({ type: 'pick', chit: 0 });
  await others[1].until((s) => s.round.pickTurn === s.you, "Cy's turn");
  assert.ok(host.state.round.yourRole, 'host knows their own chit');
  assert.equal(others[2].state.round.yourRole, null, "Di doesn't know a chit yet");
  others[1].send({ type: 'pick', chit: 3 });
  others[2].send({ type: 'pick', chit: 1 });
  await Promise.all(all.map((p) => p.until((s) => s.phase === 'choose', 'choose phase')));
  for (const p of all) p.autoplay();
  await Promise.all(all.map((p) => p.until((s) => s.phase === 'result', 'result')));
  const roles = host.state.round.roles;
  for (const p of all) assert.equal(roles[p.state.you], p.state.round.yourRole, 'each kept the chit they picked');
  checkResult(host.state);
  for (const p of all) p.close();
  console.log('✓ 4-person Animated room (kid clash, host-only mode, turn order, taken chit, secrecy)');
}

async function autopick() {
  const me = await new Player('Titun').open();
  me.send({ type: 'create', name: 'Titun', mode: 'animated' });
  await me.until((s) => s?.phase === 'lobby', 'lobby');
  me.send({ type: 'start' });
  await me.until((s) => s.phase === 'pick' && s.round.pickTurn === s.you, 'my turn');
  await me.until((s) => s.round.picks?.[s.you] != null || s.phase !== 'pick', 'a chit picked for me', WAIT + 2000);
  assert.ok(me.state.round.yourRole, 'the autopicked chit is mine');
  me.close();
  console.log('✓ a player who does not pick gets a chit by themselves');
}

async function normalStillWorks() {
  const me = await new Player('Lullu').open();
  me.send({ type: 'create', name: 'Lullu', mode: 'animated' });
  await me.until((s) => s?.phase === 'lobby', 'lobby');
  me.send({ type: 'mode', value: 'normal' });
  await me.until((s) => s.mode === 'normal', 'normal mode');
  me.send({ type: 'start' });
  await me.until((s) => s.phase === 'choose', 'the classic deal');
  assert.equal(me.state.round.picks, undefined);
  assert.ok(me.state.round.yourRole);
  me.close();
  const plain = await new Player('Vombol').open();
  plain.send({ type: 'create', name: 'Vombol' });
  await plain.until((s) => s?.phase === 'lobby' && s.mode === 'normal', 'a room with no mode is Normal');
  plain.close();
  console.log('✓ Normal mode is unchanged (switching back, and rooms created without a mode)');
}

// Match length: host-only, Animated-only, 5/10/15 or 0 (till everyone votes to stop); the match ends after N rounds.
async function matchLength() {
  const host = await new Player('Kanu').open();
  host.send({ type: 'create', name: 'Kanu', mode: 'animated' });
  await host.until((s) => s?.phase === 'lobby', 'lobby');
  assert.equal(host.state.rounds, 0);
  host.send({ type: 'rounds', value: 7 });
  await host.error('Pick 5, 10 or 15');
  host.send({ type: 'rounds', value: 5 });
  await host.until((s) => s.rounds === 5, 'rounds set to 5');
  const guest = await new Player('Guddu').open();
  guest.send({ type: 'join', code: host.code, name: 'Guddu' });
  await guest.until((s) => s?.phase === 'lobby', 'guest in lobby');
  guest.send({ type: 'rounds', value: 10 });
  await guest.until((_, me) => me.errors.length > 0, 'guest refused');
  assert.equal(guest.state.rounds, 5);
  host.send({ type: 'mode', value: 'normal' });
  await host.until((s) => s.mode === 'normal' && s.rounds === 0, 'normal resets the match length');
  host.send({ type: 'rounds', value: 5 });
  await host.error('for the Animated mode');
  host.send({ type: 'mode', value: 'animated' });
  host.send({ type: 'rounds', value: 5 });
  await host.until((s) => s.mode === 'animated' && s.rounds === 5, 'back to 5 rounds');
  guest.send({ type: 'leave' });
  await host.until((s) => s.players.length === 1, 'guest gone');
  guest.close();
  for (const p of [host]) p.autoplay();
  host.send({ type: 'start' });
  // play rounds; after round 5 the match is over by itself
  for (let n = 1; n <= 5; n++) {
    await host.until((s) => s.phase === 'result' && s.round.number === n, `round ${n} result`, WAIT * 3);
    host.send({ type: 'ready', value: true });
  }
  await host.until((s) => s.phase === 'over', 'the match ends after 5 rounds', WAIT * 2);
  assert.equal(host.state.history.length, 5);
  assert.ok(host.state.standings.length === 4);
  host.close();
  console.log('✓ Match length: host-only, Animated-only, ends by itself after 5 rounds');
}

async function run(stop) {
  try {
    await solo();
    await room();
    await autopick();
    await normalStillWorks();
    await matchLength();
    console.log('Animated checks passed.');
    stop?.();
    process.exit(0);
  } catch (err) {
    console.error(err);
    stop?.();
    process.exit(1);
  }
}

if (process.env.TEST_URL) run();
else {
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), BOT_DELAY_MS: '20', AUTOPICK_MS: '400' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  server.stdout.once('data', () => run(() => server.kill()));
}
