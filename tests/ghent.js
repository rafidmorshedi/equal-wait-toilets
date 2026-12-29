/* Rebuilds the separated layouts from Van Hautegem and Rogiest (2017).
   Per sex: 10 s between arrivals when calm, 5 s in a 15-minute rush; exponential
   visits of 90 s (women) and 60 s (men); waits averaged over the first 90 minutes.
   The article does not say when the rush starts: 30 minutes in is an assumption.
   Published for 10 women's / 12 men's toilets: women 379 s, men 11 s. */
let seed = 1;
const R = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
function run(servers, visit, rushAt) {
  const free = Array(servers).fill(0); let t = 0, sum = 0, n = 0;
  for (;;) {
    t -= Math.log(1 - R()) * (t >= rushAt && t < rushAt + 900 ? 5 : 10);
    if (t > 5400) return [sum, n];
    free.sort((a, b) => a - b);
    const start = Math.max(t, free[0]); sum += start - t; n++;
    free[0] = start - visit * Math.log(1 - R());
  }
}
function mean(c, visit, rushAt) { let s = 0, n = 0; for (let k = 0; k < 4000; k++) { const r = run(c, visit, rushAt); s += r[0]; n += r[1]; } return s / n; }
for (const rush of [0, 900, 1800, 2700]) for (const [w, m] of [[10, 12], [13, 8], [12, 10]])
  console.log(`rush at ${rush / 60} min, ${w} women's / ${m} men's: women ${mean(w, 90, rush).toFixed(0)} s, men ${mean(m, 60, rush).toFixed(0)} s`);
