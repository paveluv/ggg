# The flock's model: how it was found

`apps/starlings/model.schwa` is how a starling of the app flies. It was
made in December 2026 as an experiment is made: what real flocks do
was written down as numbers first, from the field work and from three
films; each rule was then tried in a bench, `apps/starlings/bench.c`, and
kept only if a flock flown with it was nearer to those numbers than
one flown without. This is the record: what was measured, what was
tried, what failed, what the model is, and what it still does not do.

The model before it was Reynolds' three rules with what was measured
of starlings since. Its own review found its fault: after a minute a
flock of 512 had 289 birds in its largest part, and no turn ever went
through a whole flock. The cause was plain once looked for. Nothing in
it reached farther than 3 m, so a part that drifted off never came
back: 4,096 birds were ten clumps after twelve seconds.

## What starlings do

From the field (the papers are listed at the end):

| | measured | from |
| --- | --- | --- |
| speed | 9 to 12 m/s | Ballerini 2008a; Cavagna 2022 |
| nearest neighbour | 0.68 to 1.51 m | Ballerini 2008a |
| neighbours a bird heeds, by rank | 6.5 +- 0.9 | Ballerini 2008b |
| headings alike (polarization) | 0.96 +- 0.03 | Cavagna 2010 |
| thick : wide : long, at any size | 1 : 2.8 : 5.6 | Ballerini 2008a |
| thin way to gravity (cosine) | 0.93 | Ballerini 2008a |
| thickness, 450 to 2,600 birds | 5 to 19 m | Ballerini 2008a |
| a turn through the flock | 20 to 40 m/s | Attanasi 2014 |
| a wave of alarm | 13.4 m/s | Procaccini 2011 |
| a starling's time to react | 0.076 s | Pomeroy 1977 |

And what is not a number. In a turn each bird goes a path of its own,
all of one radius, and the flock's plane banks (Ballerini 2008a). A
turn is begun by a few birds at an edge, and nothing of it is lost on
its way through the flock (Attanasi 2014). A wave of alarm is a roll of
half a second that a bird copies an eighth of a second after a
neighbour, and it fades (Hemelrijk 2015). Before a falcon a flock
darkens, a wave goes through it, it opens, splits and joins (Storms
2019).

From three films, which the user gave as what the app is to look like.
The pictures were read in the page that plays them, and nothing of
them is kept here but numbers.

1. *Flight of the Starlings*, Jan van IJken (National Geographic), 121
   s: youtu.be/V4f_1_r80RY. A flock of some hundreds of thousands over
   fields. Looked at a second at a time (8 to 19 s, 58 to 69 s, 90 to
   101 s): the flock is a canopy that is seen through, its outline
   sharp and smooth; it folds over into two layers joined by a dense
   bend, with clear sky between; a wide flat lens becomes a tall dome
   in seven seconds; dark bands lie where it is folded or edge on.
2. *Best Starling Murmuration 4K*, Yuval Dax, 1,793 s:
   youtu.be/7IbeCwwhEpc. A flock against a plain sky. Measured four
   times a second over its first 1,379 s, of which 234 s are clean (one
   flock, whole in the frame): the flock's outline by the grain of the
   picture in blocks of 8 by 8 pixels, on a sheet of 120 by 67 blocks.
   Its numbers are the bench's yardstick, below.
3. *Watch the Hypnotic Dance of a Starling Murmuration*, Fox Weather,
   131 s: youtu.be/X0sE10zUYyY. Many flocks, a few seconds each. Every
   one of its 3,615 frames was measured (how much of the frame is
   darker than the sky about it), and its fastest changes looked at
   frame by frame, fifteen and thirty to a second. Two things were
   taken from it. A flock goes from seen through to black and back in
   about a second, its outline swelling and clearing smoothly from
   frame to frame (52 to 54 s); the darkness went up by half in a
   third of a second at the most. And a flock flies low over a lake
   for thirteen seconds on end (29 to 42 s), a thin dark lens a few
   metres over the water. That lake is the app's: its colors, its
   shores and the flock in its water were measured from the same
   pictures ("The lake", below).

The second film, in numbers. A tenth, half and nine tenths of the time
the flock is:

| | 10% | 50% | 90% |
| --- | --- | --- | --- |
| as long as it is wide, as seen | 1.37 | 1.80 | 2.68 |
| dark (of the sky covered) | 0.027 | 0.053 | 0.206 |
| unevenly dark (spread over mean) | 0.33 | 0.52 | 0.71 |

and from one moment to a later one:

| after | 1 s | 2 s | 4 s | 8 s | 12 s |
| --- | --- | --- | --- | --- | --- |
| the outline is still the same (overlap) | 0.86 | 0.81 | 0.73 | 0.68 | 0.64 |
| the dark inside it is (correlation) | 0.67 | 0.55 | 0.43 | 0.33 | 0.27 |

In a second the outline's size changes by 7% and its darkness by 12%,
half the time. The largest part is 0.90 of what is seen: one part in
53% of the frames, two in 24%, more in 22%. The film's own noise is in
these: two frames a quarter of a second apart overlap by 0.91 and
correlate by 0.81, so the dark inside decays to about 0.79, 0.65, 0.51
of what it was once the noise is taken off.

What the numbers say that the eye does not. A flock is half see
through even at its darkest: a twentieth of the sky behind it is
covered half the time. So it is a sheet a few birds thick, or it would
be black; its darkness varies eightfold, with the way the sheet lies
to the eye. Its outline keeps for ten seconds and more, while the
birds fly a hundred metres: the shape is a path that the birds flow
through. And what is inside changes in two to four seconds.

## What was tried

Each line is a flight in the bench, with 16,384 birds unless said, for
90 to 180 s; "one body" is how much of the flock is in its largest
part, birds within 3 m of one another being of one part, on the
average and at the least.

**Flight.** Hildenbrandt's flight of a bird was taken whole: lift by
the square of the speed along the bird's own up, drag a part of lift,
thrust that holds the cruising speed. Turning is by rolling, the roll
coming to the bank wanted in a fifth of a second. Without a part of
what is wanted sideways being had at once, with no roll (`slip`), the
birds banked twice as much (22.6 degrees against 11.4) and packed to
0.84 m.

**Apart from the nearest alone.** Kept apart from all seven, the birds
were 0.61 m from their nearest and the flock a rigid blob: what was
inside it kept by 0.96, 0.91, 0.72 after 1, 4, 12 s. Kept apart from
the one nearest only, as Hemelrijk and Hildenbrandt found fits the
field better: 1.26 m, and 0.90, 0.70, 0.32.

**The sheet.** With cohesion toward the seven alone, a flock is a
slab 23 by 32 by 52 m whose thin way is anywhere (0.76 to gravity).
With a pull along the bird's own up toward where a count of the birds
in cells of 12 m is most: 10 by 39 by 61 m, and 0.99 to gravity. This
is the rule that Ballerini guessed at, that a bird keeps its
neighbours in the plane of its wings. Smoothing the count changed
nothing; counting a bird in the one cell it is in, where the bench
first shared it among eight, changed nothing; so the count is the
cheapest there is, one add for a bird. A bird's own part of it must be
taken off, or a bird alone is drawn to the middle of its own cell.

**The edge.** A bird with few in reach goes up the count's slope. In
a flock that is whole this does nothing that can be measured. It is
kept for the birds that are not in one.

**A turn passed on.** With alignment alone, a flock sent round its
roost circles it stiffly: banked 3 degrees, its outline turning 0.4
degrees a second where the film's turns 3. A turn as a manoeuvre, a
roll held for a time and begun by each bird a reaction time after a
neighbour begins it, gave the films' shapes at once: a band with a
dense dark knob where its stream bends, folds, layers. Three things
had to be put right.

- A turn of a fixed length left each bird on a heading of its own,
  and 32,000 birds in shreds. A turn *to a heading*, held by each bird
  until its own heading has come round: one body, and the film's
  rates (outline 0.87, 0.67, 0.51; inside 0.80, 0.43, 0.17).
- A bird resting from a quick roll could not take up a turn, and was
  left behind: one body 0.65, at the least 0.26. A turn is now taken
  up whatever else a bird does.
- Birds that begin a turn in two places begin two turns. A flock that
  came at the roost's edge head-on was torn in two, some birds turning
  left and some right, and stayed so: one body 0.63 with 2,048 birds,
  0.67 with 16,384. Having all such birds turn one way: 0.99 and 0.65.
  Making the turn's heading the flock's and not the bird's, by where
  the flock's middle is and how the flock goes: 1.00 and 1.00, and at
  the least 1.00. With 131,072 birds: 1.00.
- A flock of sixteen thousand is 68 m long, and a turn takes three
  seconds to go through it: longer than a bird rested after a turn.
  So a turn's wave came round again to birds that had done with it,
  and went on round the flock with a heading long stale, as a wave
  goes round in a heart that fibrillates; when the heading had come
  to be the wrong way, the flock was torn. It showed in one flight of
  four that differed only in their ripples: one body 0.68, at the
  least 0.45. Turns are numbered now, as they are begun, and a bird
  takes up one that is newer than the last it took, whatever else it
  does, and no other. Eleven flights then, of 1,024 to 65,536 birds,
  six rates of ripples, round the roost and head-on at its edge: one
  body in every one, at the least 1.000. The 65,536 sent head-on,
  which had parted once and joined to 0.91, are whole as well.

**Whose heading a turn has.** A flock whose turns have the flock's own
heading never parts, and is not a starling flock for that: it flew as
one tidy lens, the user said so of it, and the numbers had said it
before. What is inside it kept by 0.72 after 4 s where the film's
keeps by 0.51, and the film's flock is in two or more parts in 46% of
its frames. With turns numbered, the heading could be the bird's own
again, back in from where the bird is: of two turns begun at once the
newer is every bird's in the end, and the flock is bent by the two for
a moment where it used to be torn. What is inside then keeps by 0.59
after 4 s. Flocks of 1,024 and 4,096 flown so are whole all the time;
of 16,384, parts leave now and then.

**A part that leaves, and comes back.** A part that had left did not
come back: 6% of the birds, gone in the first quarter minute of a
flight, were still apart four minutes on. Followed, they were seen to
be doing the right thing to no end: making for the flock's middle at
the flock's own speed, 60 to 100 m behind it, round and round the
roost. A stern chase is not won at the speed of what is chased. So a
bird farther from the flock's middle than 0.4 of the roost's radius is
pulled by 0.5 N, which is 3 m/s more, and to where the middle will be
three seconds on. A flight of 16,384 then: between its 114th second
and its 178th the flock halved and joined four times, each joining
within 8 to 16 s, and flew whole for the rest; 0.95 of the birds in
the largest part over all of it, where the film has 0.90. Three
things that were tried for the same did not do it: a bird at the edge
going partly to the flock's middle (it held a flock in wind and tore
one in still air, the middle of a bent flock being outside it); a
spring to the middle for every bird (it crushed the flock to 0.88 m);
and a pull to the flock's own height, for two parts that fly one over
the other (no better).

