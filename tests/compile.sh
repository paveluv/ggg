#!/bin/sh
# Holds the compiler in schwa (schwa/) to the compiler that Chez runs
# (meta/), from the tree's root (./build test runs this): each builds
# every file of tests/compile/, and the modules they make must be the
# same, to the byte. The compiler in schwa is a program, which Chez's
# builds first. So must the programs of the tree that the compiler in
# schwa has all the language for. Then it builds itself: that must be
# the module that Chez's made of it, and built by itself it must build
# itself the same again.
set -e
cd "$(dirname "$0")/.."

scheme --script meta/build.ss schwa/schwac.schwa
files=0
for file in tests/compile/*.schwa; do
  name="$(basename "$file" .schwa)"
  files=$((files + 1))
  scheme --script meta/build.ss "$file" "compile-$name" > /dev/null
  node tools/run.mjs out/schwac.wasm "$file" out/schwac-out.wasm
  if ! cmp -s "out/compile-$name.wasm" out/schwac-out.wasm; then
    echo "FAIL the compilers build $file differently:"
    cmp "out/compile-$name.wasm" out/schwac-out.wasm | head -2
    exit 1
  fi
done
echo "the compiler in schwa builds $files files as Chez's does, to the byte"

# and the programs of the tree that it has all the language for: the
# game, the apps and the tests of the compiler's own libraries
programs=0
for file in games/fireflies.schwa apps/demos.schwa apps/galaxy.schwa \
    tests/threads.schwa tests/recode.schwa tests/args.schwa \
    tests/read-forms.schwa; do
  name="$(basename "$file" .schwa)"
  programs=$((programs + 1))
  scheme --script meta/build.ss "$file" "compile-$name" > /dev/null
  node tools/run.mjs out/schwac.wasm "$file" out/schwac-out.wasm
  if ! cmp -s "out/compile-$name.wasm" out/schwac-out.wasm; then
    echo "FAIL the compilers build $file differently:"
    cmp "out/compile-$name.wasm" out/schwac-out.wasm | head -2
    exit 1
  fi
done
echo "and $programs programs of the tree, the game and the apps among them"

node tools/run.mjs out/schwac.wasm schwa/schwac.schwa out/schwac-self.wasm
if ! cmp -s out/schwac.wasm out/schwac-self.wasm; then
  echo "FAIL the compiler in schwa doesn't build itself as Chez builds it:"
  cmp out/schwac.wasm out/schwac-self.wasm | head -2
  exit 1
fi
node tools/run.mjs out/schwac-self.wasm schwa/schwac.schwa out/schwac-self2.wasm
if ! cmp -s out/schwac-self.wasm out/schwac-self2.wasm; then
  echo "FAIL built by itself, the compiler in schwa builds itself otherwise:"
  cmp out/schwac-self.wasm out/schwac-self2.wasm | head -2
  exit 1
fi
echo "and it builds itself as Chez builds it; built by itself, the same again"
