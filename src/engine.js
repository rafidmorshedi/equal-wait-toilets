/* ---------- Queueing engine ----------
   Every fixture type is its own first-come, first-served queue with c identical servers.
   Times are in seconds, rates per second. */
const Q = (() => {
  const memo = new Map();

  // Mean and tail of the M/M/c wait given p[n] = chance an arrival finds n people present.
  function fromStates(p, hi, c, mu) {
    let mean = 0;
    for (let n = c; n <= hi; n++) mean += p[n] * (n - c + 1) / (c * mu);
    const tail = T => { // P(wait > T): fewer than n-c+1 departures in T
      const a = c * mu * T; let logt = -a, cum = 0, s = 0;
      for (let n = c; n <= hi; n++) {
        const j = n - c; if (j > 0) logt += Math.log(a) - Math.log(j);
        cum += a === 0 ? (j === 0 ? 1 : 0) : Math.exp(logt);
        s += p[n] * Math.min(1, cum);
      }
      return s;
    };
    return { mean, tail };
  }
  function quantile(tail, q) {
    if (tail(0) <= 1 - q) return 0;
    let lo = 0, hi = 30;
    while (tail(hi) > 1 - q && hi < 1e6) hi *= 2;
    for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; tail(m) > 1 - q ? lo = m : hi = m; }
    return hi;
  }

  // Surge: doors open to an empty room, Poisson arrivals at rate lam for W seconds.
  // Exact transient M/M/c by uniformisation.
  function surge(lam, mu, c, W) {
    const L = lam + c * mu, a = L * W, up = lam / L, steps = Math.ceil(a + 6 * Math.sqrt(a) + 12);
    const w = new Float64Array(steps + 1); // P(Poisson(a) > k)
    let lp = -a, cum = 0;
    for (let k = 0; k <= steps; k++) { if (k) lp += Math.log(a / k); cum += Math.exp(lp); w[k] = Math.max(0, 1 - cum); }
    let p = new Float64Array(steps + 3), nx = new Float64Array(steps + 3);
    const avg = new Float64Array(steps + 3);
    p[0] = 1; let lo = 0, hi = 0, top = 0;
    for (let k = 0; k <= steps; k++) {
      const f = w[k] / a; if (f < 1e-14) break;
      for (let n = lo; n <= hi; n++) avg[n] += f * p[n];
      if (hi > top) top = hi;
      const l2 = Math.max(0, lo - 1), h2 = hi + 1;
      for (let n = l2; n <= h2; n++) {
        const dn = Math.min(n, c) * mu / L;
        nx[n] = (n > lo && n - 1 <= hi ? p[n - 1] * up : 0)
          + (n + 1 <= hi && n + 1 >= lo ? p[n + 1] * Math.min(n + 1, c) * mu / L : 0)
          + (n >= lo && n <= hi ? p[n] * (1 - up - dn) : 0);
      }
      for (let n = lo; n <= hi; n++) p[n] = 0;
      [p, nx] = [nx, p]; lo = l2; hi = h2;
      while (hi > lo && p[hi] < 1e-13) { p[hi] = 0; hi--; }
      while (lo < hi && p[lo] < 1e-13) { p[lo] = 0; lo++; }
    }
    return fromStates(avg, top, c, mu);
  }

  // Steady state: Erlang C.
  function steady(lam, mu, c) {
    const A = lam / mu; if (A >= c * 0.9999) return null;
    let B = 1; for (let k = 1; k <= c; k++) B = A * B / (k + A * B);
    const C = B / (1 - (A / c) * (1 - B)), r = c * mu - lam;
    return { mean: C / r, tail: T => C * Math.exp(-r * T) };
  }

  /* Wait for one queue. cv = coefficient of variation of service time.
     Steady flow: scaled by (1+cv^2)/2 (Allen-Cunneen). Surge: no scaling, because in a short
     rush that starts empty, regular service times do not shorten the queue the way they do
     in steady flow (checked against simulation: scaling under-predicts by about a third). */
  function wait(lam, s, c, W, cv, pattern) {
    if (lam <= 0) return { mean: 0, p90: 0, p95: 0, rho: 0, any: 0 };
    if (c <= 0) return { mean: Infinity, p90: Infinity, p95: Infinity, rho: Infinity, any: 1 };
    const key = [lam.toFixed(7), s.toFixed(3), c, W, cv.toFixed(3), pattern].join();
    if (memo.has(key)) return memo.get(key);
    const mu = 1 / s, rho = lam * s / c, k = (1 + cv * cv) / 2;
    let r;
    if (pattern === 'steady') {
      const e = steady(lam, mu, c);
      r = e ? { mean: e.mean * k, p90: quantile(e.tail, .9) * k, p95: quantile(e.tail, .95) * k, rho, any: e.tail(0) }
        : { mean: Infinity, p90: Infinity, p95: Infinity, rho, any: 1 };
    } else {
      const e = surge(lam, mu, c, W);
      r = { mean: e.mean, p90: quantile(e.tail, .9), p95: quantile(e.tail, .95), rho, any: e.tail(0) };
    }
    if (memo.size > 6000) memo.clear();
    memo.set(key, r); return r;
  }

  // Fewest servers whose 90th-percentile wait is within T.
  function minServers(lam, s, T, W, cv, pattern) {
    if (lam <= 0) return 0;
    const ok = c => wait(lam, s, c, W, cv, pattern).p90 <= T;
    let lo = 0, hi = Math.max(1, Math.ceil(lam * s));
    while (!ok(hi)) { lo = hi; hi = Math.ceil(hi * 1.3) + 1; if (hi > 2000) return hi; }
    while (hi - lo > 1) { const m = (lo + hi) >> 1; ok(m) ? hi = m : lo = m; }
    return hi;
  }

  /* ---------- Demand ---------- */
  function demand(i) {
    const W = i.window * 60, f = i.people * i.female / 100, m = i.people - f;
    let usersM = m * i.use / 100, usersF = Math.min(f * i.use / 100 * i.freq, f * 3);
    if (i.rate) { usersF = i.rW * i.window; usersM = i.rM * i.window; }
    const lw = usersF / W, lm = usersM / W, x = i.change;
    const sc = i.mcub / 100;
    return { W, f, m, usersF, usersM, cv: i.cv,
      w: { lam: lw, s: i.sW + x }, u: { lam: lm * (1 - sc), s: i.sU + x }, c: { lam: lm * sc, s: i.sC + x },
      lw, lm };
  }
  const cap = (q, n) => q.lam <= 0 ? 0 : Math.min(q.lam, n / q.s);
  function basins(i, flow, W) { return flow <= 0 ? 0 : Math.max(1, minServers(flow * i.wash / 100, i.sB, i.basinT, W, i.cv, i.pattern)); }

  /* ---------- Room geometry (metres) ---------- */
  const D = { basinD: .55, urD: .45, entry: 1.3, accW: 2.3, accL: 2.7 };
  const geo = new Map();
  function room(nC, nU, nB, i) {
    const key = [nC, nU, nB, i.cubW, i.cubD, i.urW, i.basW, i.aisle, i.maxL].join();
    if (geo.has(key)) return geo.get(key);
    const it = [...Array(nC).fill('c'), ...Array(nU).fill('u'), ...Array(nB).fill('b')];
    const wd = { c: i.cubW, u: i.urW, b: i.basW }, dp = { c: i.cubD, u: D.urD, b: D.basinD };
    const run = nC * wd.c + nU * wd.u + nB * wd.b;
    let best = null;
    const pack = (k, L) => {
      const walls = [[]]; let x = 0;
      for (const t of it) {
        if (x + wd[t] > L + 1e-6) { walls.push([]); x = 0; if (walls.length > 2 * k) return null; }
        walls[walls.length - 1].push({ t, x, w: wd[t], d: dp[t] }); x += wd[t];
      }
      while (walls.length < 2 * k) walls.push([]);
      return walls;
    };
    for (let k = 1; k <= 12; k++) {
      let L = Math.max(run / (2 * k), wd.c, 1.2), walls;
      while (!(walls = pack(k, L)) && L <= i.maxL + .05) L += .05;
      if (!walls || L > i.maxL + .05) continue;
      const bays = []; let dep = 0;
      for (let b = 0; b < k; b++) {
        const a = walls[2 * b], z = walls[2 * b + 1], da = Math.max(0, ...a.map(o => o.d)), dz = Math.max(0, ...z.map(o => o.d));
        bays.push({ a, z, da, dz, depth: da + dz + i.aisle }); dep += da + dz + i.aisle;
      }
      const area = (L + D.entry) * dep;
      if (!best || area < best.area - .3) best = { L: L + D.entry, dep, area, bays, k };
    }
    if (!best) best = { L: 0, dep: 0, area: run * 2.6, bays: [], k: 0 };
    if (geo.size > 20000) geo.clear();
    geo.set(key, best); return best;
  }

  /* ---------- Assess a set of counts ---------- */
  function assess(i, n) {
    const d = demand(i), w = q => c => wait(q.lam, q.s, c, d.W, d.cv, i.pattern);
    const ww = w(d.w)(n.w), wu = w(d.u)(n.u), wc = w(d.c)(n.c), sc = i.mcub / 100;
    const mix = (a, b, p) => (p >= 1 ? 0 : a * (1 - p)) + (p <= 0 ? 0 : b * p);
    const flowW = cap(d.w, n.w), flowM = cap(d.u, n.u) + cap(d.c, n.c);
    const bw = wait(flowW * i.wash / 100, i.sB, n.bw, d.W, d.cv, i.pattern), bm = wait(flowM * i.wash / 100, i.sB, n.bm, d.W, d.cv, i.pattern);
    const rw = room(n.w, 0, n.bw, i), rm = room(n.c, n.u, n.bm, i);
    const mean = { w: ww.mean, m: mix(wu.mean, wc.mean, sc) };
    return { n, d, ww, wu, wc, bw, bm, rw, rm, mean, gap: mean.w - mean.m,
      area: rw.area + rm.area, total: rw.area + rm.area + i.acc * D.accW * D.accL,
      ratio: n.w / Math.max(1, n.u + n.c) };
  }
  function withBasins(i, n, d, min) {
    n.bw = basins(i, cap(d.w, n.w), d.W); n.bm = basins(i, cap(d.u, n.u) + cap(d.c, n.c), d.W);
    if (min) { n.bw = Math.max(n.bw, min.bw); n.bm = Math.max(n.bm, min.bm); }
    return n;
  }

  /* ---------- Solver 1: smallest rooms that hit the target, then level the averages ---------- */
  function solveTarget(i, code) {
    const d = demand(i), ms = q => minServers(q.lam, q.s, i.target, d.W, d.cv, i.pattern);
    const n = { w: ms(d.w), u: ms(d.u), c: ms(d.c) };
    if (d.lm > 0) n.c = Math.max(1, n.c);
    const floor = code && i.floor ? code : null;
    if (floor) for (const k of ['w', 'u', 'c']) n[k] = Math.max(n[k], floor[k]);
    const mean = () => assess(i, { ...n, bw: 1, bm: 1 });
    for (let k = 0; k < 40; k++) {
      const a = mean(); if (!isFinite(a.gap) || Math.abs(a.gap) <= i.tol || !d.lw || !d.lm) break;
      if (a.gap > 0) n.w++;
      else if (a.wu.mean * (1 - i.mcub / 100) * i.urW >= a.wc.mean * i.mcub / 100 * i.urW * .5) n.u++; else n.c++;
    }
    // Final check by simulation: add a fixture wherever the simulated 90th percentile still misses.
    let added = 0;
    if (i.pattern !== 'steady') for (let k = 0; k < 4; k++) {
      const s = many(i, { ...n, bw: 999, bm: 999 }, runsFor(i, 50000), 5000, false); let hit = false;
      for (const p of ['w', 'u', 'c']) if (s[p].p90 > i.target * 1.1 + 2) { n[p]++; added++; hit = true; }
      if (!hit) break;
    }
    const out = assess(i, withBasins(i, n, d, floor)); out.added = added; return out;
  }
  const runsFor = (i, visits) => { const d = demand(i); return Math.max(20, Math.min(400, Math.round(visits / Math.max(20, d.usersF + d.usersM)))); };
  function stats(a) { a.sort((x, y) => x - y); return { mean: a.reduce((x, y) => x + y, 0) / (a.length || 1), p90: a.length ? a[Math.min(a.length - 1, Math.floor(a.length * .9))] : 0, n: a.length }; }
  function many(i, n, runs, seed, spill) {
    const o = { w: [], u: [], c: [], bw: [], bm: [] };
    for (let r = 0; r < runs; r++) { const s = simulate(i, n, seed + r * 7919, spill); for (const k in o) for (const x of s.W[k]) o[k].push(x); }
    const m = o.u.concat(o.c), out = { runs, m: stats(m) }; for (const k in o) out[k] = stats(o[k]); return out;
  }

  /* ---------- Solver 2: split a fixed floor area so the longest average queue is as short as possible ---------- */
  function solveArea(i, area, how) {
    const d = demand(i), men = [], women = [];
    const uMax = Math.ceil(d.u.lam * d.u.s * 2.2 + 6), cMax = Math.ceil(d.c.lam * d.c.s * 2.5 + 5), wMax = Math.ceil(d.w.lam * d.w.s * 2 + 8);
    for (let u = d.u.lam > 0 ? 1 : 0; u <= uMax; u++) for (let c = d.lm > 0 ? 1 : 0; c <= cMax; c++) {
      const n = { w: 1, u, c, bw: 1, bm: 0 }; n.bm = basins(i, cap(d.u, u) + cap(d.c, c), d.W);
      const ar = room(c, u, n.bm, i).area; if (ar > area) break;
      const sc = i.mcub / 100, a = wait(d.u.lam, d.u.s, u, d.W, d.cv, i.pattern).mean, b = wait(d.c.lam, d.c.s, c, d.W, d.cv, i.pattern).mean;
      men.push({ n, ar, v: Math.max(sc < 1 ? a : 0, sc > 0 ? b : 0) }); // longest of the two queues
    }
    for (let w = 1; w <= wMax; w++) {
      const bw = basins(i, cap(d.w, w), d.W), ar = room(w, 0, bw, i).area; if (ar > area) break;
      women.push({ w, bw, ar, v: wait(d.w.lam, d.w.s, w, d.W, d.cv, i.pattern).mean });
    }
    let best = null, bs = null;
    const lex = (a, b) => { for (let k = 0; k < a.length; k++) { if (a[k] < b[k] - 1e-9) return true; if (a[k] > b[k] + 1e-9) return false; } return false; };
    if (how === 'half') { // each sex gets half the floor and does its best with it
      const pick = L => L.filter(o => o.ar <= area / 2 + .01).sort((a, b) => a.v - b.v || a.ar - b.ar)[0];
      const a = pick(women), b = pick(men); if (a && b) best = { ...b.n, w: a.w, bw: a.bw };
    } else for (const a of women) for (const b of men) {
      if (a.ar + b.ar > area + .01) continue;
      const hi = Math.min(1e7, Math.max(a.v, b.v)), lo = Math.min(1e7, Math.min(a.v, b.v)), s = [Math.round(hi), Math.round(lo), a.ar + b.ar];
      if (!bs || lex(s, bs)) { bs = s; best = { ...b.n, w: a.w, bw: a.bw }; }
    }
    return best ? assess(i, best) : null;
  }

  /* ---------- All-gender: one shared bank of cubicles, urinals kept separately ---------- */
  function pooled(i, area) {
    const d = demand(i), lam = d.w.lam + d.c.lam; if (lam <= 0) return null;
    const s = (d.w.lam * d.w.s + d.c.lam * d.c.s) / lam;
    const m2 = (d.w.lam * d.w.s ** 2 + d.c.lam * d.c.s ** 2) / lam * (1 + d.cv ** 2), cv = Math.sqrt(Math.max(0, m2 / s ** 2 - 1));
    const sc = i.mcub / 100, wash = i.wash / 100; let best = null;
    for (let u = d.u.lam > 0 ? 1 : 0; u <= Math.ceil(d.u.lam * d.u.s * 2 + 5); u++) {
      let c = 0, fit = null;
      while (c < 600) {
        c++; const flow = Math.min(lam, c / s) + cap(d.u, u), b = Math.max(1, minServers(flow * wash, i.sB, i.basinT, d.W, d.cv, i.pattern));
        const r = room(c, u, b, i); if (r.area > area + .01) break; fit = { c, u, b, r };
        if (c > lam * s * 2 + 10) break;
      }
      if (!fit) break;
      const a = wait(lam, s, fit.c, d.W, cv, i.pattern), b = wait(d.u.lam, d.u.s, u, d.W, d.cv, i.pattern);
      const mean = { w: a.mean, m: (sc < 1 ? b.mean * (1 - sc) : 0) + (sc > 0 ? a.mean * sc : 0) }, v = Math.max(a.mean, b.mean);
      if (!best || v < best.v - .5) best = { ...fit, mean, v, area: fit.r.area };
    }
    return best;
  }

  /* ---------- Australian code minimums (NCC Volume One, Table F4D4) ---------- */
  const T = (n, bands, last, step) => { for (const [to, k] of bands) if (n <= to) return k; const [to, k] = bands[bands.length - 1]; return k + Math.ceil((n - to) / step); };
  const CODE = {
    theatre25: { name: 'Single-auditorium theatre or cinema (NCC 2025)', w: n => T(n, [[50, 0], [75, 4], [110, 5], [170, 6], [230, 7], [250, 9]], 0, 60), c: n => T(n, [[50, 0], [250, 1], [500, 2]], 0, 500), u: n => T(n, [[50, 0], [100, 1]], 0, 100), bw: n => T(n, [[50, 0], [150, 1]], 0, 150), bm: n => T(n, [[50, 0], [150, 1]], 0, 150) },
    theatre22: { name: 'Single-auditorium theatre or cinema (NCC 2022)', w: n => T(n, [[50, 0], [110, 3], [170, 4], [230, 5], [250, 6]], 0, 80) },
    sport: { name: 'Sports venue or other theatre, patrons', w: n => T(n, [[10, 1], [50, 2]], 0, 60), c: n => T(n, [[250, 1], [500, 2]], 0, 500), u: n => T(n, [[100, 1]], 0, 100), bw: n => T(n, [[80, 1], [250, 2], [430, 3]], 0, 200), bm: n => T(n, [[150, 1]], 0, 150) },
    bar: { name: 'Restaurant, café, bar or public hall', w: n => T(n, [[25, 1], [50, 2], [100, 3], [150, 4], [200, 5], [250, 6]], 0, 100), c: n => T(n, [[100, 1], [300, 2]], 0, 200), u: n => T(n, [[50, 1], [100, 2], [150, 3], [200, 4], [250, 5]], 0, 100), bw: n => T(n, [[50, 1], [150, 2]], 0, 200), bm: n => T(n, [[50, 1], [200, 2]], 0, 200) },
    shop: { name: 'Shops and shopping centres', w: n => T(n, [[300, 1], [600, 2]], 0, 1200), c: n => T(n, [[1200, 1]], 0, 1200), u: n => T(n, [[600, 1]], 0, 1200), bw: n => T(n, [[600, 1], [1200, 2]], 0, 1200), bm: n => T(n, [[600, 1]], 0, 1200) },
    office: { name: 'Office staff', w: n => T(n, [[15, 1]], 0, 15), c: n => T(n, [[20, 1]], 0, 20), u: n => T(n, [[10, 0], [25, 1], [50, 2]], 0, 50), bw: n => T(n, [[30, 1]], 0, 30), bm: n => T(n, [[30, 1]], 0, 30) }
  };
  CODE.theatre22 = { ...CODE.theatre25, ...CODE.theatre22 };
  function code(i) {
    const t = CODE[i.code]; if (!t) return null;
    const f = Math.ceil(i.people * i.female / 100 - 1e-9), m = Math.ceil(i.people - i.people * i.female / 100 - 1e-9);
    return { w: f ? t.w(f) : 0, c: m ? t.c(m) : 0, u: m ? t.u(m) : 0, bw: f ? t.bw(f) : 0, bm: m ? t.bm(m) : 0, name: t.name };
  }

  /* ---------- Discrete-event simulation ---------- */
  function rng(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function simulate(i, n, seed, spill, trace) {
    const d = demand(i), R = rng(seed), steadyRun = i.pattern === 'steady';
    const warm = steadyRun ? Math.max(3600, 2 * d.W) : 0, end = steadyRun ? warm + Math.max(4 * 3600, 4 * d.W) : d.W;
    const sg = Math.sqrt(Math.log(1 + d.cv * d.cv));
    const norm = () => Math.sqrt(-2 * Math.log(1 - R())) * Math.cos(2 * Math.PI * R());
    const ln = m => d.cv <= 0 ? m : m * Math.exp(sg * norm() - sg * sg / 2); // lognormal, mean m
    const ev = []; // binary heap of [time, order, fn-type, payload]
    let ord = 0;
    const push = (t, k, p) => { ev.push([t, ord++, k, p]); let c = ev.length - 1; while (c) { const q = (c - 1) >> 1; if (ev[q][0] < ev[c][0] || (ev[q][0] === ev[c][0] && ev[q][1] < ev[c][1])) break; [ev[q], ev[c]] = [ev[c], ev[q]]; c = q; } };
    const pop = () => { const r = ev[0], l = ev.pop(); if (ev.length) { ev[0] = l; let c = 0; for (;;) { let s = c; for (const k of [2 * c + 1, 2 * c + 2]) if (k < ev.length && (ev[k][0] < ev[s][0] || (ev[k][0] === ev[s][0] && ev[k][1] < ev[s][1]))) s = k; if (s === c) break; [ev[s], ev[c]] = [ev[c], ev[s]]; c = s; } } return r; };
    const pool = (k, c) => ({ k, free: [...Array(c).keys()].reverse(), q: [] });
    const P = { w: pool('w', n.w), u: pool('u', n.u), c: pool('c', n.c), bw: pool('bw', n.bw), bm: pool('bm', n.bm) };
    const W = { w: [], u: [], c: [], bw: [], bm: [] }, log = trace ? [] : null;
    const next = (rate, k) => { if (rate > 0) push(now - Math.log(1 - R()) / rate, k); };
    let now = 0;
    const start = (p, who, slot) => {
      who.wait = now - who.at; if (who.at >= warm && who.at <= end) W[who.kind].push(who.wait);
      if (log) log.push([now, 'in', p.k, slot, p.q.length]);
      push(now + ln(who.s), 'done', { p, who, slot });
    };
    const join = (p, who) => {
      who.at = now;
      if (spill && who.kind === 'u' && !p.free.length && P.c.free.length) p = P.c;
      if (p.free.length) start(p, who, p.free.pop()); else { p.q.push(who); if (log) log.push([now, 'q', p.k, -1, p.q.length]); }
    };
    next(d.lw, 'aw'); next(d.lm, 'am');
    while (ev.length) {
      const [t, , k, x] = pop(); now = t;
      if (k === 'aw' || k === 'am') {
        if (t > end) continue;
        next(k === 'aw' ? d.lw : d.lm, k);
        if (k === 'aw') join(P.w, { kind: 'w', s: d.w.s, sex: 'w' });
        else { const cub = R() < i.mcub / 100; join(cub ? P.c : P.u, { kind: cub ? 'c' : 'u', s: cub ? d.c.s : d.u.s, sex: 'm' }); }
      } else {
        const { p, who, slot } = x;
        if (log) log.push([now, 'out', p.k, slot, p.q.length]);
        if (p.q.length) start(p, p.q.shift(), slot);
        else if (spill && p.k === 'c' && P.u.q.length) start(p, P.u.q.shift(), slot);
        else p.free.push(slot);
        if (p.k[0] !== 'b' && R() < i.wash / 100) join(P['b' + who.sex], { kind: 'b' + who.sex, s: i.sB, sex: who.sex });
      }
    }
    return { W, log, end, last: now };
  }
  return { wait, minServers, demand, room, assess, solveTarget, solveArea, pooled, code, CODE, simulate, many, runsFor, withBasins, D };
})();
if (typeof module !== 'undefined') module.exports = Q;
