// Compare the generated loops against unbounded integer iteration.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

let actual = []
let stop
const action = index => index === stop ? 2 : index % 3 === 1 ? 1 : 0
function visit(i) {
  assert.ok(actual.length <= 64, 'extra visit')
  actual.push(BigInt(i))
  return action(actual.length - 1)
}

const bytes = readFileSync(process.argv[2])
// Leave headroom for names and the two visitor functions. A second
// body per loop would make this module larger than 30 KB.
assert.ok(bytes.length < 2048, 'nested for duplicated its body')
const module = new WebAssembly.Module(bytes)
const imports = {
  trace: { visit32: visit, visit64: visit }
}
const { exports } = new WebAssembly.Instance(module, imports)

assert.equal(exports.nested(2, 1), 256)
assert.equal(exports.nested(2, -1), 0)

function edges(width) {
  const min = -(1n << BigInt(width - 1)), max = -min - 1n
  return [min, min+1n, min+2n, -2n, -1n, 0n, 1n, 2n, max-2n, max-1n, max]
}

// A known step selects a different lowering. Exercise both a literal
// and a typed constant, using the same visitor and integer model.
let source = '(module (out strides))\n'
const fixed = []
for (const width of [32, 64]) {
  const t = 'i' + width, visit = 'visit' + width
  source += `(host-func (${visit} [i ${t}]) -> i32 "trace" "${visit}")\n`
  for (const s of edges(width).filter(Boolean)) {
    for (const step of [s, `(${t} ${s})`]) {
      const name = 'step' + fixed.length
      fixed.push({ width, s, name })
      source += `(func (${name} [a ${t}] [b ${t}]) -> i32
  (let ([kept 0])
    (for (i a b ${step})
      (case (${visit} i)
        [(1) (continue)]
        [(2) (break)]
        [else (inc! kept)]))
    kept))
(expose "${name}" ${name})
`
    }
  }
}
writeFileSync('out/strides.schwa', source)
const options = { stdio: ['ignore', 'pipe', 'inherit'] }
execFileSync(process.execPath, ['tools/run.mjs', 'out/schwac.wasm',
             'out/strides.schwa', 'out/strides.wasm'], options)
execFileSync('scheme', ['--script', 'meta/build.ss', 'out/strides.schwa',
             'strides-chez'], options)
const code = readFileSync('out/strides.wasm')
assert.deepEqual(code, readFileSync('out/strides-chez.wasm'))
const strides = new WebAssembly.Instance(new WebAssembly.Module(code), imports)

for (const width of [32, 64]) {
  const walk = exports['walk' + width]
  const cast = width === 32 ? Number : BigInt
  let cases = 0, traps = 0, breaks = 0
  function check(a, b, s, at, loop = walk) {
    cases++
    actual = []
    stop = at
    const run = () => loop(cast(a), cast(b), cast(s))
    if (s === 0n) {
      assert.throws(run, WebAssembly.RuntimeError)
      assert.deepEqual(actual, [])
      traps++
      return
    }
    let kept = 0
    const expected = []
    for (let i = a; s > 0n ? i < b : i > b; i += s) {
      expected.push(i)
      const result = action(expected.length - 1)
      if (result === 2) {
        breaks++
        break
      }
      if (result === 0) kept++
    }
    const label = [width, a, b, s, at].join(' ')
    assert.equal(run(), kept, label)
    assert.deepEqual(actual, expected, label)
  }

  for (let a = -16n; a < 16n; a++)
    for (let b = -16n; b < 16n; b++)
      for (let s = -16n; s < 16n; s++) check(a, b, s, -1)

  const edge = edges(width)
  for (const a of edge)
    for (const b of edge)
      for (const s of edge)
        for (const at of [0, 2, 63]) check(a, b, s, at)

  console.log({ width, cases, traps, breaks })
  cases = 0
  for (const { width: w, s, name } of fixed) {
    if (w !== width) continue
    for (const a of edge)
      for (const b of edge) check(a, b, s, 63, strides.exports[name])
  }
  console.log({ width, constantSteps: cases })
}
