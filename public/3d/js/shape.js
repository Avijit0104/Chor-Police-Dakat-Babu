// Kid proportions: the base model is an adult woman's body, so it has a bust. Kids don't: this flattens the
// front of the chest, for boys and girls alike. The same push is applied to every piece worn over the chest
// (shirts, kameez, frocks, dupatta), so clothes keep sitting on the body.
// Pure arrays (no three.js), so it can be tested in Node.
//
// chestFlattener(body, dom, bones, f) -> (x, y, z) => new z
//   body: { pos }, dom: the main bone of each body vertex, bones: bone names, f: +1/-1, the way the face looks along z

export function chestFlattener(body, dom, bones, f, keep = 0.15) {
  const s2 = bones.indexOf('spine_02'), s3 = bones.indexOf('spine_03');
  const n = body.pos.length / 3;
  let y0 = 1e9, y1 = -1e9, cx = 0, cnt = 0, zmid = 0;
  for (let i = 0; i < n; i++) {
    if (dom[i] !== s2 && dom[i] !== s3) continue;
    const y = body.pos[i * 3 + 1];
    y0 = Math.min(y0, y); y1 = Math.max(y1, y); cx += body.pos[i * 3]; zmid += body.pos[i * 3 + 2] * f; cnt++;
  }
  if (!cnt) return (x, y, z) => z;
  cx /= cnt; zmid /= cnt;
  // the chest's half width, from the torso vertices
  let hw = 0;
  for (let i = 0; i < n; i++) if (dom[i] === s3) hw = Math.max(hw, Math.abs(body.pos[i * 3] - cx));
  hw *= 0.96;
  // the front of the body on a grid (x across, y up), torso vertices only
  const NX = 14, NY = 18, front = new Float32Array(NX * NY).fill(-1e9);
  const gx = (x) => Math.floor(((x - cx) / hw * 0.5 + 0.5) * NX), gy = (y) => Math.floor((y - y0) / (y1 - y0) * NY);
  for (let i = 0; i < n; i++) {
    if (dom[i] !== s2 && dom[i] !== s3) continue;
    const ix = gx(body.pos[i * 3]), iy = gy(body.pos[i * 3 + 1]);
    if (ix < 0 || ix >= NX || iy < 0 || iy >= NY) continue;
    front[iy * NX + ix] = Math.max(front[iy * NX + ix], body.pos[i * 3 + 2] * f);
  }
  // the flat chest we want: a straight line down the front, from the collarbones to below the ribs
  const rowMax = (iy) => { let m = -1e9; for (let ix = 0; ix < NX; ix++) m = Math.max(m, front[iy * NX + ix]); return m; };
  const ya = Math.round(NY * 0.86), yb = Math.round(NY * 0.2);
  const za = rowMax(ya), zb = rowMax(yb);
  const zt = (iy) => zb + (za - zb) * (iy - yb) / (ya - yb);
  // how far each cell sticks out past that line
  const push = new Float32Array(NX * NY);
  for (let iy = 0; iy < NY; iy++) for (let ix = 0; ix < NX; ix++) {
    const v = front[iy * NX + ix];
    push[iy * NX + ix] = v > -1e8 ? Math.max(0, v - zt(iy)) * (1 - keep) * 1.12 : 0;
  }
  // smooth it, so there are no steps
  for (let it = 0; it < 3; it++) {
    const p2 = push.slice();
    for (let iy = 0; iy < NY; iy++) for (let ix = 0; ix < NX; ix++) {
      let s = 0, w = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const jx = ix + dx, jy = iy + dy;
        if (jx < 0 || jx >= NX || jy < 0 || jy >= NY) continue;
        const k = dx || dy ? 1 : 2; s += push[jy * NX + jx] * k; w += k;
      }
      p2[iy * NX + ix] = s / w;
    }
    push.set(p2);
  }
  const sample = (x, y) => {
    const fx = ((x - cx) / hw * 0.5 + 0.5) * NX - 0.5, fy = (y - y0) / (y1 - y0) * NY - 0.5;
    if (fx < -1 || fx > NX || fy < -1 || fy > NY) return 0;
    const ix = Math.max(0, Math.min(NX - 2, Math.floor(fx))), iy = Math.max(0, Math.min(NY - 2, Math.floor(fy)));
    const tx = Math.max(0, Math.min(1, fx - ix)), ty = Math.max(0, Math.min(1, fy - iy));
    const a = push[iy * NX + ix], b = push[iy * NX + ix + 1], c = push[(iy + 1) * NX + ix], d = push[(iy + 1) * NX + ix + 1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  };
  return (x, y, z) => {
    const zf = z * f;
    if (zf <= zmid) return z;            // the back is left alone
    const p = sample(x, y);
    if (!p) return z;
    const w = Math.min(1, (zf - zmid) / Math.max(1e-6, (zt(gy(y)) - zmid))); // full push at the front, none at the middle
    return (zf - p * Math.max(0, Math.min(1, w))) * f;
  };
}
