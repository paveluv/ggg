// tests/sky.mjs - the sky of apps/starlings, held to its sums: the
// functions of apps/starlings/sky.schwa run on the CPU the long way
// (tests/sky.schwa), against the same worked out in C with twice the
// digits (apps/starlings/sky.c, whose `out/sky ref` printed the
// numbers below) and against what can be said of them outright.
//
//   node tests/sky.mjs out/sky.wasm [--say]
//
// The air is Bruneton and Neyret's (2008), and the sums are made as
// Hillaire (2020) makes them. Lengths are kilometres; light is counted
// against a sun of 1 in each color above the air.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const say = process.argv.includes('--say');
const file = process.argv.slice(2).find((a) => !a.startsWith('--'))
  ?? 'out/sky.wasm';
const x = new WebAssembly.Instance(
  new WebAssembly.Module(readFileSync(file)), {}).exports;
const three = (at) => [...new Float32Array(x.memory.buffer, at, 3)];
const two = (at) => [...new Float32Array(x.memory.buffer, at, 2)];
const near = (a, b, part, least, what) => {
  for (let c = 0; c < a.length; c++) {
    assert.ok(Math.abs(a[c] - b[c]) <= part * Math.abs(b[c]) + least,
              `${what}: ${a.map((v) => v.toPrecision(5))} where C has ` +
              `${b.map((v) => v.toPrecision(5))}`);
  }
};

const RG = 6360, TOP = 100, RAD = Math.PI / 180;

// The ways through the air: how far to its top and to the ground, and
// the height and the sun's height after going a way, against the
// circles' own geometry in doubles.
for (const [h, mu] of [[0.002, 1], [0.002, 0], [0.002, 0.03], [5, -0.02],
                       [50, -0.1], [99, 1], [20, 0.7]]) {
  const r = RG + h, rt = RG + TOP;
  const top = -r * mu + Math.sqrt(r * r * (mu * mu - 1) + rt * rt);
  assert.ok(Math.abs(x.top(h, mu) - top) < 2e-4 * top + 2e-3,
            `to the top from ${h}, ${mu}: ${x.top(h, mu)}, ${top}`);
  const under = r * r * (mu * mu - 1) + RG * RG;
  const ground = mu < 0 && under >= 0 ? -r * mu - Math.sqrt(under) : -1;
  assert.ok(Math.abs(x.ground(h, mu) - ground) < 2e-4 * Math.abs(ground) + 2e-3,
            `to the ground from ${h}, ${mu}: ${x.ground(h, mu)}, ${ground}`);
  for (const t of [0.5, 30, 400]) {
    const r1 = Math.sqrt(r * r + 2 * r * mu * t + t * t);
    if (r1 < RG) continue;
    assert.ok(Math.abs(x.height(h, mu, t) - (r1 - RG)) < 2e-3,
              `the height ${t} on from ${h}, ${mu}`);
    const mus = 0.3, nu = 0.5;
    assert.ok(Math.abs(x.sun(h, mu, mus, nu, t) - (r * mus + t * nu) / r1)
              < 1e-5, `the sun's height ${t} on from ${h}, ${mu}`);
  }
}
// A way that just clears the ground from 2 m up, and one that does not.
assert.equal(x.ground(0.002, -0.0007), -1);
assert.ok(x.ground(0.002, -0.001) > 0);

// What air takes: at the ground, Rayleigh's and the dust's; high up,
// ozone's and little else.
near(three(x.takes(0)), [5.802e-3 + 8.396e-3, 13.558e-3 + 8.396e-3,
                         33.1e-3 + 8.396e-3], 1e-4, 0, 'taken at the ground');
near(three(x.takes(25)), [5.802e-3 * Math.exp(-25 / 8) + 0.650e-3,
                          13.558e-3 * Math.exp(-25 / 8) + 1.881e-3,
                          33.1e-3 * Math.exp(-25 / 8) + 0.085e-3],
     1e-3, 1e-8, 'taken 25 km up');

