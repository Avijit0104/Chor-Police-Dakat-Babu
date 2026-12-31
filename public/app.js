'use strict';

const ROLE = {
  babu: { name: 'Babu', icon: '👑', points: 1200 },
  police: { name: 'Police', icon: '👮', points: 900 },
  dakat: { name: 'Dakat', icon: '🗡️', points: 600 },
  chor: { name: 'Chor', icon: '🦹', points: 400 },
};

// How long the "shuffling the chits" screen shows before each round.
const SHUFFLE_MS = 800;

// Animated mode's kids, in the server's order (game.js KIDS, public/3d/js/shared/cast.js).
const KIDS = ['Avijit', 'Titun', 'Vombol', 'Lullu', 'Bisu', 'Kanu', 'Munu', 'Suvo', 'Guddu'];
const ANIM_PHASES = ['pick', 'choose', 'guess', 'result', 'over'];
const GUESS_S = 15; // Animated mode: the Police's thinking time on screen (a countdown for the fun of it; nothing happens at 0)
const stage3d = document.getElementById('stage3d');
const tags3d = document.getElementById('tags3d');
const revealBox = document.getElementById('reveal3d');

const app = document.getElementById('app');
const banner = document.getElementById('banner');
const toastBox = document.getElementById('toast');

const S = {
  ws: null,
  online: false,
  retries: 0,
  retryTimer: null,
  outbox: [],
  session: loadSession(), // { code, token } of the seat we hold
  state: null, // latest view from the server
  screen: null,
  screenKey: null, // which screen or game phase is showing, to tell when it changes
  fresh: false, // true while drawing a screen for the first time: entry animations play
  seen: new Set(), // lobby seats already shown, so only newcomers slide in
  turnKey: null,
  peeking: false,
  shuffleUntil: 0, // time the shuffle screen ends
  replaced: false,
  open: {}, // which <details> sections are expanded, so re-renders keep them
  installPrompt: null,
  t3: null, // the 3D table (public/3d/table.js) once it has loaded
  t3State: 'idle', // idle, loading, ready or failed (no WebGL, or the files didn't load)
  pics: null, // little pictures of the nine kids for the lobby
  suspect: null, // Animated mode: the suspect the Police has tapped, before pressing Complete guess
  revealKey: null, // the round whose chit-opening card has been shown
  pickSent: null,
};

// ---------- storage (can throw in private mode, so every call is guarded) ----------

function storage(kind) {
  try {
    return window[kind];
  } catch {
    return null;
  }
}

// sessionStorage first so each tab keeps its own seat; localStorage so the seat
// survives the phone closing the browser.
function loadSession() {
  for (const kind of ['sessionStorage', 'localStorage']) {
    try {
      const s = JSON.parse(storage(kind)?.getItem('cpdb.session') ?? 'null');
      if (s?.code && s?.token) return s;
    } catch {}
  }
  return null;
}

function saveSession(s) {
  for (const kind of ['sessionStorage', 'localStorage']) {
    try {
      if (s) storage(kind).setItem('cpdb.session', JSON.stringify(s));
      else storage(kind).removeItem('cpdb.session');
    } catch {}
  }
}

