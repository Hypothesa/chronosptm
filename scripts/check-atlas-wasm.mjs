#!/usr/bin/env node
// Loads the three atlas-core modules built by scripts/build-atlas-wasm.sh and checks, with no dependencies:
//
// - each module validates (the relaxed one too) and has no imports, and the exports of WASM_ABI.md;
// - atlas_isa() is 0 / 3 / 4, and atlas_set_isa refuses instruction sets the module does not have;
// - the same seeded random inputs (SplitMix64) give bit-identical outputs in every module, and in the SIMD
//   modules also with atlas_set_isa(0) (forced scalar): resample, distances, Frechet, top-k, on valid curves and
//   on invalid values (NaN, infinities, huge values, reversed ranges);
// - the same 200 series give identical change points (out and counts) in all of these, with both penalties;
// - the same seeded series (lengths 0 to 1000, NaN on either side, padding, infinities, huge values) give
//   bit-identical residual sums of squares and counts (atlas_rss_batch) in all of these, equal to a JavaScript
//   reading of the canonical order (four accumulators by point index mod 4, (a0 + a1) + (a2 + a3), then the tail);
// - the error codes of invalid arguments, and that a refused change-point or rss call writes nothing.
//
// usage: node scripts/check-atlas-wasm.mjs DIR [--bench]
// Exit status 1 on any difference.

import { readFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith("--")) ?? ".";
const bench = args.includes("--bench");
const VARIANTS = { scalar: 0, simd128: 3, relaxed: 4 };
const EXPORTS = [
  "memory", "atlas_abi_version", "atlas_alloc_f32", "atlas_free_f32", "atlas_alloc_u32", "atlas_free_u32",
  "atlas_isa", "atlas_set_isa", "atlas_resample", "atlas_distances", "atlas_frechet", "atlas_top_k",
  "atlas_alloc_f64", "atlas_free_f64", "atlas_cp_detect_batch", "atlas_rss_batch",
];

let failures = 0;
const fail = (msg) => {
  failures++;
  if (failures <= 20) console.error(`FAIL ${msg}`);
};

