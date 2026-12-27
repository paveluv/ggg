# Text

Characters, fonts, drawing text, groups that turn and grow, and drawing
onto a texture.

Text is UTF-8: a string, a `text` of `ggg/text`, and what `draw-text`,
`draw-chars`, `text-width` and `chars-width` (`ggg/gfx`) take. A
character is a code of Unicode's, an i32.

```scheme
(buffer big font 1)                     ; a font is a static buffer
(font-init! big "sans-serif" 24.0 700)  ; again as it was: costs nothing
(draw-text x y "„Grüße“ – Straße …" ink big) ; returns where it ends
(text-width "Öl" big)                   ; logical pixels
(char-advance #xdf big)                 ; how far ß moves the pen
(char-box #xe4 big)                     ; ä's ink: left of the pen, top
                                        ; above the baseline, w, h
(font-ascent big) (font-descent big) (font-height big)
(char-at bytes n)                       ; ggg/base: a character's code,
                                        ; and how many of the n bytes
```

- **What a font has**: ASCII's printing characters, Latin-1 Supplement,
  Latin Extended-A, General Punctuation up to U+203A (spaces, dashes,
  quotes, the ellipsis, per mille, primes, ‹ ›), €, and ≠ ≡ ≢ ≣ ≤ ≥
  (U+2260 to U+2265). Bytes that are no UTF-8 (each run that begins a
  character and goes no further, as a browser reads them) are drawn as
  one stand-in, the font's U+FFFD, and as wide. The list is
  `glyph-index` in gfx.schwa: a run more is a line there and 28 bytes a
  font for each character.
- **Any other character is the stand-in, unless the module imports
  `ggg/unicode`**: then it is drawn as itself, in the font or in
  another that has it, a glyph for each character, left to right (no
  joining, reordering or marks on letters). Nothing else is asked of
  the app. Its slots are 40 bytes for each character of each font, as
  characters are first met; a module that doesn't import it has none
  of its code, as gfx's hook `glyph-past` has the stand-in for its
  body until a library above gives it another. `(unicode-glyphs)` says
  how many slots there are.
- **A glyph is drawn as it is first asked for**, drawn or measured: the
  host draws it into the atlas then, so the atlas holds what is shown.
  A font made otherwise, a new scale, or an atlas seven eighths full,
  has every glyph drawn again, as asked, from the next frame on.
- **What it costs**, in V8: printing ASCII whose glyphs are drawn is
  read by a loop with no call ([fast-cpu.md](fast-cpu.md), "No call in a
  hot loop"), 0.5 ns a character to measure and 1.5 to draw; a character
  past it is a call to `char-at` and one to `glyph-of`, some 3 ns more.
  German text is measured at 1.2 ns a character, and Chinese, with
  `ggg/unicode`, at 8.4: its slot is found by a hash.
- **Measure with the accessors**, never the font's record, whose
  layout is gfx's own. `char-box` is in logical pixels and on whole
  device pixels; a character with no ink, a space, has a box of no
  size.
- **Walk text by characters**: `(char-at p n)` is the character at p
  of n bytes, and how many it takes; a byte `(bit-and b #xc0)` = #x80
  goes on a character, and is never where one is cut.
- **A font is of one size.** One made again at another draws its
  glyphs again, so text that grows or turns is drawn in a group instead
  ("Groups", below), from the glyphs that there are: make the font as
  big as the word is to be, and begin small.

## Groups

`ggg/transform.schwa`: what gfx draws, moved, turned and sized as one.

```scheme
(with-transform (x y angle scale) ...)  ; about (x, y): radians, clockwise
(with-transform (x y angle across down) ...)  ; -1.0 across: mirrored
(with-transform (elbow-x elbow-y bend 1.0)
  (forearm)
  (with-transform (0.0 long twist 1.0)  ; the hand goes with the arm, and
    (hand)))                            ; turns about its own wrist
```

- Use `with-transform` for the entire group. It saves the clip and
  origin and restores both on [early exits](language.md#drawing-scopes).
  It replaces the old `transform-push` and `transform-pop` calls.
- All of gfx is drawn so: shapes, text, images, paints, clips. What is
  in a group is said in its own lengths. A gradient is made in the
  group that it paints in. What an app draws by its own shader
  (`draw-with`) is in no group.
- A clip in a turned group is a turned box, and holds with those
  around it.
- What it costs: 7.8 KB of a module, by the import; of the CPU's time,
  12 ns a group and 14 more a clip in one, in V8; and of a frame, 11
  words of the extras a group and 17 a clip. A record in a group is 32
  bytes as any is. A pixel outside every group asks one thing more: 2
  to 3% of the GPU's time in a frame of nothing but full screens.

## Drawing onto a texture

By `ggg/onto.schwa`: text on a thing of a scene is painted on a texture
first, and the scene's shader samples it.

```scheme
(draw-onto (label w h #x00000000)       ; a texture, its pixels across
  (drop (draw-text 8.0 4.0 "Étude" ink big)))  ; and down; cleared to a
                                        ; color, or -1: over what is there
(gpu-pass canvas 0 #xff000000)          ; or in a pass of the app's own,
(gpu-pass-draw picture 1)               ; in order with its other draws
(draw-in-pass (w h) (fill-circle 20.0 20.0 9.0 ink))
(gpu-pass-end)
```

It is done at once, ahead of the frame, as any pass is, so a label that
doesn't change is drawn once. The lengths are logical pixels: the
texture has `gfx-scale` times as many each way. Its colors are
premultiplied. The label may be a paint of the frame's (`shaded`, of a
`shader-texture` that the texture is bound to), and bound as it is drawn
onto: a paint finds it empty in that pass. An app's own shader that has
it is refused there, by WebGPU. The import is 0.6 KB of a module, and
the first use makes 1.3 MB of buffers on the GPU.
