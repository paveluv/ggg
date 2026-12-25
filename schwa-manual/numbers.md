# Numbers

Numbers as text, and the elementary functions of f64s. In the examples
`t` is a text, made by `(text-of who)` ([memory.md](memory.md)).

`ggg/decimal` writes numbers as text and reads them back, and
`ggg/math` has the elementary functions of f64s, which give the same
bits on every engine. Neither costs an app a byte until it calls them.

```scheme
(text-fixed! t 9.96 1)                  ; "10.0": decimals, 0 to 17
(text-figures! t 0.00125 2)             ; "0.0013": digits that count
(text-fixed! t 0.125 2)                 ; "0.12": a half to the even one
(text-shortest! t 0.1)                  ; "0.1": the fewest that read back
(text-clock! t 187.4 1)                 ; "3:07.4"; from an hour 1:02:05
(string-of (str (fixed-string db 1)) " dB")   ; strings of the frame
(shortest-string x)                     ; also figures-, clock-string
(let ([(x end) (read-number at limit)]) ...)  ; end = at: no number
```

- **Written as rounded exactly**, from the double's own value, a half
  to the even digit, as C's `printf`, Python and `read-number` do:
  0.125 to "0.12", 0.375 to "0.38", 2.5 to "2", and a clock's 62.5 s
  to "1:02". Only what is exactly a half is a half: 1.005, a little
  less, is "1.00", and 2.675 "2.67". JavaScript's `toFixed` and
  `toPrecision` differ only there: they round a half away from 0.
  What rounds to 0 has no sign; `nan`, `inf`, `-inf`. From 10^19 up,
  and with figures below a millionth, with an exponent: `1.5e21`,
  `2.5e-9`. `tests/numbers.mjs` holds the writers to the number
  worked out exactly, and that working out, a half away, to
  `toFixed` and `toPrecision`.
- **Shortest**: the fewest digits that `read-number` (or `Number`)
  reads back as the same f64, and of those the nearest, a half to the
  even one: as JavaScript's `String` writes a number, plain from 1e-7
  to below 1e21 and with an exponent past that (`1e21`, `5e-324`, no
  plus), and -0 as `-0`. Exact: in whole numbers of 128 bits (the high
  half of a product by `mul-high-u64`) where x is m 2^e of e from -86
  to -1, some 60 ns; else in limbs, Burger and Dybvig's way, up to
  1 µs at the ends of the f64s. 58,000 numbers in `tests/numbers.mjs`
  are written as `String` writes them and read back.
- **Read** is a sign, digits with a point, an exponent (`-2.5e3`,
  `.5`, `1E+21`), to the nearest f64 and a half to the even one, of
  however many digits, as `Number` reads: 17 figures written are read
  back the same. `read-int` reads an i64. `skip-blanks` and `word-end`
  walk a line. Each returns where it stopped.