**The air.** Gusts, a push that is another some tens of metres on and
a second or two later, as the model before had them. How hard they
are was chosen by the film. Of 16,384 birds for four minutes, four
flights in each of two winds, which differ in a ten-thousandth of the
birds' speed or in nothing, on the average:

| gusts | largest part | headings alike | outline, 1, 4, 12 s on | inside |
| --- | --- | --- | --- | --- |
| 0.06 N | 0.99 | 0.95 | 0.88, 0.73, 0.63 | 0.85, 0.61, 0.46 |
| 0.12 N | 0.99 | 0.93 | 0.85, 0.70, 0.59 | 0.82, 0.56, 0.37 |
| the film | 0.90 | | 0.86, 0.73, 0.64 | 0.79, 0.51, 0.32 |

In the lighter wind the outline changes as the film's does, and what
is inside too slowly; in the stronger, what is inside is nearer the
film's and the outline a little fast. One flight each of the rest: in
still air, 0.94, 0.91, the outline 0.88, 0.75, 0.63 and the inside
0.85, 0.67, 0.54; in 0.2 N, 0.95, the headings alike by 0.86 only, the
outline too fast (0.79 after a second) and the inside 0.73, 0.42,
0.27. On that the app began with 0.12 N. With descents to the reeds,
and with air that moves (below), it is the lighter wind that is the
film's, and the app begins with 0.06 N; the wind is the app's to set
as it runs, from none to 0.3 N.

**A falcon.** The birds near a falcon were to draw together, by a pull
to their seven nearest made four times as strong by fear, which
neighbours passed on. With a falcon that passes once, nothing was
seen of it. With falcons that stay and hunt, as the app's do, six of
them for twenty seconds: one body 0.55 and at the least 0.22, the
nearest neighbour 0.68 m on the average, and 76% of the birds with
another within 0.3 m, some at no distance at all. Each bird and its
seven nearest had become a knot, one bird upon another: the pull to
seven was stronger than the push from one. Without that pull: 0.98
and 0.97, 1.20 m, and 2% within 0.3 m for a moment. Two things tried
in its place were worse or no better: the afraid going to where the
flock is thick (41% within 0.3 m: a push from one bird does not hold
a heap up), and a push that grows as the square of how near, inside a
wing's reach (2 to 4%, and less of the flock whole). So fear is gone
from the model. A bird flees a falcon nearer than 16 m and rolls out
of its way, which the others take up; and in the app a flock before
six falcons opens round them, is drawn into two lobes with a neck
between, and parts, as Storms describes of flocks under attack.

**What is outside the flock.** Asked for next: that the flock be
driven by what is about it, and not by itself alone in a vacuum.
Three things were tried, in the bench, of 16,384 birds for four
minutes unless it is said.

*The roost.* It was a circle of air over open water, of a radius made
up for this app: 40 m and 1.2 times the radius of a disc with half a
square metre to a bird, 101 m for 16,384. The paper has 150 m for
every flock, the roost by Termini station. A roost is where birds
sleep; on a lake, a reed bed. So the roost's middle is a reed bed
now, a bar 120 m long out on the lake, which the scene draws. Its
radius was tried four ways and is as it was:

- The paper's 150 m made the flock duller and longer. It turned back
  12 times in four minutes where it turns 18 times; it changed in a
  second by 0.045 of its darkness where it changes by 0.066; and it
  parted in one flight of two (0.67 at the least).
- Small flocks need the edge. A flock of 1,024 in gusts of 0.12 N is
  whole over its own roost of 55 m (0.98), and in parts over one of
  100 m (0.74 and 0.91; 0.70 to 0.87 with the air moving at 3 m/s),
  though the pull back to the flock began as near as before. It is
  at the roost's edge that a flock is turned as one and gathered. So
  the air that a flock wheels in is as wide as a flock of so many
  needs, about the reed bed, and no wider.
- A bed 260 m long with 150 m about it was worse (4 to 6 turns, 0.91
  in the largest part).
