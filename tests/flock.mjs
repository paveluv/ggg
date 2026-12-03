// tests/flock.mjs - the flock of apps/boids, measured: the model's own
// functions run on the CPU for a small flock (tests/flock.schwa), and
// what they give is held to what was measured of starlings in the
// field.
//
//   node tests/flock.mjs out/flock.wasm [--say]
//
// The field's numbers are from Ballerini et al. 2008 (ten flocks over
// Rome: how far a bird's nearest neighbour is, the flocks' shapes and
// how they lie), Cavagna et al. 2010 and Bialek et al. 2014 (how alike
// the birds' headings are, and their speeds), and Procaccini et al.
// 2011, by way of Hemelrijk et al. 2015 (how fast a wave of alarm
// crosses a flock). --say prints what was measured and checks nothing.

import { readFileSync } from 'node:fs';

const say = process.argv.includes('--say');
const file = process.argv[2] ?? 'out/flock.wasm';
const { exports: x } = new WebAssembly.Instance(
  new WebAssembly.Module(readFileSync(file)), {});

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
  const of = Array.from({ length: N }, (_, i) => i);
  const top = (i) => {
    while (of[i] !== i) i = of[i] = of[of[i]];
    return i;
  };
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      if (Math.hypot(f[j * WORDS] - f[i * WORDS],
                     f[j * WORDS + 1] - f[i * WORDS + 1],
                     f[j * WORDS + 2] - f[i * WORDS + 2]) < 3) {
        of[top(i)] = top(j);
      }
    }
  }
  const groups = new Map();
  for (let i = 0; i < N; i++) {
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
    nearest += best / n;
    within += count / n;
    const s = Math.hypot(f[at + 4], f[at + 5], f[at + 6]);
    speeds.push(s);
    for (let k = 0; k < 3; k++) {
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
  return {
    whole: n / N,
    nearest, within, speed, spread,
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
let climbs = 0, turns = 0;
const headings = new Float32Array(N);
for (let k = 0; k < 80; k++) {
  run(0.5);
  const f = birds();
  for (let i = 0; i < N; i++) {
    const v = [f[i * WORDS + 4], f[i * WORDS + 5], f[i * WORDS + 6]];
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
want('birds within a bird\'s reach', calm.within, 5.0, 8.5,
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

// A turn: the birds along one side of a flock turn 40 degrees
// into it and keep to that, as the few that begin a turn in the field
// do, and the rest are timed by when each has turned 12 degrees itself
// and how far it is from that side. In the field a turn crosses a
// flock at a steady 10 to 20 m/s (Attanasi et al. 2014).
{
  const M = 512;
  x.begin(M);
  for (let k = 0; k < Math.round(6 / DT); k++) x.step(DT);
  let f = new Float32Array(x.memory.buffer, x.birds(), M * WORDS);
  const mid = [0, 0, 0], going = [0, 0, 0];
  for (let i = 0; i < M; i++) {
    for (let k = 0; k < 3; k++) {
      mid[k] += f[i * WORDS + k] / M;
      going[k] += f[i * WORDS + 4 + k] / M;
    }
  }
  const side = [-going[2], 0, going[0]];
  const way = side.map((v) => v / Math.hypot(...side));
  const far = new Float32Array(M), was = new Float32Array(M);
  for (let i = 0; i < M; i++) {
    far[i] = [0, 1, 2].reduce(
      (a, k) => a + (f[i * WORDS + k] - mid[k]) * way[k], 0);
    was[i] = Math.atan2(f[i * WORDS + 6], f[i * WORDS + 4]);
  }
  // the flock's side: where all but its last few birds are, since a
  // few stray
  const edge = [...far].sort((a, b) => a - b)[Math.floor(0.97 * M)];
  const to = Math.atan2(going[2], going[0]) - 40 * Math.PI / 180;
  const leads = [];
  for (let i = 0; i < M; i++) if (far[i] >= edge - 3) leads.push(i);
  const lead = () => {
    for (const i of leads) {
      const speed = Math.hypot(f[i * WORDS + 4], f[i * WORDS + 6]);
      f[i * WORDS + 4] = speed * Math.cos(to);
      f[i * WORDS + 6] = speed * Math.sin(to);
    }
  };
  const began = new Float32Array(M).fill(-1);
  for (let step = 0; step < Math.round(3 / DT); step++) {
    lead();
    x.step(DT);
    f = new Float32Array(x.memory.buffer, x.birds(), M * WORDS);
    for (let i = 0; i < M; i++) {
      if (began[i] >= 0) continue;
      let turned = Math.atan2(f[i * WORDS + 6], f[i * WORDS + 4]) - was[i];
      turned = Math.atan2(Math.sin(turned), Math.cos(turned));
      if (Math.abs(turned) > 12 * Math.PI / 180) began[i] = (step + 1) * DT;
    }
  }
  // by how far from that side the birds are, three metres at a time,
  // and when the middle one of each such band had turned: a bird that
  // turns for a reason of its own is then no matter
  const bands = [];
  for (let i = 0; i < M; i++) {
    const d = edge - far[i];
    if (began[i] < 0 || d < 4) continue;
    (bands[Math.floor(d / 3)] ??= []).push(began[i]);
  }
  let n = 0, st = 0, sd = 0, stt = 0, std = 0;
  bands.forEach((times, k) => {
    if (times.length < 8) return;
    const t = times.sort((a, b) => a - b)[times.length >> 1];
    const d = 3 * k + 1.5;
    n++; st += t; sd += d;
    stt += t * t; std += t * d;
  });
  const turned = began.filter((b) => b >= 0).length / M;
  if (say) console.log(`a turn begun at one side of a flock of ${M}:`);
  want('the part of the flock that turned with it', turned, 0.5, 1.0,
       'a turn crosses the flock');
  want('the turn\'s speed across it, m/s',
       (n * std - st * sd) / (n * stt - st * st), 5.0, 40.0, '10 to 20');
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

if (failed.length) {
  console.error(`FAIL the flock is not as the field's:\n  ${
    failed.join('\n  ')}`);
  process.exit(1);
}
if (!say) {
  console.log('a flock of the model\'s, run on the CPU, is as starlings '
              + 'were measured: 11 things of a flock left alone, 2 of '
              + 'one that begins a turn, and 3 of one with a falcon over it');
}
