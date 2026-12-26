#!/bin/sh
# tests/swept.sh - a session's compiler that sweeps its memory at every
# answer (schwa/sweep.schwa), and has the host forget the pieces that
# nothing needs at each (schwa/link.schwa), where the one that is used
# does so now and then. What it gives back it spoils, so whatever is
# still of use to someone is missed at once. It must answer all that the
# session's tests ask as the other does.
#
#   sh tests/swept.sh        from the folder of the tree, whose compiler
#                            is built (out/schwac.wasm)
#
# It is built in a copy of the tree, out/swept, with two numbers in it
# changed. (tests/pieces.schwa is left out: a string whose piece was
# forgotten is given again, where Chez's compiler gives it once.)
set -e
rm -rf out/swept
mkdir -p out/swept/out
cp -r apps desktop examples games ggg host meta schwa tests tools out/swept/
cp out/schwac.wasm out/swept/out/
cd out/swept

change() {
  sed "s/^(const $2 $3)/(const $2 $4)/" "$1" > out/changed
  if cmp -s out/changed "$1"; then
    echo "FAIL $1 has no (const $2 $3)"
    exit 1
  fi
  cp out/changed "$1"
}
change schwa/sweep.schwa sweep-always 0 1
change schwa/session.schwa forget-after 64 0

schwac() {
  if ! node tools/run.mjs out/schwac.wasm "$@" > out/built.said 2>&1; then
    echo "FAIL $1 is not built: $(head -3 out/built.said)"
    exit 1
  fi
}
schwac schwa/repl.schwa out/repl.wasm
schwac desktop/core.schwa out/core.wasm
for app in apps/sand apps/starlings apps/widgets games/tailwind; do
  schwac "$app.schwa" "out/${app#*/}.wasm" wgsl
done

# Runs a test by itself, its words in a file, and says so if it fails.
each() {
  name=$1
  shift
  if "$@" > "out/$name.said" 2>&1; then
    echo done > "out/$name.done"
  else
    echo "FAIL $name, by a compiler that sweeps at every answer:"
    tail -6 "out/$name.said" | cut -c1-300
  fi
}
typed() {
  node tools/repl.mjs < "tests/$1.schwa" > "out/$1.txt" 2>&1
  cmp "out/$1.txt" "tests/$1.txt"
}
session() {
  node tools/repl.mjs "(ggg base)" "(ggg math)" < tests/session.schwa \
    2>&1 | fold -s -w 80 | sed 's/ *$//' > out/session.txt
  cmp out/session.txt tests/session.txt
}
# each line of tests/again.schwa that asks must answer 1
again() {
  node tools/repl.mjs < tests/again.schwa > out/again.txt 2>&1
  [ "$(grep -c '^> (= ' out/again.txt)" = "$(grep -c '^1$' out/again.txt)" ]
}
each rows node tests/rows-session.mjs &
each checked node tests/checked-session.mjs &
each session session &
each depends typed depends &
each tree typed tree &
each again again &
each load node tests/load.mjs out/load.txt &
each imports node tools/sessions.mjs tests/imports.schwa "(ggg base)" &
each threads node tests/session-threads.mjs &
each side node tests/side.mjs out/core.wasm &
each forever node tests/forever.mjs 1500 3 values &
wait
[ "$(ls out/*.done | wc -l)" -eq 11 ] || exit 1
echo "and so does a compiler that sweeps at every answer, and spoils what \
it gives back"
