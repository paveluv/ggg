#!/bin/sh
# Holds the compiler in schwa (schwa/) to the compiler that Chez runs
# (meta/), from the tree's root (./build test runs this): each builds
# every file of tests/compile/, and the modules they make must be the
# same, to the byte. The compiler in schwa is a program, which Chez's
# builds first.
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