// ---------------------------------------------------------------- SplitMix64
class Rng {
  constructor(seed) {
    this.s = BigInt.asUintN(64, BigInt(seed));
  }
  next() {
    this.s = BigInt.asUintN(64, this.s + 0x9e3779b97f4a7c15n);
    let z = this.s;
    z = BigInt.asUintN(64, (z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n);
    z = BigInt.asUintN(64, (z ^ (z >> 27n)) * 0x94d049bb133111ebn);
    return z ^ (z >> 31n);
  }
  unit() {
    return Number(this.next() >> 40n) / 2 ** 24;
  }
  below(n) {
    return Number(this.next() % BigInt(n));
  }
  pick(xs) {
    return xs[this.below(xs.length)];
  }
}

const f = Math.fround;

// ---------------------------------------------------------------- modules
const modules = {};
for (const [name, code] of Object.entries(VARIANTS)) {
  const path = join(dir, `atlas-core-${name}.wasm`);
  const bytes = readFileSync(path);
  if (!WebAssembly.validate(bytes)) {
    fail(`${name}: ${path} does not validate in this engine`);
    continue;
  }
  const mod = new WebAssembly.Module(bytes);
  const imports = WebAssembly.Module.imports(mod);
  if (imports.length !== 0) fail(`${name}: imports ${JSON.stringify(imports)}`);
  const names = WebAssembly.Module.exports(mod).map((e) => e.name).sort();
  if (JSON.stringify(names) !== JSON.stringify([...EXPORTS].sort())) fail(`${name}: exports ${names}`);
  const x = new WebAssembly.Instance(mod, {}).exports;
  if (x.atlas_abi_version() !== 3) fail(`${name}: abi ${x.atlas_abi_version()}`);
  if (x.atlas_isa() !== code) fail(`${name}: atlas_isa() = ${x.atlas_isa()}, expected ${code}`);
  for (const other of [1, 2, 3, 4, 5, 99]) {
    const has = other === code || (other === 3 && code === 4);
    const rc = x.atlas_set_isa(other);
    if ((rc === 0) !== has) fail(`${name}: atlas_set_isa(${other}) = ${rc}`);
  }
  x.atlas_set_isa(code);
  modules[name] = { x, code };
}
if (Object.keys(modules).length !== 3) {
  console.error(`check-atlas-wasm: ${failures} failure(s)`);
  process.exit(1);
}

// ---------------------------------------------------------------- calls
function put(x, data) {
  const p = x.atlas_alloc_f32(data.length);
  new Float32Array(x.memory.buffer, p, data.length).set(data);
  return p;
}
function putU32(x, data) {
  const p = x.atlas_alloc_u32(data.length);
  new Uint32Array(x.memory.buffer, p, data.length).set(data);
  return p;
}
const bits = (x, p, n) => Array.from(new Uint32Array(x.memory.buffer, p, n));

function resample(x, times, values, r) {
  const [pt, pv, po] = [put(x, times), put(x, values), x.atlas_alloc_f32(r)];
  const rc = x.atlas_resample(times.length, pt, pv, r, po);
  const out = bits(x, po, r);
  x.atlas_free_f32(pt, times.length);
  x.atlas_free_f32(pv, values.length);
  x.atlas_free_f32(po, r);
  return { rc, out };
}

// kernel: "distances" or "frechet"; set: {r, rows, t0, t1, noise}; q: index of the query row in the set
function compare(x, kernel, set, q, s, minOverlap, scaled, timeScale) {
  const n = set.t0.length;
  const ps = [put(x, set.rows), put(x, set.t0), put(x, set.t1), put(x, set.noise)];
  const po = x.atlas_alloc_f32(n);
  const qrow = ps[0] + q * set.r * 4; // the query row inside the rows buffer
  const common = [set.r, qrow, set.t0[q], set.t1[q], set.noise[q], n, ps[0], ps[1], ps[2], ps[3], s, minOverlap,
    scaled ? 1 : 0];
  const rc = kernel === "distances" ? x.atlas_distances(...common, po) : x.atlas_frechet(...common, timeScale, po);
  const out = bits(x, po, n);
  const dist = Array.from(new Float32Array(x.memory.buffer, po, n));
  x.atlas_free_f32(ps[0], set.rows.length);
  for (const p of ps.slice(1)) x.atlas_free_f32(p, n);
  x.atlas_free_f32(po, n);
  return { rc, out, dist };
}

function topK(x, dist, k, excluded) {
  const n = dist.length;
  const [pd, pe] = [put(x, dist), putU32(x, excluded)];
  const [pr, pk] = [x.atlas_alloc_u32(k), x.atlas_alloc_f32(k)];
  const rc = x.atlas_top_k(n, pd, k, pe, excluded.length, pr, pk);
  const out = [...Array.from(new Int32Array(x.memory.buffer, pr, k)), ...bits(x, pk, k)];
  x.atlas_free_f32(pd, n);
  x.atlas_free_u32(pe, excluded.length);
  x.atlas_free_u32(pr, k);
  x.atlas_free_f32(pk, k);
  return { rc, out };
}

// every module and, for the SIMD ones, forced scalar too
function runs(fn) {
  const out = [];
  for (const [name, { x, code }] of Object.entries(modules)) {
    out.push([name, fn(x)]);
    if (code !== 0) {
      x.atlas_set_isa(0);
      out.push([`${name} (forced scalar)`, fn(x)]);
      x.atlas_set_isa(code);
    }
  }
  return out;
}

let checks = 0;
function same(what, results) {
  checks++;
  const [refName, ref] = results[0];
  const want = JSON.stringify(ref);
  for (const [name, got] of results.slice(1)) {
    if (JSON.stringify(got) !== want) fail(`${what}: ${name} differs from ${refName}`);
  }
  return ref;
}

// ---------------------------------------------------------------- inputs
function curve(rng) {
  const n = rng.below(5) === 0 ? 2 : 2 + rng.below(11);
  let t = f(rng.pick([0, -0, rng.unit() * 120 - 60, Math.floor(rng.unit() * 5), rng.unit() * 20000]));
  const scale = rng.pick([0.01, 0.5, 5, 60, 2000]);
  const times = [];
  const values = [];
  for (let j = 0; j < n; j++) {
    times.push(t);
    let step = rng.below(3) === 0 ? scale : (0.01 + 0.99 * rng.unit()) * scale;
    let next = f(t + step);
    while (!(next > t)) next = f(t + (step *= 2));
    t = next;
    values.push(f(rng.pick([0, -0, Math.round(rng.unit() * 6 - 3), rng.unit() * 6 - 3, rng.unit() * 6 - 3])));
  }
  return { times, values };
}

function noise(rng) {
  return rng.below(5) === 0 ? NaN : f(rng.pick([0.05, 0.1, 0.25, 1, 0.01 + 2 * rng.unit()]));
}

// a query (row 0) and candidates: copies, sub-ranges of the query, ranges outside it, unrelated curves
function scene(rng, ref, r, n) {
  const set = { r, rows: [], t0: [], t1: [], noise: [] };
  const push = (times, values, nz) => {
    const { rc, out } = resample(ref, times, values, r);
    if (rc !== 0) throw new Error(`resample rc ${rc}`);
    set.rows.push(...new Float32Array(new Uint32Array(out).buffer));
    set.t0.push(times[0]);
    set.t1.push(times[times.length - 1]);
    set.noise.push(nz);
  };
  const q = curve(rng);
  push(q.times, q.values, noise(rng));
  const [q0, q1] = [set.t0[0], set.t1[0]];
  while (set.t0.length < n) {
    const kind = rng.below(5);
    if (kind === 0) {
      const i = rng.below(set.t0.length);
      set.rows.push(...set.rows.slice(i * r, (i + 1) * r));
      set.t0.push(set.t0[i]);
      set.t1.push(set.t1[i]);
      set.noise.push(rng.below(2) ? set.noise[i] : noise(rng));
    } else if (kind <= 2) {
      const span = q1 - q0;
      const a = f(q0 + span * rng.pick([0, 0, 0.25, 0.5, rng.unit() * 1.5 - 0.5]));
      const b = f(a + span * rng.pick([0.5, 0.49, 0.51, 1, 0.01, 2, rng.unit() * 1.5]));
      const k = 2 + rng.below(6);
      const times = Array.from({ length: k }, (_, j) => f(a + (b - a) * f(j / (k - 1))));
      if (!times.every((t, j) => j === 0 || t > times[j - 1])) continue;
      push(times, times.map(() => f(rng.unit() * 6 - 3)), noise(rng));
    } else if (kind === 3) {
      const span = Math.max(q1 - q0, 1);
      const a = f(rng.below(2) ? q1 + span * 2 * rng.unit() : q0 - 3 * span);
      const b = f(a + span);
      if (!(b > a)) continue;
      push([a, b], [f(rng.unit() * 2 - 1), f(rng.unit() * 2 - 1)], noise(rng));
    } else {
      const c = curve(rng);
      push(c.times, c.values, noise(rng));
    }
  }
  return set;
}

const SPECIALS = [NaN, Infinity, -Infinity, 3e38, -3e38, 1e20, f(2 ** -128), -0, 0];

// ---------------------------------------------------------------- checks
const rng = new Rng(0x5eed_a71a5);
const ref = modules.scalar.x;

for (let c = 0; c < 300; c++) {
  const { times, values } = curve(rng);
  if (c % 4 === 3) values.forEach((_, j) => rng.below(3) === 0 && (values[j] = f(rng.pick(SPECIALS))));
  const r = rng.pick([16, 32, 64, 128]);
  const res = same(`resample ${c}`, runs((x) => resample(x, times, values, r)));
  if (res.rc !== 0) fail(`resample ${c}: rc ${res.rc}`);
}

let comparable = 0;
let total = 0;
for (let c = 0; c < 160; c++) {
  const r = rng.pick([16, 32, 64]);
  const set = scene(rng, ref, r, 1 + rng.below(60));
  const invalid = c % 5 === 4;
  if (invalid) {
    set.rows.forEach((_, i) => rng.below(20) === 0 && (set.rows[i] = rng.pick(SPECIALS)));
    for (let i = 0; i < set.t0.length; i++) {
      const w = rng.below(10);
      if (w === 0) set.t0[i] = rng.pick(SPECIALS);
      if (w === 1) [set.t0[i], set.t1[i]] = [set.t1[i], set.t0[i]];
      if (w === 2) set.noise[i] = rng.pick([0, -1, Infinity]);
    }
  }
  const s = rng.pick([16, 32, 48]);
  const minOverlap = f(rng.pick([0, 0.25, 0.5, 0.5, 1, rng.unit(), ...(invalid ? [NaN, -1] : [])]));
  const scaled = rng.below(2) === 1;
  const ts = f(rng.pick([1, 10, 60, 0.5, 0.1 + 100 * rng.unit()]));
  const q = rng.below(Math.min(2, set.t0.length));
  const d = same(`distances ${c}`, runs((x) => compare(x, "distances", set, q, s, minOverlap, scaled, ts)));
  const fr = same(`frechet ${c}`, runs((x) => compare(x, "frechet", set, q, s, minOverlap, scaled, ts)));
  if (d.rc !== 0 || fr.rc !== 0) fail(`scene ${c}: rc ${d.rc} ${fr.rc}`);
  if (!invalid) {
    comparable += d.dist.filter((v) => !Number.isNaN(v)).length;
    total += d.dist.length;
  }
  const n = set.t0.length;
  for (const k of [0, 1, 5, 20, n + 3]) {
    const excluded = Array.from({ length: n }, (_, i) => i).filter(() => rng.below(6) === 0);
    const tk = same(`top_k ${c} k ${k}`, runs((x) => topK(x, d.dist, k, excluded)));
    if (tk.rc < 0 || tk.rc > k) fail(`top_k ${c}: rc ${tk.rc}`);
  }
}
if (!(comparable > total / 5 && comparable < total)) fail(`${comparable} of ${total} pairs comparable`);

// error codes (WASM_ABI.md)
const errs = same("error codes", runs((x) => {
  const set = { r: 16, rows: new Array(32).fill(0.5), t0: [0, 0], t1: [1, 1], noise: [0.1, 0.1] };
  return [
    resample(x, [0, 1], [0, 1], 24).rc, // 1 resolution
    compare(x, "distances", set, 0, 8, 0.5, true, 1).rc, // 2 grid
    resample(x, [0], [0], 16).rc, // 4 too few knots
    resample(x, [0, 0], [0, 1], 16).rc, // 5 times
    compare(x, "frechet", set, 0, 16, 0.5, true, 0).rc, // 6 time scale
  ];
}));
if (JSON.stringify(errs) !== JSON.stringify([1, 2, 4, 5, 6])) fail(`error codes ${errs}`);

// ---------------------------------------------------------------- change points
const UNTOUCHED = 0xdeadbeef;

// ys: nSeries x n values; out and counts start filled with UNTOUCHED, so that what a call did not write shows
function detect(x, ys, nSeries, n, pen, floor) {
  const cells = nSeries * n;
  const py = x.atlas_alloc_f64(cells);
  const [po, pc] = [putU32(x, new Array(3 * cells).fill(UNTOUCHED)), putU32(x, new Array(nSeries).fill(UNTOUCHED))];
  new Float64Array(x.memory.buffer, py, cells).set(ys);
  const rc = x.atlas_cp_detect_batch(py, nSeries, n, pen, floor, po, pc);
  const out = bits(x, po, 3 * cells);
  const counts = bits(x, pc, nSeries);
  x.atlas_free_f64(py, cells);
  x.atlas_free_u32(po, 3 * cells);
  x.atlas_free_u32(pc, nSeries);
  return { rc, out, counts };
}

// series i of length n: steps with noise, a ramp, a plateau, quantised noise (ties), a constant; a few hold a NaN or
// an infinity
function series(rng, i, n) {
  const levels = 1 + rng.below(5);
  const sd = rng.pick([0, 0.05, 0.5, 2]);
  const scale = rng.pick([1e-6, 1, 1, 1e6]);
  const [a, b] = [rng.below(n), rng.below(n)].sort((p, q) => p - q);
  const step = Array.from({ length: levels }, () => rng.unit() * 8 - 4);
  const y = Array.from({ length: n }, (_, j) => {
    const base = [step[Math.floor((j * levels) / n)], (Math.min(Math.max(j, a), b) - a) / Math.max(b - a, 1) * 4,
      j >= a && j < b ? 3 : 0, Math.round(rng.unit() * 2 - 1), 2.5][i % 5];
    return scale * (i % 5 >= 3 ? base : base + sd * (rng.unit() - 0.5));
  });
  if (i % 23 === 7) y[rng.below(n)] = rng.pick([NaN, Infinity, -Infinity]);
  return y;
}

const cpRng = new Rng(0xc4a_9e5);
let changes = 0;
for (const n of [3, 7, 60, 241]) {
  const nSeries = 50;
  const ys = Array.from({ length: nSeries }, (_, i) => series(cpRng, i, n)).flat();
  for (const pen of [0, 1]) {
    const got = same(`change points n ${n} pen ${pen}`, runs((x) => detect(x, ys, nSeries, n, pen, 0.1)));
    const total = got.counts.reduce((s, c) => s + c, 0);
    if (got.rc !== total) fail(`change points n ${n} pen ${pen}: rc ${got.rc}, ${total} changes counted`);
    if (got.out.slice(3 * total).some((v) => v !== UNTOUCHED)) fail(`change points n ${n} pen ${pen}: wrote past rc`);
    changes += total;
  }
}
if (!(changes > 100)) fail(`${changes} change points: the comparison says too little`);

const cpErrs = same("change point error codes", runs((x) => {
  const ys = [0, 0, 0, 1, 1, 1];
  const refused = [detect(x, ys, 1, 6, 2, 0.1), detect(x, ys, 1, 6, 0, -1), detect(x, ys, 1, 6, 0, NaN),
    detect(x, ys, 1, 6, 0, Infinity)];
  for (const r of refused) {
    if ([...r.out, ...r.counts].some((v) => v !== UNTOUCHED)) fail(`change points: a refused call (${r.rc}) wrote`);
  }
  // 2^16 series of 2^16 values do not fit the address space; a null pointer for a batch that is not empty
  return [...refused.map((r) => r.rc), x.atlas_cp_detect_batch(0, 65536, 65536, 0, 0.1, 0, 0),
    x.atlas_cp_detect_batch(0, 1, 6, 0, 0.1, 0, 0)];
}));
if (JSON.stringify(cpErrs) !== JSON.stringify([-10, -11, -11, -11, -8, -9])) fail(`change point error codes ${cpErrs}`);

// ---------------------------------------------------------------- distance to measured (rss)
// what a call did not write shows as UNTOUCHED (counts) or as the bits of UNTOUCHED_F64 (sums)
const UNTOUCHED_F64 = new Float64Array(new BigUint64Array([0xdeadbeefdeadbeefn]).buffer)[0];

function rss(x, m, s, nSeries, nPoints) {
  const cells = nSeries * nPoints;
  const [pm, ps] = [x.atlas_alloc_f64(cells), x.atlas_alloc_f64(cells)];
  const [pr, pn] = [x.atlas_alloc_f64(nSeries), putU32(x, new Array(nSeries).fill(UNTOUCHED))];
  new Float64Array(x.memory.buffer, pm, cells).set(m);
  new Float64Array(x.memory.buffer, ps, cells).set(s);
  new Float64Array(x.memory.buffer, pr, nSeries).fill(UNTOUCHED_F64);
  const rc = x.atlas_rss_batch(pm, ps, nSeries, nPoints, pr, pn);
  const sums = Array.from(new BigUint64Array(x.memory.buffer, pr, nSeries), (b) => b.toString(16));
  const n = bits(x, pn, nSeries);
  x.atlas_free_f64(pm, cells);
  x.atlas_free_f64(ps, cells);
  x.atlas_free_f64(pr, nSeries);
  x.atlas_free_u32(pn, nSeries);
  return { rc, sums, n };
}

// the canonical order in JavaScript doubles (IEEE float64, no fused multiply-add); a NaN sum as 0x7ff8000000000000
function rssReference(m, s) {
  const n = m.length;
  const full = n - (n % 4);
  const a = [0, 0, 0, 0];
  let count = 0;
  for (let j = 0; j < full; j++) {
    if (Number.isNaN(m[j]) || Number.isNaN(s[j])) continue;
    const d = m[j] - s[j];
    a[j % 4] = a[j % 4] + d * d;
    count++;
  }
  let total = a[0] + a[1] + (a[2] + a[3]);
  for (let j = full; j < n; j++) {
    if (Number.isNaN(m[j]) || Number.isNaN(s[j])) continue;
    const d = m[j] - s[j];
    total = total + d * d;
    count++;
  }
  const bitsOf = (v) => new BigUint64Array(new Float64Array([Number.isNaN(v) ? NaN : v]).buffer)[0].toString(16);
  return { sum: bitsOf(total), count };
}

const rssRng = new Rng(0x7255_d157);
const RSS_SPECIALS = [Infinity, -Infinity, 1.7976931348623157e308, 1e200, 2.2250738585072014e-308, 5e-324, -0, 0, NaN];
function rssValue(rng) {
  return [() => rng.pick([0, -0]), () => Math.round(rng.unit() * 8 - 4), () => rng.unit() * 1e-6,
    () => rng.unit() * 1e6 - 5e5, () => rng.unit() * 6 - 3][rng.below(5)]();
}
const rssLengths = [...Array.from({ length: 41 }, (_, i) => i), 63, 64, 65, 127, 255, 256, 257, 511, 999, 1000];
let rssCounted = 0;
let rssLeftOut = 0;
for (const [c, nPoints] of rssLengths.entries()) {
  const nSeries = 1 + (nPoints % 5);
  const cells = nSeries * nPoints;
  const specials = c % 3 === 2;
  const m = Array.from({ length: cells }, () => rssValue(rssRng));
  const s = m.map((v) => v + rssValue(rssRng) * 0.1);
  for (let i = 0; i < cells; i++) {
    const w = rssRng.below(14);
    if (w === 0) m[i] = NaN;
    if (w === 1) s[i] = NaN;
    if (w === 2) [m[i], s[i]] = [NaN, NaN];
    if (specials && rssRng.below(4) === 0) m[i] = rssRng.pick(RSS_SPECIALS);
    if (specials && rssRng.below(4) === 0) s[i] = rssRng.pick(RSS_SPECIALS);
  }
  // the last series is shorter: padded with NaN
  if (nSeries > 1) for (let i = cells - rssRng.below(nPoints + 1); i < cells; i++) [m[i], s[i]] = [NaN, NaN];
  const got = same(`rss ${nPoints} points`, runs((x) => rss(x, m, s, nSeries, nPoints)));
  if (got.rc !== 0) fail(`rss ${nPoints} points: rc ${got.rc}`);
  for (let i = 0; i < nSeries; i++) {
    const want = rssReference(m.slice(i * nPoints, (i + 1) * nPoints), s.slice(i * nPoints, (i + 1) * nPoints));
    if (got.sums[i] !== want.sum || got.n[i] !== want.count) {
      fail(`rss ${nPoints} points, series ${i}: ${got.sums[i]} ${got.n[i]}, the canonical order gives ${want.sum} ${want.count}`);
    }
    rssCounted += want.count;
    rssLeftOut += nPoints - want.count;
  }
}
// a comparison that says something: many points of each kind
if (!(rssLeftOut > 500 && rssCounted > rssLeftOut)) fail(`rss: ${rssCounted} counted, ${rssLeftOut} left out`);

const rssErrs = same("rss error codes", runs((x) => {
  // 2^16 series of 2^16 points do not fit the address space; null pointers for a batch that is not empty
  const refused = [x.atlas_rss_batch(0, 0, 65536, 65536, 0, 0), x.atlas_rss_batch(0, 0, 1, 6, 0, 0)];
  // series of no points: a sum of +0.0 and a count of 0 each
  const empty = rss(x, [], [], 3, 0);
  return [...refused, empty.rc, ...empty.sums, ...empty.n];
}));
if (JSON.stringify(rssErrs) !== JSON.stringify([8, 9, 0, "0", "0", "0", 0, 0, 0])) fail(`rss error codes ${rssErrs}`);

// ---------------------------------------------------------------- optional timing
if (bench) {
  const r = 64, s = 32, n = 20000;
  const set = { r, rows: [], t0: [], t1: [], noise: [] };
  const brng = new Rng(7);
  for (let i = 0; i < n; i++) {
    const t0 = f(brng.unit() * 10);
    const t1 = f(t0 + 60 + 60 * brng.unit());
    const values = [0, 1, 2].map(() => f(brng.unit() * 4 - 2));
    const out = resample(ref, [t0, f((t0 + t1) / 2), t1], values, r).out;
    set.rows.push(...new Float32Array(new Uint32Array(out).buffer));
    set.t0.push(t0);
    set.t1.push(t1);
    set.noise.push(f(0.1 + brng.unit() * 0.2));
  }
  // the rows stay in the module's memory, as on a page that loaded a pool once
  for (const [name, { x, code }] of Object.entries(modules)) {
    const ps = [put(x, set.rows), put(x, set.t0), put(x, set.t1), put(x, set.noise)];
    const po = x.atlas_alloc_f32(n);
    for (const [kernel, reps] of [["distances", 40], ["frechet", 4]]) {
      const once = (q) => {
        const common = [r, ps[0] + q * r * 4, set.t0[q], set.t1[q], set.noise[q], n, ...ps, s, 0.5, 1];
        const rc = kernel === "distances" ? x.atlas_distances(...common, po) : x.atlas_frechet(...common, 30, po);
        if (rc !== 0) fail(`bench ${name} ${kernel}: rc ${rc}`);
      };
      for (let q = 0; q < reps; q++) once(q); // warm up (the engine tiers up its compiled code)
      const start = performance.now();
      for (let q = 0; q < reps; q++) once(q);
      const sec = (performance.now() - start) / 1000;
      console.log(JSON.stringify({ module: name, isa: code, kernel, rows: n, queries: reps, resolution: r, grid: s,
        pairs_per_s: Math.round((n * reps) / sec), seconds: sec, node: process.version }));
    }
  }
}

if (failures > 0) {
  console.error(`check-atlas-wasm: ${failures} failure(s) in ${checks} checks`);
  process.exit(1);
}
console.log(`check-atlas-wasm: ${checks} checks, 3 modules (+ forced scalar), all outputs bit-identical`);
