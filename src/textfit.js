/* Replace small Latin text with outlines of a matching font installed on this computer.
   No OCR and no font files: each traced glyph shape is compared with the browser's own rendering of
   candidate fonts; a matched glyph is drawn large, traced with the same engine and scaled into place.
   Browser only (needs canvas). */
(function (root) {
'use strict';
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:;-/()+&%#@!?*=_[]<>\'"–';
const FAMILIES = ['Times New Roman', 'Arial', 'Arial Narrow', 'Helvetica', 'Helvetica Neue', 'Calibri', 'Cambria', 'Georgia', 'Verdana', 'Tahoma', 'Segoe UI', 'Trebuchet MS',
  'Courier New', 'Consolas', 'Microsoft YaHei', 'SimHei', 'SimSun', 'DengXian', 'Source Han Sans SC', 'Noto Sans SC', 'Noto Sans CJK SC', 'PingFang SC', 'Roboto', 'Open Sans',
  'Liberation Serif', 'Liberation Sans', 'Liberation Sans Narrow', 'DejaVu Sans', 'DejaVu Serif', 'TeX Gyre Heros', 'TeX Gyre Termes', 'Impact', 'Arial Black', 'Century Gothic',
  'Franklin Gothic Medium', 'Garamond', 'Palatino Linotype', 'Book Antiqua', 'Bahnschrift', 'DIN Alternate', 'Century Schoolbook', 'Lucida Sans Unicode'];
const EM = 64, CW = 160, CH = 128, OX = 40, BASE = 88, TW = 16, TH = 24, HI = 256;
let cv = null, cx = null, fonts = null;
const cache = new Map(), hiCache = new Map();

function ctx2d(w, h) { if (!cv) { cv = document.createElement('canvas'); cx = cv.getContext('2d', { willReadFrequently: true }); } if (cv.width < w || cv.height < h) { cv.width = Math.max(cv.width, w); cv.height = Math.max(cv.height, h); } return cx; }
const fontStr = (f, px) => `${f.weight} ${px}px "${f.family}"`;

function available() {
  if (fonts) return fonts;
  const c = ctx2d(600, 100), probe = 'mmmmlli1WQ@gy0258', sig = (fam, w) => { c.font = `${w} 40px ${fam}`; return c.measureText(probe).width.toFixed(2) + '/' + c.measureText('Il1.,;').width.toFixed(2); };
  fonts = []; const seen = new Set();
  for (const w of [400, 700]) { const bS = sig('serif', w), bM = sig('monospace', w);
    for (const fam of FAMILIES) { const a = sig(`"${fam}", serif`, w), b = sig(`"${fam}", monospace`, w); if (a === bS && b === bM) continue; if (a !== b) continue;
      const key = a + '|' + w; if (seen.has(key)) continue; seen.add(key); fonts.push({ family: fam, weight: w, name: fam + (w === 700 ? ' Bold' : '') }); } }
  return fonts;
}

// per font: for every char its ink box in em units (relative to origin/baseline) and a normalised thumbnail
function metrics(f) {
  const key = f.name; if (cache.has(key)) return cache.get(key);
  const c = ctx2d(CW, CH), out = [];
  for (const ch of CHARS) {
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, CW, CH); c.font = fontStr(f, EM); c.fillStyle = '#000'; c.textBaseline = 'alphabetic'; c.fillText(ch, OX, BASE);
    const d = c.getImageData(0, 0, CW, CH).data; let x0 = CW, y0 = CH, x1 = -1, y1 = -1;
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) if (d[4 * (y * CW + x) + 3] > 100) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) continue; x1++; y1++;
    const a = new Float32Array(CW * CH); for (let i = 0; i < CW * CH; i++) a[i] = d[4 * i + 3] / 255;
    out.push({ ch, l: (x0 - OX) / EM, r: (x1 - OX) / EM, t: (y0 - BASE) / EM, b: (y1 - BASE) / EM, thumb: thumb(a, CW, CH, x0, y0, x1, y1) });
  }
  cache.set(key, out); return out;
}
function thumb(a, w, h, x0, y0, x1, y1) {       // stretch the ink box onto TW x TH, area-averaged
  const t = new Float32Array(TW * TH), sx = (x1 - x0) / TW, sy = (y1 - y0) / TH;
  for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) { let s = 0, n = 0;
    for (let v = 0; v < 3; v++) for (let u = 0; u < 3; u++) { const x = Math.min(w - 1, Math.max(0, Math.floor(x0 + (i + (u + 0.5) / 3) * sx))), y = Math.min(h - 1, Math.max(0, Math.floor(y0 + (j + (v + 0.5) / 3) * sy))); s += a[y * w + x]; n++; }
    t[j * TW + i] = s / n; }
  return t;
}
const iou = (a, b) => { let mn = 0, mx = 0; for (let i = 0; i < a.length; i++) { mn += Math.min(a[i], b[i]); mx += Math.max(a[i], b[i]); } return mx ? mn / mx : 0; };
const median = v => { const s = v.slice().sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };

