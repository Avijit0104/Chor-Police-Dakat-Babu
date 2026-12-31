// The village kids (models/chars, built by tools/blender/build_kids.py from Quaternius' CC0 characters).
// Each kid is ONE skinned mesh (body, face, hair and clothes merged at load) drawn with a stylized toon
// shader: soft cel bands, a rim light, cloth patterns (checks, stripes, dots) drawn in the shader, and an
// outline pass. Two draw calls per kid, so eight kids stay cheap on a phone.
import * as THREE from '../vendor/three.module.min.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { MeshoptDecoder } from '../vendor/meshopt_decoder.module.js';
import { CAST } from './shared/cast.js';
import { makeHair, headFrame } from './hair.js';
import { makeHead, makeRealHead } from './head.js';
import { chestFlattener } from './shape.js';

const CLIPS = { idle: 'Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop', jump: 'Jump_Loop',
  jab: 'Punch_Jab', hit: 'Hit_Chest', dance: 'Dance_Loop', crouch: 'Crouch_Idle_Loop', shout: 'Spell_Simple_Shoot',
  talk: 'Idle_Talking_Loop', wave: 'Interact', roll: 'Roll' };
const ONCE = new Set(['jab', 'hit', 'shout', 'wave', 'roll']);
const LOWER = /^(root|pelvis|thigh|calf|foot|ball)/;
const PAT = { plain: 0, check: 1, stripe: 2, hstripe: 3, dots: 4, floral: 5, jacket: 6 };
const PAT_BODY = 10, PAT_EYE = 11, PAT_HAIR = 12, PAT_NOLINE = 13, PAT_LOCK = 14, PAT_HEAD = 15, PAT_REAL = 16, PAT_CLOTH = 17; // LOCK: hair made in hair.js (plain colour, soft rim)
// The model's skin texture is already a tan colour; it is used only for its shading detail (divided by its own
// average, in linear colour), so each kid's skin colour from cast.js comes through as it is. Multiplying the
// tan texture by the skin colour made everyone very dark and orange.
const SKIN_BRIGHT = 1.0;
const SKIN_NORM = 'vec3(2.48, 5.38, 11.66)';

let lib = null;
const CLOTHES_V = 1; // bump when tools/mh/build_clothes.py is run again
const HEADS_V = 16; // bump when tools/mh/build_heads.py is run again

// ------------------------------------------------------------------------------------------------ loading
export function loadKids(base = 'models/chars/', onProgress) {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  let done = 0;
  const files = ['boy', 'girl', 'anims'];
  const heads = loadHeads(base.replace('chars/', 'heads/')), clothDir = base.replace('chars/', 'clothes/'), clothes = loadClothes(clothDir);
  return Promise.all([...files.map((f) => loader.loadAsync(base + f + '.glb').then((g) => { onProgress && onProgress(++done / files.length); return g; })), heads, clothes])
    .then(([boy, girl, anims, mh, mhc]) => {
      const bases = { boy: prepBase(boy), girl: prepBase(girl) };
      const animLeg = legLength(anims.scene);
      const clips = {};
      for (const k in CLIPS) {
        const c = THREE.AnimationClip.findByName(anims.animations, CLIPS[k]);
        if (c) clips[k] = { base: c, dur: c.duration };
      }
      lib = { bases, clips, animLeg, geo: {}, gradient: makeGradient(), mh, mhc, clothDir, headTex: {}, headDir: base.replace('chars/', 'heads/') };
      return true;
    });
}
export const kidsReady = () => !!lib;

// the real-looking heads (js/head.js makeRealHead); if they can't load, the kids keep the round cartoon heads
function loadHeads(dir) {
  const hairs = fetch(dir + 'hairs.bin?v=' + HEADS_V).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
  return Promise.all([fetch(dir + 'heads.json?v=' + HEADS_V).then((r) => r.json()), fetch(dir + 'heads.bin?v=' + HEADS_V).then((r) => r.arrayBuffer()), hairs])
    .then(([meta, buf, hairBuf]) => {
      const nv = meta.nv, ni = meta.ni; let o = 0;
      const uv = new Float32Array(buf, o, nv * 2); o += nv * 8;
      const w = new Float32Array(buf, o, nv); o += nv * 4;
      const idx = new Uint16Array(buf, o, ni); o += ni * 2 + (ni % 2 ? 2 : 0);
      const pos = [], nor = [];
      for (let k = 0; k < meta.kids.length; k++) { pos.push(new Float32Array(buf, o, nv * 3)); o += nv * 12; nor.push(new Int8Array(buf, o, nv * 4)); o += nv * 4; }
      return { meta, uv, w, idx, pos, nor, hairBuf };
    }).catch((e) => { console.warn('heads not loaded', e); return null; });
}
function headTexture(ci, small) {
  const key = ci + (small ? 's' : '');
  if (lib.headTex[key]) return lib.headTex[key];
  const t = new THREE.TextureLoader().load(lib.headDir + 'kid' + ci + (small ? '-s' : '') + '.jpg?v=' + HEADS_V);
  t.colorSpace = THREE.SRGBColorSpace; t.flipY = true; t.anisotropy = 4;
  return (lib.headTex[key] = t);
}

// MakeHuman's clothes and shoes, fitted to the kids by tools/mh/build_clothes.py. If they can't load, the kids keep
// the simple clothes from the model files.
function loadClothes(dir) {
  const get = (f, as) => fetch(dir + f + '?v=' + CLOTHES_V).then((r) => { if (!r.ok) throw new Error(f + ' ' + r.status); return r[as](); });
  return Promise.all([get('clothes.json', 'json'), get('clothes.bin', 'arrayBuffer')]).then(([meta, buf]) => ({ meta, buf }))
    .catch((e) => { console.warn('clothes not loaded', e); return null; });
}
const wears = (c) => (lib.mhc && lib.mhc.meta.kids[c.name]) || null;
const OLD_CLOTHES = new Set(['Tee', 'Sleeves', 'Collar', 'Trousers', 'Shorts', 'KneeShorts', 'Sneakers', 'Dupatta']);
function clothTexture(name, small) {
  const key = 'cloth-' + name + (small ? '-s' : '');
  if (lib.headTex[key]) return lib.headTex[key];
  const t = new THREE.TextureLoader().load(lib.clothDir + name + (small ? '-s' : '') + '.webp?v=' + CLOTHES_V);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (lib.headTex[key] = t);
}
// a skirt follows the legs: more towards the hem, each side with its own leg, so knees stay under it on the run
function swing(A, [r0, r1], refBones) {
  const pel = refBones.indexOf('pelvis'), L = refBones.indexOf('thigh_l'), R = refBones.indexOf('thigh_r');
  let top = -1e9, bot = 1e9; for (let i = r0; i < r1; i++) { top = Math.max(top, A.pos[i * 3 + 1]); bot = Math.min(bot, A.pos[i * 3 + 1]); }
  for (let i = r0; i < r1; i++) {
    const t = Math.min(1, Math.max(0, (top - A.pos[i * 3 + 1]) / (top - bot) - 0.12) / 0.5), leg = 0.66 * t * t * (3 - 2 * t);
    const s = Math.min(1, Math.max(0, A.pos[i * 3] / 0.2 + 0.5)), l = s * s * (3 - 2 * s);
    A.si.splice(i * 4, 4, pel, L, R, 0); A.sw.splice(i * 4, 4, 1 - leg, leg * l, leg * (1 - l), 0);
  }
}
// puts the fitted clothes on a kid and leaves out the skin they cover
function dress(w, refBones, A, bodyRange) {
  // the back of the old model's neck stays inside the new one
  for (let i = bodyRange[0]; i < bodyRange[1]; i++) if (A.pos[i * 3 + 1] > 0.565 && Math.abs(A.pos[i * 3]) < 0.15) {
    const u = Math.min(1, (A.pos[i * 3 + 1] - 0.565) / 0.03), z = A.pos[i * 3 + 2] + 0.035;
    if (z < 0) { A.pos[i * 3] *= 1 - 0.45 * u; A.pos[i * 3 + 2] = -0.035 + z * (1 - 0.6 * u); }
  }
  const { meta, buf } = lib.mhc, bone = meta.bones.map((b) => Math.max(0, refBones.indexOf(b)));
  const [b0, b1, i0, i1] = bodyRange, skin = new Uint8Array(buf, w.skin, w.nskin);
  if (w.nskin === b1 - b0) {
    for (let i = b0; i < b1; i++) if (skin[i - b0] === 2) for (let k = 0; k < 3; k++) A.pos[i * 3 + k] -= A.nor[i * 3 + k] * 0.026;
    // the old head is tucked away inside the new one: nothing that hangs on it is drawn, so no bits show at the nape
    const head = refBones.indexOf('Head'), old = new Uint8Array(b1 - b0);
    if (lib.mh) for (let i = b0; i < b1; i++) { let b = 0; for (let k = 1; k < 4; k++) if (A.sw[i * 4 + k] > A.sw[i * 4 + b]) b = k; if (A.si[i * 4 + b] === head) old[i - b0] = 1; }
    const keep = [];
    for (let t = 0; t < A.idx.length; t += 3) {
      const a = A.idx[t], b = A.idx[t + 1], d = A.idx[t + 2];
      if (t >= i0 && t < i1 && skin[a - b0] === 1 && skin[b - b0] === 1 && skin[d - b0] === 1) continue;
      if (t >= i0 && t < i1 && (old[a - b0] || old[b - b0] || old[d - b0])) continue;
      keep.push(a, b, d);
    }
    A.idx = keep;
  }
  for (const { g, rect: [ox, oy, sx, sy] } of w.pieces) {
    const G = meta.garments[g], n = G.nv, base = A.pos.length / 3;
    const P = new Int16Array(buf, G.pos, n * 3), N = new Int8Array(buf, G.nor, n * 3), U = new Uint16Array(buf, G.uv, n * 2), S = new Uint8Array(buf, G.si, n * 4), W = new Uint8Array(buf, G.sw, n * 4), I = new Uint16Array(buf, G.idx, G.ni);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) { A.pos.push(P[i * 3 + k] / 30000); A.nor.push(N[i * 3 + k] / 127); A.col.push(1); A.col2.push(1); }
      A.uv.push(ox + U[i * 2] / 65535 * sx, oy + U[i * 2 + 1] / 65535 * sy); A.pat.push(PAT_CLOTH, 0);
      for (let k = 0; k < 4; k++) { A.si.push(bone[S[i * 4 + k]]); A.sw.push(W[i * 4 + k] / 255); }
    }
    for (let i = 0; i < I.length; i++) A.idx.push(base + I[i]);
  }
}