- A soft edge, the odds of a turn the whole flock's and rising over
  100 m, made a flock that is tidy and dull (a second's change 0.023).

The way round the roost was a circuit that repeats: a turn back was
skewed by 0.6, and the angle round the roost from one turn to the
next was alike from turn to turn by 0.82 to 0.89 (1: a circuit that
repeats; 0: no two alike). Skewed either way at random, flocks tore
(0.51 at the least, of 4,096). Skewed by another amount each time,
0.2 to 1.3, always on round the way the flock goes, the flock is as
whole as it was (1.000 in two flights) and the angles are alike by
0.67.

*Descents.* Starlings at a roost at dusk do not feed: they have fed
by day, in fields. What takes them down is the roost. They come down
to a reed bed in stages, and some go up again (a photographer's
account of a reed bed roost, Nautilus, "Order, flocking out of
chaos"); and of 3,000 displays that were reported, birds of prey were
at 30%, and a display with them ended the oftener with all the birds
going down at once (Goodenough et al. 2017). So a descent is a
manoeuvre, and is passed on as a turn is. A few birds over the bed
begin one, 0.06 times a second; a bird in reach of one that has just
begun one takes it up 0.08 s later, 0.92 as full, and under 0.3 not
at all, which is 30 m on; for 6 s a bird in one is pulled down toward
the reeds, the fuller the farther, and then rises to the height that
is kept; and it begins none again for 20 s. So a part of the flock
goes down, the birds nearest the first the farthest, and the rest
stays up. Three things were found by flying it:

- Pulled by 0.4 N, the flock lost 7 m in 6 s. A bird that noses down
  gains speed, and lift by the square of it. A pull of 1 N that holds
  to within 8 m of the reeds is a plunge: 18 m in 5 s.
- Birds that all made for one height were pressed into a layer, 28% of
  them with another within 0.3 m at the worst. Each makes for a depth
  of its own, over 12 m.
- A test's lone bird began one, over the bed, and failed three checks
  of level flight. A flock that a test sets out by hand begins none.

*The air that moves.* The gusts were a push with no wind behind them.
Wind is air that moves, slower near a surface: over open water by
about the ninth root of the height (Hsu et al. 1994). The model has
the eighth root, which is three square roots on a CPU and a GPU
alike. A bird is carried by the air that it flies in: 20 m/s ten
metres up for each newton that the gusts are, 1.2 m/s as the app
begins, and at 40 m a fifth more. So a flock is swept across the lake
and beats back to its roost; its way round is less of a circuit for
it (1,024 birds in air moving at 3 m/s with no gusts: alike by 0.68,
for 0.99 in still air); and it is whole (1.000). A test's bird, 40 m
over the water, is carried 14.7 m in 6 s by air that moves 2 m/s ten
metres up, where the air itself goes 14.3 m.

With descents, and the air moving as the gusts are, beside the film:

| gusts | largest part | headings alike | outline, 1, 4, 12 s on | inside |
| --- | --- | --- | --- | --- |
| none | 1.00 | 0.96 | 0.89, 0.76, 0.67 | 0.84, 0.62, 0.46 |
| 0.06 N | 0.99 | 0.94 | 0.88, 0.74, 0.64 | 0.83, 0.59, 0.39 |
| the same, ten minutes | 0.98 | 0.92 | 0.86, 0.71, 0.61 | 0.82, 0.54, 0.34 |
| 0.12 N | 1.00 | 0.89 | 0.85, 0.71, 0.63 | 0.81, 0.49, 0.32 |
| the film | 0.90 | | 0.86, 0.73, 0.64 | 0.79, 0.51, 0.32 |

The 0.06 N is three flights of four minutes, and the others one. The
stronger wind was as near the film in that flight, and in three
flights before the last numbers were set it was too fast (the inside
0.78, 0.44, 0.24) and less whole (0.94); the lighter is whole, its
headings as alike as the field's, and a lake under it is still, as
the film's is. So the app begins with 0.06 N.

*The water.* A bird that came to 4 m over the water was set there:
a floor. It was seen in the app, a flock with a flat underside, its
lowest birds in a line over the reeds. What brings a flock to it is a
turn: a banked bird sinks, and a flock that turns while it is low
comes down onto one height. Of 512 birds set out 4 to 13 m over the
water and turning, 10.5% were within a quarter of a metre of the
lowest bird's height, which was 4 m exactly; of 16,384 in the bench,
7.4% at the worst in one flight of two. A bird keeps clear of the
water now, each from a height of its own, 5 to 12 m: it is pushed up
by 2 N at the water itself, and by the square of how far into that
height it is. No bird is set anywhere. Of the 512, 1.2% then share
the lowest bird's height, which is 3.6 m; of 16,384, 0.09% at the
worst in three flights, and the flock is as whole (0.98) and no more
crowded. From 9 to 17 m did as well, and held a low flock's underside
some 8 m up, where the film's flock skims a few metres over its lake.

A flock of 131,072 was then found pressed on the water all the same:
at the worst 58% of its birds had another within 0.3 m, and 3.6% on
the average over three minutes. It is 18 m thick, and the height that
birds keep came down to 10 m over the water for a flock of any size:
turning at the roost's edge while that height was low, the flock had
nowhere to be. So the height is higher for a flock of more birds, by
half of what it is thicker than a flock of a thousand: 0.022 m for
each bird in the square root of their number over 1,024, which is 2 m
for 16,384 birds and 7 m for 131,072. Two flights of 131,072 then:
12% and 1.3% at the worst, 0.5% and 0.07% on the average.

Two more things outside the flock are the app's own, for its two keys
that had birds appear and vanish. A flock as large arrives from
across the lake, 300 m off, turned to make for the roost, and joins:
the flock that is there, again. And half the birds go to roost: each
makes in over the reed bed and down into it, sits there unseen, and
is counted out when all have had time to. Of 512 birds, the 256 sent
were all in the reeds 18 s on, and the others all in the air
(`tests/flock.mjs`).

**What was not kept.**

- A rear blind cone, a push at random, more lift in a turn to keep
  height, four neighbours in place of seven: no change that could be
  measured. The first three are gone; seven stays, being what was
  measured in the field.
- The whole sheet banking with its birds. The third film's flock goes
  black in a second, which a sheet banked at 55 degrees does as it
  wheels: its face is to the eye, then its edge, a quarter of a turn
  apart, 1.1 s at that bank. A rule that holds the flock's middle in
  the plane of a bird's wings was tried three ways. Soft, it did
  nothing. Hard, the sheet banked, and in every such flight the flock
  was crushed (0.62 to 0.81 m) or its order went (headings alike down
  to 0.65), or both. At a bird's own pace, no
  faster than birds climb, it did nothing again, and that is the
  answer: for a sheet 60 m wide to bank in a second its edge birds
  would climb at 20 m/s. Ballerini's banking flocks were 20 to 30 m
  wide; the model's flock of a thousand, which is 11 m wide, has its
  thin way more than 30 degrees off gravity 5 to 7% of the time, with
  the sheet's rule as it is.
- A bird's reach of 3 m: 2.4 m, with the reaction time 0.08 s in place
  of 0.1 so that a turn goes as fast, gives the same flock, and a bird
  has half as many others to look through.

## The model

A bird is where it is, its velocity, its bank, a manoeuvre (the
heading it turns to, the roll, the time), a rest, and the number of
the turn it last took. Each sixtieth of a second:

1. It looks through the birds within 2.4 m: how many, and to which
   side; the seven nearest; and whether one has just begun a
   manoeuvre.
2. Away from the nearest (1 N, fading over 1.4 m); toward the seven
   (1 N, times how one-sided the birds in reach are, which is the
   flock's edge); to their heading (5 N a radian, no more than 0.5).
3. Along its own up to where the count of birds is most (0.03 N a
   metre, no more than 0.3); with fewer than six in reach, up the
   count's slope (0.6 N); farther from the flock's middle than 0.4 of
   the roost's radius, to where that middle will be in 3 s (0.5 N).
4. Beyond the roost's radius, back (0.01 N a metre); to the height
   that birds keep (0.2 N), which wanders between 10 and 50 m over the
   water from place to place and from minute to minute, and is higher
   for a flock of many birds, which is thick (7 m higher for
   131,072); up from the
   water, from a height of its own, 5 to 12 m (2 N at the water, by
   the square of how far in); with the
   wind's gusts, as strong as it is told (0.06 N as the app begins);
   and it is carried by the air that moves with them (1.2 m/s ten
   metres up, more higher).
5. A turn begun near it within the last 0.35 s, if it is newer than
   the last turn it took, is begun 0.08 s later, with the same roll
   (40 degrees) and to the same heading, and eases off as its own
   heading comes round; beyond the roost, going outward, it begins one
   itself, by chance, to a heading back in from where it is and on
   round, by another amount each time. A descent to the reeds is taken
   up the same way, 0.92 as full, and begun by a few birds over the
   reed bed now and then: down by 1 N for 6 s, and up again. A quick
   roll (0.55 s) is taken up the same way, 0.92 as strong, by a bird
   at rest; one is begun by chance rarely, and by a bird in a falcon's
   way, which flees a falcon nearer than 16 m as well (1 N).
6. It flies: what it wants sideways is a bank; lift along its own up;
   drag, thrust, weight.

Flown in the bench (`out/bench n=...`) as the app begins, for four
minutes, the 16,384 for ten and the 131,072 for three: how much of the
flock is in its largest part, on the average and at the least; and
the rest on the average.

| birds | largest part | nearest | headings alike | slab, m |
| --- | --- | --- | --- | --- |
| 1,024 | 1.000, 1.000 | 1.27 m | 0.992 | 7 by 13 by 24 |
| 4,096 | 1.000, 1.000 | 1.22 m | 0.979 | 10 by 23 by 44 |
| 16,384 | 0.998, 0.882 | 1.15 m | 0.948 | 14 by 39 by 74 |
| 65,536 | 1.000, 1.000 | 1.04 m | 0.936 | 16 by 59 by 111 |
| 131,072 | 0.970, 0.618 | 1.01 m | 0.894 | 19 by 97 by 168 |

The 16,384 are 1 : 2.7 : 5.3, where the field has 1 : 2.8 : 5.6. Two
flights of as many, of four minutes, had 0.98 and 1.00 in the largest
part and 0.71 and 0.99 at the least, their headings alike by 0.92 and
0.95; and a second flight of 131,072 was whole throughout, its
headings alike by 0.94. The largest flocks' headings are less alike
than the field's 0.96 +- 0.03, which is of flocks of 4,268 birds and
fewer.

and as a watcher on the shore sees 16,384 of them, beside the film:

| after | 1 s | 2 s | 4 s | 8 s | 12 s |
| --- | --- | --- | --- | --- | --- |
| the outline the same: the model | 0.88 | 0.82 | 0.74 | 0.67 | 0.64 |
| the film | 0.86 | 0.81 | 0.73 | 0.68 | 0.64 |
| the dark inside it: the model | 0.84 | 0.72 | 0.59 | 0.45 | 0.39 |
| the film, its noise taken off | 0.79 | 0.65 | 0.51 | 0.39 | 0.32 |

A turn begun at the end of a line of 720 birds, 99 m long, goes along
it at 21.4 m/s; every bird takes it up, with all of its roll, and ends
within 20 degrees of the heading (`tests/flock.mjs`).

## How a bird is drawn

A flock's darkness is its birds' sizes to the eye, added up; so a bird
is drawn as large as a starling is, and as much of it as is seen. What
is measured of starlings, and is the app's:

- **Its size.** 21.5 cm from the bill's tip to the tail's end (19 to
  23 in the handbooks), 38.6 cm across the wings (38.2 and 38.4 of
  birds that were flown: Ben-Gida et al. 2013, Pennycuick et al.
  2013), and 4 cm across the body (Ben-Gida). The app's bird was 42 cm
  across and 6 across the body. A wing is 13 cm from the wrist to the
  tip, which is the wing as a ringer measures it (131 mm, of 32,774
  birds: the BTO's), so the arm is short: the wrist is 7 cm from the
  body's middle line. The tail is a third of the length, and square;
  the bill is long and pointed.
- **Its wings.** A wing is a face of four corners: where its leading
  edge leaves the body, the wrist, the tip, and where its trailing
  edge meets the body. That is 93 square centimetres spread, and 82
  as the mean over a beat, where the parts of a wing add up to 81 in
  flight at 10 m/s (Ward et al. 1999); the app's wing was 120. The
  corners are placed in the world and then seen, so a wing is as
  broad on the screen as it lies to the eye, and a line from its
  edge. A wing was two strokes first, an arm and a hand, each as broad
  as was reckoned for it: once a bird was shown near, that was two
  rectangles with a notch at the wrist.
- **From under, a bird is 0.024 square metres** with its wings
  spread, where the app's was 0.033: a flock seen face on is a quarter
  less dark than it was. From the side it is a third of that: a bird
  that banks across the way one looks is three times as dark as one
  that flies level, which is the flash of the films (Hemelrijk 2015).
  The bench (`bench.c`) still counts a bird as it was; what it
  measures is how a flock's darkness changes, and it was not flown
  again.
- **Its wings beat 10.7 times a second**, each bird's within a
  twelfth of that and at its own moment (10.2 to 11.4 over 6 to 14
  m/s, Ward et al. 2001; 13.3 at 12 m/s in a tunnel, Ben-Gida). The
  tip goes 36 degrees up and as far down (74 degrees from top to
  bottom, Ben-Gida), the hand a little after the arm. On the way up
  the hand is swept back about the wrist, so that the wing is three
  fifths as far across as on the way down: no measure of that was
  found for a starling, and it is how small birds fly at such speeds.
  The app's wings beat four times a second before, "to be seen".
- **It flies in bouts**: it beats for a second or so and glides for
  half of one, its wings held out, three fifths of the time beating
  (always in bouts, with glides, at 8 to 18 m/s: Tobalske 1995; 0.55
  to 0.70 of the time beating at 8.5 to 12.4 m/s, in bouts of 1.05 to
  1.35 s: Rayner et al. 2001). The app's bird glided a quarter of the
  time, for a second or two.
- **Its body's line is 9 degrees up** from the way it flies (8.8,
  Ben-Gida).

Of these, Ward's of 2001 and Rayner's are as a search gave them from
the papers, and Tobalske's is from its abstract: those three papers
were not opened. The others were read.

A bird smaller than a pixel is drawn a pixel large and as much
fainter: before, a far bird was a dark dot whatever its size, and a
far flock black whichever way its birds were turned. A screen has six
pictures to a beat, and a far flock shimmers a little by it, as a
film's does.

**One bird is shown near** when B asks for it, at the screen's right:
the first of the flock, from the side that the eye has it from there,
three quarters of its square across; in the light that it is in
there, and against what is behind it there. B again shows it larger,
in as much of the screen as there is under the text, and again not at
all.

**A bird that is large on the screen is drawn feather by feather**:
one of more than 80 pixels to a metre, the more fully up to 220. One
of the flock is a pixel or two, and is drawn plain as it was. What a
starling in winter is, by the handbooks and by Freyer et al. (2021),
and is drawn:

- **Its wings are blurred as a camera has them.** A wing's tip goes
  6 cm in the 120th of a second that a camera's shutter is open at 60
  pictures a second. So a wing is drawn at twelve moments of that
  time, a twelfth of its ink each, between where it is as the shutter
  opens and as it shuts; each pixel's moments are a little off its
  neighbours', so that the blur has no steps in it. A wing that beats
  is a blur toward its tip, and a wing held out in a glide is sharp.
- **Its body is round**: a place of it faces a way of its own, toward
  the eye at the body's middle and to the side at its edge, and has
  its own light. Its tail is a blade, as wide as it lies to the eye;
  its head narrows from the chest with no neck to be seen.
- **Its spots.** Every feather of the body is tipped pale in winter,
  white under the bird and buff over it, smaller and closer on the
  head: a tip every 8 mm or so, in rows set off from one another,
  each a millimetre or two.
- **Its gloss** is green on the body and purple on the head and
  throat, and is not on a feather's pale tip.
- **Its wings and tail** are dark brown, each feather edged buff. The
  hand's ten feathers fan out from the wrist and the arm's nine lie
  side by side; before them the coverts lie in rows, each row's tips
  pale. From under, the long feathers are grey with darker edges, and
  light comes through them with the sun behind. The tail has six
  feathers to a side.
- **Its bill** is dark in winter, 2.7 cm and pointed; **its legs** are
  red-brown and held back along the belly to under the tail.

At dusk all of that is a shadow with a little grey in it, as the
film's birds are. No measure was found of how pale a spot is or how
much of a feather it is: those are by pictures of starlings, by eye.

The body's stroke and the two wings are added up where they lie one
on another. They were first merged by taking the darkest of them at a
pixel, which is the same for a near bird, whose parts lie apart, and
half the ink for a far one, whose parts lie on one another in a pixel
or two. It was found by the lake: a flock in the water, which is added
up by the birds' sizes, was twice as dark as the flock over it (0.19
of the light taken, to 0.10).

## The lake

The scene is the third film's lake (30 s), as nearly as its pictures
give it. What was measured in them, and is the app's:

- **The sky** is an even pale blue under thin cloud, (172, 203, 244)
  of 255 ten degrees up and (160, 189, 232) at the horizon, lighter
  and darker by a tenth in soft patches.
- **Still water gives back less the more steeply it is looked into.**
  Under a sky that is nearly one color the water's red is 0.88 of the
  sky's at the horizon and falls with the tangent of the angle down,
  to 0.29 of it at a tangent of 0.18 (the film's lens taken as 1.6
  frame heights long), where the water's own dark blue is seen
  instead. That is Fresnel's law for water, as nearly as a film is
  measured: the app's water gives back 0.95 of what the law says,
  which is 0.86 at the horizon and 0.32 at that tangent, and has a
  color of its own for the rest (the water's face, below).
- **The flock in the water** is where a mirror would have it, and
  blurred up and down by a hundredth of the picture's height each way,
  hardly at all across: still water leans a third of a degree this way
  and that. Its darkest place gives back 0.44 of the light where the
  flock's own lets 0.26 through. So each bird is drawn again under the
  water's face as a streak, a tangent of 0.010 up and down, as dark in
  all as the bird is large.
- **Ruffled water** is a band under the far shore, a little darker
  than the glass nearer by under a bright sky and lighter than the
  woods given back in it, so that a shore has a light strip at its
  foot and its dark again under that; and thin streaks nearer. The
  band is (111, 149, 190) of 255 under a sky that is (160, 189, 232)
  at the horizon.
- **The shores.** Across the lake a line of woods in the haze, half a
  degree high and 0.74 as bright as the sky; to the left, headlands
  that come nearer, each darker and bluer than the one behind it, the
  nearest (2, 30, 50) and two degrees high; to the right a wooded
  point of bare trees and firs, black, four degrees high; and reeds at
  the camera's feet, their tops a tenth to a quarter of the picture's
  height from its foot.

In the app the eye is 2 m over the water, and a wood is so many metres
high and so many off: 20 m at 4 km, 21 m at 1.3 km, 22 m at 600 m, and
the point's trees 240 m off. The dark woods and the point are farther
round than a flock goes, so that a low flock is not lost before them:
the old scene's shore was dark and three degrees high all the way
round, and hid one. The point's bare trees are a trunk that forks
seven times, and the reeds are a stem, three leaves and a plume, as
strokes; the reeds sway by the wind that is set. The eye looks at
first to the roost, a little up, with the horizon three fifths of the
way down the screen: so a flock under some nine degrees up is seen
again in the lake.

## The water's face

The lake was first a flat mirror with the film's numbers painted on
it: so much given back by the angle, a blur, and a band and streaks
of ruffled water where the film has them. It is now a face that
leans, and what the film has comes of that.

- **Waves.** The face is waves of fourteen lengths, 9 m from crest to
  crest down to 9 cm, each seven tenths of the one before, and each
  going at the speed that water gives a wave of its length (its
  square is g / k + 0.000074 k for a wave number k: the water's
  weight, and its skin). The five longest are a swell, each going its
  own way and 0.0016 steep at the most, which is some millimetres
  high: what a lake keeps in still air. The wind's are of the eleven
  shortest lengths, 3 m and under, and go with the wind. A wave is
  raised if it is shorter than 0.8 m for each metre a second
  that the wind goes, and fully at half of that: on a lake a
  kilometre across the longest wave is 1.2 m in 3 m/s and 1.9 m in 6
  (Hasselmann et al. 1973). Together the wind's waves are as steep as
  the sea is found to be: a mean square slope of 0.003, and 0.005
  more for each metre a second (Cox and Munk 1954).
- **Crests.** With one wave of each length, every crest was a line
  from one side of the picture to the other. So the wind raises two
  of each of its lengths, one to each side of the way it goes, by 9
  to 43 degrees: where they cross, a crest is a wave or two long.
  And every wave is taken a little off its place, by 0.6 m at
  the most, this way here and that way there, so that no crest is
  straight.
- **What is seen of a wave.** A wave that is more than eight pixels
  from crest to crest on the screen leans the face; one of fewer than
  three makes it rough instead, and its slope's mean square is added
  up. So near water leans, far water is rough, and nothing flickers:
  of two frames a sixtieth of a second apart the open water differs
  by 0.3 of 255, a pixel with another, and of two half a second apart
  by 2 to 4 (in all the wind there is, and in three fifths of it). A
  wave that goes across the way one looks was seen far off as a line
  all the way to the horizon, and many of them as a fan: a crest is
  now held to be two and a half of its waves long, and is rough
  beyond where that is three pixels.
- **A look thrown back.** At each pixel of the lake the look from the
  eye meets the face as it leans there, and is thrown back off it.
  What is seen is the sky that way; the shores before it, as they
  stand from that place of the water; and the birds, the trees and
  the reeds, which are so much less light for the water to give back.
  Water gives back by Fresnel's law for 1.333, times the film's 0.95,
  and the rest is the water's own color: (10, 69, 122) of 255 out on
  the lake, less of it toward the bank by exp(-d / 22 m), and under
  the bank (26, 28, 20), the bottom's. From the horizon to the reeds
  the still lake is within 10 of 255 of what it was when the film's
  numbers were painted on it (within 4 in red), and those were the
  film's to within 10.
- **Rough water** leans every way, and more is seen of what leans
  toward the eye than of what leans away: by s / sqrt(t^2 + 0.64 s)
  for a mean square slope s along the look and a tangent t down,
  which is this app's own reckoning and nobody's measurement. So
  ruffled water gives back sky from higher up, is met more steeply,
  gives back less, and shows more of its own blue: darker and bluer
  than glass under a pale sky, as the film's band is.
- **Cat's paws.** Light air ruffles a lake in patches that go with
  it, and leaves glass between them. The patches are noise of three
  sizes (70, 23 and 8 m) over an edge that is lower the more wind
  there is, and the farther out the water is from the bank that the
  eye is on, which is in the lee. In the wind that the app begins
  with, 1.2 m/s ten metres up, the water within fifty metres is glass
  but for a patch here and there, a quarter of it is ruffled a
  hundred metres out, and beyond three hundred all of it: the film's
  band, (112, 154, 200) of 255 in the app to the film's (111, 149,
  190). Under 0.5 m/s nothing is
  ruffled; at 3.6 half of the near water is; at 6 all of it. With
  patches of 70 m alone there was never one near the eye.
- **What is over the lake, again.** The birds, the point's bare trees
  and the reeds are drawn upside down under the water's face in a
  texture half as fine as the screen, as ink: a bird as its streak,
  and a stroke of a tree or of a reed drawn out up and down as much
  as a bird is. The lake reads the texture where a mirror would have
  what the look is thrown back to, so that what is in the lake bends
  and breaks with the face; and at five places up and down, where
  the water is rough. The reeds, which are near, have a lane of the
  texture to themselves: what the face's leaning does to a thing in
  the lake is less the nearer the thing is to the water that gives
  it back.

What was found on the way, the first three by looking at pictures of
it and the last by working it out before any was drawn:

- A bird's streak as narrow as the law makes it (it is drawn out
  across by less than up and down, by the sine of the angle at which
  the look meets the water) made of a flock in the lake a comb. It is
  wider by a pixel or two, as a camera's picture is.
- A look thrown back beyond the screen's foot found no ink, and the
  lake had a light line there. What is beyond the texture's edge is
  read at its edge.
- Water seen over the wooded point's low spit gave the point back as
  if it stood a metre off, a dark slab on the lake. A place of the
  water that is beyond a shore has that shore behind it.
- A wood through a wide blur was a wood: how much of a look a wood
  covers was the product of two ramps, which is right for a sharp
  look and a quarter where it should be a twentieth for a look
  blurred over many times the wood's height. It is now as much of the
  blur as the wood has.

## The sun and the sky

At dusk under thin cloud nothing has a side that is lit, and the
film's scene is painted with the film's colors. Under a sun everything
has, and nothing can be painted: there, light is counted. N puts a sun
in the sky, and the day's sky with it; the other button of the mouse
puts it where it is pressed, and Shift with the arrows moves it: any
way round, and from eight degrees under the horizon to straight up.
All of it is `apps/starlings/sky.schwa`.

- **The air** is Bruneton and Neyret's (2008). At the ground it
  scatters 5.8, 13.6 and 33.1 millionths of red, green and blue light
  in a metre, the same forward and back (Rayleigh's), and half as much
  5.5 km up; its dust scatters 4.0 millionths of any color, nearly all
  of it onward (Mie's, by Cornette and Shanks' law for 0.8), keeps 4.4
  more, and is low: half of it is under 0.8 km; and ozone, from 10 to
  40 km up, keeps 0.65, 1.88 and 0.09.
- **Rays are gone along, a step at a time**, as Hillaire (2020) does
  it for games. What is left of light on its way out of the air is a
  table by the height and the way (256 by 64, forty steps a place).
  What air scatters again, of light that was scattered before, is
  taken to come evenly from all round, and is a table by the height
  and the sun's height (32 by 32, the mean of 64 ways of twenty
  steps). Both are made once. The sky as the eye has it, for the sun
  where it is, is a third table by the way (128 by 64, finest toward
  the sun and at the horizon, thirty steps a place), made again in
  every frame; and the sky, the lake and the light on things read it.
- **Held to the same sums in C** with twice the digits
  (`apps/starlings/sky.c`). A function that reads a table in a shader
  works the same out the long way on the CPU, where `tests/sky.mjs`
  has it: within 0.7% of the C's for the sun 40, 8 and 1 degrees up
  and 3 under, looking straight up, toward the sun, away from it and
  to the side. What the air leaves of sunlight at the ground is 0.93,
  0.85 and 0.73 of red, green and blue with the sun 60 degrees up;
  0.70, 0.45, 0.22 at 10 degrees; 0.30, 0.08, 0.01 at 2.
- **The table of what is scattered again was too coarse at dusk.** By
  the sun's cosine from straight up, as Hillaire has it, 32 places are
  3.7 degrees apart at the horizon, where it changes most: the sky
  away from a sun 3 degrees down was twice too bright (104% off the
  long way). By the root of the cosine the places are closest there,
  and the tables are within 13% of the long way at the worst.
- **A camera.** Noon is ten thousand times as bright as dusk, and a
  screen shows a hundredfold: so the light is times an exposure, as a
  camera that sets itself would take it. The mean of the brightness
  of the sky's lower half (of its logarithm, so that the glare about
  the sun does not darken all the rest) is shown at 0.54 of the
  screen's white; what is brighter comes up to white and never over
  (1 - exp(-x)); and the screen's own curve is taken last. The sun's
  disc and its path in the lake are white.
