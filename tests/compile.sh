#!/bin/sh
# Holds the compiler in schwa (schwa/) to the compiler that Chez runs
# (meta/), from the tree's root (./build test runs this): each builds
# every file of tests/compile/, and the modules they make must be the
# same, to the byte. The compiler in schwa is a program, which Chez's
# builds first. One of those files is held to more: a call that is
# written out, and a let that names a variable again, must be the bytes
# of the same written by hand (tests/borrowed.mjs); and programs
# written at random, of numbers and of records in records, must return
# what they do with nothing borrowed (tests/borrowing.mjs); and in
# others, a place must be of the kind that its type says, however its
# variable is named and set (tests/narrowing.mjs); and data that is
# placed side by side must be one piece of the module's
# (tests/joined.mjs); and a field of a record in a record must be one
# load or store, and so where a call that is written out was given the
# record (tests/fields.mjs); and a buffer's thing by a count must be read
# and written by the count's bytes, with the buffer's address in the
# offset (tests/offsets.mjs); and an operator of two constants of a type
# must be the constant that the engine would work out, and a number
# given to a function that is written out a constant there, where the
# body never sets it (tests/known.mjs); and what a function's code can
# do without must not be in it, and it must return what it should all
# the same, as must functions written at random (tests/trimmed.mjs).
# Every program of the tree must be the same built by both, too: the
# apps, the games and the tests, each a module's top file. Then it
# builds itself: that must be the module that Chez's made of it, and
# built by itself it must build itself the same again; and so it must
# where its heap is past 2 GB of memory (tests/high.mjs).
set -e
cd "$(dirname "$0")/.."

scheme --script meta/build.ss schwa/schwac.schwa

# Builds a file with the compiler in schwa, which says what it wrote, or
# the mistake that it found: that is said here only if it fails.
by_schwa() {
  said="$(node tools/run.mjs "${3:-out/schwac.wasm}" "$1" "$2")" || {
    echo "$said"
    exit 1
  }
}

