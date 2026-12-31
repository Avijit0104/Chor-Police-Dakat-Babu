// Hair made from the kid's own head, so it always fits the skull: a thin dark cap cut from the scalp above a
// hairline, and over it many locks (flat, tapered clumps that follow the scalp), which make the haircut and a
// soft, broken hairline. Boys: short locks from the crown, short at the sides and back, with a fringe, a lifted
// front or a side parting. Girls: a middle parting, hair combed over the ears to two plaits, one plait or a
// ponytail, and a loose strand by each cheek. Pure arrays (no three.js), so it can be tested in Node.
//
// makeHair(body, style) -> [{ pos, nor, si, sw, idx, color, color2, pat, scale }, ...] in the body's bind space.
//   body: { pos, nor, idx, si, sw (4 per vertex, already in the merged skeleton's bone numbers),
//           bones (names, by number), eye: [x, y, z] (centre of the eyes) }
//   style: { cap: 'crop' | 'girl', color, ribbon, plaits: 0 | 1 | 2, pony: bool, tuft: bool, fringe: bool,
//            part: -1 | 1 (boys' side parting), locks: false (only the old cap, for a modelled hairstyle on top) }

const v3 = (a, i) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

export function headFrame(body) {
  const head = body.bones.indexOf('Head');
  const n = body.pos.length / 3;
  const dom = new Int32Array(n);
  let cx = 0, cz = 0, cnt = 0, top = -1e9, low = 1e9;
  for (let i = 0; i < n; i++) {
    let b = -1, w = 0;
    for (let c = 0; c < 4; c++) if (body.sw[i * 4 + c] > w) { w = body.sw[i * 4 + c]; b = body.si[i * 4 + c]; }
    dom[i] = b;
    if (b === head) { const p = v3(body.pos, i); cx += p[0]; cz += p[2]; cnt++; top = Math.max(top, p[1]); low = Math.min(low, p[1]); }
  }
  cx /= cnt; cz /= cnt;
  const eye = body.eye;
  const f = Math.sign(eye[2] - cz) || 1; // which way the face looks along z
  // the head's size: from the eyes to the crown
  const up = top - eye[1];
  // half-widths of the skull at eye level and above (ears left out: they stick out further)
  let rx = 0, zf = -1e9, zb = 1e9;
  for (let i = 0; i < n; i++) {
    if (dom[i] !== head) continue;
    const p = v3(body.pos, i);
    if (p[1] > eye[1] + up * 0.35) { rx = Math.max(rx, Math.abs(p[0] - cx)); const z = (p[2] - cz) * f; zf = Math.max(zf, z); zb = Math.min(zb, z); }
  }
  // the skull's middle along z, and its half-depth
  const mid = (zf + zb) / 2;
  return { head, dom, cx, cz: cz + mid * f, f, eye, top, low, up, rx, rz: (zf - zb) / 2 };
}

// how high the hair comes down at this point of the head (by the angle around it: 0 = front, 1 = back)
function hairline(H, p, girl, fringe, raise = 0) {
  const a = Math.abs(Math.atan2(p[0] - H.cx, (p[2] - H.cz) * H.f)) / Math.PI;
  const e = H.eye[1] + raise * H.up, u = H.up;
  const front = e + u * (girl ? 0.5 : fringe ? 0.36 : 0.56);
  const side = e + u * (girl ? 0.12 : 0.22);
  const back = e - u * (girl ? 0.62 : 0.55);
  if (a < 0.5) return lerp(front, side, smooth(a / 0.5));
  return lerp(side, back, smooth((a - 0.5) / 0.5));
}