- **The sun** is a disc 0.53 degrees across, darker toward its edge,
  in the light that the air leaves of it; and as it goes behind the
  ground's edge, as much of its light is left as of its disc.
- **The shores** are dark walls that face the place they are seen
  from: lit by the sun as they face it, by the sky they face and the
  sky over them, and they give back 3 to 6 hundredths of it (the reed
  bed a fifth). The air between takes of their light and gives the
  horizon's for it, by its own numbers: 15% of blue in 4 km. The
  film's far shore is in a thicker haze than a clear day's.
- **The lake** gives back the sky along the look thrown back, by
  Fresnel's law whole; its own light is 0.6, 3 and 4.5 hundredths of
  what falls on it. The sun in it is a path of light: the face throws
  the sun to the eye from wherever it leans just so, and what is too
  fine to be seen leans every way, so that E F p / (4 cos v cos^4 b)
  comes to the eye, for a sun of E, of which F is given back, where a
  share p of the face leans as it must, v from straight up to the eye
  and b the lean (Cox and Munk's reckoning of the sea's glitter). On
  glass the path is as wide as the sun, and long: the sun is a
  hundred thousand times as bright as the sky, and the few parts of
  the face that lean far enough are still white.
- **A ray through the flock.** A bird is lit by the sun as far as the
  flock lets the sun through: from each bird a ray goes toward the
  sun, twelve steps of 8 m, through the count of birds in 12 m cells
  that the flock keeps for itself, and each bird on the way takes the
  light of 0.012 square metres. Twenty metres of flock take a tenth;
  a flock seen along its length has a lit end and a dim one.

