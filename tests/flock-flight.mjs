// Controlled tests of the same neighbour selection and lift used by the GPU.
import assert from 'node:assert/strict';
const dt = 1 / 60;
const state = (x, n) => new Float32Array(x.memory.buffer, x.birds(), n * 16);

export function flightChecks(x) {
  // Reverse proximity order, tie distances, rear blind cone, an isolated
  // bird, and more than the old GPU limit of 32 birds in the same cell.
  const n = 48;
  x.begin(n);
  let f = state(x, n);
  for (let i = 0; i < n; i++) {
    const j = i * 16;
    f.set([1 + (n - i) / 32, 1, 1 + i % 3 / 4, 0, 10, 0, 0], j);
  }
  f.set([1, 1, 1]);
  f.set([0.98, 1, 1], 16);
  f.set([1.5, 1, 1.25], 32);
  f.set([1.5, 1, 0.75], 48);
  f.set([10, 1, 1], (n - 1) * 16);
  const expected = [];
  for (let i = 0; i < n; i++) {
    const k = i * 16, near = [];
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const d = [0, 1, 2].map(a => f[j * 16 + a] - f[k + a]);
      const r = Math.hypot(...d);
      if (r < 3) near.push({ j, r, visible: d[0] > -0.951 * r });
    }
    near.sort((a, b) => a.r - b.r || a.j - b.j);
    const social = near.filter(b => b.visible).slice(0, 7).map(b => b.j);
    expected.push(near[0]?.j ?? -1, ...social, ...Array(7 - social.length)
      .fill(-1));
  }
  x.step(dt);
  const found = new Int32Array(x.memory.buffer, x.neighbours(), 8 * n);
  assert.deepEqual([...found], expected, 'ranked partners and closest body');

  // A bird that is behind can cause avoidance, but its alarm is unseen.
  x.begin(2);
  f = state(x, 2);
  f.set([0, 0, 0, 0, 10, 0, 0]);
  f.set([-0.5, 0, 0, 0, 10, 0, 0], 16);
  f[16 + 11] = 1;
  f[16 + 12] = 0.2;
  x.step(dt);
  assert.equal(state(x, 2)[11], 0);
  assert.ok(state(x, 2)[12] > 1);

  // The measured heading change gives the radius independently of the
  // bank controller. Zero bank and opposite signs exercise the axes.
  const bank = Math.PI / 6, lateral = 9.81 * Math.tan(bank);
  let radius;
  for (const sign of [-1, 0, 1]) {
    x.begin(1);
    f = state(x, 1);
    f.set([0, 0, 0, sign * bank, 10, 0, 0]);
    for (let t = 0; t < 60; t++) x.flight(sign * lateral, 0, dt);
    assert.ok(Math.abs(f[1]) < 0.01, 'coordinated turn holds altitude');
    assert.ok(Math.abs(Math.hypot(f[4], f[5], f[6]) - 10) < 0.01);
    const yaw = Math.atan2(f[6], f[4]);
    if (sign === 0) assert.ok(Math.abs(yaw) < 1e-5);
    else {
      radius = sign * 10 / yaw;
      assert.ok(Math.abs(radius - 100 / lateral) < 0.05, 'banked turn radius');
    }
  }
  f.set([0, 0, 0, 0, 10, 0, 0]);
  x.flight(lateral, 0, dt);
  assert.ok(f[3] > 0 && f[3] < bank && f[1] < 0, 'finite roll-in loses lift');
  f.set([0, 0, 0, 0, 0, 10, 0]);
  for (let t = 0; t < 30; t++) x.flight(0, 0, dt);
  assert.ok(Math.hypot(f[4], f[6]) > 0.1, 'recover a vertical heading');
  return radius;
}

// Measure actual trajectories half a second after first escape onset,
// relative to a matched unforced flock. A mode is counted only once.
export function attackPass(module, where) {
  const n = 192;
  const start = () => {
    const x = new WebAssembly.Instance(module).exports;
    x.begin(n);
    for (let t = 0; t < 4 * 60; t++) x.step(dt);
    return x;
  };
  const x = start(), control = start(), f = state(x, n);
  const centre = [0, 0, 0], v = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      centre[k] += f[16 * i + k] / n;
      v[k] += f[16 * i + 4 + k] / n;
    }
  }
  const h = Math.hypot(v[0], v[2]), hx = v[0] / h, hz = v[2] / h;
  const outward = where === 'above' ? [0, 1, 0]
    : where === 'rear' ? [-hx, 0, -hz] : [-hz, 0, hx];
  x.hawk(...centre.map((c, k) => c + 21 * outward[k]),
         ...v.map((vel, k) => vel - 18 * outward[k]), 1.25);
  const onset = new Int32Array(n).fill(-1), modes = new Int32Array(n);
  const dy = [[], []];
  for (let t = 0; t < 4 * 60; t++) {
    x.step(dt);
    control.step(dt);
    const f = state(x, n), c = state(control, n);
    for (let i = 0; i < n; i++) {
      const j = i * 16;
      if (onset[i] < 0 && f[j + 12] === 0) {
        onset[i] = t;
        modes[i] = Math.abs(f[j + 14]);
      }
      if (onset[i] >= 0 && t === onset[i] + 30) {
        dy[modes[i] - 1].push(f[j + 1] - c[j + 1]);
      }
      if (t === 4 * 60 - 1) assert.equal(f[j + 14], 0, 'escape recovers');
    }
  }
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  return { level: dy[0].length, dives: dy[1].length,
           levelHeight: mean(dy[0]), diveHeight: mean(dy[1]) };
}

// Vary initial spacing independently of bird count. Follow the same
// individuals and their actual social partners one second apart.
export function spacingTrial(module, n, scale) {
  const x = new WebAssembly.Instance(module).exports;
  x.begin(n);
  const f = state(x, n);
  const centre = [0, 1, 2].map(k => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += f[16 * i + k];
    return sum / n;
  });
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      const j = 16 * i + k;
      f[j] = centre[k] + scale * (f[j] - centre[k]);
    }
  }
  for (let t = 0; t < 14 * 60; t++) x.step(dt);
  const ids = new Int32Array(x.memory.buffer, x.neighbours(), 8 * n);
  const previous = ids.slice();
  for (let t = 0; t < 60; t++) x.step(dt);
  const now = state(x, n);
  let kept = 0, available = 0, spacing = 0, near = 0;
  for (let i = 0; i < n; i++) {
    const start = 8 * i;
    const was = previous.subarray(start + 1, start + 8);
    for (const j of was) {
      if (j < 0) continue;
      available++;
      if (ids.subarray(start + 1, start + 8).includes(j)) kept++;
    }
    let closest = Infinity;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const a = 16 * i, b = 16 * j;
      closest = Math.min(closest, Math.hypot(now[a] - now[b],
        now[a + 1] - now[b + 1], now[a + 2] - now[b + 2]));
    }
    spacing += closest / n;
    if (closest < 0.38) near++;
  }
  return { spacing, close: near / n, retained: kept / available };
}