function cap(body, H, style) {
  const girl = style.cap === 'girl';
  const n = body.pos.length / 3;
  // signed height above the hairline (ears and the face stay bare)
  const sd = new Float32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    if (H.dom[i] !== H.head) continue;
    const p = v3(body.pos, i);
    if (Math.abs(p[0] - H.cx) > H.rx * 1.02 && p[1] < H.eye[1] + H.up * 0.45) continue;
    sd[i] = p[1] - hairline(H, p, girl, style.fringe, style.locks === false ? 0 : 0.07);
  }
  const pos = [], nor = [], si = [], sw = [], idx = [], base = [];
  const thick = H.up * (style.locks === false ? (girl ? 0.1 : 0.16) : 0.04); // under the locks, just a dark base
  // a vertex of the cap: a body vertex, or a point on a body edge (where the hairline cuts it)
  const lift = (p, nn) => {
    const h = Math.max(0, Math.min(1, (p[1] - H.eye[1]) / H.up));
    const fr = Math.max(0, (p[2] - H.cz) * H.f / H.rz);
    let t;
    if (girl) {
      t = thick * (0.5 + 0.5 * h);
      // the middle parting: a shallow groove from the forehead to the crown
      const dx = (p[0] - H.cx) / H.rx;
      t *= 1 - 0.55 * Math.exp(-(dx * dx) / 0.004) * Math.min(1, fr * 3);
    } else {
      // a boy's crop: short at the sides and back, fuller on the crown, a little more over the forehead
      t = thick * (0.3 + 1.1 * h * h);
      // soft locks on the crown, so it reads as hair and not a cap
      const ang = Math.atan2(p[0] - H.cx, (p[2] - H.cz) * H.f);
      t *= 1 + 0.18 * h * Math.sin(ang * 7 + h * 5);
      if (style.tuft) t *= 1 + 0.6 * fr * h;
    }
    return add(p, mul(nn, t));
  };
  const made = new Map();
  const put = (key, p, nn, s, w) => {
    if (made.has(key)) return made.get(key);
    const k = pos.length / 3;
    pos.push(...lift(p, nn)); nor.push(...nn); base.push(...p); si.push(...s); sw.push(...w);
    made.set(key, k);
    return k;
  };
  const vert = (i) => put('v' + i, v3(body.pos, i), norm(v3(body.nor, i)), body.si.slice(i * 4, i * 4 + 4), body.sw.slice(i * 4, i * 4 + 4));
  const cut = (a, b) => {
    const key = a < b ? 'e' + a + ',' + b : 'e' + b + ',' + a;
    const t = sd[a] / (sd[a] - sd[b]);
    const p = add(v3(body.pos, a), mul(sub(v3(body.pos, b), v3(body.pos, a)), t));
    const nn = norm(add(mul(v3(body.nor, a), 1 - t), mul(v3(body.nor, b), t)));
    const w = sd[a] > 0 ? a : b; // weights of the vertex inside
    return put(key, p, nn, body.si.slice(w * 4, w * 4 + 4), body.sw.slice(w * 4, w * 4 + 4));
  };
  for (let t = 0; t < body.idx.length; t += 3) {
    const tri = [body.idx[t], body.idx[t + 1], body.idx[t + 2]];
    const inside = tri.map((i) => sd[i] >= 0);
    const cnt = inside.filter(Boolean).length;
    if (cnt === 0) continue;
    // the hairline only cuts head triangles; anything touching a non-head vertex stays out
    if (tri.some((i) => sd[i] === -1 && H.dom[i] !== H.head)) continue;
    if (cnt === 3) { idx.push(vert(tri[0]), vert(tri[1]), vert(tri[2])); continue; }
    // clip the triangle to the inside of the hairline, keeping its winding
    const poly = [];
    for (let e = 0; e < 3; e++) {
      const a = tri[e], b = tri[(e + 1) % 3];
      if (inside[e]) poly.push(vert(a));
      if (inside[e] !== inside[(e + 1) % 3]) poly.push(cut(a, b));
    }
    for (let k = 1; k + 1 < poly.length; k++) idx.push(poly[0], poly[k], poly[k + 1]);
  }
  // close the edge: a wall from the lifted edge back down to (just above) the skin
  const edges = new Map();
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = idx[t + e], b = idx[t + (e + 1) % 3], key = a < b ? a + ',' + b : b + ',' + a;
    edges.set(key, edges.has(key) ? null : [a, b]);
  }
  const low = new Map();
  const lowOf = (k) => {
    if (low.has(k)) return low.get(k);
    const p = base.slice(k * 3, k * 3 + 3), q = pos.slice(k * 3, k * 3 + 3);
    const r = add(p, mul(sub(q, p), 0.12));
    const j = pos.length / 3;
    pos.push(...r); nor.push(...nor.slice(k * 3, k * 3 + 3)); base.push(...p);
    si.push(...si.slice(k * 4, k * 4 + 4)); sw.push(...sw.slice(k * 4, k * 4 + 4));
    low.set(k, j);
    return j;
  };
  for (const e of edges.values()) {
    if (!e) continue;
    const [a, b] = e, la = lowOf(a), lb = lowOf(b);
    idx.push(b, a, la, b, la, lb);
  }
  return { pos, nor, si, sw, idx, color: style.color, pat: 'hair', scale: 1 };
}

// ---------------------------------------------------------------------------------------- locks
// Real hair reads as clumps (locks), not a smooth cap: each lock is a flat, tapered strip that follows the
// scalp from a root to a pointed tip. A boy gets short locks swept from the crown (a fringe or a lifted front),
// a girl gets long locks from a middle parting, sweeping over the ears to her plaits or ponytail, and loose
// strands by her face.

