// tests/flock.mjs - the flock of apps/starlings, measured: the model's own
// functions run on the CPU for a small flock (tests/flock.schwa), and
// what they give is held to what was measured of starlings in the
// field and in the films (apps/starlings/model.md).
//
//   node tests/flock.mjs out/flock.wasm [--say]
//
// The field's numbers are from Ballerini et al. 2008 (ten flocks over
// Rome: how far a bird's nearest neighbour is, the flocks' shapes and
// how they lie), Cavagna et al. 2010 (how alike the birds' headings
// are), Attanasi et al. 2014 (how fast a turn goes through a flock,
// and that it loses nothing on the way) and Hemelrijk et al. 2015 (a
// quick roll that fades from bird to bird). --say prints what was
// measured.

import { readFileSync } from 'node:fs';

const say = process.argv.includes('--say');
const file = process.argv.slice(2).find((a) => !a.startsWith('--'))
  ?? 'out/flock.wasm';
const x = new WebAssembly.Instance(
  new WebAssembly.Module(readFileSync(file)), {}).exports;

const DT = 1 / 60;
const WORDS = 16;                       // a bird: four vectors
const TIME = 3, BANK = 7, TO_X = 8, TO_Z = 9, ROLL = 10;
const DIP = 13, FULL = 15;              // a descent: its time, how full
let N = 0;
const birds = () => new Float32Array(x.memory.buffer, x.birds(), N * WORDS);
const run = (seconds, each) => {
  for (let k = 0; k < Math.round(seconds / DT); k++) {
    x.step(DT);
    each?.((k + 1) * DT);
  }
};
const median = (a) => [...a].sort((p, q) => p - q)[a.length >> 1];
const round = (n, places = 3) => Number(n.toFixed(places));

const failed = [];
function want(what, got, least, most, field) {
  const line = `${what}: ${round(got)} (${least} to ${most}` +
    (field ? `; ${field})` : ')');
  if (say) console.log(`  ${line}`);
  if (!(got >= least && got <= most)) failed.push(line);
}

// The three ways that a flock is thinnest and widest along, with how
// far it reaches along each: of a symmetric 3 by 3, by turning away
// its off-diagonal parts in turn.
function axes(c) {
  const a = c.map((row) => [...row]);
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 30; sweep++) {
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(a[p][q]) < 1e-12) continue;
      const t = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
      const co = Math.cos(t), si = Math.sin(t);
      for (const m of [a, v]) {
        for (let k = 0; k < 3; k++) {
          const kp = m[k][p], kq = m[k][q];
          m[k][p] = co * kp - si * kq;
          m[k][q] = si * kp + co * kq;
        }
      }
      for (let k = 0; k < 3; k++) {
        const pk = a[p][k], qk = a[q][k];
        a[p][k] = co * pk - si * qk;
        a[q][k] = si * pk + co * qk;
      }
    }
  }
  return [0, 1, 2].sort((i, j) => a[i][i] - a[j][j]).map((i) => ({
    // a slab's whole size one way is the root of twelve times its
    // spread that way
    size: Math.sqrt(12 * Math.max(0, a[i][i])),
    way: [v[0][i], v[1][i], v[2][i]],
  }));
}