- **Of f64s**, the type in the name: `sin-f64`, `cos-f64`,
  `sin-cos-f64` (both, the bits of each alone, for 40 to 75% of the
  time of the two), `tan-f64`, `asin-f64`, `acos-f64`, `atan-f64`,
  `atan2-f64`, `exp-f64`, `ln-f64`, `log2-f64`, `log10-f64`,
  `pow-f64`. Of adds, multiplies, divides, square roots and bits only,
  each rounded as WebAssembly says, so every engine gives the same
  bits, and so does a native build (`-ffp-contract=off`;
  `tests/same-bits.schwa`). Written from their definitions, by a
  textbook's ways (the library's section "in f64" says which), and
  every constant, polynomial and table worked out by
  `tools/math-fits.ss`, which writes `ggg/math-fits.schwa`; an angle
  of any size is brought near 0 exactly (Payne and Hanek's, by whole
  numbers). Within an ulp of the exact value: the worst
  `tools/ulps.mjs` found over 20,000 to 40,000 numbers each, against
  values worked out exactly (`tests/elementary.ss`), is sin 0.77, cos
  0.72, tan 0.58, asin 0.73, acos 0.70, atan 0.52, atan2 0.55 (V8's
  1.38), exp 0.57, ln, log2 and log10 0.50 (V8's log10 1.55), pow 0.52
  (V8's 0.50); 96 to 99.97% rounded right. `tests/elementary.schwa`
  holds each to its bound (0.51 to 0.8) at values kept in
  `tests/elementary-values.schwa`. C's edges: 1 to any power is 1, and
  so is -1 to an endless one, where JavaScript says NaN. Of f32s,
  `ln`, `log2`, `log10`, `exp`, `pow` are the f64's rounded, and a
  GPU's own in a shader.
- **Hyperbolic**: `sinh-f64`, `cosh-f64` and `tanh-f64` are of
  `ggg/hyperbolic`, a library of its own. The worst of 60,000 numbers
  each is 0.54, 0.52 and 0.55 ulps off (V8's 1.63, 1.20 and 1.96), and
  they are of the same bits everywhere too. Each works out e^x and e^-x
  in two doubles, by `(exp-parts-f64 x)` of `ggg/math`, which gives h, l
  and e: e^x is (h + l) 2^e.
- **Random**: `(random)`, an f32 from 0 up to 1, and `(random-in lo
  hi)`; `(random-normal)`, an f64 of the normal distribution, of a mean
  of 0 and a deviation of 1: `(+ mean (* deviation (random-normal)))`.
  `(rng-seed! 7)` plays the same numbers again, the same bits on every
  engine.
- **What is no number** has no name, and nor has the endless: `(const
  nan (/ 0.0 0.0))` and `(const endless (/ 1.0 0.0))` make them, and a
  `data` takes `(/ 0.0 0.0)` as it takes any number. `(!= x x)` is
  whether x is none: nothing is equal to it, itself neither.
- **How fast**, ns a call of a million random numbers, by Node and
  natively: sin or cos of angles up to 1000 7.9 and 6.3 (4.6 and 3.6
  of angles in order), `sin-cos-f64` 6.4 and 6.9, `tan-f64` 11.5 and
  10.6, `asin-f64` 8.3 and 6.5, `atan2-f64` 11.9 and 8.1, `exp-f64`
  3.9 and 2.3, `ln-f64` 4.1 and 3.4, `pow-f64` 12.2 and 10.3; of
  angles past 2^24, 30 and 24. Against fdlibm's ways, which they
  replaced: `pow-f64` some 3 times as fast, `atan2-f64` 1.6 to 2
  times, small angles natively 2.2 times; slower only natively, tan of
  far angles 1.17 times and `acos-f64` 1.05.
- **Two lanes**: `exp-f64x2` and `sin-cos-f64x2`, each lane as the
  f64 one gives it, to the bit, by the same polynomial; a lane that
  needs the rare way (a far angle, exp near the ends) has both done
  one at a time. `exp-f64x2` is 2.4 ns a value against 3.9 by Node,
  1.6 against 2.3 natively; `sin-cos-f64x2` 8.5 a pair against 12.8
  by Node, 7.2 against 13.9 natively.
- **`fma-f64`**: a b + c rounded once, as an FMA instruction: in
  WebAssembly there is none of f64s, and `relaxed_madd` may round
  twice. Dekker's product and Knuth's sum where they are exact (a b
  from 2^-960 to 2^960, c no more), 4.2 ns against 0.6 for `(+ (* a b)
  c)`, 3.5 as `(inline fma-f64 a b c)`; else whole numbers, 27 ns.
  `fma-f64x2` is 6.4 ns a pair. A native build could have the
  machine's own: C's `fma()` rounds once too, so the bits are the
  same. `mul-high-u64` is the high 64 bits of a product of u64s, 128
  bits, as wide arithmetic would give it (`WEBASSEMBLY.md`).
- **What it costs**, in bytes of a module: a writer some 2.3 KB (the
  three 2.9 KB), shortest 3.5 KB alone and 2.3 KB more with another,
  `read-number` 2.1 KB, `read-int` 0.3 KB; `sin-f64` 1.5 KB
  (`sin-cos-f64` 1.7), `tan-f64` 1.8, `atan2-f64` 1.6, `asin-f64` and
  `acos-f64` 0.6, `atan-f64` 1.1, `exp-f64` 0.9, a logarithm 2.0 (1.5
  of it a table that the three and `pow-f64` share), `pow-f64` 3.6,
  `fma-f64` 1.7, all thirteen 13.0 (fdlibm's ways took 9.2);
  `sinh-f64` 1.1, `cosh-f64` 1.0, `tanh-f64` 2.9, `random-normal` 3.6.