// the head's surface as a radius for each direction from the skull's middle (largest radius of the head's
// own vertices in that direction, smoothed), so locks sit on any head
function scalpMap(body, H) {
  const NA = 48, NE = 28, E0 = -1.1, E1 = Math.PI / 2;
  const c0 = [H.cx, H.eye[1] + H.up * 0.08, H.cz];
  const R = new Float32Array(NA * NE).fill(0);
  for (let i = 0; i < body.pos.length / 3; i++) {
    if (H.dom[i] !== H.head) continue;
    const d = sub(v3(body.pos, i), c0), r = len(d);
    const el = Math.asin(Math.max(-1, Math.min(1, d[1] / r))), az = Math.atan2(d[0], d[2] * H.f);
    const ie = Math.round((el - E0) / (E1 - E0) * (NE - 1)), ia = ((Math.round((az / (Math.PI * 2) + 0.5) * NA) % NA) + NA) % NA;
    if (ie < 0 || ie >= NE) continue;
    R[ie * NA + ia] = Math.max(R[ie * NA + ia], r);
  }
  // fill holes from the neighbours, then smooth a little
  for (let it = 0; it < 40; it++) {
    let holes = 0;
    const S = R.slice();
    for (let e = 0; e < NE; e++) for (let a = 0; a < NA; a++) {
      if (R[e * NA + a] > 0) continue;
      let s = 0, n = 0;
      for (const [de, da] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ee = e + de, aa = (a + da + NA) % NA;
        if (ee < 0 || ee >= NE || !R[ee * NA + aa]) continue;
        s += R[ee * NA + aa]; n++;
      }
      if (n) S[e * NA + a] = s / n; else holes++;
    }
    R.set(S);
    if (!holes) break;
  }
  for (let it = 0; it < 2; it++) {
    const S = R.slice();
    for (let e = 0; e < NE; e++) for (let a = 0; a < NA; a++) {
      let s = R[e * NA + a] * 2, n = 2;
      for (const [de, da] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ee = e + de; if (ee < 0 || ee >= NE) continue;
        s += R[ee * NA + (a + da + NA) % NA]; n++;
      }
      S[e * NA + a] = s / n;
    }
    R.set(S);
  }
  const dir = (az, el) => [Math.sin(az) * Math.cos(el), Math.sin(el), H.f * Math.cos(az) * Math.cos(el)];
  const rad = (az, el) => {
    let fa = (az / (Math.PI * 2) + 0.5) * NA, fe = (Math.max(E0, Math.min(E1, el)) - E0) / (E1 - E0) * (NE - 1);
    const a0 = Math.floor(fa), e0 = Math.min(NE - 2, Math.floor(fe)), ta = fa - a0, te = fe - e0;
    const g = (e, a) => R[e * NA + ((a % NA) + NA) % NA];
    return lerp(lerp(g(e0, a0), g(e0, a0 + 1), ta), lerp(g(e0 + 1, a0), g(e0 + 1, a0 + 1), ta), te);
  };
  const at = (az, el, lift = 0) => { const d = dir(az, el); return add(c0, mul(d, rad(az, el) + lift)); };
  // the elevation at which the scalp is at height y, at this azimuth
  const elAt = (az, y) => {
    let lo = E0, hi = E1;
    for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (at(az, m)[1] < y) lo = m; else hi = m; }
    return (lo + hi) / 2;
  };
  return { c0, dir, rad, at, elAt };
}

// a flat strip along points P (with outward normals N), width w(t) and thickness th(t), pointed at the end
function strip(out, P, N, w, th, bones, shadeAt) {
  // shadeAt(t, s, n): t along the strip, s = how much this point faces outwards (-1..1), n = scalp normal
  const seg = 6, start = out.pos.length / 3;
  for (let k = 0; k < P.length; k++) {
    const t = k / (P.length - 1);
    const T = norm(sub(P[Math.min(k + 1, P.length - 1)], P[Math.max(k - 1, 0)]));
    let n = N[k]; n = norm(sub(n, mul(T, n[0] * T[0] + n[1] * T[1] + n[2] * T[2])));
    const B = norm(cross(T, n));
    const W = Math.max(1e-5, w(t)), D = Math.max(1e-5, th(t));
    const b = typeof bones === 'function' ? bones(t) : bones;
    for (let j = 0; j < seg; j++) {
      const ph = (j / seg) * Math.PI * 2, cs = Math.cos(ph), sn = Math.sin(ph);
      out.pos.push(...add(P[k], add(mul(B, cs * W), mul(n, sn * D))));
      out.nor.push(...norm(add(mul(B, cs / W), mul(n, sn / D * 0.6 + 0.4 / D))));
      out.si.push(b[0][0], b[1] ? b[1][0] : 0, 0, 0); out.sw.push(b[0][1], b[1] ? b[1][1] : 0, 0, 0);
      out.shade.push(shadeAt ? shadeAt(t, sn, N[k]) : 1);
    }
  }
  for (let k = 0; k + 1 < P.length; k++) for (let j = 0; j < seg; j++) {
    const a = start + k * seg + j, b2 = start + k * seg + (j + 1) % seg, c = a + seg, d = b2 + seg;
    out.idx.push(a, b2, c, b2, d, c);
  }
}

