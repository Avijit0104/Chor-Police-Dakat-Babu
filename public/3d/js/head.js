// A round, friendly child's head that takes the place of the model's own (a grown-up's face). It is built from
// the old head's size and position, skinned to the Head bone, with small ears. The face itself (eyes, brows, a
// smile, rosy cheeks) is a picture drawn in js/kids.js and laid over the front of the head by the uv made here:
// uv = (0.5 + dx / (2r), 0.5 - dy / (2r)) from the head's middle, where r is the head's half-width, and
// (-1, -1) on the back half so the face shows only once. Pure arrays (no three.js), so it can be tested in Node.
//
// makeHead(H, headBone) -> { pos, nor, uv, si, sw, idx, frame: { c, r, ry, eyeY } }
//   H: headFrame() of the old body (cx, cz, f, eye, up, rx, rz)

export function makeHead(H, headBone, { width = 1.1, depth = 1.06, tall = 1.04 } = {}) {
  const rx = H.rx * width, rz = Math.max(H.rz, H.rx * 0.9) * depth, ry = rx * tall; // round, not long
  const c = [H.cx, H.eye[1] - H.up * 0.1, H.cz];
  const out = { pos: [], nor: [], uv: [], si: [], sw: [], idx: [] };
  const LAT = 26, LON = 36;
  // the shape: a slightly wide, soft egg, rounder cheeks and a small chin
  const shape = (th, ph) => {
    const y = Math.cos(th), s = Math.sin(th);
    let kx = 1, kz = 1, ky = 1;
    if (y < 0) { const t = -y; kx = 1 - 0.2 * t * t; kz = 1 - 0.12 * t * t; ky = 1.04; } // narrower, rounder chin
    const fr = Math.cos(ph); // 1 at the front
    if (fr > 0 && y < 0.2 && y > -0.7) kz += 0.04 * fr; // a little fuller over the cheeks
    return [c[0] + Math.sin(ph) * s * rx * kx, c[1] + y * ry * ky, c[2] + Math.cos(ph) * s * rz * kz * H.f];
  };
  const push = (p, n, uv) => {
    out.pos.push(p[0], p[1], p[2]); out.nor.push(n[0], n[1], n[2]); out.uv.push(uv[0], uv[1]);
    out.si.push(headBone, 0, 0, 0); out.sw.push(1, 0, 0, 0);
  };
  const faceUv = (p) => {
    const front = (p[2] - c[2]) * H.f;
    if (front < rz * 0.08) return [-1, -1];
    return [0.5 + (p[0] - c[0]) / (2 * rx), 0.5 - (p[1] - c[1]) / (2 * rx)];
  };
  const base = 0;
  for (let i = 0; i <= LAT; i++) for (let j = 0; j <= LON; j++) {
    const th = (i / LAT) * Math.PI, ph = (j / LON) * Math.PI * 2;
    const p = shape(th, ph);
    // normal from neighbours
    const e = 1e-3, a = shape(Math.min(Math.PI, th + e), ph), b = shape(th, ph + e);
    let n = cross(sub(a, p), sub(b, p));
    if (i === 0) n = [0, 1, 0]; else if (i === LAT) n = [0, -1, 0];
    n = norm(n); if (dot(n, sub(p, c)) < 0) n = n.map((v) => -v);
    push(p, n, faceUv(p));
  }
  const row = LON + 1;
  for (let i = 0; i < LAT; i++) for (let j = 0; j < LON; j++) {
    const a = base + i * row + j, b = a + row, a1 = a + 1, b1 = b + 1;
    if (H.f > 0) out.idx.push(a, b, a1, a1, b, b1); else out.idx.push(a, a1, b, a1, b1, b);
  }
  // small ears, a flattened ball on each side
  for (const side of [-1, 1]) {
    const ec = [c[0] + side * rx * 0.93, c[1] - ry * 0.1, c[2] - rz * 0.05 * H.f], er = [rx * 0.12, ry * 0.2, rz * 0.16];
    const s0 = out.pos.length / 3, EL = 8, EO = 10;
    for (let i = 0; i <= EL; i++) for (let j = 0; j <= EO; j++) {
      const th = (i / EL) * Math.PI, ph = (j / EO) * Math.PI * 2;
      const d = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
      push([ec[0] + d[0] * er[0], ec[1] + d[1] * er[1], ec[2] + d[2] * er[2]], norm([d[0] / er[0], d[1] / er[1], d[2] / er[2]]), [-1, -1]);
    }
    const r2 = EO + 1;
    for (let i = 0; i < EL; i++) for (let j = 0; j < EO; j++) {
      const a = s0 + i * r2 + j, b = a + r2;
      out.idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  // every triangle faces outwards (the same way as its vertices' normals)
  const P = out.pos, N = out.nor, I = out.idx, v = (k) => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]];
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, d] = [I[t], I[t + 1], I[t + 2]], fn = cross(sub(v(b), v(a)), sub(v(d), v(a)));
    const vn = [N[a * 3] + N[b * 3] + N[d * 3], N[a * 3 + 1] + N[b * 3 + 1] + N[d * 3 + 1], N[a * 3 + 2] + N[b * 3 + 2] + N[d * 3 + 2]];
    if (dot(fn, vn) < 0) { I[t + 1] = d; I[t + 2] = b; }
  }
  out.frame = { c, r: rx, ry, rz, eyeY: c[1] - rx * 0.12 };
  return out;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// A real-looking child's head from MakeHuman's CC0 child shapes (models/heads, baked by tools/mh/build_heads.py):
