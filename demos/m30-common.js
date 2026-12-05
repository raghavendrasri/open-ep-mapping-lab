// m30 · Engine of the mapping sandbox (demo m30-d1, docs/outlines/m30-sandbox-spec.md). MIT License.
// No drawing here: the 3D page (stage 3) builds on these functions.
// Reference: labs/python/epml/atrium.py and labs/python/epml/mapping.py. tests/test_m30_engine.py checks that this
// file reproduces them: the same mesh and cases from the same seed, and the same map, velocity and error equations.
// Lengths in mm, times in ms, speeds in mm/ms (= m/s), voltages in mV. Axes: +x patient left, +y superior,
// +z anterior.

import { DEFAULTS } from "./m03-common.js";
import { peakTime, steepestDownstroke, unipolar } from "./m22-common.js";
import { bipolarPp } from "./m23-common.js";

// ---------------------------------------------------------------------------- sizes and sources (as atrium.py)

export const LA_VOLUME = 59.8e3;          // mm^3 [taina2015]
export const AP_DIAMETER = 30.4;          // mm [taina2015], taken as anteroposterior
export const LR_TO_SI = 27.0 / 22.0;      // TODO(source)
export const VEIN_DIAMETER = Math.sqrt(17.0 * 10.5);   // equal-area circle of the mean ostium [mlcochova2005]
export const VEIN_ANGLES = [               // [mansour2004], read as angles in the posterior view
  ["left superior vein", 32.0], ["right superior vein", 131.0], ["right inferior vein", 206.0], ["left inferior vein", 329.0],
];
export const VEIN_POLAR = (50.0 * Math.PI) / 180;   // TODO(source)
export const MITRAL_DIAMETER = 22.0;      // TODO(source)
export const MITRAL_DIR = [0.12, -0.55, 0.83];       // TODO(source)
export const LAA_DIR = [0.85, 0.28, 0.45];           // TODO(source)
export const LAA_AMP = 7.0;               // TODO(source)
export const LAA_WIDTH = 0.27;            // TODO(source)
export const NORMAL_SPEED = 1.0;          // [heil2023]
export const SLOW_SPEED = 0.6;            // [heil2023]
export const SCAR_RADIUS = 10.0;          // game choice
export const SLOW_RADIUS = 12.0;          // game choice
export const CASE_KINDS = ["source", "scar", "slow", "block"];

// Electrodes (m03 defaults) and the voltage scale (spec §5): normal tissue at random catheter orientation has a
// median bipolar peak-to-peak of 1.44 mV, the mean in patients at first AF ablation [kapa2014].
export const HEIGHT = DEFAULTS.h;         // 1 mm [riccio2021]
export const SPACING = DEFAULTS.d;        // 2 mm [iafdb]
export const KAPA_MEDIAN_MV = 1.44;
export const ACAL = (() => {
  const xs = [];
  for (let k = 0; k < 720; k++) xs.push(bipolarPp(HEIGHT, SPACING, (Math.PI * (k + 0.5)) / 720));
  return KAPA_MEDIAN_MV / median(xs);
})();

// ---------------------------------------------------------------------------- small helpers

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
const unit = (a) => mul(a, 1 / norm(a));
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b)))));
export function median(xs) {
  const s = [...xs].sort((a, b) => a - b), n = s.length;
  return n ? (n % 2 ? s[(n - 1) / 2] : 0.5 * (s[n / 2 - 1] + s[n / 2])) : NaN;
}
export { sub, add, mul, dot, cross, norm, unit, angle };

// ---------------------------------------------------------------------------- random numbers