There is no hardware that traces rays in a browser's GPU yet (WebGPU
has none), so every ray here is gone along by a shader: the look
thrown back off the water, the ways through the air, the ray from a
bird to the sun.

## The light on a bird

- **A starling is black, and glossy.** It gives back 3.5 hundredths
  of the light on it every way (ordinary black plumage gives back 3.2
  to 4.7: McCoy et al. 2018; no figure for a starling was found), and
  more as a mirror would: 3 hundredths straight on and all of it along
  the feather, spread over a lobe 0.35 wide, with a cast of green (a
  skin of keratin on each barbule, over a layer of melanin rods:
  Freyer, Wilts and Stavenga 2021).
- **Where its light is from**: the sun; the sun again in the lake
  under it, which gives back half of the light of a sun 6 degrees up;
  the sky, on what faces up, and a tenth of it from below; and through
  a wing whose far side the sun is on, a hundredth, brown.
- **A wing is flat**, and has its light whole: so a wing that lies
  half-way between the sun and the eye flashes, all of it at once.
  **The body is round**: as much of it is lit as the sun is behind the
  eye (Lambert's law of a ball by the angle between them).
- **What it does to a flock.** At dusk a bird is 0.08 as bright on the
  screen as the sky behind it. With a sun 13 degrees up behind the
  eye it is 0.42, 0.31 and 0.25 as bright, red, green and blue: brown,
  and a quarter less dark against the sky than it was (it takes 0.67
  of the sky's brightness on the screen, where it took 0.92). Against
  the sun it is black. So the same flock is a shadow one way and a
  haze the other,
  and a part of it that turns its wings to the sun for a moment
  lightens, which a film has as a part that fades. The bench has no
  light, and what the films' flocks do by it was not measured.

## Mist, and a film's picture

Asked for the lake to look as the best games' do, and shown a swamp
at sunset out of one, what the app lacked most was not in the water:
it was the air and the picture. So, with no thing of the scene made
again:

- **Mist lies on the lake**, under a sun: air with drops in it, as
  thick on the water as it is set (0.0021 of a metre of it, as it
  begins; the comma and the full stop have less and more) and thinner
  by e for every 9 m up. It is of the world, not of the picture: a
  look loses to it by how much of it the look goes through, from
  wherever it begins and whichever way it goes, which a layer that
  thins so gives in closed form. The eye's looks go through it to the
  sky, to the lake, to each shore, to each bird and each reed; and so
  does the look that the water throws back, from the water up. For
  what a look loses it has the mist's own light: the sun's, which a
  drop throws on mostly the way it was going (Henyey and Greenstein's
  lobe, g of 0.76, and a fifth of the light every way), and the
  sky's. So the mist is bright toward the sun and grey away from it,
  the far shores are lost in it from the bank and stand out of it
  from the air, and a flock is dark before it.
- **The exposure is taken through the mist**, of what a camera on the
  bank has before it; and of its bright parts more than its dark (the
  mean of the light, six parts, and the mean of its logarithm, four:
  0.13 for the two). By the mean of the logarithm alone, as it was, a
  low sun in mist was a white picture: the first ones were.
- **The screen's curve is a film's** (Narkowicz's fit to the
  Academy's): darker darks and a slower way to white than the curve
  before it, which was the plainest there is.
- **A reed is dark against the sun.** A thing that stands had the
  sky's light from the side all round, the same from every side: it
  has the light of the sky that its seen side faces, which is the
  dark side of the sky when the sun is before the eye.
- **The sun's path in the lake has a skirt** of light about it, a
  fiftieth of the light ten times as wide, and dies away along the
  water toward the horizon: it was a bar with hard edges.
- **The picture's corners are darker** than its middle, by a third at
  the most, and each pixel is unsteady by three hundredths from frame
  to frame, as a lens and a film's grain have them.
- **Under the sun the app is so**: the sun 3 degrees up and 11 to the
  left of the roost, the mist at three steps. It begins at the film's
  dusk, which is painted and has none of this; N has the sun, and the
  dusk again.

All of it is by eye, in pictures from the bank, from the air to 30 m
or so, to the sides and back, and among the flock: there is no
measure of it, and no film of mist was looked at. What it is not: see
"What it does not do".

## Reeds, lily pads and trees

The second step toward a lake that is looked at as a game's is: what
is near the eye is to be things, of three dimensions, and not paint.
Models made elsewhere were not taken: everything here is still by its
number alone.

- **The reed bed is reeds.** It is cells of 0.42 m, two reeds to each,
  and a reed has its cell in its number, so that a cell's reeds are
  the same whenever they are drawn. The ones that are drawn are those
  of a window of 96 cells each way about the eye, 18,432 reeds, which
  goes with the eye: all of them within 13 m of it, fewer and fewer
  to 20 m, and none where the eye is itself (a leaf a hand from the
  eye was a slab across the picture). The wind goes through them in
  waves, by where each stands.
- **Farther off the bed is what a look loses in it**, as in a mist of
  stems: 1.6 of a metre of it, by how far the look goes through the
  bed under its tops, which are higher here and lower there. So the
  bed has no wall and no flat roof: its edge is thin where a look
  only grazes it, from the side and from over it, and it takes up
  where the reeds that are drawn leave off (none of it within 13 m,
  all of it beyond 20). It is dark low down and straw at the tops,
  in tufts; the sun comes through the tops when it is behind them.
  For an eye over the reeds they are drawn before the birds, and
  for one among them or on the bank after: there is no depth to a
  pixel here.
- **Lily pads lie on the water**, before the bank from its reeds to
  24 m out and in a belt about the reed bed, in patches: one to a
  cell of 0.34 m where there are any, round, 9 to 17 cm across, each
  with its cut. They are of the water's face, a place of it that is
  a leaf: dull green, lit as the ground is, and wet, giving back the
  more of the sky the more they are looked along. Far off they are
  so much of the water's color.
- **A tree is of three dimensions**: a fork goes off round its branch
  as well as out from it. It was drawn in a plane that turned to
  face the eye, which is seen at once from near. Two stand in the
  water by the bank, 11 and 9 m high, one to the right of the look
  to the roost and one far to its left; they are drawn after the
  birds. A stroke that is some pixels wide is darker in its middle
  than at its sides, as a round thing is with the light behind it.
- **The exposure is by where the eye looks**: of the sky and the mist
  all round, but mostly of what is the way of the look (its cosine to
  the fourth, and an eighth of all the rest). Toward the sun the
  picture is darker and what stands before the sun is dark against
  it; away from the sun it is lighter. With one exposure for every
  look a tree toward the sun was orange with the mist before it.

By eye, in pictures: from the bank, to its sides, down at the pads,
at the bed's edge, among its reeds, and from 12 and 30 m over it.

## Clouds, and the lake's own picture

The third step: a sky that is worth the lake's giving back. And, asked
of a tree that was a skeleton in the lake, the lake gives back what
stands over it as itself.

- **A sheet of small clouds** lies 5 km over the lake under a sun, in
  patches some 20 km across of clouds a kilometre or two across, with
  clear sky between; `[` and `]` have fewer and more, none to hardly
  any sky. They are of the world, as the mist is: a look meets the
  sheet where it is, round the Earth, 5 km off straight up and 250 km
  off at the horizon, so that they crowd toward the horizon as clouds
  do; and they go with the wind up there, 12 m/s. A cloud has the
  sun's light as the air has left it at that height, which is more
  and whiter than at the ground; less of it where there is cloud
  between it and the sun, a little way toward the sun along the
  sheet; and most toward the sun, where drops throw light on. So
  toward a low sun they are dark with bright edges, and away from it
  lit, on a blue sky. Far off they are redder and fainter. What is
  too fine to be seen where a look meets the sheet is left out, so
  that they do not glitter at the horizon.
- **The lake gives them back**, with the sky: the look that the water
  throws back meets the sheet as the eye's does.
- **What stands over the lake is in the lake as itself.** The trees
  and the reeds were drawn again for the lake as ink, a shadow of so
  much for each stroke, in a texture half as fine as the screen, and
  read five times up and down for what still water draws out: so a
  tree in the lake was the strokes that it is made of, one seen
  through another and each five times, a skeleton. They are drawn
  again as they are, upside down, in their own colors and their own
  light, in textures as fine as the screen (the birds and the trees
  in one, the reeds in another, since the water's leaning moves what
  is near less than what is far); the lake has them over the sky that
  it gives back, and gives back as much of them as of the sky. The
  five places are read a little higher or lower from pixel to pixel,
  so that a thin thing in rough water is blurred, and not five. A
  bird in the lake is still a streak, as the film has it, now in a
  bird's color.

With all of it, at 3840 by 2160 and 131,072 birds, the app draws 58
frames a second from the bank and 59 among the reeds, in a window that
is never shown, on one machine (an RTX 5090): what it costs a lesser
one was not measured.

**What a GPU's compiler is long at.** A browser makes a shader's
program when the app begins, and the scene's paint had grown to where
that was felt: the browser that the suite has, which has no GPU and
compiles for the CPU (SwiftShader), was 5.3 s at the app's nineteen
shaders, 4.1 s of it at the one that paints the sky, the shores and
the lake. (It was first read as eleven to fifteen seconds, by a
mistake in reading the test's own output; six is what the whole page
took.) Leaving a part of the scene out and timing the rest said where
it went: such a compiler writes a function out afresh wherever it is
called, and a whole number's remainder is what it is longest at.

- The lake lit its glass and its ruffled water by two calls of one
  function, which has the shores, the sky and its clouds in it: now
  one piece of the shader, gone through twice. 4.1 s to 2.6.
- The noise that the shores' crowns and the clouds are of took a
  whole number round by its remainder, four times for a point of it:
  now by floats, which are whole so far, and give the same number.
  2.6 s to 2.2.
- A row of the shores' trees asked three trees one after another by
  three calls: now a loop. 2.2 s to 1.95.
- The clouds' five grains, and the two places of the sheet that a
  cloud's light asks of, likewise. 1.95 s to 1.77.

So 1.8 s at that shader for 4.1, and 3.1 s at all nineteen for 5.3;
the pictures are as they were.

A browser with the machine's own GPU (an RTX 5090) was then 1.5 s at
the nineteen, 1.3 s of it at that one shader and no more than 75 ms at
any other: so nothing is to be had there of the others, or of making
them side by side. Asked why that one is so long, its text was
counted as a compiler has it, every call written out
(`tools/wgsl-calls.mjs`): 5,742 lines of
text were 62,225 so, the shores four times and the noise's own
function 548 times. Four, and not two, because the whole scene was in
the shader twice: the place where one bird is shown near has what is
behind the bird for its ground, by a paint of its own that asked the
scene of one look. It is the scene's paint now, told to look the
bird's way: 31,783 lines, and 0.83 s for 1.8 in the browser with no
GPU.

The shores are still written out twice, for the eye's look and for
the look that the water throws back: one piece for both would be the
lake's light written again as one loop, which was left. The host on
Vulkan, which is given SPIR-V, starts in 3 s as it did.

## The picture is taken, then developed

Asked for realism before anything else, what was next was what a lens
and a film do to light: a thing that is very bright glows about
itself. That can't be had of a picture drawn straight onto the
screen, where each shader had taken the film's curve for its own
pixels and nothing knew its neighbours' light. So:

- **The scene is drawn as light**, with no curve taken, on a texture
  of the screen's size that has room for light many times a screen's
  white (sixteen bits to a color, as floats; `pictured`): the lake,
  the shores and the sky, a rectangle (`vista`); then the trees, the
  reeds, the birds and the one bird near, as they were drawn on the
  screen. No more than 64 whites of a pixel is kept: the sun's own
  disc is thousands. The texture has its smaller levels, each half
  the one before, made of it in every frame.
- **The screen's picture is developed of it**, a rectangle
  (`developing`). Under a sun a pixel is 0.94 of its own light and
  0.06 of the light about it, the mean of six of the texture's
  levels: from four pixels off to 128, in a picture 800 high, and as
  much of a larger one. Then the film's curve, the darker corners
  and the grain, which were each shader's own before. At the film's
  dusk, which is painted in the screen's colors, the picture goes to
  the screen as it is.
- **Shafts** were made as games make them: to a pixel is added the
  light of the picture along the way from it to where the sun is on
  the screen, twenty readings of it, blurred by sixteen pixels and
  none of them above three whites, the less the farther along; as
  much of it as there is mist, 0.16 at the most (0.08 as the app
  begins), and none where the sun is behind the eye or far out of
  the picture. They are in the pictures as a little more light
  toward the sun, and hardly as shafts: this sky's clouds are thin
  and soft, and nothing in it has an edge for a shaft to be cut by.
  Twice as much of it, less blurred, was a paler picture and no more
  shafts, and was left.

The first pictures so were white and all specks: an eighth of the
glow, and shafts read at places that were by chance from pixel to
pixel. What it is now is by eye, in pictures from the bank, to the
sides, toward the wooded point, among the reeds of the bed, and at
dusk, which is as it was.

The square where one bird is shown near is of the picture too, and
has to hide what it is drawn over. Its ground was first drawn with
the scene, and the reeds, a tree and the flock went across it. It is
drawn last now, by the scene's shader again, which the pass's clip
keeps to the square: there its first rectangle is nothing, and is
not worked out, and its second is what is behind that bird in the
flock. A shader of its own for the ground would have been the whole
scene a second time for a GPU's compiler.

With it, at 3840 by 2160 and 131,072 birds, the app draws 59 frames
a second from the bank and 59 among the reeds, as it did, in a window
that is never shown, on the same machine. It
has 21 shaders for 19; and the scene's paint, the long one, is no
part of the 2D shader now, which was asked for earlier as a way to
a shorter start and not done then: it came of this, since the 2D
shader draws to the screen. The start is no shorter for it: in the
browser with no GPU the 21 are 2.0 s, 0.75 s of it the scene's
shader and 0.03 s the 2D one, where the scene in the 2D shader was
0.83 s. With a GPU it was not timed again.

## Shade

Asked for shadows next. What stands is between the sun and what is
behind it, and three things are done for that, each where it is the
one that is right. X has all of them off, and on again, for whoever
would see what they do.

- **The sun has a picture of its own**, of how far the first thing is
  on each of its rays (`sun-sees`: depths, 2,048 texels a side): of a
  box of the world that goes with the eye, 24 m to each side of a
  place 12 m ahead of it and more the higher the eye is, from the
  water to 14 m, and 1.5 km toward the sun. The trees and the reeds
  that are drawn are drawn in it first, as the sun has them. A place
  is in the sun where nothing is before it on its ray; a reed, a
  tree, a lily pad, the water's own color and the bank each ask. A
  texel is 2.3 cm and a stem is 0.7: it is in some texels and not in
  others, and a place asks at four places about its ray, each between
  four texels, so that what it gets is what the stems cover. A stroke
  is lit or shaded whole, by its middle.
- **The reed bed is more than the reeds that are drawn of it**, which
  are six thousandths of a bed's stems: by the sun's picture alone
  the reeds were 5 to 10 hundredths darker on the whole, in three
  views, and the bed lit to its water. So the bed also takes of the
  sun's light as a mist of stems does, by how far the light has come
  through it down the sun's way, in closed form: stems to 1.5 m,
  fewer from there to none at 2.4 m, and 0.5 of e to a metre of them.
  What the paint has for a far look through the bed, 1.6, was first
  tried with 1.3 here: under the plumes all was black, since the eye
  sees far down between the few reeds that are drawn. A seventh of
  the light is taken a quarter as fast, for what lit stems throw on
  to the others. And the sky's light is less the lower a place is
  among the stems, to half at the water.
- **The flock** takes of the sun's light on the reeds and on the
  painted bed under it as it does on its own birds, by the count of
  birds along 96 m toward the sun.
- **The sun is not in the lake where the bed shades the water**: its
  path of light is its own light thrown back, and has what the bed's
  stems leave of that at the place. Under a low sun that is 40 m of
  water behind the bed, and the water among its reeds.

What it shows, in pairs of pictures with it and without. Among the
reeds of the bed: lit tops over dark stems, where all of a reed was
as light as its plume; with a low sun behind the eye only the plumes
are in the sun, as they are in a bed at sunset, where the whole bed
was gold. From over the bed under a high sun: plumes over a dark
bed. From the bank, toward the sun: next to nothing, the reeds there
being seen from their dark side already. And on the water nothing at
all: where the shadow of a trunk lies across it, under a sun 20
degrees up, the picture is the same to one 255th with it and
without. That is the water as it is made here, which gives back the
sky and has a few hundredths of the light on it for its own color; a
lake with more in its water would show a shadow.

The flock's shade on the water was tried and left out: from 200 m
over a flock of 16,384 under a sun 57 degrees up, the water under it
was the same to one 255th.

With it, at 3840 by 2160 and 131,072 birds, 59 frames a second from
the bank and 58 among the reeds, as before, on the same machine. The
app has 23 shaders for 21, and the browser with no GPU is 2.35 s at
them for 2.0, 0.93 s of it at the scene's.

A fault of the step before was found by trying the app in a small
window in that browser: the square where one bird is shown near
hangs past the picture's foot in a window 400 high, the pass's clip
went with it, and a GPU by WebGPU refuses a pass whose clip is not
within what is drawn on, with all of the scene (one by Vulkan draws
it). The clip is kept within the picture, and the app's test asks
for that.

## The land, for an eye that flies

The scene was made to be looked at from the bank, and came apart for
an eye that flies; whoever flew it sent pictures. The wooded point was
a wall behind its trees, and gone from beyond it. A wood from the air
was a slab whose roof faded into a ghost where its trees ended, and
the horizon over it a band with a hard edge. A tree in the lake ran
up the whole lake as a dotted line. The reed bed was a flat rectangle;
and a tree's parts had hairlines between them. All of it had one
cause, a shore that was thin walls on circles about the watcher's
place, each found only from inside its circle; and the lake's
reckoning of what it gives back, made for a low eye.

- **The lake lies in land.** Its shore is three arcs about the
  watcher's place (600 m off behind and to the left, 1.3 km to both
  sides, 4 km ahead) and the straight sides of the bays between
  them. Beyond the shore all is land, 0.4 m over the water, to the
  horizon; a wood stands from each arc back to the next, as high as
  that arc has its trees there, and a meadow where it has none. A
  look from any place over the lake is gone along from one crossing
  of the shore to the next, where the arcs and the sides have them,
  exactly: over water it meets the water, or the bank and the wood's
  side at the crossing; over a wood it comes down on the wood's top,
  or goes on over the next. Nothing of it is seen through but the
  near woods' twigs against the sky.
- **A shore is not a compass's work.** Taking every place some metres
  aside before asking which land it is on gave an uneven shore, and
  pale bars where a look ran along a bay's side: the crossing was
  looked for where it was not. So the woods' edges stay exact, and
  what is uneven is before them: marsh at the water's level, from 25
  m to a hundred out by the place, wherever the shore itself is so
  near: so a corner of the land is round. (Whether land was within
  reach one of eight ways was asked at first: a star at a corner,
  with straight edges and a pale box, as whoever flew there saw.)
- **Haze is by how far off a thing is**, where each wood had the
  color that it has from the bank. One dark wood, (0.02, 0.07, 0.12),
  and the horizon's color for as much as the haze has of it, by a
  curve that is slow near and steep over the far water, give the
  film's three woods from the bank to two hundredths: nearly its own
  color at 600 m, gray blue at 1.3 km, pale at 4 km. Far land ends in
  the sky's own color at the horizon, in the way that it is seen: so
  the horizon is even from any height.
- **Woods are sharp at any lens.** Their edges were blurred by a width
  that did not shrink as the lens grew. The near woods' twigs were a
  noise as coarse as it is from the bank, a blur from 80 m: they are
  as fine as a pixel and a half now, from 0.8 m down to a
  centimetre, of two finenesses at once. A wood's top is flat, at
  seven tenths of its height, with crowns in it nine metres and
  three across, and lighter than its side.
- **The wooded point is a spit of ground**, 34 m through and 120 m
  long, a low beach with sedge on it; no edge of it is a line or an
  arc. A look is gone along where it is over the spit, eight steps
  for each time, and once more where it meets the water. It is
  there from every side. Under its twelve trees stand 56 bushes,
  bare, a man's height to three, drawn branch by branch as the
  trees are. A thicket was there first, a mound 12 m high that a
  look went into as into a mist: from near by a smooth black thing
  about the trees, which whoever flew there called strange, and it
  was. What is drawn stroke by stroke is right from anywhere; what
  is painted as a shape is right from where it was painted for.
- **The reed bed's edge is its own**: in and out of the bar by some
  metres, round at the ends, ragged from stem to stem and from one
  height to another, with stands that are taller and shorter. The
  reeds that are drawn stand within it, fewer toward it; the lily
  pads lie about it; the bed's shade follows it.
- **The lake gives a thing back only where it lies between the eye and
  the thing**: a place of the water has what is higher up the screen
  than itself. What ruffled water draws out farther than a twentieth
  of the screen's height is drawn out so far and is as much fainter.
  Clouds in ruffled water, which were tiles from the air, have edges
  as soft as what is left out of them is coarse.
- **A stroke is round at its ends**, as wide as it is there: two that
  meet end to end are whole, and a fork has no wedge open.

It was flown: sixteen places at dusk and under the sun, from a metre
over the water to 400 m, each built with the eye begun there and
looked at (`out/probe/land/views.sh`); what the list above has from
"woods are sharp" on was found so.

**What it costs.** At 3840 by 2160 and 131,072 birds, 59 frames a
second from the bank and among the reeds, as before. The start is
longer: the host on Vulkan is 8.4 s at a first start, its shaders
never seen by the driver, and 3.0 s after; what a first start was
before was not measured. The browser with no GPU makes the 23
pipelines in 3.0 s for 2.35, 1.5 s of it the scene's.

**A GPU that is the processor.** The suite's browser draws by the
processor (SwiftShader). It lost its GPU at the scene's shader, with
no word why. Trying the app there with one part and another left out
said where: at the shores' loop being within the lake's own loop of
two, by way of the function that the lake asks the land with. A look
that the water throws back only rises, so the lake has a function
with no loop for it: what is in the lake, and the first bank and
wood on the look's way. (A wood behind a low one is not in the lake
so.) That browser is then three minutes at its first frame of the
scene, and a second at each after: so the suite's check of a held
pointer, which looks at no picture, takes none
(`tools/shot.mjs --no-picture`). The noise's four grains by a loop of
four, in the stead of four calls, made the scene's shader 35,200
lines for 49,700 with every call written out, and made no difference
to either: the driver was 8.5 s and 8.3 s at a first start.

**Asked for with it.** The app begins at the film's dusk, and N has
the sun. Its screen says the keys in three lines, and no more. The
bank is 240 m from the roost's middle however many birds there are:
it was farther for more, so whoever stood still was moved when a
flock arrived. F turns the eye to the flock's middle, where the GPU
last said it was, in under half a second, once; the mouse has it
again as soon as it moves. And there may be 1,048,576 birds, with as
many lists to find one another by as there are birds beyond 131,072:
that many were not flown here, by the word of whoever asked. The
count of birds that a bird sees the flock by is 576 m across, and a
roost of so many reaches 530 m from its middle.

## The eye goes about the lake

The eye is the watcher's alone, and goes as a player's does in a game
seen through his eyes:

- **The mouse** turns it, with no button down: to the right as it goes
  right, and up as it goes away, a thousandth of a radian to a pixel
  through the lens that it begins with, and less through a longer. The
  host holds the pointer for that, so that it is not seen and does not
  stop at the app's edge (`hold-pointer`, `ggg/shell.schwa`).
- **W and S** take it ahead the way it looks, up or down as that is,
  and back; **A and D** to its left and its right, level whatever way
  it looks; **E and Q** straight up and down, as Page Up and Page
  Down do: 20 m/s, and four fifths of its height over the water in a
  second where that is more.
- **The wheel** takes it closer to what it looks at, and away, along
  its look: an eighth of the way for a notch. What it looks at is the
  water where its look meets it, or is as far off as the flock is,
  whichever is the nearer; no nearer than 10 m and no farther than
  600. So it comes to a far flock fast, and slowly among its birds.
- **A click** sends a falcon where the eye looks, the cross at the
  screen's middle; the other button puts the sun there.
- **M or Escape** gives the mouse back, and M takes it again. With the
  mouse given back a drag turns the eye, what is under the pointer
  going with it, and a click sends a falcon at what was clicked. A
  browser gives a page the pointer only when a key or a button has
  just gone down: so there the app begins with the mouse given back,
  and M is pressed first.
- **- and =** make its lens wider and longer while they are held, by
  itself in a second; and **H** has it on the bank again, as it was
  at first.

Before that it went for a few hours by the keys of the eye over a map
of a city, as Cities: Skylines has them (W, A, S and D level, Q and E
to turn, Home and End to tilt, Z and X to zoom): whoever asked for
them took a first person's in their place.

It stays over the water, half a metre at the least, under 500 m, and
40 m inside the lake's shores.

**It is not turned to the flock.** It was: the app had it come round
to the flock's middle in a second or so, and look closer the farther
off the flock was. An eye that also went by keys then went on after
its keys: measured in the app, frame by frame, with W held for two
seconds toward a flock that stayed where it was, the eye stopped in
the frame that the key came up, and the picture went on changing for
0.8 s, the look 1.4 degrees round and the lens a fortieth wider; held
with Shift, at four times the pace, for 2.5 s and 12 degrees, close to
half of the screen's height. That was felt as keys that lag. So nothing
of the
eye is eased now, and nothing of it is the app's: it begins with a
key and stops with it, in that frame (`tests/flock-clock.mjs` holds
it to that, with a flock that goes where it will meanwhile), and the
flock is the watcher's to follow. Shift no longer makes it faster:
height does. An app is not told of Shift as it goes down or comes up,
only of what was held with another key: so an eye that went faster by
Shift went on faster after it, until another key said otherwise. One
thing still moves
unasked: the watcher's bank is farther from a roost of more birds, so
when a flock arrives or half of one goes to roost the bank comes to
where it is to be in a few seconds, and the shores and the eye with
it.

The keys lagged still, in the window of the host in C, and the mouse
did not. What a key goes through there and a mouse does not is the
desktop's input method: the host had SDL's text input on, to learn
what a key types, and with it on SDL has the method asked of every
key, down and up (ibus, on the desktop that this was tried on). The
host asks for no text now: a key is told as it comes, by what the
keyboard's layout has it type. And a frame waited longer for the
screen than it had to, the keys' and the mouse's alike: the host made
four images of the screen's where it asks for three, and asked the
keys before it waited for the screen's room. With three, and the keys
asked after the wait, the frame that has a key is given to the screen
1 to 2 ms after the key is read, where it was 16 to 17 ms, and behind
one frame where it was behind two: measured in a window that is never
shown. With both, whoever had found the keys to lag found them not
to. How long the desktop took over a key was never measured: the host
writes it down when it is asked to (`GGG_TRACE=FILE`), from a window
that somebody presses keys in.

A browser's page lost a key: a key that went down as W, with Shift
held, and came up as w, Shift having come up first, was never told
to the app as up, and the eye went on until the key was pressed
again. The page knows a key now by where it is on the keyboard
(`host/web/page.js`, `tests/keys.js`), as the hosts with a window of
their own did.

The scene was painted round the eye: a shore was so many metres from
wherever the eye was, the bank was at its feet, and the reeds stood
round it. With an eye that goes, all of that would have gone with it.
So the scene is of the world now, about the watcher's place on the
bank:

- **The shores are rings** about that place, 4 km, 1.3 km and 600 m
  from it, and the wooded point 240 m: a look from anywhere meets a
  ring where the two cross, and has the wood that stands there, by
  how far round the ring that is. The lake gives a shore back from
  the place of the water that the look is thrown back at, the same
  way. From the bank they are what they were.
- **A wood has a roof.** An eye higher than a wood sees over it: the
  land behind goes off to the horizon, paler the farther. Where a
  wood ends, its roof ends as its trees do, and not at a line. The
  wooded point is a spit 25 m through with water beyond it: the first
  pictures from the bank had it roofed to the horizon as the shores
  are, a black bar at the lake's edge.
- **The reed bed** is 30 m by 120 m of reeds a man's height and more.
  It was a bar, painted, with 6,144 reeds in it that showed from near
  to: that is "Reeds, lily pads and trees" now.
- **The bank and its reeds** stay where the watcher sat: a round of
  ground some five metres across.
- **The lake** knows how high the eye is: a wave is seen or not by
  that; and a look straight down into the water has less than half of
  the water's own light that a look along it has. That is by eye: with
  the film's color for a look along the water, the lake from 240 m up
  was a bright blue.
- **Among the flock** a bird is large on the screen, and is drawn
  feather by feather, as the one shown near is.

With 131,072 birds at 3840 by 2160, the eye flown into the flock, the
app draws 60 frames a second still, with a sun and without.

## What it costs

On the GPU, a tick of the flock in microseconds, as the app was and as
it is (`gpu-time`, on the machine it was made on, by Vulkan):

| birds | as it was | as it is | of that, the steering |
| --- | --- | --- | --- |
| 16,384 | 1,231 | 309 | 317, and now 285 |
| 65,536 | 4,097 | 468 | 457, and now 441 |
| 131,072 | more than it had | 1,062 | 1,029 |

Almost all of what was saved is one thing. The first shader ran in one
thread of the GPU through every bird, each tick, for what a falcon
needs once when it is sent: it now reads 256 birds for the flock's
middle, and all of them only when a falcon is sent. What went with the
old model's rules (three fields of gusts, two of height, a drifting
push, the spin and its quartic gain, the rear cone) was not timed
apart; and the steering takes about what it took, for all that is
other in it: a bird of one dense flock has more others in reach to
look through than a bird of ten loose ones had, and reads four more
words of each now, for a descent that it may have begun.