// MakeHuman's hair for kid ki, placed on the new head the same way as the head itself
function realHair(ki, xf, headBone) {
  const K = lib.mh.meta.kids[ki], h = K && K.hair, buf = lib.mh.hairBuf;
  if (!h || !buf) return null;
  const n = h.nv; let o = h.off;
  const P = new Float32Array(buf, o, n * 3); o += n * 12;
  const N = new Int8Array(buf, o, n * 4); o += n * 4;
  const U = new Float32Array(buf, o, n * 2); o += n * 8;
  const I = new Uint32Array(buf, o, h.ni);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  const { em, s, f, zm, cx, ey, cz } = xf;
  for (let i = 0; i < n; i++) {
    pos[i * 3] = cx + f * (P[i * 3] - em[0]) * s; pos[i * 3 + 1] = ey + (P[i * 3 + 1] - em[1]) * s; pos[i * 3 + 2] = cz + f * (P[i * 3 + 2] - zm) * s;
    const nx = N[i * 4] / 127, ny = N[i * 4 + 1] / 127, nz = N[i * 4 + 2] / 127, l = Math.hypot(nx, ny, nz) || 1;
    nor[i * 3] = f * nx / l; nor[i * 3 + 1] = ny / l; nor[i * 3 + 2] = f * nz / l;
    si[i * 4] = headBone; sw[i * 4] = 1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(U), 2));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(I), 1));
  g.computeBoundingSphere();
  return { g, style: h.style };
}
function hairTexture(style, small) {
  const key = 'hair-' + style + (small ? '-s' : '');
  if (lib.headTex[key]) return lib.headTex[key];
  const t = new THREE.TextureLoader().load(lib.headDir + key + '.webp?v=' + HEADS_V);
  t.colorSpace = THREE.NoColorSpace; t.flipY = true; t.anisotropy = 4;
  return (lib.headTex[key] = t);
}

function legLength(root) {
  root.updateMatrixWorld(true);
  const pel = root.getObjectByName('pelvis'), foot = root.getObjectByName('foot_l');
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  pel.getWorldPosition(a); foot.getWorldPosition(b);
  return a.y - b.y;
}

function prepBase(g) {
  g.scene.updateMatrixWorld(true);
  const meshes = {};
  g.scene.traverse((o) => { if (o.isSkinnedMesh) meshes[o.name.replace(/_\d+$/, '').replace(/\.\d+$/, '')] = o; });
  const body = meshes.Body;
  const leg = legLength(g.scene);
  // standing height in the rest pose (head top to sole)
  const box = new THREE.Box3().setFromBufferAttribute(body.geometry.attributes.position);
  const foot = new THREE.Vector3();
  g.scene.getObjectByName('foot_l').getWorldPosition(foot);
  const tex = (m) => { const t = m && m.material && m.material.map; if (t) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; } return t || null; };
  const eyes = meshes.Eyes;
  let faceZ = 1;
  if (eyes) { const b = new THREE.Box3().setFromBufferAttribute(body.geometry.attributes.position); const e = new THREE.Box3().setFromBufferAttribute(eyes.geometry.attributes.position); faceZ = Math.sign((e.min.z + e.max.z) - (b.min.z + b.max.z)) || 1; }
  return { g, meshes, leg, height: box.max.y - Math.min(box.min.y, foot.y - 0.08), faceZ,
    maps: { body: softFace(tex(body)), eye: cuteEyes(), hair: tex(meshes.Hair_Long || meshes.Hair_SimpleParted) } };
}