// exact comparison: render char at size S (x-stretch X) with ink-left at gx and baseline at B, against the image
function renderScore(f, m, S, X, gx, B, g, cov, w, h, gain, wantAlpha) {
  gain = gain || 1; let bestA = null;
  const pad = 3, bx0 = Math.max(0, Math.floor(g.x0) - pad), by0 = Math.max(0, Math.floor(g.y0) - pad), bx1 = Math.min(w, Math.ceil(g.x1) + pad), by1 = Math.min(h, Math.ceil(g.y1) + pad), bw = bx1 - bx0, bh = by1 - by0;
  const c = ctx2d(bw, bh); let best = 0, bestDx = 0;
  for (const dx of [0, -0.5, 0.5]) {
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, bw, bh); c.setTransform(X, 0, 0, 1, gx + dx - bx0 - m.l * S * X, B - by0);
    c.font = fontStr(f, S); c.fillStyle = '#000'; c.textBaseline = 'alphabetic'; c.fillText(m.ch, 0, 0);
    const d = c.getImageData(0, 0, bw, bh).data; let mn = 0, mx = 0;
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const a = d[4 * (y * bw + x) + 3] / 255, s = Math.min(1, cov[(by0 + y) * w + bx0 + x] * gain); mn += Math.min(a, s); mx += Math.max(a, s); }
    const v = mx ? mn / mx : 0; if (v > best) { best = v; bestDx = dx; if (wantAlpha) { bestA = new Float32Array(bw * bh); for (let i = 0; i < bw * bh; i++) bestA[i] = d[4 * i + 3] / 255; } }
  }
  return [best, bestDx, bestA, bx0, by0, bw, bh];
}

// clean outline of a glyph: draw it large, trace it, and return a function that places it
// wd: make the glyph's strokes thicker (+) or thinner (-) by this many pixels of the 256 px drawing, on every edge
function outline(f, ch, wd) {
  wd = wd || 0; const key = f.name + '|' + ch + '|' + wd; if (hiCache.has(key)) return hiCache.get(key);
  const W = HI * 2, H = Math.round(HI * 1.7), ox = Math.round(HI * 0.4), base = Math.round(HI * 1.2), c = ctx2d(W, H);
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); c.font = fontStr(f, HI); c.fillStyle = '#000'; c.textBaseline = 'alphabetic'; c.fillText(ch, ox, base);
  let ink0 = 0; if (wd < 0) { const d0 = c.getImageData(0, 0, W, H).data; for (let i = 3; i < d0.length; i += 4) ink0 += d0[i]; }
  weigh(c, wd, () => c.strokeText(ch, ox, base));
  let d = c.getImageData(0, 0, W, H).data;
  if (wd < 0) { let ink1 = 0; for (let i = 3; i < d.length; i += 4) ink1 += d[i];
    if (ink1 < 0.55 * ink0) { c.clearRect(0, 0, W, H); c.fillText(ch, ox, base); d = c.getImageData(0, 0, W, H).data; } }     // thinning would eat hairlines of this glyph: keep it as drawn
  const a = new Float32Array(W * H); for (let i = 0; i < W * H; i++) a[i] = d[4 * i + 3] / 255;
  const loops = root.Vectorizer.contours(a, W, H), res = { loops, ox, base };
  hiCache.set(key, res); return res;
}
function weigh(c, wd, stroke) {       // after a fill: add an outline stroke (bolder) or cut one away (lighter)
  if (Math.abs(wd) < 0.02) return; c.lineJoin = 'miter'; c.miterLimit = 3; c.lineWidth = 2 * Math.abs(wd); c.strokeStyle = '#000';
  if (wd < 0) c.globalCompositeOperation = 'destination-out'; stroke(); c.globalCompositeOperation = 'source-over';
}
function place(f, ch, S, X, originX, B, wd) {       // originX = pen origin (not ink left)
  const g = outline(f, ch, Math.round((wd || 0) * HI / S * 2) / 2), k = S / HI, o = { tol: 0.6, cornerAngle: 50, straighten: true, lineTol: 0.35, minLine: 10, snapAngle: 1.2, snapLen: 12, minArea: 6, smooth: 0,
    xf: [k * X, k, originX - g.ox * k * X, B - g.base * k] };
  let d = ''; for (const l of g.loops) d += root.Vectorizer.fitContour(l, o); return d;
}

// ------------------------------------------------------------------ typed text
// The reliable way to get print-quality text: the user says what a line reads, and the line is redrawn from an installed
// font fitted to the image (size, position, width, letter-spacing). No guessing of characters.
const CJK_FAMILIES = ['Microsoft YaHei', 'Microsoft YaHei UI', 'Microsoft YaHei Light', 'SimHei', 'DengXian', 'DengXian Light', 'Source Han Sans SC', 'Source Han Sans CN', 'Noto Sans SC', 'Noto Sans CJK SC',
  'PingFang SC', 'Hiragino Sans GB', 'Heiti SC', 'STHeiti', 'WenQuanYi Micro Hei', 'HarmonyOS Sans SC', 'Alibaba PuHuiTi', 'SimSun', 'NSimSun', 'FangSong', 'KaiTi', 'Source Han Serif SC', 'Noto Serif CJK SC', 'Songti SC'];
let cjkFonts = null;
function cjkAvailable() {
  if (cjkFonts) return cjkFonts; cjkFonts = [];
  const c = ctx2d(120, 60), hash = font => { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, 120, 60); c.font = font; c.fillStyle = '#000'; c.textBaseline = 'alphabetic'; c.fillText('永国', 4, 44);
    const d = c.getImageData(0, 0, 120, 60).data; let hs = 0, ink = 0; for (let i = 3; i < d.length; i += 4) { hs = (hs * 31 + d[i]) | 0; ink += d[i]; } return ink ? hs + ':' + ink : null; };
  const seen = new Set();
  for (const wgt of [400, 700, 300, 500, 900]) { const base = hash(`${wgt} 40px serif`);
    for (const fam of CJK_FAMILIES) { const a = hash(`${wgt} 40px "${fam}", serif`), b = hash(`${wgt} 40px "${fam}", monospace`); if (!a || a !== b || seen.has(a)) continue; seen.add(a);
      cjkFonts.push({ family: fam, weight: wgt, name: a === base ? 'default Chinese font ' + wgt : fam + ' ' + wgt }); } }
  return cjkFonts;
}