// a lock lying on the scalp from (az0, el0) to (az1, el1); lift is how far it stands off the skin
function scalpLock(out, S, a0, e0, a1, e1, o, bones) {
  const n = o.n || 9, P = [], N = [];
  // the path: straight from (a0, e0) to (a1, e1) in angles, or through o.via ([[az, el], ...]) on the way
  const W = [[a0, e0], ...(o.via || []), [a1, e1]];
  const L = []; let tot = 0;
  for (let i = 1; i < W.length; i++) { tot += Math.hypot(W[i][0] - W[i - 1][0], W[i][1] - W[i - 1][1]); L.push(tot); }
  const along = (t) => {
    if (W.length === 2) return [lerp(a0, a1, t), lerp(e0, e1, o.ease ? 1 - (1 - t) * (1 - t) : t)];
    const d = t * tot; let i = 0;
    while (i < L.length - 1 && L[i] < d) i++;
    const s0 = i ? L[i - 1] : 0, f = (d - s0) / Math.max(1e-6, L[i] - s0);
    return [lerp(W[i][0], W[i + 1][0], f), lerp(W[i][1], W[i + 1][1], f)];
  };
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const [az, el] = along(t);
    const lift = o.lift * (1 - 0.55 * t) + (o.bulge || 0) * Math.sin(Math.PI * t);
    P.push(S.at(az, el, lift)); N.push(S.dir(az, el));
  }
  // smooth the corners of a path with waypoints
  if (W.length > 2) for (let it = 0; it < 2; it++) for (let k = 1; k < P.length - 1; k++) P[k] = mul(add(add(P[k - 1], P[k + 1]), mul(P[k], 2)), 0.25);
  // the tip can curl away from the head (a lifted front) or drop (a fringe)
  if (o.tipOut) { const k = P.length - 1; P[k] = add(P[k], mul(N[k], o.tipOut)); P[k - 1] = add(P[k - 1], mul(N[k - 1], o.tipOut * 0.4)); }
  if (o.tipDown) { const k = P.length - 1; P[k] = add(P[k], [0, -o.tipDown, 0]); P[k - 1] = add(P[k - 1], [0, -o.tipDown * 0.35, 0]); }
  const root = o.rootTaper ? (t) => 0.35 + 0.65 * smooth(Math.min(1, t / o.rootTaper)) : () => 1;
  strip(out, P, N, (t) => o.w * root(t) * Math.pow(1 - t, 0.75) * (0.75 + 0.25 * Math.sin(Math.PI * Math.min(1, t * 1.5))),
    (t) => o.th * (1 - 0.7 * t), bones, (t, sn, nn) => (o.tone || 1) * (0.8 + 2.4 * Math.pow(Math.max(0, sn), 2) * Math.exp(-Math.pow((nn[1] - 0.62) / 0.13, 2)) * (1 - t * 0.5)));
  return P;
}

// a loose strand hanging by the face: on the scalp from the root, then down past the cheek
function faceStrand(out, S, H, side, bones) {
  const e = H.eye[1], u = H.up;
  const P = [], N = [];
  const az0 = side * 0.35, el0 = S.elAt(az0, e + u * 0.62);
  const az1 = side * 0.95, el1 = S.elAt(az1, e + u * 0.05);
  for (let k = 0; k <= 6; k++) {
    const t = k / 6, az = lerp(az0, az1, t), el = lerp(el0, el1, t);
    P.push(S.at(az, el, u * (0.07 - 0.03 * t))); N.push(S.dir(az, el));
  }
  const last = P[P.length - 1], nl = N[N.length - 1];
  for (let k = 1; k <= 5; k++) {
    const t = k / 5;
    P.push(add(last, [nl[0] * u * 0.06 * t + side * u * 0.03 * t, -u * 0.62 * t, nl[2] * u * 0.04 * t + H.f * u * 0.05 * Math.sin(Math.PI * t)]));
    N.push(norm([nl[0], 0.1, nl[2]]));
  }
  strip(out, P, N, (t) => u * 0.075 * Math.pow(1 - t, 0.6), (t) => u * 0.02, bones, (t, sn) => 0.85 + 0.3 * Math.max(0, sn));
}