// ------------------------------------------------------------------------------------------------ faces
// The model's skin texture has a grown-up's painted face (lipstick, eye shadow, freckles). Paint it over with
// plain skin, so the face is smooth; the friendly features (eyelids, lashes, a smile, rosy cheeks) are drawn
// on a small face picture over it (faceDecal), and the eyes get big shiny irises (cuteEyes).
const FACE = { x0: 0, y0: 0, size: 384 }; // where the face sits in the 1024 skin texture, in its pixels
const canvasTex = (c) => { const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; return t; };
function softFace(t) {
  if (!t || !t.image || typeof document === 'undefined') return t;
  const W = t.image.width || 1024, k = W / 1024;
  const c = document.createElement('canvas'); c.width = c.height = W;
  const x = c.getContext('2d'); x.drawImage(t.image, 0, 0, W, W); x.scale(k, k);
  const patch = (cx, cy, rx, ry, col, hard = 0.55, a = 1) => {
    x.save(); x.translate(cx, cy); x.scale(1, ry / rx);
    const g = x.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(hard, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`);
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, rx, 0, Math.PI * 2); x.fill(); x.restore();
  };
  patch(187, 222, 160, 132, '170,121,82', 0.62, 0.96);   // the whole face, smooth
  patch(187, 270, 52, 26, '170,121,82', 0.7);            // the painted lips
  patch(187, 228, 34, 30, '172,124,84', 0.85);             // the nose tip and nostrils
  for (const cx of [132, 245]) patch(cx, 181, 44, 34, '170,121,82', 0.55); // eye shadow round the eyes
  return canvasTex(c);
}
function cuteEyes() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#d99c8c'; x.fillRect(0, 0, 256, 256);
  let g = x.createRadialGradient(128, 128, 60, 128, 128, 96); g.addColorStop(0, '#fbf6f0'); g.addColorStop(1, '#d99c8c');
  x.fillStyle = g; x.beginPath(); x.arc(128, 128, 96, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#fbf6f0'; x.beginPath(); x.arc(128, 128, 62, 0, Math.PI * 2); x.fill();
  g = x.createRadialGradient(128, 136, 4, 128, 128, 42); g.addColorStop(0, '#24120a'); g.addColorStop(0.45, '#4a2512'); g.addColorStop(0.8, '#7a4120'); g.addColorStop(1, '#1d0e07');
  x.fillStyle = g; x.beginPath(); x.arc(128, 128, 42, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#0a0504'; x.beginPath(); x.arc(128, 130, 19, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#ffffff'; x.beginPath(); x.arc(112, 110, 11, 0, Math.PI * 2); x.fill();
  x.beginPath(); x.arc(147, 146, 5.5, 0, Math.PI * 2); x.fill();
  return canvasTex(c);
}
// The face on the new round head (js/head.js): big shiny eyes, soft raised brows, rosy cheeks and a smile.
// Drawn in the head's own units: X, Y from the head's middle in half-widths of the head (Y up).
// kind: 'boy', 'girl' or 'kanu' (the girl's face with fuller lashes, sparkling eyes, rosier cheeks, a small teep)
function chibiFace(kind, brow) {
  lib.chibi = lib.chibi || {};
  const key = kind + brow;
  if (lib.chibi[key] || typeof document === 'undefined') return lib.chibi[key] || null;
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  const P = (X, Y) => [256 + X * 256, 256 - Y * 256], L = (v) => v * 256;
  x.lineCap = 'round'; x.lineJoin = 'round';
  const girl = kind !== 'boy', kanu = kind === 'kanu';
  const ell = (X, Y, rw, rh, fill, rot = 0) => { const [px, py] = P(X, Y); x.fillStyle = fill; x.beginPath(); x.ellipse(px, py, L(rw), L(rh), rot, 0, Math.PI * 2); x.fill(); };
  // rosy cheeks
  for (const s of [-1, 1]) {
    const [px, py] = P(s * 0.5, -0.33), a = kanu ? 0.5 : girl ? 0.4 : 0.28;
    x.save(); x.translate(px, py); x.scale(1, 0.6);
    const g = x.createRadialGradient(0, 0, 0, 0, 0, L(0.16)); const bl = kanu ? '238,138,96' : '255,112,122'; g.addColorStop(0, `rgba(${bl},${a})`); g.addColorStop(1, `rgba(${bl},0)`);
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, L(0.16), 0, Math.PI * 2); x.fill(); x.restore();
  }
  // the eyes
  const EY = -0.07, EX = 0.335, RW = 0.155, RH = 0.2;
  for (const s of [-1, 1]) {
    const X = s * EX;
    ell(X, EY, RW, RH, '#fdf8f3');                                                     // white
    const [ix, iy] = P(X, EY - 0.012);
    const g = x.createLinearGradient(ix, iy - L(0.17), ix, iy + L(0.17));
    g.addColorStop(0, '#1a0d07'); g.addColorStop(0.55, kanu ? '#5a2c14' : '#4a2413'); g.addColorStop(1, kanu ? '#9a5a2a' : '#7c4520');
    x.fillStyle = g; x.beginPath(); x.ellipse(ix, iy, L(RW * 0.86), L(RH * 0.9), 0, 0, Math.PI * 2); x.fill();   // iris
    ell(X, EY - 0.01, RW * 0.4, RH * 0.45, '#0b0504');                                // pupil
    ell(X - 0.05, EY + 0.075, 0.045, 0.05, '#ffffff');                                 // shine
    ell(X + 0.05, EY - 0.075, 0.02, 0.022, '#ffffff');
    if (kanu) ell(X + 0.065, EY + 0.03, 0.012, 0.012, '#ffffff');                      // a little sparkle
    // upper lid: a soft dark line over the top of the eye, a little flick at the outer end for girls
    x.strokeStyle = '#2a140c'; x.lineWidth = girl ? 9 : 7;
    const [cx, cy] = P(X, EY);
    x.beginPath(); x.ellipse(cx, cy, L(RW * 1.03), L(RH * 1.02), 0, Math.PI * 1.08, Math.PI * 1.92); x.stroke();
    if (girl) {
      x.lineWidth = 5;
      const lashes = kanu ? [[0.04, 0.1, 0.05], [0.0, 0.135, 0.07], [-0.055, 0.155, 0.08]] : [[0.0, 0.13, 0.055], [-0.05, 0.15, 0.06]];
      for (const [dy, ox, l] of lashes) {
        const [lx, ly] = P(X + s * ox, EY + 0.13 + dy);
        x.beginPath(); x.moveTo(lx, ly); x.lineTo(lx + s * L(l * 0.7), ly - L(l * 0.55)); x.stroke();
      }
    }
    x.strokeStyle = 'rgba(80,40,28,0.35)'; x.lineWidth = 3;                             // soft lower lid
    x.beginPath(); x.ellipse(cx, cy, L(RW * 0.9), L(RH * 1.0), 0, Math.PI * 0.25, Math.PI * 0.75); x.stroke();
    // a soft, raised brow
    x.strokeStyle = brow; x.lineWidth = girl ? 5 : 7;
    const [b0x, b0y] = P(X - s * 0.13, EY + 0.3), [b1x, b1y] = P(X + s * 0.15, EY + 0.28), [bmx, bmy] = P(X, EY + 0.36);
    x.beginPath(); x.moveTo(b0x, b0y); x.quadraticCurveTo(bmx, bmy, b1x, b1y); x.stroke();
  }
  ell(0, -0.29, 0.03, 0.018, 'rgba(160,80,60,0.28)');                                  // a tiny nose
  // a happy smile
  const [m0x, m0y] = P(-0.1, -0.45), [m1x, m1y] = P(0.1, -0.45), [mcx, mcy] = P(0, -0.56);
  if (girl) {
    x.fillStyle = kanu ? '#b5483a' : '#b9474f';
    x.beginPath(); x.moveTo(m0x, m0y); x.quadraticCurveTo(mcx, mcy + L(0.03), m1x, m1y); x.quadraticCurveTo(mcx, m0y + L(0.015), m0x, m0y); x.fill();
    ell(0, -0.505, 0.035, 0.012, kanu ? 'rgba(240,160,120,0.8)' : 'rgba(255,150,160,0.8)');
  }
  x.strokeStyle = '#7d2c27'; x.lineWidth = 4.5;
  x.beginPath(); x.moveTo(m0x, m0y); x.quadraticCurveTo(mcx, mcy, m1x, m1y); x.stroke();
  if (kanu) ell(0, 0.27, 0.017, 0.017, '#d0142e');                                       // a small red teep
  return (lib.chibi[key] = canvasTex(c));
}
// face: 'boy', 'girl' or 'kanu' (the girl's face with longer lashes, rosier cheeks and a small red teep)
function faceDecal(kind) {
  lib.faces = lib.faces || {};
  if (lib.faces[kind] || typeof document === 'undefined') return lib.faces[kind] || null;
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  x.scale(S / FACE.size, S / FACE.size); x.translate(-FACE.x0, -FACE.y0);
  x.lineCap = 'round'; x.lineJoin = 'round';
  const girl = kind !== 'boy', kanu = kind === 'kanu';
  // rosy cheeks
  for (const cx of [100, 274]) {
    const g = x.createRadialGradient(cx, 236, 0, cx, 236, 34);
    const a = kanu ? 0.5 : girl ? 0.4 : 0.26;
    g.addColorStop(0, `rgba(255,105,120,${a})`); g.addColorStop(1, 'rgba(255,105,120,0)');
    x.fillStyle = g; x.beginPath(); x.arc(cx, 236, 34, 0, Math.PI * 2); x.fill();
  }
  // eyelids and lashes
  for (const cx of [132, 245]) {
    const s = cx < 187 ? -1 : 1; // outward, away from the nose
    x.strokeStyle = '#24120c'; x.lineWidth = girl ? 4.6 : 3.8;
    x.beginPath(); x.moveTo(cx - s * 26, 182); x.quadraticCurveTo(cx, 146, cx + s * 29, 176); x.stroke();
    if (girl) {
      x.lineWidth = 3.2;
      const lashes = kanu ? [[0.62, 9], [0.8, 11], [0.96, 12]] : [[0.78, 9], [0.95, 10]];
      for (const [t, l] of lashes) {
        // a point along the lid, and a short flick up and outwards
        const px = (1 - t) * (1 - t) * (cx - s * 26) + 2 * (1 - t) * t * cx + t * t * (cx + s * 29);
        const py = (1 - t) * (1 - t) * 182 + 2 * (1 - t) * t * 146 + t * t * 176;
        x.beginPath(); x.moveTo(px, py); x.lineTo(px + s * l * 0.75, py - l * 0.8); x.stroke();
      }
    }
    x.strokeStyle = 'rgba(70,35,24,0.35)'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(cx - s * 20, 196); x.quadraticCurveTo(cx, 206, cx + s * 22, 193); x.stroke();
  }
  // a happy smile
  if (girl) { x.fillStyle = kanu ? 'rgba(222,88,104,0.7)' : 'rgba(214,96,100,0.55)'; x.beginPath(); x.ellipse(187, 274, 10, 4, 0, 0, Math.PI * 2); x.fill(); }
  x.strokeStyle = '#7a2a26'; x.lineWidth = 3.4;
  x.beginPath(); x.moveTo(171, 265); x.quadraticCurveTo(187, 281, 203, 265); x.stroke();
  x.lineWidth = 2; x.beginPath(); x.moveTo(168, 263); x.lineTo(172, 266); x.moveTo(206, 263); x.lineTo(202, 266); x.stroke();
  if (kanu) { x.fillStyle = '#d0142e'; x.beginPath(); x.arc(187, 150, 4.2, 0, Math.PI * 2); x.fill(); }
  return (lib.faces[kind] = canvasTex(c));
}

function makeGradient() {
  // a smooth light ramp (no hard cel bands), with a soft shade side so faces don't go dark
  const d = new Uint8Array(16); for (let i = 0; i < 16; i++) { const t = i / 15; d[i] = Math.round(170 + 85 * t * t * (3 - 2 * t)); }
  const t = new THREE.DataTexture(d, d.length, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// ------------------------------------------------------------------------------------------------ merging
const hex = (c) => new THREE.Color(c);
function partList(c) {
  const parts = [[c.body || 'Body', PAT_BODY, hex(c.skin).multiplyScalar(SKIN_BRIGHT), hex(0), 0],
    ['Eyes', PAT_EYE, hex(0xffffff), hex(0), 0], ['Brows', PAT_NOLINE, hex(c.brows), hex(0), 0]];
  if (c.hair) parts.push([c.hair[0], PAT_HAIR, hex(c.hair[1]).multiplyScalar(2.2), hex(0), 0]);
  const w = wears(c);
  for (const [k, v] of Object.entries(c.pieces)) if (!w || !OLD_CLOTHES.has(k)) parts.push([k, PAT[v[2]] || 0, hex(v[0]), hex(v[1] || v[0]), v[3] || 10, v[4] || '']);
  return parts;
}

function mergedGeometry(ci) {
  if (lib.geo[ci]) return lib.geo[ci];
  const c = CAST[ci], B = lib.bases[c.base];
  const ref = B.meshes[c.body || 'Body'] || B.meshes.Body;
  const refBones = ref.skeleton.bones.map((b) => b.name);
  const refInvBind = ref.bindMatrix.clone().invert();
  const pelRef = refBones.indexOf('pelvis');
  const refInvPel = ref.skeleton.boneInverses[pelRef].clone().invert();
  const pos = [], nor = [], uv = [], si = [], sw = [], col = [], col2 = [], pat = [], idx = [], trim = [];
  let base = 0;
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  const range = {};
  for (const [name, p, ca, cb, sc, tr] of partList(c)) {
    // 'girl.Kameez': a piece from the other model file (same skeleton, same bone names)
    const [bn0, mn] = name.includes('.') ? name.split('.') : [c.base, name];
    const m = lib.bases[bn0] && lib.bases[bn0].meshes[mn];
    if (!m) { console.warn('missing piece', name); continue; }
    range[name] = [base, base + m.geometry.attributes.position.count, idx.length];
    const gm = m.geometry;
    // a matrix taking this piece's vertices into the reference body's bind space (pieces may carry their own
    // quantization transform in their bind matrices)
    const bn = m.skeleton.bones.map((b) => b.name);
    const pi = bn.indexOf('pelvis');
    const M = new THREE.Matrix4().multiplyMatrices(refInvBind, refInvPel).multiply(m.skeleton.boneInverses[pi]).multiply(m.bindMatrix);
    const NM = new THREE.Matrix3().getNormalMatrix(M);
    const remap = bn.map((name) => Math.max(0, refBones.indexOf(name)));
    const P = gm.attributes.position, N = gm.attributes.normal, U = gm.attributes.uv, SI = gm.attributes.skinIndex, SW = gm.attributes.skinWeight;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(M); pos.push(v.x, v.y, v.z);
      if (N) { n.fromBufferAttribute(N, i).applyMatrix3(NM).normalize(); nor.push(n.x, n.y, n.z); } else nor.push(0, 1, 0);
      if (U) uv.push(U.getX(i), U.getY(i)); else uv.push(0, 0);
      si.push(remap[SI.getX(i)], remap[SI.getY(i)], remap[SI.getZ(i)], remap[SI.getW(i)]);
      sw.push(SW.getX(i), SW.getY(i), SW.getZ(i), SW.getW(i));
      col.push(ca.r, ca.g, ca.b); col2.push(cb.r, cb.g, cb.b); pat.push(p, sc);
    }
    // trims: a lace band round the hem (hem), or buttons down the front (buttons)
    let lo = 1e9, hi = -1e9; for (let i = base; i < base + P.count; i++) { lo = Math.min(lo, pos[i * 3 + 1]); hi = Math.max(hi, pos[i * 3 + 1]); }
    const kind = tr === 'hem' ? 1 : tr === 'buttons' ? 2 : 0;
    for (let i = 0; i < P.count; i++) trim.push(kind === 1 ? lo + 0.055 : kind === 2 ? hi : -9, kind);
    if (gm.index) for (let i = 0; i < gm.index.count; i++) idx.push(base + gm.index.getX(i));
    else for (let i = 0; i < P.count; i++) idx.push(base + i);
    base += P.count;
  }
  const A = { pos, nor, uv, si, sw, col, col2, pat, idx, trim };
  shapeKid(c, ref, refBones, range, A);
  const w = wears(c), bodyName = c.body || 'Body';
  if (w) for (const n of ['Frock', 'Kameez']) if (range[n]) swing(A, range[n], refBones);
  if (w) dress(w, refBones, A, [range[bodyName][0], range[bodyName][1], range[bodyName][2], range.Eyes ? range.Eyes[2] : A.idx.length]);
  while (trim.length < pos.length / 3 * 2) trim.push(-9, 0); // the head and hair have none
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aUv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aCol2', new THREE.Float32BufferAttribute(col2, 3));
  g.setAttribute('aPat', new THREE.Float32BufferAttribute(pat, 2));
  g.setAttribute('aTrim', new THREE.Float32BufferAttribute(trim, 2));
  g.setIndex(pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(A.idx, 1) : new THREE.Uint16BufferAttribute(A.idx, 1));
  g.computeBoundingSphere();
  return (lib.geo[ci] = { g, ref, hair: A.hair || null });
}

// a kid's shape and hair: flatten the chest (the base body is a grown woman's), then make the hair from the
// head (js/hair.js), so it always fits: short crops for boys, plaits, a ponytail and ribbons for girls
// pushes a trouser or shorts mesh out from each leg's middle line: hardly at the waist, more lower down,
// and below the knee never narrower than at the knee (straight legs); the bottom edge is made level
function loosen(A, r, cx, tall, straight) {
  const [r0, r1] = r; let top = -1e9, bot = 1e9;
  for (let i = r0; i < r1; i++) { const y = A.pos[i * 3 + 1]; top = Math.max(top, y); bot = Math.min(bot, y); }
  const span = top - bot, NB = 20, sum = new Float64Array(2 * NB * 3);
  const bin = (y) => Math.min(NB - 1, Math.max(0, Math.floor((top - y) / span * NB)));
  for (let i = r0; i < r1; i++) { const sd = A.pos[i * 3] > cx ? 1 : 0, b = (sd * NB + bin(A.pos[i * 3 + 1])) * 3; sum[b] += A.pos[i * 3]; sum[b + 1] += A.pos[i * 3 + 2]; sum[b + 2]++; }
  const cen = (sd, b) => { const o = (sd * NB + b) * 3; return sum[o + 2] ? [sum[o] / sum[o + 2], sum[o + 1] / sum[o + 2]] : null; };
  const rad = new Float64Array(2 * NB);
  for (let i = r0; i < r1; i++) { const sd = A.pos[i * 3] > cx ? 1 : 0, b = bin(A.pos[i * 3 + 1]), c = cen(sd, b); rad[sd * NB + b] = Math.max(rad[sd * NB + b], Math.hypot(A.pos[i * 3] - c[0], A.pos[i * 3 + 2] - c[1])); }
  const knee = [0, 1].map((sd) => { let m = 0; for (let b = Math.floor(NB * 0.4); b < Math.floor(NB * 0.6); b++) m = Math.max(m, rad[sd * NB + b]); return m; });
  const hem = bot + tall * 0.012;
  for (let i = r0; i < r1; i++) {
    const x = A.pos[i * 3], y = A.pos[i * 3 + 1], z = A.pos[i * 3 + 2], sd = x > cx ? 1 : 0, c = cen(sd, bin(y));
    const t = (top - y) / span, dx = x - c[0], dz = z - c[1], d = Math.hypot(dx, dz) || 1e-6;
    const ease = Math.min(1, Math.max(0, (t - 0.12) / 0.5));
    let nd = d * (1 + (straight ? 0.05 + 0.2 * ease : 0.06 + 0.16 * ease));
    if (straight && t > 0.5) nd = Math.max(nd, knee[sd] * 1.12);
    let nx = c[0] + dx / d * nd; const nz = c[1] + dz / d * nd;
    const side = sd ? 1 : -1; if ((nx - cx) * side < tall * 0.004) nx = cx + side * tall * 0.004; // never across into the other leg
    A.pos[i * 3] = nx; A.pos[i * 3 + 2] = nz;
    if (y < hem) A.pos[i * 3 + 1] = hem;
  }
}

function shapeKid(c, ref, refBones, range, A) {
  const bodyName = c.body || 'Body';
  const [b0, b1, i0] = range[bodyName];
  const bodyIdx = [];
  const i1 = range.Eyes ? range.Eyes[2] : A.idx.length;
  for (let i = i0; i < i1; i++) bodyIdx.push(A.idx[i] - b0);
  const eye = [0, 0, 0];
  if (range.Eyes) {
    const [e0, e1] = range.Eyes;
    for (let i = e0; i < e1; i++) for (let k = 0; k < 3; k++) eye[k] += A.pos[i * 3 + k] / (e1 - e0);
  }
  const body = { pos: A.pos.slice(b0 * 3, b1 * 3), nor: A.nor.slice(b0 * 3, b1 * 3), idx: bodyIdx,
    si: A.si.slice(b0 * 4, b1 * 4), sw: A.sw.slice(b0 * 4, b1 * 4), bones: refBones, eye };
  const H = headFrame(body);
  const flat = chestFlattener(body, H.dom, refBones, H.f, 0);
  for (let i = 0; i < A.pos.length; i += 3) A.pos[i + 2] = flat(A.pos[i], A.pos[i + 1], A.pos[i + 2]);
  // a new round child's head (js/head.js): the old head is tucked away inside it, and the neck made a little fuller
  const neck = refBones.indexOf('neck_01');
  const real = !!(lib.mh && lib.mh.meta.kids[CAST.indexOf(c)]);
  const head = real ? makeRealHead(H, H.head, neck, lib.mh, CAST.indexOf(c), { neckCut: 0.9 }) : makeHead(H, H.head);
  const hc = head.frame.c, nPos = A.pos.length / 3;
  const domOf = (i) => { let b = -1, w = 0; for (let k = 0; k < 4; k++) if (A.sw[i * 4 + k] > w) { w = A.sw[i * 4 + k]; b = A.si[i * 4 + k]; } return b; };
  const cloth = new Uint8Array(nPos); // clothes (a collar, a top) are never pulled in with the old head
  if (c.pieces) for (const nm of Object.keys(c.pieces)) if (range[nm]) cloth.fill(1, range[nm][0], range[nm][1]);
  for (let i = 0; i < nPos; i++) {
    const d = domOf(i);
    if (cloth[i] && d === H.head) continue;
    if (d === H.head) { for (let k = 0; k < 3; k++) A.pos[i * 3 + k] = hc[k] + (A.pos[i * 3 + k] - hc[k]) * 0.25; }
    else if (d === neck) { const k = real ? 0.97 : 1.04; A.pos[i * 3] = H.cx + (A.pos[i * 3] - H.cx) * k; A.pos[i * 3 + 2] = H.cz + (A.pos[i * 3 + 2] - H.cz) * k; }
  }
  // the skin under the top sits a little further in, so it never shows through the cloth at the collar or the waist
  if (real) {
    const torso = new Set(['pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r'].map((n) => refBones.indexOf(n)));
    let lo = 1e9, hi = -1e9; for (let i = b0; i < b1; i++) { lo = Math.min(lo, A.pos[i * 3 + 1]); hi = Math.max(hi, A.pos[i * 3 + 1]); }
    const d = (hi - lo) * 0.024;
    for (let i = b0; i < b1; i++) if (torso.has(domOf(i))) for (let k = 0; k < 3; k++) A.pos[i * 3 + k] -= A.nor[i * 3 + k] * d;
    // trousers and shorts: loose and straight like kids' clothes, with a clean level hem, not tight leggings
    for (const nm of ['Trousers', 'Shorts', 'KneeShorts']) if (range[nm]) loosen(A, range[nm], H.cx, hi - lo, nm === 'Trousers');
    // pieces worn over the top (a dupatta, a collar, sleeves) sit a little outside it, so the top never cuts through them
    for (const [nm, amt] of [['Dupatta', 0.018], ['Collar', 0.006], ['Sleeves', 0.004]]) if (range[nm]) for (let i = range[nm][0]; i < range[nm][1]; i++) for (let k = 0; k < 3; k++) A.pos[i * 3 + k] += A.nor[i * 3 + k] * (hi - lo) * amt;
    // the top's hem sits just outside the waistband, so the two never cut through each other
    if (range.Tee) {
      const [t0, t1] = range.Tee; let ty = 1e9; for (let i = t0; i < t1; i++) ty = Math.min(ty, A.pos[i * 3 + 1]);
      for (let i = t0; i < t1; i++) { const u = 1 - Math.min(1, (A.pos[i * 3 + 1] - ty) / ((hi - lo) * 0.08)); if (u > 0) for (const k of [0, 2]) A.pos[i * 3 + k] += A.nor[i * 3 + k] * (hi - lo) * 0.01 * u; }
    }
  }
  // a child's flat front: at chest height nothing sits further forward than the middle of the chest, for every kid
  if (real) {
    let y0 = 1e9, y1 = -1e9; for (let i = b0; i < b1; i++) { y0 = Math.min(y0, A.pos[i * 3 + 1]); y1 = Math.max(y1, A.pos[i * 3 + 1]); }
    const top = wears(c) ? null : range.Tee || range.Kameez; let t0 = 1e9, t1 = -1e9;
    if (top) for (let i = top[0]; i < top[1]; i++) { t0 = Math.min(t0, A.pos[i * 3 + 1]); t1 = Math.max(t1, A.pos[i * 3 + 1]); }
    const Ht = y1 - y0, NB = 24, zc = new Float32Array(NB).fill(-1e9);
    const ya = top ? t1 - (t1 - t0) * 0.62 : y0 + Ht * 0.62, yb = top ? t1 - (t1 - t0) * 0.04 : y0 + Ht * 0.8;
    for (let i = 0; i < A.pos.length; i += 3) { const y = A.pos[i + 1]; if (y < ya || y >= yb || Math.abs(A.pos[i] - H.cx) > Ht * 0.015) continue; const b = Math.floor((y - ya) / (yb - ya) * NB); zc[b] = Math.max(zc[b], A.pos[i + 2] * H.f); }
    for (let b = 0; b < NB; b++) if (zc[b] < -1e8) zc[b] = b ? zc[b - 1] : -1e9;
    // the body's skin is flattened, and every layer of cloth over it moves by the same amount, so the gaps between layers stay
    const NX = 16, sh = new Float32Array(NX * NB), cnt = new Float32Array(NX * NB);
    const cellOf = (x, y) => { const ix = Math.floor(((x - H.cx) / (Ht * 0.1) * 0.5 + 0.5) * NX), iy = Math.floor((y - ya) / (yb - ya) * NB); return ix < 0 || ix >= NX || iy < 0 || iy >= NB ? -1 : iy * NX + ix; };
    const outer = new Float32Array(NX * NB).fill(-1e9); // the outermost layer in each cell sets how far that cell moves
    for (let i = 0; i < A.pos.length; i += 3) { const c = cellOf(A.pos[i], A.pos[i + 1]); if (c >= 0) outer[c] = Math.max(outer[c], A.pos[i + 2] * H.f); }
    for (let c = 0; c < outer.length; c++) {
      if (outer[c] < -1e8) continue;
      const iy = Math.floor(c / NX), ix = c % NX, t = (iy + 0.5) / NB, ax = Math.abs((ix + 0.5) / NX - 0.5) * 2 * Ht * 0.1;
      if (zc[iy] < -1e8) continue;
      const over = outer[c] - zc[iy]; if (over <= 0) continue;
      const wy = Math.sin(Math.PI * t), wx = Math.min(1, ax / (Ht * 0.02));
      sh[c] = -over * 0.85 * wy * wx * H.f; cnt[c] = 1;
    }
    for (let it = 0; it < 2; it++) { const s2 = sh.slice(); for (let iy = 0; iy < NB; iy++) for (let ix = 0; ix < NX; ix++) { let a = 0, w = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = ix + dx, Y = iy + dy; if (X < 0 || X >= NX || Y < 0 || Y >= NB) continue; a += s2[Y * NX + X]; w++; } sh[iy * NX + ix] = a / w; } }
    for (let i = 0; i < A.pos.length; i += 3) {
      if ((A.pos[i + 2] - H.cz) * H.f <= 0) continue; // the back is left as it is
      const c = cellOf(A.pos[i], A.pos[i + 1]); if (c < 0 || !sh[c]) continue;
      A.pos[i + 2] += sh[c];
      const v = i / 3; if (v >= b0 && v < b1) A.pos[i + 2] -= H.f * Ht * 0.004; // and the skin stays a little under the cloth
      if (A.nor[i + 2] * H.f > 0) { const m = Math.min(1, Math.abs(sh[c]) / (Ht * 0.01)) * 0.8, nx = A.nor[i] * (1 - m), ny = A.nor[i + 1] * (1 - m), nz = A.nor[i + 2] * (1 - m) + H.f * m, nl = Math.hypot(nx, ny, nz) || 1; A.nor[i] = nx / nl; A.nor[i + 1] = ny / nl; A.nor[i + 2] = nz / nl; }
    }
  }
  for (const r of ['Eyes', 'Brows']) if (range[r]) for (let i = range[r][0]; i < range[r][1]; i++) for (let k = 0; k < 3; k++) A.pos[i * 3 + k] = hc[k];
  const skin = hex(c.skin).multiplyScalar(SKIN_BRIGHT), h0 = A.pos.length / 3;
  for (let i = 0; i < head.pos.length / 3; i++) {
    A.pos.push(head.pos[i * 3], head.pos[i * 3 + 1], head.pos[i * 3 + 2]); A.nor.push(head.nor[i * 3], head.nor[i * 3 + 1], head.nor[i * 3 + 2]);
    A.uv.push(head.uv[i * 2], head.uv[i * 2 + 1]); A.si.push(...head.si.slice(i * 4, i * 4 + 4)); A.sw.push(...head.sw.slice(i * 4, i * 4 + 4));
    A.col.push(skin.r, skin.g, skin.b); A.col2.push(skin.r, skin.g, skin.b); A.pat.push(real ? PAT_REAL : PAT_HEAD, 0);
  }
  for (const k of head.idx) A.idx.push(h0 + k);
  if (real && head.xf) { A.hair = realHair(CAST.indexOf(c), head.xf, H.head); if (A.hair) return; }
  if (!c.hairdo) return;
  // the hair is made from the new head, with the rest of the body (for the shoulders) less its old head
  const keep = [], map = new Int32Array(b1 - b0).fill(-1);
  for (let i = b0; i < b1; i++) if (domOf(i) !== H.head) { map[i - b0] = keep.length; keep.push(i); }
  const nh = head.nHead || head.pos.length / 3, hIdx = head.nHead ? head.idx.filter((_, t, I) => I[t - t % 3] < nh && I[t - t % 3 + 1] < nh && I[t - t % 3 + 2] < nh) : head.idx;
  const hb = { pos: head.pos.slice(0, nh * 3), nor: head.nor.slice(0, nh * 3), idx: [...hIdx], si: head.si.slice(0, nh * 4), sw: head.sw.slice(0, nh * 4), bones: refBones,
    eye: [hc[0], head.frame.eyeY, hc[2] + head.frame.rz * H.f] };
  const off = nh;
  for (const i of keep) { hb.pos.push(A.pos[i * 3], A.pos[i * 3 + 1], A.pos[i * 3 + 2]); hb.nor.push(A.nor[i * 3], A.nor[i * 3 + 1], A.nor[i * 3 + 2]); hb.si.push(...A.si.slice(i * 4, i * 4 + 4)); hb.sw.push(...A.sw.slice(i * 4, i * 4 + 4)); }
  for (let t = 0; t < bodyIdx.length; t += 3) {
    const a = map[bodyIdx[t]], b = map[bodyIdx[t + 1]], d = map[bodyIdx[t + 2]];
    if (a >= 0 && b >= 0 && d >= 0) hb.idx.push(off + a, off + b, off + d);
  }
  for (const part of makeHair(hb, c.hairdo)) {
    const start = A.pos.length / 3, ca = hex(part.color);
    for (let i = 0; i < part.pos.length / 3; i++) {
      A.pos.push(part.pos[i * 3], part.pos[i * 3 + 1], part.pos[i * 3 + 2]);
      A.nor.push(part.nor[i * 3], part.nor[i * 3 + 1], part.nor[i * 3 + 2]);
      A.uv.push(0, 0);
      A.si.push(part.si[i * 4], part.si[i * 4 + 1], part.si[i * 4 + 2], part.si[i * 4 + 3]);
      A.sw.push(part.sw[i * 4], part.sw[i * 4 + 1], part.sw[i * 4 + 2], part.sw[i * 4 + 3]);
      const sh = part.shade ? part.shade[i] : 1;
      A.col.push(ca.r * sh, ca.g * sh, ca.b * sh); A.col2.push(ca.r * sh, ca.g * sh, ca.b * sh); A.pat.push(part.pat === 'hair' ? PAT_LOCK : 0, 10);
    }
    for (const k of part.idx) A.idx.push(start + k);
  }
}

// bigger, rounder eyes: widen each eye opening (and the eyeball behind it) a little, and lift the brows, so the
// faces read as friendly children rather than grown-ups
function openEyes(A, range, [b0, b1]) {
  const [e0, e1] = range.Eyes, P = A.pos;
  let cx = 0; for (let i = e0; i < e1; i++) cx += P[i * 3] / (e1 - e0);
  const eyes = [-1, 1].map((side) => {
    const c = [0, 0, 0], lo = [1e9, 1e9], hi = [-1e9, -1e9]; let n = 0;
    for (let i = e0; i < e1; i++) { if ((P[i * 3] - cx) * side <= 0) continue; n++; for (let k = 0; k < 3; k++) c[k] += P[i * 3 + k];
      lo[0] = Math.min(lo[0], P[i * 3]); hi[0] = Math.max(hi[0], P[i * 3]); lo[1] = Math.min(lo[1], P[i * 3 + 1]); hi[1] = Math.max(hi[1], P[i * 3 + 1]); }
    for (let k = 0; k < 3; k++) c[k] /= n || 1;
    return { c, hw: Math.max(1e-4, (hi[0] - lo[0]) / 2), hh: Math.max(1e-4, (hi[1] - lo[1]) / 2) };
  });
  const grow = (i, e, amt) => {
    const dx = P[i * 3] - e.c[0], dy = P[i * 3 + 1] - e.c[1], R = e.hw * 1.7;
    const d = Math.hypot(dx / R, dy / R * 1.4); if (d >= 1) return false;
    const f = 1 + amt * (1 - d) * (1 - d); P[i * 3] = e.c[0] + dx * f; P[i * 3 + 1] = e.c[1] + dy * f * 1.12; return true;
  };
  for (const e of eyes) {
    for (let i = b0; i < b1; i++) if (Math.abs(P[i * 3 + 2] - e.c[2]) < e.hw * 1.6) grow(i, e, 0.28);
    for (let i = e0; i < e1; i++) if ((P[i * 3] - cx) * (e.c[0] - cx) > 0) { const dx = P[i * 3] - e.c[0], dy = P[i * 3 + 1] - e.c[1]; P[i * 3] = e.c[0] + dx * 1.24; P[i * 3 + 1] = e.c[1] + dy * 1.32; }
  }
  if (range.Brows) {                                   // lift the brows a little, the inner ends most, for a soft open look
    const [r0, r1] = range.Brows, hh = eyes[0].hh, span = Math.abs(eyes[1].c[0] - eyes[0].c[0]) * 0.9;
    for (let i = r0; i < r1; i++) { const inner = Math.max(0, 1 - Math.abs(P[i * 3] - cx) / span); P[i * 3 + 1] += hh * (0.18 + 0.3 * inner); }
  }
}

// ------------------------------------------------------------------------------------------------ materials
// Cloth over legs, hair over the back: where the kid's own thighs and back are this frame, in the mesh's own space.
// The shaders keep a skirt outside the thighs and long hair outside the back, whatever the pose.
const REST = { hip: 0.15, knee: 0.095 }; // how far the trousers stand off the middle of the leg, at the front
function bodyUniforms() {
  const v = () => [new THREE.Vector3(), new THREE.Vector3()];
  return { legA: { value: v() }, legB: { value: v() }, legF: { value: v() }, backA: { value: new THREE.Vector3() }, backB: { value: new THREE.Vector3() }, backF: { value: new THREE.Vector3(0, 0, -1) }, backM: { value: new THREE.Vector3() } };
}
const _inv = new THREE.Matrix4(), _m = new THREE.Matrix4();
function trackBody(mesh, u) {
  const sk = mesh.skeleton, ix = mesh.userData.ix || (mesh.userData.ix = Object.fromEntries(['thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'pelvis', 'neck_01', 'spine_02', 'spine_03'].map((n) => [n, sk.bones.findIndex((b) => b.name === n)])));
  _inv.copy(mesh.matrixWorld).invert();
  const at = (n, out) => out.setFromMatrixPosition(sk.bones[ix[n]].matrixWorld).applyMatrix4(_inv);
  const turn = (n, out, z) => { _m.multiplyMatrices(_inv, sk.bones[ix[n]].matrixWorld).multiply(sk.boneInverses[ix[n]]).multiply(mesh.bindMatrix); return out.set(0, 0, z).transformDirection(_m); };
  ['_l', '_r'].forEach((s, i) => { at('thigh' + s, u.legA.value[i]); at('calf' + s, u.legB.value[i]); turn('thigh' + s, u.legF.value[i], 1); });
  at('pelvis', u.backA.value); at('neck_01', u.backB.value); at('spine_03', u.backM.value); turn('spine_02', u.backF.value, -1);
}
const SKIRT_GLSL = `
if (aTrim.y > 0.5 && aTrim.y < 1.5) {
  float fr = position.z + 0.05, sg = fr > 0.0 ? 1.0 : -1.0, on = smoothstep(0.0, 0.07, abs(fr));
  for (int i = 0; i < 2; i++) {
    vec3 ax = legB[i] - legA[i]; float tt = dot(transformed - legA[i], ax) / dot(ax, ax);
    vec3 un = normalize(ax), ff = normalize(legF[i] - un * dot(legF[i], un)), d = transformed - legA[i] - ax * tt;
    float deep = (sg > 0.0 ? mix(${REST.hip}, ${REST.knee}, clamp(tt, 0.0, 1.0)) : 0.115) + 0.022, s = abs(dot(d, cross(un, ff))), wd = 0.105;
    float need = s < wd ? deep * sqrt(1.0 - s * s / (wd * wd)) : -(s - wd) * 1.5;            // over the top of the leg, falling away at its sides
    transformed += ff * sg * max(0.0, need - dot(d, ff) * sg) * on * smoothstep(0.0, 0.2, tt);
  }
}`;
const HAIR_GLSL = `
{
  vec3 ax = backB - backA, un = normalize(ax), ff = normalize(backF - un * dot(backF, un)), d = transformed - backA; float al = clamp(dot(d, ax) / dot(ax, ax), 0.0, 1.0); d -= un * dot(d, un);
  float deep = -(position.z + 0.05), low = (1.0 - smoothstep(0.52, 0.6, position.y)) * smoothstep(0.04, 0.1, deep);
  float bow = max(0.0, dot(backM - backA, ff) + 0.05) * 4.0 * al * (1.0 - al);     // a bent back is rounder (spine_03 sits 0.05 forward when straight)
  float need = 0.178 + bow * 0.62 + clamp(deep - 0.1, 0.0, 0.1) * 0.4;
  transformed += ff * max(0.0, need - dot(d, ff)) * low * (1.0 - smoothstep(0.17, 0.25, abs(dot(d, cross(un, ff)))));
}`;
function kidMaterial(B, night, c, ci, small) {
  const m = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: lib.gradient });
  const worn = wears(c);
  if (worn) m.side = THREE.DoubleSide; // the inside of a sleeve or a trouser leg can be seen
  const face = chibiFace(c.face || (c.base === 'girl' ? 'girl' : 'boy'), '#' + new THREE.Color(c.brows || 0x3a271d).getHexString());
  const u = m.userData.u = {
    mapBody: { value: B.maps.body }, mapEye: { value: B.maps.eye }, mapHair: { value: B.maps.hair },
    mapReal: { value: lib.mh ? headTexture(ci, small) : null }, mapCloth: { value: worn ? clothTexture(worn.tex, small) : null }, mapFace: { value: face }, faceOn: { value: face ? 1 : 0 }, faceRect: { value: new THREE.Vector4(FACE.x0 / 1024, FACE.y0 / 1024, FACE.size / 1024, FACE.size / 1024) },
    faceZ: { value: B.faceZ }, unitH: { value: B.height },
    rimCol: { value: new THREE.Color(night ? 0x9fb8ff : 0xfff1d6) }, rimAmt: { value: night ? 0.55 : 0.4 },
    glowCol: { value: new THREE.Color(0xff3b1f) }, glowAmt: { value: 0 },
  };
  if (worn) Object.assign(u, bodyUniforms());
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    if (worn) sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 legA[2]; uniform vec3 legB[2]; uniform vec3 legF[2];').replace('#include <skinning_vertex>', '#include <skinning_vertex>' + SKIRT_GLSL);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 aUv; attribute vec3 aCol; attribute vec3 aCol2; attribute vec2 aPat; attribute vec2 aTrim;
varying vec2 vUv2; varying vec3 vCol; varying vec3 vCol2; varying vec2 vPat; varying vec3 vRest; varying vec2 vTrim;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vUv2 = aUv; vCol = aCol; vCol2 = aCol2; vPat = aPat; vRest = position; vTrim = aTrim;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D mapBody; uniform sampler2D mapEye; uniform sampler2D mapHair; uniform sampler2D mapFace; uniform sampler2D mapReal; uniform sampler2D mapCloth;
uniform float faceOn; uniform vec4 faceRect; uniform float faceZ; uniform float unitH;
uniform vec3 rimCol; uniform float rimAmt; uniform vec3 glowCol; uniform float glowAmt;
varying vec2 vUv2; varying vec3 vCol; varying vec3 vCol2; varying vec2 vPat; varying vec3 vRest; varying vec2 vTrim;
float aaStep(float e, float x) { float w = fwidth(x) * 0.75 + 1e-4; return smoothstep(e - w, e + w, x); }`)
      .replace('#include <map_fragment>', `
vec3 base = vCol;
float pid = vPat.x; float faceShine = 0.0;
if (pid > 9.5) {
  if (pid < 10.5) base = vCol * mix(vec3(1.0), clamp(texture2D(mapBody, vUv2).rgb * ${SKIN_NORM}, 0.0, 1.5), 0.45);
  else if (pid > 16.5) base = texture2D(mapCloth, vUv2).rgb;                              // MakeHuman's clothes and shoes
  else if (pid > 15.5) { base = texture2D(mapReal, vUv2).rgb; base = mix(vec3(dot(base, vec3(0.3, 0.59, 0.11))), base, 1.14) * vec3(1.0, 0.97, 0.93); }                            // the real-looking head and eyes
  else if (pid > 14.5) {                                                                // the round head and its face
    if (faceOn > 0.5 && vUv2.x >= 0.0) { vec4 d = texture2D(mapFace, vUv2); base = mix(base, d.rgb, d.a); faceShine = d.a * smoothstep(0.85, 0.97, min(d.r, d.b)); }
  }
  else if (pid < 11.5) base = texture2D(mapEye, vUv2).rgb;
  else if (pid < 12.5) base = texture2D(mapHair, vUv2).rgb * vCol;
} else if (pid > 0.5) {
  float s = vPat.y; vec3 p = vRest * s; float k = 0.0;
  if (pid < 1.5) k = 0.5 * (aaStep(0.5, fract(p.x)) + aaStep(0.5, fract(p.y)));        // checks (gamcha, lungi)
  else if (pid < 2.5) k = aaStep(0.5, fract(p.x + p.z));                                 // stripes
  else if (pid < 3.5) k = aaStep(0.5, fract(p.y));                                       // hoops
  else if (pid < 4.5) { vec2 q = fract(vec2(p.x + p.z * 0.6, p.y)) - 0.5; k = 1.0 - aaStep(0.24, length(q)); } // dots
  else if (pid < 5.5) {                                                                  // little flowers
    float ring = floor(1.885 * s + 0.5), rad = length(vRest.xz + vec2(0.0, 0.05));       // set out round the skirt, so none are smeared at the sides
    vec2 cell = vec2(atan(vRest.x, vRest.z + 0.05) / 6.28318 * ring, p.y); cell.x += 0.5 * floor(cell.y);
    vec2 q = fract(cell) - 0.5; q.x *= 6.28318 * rad * s / ring; float r = length(q), an = atan(q.y, q.x);
    float petal = 0.27 * (0.55 + 0.45 * cos(5.0 * an));
    k = 1.0 - aaStep(petal, r);
    if (r < 0.08) { base = vec3(1.0, 0.82, 0.25); k = -1.0; }
  } else {                                                                               // an open jacket over a top
    float w = unitH * 0.017 + max(0.0, unitH * 0.22 - vRest.y) * 0.09;                   // the opening widens a little lower down (y is 0 at the middle of the body)
    float front = step(0.0, vRest.z * faceZ);
    float inner = front * (1.0 - aaStep(w, abs(vRest.x)));
    float edge = front * (1.0 - aaStep(unitH * 0.004, abs(abs(vRest.x) - w)));
    base = mix(vCol, vCol2, inner) * (1.0 - 0.35 * edge);
    k = -2.0;
  }
  if (k > -0.5) base = mix(vCol, vCol2, k);
}
if (vTrim.y > 0.5 && vTrim.y < 1.5) {                                                   // a lace band round the hem, scalloped
  float edge = vTrim.x + 0.012 * sin(atan(vRest.x, vRest.z) * 28.0);
  float lace = 1.0 - aaStep(edge, vRest.y);
  float holes = 1.0 - aaStep(0.006, length(fract(vec2(atan(vRest.x, vRest.z) * 4.5, vRest.y * 55.0)) - 0.5) * 0.04);
  base = mix(base, mix(vec3(1.0, 0.98, 0.95), base, 0.25 * holes), lace);
} else if (vTrim.y > 1.5) {                                                             // buttons and a placket down the front
  float front = step(0.0, vRest.z * faceZ);
  float pl = front * (1.0 - aaStep(unitH * 0.004, abs(abs(vRest.x) - unitH * 0.012)));
  vec2 q = vec2(vRest.x, fract((vTrim.x - vRest.y) / (unitH * 0.045)) * unitH * 0.045 - unitH * 0.03);
  float btn = front * step(unitH * 0.05, vTrim.x - vRest.y) * (1.0 - aaStep(unitH * 0.0075, length(q)));
  base = mix(base * (1.0 - 0.18 * pl), vec3(0.93, 0.9, 0.85), btn);
}
diffuseColor.rgb *= base;`)
      .replace('#include <opaque_fragment>', `
float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
outgoingLight += rimCol * rim * rimAmt * (pid > 16.5 ? 0.35 : pid > 15.5 ? 0.12 : pid > 10.5 && pid < 11.5 ? 0.0 : pid > 13.5 && pid < 14.5 ? 0.06 : pid > 9.5 ? 0.3 : 0.5);
outgoingLight += glowCol * (rim * 1.6 + 0.12) * glowAmt;
outgoingLight += vec3(faceShine) * 0.45;
if (pid > 13.5 && pid < 14.5) { float fv = dot(normal, normalize(vViewPosition)); outgoingLight += vec3(0.42, 0.3, 0.22) * smoothstep(0.62, 0.9, fv) * (1.0 - smoothstep(0.9, 1.0, fv)) * 0.35; } // a soft shine on the hair                                                 // the shine in the eyes
float key = max(dot(normal, normalize(vec3(-0.35, 0.55, 0.75))), 0.0);
outgoingLight *= 0.7 + 0.45 * key;                                                   // a soft key light from above, for shape
if (pid > 15.5 && pid < 16.5) outgoingLight = mix(outgoingLight, base * 0.8, 0.06);                // soft fill on the real face
else if (pid > 14.5 && pid < 15.5) outgoingLight = mix(outgoingLight, base * 0.9, 0.25);            // a soft, evenly lit face
outgoingLight = min(outgoingLight, base * 1.25 + vec3(0.06) + vec3(faceShine) * 0.45 + glowCol * glowAmt * 2.0); // a lamp held close never bleaches the kid white
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'kid-toon-13' + (worn ? 'w' : '');
  return m;
}

function outlineMaterial() {
  const m = new THREE.MeshBasicMaterial({ color: 0x1b1210, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aPat;')
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
float ow = aPat.x > 14.5 && aPat.x < 15.5 ? 0.0045 : 0.0;
transformed += normalize(objectNormal) * ow;
if (ow == 0.0) transformed = vec3(0.0); // only the head has an outline`);
  };
  m.customProgramCacheKey = () => 'kid-outline-4';
  return m;
}

