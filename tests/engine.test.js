// Run with: node tests/engine.test.js
const assert = require('assert');
const Q = require('../src/engine.js');
const base = { people: 600, female: 50, use: 30, freq: 1.3, window: 15, pattern: 'surge', mcub: 10, sW: 90, sU: 45, sC: 240, sB: 20, wash: 80, change: 5, cv: .6, target: 60, tol: 10, basinT: 20, floor: true, code: 'theatre25', cubW: .95, cubD: 1.6, urW: .7, basW: .75, aisle: 1.5, maxL: 12, acc: 1 };

// Textbook Erlang C: 8 erlangs offered to 10 servers.
assert(Math.abs(Q.wait(8 / 60, 60, 10, 900, 1, 'steady').any - 0.409) < 0.001);

// Example in the README.
const a = Q.solveTarget(base, Q.code(base));
assert.deepStrictEqual(a.n, { w: 14, u: 6, c: 4, bw: 4, bm: 3 });
assert(Math.abs(a.gap) <= base.tol);

// Calculation against simulation, for a rush and for steady flow.
for (const pattern of ['surge', 'steady']) {
  const i = { ...base, pattern }, r = Q.solveTarget(i, Q.code(i));
  const s = Q.many(i, r.n, pattern === 'steady' ? 40 : 400, 1, false);
  console.log(pattern, 'women', r.mean.w.toFixed(1), 'sim', s.w.mean.toFixed(1), '| men', r.mean.m.toFixed(1), 'sim', s.m.mean.toFixed(1));
  assert(Math.abs(r.mean.w - s.w.mean) < 5 && Math.abs(r.mean.m - s.m.mean) < 5);
}
console.log('All checks passed');
