# Sound

Sounds that the program works out, and recordings. `who` says who gives
the memory, `none` for the heap ([memory.md](memory.md)). A function's
value, `(function instrument bell)`, is in [language.md](language.md).

## Sounds worked out

A sound is worked out (`ggg/sound.schwa`), or a recording (below). By
numbers, with the instrument of `ggg/arcade.schwa`:

```scheme
(buffer zap arcade 1)                   ; 96 bytes; what is 0 does nothing
(arcade! zap [wave wave-is-saw] [pitch 1400.0] [hold 0.04]
         [release 0.16] [slide -6.0])   ; once, in app-init
(arcade-play zap)                       ; half as loud as can be, middle
(arcade-play-at zap loud pan pitch)     ; pan -1 to 1; pitch: times its own
(arcade-play-after 0.09 zap loud pan pitch)   ; in 0.09 seconds, to the
                                        ; frame: for notes in a row
(let ([id (arcade-play-at hum 0.6 0.0 1.0)])   ; hum has [hold -1.0]
  (sound-set id sound-pitch 1.5)        ; also sound-loud, sound-pan
  (arcade-set! id low-pass 900.0)       ; any field, as it is heard
  (sound-stop id))                      ; it dies away; (sound-hush): all
```

Fields, in seconds and turns a second: `wave` (`wave-is-square`,
`-saw`, `-triangle`, `-sine`, `-noise`), `pitch`, `attack`, `hold`
(below 0: until stopped), `release`, `slide` (octaves a second),
`slide-more`, `jump` (half tones) at `jump-at`, `vibrato` (half tones)
and `vibrato-rate`, `duty` and `duty-sweep`, `again` (the pitch begins
over so often), `low-pass` with `low-pass-sweep` and `ring`,
`high-pass`.

An instrument of your own is a function of the kind `instrument`:

```scheme
(func (bell [v (@ voice)] [out (@ f32)] [frames i32] [rate f32]) -> i32
  ;; writes `frames` floats at `out`, all of them, silence after the
  ;; voice's end; returns whether the voice goes on
  ...)
(sound-play (function instrument bell) numbers loud pan pitch)
(sound-play-after wait (function instrument bell) numbers loud pan pitch)
```

`(voice.numbers v)` is the 96 bytes it was played with, floats, and
`(voice.state v)` 96 bytes of its own, all 0 when `(voice.age v)` is 0:
an instrument says what each is by a cast, `((@ arcade) (voice.numbers
v))`, a layout of its own. `(voice.age v)` is the frames made so far,
`(voice.pitch v)` what to multiply its pitch by, and `voice-released` in
`(voice.flags v)` says it was stopped. What it plays is given as floats:
`((@ f32) (+ songs k))` of a record of a layout that is all floats.
Shapes take a place in the turn, 0 up to 1, and the turns to a frame:
`(wave-sine p)`, `(wave-triangle p)`, `(wave-saw p dt)`, `(wave-square p
dt duty)`; `(noise! at)`; a `filter` with `filter-tune!`, `filter-low`,
`filter-high`. Read `arcade-voice` first, and `ff-cricket` of
`games/fireflies.schwa`: a small one of a game's own, a voice that goes
on and keeps its own time.

The module is instantiated twice: the game calls `sound-play` in one
instance, and instruments run in the other, on the device's thread,
with a memory of their own. So in an instrument, and in anything it
calls:

- **Nothing of the game is there.** Not its variables, not its
  buffers: only the voice. What an instrument needs is in its numbers.
- **No heap, no host's functions, no clock.** Time is `(voice.age v)`
  over `rate`. Never suppose a rate, or how many frames are asked for:
  the same samples must come of any.
- **Frame memory lasts until the instrument returns**: what it took is
  given back then.
- **Keep state in locals while the frames are made**, and write it
  back once, as `arcade-voice` does.

`(sound-sample! by numbers pitch out frames rate)` makes a voice's
samples where it is called, for a picture or a test; a test of sound
counts them (`tests/sound.schwa`).

## Recordings

