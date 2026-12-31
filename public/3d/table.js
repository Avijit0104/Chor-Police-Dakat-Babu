// CPDB's Animated mode: the four players sit at a table in an old Bengali room as the kids from Double Take
// (js/kids.js and the models are copied from that game). The server still runs the game (game.js); this file
// only draws what the latest state says, and plays the in-between moments: the hands mixing the chits, each
// kid reaching for a chit, the Babu's order, the Police looking from one suspect to the other while the
// Chor and the Dakat fidget, and the reveal.
//
// app.js uses it like this:
//   const t = await import('/3d/table.js');
//   await t.init(canvas, tagLayer, { onChit(i), onSuspect(id), onChange(), onProgress(f) });
//   t.update(state, { suspect })   // after every state from the server
//   t.show(true | false)           // start or stop drawing
//   t.portraits()                  // nine little pictures of the kids, for the lobby
import * as THREE from './vendor/three.module.min.js';
import { loadKids, Kid } from './js/kids.js';
import { CAST } from './js/shared/cast.js';

export const KID_NAMES = CAST.map((c) => c.name);
export const KID_COLORS = CAST.map((c) => '#' + new THREE.Color(Object.values(c.pieces)[0][0]).getHexString());

// sizes, in the kids' units (a kid is about 1.2 tall)
const TH = 0.46; // table top
const HALF = 0.4; // half the table's width
const D = 0.64; // from the middle of the table to a kid's hips
const SEATS = [[0, D], [-D, 0], [0, -D], [D, 0]]; // you (front), then clockwise: left, back, right
const SHUFFLE_S = 3.4; // keep in step with BOT_PAUSE.firstpick in server.js and worker.mjs
const ROLE = {
  babu: { name: 'Babu', icon: '👑', color: '#f6b93b', points: 1200 },
  police: { name: 'Police', icon: '👮', color: '#4f8cff', points: 900 },
  dakat: { name: 'Dakat', icon: '🗡️', color: '#ff5c63', points: 600 },
  chor: { name: 'Chor', icon: '🦹', color: '#a07cff', points: 400 },
};

let R = null, scene = null, camera = null, canvas = null, tagLayer = null, cb = {};
let running = false, raf = 0, last = 0, T = 0;
let Q = { lite: false, ratio: 1 };
const V = () => new THREE.Vector3();
const _a = V(), _b = V(), _c = V(), _d = V(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

// ------------------------------------------------------------------------------------------------ set-up
export async function init(cv, tags, opts = {}) {
  canvas = cv; tagLayer = tags; cb = opts;
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  const touchy = matchMedia?.('(pointer: coarse)').matches;
  // an older or weaker phone (few cores or little memory) gets the light set-up: no shadows, fewer pixels,
  // the smaller pictures for the kids' faces and clothes
  Q.lite = !!opts.lite || (touchy && ((navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 3));
  Q.ratio = Q.lite ? Math.min(DPR, 1) : Math.min(DPR, 1.75);
  R = opts.renderer || new THREE.WebGLRenderer({ canvas, antialias: !Q.lite && DPR < 2, powerPreference: 'high-performance' });
  R.outputColorSpace = THREE.SRGBColorSpace;
  R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.15;
  R.shadowMap.enabled = !Q.lite; R.shadowMap.type = THREE.PCFSoftShadowMap;
  R.setPixelRatio(Q.ratio);
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1a1410);
  camera = new THREE.PerspectiveCamera(42, 1, 0.05, 40);
  camera.position.set(0, 1.5, 1.9);
  buildRoom();
  await loadKids('/3d/models/chars/', (f) => cb.onProgress?.(f));
  resize();
  addEventListener('resize', resize);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);
  return true;
}

