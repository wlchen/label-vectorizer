/* Vectorizer core: flat-colour raster artwork -> clean SVG paths.
   Pure functions, no DOM. Works in the browser and in Node. */
(function (root) {
'use strict';

// ---------------------------------------------------------------- palette
function detectPalette(px, w, h, o) {
  const n = w * h, hasAlpha = o.hasAlpha;
  const near = (i, j, t) => Math.abs(px[4*i]-px[4*j]) < t && Math.abs(px[4*i+1]-px[4*j+1]) < t && Math.abs(px[4*i+2]-px[4*j+2]) < t && Math.abs(px[4*i+3]-px[4*j+3]) < t;
  // pass 1: solid pixels (same as all four neighbours)
  const bins = new Map();
  const add = (i, wgt) => {
    const k = (px[4*i] >> 3) << 10 | (px[4*i+1] >> 3) << 5 | (px[4*i+2] >> 3);
    let b = bins.get(k); if (!b) { b = [0, 0, 0, 0]; bins.set(k, b); }
    b[0] += wgt; b[1] += px[4*i] * wgt; b[2] += px[4*i+1] * wgt; b[3] += px[4*i+2] * wgt;
  };
  const solid = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; if (px[4*i+3] < 250) continue;
    if (near(i, i-1, 12) && near(i, i+1, 12) && near(i, i-w, 12) && near(i, i+w, 12)) { solid[i] = 1; add(i, 1); }
  }
  const cluster = (bins, mergeDist) => {
    const arr = [...bins.values()].sort((a, b) => b[0] - a[0]); const cl = [];
    for (const b of arr) {
      const c = [b[1]/b[0], b[2]/b[0], b[3]/b[0]]; let hit = null;
      for (const q of cl) { const d = Math.hypot(q.c[0]-c[0], q.c[1]-c[1], q.c[2]-c[2]); if (d < mergeDist) { hit = q; break; } }
      if (hit) { hit.n += b[0]; if (b[0] > hit.peak) { hit.peak = b[0]; } }
      else cl.push({ c, n: b[0], peak: b[0], bg: b.length > 4 ? [b[4]/b[0], b[5]/b[0], b[6]/b[0]] : null });   // centre = colour of the most populated bin (exact flat colour)
    }
    return cl;
  };
  let pal = cluster(bins, o.mergeDist).filter(q => q.n >= Math.max(24, n * o.minFrac));
  // pass 2: thin flat features (rules, hairlines): flat along one axis, same colour on both sides across it
  const dist = (i, c) => Math.hypot(px[4*i]-c[0], px[4*i+1]-c[1], px[4*i+2]-c[2]);
  const bins2 = new Map();
  for (let y = 8; y < h - 8; y++) for (let x = 8; x < w - 8; x++) {
    const i = y * w + x; if (solid[i] || px[4*i+3] < 250) continue;
    let dm = 1e9; for (const q of pal) dm = Math.min(dm, dist(i, q.c)); if (dm < 20) continue;
    const hflat = near(i, i-1, 8) && near(i, i+1, 8) && near(i, i-2, 8) && near(i, i+2, 8);
    const vflat = near(i, i-w, 8) && near(i, i+w, 8) && near(i, i-2*w, 8) && near(i, i+2*w, 8);
    if (hflat === vflat) continue;
    const s = hflat ? w : 1, al_ = hflat ? 1 : w;
    let longRun = true; for (let k = 3; k <= 7; k++) if (!near(i, i - k*al_, 10) || !near(i, i + k*al_, 10)) { longRun = false; break; }
    if (!longRun) continue;                    // rules and hairlines run on; halos around text do not
    // walk out across the feature (max 3px) to solid pixels on both sides; they must match each other
    let a = -1, b = -1;
    for (let k = 1; k <= 3; k++) { if (a < 0 && solid[i - k*s]) a = i - k*s; if (b < 0 && solid[i + k*s]) b = i + k*s; }
    if (a < 0 || b < 0 || !near(a, b, 16) || near(a, i, 14)) continue;
    if (!near(a, i - 5*s, 16) || !near(a, i - 6*s, 16) || !near(b, i + 5*s, 16) || !near(b, i + 6*s, 16)) continue;   // not a halo beside another shape
    const k = (px[4*i] >> 3) << 10 | (px[4*i+1] >> 3) << 5 | (px[4*i+2] >> 3);
    let bb = bins2.get(k); if (!bb) { bb = [0, 0, 0, 0, 0, 0, 0]; bins2.set(k, bb); }
    bb[0]++; bb[1] += px[4*i]; bb[2] += px[4*i+1]; bb[3] += px[4*i+2]; bb[4] += px[4*a]; bb[5] += px[4*a+1]; bb[6] += px[4*a+2];
  }
  const thin = cluster(bins2, 24).filter(q => q.n >= Math.max(40, Math.min(w, h) * 0.15));
  // the soft second row of a hairline is a blend of the line and its background, not a colour of its own
  for (let a = thin.length - 1; a >= 0; a--) { const q = thin[a], A = q.bg; let drop = false;
    for (const B of thin) { if (B === q || !A) continue;
      const dx = B.c[0]-A[0], dy = B.c[1]-A[1], dz = B.c[2]-A[2], L2 = dx*dx + dy*dy + dz*dz; if (L2 < 400) continue;
      const t = ((q.c[0]-A[0])*dx + (q.c[1]-A[1])*dy + (q.c[2]-A[2])*dz) / L2; if (t < 0.12 || t > 0.9) continue;
      if (Math.hypot(q.c[0]-A[0]-t*dx, q.c[1]-A[1]-t*dy, q.c[2]-A[2]-t*dz) < 10) drop = true; }
    if (drop) thin.splice(a, 1); }
  for (const q of thin) { if (!pal.some(p => Math.hypot(p.c[0]-q.c[0], p.c[1]-q.c[1], p.c[2]-q.c[2]) < 45)) { q.thin = true; pal.push(q); } }
  pal.sort((a, b) => b.n - a.n);
  if (pal.length > o.maxColors) pal = pal.slice(0, o.maxColors);
  if (!pal.length) pal = [{ c: [0, 0, 0], n: 1 }];
  return pal.map(q => ({ rgb: q.c.map(v => Math.round(v)), count: q.n, thin: !!q.thin }));
}

// ---------------------------------------------------------------- soft membership
// every pixel = (1-t)*colour ia + t*colour ib, times alpha. Colours are only allowed where solid
// pixels of them exist nearby, so an edge blend can never turn into a third colour.
function classify(px, w, h, pal, o) {
  const n = w * h, K = pal.length;
  const ia = new Uint8Array(n), ib = new Uint8Array(n), tb = new Float32Array(n), al = new Float32Array(n);
  const P = pal.map(p => p.rgb);
  const core = new Uint8Array(n).fill(255); let M_flat;
  for (let i = 0; i < n; i++) {
    al[i] = px[4*i+3] / 255;
    let best = 0, bd = 1e9;
    for (let k = 0; k < K; k++) { const d = Math.hypot(px[4*i]-P[k][0], px[4*i+1]-P[k][1], px[4*i+2]-P[k][2]); if (d < bd) { bd = d; best = k; } }
    ia[i] = ib[i] = best; if (bd < 22 && px[4*i+3] > 200) core[i] = best;
  }
  { // a core pixel must sit in a flat area: single noisy pixels must not make a colour available nearby
    const flat = new Uint8Array(n), sim = (i, j) => Math.abs(px[4*i]-px[4*j]) < 18 && Math.abs(px[4*i+1]-px[4*j+1]) < 18 && Math.abs(px[4*i+2]-px[4*j+2]) < 18;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (core[i] !== 255 && sim(i, i-1) && sim(i, i+1) && sim(i, i-w) && sim(i, i+w)) flat[i] = 1; }
    for (let x = 0; x < w; x++) { flat[x] = core[x] !== 255 ? 1 : 0; flat[(h-1)*w + x] = core[(h-1)*w + x] !== 255 ? 1 : 0; }
    for (let y = 0; y < h; y++) { flat[y*w] = core[y*w] !== 255 ? 1 : 0; flat[y*w + w-1] = core[y*w + w-1] !== 255 ? 1 : 0; }
    M_flat = flat;
  }
  // candidate bitmask: colours with a core pixel within 2px
  const cand = new Uint16Array(n), tmp = new Uint16Array(n);
  for (let i = 0; i < n; i++) if (core[i] !== 255 && M_flat[i]) cand[i] = 1 << core[i];
  for (let pass = 0; pass < 2; pass++) {
    tmp.set(cand);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; let m = tmp[i];
      if (x > 0) m |= tmp[i-1]; if (x < w-1) m |= tmp[i+1]; if (y > 0) m |= tmp[i-w]; if (y < h-1) m |= tmp[i+w];
      if (pass === 0) { if (x > 0 && y > 0) m |= tmp[i-w-1]; if (x < w-1 && y > 0) m |= tmp[i-w+1]; if (x > 0 && y < h-1) m |= tmp[i+w-1]; if (x < w-1 && y < h-1) m |= tmp[i+w+1]; }
      cand[i] = m;
    }
  }
  // colours with solid pixels within roughly 12px (8px blocks, 3x3 blocks)
  const bw8 = (w + 7) >> 3, bh8 = (h + 7) >> 3, blk = new Uint16Array(bw8 * bh8), wideMask = new Uint16Array(bw8 * bh8);
  for (let i = 0; i < n; i++) if (core[i] !== 255 && M_flat[i]) blk[((i / w | 0) >> 3) * bw8 + ((i % w) >> 3)] |= 1 << core[i];
  for (let y = 0; y < bh8; y++) for (let x = 0; x < bw8; x++) { let m = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < bw8 && yy < bh8) m |= blk[yy * bw8 + xx]; } wideMask[y * bw8 + x] = m; }
  const popcnt = v => { let c = 0; while (v) { c += v & 1; v >>= 1; } return c; };
  // how common each colour is around here (cores of any shape, ~24px neighbourhood)
  const bc = new Float32Array(bw8 * bh8 * K), pop = new Float32Array(bw8 * bh8 * K);
  for (let i = 0; i < n; i++) if (core[i] !== 255) bc[(((i / w | 0) >> 3) * bw8 + ((i % w) >> 3)) * K + core[i]]++;
  for (let y = 0; y < bh8; y++) for (let x = 0; x < bw8; x++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= bw8 || yy >= bh8) continue; for (let k = 0; k < K; k++) pop[(y * bw8 + x) * K + k] += bc[(yy * bw8 + xx) * K + k]; }
  let penalty = null;
  const fit = (r, g, b, mask) => {       // best single colour or pair among mask
    let bi = -1, bj = -1, bt = 0, br = 1e9;
    for (let a = 0; a < K; a++) {
      if (!(mask >> a & 1)) continue;
      const A = P[a]; const d = Math.hypot(r-A[0], g-A[1], b-A[2]) + (penalty ? penalty[a] : 0);
      if (d < br) { br = d; bi = a; bj = a; bt = 0; }
      for (let c = a + 1; c < K; c++) {
        if (!(mask >> c & 1)) continue;
        const B = P[c], dx = B[0]-A[0], dy = B[1]-A[1], dz = B[2]-A[2], L2 = dx*dx + dy*dy + dz*dz;
        let t = ((r-A[0])*dx + (g-A[1])*dy + (b-A[2])*dz) / L2; if (t <= 0 || t >= 1) continue;
        let res = Math.hypot(r-A[0]-t*dx, g-A[1]-t*dy, b-A[2]-t*dz) + 2;     // +2: prefer a single colour when equal
        if (penalty) {   // sub-pixel (ClearType) text: each channel is its own blend of the two colours
          const o1 = Math.max(0, Math.min(A[0], B[0]) - r, r - Math.max(A[0], B[0])), o2 = Math.max(0, Math.min(A[1], B[1]) - g, g - Math.max(A[1], B[1])), o3 = Math.max(0, Math.min(A[2], B[2]) - b, b - Math.max(A[2], B[2]));
          const cw = Math.hypot(o1, o2, o3) + 6;
          if (cw < res) { res = cw; t = ((dx ? (r-A[0])/dx : 0) + (dy ? (g-A[1])/dy : 0) + (dz ? (b-A[2])/dz : 0)) / ((dx ? 1 : 0) + (dy ? 1 : 0) + (dz ? 1 : 0) || 1); t = Math.min(1, Math.max(0, t)); }
          res += Math.max(penalty[a], penalty[c]);
        }
        if (res < br) { br = res; bi = a; bj = c; bt = t; }
      }
    }
    return [bi, bj, bt, br];
  };
  const all = (1 << K) - 1, pen = new Float32Array(K);
  for (let i = 0; i < n; i++) {
    if (core[i] !== 255 && M_flat[i]) continue;
    if (al[i] < 0.02) continue;
    const r = px[4*i], g = px[4*i+1], b = px[4*i+2];
    let f = cand[i] ? fit(r, g, b, cand[i]) : null;
    const nc = popcnt(cand[i]);
    if (nc < 2 && (!f || f[3] > 28)) {        // not between two solid colours: look further afield, then anywhere
      const wide = wideMask[((i / w | 0) >> 3) * bw8 + ((i % w) >> 3)];
      let f2 = popcnt(wide) >= 2 ? fit(r, g, b, wide) : null;
      if (!f2 || f2[3] > 28) {
        const base = (((i / w | 0) >> 3) * bw8 + ((i % w) >> 3)) * K; let mx = 0, bgk = cand[i] ? 31 - Math.clz32(cand[i]) : -1;
        for (let k = 0; k < K; k++) if (k !== bgk && pop[base + k] > mx) mx = pop[base + k];
        penalty = pen; for (let k = 0; k < K; k++) pen[k] = k === bgk ? 0 : 40 * (1 - (mx ? pop[base + k] / mx : 0));
        const f3 = fit(r, g, b, all); penalty = null; if (!f2 || f3[3] < f2[3] - 12) f2 = f3;
      }
      if (!f || f2[3] < f[3] - 12) f = f2;
    }
    ia[i] = f[0]; ib[i] = f[1]; tb[i] = f[2];
  }
  // Faint colours (close to a bigger, lighter/darker neighbour colour) that hug a strong shape are compression
  // halos, not artwork: fold them into the colour they are a faint version of. Isolated faint shapes are kept.
  const cnt = new Float64Array(K); for (let i = 0; i < n; i++) cnt[tb[i] > 0.5 ? ib[i] : ia[i]]++;
  for (let f = 0; f < K; f++) {
    let base = -1, bd = 40; for (let b = 0; b < K; b++) { if (b === f || cnt[b] < cnt[f] * 4) continue; const d = Math.hypot(P[f][0]-P[b][0], P[f][1]-P[b][1], P[f][2]-P[b][2]); if (d < bd) { bd = d; base = b; } }
    if (base < 0 || !cnt[f]) continue;
    const strong = new Uint8Array(n), t2 = new Uint8Array(n);
    for (let i = 0; i < n; i++) { const k = tb[i] > 0.5 ? ib[i] : ia[i]; if (k !== f && k !== base && Math.hypot(P[k][0]-P[base][0], P[k][1]-P[base][1], P[k][2]-P[base][2]) >= 80) strong[i] = 1; }
    for (let pass = 0; pass < 4; pass++) { t2.set(strong); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (t2[i]) continue;
      if ((x > 0 && t2[i-1]) || (x < w-1 && t2[i+1]) || (y > 0 && t2[i-w]) || (y < h-1 && t2[i+w]) || (x > 0 && y > 0 && t2[i-w-1]) || (x < w-1 && y > 0 && t2[i-w+1]) || (x > 0 && y < h-1 && t2[i+w-1]) || (x < w-1 && y < h-1 && t2[i+w+1])) strong[i] = 1; } }
    for (let i = 0; i < n; i++) if (strong[i]) { if (ia[i] === f) ia[i] = base; if (ib[i] === f) ib[i] = base; if (ia[i] === ib[i]) tb[i] = 0; }
  }
  return { ia, ib, tb, al };
}

