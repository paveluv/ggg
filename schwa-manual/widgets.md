# Widgets

The widget kit in short. [UI.md](../UI.md) is its full guide, and
`apps/widgets.schwa` is an app made of it.

The kit (`ggg/ui/`) is several libraries: `(ggg ui kit)` has the frame,
the ids and the use of a theme, `(ggg ui controls)` buttons, sliders and
choices, and `(ggg ui themes)` the four themes. It is immediate: a
widget is a call, made where the app draws, that draws it and returns
what the person did. The app keeps its own values, and the kit only what
lasts between frames, by the id the app gives each widget. Hooks
(`impl`) are in [language.md](language.md), texts in
[memory.md](memory.md), and images in [gpu.md](gpu.md).

```scheme
(impl (app-key [key i32] [mods i32])
  (unless (ui-key key mods) ...))       ; and so the pointer, wheel, paste
(impl (app-draw [w f32] [h f32])
  (ui-begin w h)
  (when (ui-button id-ok x y 90.0 (ui-control-h) "OK" ui-primary) ...)
  (set! volume (ui-slider id-volume x y2 200.0 (ui-control-h) volume
                          0.0 100.0))
  (ui-end))                             ; popups and tips over all
(theme-begin! (function maker paper))   ; in app-init; on a desktop, the
                                        ; desktop's theme is used instead
(theme-use! (function maker glass))     ; any time: the next frame shows
                                        ; it, and it is kept
```

- **Ids** are `consts`, one a widget; `(ui-id id k)` for a list's rows.
- **Sizes are the theme's** (`ui-control-h`, `ui-row-h`, `ui-gap`,
  `ui-pad`), and change with it and with the text size: read them each
  frame, never keep them.
- **A field's text is a text** of `ggg/text` that the app made and
  keeps: `string-of` lasts a frame.
- **Data of records is refused**, so a table's columns are given as
  data side by side: titles, widths and flags, each its own `data`.
- **A widget of your own** is `focusable!`, `ui-interact` (state and
  what happened, as flags), `each-key`, `memo-of` (a record of its own
  between frames), and `ui-part` to draw it by the theme.
- **A theme is a maker**, a function that writes the record `theme`:
  colors, fonts, sizes and a part for each kind of thing drawn.
  `(part! t part-button f)` puts one of your own over another
  theme's.
- `(alpha p a)` leaves a gradient or a shaded paint as it is: fade its
  colors before it is made.
- **Data is placed where it is first used**, so two `data` are never
  one run: numbers read as one run (a chart's series, one after
  another) are one `data`.
- **A chart of the app's own** is `(ggg ui plot)`: `(plot-begin! x y w
  h x0 x1 log y0 y1)` with f64 axes (across in octaves where `log`
  is), then `plot-across!` and `plot-up!` for the numbered grid, and
  marks by their numbers (`plot-line`, `plot-area`, `plot-bar`,
  `plot-dot`, `plot-level!`); `plot-x-at` and `plot-y-at` are the
  pointer's numbers. What it is over is said with `(ui-readout s)` and
  `(ui-readout-key s paint)`, lines drawn at the pointer as the frame
  ends.
- **A text to read** is `(ggg ui reader)`: `(doc-markdown! d bytes n)`
  reads plain Markdown into blocks, and `(ui-reader id d x y w h)`
  shows them in a scroll view, laid out again only when the width, the
  theme or the text size changes.
- **Pictures** are `(ggg ui pictures)`: `(ui-image img x y w h how)`
  draws an image of `ggg/image` in a box the theme rounds and edges,
  and `(ui-heat img x y w h low high)` a heat picture through the
  theme's well, accent and ink. A plot's `plot-title-x` and
  `plot-title-y` come after its marks, on a patch of the card's color.
- **A glyph of the app's own** is a `glyph-drawing` function: `(own-glyph
  (function glyph-drawing bell))` is its number, for `with-glyph` and
  a nav list, beside the kit's (`glyph-play`, `glyph-pause`,
  `glyph-stop`, `glyph-sound` and the rest).
- **Room for names**: `(ui-segmented-w names n)` is how wide a
  segmented choice wants to be, as `ui-button-w` is for a button; a
  name too long for its part is cut short inside it, as a button's
  label is.