Drawing was not timed apart. With the lake as it is, the app draws
1,200 frames in 20 s with 131,072 birds, in a window of 1280 by 800
and in one of 3840 by 2160 alike, in light air and in a breeze, on
the same machine: as many as its screen takes. A pixel of the lake is
27 waves, the sky and the shores as they stand from the water, and
ten readings of the texture; and twice that at a patch's edge, where
glass and ruffled water are both worked out. Where it is all the one
or all the other, the other is not worked out. With a sun, the same:
1,202 frames in 20 s with 131,072 birds at 3840 by 2160. The sky's
table for the sun where it is has 8,192 places of thirty steps, made
again in every frame; and each corner of a bird's rectangle goes
twelve steps toward the sun.

## What it does not do

- **It changes half as fast from one second to the next** as the
  film's flock: its size by 0.04 where the film's changes by 0.07,
  its darkness by 0.06 for 0.12. Over four seconds and twelve it
  keeps as the film's does, outline and inside.
- **Two parts one over the other may stay so.** After a falcon in its
  midst, a flock of a thousand was in two layers some 17 m apart half
  a minute later. The sheet's rule reaches 12 m, and the pull back to
  the flock begins farther off than that.
- **Parts that meet run into one another.** For a moment as many as a
  tenth of the birds have another within 0.3 m (0.05 to 0.5% of them
  on the average over a flight), where starlings keep 0.2 m clear at the
  least: a bird is pushed off by its one nearest neighbour, and by no
  more than 1 N.