// ---------------------------------------------------------------- 2D codes (grid rebuild, no decoding)
function findCodes(lum, w, h, o) {
  // lum: Float32 darkness 0..1. Find square blobs of dark modules on a regular grid.
  const dark = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) dark[i] = lum[i] > 0.5 ? 1 : 0;
  const out = [], seen = [], cands = [], tried = new Set();
  for (const R of [3, 5, 8, 12, 18]) {      // the gap-closing radius must suit the (unknown) module size
    const dil = boxMax(boxMax(dark, w, h, R, true), w, h, R, false);
    const lab = new Uint8Array(w * h), stack = [];
    for (let s = 0; s < w * h; s++) {
      if (!dil[s] || lab[s]) continue;
      let x0 = w, y0 = h, x1 = 0, y1 = 0; stack.push(s); lab[s] = 1;
      while (stack.length) {
        const i = stack.pop(), x = i % w, y = (i / w) | 0;
        if (dark[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x > 0 && dil[i-1] && !lab[i-1]) { lab[i-1] = 1; stack.push(i-1); }
        if (x < w-1 && dil[i+1] && !lab[i+1]) { lab[i+1] = 1; stack.push(i+1); }
        if (y > 0 && dil[i-w] && !lab[i-w]) { lab[i-w] = 1; stack.push(i-w); }
        if (y < h-1 && dil[i+w] && !lab[i+w]) { lab[i+w] = 1; stack.push(i+w); }
      }
      const c = { x0, y0, x1: x1 + 1, y1: y1 + 1 }, bw = c.x1 - c.x0, bh = c.y1 - c.y0;
      const key = c.x0 + ',' + c.y0 + ',' + c.x1 + ',' + c.y1; if (bw < 40 || bh < 40 || tried.has(key)) continue; tried.add(key);
      let res = tryGrid(lum, w, h, c.x0, c.y0, c.x1, c.y1);
      // a code with other ink attached on one side (text right next to it): try the square at each end
      if (!res && bw > bh * 1.15) res = tryGrid(lum, w, h, c.x0, c.y0, c.x0 + bh, c.y1) || tryGrid(lum, w, h, c.x1 - bh, c.y0, c.x1, c.y1);
      if (!res && bh > bw * 1.15) res = tryGrid(lum, w, h, c.x0, c.y0, c.x1, c.y0 + bw) || tryGrid(lum, w, h, c.x0, c.y1 - bw, c.x1, c.y1);
      if (res) cands.push(res);
    }
  }
  cands.sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0));
  for (const res of cands) { const q = { x0: res.x0, y0: res.y0, x1: res.x1, y1: res.y1 };
    const hit = seen.some(s => Math.min(q.x1, s.x1) - Math.max(q.x0, s.x0) > 0 && Math.min(q.y1, s.y1) - Math.max(q.y0, s.y0) > 0);
    if (!hit) { out.push(res); seen.push(q); } }
  return out;
}
function boxMax(src, w, h, R, horiz) {
  const dst = new Uint8Array(w * h);
  if (horiz) for (let y = 0; y < h; y++) { let cnt = 0; const row = y * w;
    for (let x = 0; x < Math.min(R, w); x++) cnt += src[row + x];
    for (let x = 0; x < w; x++) { if (x + R < w) cnt += src[row + x + R]; if (x - R - 1 >= 0) cnt -= src[row + x - R - 1]; dst[row + x] = cnt > 0 ? 1 : 0; } }
  else for (let x = 0; x < w; x++) { let cnt = 0;
    for (let y = 0; y < Math.min(R, h); y++) cnt += src[y * w + x];
    for (let y = 0; y < h; y++) { if (y + R < h) cnt += src[(y + R) * w + x]; if (y - R - 1 >= 0) cnt -= src[(y - R - 1) * w + x]; dst[y * w + x] = cnt > 0 ? 1 : 0; } }
  return dst;
}
function tryGrid(lum, w, h, X0, Y0, X1, Y1) {
  // tighten to the ink inside the candidate box
  let x0 = X1, y0 = Y1, x1 = X0, y1 = Y0;
  for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) if (lum[y * w + x] > 0.5) { if (x < x0) x0 = x; if (x + 1 > x1) x1 = x + 1; if (y < y0) y0 = y; if (y + 1 > y1) y1 = y + 1; }
  const bw = x1 - x0, bh = y1 - y0; if (bw < 40 || bh < 40) return null;
  const ar = bw / bh; if (ar < 0.93 || ar > 1.07) return null;
  // sub-pixel bounds from edge coverage
  const colInk = x => { let s = 0; for (let y = y0; y < y1; y++) s += lum[y * w + x]; return s; };
  const rowInk = y => { let s = 0; for (let x = x0; x < x1; x++) s += lum[y * w + x]; return s; };
  const edge = (f, a, b, dir) => {   // position where ink starts, using the partial first row/col
    const full = Math.max(f(a + dir), f(a + 2 * dir), 1e-6), part = Math.min(1, f(a) / full);
    const out = (a - dir >= 0 && a - dir < b) ? Math.min(1, f(a - dir) / full) : 0;
    return dir > 0 ? a + 1 - part - out : a + part + out;
  };
  let fx0 = edge(colInk, x0, w, 1), fx1 = edge(colInk, x1 - 1, w, -1), fy0 = edge(rowInk, y0, h, 1), fy1 = edge(rowInk, y1 - 1, h, -1);
  // run lengths -> module pitch
  const runs = [];
  const scan = (len, get) => { let cur = get(0), st = 0; for (let k = 1; k <= len; k++) { const v = k < len ? get(k) : !cur; if (v !== cur) { if (st > 0 && k < len) runs.push(k - st); st = k; cur = v; } } };
  for (let y = y0; y < y1; y += 1) scan(bw, k => lum[y * w + x0 + k] > 0.5);
  for (let x = x0; x < x1; x += 1) scan(bh, k => lum[(y0 + k) * w + x] > 0.5);
  if (runs.length < 200) return null;
  const size = (fx1 - fx0 + fy1 - fy0) / 2;
  // score every module count by how well run lengths are whole multiples of the pitch
  const scored = [];
  for (let N = 10; N <= 180; N++) {
    const p = size / N; if (p < 2.2) break;
    let e = 0; for (const r of runs) { const q = Math.max(1, r / p), f = q - Math.round(q); e += f * f; }
    scored.push({ N, e: e / runs.length });
  }
  if (!scored.length) return null;
  scored.sort((a, b) => a.e - b.e);
  const sampleAt = (N, ax0, ay0, ax1, ay1) => {
    const m = new Uint8Array(N * N); let clear = 0, err = 0;
    const px_ = (ax1 - ax0) / N, py_ = (ay1 - ay0) / N;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const xa = Math.round(ax0 + (c + 0.25) * px_), xb = Math.max(xa + 1, Math.round(ax0 + (c + 0.75) * px_));
      const ya = Math.round(ay0 + (r + 0.25) * py_), yb = Math.max(ya + 1, Math.round(ay0 + (r + 0.75) * py_));
      let s = 0, cnt = 0; for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) { if (x >= 0 && x < w && y >= 0 && y < h) { s += lum[y * w + x]; cnt++; } }
      const v = cnt ? s / cnt : 0; m[r * N + c] = v > 0.5 ? 1 : 0; if (v < 0.25 || v > 0.75) clear++; err += Math.min(v, 1 - v);
    }
    return { m, clear: clear / (N * N), err: err / (N * N) };
  };
  let best = null;
  for (const cnd of scored.slice(0, 6)) {
    const N = cnd.N, sample = (a, b, c, d) => sampleAt(N, a, b, c, d);
    // refine the four bounds so that cells are as clearly dark/light as possible
    let bb = [fx0, fy0, fx1, fy1], cur = sample(...bb);
    for (const step of [0.5, 0.25, 0.1]) { let improved = true, guard = 0;
      while (improved && guard++ < 20) { improved = false;
        for (let k = 0; k < 4; k++) for (const s of [-step, step]) { const t = bb.slice(); t[k] += s; if (Math.abs(t[k] - [fx0, fy0, fx1, fy1][k]) > 2.5) continue; const r = sample(...t); if (r.err < cur.err - 1e-5) { bb = t; cur = r; improved = true; } } } }
    if (!best || cur.err < best.cur.err * 0.9 || (cur.err < best.cur.err * 1.1 && N < best.N)) best = { N, bb, cur, e: cnd.e };
  }
  let N = best.N, bb = best.bb, cur = best.cur;
  // a pattern that is just a coarser grid drawn twice as fine is not a code of this size (e.g. one finder pattern)
  for (;;) { if (N % 2) break; let dbl = true; for (let r = 0; r < N && dbl; r += 2) for (let c = 0; c < N; c += 2) { const v = cur.m[r * N + c]; if (cur.m[r * N + c + 1] !== v || cur.m[(r + 1) * N + c] !== v || cur.m[(r + 1) * N + c + 1] !== v) { dbl = false; break; } }
    if (!dbl) break; N /= 2; cur = sampleAt(N, ...bb); }
  if (N < 10 || best.e > 0.03) return null;
  { let tr = 0; for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { if (c + 1 < N && cur.m[r * N + c] !== cur.m[r * N + c + 1]) tr++; if (r + 1 < N && cur.m[r * N + c] !== cur.m[(r + 1) * N + c]) tr++; }
    if (tr / (2 * N * (N - 1)) < 0.25) return null; }     // a code is busy: neighbouring modules differ often
  if (cur.clear < 0.93) return null;
  let on = 0; for (let i = 0; i < N * N; i++) on += cur.m[i]; const fill = on / (N * N);
  if (fill < 0.25 || fill > 0.75) return null;
  return { N, x0: bb[0], y0: bb[1], x1: bb[2], y1: bb[3], mods: cur.m };
}
function codePath(c) {
  const N = c.N, m = c.mods, E = new Map(), key = (x, y) => y * (N + 1) + x;
  const addE = (a, b) => { const rk = b * 100000 + a; if (E.has(rk)) E.delete(rk); else E.set(a * 100000 + b, [a, b]); };
  for (let r = 0; r < N; r++) for (let q = 0; q < N; q++) if (m[r * N + q]) {
    addE(key(q, r), key(q + 1, r)); addE(key(q + 1, r), key(q + 1, r + 1)); addE(key(q + 1, r + 1), key(q, r + 1)); addE(key(q, r + 1), key(q, r)); }
  const out = new Map(); for (const [a, b] of E.values()) { if (!out.has(a)) out.set(a, []); out.get(a).push(b); }
  const mx = (c.x1 - c.x0) / N, my = (c.y1 - c.y0) / N, f = v => (Math.round(v * 100) / 100).toString();
  let d = '';
  while (out.size) {
    const start = out.keys().next().value; let cur = start, prev = -1; const pts = [];
    for (;;) {
      pts.push(cur); const nx = out.get(cur); let nxt = nx[0];
      if (nx.length > 1 && prev >= 0) {   // at a diagonal touch turn right, keeping the two modules separate shapes
        const cx = cur % (N + 1), cy = (cur / (N + 1)) | 0, px = prev % (N + 1), py = (prev / (N + 1)) | 0, dx = cx - px, dy = cy - py;
        const pref = key(cx - dy, cy + dx); if (nx.includes(pref)) nxt = pref;
      }
      nx.splice(nx.indexOf(nxt), 1); if (!nx.length) out.delete(cur);
      prev = cur; cur = nxt; if (cur === start) break;
    }
    const P = pts.map(k => [k % (N + 1), (k / (N + 1)) | 0]), keep = [];
    for (let i = 0; i < P.length; i++) { const a = P[(i - 1 + P.length) % P.length], p = P[i], b = P[(i + 1) % P.length];
      if ((p[0] - a[0]) * (b[1] - p[1]) !== (p[1] - a[1]) * (b[0] - p[0])) keep.push(p); }
    d += 'M' + keep.map(p => f(c.x0 + p[0] * mx) + ' ' + f(c.y0 + p[1] * my)).join('L') + 'Z';
  }
  return d;
}

