# The demos

What each of ggg's demos does, and how to use it. The published ones
are at <https://paveluv.github.io/ggg/demo/>. [README.md](README.md)
says how to build them and run them ("Running"). A page opens a demo
by its name, `?app=name`. In a window, give the name alone:
`node host/node-sdl/run.mjs name`.

- [Console](#console): a session at a screen, where you write an app
  in schwa while it runs.
- [Fireflies](#fireflies): a game. Catch the fireflies in a jar, and
  keep away from the moths.
- [Tailwind](#tailwind): a game in the style of an old arcade shooter.
- [Galaxy](#galaxy): six thousand bodies that pull on one another,
  shared out among threads.
- [Starlings](#starlings): a murmuration over a lake at dusk, of up to
  1,048,576 birds, steered and drawn by the GPU.
- [Sand](#sand): a box to pour sand, water, stone, leaves and fire
  into, all of it cells on the GPU.
- [Beeps](#beeps): sounds made of numbers.
- [Widgets](#widgets): every widget of the kit, in its four themes.
- [Fetch](#fetch): downloads a URL and shows every step on the way.
- [Monitor](#monitor): how every app that it can see draws, as `top`
  shows processes.

Sand, Beeps, Widgets and Fetch are manual tests too: each shows one
check at a time, what to do and what you should then see or hear.

## Console

`?app=console` is a session at a screen. You type schwa one statement
at a time. The compiler is part of the app: it builds each statement,
and the statement runs as you enter it. The screen has two halves.

- On the left are the session's lines and the statement you are
  typing. Return runs the statement if its brackets are all closed,
  and starts a new line of it if they aren't. Shift-Return always
  starts a new line, and Control-Return always runs it. Up and Down,
  on the statement's first and last lines, step back and forth through
  earlier statements. The statement is colored as you type, and the
  bracket at the cursor is highlighted with its matching bracket.
- On the right is what the session draws. Under it are the session's
  definitions, each hook with the library it belongs to. Click a
  definition to see the statement that made it, what it was made of,
  and what was made of it. Click that statement to have it typed again,
  so that you can change it.

Escape or Control-G stops what is running. In a browser with
JavaScript Promise Integration (JSPI: Chrome 137, Firefox 153, Safari
27), the keys and the screen keep working while a statement runs. In
other browsers the screen waits for the statement, and Escape still
stops it. See [A session](README.md#a-session) in the README.

The session is an app that you write while it runs. What it draws is
shown, and changes as you change the code:

```scheme
> (impl (app-draw [w f32] [h f32])
    (fill-circle (/ w 2.0) (/ h 2.0) 60.0 (rgb #xffc857)))
implemented app-draw
> (var x f32 0.5)
defined x
> (impl (app-frame [t f64])
    (set! x (+ 0.5 (* 0.35 (sin (f32 (/ t 500.0)))))))
implemented app-frame
> (impl (app-draw [w f32] [h f32])
    (fill-circle (* w x) (/ h 2.0) 60.0 (rgb #xffc857)))
reimplemented app-draw
```

The circle appears with the first statement, and moves from side to
side after the last. If you give `app-draw` another body, with another
color or another shape, the next frame draws that, and the circle goes
on from where it was. `app-draw` and `app-frame` are hooks of the
shell, which calls them. `impl` gives a hook its body; `func` defines a
function of the session's own. After each `impl` here, the session also
says that the hook is `cpu-only`, and why ("Where a function runs",
under [Shaders](README.md#shaders) in the README).

## Fireflies

`?app=fireflies` is a game, which starts as soon as it opens. You move
a jar with the mouse or the arrow keys, and catch the fireflies that
are lit. The moths set out when you first move the jar. A moth cracks
the jar, and the third crack breaks it; a click, Space or Return then
starts a new game. Every ten fireflies make a level, which brings one
more moth and makes all the moths faster.

The game has sound once you press a key or the mouse button. A catch
rings, a note higher for each firefly in the jar. A level begins with
four rising notes. Wings are heard as the moths set out. A moth knocks
on the glass, and the glass rings. The jar breaks with a crash, and its
pieces ring to both sides. Under it all is the meadow: three crickets,
each in its own place with its own song, and the air over the grass,
which swells and dies away like a breeze. The crash startles the
crickets, and they start again one by one.

## Tailwind

`?app=tailwind` is a game in the style of an old arcade shooter. A
silver plane flies up the screen over a sea that scrolls by under it.
It goes through three zones, each with its own flights of enemies and
a great machine at its end:

- a coral sea, with palms, huts and lighthouses, and a flying fortress
  that is armored until the gun on each wing is shot off (the screen
  says so, and a ring marks each gun);
- ice fields, with pines and icebergs, and an airship that sends wasps
  and mines;
- an ember reef, where pools of fire swell and vents smoke, and a
  flying wing that burns with beams, and dives.

After the third zone, the zones come again, harder.

Fighters come in formations: a line, a wedge, a sweep from the side, a
weave. Aces dive at the plane. Wasps follow it. Some come from behind.
Spinners fire in all directions. Helicopters stay over the plane.
Bombers lumber down. Mines drift, and burst in a ring of shots. On the
ground, guns and boats turn to aim at the plane, silos fire rockets
after it, and a ship goes by with three guns and a bridge. Fuel tanks,
radars and hangars are there to be shot too.

The plane has one of three guns, each with four levels of power. The
vulcan fires a fan of shots, the laser fires bolts that go through what
they hit, and missiles find their own way. What is shot down may leave
a pickup, marked with a letter, and words rise from the plane to say
what it took:

- P: a stronger gun. Bombers leave them.
- V, L or M, on a capsule that cycles through the three: the gun it
  shows when taken. Supply planes leave them.
- S: a shield for one hit. B: a bomb. W: a wingman.
- +: a life, left by a great machine when the plane has fewer than
  three.
- A medal: left when a whole flight is shot down, and worth more for
  each one taken in a row.

A score of 30,000 also gives a life, and so does every 70,000 after
that. A hit costs a life, the wingmen, and the gun, which goes back to
the first one. A P then comes down, so that you can start again on a
better gun. A wingman is lost when something hits it. The plane is hit
by whatever touches its body or its wings, as they are drawn.

Where the screen is wide, panels beside the field show everything:
the score, the zone, what each pickup does, what the plane has, the
keys, the frames a second (FPS), and how long a key or the mouse takes
to reach the screen (ITS). Where it is narrow, a bar over the field
shows the score and what the plane has.

Fly the plane with the mouse, with A, S, D and W, or with the arrow
keys. A mouse button, left or right, or Space fires for as long as it
is held. E, B or the middle button drops a bomb, which clears the sky.
P pauses the game and resumes it. A click, Space or Return starts a
game, so that it has sound from its first frame: the gun, the engine
and what is shot down, each heard from where it is on the screen.

The game is in parts (`games/tailwind/`). The field and its zones, how
a shape is drawn, what flies, the great machines, the kinds of what
flies, the ground, the pickups and the sounds are a library each. The
game's own file is its rules. Each kind of thing that flies is a row of
a table: how it looks (a function value), how big a target it is, how
much it takes to shoot down, what it scores, and how big its explosion
is. The rules look up the table and draw through it, so a new kind is
one function and one row.

## Galaxy

`?app=galaxy` is six thousand bodies that pull on one another. The
pulls are computed as vectors, four at a time, and the bodies are
shared out among threads: at first, as many as the machine runs at
once. The up and down arrows double or halve the threads, T switches
between all of them and one, and Space starts the disc again. The
screen shows how long a step takes. On a machine with 24 cores, a step
takes 14.6 ms on one thread in Chromium, 2.4 ms on eight and 1.0 ms on
thirty-two. Its 48 threads, two to a core, are no faster than 32.

Galaxy needs a page that is cross-origin isolated, as any app with
threads does. [To run in a browser](README.md#to-run-in-a-browser) in the
README says how a page becomes one.

## Starlings

`?app=starlings` is a murmuration: starlings over a lake at dusk. There
are 16,384 birds at first, and up to 1,048,576. The GPU steers and draws
every bird; the CPU never holds the birds.

You sit on the shore among the reeds, looking toward the roost. From
then on, where you look is up to you, and so is following the flock.
The flock flies as one body around the reed bed where it roosts, a bar
out on the lake. It goes near and far, up, and down to the reeds. Now
and then a part of it plunges, and the birds around that part follow,
as flocks do before they go to roost. You can see through the flock
where its sheet faces you. It is dark where the sheet is edge on or
folded, and black for a moment as its birds bank across your line of
sight.

The lake is the one in the film that the flock was measured from, as
closely as the film's pictures show it: a pale blue dusk, woods in the
haze on the far shores, a wooded point of bare trees, and water that
reflects all of it upside down, the flock too. The water is like glass
in still air, ruffled in patches in light air, and covered in waves in
a breeze.

You move about the lake as in a first-person game. A key moves you
only while it is held, and you stop as soon as you let go.

- The mouse turns the eye, with no button down.
- W and S move you ahead the way you look, and back. A and D move you
  left and right, level. E and Q, or Page Up and Page Down, move you up
  and down, as a jet pack would.
- The wheel moves you closer to what you look at, or away: to the reed
  bed and among its reeds, into the flock, over it.
- `=` and `-` give a longer lens and a wider one.
- F turns the eye to the flock, once. H puts you back on the bank, as
  at first.
- M or Escape gives the mouse back; then a drag turns the eye, and M
  takes the mouse again. The window under Node can't hold the pointer,
  so there only a drag turns the eye.

You can also act on the flock:

- The up arrow brings a flock of the same size from across the lake,
  which joins this one.
- The down arrow sends half the birds to roost, down into the reeds.
- The left and right arrows make the wind weaker or stronger. With the
  gusts comes air that moves across the lake, faster the higher it is.
  It carries the flock off its roost, sways the reeds and ruffles the
  lake.
- A click sends a falcon, drawn in red, to where you look. It stays and
  hunts: it chases a bird, climbs, and dives again. There can be up to
  eight falcons, until Space sends them away. A flock opens around a
  falcon, is pulled into lobes with a neck between them, and may split.
  The birds in a falcon's way roll out of it, and the others take up
  the roll.
- B shows one starling up close as it flies. Pressed again, it shows
  the bird larger; a third time, not at all.

The app begins at the dusk of the film. N switches to a low sun, with
mist on the lake that glows toward the sun, and back to the dusk. The
other mouse button puts the sun where you look, anywhere from below the
horizon to overhead, and Shift with the arrows moves it. The sky, the
mist, the lake, the shores, the reeds and the birds are all lit by it.
Under a sun:

- The comma and the full stop make less mist and more.
- A sheet of small clouds lies high over the lake, lit by the sun from
  the side. The square brackets make fewer clouds and more.
- What stands shades what is behind it from the sun. The reed bed is
  dark under its lit tops, and the sun's reflection is hidden where the
  bed is in the way. X turns the shadows off and on again.

The reed bed is made of reeds, which stand around you as you fly into
it, and the wind goes through them in waves. Lily pads lie on the water
in front of the bank and around the bed, and two bare trees stand in
the water by the bank. The lake reflects all of it: the sky and its
clouds, and each tree and reed, upside down. Everything is drawn as
light into a picture of its own, and the screen's picture is developed
from that as a film is: what is very bright glows around itself, the
sun and its path on the lake most of all. The lake lies in land that
is solid wherever you fly: a shore with marsh in front of it, woods
with sides and tops, a wooded spit, a reed bed with an edge of its own,
and a horizon that is the sky's.

How a bird flies among the others is in `apps/starlings/model.schwa`.
It was built like an experiment. First, what flocks do was written
down, from field studies and from three films measured frame by frame.
Then each rule was kept only if a flock flown with it came nearer to
those numbers than a flock flown without it.
[The record](apps/starlings/model.md) has the measurements, the trials
that failed, what the model still does not do, and the papers.
`apps/starlings/bench.c` is the model again in C. It flies 16,384 birds
for three minutes in half a minute, and reports what was measured of
the film for them. The model's functions use numbers alone, so the same
functions run in a shader for the birds on the screen, and on the CPU
for a test, `tests/flock.mjs`:

| | the model | starlings |
| --- | --- | --- |
| share of the flock in one body | 1.00, at the least | one formation |
| nearest neighbour | 1.25 m | 0.68 to 1.51 m |
| headings alike (polarization) | 0.997 | 0.96 +- 0.03 |
| speed | 9.9 m/s | 9 to 12 m/s |
| thick : wide : long | 1 : 1.7 : 3.1 | 1 : 2.8 : 5.6 |
| thinnest axis along gravity (cosine) | 0.96 | 0.93 |
| a turn goes through the flock at | 21.4 m/s | 20 to 40 m/s |
| birds that take up the turn in full | every bird | every bird |
| outline unchanged after 1, 4, 12 s | 0.88, 0.74, 0.64 | 0.86, 0.73, 0.64 |
| dark inside unchanged after 1, 4, 12 s | 0.84, 0.59, 0.39 | 0.79, 0.51, 0.32 |

The last two rows are of 16,384 birds in the bench for ten minutes, as
the app begins, as a watcher on the shore sees them, beside the second
film. The other rows are of the test's flock of 1,024 in still air,
beside the field studies. A flock this large splits now and then, and
joins again. Over those ten minutes, all but 2 in a thousand of the
birds are in the largest part on average, and never fewer than 0.88,
where the film has 0.90.

The rules, each with the paper it comes from in the model's file:

- A bird flies as birds do: lift grows with the square of its speed,
  along its own up. It turns by rolling, so a banked bird sinks.
- A bird keeps away from its one nearest neighbour. It moves toward its
  seven nearest, the more so the more they are to one side, and goes
  the way they go.
- The flock is a sheet. A bird moves along its own up toward where the
  flock is thickest, as far as it can see, by a count of the birds in
  cells of 12 m. A bird with few others around it climbs that count's
  slope, which is what keeps a flock one body.
- A manoeuvre is a roll held for a time, and it is passed on: a bird
  that sees one begin near it starts the same roll 0.08 s later. A turn
  back to the roost is one. Turns are numbered, and a bird takes up only
  a turn newer than its last. So no turn goes round a flock twice, and
  of two turns begun at once, the later one reaches every bird. A quick
  roll out of a falcon's way is another manoeuvre, which fades from
  bird to bird.
- A bird far from the flock heads for where the flock will be, and
  hurries. So a part that the wind or a falcon has carried off comes
  back.
- What is outside the flock drives it. The roost is a place, a reed
  bed, with the air around it as far as a flock of that size needs. A
  turn back at its edge is skewed by a different amount each time, so
  no two crossings are alike. A descent to the reeds is begun by a few
  birds over them, and passed on as a turn is, less fully from bird to
  bird: a part of the flock plunges, and rises again. And the air
  moves, slower near the water and faster above it, and carries the
  birds: a flock is swept across the lake and beats back. Each bird
  keeps clear of the water from a height of its own, and none is set
  down on a floor, so a low flock's underside is ragged, not a line.
- A starling is drawn at its measured size (21.5 cm long, 38.6 cm
  across, wings of 82 square centimetres), and as much of it as is
  seen: a wing by how flat it lies to the eye. So a flock's darkness is
  the sum of its birds' sizes as the eye sees them. Its wings beat 10.7
  times a second and fold on the upstroke, in bouts with glides
  between, as starlings' wings do. A bird that is near is drawn feather
  by feather: a round body with a winter starling's pale spots and its
  green and purple gloss, wings and a tail of feathers edged in buff,
  and its wings blurred over the time that a camera's shutter is open.
- Under a sun, the light is computed. The sky is what the air scatters
  of sunlight, once and again, summed a step at a time along each
  direction into three tables that the shaders read. The same sums made
  on the CPU agree with the same made in C to within 0.7%. A camera's
  exposure is computed, so that both noon and dusk can be seen. The
  lake reflects that sky, and the sun as a path of light. A bird
  reflects 3.5% of the light on it, plus a gloss: from the sun, the sun
  in the lake and the sky, less what the flock between it and the sun
  blocks. So a flock is dark against the sun. With the sun behind you,
  it is brown, and a quarter lighter.
- The lake's surface is waves of fourteen wavelengths: a swell in still
  air, and the wind's own waves on it, as steep as water is measured to
  be in that much wind. Each pixel's view is reflected off
  the surface where it meets it: to the sky, to the shores as they
  stand from there, and to the birds, the trees and the reeds. These
  are drawn again upside down, in their colors, into textures that the
  lake's shader reads. Water reflects by Fresnel's law, less the more
  steeply you look into it, and shows its own color for the rest. Light
  air ruffles it in patches and leaves glass between them; that is the
  dark band far out on the film's lake.
- The shores are rings of woods around the watcher's place on the bank,
  each so many metres high and so far off, paler the farther they are.
  A view from wherever the eye has gone meets them where they stand,
  and from the air sees over them. The trees of the near point, the
  reeds by the bank and the reeds of the reed bed are strokes, each
  placed by its number alone, and the reeds move with the wind.

One step of the flock takes the GPU 0.31 ms for 16,384 birds, 0.47 ms
for 65,536 and 1.06 ms for 131,072. An earlier version took 1.23 ms for
16,384 and 4.10 ms for 65,536: its first shader went through every bird
in one GPU thread on every step, for something only a falcon needs.

## Sand

`?app=sand` is a box to pour sand, water, stone, leaves and fire into,
all of it cells on the GPU. Sand falls and piles up. Water falls and
finds its level. A leaf grows where it is watered, and burns. A flame
boils water to steam, which rises and rains from the top.

- Hold the mouse button to pour where the pointer points. 1 to 5 choose
  sand, water, stone, leaves or fire, and 0 takes away.
- The arrows, or A, D, W and S, turn the box. The wheel moves the eye
  closer and away, and Space starts again.
- `+` and `-` double or halve the cells along each side: 64 at first,
  and from 16 to 512, as far as the GPU's memory goes. So you can see
  how big a box your GPU keeps up with.

It is also a manual test. Return and Backspace go through its
checks, each saying what to do and what you should then see. M turns
the four samples of each pixel off and on, H the shadows, and P the
cells' movement. L shows the pixels around the pointer, magnified.

## Beeps

`?app=beeps` is sounds made of numbers:

- 1 to 8 play a coin, a laser, an explosion and five more. 9 plays
  eight loud ones at once.
- The mouse button is a whistle for as long as it is held. It moves
  from ear to ear with the pointer, and is higher the higher the
  pointer is.
- E starts and stops an engine, which the left and right arrows lower
  and raise.
- R plays a tune that the app records itself, from its start. T stops
  it or plays on. The comma and the full stop go a second back and on,
  and the up and down arrows make it louder and softer.
- M plays an MP3 of the tree's, `apps/beeps/recording.mp3`, decoded the
  first time it is asked for. That works only in a window, since a
  browser's page reads no files.
- Space silences everything.

It draws each sound as well. And it is a manual test, by ear: one check
at a time says what to do, what you should then hear, and what you
should see. Return and Backspace go to the next check and the one
before. See [Sound](README.md#sound) in the README.

## Widgets

`?app=widgets` is the widget kit (`ggg/ui/`, `UI.md`). It shows every
widget of the kit, page by page, in any of its four themes: Dusk,
Paper, Glass and Line. T or the dropdown at the top changes the theme
as the app runs. Over any theme you can choose an accent color and a
text size, and a switch, or D, disables the page's widgets. Like Beeps,
it is a manual test: a band at the bottom shows one check at a time,
what to do and what you should then see. Return and Backspace go to
the next check and the one before.

## Fetch

`?app=fetch` downloads a URL with `ggg/net/download.schwa`, and shows
everything on the way: each step and its time, the status, the header
fields, and the body as it arrives. Over https, schwa does TLS 1.3 or
1.2 itself (`ggg/net/tls.schwa`), and the app shows the chain of
certificates up to a root in the system's store. In a browser, the
browser's own fetch does the work, and no chain is shown.

The keys 1 to 9 download from the tree's own servers, which need no
internet. `node tools/serve-tls.mjs` runs them on this machine, with
certificates of their own that Fetch trusts as well as the system's.
They serve a chain of three, a certificate for another name, one that
has expired, a body in chunks, redirects, 10 MB, plain http, and TLS
1.2. Key 9 sends a POST with a body and header fields of its own, which
the server sends back. You can also type any URL in the field, and T
changes the theme. It is a manual test, as Widgets is. See NETWORK.md.

## Monitor

`?app=monitor` shows how every app that it can see draws. Each app is a
row of a table:

- its frames a second;
- the frames of the screen that it missed: over two seconds, over a
  minute, and how many since it began;
- its longest wait between two frames;
- how long it takes to answer a key or the pointer, to make a frame,
  and to have the GPU do it;
- its memory.

Under the table are six charts of the last two minutes, with a line in
each for every app. Click a row, and its lines are drawn thicker.

In a page of its own, Monitor sees the apps of this site's other open
pages: a page that runs an app alone, as `?app=tailwind` does, or a
desktop and its windows. In a desktop's window, it sees every window,
and those pages too. So you can see an app alone and the same app in a
desktop side by side. A browser draws nothing for a page that isn't
seen, and on Wayland nothing for a window that is covered, so put the
pages side by side. See "A desktop" in [README.md](README.md#a-desktop).

Monitor needs a browser. The host in C and the window under Node don't
tell it anything yet, and it says so after 3 seconds.