// What is left of light on its way out of the air, by the long way
// here in forty steps and there in two hundred.
const THINS = [
  [0.002, 1, 0.936007, 0.863622, 0.758850],
  [0.002, 0.3, 0.804675, 0.618288, 0.402974],
  [0.002, 0.02, 0.202509, 0.037690, 0.001248],
  [1, 1, 0.946433, 0.879614, 0.787202],
  [1, 0.3, 0.834714, 0.656864, 0.454799],
  [1, 0.02, 0.285714, 0.062914, 0.003242],
  [9, 1, 0.975483, 0.938541, 0.916461],
  [9, 0.3, 0.921880, 0.812440, 0.750368],
  [9, 0.02, 0.606967, 0.287938, 0.127327],
  [9, -0.05, 0.028761, 0.000663, 0.000000],
  [30, 1, 0.996748, 0.991220, 0.993512],
  [30, 0.3, 0.989280, 0.971234, 0.978787],
  [30, 0.02, 0.914318, 0.782893, 0.855202],
  [30, -0.05, 0.555854, 0.203587, 0.315065],
  [70, 1, 0.999993, 0.999983, 0.999959],
  [70, 0.3, 0.999976, 0.999945, 0.999865],
  [70, 0.02, 0.999826, 0.999594, 0.999010],
  [70, -0.05, 0.998686, 0.996932, 0.992526],
];
let worst = 0;
for (const [h, mu, ...c] of THINS) {
  const t = three(x.thins(h, mu));
  near(t, c, 0.01, 2e-3, `left of light from ${h} km along ${mu}`);
  for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(t[k] - c[k]));
}
if (say) console.log(`left of light: off by ${worst.toFixed(5)} at the most`);

// A place of the table is the height and the way that it is for.
for (const [h, mu] of [[0.002, 1], [0.002, 0.01], [3, 0.2], [40, -0.08],
                       [80, 0.5]]) {
  const [px, py] = two(x.place(h, mu));
  assert.ok(px >= 0 && px <= 1 && py >= 0 && py <= 1);
  const [h1, mu1] = two(x.of(px, py));
  assert.ok(Math.abs(h1 - h) < 2e-3 * h + 2e-3 && Math.abs(mu1 - mu) < 2e-3,
            `the table's place for ${h}, ${mu} is for ${h1}, ${mu1}`);
}

// The sun's light: what the air leaves of it; half of it when half
// the disc is over the ground's edge; none behind the ground.
near(three(x.sunlight(0.002, 0.3)), THINS[1].slice(2), 0.01, 2e-3,
     'sunlight with the sun 17 degrees up');
const edge = -Math.sqrt(0.002 * (2 * RG + 0.002)) / (RG + 0.002);
const whole = three(x.sunlight(0.002, edge + 0.00465));
const half = three(x.sunlight(0.002, edge));
assert.ok(Math.abs(half[0] / three(x.thins(0.002, edge))[0] - 0.5) < 0.01);
assert.ok(whole[0] > half[0] && half[0] > 0);
assert.deepEqual(three(x.sunlight(0.002, edge - 0.005)), [0, 0, 0]);

// Of what is scattered, all goes some way: each law sums to 1 over
// every way there is.
for (const [name, law] of [['air', x.air], ['dust', x.dust]]) {
  let sum = 0;
  const n = 20000;
  for (let i = 0; i < n; i++) {
    sum += law(-1 + 2 * (i + 0.5) / n) * 2 / n * 2 * Math.PI;
  }
  assert.ok(Math.abs(sum - 1) < 2e-3, `${name} scatters ${sum} of 1`);
}
// and dust sends a hundred times as much on as back
assert.ok(x.dust(1) > 100 * x.dust(-1));

// What air scatters again, the long way here and there.
const AGAIN = [
  [0.002, 0.8, 0.018797, 0.024108, 0.033908],
  [0.002, 0.1, 0.005582, 0.006664, 0.007752],
  [0.002, -0.05, 0.000409, 0.000223, 0.000288],
  [4, 0.8, 0.018261, 0.024659, 0.041595],
  [4, 0.1, 0.005966, 0.008069, 0.012841],
  [4, -0.05, 0.000477, 0.000287, 0.000481],
  [20, 0.8, 0.017020, 0.021168, 0.032823],
  [20, 0.1, 0.005797, 0.007691, 0.014055],
  [20, -0.05, 0.000637, 0.000406, 0.000860],
];
for (const [h, mus, ...c] of AGAIN) {
  near(three(x.again(h, mus)), c, 0.04, 2e-6,
       `scattered again ${h} km up, the sun ${mus}`);
}