const LATIN_WITH_CJK = ['Arial', 'Helvetica', 'Helvetica Neue', 'Segoe UI', 'Calibri', 'Roboto', 'Liberation Sans', 'TeX Gyre Heros', 'DejaVu Sans', 'Times New Roman'];
const SERIF_CJK = /SimSun|Song|FangSong|KaiTi|Serif|Ming/i;
const isCjk = ch => ch.codePointAt(0) >= 0x2E80;
const stackStr = (st, px) => `${st.weight} ${px}px ${st.fams.map(f => '"' + f + '"').join(', ')}`;
function typedStacks(text) {
  const chars = [...text], hasC = chars.some(isCjk), hasL = chars.some(ch => !isCjk(ch) && ch.trim()), lat = available(), out = [];
  if (!hasC) { for (const f of lat) out.push({ fams: [f.family], weight: f.weight, name: f.name, lat: f.family, cjk: f.family }); return out; }
  const want = api.cjkFamily || '', label = c => c.name.replace(/ \d+$/, '');
  for (const c of cjkAvailable()) { if (want && label(c) !== want) continue; const pen = !want && SERIF_CJK.test(c.family) ? 0.08 : 0;    // labels are nearly always set in a sans (Hei) face
    out.push({ fams: [c.family], weight: c.weight, name: c.name, lat: c.family, cjk: c.family, pen });
    if (hasL) for (const lf of LATIN_WITH_CJK) if (lat.some(f => f.family === lf)) out.push({ fams: [lf, c.family], weight: c.weight, name: lf + ' + ' + c.name, lat: lf, cjk: c.family, pen }); }
  return out;
}
async function fitTyped1(ctx, seg, text, lineWd, prog) {   // prog(f): share of the font search done
  const { cov, w, h } = ctx, pad = 4, bx0 = Math.max(0, Math.floor(seg.x0) - pad), by0 = Math.max(0, Math.floor(seg.y0) - pad), bx1 = Math.min(w, Math.ceil(seg.x1) + pad), by1 = Math.min(h, Math.ceil(seg.y1) + pad), bw = bx1 - bx0, bh = by1 - by0;
  const stacks = typedStacks(text); if (!stacks.length || bw < 3 || bh < 3) return null;
  const c = ctx2d(bw, bh), hasLS = 'letterSpacing' in c, W = seg.x1 - seg.x0, H = seg.y1 - seg.y0;
  // faint text (thin strokes never reach full coverage): judge against its own strongest ink
  const vals = []; for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const v = cov[(by0 + y) * w + bx0 + x]; if (v > 0.3) vals.push(v); }
  vals.sort((p, q) => p - q); const gain = vals.length ? 1 / Math.max(0.5, vals[(vals.length * 0.9) | 0]) : 1;
  let inkS = 0; for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) inkS += Math.min(1, cov[(by0 + y) * w + bx0 + x]);
  { // How heavy the text reads is set by where its soft edges are seen, and dark strokes on a light ground are seen out to about
    // 40 % of their own darkness, not 50 %. So the target is the area inside that 40 % contour (measured at 3x sub-pixel
    // steps against each stroke's local peak), instead of the raw ink sum: equal for crisp artwork, a little more for soft
    // or fine text. The fitted font is then thickened or thinned until its own area matches.
    const pk = new Float32Array(bw * bh), tmpP = new Float32Array(bw * bh), R = 2, at = (y, x) => Math.min(1, cov[(by0 + y) * w + bx0 + x]);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { let m = 0; for (let k = Math.max(0, x - R); k <= Math.min(bw - 1, x + R); k++) { const v = at(y, k); if (v > m) m = v; } tmpP[y * bw + x] = m; }
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { let m = 0; for (let k = Math.max(0, y - R); k <= Math.min(bh - 1, y + R); k++) { const v = tmpP[k * bw + x]; if (v > m) m = v; } pk[y * bw + x] = m; }
    const U = 3; let cnt = 0;
    for (let y = 0; y < bh - 1; y++) for (let x = 0; x < bw - 1; x++) { const c00 = at(y, x), c01 = at(y, x + 1), c10 = at(y + 1, x), c11 = at(y + 1, x + 1), p00 = pk[y * bw + x], p01 = pk[y * bw + x + 1], p10 = pk[(y + 1) * bw + x], p11 = pk[(y + 1) * bw + x + 1];
      if (Math.max(p00, p01, p10, p11) < 0.3) continue;
      for (let j = 0; j < U; j++) for (let i = 0; i < U; i++) { const fx = (i + 0.5) / U, fy = (j + 0.5) / U, c = (c00 * (1 - fx) + c01 * fx) * (1 - fy) + (c10 * (1 - fx) + c11 * fx) * fy, p = (p00 * (1 - fx) + p01 * fx) * (1 - fy) + (p10 * (1 - fx) + p11 * fx) * fy; if (p >= 0.3 && c >= 0.4 * p) cnt++; } }
    const mass = inkS, seen = mass + 0.5 * (cnt / (U * U) - mass); /* half-way between the 50 % and 40 % contours: the full 40 % area read too heavy on fine grey labels */ if (mass > 0) inkS = Math.max(0.95 * mass, Math.min(1.3 * mass, seen));
    if (root.TEXTFIT_DEBUG) console.log('  stroke area: ink', mass.toFixed(0), 'seen', seen.toFixed(0), '(x' + (seen / Math.max(1, mass)).toFixed(2) + ') for', JSON.stringify(text)); }
  const score = (st, p) => { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, bw, bh); c.setTransform(p.X, 0, 0, 1, p.x - bx0, p.B - by0); c.font = stackStr(st, p.S); if (hasLS) c.letterSpacing = (p.ls / p.X).toFixed(3) + 'px';
    c.fillStyle = '#000'; c.textBaseline = 'alphabetic'; c.fillText(text, 0, 0); weigh(c, p.wd || 0, () => c.strokeText(text, 0, 0)); c.setTransform(1, 0, 0, 1, 0, 0); if (hasLS) c.letterSpacing = '0px';
    const d = c.getImageData(0, 0, bw, bh).data; let mn = 0, mx = 0;
    let sa = 0;
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const a = d[4 * (y * bw + x) + 3] / 255, s = Math.min(1, cov[(by0 + y) * w + bx0 + x] * gain); mn += a < s ? a : s; mx += a > s ? a : s; sa += a; }
    // overlap, less a penalty when the amount of ink differs: blur spreads ink but does not add any, so this is what tells Regular from Bold
    return mx ? mn / mx - 0.5 * Math.abs(sa - inkS) / Math.max(sa, inkS, 1) - (st.pen || 0) : 0; };
  // the search below is the slow part; its answer is remembered, so changing a slider or another line does not repeat it
  const ck = [ctx.color, text, Math.round(seg.x0), Math.round(seg.y0), Math.round(seg.x1), Math.round(seg.y1), api.cjkFamily || ''].join('|'), hit = api.cache.get(ck);
  let best = hit ? { st: hit.st, p: Object.assign({}, hit.p), sc: hit.sc } : null;
  if (!best) {
  const firsts = [];
  for (const st of stacks) { c.font = stackStr(st, 100); if (hasLS) c.letterSpacing = '0px'; const m = c.measureText(text), inkH = (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) / 100, inkW = (m.actualBoundingBoxLeft + m.actualBoundingBoxRight) / 100;
    if (!(inkH > 0.05) || !(inkW > 0.05)) continue; const S = H / inkH; let X = W / (inkW * S), ls = 0;
    if (X > 1.12 && hasLS && [...text].length > 1) { ls = (W - inkW * S) / ([...text].length - 1); X = 1; }     // much wider than the font: letter-spaced, not stretched
    X = Math.min(1.3, Math.max(0.72, X)); if (Math.abs(X - 1) < 0.05) X = 1;
    const p = { S, X, ls, wd: 0, B: seg.y1 - m.actualBoundingBoxDescent / 100 * S, x: seg.x0 + m.actualBoundingBoxLeft / 100 * S * X }; firsts.push({ st, p, sc: score(st, p) }); }
  firsts.sort((p, q) => q.sc - p.sc);
  const top6 = firsts.slice(0, 6);
  for (let fi = 0; fi < top6.length; fi++) { if (prog) await prog(fi / top6.length); const f0 = top6[fi], st = f0.st, p = Object.assign({}, f0.p); let cur = f0.sc;
    for (let scale = 1; scale > 0.2; scale /= 2) for (let it = 0; it < 12; it++) { let moved = false;
      for (const [k, stp] of [['S', p.S * 0.02], ['x', 0.5], ['B', 0.5], ['X', 0.015], ['ls', 0.2], ['wd', 0.12]]) { if (k === 'ls' && !hasLS) continue;   // wd: stroke weight, so a font that only comes in Regular and Bold can still match what is printed
        for (const sg of [1, -1]) { for (let guard = 0; guard < 8; guard++) { const q = Object.assign({}, p); q[k] += sg * stp * scale; if (q.X < 0.7 || q.X > 1.35 || q.S < 4 || q.wd < -0.015 * q.S || q.wd > 0.07 * q.S) break; const v = score(st, q); if (v > cur + 0.0015) { p[k] = q[k]; cur = v; moved = true; } else break; } } }
      if (!moved) break; }
    if (root.TEXTFIT_DEBUG) console.log('  typed', JSON.stringify(text), st.name, 'S', p.S.toFixed(1), 'X', p.X.toFixed(2), 'ls', p.ls.toFixed(2), 'wd', p.wd.toFixed(2), 'score', cur.toFixed(3));
    if (!best || cur > best.sc) best = { st, p, sc: cur }; }
  // a font that only fits after heavy thickening is the wrong font, not a lighter cut of the right one
  if (best) api.cache.set(ck, { st: best.st, p: Object.assign({}, best.p), sc: best.sc });
  }
  // must already fit before any re-weighting. Chinese text is the exception: its shapes are too intricate to fit by accident, and a PC
  // often has no heavy Chinese face at all, so a lighter face thickened a lot is accepted when the thickened result fits well
  // (the more thickening it took, the better the final fit has to be).
  if (best && best.p.wd) { const nC = [...text].filter(isCjk).length, heavy = Math.min(1, best.p.wd / (0.05 * best.p.S));   // thinning (wd < 0) gets no such allowance
    if (nC >= 2 && best.p.wd > 0 ? best.sc < 0.4 + 0.22 * heavy : score(best.st, Object.assign({}, best.p, { wd: 0 })) < 0.4) best.sc = Math.min(best.sc, 0.39); }
  if (!best || best.sc < 0.4) return best ? { failed: true, score: best.sc, font: best.st.name } : null;
  { // Last check before anything is replaced: along the line, every stretch that has ink in the image must also have ink in the
    // redrawn text, and the reverse. A glyph the font lacks, a stroke thinned away or a wrong character shows up here.
    const pchk = Object.assign({}, best.p, { wd: Math.max(-0.03 * best.p.S, Math.min(0.1 * best.p.S, best.p.wd + ((api.wdBias || 0) + (lineWd || 0)))) }); score(best.st, pchk);
    const dd = c.getImageData(0, 0, bw, bh).data, win = Math.max(3, Math.round(0.45 * best.p.S)), colA = new Float32Array(bw), colS = new Float32Array(bw);
    for (let y = 0; y < bh; y++) for (let xx = 0; xx < bw; xx++) { colA[xx] += dd[4 * (y * bw + xx) + 3] / 255; colS[xx] += Math.min(1, cov[(by0 + y) * w + bx0 + xx] * gain); }
    let bad = false; for (let x0 = 0; x0 + win <= bw && !bad; x0 += Math.max(1, win >> 1)) { let a = 0, s = 0; for (let k = 0; k < win; k++) { a += colA[x0 + k]; s += colS[x0 + k]; }
      const need = 0.06 * win * best.p.S; if ((s > need && a < 0.3 * s) || (a > need && s < 0.3 * a)) bad = true; }
    if (bad) { if (root.TEXTFIT_DEBUG) console.log('  typed', JSON.stringify(text), 'rejected: part of the line would lose or gain ink'); return { failed: true, score: best.sc, font: best.st.name, why: 'ink' }; } }
  const { st, p } = best; p.wd = Math.max(-0.03 * p.S, Math.min(0.1 * p.S, p.wd + ((api.wdBias || 0) + (lineWd || 0))));     // the user's own heavier / lighter nudge
  c.font = stackStr(st, p.S); if (hasLS) c.letterSpacing = (p.ls / p.X).toFixed(3) + 'px';
  let d = '', prefix = ''; const todo = [];     // measure every advance first: drawing a glyph outline changes the canvas font
  for (const ch of [...text]) { const adv = prefix ? c.measureText(prefix).width : 0; prefix += ch; if (ch.trim()) todo.push([ch, adv]); }
  if (hasLS) c.letterSpacing = '0px';
  for (const [ch, adv] of todo) { const fam = isCjk(ch) ? st.cjk : st.lat; d += place({ family: fam, weight: st.weight, name: fam + '|' + st.weight }, ch, p.S, p.X, p.x + p.X * adv, p.B, p.wd); }
  return { d, score: best.sc, font: st.name, size: p.S, wd: p.wd };
}
// ':' or '\uFF1A', '-' or '\u2013': the two look alike in a small picture and people type either; use whichever fits
async function fitTyped(ctx, seg, text, lineWd, prog) {
  let vars = [text]; const swap = (set) => { if (![...text].some(ch => set.includes(ch))) return; const nv = []; for (const v of vars) for (const r of set) nv.push([...v].map(ch => set.includes(ch) ? r : ch).join('')); vars = [...new Set(nv)]; };
  swap([':', '\uFF1A']); swap(['-', '\u2013', '\u2212']);
  // text readers drop the space in a standard number set after Chinese text ('GB 28380' is read as 'GB28380'); try it both ways
  if ([...text].some(isCjk) && /[A-Za-z][0-9]/.test(text)) vars = vars.concat(vars.map(v => v.replace(/([A-Za-z])([0-9])/, '$1 $2')));
  let best = null; for (let vi = 0; vi < vars.length; vi++) { const v = vars[vi], r = await fitTyped1(ctx, seg, v, lineWd, prog ? f => prog((vi + f) / vars.length) : null); if (r && (!best || (!r.failed && best.failed) || (!r.failed === !best.failed && r.score > best.score))) { best = r; best.text = v; } }   /* a spelling that can be used beats a better-scoring one that was turned down */
  return best;
}
const boxIoU = (a, b) => { const iw = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), ih = Math.min(a[3], b[3]) - Math.max(a[1], b[1]); if (iw <= 0 || ih <= 0) return 0; const i = iw * ih; return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i); };