// mulberry32, as atrium.mulberry32. Returns a function giving floats in [0, 1).
export function mulberry32(seed) {
  let a = seed | 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const caseSeed = (kind, seed) => seed * 2654435761 + 97 * (1 + CASE_KINDS.indexOf(kind));
export function gauss(rand) {
  let u = 0;
  while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

// ---------------------------------------------------------------------------- geometry

export function radii() {
  const rz = AP_DIAMETER / 2, xy = (3 * LA_VOLUME) / (4 * Math.PI * rz), ry = Math.sqrt(xy / LR_TO_SI);
  return [LR_TO_SI * ry, ry, rz];
}

// Openings as { name, dir, center, radius }, in the order of atrium.openings().
export function openings() {
  const R = radii(), out = [];
  for (const [name, deg] of VEIN_ANGLES) {
    const t = (deg * Math.PI) / 180;
    const u = unit([Math.sin(VEIN_POLAR) * Math.cos(t), Math.sin(VEIN_POLAR) * Math.sin(t), -Math.cos(VEIN_POLAR)]);
    out.push({ name, dir: u, center: [R[0] * u[0], R[1] * u[1], R[2] * u[2]], radius: VEIN_DIAMETER / 2 });
  }
  const u = unit(MITRAL_DIR);
  out.push({ name: "mitral opening", dir: u, center: [R[0] * u[0], R[1] * u[1], R[2] * u[2]], radius: MITRAL_DIAMETER / 2 });
  return out;
}

// Unit icosphere with the vertex and face order of mapping.icosphere.
export function icosphere(n) {
  const t = (1 + Math.sqrt(5)) / 2;
  const V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(unit);
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let s = 0; s < n; s++) {
    const cache = new Map(), G = [];
    const mid = (i, j) => {
      const key = Math.min(i, j) * 1e7 + Math.max(i, j);
      if (!cache.has(key)) { V.push(unit(add(V[i], V[j]))); cache.set(key, V.length - 1); }
      return cache.get(key);
    };
    for (const [a, b, c] of F) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); G.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    F = G;
  }
  return { V, F };
}

// The simplified atrium of atrium.simplified_atrium, with the topology the solver and the picker need.
export function simplifiedAtrium(subdivisions = 5) {
  const { V: U0, F: F0 } = icosphere(subdivisions);
  const R = radii(), laa = unit(LAA_DIR), ops = openings();
  const X0 = U0.map((u) => {
    const base = [R[0] * u[0], R[1] * u[1], R[2] * u[2]];
    const bump = LAA_AMP * Math.exp(-((angle(u, laa) / LAA_WIDTH) ** 2));
    return add(base, mul(unit(base), bump));
  });
  const newId = new Map(), order = [], tris = [];
  for (const f of F0) {
    const c = mul(add(add(X0[f[0]], X0[f[1]]), X0[f[2]]), 1 / 3);
    if (!ops.every((o) => norm(sub(c, o.center)) >= o.radius)) continue;
    tris.push(f.map((v) => { if (!newId.has(v)) { newId.set(v, order.length); order.push(v); } return newId.get(v); }));
  }
  return withTopology({ X: order.map((v) => X0[v]), dirs: order.map((v) => U0[v]), tris });
}

export function withTopology(mesh) {
  const nV = mesh.X.length, nT = mesh.tris.length, start = new Int32Array(nV + 1);
  for (const t of mesh.tris) for (const v of t) start[v + 1]++;
  for (let i = 0; i < nV; i++) start[i + 1] += start[i];
  const vt = new Int32Array(start[nV]), fill = start.slice(0, nV);
  mesh.tris.forEach((t, k) => { for (const v of t) vt[fill[v]++] = k; });
  const area = new Float64Array(nT), cumArea = new Float64Array(nT);
  let acc = 0;
  mesh.tris.forEach(([a, b, c], k) => { area[k] = 0.5 * norm(cross(sub(mesh.X[b], mesh.X[a]), sub(mesh.X[c], mesh.X[a]))); acc += area[k]; cumArea[k] = acc; });
  return Object.assign(mesh, { nV, nT, vtStart: start, vt, area, cumArea });
}

export function farFromOpenings(position, direction, margin) {
  return openings().every((o) => norm(sub(position, o.center)) > o.radius + margin) && angle(direction, LAA_DIR) > LAA_WIDTH;
}

export function regionOf(direction, position) {
  for (const o of openings()) if (norm(sub(position, o.center)) < o.radius + 6.0) return "near the " + o.name;
  if (angle(direction, LAA_DIR) < 1.3 * LAA_WIDTH) return "appendage";
  const u = unit(direction);
  const names = [["lateral wall", u[0]], ["septum", -u[0]], ["roof", u[1]], ["floor", -u[1]], ["anterior wall", u[2]], ["posterior wall", -u[2]]];
  let best = names[0];
  for (const n of names) if (n[1] > best[1]) best = n;
  return best[0];
}

