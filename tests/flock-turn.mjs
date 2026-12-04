// A matched pair of flights, one with a brief turn at a lateral tip.
// The unforced replay supplies each bird's ordinary acceleration at
// exactly the same time. Only followers count toward a response.
const WORDS = 16;
const RAD = Math.PI / 180;

function median(values) {
  const a = values.sort((x, y) => x - y);
  const mid = a.length >> 1;
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

function distance(f, i, j) {
  const a = i * WORDS, b = j * WORDS;
  return Math.hypot(f[a] - f[b], f[a + 1] - f[b + 1], f[a + 2] - f[b + 2]);
}

function initiators(f, flock, sign) {
  let vx = 0, vz = 0;
  for (const i of flock) {
    vx += f[i * WORDS + 4];
    vz += f[i * WORDS + 6];
  }
  const side = i => sign * (vx * f[i * WORDS + 2] - vz * f[i * WORDS]);
  const edge = [...flock].sort((a, b) => side(b) - side(a))
    .slice(0, Math.ceil(flock.length / 10));
  const centre = [0, 1, 2].map(k => median(edge.map(i => f[i * WORDS + k])));
  const offset = i => Math.hypot(...centre.map((v, k) => v - f[i * WORDS + k]));
  for (const tip of edge.sort((a, b) => offset(a) - offset(b))) {
    const near = flock.filter(i => distance(f, i, tip) <= 2.5);
    if (near.length >= 5) {
      near.sort((a, b) => distance(f, a, tip) - distance(f, b, tip));
      return near.slice(0, 5);
    }
  }
  throw new Error('turn experiment needs five adjacent birds at the edge');
}

export function settled(module, n, steps, dt) {
  const sim = new WebAssembly.Instance(module, {}).exports;
  sim.begin(n);
  for (let k = 0; k < steps; k++) sim.step(dt);
  return sim;
}

// Project dv/dt perpendicular to the velocity at the midpoint of the
// step. Keep the three components so a dive or opposite turn cannot
// match a leftward pulse just because its magnitude looks similar.
function radial(before, after, j, dt) {
  const v = [0, 1, 2].map(k => (before[j + k] + after[j + k]) / 2);
  const a = [0, 1, 2].map(k => (after[j + k] - before[j + k]) / dt);
  const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const along = dot(a, v) / dot(v, v);
  return a.map((val, k) => val - v[k] * along);
}

// Normalized, mean-subtracted vector correlation (Attanasi et al. 2014,
// Methods). The known leader pulse is zero-padded across the observation
// window. The denominator is fixed across delays.
export function pulseResponse(trace, pulse, dt) {
  const frames = trace.length / 3;
  const centered = (a, b) => {
    let dot = 0;
    for (let k = 0; k < 3; k++) {
      let sa = 0, sb = 0;
      for (let j = k; j < a.length; j += 3) sa += a[j];
      for (let j = k; j < b.length; j += 3) sb += b[j];
      dot += sa * sb / frames;
    }
    return dot;
  };
  const energy = a => a.reduce((s, v) => s + v * v, 0) - centered(a, a);
  const norm = Math.sqrt(Math.max(0, energy(trace))
                         * Math.max(0, energy(pulse)));
  let best = -Infinity, lag = 0;
  for (let start = 0; start <= trace.length - pulse.length; start += 3) {
    let dot = 0;
    for (let j = 0; j < pulse.length; j++) dot += trace[start + j] * pulse[j];
    if (dot > best) {
      best = dot;
      lag = start;
    }
  }
  let peak = 0;
  for (let j = lag; j < lag + pulse.length; j += 3) {
    peak = Math.max(peak, Math.hypot(trace[j], trace[j + 1], trace[j + 2]));
  }
  const overlap = norm ? (best - centered(trace, pulse)) / norm : 0;
  return { lag: dt * lag / 3, overlap, peak };
}

function fit(points) {
  const mean = k => points.reduce((s, p) => s + p[k], 0) / points.length;
  const mx = mean(0), my = mean(1);
  let xx = 0, xy = 0, yy = 0;
  for (const [x, y] of points) {
    xx += (x - mx) ** 2;
    xy += (x - mx) * (y - my);
    yy += (y - my) ** 2;
  }
  return { slope: xy / xx, correlation: xy / Math.sqrt(xx * yy) };
}

// Attanasi et al., Figure 2. Use early to intermediate arrivals before
// the front runs into the opposite boundary.
export function rankSpeed(arrivals, leaders, density) {
  const through = arrivals.slice(0, Math.floor(0.6 * arrivals.length));
  if (new Set(through.map(r => r.lag)).size < 4) return null;
  const wave = fit(through.map((r, i) =>
    [r.lag, Math.cbrt((leaders + i + 1) / density)]));
  return wave.correlation >= Math.sqrt(0.7) ? wave.slope : null;
}

export function turnExperiment(module, initial, warmSteps, flock, degrees, dt) {
  const n = initial.length / WORDS, sign = Math.sign(degrees) || 1;
  const leaders = initiators(initial, flock, sign);
  const state = sim =>
    new Float32Array(sim.memory.buffer, sim.birds(), initial.length);
  const replay = () => {
    // Warm both clocks to the snapshot time. This also works with modules
    // built before this test was introduced.
    const sim = settled(module, n, warmSteps, dt);
    state(sim).set(initial);
    return sim;
  };
  const forced = replay(), control = replay();
  const steps = Math.round(2 / dt), ramp = Math.round(0.5 / dt);
  const release = Math.round(1.2 / dt);
  const traces = Array.from({ length: n }, () => new Float64Array(3 * steps));
  const peakAngles = new Float64Array(n), pulse = new Float64Array(3 * ramp);
  for (let step = 0; step < steps; step++) {
    // The CPU harness ping-pongs the bird buffers, so the previous
    // velocities remain readable until the next step.
    const prev = state(forced), prevControl = state(control);
    forced.step(dt);
    control.step(dt);
    const f = state(forced), sham = state(control);
    if (step < release && degrees !== 0) {
      const u = Math.min(1, (step + 1) / ramp);
      const angle = degrees * RAD * (1 - Math.cos(Math.PI * u)) / 2;
      for (const i of leaders) {
        const j = i * WORDS + 4;
        const speed = Math.hypot(f[j], f[j + 2]);
        const heading = Math.atan2(sham[j + 2], sham[j]) + angle;
        f[j] = speed * Math.cos(heading);
        f[j + 2] = speed * Math.sin(heading);
      }
    }
    for (const i of flock) {
      const j = i * WORDS + 4;
      const angle = Math.atan2(sham[j] * f[j + 2] - sham[j + 2] * f[j],
                               sham[j] * f[j] + sham[j + 2] * f[j + 2]);
      peakAngles[i] = Math.max(peakAngles[i], sign * angle);
      const a = radial(prev, f, j, dt), b = radial(prevControl, sham, j, dt);
      for (let k = 0; k < 3; k++) traces[i][3 * step + k] = a[k] - b[k];
    }
  }
  for (const i of leaders) {
    for (let j = 0; j < pulse.length; j++) {
      pulse[j] += traces[i][j] / leaders.length;
    }
  }

  const followers = flock.filter(i => !leaders.includes(i));
  const turned = followers.filter(i => peakAngles[i] > 12 * RAD).length
    / followers.length;
  const arrivals = [];
  for (const i of followers) {
    // A weak relay can carry the pulse without completing a 12° turn.
    if (peakAngles[i] < 2 * RAD) continue;
    const r = pulseResponse(traces[i], pulse, dt);
    if (r.overlap >= 0.5) {
      arrivals.push({ ...r, distance: distance(initial, leaders[0], i) });
    }
  }
  arrivals.sort((a, b) => a.lag - b.lag);
  const coherent = arrivals.length / followers.length;
  const q = Math.floor(arrivals.length / 4);
  const peaks = group => median(group.map(r => r.peak));
  const retained = q >= 2
    ? peaks(arrivals.slice(-q)) / peaks(arrivals.slice(0, q)) : null;

  // A rank curve has a positive slope even for randomly ordered birds.
  // Require a majority response, outward progress, distinct arrival times
  // and a linear early/intermediate front before reporting a flock speed.
  let speed = null;
  const outward = arrivals.map(r => [r.lag, r.distance]);
  if (coherent >= 0.5 && fit(outward).correlation >= 0.5) {
    // Local density from the seventh-neighbour sphere, a proxy for the
    // field estimate from the flock's volume.
    const density = median(flock.map(i => {
      const radii = flock.filter(j => j !== i).map(j => distance(initial, i, j))
        .sort((a, b) => a - b);
      return 6 / ((4 * Math.PI / 3) * radii[6] ** 3);
    }));
    speed = rankSpeed(arrivals, leaders.length, density);
  }
  return { turned, coherent, retained, speed };
}