function boyLocks(out, S, H, style, bones) {
  const e = H.eye[1], u = H.up;
  // where the tips end: over the forehead (low for a fringe, high for a lifted front), above the ears, and
  // tapered short at the back of the neck
  const frontY = e + u * (style.fringe ? 0.42 : 0.6);
  const tipY = (az) => {
    const a = Math.abs(az) / Math.PI;
    if (a < 0.45) return lerp(frontY, e + u * 0.2, smooth(a / 0.45));
    return lerp(e + u * 0.2, e - u * 0.42, smooth((a - 0.45) / 0.55));
  };
  const part = style.part || 0; // a side parting: -1 left, 1 right
  for (let layer = 0; layer < 2; layer++) {
    const N = layer ? 13 : 17;
    for (let k = 0; k < N; k++) {
      const s = (k + 0.5 + layer * 0.5) / N;
      const side = k % 2 ? 1 : -1;
      const az1 = side * s * Math.PI * 0.98;
      const fr = Math.max(0, Math.cos(az1));
      const jit = Math.sin(k * 2.7 + layer * 1.3);
      const el1 = S.elAt(az1, tipY(az1) + (jit * (fr > 0.7 && style.fringe ? 0.1 : 0.05) - layer * 0.07) * u);
      // roots near the top; with a side parting they all start from one side and sweep across
      const az0 = part ? lerp(az1, part * Math.PI * 0.12, 0.6 * fr) : az1 * 0.8 + side * 0.18;
      const el0 = 1.28 - layer * 0.12;
      const front = fr > 0.7;
      scalpLock(out, S, az0, el0, az1, el1, {
        w: u * (front ? (style.fringe ? 0.13 : 0.17) : 0.14) * (layer ? 0.85 : 1), th: u * 0.045,
        lift: u * (0.05 + 0.07 * fr * fr) * (layer ? 1.2 : 1), bulge: u * 0.03 * fr, ease: true,
        tipOut: style.tuft && front ? u * 0.2 : 0, tipDown: style.fringe && front ? u * 0.05 : 0,
        tone: 0.92 + 0.12 * jit,
      }, bones);
    }
  }
  // the middle of the front
  scalpLock(out, S, 0.05, 1.3, 0, S.elAt(0, frontY + (style.fringe ? -0.03 : 0.02) * u), {
    w: u * 0.17, th: u * 0.045, lift: u * 0.12, bulge: u * 0.03, ease: true,
    tipOut: style.tuft ? u * 0.2 : 0, tipDown: style.fringe ? u * 0.05 : 0, tone: 1.05,
  }, bones);
  // a few short locks sticking up at the crown
  for (let k = 0; k < 4; k++) {
    const az = Math.PI * 0.8 + (k - 1.5) * 0.35, el = 1.1 + (k % 2) * 0.1;
    scalpLock(out, S, az, el + 0.12, az + 0.2 * (k - 1.5), el - 0.18, { w: u * 0.1, th: u * 0.04, lift: u * 0.08, tipOut: u * 0.05, n: 5 }, bones);
  }
}

function girlLocks(out, S, H, style, bones) {
  const e = H.eye[1], u = H.up;
  // where the hair is gathered: behind the ears (two plaits), at the nape (one plait) or high at the back (pony)
  const gather = (side) => style.bob ? [side * Math.PI * 0.8, S.elAt(side * Math.PI * 0.8, e - u * 0.3)]
    : style.plaits === 2 ? [side * Math.PI * 0.72, S.elAt(side * Math.PI * 0.72, e - u * 0.15)]
    : style.pony ? [side * Math.PI * 0.96, S.elAt(Math.PI, e + u * 0.45)]
      : [side * Math.PI * 0.95, S.elAt(Math.PI, e - u * 0.35)];
  const hairY = e + u * 0.6; // the front hairline at the parting
  for (const side of [-1, 1]) {
    const [ga, ge] = gather(side);
    // the front: from the middle parting, along the forehead to the temple, then back over the ear
    for (let k = 0; k < 4; k++) {
      const t = k / 3;
      const a0 = side * 0.05, el0 = S.elAt(0.05, hairY - k * u * 0.02) + t * 0.25;
      const temple = [side * (0.42 + 0.05 * t) * Math.PI, S.elAt(side * 0.45 * Math.PI, e + u * (0.28 + 0.12 * t))];
      const ear = [side * 0.62 * Math.PI, S.elAt(side * 0.62 * Math.PI, e + u * (0.15 + 0.1 * t))];
      scalpLock(out, S, a0, el0, ga, ge, { via: [temple, ear], w: u * 0.2, th: u * 0.04, lift: u * 0.05, bulge: u * 0.02, n: 16, rootTaper: 0.12, tone: 1 + 0.06 * (k % 2) }, bones);
    }
    // the top: from further back along the parting, straight back to where it is gathered
    for (let k = 0; k < 7; k++) {
      const t = (k + 1) / 7;
      const a0 = side * 0.05, el0 = lerp(S.elAt(0.05, hairY) + 0.3, 1.45, t);
      scalpLock(out, S, a0, el0, lerp(ga, side * Math.PI * 0.75, 0.3 * (1 - t)), ge, {
        w: u * 0.21, th: u * 0.04, lift: u * 0.05, bulge: u * 0.03, n: 12, rootTaper: 0.1, tone: 0.95 + 0.1 * Math.sin(k * 2.1),
      }, bones);
    }
    // the back of the head
    for (let k = 0; k < 4; k++) {
      const a0 = side * (Math.PI * (0.55 + k * 0.12)), el0 = 1.2 - k * 0.12;
      scalpLock(out, S, a0, el0, lerp(ga, a0, 0.2), ge - 0.05, { w: u * 0.24, th: u * 0.045, lift: u * 0.055, bulge: u * 0.03, n: 10 }, bones);
    }
    if (style.strands) faceStrand(out, S, H, side, bones); // loose strands by the cheeks only when asked for
  }
  // soft bangs: short locks from the top of the head, falling over the forehead to just above the brows
  if (style.bangs) for (let k = 0; k < 7; k++) {
    const az = -0.36 + 0.72 * (k / 6), wob = 0.03 * Math.sin(k * 2.3);
    scalpLock(out, S, az * 0.35, S.elAt(az * 0.35, e + u * 0.98), az, S.elAt(az, e + u * (0.3 + wob + 0.04 * Math.abs(az) / 0.36)), {
      w: u * 0.2, th: u * 0.045, lift: u * 0.055, bulge: u * 0.035, n: 10, ease: true, tipDown: u * 0.03, tone: 1 + 0.06 * (k % 2) }, bones);
  }
}

