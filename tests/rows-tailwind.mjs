// node tests/rows-tailwind.mjs [compiler.wasm]
import assert from 'node:assert/strict';
import { build, cleanup, instantiate } from './checked-build.mjs';

// The former runtime initializer, in order of kind. In this isolated
// module these are also the only functions assigned slots, starting at 1.
const rows = [
  ['dart', 17, 16, 2, 100, 1],
  ['ace', 17, 16, 4, 300, 1],
  ['wasp', 12, 12, 2, 150, 1],
  ['tail', 18, 18, 3, 250, 1],
  ['spinner', 20, 20, 10, 600, 2],
  ['chopper', 22, 22, 14, 700, 2],
  ['heavy', 36, 26, 30, 1000, 2],
  ['supply', 30, 20, 12, 300, 2],
  ['mine', 14, 14, 3, 100, 1],
  ['rocket', 9, 12, 2, 50, 1],
  ['gun', 17, 17, 150, 1500, 2],
  ['fortress', 104, 40, 700, 8000, 3],
  ['airship', 120, 40, 1400, 10000, 3],
  ['warden', 130, 34, 1800, 12000, 3],
];

try {
  // Swapping two functions in the table could give the same bytes
  // but draw the wrong thing. Check the named kind and callback too.
  const names = rows.map(([n], i) =>
    `[(${i + 1}) (values kind-${n} (function flier draw-${n}))]`);
  const e = instantiate(build(`
(func (named [k i32]) -> (i32 i32)
  (case k ${names.join('\n')} [else (values 0 0)]))
(expose "named" named)
(func (read [k i32]) -> (i32 i32 f32 f32 f32 i32 i32)
  (let ([b (breed-of k)])
    (values (i32 b) (breed.draw b) (breed.wide b) (breed.high b)
            (breed.hp b) (breed.worth b) (breed.big b))))
(expose "read" read)`, undefined, `
  (import (games tailwind kinds) (games tailwind fliers)
          (games tailwind machines))`));
  const [base] = e.read(0);
  const bytes = Buffer.alloc(24 * (1 + rows.length));
  assert.deepEqual(e.read(0), [base, 0, 0, 0, 0, 0, 0]);
  rows.forEach(([, w, h, hp, worth, big], i) => {
    const k = i + 1, p = 24 * k;
    assert.deepEqual(e.named(k), [k, k]);
    assert.deepEqual(e.read(k), [base + p, k, w, h, hp, worth, big]);
    bytes.writeInt32LE(k, p);
    bytes.writeFloatLE(w, p + 4);
    bytes.writeFloatLE(h, p + 8);
    bytes.writeFloatLE(hp, p + 12);
    bytes.writeInt32LE(worth, p + 16);
    bytes.writeInt32LE(big, p + 20);
  });
  assert.deepEqual(Buffer.from(e.memory.buffer, base, bytes.length), bytes);
  console.log('Tailwind matches all 360 bytes, 90 fields and 14 callbacks');
} finally {
  cleanup();
}