A clip is frames in the game's memory (`ggg/clip.schwa`). As it plays,
it is sent across a piece at a time, half a second ahead, into a ring
on the sound side, one of `clip-decks` (4); there it is made to the
device's rate and added to the voices. Nothing it does is a click:
what was heard dies away under what begins, over a hundredth of a
second, and so does a change of how loud.

```scheme
(clip-new who frames rate sides kind)   ; silent, to be written in: kind
                                        ; clip-whole (i16) or clip-floats
(clip-init! c at frames rate sides kind)   ; of frames that are the app's
(clip-play c)                           ; from where it stands; 0 if four
                                        ; are heard already
(clip-stop c)                           ; it stands where it was heard
(clip-seek c seconds)                   ; and is heard from there, if it is
(clip-range c first end)                ; only these frames, or all: 0
                                        ; and (clip.frames c)
(clip-loud c 0.5)                       ; as it plays; 1 as recorded
(clip-now c)                            ; seconds: where it is heard now
(clip-on? c) (clip-seconds c) (clip-free! who c)
(impl (app-frame [t f64]) (clips-feed!))   ; once a frame, or nothing more
                                           ; is sent
(wav-load who path) (wav-read who at bytes)   ; a clip, or none
(wav-save who path c) (wav-size c) (wav-write! c at)
(wav-save-as who path c 24)             ; in 16 or 24 bits, or 32: floats
(mp3-load who path) (mp3-read who at bytes)   ; a clip of 16-bit frames
```

`(clip-range c first end)` keeps what is heard within the frames from
`first` up to `end`: an end past the last is the last. The clip's time
stays the recording's: `clip-seconds` is all of it, and a seek is to a
place of the whole, brought within the range; a clip that comes to the
range's end stops there, and played again begins at `first`. It may be
said as the clip plays, and what was sent already and is past the new
end is not heard.

A WAV is what a clip keeps, 16-bit or float, one side or two, so it is
read and written as it is. One of 24 bits is a clip of floats, which hold
such numbers exactly. The game side is never told what the sound
side heard: where a clip is, is the clock's, and one whose frames ran
out there (a long frame, a hidden page) goes on where they did.
`(sound-hush)` leaves clips alone. A module that imports `ggg/clip` has
its sound side fill `sound-room` and `sound-fill`, hooks of
`ggg/sound`; one that doesn't pays nothing for it.

A program reads and writes WAVs of any number of sides a piece at a
time, whatever their length up to a WAV's 4 GB (`ggg/wav-file.schwa`,
which needs no clip, and no sound side). Frames are f32s, a number for
each side:

```scheme
(when-some (w (wav-open who "take.wav"))   ; none: (wav-mistake) is why
  (wav-go! w (* 60 (wav-file.rate w)))     ; a minute into it: what is
  (let ([n (wav-take! w at 48000)]) ...)   ; before is not read; fewer
  (wav-close! w))                          ; frames only where it ends
(when-some (w (wav-make who "mix.wav" sides rate bits frames))
  (wav-put! w at n)                        ; and so on, `frames` in all
  (wav-close! w))                          ; whether all of it is there
(wav-file.sides w) (wav-file.bits w) (wav-file.frames w)
```

`bits` is 16, 24 or 32 (floats). A number past full scale is put at it,
and `wav-file.over` counts them. A file that was cut short has fewer
`frames` than its head says, `(wav-file.said w)`.

An MP3 is decoded here, whole, as it is read (`ggg/mp3.schwa`): MPEG-1,
2 and 2.5 of layer III, one side or two, at any rate of bits or of
samples, its ID3 tags passed over. A file of LAME's or of ffmpeg's is
as long as what was encoded, to the sample: what the encoder added
before and after, which its first frame says, is left out. Every
sample is within 1 of ffmpeg's (`tests/mp3.mjs`). Decoding is some
2,000 times as fast as the sound plays: 98 seconds of speech, an
MP3 of 1.6 MB, in 50 thousandths of a second (1,100 times with V8's
first compiler alone). It adds 19 KB to a module, and 47 KB of memory
for its tables, which the first file makes; a file is decoded in 30 KB
of memory that `who` gives for that while.
