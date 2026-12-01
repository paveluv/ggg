#!/bin/sh
# Tests of command-line programs of the stack, run under Node, from the
# tree's root (./build test runs this):
#
# - tests/args.schwa is run with arguments, and must write them to a file
#   and return how many there were;
# - tests/read-forms.schwa reads every file of schwa in the tree with the
#   compiler's own reader, and what it reads must be what Chez's reader
#   reads of the same file (tests/forms.ss), to the bit; and of a file
#   with a mistake in it, it must say the mistake and return 1.
set -e
cd "$(dirname "$0")/.."

scheme --script meta/build.ss tests/args.schwa
status=0
node tools/run.mjs out/args.wasm out/args.txt one "two words" || status=$?
if [ "$status" != 3 ] || [ "$(cat out/args.txt)" != "one
two words" ]; then
  echo "FAIL args: status $status, and it wrote: $(cat out/args.txt)"
  exit 1
fi
echo "a program takes its arguments, writes a file and returns a status"

scheme --script meta/build.ss tests/read-forms.schwa
files=0
for file in $(find . -name '*.schwa' -not -path './out/*' | sort); do
  files=$((files + 1))
  node tools/run.mjs out/read-forms.wasm "$file" out/forms-schwa.txt
  scheme --script tests/forms.ss "$file" out/forms-chez.txt
  if ! cmp -s out/forms-schwa.txt out/forms-chez.txt; then
    echo "FAIL the readers differ on $file:"
    diff out/forms-schwa.txt out/forms-chez.txt | head -4 | cut -c1-200
    exit 1
  fi
done
echo "schwa's reader and Chez's agree on $files files"

printf '(a\n  (b c\n' > out/mistake.txt
status=0
said="$(node tools/run.mjs out/read-forms.wasm out/mistake.txt \
  out/forms-schwa.txt)" || status=$?
wanted="out/mistake.txt:2: a list that begins here never ends"
if [ "$status" != 1 ] || [ "$said" != "$wanted" ]; then
  echo "FAIL a mistake: status $status, and it said: $said"
  exit 1
fi
echo "a mistake in what is read is said, with its file and line"
