# The Mandelbrot film, by hand

What `tools/mandel-film.js` types at the console, to paste into a
console in a browser and see that it does there what the film shows.

```bash
./build all
python3 -m http.server 8417
```

Then open `http://localhost:8417/host/web/?app=console`.

Paste a block at the prompt and press Return: a paste goes in as it
is, its lines and all, and nothing runs until Return. Each block is one
statement, in the order the film has them. After each is what the
console should answer.

## 1. The function, on the CPU

```scheme
(const cap 200)
```

`defined cap`

```scheme
(func (escape [cr f32] [ci f32]) -> i32
  (let ([zr 0.0] [zi 0.0] [n 0])
    (while (and (< n cap) (<= (+ (* zr zr) (* zi zi)) 4.0))
      (let ([r (+ (- (* zr zr) (* zi zi)) cr)])
        (set! zi (+ (* 2.0 (* zr zi)) ci)) (set! zr r))
      (inc! n)) n))
```

`defined escape`, and no note: it can run on the CPU and in a shader.

```scheme
(escape 1.0 1.0)
```

`2`

```scheme
(escape -0.5 0.5)
```

`200`

## 2. A buffer of the GPU's, and a shader that fills it

```scheme
(shader-memory counts)
```

`defined counts`

```scheme
(i32.load counts 0)
```

Refused: `what is run here is run on the CPU, and this goes to counts,
a shader's memory`

```scheme
(func (mandel [x i32] [y i32] [with f32x4])
  (i32.store counts (shl (+ x (* y (i32 (lane with 3)))) 2)
    (escape (+ (lane with 0) (* (lane with 2) (f32 x)))
      (+ (lane with 1) (* (lane with 2) (f32 y))))))
```

`defined mandel`, then
`shader-only: mandel (goes to counts, a shader's memory)`

```scheme
(shader mandel-counts mandel)
```

`defined mandel-counts`, then
`the shader mandel-counts is written, with escape, mandel`. The panel
on the right now says `in mandel-counts` after `mandel`.

## 3. A paint, and the two with each frame

```scheme
(func (view [p f32x2] [with f32x4]) -> f32x4
  (let ([at (* p (lane with 1))]
      [n (i32.load counts (shl (+ (i32 (lane at 0))
              (* (i32 (lane at 1)) (i32 (lane with 0)))) 2))]
      [t (sqrt (/ (f32 n) (f32 cap)))] [u (- 1.0 t)])
    (if (>= n cap) (f32x4 0.0 0.0 0.0 1.0)
      (f32x4 (* 9.0 (* u (* t (* t t)))) (* 15.0 (* (* u u) (* t t)))
        (* 8.5 (* (* u (* u u)) t)) 1.0))))
```

`defined view`, then
`shader-only: view (goes to counts, a shader's memory)`

```scheme
(var cells i32 0)
```

```scheme
(var span f32 3.4)
```

```scheme
(impl (app-draw [w f32] [h f32])
  (when (= cells 0) (set! cells (gpu-buffer (* 4096 4096)))
    (gpu-bind counts cells))
  (let ([across (* w gfx-scale)] [down (* h gfx-scale)]
      [step (/ span (* w gfx-scale))])
    (gpu-compute mandel-counts (i32 across) (i32 down)
      (- -1.7864402 (* step (* 0.2 across)))
      (* step (* -0.5 down)) step across)
    (fill-box 0.0 0.0 w h (shaded view across gfx-scale 0.0 0.0))))
```

`implemented app-draw`, a `cpu-only: app-draw` note with its causes a
line each, and `the shader rec-shader is rewritten, with view`. The set
is in the pane at the top right: black inside, blue to yellow outside.

The view is `span` wide in the plane, and is drawn about one point of
the set's needle, -1.7864402, which is a fifth of the way across the
pane whatever `span` is.

## 4. A change to the shader that computes

The film brings `escape` back with Up, eleven times, goes back eleven
words with Control-Left, and types `-` before `2.0`. Or paste it:

```scheme
(func (escape [cr f32] [ci f32]) -> i32
  (let ([zr 0.0] [zi 0.0] [n 0])
    (while (and (< n cap) (<= (+ (* zr zr) (* zi zi)) 4.0))
      (let ([r (+ (- (* zr zr) (* zi zi)) cr)])
        (set! zi (+ (* -2.0 (* zr zi)) ci)) (set! zr r))
      (inc! n)) n))
```

`redefined escape`, then
`the shader mandel-counts is rewritten, with escape, mandel`. The
picture is another set at once, one with three corners.

```scheme
(escape -0.5 0.5)
```

`4`, where it was `200`: the prompt has the same function.

Then back, which the rest needs: the film presses Up twice,
Control-Left eleven times, and Delete. Or paste it:

```scheme
(func (escape [cr f32] [ci f32]) -> i32
  (let ([zr 0.0] [zi 0.0] [n 0])
    (while (and (< n cap) (<= (+ (* zr zr) (* zi zi)) 4.0))
      (let ([r (+ (- (* zr zr) (* zi zi)) cr)])
        (set! zi (+ (* 2.0 (* zr zi)) ci)) (set! zr r))
      (inc! n)) n))
```

`redefined escape`, the shader rewritten, and the first set is back.

## 5. A change to the paint

The film brings `view` back with Up, seven times, goes back nine words
with Control-Left, deletes `8.5` and types `0.5`. Or paste it:

```scheme
(func (view [p f32x2] [with f32x4]) -> f32x4
  (let ([at (* p (lane with 1))]
      [n (i32.load counts (shl (+ (i32 (lane at 0))
              (* (i32 (lane at 1)) (i32 (lane with 0)))) 2))]
      [t (sqrt (/ (f32 n) (f32 cap)))] [u (- 1.0 t)])
    (if (>= n cap) (f32x4 0.0 0.0 0.0 1.0)
      (f32x4 (* 9.0 (* u (* t (* t t)))) (* 15.0 (* (* u u) (* t t)))
        (* 0.5 (* (* u (* u u)) t)) 1.0))))
```

`redefined view`, its `shader-only` note again, then
`the shader rec-shader is rewritten, with view`. The blue is gone from
the picture at once.

## 6. A constant of both

```scheme
(const cap 30)
```

`redefined cap`, `recompiled: escape, view`, and both shaders
rewritten. The set's edge is coarse.

```scheme
(const cap 900)
```

The same answer, and the edge is fine. The film makes this one of the
last: Up, Left, Backspace twice, `900`. The view is darker, since a
color is by how much of `cap` a point took; and it is what the zoom
needs.

## 7. Closer with each frame, and out again

```scheme
(var pace f32 0.99)
```

```scheme
(impl (app-frame [t f64])
  (when (< span 0.0012) (set! pace 1.01))
  (when (> span 3.4) (set! pace 0.99))
  (set! span (* span pace)))
```

`implemented app-frame`, then a `cpu-only: app-frame` note. The view
draws in along the needle, a hundredth closer with each frame. After
some 400 frames a small copy of the whole set fills the pane as the
set did; after 400 more a copy that the copy has does, and there the
view turns and comes out the same way, round and round.

It turns there for two reasons. A shader's floats are of 32 bits, and
a little further in they no longer tell one pixel from the next. And
each copy takes three times the steps to draw as the one before: the
second is drawn with 900 as the whole set is with 100. With `cap` at
30 or 400 the zoom only makes what is there bigger.

To hold it where it is:

```scheme
(impl (app-frame [t f64]) (nop))
```

`reimplemented app-frame`. And `(set! span 3.4)` is the whole set
again.