// ---------------------------------------------------------------------------- eikonal (eq-m30-eikonal)

// The triangle update of mapping._triangle_update: earliest arrival at C from a front crossing edge AB.
export function triUpdate(Xa, Xb, Xc, Ta, Tb, v) {
  const e = sub(Xb, Xa), L = norm(e), eh = mul(e, 1 / L), u = sub(Xc, Xa), along = dot(u, eh);
  const h = norm(sub(u, mul(eh, along)));
  let best = Math.min(Ta + norm(u) / v, Tb + norm(sub(Xc, Xb)) / v);
  const k = (v * (Tb - Ta)) / L;
  if (Number.isFinite(Ta) && Number.isFinite(Tb) && Math.abs(k) < 1) {
    const w = (k * h) / Math.sqrt(1 - k * k), s = (along - w) / L;
    if (s >= 0 && s <= 1) best = Math.min(best, Ta + s * (Tb - Ta) + Math.sqrt(w * w + h * h) / v);
  }
  return best;
}

// The same update applied in order of arrival (a fast-marching sweep), so one solve takes milliseconds.
// `seeds` are [vertex, time] pairs; `speed` is a number or one value per triangle (0 = does not conduct).
export function eikonal(mesh, seeds, speed) {
  const { nV, X, tris, vtStart, vt } = mesh, T = new Float64Array(nV).fill(Infinity), known = new Uint8Array(nV);
  const hv = [], ht = [];
  const push = (t, v) => {
    hv.push(v); ht.push(t);
    let i = ht.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (ht[p] <= ht[i]) break; [ht[p], ht[i]] = [ht[i], ht[p]]; [hv[p], hv[i]] = [hv[i], hv[p]]; i = p; }
  };
  const pop = () => {
    const t = ht[0], v = hv[0], lt = ht.pop(), lv = hv.pop();
    if (ht.length) {
      ht[0] = lt; hv[0] = lv;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < ht.length && ht[l] < ht[m]) m = l;
        if (r < ht.length && ht[r] < ht[m]) m = r;
        if (m === i) break;
        [ht[m], ht[i]] = [ht[i], ht[m]]; [hv[m], hv[i]] = [hv[i], hv[m]]; i = m;
      }
    }
    return [t, v];
  };
  for (const [v, t] of seeds) if (t < T[v]) { T[v] = t; push(t, v); }
  while (ht.length) {
    const [t, v] = pop();
    if (known[v] || t > T[v]) continue;
    known[v] = 1;
    for (let q = vtStart[v]; q < vtStart[v + 1]; q++) {
      const k = vt[q], s = typeof speed === "number" ? speed : speed[k];
      if (!(s > 0)) continue;
      const [a, b, c] = tris[k], o = a === v ? [b, c] : b === v ? [c, a] : [a, b];
      for (const [x, y] of [[o[0], o[1]], [o[1], o[0]]]) {
        if (known[x]) continue;
        let cand = T[v] + norm(sub(X[x], X[v])) / s;
        if (known[y]) cand = Math.min(cand, triUpdate(X[v], X[y], X[x], T[v], T[y], s));
        if (cand < T[x]) { T[x] = cand; push(cand, x); }
      }
    }
  }
  return T;
}

// Distance along the wall from a point q inside triangle `tri` to every vertex.
export function distanceFrom(mesh, q, tri) {
  return eikonal(mesh, mesh.tris[tri].map((v) => [v, norm(sub(mesh.X[v], q))]), 1);
}

// ---------------------------------------------------------------------------- cases (as atrium.make_case)

function pick(rand, n, ok) {
  for (let i = 0; i < 5000; i++) { const v = Math.floor(rand() * n); if (ok(v)) return v; }
  throw new Error("no vertex satisfies the case constraints");
}

