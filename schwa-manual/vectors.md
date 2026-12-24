# Vectors

Vectors of 128 bits, their operators and their instructions.

`f32x4 i32x4 i8x16 i16x8 i64x2 f64x2` are 128 bits read as lanes;
`f32x2 f32x3 i32x2 i32x3` are the first lanes of four (the rest is not
said). `v128` is a vector whose lanes aren't said, and fits any.

```scheme
(let ([p (f32x3 1.0 2.0 3.0)]           ; lane by lane
      [q (f32x4 p 1.0)]                 ; parts: also (f32x4 xy zw)
      [s (* p 0.5)]                     ; a number is every lane
      [k (i32x3 p)]                     ; floats to whole numbers
      [m (< p (f32x3 2.0))])            ; a mask, i32x3: all ones or 0
  (lane p 1)                            ; a number
  (lanes q 2 0 1)                       ; a vector of those lanes
  (lanes (f64x2 a b) 1 0)               ; both of two lanes: swapped
  (v128.bitselect p (f32x3 0.0) m)      ; p where m, else 0: no jump
  (v128.any_true m) (i32x4.all_true m) (i32x4.bitmask m)
  (i32x4 (v128 p)))                     ; the same bits, other lanes
```

Operators work on vectors as on numbers (`+ - * / min max abs sqrt
floor`, compares, `bit-and`, `shl` by one count), and so does `clamp` of
`ggg/math`, `(min (max x lo) hi)` of any type that those two take:
`(clamp c 0.0 1.0)` of an `f32x3` too; a `lo` above `hi` gives `hi`, as
a GPU's clamp does. `(f32x4.load p)` / `(set! (f32x4.load p) v)` read
and write four floats; `(rows body 6000 x y vx)` of `ggg/base.schwa`
lays floats out in rows: `(body-x i)` is the float of number i, and
`(body-x4 j)` the four from number 4 j on, both to read and to `set!`.

Every SIMD instruction is there by its own name, a lane's number first
where it takes one, and an offset before that where it reads memory:
`(i32x4.extract_lane 2 v)`, `(v128.load32_lane offset=8 0 p v)`. Its
operands take any vector, as its bits are. What it leaves has the
lanes that its name begins with: `(i16x8.add_sat_s a b)` an `i16x8`,
`(f64x2.convert_low_i32x4_s v)` an `f64x2`; a compare of floats its
mask, `f32x4.lt` an `i32x4`. Of the `v128.` ones, `and or xor not
andnot bitselect` keep their first operand's lanes, the loads leave a
`v128`, `any_true` an `i32`. What the operators don't say, by what it
does:

| Does | Instructions (`_s` and `_u` where both are) |
|---|---|
| ints to floats | `f32x4.convert_i32x4`, `f64x2.convert_low_i32x4` |
| floats to ints | `i32x4.trunc_sat_f32x4`, `i32x4.trunc_sat_f64x2_*_zero` |
| floats | `f64x2.promote_low_f32x4`, `f32x4.demote_f64x2_zero`, |
| | `ceil floor trunc nearest`, `pmin pmax` |
| wider | `extend_low_* extend_high_*`, `extmul_low_* extmul_high_*`, |
| | `extadd_pairwise_*`, `i32x4.dot_i16x8_s` |
| narrower | `i8x16.narrow_i16x8`, `i16x8.narrow_i32x4`: by saturating |
| saturating | `add_sat sub_sat` of i8x16 and i16x8, `i16x8.q15mulr_sat_s` |
| ints | `avgr_u`, `min_u max_u`, `i8x16.popcnt` |
| lanes | `i8x16.swizzle` by a vector, `i8x16.shuffle` by 16 constants |
| masks | `all_true`, `bitmask` (each lane's top bit), `v128.any_true` |
| memory | `v128.load8x8 load16x4 load32x2` (widening), `load8_splat` |
| | `.. load64_splat`, `load32_zero load64_zero`, `load8_lane` .. |
| | `load64_lane`, `store8_lane .. store64_lane` |

`min` and `max` of float vectors are seven and eight instructions in V8.
`pmin` and `pmax` are one each, where a NaN and -0 don't matter
([fast-cpu.md](fast-cpu.md)).

`_low` is of lanes 0 and 1 of four: lanes 2 and 3 as doubles are
`(f64x2.convert_low_i32x4_s (lanes v 2 3 2 3))`, one shuffle more.
`relaxed_` ones are there too, and aren't in Safari.