- **A wide sheet does not bank**, as said above; so the model's
  darkness varies twofold by the sheet's lie and threefold by its
  birds' banking, where the film's varies eightfold. A flock seen
  from the shore, low over the water, is edge on most of the time: as
  long as wide 3.1 to the film's 1.8.
- **The falcon** is as the app had it. What a flock does before it is
  held to Storms' words and to the eye, and to no number of the
  field's but that birds keep apart.
- **How often a flock parts** is not set by anything measured: it is
  what the rules give, 0.97 to 1.00 of the birds in the largest part
  over a flight, where one film has 0.90.
- **The lake** gives back the sky, the shores, the birds, the trees
  and the reeds, and not the bank at the eye's feet. Its waves are low
  and round: none breaks, there is no foam, and nothing leaves a
  wake. The wind's waves are the same all over the lake but in the
  lee of the eye's bank: they do not grow with the way they have
  come. What rough water would give back from beyond the screen's
  edge is the edge's. A bird beyond the wooded point is drawn before
  it; and the film's lens was guessed, so its angles are known to a
  fifth or so.
- **The eye** goes no faster with Shift, as a player's runs: height
  makes it faster. The window under Node can't hold the pointer, so
  there the mouse turns the eye only by a drag. With the mouse held,
  it was tried in a window that is never shown and in a page whose
  browser was played: by nobody's hand yet.
  How long a key takes from the keyboard to the screen was not
  measured, in a browser or in a window: what was measured is the
  app, which answers in the frame that it is told.