export function makeCase(kind, seed, mesh, withTruth = true) {
  if (!CASE_KINDS.includes(kind)) throw new Error(`unknown case kind: ${kind}`);
  const { X, tris, dirs: U, nV, nT } = mesh, r = mulberry32(caseSeed(kind, seed));
  const speed = new Float64Array(nT).fill(NORMAL_SPEED), zoneTri = new Uint8Array(nT), zoneVert = new Uint8Array(nV);
  let pace, center = null;
  if (kind === "source") {
    pace = pick(r, nV, (v) => farFromOpenings(X[v], U[v], 7.0));
  } else if (kind === "scar" || kind === "slow") {
    center = pick(r, nV, (v) => farFromOpenings(X[v], U[v], 11.0) && U[v][2] < 0.3);
    const radius = kind === "scar" ? SCAR_RADIUS : SLOW_RADIUS, d = X.map((x) => norm(sub(x, X[center])));
    for (let v = 0; v < nV; v++) if (d[v] < radius) zoneVert[v] = 1;
    tris.forEach((t, k) => { if (t.every((v) => zoneVert[v])) { zoneTri[k] = 1; speed[k] = kind === "scar" ? 0 : SLOW_SPEED; } });
    pace = pick(r, nV, (v) => farFromOpenings(X[v], U[v], 7.0) && radius + 18 < d[v] && d[v] < radius + 45);
  } else {
    const cdir = U[pick(r, nV, (v) => farFromOpenings(X[v], U[v], 12.0))];
    const rnd = [r() - 0.5, r() - 0.5, r() - 0.5];
    const tang = unit(cross(cdir, rnd)), n = unit(cross(cdir, tang));
    tris.forEach((t, k) => {
      const sd = t.map((v) => dot(U[v], n)), m = add(add(U[t[0]], U[t[1]]), U[t[2]]);
      // Crosses or touches the plane (|distance| < 1e-9 counts as touching), as atrium.make_case.
      if (Math.min(...sd) < 1e-9 && Math.max(...sd) > -1e-9 && angle(m, cdir) < 0.55) { zoneTri[k] = 1; for (const v of t) zoneVert[v] = 1; speed[k] = 0; }
    });
    const side = unit(add(cdir, mul(n, 0.35)));
    let best = Infinity;
    for (let v = 0; v < nV; v++) { const a = angle(U[v], side); if (a < best && !zoneVert[v]) { best = a; pace = v; } }
  }
  const out = { kind, seed, pace, center, speed, zoneTri, zoneVert };
  if (withTruth) out.T = eikonal(mesh, [[pace, 0]], speed);
  return out;
}

// ---------------------------------------------------------------------------- picking and projection

// Closest point on triangle ABC to p, with its barycentric weights (eq-m30-projection).
export function closestOnTriangle(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return [a, [1, 0, 0]];
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return [b, [0, 1, 0]];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [add(a, mul(ab, v)), [1 - v, v, 0]]; }
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return [c, [0, 0, 1]];
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [add(a, mul(ac, w)), [1 - w, 0, w]]; }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return [add(b, mul(sub(c, b), w)), [0, 1 - w, w]]; }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  return [add(a, add(mul(ab, v), mul(ac, w))), [1 - v - w, v, w]];
}

export function projectToWall(mesh, p) {
  let best = Infinity, out = null;
  mesh.tris.forEach(([a, b, c], k) => {
    const [q, bary] = closestOnTriangle(p, mesh.X[a], mesh.X[b], mesh.X[c]), d = norm(sub(q, p));
    if (d < best) { best = d; out = { q, tri: k, bary }; }
  });
  return out;
}

export function pointOn(mesh, tri, bary) {
  const [a, b, c] = mesh.tris[tri];
  return add(add(mul(mesh.X[a], bary[0]), mul(mesh.X[b], bary[1])), mul(mesh.X[c], bary[2]));
}

// A point drawn uniformly over the wall's area.
export function randomSurfacePoint(mesh, rand) {
  const x = rand() * mesh.cumArea[mesh.nT - 1];
  let lo = 0, hi = mesh.nT - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (mesh.cumArea[m] < x) lo = m + 1; else hi = m; }
  const s = Math.sqrt(rand()), w = rand();
  return [lo, [1 - s, s * (1 - w), s * w]];
}

// ---------------------------------------------------------------------------- electrograms (spec §3)

// Gradient of a linear field T on triangle k.
export function triGradient(mesh, k, T) {
  const [a, b, c] = mesh.tris[k], A = mesh.X[a], e1 = sub(mesh.X[b], A), e2 = sub(mesh.X[c], A), n = cross(e1, e2);
  return mul(add(mul(cross(e2, n), T[b] - T[a]), mul(cross(n, e1), T[c] - T[a])), 1 / dot(n, n));
}