// a little flower for the hair: five round petals and a yellow middle, facing out from the head
function flower(petals, middle, c, nrm, s, bones) {
  const [X, Y, Z] = frameAt(nrm);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3, d = add(mul(X, Math.cos(a)), mul(Z, Math.sin(a)));
    blob(petals, add(c, mul(d, s * 0.62)), [d, Y, cross(Y, d)], [s * 0.55, s * 0.22, s * 0.4], bones, 8, 5);
  }
  blob(middle, add(c, mul(Y, s * 0.12)), [X, Y, Z], [s * 0.3, s * 0.22, s * 0.3], bones, 8, 5);
}

// ---------------------------------------------------------------------------------------- plaits, bows
// an ellipsoid with radii r (along the frame's x, y, z), skinned to one or two bones
function blob(out, c, ax, r, bones, seg = 10, ring = 7) {
  const [X, Y, Z] = ax;
  const start = out.pos.length / 3;
  for (let i = 0; i <= ring; i++) {
    const th = (i / ring) * Math.PI, sy = Math.cos(th), sr = Math.sin(th);
    for (let j = 0; j < seg; j++) {
      const ph = (j / seg) * Math.PI * 2, sx = Math.cos(ph) * sr, sz = Math.sin(ph) * sr;
      const d = add(add(mul(X, sx * r[0]), mul(Y, sy * r[1])), mul(Z, sz * r[2]));
      const nn = norm(add(add(mul(X, sx / r[0]), mul(Y, sy / r[1])), mul(Z, sz / r[2])));
      out.pos.push(...add(c, d)); out.nor.push(...nn);
      out.si.push(bones[0][0], bones[1] ? bones[1][0] : 0, 0, 0);
      out.sw.push(bones[0][1], bones[1] ? bones[1][1] : 0, 0, 0);
    }
  }
  for (let i = 0; i < ring; i++) for (let j = 0; j < seg; j++) {
    const a = start + i * seg + j, b = start + i * seg + (j + 1) % seg, c2 = a + seg, d = b + seg;
    out.idx.push(a, c2, b, b, c2, d);
  }
}

