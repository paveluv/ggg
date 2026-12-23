#!/bin/sh
# tests/frames.sh HOST - what the host in C does with frames that are
# counted, for a host of out/ and the game that is built for it
# (tests/programs.sh runs this for each):
# - --frames N ends after the app's Nth frame, and --shot is of that one;
# - --fps R is a clock that goes by the frames: a game that is flown, by
#   steps that are waited for, draws the same twice, to the byte;
# - --record writes a picture of each, numbered from 0;
# - and from --start S on they are the ones of a run from the beginning,
#   though the game adds up the time between its frames;
# - a run that is asked for what can't be is refused, and one whose
#   steps are not over by its last frame says so.
set -e
host="$1"
to="out/frames-$host"
rm -rf "$to"
mkdir -p "$to"

fail() {
  echo "FAIL counted frames, by out/$host: $1"
  exit 1
}

fly() {
  "out/$host" tailwind --hidden --mute --size 320x200 --scale 1 --fps 30 \
    --do click:160:100,wait:100,key:d,wait:300,up:d "$@" 2>&1
}

fly --frames 40 --record "$to/all" > "$to/all.txt" & all=$!
fly --frames 40 --record "$to/again" > "$to/again.txt" & again=$!
fly --frames 10 --start 1 --record "$to/late" > "$to/late.txt" & late=$!
fly --frames 35 --shot "$to/35.png" --pixel 9:9 > "$to/35.txt" & at35=$!
fly --frames 5 --start 1 --shot "$to/late-5.png" --pixel 9:9 \
  > "$to/late-5.txt" & late5=$!
fly --frames 34 --shot "$to/34.png" > "$to/34.txt" & at34=$!
fly --frames 3 > "$to/3.txt" & at3=$!
for one in $all $again $late $at35 $late5 $at34 $at3; do
  wait "$one" || fail "a run fails: $(cat "$to"/*.txt | grep "^ggg" | head -3)"
done

[ "$(ls "$to/all" | wc -l)" -eq 40 ] && [ -e "$to/all/00000.png" ] \
  && [ -e "$to/all/00039.png" ] || fail "a recording of 40 has not 40"
diff -r "$to/all" "$to/again" > /dev/null ||
  fail "two recordings of one flight differ"
cmp -s "$to/all/00033.png" "$to/all/00034.png" &&
  fail "nothing moves from a frame to the next"
[ "$(ls "$to/late" | wc -l)" -eq 10 ] || fail "10 from 1 s on are not 10"
for k in 0 1 2 3 4 5 6 7 8 9; do
  cmp -s "$to/late/0000$k.png" "$to/all/0003$k.png" ||
    fail "frame $k from 1 s on is not frame 3$k from the beginning"
done
# the 35th is frame 34, the fifth of those from 1 s on
cmp -s "$to/35.png" "$to/late-5.png" ||
  fail "the 35th frame is not the fifth from 1 s on"
cmp -s "$to/35.png" "$to/34.png" && fail "the 35th frame is the 34th too"
grep -q "^pixel [0-9]* [0-9]* [0-9]*$" "$to/35.txt" ||
  fail "--pixel says nothing of the last frame"
grep -q '"frames":35,' "$to/35.txt" || fail "35 frames are not 35"
grep -q "^ggg: the last frame came before [0-9]* of the steps" "$to/3.txt" ||
  fail "nothing is said of steps that the last frame came before"
for wrong in "--frames 0" "--frames two" "--fps 0" "--record $to/x" \
  "--fps 30 --start 1"; do
  # the words of each are options and what they say
  # shellcheck disable=SC2086
  if "out/$host" tailwind --hidden --mute $wrong > /dev/null 2>&1; then
    fail "$wrong is taken"
  fi
done
echo "and counted frames are the same each time, on out/$host: the Nth is \
the Nth, by a clock of their own, and from a second on they are those of a \
run from the beginning"