// ---------------------------------------------------------------- contours (marching squares, sub-pixel)
function contours(cov, w, h) {
  // cov sampled at pixel centres; returns closed polylines [[x,y],...] in pixel units, inside on the left
  const W = w + 2, H = h + 2, g = new Float32Array(W * H);
  for (let y = 0; y < h; y++) g.set(cov.subarray(y * w, y * w + w), (y + 1) * W + 1);
  const T = 0.5, nxt = new Int32Array(2 * W * H).fill(-1), ex = new Float32Array(2 * W * H), ey = new Float32Array(2 * W * H);
  const lerp = (a, b) => { const d = b - a; return Math.abs(d) < 1e-9 ? 0.5 : Math.min(1, Math.max(0, (T - a) / d)); };
  for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
    const i = y * W + x, a = g[i], b = g[i + 1], c = g[i + W + 1], d = g[i + W];
    const code = (a >= T ? 1 : 0) | (b >= T ? 2 : 0) | (c >= T ? 4 : 0) | (d >= T ? 8 : 0);
    if (code === 0 || code === 15) continue;
    // edge ids: top = 2i, left = 2i+1, bottom = 2(i+W), right = 2(i+1)+1
    const eT = 2 * i, eL = 2 * i + 1, eB = 2 * (i + W), eR = 2 * (i + 1) + 1;
    const pT = [x + lerp(a, b), y], pB = [x + lerp(d, c), y + 1], pL = [x, y + lerp(a, d)], pR = [x + 1, y + lerp(b, c)];
    const put = (e, p) => { ex[e] = p[0] - 0.5; ey[e] = p[1] - 0.5; };   // back to image coords (pad 1, centre 0.5)
    const seg = (e1, p1, e2, p2, ix, iy) => {  // orient so the inside reference point is on the left (y down)
      const cr = (p2[0] - p1[0]) * (iy - p1[1]) - (p2[1] - p1[1]) * (ix - p1[0]);
      put(e1, p1); put(e2, p2); if (cr < 0) nxt[e1] = e2; else nxt[e2] = e1;
    };
    const cx = x + 0.5, cy = y + 0.5;
    switch (code) {
      case 1: seg(eL, pL, eT, pT, x, y); break; case 14: seg(eL, pL, eT, pT, x + 1, y + 1); break;
      case 2: seg(eT, pT, eR, pR, x + 1, y); break; case 13: seg(eT, pT, eR, pR, x, y + 1); break;
      case 4: seg(eR, pR, eB, pB, x + 1, y + 1); break; case 11: seg(eR, pR, eB, pB, x, y); break;
      case 8: seg(eB, pB, eL, pL, x, y + 1); break; case 7: seg(eB, pB, eL, pL, x + 1, y); break;
      case 3: seg(eL, pL, eR, pR, cx, y); break; case 12: seg(eL, pL, eR, pR, cx, y + 1); break;
      case 6: seg(eT, pT, eB, pB, x + 1, cy); break; case 9: seg(eT, pT, eB, pB, x, cy); break;
      case 5: case 10: {
        const mid = (a + b + c + d) / 4 >= T, tlIn = code === 5;   // 5: tl & br inside; 10: tr & bl inside
        if (mid === tlIn) {                      // the two inside corners are joined: cut off the outside corners
          if (tlIn) { seg(eT, pT, eR, pR, x, y + 1); seg(eB, pB, eL, pL, x + 1, y); }
          else { seg(eL, pL, eT, pT, x + 1, y + 1); seg(eR, pR, eB, pB, x, y); }
        } else {                                 // inside corners are separate
          if (tlIn) { seg(eL, pL, eT, pT, x, y); seg(eR, pR, eB, pB, x + 1, y + 1); }
          else { seg(eT, pT, eR, pR, x + 1, y); seg(eB, pB, eL, pL, x, y + 1); }
        }
      }
    }
  }
  const loops = [];
  for (let s = 0; s < nxt.length; s++) {
    if (nxt[s] < 0) continue; const pts = []; let e = s, guard = 0;
    while (nxt[e] >= 0 && guard++ < 4e6) { pts.push([ex[e], ey[e]]); const t = nxt[e]; nxt[e] = -1; e = t; }
    if (pts.length >= 3) loops.push(pts);
  }
  return loops;
}

// ---------------------------------------------------------------- curve fitting
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], addv = (a, b) => [a[0] + b[0], a[1] + b[1]], mul = (a, s) => [a[0] * s, a[1] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1], len = a => Math.hypot(a[0], a[1]), norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };

function resample(pts, step) {            // closed polyline -> closed, uniform arc length
  const n = pts.length; let L = 0; const seg = new Float64Array(n);
  for (let i = 0; i < n; i++) { seg[i] = len(sub(pts[(i + 1) % n], pts[i])); L += seg[i]; }
  const m = Math.max(8, Math.round(L / step)), h = L / m, out = []; let i = 0, acc = 0;
  for (let k = 0; k < m; k++) { const t = k * h; while (acc + seg[i] < t && i < n - 1) { acc += seg[i]; i++; }
    const u = seg[i] > 1e-12 ? (t - acc) / seg[i] : 0, a = pts[i], b = pts[(i + 1) % n]; out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]); }
  return { pts: out, step: h, length: L };
}
function area(pts) { let s = 0; for (let i = 0, n = pts.length; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; }

// Schneider's algorithm (open point list, fixed end tangents)
function fitCubic(d, t1, t2, tol, out) {
  const n = d.length;
  if (n === 2) { const dist = len(sub(d[1], d[0])) / 3; out.push([d[0], addv(d[0], mul(t1, dist)), addv(d[1], mul(t2, dist)), d[1]]); return; }
  let u = chord(d), bez = genBez(d, u, t1, t2), [err, split] = maxErr(d, bez, u);
  if (err < tol) { out.push(bez); return; }
  if (err < tol * 16) for (let it = 0; it < 4; it++) { u = reparam(d, bez, u); bez = genBez(d, u, t1, t2); [err, split] = maxErr(d, bez, u); if (err < tol) { out.push(bez); return; } }
  split = Math.max(1, Math.min(n - 2, split));
  const a = d[Math.max(0, split - 2)], b = d[Math.min(n - 1, split + 2)], tc = norm(sub(a, b));
  fitCubic(d.slice(0, split + 1), t1, tc, tol, out); fitCubic(d.slice(split), mul(tc, -1), t2, tol, out);
}
function chord(d) { const u = [0]; for (let i = 1; i < d.length; i++) u.push(u[i - 1] + len(sub(d[i], d[i - 1]))); const L = u[u.length - 1] || 1; return u.map(v => v / L); }
function bezPt(b, t) { const s = 1 - t, a = s * s * s, c = 3 * s * s * t, e = 3 * s * t * t, f = t * t * t; return [a * b[0][0] + c * b[1][0] + e * b[2][0] + f * b[3][0], a * b[0][1] + c * b[1][1] + e * b[2][1] + f * b[3][1]]; }
function genBez(d, u, t1, t2) {
  const n = d.length, p0 = d[0], p3 = d[n - 1]; let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (let i = 0; i < n; i++) { const t = u[i], s = 1 - t, b0 = s * s * s, b1 = 3 * s * s * t, b2 = 3 * s * t * t, b3 = t * t * t;
    const a1 = mul(t1, b1), a2 = mul(t2, b2); c00 += dot(a1, a1); c01 += dot(a1, a2); c11 += dot(a2, a2);
    const tmp = sub(d[i], addv(mul(p0, b0 + b1), mul(p3, b2 + b3))); x0 += dot(a1, tmp); x1 += dot(a2, tmp); }
  const det = c00 * c11 - c01 * c01, segL = len(sub(p3, p0)); let al1, al2;
  if (Math.abs(det) > 1e-12) { al1 = (x0 * c11 - x1 * c01) / det; al2 = (c00 * x1 - c01 * x0) / det; } else al1 = al2 = 0;
  const eps = 1e-6 * segL;
  if (al1 < eps || al2 < eps || al1 > segL * 0.9 || al2 > segL * 0.9) al1 = al2 = segL / 3;
  return [p0, addv(p0, mul(t1, al1)), addv(p3, mul(t2, al2)), p3];
}
function maxErr(d, b, u) { let m = 0, k = (d.length / 2) | 0; for (let i = 1; i < d.length - 1; i++) { const p = bezPt(b, u[i]), e = (p[0] - d[i][0]) ** 2 + (p[1] - d[i][1]) ** 2; if (e > m) { m = e; k = i; } } return [m, k]; }
function reparam(d, b, u) {
  const d1 = [0, 1, 2].map(i => mul(sub(b[i + 1], b[i]), 3)), d2 = [0, 1].map(i => mul(sub(d1[i + 1], d1[i]), 2));
  return u.map((t, i) => { const s = 1 - t, q = bezPt(b, t), q1 = [s * s * d1[0][0] + 2 * s * t * d1[1][0] + t * t * d1[2][0], s * s * d1[0][1] + 2 * s * t * d1[1][1] + t * t * d1[2][1]],
    q2 = [s * d2[0][0] + t * d2[1][0], s * d2[0][1] + t * d2[1][1]], df = sub(q, d[i]), num = dot(df, q1), den = dot(q1, q1) + dot(df, q2);
    return Math.abs(den) < 1e-12 ? t : Math.min(1, Math.max(0, t - num / den)); });
}

// least-squares line through points: {c:[x,y], d:[dx,dy] unit, dev:max distance}
function lsqLine(pts, a, b) {
  let sx = 0, sy = 0, n = 0; for (let i = a; i <= b; i++) { sx += pts[i][0]; sy += pts[i][1]; n++; }
  const cx = sx / n, cy = sy / n; let xx = 0, xy = 0, yy = 0;
  for (let i = a; i <= b; i++) { const dx = pts[i][0] - cx, dy = pts[i][1] - cy; xx += dx * dx; xy += dx * dy; yy += dy * dy; }
  const th = 0.5 * Math.atan2(2 * xy, xx - yy); let d = [Math.cos(th), Math.sin(th)];
  if (dot(d, sub(pts[b], pts[a])) < 0) d = [-d[0], -d[1]];
  let dev = 0; for (let i = a; i <= b; i++) dev = Math.max(dev, Math.abs((pts[i][0] - cx) * d[1] - (pts[i][1] - cy) * d[0]));
  return { c: [cx, cy], d, dev };
}

// Stair-steps: where an outline heads diagonally overall but is locally made of horizontal and vertical bits,
// the source was enlarged from a coarser bitmap. Returns the smoothing (px) that removes steps of that size.
function stairInfo(raw) {
  const rs = resample(raw, 0.5), P = rs.pts, n = P.length, h = rs.step; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const p of raw) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
  const thick = 2 * Math.abs(area(raw)) / (rs.length || 1), res = { sigma: 0, len: rs.length, thick, x0, x1, y0, y1 };
  if (rs.length <= 24) return res;
  const kL = Math.max(4, Math.round(6 / h)), k1 = Math.max(1, Math.round(0.75 / h)), axis = new Uint8Array(n), diag = new Uint8Array(n);
  let nd = 0, na = 0;
  for (let i = 0; i < n; i++) {
    const A = P[(i - kL + n) % n], B = P[(i + kL) % n], lx = Math.abs(B[0] - A[0]), ly = Math.abs(B[1] - A[1]);
    const a = P[(i - k1 + n) % n], b = P[(i + k1) % n], sx = Math.abs(b[0] - a[0]), sy = Math.abs(b[1] - a[1]);
    // both halves of the long chord must head the same diagonal way (a corner between two axis-aligned edges does not count)
    const p = P[i], u = [p[0] - A[0], p[1] - A[1]], v = [B[0] - p[0], B[1] - p[1]], dg = q => Math.min(Math.abs(q[0]), Math.abs(q[1])) > 0.27 * Math.max(Math.abs(q[0]), Math.abs(q[1]));
    const cs = (u[0] * v[0] + u[1] * v[1]) / ((Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1])) || 1);
    if (Math.min(lx, ly) > 0.27 * Math.max(lx, ly) && dg(u) && dg(v) && cs > 0.94) { diag[i] = 1; nd++; if (Math.min(sx, sy) < 0.2 * Math.max(sx, sy)) { axis[i] = 1; na++; } }
  }
  if (nd * h >= 40 && na / nd > 0.11) {
    const runs = []; let run = 0; for (let i = 0; i < 2 * n; i++) { const j = i % n; if (diag[j] && axis[j]) run++; else { if (run && i >= n) runs.push(run * h); run = 0; } }
    runs.sort((x, y) => x - y); const stepLen = runs.length ? runs[(runs.length * 0.6) | 0] : 1;
    res.sigma = Math.min(Math.max(1.6, 1.1 * stepLen), 3, 0.25 * thick);
  }
  return res;
}

/* Turn one closed contour into path data.
   1 find corners (turning concentrated within ~1px), 2 find straight runs, 3 pieces are LINE or CURVE,
   4 straighten near-horizontal/vertical lines, 5 nodes: line x line -> intersection; otherwise the point
   projected on the line, 6 fit cubics to the curved pieces with fixed ends. */