function liveTriOf(mesh, kase, v) {
  for (let q = mesh.vtStart[v]; q < mesh.vtStart[v + 1]; q++) {
    const k = mesh.vt[q];
    if (kase.speed[k] > 0 && mesh.tris[k].every((w) => Number.isFinite(kase.T[w]))) return k;
  }
  return -1;
}

// Unipolar and bipolar traces from the m22 front model with the local wave at the contact point: local time
// tLocal, speed c, electrode height a and bipole angle theta to the direction of travel. Traces span tLocal ± 40 ms
// on a 0.25 ms grid (a display choice; m04 covers real sampling).
export function electrograms(tLocal, c, a, theta) {
  const delta = 0.5 * SPACING * Math.cos(theta), t = [], uni = [], bip = [];
  for (let i = 0; i <= 320; i++) {
    const ti = tLocal - 40 + 0.25 * i, s = -c * (ti - tLocal);
    t.push(ti);
    uni.push(ACAL * unipolar(s, a));
    bip.push(ACAL * (unipolar(s + delta, a) - unipolar(s - delta, a)));
  }
  return { t, uni, bip };
}

// What the catheter records where it touches the wall (triangle `tri`, weights `bary`).
// On scar there is no local signal: the far field of the nearest working tissue, at its time, seen from a height
// raised by the distance to it (eq-m23-amplitude with that height).
export function localWave(mesh, kase, tri, bary) {
  const p = pointOn(mesh, tri, bary), [a, b, c] = mesh.tris[tri];
  if (kase.speed[tri] > 0 && [a, b, c].every((v) => Number.isFinite(kase.T[v]))) {
    const g = triGradient(mesh, tri, kase.T), gl = norm(g);
    return { p, tLocal: bary[0] * kase.T[a] + bary[1] * kase.T[b] + bary[2] * kase.T[c], speed: 1 / gl, dir: mul(g, 1 / gl), height: HEIGHT, far: false, farDist: 0 };
  }
  let best = Infinity, bv = -1;
  for (let v = 0; v < mesh.nV; v++) {
    if (!Number.isFinite(kase.T[v])) continue;
    const d = norm(sub(mesh.X[v], p));
    if (d < best && liveTriOf(mesh, kase, v) >= 0) { best = d; bv = v; }
  }
  const k = liveTriOf(mesh, kase, bv), g = triGradient(mesh, k, kase.T), gl = norm(g);
  return { p, tLocal: kase.T[bv], speed: 1 / gl, dir: mul(g, 1 / gl), height: HEIGHT + best, far: true, farDist: best };
}

// One point, as the mapping system records it. settings: meanError (mm), breathing (peak-to-peak excursion, mm),
// orientation ("random" | "along" | "across"), rule ("uni" | "bip").
export function acquire(mesh, kase, tri, bary, settings, rand) {
  const w = localWave(mesh, kase, tri, bary), c = Math.min(3, Math.max(0.2, w.speed));
  const theta = settings.orientation === "along" ? 0 : settings.orientation === "across" ? Math.PI / 2 : Math.PI * rand();
  const e = electrograms(w.tLocal, c, w.height, theta);
  const lat = settings.rule === "bip" ? peakTime(e.t, e.bip) : steepestDownstroke(e.t, e.uni);
  const volt = Math.max(...e.bip) - Math.min(...e.bip);
  // eq-m30-localization: Gaussian error with this mean size, plus A sin(2 pi phase) along the caudal axis with
  // A = half the excursion, at a random phase of the breathing cycle.
  const sigma = settings.meanError / (2 * Math.sqrt(2 / Math.PI));
  const resp = (settings.breathing / 2) * Math.sin(2 * Math.PI * rand());
  const err = [sigma * gauss(rand), sigma * gauss(rand), sigma * gauss(rand)];
  const pm = add(add(w.p, err), [0, -resp, 0]);
  const proj = projectToWall(mesh, pm);
  const [ua, ub, uc] = mesh.tris[proj.tri];
  return {
    p: w.p, measured: pm, q: proj.q, tri: proj.tri, contactTri: tri, dist: distanceFrom(mesh, proj.q, proj.tri),
    lat, volt, theta, t: e.t, uni: e.uni, bip: e.bip, far: w.far, farDist: w.farDist,
    trueLat: w.far ? NaN : w.tLocal, posErr: norm(sub(proj.q, w.p)),
    region: regionOf(add(add(mesh.dirs[ua], mesh.dirs[ub]), mesh.dirs[uc]), proj.q), speed: NaN, vdir: null,
  };
}

