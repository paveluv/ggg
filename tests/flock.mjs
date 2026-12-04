// tests/flock.mjs - the flock of apps/boids, measured: the model's own
// functions run on the CPU for a small flock (tests/flock.schwa), and
// what they give is held to what was measured of starlings in the
// field.
//
//   node tests/flock.mjs out/flock.wasm [--say] [--compare old-flock.wasm]
//
// The field's numbers are from Ballerini et al. 2008 (ten flocks over
// Rome: how far a bird's nearest neighbour is, the flocks' shapes and
// how they lie), Cavagna et al. 2010 and Bialek et al. 2014 (how alike
// the birds' headings are, and their speeds), and Procaccini et al.
// 2011, by way of Hemelrijk et al. 2015 (how fast a wave of alarm
// crosses a flock). --say prints the measurements and skips their bounds.

import { readFileSync } from 'node:fs';
import {
  pulseResponse, rankSpeed, settled, turnExperiment,
} from './flock-turn.mjs';

import { flightChecks, attackPass, spacingTrial } from './flock-flight.mjs';

const say = process.argv.includes('--say');
const file = process.argv[2] ?? 'out/flock.wasm';
const model = new WebAssembly.Module(readFileSync(file));
const { exports: x } = new WebAssembly.Instance(model, {});

const N = 512;
const DT = 1 / 60;
const WORDS = 16;
const birds = () => new Float32Array(x.memory.buffer, x.birds(), N * WORDS);
const run = (seconds) => {
  for (let k = 0; k < Math.round(seconds / DT); k++) x.step(DT);
};

// The three axes that the flock is longest and shortest along, with
// how far it spreads along each: of a symmetric 3 by 3, by turning
// away its off-diagonal parts in turn.
function axes(c) {
  const a = c.map((row) => [...row]);
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 30; sweep++) {
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(a[p][q]) < 1e-12) continue;
      const t = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
      const co = Math.cos(t), si = Math.sin(t);
      for (let k = 0; k < 3; k++) {
        const kp = a[k][p], kq = a[k][q];
        a[k][p] = co * kp - si * kq;
        a[k][q] = si * kp + co * kq;
      }
      for (let k = 0; k < 3; k++) {
        const pk = a[p][k], qk = a[q][k];
        a[p][k] = co * pk - si * qk;
        a[q][k] = si * pk + co * qk;
      }
      for (let k = 0; k < 3; k++) {
        const kp = v[k][p], kq = v[k][q];
        v[k][p] = co * kp - si * kq;
        v[k][q] = si * kp + co * kq;
      }
    }
  }
  return [0, 1, 2]
    .map((k) => ({ spread: Math.sqrt(Math.max(0, a[k][k])),
                   axis: [v[0][k], v[1][k], v[2][k]] }))
    .sort((m, n) => m.spread - n.spread);
}

// The birds of the largest flock: those that are joined, bird to bird,
// by being within three metres of one another. Nothing holds the birds
// to one flock, and a flock may have parted.
function largest(f) {
  const n = f.length / WORDS;
  const of = Array.from({ length: n }, (_, i) => i);
  const top = (i) => {
    while (of[i] !== i) i = of[i] = of[of[i]];
    return i;
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (Math.hypot(f[j * WORDS] - f[i * WORDS],
                     f[j * WORDS + 1] - f[i * WORDS + 1],
                     f[j * WORDS + 2] - f[i * WORDS + 2]) < 3) {
        of[top(i)] = top(j);
      }
    }
  }
  const groups = new Map();
  for (let i = 0; i < n; i++) {
    const t = top(i);
    groups.set(t, [...(groups.get(t) ?? []), i]);
  }
  return [...groups.values()].sort((a, b) => b.length - a.length)[0];
}