// The sky itself: the light along a way from the eye, for the sun at
// four heights; straight up, toward the sun and away from it, and to
// the side. By the sun's height, the way's height and how far round
// from the sun, in degrees.
const SKY = [
  [40, 90, 0, 0.00476712, 0.0103437, 0.0248721],
  [40, 20, 0, 0.023944, 0.0397431, 0.072397],
  [40, 2, 0, 0.0627496, 0.0842175, 0.0933421],
  [40, 2, 180, 0.0509119, 0.073934, 0.0861041],
  [40, 45, 90, 0.0057114, 0.0124962, 0.0298231],
  [8, 90, 0, 0.00265554, 0.00483303, 0.0101421],
  [8, 20, 0, 0.0286103, 0.0305661, 0.0379614],
  [8, 2, 0, 0.251705, 0.156555, 0.0673048],
  [8, 2, 180, 0.045555, 0.0464851, 0.0313273],
  [8, 45, 90, 0.00366281, 0.00657236, 0.013277],
  [1, 90, 0, 0.00156186, 0.00174387, 0.00297059],
  [1, 20, 0, 0.01037, 0.00828205, 0.00952335],
  [1, 2, 0, 0.137648, 0.0358746, 0.00527467],
  [1, 2, 180, 0.0194833, 0.0073464, 0.00262289],
  [1, 45, 90, 0.00216925, 0.00237227, 0.00383645],
  [-3, 90, 0, 0.000234636, 0.00016121, 0.000344513],
  [-3, 20, 0, 0.00138563, 0.000903112, 0.0013859],
  [-3, 2, 0, 0.00657814, 0.00205501, 0.000572319],
  [-3, 2, 180, 0.000142083, 0.000122301, 0.000231804],
  [-3, 45, 90, 0.000322657, 0.000215525, 0.000438855],
];
let off = 0;
for (const [sun, up, round, ...c] of SKY) {
  const mus = Math.sin(sun * RAD), mu = Math.sin(up * RAD);
  const nu = mu * mus
    + Math.cos(up * RAD) * Math.cos(sun * RAD) * Math.cos(round * RAD);
  const l = three(x.light(0.002, mu, mus, nu));
  near(l, c, 0.05, 3e-6,
       `the sky ${up} up and ${round} round, the sun ${sun} up`);
  for (let k = 0; k < 3; k++) {
    off = Math.max(off, Math.abs(l[k] - c[k]) / (c[k] + 1e-5));
  }
  // and the same by the way and the sun's way, as a shader asks it
  const d = [Math.cos(up * RAD) * Math.cos(round * RAD), mu,
             Math.cos(up * RAD) * Math.sin(round * RAD)];
  near(three(x.look(...d, Math.cos(sun * RAD), mus, 0)), l, 2e-3, 1e-7,
       `the sky by its way, ${up} up and ${round} round`);
}
if (say) console.log(`the sky: off by ${(100 * off).toFixed(1)}% at the most`);

// What is known of a sky without measuring it: blue overhead with the
// sun up, more red than blue toward a low sun, and at dusk a hundredth
// as bright overhead as in the day.
const zenith = (sun) => three(x.light(0.002, 1, Math.sin(sun * RAD),
                                      Math.sin(sun * RAD)));
assert.ok(zenith(40)[2] > 3 * zenith(40)[0]);
const low = SKY[7];
assert.ok(low[3] > 3 * low[5]);
assert.ok(zenith(-3)[1] < zenith(40)[1] / 30);

console.log('sky checks passed: the ways through the air, what it takes ' +
            'and leaves of light, what it scatters once and again, and ' +
            'the sky by the sun\'s height');