// head, neck and two eyeballs, one shared mesh with each kid's own shape. It is placed where the old head was
// (skull middle over the old skull's middle, eyes at the old eyes' height), sized to the old skull's width, and
// skinned to the Head bone, easing into the neck bone down the neck.
//
// mh: { meta, uv: Float32Array, w: Float32Array, idx: Uint16Array, pos: [Float32Array], nor: [Int8Array] }
export function makeRealHead(H, headBone, neckBone, mh, ki, { width = 1.08, neckCut = 1.0 } = {}) {
  const M = mh.meta, K = M.kids[ki], nv = M.nv, nH = M.nHead, P = mh.pos[ki], N = mh.nor[ki];
  const em = [0, 1, 2].map((k) => (K.eyes[0][k] + K.eyes[1][k]) / 2);
  let top = -1e9; for (let i = 0; i < nH; i++) top = Math.max(top, P[i * 3 + 1]);
  const up = top - em[1];
  let rx = 0, zf = -1e9, zb = 1e9;
  for (let i = 0; i < nH; i++) {
    if (P[i * 3 + 1] <= em[1] + up * 0.35) continue;
    rx = Math.max(rx, Math.abs(P[i * 3] - em[0])); zf = Math.max(zf, P[i * 3 + 2]); zb = Math.min(zb, P[i * 3 + 2]);
  }
  const s = (H.rx * width) / rx, f = H.f, zm = (zf + zb) / 2;
  // the neck stops a little below the chin; the body's own neck carries on from there into the collar
  const cut = em[1] - neckCut * up, I = mh.idx, idx = [];
  for (let t = 0; t < I.length; t += 3) if (I[t] >= nH || P[I[t] * 3 + 1] > cut || P[I[t + 1] * 3 + 1] > cut || P[I[t + 2] * 3 + 1] > cut) idx.push(I[t], I[t + 1], I[t + 2]);
  const out = { pos: new Array(nv * 3), nor: new Array(nv * 3), uv: Array.from(mh.uv), si: new Array(nv * 4), sw: new Array(nv * 4), idx, nHead: nH };
  for (let i = 0; i < nv; i++) {
    out.pos[i * 3] = H.cx + f * (P[i * 3] - em[0]) * s;
    out.pos[i * 3 + 1] = H.eye[1] + (P[i * 3 + 1] - em[1]) * s;
    out.pos[i * 3 + 2] = H.cz + f * (P[i * 3 + 2] - zm) * s;
    const nx = N[i * 4] / 127, ny = N[i * 4 + 1] / 127, nz = N[i * 4 + 2] / 127, l = Math.hypot(nx, ny, nz) || 1;
    out.nor[i * 3] = f * nx / l; out.nor[i * 3 + 1] = ny / l; out.nor[i * 3 + 2] = f * nz / l;
    const w = mh.w[i];
    out.si[i * 4] = headBone; out.si[i * 4 + 1] = neckBone; out.si[i * 4 + 2] = 0; out.si[i * 4 + 3] = 0;
    out.sw[i * 4] = w; out.sw[i * 4 + 1] = 1 - w; out.sw[i * 4 + 2] = 0; out.sw[i * 4 + 3] = 0;
  }
  const rz = (zf - zb) / 2 * s;
  out.frame = { c: [H.cx, H.eye[1] + up * s * 0.3, H.cz], r: rx * s, ry: up * s, rz, eyeY: H.eye[1] };
  out.xf = { em, s, f, zm, cx: H.cx, ey: H.eye[1], cz: H.cz }; // the same placing, for the hair
  return out;
}