// The Friend's Night hub passes the player's name as #name=… (the part after # never reaches a server).
// Remember it as this game's saved name, then tidy the address bar.
(function nameFromHub() {
  const m = /(?:^#|&)name=([^&]*)/.exec(location.hash);
  if (!m) return;
  let name = '';
  try { name = decodeURIComponent(m[1]).replace(/\s+/g, ' ').trim().slice(0, 16); } catch {}
  if (name) {
    try { localStorage.setItem('cpdb.name', name); } catch {}
  }
  history.replaceState(null, '', location.pathname + location.search);
})();

function savedName() {
  try {
    return localStorage.getItem('cpdb.name') ?? '';
  } catch {
    return '';
  }
}

// ---------- connection ----------

function connect() {
  clearTimeout(S.retryTimer);
  if (S.ws) return;
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  S.ws = ws;
  ws.onopen = () => {
    S.online = true;
    S.retries = 0;
    if (S.session) ws.send(JSON.stringify({ type: 'resume', ...S.session }));
    for (const msg of S.outbox.splice(0)) ws.send(JSON.stringify(msg));
    render();
  };
  ws.onmessage = (e) => {
    if (e.data === 'pong') return; // answer to our keep-alive ping
    receive(JSON.parse(e.data));
  };
  ws.onclose = () => {
    if (S.ws !== ws) return;
    S.ws = null;
    S.online = false;
    render();
    if (!S.replaced) S.retryTimer = setTimeout(connect, Math.min(1000 * 2 ** S.retries++, 8000));
  };
}

function send(msg) {
  if (S.ws?.readyState === WebSocket.OPEN) {
    S.ws.send(JSON.stringify(msg));
  } else {
    S.outbox.push(msg);
    connect();
  }
}

function receive(msg) {
  switch (msg.type) {
    case 'joined':
      S.session = { code: msg.code, token: msg.token };
      saveSession(S.session);
      history.replaceState(null, '', `/?room=${msg.code}`);
      break;
    case 'state':
      if (!S.session) return; // a late update for a room we just left
      {
        const before = S.state?.phase;
        const old = S.state;
        S.state = msg.state;
        animatedEvents(old, S.state);
        // A round just started (not a reload mid-round): shuffle the chits first.
        if (S.state.phase === 'choose' && (before === 'lobby' || before === 'result')) {
          S.shuffleUntil = Date.now() + SHUFFLE_MS;
          setTimeout(render, SHUFFLE_MS);
        }
      }
      nudgeIfMyTurn();
      break;
    case 'expired':
      leaveLocally();
      toast('That room has closed. Create or join a new one.');
      break;
    case 'left':
      leaveLocally();
      break;
    case 'replaced':
      S.replaced = true;
      S.state = null;
      break;
    case 'error':
      toast(msg.message);
      break;
  }
  render();
}

function leaveLocally() {
  S.session = null;
  S.state = null;
  saveSession(null);
  history.replaceState(null, '', '/');
}

function nudgeIfMyTurn() {
  const st = S.state;
  const r = st.round;
  const mine = Boolean(r) && ((st.phase === 'pick' && r.pickTurn === st.you) || (st.phase === 'choose' && r.babuId === st.you) || (st.phase === 'guess' && r.policeId === st.you));
  const key = mine ? `${st.phase}:${r.number}:${Object.keys(r.picks ?? {}).length}` : null;
  // Chrome only allows vibrating after the player has tapped the page once.
  if (key && key !== S.turnKey && navigator.userActivation?.hasBeenActive !== false) {
    try {
      navigator.vibrate?.(200);
    } catch {}
  }
  S.turnKey = key;
  document.title = mine ? 'Your turn · CPDB' : 'CPDB';
}

// ---------- rendering ----------

function render() {
  const inRoom = Boolean(S.session || S.state);
  banner.hidden = S.online || !inRoom || S.replaced;
  app.classList.toggle('offline', !S.online && inRoom && !S.replaced);
  const st = S.state;
  if (st?.mode === 'animated' && !S.replaced) load3D();
  const anim = Boolean(st) && !S.replaced && st.mode === 'animated' && ANIM_PHASES.includes(st.phase) && S.t3State !== 'failed';
  const live = anim && S.t3State === 'ready';
  document.body.classList.toggle('anim', anim);
  if (S.t3) {
    S.t3.show(live);
    if (live) S.t3.update(st, { suspect: S.suspect });
  }
  if (!live && !revealBox.hidden) revealBox.hidden = true;
  if (live && st.phase === 'result') flyPointsSoon(st);
  if (S.replaced) show('replaced', replacedScreen);
  else if (!st) S.session ? show('loading', loadingScreen) : showHome();
  else if (st.phase === 'lobby') show('lobby', () => lobbyScreen(st), `lobby:${st.code}`);
  else if (st.phase === 'over' && !live) show('over', () => overScreen(st), `over:${st.code}:${st.history.length}`);
  else if (anim) live ? show('anim', () => animScreen(st), `anim:${st.phase}:${st.round.number}`) : show('anim-load', () => tableLoading(st));
  else if (st.phase === 'choose' && Date.now() < S.shuffleUntil) show('shuffle', () => shuffleScreen(st), `shuffle:${st.round.number}`);
  else show('game', () => gameScreen(st), `${st.phase}:${st.round.number}`);
  keepAwake();
  if (live && st.phase === 'over') requestAnimationFrame(fitPodium);
}

// Every update redraws the screen, so entry animations only run when the screen
// (or the game phase) is new: #app gets the "fresh" class just for that draw.
function show(name, build, key = name) {
  S.fresh = key !== S.screenKey;
  S.screenKey = key;
  app.innerHTML = build();
  app.classList.toggle('fresh', S.fresh);
  S.screen = name;
  if (S.fresh && name === 'game' && S.state.phase === 'result') setTimeout(countUp, 350);
}

// The home screen has text boxes, so it is drawn once and then left alone.
function showHome() {
  if (S.screen !== 'home') show('home', homeScreen);
  document.getElementById('install').hidden = !S.installPrompt;
}

const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// On the result screen, totals tick up from last round's score to the new one.
function countUp() {
  if (calm()) return;
  for (const el of app.querySelectorAll('[data-from]')) {
    const from = Number(el.dataset.from);
    const to = Number(el.textContent);
    if (from === to) continue;
    const start = performance.now();
    const step = (now) => {
      if (!el.isConnected) return;
      const k = Math.min(1, (now - start) / 900);
      el.textContent = Math.round(from + (to - from) * (1 - (1 - k) ** 3));
      if (k < 1) requestAnimationFrame(step);
    };
    el.textContent = from;
    requestAnimationFrame(step);
  }
}

function esc(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function nameOf(st, id) {
  const p = st.players.find((x) => x.id === id) ?? st.standings?.find((x) => x.id === id);
  return esc(p?.name ?? 'Someone');
}

function initial(name) {
  return esc((Array.from(name)[0] ?? '?').toUpperCase());
}

const avatar = (p) => `<span class="avatar">${p.bot ? '🤖' : initial(p.name)}</span>`;

const dots = () => '<span class="dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>';

const badge = (role) => `<span class="badge ${role}">${ROLE[role].icon} ${ROLE[role].name}</span>`;

function details(key, title, body, openByDefault = false) {
  return `<details data-key="${key}"${S.open[key] ?? openByDefault ? ' open' : ''}><summary>${title}</summary>${body}</details>`;
}

function topbar(title, st) {
  return `
  <header class="topbar">
    <button class="link" data-action="leave">✕ Leave</button>
    <span class="title">${title}</span>
    <span class="code-pill">${esc(st.code)}</span>
  </header>`;
}

function homeScreen() {
  const code = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  return `
  <main class="screen home">
    <header class="brand">
      <div class="floaters" aria-hidden="true"><span>👑</span><span>👮</span><span>🗡️</span><span>🦹</span></div>
      <div class="tiles" aria-hidden="true">${['chor', 'police', 'dakat', 'babu'].map((r, i) => `<span class="${r}" style="--i:${i}">${r[0].toUpperCase()}</span>`).join('')}</div>
      <h1 class="logo">CPDB</h1>
      <p class="tagline"><span class="chor">Chor</span> · <span class="police">Police</span> · <span class="dakat">Dakat</span> · <span class="babu">Babu</span></p>
    </header>
    <section class="panel">
      <label class="field">Your name
        <input id="name" maxlength="16" autocomplete="nickname" enterkeyhint="go" placeholder="Type your name" value="${esc(savedName())}">
      </label>
      <div class="mode-pick" role="group" aria-label="Game style">
        <span class="eyebrow">Game style</span>
        ${['animated', 'normal'].map((m) => `<button class="btn small${savedMode() === m ? ' on' : ''}" data-action="homeMode" data-value="${m}" aria-pressed="${savedMode() === m}">${MODE_LABEL[m]}</button>`).join('')}
      </div>
      <button class="btn big${code ? '' : ' primary'}" data-action="create">Create a room</button>
      <div class="divider">or join a friend</div>
      <div class="join-row">
        <input id="code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" placeholder="CODE" aria-label="Room code" value="${code}">
        <button class="btn${code ? ' primary' : ''}" data-action="join">Join</button>
      </div>
    </section>
    <button class="btn ghost" id="install" data-action="install" hidden>📲 Install CPDB on this phone</button>
    ${rules()}
  </main>`;
}

function loadingScreen() {
  return `
  <main class="screen">
    <section class="panel center">
      <p class="eyebrow">Room ${esc(S.session.code)}</p>
      <h2>Rejoining${dots()}</h2>
      <button class="link" data-action="forget">Go to the start screen</button>
    </section>
  </main>`;
}

function replacedScreen() {
  return `
  <main class="screen">
    <section class="panel center">
      <h2>This game is open somewhere else</h2>
      <p class="hint">Your seat was opened on another tab or phone.</p>
      <button class="btn primary big" data-action="playHere">Play here instead</button>
    </section>
  </main>`;
}

function lobbyScreen(st) {
  const isHost = st.hostId === st.you;
  const missing = 4 - st.players.length;
  const away = st.players.find((p) => !p.connected);
  const bots = `${missing} bot${missing > 1 ? 's' : ''}`;
  let footer;
  if (away) footer = `<p class="hint">Waiting for ${esc(away.name)} to come back${dots()}</p>`;
  else if (isHost && missing) footer = `<p class="hint">Wait for friends, or start now and ${bots} will play the empty seat${missing > 1 ? 's' : ''}.</p>`;
  else if (isHost) footer = '<p class="hint">Everyone is here!</p>';
  else footer = `<p class="hint">Waiting for ${nameOf(st, st.hostId)} to start${dots()}</p>`;
  const label = missing ? `Start with ${bots} 🤖` : 'Start game';
  if (isHost) footer += `<button class="btn primary big" data-action="start"${away ? ' disabled' : ''}>${label}</button>`;
  const seats = [0, 1, 2, 3].map((i) => seat(st, st.players[i], isHost, i)).join('');
  const letters = Array.from(st.code, (c, i) => `<span style="--i:${i}">${esc(c)}</span>`).join('');
  return `
  <main class="screen lobby">
    ${topbar('Lobby', st)}
    <section class="panel center code-card">
      <p class="eyebrow">Room code</p>
      <p class="room-code" aria-label="${esc(st.code)}">${letters}</p>
      <p class="hint">Friends tap Join and type this code.</p>
      <button class="btn" data-action="share">Share invite link</button>
      ${openSwitch(st, isHost)}
    </section>
    ${modeSwitch(st, isHost)}
    ${kidPicker(st)}
    <ul class="seats">${seats}</ul>
    <footer class="dock">${footer}</footer>
    ${rules()}
  </main>`;
}

// "Let anyone join": only the host can switch it (off for every new room); while it is on, the room is
// listed on the Friend's Night hub and everyone else sees a badge.
function openSwitch(st, isHost) {
  if (isHost) {
    return `
      <label class="open-switch">
        <input type="checkbox" data-action="open"${st.open ? ' checked' : ''}>
        <span><b>🌍 Let anyone join</b><small>Shows this room on Friends Night</small></span>
      </label>`;
  }
  return st.open ? '<span class="tag open-badge">🌍 Open to anyone</span>' : '';
}

function seat(st, p, isHost, i) {
  if (!p) return `<li class="seat empty" style="--i:${i}"><span class="avatar">?</span><span class="who">Empty seat · a bot plays if nobody joins</span></li>`;
  const tags = [];
  if (p.id === st.you) tags.push('<span class="you">you</span>');
  if (p.id === st.hostId) tags.push('<span class="tag">host</span>');
  if (!p.connected) tags.push('<span class="tag off">offline</span>');
  const remove = isHost && !p.connected ? `<button class="btn small" data-action="kick" data-id="${p.id}">Remove</button>` : '';
  // Someone who just joined slides in; on a fresh lobby every seat does anyway.
  const seenKey = `${st.code}:${p.id}`;
  const isNew = !S.fresh && !S.seen.has(seenKey);
  S.seen.add(seenKey);
  return `
  <li class="seat${p.id === st.you ? ' me' : ''}${p.connected ? '' : ' away'}${isNew ? ' new' : ''}" style="--i:${i}">
    ${st.mode === 'animated' && p.kid != null ? `<span class="avatar kid-av">${kidFace(p.kid)}</span>` : avatar(p)}
    <span class="who"><span class="name">${esc(p.name)}</span>${tags.join('')}</span>
    ${remove}
  </li>`;
}

// Four face-down chits swapping places while the server's deal is "decided".
function shuffleScreen(st) {
  const chits = ['chor', 'police', 'dakat', 'babu'].map((role, i) => `<span class="${role}" style="--i:${i}">?</span>`).join('');
  return `
  <main class="screen game">
    ${topbar(`Round ${st.round.number}`, st)}
    <section class="stage shuffle">
      <div class="deck" aria-hidden="true">${chits}</div>
      <h2>Shuffling the chits${dots()}</h2>
      <p>Everyone gets a new role.</p>
    </section>
  </main>`;
}

function gameScreen(st) {
  const r = st.round;
  const turn = (st.phase === 'pick' && st.you === r.pickTurn) || (st.phase === 'choose' && st.you === r.babuId) || (st.phase === 'guess' && st.you === r.policeId);
  const mood = st.phase === 'result' ? (r.correct ? ' caught' : ' missed') : '';
  return `
  <main class="screen game ${st.phase}">
    ${topbar(`Round ${r.number}`, st)}
    <ul class="board">${st.players.map((p, i) => boardRow(st, p, i)).join('')}</ul>
    <section class="stage ${st.phase}${turn ? ' your-turn' : ''}${mood}">${stage(st)}</section>
    ${st.phase === 'result' ? '' : myChit(st)}
    <footer class="dock">${stopButton(st)}</footer>
    ${scoreSheet(st)}
    ${rules()}
  </main>`;
}

function boardRow(st, p, i) {
  const r = st.round;
  const revealed = st.phase === 'result';
  // Babu and Police are public; Chor and Dakat show as "?" until the round ends,
  // even on your own row, so nobody can read your role off your screen.
  const role = revealed ? r.roles[p.id] : p.id === r.babuId ? 'babu' : p.id === r.policeId ? 'police' : null;
  // Whoever has to move right now glows.
  const acting = (st.phase === 'pick' && p.id === r.pickTurn) || (st.phase === 'choose' && p.id === r.babuId) || (st.phase === 'guess' && p.id === r.policeId);
  const wanted = revealed && Object.keys(r.roles).find((id) => r.roles[id] === r.target);
  const tags = [];
  if (p.id === st.you) tags.push('<span class="you">you</span>');
  if (!p.connected) tags.push('<span class="tag off">offline</span>');
  if (acting) tags.push(`<span class="tag acting">${{ pick: 'picking', choose: 'choosing', guess: 'investigating' }[st.phase]}</span>`);
  if (revealed && p.ready) tags.push('<span class="mark" title="Ready">✓</span>');
  if (p.stopVote) tags.push('<span class="mark stop" title="Voted to stop">✋</span>');
  const pts = revealed ? r.points[p.id] : null;
  const cls = [
    'row',
    role && `role-${role}`,
    p.id === st.you && 'me',
    !p.connected && 'away',
    acting && 'acting',
    revealed && r.correct && p.id === wanted && 'caught',
    revealed && p.id === r.policeId && (r.correct ? 'hero' : 'fail'),
  ].filter(Boolean).join(' ');
  return `
  <li class="${cls}" style="--i:${i}">
    ${avatar(p)}
    <span class="who"><span class="name">${esc(p.name)}</span>${tags.join('')}</span>
    ${role ? badge(role) : '<span class="badge">?</span>'}
    <span class="score">${pts === null ? '' : `<span class="delta${pts < 0 ? ' neg' : ''}">${pts > 0 ? '+' : ''}${pts}</span>`}<b class="total"${revealed ? ` data-from="${p.total - pts}"` : ''}>${p.total}</b></span>
  </li>`;
}

function stage(st) {
  const r = st.round;
  const babu = nameOf(st, r.babuId);
  const police = nameOf(st, r.policeId);

  if (st.phase === 'pick') {
    if (r.pickTurn === st.you) {
      return `
        <p class="eyebrow">Your turn</p>
        <h2>Pick a chit 🤞</h2>
        <div class="choices pick-chits">${freeChits(r).map((i) => `<button class="btn chit-btn" data-action="pick" data-chit="${i}">🧾 ${i + 1}</button>`).join('')}</div>`;
    }
    return `
      <p class="eyebrow">Round ${r.number}</p>
      <h2>${nameOf(st, r.pickTurn)} is picking a chit${dots()}</h2>
      <p>${r.picks[st.you] != null ? 'You have your chit.' : 'Wait for your turn to pick.'}</p>`;
  }

  if (st.phase === 'choose') {
    if (st.you === r.babuId) {
      const option = (role) => `
        <button class="btn role-btn ${role}" data-action="choose" data-target="${role}">
          <span class="icon">${ROLE[role].icon}</span>${ROLE[role].name}<small>${ROLE[role].points} pts</small>
        </button>`;
      return `
        <p class="eyebrow">You're the Babu</p>
        <h2>👑 1200 points are yours!</h2>
        <p>Who should <b>${police}</b> (Police) find?</p>
        <div class="choices">${option('chor')}${option('dakat')}</div>`;
    }
    if (st.you === r.policeId) {
      return `
        <p class="eyebrow">You're the Police 👮</p>
        <h2>👑 ${babu} is choosing${dots()}</h2>
        <p>Chor or Dakat? Get ready to find them.</p>`;
    }
    return `
      <p class="eyebrow">Round ${r.number}</p>
      <h2>👑 ${babu} is the Babu</h2>
      <p>Choosing who <b>${police}</b> (Police) must find${dots()}</p>`;
  }

  if (st.phase === 'guess') {
    const target = ROLE[r.target];
    const suspects = st.players.filter((p) => p.id !== r.babuId && p.id !== r.policeId);
    const head = `<p class="announce">Babu selected <span class="${r.target}">${target.icon} ${target.name}</span></p>`;
    if (st.you === r.policeId) {
      return `${head}
        <h2>🔍 Investigate: who is the ${target.name}?</h2>
        <div class="choices">${suspects.map((p) => `<button class="btn suspect" data-action="guess" data-id="${p.id}">${esc(p.name)}</button>`).join('')}</div>
        <p class="hint">Right guess: you get +900. Wrong guess: you get -900.</p>`;
    }
    // Everyone else watches the Police investigate the two hidden players.
    const chip = (p) => `<span class="suspect-chip">${p.id === st.you ? 'You' : esc(p.name)}</span>`;
    return `${head}
      <div class="magnifier" aria-hidden="true">🔍</div>
      <h2>👮 ${police} is investigating${dots()}</h2>
      <div class="suspects">${chip(suspects[0])}<span class="or">or</span>${chip(suspects[1])}</div>
      <p>Who is the ${target.name}?</p>`;
  }

  const res = resultText(st);
  const me = st.players.find((p) => p.id === st.you);
  const waiting = st.players.filter((p) => !p.ready).map((p) => esc(p.name));
  return `
    ${r.correct ? '<div class="siren" aria-hidden="true"><i></i><i></i></div>' : ''}
    <p class="eyebrow">Babu wanted the ${ROLE[r.target].name}</p>
    <h2 class="${res.cls}">${res.head}</h2>
    <p>${res.text}</p>
    <button class="btn big${me.ready ? '' : ' primary'}" data-action="ready" data-value="${!me.ready}">${me.ready ? 'Ready ✓ · tap to undo' : 'Next round ▶'}</button>
    <p class="hint">${waiting.length ? `Waiting for ${waiting.join(', ')}` : ''}</p>`;
}

function resultText(st) {
  const r = st.round;
  const target = ROLE[r.target];
  const other = ROLE[r.target === 'chor' ? 'dakat' : 'chor'];
  const police = nameOf(st, r.policeId);
  const wanted = nameOf(st, Object.keys(r.roles).find((id) => r.roles[id] === r.target));
  if (r.correct) {
    return { head: '🚨 Caught!', cls: 'good', text: `${police} found the ${target.name}. <b>${wanted}</b> loses ${ROLE[r.target].points} this round.` };
  }
  return {
    head: '💨 Wrong guess!',
    cls: 'bad',
    text: `${police} picked <b>${nameOf(st, r.guessId)}</b>, who was the ${other.name}. The ${target.name} was <b>${wanted}</b>. Police loses 900.`,
  };
}

function myChit(st) {
  const r = st.round;
  const role = r.yourRole;
  // Babu and Police are public once everyone has a chit; in Animated mode's picking they're still secret.
  const secret = role === 'chor' || role === 'dakat' || (st.phase === 'pick' && role);
  if (!secret) return '';
  let note = `${ROLE[role].points} points, but -${ROLE[role].points} if the Police catches you`;
  if (role === 'babu') note = '1200 points are yours!';
  if (role === 'police') note = 'Find the one the Babu names';
  if (st.phase === 'guess') {
    note = r.target === role ? 'The Police is hunting you. Poker face! 😐' : `You're safe this round: ${ROLE[role].points} points`;
  }
  return `
  <section class="chit ${role}${S.peeking ? ' peeking' : ''}" data-peek>
    <div class="chit-inner">
      <div class="chit-cover"><span class="seal">🤫</span>Your secret chit<small>Press and hold to peek</small></div>
      <div class="chit-face"><span class="icon">${ROLE[role].icon}</span><b>${ROLE[role].name}</b><small>${note}</small></div>
    </div>
  </section>`;
}

function stopButton(st) {
  const me = st.players.find((p) => p.id === st.you);
  // Bots don't vote; the people playing decide when to stop.
  const people = st.players.filter((p) => !p.bot).length;
  const votes = st.players.filter((p) => p.stopVote).length;
  const note = votes === people ? '<p class="hint">Everyone voted to stop. The game ends after this round.</p>' : '';
  const label = me.stopVote ? `✋ You voted to stop (${votes}/${people}) · tap to undo` : `✋ Vote to stop the game (${votes}/${people})`;
  return `${note}<button class="btn ghost${me.stopVote ? ' on' : ''}" data-action="stop" data-value="${!me.stopVote}">${label}</button>`;
}

function scoreSheet(st, openByDefault = false) {
  if (!st.history.length) return '';
  const people = st.standings ?? st.players;
  const rows = st.history
    .slice()
    .reverse()
    .map((h) => `<tr><td>R${h.number}</td>${people.map((p) => `<td><span class="ri">${ROLE[h.roles[p.id]].icon}</span>${h.points[p.id]}</td>`).join('')}</tr>`)
    .join('');
  const n = st.history.length;
  return details('sheet', `Score sheet · ${n} round${n > 1 ? 's' : ''}`, scoreTable(st, people, rows), openByDefault);
}
function scoreTable(st, people = st.standings ?? st.players, rows = null) {
  rows ??= st.history.slice().reverse()
    .map((h) => `<tr><td>R${h.number}</td>${people.map((p) => `<td><span class="ri">${ROLE[h.roles[p.id]].icon}</span>${h.points[p.id]}</td>`).join('')}</tr>`).join('');
  return `
    <table>
      <thead><tr><th></th>${people.map((p) => `<th>${esc(p.name)}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><th>Total</th>${people.map((p) => `<th>${p.total}</th>`).join('')}</tr></tfoot>
    </table>`;
}

function overScreen(st) {
  const ranked = st.standings;
  const best = ranked[0].total;
  const winners = ranked.filter((p) => p.total === best);
  const isHost = st.hostId === st.you;
  const medals = ['🥇', '🥈', '🥉'];
  const list = ranked
    .map((p, i) => {
      const rank = ranked.filter((q) => q.total > p.total).length;
      const cls = [rank === 0 && 'first', p.id === st.you && 'me'].filter(Boolean).join(' ');
      return `<li class="${cls}" style="--i:${i}"><span class="medal">${medals[rank] ?? rank + 1}</span><span class="name">${esc(p.name)}</span><span class="score">${p.total}</span></li>`;
    })
    .join('');
  const rounds = st.history.length;
  const res = resultText(st);
  const iWon = winners.length === 1 && winners[0].id === st.you;
  const headline = winners.length > 1 ? "It's a tie!" : iWon ? 'You win! 🎉' : `${esc(winners[0].name)} wins!`;
  const summary = winners.length > 1 ? `${winners.map((w) => esc(w.name)).join(' & ')} share the top spot with ${best}` : `${best} points`;
  return `
  <main class="screen over">
    ${S.fresh ? confetti() : ''}
    ${topbar('Game over', st)}
    <section class="panel center trophy">
      <div class="big-icon"><span class="rays" aria-hidden="true"></span>🏆</div>
      <h2>${headline}</h2>
      <p>${summary} after ${rounds} round${rounds > 1 ? 's' : ''}</p>
    </section>
    <ol class="standings">${list}</ol>
    <section class="panel last-round">
      <p class="eyebrow">Last round</p>
      <p><b class="${res.cls}">${res.head}</b> ${res.text}</p>
    </section>
    <footer class="dock">${
      isHost ? '<button class="btn primary big" data-action="restart">Play again</button>' : `<p class="hint">Waiting for ${nameOf(st, st.hostId)} to start a new game${dots()}</p>`
    }</footer>
    ${scoreSheet(st, true)}
  </main>`;
}

// Paper pieces in the four role colours, raining down once when the game ends.
function confetti() {
  const colors = ['--babu', '--police', '--dakat', '--chor', '--good'];
  const pieces = Array.from({ length: 48 }, (_, i) => {
    const r = (n) => (Math.random() * n).toFixed(2);
    return `<i style="--x:${r(100)}%;--d:${r(0.9)}s;--t:${(2.4 + Math.random() * 1.8).toFixed(2)}s;--r:${r(360)}deg;--s:${(Math.random() * 80 - 40).toFixed(0)}px;--c:var(${colors[i % colors.length]})"></i>`;
  }).join('');
  return `<div class="confetti" aria-hidden="true">${pieces}</div>`;
}

function rules() {
  return details('rules', 'How to play', `
    <ol>
      <li>4 players. Fewer than 4 of you? Bots 🤖 fill the empty seats.</li>
      <li>Every round each player gets a random chit: 👑 Babu 1200 · 👮 Police 900 · 🗡️ Dakat 600 · 🦹 Chor 400.</li>
      <li>Everyone sees who is Babu and who is Police. Chor and Dakat stay secret.</li>
      <li>The Babu gets 1200 for free and picks who the Police must find: the Chor or the Dakat.</li>
      <li>The Police guesses which of the two hidden players has that chit.</li>
      <li>Right guess: Police gets +900, the caught player loses their chit's points (Chor -400, Dakat -600), the other keeps theirs.</li>
      <li>Wrong guess: Police gets -900, Chor and Dakat both keep their points.</li>
      <li>Play as many rounds as you like. When all the players (not the bots) vote to stop, the highest total wins.</li>
    </ol>`);
}

function toast(text, ms = 3000) {
  toastBox.textContent = text;
  toastBox.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => toastBox.classList.remove('show'), ms);
}

// ---------- Animated mode (the 3D table) ----------

const MODE_LABEL = { animated: '🎬 Animated 3D', normal: '🃏 Normal' };

// The game style picked on the start screen (Animated unless they picked Normal before).
function savedMode() {
  try {
    return localStorage.getItem('cpdb.mode') === 'normal' ? 'normal' : 'animated';
  } catch {
    return 'animated';
  }
}

function webglOK() {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

// Loads the 3D table once, as soon as a room is in Animated mode (in the lobby, so it is ready by the first
// round). If this phone has no WebGL or the files don't load, the game carries on with the classic screens.
function load3D() {
  if (S.t3State !== 'idle') return;
  if (!webglOK()) {
    S.t3State = 'failed';
    return;
  }
  S.t3State = 'loading';
  import('/3d/table.js')
    .then(async (m) => {
      await m.init(stage3d, tags3d, {
        onChit: (i) => pickChit(i),
        // tapping your own chit on the table shows it again
        onPeek: () => S.state?.round?.yourRole && showReveal(S.state.round.yourRole, 2200),
        onSuspect: (id) => {
          S.suspect = id;
          render();
        },
        onChange: () => render(),
        onProgress: (f) => {
          const bar = document.getElementById('load3d');
          if (bar) bar.style.width = `${Math.round(f * 100)}%`;
        },
      });
      S.t3 = m;
      S.t3State = 'ready';
      render();
      // the kids' pictures for the lobby, once their textures have had time to load
      Promise.resolve()
        .then(() => m.portraits())
        .then((p) => {
          S.pics = p;
          render();
        })
        .catch(() => {});
    })
    .catch((err) => {
      console.error(err);
      S.t3State = 'failed';
      toast('The 3D table could not load on this phone, so this game uses the classic screens.', 5000);
      render();
    });
}

// Things that happen once when a new state arrives: the Police's tapped suspect is forgotten between
// rounds, and your chit opens on screen right after you pick it (not again after a reload).
function animatedEvents(old, st) {
  const r = st.round;
  if (!r || st.phase !== 'guess' || old?.round?.number !== r.number) S.suspect = null;
  if (st.mode !== 'animated' || !r?.picks) return;
  const key = `${st.code}:${r.number}`;
  if (r.picks[st.you] == null || !r.yourRole || S.revealKey === key) return;
  const fresh = old?.round?.number === r.number && old.round.picks?.[st.you] == null;
  S.revealKey = key;
  if (fresh && S.t3State === 'ready') setTimeout(() => showReveal(r.yourRole), 900);
}

// A big paper chit unfolds in the middle of the screen with your role on it, then goes away.
function showReveal(role, ms = 1300) {
  if (!document.body.classList.contains('anim')) return;
  const r = ROLE[role];
  const note = role === 'babu' ? '1200 points are yours!' : role === 'police' ? 'Wait for the Babu, then find the thief' : 'Keep it secret! 🤫';
  revealBox.innerHTML = `<div class="reveal-chit ${role}"><span class="icon">${r.icon}</span><b>${r.name}</b><small>${r.points} points</small><p>${note}</p></div>`;
  revealBox.hidden = false;
  clearTimeout(showReveal.timer);
  showReveal.timer = setTimeout(() => (revealBox.hidden = true), ms);
}
revealBox.addEventListener('click', () => (revealBox.hidden = true));

function freeChits(r) {
  const taken = new Set(Object.values(r.picks ?? {}));
  return [0, 1, 2, 3].filter((i) => !taken.has(i));
}

function pickChit(i) {
  const st = S.state;
  const r = st?.round;
  if (st?.phase !== 'pick' || r.pickTurn !== st.you || !freeChits(r).includes(i)) return;
  if (S.t3?.shuffling()) return;
  const key = `${st.code}:${r.number}`;
  if (S.pickSent === key) return;
  S.pickSent = key;
  send({ type: 'pick', chit: i });
}

const roundsLabel = (n) => (n ? `${n} rounds` : 'Till we vote');
function modeSwitch(st, isHost) {
  const mode = st.mode === 'animated' ? 'animated' : 'normal';
  const rounds = st.rounds || 0;
  if (!isHost) return `<p class="hint mode-note">Game style: <b>${MODE_LABEL[mode]}</b>${mode === 'animated' ? ` · Match: <b>${roundsLabel(rounds)}</b>` : ''}</p>`;
  // Animated mode: the match lasts 5, 10 or 15 rounds, or until everyone votes to stop
  const length = mode !== 'animated' ? '' : `
    <div class="mode-pick rounds-pick" role="group" aria-label="Match length">
      <span class="eyebrow">Match length</span>
      ${[5, 10, 15, 0].map((n) => `<button class="btn small${rounds === n ? ' on' : ''}" data-action="rounds" data-value="${n}" aria-pressed="${rounds === n}">${n || 'Till we vote'}</button>`).join('')}
    </div>`;
  return `
    <div class="mode-pick" role="group" aria-label="Game style">
      <span class="eyebrow">Game style</span>
      ${['animated', 'normal'].map((m) => `<button class="btn small${mode === m ? ' on' : ''}" data-action="mode" data-value="${m}" aria-pressed="${mode === m}">${MODE_LABEL[m]}</button>`).join('')}
    </div>${length}`;
}

function kidFace(i) {
  return S.pics?.[i] ? `<img src="${S.pics[i]}" alt="">` : `<span class="kid-dot k${i}">${KIDS[i][0]}</span>`;
}

// Animated mode: everyone picks one of the nine kids. A kid someone else has is greyed out.
function kidPicker(st) {
  if (st.mode !== 'animated') return '';
  const me = st.players.find((p) => p.id === st.you);
  const cells = KIDS.map((name, i) => {
    const who = st.players.find((p) => p.kid === i);
    const mine = who?.id === st.you;
    const taken = who && !mine;
    return `<button class="kid${mine ? ' mine' : ''}${taken ? ' taken' : ''}" data-action="kid" data-value="${i}"${taken ? ' disabled' : ''} aria-pressed="${mine}">
      ${kidFace(i)}<b>${name}</b>${taken ? `<small>${esc(who.name)}</small>` : ''}</button>`;
  }).join('');
  const hint = me.kid == null ? 'Tap a kid to play as them. Anyone without a kid gets a free one at the start.' : `You're ${KIDS[me.kid]} at the table.`;
  const loading = S.t3State === 'loading' ? `<p class="hint">Setting up the 3D table${dots()}</p>` : S.t3State === 'failed' ? '<p class="hint">This phone can\'t show the 3D table, so you\'ll see the classic screens.</p>' : '';
  return `
    <section class="panel kids">
      <p class="eyebrow">Pick your kid</p>
      <div class="kid-grid">${cells}</div>
      <p class="hint">${hint}</p>
      ${loading}
    </section>`;
}

function tableLoading(st) {
  return `
  <main class="screen">
    ${topbar(`Round ${st.round.number}`, st)}
    <section class="panel center">
      <h2>Setting the table${dots()}</h2>
      <div class="loadbar"><i id="load3d"></i></div>
      <p class="hint">The kids are taking their seats.</p>
    </section>
  </main>`;
}

// The screen over the 3D table: a slim bar at the top and one card at the bottom that says what's
// happening and holds the buttons for whoever has to act.
function animScreen(st) {
  const r = st.round;
  const turn = (st.phase === 'pick' && r.pickTurn === st.you && !S.t3.shuffling()) || (st.phase === 'choose' && r.babuId === st.you) || (st.phase === 'guess' && r.policeId === st.you);
  const mood = st.phase === 'result' ? (r.correct ? ' caught' : ' missed') : '';
  const corner = st.phase === 'result' || st.phase === 'over' ? '' : myChit(st);
  const title = st.phase === 'over' ? 'Game over' : st.rounds ? `Round ${r.number} of ${st.rounds}` : `Round ${r.number}`;
  return `
  <main class="anim-hud ${st.phase}">
    <header class="topbar hud-bar">
      <button class="link" data-action="leave">✕ Leave</button>
      <span class="title">${title}</span>
      <span class="hud-right"><button class="btn small icon-btn" data-action="fullscreen" aria-label="Full screen">⛶</button><span class="code-pill">${esc(st.code)}</span></span>
    </header>
    ${corner ? `<div class="corner-chit">${corner}</div>` : ''}
    <section class="prompt${turn ? ' your-turn' : ''}${mood}">${animPrompt(st)}</section>
  </main>`;
}

function animPrompt(st) {
  const r = st.round;
  const babu = nameOf(st, r.babuId);
  const police = nameOf(st, r.policeId);
  const you = (id) => (id === st.you ? 'You' : nameOf(st, id));
  const stop = `<details class="hud-more" data-key="hudmore"${S.open.hudmore ? ' open' : ''}><summary>More</summary>${stopButton(st)}${scoreSheet(st)}</details>`;

  if (st.phase === 'over') return podiumPrompt(st);

  if (st.phase === 'pick') {
    if (S.t3.shuffling()) return `<h2>Mixing the chits${dots()}</h2><p>Watch the hands! Everyone picks one by one.</p>`;
    if (r.pickTurn === st.you) {
      return `<p class="eyebrow">Your turn</p><h2>Tap a chit to pick it 🤞</h2>
        <div class="chit-row">${freeChits(r).map((i) => `<button class="btn small" data-action="pick" data-chit="${i}">Chit ${i + 1}</button>`).join('')}</div>`;
    }
    const mine = r.picks[st.you] != null;
    return `<h2>${nameOf(st, r.pickTurn)} is picking a chit${dots()}</h2><p>${mine ? 'Your chit is on the table. Tap it to peek.' : 'Your turn is coming.'}</p>${stop}`;
  }

  if (st.phase === 'choose') {
    if (r.babuId === st.you) {
      const option = (role) => `<button class="btn role-btn ${role}" data-action="choose" data-target="${role}"><span class="icon">${ROLE[role].icon}</span>Find ${ROLE[role].name}</button>`;
      return `<p class="eyebrow">You're the Babu 👑 1200 points!</p><h2>Who should ${police} find?</h2>
        <div class="choices">${option('chor')}${option('dakat')}</div>`;
    }
    if (r.policeId === st.you) return `<p class="eyebrow">You're the Police 👮</p><h2>Wait for the Babu's order${dots()}</h2><p>${babu} is deciding: Chor or Dakat?</p>${stop}`;
    return `<h2>👑 ${babu} is the Babu</h2><p>Choosing who ${police} (Police) must find${dots()}</p>${stop}`;
  }

  if (st.phase === 'guess') {
    const target = ROLE[r.target];
    const suspects = st.players.filter((p) => p.id !== r.babuId && p.id !== r.policeId);
    const key = `${st.code}:${r.number}`;
    // the countdown starts once the Babu has called out the order
    if (S.clock?.key !== key) S.clock = { key, until: Date.now() + 1700 + GUESS_S * 1000 };
    const clock = `<span class="countdown" data-until="${S.clock.until}" data-up="${r.policeId === st.you ? "Time's up! Decide!" : "Time's up, Police!"}">${GUESS_S}</span>`;
    const head = `<p class="announce">${clock}Babu: "Find the <span class="${r.target}">${target.icon} ${target.name}</span>!"</p>`;
    if (r.policeId === st.you) {
      const chosen = S.suspect && suspects.some((p) => p.id === S.suspect);
      return `${head}<h2>${chosen ? `${esc(nameOf(st, S.suspect))}? Tap the other kid to change` : `Tap the kid you think is the ${target.name}`}</h2>
        <button class="btn primary big" data-action="accuse"${chosen ? '' : ' disabled'}>${chosen ? `Complete guess: ${nameOf(st, S.suspect)}` : 'Complete guess'}</button>
        <p class="hint">Right: +900. Wrong: -900.</p>`;
    }
    const hunted = r.yourRole === r.target;
    return `${head}<h2>👮 ${you(r.policeId)} is investigating${dots()}</h2>
      <p>${hunted ? 'The Police is hunting you. Poker face! 😐' : `${esc(suspects.map((p) => (p.id === st.you ? 'You' : p.name)).join(' or '))}: who is the ${target.name}?`}</p>${stop}`;
  }

  // result
  const res = resultText(st);
  const me = st.players.find((p) => p.id === st.you);
  const waiting = st.players.filter((p) => !p.ready).map((p) => esc(p.name));
  const flown = S.fly?.key === `${st.code}:${r.number}` ? S.fly.done : new Set();
  const rows = st.players.map((p) => {
    const pts = r.points[p.id];
    const landed = flown.has(p.id);
    return `<li data-id="${p.id}"${landed ? '' : ' class="pending"'}><span class="ri">${ROLE[r.roles[p.id]].icon}</span>${p.id === st.you ? 'You' : esc(p.name)}<span class="delta${pts < 0 ? ' neg' : ''}">${pts > 0 ? '+' : ''}${pts}</span><b>${landed ? p.total : p.total - pts}</b></li>`;
  }).join('');
  const last = st.rounds && r.number >= st.rounds;
  const next = last ? 'See the winner 🏆' : 'Next round ▶';
  return `
    <h2 class="${res.cls}">${res.head}</h2>
    <p>${res.text}</p>
    <ul class="mini-board">${rows}</ul>
    <button class="btn big${me.ready ? '' : ' primary'}" data-action="ready" data-value="${!me.ready}">${me.ready ? 'Ready ✓ · tap to undo' : next}</button>
    <p class="hint">${waiting.length ? `Waiting for ${waiting.join(', ')}` : ''}</p>
    ${stop}`;
}

// The end of the match: the top three stand on the podium in 3D, so this card stays small and leaves them in view.
function podiumPrompt(st) {
  const ranked = st.standings;
  const best = ranked[0].total;
  const winners = ranked.filter((p) => p.total === best);
  const medals = ['🥇', '🥈', '🥉'];
  const iWon = winners.length === 1 && winners[0].id === st.you;
  const headline = winners.length > 1 ? "It's a tie! 🏆" : iWon ? 'You win! 🏆' : `${esc(winners[0].name)} wins! 🏆`;
  const rounds = st.history.length;
  const list = ranked.map((p) => {
    const rank = ranked.filter((q) => q.total > p.total).length;
    const mine = p.id === st.you;
    return `<li${mine ? ' class="me"' : ''}><span class="ri">${medals[rank] ?? rank + 1}</span><span class="nm">${esc(p.name)}${mine ? ' <small>(you)</small>' : ''}</span><b>${p.total}</b></li>`;
  }).join('');
  const isHost = st.hostId === st.you;
  return `
    <h2 class="win-head">${headline}</h2>
    <p class="win-sub">${best} points after ${rounds} round${rounds === 1 ? '' : 's'}</p>
    <ul class="podium-board">${list}</ul>
    ${isHost ? '<button class="btn primary big" data-action="restart">Play again</button>' : `<p class="hint">Waiting for ${esc(nameOf(st, st.hostId))} to start a new game${dots()}</p>`}
    ${details('oversheet', `Score sheet · ${rounds} round${rounds === 1 ? '' : 's'}`, scoreTable(st))}`;
}

// The podium is framed in the part of the screen the card doesn't cover.
function fitPodium() {
  if (!S.t3?.setSafe) return;
  const card = app.querySelector('.anim-hud.over .prompt');
  const bar = app.querySelector('.anim-hud.over .hud-bar');
  if (!card) return;
  const r = card.getBoundingClientRect(), W = innerWidth, H = innerHeight;
  const top = ((bar?.getBoundingClientRect().bottom ?? 0) + 8) / H;
  // card along the bottom (upright phone) or down the right side (sideways phone)
  if (r.left > W * 0.35) S.t3.setSafe(top, 0.97, 0.02, (r.left - 8) / W);
  else S.t3.setSafe(top, Math.max(top + 0.25, (r.top - 8) / H), 0, 1);
}

// After each round, every kid's points float up from their seat into the scoreboard, then the totals count up.
function flyPointsSoon(st) {
  const key = `${st.code}:${st.round.number}`;
  if (S.fly?.key === key) return;
  S.fly = { key, done: new Set() };
  if (calm()) {
    for (const p of st.players) S.fly.done.add(p.id);
    return;
  }
  // after the chits flip and the kids react
  setTimeout(() => flyPoints(key), 2400);
}
function flyPoints(key) {
  const st = S.state;
  if (!st || S.fly?.key !== key || st.phase !== 'result' || !S.t3) return;
  const r = st.round;
  st.players.forEach((p, i) => {
    const li = app.querySelector(`.mini-board li[data-id="${p.id}"]`);
    const from = S.t3.headScreen(p.id);
    const land = () => {
      if (S.fly?.key !== key) return;
      S.fly.done.add(p.id);
      const row = app.querySelector(`.mini-board li[data-id="${p.id}"]`);
      if (!row) return;
      row.classList.remove('pending');
      row.classList.add('pop');
      const b = row.querySelector('b');
      const to = p.total, start = performance.now(), was = p.total - r.points[p.id];
      const tick = (now) => {
        if (!b.isConnected) return;
        const k = Math.min(1, (now - start) / 700);
        b.textContent = Math.round(was + (to - was) * (1 - (1 - k) ** 3));
        if (k < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };
    if (!li || !from) return setTimeout(land, i * 160);
    const to = li.querySelector('.delta').getBoundingClientRect();
    const pts = r.points[p.id];
    const el = document.createElement('div');
    el.className = `fly-pts${pts < 0 ? ' neg' : ''}`;
    el.textContent = `${pts > 0 ? '+' : ''}${pts}`;
    document.body.append(el);
    const anim = el.animate(
      [
        { transform: `translate(${from.x}px, ${from.y}px) translate(-50%, -50%) scale(0.6)`, opacity: 0 },
        { transform: `translate(${from.x}px, ${from.y - 40}px) translate(-50%, -50%) scale(1.3)`, opacity: 1, offset: 0.3 },
        { transform: `translate(${to.left + to.width / 2}px, ${to.top + to.height / 2}px) translate(-50%, -50%) scale(0.9)`, opacity: 1 },
      ],
      { duration: 1100, delay: i * 160, easing: 'cubic-bezier(.45,0,.25,1)', fill: 'backwards' },
    );
    anim.onfinish = () => {
      el.remove();
      land();
    };
  });
}

document.addEventListener('toggle', () => requestAnimationFrame(fitPodium), true);
addEventListener('resize', () => S.state?.phase === 'over' && requestAnimationFrame(fitPodium));

// The Police's countdown ticks on screen without redrawing the page.
setInterval(() => {
  for (const el of document.querySelectorAll('.countdown')) {
    const left = Math.ceil((Number(el.dataset.until) - Date.now()) / 1000);
    const shown = left > GUESS_S ? GUESS_S : left;
    el.textContent = shown > 0 ? shown : el.dataset.up;
    el.classList.toggle('hurry', shown > 0 && shown <= 5);
    el.classList.toggle('up', shown <= 0);
  }
}, 250);

// ---------- actions ----------

function readName() {
  const input = document.getElementById('name');
  const name = input.value.trim();
  if (!name) {
    toast('Enter your name first');
    input.focus();
    return null;
  }
  try {
    localStorage.setItem('cpdb.name', name);
  } catch {}
  return name;
}

function readCode() {
  const input = document.getElementById('code');
  const code = input.value.trim().toUpperCase();
  if (code.length !== 4) {
    toast('Enter the 4-letter room code');
    input.focus();
    return null;
  }
  return code;
}

// For one-shot buttons: stop a double tap from sending twice.
function once(el, msg) {
  el.disabled = true;
  send(msg);
}

const actions = {
  create() {
    const name = readName();
    if (name) send({ type: 'create', name, mode: savedMode() });
  },
  join() {
    const name = readName();
    const code = name && readCode();
    if (code) send({ type: 'join', code, name });
  },
  start: (el) => once(el, { type: 'start' }),
  choose: (el) => once(el, { type: 'choose', target: el.dataset.target }),
  guess: (el) => once(el, { type: 'guess', playerId: el.dataset.id }),
  restart: (el) => once(el, { type: 'restart' }),
  kick: (el) => once(el, { type: 'kick', playerId: el.dataset.id }),
  ready: (el) => send({ type: 'ready', value: el.dataset.value === 'true' }),
  stop: (el) => send({ type: 'stop', value: el.dataset.value === 'true' }),
  open: (el) => send({ type: 'open', value: el.checked }),
  mode: (el) => send({ type: 'mode', value: el.dataset.value }),
  rounds: (el) => send({ type: 'rounds', value: Number(el.dataset.value) }),
  homeMode(el) {
    try { localStorage.setItem('cpdb.mode', el.dataset.value); } catch {}
    for (const b of el.parentElement.querySelectorAll('[data-action="homeMode"]')) {
      b.classList.toggle('on', b === el);
      b.setAttribute('aria-pressed', b === el);
    }
  },
  kid(el) {
    const me = S.state.players.find((p) => p.id === S.state.you);
    const value = Number(el.dataset.value);
    send({ type: 'kid', value: me.kid === value ? null : value });
  },
  pick: (el) => pickChit(Number(el.dataset.chit)),
  suspect(el) {
    S.suspect = el.dataset.id;
    render();
  },
  accuse: (el) => S.suspect && once(el, { type: 'guess', playerId: S.suspect }),
  async fullscreen() {
    try {
      if (document.fullscreenElement) return await document.exitFullscreen();
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      await screen.orientation?.lock?.('landscape').catch(() => {});
    } catch {
      toast('Turn your phone sideways for the best view');
    }
  },
  leave() {
    const midGame = S.state && !['lobby', 'over'].includes(S.state.phase);
    if (midGame && !confirm('Leave this game? You can come back by joining the same room with the same name.')) return;
    if (S.online) S.ws.send(JSON.stringify({ type: 'leave' }));
    leaveLocally();
    render();
  },
  forget() {
    leaveLocally();
    render();
  },
  playHere() {
    S.replaced = false;
    S.retries = 0;
    connect();
    render();
  },
  async share() {
    const code = S.state.code;
    const url = `${location.origin}/?room=${code}`;
    const text = `Join my CPDB game! Room code: ${code}`;
    if (navigator.share) {
      try {
        return await navigator.share({ title: 'CPDB', text, url });
      } catch (err) {
        if (err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      toast('Invite link copied');
    } catch {
      toast(`Tell your friends: room ${code} at ${url}`, 6000);
    }
  },
  async install() {
    const prompt = S.installPrompt;
    S.installPrompt = null;
    document.getElementById('install').hidden = true;
    await prompt?.prompt();
  },
};

app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (el && !el.disabled) actions[el.dataset.action]?.(el);
});

app.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'code') actions.join();
  if (e.target.id === 'name') (document.getElementById('code').value ? actions.join : actions.create)();
});

app.addEventListener('input', (e) => {
  if (e.target.id === 'code') e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
});

app.addEventListener('toggle', (e) => {
  if (e.target.dataset?.key) S.open[e.target.dataset.key] = e.target.open;
}, true);

// ---------- press and hold to peek at your chit ----------

function syncPeek() {
  app.querySelector('[data-peek]')?.classList.toggle('peeking', S.peeking);
}

function stopPeek() {
  if (!S.peeking) return;
  S.peeking = false;
  syncPeek();
}

app.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('[data-peek]')) return;
  S.peeking = true;
  syncPeek();
});
for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, stopPeek);
window.addEventListener('blur', stopPeek);
app.addEventListener('contextmenu', (e) => {
  if (e.target.closest('[data-peek]')) e.preventDefault();
});