async function hook(ctx) {   // ctx.progress(f), if given, is told the share of lines done and may be awaited
  const { cov, w, h, loops } = ctx; let fl = available(); if (root.TEXTFIT_ONLY) fl = fl.filter(f => root.TEXTFIT_ONLY.indexOf(f.name) >= 0);
  const typedList = api.typed || [], auto = api.auto !== false && fl.length > 0;
  if (api.imageKey !== api._key) { api.cache.clear(); api._key = api.imageKey; }
  // --- loops -> blobs (a shape with its holes) -> lines -> glyph groups
  const bb = loops.map(l => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of l) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; } return { x0, y0, x1, y1 }; });
  const order = bb.map((b, i) => i).sort((a, b) => (bb[b].x1 - bb[b].x0) * (bb[b].y1 - bb[b].y0) - (bb[a].x1 - bb[a].x0) * (bb[a].y1 - bb[a].y0));
  const blobs = [];
  for (const i of order) { const b = bb[i]; let host = null;
    for (const q of blobs) if (b.x0 >= q.x0 - 0.5 && b.x1 <= q.x1 + 0.5 && b.y0 >= q.y0 - 0.5 && b.y1 <= q.y1 + 0.5) { host = q; break; }
    if (host) host.loops.push(i); else blobs.push({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, loops: [i] }); }
  const small = blobs.filter(b => { const bw = b.x1 - b.x0, bh = b.y1 - b.y0; /* soft bold text can run several characters together into one outline: a wide shape with holes, about one line high, still counts as text */ const runOn = () => { if (!(bh >= 7 && bw <= 8 * bh && b.loops.length >= 3)) return false;
      /* ...but a frame divided into cells is not: its holes are nearly line-high and fill most of it, unlike the counters of letters */
      let a = 0; for (let j = 1; j < b.loops.length; j++) { const q = bb[b.loops[j]], qh = q.y1 - q.y0; if (qh > 0.8 * bh) return false; a += (q.x1 - q.x0) * qh; } return a <= 0.45 * bw * bh; };
    return bh <= 64 && (bw <= 90 || runOn()) && Math.max(bw, bh) >= 2.5; });
  small.sort((a, b) => a.y0 - b.y0);
  const lines = [];
  for (const b of small) { const bh = b.y1 - b.y0; let L = null;
    for (const q of lines) { const ov = Math.min(b.y1, q.y1) - Math.max(b.y0, q.y0); if (ov > 0.5 * Math.min(bh, q.y1 - q.y0) || (b.y0 >= q.y0 - 1 && b.y1 <= q.y1 + 1)) { L = q; break; } }
    if (!L) { L = { y0: b.y0, y1: b.y1, blobs: [] }; lines.push(L); }
    L.blobs.push(b); if (b.y1 - b.y0 > 0.5 * (L.y1 - L.y0)) { L.y0 = Math.min(L.y0, b.y0); L.y1 = Math.max(L.y1, b.y1); } }
  let d = ''; const skip = new Set(), report = [];   // a line redrawn from a typed text carries its outline as rep.top; core decides where it is painted
  // a line is cut into runs at wide gaps: a caption on the left and its value on the right are separate pieces of text
  const segs = [];
  for (const L0 of lines) { const H0 = L0.y1 - L0.y0; if (H0 < 7 || H0 > 70) continue; L0.blobs.sort((a, b) => a.x0 - b.x0); let curS = null, mxX = -1e9;
    for (const b of L0.blobs) { if (!curS || b.x0 - mxX > 1.0 * H0) { curS = { blobs: [], x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1 }; segs.push(curS); mxX = -1e9; }
      curS.blobs.push(b); curS.x0 = Math.min(curS.x0, b.x0); curS.x1 = Math.max(curS.x1, b.x1); curS.y0 = Math.min(curS.y0, b.y0); curS.y1 = Math.max(curS.y1, b.y1); mxX = Math.max(mxX, b.x1); } }
  for (let si = 0; si < segs.length; si++) { const L = segs[si]; if (ctx.progress) await ctx.progress(si / segs.length); try {     // one line that cannot be handled must not take the rest of this colour's lines with it
    const H = L.y1 - L.y0; if (H < 7 || H > 70) continue; if (L.blobs.length < 2 && L.x1 - L.x0 < 0.9 * H) continue;
    const rep = { box: [L.x0, L.y0, L.x1, L.y1], color: ctx.color, text: '', mode: 'none', font: '', n: L.blobs.length }; report.push(rep);
    const ty = typedList.find(q => q.color === ctx.color && boxIoU(q.box, rep.box) > 0.5);
    if (ty && ty.off) { rep.mode = 'off'; rep.text = ty.text || ''; continue; }
    if (ty && ty.text && ty.text.trim()) { rep.text = ty.text; let r = null; try { r = await fitTyped(ctx, L, ty.text.trim(), ty.wd || 0, ctx.progress ? f => ctx.progress((si + f) / segs.length) : null); } catch (e) { if (typeof console !== 'undefined') console.warn(e); }
      if (r && !r.failed) { rep.top = r.d; rep.full = true; for (const b of L.blobs) for (const li of b.loops) skip.add(li); rep.mode = 'typed'; rep.font = r.font; rep.wd = +(r.wd || 0).toFixed(2); rep.score = +r.score.toFixed(2); rep.shown = r.text; } else { rep.mode = 'failed'; rep.score = r ? +r.score.toFixed(2) : 0; }
      continue; }
    if (!auto) continue;
    const groups = [];
    for (const b of L.blobs) { const g = groups[groups.length - 1];
      if (g && Math.min(g.x1, b.x1) - Math.max(g.x0, b.x0) > 0.5 * Math.min(g.x1 - g.x0, b.x1 - b.x0)) { g.x0 = Math.min(g.x0, b.x0); g.x1 = Math.max(g.x1, b.x1); g.y0 = Math.min(g.y0, b.y0); g.y1 = Math.max(g.y1, b.y1); g.loops.push(...b.loops); }
      else groups.push({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, loops: b.loops.slice() }); }
    if (groups.length < 3) continue;
    // split the line into runs wherever there is a wide gap (separate words are fine, separate columns are not)
    for (const g of groups) { const X0 = Math.max(0, Math.floor(g.x0)), Y0 = Math.max(0, Math.floor(g.y0)), X1 = Math.min(w, Math.ceil(g.x1)), Y1 = Math.min(h, Math.ceil(g.y1));
      g.thumb = thumb(cov, w, h, X0, Y0, X1, Y1); g.w = g.x1 - g.x0; g.h = g.y1 - g.y0; }
    // --- pass 1: every font guesses size / baseline / stretch from thumbnail look-alikes
    const cands = [];
    for (const f of fl) { const M = metrics(f), Sg = [], Bg = [], Xg = []; let sim = 0;
      for (const g of groups) { let best = null, bs = 0; const ag = g.w / g.h;
        for (const m of M) { const ac = (m.r - m.l) / (m.b - m.t), q = ag / ac; if (q < 0.62 || q > 1.5) continue; const s = iou(g.thumb, m.thumb); if (s > bs) { bs = s; best = m; } }
        if (best && bs > 0.5) { const S = g.h / (best.b - best.t); Sg.push(S); Bg.push(g.y1 - best.b * S); Xg.push(g.w / ((best.r - best.l) * S)); } sim += bs; }
      if (Sg.length < Math.max(2, groups.length * 0.5)) continue;
      // size from the tall glyphs is steadier than from dots and dashes
      let X = median(Xg); if (Math.abs(X - 1) < 0.07) X = 1; X = Math.min(1.2, Math.max(0.7, X));
      cands.push({ f, M, S: median(Sg), B: median(Bg), X, sim: sim / groups.length });
    }
    cands.sort((a, b) => b.sim - a.sim);
    if (root.TEXTFIT_DEBUG) console.log('LINE', groups.length, 'groups; top fonts', cands.slice(0, 5).map(c => c.f.name + ' ' + c.sim.toFixed(2) + ' S' + c.S.toFixed(1) + ' X' + c.X.toFixed(2)).join(' | '));
    // --- pass 2: exact render comparison for the most promising fonts
    const ACC = 0.56;
    // One glyph. A replacement is accepted only if (1) it clearly beats every look-alike on the pixels where the two
    // differ, and (2) it neither adds a stroke where the image is blank nor leaves out a stroke the image has
    // (that is what separates 5 from 6, 3 from 8, c from e). Anything doubtful stays traced.
    const matchGroup = (f, M, S, B, X, gain, g) => { const tolY = Math.max(1.2, 0.1 * S), cs = [];
      for (const m of M) { const top = B + m.t * S, bot = B + m.b * S, wd = (m.r - m.l) * S * X;
        if (Math.abs(top - g.y0) > tolY || Math.abs(bot - g.y1) > tolY || Math.abs(wd - g.w) > Math.max(1.5, 0.2 * g.w)) continue;
        const [sc, dx] = renderScore(f, m, S, X, g.x0, B, g, cov, w, h, gain); cs.push({ m, sc, dx }); }
      if (!cs.length) return null; cs.sort((p, q) => q.sc - p.sc);
      const alpha = c => c.A || (c.A = renderScore(f, c.m, S, X, g.x0, B, g, cov, w, h, gain, true));
      const duel = (p, q) => { const A = alpha(p), C = alpha(q), aA = A[2], aC = C[2], bx0 = A[3], by0 = A[4], bw = A[5], bh = A[6]; let a1 = 0, a2 = 0, nd = 0;
        for (let y = 0; y < bh; y++) for (let x_ = 0; x_ < bw; x_++) { const i = y * bw + x_; if (Math.abs(aA[i] - aC[i]) < 0.5) continue; nd++; const s = Math.min(1, cov[(by0 + y) * w + bx0 + x_] * gain); a1 += 1 - Math.abs(aA[i] - s); a2 += 1 - Math.abs(aC[i] - s); }
        return nd < 3 ? 0 : (a1 >= 1.5 * a2 && a1 > 2) ? 1 : (a2 >= 1.5 * a1 && a2 > 2) ? -1 : 2; };   // 0 same shape, 1 p wins, -1 q wins, 2 unclear
      let best = cs[0];
      for (let round = 0; round < 2; round++) { let swapped = false;
        for (const c of cs) { if (c === best || c.sc < best.sc - 0.15) continue; const r = duel(best, c);
          if (r === 0 || r === 1) continue; if (r === -1 && round === 0) { best = c; swapped = true; break; } return null; }
        if (!swapped) break; }
      if (root.TEXTFIT_DEBUG === 2) console.log('G', g.x0.toFixed(0), g.w.toFixed(1) + 'x' + g.h.toFixed(1), best.m.ch + ' ' + best.sc.toFixed(2), cs.slice(0, 4).map(c => c.m.ch + c.sc.toFixed(2)).join(' '));
      { const A = alpha(best), aA = A[2], bx0 = A[3], by0 = A[4], bw = A[5], bh = A[6], r = Math.max(1, Math.round(S / 22));
        const extra = (x_, y) => x_ >= 0 && y >= 0 && x_ < bw && y < bh && aA[y * bw + x_] > 0.6 && cov[(by0 + y) * w + bx0 + x_] * gain < 0.25;
        const lost = (x_, y) => x_ >= 0 && y >= 0 && x_ < bw && y < bh && aA[y * bw + x_] < 0.2 && cov[(by0 + y) * w + bx0 + x_] * gain > 0.75 && x_ + bx0 >= g.x0 - 0.5 && x_ + bx0 <= g.x1 + 0.5;
        for (let y = 0; y < bh; y++) for (let x_ = 0; x_ < bw; x_++) for (const fn of [extra, lost]) { if (!fn(x_, y)) continue; let core = true;
          for (let k2 = 1; k2 <= r && core; k2++) if (!fn(x_ - k2, y) || !fn(x_ + k2, y) || !fn(x_, y - k2) || !fn(x_, y + k2)) core = false;
          if (core) { if (root.TEXTFIT_DEBUG === 2) console.log('  reject', best.m.ch, fn === extra ? 'extra stroke' : 'missing stroke'); return null; } } }
      if (/[@#%&$]/.test(best.m.ch) && best.sc < 0.72) return null;   // busy symbols are what CJK characters get mistaken for
      best.margin = cs.length > 1 ? best.sc / Math.max(cs[best === cs[0] ? 1 : 0].sc, 0.01) : 9;
      return best; };
    let win = null;
    for (const c of cands.slice(0, 8)) {
      const { f, M } = c; let S = c.S, B = c.B, X = c.X, gain = 1, res = groups.map(g => matchGroup(f, M, S, B, X, gain, g));
      // refine size, baseline, stretch and ink strength on the glyphs matched so far
      const total = (S_, B_, X_, gn) => { let s = 0, n = 0; groups.forEach((g, i) => { const r = res[i]; if (!r || r.sc < 0.45) return; s += renderScore(f, r.m, S_, X_, g.x0, B_, g, cov, w, h, gn)[0]; n++; }); return n ? s / n : 0; };
      let cur = total(S, B, X, gain);
      for (let it = 0; it < 3 && cur > 0; it++) { let moved = false;
        for (const [dS, dB, dX, gn] of [[S * 0.015, 0, 0, gain], [-S * 0.015, 0, 0, gain], [0, 0.3, 0, gain], [0, -0.3, 0, gain], [0, 0, 0.015, gain], [0, 0, -0.015, gain], [0, 0, 0, gain + 0.25], [0, 0, 0, gain - 0.25]]) {
          if (gn < 1 || gn > 2) continue; let guard = 0;
          for (;;) { const v = total(S + dS, B + dB, X + dX, gn); if (v > cur + 0.002 && guard++ < 6) { S += dS; B += dB; X += dX; gain = gn; cur = v; moved = true; if (gn !== gain) break; } else break; } }
        if (!moved) break; }
      res = groups.map(g => matchGroup(f, M, S, B, X, gain, g));
      // a glyph the tracer broke into pieces (thin joins): try neighbouring pieces together
      const used = groups.map(() => 1);
      for (let i = 0; i < groups.length - 1; i++) { const nextBad = !res[i + 1] || res[i + 1].sc < ACC; if (res[i] && res[i].sc >= ACC && !nextBad) continue;
        for (const span of [2, 3]) { if (i + span > groups.length) break; const part = groups.slice(i, i + span); if (part.slice(1).some((p, q) => res[i + 1 + q] && res[i + 1 + q].sc >= 0.7)) break;
          const mg = { x0: Math.min(...part.map(p => p.x0)), y0: Math.min(...part.map(p => p.y0)), x1: Math.max(...part.map(p => p.x1)), y1: Math.max(...part.map(p => p.y1)), loops: [].concat(...part.map(p => p.loops)) };
          mg.w = mg.x1 - mg.x0; mg.h = mg.y1 - mg.y0; if (mg.w > 1.25 * S) break;
          const r = matchGroup(f, M, S, B, X, gain, mg);
          if (r && r.sc >= ACC && r.sc > Math.max(...part.map((p, q) => res[i + q] ? res[i + q].sc : 0)) - 0.08) { res[i] = Object.assign(r, { merged: mg }); for (let q = 1; q < span; q++) { res[i + q] = null; used[i + q] = 0; } break; } } }
      { const okN = res.filter(r => r && r.sc >= ACC).length, nn = used.reduce((a, b) => a + b, 0);    // thin punctuation in an otherwise well-matched line
        if (okN >= 0.8 * nn) res.forEach(r => { if (r && r.sc < ACC && r.sc >= 0.3 && r.margin >= 1.6) r.sc = ACC; }); }
      const n = used.reduce((a, b) => a + b, 0), ok = res.filter(r => r && r.sc >= ACC).length, mean = res.reduce((s, r) => s + (r ? r.sc : 0), 0) / n;
      if (root.TEXTFIT_DEBUG) console.log('  font', f.name, 'S', S.toFixed(1), 'X', X.toFixed(2), 'gain', gain, 'mean', mean.toFixed(3), 'ok', ok + '/' + n, res.map((r, i) => !used[i] ? '' : r ? r.m.ch + (r.sc * 100 | 0) : '?').join(' '));
      if (!win || mean > win.mean) win = { f, S, B, X, res, mean, ok, n, used };
    }
    if (!win || win.ok < 0.6 * win.n || win.mean < 0.5) continue;
    { // dots, dashes and rules are not text: need real letters or digits
      const chs = win.res.filter(r => r && r.sc >= ACC).map(r => r.m.ch), an = chs.filter(c => /[A-Za-z0-9]/.test(c)).length;
      if (an < 3 || an < 0.7 * chs.length) continue; }
    // a stray piece lying inside a glyph that was matched belongs to that glyph (a serif the tracer split off)
    groups.forEach((g0, i) => { if (!win.used[i]) return; const r = win.res[i]; if (r && r.sc >= ACC) return;
      for (let j = 0; j < groups.length; j++) { const rj = win.res[j]; if (j === i || !win.used[j] || !rj || rj.sc < ACC) continue; const gj = rj.merged || groups[j];
        const px0 = gj.x0 + rj.dx, px1 = Math.max(gj.x1, px0 + (rj.m.r - rj.m.l) * win.S * win.X);   // where the replacement glyph will actually sit
        if (Math.min(g0.x1, px1) - Math.max(g0.x0, px0) > 0.7 * (g0.x1 - g0.x0)) { for (const li of g0.loops) skip.add(li); win.used[i] = 0; break; } } });
    let text = '', prevX = null;
    groups.forEach((g0, i) => { if (!win.used[i]) return; const r = win.res[i], g = (r && r.merged) || g0;
      if (prevX !== null && g.x0 - prevX > 0.28 * win.S) text += ' ';
      prevX = g.x1;
      if (!r || r.sc < ACC) { text += '?'; return; }
      d += place(win.f, r.m.ch, win.S, win.X, g.x0 + r.dx - r.m.l * win.S * win.X, win.B); for (const li of g.loops) skip.add(li); text += r.m.ch; });
    rep.text = text; rep.mode = 'auto'; rep.font = win.f.name; rep.score = +win.mean.toFixed(2);
  } catch (e) { if (typeof console !== 'undefined') console.warn('text line skipped', e); } }
  return { skip, d, lines: report };
}
const api = root.TextFit = { hook, available, cjkAvailable, typed: [], auto: true, cache: new Map(), imageKey: '', wdBias: 0, cjkFamily: '', cjkFamilies: () => [...new Set(cjkAvailable().map(c => c.name.replace(/ \d+$/, '')))] };
})(typeof self !== 'undefined' ? self : this);