// ---------------------------------------------------------------------------- maps and errors

// eq-m30-idw on a [nQuery][nData] distance matrix, as mapping.idw.
export function idw(dist, values, p = 3) {
  return dist.map((row) => {
    const exact = row.map((d, i) => (d <= 1e-12 ? values[i] : null)).filter((x) => x !== null);
    if (exact.length) return exact.reduce((s, x) => s + x, 0) / exact.length;
    let num = 0, den = 0;
    row.forEach((d, i) => { const w = d ** -p; num += w * values[i]; den += w; });
    return num / den;
  });
}

// eq-m30-cv-plane, as mapping.plane_fit_velocity, in 2D: returns the velocity vector g / |g|^2.
export function planeFitVelocity(xy, times) {
  let s00 = 0, s01 = 0, s02 = 0, s11 = 0, s12 = 0, s22 = 0, b0 = 0, b1 = 0, b2 = 0;
  xy.forEach(([x, y], i) => { const T = times[i]; s00 += 1; s01 += x; s02 += y; s11 += x * x; s12 += x * y; s22 += y * y; b0 += T; b1 += x * T; b2 += y * T; });
  const A = [[s00, s01, s02], [s01, s11, s12], [s02, s12, s22]], bb = [b0, b1, b2];
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const dA = det(A);
  if (Math.abs(dA) < 1e-9) return null;
  const col = (j) => A.map((row, i) => row.map((v, jj) => (jj === j ? bb[i] : v)));
  const g = [det(col(1)) / dA, det(col(2)) / dA], g2 = g[0] * g[0] + g[1] * g[1];
  return g2 < 1e-12 ? null : [g[0] / g2, g[1] / g2];
}

// Speed and direction at each point, from a plane fit to the points within `radius` mm, in the wall's tangent plane.
export function updateVelocities(mesh, points, radius = 10, minPoints = 4) {
  for (const pi of points) {
    const [a, b, c] = mesh.tris[pi.tri], n = unit(cross(sub(mesh.X[b], mesh.X[a]), sub(mesh.X[c], mesh.X[a])));
    const e1 = unit(Math.abs(n[0]) < 0.9 ? cross(n, [1, 0, 0]) : cross(n, [0, 1, 0])), e2 = cross(n, e1);
    const nb = points.filter((pj) => norm(sub(pj.q, pi.q)) < radius);
    pi.speed = NaN; pi.vdir = null;
    if (nb.length < minPoints) continue;
    const v = planeFitVelocity(nb.map((pj) => { const d = sub(pj.q, pi.q); return [dot(d, e1), dot(d, e2)]; }), nb.map((pj) => pj.lat));
    if (!v) continue;
    pi.speed = Math.hypot(v[0], v[1]);
    pi.vdir = unit(add(mul(e1, v[0]), mul(e2, v[1])));
  }
  return points;
}

// The maps on every vertex: LAT, voltage and speed by inverse-distance weighting along the wall, the distance to
// the nearest point, and the errors of eq-m30-errors (RMSE over vertices with a true time; fill distance).
export function computeMaps(mesh, kase, points, p = 3) {
  const nV = mesh.nV, lat = new Float64Array(nV).fill(NaN), volt = new Float64Array(nV).fill(NaN);
  const spd = new Float64Array(nV).fill(NaN), minD = new Float64Array(nV).fill(Infinity);
  if (points.length) {
    for (let v = 0; v < nV; v++) {
      let n1 = 0, n2 = 0, n3 = 0, d1 = 0, d3 = 0, exact = -1;
      for (let i = 0; i < points.length; i++) {
        const d = points[i].dist[v];
        if (d < minD[v]) minD[v] = d;
        if (d <= 1e-12) { exact = i; break; }
        const w = d ** -p;
        n1 += w * points[i].lat; n2 += w * points[i].volt; d1 += w;
        if (Number.isFinite(points[i].speed)) { n3 += w * points[i].speed; d3 += w; }
      }
      if (exact >= 0) { lat[v] = points[exact].lat; volt[v] = points[exact].volt; spd[v] = points[exact].speed; minD[v] = 0; }
      else { lat[v] = n1 / d1; volt[v] = n2 / d1; spd[v] = d3 ? n3 / d3 : NaN; }
    }
  }
  let se = 0, m = 0, fill = 0;
  for (let v = 0; v < nV; v++) {
    if (minD[v] > fill) fill = minD[v];
    if (kase && Number.isFinite(kase.T[v]) && Number.isFinite(lat[v])) { se += (lat[v] - kase.T[v]) ** 2; m++; }
  }
  return { lat, volt, spd, minD, rmse: m ? Math.sqrt(se / m) : NaN, fill: points.length ? fill : NaN };
}

