#!/bin/sh
# Checks that the apps and the games keep to the WebAssembly that every
# browser the stack is for can run, from the tree's root (./build test
# runs this). A module runs only where the engine has all that it uses,
# and some of what schwa can write is not everywhere yet: Safari, which
# is every browser on an iPhone, has no second memory, no memory or
# table of 64-bit addresses and no relaxed vector instructions. A
# library or a test may use those; what is put in demo/ may not.
set -e
cd "$(dirname "$0")/.."

checked=0
for top in apps/*.schwa games/*.schwa; do
  [ -e "$top" ] || continue
  # one that is interruptible is the compiler in schwa's alone to build,
  # which writes no text of a module to look through
  if grep -q "^(interruptible)" "$top"; then continue; fi
  # and so is one that names shaders of its own
  if grep -q "^(shader " "$top"; then continue; fi
  name="$(basename "$top" .schwa)"
  scheme --script meta/build.ss "$top" > /dev/null
  wat="out/$name.wat"
  memories="$(grep -c '^  (memory \|^  (import .* (memory ' "$wat" || true)"
  if [ "$memories" -gt 1 ]; then
    echo "FAIL $name has $memories memories, and Safari has one"
    exit 1
  fi
  if grep -q '^  (memory .* i64 \|(memory [0-9]* [0-9]* i64' "$wat"; then
    echo "FAIL $name has a memory of 64-bit addresses, and Safari none"
    exit 1
  fi
  if grep -q '(table [^ ]* i64 ' "$wat"; then
    echo "FAIL $name has a table numbered by an i64, and Safari none"
    exit 1
  fi
  if grep -q 'relaxed_' "$wat"; then
    echo "FAIL $name uses relaxed vector instructions, and Safari none"
    exit 1
  fi
  checked=$((checked + 1))
done
echo "$checked apps and games keep to what every browser runs"
