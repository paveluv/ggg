// Compare the generated loops against unbounded integer iteration.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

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
const { exports } = new WebAssembly.Instance(module, {
  trace: { visit32: visit, visit64: visit }
})

assert.equal(exports.nested(2, 1), 256)
assert.equal(exports.nested(2, -1), 0)

for (const width of [32, 64]) {
  const walk = exports['walk' + width]
  const cast = width === 32 ? Number : BigInt
  let cases = 0, traps = 0, breaks = 0
  function check(a, b, s, at) {
    cases++
    actual = []
    stop = at
    const run = () => walk(cast(a), cast(b), cast(s))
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

  const min = -(1n << BigInt(width - 1)), max = -min - 1n
  const edge = [min, min+1n, min+2n, -2n, -1n, 0n, 1n, 2n, max-2n, max-1n, max]
  for (const a of edge)
    for (const b of edge)
      for (const s of edge)
        for (const at of [0, 2, 63]) check(a, b, s, at)

  console.log({ width, cases, traps, breaks })
}