// ------------------------------------------------------------------------------------------------ the kid
const shadowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();

export class Kid {
  constructor(ci, { night = false, outline = true } = {}) {
    ci = ((ci % CAST.length) + CAST.length) % CAST.length;
    const c = CAST[ci], B = lib.bases[c.base];
    this.ci = ci;
    this.group = new THREE.Group();
    const { g, ref, hair } = mergedGeometry(ci);
    // a private copy of the skeleton for this kid
    const bones = cloneBones(B.g.scene, ref.skeleton.bones);
    const skel = new THREE.Skeleton(bones.list, ref.skeleton.boneInverses.map((m) => m.clone()));
    this.mat = kidMaterial(B, night, c, ci, !outline); this.small = !outline;
    if (lib.mh) outline = false; // the real heads have no ink outline
    const mesh = this.mesh = new THREE.SkinnedMesh(g, this.mat);
    mesh.add(bones.root);
    mesh.bind(skel, ref.bindMatrix.clone());
    mesh.frustumCulled = false;
    if (wears(c) && (c.pieces.Frock || c.pieces.Kameez)) mesh.onBeforeRender = () => trackBody(mesh, this.mat.userData.u);
    this.model = new THREE.Group();
    this.model.add(mesh);
    if (hair) {
      // MakeHuman's hair strands: the picture is grey, so the kid's own hair colour shows through
      const hc = new THREE.Color(c.hairdo ? c.hairdo.color : 0x1b1310).multiplyScalar(2.2);
      this.hairMat = new THREE.MeshStandardMaterial({ map: hairTexture(hair.style, this.small), color: hc, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.55, metalness: 0 });
      const hm = this.hairMesh = new THREE.SkinnedMesh(hair.g, this.hairMat);
      if (/long|braid|pony/.test(hair.style)) {
        const hu = bodyUniforms();
        this.hairMat.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, hu); sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 backA; uniform vec3 backB; uniform vec3 backF; uniform vec3 backM;').replace('#include <skinning_vertex>', '#include <skinning_vertex>' + HAIR_GLSL); };
        this.hairMat.customProgramCacheKey = () => 'kid-longhair-2';
        hm.onBeforeRender = () => trackBody(hm, hu);
      }
      hm.bind(skel, ref.bindMatrix.clone()); hm.frustumCulled = false;
      this.model.add(hm);
      if (c.hairdo && c.hairdo.flowers) this.addFlowers(hair.g, c.hairdo.flowers, skel, ref.bindMatrix);
    }
    if (outline) {
      const ol = this.outline = new THREE.SkinnedMesh(g, outlineMaterial());
      ol.bind(skel, ref.bindMatrix.clone());
      ol.frustumCulled = false;
      this.model.add(ol);
    }
    this.scale = c.h / B.height;
    this.model.scale.setScalar(this.scale);
    this.group.add(this.model);
    this.height = c.h;
    // blob shadow
    const sh = this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = 0.02; sh.renderOrder = 1;
    this.group.add(sh);
    this.bones = bones.byName;
    this.hand = bones.byName.hand_r;
    this.headBone = bones.byName.Head;
    if (this.headBone) this.headBone.scale.setScalar(c.head || 1.1); // a child's head is big for the body
    // animations: lower body (legs, hips) and upper body play separately, so a kid can run and reach at once
    const mixer = this.mixer = new THREE.AnimationMixer(bones.root);
    const ratio = B.leg / lib.animLeg;
    this.act = {};
    for (const k in lib.clips) {
      const { L, U } = splitClip(lib.clips[k].base, ratio, k);
      const aL = mixer.clipAction(L), aU = mixer.clipAction(U);
      for (const a of [aL, aU]) {
        if (ONCE.has(k)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
        a.play(); a.setEffectiveWeight(0);
      }
      this.act[k] = { L: aL, U: aU, wL: 0, wU: 0, dur: lib.clips[k].dur };
    }
    this.act.idle.wL = this.act.idle.wU = 1;
    const off = Math.random();
    for (const k of ['idle', 'jog', 'sprint', 'walk']) if (this.act[k]) this.act[k].L.time = this.act[k].U.time = off * this.act[k].dur;
    this.once = null; this.onceT = 0;
    this.glow = 0;
  }