// What a flock is, all at once: how much of it is one body (birds
// within 3 m of one another being of one part), how far a bird's
// nearest neighbour is, how alike the headings are, the speed, and the
// slab that the birds are in.
function measure() {
  const b = birds();
  const parent = Int32Array.from({ length: N }, (_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  };
  let nearest = 0;
  for (let i = 0; i < N; i++) {
    let best = 1e9;
    for (let j = 0; j < N; j++) {
      if (j === i) continue;
      const dx = b[j * WORDS] - b[i * WORDS];
      const dy = b[j * WORDS + 1] - b[i * WORDS + 1];
      const dz = b[j * WORDS + 2] - b[i * WORDS + 2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < best) best = d2;
      if (d2 < 9 && j > i) {
        const p = find(i), q = find(j);
        if (p !== q) parent[p] = q;
      }
    }
    nearest += Math.sqrt(best);
  }
  const size = new Int32Array(N);
  for (let i = 0; i < N; i++) size[find(i)]++;
  const h = [0, 0, 0], c = [0, 0, 0];
  let speed = 0, lowest = 1e9;
  for (let i = 0; i < N; i++) {
    const v = b.subarray(i * WORDS + 4, i * WORDS + 7);
    const s = Math.hypot(v[0], v[1], v[2]);
    speed += s;
    for (let k = 0; k < 3; k++) {
      h[k] += v[k] / s;
      c[k] += b[i * WORDS + k];
    }
    lowest = Math.min(lowest, b[i * WORDS + 1]);
  }
  for (let k = 0; k < 3; k++) c[k] /= N;
  const spread = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < N; i++) {
    for (let p = 0; p < 3; p++) {
      for (let q = 0; q < 3; q++) {
        spread[p][q] +=
          (b[i * WORDS + p] - c[p]) * (b[i * WORDS + q] - c[q]) / N;
      }
    }
  }
  const [thin, mid, long] = axes(spread);
  return {
    one: Math.max(...size) / N, nearest: nearest / N,
    alike: Math.hypot(...h) / N, speed: speed / N, lowest, middle: c,
    going: h.map((k) => k / N),
    thick: thin.size, wide: mid.size, long: long.size,
    thinUp: Math.abs(thin.way[1]),
  };
}

// How many of the birds have another within 0.3 m.
function crowding() {
  const b = birds();
  let close = 0;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      if (j === i) continue;
      const dx = b[j * WORDS] - b[i * WORDS];
      const dy = b[j * WORDS + 1] - b[i * WORDS + 1];
      const dz = b[j * WORDS + 2] - b[i * WORDS + 2];
      if (dx * dx + dy * dy + dz * dz < 0.09) { close++; break; }
    }
  }
  return close / N;
}

// ---- a flock of a thousand, for a minute
N = 1024;
x.begin(N);
const calm = [];
run(60, (t) => {
  if (t > 9.99 && Math.abs(t / 5 - Math.round(t / 5)) < 1e-3) {
    calm.push(measure());
  }
});
if (say) console.log('a flock of', N, 'over a minute:');
want('least of it that is one body', Math.min(...calm.map((m) => m.one)),
  0.99, 1, 'the films: one formation');
want('nearest neighbour, m', median(calm.map((m) => m.nearest)), 0.7, 1.5,
  'field 0.68 to 1.51');
want('headings alike', median(calm.map((m) => m.alike)), 0.93, 1,
  'field 0.96 +- 0.03');
want('headings alike at the least, in a turn',
  Math.min(...calm.map((m) => m.alike)), 0.6, 1);
want('speed, m/s', median(calm.map((m) => m.speed)), 8.5, 11.5,
  'field 9 to 12');
want('the thin way is along gravity', median(calm.map((m) => m.thinUp)),
  0.85, 1, 'field 0.93');
want('as wide as thick, times', median(calm.map((m) => m.wide / m.thick)),
  1.3, 6, 'field 2.8');
want('as long as thick, times', median(calm.map((m) => m.long / m.thick)),
  1.8, 12, 'field 5.6');
want('thick, m', median(calm.map((m) => m.thick)), 4, 14,
  'field 5 to 19 for as many');
want('the lowest bird over the water, m',
  Math.min(...calm.map((m) => m.lowest)) + 60, 3.5, 60);

// ---- twice as many, head-on at the roost's edge, as they begin: a
// turn begun in two places is one turn, and the flock one body after
N = 2048;
x.begin(N);
run(14);
if (say) console.log('a flock of', N, 'through its first turn:');
want('of it that is one body', measure().one, 0.99, 1);

// ---- one bird: level flight, its speed, a turn
// The height that birds keep to where the roost's middle is, at first:
// as apps/starlings/model.schwa has it.
const kept = -28 + 22 * 0.4 * Math.sin(2.1);
const lone = (vx) => {
  N = 1;
  x.count(1);
  x.put(0, 0, kept, 0, vx, 0, 0);
  x.roost(1e6);
};
lone(10);
run(3);
if (say) console.log('one bird:');
{
  const b = birds();
  want('level for 3 s: its speed, m/s', Math.hypot(b[4], b[5], b[6]),
    9.7, 10.3);
  want('and the height it lost, m', kept - b[1], -1.5, 1.5);
}
lone(14);
run(4);
want('from 14 m/s, 4 s on, m/s', Math.hypot(...birds().subarray(4, 7)),
  9.5, 11);