function fitContour(raw, o) {
  { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of raw) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    if (Math.max(Math.abs(area(raw)), (x1 - x0) * (y1 - y0) * 0.3) < o.minArea) return ''; }   // specks only; thin outlines can have near-zero signed area
  const rs = resample(raw, 0.5), n = rs.pts.length, h = rs.step; let P = rs.pts;
  const sg = o.smooth || 0;
  const st = o.stair || 0;
  if ((sg > 0.05 || st > 0.05) && rs.length > 12) {
    // gaussian smoothing along the outline. The user's amount applies everywhere; the automatic stair-step amount
    // applies only away from clean horizontal/vertical edges, so those edges and the corners between them stay crisp.
    const clean = new Float32Array(n);
    if (st > 0.05) {
      const mark = new Uint8Array(n), minRun = Math.round(6 / h);
      for (const ax of [0, 1]) { let i = 0; while (i < 2 * n) { let j = i, sum = P[i % n][ax], cnt = 1;
          while (j + 1 < i + n && Math.abs(P[(j + 1) % n][ax] - sum / cnt) < 0.22) { j++; sum += P[j % n][ax]; cnt++; }
          if (j - i >= minRun) for (let q = i; q <= j; q++) mark[q % n] = 1; i = j + 1; } }
      const gap = Math.round(2 / h); let i = 0;                       // close short gaps (corner rounding between two clean edges)
      while (i < n) { if (mark[i]) { i++; continue; } let j = i; while (j < n && !mark[j]) j++; if (j - i <= gap && mark[(i - 1 + n) % n] && mark[j % n]) for (let q = i; q < j; q++) mark[q] = 1; i = j; }
      const R = Math.round(1.5 / h); for (let q = 0; q < n; q++) { let c = 0; for (let k = -R; k <= R; k++) c += mark[((q + k) % n + n) % n]; clean[q] = c / (2 * R + 1); }
    }
    const lim = rs.length / 14, Q = new Array(n);
    for (let i = 0; i < n; i++) {
      const sLoc = Math.min(Math.max(sg, st * (1 - clean[i])), lim);
      if (sLoc < 0.05) { Q[i] = rs.pts[i]; continue; }
      const sgn = sLoc / h, R = Math.ceil(3 * sgn); let x = 0, y = 0, ws = 0;
      for (let k = -R; k <= R; k++) { const p = rs.pts[(((i + k) % n) + n) % n], v = Math.exp(-k * k / (2 * sgn * sgn)); x += p[0] * v; y += p[1] * v; ws += v; }
      Q[i] = [x / ws, y / ws];
    }
    P = Q;
  }
  const f = v => (Math.round(v * 100) / 100).toString(), X = o.xf, pt = X ? (p => f(p[0] * X[0] + X[2]) + ' ' + f(p[1] * X[1] + X[3])) : (p => f(p[0]) + ' ' + f(p[1]));
  if (rs.length < 9) {   // tiny shape: smooth closed curve through a few points
    const m = Math.max(4, Math.min(8, Math.round(rs.length / 1.5))), q = []; for (let k = 0; k < m; k++) q.push(P[Math.floor(k * n / m)]);
    let d = 'M' + pt(mid(q[m - 1], q[0])); for (let k = 0; k < m; k++) d += 'Q' + pt(q[k]) + ' ' + pt(mid(q[k], q[(k + 1) % m])); return d + 'Z';
  }
  const at = i => P[((i % n) + n) % n];
  const turn = (i, k) => { const a = sub(at(i), at(i - k)), b = sub(at(i + k), at(i)); return Math.atan2(a[0] * b[1] - a[1] * b[0], dot(a, b)); };
  // --- corners
  const se = Math.max(sg, st), bl = Math.min(1.5, Math.max(0, (o.blur || 0) - 0.45));   // how much softer than a crisp antialiased edge the source is
  const blc = st > 0.05 ? 0 : bl, k1 = Math.max(1, Math.round((1.0 + 1.6 * se + (o.cK1 || 0) * blc) / h)), k2 = Math.max(2, Math.round((2.0 + 3.2 * se + (o.cK2 || 0) * blc) / h)), T = o.cornerAngle * Math.PI / 180, sharpR = 0.7 - (o.cR || 0) * Math.min(blc, 0.4);   // a blurred source rounds every corner by about its blur: look at it from that far back
  const th2 = new Float32Array(n), isC = new Uint8Array(n);
  for (let i = 0; i < n; i++) th2[i] = Math.abs(turn(i, k2));
  const corners = [];
  if (o.cornerAngle < 179) for (let i = 0; i < n; i++) {
    if (th2[i] < T) continue; let mx = true;
    for (let j = -k2; j <= k2; j++) if (j && (th2[((i + j) % n + n) % n] > th2[i] || (th2[((i + j) % n + n) % n] === th2[i] && j < 0))) { mx = false; break; }
    if (!mx) continue;
    if (Math.abs(turn(i, k1)) > sharpR * th2[i]) { corners.push(i); isC[i] = 1; }
  }
  // --- shallow corners (30-55 deg, e.g. where the diagonal of an N leaves its stem): only when both arms are
  // really straight, which a curve of any radius that could turn this much over this distance is not
  if (o.cornerAngle < 179 && o.weak !== false && st < 0.05) {   /* not on stair-stepped outlines: their steps are all shallow corners */ const La = Math.round(4.5 / h), tolA = 0.12 * (1 + se) + 0.1 * bl, Tw = Math.max(28, o.cornerAngle - 27) * Math.PI / 180;
    const armDev = (a, b) => { const A = at(a), B = at(b), dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1; let mx = 0; for (let j = a + 1; j < b; j++) { const p = at(j), dv = Math.abs((p[0] - A[0]) * dy - (p[1] - A[1]) * dx) / L; if (dv > mx) mx = dv; } return mx; };
    if (n > 2 * (La + k2) + 4) for (let i = 0; i < n; i++) { if (isC[i] || th2[i] < Tw || th2[i] >= T) continue; let mx = true;
      for (let j = -2 * k2; j <= 2 * k2; j++) { const q = ((i + j) % n + n) % n; if (j && (isC[q] || th2[q] > th2[i] || (th2[q] === th2[i] && j < 0))) { mx = false; break; } }
      if (!mx) continue;
      if (armDev(i - k2 - La, i - k2) > tolA || armDev(i + k2, i + k2 + La) > tolA) continue;
      const a = sub(at(i - k2), at(i - k2 - La)), b = sub(at(i + k2 + La), at(i + k2)), ang = Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], dot(a, b))); if (ang < Tw) continue;
      corners.push(i); isC[i] = 1; }
    corners.sort((x, y) => x - y); }
  // --- straight runs between corners: grow while the samples stay on one line
  const nodes = [];   // {i, sharp}
  for (const c of corners) nodes.push({ i: c, sharp: true });
  const spans = [];   // stretches between consecutive corners (or the whole loop)
  if (corners.length === 0) spans.push([0, n]); else for (let q = 0; q < corners.length; q++) { const a = corners[q], b = corners[(q + 1) % corners.length]; spans.push([a, b > a ? b : b + n]); }
  const lines = [];   // {a, b} sample index ranges (may exceed n)
  const minRun = Math.round(o.minLine / h), tolL = o.lineTol * (1 + se);
  for (const [sa, sb] of spans) {
    const L = sb - sa; if (L < 3) continue;
    const idx = j => P[((j % n) + n) % n], seg = []; for (let j = sa; j <= sb; j++) seg.push(idx(j));
    const trim = (sa === 0 && sb === n && !corners.length) ? 0 : Math.min(Math.round((0.8 + 1.5 * se) / h), Math.floor(L / 4));   // corner rounding zone
    // whole span straight?
    if (L >= 3) { const ln = lsqLine(seg, trim, seg.length - 1 - trim); if (ln.dev < tolL && corners.length) { lines.push({ a: sa, b: sb, ln, whole: true }); continue; } }
    if (!o.straighten && true) { /* still detect lines inside smooth spans: they keep long edges crisp */ }
    let j = trim; const g1 = Math.max(1, Math.round(0.75 / h)), last = seg.length - 1 - trim;
    while (j + minRun <= last) {
      let e = j + minRun, ln = lsqLine(seg, j, e);
      if (ln.dev > tolL * 0.55) { j += g1; continue; }
      let step = minRun;                                   // gallop forward while the samples stay on one line
      while (e < last) { const e2 = Math.min(last, e + step), l2 = lsqLine(seg, j, e2); if (l2.dev > tolL * 0.55) { if (step === 1) break; step = Math.max(1, step >> 1); continue; } e = e2; ln = l2; }
      // pull the ends in a little (they may have crept into an adjoining arc), then make sure the direction
      // does not drift from the first third to the last third: a straight edge has none, a shallow arc does
      let a2 = j + (j > trim ? g1 : 0), e2 = e - (e < last ? g1 : 0), okLine = false;
      if (e2 - a2 >= minRun) {
        const third = Math.max(2, Math.floor((e2 - a2) / 3)), l1 = lsqLine(seg, a2, a2 + third), l3 = lsqLine(seg, e2 - third, e2);
        const drift = Math.abs(Math.atan2(l1.d[0] * l3.d[1] - l1.d[1] * l3.d[0], dot(l1.d, l3.d)));
        const lim = Math.max(0.03, 0.16 / ((e2 - a2) * h));   // direction noise shrinks with length
        if (drift < lim) { ln = lsqLine(seg, a2, e2); okLine = ln.dev < tolL * 0.5; }
      }
      // a short slanted "line" inside a curve is nearly always a facet of the curve, not a real edge
      if (okLine) { const dd = ln.d, tl = Math.tan(o.snapAngle * Math.PI / 180), axisAl = Math.abs(dd[1]) <= tl * Math.abs(dd[0]) || Math.abs(dd[0]) <= tl * Math.abs(dd[1]);
        if (!axisAl && (e2 - a2) * h < 14 * (1 + 0.5 * se)) {
          // ...unless the outline turns away sharply at both of its ends (an edge between two corners, like the diagonal of an N)
          const kk = Math.round((2.5 + 2 * se + bl) / h), bend = (i0, sgn) => { const p = at(i0), q = at(i0 + sgn * kk), v = [(q[0] - p[0]) * sgn, (q[1] - p[1]) * sgn], L2 = Math.hypot(v[0], v[1]) || 1; return Math.acos(Math.max(-1, Math.min(1, (v[0] * dd[0] + v[1] * dd[1]) / L2))); };
          if (st > 0.05 || o.bendLines === false || !(bend(sa + a2, -1) > 0.38 && bend(sa + e2, 1) > 0.38)) okLine = false; } }
      if (okLine) { lines.push({ a: sa + a2, b: sa + e2, ln, whole: false }); j = e2 + g1; } else j += g1 * 2;
    }
  }
  // --- straighten
  if (o.straighten) for (const l of lines) {
    const d = l.ln.d, L = (l.b - l.a) * h; if (L < o.snapLen) continue; const tol = Math.tan(o.snapAngle * Math.PI / 180);
    if (Math.abs(d[1]) <= tol * Math.abs(d[0])) l.ln = { c: l.ln.c, d: [Math.sign(d[0]) || 1, 0], dev: l.ln.dev };
    else if (Math.abs(d[0]) <= tol * Math.abs(d[1])) l.ln = { c: l.ln.c, d: [0, Math.sign(d[1]) || 1], dev: l.ln.dev };
  }
  // --- build piece list around the loop
  lines.sort((x, y) => x.a - y.a);
  const pieces = []; // {type:'L'|'C', a, b, ln?}
  if (!lines.length && !corners.length) pieces.push({ type: 'C', a: 0, b: n, closed: true });
  else {
    const start = lines.length ? lines[0].a : corners[0]; let cur = start; const end = start + n;
    const cornerSet = corners.map(c => (c < start ? c + n : c)).sort((x, y) => x - y);
    const pushCurve = (a, b) => { // split curve at any corner strictly inside
      let s = a; for (const c of cornerSet) if (c > s && c < b) { pieces.push({ type: 'C', a: s, b: c }); s = c; }
      if (b > s) pieces.push({ type: 'C', a: s, b });
    };
    for (const l of lines) { let a = l.a, b = l.b; if (a < start) { a += n; b += n; } if (a > cur) pushCurve(cur, a); pieces.push({ type: 'L', a, b, ln: l.ln }); cur = b; }
    if (end > cur) pushCurve(cur, end);
  }
  for (let k = 0; k < pieces.length - 1 && pieces.length > 3; k++) {   // two scraps of curve either side of a corner point are one corner
    const A = pieces[k], B = pieces[k + 1]; if (A.type === 'C' && B.type === 'C' && A.b === B.a && (B.b - A.a) * h <= 2.6 + 4 * se + 5 * bl) { A.b = B.b; pieces.splice(k + 1, 1); k--; } }
  // A corner or bar end that the source only half-printed (smeared, faded): the outline cuts it off, but faint ink of the
  // same colour is still there. Between two axis-aligned edges, finish the shape square when that faint ink fills the gap.
  if ((o.cov || o.small) && o.cornerAngle < 179 && pieces.length > 2) for (let k = 0; k < pieces.length; k++) {
    const B = pieces[k]; if (B.type !== 'C') continue; const mm = pieces.length, A = pieces[(k - 1 + mm) % mm], C = pieces[(k + 1) % mm];
    if (A.type !== 'L' || C.type !== 'L' || A === C) continue; const ax = v => Math.abs(v[0]) > 0.9995 || Math.abs(v[1]) > 0.9995; if (!o.small && (!ax(A.ln.d) || !ax(C.ln.d))) continue;
    const pts = []; for (let j = B.a; j <= B.b; j++) pts.push(at(j)); const L = (B.b - B.a) * h, dotd = A.ln.d[0] * C.ln.d[0] + A.ln.d[1] * C.ln.d[1];
    const lenA = (A.b - A.a) * h, lenC = (C.b - C.a) * h; let extra, capLine = null;
    if (o.small && !(dotd < -0.97)) continue;
    if (Math.abs(dotd) < 0.05) { const den = A.ln.d[0] * C.ln.d[1] - A.ln.d[1] * C.ln.d[0], w_ = sub(C.ln.c, A.ln.c), t = (w_[0] * C.ln.d[1] - w_[1] * C.ln.d[0]) / den, x = addv(A.ln.c, mul(A.ln.d, t));
      if (L > 0.6 * Math.min(lenA, lenC) || L > 30) continue; extra = [x]; }
    else if (dotd < (o.small ? -0.97 : -0.99)) { const nrm = [-A.ln.d[1], A.ln.d[0]], w_ = sub(C.ln.c, A.ln.c), th = w_[0] * nrm[0] + w_[1] * nrm[1]; if (Math.abs(th) < 3 || L > 2.6 * Math.abs(th) || Math.min(lenA, lenC) < 0.6 * Math.abs(th)) continue;
      let e = -1e9; for (const p of pts) e = Math.max(e, p[0] * A.ln.d[0] + p[1] * A.ln.d[1]);
      const onA = addv(A.ln.c, mul(A.ln.d, e - (A.ln.c[0] * A.ln.d[0] + A.ln.c[1] * A.ln.d[1]))), onC = addv(onA, mul(nrm, th)); extra = [onC, onA]; capLine = { c: mul(addv(onA, onC), 0.5), d: norm(sub(onC, onA)) };
      // text-sized stroke whose end is no wider than the blur: a round end and a blurred square end look the same; strokes end square far more often
      if (o.small) { if (Math.abs(th) > o.small || L > 2.2 * Math.abs(th)) continue; B.type = 'L'; B.ln = capLine; B.whole = false; B.force = true; continue; } }
    else continue;
    const poly = pts.concat(extra); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, ar = 0;
    for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; ar += p[0] * q[1] - q[0] * p[1]; x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    ar = Math.abs(ar) / 2; if (ar < 2 || ar > 120) continue;
    let sum = 0, cnt = 0;
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(o.cov.h - 1, Math.ceil(y1)); y++) for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(o.cov.w - 1, Math.ceil(x1)); x++) {
      const px = x + 0.5, py = y + 0.5; let ins = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > py) !== (b[1] > py) && px < (b[0] - a[0]) * (py - a[1]) / (b[1] - a[1]) + a[0]) ins = !ins; }
      if (!ins) continue; let near = false; for (const p of pts) if ((p[0] - px) * (p[0] - px) + (p[1] - py) * (p[1] - py) < 2.25) { near = true; break; }
      if (near) continue; sum += o.cov.data[y * o.cov.w + x]; cnt++; }
    if (cnt < 3 || sum / cnt < 0.028 || sum / cnt > 0.6) continue;   // beyond 1.5 px a clean edge has no ink left; solid ink means an inside corner   // beyond 2 px a clean edge has no ink left; solid ink means an inside corner
    if (capLine) { B.type = 'L'; B.ln = capLine; B.whole = false; B.force = true; } else { A.b = C.a = Math.round((B.a + B.b) / 2); pieces.splice(k, 1); k--; }
  }
  if (o.cornerAngle < 179 && pieces.length > 2) for (let k = 0; k < pieces.length; k++) {
    const B = pieces[k]; if (B.type !== 'C' || (B.b - B.a) * h > 2.6 + 4 * se + 5 * bl) continue;
    const mm = pieces.length, A = pieces[(k - 1 + mm) % mm], C = pieces[(k + 1) % mm]; if (A.type !== 'L' || C.type !== 'L' || A === C) continue;
    const den = A.ln.d[0] * C.ln.d[1] - A.ln.d[1] * C.ln.d[0]; if (Math.abs(den) < 0.5) continue;    // only for clear corners (> 30 deg)
    const w_ = sub(C.ln.c, A.ln.c), t = (w_[0] * C.ln.d[1] - w_[1] * C.ln.d[0]) / den, x = addv(A.ln.c, mul(A.ln.d, t));
    const pm = at(Math.round((B.a + B.b) / 2)); if (len(sub(x, pm)) > 1.6 + 1.5 * se + 1.0 * bl) continue;
    A.b = C.a = Math.round((B.a + B.b) / 2); pieces.splice(k, 1); k--;
  }
  const m = pieces.length;
  if (m === 1 && pieces[0].closed) {
    const d = []; for (let j = 0; j <= n; j++) d.push(at(j)); const t = norm(sub(at(1), at(-1))), out = [];
    fitCubic(d, t, mul(t, -1), o.tol * o.tol, out); let s = 'M' + pt(out[0][0]); for (const b of out) s += 'C' + pt(b[1]) + ' ' + pt(b[2]) + ' ' + pt(b[3]); return s + 'Z';
  }
  // --- node positions (node k sits between piece k-1 and piece k)
  const proj = (p, ln) => { const t = dot(sub(p, ln.c), ln.d); return addv(ln.c, mul(ln.d, t)); };
  const V = [], cap = {};
  for (let k = 0; k < m; k++) {
    const A = pieces[(k - 1 + m) % m], B = pieces[k], p = at(B.a);
    if (A.type === 'L' && B.type === 'L') {
      const d1 = A.ln.d, d2 = B.ln.d, den = d1[0] * d2[1] - d1[1] * d2[0];
      if (Math.abs(den) > 0.08) { const w_ = sub(B.ln.c, A.ln.c), t = (w_[0] * d2[1] - w_[1] * d2[0]) / den, x = addv(A.ln.c, mul(d1, t)); V.push(len(sub(x, p)) < 2.5 + 2 * se || A.force || B.force ? x : p); }
      else { const pa = proj(p, A.ln), pb = proj(p, B.ln); if (len(sub(pa, pb)) > 0.3) { V.push(pa); cap[k] = pb; } else V.push(mid(pa, pb)); }   // parallel lines (a thin bar's end): keep both ends, joined by a cap
    } else if (A.type === 'L') V.push(proj(p, A.ln)); else if (B.type === 'L') V.push(proj(p, B.ln)); else V.push(p);
  }
  // --- rounded joins (o.joinRound px): where a curve meets a straight edge at a shallow angle, the edge is cut back by this
  // much and the first stretch of the curve is dropped, so one gentle arc bridges the two instead of a tight bend
  const thrJ0 = (o.joinAngle != null ? o.joinAngle : 0.75 * o.cornerAngle) * Math.PI / 180, JR = Math.max(0, (o.joinRound || 0) + 1.1 * st);   // rough, stair-stepped outlines get some by themselves; the user's setting adds to it
  if (JR > 0.05 && o.cornerAngle < 179 && m > 1) for (let k = 0; k < m; k++) { const B = pieces[k]; if (B.type !== 'C') continue; const prev = pieces[(k - 1 + m) % m], next = pieces[(k + 1) % m], kn = (k + 1) % m, nPts = B.b - B.a;
    const kj0 = Math.min(nPts, Math.max(2, Math.round((3 + 2 * se) / h))), ang = (dir, a, b) => { const v = norm(sub(b, a)); return Math.acos(Math.max(-1, Math.min(1, dot(v, dir)))); };
    let ra = 0, rb = 0;
    if (prev.type === 'L' && prev !== B && !cap[k] && nPts > 3 && (!isC[((B.a % n) + n) % n] || ang(prev.ln.d, at(B.a), at(B.a + kj0)) < thrJ0)) ra = Math.min(JR, 0.4 * (prev.b - prev.a) * h);
    if (next.type === 'L' && next !== B && !cap[kn] && nPts > 3 && (!isC[((B.b % n) + n) % n] || ang(mul(next.ln.d, -1), at(B.b), at(B.b - kj0)) < thrJ0)) rb = Math.min(JR, 0.4 * (next.b - next.a) * h);
    if (prev === next && ra && rb) { ra = Math.min(ra, 0.2 * (prev.b - prev.a) * h); rb = ra; }
    const tot = nPts * h, sa = Math.min(ra, 0.45 * tot), sb = Math.min(rb, 0.45 * tot);          // how much of the curve's own start / end is replaced
    if (ra > 0.05) { V[k] = sub(V[k], mul(prev.ln.d, ra)); B.skipA = Math.round(sa / h); B.ra = 1; }
    if (rb > 0.05) { V[kn] = addv(V[kn], mul(next.ln.d, rb)); B.skipB = Math.round(sb / h); B.rb = 1; } }
  // --- emit
  let s = 'M' + pt(cap[0] || V[0]);
  for (let k = 0; k < m; k++) {
    const kn = (k + 1) % m, B = pieces[k], v0 = cap[k] || V[k], v1 = V[kn], tail = (cap[kn] && kn !== 0) ? 'L' + pt(cap[kn]) : '';
    if (B.type === 'L') { s += 'L' + pt(v1) + tail; continue; }
    let d = [v0]; for (let j = B.a + 1 + (B.skipA || 0); j < B.b - (B.skipB || 0); j++) d.push(at(j)); d.push(v1);
    { // a curve between two nodes is one smooth sweep: iron out pixel wobble, more on long curves, ends held in place
      const L = (B.b - B.a) * h, N = d.length; let sc = Math.min(Math.max(1.1 + 1.2 * bl, 1.7 * st), L / 9) / h;
      // ...but never by pulling the outline visibly off the source: where a bend is too tight for this much ironing, iron less
      for (let tries = 0; tries < 4 && sc > 0.6 && N > 8; tries++) { const R = Math.ceil(2.5 * sc), q = new Array(N); q[0] = d[0]; q[N - 1] = d[N - 1]; let worst = 0;
        for (let i = 1; i < N - 1; i++) { const r = Math.min(R, i, N - 1 - i), sl = Math.max(0.3, sc * r / R); let x = 0, y = 0, ws = 0;
          for (let k2 = -r; k2 <= r; k2++) { const v = Math.exp(-k2 * k2 / (2 * sl * sl)); x += d[i + k2][0] * v; y += d[i + k2][1] * v; ws += v; } q[i] = [x / ws, y / ws];
          const dv = Math.hypot(q[i][0] - d[i][0], q[i][1] - d[i][1]); if (dv > worst) worst = dv; }
        if (worst <= 0.3 + o.ironK * st) { d = q; break; } sc *= 0.55; } }
    const prev = pieces[(k - 1 + m) % m], next = pieces[(k + 1) % m];
    const kk = Math.min(Math.max(2, Math.round(1 / h)), d.length - 1);
    // Where a curve meets a straight edge at a shallow angle it is a tangent transition, not a corner: the curve is eased
    // onto the line over a few pixels, so the two join without a kink (a real corner, turning sharply, is left alone).
    const N0 = d.length, thrJ = (o.joinAngle != null ? o.joinAngle : 0.75 * o.cornerAngle) * Math.PI / 180, kj = Math.min(N0 - 1, Math.max(2, Math.round((3 + 2 * se) / h)));
    const shallow = (ln, end) => { const a = end ? d[N0 - 1] : d[0], b = end ? d[N0 - 1 - kj] : d[kj], v = norm(sub(b, a)), dir = end ? mul(ln.d, -1) : ln.d; return Math.acos(Math.max(-1, Math.min(1, dot(v, dir)))) < thrJ; };
    const sm1 = B.ra || (o.cornerAngle < 179 && prev.type === 'L' && N0 > 4 && (!isC[((B.a % n) + n) % n] || shallow(prev.ln, 0))), sm2 = B.rb || (o.cornerAngle < 179 && next.type === 'L' && N0 > 4 && (!isC[((B.b % n) + n) % n] || shallow(next.ln, 1)));
    if ((sm1 && !B.ra) || (sm2 && !B.rb)) { const nb = Math.max(1, Math.min(Math.floor((N0 - 1) / 2.5), Math.round((3 + 3 * st + 2 * bl) / h))), q = d.slice();
      for (let i = 1; i <= nb; i++) { let w = i / (nb + 1); w = w * w * (3 - 2 * w);
        if (sm1 && !B.ra && i < N0 - 1) { const pj = proj(d[i], prev.ln); q[i] = [pj[0] + (d[i][0] - pj[0]) * w, pj[1] + (d[i][1] - pj[1]) * w]; }
        if (sm2 && !B.rb && N0 - 1 - i > 0) { const j = N0 - 1 - i, pj = proj(d[j], next.ln); q[j] = [pj[0] + (d[j][0] - pj[0]) * w, pj[1] + (d[j][1] - pj[1]) * w]; } }
      d = q; }
    let t1 = (prev.type === 'L' && (sm1 || !isC[((B.a % n) + n) % n])) ? prev.ln.d : norm(sub(d[kk], d[0]));
    let t2 = (next.type === 'L' && (sm2 || !isC[((B.b % n) + n) % n])) ? mul(next.ln.d, -1) : norm(sub(d[d.length - 1 - kk], d[d.length - 1]));
    if (d.length < 3 && !(B.ra || B.rb)) { s += 'L' + pt(v1) + tail; continue; }
    if (d.length < 3) { const dist = len(sub(v1, v0)) / 3; s += 'C' + pt(addv(v0, mul(t1, dist))) + ' ' + pt(addv(v1, mul(t2, dist))) + ' ' + pt(v1) + tail; continue; }   // nothing left between two cut-back edges: a plain fillet
    const tf = o.tol * (1 + 0.25 * st); const out = []; fitCubic(d, t1, t2, tf * tf, out);
    for (const b of out) s += 'C' + pt(b[1]) + ' ' + pt(b[2]) + ' ' + pt(b[3]);
    s += tail;
  }
  return s + 'Z';
}
function mid(a, b) { return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }

// Strokes thinner than a pixel are spread over two pixels at under 50% each and would vanish at the
// 0.5 contour. Gather such a stroke's coverage onto its ridge pixel so it survives at its true weight.
// Small dense detail (CJK strokes, counters of small letters) blurs together below the 0.5 level.
// A mild unsharp mask on the coverage reopens those gaps; a clean antialiased edge keeps its position because
// the mask is symmetric about the 0.5 crossing.
function sharpenCov(cov, w, h, tmp, amt, region) {
  const b = new Float32Array(w * h);
  for (let pass = 0; pass < 2; pass++) {
    const src = pass ? b : cov;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; tmp[i] = (src[x > 0 ? i - 1 : i] + 2 * src[i] + src[x < w - 1 ? i + 1 : i]) / 4; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; b[i] = (tmp[y > 0 ? i - w : i] + 2 * tmp[i] + tmp[y < h - 1 ? i + w : i]) / 4; }
  }
  // only at valleys and ridges (a gap or a stroke about a pixel wide); plain edges and corners are left exactly as they are
  const m = new Uint8Array(w * h), D = [[1, 0], [0, 1], [1, 1], [1, -1]], T = 0.08;
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { const i = y * w + x, c = cov[i]; if (c <= 0.02 && b[i] <= 0.02) continue; if (c >= 0.98 && b[i] >= 0.98) continue;
    for (const [dx, dy] of D) { let hit = false; for (const r of [1, 2]) { const p = cov[i + r * (dy * w + dx)], q = cov[i - r * (dy * w + dx)]; if ((p - c > T && q - c > T) || (c - p > T && c - q > T)) { hit = true; break; } }
      if (hit) { for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) m[i + yy * w + xx] = 1; break; } } }
  // a clear gap (or hairline) running between two strokes: push it firmly to its own side, so strokes of small dense
  // characters do not fuse. Needs neighbours along the gap that look like it, which a corner pixel does not have.
  const strong = new Float32Array(w * h), has = new Uint8Array(w * h);
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { const i = y * w + x; if (!m[i] || !region || !region[i]) continue; const c = cov[i]; let best = 0;   // text-sized shapes only: in a large rough logo the same dips are just noise
    for (let di = 0; di < 4; di++) { const o1 = D[di][1] * w + D[di][0];
      for (const r of [1]) { const p = cov[i + r * o1], q = cov[i - r * o1], dv = Math.min(p, q) - c, dr = c - Math.max(p, q), dep = dv > 0.2 && c >= 0.45 ? dv : dr > 0.2 && c <= 0.55 ? -dr : 0; if (!dep) continue;   // only where the 0.5 level currently gets it wrong: a fused gap or a dropped hairline
        let along = false; for (let dj = 0; dj < 4 && !along; dj++) { if (dj === di) continue; const o2 = D[dj][1] * w + D[dj][0], lim = 0.6 * Math.abs(dep); if (Math.abs(cov[i + o2] - c) < lim && Math.abs(cov[i - o2] - c) < lim) along = true; }
        if (along && Math.abs(dep) > Math.abs(best)) best = dep; } }
    if (best) { strong[i] = c - 2 * best; has[i] = 1; } }
  for (let i = 0; i < w * h; i++) { if (!m[i] || !region || !region[i]) continue; const v = has[i] ? strong[i] : cov[i] + amt * (cov[i] - b[i]); cov[i] = v < 0 ? 0 : v > 1 ? 1 : v; }
}
function keepThin(cov, w, h, tmp) {
  tmp.set(cov);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, c = tmp[i]; if (c < 0.2 || c >= 0.62) continue;
    const l = tmp[i - 1], r = tmp[i + 1], u = tmp[i - w], d = tmp[i + w];
    const ridgeH = ((c >= l && c > r) || (c > l && c >= r)) && l < 0.62 && r < 0.62, ridgeV = ((c >= u && c > d) || (c > u && c >= d)) && u < 0.62 && d < 0.62;
    // a stroke carries on along its length; an isolated faint blob (noise) does not
    const alongH = () => tmp[i - w - 1] + u + tmp[i - w + 1] >= 0.45 && tmp[i + w - 1] + d + tmp[i + w + 1] >= 0.45;
    const alongV = () => tmp[i - w - 1] + l + tmp[i + w - 1] >= 0.45 && tmp[i - w + 1] + r + tmp[i + w + 1] >= 0.45;
    if (ridgeH && l + c + r >= 0.6 && (!ridgeV || l + c + r >= u + c + d) && alongH()) { cov[i] = Math.max(cov[i], Math.min(1, l + c + r)); if (tmp[i - 1] < 0.5) cov[i - 1] = Math.min(cov[i - 1], l * 0.2); if (tmp[i + 1] < 0.5) cov[i + 1] = Math.min(cov[i + 1], r * 0.2); }
    else if (ridgeV && u + c + d >= 0.6 && alongV()) { cov[i] = Math.max(cov[i], Math.min(1, u + c + d)); if (tmp[i - w] < 0.5) cov[i - w] = Math.min(cov[i - w], u * 0.2); if (tmp[i + w] < 0.5) cov[i + w] = Math.min(cov[i + w], d * 0.2); }
  }
}