  // play a one-off clip: 'jab' (touch), 'shout' (calling Chiclet), 'hit' (caught), 'wave'
  play(k, upperOnly = true, speed = 1) {
    const a = this.act[k];
    if (!a) return;
    for (const p of upperOnly ? ['U'] : ['L', 'U']) { a[p].reset(); a[p].setEffectiveTimeScale(speed); a[p].play(); }
    this.once = k; this.onceUpper = upperOnly; this.onceT = a.dur / speed;
  }

  // s: { speed, sprint, dance, crouch, glow (0..1), t }
  update(dt, s) {
    const A = this.act;
    const sp = s.speed || 0;
    this.onceT -= dt;
    if (this.onceT <= 0) this.once = null;
    const loco = s.dance ? 'dance' : s.crouch ? 'crouch' : s.talk ? 'talk' : sp < 0.35 ? 'idle' : sp < 2.2 ? 'walk' : sp < 5.3 && !s.sprint ? 'jog' : 'sprint';
    const over = this.once;
    const k = 1 - Math.exp(-12 * dt);
    for (const key in A) {
      const a = A[key];
      const tL = over && !this.onceUpper ? (key === over ? 1 : 0) : key === loco ? 1 : 0;
      const tU = over ? (key === over ? 1 : 0) : tL;
      a.wL += (tL - a.wL) * k; a.wU += (tU - a.wU) * (over ? Math.min(1, k * 2.5) : k);
      a.L.setEffectiveWeight(a.wL); a.U.setEffectiveWeight(a.wU);
    }
    // feet should not slide: play the cycles as fast as the body travels
    const ts = (a, v) => { if (a) { a.L.setEffectiveTimeScale(v); a.U.setEffectiveTimeScale(v); } };
    ts(A.walk, Math.max(0.6, Math.min(1.6, sp / 1.5)));
    ts(A.jog, Math.max(0.75, Math.min(1.45, sp / 3.6)));
    ts(A.sprint, Math.max(0.8, Math.min(1.3, sp / 6.2)));
    this.mixer.update(dt);
    // the Chiclet glows (pulsing)
    const g = s.glow || 0;
    this.glow += (g - this.glow) * Math.min(1, dt * 6);
    this.mat.userData.u.glowAmt.value = this.glow * (0.75 + 0.25 * Math.sin((s.t || 0) * 6));
  }