// What a flock is, as the field's papers measure one: of the largest
// flock that the birds are in.
function measure() {
  const f = birds();
  const flock = largest(f);
  const n = flock.length;
  let nearest = 0, within = 0;
  const spacings = [], meanV = [0, 0, 0];
  const head = [0, 0, 0], mid = [0, 0, 0];
  const speeds = [];
  for (const i of flock) {
    const at = i * WORDS;
    let best = Infinity, count = 0;
    for (let j = 0; j < N; j++) {
      if (j === i) continue;
      const to = j * WORDS;
      const d = Math.hypot(f[to] - f[at], f[to + 1] - f[at + 1],
                           f[to + 2] - f[at + 2]);
      if (d < best) best = d;
      if (d < f[at + 7]) count++;
    }
    spacings.push(best);
    nearest += best / n;
    within += (x.neighbours ? f[at + 7] : count) / n;
    const s = Math.hypot(f[at + 4], f[at + 5], f[at + 6]);
    speeds.push(s);
    for (let k = 0; k < 3; k++) {
      meanV[k] += f[at + 4 + k] / n;
      head[k] += f[at + 4 + k] / s / n;
      mid[k] += f[at + k] / n;
    }
  }
  const speed = speeds.reduce((a, b) => a + b) / n;
  const spread = Math.sqrt(
    speeds.reduce((a, b) => a + (b - speed) ** 2, 0) / n);
  const c = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const i of flock) {
    for (let p = 0; p < 3; p++) {
      for (let q = 0; q < 3; q++) {
        c[p][q] += (f[i * WORDS + p] - mid[p])
          * (f[i * WORDS + q] - mid[q]) / n;
      }
    }
  }
  const [thin, middling, long] = axes(c);
  // Approximate depth beneath the convex envelope with support planes.
  // This can bridge concavities. Quantiles keep edge/core groups comparable.
  const depth = new Float64Array(n).fill(Infinity);
  for (let k = 0; k < 96; k++) {
    const y = 2 * (k + 0.5) / 96 - 1, r = Math.sqrt(1 - y * y);
    const angle = k * Math.PI * (3 - Math.sqrt(5));
    const a = r * Math.cos(angle), b = r * Math.sin(angle);
    const projection = flock.map(i => a * f[16 * i] + y * f[16 * i + 1]
                                  + b * f[16 * i + 2]);
    const outer = Math.max(...projection);
    projection.forEach((v, j) => { depth[j] = Math.min(depth[j], outer - v); });
  }
  const byDepth = Array.from(depth.keys()).sort((a, b) => depth[a] - depth[b]);
  const fourth = Math.max(1, Math.floor(n / 4));
  const meanSpacing = ids => ids.reduce((s, i) => s + spacings[i], 0)
    / ids.length;
  const sorted = [...spacings].sort((a, b) => a - b);
  const span = ({ axis }) => {
    const v = flock.map(i =>
      axis.reduce((a, w, k) => a + w * f[16 * i + k], 0));
    return Math.max(...v) - Math.min(...v);
  };
  return {
    whole: n / N,
    nearest, within, speed, spread,
    spacing: [0.05, 0.5, 0.95].map(q => sorted[Math.floor(q * (n - 1))]),
    close: spacings.filter(s => s < 0.38).length / n,
    edge: meanSpacing(byDepth.slice(0, fourth)),
    core: meanSpacing(byDepth.slice(-fourth)),
    spans: [span(middling) / span(thin), span(long) / span(thin)],
    vertical: Math.abs(meanV[1]) / Math.hypot(...meanV),
    alike: Math.hypot(...head),
    thin: thin.spread,
    wide: middling.spread / thin.spread,
    long: long.spread / thin.spread,
    flat: Math.abs(thin.axis[1]),
    mid, head,
  };
}

const round = (n, places = 3) => Number(n.toFixed(places));
const failed = [];
function want(what, got, least, most, field) {
  const line = `${what}: ${round(got)} (the field: ${field})`;
  if (say) console.log(`  ${line}`);
  else if (!(got >= least && got <= most)) {
    failed.push(`${line}; wanted ${least} to ${most}`);
  }
}

// A flock left to itself for a minute. Over its last forty seconds,
// twice a second: how much of a bird's way is up or down, and how fast
// its heading turns.
x.begin(N);
run(20);
let climbs = 0, turns = 0, clamped = 0;
const headings = new Float32Array(N);
for (let k = 0; k < 80; k++) {
  run(0.5);
  const f = birds();
  for (let i = 0; i < N; i++) {
    const v = [f[i * WORDS + 4], f[i * WORDS + 5], f[i * WORDS + 6]];
    const speed = Math.hypot(...v);
    if (speed < 5.00001 || speed > 17.99999) clamped++;
    climbs += Math.abs(v[1]) / Math.hypot(...v) / N / 80;
    const heading = Math.atan2(v[2], v[0]);
    if (k > 0) {
      const d = heading - headings[i];
      turns += Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) / 0.5 / N / 79;
    }
    headings[i] = heading;
  }
}
const calm = measure();
if (say) console.log('a flock of', N, 'after a minute:');
want('the part of the birds that the largest flock has', calm.whole,
     0.4, 1.0, 'flocks part and meet');
want('a bird\'s nearest neighbour, m', calm.nearest, 0.6, 1.6,
     '0.68 to 1.51');
want('social partners per bird', calm.within, 5.0, 8.5,
     '6.5 that it heeds');