lone(10);
x.turn(0, -1, 0, 0.7);                  // round to the way it came from
{
  let most = 0, rate = 0, over = -1;
  let before = Math.atan2(birds()[6], birds()[4]);
  run(8, (t) => {
    const b = birds();
    most = Math.max(most, Math.abs(b[BANK]));
    const now = Math.atan2(b[6], b[4]);
    let turned = now - before;
    if (turned > Math.PI) turned -= 2 * Math.PI;
    if (turned < -Math.PI) turned += 2 * Math.PI;
    before = now;
    // what turns it is its lift, tilted: by its speed squared, and
    // not made more for the turn
    if (Math.abs(t - 1.5) < 1e-3) {
      rate = Math.abs(turned) / DT /
        (Math.hypot(b[4], b[5], b[6]) / 100 * 9.81 * Math.sin(b[BANK]));
    }
    if (over < 0 && t > 0.5 && b[TIME] === 0) over = t;
  });
  const b = birds();
  want('a turn rolled 0.7: its bank at the most, rad', most, 0.6, 0.8);
  want('its rate, of what its lift gives, tilted so', rate, 0.9, 1.1);
  want('round to its heading, off by, degrees',
    Math.abs(Math.atan2(b[6], -b[4])) * 180 / Math.PI, 0, 15);
  want('over after, s', over, 2.5, 6);
  want('level again, rad', Math.abs(b[BANK]), 0, 0.1);
}

// ---- a line of birds, 99 m of them, flying side by side: what one
// at its end begins is taken up along it
function line() {
  N = 720;
  x.count(N);
  for (let i = 0; i < N; i++) {
    x.put(i, 1.1 * Math.floor(i / 8), kept + 1.1 * (i & 1),
      1.1 * ((i >> 1) & 3), 0, 0, 10);
  }
  x.roost(1e6);
  return Float32Array.from({ length: N }, (_, i) => 1.1 * Math.floor(i / 8));
}
function relayed(seconds) {
  const began = new Float32Array(N).fill(-1);
  run(seconds, (t) => {
    const b = birds();
    for (let i = 0; i < N; i++) {
      if (began[i] < 0 && b[i * WORDS + TIME] > 0) began[i] = t;
    }
  });
  return began;
}
{
  const along = line();
  x.turn(0, 1, 0, -0.7);                // a quarter round, to its left
  const began = relayed(9);
  const b = birds();
  const speeds = [];
  let took = 0, off = 0, rolled = 0;
  for (let i = 0; i < N; i++) {
    if (began[i] >= 0) took++;
    if (along[i] > 15 && began[i] > 0) speeds.push(along[i] / began[i]);
    const way = Math.atan2(b[i * WORDS + 6], b[i * WORDS + 4]);
    if (Math.abs(way) * 180 / Math.PI < 20) off++;
    if (Math.abs(b[i * WORDS + ROLL] + 0.7) < 1e-4) rolled++;
  }
  if (say) console.log('a turn begun at the end of a line of', N, 'birds:');
  want('of them that took it up', took / N, 1, 1, 'field: all');
  want('it goes along the line at, m/s', median(speeds), 12, 35,
    'field 20 to 40');
  want('with the roll it began with, of them', rolled / N, 1, 1,
    'field: nothing is lost');
  want('round to the heading within 20 degrees, of them', off / N, 0.95, 1);
}
{
  const along = line();
  x.roll(0, 1);                         // a quick roll, there and back
  const began = relayed(7);
  const b = birds();
  let far = 0, near = 0, nearRoll = 0, farRoll = 0, nearN = 0, farN = 0;
  for (let i = 0; i < N; i++) {
    if (began[i] < 0) continue;
    far = Math.max(far, along[i]);
    const roll = Math.abs(b[i * WORDS + ROLL]);
    if (along[i] < 10) { nearRoll += roll; nearN++; near++; }
    if (along[i] > 25) { farRoll += roll; farN++; }
  }
  if (say) console.log('a quick roll begun at its end:');
  want('how far along it is taken up, m', far, 20, 95,
    'field: it fades');
  want('its roll 25 m on and farther, of its roll within 10 m',
    farN ? (farRoll / farN) / (nearRoll / nearN) : 0, 0.02, 0.7);
  want('birds still in a roll at the end',
    Array.from({ length: N }, (_, i) => b[i * WORDS + TIME])
      .filter((t) => t !== 0).length, 0, 0);
}
{
  // a descent to the reeds: begun by the bird at the line's end, which
  // is over the reed bed, it is taken up along the line less and less
  // full, and the birds that take it up go down, the fuller the farther
  const along = line();
  const before = birds().slice();
  x.dip(0);
  const full = new Float32Array(N);
  run(5, () => {
    const b = birds();
    for (let i = 0; i < N; i++) {
      if (b[i * WORDS + DIP] > 0) {
        full[i] = Math.max(full[i], b[i * WORDS + FULL]);
      }
    }
  });
  const b = birds();
  let far = 0;
  const fell = { near: [], far: [] }, at20 = [];
  for (let i = 0; i < N; i++) {
    const lost = before[i * WORDS + 1] - b[i * WORDS + 1];
    if (full[i] > 0) far = Math.max(far, along[i]);
    if (along[i] < 8) fell.near.push(lost);
    if (along[i] > 70) fell.far.push(lost);
    if (Math.abs(along[i] - 20) < 1.2) at20.push(full[i]);
  }
  if (say) console.log('a descent begun at its end:');
  want('how far along it is taken up, m', far, 22, 45, 'it fades');
  want('how full it is 20 m on, of 1', median(at20), 0.3, 0.65);
  want('the birds within 8 m of its start go down by, m',
    median(fell.near), 8, 30);
  want('and those 70 m on and farther, m', median(fell.far), -6, 6);
  run(4);
  want('birds still in a descent 9 s after',
    Array.from({ length: N }, (_, i) => birds()[i * WORDS + DIP])
      .filter((t) => t > 0).length, 0, 0);
}