function frameAt(dir) {
  const Y = norm(dir);
  const ref = Math.abs(Y[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1];
  const Z = norm(cross(ref, Y)), X = cross(Y, Z);
  return [X, Y, Z];
}

function bow(out, c, side, back, s, bones) {
  // two loops and a knot, facing backwards
  const up = [0, 1, 0];
  for (const k of [-1, 1]) {
    const o = add(c, mul(side, k * s * 1.05));
    blob(out, o, [norm(add(mul(side, k), mul(up, 0.35))), up, back], [s * 1.0, s * 0.62, s * 0.32], bones, 8, 5);
  }
  blob(out, c, [side, up, back], [s * 0.38, s * 0.42, s * 0.38], bones, 8, 5);
}

function bodyBack(body, H, y) {
  // the furthest-back point of the neck and upper body at this height (in the face's z direction)
  let best = 1e9;
  for (let i = 0; i < body.pos.length / 3; i++) {
    const p = v3(body.pos, i);
    if (H.dom[i] === H.head || Math.abs(p[1] - y) > H.up * 0.12 || Math.abs(p[0] - H.cx) > H.rx * 0.9) continue;
    best = Math.min(best, (p[2] - H.cz) * H.f);
  }
  return best === 1e9 ? -H.rz : best;
}

// a tapered tube along points (a ponytail), skinned per ring
function tube(out, pts, radius, bonesAt, seg = 10) {
  const start = out.pos.length / 3;
  for (let k = 0; k < pts.length; k++) {
    const t = k / (pts.length - 1);
    const d = sub(pts[Math.min(k + 1, pts.length - 1)], pts[Math.max(k - 1, 0)]);
    const [X, , Z] = frameAt(d);
    const r = radius(t), bones = bonesAt(t);
    for (let j = 0; j < seg; j++) {
      const ph = (j / seg) * Math.PI * 2, nn = add(mul(X, Math.cos(ph)), mul(Z, Math.sin(ph)));
      out.pos.push(...add(pts[k], mul(nn, r))); out.nor.push(...nn);
      out.si.push(bones[0][0], bones[1] ? bones[1][0] : 0, 0, 0); out.sw.push(bones[0][1], bones[1] ? bones[1][1] : 0, 0, 0);
    }
  }
  for (let k = 0; k + 1 < pts.length; k++) for (let j = 0; j < seg; j++) {
    const a = start + k * seg + j, b = start + k * seg + (j + 1) % seg, c = a + seg, d = b + seg;
    out.idx.push(a, b, c, b, d, c);
  }
  // a rounded tip
  const last = pts[pts.length - 1], dir = norm(sub(last, pts[pts.length - 2]));
  blob(out, last, frameAt(dir), [radius(1), radius(1) * 1.4, radius(1)], bonesAt(1), seg, 5);
}

// the path of a braid or tail hanging from `anchor`, kept clear of the neck and back
function hangPath(body, H, anchor, sideSign, len, n, r0, swing = 0.12) {
  const P = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const y = anchor[1] - len * t;
    const x = anchor[0] + sideSign * H.rx * swing * Math.sin(Math.min(1, t * 1.6) * Math.PI / 2);
    let z = (anchor[2] - H.cz) * H.f - H.rz * 0.12 * t; // z along the face's direction (more = further forward)
    z = Math.min(z, bodyBack(body, H, y) - r0 * 0.95);
    P.push([x, y, z]);
  }
  // smooth out the kinks where the path meets the neck and back (only ever moving it further back)
  for (let it = 0; it < 4; it++) for (let k = 1; k < n; k++) {
    P[k][0] = (P[k - 1][0] + P[k][0] * 2 + P[k + 1][0]) / 4;
    P[k][2] = Math.min(P[k][2], (P[k - 1][2] + P[k + 1][2]) / 2);
  }
  return P.map(([x, y, z]) => [x, y, H.cz + z * H.f]);
}

// one plait: leaf-shaped lobes leaning left and right in turn, getting thinner, then a band and a ribbon
function braid(hair, ribbon, body, H, anchor, sideSign, len, bonesTop, bonesLow, r0, opt = {}) {
  const lobes = opt.lobes || 9;
  const back = [0, 0, -H.f];
  const pts = hangPath(body, H, anchor, sideSign, len, lobes, r0);
  const step = len / lobes;
  for (let k = 0; k < lobes; k++) {
    const t = k / lobes;
    const c = mul(add(pts[k], pts[k + 1]), 0.5);
    const dir = norm(sub(pts[k + 1], pts[k]));
    const Zb = norm(sub(back, mul(dir, back[0] * dir[0] + back[1] * dir[1] + back[2] * dir[2])));
    const Xs = cross(dir, Zb);
    const lean = k % 2 ? 1 : -1;
    const Y = norm(add(dir, mul(Xs, lean * 0.5)));
    const X = norm(cross(Y, Zb));
    const r = r0 * (1 - 0.4 * t);
    const bones = t < 0.2 ? bonesTop : bonesLow(t);
    blob(hair, add(c, mul(Xs, -lean * r * 0.18)), [X, Y, Zb], [r * 0.78, step * 1.0, r * 0.66], bones);
  }
  const end = pts[lobes], last = norm(sub(pts[lobes], pts[lobes - 1]));
  blob(hair, add(end, mul(last, r0 * 0.45)), frameAt(last), [r0 * 0.38, r0 * 0.7, r0 * 0.34], bonesLow(1));
  if (ribbon) bow(ribbon, add(end, mul(back, r0 * 0.25)), [1, 0, 0], back, r0 * 1.05, bonesLow(1));
}