export const rmse = (estimate, truth) => Math.sqrt(estimate.reduce((s, x, i) => s + (x - truth[i]) ** 2, 0) / estimate.length);
export function fillDistance(distToPoints) {
  const nV = distToPoints[0].length;
  let fill = 0;
  for (let v = 0; v < nV; v++) { let mn = Infinity; for (const row of distToPoints) if (row[v] < mn) mn = row[v]; if (mn > fill) fill = mn; }
  return fill;
}

// ---------------------------------------------------------------------------- challenges (spec §4; game rules)

export const PASS_RULES = { sourceWithinMm: 10, scarDice: 0.5, slowBelowMs: 0.8 };
export const BUDGETS = { source: 25, scar: 60, slow: 35, block: null };

// Numbers behind each challenge's verdict; the page turns them into words. `cut` in mV, `fillRadius` in mm.
export function challenge(mesh, kase, points, maps, { cut = 0.27, fillRadius = 10 } = {}) {
  if (!points.length) return null;
  if (kase.kind === "source") {
    let e = points[0];
    for (const q of points) if (q.lat < e.lat) e = q;
    const d = e.dist[kase.pace];
    return { kind: "source", distance: d, pass: d <= PASS_RULES.sourceWithinMm };
  }
  if (kase.kind === "scar") {
    let A = 0, B = 0, AB = 0;
    for (let v = 0; v < mesh.nV; v++) {
      const a = maps.minD[v] <= fillRadius && maps.volt[v] < cut ? 1 : 0, b = kase.zoneVert[v];
      A += a; B += b; AB += a & b;
    }
    const dice = A + B ? (2 * AB) / (A + B) : 0;
    return { kind: "scar", dice, cover: B ? AB / B : 0, outside: A ? (A - AB) / A : 0, pass: dice >= PASS_RULES.scarDice };
  }
  if (kase.kind === "slow") {
    const inside = points.filter((q) => kase.zoneTri[q.tri] && Number.isFinite(q.speed)).map((q) => q.speed);
    const outside = points.filter((q) => !kase.zoneTri[q.tri] && Number.isFinite(q.speed)).map((q) => q.speed);
    const mi = median(inside);
    return { kind: "slow", inside: inside.length, medianInside: mi, medianOutside: median(outside), pass: inside.length >= 2 && mi < PASS_RULES.slowBelowMs };
  }
  // Line of block: score only. Error near the line (within 5 mm along the wall) against the error elsewhere.
  const near = lineDistance(mesh, kase);
  let nse = 0, nn = 0, fse = 0, fn = 0;
  for (let v = 0; v < mesh.nV; v++) {
    if (!Number.isFinite(kase.T[v]) || !Number.isFinite(maps.lat[v])) continue;
    const e2 = (maps.lat[v] - kase.T[v]) ** 2;
    if (near[v] < 5) { nse += e2; nn++; } else { fse += e2; fn++; }
  }
  return { kind: "block", rmseNear: Math.sqrt(nse / nn), rmseElsewhere: Math.sqrt(fse / fn), pass: null };
}

export function lineDistance(mesh, kase) {
  if (!kase.lineDist) kase.lineDist = eikonal(mesh, [...kase.zoneVert.keys()].filter((v) => kase.zoneVert[v]).map((v) => [v, 0]), 1);
  return kase.lineDist;
}