// ---- a falcon through a flock
N = 1024;
x.begin(N);
run(15);
// sent when no bird is at a manoeuvre, so that the flock flies straight
// as the falcon comes
for (let k = 0; k < 1200; k++) {
  const b = birds();
  let busy = 0;
  for (let i = 0; i < N; i++) if (b[i * WORDS + TIME] !== 0) busy++;
  if (!busy) break;
  x.step(DT);
}
{
  const at = measure();
  const side = [at.going[2], 0, -at.going[0]];
  const long = Math.hypot(...side) || 1;
  const from = at.middle.map((m, k) => m - 60 * side[k] / long);
  x.hawk(from[0] + 10 * at.going[0] * 2, from[1] + 6, from[2] +
    10 * at.going[2] * 2, 30 * side[0] / long + 10 * at.going[0], -3,
  30 * side[2] / long + 10 * at.going[2], 6);
  let rolls = 0, crowded = 0, step = 0;
  run(3.5, () => {
    const b = birds();
    let quick = 0;
    for (let i = 0; i < N; i++) {
      if (b[i * WORDS + TIME] !== 0 && b[i * WORDS + TO_X] === 0 &&
          b[i * WORDS + TO_Z] === 0) quick++;
    }
    rolls = Math.max(rolls, quick);
    if (step++ % 6 === 0) crowded = Math.max(crowded, crowding());
  });
  run(12);
  if (say) console.log('a falcon through a flock of', N, ':');
  want('birds in a quick roll at once', rolls, 5, N);
  want('of them with another within 0.3 m, at the most', crowded, 0, 0.03,
    'field: none within 0.2 m');
  want('one body 12 s after, of it', measure().one, 0.9, 1);
}

// ---- a falcon that stays in the flock, as one that hunts does: sent
// again every half second from where the flock's middle is. The birds
// near it are not to pack together, which a stronger pull to their
// neighbours in fright once had them do, in knots of eight.
{
  let crowded = 0;
  for (let k = 0; k < 16; k++) {
    const at = measure();
    const round = 0.9 * k;
    x.hawk(at.middle[0] + 8 * Math.cos(round), at.middle[1] + 2,
      at.middle[2] + 8 * Math.sin(round), 10 * at.going[0] -
      7 * Math.sin(round), 0, 10 * at.going[2] + 7 * Math.cos(round), 1);
    run(0.5);
    crowded = Math.max(crowded, crowding());
  }
  if (say) console.log('a falcon that stays in it for 8 s:');
  want('of them with another within 0.3 m, at the most', crowded, 0, 0.05,
    'field: none within 0.2 m');
  want('nearest neighbour, m', measure().nearest, 0.7, 1.5,
    'field 0.68 to 1.51');
  // a falcon in its midst parts a flock, as falcons do; the parts keep
  // near, and the largest is most of it
  run(15);
  want('the largest part 15 s after, of it', measure().one, 0.5, 1);
}