want('how alike the headings are', calm.alike, 0.9, 1.0, '0.89 to 0.998');
want('speed, m/s', calm.speed, 7.0, 15.0, '6.9 to 15.2');
want('the spread of speeds, m/s', calm.spread, 0.5, 2.5, 'about 2');
want('how nearly its thin side is up', calm.flat, 0.8, 1.0, '0.93');
want('its width to its thickness', calm.wide, 1.5, 6.5, '2.8');
want('its length to its thickness', calm.long, 2.5, 12.0, '5.6');
want('how much of its way is up or down', climbs, 0.03, 0.3, '0.13');
want('how fast a bird turns, degrees a second', turns * 180 / Math.PI,
     2.0, 30.0,
     'pigeons: 9, and 15 with a falcon about');

if (say) {
  console.log('  nearest distance p05, median, p95 (m):',
              calm.spacing.map(v => round(v)).join(', '));
  console.log('  fraction closer than 0.38 m:', round(calm.close));
  console.log('  edge and core spacing (m):', round(calm.edge),
              round(calm.core));
  console.log('  extents along covariance axes, ratios:',
              calm.spans.map(v => round(v)).join(', '));
  console.log('  absolute vertical fraction of flock velocity:',
              round(calm.vertical));
  console.log('  fraction of speed samples at a clamp:',
              round(clamped / N / 80));
}

// One dissenting neighbour has 1/k of the influence it has on its own
// when the other k-1 neighbours match the focal bird. Measuring spin
// after one step isolates alignment from the ordinary flight forces.
function spinFromOne(neighbours, angle) {
  x.begin(1 + neighbours);
  const f = new Float32Array(x.memory.buffer, x.birds(),
                             (1 + neighbours) * WORDS);
  for (let i = 0; i <= neighbours; i++) {
    const j = i * WORDS;
    f[j] = i ? 0.8 : 0;
    f[j + 1] = 0;
    f[j + 2] = 0.1 * i;
    f[j + 4] = 10 * Math.cos(i === 1 ? angle : 0);
    f[j + 5] = 0;
    f[j + 6] = 10 * Math.sin(i === 1 ? angle : 0);
    f[j + 7] = 2;
  }
  x.step(DT);
  return -new Float32Array(x.memory.buffer, x.birds(), WORDS)[9];
}
const one = spinFromOne(1, 0.04);
if (!(one > 0 && Math.abs(4 * spinFromOne(4, 0.04) / one - 1) < 1e-4 &&
      one / Math.sin(0.04) > spinFromOne(1, 0.02) / Math.sin(0.02))) {
  failed.push('alignment must weight each difference before averaging');
}

// A known delayed and attenuated vector pulse, and a known front at
// 25 m/s, exercise the estimator even when real flocks fail its gates.
{
  const pulse = Float64Array.of(1, 0, 0, 2, 1, 0, 1, 0, 0);
  const trace = new Float64Array(30);
  trace.set(pulse.map(v => v / 4), 12);
  const r = pulseResponse(trace, pulse, DT);
  const arrivals = Array.from({ length: 50 }, (_, i) =>
    ({ lag: Math.cbrt((5 + i + 1) / 0.4) / 25 }));
  if (!(Math.abs(r.lag - 4 * DT) < 1e-9 && r.overlap > 0.999 &&
        Math.abs(r.peak - Math.sqrt(5) / 4) < 1e-9 &&
        Math.abs(rankSpeed(arrivals, 5, 0.4) - 25) < 1e-9)) {
    failed.push('failed to recover a known pulse delay, peak or front speed');
  }
}

// With --compare, equilibrate the original model and replay those exact
// birds and clocks under both laws, including two additional flock sizes.
const compare = process.argv.indexOf('--compare');
const reference = compare < 0 ? model
  : new WebAssembly.Module(readFileSync(process.argv[compare + 1]));
const laws = compare < 0 ? [['model', model]]
  : [['old', reference], ['new', model]];
const cases = [[512, 6, [40, -40, 4, 0]]];
if (compare >= 0) cases.push([256, 8, [40, -40, 4]], [768, 12, [40, -40, 4]]);
for (const [n, age, angles] of cases) {
  const warmSteps = Math.round(age / DT);
  const warm = settled(reference, n, warmSteps, DT);
  const initial = new Float32Array(warm.memory.buffer, warm.birds(), n * WORDS);
  const group = largest(initial);
  for (const degrees of angles) {
    for (const [label, module] of laws) {
      const r = turnExperiment(module, initial, warmSteps, group, degrees, DT);
      if (say || compare >= 0) {
        const percent = v => (100 * v).toFixed(1) + '%';
        const wave = r.speed === null ? 'no flock-wide fit'
          : r.speed.toFixed(1) + ' m/s';
        const retained = r.retained === null ? 'n/a' : percent(r.retained);
        console.log(`${n} birds, ${degrees}° ${label}: `
          + `${percent(r.turned)} turned, ${percent(r.coherent)} matched `
          + `the pulse, late/early peak ${retained}, ${wave}`);
      }
      if (!say && module === model) {
        if (degrees === 0 && (r.turned || r.coherent || r.speed !== null)) {
          failed.push('turn experiment detected a wave in a sham replay');
        }
        const relayed = r.turned > 0 && r.coherent > 0 && r.retained > 0;
        if (Math.abs(degrees) >= 40 && !relayed) {
          failed.push(`no measurable relay for ${degrees}° in ${n} birds`);
        }
        if (degrees === 4 && r.turned >= 0.5) {
          failed.push('a 4° perturbation triggered a majority 12° response');
        }
      }
    }
  }
}