  headWorld(out) { return this.headBone ? this.headBone.getWorldPosition(out) : out.copy(this.group.position).setY(this.height); }

  // two little flower clips on one side of the real hair, held by the head bone so they move with her
  addFlowers(hg, fl, skel, bindMatrix) {
    const P = hg.attributes.position, N = hg.attributes.normal, side = fl.side || 1;
    let cy = 0, cz = 0; for (let i = 0; i < P.count; i++) { cy += P.getY(i); cz += P.getZ(i); } cy /= P.count; cz /= P.count;
    let best = -1, bs = -1e9;
    for (let i = 0; i < P.count; i++) { const sc = side * P.getX(i) + 0.7 * (P.getY(i) - cy) - 0.6 * Math.abs(P.getZ(i) - cz); if (sc > bs) { bs = sc; best = i; } }
    const hb = skel.bones.findIndex((b) => b.name === 'Head' || b.name === 'head'); if (best < 0 || hb < 0) return;
    const M = new THREE.Matrix4().multiplyMatrices(skel.boneInverses[hb], bindMatrix);
    const pts = [];
    const p0 = new THREE.Vector3(P.getX(best), P.getY(best), P.getZ(best)), n0 = new THREE.Vector3(N.getX(best), N.getY(best), N.getZ(best)).normalize();
    const up = new THREE.Vector3(0, 1, 0), t1 = new THREE.Vector3().crossVectors(n0, up).normalize(), t2 = new THREE.Vector3().crossVectors(n0, t1);
    const geos = [], R = 0.016;
    for (const [du, dv, sc] of [[0, 0, 1], [-0.045, -0.03, 0.78]]) {
      const c0 = p0.clone().addScaledVector(t1, du * side).addScaledVector(t2, dv).addScaledVector(n0, 0.008);
      for (let k = 0; k < 5; k++) {
        const a = k / 5 * Math.PI * 2, g = new THREE.SphereGeometry(R * sc, 8, 6); g.scale(1, 1, 0.45);
        const q = new THREE.Matrix4().makeBasis(t1, t2, n0); g.applyMatrix4(q);
        g.translate(c0.x + (Math.cos(a) * t1.x + Math.sin(a) * t2.x) * R * 1.05 * sc, c0.y + (Math.cos(a) * t1.y + Math.sin(a) * t2.y) * R * 1.05 * sc, c0.z + (Math.cos(a) * t1.z + Math.sin(a) * t2.z) * R * 1.05 * sc);
        geos.push([g, 0]);
      }
      const m = new THREE.SphereGeometry(R * 0.55 * sc, 8, 6); m.translate(c0.x + n0.x * 0.004, c0.y + n0.y * 0.004, c0.z + n0.z * 0.004); geos.push([m, 1]);
    }
    const mats = [new THREE.MeshStandardMaterial({ color: fl.color, roughness: 0.6 }), new THREE.MeshStandardMaterial({ color: fl.middle, roughness: 0.5 })];
    this.flowerMats = mats;
    for (const [g, mi] of geos) { g.applyMatrix4(M); const mesh = new THREE.Mesh(g, mats[mi]); mesh.frustumCulled = false; skel.bones[hb].add(mesh); }
  }
  dispose() {
    if (this.flowerMats) this.flowerMats.forEach((m) => m.dispose());
    this.mixer.stopAllAction();
    this.mat.dispose();
    if (this.hairMat) this.hairMat.dispose();
    if (this.outline) this.outline.material.dispose();
    this.shadow.geometry.dispose(); this.shadow.material.dispose();
  }
}