// ---- in a wind: gusts of 0.06 N and the air that moves with them, as
// the app begins with
N = 1024;
x.begin(N);
x.wind(0.06);
{
  const windy = [];
  run(40, (t) => {
    if (t > 9.99 && Math.abs(t / 5 - Math.round(t / 5)) < 1e-3) {
      windy.push(measure());
    }
  });
  if (say) console.log('a flock of', N, 'in a wind:');
  want('of it that is one body, on the average',
    windy.reduce((sum, m) => sum + m.one, 0) / windy.length, 0.95, 1);
  want('nearest neighbour, m', median(windy.map((m) => m.nearest)), 0.7, 1.5,
    'field 0.68 to 1.51');
  want('headings alike', median(windy.map((m) => m.alike)), 0.85, 1);
}

// ---- the air that moves: a bird is carried by it. With gusts of 0.1 N
// the air goes 2 m/s ten metres over the water, across the lake (z),
// and a fifth faster where this bird flies, 40 m over it
{
  const flown = (wind) => {
    lone(10);
    x.wind(wind);
    run(6);
    return birds()[2];
  };
  const still = flown(0), carried = flown(0.1);
  if (say) console.log('one bird, in air that moves:');
  want('carried across the lake in 6 s, m', carried - still, 9, 19,
    'the air itself: 14.3');
}

// ---- no floor: birds that turn when they are low over the water, as
// the lowest of a thick flock do, sink as banked birds do and are not
// set down on one height, as on a floor: each keeps clear of the water
// by a height of its own. 512 of them, from 4 to 13 m over it, flying
// on and 3 m/s down, each in a turn
{
  N = 512;
  x.count(N);
  let seed = 12345;
  const some = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32;
  for (let i = 0; i < N; i++) {
    x.put(i, 200 + 1.2 * (i & 7) + 0.4 * some(),
      -56 + 1.2 * ((i >> 3) & 7) + 0.6 * some(),
      1.2 * (i >> 6) + 0.4 * some(), 0, -3, 10);
  }
  x.roost(1e6);
  for (let i = 0; i < N; i++) x.turn(i, 1, 0, -0.7);
  let layer = 0, least = 1e9;
  run(5, (t) => {
    if (t < 1) return;
    const b = birds();
    let lowest = 1e9, beside = 0;
    for (let i = 0; i < N; i++) lowest = Math.min(lowest, b[i * WORDS + 1]);
    for (let i = 0; i < N; i++) {
      if (b[i * WORDS + 1] < lowest + 0.25) beside++;
    }
    layer = Math.max(layer, beside / N);
    least = Math.min(least, lowest);
  });
  if (say) console.log(N, 'birds that turn low over the water:');
  want('within 0.25 m of the lowest bird\'s height, at the most, of them',
    layer, 0, 0.04, 'no floor');
  want('the lowest bird over the water, m', least + 60, 1, 8);
}

// ---- to roost: the birds that are to go make for the reed bed, go
// down into it and sit there; the others fly on
N = 512;
x.begin(N);
run(10);
x.stays(N / 2);
run(18);
{
  const b = birds();
  let sits = 0, flies = 0;
  for (let i = 0; i < N; i++) {
    const y = b[i * WORDS + 1];
    if (i >= N / 2 && y < -59) sits++;
    if (i < N / 2 && y > -57) flies++;
  }
  if (say) console.log('half of a flock of', N, 'sent to roost:');
  want('of them, in the reeds 18 s on', sits / (N / 2), 0.9, 1,
    'they go down en masse');
  want('of the others, in the air', flies / (N / 2), 1, 1);
}

if (failed.length) {
  console.log('FAIL the flock is not what was measured of starlings:');
  for (const line of failed) console.log(`  ${line}`);
  process.exit(1);
}
if (!say) {
  console.log('flock checks passed: one body, its spacing, order and slab, ' +
    'a bird\'s flight, a turn, a roll and a descent passed along, a ' +
    'falcon, a wind, no floor over the water, and going to roost');
}
