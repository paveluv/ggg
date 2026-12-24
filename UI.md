# ggg's widgets

The widget kit, `ggg/ui/`: buttons, fields, lists, tables, popups,
dialogs and charts for an app's screen, drawn by a theme that is
changed as the app runs. Its ideas are Schevana's kit's
(`~/git/Schevana`, docs/UI.md and docs/LOOKS.md), by design and not by
code. `apps/widgets.schwa` shows every widget in every theme, with
checks to make by hand.

## The Widgets app

`./build widgets`, then `?app=widgets` in a page, `out/ggg widgets` in
the host in C, or its card on the demos' page.

- At the left, the pages: Buttons and choices, Toggles and values,
  Text, Lists, Layout, Popups and dialogs, Charts (with plots of the
  app's own, a readout at the pointer, and pictures), Reading (a
  Markdown text), and Every state, which draws each part of the theme
  in each state side by side. The nav list's glyph for Reading, and the
  Ring button's bell, are glyphs of the app's own.
- At the top: the theme, an accent over the theme's own, the text's
  size (Small, the theme's own, Large, Huge), and a switch that
  disables every widget of the page. A line beside the heading says
  what the last thing done did ("Pressed Save", "Volume is 40").
- At the foot, a band of checks, 41 of them: what to do, and what
  should then be seen. Return goes to the next check, and to its page;
  Backspace to the one before.
- Keys that no widget takes: T, the next theme; D, disabled or not.

## The four themes

Each our own, and each unlike the others, so that a switch is seen to
reach everything:

- **Dusk**: dark and calm, indigo going to violet, controls a shade
  lighter than their ground, a lime accent.
- **Paper**: warm and light, cream and terracotta; cards lifted by soft
  shadows with no lines round them, serif headings, buttons raised,
  fields underlined, tabs as pills.
- **Glass**: a deep ground lit by violet, magenta and teal, seen
  through panes of frosted glass whose edges catch the light; round
  controls, and an accent going from cyan to violet.
- **Line**: white, black lines, hard shadows set off to one side,
  square corners, type of one width; yellow for the accent, and what is
  chosen in inverse.

## The libraries

All are of layer 60, above the shell; an app imports those it uses.

- `(ggg ui kit)`: the theme, the input, ids, memos, popups, tips, a
  readout at the pointer, text and glyphs (an app's own among them).
- `(ggg ui parts)`: the plain parts that a theme begins with.
- `(ggg ui themes)`: `dusk`, `paper`, `glass`, `line`; `(themes k)`,
  `theme-names` and `theme-go!`, for an app that goes through them.
- `(ggg ui controls)`: buttons, check boxes, switches, radio buttons,
  slider, stepper, segmented choice, tabs, dropdown, menu, progress,
  spinner, labels, wrapped text, card and titled card, badge, scroll
  bar, dialog.
- `(ggg ui edit)`: text field, text area, chips, a field of tags,
  suggestions.
- `(ggg ui lists)`: scroll view, list, table, tree rows, nav list,
  boxed rows, form, split, flow and toolbar.
- `(ggg ui dates)`: dates as whole numbers, a calendar, a date field.
- `(ggg ui charts)`: sparkline, line chart, legend, and a legend or a
  key of the app's own colors.
- `(ggg ui plot)`: a chart that the app draws in, of its own numbers.
- `(ggg ui reader)`: a text of blocks to read, and Markdown read into
  it.
- `(ggg ui pictures)`: an image of the app's own (`ggg/image`) in a
  themed box, and a heat picture through the theme's ramp. A library
  of its own, since an app that draws an image has its shader.

## How an app uses it

The kit is immediate: a widget is a call made where the app draws,
which draws it and returns what the person did to it. There is no
tree of widgets. The app keeps its values; the kit keeps only what the
pointer is over and holds, which widget has the keys, and a little
memory for each widget that wants one (a scroll view's place, a
field's caret).

```scheme
(impl (app-init)
  (set! name (text-of none))            ; a field's text is the app's
  (theme-begin! (function maker dusk)))

(impl (app-pointer [what i32] [x f32] [y f32] [button i32])
  (ui-pointer what x y button))
(impl (app-wheel [dx f32] [dy f32]) (ui-wheel dx dy))
(impl (app-paste [s (@ str)]) (ui-paste s))
(impl (app-key [key i32] [mods i32])
  (unless (ui-key key mods)             ; what the kit didn't take
    (when (= key #\t) (next-theme!))))

(impl (app-draw [w f32] [h f32])
  (ui-begin w h)
  (ui-ground 0.0 0.0 w h)
  (when (ui-button id-save 20.0 20.0 90.0 (ui-control-h) "Save"
                   ui-primary)
    (save!))
  (set! volume (ui-slider id-volume 20.0 70.0 200.0 (ui-control-h)
                          volume 0.0 100.0))
  (ui-tip "How loud")                   ; after the widget it is for
  (drop (ui-text-field id-name 20.0 120.0 240.0 (ui-control-h) (sure name)
                       "Your name"))
  (ui-end))                             ; popups and tips are drawn here
```

- **Ids.** A widget is known by its id, a number the app gives, the
  same each frame and unlike every other on the screen: `consts` do
  well. `(ui-id id k)` makes one of another and a number, for the rows
  of a list or the parts of a widget.
- **Sizes** are the theme's: `(ui-control-h)`, `(ui-row-h)`,
  `(ui-gap)`, `(ui-pad)`, `(ui-text-h)`, and fonts by `(ui-font
  font-text)` and its kin. They change with the theme and with the
  text size, so a layout reads them each frame. `(ui-ring-out)` is
  how far the ring that marks what has the keys reaches out of its
  box: a view clips it where the box is at the view's edge, so a nav
  list draws its ring inside the row, and the Widgets app's page is a
  view that takes in the gaps at its sides.
- **Keys.** `ui-key` returns whether the kit took the key. Tab and
  Shift+Tab move the keys from widget to widget in the order drawn;
  Space or Return presses what has them; arrows move a choice, a
  slider or a list. A field that is typed in takes the keys a letter
  makes, and Control with A, C, X and V; any other key with Control is
  the app's.
- **Disabled.** `(with-disabled test body ...)` draws what is in it
  unusable when the test holds: dimmer, and deaf to the pointer and
  the keys.
- **Popups**, as a dropdown's list or a menu, are drawn at `ui-end`,
  over everything; while one is open nothing under it takes the
  pointer, and a press outside closes it. `(ui-menu-open! id x y items
  n)` opens a menu, and `(ui-menu id)` says what was chosen in it, or
  -1, in a later frame. A row that is an empty string is a line between
  groups, which the keys go over. A list longer than the screen scrolls.
- **Dialogs** are drawn last, by the app, between `ui-dialog-begin`,
  which returns the box of its body, and `ui-dialog-end`, which draws
  its buttons and returns which was pressed (or -1): Escape is the
  first, Return the last. While one is drawn, nothing else takes
  input.
- **What scrolls** is drawn between `ui-scroll-begin`, which says where
  its content begins, and `ui-scroll-end`, which is told how big that
  was. A list and a table scroll so, and draw only the rows that show.
- **Text** that a field edits is a text of `ggg/text` (a vector of
  bytes, UTF-8) that the app made; `text-is!` sets it from a string.
  The caret goes a character at a time, and Backspace and Delete take
  one whole; a word, for Control and Alt, is letters, digits and `_`,
  and past ASCII any character but Latin-1's signs and those from
  U+2000 to U+2BFF, so a word ends at „quotes“, a dash or an ellipsis
  as it does at a space. Text cut short to fit ends in an ellipsis,
  …, after the last character that fits. An app that imports
  `ggg/unicode` has fields that show any character, as text does.
  `string-of` lasts a frame only, so text that is kept is a text. A
  number in it is written by `ggg/decimal`: `(string-of (str
  (fixed-string db 1)) " dB")`, `figures-string`, `clock-string`.
- **A readout** is what the pointer is over, said near it: lines given
  by `(ui-readout s)` and `(ui-readout-key s paint)` (a square of the
  color before it) as the frame is drawn, and drawn over everything at
  `ui-end`, beside the pointer and kept on the screen. The first line
  is strong. Nothing is kept from one frame to the next.
- **Glyphs of the app's own**: a function of `(glyph-drawing x y s p)`
  that draws in a square of side s, made a glyph by `(own-glyph
  (function glyph-drawing bell))`, goes wherever the kit's glyphs go:
  `with-glyph`, `ui-nav`, `glyph`. `glyph-line` is the width the kit's
  lines have at that size. The kit's own gained play, pause, stop and
  sound.
- **Room for names.** `(ui-segmented-w names n)` is how wide a
  segmented choice wants to be, as `ui-button-w` is for a button; a
  name or a label too long for its room is cut short inside it, half a
  pad from its ends.

## A plot of the app's own

`(ggg ui plot)` draws axes of numbers that the app gives, and marks
by those numbers, cut at the box; the numbers are f64. One plot is
drawn at a time: `plot-begin!` says where and of what, and what
follows draws in it.

```scheme
(plot-begin! x y w h  20.0 20000.0 1  -24.0 12.0)  ; across in octaves
(plot-across! 0.0 -1)                  ; numbered, at 1, 2 and 5 of tens
(plot-up! 6.0 0)                       ; every 6, no decimals
(plot-level! -3.0 (theme.danger ui-theme))
(plot-area hertz gain n (alpha p 0.15))
(plot-line hertz gain n p 2.0)
(plot-title-x "Hz")                    ; after the marks: drawn over
(when (plot-over?)
  (let ([at (plot-x-at pointer-x)])    ; the number under the pointer
    (plot-cross! at)
    (ui-readout (string-of (str (figures-string at 3)) " Hz"))))
```

- **Axes.** Across is even or in octaves (`log`, from a number above
  0); up is even. A step of 0 is chosen, at 1, 2 or 5 of a power of
  ten, and decimals under 0 as the step wants. In octaves the lines are
  at 1, 2 and 5 of each ten, said as 20, 500, 1k, 20k.
- **Both ways**: `plot-x` and `plot-y` are a number's pixel;
  `plot-x-at` and `plot-y-at` a pixel's number; `plot-box` the box
  inside the numbers.
- **Marks**: a line and an area of n points (`plot-line`,
  `plot-area`), a line a point at a time (`with-plot-clip`,
  `plot-pen!`, `plot-to!`), a bar about a pixel (`plot-bar`), a dot
  ringed in the card's color (`plot-dot`), a line across at a number
  (`plot-level!`) and one up (`plot-cross!`). A point far out of the
  box is brought nearer it, out of sight still, so the line to it
  keeps its way.

## A text to read

`(ggg ui reader)` holds a text of blocks, each a kind and its words:
a title, a heading and a smaller one, a paragraph, an item of a list
(with its depth, and the number of a numbered one), a quote, a line of
code, a rule. `ui-reader` draws it in a box, filled to its width (at
most some forty letters' heights), and it scrolls; only what shows is
drawn, and it is laid out again as the width, the text's size or the
theme changes.

```scheme
(set! notes (doc-new))
(let ([s (sure (file-string none "NOTES.md"))])
  (doc-markdown! (sure notes) (str-bytes s) (str-len s)))
...
(ui-reader id-notes (sure notes) x y w h)
```

`doc-markdown!` reads plain Markdown: headings by `#` and underlined,
paragraphs, items by `-`, `*`, `+` and numbers, quotes, code fenced
and indented, tables as lines of code, rules; bold, code and links in
a line are read as their words. `doc-add!` adds a block of the app's
own, and `doc-lines!` a text as lines of code.

## Themes

A theme is a record (`theme`, in kit.schwa) of colors, fonts, sizes
and parts, written by a function, its maker. An app is drawn in one of
three, the first of these that there is:

- the one chosen in the app: `(theme-use! maker)`, or 0 for none;
- the one wanted around the app: what `theme-wanted!` writes, a hook
  that the kit asks at each frame. In a desktop the desktop answers it,
  so its apps are drawn in its theme and follow it as it changes. An
  app alone has nobody to answer, and pays under 500 bytes for it;
- the one it begins in: `(theme-begin! maker)`, in `app-init`.

`themes-begin!`, `theme-now` and `theme-go!` (`(ggg ui themes)`) do
that by the four themes' numbers, for an app that goes through them,
with "Desktop" after the last where there is one. An app that
draws in the theme's colors and has no widgets calls `(theme-follow!)`
at each frame, as a desktop's console does; `ui-begin` does it for the
rest. `theme-era` counts the times the record was made, so that what
was laid out in one theme can be laid out again in the next.

The kit can be changed while apps are open. Save a file of it, such as
`ggg/ui/controls.schwa` or `ggg/ui/themes.schwa`, and enter `:load (ggg
ui controls)` in a desktop's console: every app is drawn by it at once,
and goes on where it was ("A session" in README.md). A theme whose maker
has changed is made again in the apps that are drawn in the desktop's;
an app that has chosen one for itself has the new one when it next
chooses.

Over any of them, `(theme-accent! paint)` puts an accent over any
theme's (0 for the theme's own), and `(theme-text-px! px)` a text size
(0 for its own), every size growing or shrinking with the text. Each
makes the record again, at once, and the next frame is drawn by it:
nothing else is lost, not what is typed, chosen or scrolled. A font
that is made again as it was costs nothing, and one made otherwise has
its new glyphs at once; the old ones are cleared from the atlas as the
next frame begins (`font-init!`, gfx.schwa), so that themes switched
again and again never fill it.

A part draws one kind of thing (a button, a field, a check, a row, a
day of a calendar: `part-button` and the rest) from its box, its state
as flags (`ui-hover`, `ui-pressed`, `ui-focused`, `ui-chosen`,
`ui-off`, a button's kind) and a number whose meaning parts.schwa
says, kind by kind. A part reads nothing but what it is given and the
theme's colors and sizes, so any state can be drawn from made-up
flags, as the Every state page does.

A theme of an app's own is a maker:

```scheme
(func (moss-button [x f32] [y f32] [w f32] [h f32] [flags i32] [v f32])
  ...)                                  ; draws a button in its state

(func (moss [t (@ theme)])
  (dusk t)                              ; another theme's, to begin
  (set! (theme.accent t) (rgb #x7fb069))
  (part! t part-button moss-button))    ; and a part of its own

(theme-begin! (function maker moss))
```

## What a widget is made of

A widget of an app's own is made the same way as the kit's:

- `(focusable! id wants)` says it takes the keys (`wants-press`,
  `wants-arrows`, `wants-typing`) and puts it in the Tab order;
- `(ui-interact id x y w h)` returns its state as flags, and what
  happened to it this frame above them: `ui-clicked`, `ui-went-down`,
  `ui-double`, `ui-context` (the right button);
- `(each-key (i key mods) ...)` goes through the keys that came to it,
  and `(key-take! i)` spends one;
- `(memo-of id type)` is a record of its own kept between frames,
  zeroed the first time; `(ease id to rate)` is a number that goes
  toward another, for what slides or fades;
- `(ui-part kind x y w h flags value)` draws it by the theme.

## Drawing

What the kit needed of `ggg/gfx.schwa`:

- **Clips**: `(with-clip (x y w h) body ...)`, and `clip-push` and
  `clip-pop`. A record is drawn within the clip it was made under; a
  scroll view, a table and a field draw so. `with-ui-clip` clips the
  pointer too, so that what is scrolled out of sight can't be pressed.
- **A polygon's gradient**: `poly-fill` counts the points itself, so a
  paint made in its argument (a gradient, which takes room among the
  records) no longer counts as points.
- **A shadow's darkness** goes in its blur: `(alpha p a)` leaves a
  gradient and a shaded paint as they are, so a shadow is drawn by
  `box-shadow` of parts.schwa with its darkness in the blur's
  fraction.

## Tests

`tests/ui.schwa`, in `./build test`, runs the kit under Node with no
screen: dates and weekdays over four hundred years, a button pressed
and not pressed, Tab's order, typing in UTF-8, German edited a
character and a word at a time, words chosen and cut, a
paste, tags made and taken, a dropdown chosen by keys and shut by
Escape, a slider by keys and dragged past its end, a list's keys and a
calendar's, the small parts (a titled card, a badge, a key, a glyph of
the app's own, a readout), Markdown read into blocks, and a plot's
numbers to pixels and back. What is seen is checked by the Widgets
app's checks, by hand, and by pictures:

```sh
node --experimental-websocket tools/shot.mjs widgets out/w.png \
  --size 1280x820 --do "key:t,wait:100,key:return,wait:200"
```

## The widgets, and why these

Each was used by two or more of Schevana's apps, or is plainly
general; the list was approved on 2026-12-14.

- Controls: button (primary, danger, quiet, glyph alone, round), check
  box (and one that is mixed), switch, radio buttons, slider, stepper,
  segmented choice, tabs, dropdown, popup menu, progress bar (and
  busy), spinner.
- Text: labels in the theme's styles, wrapped text, text field, text
  area, chips, a field of tags, suggestions under a field.
- Lists and layout: scroll view, list, table (columns dragged wider,
  sorted by a heading), tree rows, nav list, boxed rows of settings,
  form, split, flow and toolbar, separator, card, glyphs.
- Overlays: tip, menu, dialog, disabled, a readout at the pointer.
- Dates: a date field and the calendar it opens, kept at the user's
  word.
- Charts: sparkline, line chart, legend.

Asked for by an app made with ggg (an orchestra's player and its
measures), on 2026-12-17: a titled card, a badge, a legend and a key of
the app's own colors, glyphs for play, pause, stop and sound, glyphs
of the app's own, a readout at the pointer, a plot of the app's own
numbers, a text to read from Markdown, an image and a heat picture in
a box; and outside the kit, a folder's names (`ggg/file`), recorded
sound and WAV files (`ggg/clip`, `ggg/wav`), numbers as text and back
and the logarithms (`ggg/decimal`, `ggg/math`), and work handed out a
piece at a time (`ggg/pool`).

Left out, as used by one Schevana app or by none, or not general: the
board's columns, cards' marks and avatars (Tasks), flame graph and
treemap (Allocations), breadcrumbs, a live badge, a side panel, a
status page, linked buttons (segmented does it), grids of menus and
choices, keycaps, a bar chart, a banner, the GPU's bars and the source
view of the profilers, and windows within the screen (a ggg app is one
screen).