function splitClip(clip, ratio, key) {
  // rotations everywhere; the pelvis' movement scaled to the kids' shorter legs; no other positions or scales
  const L = [], U = [];
  for (const t of clip.tracks) {
    const [bone, prop] = t.name.split('.');
    if (prop === 'scale') continue;
    if (prop === 'position' && bone !== 'pelvis') continue;
    let tr = t;
    if (prop === 'position') {
      tr = t.clone();
      for (let i = 0; i < tr.values.length; i++) tr.values[i] *= ratio;
    }
    (LOWER.test(bone) ? L : U).push(tr);
  }
  return { L: new THREE.AnimationClip(key + '_L', clip.duration, L), U: new THREE.AnimationClip(key + '_U', clip.duration, U) };
}

function cloneBones(scene, refBones) {
  // copy the bone hierarchy used by the reference skeleton (keeps the rest pose)
  const map = new Map();
  const byName = {};
  const copy = (b) => {
    const nb = new THREE.Bone();
    nb.name = b.name; nb.position.copy(b.position); nb.quaternion.copy(b.quaternion); nb.scale.copy(b.scale);
    map.set(b, nb); byName[b.name] = nb;
    for (const ch of b.children) if (ch.isBone) nb.add(copy(ch));
    return nb;
  };
  let top = refBones[0];
  while (top.parent && top.parent.isBone) top = top.parent;
  const root = copy(top);
  // the bones' parent node (the armature) may carry a transform: keep it on a holder
  const holder = new THREE.Group();
  if (top.parent) { top.parent.updateMatrixWorld(true); top.parent.matrixWorld.decompose(holder.position, holder.quaternion, holder.scale); }
  holder.add(root);
  return { root: holder, list: refBones.map((b) => map.get(b)), byName };
}

export const kidsDebug = () => lib;