export function makeHair(body, style) {
  const H = headFrame(body);
  const parts = [cap(body, H, style)];
  const S = style.locks !== false || style.flowers ? scalpMap(body, H) : null;
  if (style.locks !== false) {
    const locks = { pos: [], nor: [], si: [], sw: [], idx: [], shade: [], color: style.color, pat: 'hair', scale: 1 };
    if (style.cap === 'crop') boyLocks(locks, S, H, style, [[H.head, 1]]);
    else girlLocks(locks, S, H, style, [[H.head, 1]]);
    parts.push(locks);
  }
  const B = (name) => Math.max(0, body.bones.indexOf(name));
  const head = H.head, neck = B('neck_01'), spine = B('spine_03');
  const top = [[head, 1]];
  if (style.flowers) {
    const pet = { pos: [], nor: [], si: [], sw: [], idx: [], color: style.flowers.color, pat: 'plain', scale: 10 };
    const mid = { pos: [], nor: [], si: [], sw: [], idx: [], color: style.flowers.middle || 0xffc83a, pat: 'plain', scale: 10 };
    const side = style.flowers.side || 1, e = H.eye[1], u = H.up;
    for (const [da, dy, sz] of [[0, 0.58, 0.17], [0.11, 0.38, 0.13], [-0.1, 0.78, 0.11]]) {
      const az = side * (0.44 + da) * Math.PI, el = S.elAt(az, e + u * dy);
      flower(pet, mid, S.at(az, el, u * 0.11), S.dir(az, el), u * sz, top);
    }
    parts.push(pet, mid);
  }
  if (style.bob) {
    // shoulder-length hair: a soft curtain round the sides and back, curving in a little at the ends
    const hair = { pos: [], nor: [], si: [], sw: [], idx: [], color: style.color, pat: 'hair', scale: 1 };
    const e = H.eye[1], u = H.up, r0 = u * 0.22;
    for (let i = 0; i <= 12; i++) {
      const az = (0.5 + 0.5 * (i / 12)) * Math.PI * (i % 2 ? 1 : -1) * 1, a = Math.PI * 0.5 + Math.PI * (i / 12);
      const ang = i <= 6 ? -a : a; // left half then right half, round the back
      const el = S.elAt(ang, e + u * 0.05);
      const start = S.at(ang, el, u * 0.05);
      const side = Math.sin(ang) >= 0 ? 1 : -1;
      const pts = hangPath(body, H, start, side, u * 0.95, 7, r0, 0.08);
      pts[0] = start;
      const k = pts.length - 1; pts[k] = [pts[k][0] - side * u * 0.05 * Math.abs(Math.sin(ang)), pts[k][1], pts[k][2]];
      tube(hair, pts, (t) => r0 * (1.0 + 0.25 * Math.sin(Math.PI * t) - 0.35 * t), (t) => t < 0.5 ? top : [[head, 0.75], [neck, 0.25]], 8);
    }
    parts.push(hair);
  }
  if (!style.plaits && !style.pony) return parts;
  // lower down, the braid follows the neck and upper back more than the head
  const low = (t) => t < 0.5 ? [[head, 0.6], [neck, 0.4]] : [[neck, 0.5], [spine, 0.5]];
  const hair = { pos: [], nor: [], si: [], sw: [], idx: [], color: style.color, pat: 'hair', scale: 1 };
  const rib = { pos: [], nor: [], si: [], sw: [], idx: [], color: style.ribbon, pat: 'plain', scale: 10 };
  const r0 = H.up * 0.24;
  const e = H.eye[1], u = H.up;
  if (style.plaits === 2) {
    for (const s of [-1, 1]) {
      // from just behind and below the ear
      const ax = [H.cx + s * H.rx * 0.78, e - u * 0.05, H.cz - H.f * H.rz * 0.45];
      braid(hair, style.ribbon != null ? rib : null, body, H, ax, s, u * 2.0, top, low, r0, { lobes: 8 });
    }
  } else if (style.plaits === 1) {
    const ax = [H.cx, e - u * 0.25, H.cz - H.f * H.rz * 0.9];
    braid(hair, style.ribbon != null ? rib : null, body, H, ax, 0, u * 2.6, top, low, r0 * 1.15, { lobes: 11 });
  } else if (style.pony) {
    // tied high at the back of the head: a band, then a smooth tail
    const ax = [H.cx, e + u * 0.5, H.cz - H.f * H.rz * 1.02];
    blob(hair, ax, [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [r0 * 0.85, r0 * 0.85, r0 * 0.75], top);
    const start = add(ax, [0, -r0 * 0.2, -H.f * r0 * 0.55]);
    const pts = hangPath(body, H, start, 0, u * 1.6, 10, r0 * 1.1, 0);
    pts[0] = start;
    tube(hair, pts, (t) => r0 * (0.75 + 0.55 * Math.sin(Math.min(1, t * 1.4) * Math.PI) - 0.5 * t), (t) => t < 0.6 ? top : [[head, 0.7], [neck, 0.3]]);
    if (style.ribbon != null) bow(rib, add(ax, [0, 0, -H.f * r0 * 0.6]), [1, 0, 0], [0, 0, -H.f], r0 * 0.85, top);
  }
  parts.push(hair);
  if (rib.pos.length) parts.push(rib);
  return parts;
}