// ---------------------------------------------------------------- main
// Pixel bounds [x0, y0, x1, y1] (inclusive) of the ink inside a box; the box itself when it holds none.
function inkBox(cov, w, h, box) {
  const X0 = Math.max(0, Math.floor(box[0])), Y0 = Math.max(0, Math.floor(box[1])), X1 = Math.min(w - 1, Math.ceil(box[2]) - 1), Y1 = Math.min(h - 1, Math.ceil(box[3]) - 1);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) if (cov[y * w + x] >= 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? [X0, Y0, X1, Y1] : [x0, y0, x1, y1];
}

const DEFAULTS = { joinRound: 0, ironK: 0.6, cK1: 0, cK2: 0, cR: 0, smallLineTol: 0.16, smallMinLine: 2.4, smallSnap: 5, deblur: 0, smallScale: 1, smallMax: 44, smallSmooth: 1.0, smallTol: 1.6, sharpen: 1, autoSmooth: true, smooth: 0, detail: 0.5, cornerAngle: 55, straighten: true, codes: true, maxColors: 10, minFrac: 0.0006, mergeDist: 26, minSpeck: 2.5, background: 'auto' };

// Returns a promise. opts.onProgress(f), if given, is called with the share done (0..1) and may return a promise:
// awaiting it lets the page draw a progress bar between steps.
async function convert(px, w, h, opts) {
  const o = Object.assign({}, DEFAULTS, opts || {});
  const prog = typeof o.onProgress === 'function' ? o.onProgress : null, step = async f => { if (prog) await prog(f); };
  const n = w * h; let hasAlpha = false; for (let i = 3; i < 4 * n; i += 4) if (px[i] < 250) { hasAlpha = true; break; }
  const pal = o.palette || detectPalette(px, w, h, { hasAlpha, maxColors: o.maxColors, minFrac: o.minFrac, mergeDist: o.mergeDist });
  const K = pal.length, M = classify(px, w, h, pal, o), { ia, ib, tb, al } = M;
  await step(0.06);
  const fitOpts = { tol: 0.75 - 0.55 * o.detail, cornerAngle: o.cornerAngle, straighten: o.straighten, lineTol: 0.25, minLine: 5, snapAngle: 2.5, snapLen: 5, minArea: o.minSpeck, smooth: o.smooth, autoSmooth: o.autoSmooth, dbg: o.dbg , cK1: o.cK1, cK2: o.cK2, cR: o.cR , weak: o.weak, bendLines: o.bendLines , joinAngle: o.joinAngle , ironK: o.ironK , joinRound: o.joinRound };
  // --- 2D codes
  const codes = [];
  if (o.codes) {
    const lumOf = c => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
    const dk = new Float32Array(n);
    for (let i = 0; i < n; i++) { const la = 1 - lumOf(pal[ia[i]].rgb), lb = 1 - lumOf(pal[ib[i]].rgb); dk[i] = al[i] * (la * (1 - tb[i]) + lb * tb[i]); }
    for (const c of findCodes(dk, w, h, o)) {
      // colours: most common dark / light label inside the code
      const cnt = new Float64Array(K), cntL = new Float64Array(K);
      const X0 = Math.max(0, Math.floor(c.x0) - 2), Y0 = Math.max(0, Math.floor(c.y0) - 2), X1 = Math.min(w, Math.ceil(c.x1) + 2), Y1 = Math.min(h, Math.ceil(c.y1) + 2);
      for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) { const i = y * w + x, k = tb[i] > 0.5 ? ib[i] : ia[i]; if (dk[i] > 0.5) cnt[k]++; else cntL[k]++; }
      let kd = 0, kl = 0; for (let k = 0; k < K; k++) { if (cnt[k] > cnt[kd]) kd = k; if (cntL[k] > cntL[kl]) kl = k; }
      for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) { const i = y * w + x; ia[i] = ib[i] = kl; tb[i] = 0; }
      codes.push({ d: codePath(c), color: kd, N: c.N, box: [c.x0, c.y0, c.x1, c.y1] });
    }
  }
  await step(0.1);
  // --- layer order: biggest first
  const lab = new Uint8Array(n), counts = new Float64Array(K);
  for (let i = 0; i < n; i++) { lab[i] = tb[i] > 0.5 ? ib[i] : ia[i]; if (al[i] >= 0.5) counts[lab[i]]++; }
  const order = [...Array(K).keys()].filter(k => counts[k] > 0).sort((a, b) => counts[b] - counts[a]);
  const rank = new Int16Array(K).fill(-1); order.forEach((k, r) => rank[k] = r);
  const hex = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
  const layers = [];
  let bgIndex = -1;
  if (!hasAlpha && order.length) {   // background = dominant colour along the image border
    const bc = new Float64Array(K); for (let x = 0; x < w; x++) { bc[lab[x]]++; bc[lab[(h - 1) * w + x]]++; } for (let y = 0; y < h; y++) { bc[lab[y * w]]++; bc[lab[y * w + w - 1]]++; }
    let b = order[0]; for (const k of order) if (bc[k] > bc[b]) b = k; bgIndex = b;
    order.splice(order.indexOf(b), 1); order.unshift(b); order.forEach((k, r) => rank[k] = r);
  }
  const cov = new Float32Array(n), zone = new Uint8Array(n), z2 = new Uint8Array(n), z2f = new Float32Array(n), textLines = [], knock = [];
  const covSeen = o.textHook ? new Float32Array(n) : null;
  // progress: 0.1 .. 0.98 is shared equally by the colours; within one, text matching takes the first 70%, outline fitting the rest
  const nCol = Math.max(1, order.filter(k => k !== bgIndex).length); let ci = 0;
  for (let r = 0; r < order.length; r++) {
    const k = order[r];
    if (k === bgIndex) { if (o.background !== 'none') layers.push({ color: hex(pal[k].rgb), index: k, d: `M0 0H${w}V${h}H0Z`, bg: true }); continue; }
    const c0 = 0.1 + 0.88 * ci / nCol, cw = 0.88 / nCol; ci++; await step(c0);
    // zone: within 2px of this colour's pixels (so it can run underneath later layers there)
    for (let i = 0; i < n; i++) zone[i] = lab[i] === k ? 1 : 0;
    for (let pass = 0; pass < 2; pass++) { z2.set(zone); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (z2[i]) continue;
      if ((x > 0 && z2[i - 1]) || (x < w - 1 && z2[i + 1]) || (y > 0 && z2[i - w]) || (y < h - 1 && z2[i + w]) ) zone[i] = 1; } }
    let any = false;
    for (let i = 0; i < n; i++) {
      let v = 0, vt = 0; const a = ia[i], b = ib[i], t = tb[i];
      if (a === k) { v += 1 - t; vt += 1 - t; } else if (zone[i] && rank[a] > r) v += 1 - t;
      if (b === k) { v += t; vt += t; } else if (zone[i] && rank[b] > r) v += t;
      v *= al[i]; cov[i] = v; if (v >= 0.5) any = true; if (covSeen) covSeen[i] = vt * al[i];   // covSeen: this colour as it is seen, without the part tucked under later colours
    }
    if (!any) continue;
    keepThin(cov, w, h, z2f);
    const covRaw0 = Float32Array.from(cov); const covText = o.textHook ? Float32Array.from(covSeen) : null;   // text is matched against the untouched coverage
    if (covText) keepThin(covText, w, h, z2f);   // ...with hairline strokes kept, as for the outlines it is matched with
    let loops;
    if (o.sharpen > 0) {
      // text-sized shapes get a real de-blur (their stroke ends and corners are rounder than the blur alone explains away);
      // large shapes only get their thin gaps reopened
      let region = null;
      { const pre = contours(cov, w, h); region = new Float32Array(w * h); let any = false;
        for (const loop of pre) { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of loop) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
          if (Math.max(x1 - x0, y1 - y0) > o.smallMax) continue; any = true;
          for (let y = Math.max(0, Math.floor(y0) - 2); y <= Math.min(h - 1, Math.ceil(y1) + 2); y++) for (let x = Math.max(0, Math.floor(x0) - 2); x <= Math.min(w - 1, Math.ceil(x1) + 2); x++) region[y * w + x] = 1; }
        if (!any) region = null; }
      sharpenCov(cov, w, h, z2f, o.sharpen, region);
    }
    loops = contours(cov, w, h); let d = ''; fitOpts.cov = { data: covRaw0, w, h };
    { // edge softness of this layer: steepest slope across its edges (crisp antialiasing ~1 per px)
      const g = []; for (let y = 1; y < h - 1; y += 1) for (let x = 1 + (y & 1); x < w - 1; x += 2) { const i = y * w + x, c = cov[i]; if (c < 0.35 || c > 0.65) continue;
        const gx = (cov[i + 1] - cov[i - 1]) / 2, gy = (cov[i + w] - cov[i - w]) / 2; g.push(Math.hypot(gx, gy)); }
      g.sort((a, b) => a - b); fitOpts.blur = g.length > 30 ? 0.4 / Math.max(0.05, g[(g.length * 0.6) | 0]) : 0; if (o.dbg) console.log('blur', hex(pal[k].rgb), fitOpts.blur.toFixed(2)); }
    // rough (stair-stepped) outlines: if a good share of this colour's larger shapes are rough, treat all of them alike,
    // and always smooth a rough shape's own holes with it
    const sm = new Float32Array(loops.length);
    if (o.autoSmooth) {
      const info = loops.map(l => stairInfo(l)); let tot = 0, rough = 0; const vals = [];
      info.forEach((q, i) => { if (q.thick >= 6) { tot += q.len; if (q.sigma > 0) { rough += q.len; vals.push(q.sigma); } } sm[i] = q.sigma; });
      vals.sort((a, b) => a - b); const med = vals.length ? vals[vals.length >> 1] : 0;
      info.forEach((q, i) => { if (sm[i] > 0) return;
        if (tot && rough / tot >= 0.3 && q.thick >= 6) sm[i] = Math.min(med, 0.25 * q.thick);
        else for (let j = 0; j < info.length; j++) { const p = info[j]; if (p.sigma > 0 && q.x0 >= p.x0 - 1 && q.x1 <= p.x1 + 1 && q.y0 >= p.y0 - 1 && q.y1 <= p.y1 + 1) { sm[i] = Math.min(p.sigma, 0.25 * q.thick); break; } } });
    }
    let skip = null;
    if (o.textHook) { try { const rep = await o.textHook({ cov: covText, w, h, loops, color: hex(pal[k].rgb), progress: prog ? f => prog(c0 + cw * 0.7 * f) : null }); if (rep) { skip = rep.skip; d += rep.d; if (rep.lines) for (const l of rep.lines) { const top = l.top; delete l.top; textLines.push(l); if (top) knock.push({ box: l.box, ink: inkBox(covText, w, h, l.box), r, layer: { color: hex(pal[k].rgb), index: k, d: top }, on: false }); } } } catch (e) { if (typeof console !== 'undefined') console.warn('text matching failed', e); } }
    // Small shapes (text-sized) are fitted on a magnified copy of their outline, so the rules for straight strokes,
    // corners and blur work at the scale of a 3 px stroke instead of treating it as noise.
    const K = o.smallScale, fitSmall = (loop, st) => fitContour(loop.map(p => [p[0] * K, p[1] * K]), Object.assign({}, fitOpts, { stair: st * K, xf: [1 / K, 1 / K, 0, 0], blur: (fitOpts.blur || 0) * K, cov: null, small: K * Math.max(3.4, 5.5 * (fitOpts.blur || 0)), minArea: fitOpts.minArea * K * K, smooth: Math.max((fitOpts.smooth || 0) * K, o.smallSmooth), tol: fitOpts.tol * o.smallTol, lineTol: o.smallLineTol * K, minLine: o.smallMinLine * K, snapLen: o.smallMinLine * K, snapAngle: o.smallSnap }));
    // Lines redrawn from a font in an earlier colour that this colour surrounds (light text showing through holes in it).
    // Only those lines knock out this colour's shapes inside them; a line not surrounded keeps its own place in the paint order.
    const kn = covSeen ? knock.filter(q => { if (q.r >= r) return false;
      // the 3 px next to the ink that is seen; the line's box is no guide here, as its outlines run on under this colour
      const [a0, b0, a1, b1] = q.ink; let on = 0, all = 0;
      for (let y = Math.max(0, b0 - 3); y <= Math.min(h - 1, b1 + 3); y++) for (let x = Math.max(0, a0 - 3); x <= Math.min(w - 1, a1 + 3); x++) {
        if (x >= a0 && x <= a1 && y >= b0 && y <= b1) continue; all++; if (covSeen[y * w + x] >= 0.5) on++; }
      if (all && on >= 0.6 * all) { q.on = true; return true; } return false; }) : [];
    for (let i = 0; i < loops.length; i++) { const loop = loops[i]; if ((i & 31) === 0) await step(c0 + cw * (0.7 + 0.3 * i / loops.length));
      if (skip && skip.has(i)) continue; fitOpts.stair = sm[i];
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of loop) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
      // Light text on a darker colour shows through holes in that colour, which is painted later. Once such a line has been
      // redrawn from a font, those holes (and what sits inside them) go, and the redrawn line is painted on top instead.
      // A band little larger than its text fits inside that box as well: its outer edge (negative area) goes round all the ink, and stays.
      if (kn.some(q => x0 >= q.box[0] - 2 && x1 <= q.box[2] + 2 && y0 >= q.box[1] - 2 && y1 <= q.box[3] + 2
        && !(area(loop) < 0 && x0 <= q.ink[0] && y0 <= q.ink[1] && x1 >= q.ink[2] + 1 && y1 >= q.ink[3] + 1))) continue;
      d += (K > 1 && Math.max(x1 - x0, y1 - y0) <= o.smallMax) ? fitSmall(loop, sm[i]) : fitContour(loop, fitOpts); }
    const own = knock.filter(q => q.r === r);
    if (d) layers.push({ color: hex(pal[k].rgb), index: k, d });
    for (const q of own) layers.push(q.layer);   // a path of its own: in one even-odd path, ink that overlaps a traced shape would become a hole
  }
  // a redrawn line that some later colour surrounds is painted above every colour; any other stays at its own colour's place
  for (const q of knock) if (q.on) { layers.splice(layers.indexOf(q.layer), 1); layers.push(q.layer); }
  for (const c of codes) layers.push({ color: hex(pal[c.color].rgb), index: c.color, d: c.d, code: true });
  const body = layers.map(l => `<path fill="${l.color}"${l.bg ? '' : ' fill-rule="evenodd"'} d="${l.d}"/>`).join('\n');
  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n${body}\n</svg>\n`;
  await step(1);
  let nodes = 0; for (const l of layers) nodes += (l.d.match(/[LCQ]/g) || []).length;
  return { svg, palette: pal.map((p, i) => ({ hex: hex(p.rgb), count: counts[i] || 0, thin: p.thin })), codes: codes.map(c => ({ N: c.N, box: c.box })), layers: layers.length, nodes, hasAlpha, textLines, background: bgIndex >= 0 ? hex(pal[bgIndex].rgb) : null };
}

const api = { convert, detectPalette, contours, fitContour, DEFAULTS };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Vectorizer = api;
})(typeof self !== 'undefined' ? self : this);