function resize() {
  if (!R) return;
  const w = innerWidth, h = innerHeight;
  R.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

export function show(on) {
  if (on === running) return;
  running = on;
  if (canvas) canvas.hidden = !on;
  if (tagLayer) tagLayer.hidden = !on;
  if (on) { last = performance.now(); raf = requestAnimationFrame(loop); resize(); } else cancelAnimationFrame(raf);
}

// ------------------------------------------------------------------------------------------------ textures
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
const rnd = (a, b) => a + Math.random() * (b - a);
function noise(x, w, h, alpha, n = 900) {
  for (let i = 0; i < n; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * alpha})`; x.fillRect(Math.random() * w, Math.random() * h, rnd(1, 3), rnd(1, 3)); }
}
// polished red oxide floor, in big square slabs
const floorTex = () => canvasTex(512, 512, (x, w, h) => {
  x.fillStyle = '#8e2e22'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { x.fillStyle = `hsl(6, ${50 + Math.random() * 10}%, ${30 + Math.random() * 5}%)`; x.fillRect(i * 128 + 1, j * 128 + 1, 126, 126); }
  noise(x, w, h, 0.06, 2500);
  x.strokeStyle = 'rgba(30,8,4,0.55)'; x.lineWidth = 2;
  for (let i = 0; i <= 4; i++) { x.beginPath(); x.moveTo(i * 128, 0); x.lineTo(i * 128, h); x.stroke(); x.beginPath(); x.moveTo(0, i * 128); x.lineTo(w, i * 128); x.stroke(); }
}, [4, 4]);
// pale green distemper with a darker band at the bottom
const wallTex = () => canvasTex(256, 512, (x, w, h) => {
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#b9cfa8'); g.addColorStop(0.7, '#a9c196'); g.addColorStop(1, '#9db48a');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  noise(x, w, h, 0.05, 1600);
  x.fillStyle = '#5e7a55'; x.fillRect(0, h * 0.8, w, h * 0.2);
  x.fillStyle = '#3f5a3a'; x.fillRect(0, h * 0.8 - 4, w, 4);
  for (let i = 0; i < 6; i++) { x.fillStyle = 'rgba(80,60,30,0.07)'; x.beginPath(); x.ellipse(Math.random() * w, Math.random() * h * 0.7, rnd(10, 40), rnd(20, 70), 0, 0, 7); x.fill(); }
}, [3, 1]);
const woodTex = (base = '#6b3f22') => canvasTex(256, 256, (x, w, h) => {
  x.fillStyle = base; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) { x.strokeStyle = `rgba(${Math.random() < 0.5 ? '30,15,5' : '150,95,55'},${rnd(0.08, 0.25)})`; x.lineWidth = rnd(1, 3); x.beginPath(); const y = Math.random() * h; x.moveTo(0, y); x.bezierCurveTo(w * 0.3, y + rnd(-8, 8), w * 0.7, y + rnd(-8, 8), w, y + rnd(-5, 5)); x.stroke(); }
});
// a cream table cloth with a red woven border
const clothTex = () => canvasTex(512, 512, (x, w, h) => {
  x.fillStyle = '#efe2c4'; x.fillRect(0, 0, w, h);
  noise(x, w, h, 0.04, 1800);
  x.strokeStyle = '#b8322a'; x.lineWidth = 14; x.strokeRect(26, 26, w - 52, h - 52);
  x.strokeStyle = '#d9a43a'; x.lineWidth = 4; x.strokeRect(44, 44, w - 88, h - 88);
  x.fillStyle = '#b8322a';
  for (let i = 0; i < 16; i++) for (const [px, py] of [[60 + i * 25, 12], [60 + i * 25, h - 12], [12, 60 + i * 25], [w - 12, 60 + i * 25]]) { x.beginPath(); x.arc(px, py, 4, 0, 7); x.fill(); }
  x.strokeStyle = 'rgba(184,50,42,0.35)'; x.lineWidth = 3;
  x.beginPath(); x.arc(w / 2, h / 2, 70, 0, 7); x.stroke();
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; x.beginPath(); x.ellipse(w / 2 + Math.cos(a) * 100, h / 2 + Math.sin(a) * 100, 18, 8, a, 0, 7); x.stroke(); }
});
// a folded chit (outside) and an opened chit with the role on it
const paperTex = () => canvasTex(128, 96, (x, w, h) => {
  // a scrap torn from a school exercise book: white with blue lines, so it stands out on the cream cloth
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h); noise(x, w, h, 0.04, 300);
  x.strokeStyle = 'rgba(70,120,220,0.75)'; x.lineWidth = 3;
  for (let y = 14; y < h; y += 18) { x.beginPath(); x.moveTo(0, y); x.lineTo(w, y); x.stroke(); }
  x.strokeStyle = 'rgba(220,60,60,0.8)'; x.beginPath(); x.moveTo(20, 0); x.lineTo(20, h); x.stroke();
  x.strokeStyle = 'rgba(90,70,40,0.5)'; x.lineWidth = 2; x.beginPath(); x.moveTo(w / 2, 0); x.lineTo(w / 2, h); x.stroke();
});
const roleTex = {};
function chitFace(role) {
  if (roleTex[role]) return roleTex[role];
  const r = ROLE[role];
  return (roleTex[role] = canvasTex(256, 192, (x, w, h) => {
    x.fillStyle = '#fbf6e6'; x.fillRect(0, 0, w, h); noise(x, w, h, 0.04, 500);
    x.strokeStyle = r.color; x.lineWidth = 8; x.strokeRect(8, 8, w - 16, h - 16);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = '64px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; x.fillText(r.icon, w / 2, 70);
    x.fillStyle = '#2b2118'; x.font = 'bold 40px Fredoka, sans-serif'; x.fillText(r.name.toUpperCase(), w / 2, 136);
    x.fillStyle = r.color; x.font = 'bold 22px Fredoka, sans-serif'; x.fillText(`${r.points}`, w / 2, 168);
  }));
}

// ------------------------------------------------------------------------------------------------ the room
let lamp, fixture, siren = [], chairsGroup, kidsGroup;
function std(map, color = 0xffffff, rough = 0.8) { return new THREE.MeshStandardMaterial({ map, color, roughness: rough, metalness: 0 }); }
function box(w, h, d, mat, x, y, z, parent = scene, shadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m;
}

function buildRoom() {
  const W = 2.7, H = 2.5;
  // floor and walls
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, W * 2), std(floorTex(), 0xffffff, 0.35));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const wallMat = std(wallTex(), 0xffffff, 0.95);
  for (const [x, z, ry] of [[0, -W, 0], [-W, 0, Math.PI / 2], [W, 0, -Math.PI / 2], [0, W, Math.PI]]) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, H), wallMat);
    wall.position.set(x, H / 2, z); wall.rotation.y = ry; wall.receiveShadow = true; scene.add(wall);
  }
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, W * 2), std(null, 0xd9d3c0, 1));
  ceil.rotation.x = Math.PI / 2; ceil.position.y = H; scene.add(ceil);
  // a window with iron bars on the back wall, the night outside
  const night = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.9), new THREE.MeshBasicMaterial({ map: canvasTex(128, 128, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0c1636'); g.addColorStop(1, '#1d2d55'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = '#fff'; for (let i = 0; i < 30; i++) x.fillRect(Math.random() * w, Math.random() * h * 0.7, 1, 1);
    x.fillStyle = '#f5f0d0'; x.beginPath(); x.arc(w * 0.72, h * 0.25, 9, 0, 7); x.fill();
    x.fillStyle = '#0a1020'; for (let i = 0; i < 5; i++) { x.beginPath(); x.ellipse(i * 30 + 10, h, 26, 30 + Math.random() * 20, 0, 0, 7); x.fill(); }
  }) }));
  night.position.set(-0.9, 1.35, -W + 0.01); scene.add(night);
  const frame = std(woodTex('#3f6f5e'), 0xffffff, 0.6);
  for (const [w, h, x, y] of [[1.22, 0.07, -0.9, 1.83], [1.22, 0.07, -0.9, 0.87], [0.07, 1.0, -1.48, 1.35], [0.07, 1.0, -0.32, 1.35], [0.05, 0.92, -0.9, 1.35]]) box(w, h, 0.06, frame, x, y, -W + 0.03, scene, false);
  const iron = new THREE.MeshStandardMaterial({ color: 0x22262a, roughness: 0.5, metalness: 0.6 });
  for (let i = 1; i < 8; i++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.9), iron); b.position.set(-1.45 + i * 0.137, 1.35, -W + 0.06); scene.add(b); }
  // a wooden almirah, a wall clock, a calendar and a shelf
  const alm = std(woodTex('#5a3420'), 0xffffff, 0.6);
  box(0.9, 1.7, 0.45, alm, 1.6, 0.85, -W + 0.24);
  box(0.02, 1.5, 0.01, std(null, 0x2a170c), 1.6, 0.9, -W + 0.47, scene, false);
  for (const s of [-1, 1]) box(0.03, 0.12, 0.03, std(null, 0xc9a13b, 0.3), 1.6 + s * 0.05, 0.95, -W + 0.48, scene, false);
  const clock = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 32), new THREE.MeshStandardMaterial({ map: canvasTex(128, 128, (x, w) => {
    x.fillStyle = '#f4ecd6'; x.beginPath(); x.arc(64, 64, 62, 0, 7); x.fill(); x.lineWidth = 6; x.strokeStyle = '#6b3f22'; x.stroke();
    x.fillStyle = '#222'; for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; x.fillRect(64 + Math.cos(a) * 50 - 2, 64 + Math.sin(a) * 50 - 2, 4, 4); }
    x.strokeStyle = '#222'; x.lineWidth = 4; x.beginPath(); x.moveTo(64, 64); x.lineTo(64, 30); x.stroke(); x.beginPath(); x.moveTo(64, 64); x.lineTo(92, 70); x.stroke();
  }), roughness: 0.5 }));
  clock.rotation.x = Math.PI / 2; clock.position.set(W - 0.02, 1.85, 0.6); clock.rotation.z = Math.PI / 2; scene.add(clock);
  const cal = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.6), new THREE.MeshStandardMaterial({ map: canvasTex(128, 180, (x, w, h) => {
    x.fillStyle = '#fbf3dd'; x.fillRect(0, 0, w, h);
    const g = x.createLinearGradient(0, 0, 0, 90); g.addColorStop(0, '#f0a03a'); g.addColorStop(1, '#c2402e'); x.fillStyle = g; x.fillRect(8, 8, w - 16, 84);
    x.fillStyle = '#ffe9a8'; x.beginPath(); x.arc(64, 50, 26, 0, 7); x.fill();
    x.fillStyle = '#c2402e'; x.fillRect(8, 98, w - 16, 14);
    x.fillStyle = '#555'; for (let i = 0; i < 5; i++) for (let j = 0; j < 7; j++) x.fillRect(12 + j * 15.5, 118 + i * 11, 10, 6);
  }), roughness: 0.9 }));
  cal.position.set(-W + 0.01, 1.45, -0.7); cal.rotation.y = Math.PI / 2; scene.add(cal);
  box(0.9, 0.04, 0.24, alm, -W + 0.13, 1.05, 0.9);
  const jar = (x, z, c, h) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, h, 16), new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0.2 })); m.position.set(-W + 0.13 + x, 1.07 + h / 2, 0.9 + z); scene.add(m); };
  jar(0, -0.3, 0xc9a13b, 0.16); jar(0.02, -0.1, 0x7a4a2a, 0.22); jar(-0.02, 0.15, 0x3f6f9e, 0.13); jar(0, 0.32, 0xb8322a, 0.18);
  // the table, with its cloth
  const wood = std(woodTex(), 0xffffff, 0.55);
  box(HALF * 2, 0.04, HALF * 2, wood, 0, TH - 0.02, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.05, TH - 0.04, 0.05, wood, sx * (HALF - 0.05), (TH - 0.04) / 2, sz * (HALF - 0.05));
  for (const [w, d, x, z] of [[HALF * 2 - 0.1, 0.02, 0, HALF - 0.06], [HALF * 2 - 0.1, 0.02, 0, -HALF + 0.06], [0.02, HALF * 2 - 0.1, HALF - 0.06, 0], [0.02, HALF * 2 - 0.1, -HALF + 0.06, 0]]) box(w, 0.07, d, wood, x, TH - 0.075, z);
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 1.7, HALF * 1.7), std(clothTex(), 0xffffff, 0.95));
  cloth.rotation.x = -Math.PI / 2; cloth.position.y = TH + 0.001; cloth.receiveShadow = true; scene.add(cloth);
  // the hanging lamp over the table
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.14, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0x2f5d4a, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide }));
  shade.position.set(0, 1.62, 0);
  fixture = new THREE.Group(); scene.add(fixture); fixture.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff1c8 }));
  bulb.position.set(0, 1.56, 0); fixture.add(bulb);
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, H - 1.65), new THREE.MeshBasicMaterial({ color: 0x111111 }));
  cord.position.set(0, (H + 1.65) / 2, 0); fixture.add(cord);
  lamp = new THREE.SpotLight(0xffd9a0, 9, 6, Math.PI / 3, 0.6, 1.4);
  lamp.position.set(0, 1.55, 0); lamp.target.position.set(0, 0, 0);
  lamp.castShadow = !Q.lite; lamp.shadow.mapSize.set(1024, 1024); lamp.shadow.bias = -0.0008; lamp.shadow.radius = 4;
  scene.add(lamp, lamp.target);
  const glow = new THREE.PointLight(0xffc98a, 2.2, 5, 1.6); glow.position.set(0, 1.4, 0); scene.add(glow);
  scene.add(new THREE.HemisphereLight(0xc8d4ff, 0x5a3020, 0.55));
  scene.add(new THREE.AmbientLight(0x50402e, 0.6));
  const moon = new THREE.DirectionalLight(0x8fa6ff, 0.35); moon.position.set(-1, 2, -3); scene.add(moon);
  // red and blue lights that spin when the Police catches someone
  for (const c of [0xff2a2a, 0x2a5bff]) { const l = new THREE.PointLight(c, 0, 3, 1.5); l.position.set(0, 1.2, 0); scene.add(l); siren.push(l); }
  chairsGroup = new THREE.Group(); kidsGroup = new THREE.Group(); scene.add(chairsGroup, kidsGroup);
  chitMats.paper = std(paperTex(), 0xffffff, 0.9);
  buildPodium();
}

// ------------------------------------------------------------------------------------------------ the end of the match
// Three wooden blocks (1st in the middle, 2nd on the left, 3rd on the right as you look at them), a gold cup for
// the winner and paper confetti in the four role colours. Hidden until the game is over.
const PODIUM = [{ x: 0, h: 0.24 }, { x: -0.36, h: 0.16 }, { x: 0.36, h: 0.1 }];
const podium = { group: null, light: null, trophy: null, confetti: null, bits: [], on: false, centre: new THREE.Vector3(), face: new THREE.Vector3() };
function buildPodium() {
  const g = podium.group = new THREE.Group(); g.visible = false; scene.add(g);
  const wood = std(woodTex('#8a5a2e'), 0xffffff, 0.55);
  const top = std(null, 0xf3e7c9, 0.8);
  const tex = (n, col) => canvasTex(64, 64, (x, w, h) => { x.fillStyle = col; x.font = 'bold 44px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(n, w / 2, h / 2 + 2); });
  PODIUM.forEach((p, i) => {
    const b = box(0.32, p.h, 0.32, wood, p.x, p.h / 2, 0, g);
    box(0.33, 0.012, 0.33, top, p.x, p.h + 0.006, 0, g);
    const num = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), new THREE.MeshBasicMaterial({ map: tex(String(i + 1), ['#ffd34d', '#e6e6ee', '#e3a165'][i]), transparent: true }));
    num.position.set(p.x, Math.max(0.05, p.h / 2), 0.162); g.add(num);
    void b;
  });
  podium.light = new THREE.SpotLight(0xfff0d0, 0, 4, Math.PI / 5, 0.5, 1.2);
  podium.light.position.set(0, 2.2, 0.6); g.add(podium.light); g.add(podium.light.target);
  // the gold cup: a turned profile with two handles on a small base
  const gold = new THREE.MeshStandardMaterial({ color: 0xf6c33b, metalness: 0.9, roughness: 0.25, emissive: 0x3a2600 });
  const cup = new THREE.Group();
  const prof = [[0, 0], [0.035, 0], [0.035, 0.012], [0.012, 0.02], [0.01, 0.05], [0.03, 0.065], [0.045, 0.1], [0.05, 0.14], [0.046, 0.14], [0.04, 0.1], [0, 0.085]].map(([x, y]) => new THREE.Vector2(x, y));
  cup.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 20), gold));
  for (const sx of [-1, 1]) { const hdl = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.005, 6, 14, Math.PI), gold); hdl.position.set(sx * 0.047, 0.11, 0); hdl.rotation.z = sx * -Math.PI / 2; cup.add(hdl); }
  cup.scale.setScalar(1.15); cup.visible = false; podium.trophy = cup; scene.add(cup);
  // confetti: little paper bits, one mesh drawn many times
  const N = 140;
  const conf = podium.confetti = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.022, 0.014), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), N);
  const cols = Object.values(ROLE).map((r) => new THREE.Color(r.color));
  for (let i = 0; i < N; i++) { conf.setColorAt(i, cols[i % 4]); podium.bits.push({ p: V(), v: V(), r: new THREE.Euler(), s: V().set(rnd(-4, 4), rnd(-4, 4), rnd(-4, 4)) }); }
  conf.visible = false; conf.frustumCulled = false; scene.add(conf);
}
function startPodium(st) {
  const meSeat = P.get(me);
  if (!meSeat || !st.standings) return;
  // behind your own chair, facing you
  podium.face.copy(meSeat.fwd).negate();
  podium.centre.copy(meSeat.pos).addScaledVector(podium.face, 0.72);
  const g = podium.group;
  g.position.copy(podium.centre); g.rotation.y = Math.atan2(podium.face.x, podium.face.z); g.visible = true;
  podium.light.intensity = 3.2; podium.light.target.position.set(0, 0, 0);
  podium.on = true;
  const best = st.standings[0].total;
  st.standings.slice(0, 3).forEach((row, i) => {
    const s = P.get(row.id); if (!s) return;
    const p = PODIUM[i];
    s.podium = { pos: V().set(p.x, p.h + 0.012, 0).applyEuler(g.rotation).add(g.position), rot: g.rotation.y, cheer: row.total === best, first: i === 0 };
    s.tag.style.display = 'none';
  });
  // the one in 4th place stays at the table and claps along
  podium.trophy.visible = true;
  for (const b of podium.bits) resetBit(b, true);
  podium.confetti.visible = true;
}
function stopPodium() {
  if (!podium.on) return;
  podium.on = false;
  podium.group.visible = false; podium.light.intensity = 0; podium.trophy.visible = false; podium.confetti.visible = false;
  for (const s of P.values()) { s.podium = null; s.kid.group.position.copy(s.pos); s.kid.group.rotation.y = s.rot0; }
}
function resetBit(b, anywhere) {
  b.p.copy(podium.centre).addScaledVector(V().set(rnd(-1, 1), 0, rnd(-1, 1)), 0.7);
  b.p.y = anywhere ? rnd(0.3, 2.2) : rnd(2.0, 2.4);
  b.v.set(rnd(-0.08, 0.08), -rnd(0.25, 0.45), rnd(-0.08, 0.08));
}
const _m4 = new THREE.Matrix4(), _qc = new THREE.Quaternion(), _one = new THREE.Vector3(1, 1, 1);
function stepPodium(dt) {
  if (!podium.on) return;
  for (const [i, b] of podium.bits.entries()) {
    b.p.addScaledVector(b.v, dt); b.p.x += Math.sin(T * 2 + i) * dt * 0.05;
    b.r.x += b.s.x * dt; b.r.y += b.s.y * dt; b.r.z += b.s.z * dt;
    if (b.p.y < 0.01) resetBit(b, false);
    podium.confetti.setMatrixAt(i, _m4.compose(b.p, _qc.setFromEuler(b.r), _one));
  }
  podium.confetti.instanceMatrix.needsUpdate = true;
  // the cup stands on the top block, in front of the winner, turning slowly
  podium.trophy.position.set(0.105, PODIUM[0].h + 0.012, 0.1).applyEuler(podium.group.rotation).add(podium.group.position);
  podium.trophy.rotation.y = T * 0.8;
}

// a chair sized for one kid: its seat sits where that kid's hips are, its back behind them
function makeChair(seatY) {
  const g = new THREE.Group();
  const wood = std(woodTex('#7a4526'), 0xffffff, 0.6);
  const s = 0.36;
  box(s, 0.035, s, wood, 0, seatY - 0.018, 0, g);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.035, seatY - 0.035, 0.035, wood, sx * (s / 2 - 0.03), (seatY - 0.035) / 2, sz * (s / 2 - 0.03), g);
  for (const sx of [-1, 1]) box(0.035, 0.42, 0.035, wood, sx * (s / 2 - 0.03), seatY + 0.21, -s / 2 + 0.03, g);
  for (const y of [0.2, 0.36]) box(s - 0.04, 0.05, 0.02, wood, 0, seatY + y, -s / 2 + 0.03, g);
  return g;
}

// ------------------------------------------------------------------------------------------------ chits
const chitMats = {};
const CHIT_W = 0.085, CHIT_D = 0.058;
let chits = [];
function makeChits() {
  for (const c of chits) scene.remove(c.g);
  chits = [0, 1, 2, 3].map((i) => {
    const g = new THREE.Group();
    const fold = new THREE.Mesh(new THREE.BoxGeometry(CHIT_W, 0.012, CHIT_D), chitMats.paper);
    fold.castShadow = true; fold.userData.chit = i; g.add(fold);
    // a bigger, invisible box makes a small chit easy to tap
    const hit = new THREE.Mesh(new THREE.BoxGeometry(CHIT_W * 1.3, 0.06, CHIT_D * 2.6), hitMat());
    hit.userData.chit = i; g.add(hit);
    const open = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.112), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }));
    open.visible = false; g.add(open);
    scene.add(g);
    return { i, g, fold, hit, open, owner: null, role: null, pos: V(), mode: 'table', t: 0, from: V(), opened: 0 };
  });
}
const hitMat = () => { const m = new THREE.MeshBasicMaterial(); m.colorWrite = false; m.depthWrite = false; return m; };
const SPOTS = [-0.17, -0.057, 0.057, 0.17];

// ------------------------------------------------------------------------------------------------ the kids
const P = new Map(); // playerId -> seat
let layoutKey = '', me = null;

class Seat {
  constructor(p, idx) {
    this.id = p.id; this.idx = idx;
    const [sx, sz] = SEATS[idx];
    this.pos = new THREE.Vector3(sx, 0, sz);
    this.fwd = new THREE.Vector3(-sx, 0, -sz).normalize();
    this.right = new THREE.Vector3().crossVectors(this.fwd, UP).normalize(); // the kid's right hand side
    this.kid = new Kid(p.kid ?? idx, { night: false, outline: !Q.lite });
    const g = this.kid.group;
    g.position.copy(this.pos);
    g.rotation.y = this.rot0 = Math.atan2(-sx, -sz);
    g.traverse((o) => { if (o.isMesh) o.castShadow = !Q.lite; });
    this.kid.shadow.visible = false;
    kidsGroup.add(g);
    this.k = this.kid.scale;
    this.b = this.kid.bones;
    // the bones this file bends; they go back to rest every frame before the animation runs, so bends never pile up
    this.rest = ['thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'spine_01', 'spine_02', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'Head']
      .filter((n) => this.b[n]).map((n) => [this.b[n], this.b[n].quaternion.clone()]);
    // measure the kid standing, to seat them so their shoulders are a little above the table
    this.kid.update(0.001, { speed: 0, t: 0 });
    g.updateMatrixWorld(true);
    const y = (n) => this.b[n].getWorldPosition(_a).y;
    const torso = y('upperarm_r') - y('thigh_r');
    this.legs = [['thigh_l', 'calf_l', 'foot_l'], ['thigh_r', 'calf_r', 'foot_r']].map(([t, c, f]) => ({ t: this.b[t], c: this.b[c], f: this.b[f], lt: this.b[t].getWorldPosition(_a).distanceTo(this.b[c].getWorldPosition(_b)), lc: this.b[c].getWorldPosition(_a).distanceTo(this.b[f].getWorldPosition(_b)) }));
    this.hipY = Math.max(TH + 0.2 - torso, this.legs[0].lc + 0.07);
    this.chair = makeChair(this.hipY - 0.045);
    this.chair.position.copy(this.pos).addScaledVector(this.fwd, -0.04);
    this.chair.rotation.y = g.rotation.y;
    chairsGroup.add(this.chair);
    // tap target for the Police's guess
    this.hit = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.9), hitMat());
    this.hit.position.copy(this.pos).setY(this.hipY + 0.3); this.hit.userData.seat = this.id;
    scene.add(this.hit);
    // what this kid is doing; the hand targets ease towards where they should be
    this.handR = V(); this.handL = V(); this.wantR = V(); this.wantL = V(); this.ikW = 1;
    this.look = V(); this.wantLook = V().set(0, TH, 0);
    this.lean = 0.12; this.wantLean = 0.12;
    this.nervous = 0; this.wantNervous = 0; this.seed = Math.random() * 100;
    this.task = 'rest'; this.taskT = 0; this.reach = null; this.glow = 0;
    this.local(-0.1, TH + 0.015, 0.2, this.handR); this.local(0.1, TH + 0.015, 0.2, this.handL);
    this.look.set(0, TH, 0);
    // name tag over the head
    this.tag = document.createElement('div'); this.tag.className = 'tag3d';
    tagLayer?.append(this.tag);
  }
  // a point in this kid's own space (x to the kid's left, z forward) in the room's space
  local(x, y, z, out = V()) { return out.copy(this.pos).addScaledVector(this.right, -x).addScaledVector(this.fwd, z).setY(y); }
  dispose() {
    kidsGroup.remove(this.kid.group); chairsGroup.remove(this.chair); scene.remove(this.hit);
    this.kid.dispose(); this.tag.remove();
  }
}

function layout(st) {
  const key = st.code + ':' + st.you + ':' + st.players.map((p) => p.id + '=' + p.kid).join(',');
  if (key === layoutKey) return;
  layoutKey = key;
  for (const s of P.values()) s.dispose();
  P.clear();
  me = st.you;
  const at = Math.max(0, st.players.findIndex((p) => p.id === st.you));
  st.players.forEach((p, i) => P.set(p.id, new Seat(p, (i - at + 4) % 4)));
  makeChits();
  view.round = null;
}

// rotate one bone so that the direction to its child points at a spot (blended by w)
function aim(bone, child, target, w) {
  if (w <= 0.001) return;
  bone.getWorldPosition(_a); child.getWorldPosition(_b);
  _c.subVectors(_b, _a).normalize(); _d.subVectors(target, _a).normalize();
  _q.setFromUnitVectors(_c, _d);
  bone.getWorldQuaternion(_q2);
  _q.multiply(_q2);
  bone.parent.getWorldQuaternion(_q3).invert();
  _q3.multiply(_q);
  bone.quaternion.slerp(_q3, w);
  bone.updateMatrixWorld(true);
}
// turn one bone around an axis given in the room's space
function turn(bone, axis, angle) {
  if (!angle) return;
  bone.getWorldQuaternion(_q2);
  _q.setFromAxisAngle(axis, angle).multiply(_q2);
  bone.parent.getWorldQuaternion(_q3).invert();
  bone.quaternion.copy(_q3.multiply(_q));
  bone.updateMatrixWorld(true);
}
const _e = V(), _s = V(), _t = V(), _p = V();
// a two-bone arm (or leg) reaching for a spot, the elbow bending towards "pole"
function reach(up, lo, end, target, pole, w) {
  up.getWorldPosition(_s); lo.getWorldPosition(_e); end.getWorldPosition(_p);
  const l1 = _s.distanceTo(_e), l2 = _e.distanceTo(_p);
  _t.subVectors(target, _s);
  const dist = THREE.MathUtils.clamp(_t.length(), Math.abs(l1 - l2) + 0.002, l1 + l2 - 0.002);
  _t.normalize();
  const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const pv = V().copy(pole).addScaledVector(_t, -pole.dot(_t)).normalize();
  const elbow = V().copy(_s).addScaledVector(_t, a).addScaledVector(pv, h);
  const tgt = V().copy(_s).addScaledVector(_t, dist);
  aim(up, lo, elbow, w);
  aim(lo, end, tgt, w);
}

function pose(s, dt) {
  const k = s.kid, b = s.b;
  const once = k.once;
  k.model.position.y = 0;
  for (const [bone, q] of s.rest) bone.quaternion.copy(q);
  k.update(dt, { speed: 0, t: T, talk: s.task === 'talk', glow: s.glow });
  const g = k.group;
  if (s.podium) return standOnPodium(s, dt);
  g.updateMatrixWorld(true);
  // sit: thighs forward and level, shins hanging down (small kids' feet dangle)
  const jig = s.nervous * Math.sin(T * 26 + s.seed) * 0.012;
  for (const [i, L] of s.legs.entries()) {
    const side = i ? 1 : -1; // thigh_r is on the kid's right
    L.t.getWorldPosition(_a);
    const knee = V().copy(_a).addScaledVector(s.fwd, L.lt * 0.98).addScaledVector(s.right, side * 0.02);
    knee.y += -0.02 + (i ? jig : 0);
    aim(L.t, L.c, knee, 1);
    L.c.getWorldPosition(_a);
    const foot = V().copy(_a).addScaledVector(s.fwd, 0.06).addScaledVector(s.right, side * 0.01); foot.y -= L.lc;
    aim(L.c, L.f, foot, 1);
  }
  // sit on the chair: move the whole model so the hips are at the seat
  const hip = s.legs[1].t.getWorldPosition(_a).y;
  k.model.position.y += s.hipY - hip;
  g.updateMatrixWorld(true);
  // lean towards the table
  s.lean += (s.wantLean - s.lean) * Math.min(1, dt * 5);
  // (turning about the kid's right axis by a negative angle tips the chest forward)
  if (b.spine_01) turn(b.spine_01, s.right, -s.lean * 0.55);
  if (b.spine_02) turn(b.spine_02, s.right, -s.lean * 0.45);
  // arms: one-off clips (waving, the Babu's call, a caught kid flinching) play as they are; otherwise IK
  const wantW = once ? 0 : 1;
  s.ikW += (wantW - s.ikW) * Math.min(1, dt * (once ? 10 : 4));
  const ease = Math.min(1, dt * 9);
  s.handR.lerp(s.wantR, ease); s.handL.lerp(s.wantL, ease);
  if (s.ikW > 0.01 && b.upperarm_r) {
    const poleR = V().copy(s.right).multiplyScalar(0.7).addScaledVector(UP, -1).addScaledVector(s.fwd, -0.4);
    const poleL = V().copy(s.right).multiplyScalar(-0.7).addScaledVector(UP, -1).addScaledVector(s.fwd, -0.4);
    reach(b.upperarm_r, b.lowerarm_r, b.hand_r, s.handR, poleR, s.ikW);
    reach(b.upperarm_l, b.lowerarm_l, b.hand_l, s.handL, poleL, s.ikW);
  }
  // head: looks at whatever matters; a nervous kid keeps glancing away and down
  s.look.lerp(s.wantLook, Math.min(1, dt * 6));
  if (b.Head) {
    b.Head.getWorldPosition(_a);
    _d.subVectors(s.look, _a).normalize();
    _c.copy(s.fwd);
    _q.setFromUnitVectors(_c, _d);
    const ang = 2 * Math.acos(Math.min(1, Math.abs(_q.w)));
    const lim = 1.0; if (ang > lim) _q.slerpQuaternions(new THREE.Quaternion(), _q, lim / ang);
    b.Head.getWorldQuaternion(_q2); _q.multiply(_q2);
    b.Head.parent.getWorldQuaternion(_q3).invert();
    b.Head.quaternion.slerp(_q3.multiply(_q), 0.85);
    b.Head.updateMatrixWorld(true);
    if (s.nervous > 0.01) {
      const n = s.nervous, t = T + s.seed;
      const away = Math.sin(t * 1.3) > 0.55 ? 0.55 : 0;
      turn(b.Head, UP, n * (Math.sin(t * 9) * 0.06 + Math.sin(t * 2.1) * 0.2 + away * Math.sign(Math.sin(s.seed))));
      turn(b.Head, s.right, -n * (0.12 + Math.sin(t * 5.3) * 0.05));
    }
  }
}

// Standing on the podium at the end of the match: the winner holds the cup up and bounces, the others wave.
function standOnPodium(s, dt) {
  const k = s.kid, b = s.b, g = k.group, pd = s.podium;
  g.position.copy(pd.pos); g.rotation.y = pd.rot;
  if (pd.cheer) g.position.y += Math.abs(Math.sin(T * 5 + s.seed)) * 0.03;
  g.updateMatrixWorld(true);
  const F = _c.set(Math.sin(pd.rot), 0, Math.cos(pd.rot)), Rt = _d.crossVectors(F, UP).normalize();
  const want = pd.cheer || Math.sin(T * 2 + s.seed) > 0.3 ? 1 : 0;
  s.ikW += (want - s.ikW) * Math.min(1, dt * 4);
  if (s.ikW > 0.01 && b.upperarm_r) {
    k.headWorld(_a);
    const up = pd.cheer ? 0.16 + Math.sin(T * 5 + s.seed) * 0.02 : 0.06;
    const tR = V().copy(_a).addScaledVector(UP, up).addScaledVector(Rt, pd.cheer ? 0.05 : 0.18).addScaledVector(F, 0.04);
    const tL = pd.cheer ? V().copy(_a).addScaledVector(UP, up).addScaledVector(Rt, -0.05).addScaledVector(F, 0.04) : null;
    const pole = V().copy(F).multiplyScalar(-0.5).addScaledVector(UP, -1);
    reach(b.upperarm_r, b.lowerarm_r, b.hand_r, tR, V().copy(pole).addScaledVector(Rt, 0.6), s.ikW);
    if (tL) reach(b.upperarm_l, b.lowerarm_l, b.hand_l, tL, V().copy(pole).addScaledVector(Rt, -0.6), s.ikW);
  }
}

// ------------------------------------------------------------------------------------------------ what happens
// view: what the table is showing now. Timers run on the scene's clock.
const view = { round: null, phase: null, shuffleUntil: 0, picked: new Set(), suspect: null, st: null, shot: 'wide', shotAt: 0, bubble: null, sirenUntil: 0, safe: { top: 0.08, bottom: 0.6, left: 0, right: 1 } };
let timers = [];
const later = (s, fn) => timers.push({ at: T + s, fn });
// the shuffle's end on the wall clock too, so a slow or paused tab doesn't hold up picking
export const shuffling = () => T < view.shuffleUntil && performance.now() < (view.shuffleWall || 0);

export function update(st, ui = {}) {
  if (!scene) return;
  layout(st);
  view.st = st; view.suspect = ui.suspect ?? null;
  const r = st.round;
  const newRound = r && r.number !== view.round;
  if (newRound) {
    timers = [];
    view.picked = new Set();
    view.sirenUntil = 0;
    for (const c of chits) { c.owner = null; c.role = null; c.mode = 'table'; c.opened = 0; c.open.visible = false; c.fold.visible = true; }
    const fresh = st.phase === 'pick' && Object.keys(r.picks || {}).length === 0;
    if (fresh) startShuffle(st);
    else view.shuffleUntil = 0;
    view.round = r.number;
    // a reload in the middle of a round: chits already picked go straight into hands
    if (r.picks) for (const [id, n] of Object.entries(r.picks)) if (!fresh) { giveChit(id, n, true); view.picked.add(id); }
  }
  if (!r) {
    if (view.phase === 'over') stopPodium();
    view.phase = st.phase;
    return;
  }
  // chits picked since the last update
  if (r.picks) for (const [id, n] of Object.entries(r.picks)) {
    if (view.picked.has(id)) continue;
    view.picked.add(id);
    const wait = Math.max(0, view.shuffleUntil - T);
    later(wait, () => takeChit(id, n));
  }
  // with no pick phase (Normal mode rounds started before switching, or an old room) everyone holds a chit
  if (!r.picks && newRound) st.players.forEach((p, i) => giveChit(p.id, i, true));
  if (st.phase !== view.phase || newRound) enterPhase(st, view.phase);
  view.phase = st.phase;
  if (st.phase === 'choose' || st.phase === 'guess') revealPublic(st);
  if (st.phase === 'result' && !view.flipAt) view.flipAt = T + 0.35;
  if (st.phase === 'result' && T >= view.flipAt) revealAll(st);
  if (st.phase !== 'result') view.flipAt = 0;
}

function startShuffle(st) {
  view.shuffleUntil = T + SHUFFLE_S;
  view.shuffleWall = performance.now() + SHUFFLE_S * 1000;
  // the last one to pick mixes the chits
  const dealer = P.get(st.round.order?.[st.round.order.length - 1]) || [...P.values()][0];
  view.dealer = dealer;
  for (const c of chits) { c.mode = 'shuffle'; c.g.position.set(rnd(-0.08, 0.08), TH + 0.006, rnd(-0.08, 0.08)); }
  later(SHUFFLE_S - 0.4, () => { chits.forEach((c, i) => { c.mode = 'spread'; c.from.copy(c.g.position); c.t = 0; c.spot = i; }); });
  later(SHUFFLE_S, () => { view.dealer = null; cb.onChange?.(); });
}

function chitSpot(i, out = V()) {
  // in a row across the middle of the table, as the local player sees it
  const s = P.get(me);
  return out.set(0, TH + 0.006, 0).addScaledVector(s ? s.right : _b.set(1, 0, 0), SPOTS[i]).addScaledVector(s ? s.fwd : _b.set(0, 0, -1), 0.02);
}

// a kid reaches for chit n and takes it
function takeChit(id, n) {
  const s = P.get(id), c = chits[n];
  if (!s || !c) return;
  s.task = 'reach'; s.reachChit = c; s.wantLean = 0.55;
  // short arms: the kid pulls the chit closer across the cloth, then picks it up
  c.mode = 'slide'; c.from.copy(c.g.position); c.t = 0; c.slideTo = s.local(-0.05, TH + 0.006, 0.3);
  later(0.55, () => { c.mode = 'fly'; c.owner = s; c.from.copy(c.g.position); c.t = 0; });
  // a quick secret look, held close to the face, then the chit goes face down on the table in front of the kid
  later(0.95, () => { s.task = 'hold'; s.wantLean = 0.14; s.reachChit = null; });
  later(2.1, () => { if (c.owner === s) layDown(c); if (s.task === 'hold') s.task = null; });
}
function giveChit(id, n, now) {
  const s = P.get(id), c = chits[n];
  if (!s || !c) return;
  c.owner = s; c.t = 0; c.from.copy(c.g.position);
  if (now) { c.mode = 'rest'; restSpot(c, c.g.position); s.task = null; }
  else { c.mode = 'fly'; s.task = 'hold'; }
}
// where a kid's chit lies on the table: just in front of them
function restSpot(c, out = V()) { return c.owner.local(0.02, TH + 0.007, 0.27, out); }
function layDown(c) { c.mode = 'place'; c.from.copy(c.g.position); c.t = 0; }

function chitOf(id) { return chits.find((c) => c.owner && c.owner.id === id); }
function roleOf(st, id) {
  const r = st.round;
  if (r.roles) return r.roles[id];
  if (id === r.babuId) return 'babu';
  if (id === r.policeId) return 'police';
  if (id === st.you) return r.yourRole;
  return null;
}
function openChit(c, role, show = true) {
  if (!c || c.role === role) return;
  c.role = role;
  c.open.material.map = chitFace(role); c.open.material.needsUpdate = true;
  c.opened = show ? 0.001 : 0;
}
// Only the Babu's chit lies open on the table during the round; the other three stay face down until the result.
function revealPublic(st) {
  const c = chitOf(st.round.babuId);
  if (c && !c.role) openChit(c, 'babu');
}
function revealAll(st) {
  for (const s of P.values()) {
    const c = chitOf(s.id);
    if (c && !c.role) openChit(c, st.round.roles[s.id]);
  }
}

function enterPhase(st, before) {
  const r = st.round;
  for (const s of P.values()) { s.wantNervous = 0; s.glow = 0; s.mood = null; }
  view.bubble = null;
  if (st.phase === 'over') { view.shot = 'podium'; startPodium(st); return; }
  stopPodium();
  if (st.phase === 'pick') view.shot = 'table';
  if (st.phase === 'choose') {
    view.shot = 'babu';
    const babu = P.get(r.babuId);
    if (babu) later(0.6, () => { babu.kid.play('wave', true, 1.1); });
  }
  if (st.phase === 'guess') {
    const babu = P.get(r.babuId), police = P.get(r.policeId);
    const target = ROLE[r.target];
    view.shot = 'babu';
    if (babu && before === 'choose') {
      babu.kid.play('shout', true, 1.0);
      view.bubble = { id: babu.id, text: `${police?.id === me ? 'You' : nameOf(st, r.policeId)}, find the ${target.name}! ${target.icon}`, until: T + 3.2 };
      later(1.7, () => { if (view.phase === 'guess') view.shot = 'suspects'; });
    } else view.shot = 'suspects';
    for (const s of P.values()) if (s.id !== r.babuId && s.id !== r.policeId) s.wantNervous = 1;
  }
  if (st.phase === 'result') {
    view.shot = 'wide';
    const police = P.get(r.policeId);
    const wanted = Object.keys(r.roles).find((id) => r.roles[id] === r.target);
    const caught = r.correct ? P.get(wanted) : null;
    // every chit flips over at the same moment, then the kids react: a caught thief slumps over the table and
    // the Police cheers, or on a wrong guess the Police slumps and the Chor and the Dakat cheer
    const thieves = Object.keys(r.roles).filter((id) => r.roles[id] === 'chor' || r.roles[id] === 'dakat').map((id) => P.get(id)).filter(Boolean);
    later(0.9, () => {
      if (caught) { caught.kid.play('hit', true, 0.9); view.sirenUntil = T + 3; }
      if (police) police.kid.play(r.correct ? 'wave' : 'hit', true, 1);
      const babu = P.get(r.babuId); if (babu && !r.correct) babu.kid.play('shout', true, 1.2);
    });
    later(1.8, () => {
      if (r.correct) { if (police) police.mood = 'cheer'; if (caught) caught.mood = 'slump'; }
      else { if (police) police.mood = 'slump'; for (const t of thieves) t.mood = 'cheer'; }
    });
  }
}
function nameOf(st, id) { return st.players.find((p) => p.id === id)?.name ?? 'Police'; }

// ------------------------------------------------------------------------------------------------ every frame
function loop(now) {
  if (!running) return;
  raf = requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
  try { step(dt); R.render(scene, camera); } catch (e) { console.error(e); }
  perf(dt);
}

export function step(dt) {
  T += dt;
  for (const t of timers.splice(0)) (t.at <= T ? t.fn() : timers.push(t));
  const st = view.st;
  if (!st || !st.round) return;
  const r = st.round;
  const acting = st.phase === 'pick' ? r.pickTurn : st.phase === 'choose' ? r.babuId : st.phase === 'guess' ? r.policeId : null;
  const actor = P.get(acting);
  const suspects = st.phase === 'guess' ? [...P.values()].filter((s) => s.id !== r.babuId && s.id !== r.policeId) : [];
  // what each kid does with their hands and where they look
  for (const s of P.values()) {
    s.nervous += (s.wantNervous - s.nervous) * Math.min(1, dt * 3);
    const tt = T + s.seed;
    if (view.dealer === s) {
      const a = T * 7;
      s.wantR.set(Math.cos(a) * 0.07, TH + 0.03, Math.sin(a) * 0.07);
      s.wantL.set(Math.cos(a + Math.PI * 0.9) * 0.08, TH + 0.03, Math.sin(a + Math.PI * 0.9) * 0.08);
      s.wantLean = 0.6;
    } else if (s.mood === 'cheer') {
      // both arms up, bouncing
      const bob = Math.sin(tt * 9) * 0.03;
      s.local(-0.1, TH + 0.42 + bob, 0.1, s.wantR); s.local(0.1, TH + 0.42 - bob, 0.1, s.wantL);
      s.wantLean = -0.05;
    } else if (s.mood === 'slump') {
      // arms flat on the table, chest down over them
      s.local(-0.07, TH + 0.012, 0.26, s.wantR); s.local(0.07, TH + 0.012, 0.26, s.wantL);
      s.wantLean = 0.75;
    } else if (st.phase === 'over') {
      // 4th place stays at the table and claps for the others
      const clap = Math.abs(Math.sin(tt * 7)) * 0.05;
      s.local(-0.015 - clap, TH + 0.16, 0.2, s.wantR); s.local(0.015 + clap, TH + 0.16, 0.2, s.wantL);
      s.wantLean = 0.05;
    } else if (s.task === 'reach' && s.reachChit) {
      s.wantR.copy(s.reachChit.g.position).setY(TH + 0.025);
      s.local(0.1, TH + 0.015, 0.2, s.wantL);
    } else if (s.nervous > 0.3) {
      // rubbing hands, close together
      s.local(-0.03 + Math.sin(tt * 8) * 0.02, TH + 0.06, 0.17 + Math.cos(tt * 8) * 0.01, s.wantR);
      s.local(0.03 - Math.sin(tt * 8) * 0.02, TH + 0.05, 0.17, s.wantL);
      s.wantLean = 0.2;
    } else if (s.task === 'show') {
      // holding the open chit up for everyone to see
      s.local(-0.12, TH + 0.14, 0.22, s.wantR);
      s.local(0.1, TH + 0.015, 0.2, s.wantL);
      s.wantLean = 0.08;
    } else if (s.task === 'hold') {
      s.local(-0.04, TH + 0.17, 0.14, s.wantR);
      s.local(0.09, TH + 0.015, 0.2, s.wantL);
      s.wantLean = 0.14;
    } else {
      s.local(-0.1 + Math.sin(tt * 0.7) * 0.01, TH + 0.015, 0.2, s.wantR);
      s.local(0.1, TH + 0.015, 0.2, s.wantL);
      s.wantLean = 0.12;
    }
    // looking
    if (view.dealer) s.wantLook.set(0, TH, 0);
    else if (s.mood === 'slump') s.local(0, TH - 0.2, 0.3, s.wantLook);
    else if (st.phase === 'over' && podium.on) s.wantLook.copy(podium.centre).setY(0.9);
    else if (s.task === 'reach' && s.reachChit) s.wantLook.copy(s.reachChit.g.position);
    else if (st.phase === 'guess' && s.id === r.policeId && suspects.length === 2) {
      // the Police looks from one suspect to the other (or at the one you picked)
      const sel = P.get(view.suspect);
      const who = s.id === me && sel ? sel : suspects[Math.floor((T * 0.45) % 2)];
      who.kid.headWorld(s.wantLook);
    } else if (s.nervous > 0.3 && actor && Math.sin(tt * 1.1) < 0.2) actor.kid.headWorld(s.wantLook).addScaledVector(UP, -0.05);
    else if (s.nervous > 0.3) s.local(Math.sin(tt) * 0.4, TH - 0.1, 0.5, s.wantLook);
    else if (actor && actor !== s) actor.kid.headWorld(s.wantLook);
    else if (s.task === 'hold' || s.task === 'show') { const c = chitOf(s.id); if (c) s.wantLook.copy(c.g.position); }
    else s.wantLook.set(Math.sin(tt * 0.3) * 0.2, TH, Math.cos(tt * 0.4) * 0.2);
    const pickable = st.phase === 'guess' && r.policeId === me && suspects.includes(s);
    s.glow = !pickable ? 0 : s.id === view.suspect ? 0.75 : view.suspect ? 0 : 0.22 + 0.18 * Math.sin(T * 4);
    pose(s, dt);
  }
  // chits
  for (const c of chits) moveChit(c, dt);
  stepPodium(dt);
  // the siren
  const on = T < view.sirenUntil;
  siren[0].intensity = on ? 6 * Math.max(0, Math.sin(T * 12)) : 0;
  siren[1].intensity = on ? 6 * Math.max(0, -Math.sin(T * 12)) : 0;
  siren[0].position.set(Math.cos(T * 4) * 0.6, 1.1, Math.sin(T * 4) * 0.6);
  siren[1].position.set(-Math.cos(T * 4) * 0.6, 1.1, -Math.sin(T * 4) * 0.6);
  direct(dt, st, suspects);
  tags(st);
}

const _h = V();
function moveChit(c, dt) {
  const g = c.g;
  if (c.mode === 'shuffle') {
    const a = T * (2.2 + c.i * 0.4) + c.i * 1.7;
    const rr = 0.05 + 0.04 * Math.sin(T * 1.3 + c.i);
    g.position.lerp(_h.set(Math.cos(a) * rr, TH + 0.006, Math.sin(a) * rr), Math.min(1, dt * 8));
    g.rotation.y += dt * (3 + c.i);
  } else if (c.mode === 'spread') {
    c.t = Math.min(1, c.t + dt * 2.5);
    g.position.lerpVectors(c.from, chitSpot(c.spot, _h), c.t * c.t * (3 - 2 * c.t));
    g.rotation.y += (P.get(me)?.kid.group.rotation.y ?? 0) * 0 + (0 - g.rotation.y) * Math.min(1, dt * 6);
    if (c.t >= 1) c.mode = 'table';
  } else if (c.mode === 'slide') {
    c.t = Math.min(1, c.t + dt * 2.2);
    g.position.lerpVectors(c.from, c.slideTo, c.t * c.t * (3 - 2 * c.t));
  } else if (c.mode === 'table' && !c.owner && view.st?.phase === 'pick' && !shuffling()) {
    g.position.lerp(chitSpot(c.i, _h), Math.min(1, dt * 6));
    // the chit you can pick now bobs a little
    const mine = view.st.round.pickTurn === me;
    g.position.y = TH + 0.006 + (mine ? 0.012 + Math.sin(T * 5 + c.i) * 0.008 : 0);
  } else if (c.owner && c.mode === 'place') {
    c.t = Math.min(1, c.t + dt * 2.4);
    restSpot(c, _h);
    g.position.lerpVectors(c.from, _h, c.t * c.t * (3 - 2 * c.t));
    g.position.y += Math.sin(c.t * Math.PI) * 0.05;
    g.rotation.set(0, c.owner.kid.group.rotation.y, 0);
    if (c.t >= 1) c.mode = 'rest';
  } else if (c.owner && c.mode === 'rest') {
    restSpot(c, g.position);
    // your own chit bobs a little while you can tap it to peek
    if (c.owner.id === me && !c.role && view.st?.phase !== 'result') g.position.y += 0.004 + Math.sin(T * 3) * 0.003;
    g.rotation.set(0, c.owner.kid.group.rotation.y, 0);
  } else if (c.owner && (c.mode === 'fly' || c.mode === 'hand')) {
    c.owner.b.hand_r.getWorldPosition(_h);
    _h.addScaledVector(c.owner.fwd, 0.03);
    if (c.mode === 'fly') {
      c.t = Math.min(1, c.t + dt * 3);
      g.position.lerpVectors(c.from, _h, c.t);
      if (c.t >= 1) c.mode = 'hand';
    } else g.position.copy(_h);
    g.rotation.set(0, c.owner.kid.group.rotation.y, 0);
  }
  // an opened chit: the folded paper grows into the open chit, facing out from its kid
  if (c.opened > 0 && c.owner) {
    c.opened = Math.min(1, c.opened + dt * 2.5);
    // it flips over: the folded paper turns edge-on, then the open chit turns to face you
    c.fold.visible = c.opened < 0.5;
    c.open.visible = c.opened >= 0.5;
    c.fold.rotation.set(0, 0, c.opened * Math.PI);
    const sc = 0.55 + 0.45 * c.opened;
    c.open.scale.set(sc, sc, sc);
    c.open.position.set(0, 0.025 + 0.045 * c.opened, 0.02);
    c.open.rotation.set(0, 0, 0);
    // face the camera so it can be read
    c.open.quaternion.copy(c.g.quaternion).invert().multiply(camera.quaternion);
    c.open.rotateY((1 - c.opened) * Math.PI);
  }
}

// ------------------------------------------------------------------------------------------------ the camera
const camPos = new THREE.Vector3(0, 1.5, 2), camAt = new THREE.Vector3(0, TH, 0), wantPos = V(), wantAt = V();
function direct(dt, st, suspects) {
  const r = st.round;
  const meSeat = P.get(me);
  const far = camera.aspect < 1 ? Math.pow(1 / camera.aspect, 0.75) : 1; // a tall phone screen needs the camera further back
  // close on one kid's face; the camera stays in front of the kid across the table, never inside their head
  // (on an upright phone it rises over that kid's head and looks down, so the Babu isn't a giant close-up)
  const face = (s) => {
    s.kid.headWorld(_a);
    wantAt.copy(_a).addScaledVector(UP, -0.1 - 0.25 * (far - 1));
    wantPos.copy(_a).addScaledVector(s.fwd, 0.82 + 0.3 * (far - 1)).addScaledVector(s.right, 0.1 + 0.5 * (far - 1))
      .addScaledVector(UP, Math.min(2.4 - _a.y, 0.12 + 1.7 * (far - 1)));
  };
  let shot = view.shot;
  if (shot === 'babu' && !P.get(r.babuId)) shot = 'wide';
  if (shot === 'suspects' && suspects.length !== 2) shot = 'wide';
  if (shot === 'table') {
    // high behind your own kid, so your kid's head never hides the table
    if (shuffling() || st.phase !== 'pick') { wantAt.set(0, TH, 0); wantPos.copy(meSeat.pos).multiplyScalar(1.05 * far).setY(1.95 * far); }
    else {
      const picker = P.get(r.pickTurn);
      if (!picker || picker.id === me) { wantAt.set(0, TH, 0).addScaledVector(meSeat.fwd, 0.04); wantPos.copy(meSeat.pos).multiplyScalar(0.62 * far).setY(1.6 * far); }
      else { // watch the picker reach for a chit
        picker.kid.headWorld(_a);
        wantAt.lerpVectors(_a, _b.set(0, TH, 0), 0.55);
        wantPos.copy(picker.pos).addScaledVector(picker.fwd, 1.45 * far).setY(1.4 * far).addScaledVector(picker.right, 0.3);
      }
    }
  } else if (shot === 'babu') face(P.get(r.babuId));
  else if (shot === 'suspects' && r.policeId !== me) {
    // everyone but the Police: the camera circles the table slowly while the Police thinks
    const a = (meSeat ? Math.atan2(meSeat.pos.x, meSeat.pos.z) : 0) + (T - (view.orbitFrom ??= T)) * 0.22;
    wantAt.set(0, TH + 0.12, 0);
    wantPos.set(Math.sin(a) * 1.45 * far, 1.35 * far, Math.cos(a) * 1.45 * far);
  } else if (shot === 'podium' && podium.on) {
    // Frame the three blocks and the kids on them, whole, in the part of the screen the result card leaves free.
    const sf = view.safe, tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    // kids with raised arms reach about 1.6 m; the side kids' shoulders reach about 0.75 m from the middle
    const hNeed = 1.66 / Math.max(0.25, sf.bottom - sf.top), wNeed = 1.6 / Math.max(0.25, sf.right - sf.left);
    const dist = Math.max(hNeed / (2 * tanV), wNeed / (2 * tanV * camera.aspect)) + 0.25;
    const Hv = 2 * dist * tanV, Hw = Hv * camera.aspect;
    const yc = 0.8 - Hv / 2 + ((sf.top + sf.bottom) / 2) * Hv;
    const xc = Hw / 2 - ((sf.left + sf.right) / 2) * Hw;
    _c.crossVectors(_d.copy(podium.face).negate(), UP).normalize(); // screen right
    wantAt.copy(podium.centre).addScaledVector(_c, xc).setY(yc);
    wantPos.copy(wantAt).addScaledVector(podium.face, dist);
  }
  else if (shot === 'suspects') {
    const police = P.get(r.policeId);
    const [a, b] = suspects;
    a.kid.headWorld(_a); b.kid.headWorld(_b);
    const mid = _c.addVectors(_a, _b).multiplyScalar(0.5);
    wantAt.copy(mid).addScaledVector(UP, -0.2);
    // over the Police's shoulder, back far enough that both suspects fit across the screen, even on an upright phone
    police.kid.headWorld(_d);
    const dir = V().subVectors(mid, _d).setY(0).normalize();
    const halfW = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
    const d = Math.max(1.35, (0.5 * _a.distanceTo(_b) + 0.38) / halfW + 0.15);
    const up = Math.min(2.4 - mid.y, 0.42 * d);
    const back = Math.sqrt(Math.max(0, d * d - up * up));
    wantPos.copy(mid).addScaledVector(dir, -back).addScaledVector(UP, up).addScaledVector(V().crossVectors(dir, UP), 0.1);
  } else {
    wantAt.set(0, TH + 0.05, 0).addScaledVector(meSeat.fwd, 0.12);
    wantPos.copy(meSeat.pos).multiplyScalar(1.8 * far).setY(2.25 * far);
  }
  if (shot !== 'suspects') view.orbitFrom = null;
  const k = 1 - Math.exp(-dt * 2.6);
  camPos.lerp(wantPos, k); camAt.lerp(wantAt, k);
  camera.position.copy(camPos); camera.lookAt(camAt);
  // a tall phone screen puts the camera high above the table, where the hanging lamp would block the view:
  // hide the lamp whenever it comes near the line from the camera to what it looks at
  if (fixture) {
    _a.subVectors(camAt, camPos); const len = _a.length(); _a.divideScalar(len);
    _b.set(0, 1.6, 0).sub(camPos); const t = THREE.MathUtils.clamp(_b.dot(_a), 0, len);
    fixture.visible = shot !== 'podium' && camPos.y < 1.45 && _b.addScaledVector(_a, -t).length() > 0.42;
  }
}

// ------------------------------------------------------------------------------------------------ name tags
function tags(st) {
  if (!tagLayer) return;
  const r = st.round, w = innerWidth, h = innerHeight;
  for (const s of P.values()) {
    const p = st.players.find((x) => x.id === s.id);
    if (!p) continue;
    // your own kid has its back to the camera: no tag (the corner chit and the prompt say who you are)
    if (s.id === me || st.phase === 'over') { s.tag.style.display = 'none'; continue; }
    s.kid.headWorld(_a).addScaledVector(UP, 0.3);
    _a.project(camera);
    const vis = _a.z < 1 && Math.abs(_a.x) < 1.2 && Math.abs(_a.y) < 1.2;
    s.tag.style.display = vis ? '' : 'none';
    if (!vis) continue;
    s.tag.style.transform = `translate(${((_a.x + 1) / 2) * w}px, ${((1 - _a.y) / 2) * h}px) translate(-50%, -100%)`;
    const role = st.phase === 'result' ? r.roles[s.id] : s.id === r.babuId ? 'babu' : s.id === r.policeId ? 'police' : null;
    const acting = (st.phase === 'pick' && r.pickTurn === s.id && !shuffling()) || (st.phase === 'choose' && r.babuId === s.id) || (st.phase === 'guess' && r.policeId === s.id);
    const bubble = view.bubble && view.bubble.id === s.id && T < view.bubble.until ? `<span class="bubble3d">${esc(view.bubble.text)}</span>` : '';
    const html = `${bubble}<b>${s.id === me ? 'You' : esc(p.name)}${p.bot ? ' 🤖' : ''}</b>${role ? `<span class="r3d ${role}">${ROLE[role].icon} ${ROLE[role].name}</span>` : ''}<small>${p.total}</small>`;
    if (s.tagHtml !== html) { s.tag.innerHTML = html; s.tagHtml = html; }
    s.tag.classList.toggle('acting', acting);
    s.tag.classList.toggle('picked', st.phase === 'guess' && view.suspect === s.id);
  }
}
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ------------------------------------------------------------------------------------------------ taps
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
let down = null;
function onDown(e) { down = { x: e.clientX, y: e.clientY, t: performance.now() }; }
function onUp(e) {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 14) return;
  down = null;
  const st = view.st;
  if (!st?.round) return;
  ptr.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const mine = chitOf(me);
  if (mine && st.phase !== 'result' && ray.intersectObject(mine.hit, false).length) { cb.onPeek?.(); return; }
  if (st.phase === 'pick' && st.round.pickTurn === me && !shuffling()) {
    const hits = ray.intersectObjects(chits.filter((c) => !c.owner).map((c) => c.hit), false);
    if (hits.length) cb.onChit?.(hits[0].object.userData.chit);
  } else if (st.phase === 'guess' && st.round.policeId === me) {
    const hits = ray.intersectObjects([...P.values()].filter((s) => s.id !== st.round.babuId && s.id !== me).map((s) => s.hit), false);
    if (hits.length) cb.onSuspect?.(hits[0].object.userData.seat);
  }
}

// ------------------------------------------------------------------------------------------------ speed
// If the phone can't keep up, drop to the light set-up (fewer pixels, no shadows).
let slow = 0;
function perf(dt) {
  if (Q.lite) return;
  slow = dt > 0.045 ? slow + dt : Math.max(0, slow - dt * 0.5);
  if (slow > 3) {
    Q.lite = true; Q.ratio = Math.min(Q.ratio, 1);
    R.setPixelRatio(Q.ratio); R.shadowMap.enabled = false; lamp.castShadow = false;
    scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    resize();
  }
}

// ------------------------------------------------------------------------------------------------ portraits
// Little pictures of the nine kids for the lobby's kid picker (data: URLs).
let pics = null, picsWait = null;
// Each picture waits until that kid's face, clothes and hair pictures have loaded; drawn too early they come out black.
const ready = (t) => !t || !t.isTexture || (t.image && (t.image.complete !== false) && (t.image.width || t.image.videoWidth || t.image.data));
export function portraits() {
  if (pics) return Promise.resolve(pics);
  if (picsWait) return picsWait;
  const kids = CAST.map((c, i) => new Kid(i, { night: false, outline: false }));
  const texOf = (k) => [...Object.values(k.mat.userData.u).map((v) => v && v.value), k.hairMat && k.hairMat.map].filter((t) => t && t.isTexture);
  picsWait = new Promise((done) => {
    const t0 = performance.now();
    const tick = () => {
      if (kids.every((k) => texOf(k).every(ready)) || performance.now() - t0 > 12000) done(draw(kids));
      else setTimeout(tick, 150);
    };
    tick();
  });
  return picsWait;
}
function draw(kids) {
  const sc = new THREE.Scene();
  sc.add(new THREE.HemisphereLight(0xfff4e0, 0x6a4a30, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(0.6, 1, 1.4); sc.add(key);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 10);
  const size = 160;
  R.setPixelRatio(1); R.setSize(size, size, false);
  sc.background = new THREE.Color(0x2a2236);
  pics = kids.map((k, i) => {
    k.update(0.01, { speed: 0, t: i });
    k.shadow.visible = false;
    sc.add(k.group);
    k.group.updateMatrixWorld(true);
    k.headWorld(_a);
    cam.position.set(_a.x, _a.y + 0.08, _a.z + 0.75); cam.lookAt(_a.x, _a.y + 0.02, _a.z);
    R.render(sc, cam);
    const url = canvas.toDataURL('image/png');
    sc.remove(k.group); k.dispose();
    return url;
  });
  R.setPixelRatio(Q.ratio); resize();
  return pics;
}

// The part of the screen the HUD leaves free for the podium, as fractions from the top left.
export function setSafe(top, bottom, left = 0, right = 1) {
  Object.assign(view.safe, { top, bottom, left, right });
}

// Where a kid's head is on the screen (CSS pixels), for the points that fly up into the scoreboard.
export function headScreen(id) {
  const s = P.get(id);
  if (!s || !camera) return null;
  s.kid.headWorld(_a).addScaledVector(UP, 0.08).project(camera);
  if (_a.z > 1) return null;
  return { x: ((_a.x + 1) / 2) * innerWidth, y: ((1 - _a.y) / 2) * innerHeight };
}

// for the Node check in test/ (no browser there)
export const debug = () => ({ seats: [...P.values()], chits, camera, scene, view });