- **From the air** a wood is a top of one height with crowns in it:
  no tree stands out of it, and the land behind has no fields and no
  hills. A wood's edge is an arc or a straight line behind its
  marsh, and the marsh has no reeds. The lake gives back the first
  wood on a look's way and not one that stands behind it. The
  watcher's bank is an islet five metres across, 600 m from any
  shore. The reed bed's top, from over it, is tufts that no reed
  stands out of.
  The eye is kept inside the shores, and comes down nowhere. The
  birds that have gone to roost are not seen in the reeds.
- **A GPU that is the processor** is three minutes at the scene's
  first frame; and the first start on a GPU's own driver is some
  five seconds longer than the next.
- **What glows is what is in the picture**: the glow about a bright
  thing is made of the picture's own light, so a sun that is just out
  of the picture gives none into it but the mist's. It is round and
  even: a lens's streaks, rings and ghosts are not there. The shafts
  are of the picture too, and not of the mist: no tree or cloud
  throws a beam of shade through it, and in the pictures they are
  hardly seen as shafts at all. Nothing is out of focus, near or
  far; and the exposure is taken of the sky and the mist the way the
  eye looks, not of the picture, so it knows nothing of a dark wood
  before the eye or of the reeds about it. From 100 m up and
  more the scene is thin: a wood is a wall with a roof of one color,
  and the mist is too low to hide it.
- **Shade is of what is near, and of the bed.** The sun's picture
  ends 24 m to each side of the eye: beyond it only the bed's stems
  and the flock shade anything. The mist is lit as if nothing stood
  in it: no tree or wood throws a beam of shade through it. The
  shores' woods and the wooded point shade nothing, nor do the
  clouds. The birds are not in the sun's picture: one that flies by
  the eye shades no reed, and the flock none of the water. A shadow's
  edge is as wide near the thing as far from it; a stroke is in the
  sun or out of it whole. It was looked at in still pictures only:
  whether stems that are thinner than a texel flicker in the shade as
  the reeds sway was not seen.
- **A reed is a stroke of one color**, and a tree's branch is
  straight from fork to fork. The
  far part of the reed bed is painted, and from over it is tufts that
  no reed stands out of; the reeds of the bed are in no order by how
  far off they are, and those that are drawn about the eye are six
  thousandths of the stems that such a bed has. Lily pads are flat,
  with no flowers and none turned up by the wind. Of the trees two
  stand by the bank and no others near; the shores' woods are as
  they were.
- **Under a sun** the clouds are one sheet of one kind, thin, with no
  body to them: they cast no shadow on the lake or on one another but
  what is reckoned toward the sun, the sun is never behind them for
  the lake's light, and the exposure does not know of them. There is
  no haze but a clear day's and the mist. A bird in the lake is a
  dark streak, whatever its light.
- **A bird drawn near** has no eye, and no back or belly of its own
  shape: its body is round about its line. Its wing has four corners
  and straight edges, with no feather's tip standing out of it. Its
  feathers are drawn where it is large on the screen, and a bird of
  the flock has none; nor has a bird in the lake. A wing's blur is
  for the near bird: one of the flock is drawn at one moment.
- **What is outside the flock is little yet.** The wind blows one way
  and does not veer; nothing is sheltered from it. No falcon comes of
  itself. Dusk does not deepen, and no display ends: birds go to
  roost when they are told to. A flock that arrives is the flock that
  is there, again. And the flock's way is still round a roost that is
  a circle, though no two crossings are alike.

## To repeat it

```sh
gcc -O2 -fopenmp -o out/bench apps/starlings/bench.c -lpng -lm
out/bench n=16384 T=240 out=out/flight     # the model as it is
out/bench n=16384 gust=0                   # in still air
out/bench n=16384 wind=0                   # gusts, and no air that moves
out/bench n=16384 dip_rate=0               # with no descents
out/bench n=16384 roost=150                # the paper's roost
out/bench n=16384 skew_lo=0.6 skew_hi=0.6  # a circuit that repeats
out/bench n=16384 sheet=0                  # with no sheet
out/bench n=16384 turn_flock=1             # a turn the flock's own
out/bench n=16384 back=0.2 back_lead=0     # a part does not come back
out/bench n=16384 hawk=60 hawk_stays=1 hawks=6 huddle=3   # the knots
node tests/flock.mjs out/flock.wasm --say  # the model's own code
gcc -O2 -o out/sky apps/starlings/sky.c -lm
out/sky                                    # the sky by the sun's height
out/sky ref                                # the numbers of tests/sky.mjs
out/sky pic 5 out/sky5.ppm                 # a picture, the sun 5 up
node tests/sky.mjs out/sky.wasm --say      # the sky's own code
```

The bench is the model said again in C, and `tests/flock.mjs` is what
holds the model's own code to the same numbers: a flock of 1,024 flown
by either in still air is one body 1.2 m apart, its headings alike by
0.99, in a slab 7 m thick.

## The papers

- Attanasi et al. 2014. Information transfer and behavioural inertia
  in starling flocks. *Nature Physics* 10.
- Ballerini et al. 2008a. Empirical investigation of starling flocks:
  a benchmark study in collective animal behaviour. *Animal
  Behaviour* 76.
- Ballerini et al. 2008b. Interaction ruling animal collective
  behavior depends on topological rather than metric distance. *PNAS*
  105.
- Ben-Gida, Kirchhefer, Taylor, Bezner-Kerr, Guglielmo, Kopp and
  Gurka 2013. Estimation of unsteady aerodynamics in the wake of a
  freely flying European starling. *PLoS ONE* 8.
- Bruneton and Neyret 2008. Precomputed atmospheric scattering.
  *Computer Graphics Forum* 27.
- Cavagna et al. 2010. Scale-free correlations in starling flocks.
  *PNAS* 107.
- Cavagna et al. 2022. Marginal speed confinement resolves the
  conflict between correlation and control in collective behaviour.
  *Nature Communications* 13.
- Cox and Munk 1954. Measurement of the roughness of the sea surface
  from photographs of the sun's glitter. *Journal of the Optical
  Society of America* 44.
- Freyer, Wilts and Stavenga 2021. Cortex thickness is key for the
  colors of iridescent starling feather barbules with a single,
  organized melanosome layer. *Frontiers in Ecology and Evolution* 9.
- Goodenough, Little, Carpenter and Hart 2017. Birds of a feather
  flock together: insights into starling murmuration behaviour
  revealed using citizen science. *PLoS ONE* 12.
- Hasselmann et al. 1973. Measurements of wind-wave growth and swell
  decay during the Joint North Sea Wave Project (JONSWAP). *Deutsche
  Hydrographische Zeitschrift*, Erganzungsheft A 8 (12).
- Hemelrijk and Hildenbrandt 2011. Some causes of the variable shape
  of flocks of birds. *PLoS ONE* 6.
- Hemelrijk and Hildenbrandt 2015. Diffusion and topological
  neighbours in flocks of starlings. *PLoS ONE* 10.
- Hemelrijk, van Zuidam and Hildenbrandt 2015. What underlies waves
  of agitation in starling flocks. *Behavioral Ecology and
  Sociobiology* 69.
- Hildenbrandt, Carere and Hemelrijk 2010. Self-organized aerial
  displays of thousands of starlings: a model. *Behavioral Ecology*
  21.
- Hillaire 2020. A scalable and production ready sky and atmosphere
  rendering technique. *Computer Graphics Forum* 39.
- Hsu, Meindl and Gilhousen 1994. Determining the power-law
  wind-profile exponent under near-neutral stability conditions at
  sea. *Journal of Applied Meteorology* 33.
- McCoy, Feo, Harvey and Prum 2018. Structural absorption by barbule
  microstructures of super black bird of paradise feathers. *Nature
  Communications* 9.
- Pearce, Miller, Rowlands and Turner 2014. Role of projection in the
  control of bird flocks. *PNAS* 111.
- Pennycuick, Akesson and Hedenstrom 2013. Air speeds of migrating
  birds observed by ornithodolite and compared with predictions from
  flight theory. *Journal of the Royal Society Interface* 10.
- Pomeroy and Heppner 1977. Laboratory determination of startle
  reaction time of the starling. *Animal Behaviour* 25.
- Procaccini et al. 2011. Propagating waves in starling flocks under
  predation. *Animal Behaviour* 82.
- Rayner, Viscardi, Ward and Speakman 2001. Aerodynamics and
  energetics of intermittent flight in birds. *American Zoologist*
  41.
- Storms, Carere, Zoratto and Hemelrijk 2019. Complex patterns of
  collective escape in starling flocks under predation. *Behavioral
  Ecology and Sociobiology* 73.
- Tobalske 1995. Neuromuscular control and kinematics of intermittent
  flight in the European starling (Sturnus vulgaris). *Journal of
  Experimental Biology* 198.
- Ward, Rayner, Moller, Jackson, Nachtigall and Speakman 1999. Heat
  transfer from starlings Sturnus vulgaris during flight. *Journal of
  Experimental Biology* 202.
- Ward, Moller, Rayner, Jackson, Bilo, Nachtigall and Speakman 2001.
  Metabolic power, mechanical power and efficiency during wind tunnel
  flight by the European starling Sturnus vulgaris. *Journal of
  Experimental Biology* 204.