// A falcon over the middle of a flock for a moment, keeping pace with
// it, just near enough that the few birds right under it roll: their
// neighbours roll after them, and theirs, a wave that is timed by when
// each bird began its roll and how far it is from those first ones.
{
  const M = 512;
  x.begin(M);
  for (let k = 0; k < Math.round(6 / DT); k++) x.step(DT);
  const now = () => new Float32Array(x.memory.buffer, x.birds(), M * WORDS);
  let f = now();
  const mid = [0, 0, 0], going = [0, 0, 0];
  for (let i = 0; i < M; i++) {
    for (let k = 0; k < 3; k++) {
      mid[k] += f[i * WORDS + k] / M;
      going[k] += f[i * WORDS + 4 + k] / M;
    }
  }
  const at = [mid[0], mid[1] + 15.5, mid[2]];
  x.hawk(...at, ...going, 0.25);
  const began = new Float32Array(M).fill(-1);
  const far = new Float32Array(M);
  for (let step = 0; step < Math.round(5 / DT); step++) {
    // how far each bird is from the birds that the falcon itself set
    // rolling, wherever the flock has gone since
    const first = [0, 0, 0];
    let firsts = 0;
    for (let i = 0; i < M; i++) {
      if (began[i] < 0 || began[i] >= 0.1) continue;
      firsts++;
      for (let k = 0; k < 3; k++) first[k] += f[i * WORDS + k];
    }
    for (let i = 0; i < M; i++) {
      if (began[i] >= 0 || firsts === 0) continue;
      far[i] = Math.hypot(...[0, 1, 2].map(
        (k) => f[i * WORDS + k] - first[k] / firsts));
    }
    x.step(DT);
    f = now();
    for (let i = 0; i < M; i++) {
      if (began[i] < 0 && f[i * WORDS + 12] <= 0.03) began[i] = step * DT;
    }
  }
  let alarmed = 0;
  for (let i = 0; i < M; i++) if (f[i * WORDS + 11] > 0.05) alarmed++;
  // the wave's speed: how far from those first birds a roll begins,
  // by when, of the birds that rolled because a neighbour did
  let n = 0, st = 0, sd = 0, stt = 0, std = 0;
  for (let i = 0; i < M; i++) {
    if (began[i] < 0.1) continue;
    const d = far[i];
    n++; st += began[i]; sd += d;
    stt += began[i] * began[i]; std += began[i] * d;
  }
  const wave = (n * std - st * sd) / (n * stt - st * st);
  const rolled = began.filter((b) => b >= 0).length / M;
  if (say) console.log(`and a falcon over a flock of ${M}:`);
  want('the part of the flock that rolled', rolled, 0.7, 1.0,
       'a wave crosses the flock');
  want('the part that was alarmed', alarmed / M, 0.7, 1.0,
       'alarm spreads to the neighbours');
  want('the wave\'s speed, m/s', wave, 3.0, 26.0,
       '13.4, from 3.66 to 25.24');
}

if (x.flight) {
  if (say) {
    for (const n of [128, 384]) {
      for (const scale of [0.8, 1.2]) {
        const r = spacingTrial(model, n, scale);
        console.log(n, 'birds at initial spacing ×' + scale,
                    'mean nearest (m), fraction under 0.38 m,',
                    'partners retained over 1 s:',
                    round(r.spacing), round(r.close), round(r.retained));
      }
    }
  }
  const radius = flightChecks(x);
  if (say) console.log('30° turn at 10 m/s, radius (m):', round(radius));
  for (const pass of ['rear', 'flank', 'above']) {
    const r = attackPass(model, pass);
    if (!(r.level && r.dives && r.diveHeight < r.levelHeight)) {
      failed.push(pass + ' pass failed to produce distinct flight paths');
    }
    if (say) console.log(pass, r.level, 'level and', r.dives, 'diving turns;',
                         'mean height changes relative to sham (m)',
                         round(r.levelHeight), round(r.diveHeight));
  }
}

if (failed.length) {
  console.error(`FAIL flock checks:\n  ${failed.join('\n  ')}`);
  process.exit(1);
}
if (!say) {
  console.log('flock checks passed for ordinary flight, pairwise alignment, '
              + 'controlled turns and falcon alarm waves');
}