// ---------- phone niceties ----------

let wakeLock = null;
let wakePending = false;

// Keep the screen on while in a room, so the phone doesn't sleep mid-round.
async function keepAwake() {
  if (!('wakeLock' in navigator) || wakePending) return;
  const want = Boolean(S.state) && S.state.phase !== 'over' && document.visibilityState === 'visible';
  wakePending = true;
  try {
    if (want && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
      });
    } else if (!want && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {}
  wakePending = false;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return stopPeek();
  if (!S.ws && !S.replaced) {
    S.retries = 0;
    connect();
  }
  keepAwake();
});

// Free hosting plans put the server to sleep when no web requests arrive, and
// WebSocket messages may not count. A game in progress keeps it awake.
setInterval(() => {
  if (S.state) fetch('/healthz', { cache: 'no-store' }).catch(() => {});
}, 4 * 60_000);

// Keep-alive ping. On Cloudflare the server only counts a connection as live while these arrive,
// and they're answered with "pong" without waking the server. The Node server just ignores them.
setInterval(() => {
  if (S.ws?.readyState === WebSocket.OPEN) S.ws.send('ping');
}, 20_000);

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  S.installPrompt = e;
  const button = document.getElementById('install');
  if (button) button.hidden = false;
});

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

connect();
render();