files=0
for file in tests/compile/*.schwa; do
  name="$(basename "$file" .schwa)"
  files=$((files + 1))
  scheme --script meta/build.ss "$file" "compile-$name" > /dev/null
  by_schwa "$file" out/schwac-out.wasm
  if ! cmp -s "out/compile-$name.wasm" out/schwac-out.wasm; then
    echo "FAIL the compilers build $file differently:"
    cmp "out/compile-$name.wasm" out/schwac-out.wasm | head -2
    exit 1
  fi
done
echo "the compiler in schwa builds $files files as Chez's does, to the byte"

# and of one of them, the bytes themselves: a call that is written out
# is what its body is, and a variable's other name is the variable
node tests/borrowed.mjs out/compile-borrowed.wasm
node tests/borrowing.mjs

# and programs written at random of a family's places: each is of the
# kind that its type says, or the program is refused
node tests/narrowing.mjs
node tests/presence.mjs
node tests/selection.mjs

# and of two more, their data: what is placed side by side is one piece
node tests/joined.mjs out/compile-joined.wasm out/compile-shared.wasm

# and of one more, a field of a record in a record: one load or store
node tests/fields.mjs out/compile-fields.wasm

# and of one more, a buffer's thing by a count: its address in the
# offset of one load or store
node tests/offsets.mjs out/compile-offsets.wasm

# and of one more, constants of a type: worked out as the engine would
node tests/known.mjs out/compile-known.wasm

# Updates keep the place through the load and the change.
node tests/updates.mjs out/compile-updates.wasm
node tests/ranges.mjs out/compile-ranges.wasm

# and of one more, code in fewer instructions than its forms: and and or
# with no jump, compares with 0, variables that are not needed
node tests/trimmed.mjs out/compile-trimmed.wasm

# and of one more, imports with a prefix: what they bring does what it
# does under its own name, and the module's names of the same are its
# own (tests/compile/prefixed.schwa says why these numbers)
said="$(node -e "
  const bytes = require('fs').readFileSync('out/compile-prefixed.wasm');
  WebAssembly.instantiate(bytes, {}).then(({ instance: { exports: e } }) =>
    console.log(e.area(3, 4), e.low(-3), e.counted()));")"
if [ "$said" != "67 1 57" ]; then
  echo "FAIL imports with a prefix: $said, not 67 1 57"
  exit 1
fi

# and every program of the tree: the apps, the games, the desktop and
# the tests, which are the files there that begin a module. Both build
# each, for no host, so with no shader: only the compiler in schwa
# writes one.
# The compiler that Chez runs may refuse a program for two reasons
# alone: it says that what the program has is the compiler in schwa's
# (an interruptible module, or the lanes of a vector of two or three),
# or the program has vectors of two or three floats, which it doesn't
# know. Any other refusal is a failure.
programs=0
alone=0
for file in $(grep -l "^(module " apps/*.schwa games/*.schwa desktop/*.schwa \
  tests/*.schwa)
do
  name="$(basename "$file" .schwa)"
  if ! said="$(scheme --script meta/build.ss "$file" "compile-$name" \
      2>&1)"; then
    case "$said" in
      *"compiler in schwa"*) alone=$((alone + 1)); continue ;;
    esac
    if grep -q "f32x[23]" "$file"; then
      alone=$((alone + 1))
      continue
    fi
    echo "FAIL the compiler that Chez runs refuses $file:"
    echo "$said" | head -3
    exit 1
  fi
  programs=$((programs + 1))
  by_schwa "$file" out/schwac-out.wasm
  if ! cmp -s "out/compile-$name.wasm" out/schwac-out.wasm; then
    echo "FAIL the compilers build $file differently:"
    cmp "out/compile-$name.wasm" out/schwac-out.wasm | head -2
    exit 1
  fi
done
echo "and the $programs programs of the tree: its apps, games, \
desktop and tests, and $alone that are the compiler in schwa's alone"

# and some of them once more built with checks, which both compilers
# take as one word, by itself or with a + between it and others: what a
# library asks (built-for? checks) for is then in the module
for name in units threads heap-checks kept-strings; do
  case "$name" in
    units|kept-strings) word=checks ;;
    threads) word=wasm+checks ;;
    heap-checks) word=names+checks ;;
  esac
  scheme --script meta/build.ss "tests/$name.schwa" "compile-$name" "$word" \
    > /dev/null
  node tools/run.mjs out/schwac.wasm "tests/$name.schwa" \
    out/schwac-out.wasm "$word" > /dev/null
  if ! cmp -s "out/compile-$name.wasm" out/schwac-out.wasm; then
    echo "FAIL the compilers build tests/$name.schwa with checks differently:"
    cmp "out/compile-$name.wasm" out/schwac-out.wasm | head -2
    exit 1
  fi
done
echo "and built to check themselves, four of the tests are the same by both"

# a word that a compiler doesn't know is refused, and not passed over;
# and one where the module's name may be is a word all the same
for word in chekcs wasm+chekcs; do
  if scheme --script meta/build.ss tests/traps.schwa compile-word "$word" \
      > /dev/null 2>&1 ||
     node tools/run.mjs out/schwac.wasm tests/traps.schwa \
       out/schwac-out.wasm "$word" > /dev/null; then
    echo "FAIL a module is built for $word, which nobody knows"
    exit 1
  fi
done
scheme --script meta/build.ss tests/threads.schwa wasm+checks > /dev/null
if ! cmp -s out/threads.wasm out/compile-threads.wasm; then
  echo "FAIL Chez: a build with checks and no name for the module"
  exit 1
fi
# and so by ./build: FOR's words hold for a module as text, and a word
# after an app's name is refused
FOR=wgsl+checks ./build wat beeps > /dev/null
if ! grep -q block-freed-twice out/beeps.wat ||
   ./build beeps checks > /dev/null 2>&1; then
  echo "FAIL ./build passes over a word that a module is built for"
  exit 1
fi
# and so is one that is said as an option of ./build program is, and
# checks for what makes no module of the caller's, or for what is kept
# or weighed: demo/ is left as it was
if scheme --script meta/build.ss tests/traps.schwa --checks \
     > /dev/null 2>&1; then
  echo "FAIL Chez: --checks is asked for, and nothing has it or says so"
  exit 1
fi
for what in schwac-native demo measure; do
  if FOR=wgsl+checks ./build $what > /dev/null 2>&1; then
    echo "FAIL ./build $what is asked for checks, and does not say no"
    exit 1
  fi
done
if grep -aq block-freed-twice demo/*.wasm; then
  echo "FAIL demo/ has a module that was built with checks"
  exit 1
fi
# FOR with no language in it leaves an app's shaders as they are
FOR=wgsl+checks ./build beeps > /dev/null
mv out/beeps.wasm out/compile-beeps.wasm
FOR=checks ./build beeps > /dev/null
if ! cmp -s out/beeps.wasm out/compile-beeps.wasm; then
  echo "FAIL FOR=checks ./build beeps is not what FOR=wgsl+checks makes"
  exit 1
fi
./build beeps > /dev/null
echo "and a word that nobody knows is refused"

by_schwa schwa/schwac.schwa out/schwac-self.wasm
if ! cmp -s out/schwac.wasm out/schwac-self.wasm; then
  echo "FAIL the compiler in schwa doesn't build itself as Chez builds it:"
  cmp out/schwac.wasm out/schwac-self.wasm | head -2
  exit 1
fi
by_schwa schwa/schwac.schwa out/schwac-self2.wasm out/schwac-self.wasm
if ! cmp -s out/schwac-self.wasm out/schwac-self2.wasm; then
  echo "FAIL built by itself, the compiler in schwa builds itself otherwise:"
  cmp out/schwac-self.wasm out/schwac-self2.wasm | head -2
  exit 1
fi
echo "and it builds itself as Chez builds it; built by itself, the same again"
node tests/high.mjs

# Limits count work across a build. Cancelling a session edit rolls
# back that statement and preserves earlier definitions.
node tests/expansion.mjs
by_schwa schwa/repl.schwa out/repl.wasm
node tests/cancel.mjs

# and a project in a folder of its own, built from there: a library is
# looked for in the working folder, and then in each that --lib says,
# in order; where none has it, the compiler says where it looked
cd tests/fixtures/elsewhere
said="$(node ../../../tools/run.mjs ../../../out/schwac.wasm --lib ../.. \
  film/main.schwa ../../../out/elsewhere.wasm)" || true
want="there is no library (meta prelude), schwa's own macros, which every \
build loads: no file meta/prelude.schwa here, nor in ../../; --lib FOLDER \
says where schwa's own files are"
if [ "$said" != "$want" ]; then
  echo "FAIL with no stack in the folders, the compiler says: $said"
  exit 1
fi
said="$(node ../../../tools/run.mjs ../../../out/schwac.wasm --lib ../../.. \
  film/main.schwa ../../../out/elsewhere.wasm)" || {
  echo "FAIL a project elsewhere doesn't build: $said"
  exit 1
}
status=0
node ../../../tools/run.mjs ../../../out/elsewhere.wasm || status=$?
cd ../../..
if [ "$status" != 34 ]; then
  echo "FAIL a project elsewhere, built, returns $status and not 34"
  exit 1
fi
cd tests/fixtures/elsewhere
said="$(node ../../../tools/run.mjs ../../../out/schwac.wasm --lib ../../.. \
  film/clips.schwa ../../../out/elsewhere.wasm)" || true
cd ../../..
want="film/clips.schwa:9: main: clip-stop is not defined
  in (clip-stop (clipped))"
if [ "$said" != "$want" ]; then
  echo "FAIL of a library that hides the stack's, the compiler says: $said"
  exit 1
fi
echo "and a project elsewhere, of its own files and the stack's (--lib)"

# and a file of several mistakes: the compiler in schwa goes on after
# each, to the next definition, and says them all in the order of the
# file, but none that only follows from one it said; and it writes no
# module, and fails (tests/fixtures/several.schwa and cascade.schwa)
folded() { printf '%s\n' "$1" | fold -s -w 80 | sed 's/ *$//'; }
for name in several cascade; do
  status=0
  said="$(node tools/run.mjs out/schwac.wasm "tests/fixtures/$name.schwa" \
    "out/$name.wasm")" || status=$?
  if [ "$status" != 1 ] || [ -e "out/$name.wasm" ]; then
    echo "FAIL tests/fixtures/$name.schwa is built, or fails with $status"
    exit 1
  fi
  if ! folded "$said" | cmp -s - "tests/fixtures/$name.txt"; then
    echo "FAIL of tests/fixtures/$name.schwa the compiler says otherwise:"
    folded "$said" | diff - "tests/fixtures/$name.txt" | head -6
    exit 1
  fi
done
# and a parameter that is set by a macro that stands for it is found as
# the call is written out, which is then done again: once for each, and
# not for each time that the call it is in is done again, or 12 deep in
# one another, of 4 parameters each, they are more than memory holds.
# A retry can also expose a new call before the one already seen.
{
  echo '(module (out deep))'
  echo '(macro (itself v) v)'
  echo '(func inline (extra [x i32]) -> i32 (+ x 5))'
  echo '(func inline (f0 [a i32] [b i32] [c i32] [d i32]) -> i32 a)'
  for i in $(seq 1 12); do
    echo "(func inline (f$i [a i32] [b i32] [c i32] [d i32]) -> i32"
    echo '  (when (= a 0) (drop (extra a)))'
    echo "  (let ([under (f$((i - 1)) 1 2 3 4)])"
    for v in a b c d; do echo "    (set! (itself $v) (+ $v 1))"; done
    echo "    (+ a under)))"
  done
  echo '(func (main) -> i32 (f12 1 2 3 4))'
  echo '(expose "main" main)'
} > out/deep.schwa
by_schwa out/deep.schwa out/deep-schwa.wasm
scheme --script meta/build.ss out/deep.schwa deep > /dev/null
if ! cmp -s out/deep.wasm out/deep-schwa.wasm; then
  echo "FAIL the compilers build out/deep.schwa differently"
  exit 1
fi
if [ "$(wc -c < out/deep.wasm)" -gt 1000 ]; then
  echo "FAIL out/deep.schwa is $(wc -c < out/deep.wasm) bytes"
  exit 1
fi
echo "and calls 12 deep, whose parameters are found to be set as they are \
written out, are $(wc -c < out/deep.wasm) bytes, by both"

# and of more than 20 it says the first 20 that it finds, in the order
# of the file: here the third is found first, by what the host is given
{
  echo '(module (out many)'
  echo '  (import (ggg base)))'
  for i in $(seq 1 25); do echo "(func (f$i [x i32]) -> i32 (+ x 0.5))"; done
  echo '(func (main) -> i32 (f3 1))'
  echo '(expose "main" main)'
} > out/many.schwa
want="$(for i in $(seq 1 20); do
  echo "out/many.schwa:$((i + 2)): f$i: 0.5 is not a whole number, for an i32"
  echo "  in (+ x 0.5)"
done
echo "the build stops at 20 mistakes: there may be more")"
said="$(node tools/run.mjs out/schwac.wasm out/many.schwa out/many.wasm)" ||
  true
if [ "$said" != "$want" ]; then
  echo "FAIL of 25 mistakes, the compiler says:"
  printf '%s\n' "$said" | head -6
  exit 1
fi
echo "and of a file of several mistakes it says each, up to 20, and none \
that follows from one"

# The read-only tool has its own Wasm imports and never writes a module.
./build tool
node tests/tool.mjs
node tests/describe.mjs
node tests/explain.mjs
node tests/language-card.mjs

# Checked prefix pilot. Compare both compilers, then run actual sessions.
node tests/layout-overflow.mjs
node tests/checked-prefix.mjs
node tests/checked-slices.mjs
node tests/checked-cost.mjs
node tests/checked-tool.mjs
node tests/rows.mjs
node tests/rows-tailwind.mjs
node tests/rows-tool.mjs
node tests/rows-session.mjs
node tests/sealed.mjs
node tests/sealed-session.mjs
node tests/nominal.mjs
node tests/nominal-session.mjs
node tests/loans.mjs
node tests/loans-session.mjs
node tests/regions.mjs
node tests/regions-session.mjs
node tests/vectors.mjs
node tests/effects.mjs
node tests/effects-session.mjs
node tools/sessions.mjs tests/fixtures/checked-session.schwa '(checked)'
node tests/checked-session.mjs
node tests/checked-library.mjs
node tests/library-session.mjs
node tests/point-wat.mjs
node tests/point-library.mjs
node tests/point-session.mjs
node tests/delivery.mjs
node tests/parcel.mjs
node tests/drawing.mjs
node tests/turntable.mjs
node tests/linear.mjs
node tests/linear-borrows.mjs
node tests/linear-fields.mjs
node tests/linear-session.mjs
node tests/existential.mjs
node tests/borrowed-predicate.mjs
node tests/jobs.mjs
node tests/stream-chain.mjs
node tests/existential-session.mjs
node schwa-review/check-m6e.mjs
node tests/composite.mjs
node tests/composite-session.mjs
node tests/destruction.mjs
node tests/release-parity.mjs
node tests/cleanup-bounds.mjs
