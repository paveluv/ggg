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
  Text, Lists, Layout, Popups and dialogs, Charts, and Every state,
  which draws each part of the theme in each state side by side.
- At the top: the theme, an accent over the theme's own, the text's
  size (Small, the theme's own, Large, Huge), and a switch that
  disables every widget of the page. A line beside the heading says
  what the last thing done did ("Pressed Save", "Volume is 40").
- At the foot, a band of checks, 32 of them: what to do, and what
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

- `(ggg ui kit)`: the theme, the input, ids, memos, popups, tips, text
  and glyphs.
- `(ggg ui parts)`: the plain parts that a theme begins with.
- `(ggg ui themes)`: `dusk`, `paper`, `glass`, `line`; `(themes k)`
  and `theme-names`, for an app that goes through them.
- `(ggg ui controls)`: buttons, check boxes, switches, radio buttons,
  slider, stepper, segmented choice, tabs, dropdown, menu, progress,
  spinner, labels, wrapped text, card, scroll bar, dialog.
- `(ggg ui edit)`: text field, text area, chips, a field of tags,
  suggestions.
- `(ggg ui lists)`: scroll view, list, table, tree rows, nav list,
  boxed rows, form, split, flow and toolbar.
- `(ggg ui dates)`: dates as whole numbers, a calendar, a date field.
- `(ggg ui charts)`: sparkline, line chart, legend.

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
  (theme-use! (function maker dusk)))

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
  -1, in a later frame. A list longer than the screen scrolls.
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
  `string-of` lasts a frame only, so text that is kept is a text.

## Themes

A theme is a record (`theme`, in kit.schwa) of colors, fonts, sizes
and parts, written by a function, its maker. `(theme-use! maker)`
makes it the screen's; `(theme-accent! paint)` puts an accent over any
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

(theme-use! (function maker moss))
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
and not pressed, Tab's order, typing in UTF-8, words chosen and cut, a
paste, tags made and taken, a dropdown chosen by keys and shut by
Escape, a slider by keys and dragged past its end, a list's keys and a
calendar's. What is seen is checked by the Widgets app's checks, by
hand, and by pictures:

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
- Overlays: tip, menu, dialog, disabled.
- Dates: a date field and the calendar it opens, kept at the user's
  word.
- Charts: sparkline, line chart, legend.

Left out, as used by one Schevana app or by none, or not general: the
board's columns, cards' marks and avatars (Tasks), flame graph and
treemap (Allocations), breadcrumbs, a live badge, a side panel, a
status page, linked buttons (segmented does it), grids of menus and
choices, keycaps, a bar chart, a banner, the GPU's bars and the source
view of the profilers, and windows within the screen (a ggg app is one
screen).
