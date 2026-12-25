#!/bin/sh
# Tests of command-line programs of the stack, run under Node, from the
# tree's root (./build test runs this):
#
# - tests/args.schwa is run with arguments, and must write them to a file
#   and return how many there were;
# - tests/long-log.schwa writes 150 KB to its log, which must all come
#   to a reader of a pipe that is slow to read it;
# - tests/folders.schwa lists a folder of the tests', which must be its
#   names in order, a folder's with a slash, and the files' sizes; so
#   must the host with a window and no browser, and the host in C;
# - tests/streams.schwa reads its standard input as it comes, through a
#   pipe, from a file and from nothing, 3 MB of it to a reader that is
#   slow; writes to its standard output and error with nothing added,
#   in the order it logs; writes a file a frame at a time, adds to it
#   and reads it back; says why each of some calls failed, its kind and
#   the system's number; says the sizes of files of 2 GB and more, or
#   why it can't, and reads their first bytes; and is told that the
#   reader of its pipe is gone; tests/high-host.schwa has memory past
#   2 GB, and gives the host's functions addresses there, as
#   tests/high-host.mjs does those of the hosts in JavaScript;
#   tests/rows.schwa makes a picture with four threads and alone,
#   which must be the same; tests/traps.schwa traps four ways, and must
#   say in which functions, and one in a thread must end the program
#   that waits for it; tests/built.schwa says the commit it was
#   built at, and numbers by vectors and by products and sums that
#   stay apart; each by Node and with no engine, the same, and with no
#   engine built each way that ./build program can: for this machine's
#   processor, static, with its bounds checked under a limit of 800 MB
#   of addresses, without its names, with every function's frame;
#   and relaxed SIMD, which wasm2c makes no C of, is said so;
# - tests/misuse.schwa does something wrong with its memory, eighteen
#   ways: built with checks, each is to be said by its name, by Node and
#   with no engine; and tests/misuse-app.schwa, an app that does one of
#   five, is to be said to have stopped by that name on every host with
#   a window, or its sound to have;
# - tests/echo.schwa opens a stream over a connection to servers of
#   tests/net.mjs's, on this machine, and sends and reads 3 MB both ways,
#   by a name and by addresses of both kinds; and says why a connection
#   was refused, ended or reset; by Node and with no engine;
# - tests/get.schwa downloads URLs from servers of tests/http.mjs's, over
#   HTTP/1.1: bodies by their length, in chunks and to the end; a 1xx,
#   a 204, a 404; redirects; and says what is wrong with an answer that
#   is wrong, in words; by Node and with no engine;
# - tests/get.schwa downloads URLs over HTTPS, TLS 1.3 and 1.2 written
#   in schwa, from servers of tests/tls.mjs's: each cipher of each,
#   each way of signing, each group, a HelloRetryRequest, a
#   CertificateRequest, a KeyUpdate, a byte at a time, 10 MB; and says
#   what is wrong, in words, a downgrade on the way among it; by Node
#   and with no engine; and all of these three built with checks, by Node,
#   where what is read after it was given back is seen; and that a
#   stream ends where the host has no more of chance to give;
# - tests/same-bits.schwa works out the functions of f64s of
#   ggg/math.schwa and ggg/hyperbolic.schwa at many numbers, and the
#   hash of their bits must be the one written here, by Node and with
#   no engine;
# - tests/read-forms.schwa reads every file of schwa in the tree with the
#   compiler's own reader, and what it reads must be what the reader of
#   the compiler that Chez runs reads of the same file (tests/forms.ss),
#   to the bit; and of a file with a mistake in it, each must say the
#   mistake in the same words and return 1;
# - tests/recode.schwa reads every module that is in out/ by then into
#   a tree with the compiler's own decoder, and writes the tree with its
#   encoder: what it writes must be the bytes it read, which the
#   compiler that Chez runs assembled;
# - a session (tools/repl.mjs) is sent tests/session.schwa, a statement
#   at a time, and must answer what tests/session.txt says: functions
#   that are defined again, mistakes that change nothing, libraries
#   imported as it goes, a library's hook filled. So is
#   tests/depends.schwa, with tests/depends.txt: what is built again
#   when something changes, which is what was made of it and no more;
#   tests/tree.schwa, with tests/tree.txt: sessions below a session,
#   each with a memory of its own, which have its names and what it
#   defines again, and none of each other's; and tests/load.mjs, with
#   tests/load.txt: files loaded into a session as its own, and loaded
#   again as they change, statements for one of their libraries, and
#   libraries that every session has loaded again, for all at once.
#   The session's compiler is the one in schwa, and the one that Chez
#   runs is held to it where the two do the same: both are sent
#   tests/pieces.schwa, and must answer every statement the same, a
#   piece to the byte (tools/sessions.mjs), and a mistake in what is
#   read, or a definition's word that is mistaken, in the same words;
#   and in both, a library that is mended after a mistake can be
#   imported again (tests/mended.mjs), and what is given again as
#   something else is seen in all that was made of it
#   (tests/again.schwa).
#   Imports that are refused, those of tests/imports.schwa, leave
#   nothing of what they loaded.
#   A session's threads run what it defines again, and write what its
#   data begins as only once; they are as they were after a statement
#   that was stopped in a lock or in a job, or that trapped in one of
#   them, over and over (tests/session-threads.mjs). It can go on for
#   ever: thousands of definitions by chance, in sessions that begin and
#   end, which lay out many times the memory that there is, and whatever
#   there is after each has what it should; and an app opened and closed,
#   a library changed and loaded and statements built, over and over,
#   for all of which the compiler takes no more memory, and the host is
#   to keep no more pieces (tests/forever.mjs). And the tests above pass
#   with a compiler that gives back at every answer what nothing holds,
#   and spoils it (tests/swept.sh);
# - the scripts that build, run and test a project in a folder of its own
#   say what went wrong: a test that fails, a file that is not there; and
#   every file of a folder is checked (tests/tools.mjs);
# - tests/mistakes.schwa is programs with a mistake each, or none: both
#   compilers build each one, and must say of it what tests/mistakes.txt
#   has, in the same words, with the line that the mistake is on, but
#   for those whose mistake is found by what each way through a function
#   shows, which the compiler in schwa alone follows (tests/judged.mjs);
#   and so are files whose headers are mistaken
#   (tests/fixtures/headers.schwa, tests/headers.mjs), which must be
#   said as tests/fixtures/headers.txt has them. A value of such a
#   program that is given a name where it stands is to change no answer
#   (tests/naming.mjs);
# - a module that is interruptible (tests/stops.schwa) is stopped in
#   every kind of code that goes round, made to wait, and left to
#   finish (tests/stops.mjs); a stop where it comes, and a stack that
#   runs out, leave the heap whole and what is kept in it
#   (tests/whole.mjs); a session's statement is stopped as ctrl-C stops
#   it (tests/interrupt.mjs); and the compiler built interruptible
#   builds the compiler as it is;
# - a module's shaders are written of its functions, for a host that
#   takes WGSL, and what a GPU can't do is refused (tests/shade.mjs);
#   where there is a browser, its own compiler is given the shaders,
#   the test's and a game's, each with a pipeline that draws or one
#   that computes, and the test's that compute are run on its GPU, for
#   the numbers that the same functions give on the CPU, those of
#   numbers written out among them, which WGSL would refuse
#   (tests/shade.html); and the console is run there, for what the host
#   does with the shaders that a session gives it: only those that are
#   another are made again, one that the GPU refuses leaves what was
#   drawing as it drew, what a statement does once after a shader was
#   changed is done by the shader as it is then, and a paint that a
#   statement which only runs is the first to use is in the shader that
#   it draws by (tests/rewrite.js);
# - the same shaders are written in SPIR-V, each a module that Vulkan
#   takes and smaller than another compiler's of its WGSL, and a module
#   is built for the languages that its command line says
#   (tests/spirv.mjs); where the host on Vulkan is built they are run
#   on its GPU, for what the same say and draw by WGSL;
# - and in MSL, Metal's language, which Metal takes every one of and
#   runs the tests' own in, where there is a Mac (tests/msl.mjs); where
#   the host on Metal is built there, the apps are run on it for the
#   same;
# - a game is played for what it says is to be heard: its meadow, a
#   catch, a level, the moths, a crack, the jar's breaking, each in its
#   turn and within 1; the module is two instances there, the game and
#   its sound side, as in a browser (tests/fireflies.mjs);
# - another game is flown by a hand that sees nothing, through games
#   that end and begin again, and under each of its three great
#   machines until one is shot down (tests/tailwind.mjs); and loaded
#   into a session as its own, its files and libraries, it draws the
#   frames that its module draws, to the byte; and so it does beside
#   Fireflies, each in a session of its own below another, with bodies
#   of its own for the shell's hooks (tests/open.mjs); and apps side by
#   side so, below a desktop's core, are each given the shaders of their
#   modules, and none of the other's (tests/side.mjs); and where there
#   is a browser, on a desktop each in a window, a thread and a GPU
#   device of its own, told the pointer and the keys apart, closed and
#   stopped by their buttons, made smaller, saying on their bars how
#   they draw, and heard; and Monitor told how each draws, and an app
#   alone in another page; and a console of an app's, or of the
#   desktop's own; and the bars, menus and launcher that the desktop
#   draws (tests/desktop.js, tests/desktop-apps.js,
#   tests/desktop-windows.js, tests/desktop-bars.js, tests/desktop-sound.js,
#   tests/desktop-monitor.js, tests/desktop-console.js,
#   tests/desktop-theme.js); and an app there has threads of its own,
#   which end with it (tests/desktop-threads.js); and a library of
#   ggg's whose file has changed is loaded again under apps at work,
#   which go on by the new one, seen, heard and in every thread
#   (tests/desktop-reload.js, and those of the sound and the threads);
# - and where there is a browser, an app that is heard is run there,
#   with nobody to hear: its sound side is made in the thread that the
#   browser has for a sound device, once a key is pressed, and makes
#   the frames of what the page sends it, a recording's too
#   (tests/beeps.js);
# - text past ASCII is drawn and read back on every host there is here
#   (tests/letters.schwa): German, Latin Extended-A, quotes, dashes and
#   guillemets, each within the box that gfx says it has, and the
#   stand-in for a character that no font has and for bytes that are
#   no UTF-8, with the widths that the characters' advances add up to;
#   and, where a module imports ggg/unicode, any other character as
#   itself (tests/scripts.schwa): Greek, Cyrillic, Chinese, Japanese,
#   Korean, arrows and signs of mathematics, each within its box and in
#   a font that has it, and the atlas emptied once it is near full,
#   with no glyph lost;
# - what gfx draws in a group is moved, turned and sized with it, its
#   text and clips too, and what it draws onto a texture is what it
#   draws on the screen, on every host there is here
#   (tests/groups.schwa);
# - and where the host with a window and no browser has its packages
#   (host/node-sdl/) and there is a screen, the apps are run there, in
#   a window that is never shown and with nothing heard
#   (tests/window.mjs);
# - and where the host in C has its libraries unpacked (host/c/) and
#   there is a screen, it is built, and runs the apps so too: a frame of
#   the directory, a game heard, an app left for another and gone back
#   to, a recording heard, threads, a test's own shaders, for what they
#   say of the GPU, and the console: statements typed to it, one that
#   never ends stopped, and what its session draws; and there and on
#   Vulkan a game is recorded, each frame a picture, by a clock of the
#   frames' own (tests/frames.sh);
# - and where Vulkan's headers are too, the same host on Vulkan itself,
#   with no compiler of WGSL in it: the apps made again with their
#   shaders in SPIR-V, and run so; a frame of it held to the other
#   host's, byte for byte; and textures that no GPU makes, which stop
#   the app that asks and not the host (tests/oversized.schwa);
# - and each of those hosts runs a program with no window: one that
#   computes on the GPU, whose buffers are written between its runs and
#   read once they are done, and which writes a file
#   (tests/compute.schwa); it is made a binary with no engine in it too;
#   and the programs above, that read and write files, trap, have
#   threads and memory past 2 GB, do there what they do under Node;
# - and that host two ways more, where what each needs is unpacked, an
#   app's code being compiled ahead of time: by an engine that then only
#   runs it, and with no engine, the module made into C; each for what a
#   test's own shaders say, and a frame held to the first's.
set -e
cd "$(dirname "$0")/.."
# what tests/pictures.schwa says on every host that draws it
pictures_said="pictures 0 60 120 180 90 90 30 90 344 60 0 180 159 96 51 153"
pictures_said="$pictures_said 250 204 40 120 200"

# Whether there is a screen to open a window on: X11's or Wayland's
# says so; a Mac's is taken to be there.
screen() {
  [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] || [ "$(uname)" = Darwin ]
}

# Whether a host says that tests/misuse-app.schwa, built with checks,
# stopped, or its sound, and in the functions that each of its mistakes
# is known by:
# $1 is the host, for the words of a failure, and what follows runs the
# app there, with the argument that comes last.
app_misuses() {
  host="$1"
  shift
  while read -r how functions; do
    said="$("$@" "$how" 2>&1 < /dev/null)" || true
    if ! echo "$said" |
        grep -q "\(stopped\|its sound\): .*, in $functions"; then
      echo "FAIL $host does not say what an app that checks itself did \
wrong ($how):"
      echo "$said" | grep -v "^\[debug\|^Warning: max" | head -6
      exit 1
    fi
  done <<EOF
freed-twice block-freed-twice <
deep written-past-a-block <.* < next-level < past-the-foes < app-draw
kept written-past-a-block <.* < frame-turn! <
late log-late < app-draw
heard block-freed-twice <.* < rings-twice <.* < sound-fill\( <\|$\)
EOF
}

# The app in a browser, whose page is given the argument, and a key, or
# nothing would be heard.
misuse_page() {
  node --experimental-websocket tools/shot.mjs misuse-app --no-picture \
    --ms 600 --do key:a,wait:400 \
    --page "host/web/index.html?app=misuse-app&headless&arg=$1"
}

# Whether tint is here and writes SPIR-V: Dawn's as it is built for a
# Mac writes Metal's language and not that.
tint_spirv() {
  [ -x host/c/unpacked/dawn/bin/tint ] &&
    ! host/c/unpacked/dawn/bin/tint --format spirv 2>&1 |
      grep -q "invalid value"
}

# Leaves what this shell runs from here on 800 MB of addresses. A Mac's
# process has hundreds of GB of them as it begins, the system's own, and
# a limit there is refused that is not above those: it is as much more.
few_addresses() {
  begun=0
  if [ "$(uname)" = Darwin ]; then begun="$(ps -o vsz= -p $$)"; fi
  ulimit -v $((begun + 819200))
}

scheme --script meta/build.ss tests/args.schwa
status=0
node tools/run.mjs out/args.wasm out/args.txt one "two words" || status=$?
if [ "$status" != 3 ] || [ "$(cat out/args.txt)" != "one
two words" ]; then
  echo "FAIL args: status $status, and it wrote: $(cat out/args.txt)"
  exit 1
fi
echo "a program takes its arguments, writes a file and returns a status"

# what a program logs comes whole to a pipe that is read slowly
node tools/run.mjs out/schwac.wasm tests/long-log.schwa out/long-log.wasm \
  > /dev/null
bytes="$(node tools/run.mjs out/long-log.wasm | (sleep 0.3; cat) | wc -c)"
if [ "$bytes" -ne 150005 ]; then
  echo "FAIL a log of 150005 bytes came to a slow pipe as $bytes"
  exit 1
fi
echo "a log of 150 KB comes whole to a pipe that is read slowly"

# a folder's list, in a program built by the compiler that Chez runs
scheme --script meta/build.ss tests/folders.schwa > /dev/null
folders="listed: B.txt 4 a.txt 2 inner/ -1; inner: c.txt 4; a file: none; \
nothing: none; times 1"
said="$(node tools/run.mjs out/folders.wasm)"
if [ "$said" != "$folders" ]; then
  echo "FAIL folders: it said: $said"
  exit 1
fi
echo "a program lists a folder: its names in order, a folder's, sizes"

# Whether a program can be made a binary with no engine in it here.
wasm2c_here() {
  [ -e host/c/unpacked/wabt/bin/wasm2c ] || command -v wasm2c > /dev/null
}

# A program's open files (tests/streams.schwa), run by the command that
# the arguments say: what it must say, and write, each way.
streams() {
  mkdir -p out/streams
  rm -f out/streams/locked
  echo secret > out/streams/locked
  chmod 000 out/streams/locked
  # a file of no blocks, all of it a hole
  dd if=/dev/null of=out/streams/huge bs=1 count=0 seek=4294967306 \
    2> /dev/null
  printf 'one\ntwo' > out/streams/want
  printf 'one\ntwo' | "$@" cat > out/streams/got 2> out/streams/err
  if ! cmp -s out/streams/got out/streams/want ||
     [ "$(cat out/streams/err)" != "read 7 bytes" ]; then
    echo "FAIL $*: its input to its output: $(cat out/streams/got) \
($(cat out/streams/err))"
    exit 1
  fi
  said="$("$@" cat < /dev/null 2>&1)"
  if [ "$said" != "read 0 bytes" ]; then
    echo "FAIL $*: an input of nothing: $said"
    exit 1
  fi
  head -c 3000000 /dev/urandom > out/streams/big
  cat out/streams/big | "$@" cat 2> /dev/null > out/streams/got
  "$@" cat < out/streams/big 2> /dev/null | (sleep 0.3; cat) \
    > out/streams/slow
  if ! cmp -s out/streams/got out/streams/big ||
     ! cmp -s out/streams/slow out/streams/big; then
    echo "FAIL $*: 3 MB through a pipe, and to a reader that is slow"
    exit 1
  fi
  said="$(printf 'a\nb\nc\n' | "$@" all)"
  if [ "$said" != "6 bytes, 3 lines" ]; then
    echo "FAIL $*: its input whole: $said"
    exit 1
  fi
  frames="frame 0
frame 1
frame 2
frame 3
frame 4
frame 5
frame 6
frame 7
frame 8
frame 9"
  said="$("$@" frames out/streams/frames.txt)"
  if [ "$said" != "$frames
12 pieces" ] || [ "$(cat out/streams/frames.txt)" != "$frames" ]; then
    echo "FAIL $*: a file a frame at a time: $said"
    exit 1
  fi
  printf 'one\ntwo, and the rest of two\nthree\nfour' > out/streams/want
  "$@" log > out/streams/got
  if ! cmp -s out/streams/got out/streams/want; then
    echo "FAIL $*: what it logs and writes, out of order: \
$(cat out/streams/got)"
    exit 1
  fi
  why="fresh: 0 0 nothing failed
open a file that is not there: 2 2 no such file or folder
the size of a file that is not there: 2 2 no such file or folder
the size of a file of 4 GB and 10 bytes: 13 27 too big a file
open a folder to write it: 4 21 it is a folder
open a path through a file: 5 20 a part of the path is no folder
open a file that nobody may read: 3 13 no permission
read a file that is not open: 9 9 no such open file, or not one to use so
read a file opened to write: 9 9 no such open file, or not one to use so
read a folder: 4 21 it is a folder
read a folder whole: 4 21 it is a folder
write a file in a folder that is not there: 2 2 no such file or folder
make a file that is there: 14 17 there is one already
make a folder that is there: 14 17 there is one already
make a folder in one that is not there: 2 2 no such file or folder
make a folder where a file is: 14 17 there is one already
make a folder in a file: 5 20 a part of the path is no folder
give what is not there a name: 2 2 no such file or folder
read a place in a file that is not open: 9 9 no such open file, or not one \
to use so
how long a file is that is not open: 9 9 no such open file, or not one to \
use so
how long a folder is: 4 0 it is a folder
still so after a call that succeeds: 4"
  said="$("$@" why)"
  # whoever may read anything reads the file that nobody may
  if [ "$(id -u)" = 0 ]; then
    why="$(echo "$why" | grep -v 'nobody may')"
    said="$(echo "$said" | grep -v 'nobody may')"
  fi
  if [ "$said" != "$why" ]; then
    echo "FAIL $*: why calls failed:"
    echo "$said"
    exit 1
  fi
  # files of 2 GB and more, of which nothing is on the disk but how long
  # they are said to be: such a size is no i32
  mkdir -p out/streams/sized
  node -e "
    const fs = require('fs');
    for (const [name, size] of [['one', 2 ** 31 - 1], ['three', 5 * 2 ** 30],
                                ['two', 2 ** 31]]) {
      fs.writeFileSync('out/streams/sized/' + name, 'head');
      fs.truncateSync('out/streams/sized/' + name, size);
    }"
  said="$("$@" sizes 2>&1)" || true
  rm -r out/streams/sized
  if [ "$said" != "one: 2147483647 bytes, head, listed as 2147483647
three: -1 too big a file, head, listed as 5368709120
two: -1 too big a file, head, listed as 2147483648" ]; then
    echo "FAIL $*: the sizes of big files: $said"
    exit 1
  fi
  # and one of 5 GB, read from places in it; folders made, and names given
  rm -rf out/streams/made
  node -e "
    const fs = require('fs');
    const h = fs.openSync('out/streams/far', 'w');
    fs.writeSync(h, 'the head');
    fs.writeSync(h, 'the tail', 5 * 2 ** 30);"
  said="$(echo x | "$@" places 2>&1)" || true
  if [ "$said" != '8 "the tail"
3 "e h"
3 "ail"
0 ""
0 ""
-1 ""
4 the , of 5368709128
a pipe: -1 -1
again: -1
old: new; new: -1' ] || [ ! -d out/streams/made/of/several ] ||
     [ ! -d out/streams/made/more ]; then
    echo "FAIL $*: places in a file, folders and names: $said"
    exit 1
  fi
  rm -r out/streams/far out/streams/made
  "$@" yes 2> out/streams/err | head -c 10 > /dev/null
  if [ "$(cat out/streams/err)" != "stopped: the pipe's reader is gone" ]
  then
    echo "FAIL $*: a pipe whose reader is gone: $(cat out/streams/err)"
    exit 1
  fi
}

# A program whose memory is past 2 GB (tests/high-host.schwa), run by the
# command that the arguments say: every function of the host's that it
# gives an address there does what it is to.
high() {
  rm -rf out/high
  mkdir -p out/high
  if ! said="$("$@" "a text, zwölf" 2>&1)" ||
     [ "$(echo "$said" | grep -c ': yes$')" != 11 ]; then
    echo "FAIL $*: with memory past 2 GB:"
    echo "$said"
    exit 1
  fi
}

# What a program says where it traps (tests/traps.schwa), run by the
# command that the first argument says: the functions that it is to
# name, the innermost first, of each of three traps; and calls 5,000
# deep, which are not too deep.
traps() {
  runner="$1"
  shift
  for how in unreachable beyond deep; do
    want="$1"
    shift
    said="$($runner "$how" 2>&1)" && status=0 || status=$?
    if [ "$status" != 70 ] || ! echo "$said" | grep -qx "  in $want"; then
      echo "FAIL $runner: a trap, $how: status $status:"
      echo "$said"
      exit 1
    fi
  done
  said="$($runner far 2>&1)" && status=0 || status=$?
  if [ "$status" != 0 ]; then
    echo "FAIL $runner: calls 5,000 deep: status $status: $said"
    exit 1
  fi
}

# A program that computes on the GPU with no window
# (tests/compute.schwa), run by the command that follows the first
# argument: what it says, the file that it writes, and the statuses it
# ends with. A trap names its functions as the first argument has them,
# or none if that is "".
computes() {
  named="$1"
  shift
  rm -f out/compute.bin
  said="$("$@" out/compute.bin 2>&1)" && status=0 || status=$?
  # what Dawn says of the graphics card's limits is none of the program's
  said="$(echo "$said" | grep -v "^Warning: max")"
  if [ "$status" != 0 ] || [ "$said" != "steps: 0 cells are wrong
past its end: 0 0
by the module: 2 3 1 groups, 48 cells
by a shader: 3 1 2 groups, 48 cells" ] ||
     [ "$(wc -c < out/compute.bin | tr -d ' ')" != 16384 ]; then
    echo "FAIL $*: a program that computes: status $status: $said"
    exit 1
  fi
  said="$("$@" out/compute.bin trap 2>&1)" && status=0 || status=$?
  if [ "$status" != 70 ] ||
     ! echo "$said" | grep -q "^compute: .*nreachable" ||
     { [ -n "$named" ] && ! echo "$said" | grep -qx "  in $named"; }; then
    echo "FAIL $*: its trap: status $status: $said"
    exit 1
  fi
  said="$("$@" out/compute.bin status 2>&1)" && status=0 || status=$?
  if [ "$status" != 7 ]; then
    echo "FAIL $*: a status of 7 is said as $status: $said"
    exit 1
  fi
  said="$("$@" out/compute.bin bad 2>&1)" && status=0 || status=$?
  if [ "$status" != 70 ] ||
     ! echo "$said" | grep -q "a shader is run that does not compute"; then
    echo "FAIL $*: a shader that there is not: status $status: $said"
    exit 1
  fi
}
computed="a-trap-named-so < main"

# Runs tests/misuse.schwa, built with checks, by a runner: each of the
# mistakes is to stop it in the function that is named for it.
misuses() {
  while read -r how name; do
    said="$("$@" "$how" 2>&1 < /dev/null)" && status=0 || status=$?
    if [ "$status" != 70 ] || ! echo "$said" | grep -q "^  in $name <"; then
      echo "FAIL $*: $how was to stop in $name: status $status:"
      echo "$said"
      exit 1
    fi
  done <<EOF
freed-twice block-freed-twice
another-size freed-with-another-size
past written-past-a-block
before written-before-a-block
no-block no-such-block
after written-after-free
used-after block-used-after-free
arena arena-used-after-free
never-set freed-or-never-set
mark no-such-mark
frame frame-used-up
memory memory-used-up
late-log late-log
late-size late-size
late-remove late-remove
late-read late-read
late-write late-write
late-put freed-or-never-set
EOF
}

node tools/run.mjs out/schwac.wasm tests/misuse.schwa out/misuse.wasm \
  checks > /dev/null
misuses node tools/run.mjs out/misuse.wasm
# and of its tests, the one that did each is said, and no other
said="$(node tools/test.mjs out/misuse.wasm 2>&1)" || true
if [ "$(echo "$said" | sed 's/ < .*//')" != \
"FAIL a-block-freed-twice: unreachable
  in block-freed-twice
FAIL an-element-kept-while-it-grows: unreachable
  in written-after-free
FAIL a-table-that-is-kept: unreachable
  in written-past-a-block
FAIL a-record-of-the-last-frame: unreachable
  in written-after-its-frame
1 of 5 tests pass (out/misuse.wasm)" ]; then
  echo "FAIL tests that do wrong with memory: which did what is not said:"
  echo "$said"
  exit 1
fi
node tools/run.mjs out/schwac.wasm tests/streams.schwa out/streams.wasm \
  > /dev/null
node tools/run.mjs out/schwac.wasm tests/rows.schwa out/rows.wasm > /dev/null
node tools/run.mjs out/schwac.wasm tests/traps.schwa out/traps.wasm \
  > /dev/null
node tools/run.mjs out/schwac.wasm tests/built.schwa out/built.wasm \
  > /dev/null
node tools/run.mjs out/schwac.wasm tests/high-host.schwa \
  out/high-host.wasm > /dev/null
rows="rows: the same with four threads as alone; more than one took part"
streams node tools/run.mjs out/streams.wasm
# and once more with checks, which look at what it gives back
node tools/run.mjs out/schwac.wasm tests/streams.schwa \
  out/streams-checks.wasm checks > /dev/null
streams node tools/run.mjs out/streams-checks.wasm
high node tools/run.mjs out/high-host.wasm
said="$(node tools/run.mjs out/rows.wasm)"
if [ "$said" != "$rows" ]; then
  echo "FAIL rows of a picture by threads, under Node: $said"
  exit 1
fi
named="innermost < between < outermost < main"
traps "node tools/run.mjs out/traps.wasm" "$named" "$named" deeper
# a trap in a thread, which ends the program, whose first thread waits
# in the module
said="$(node tools/run.mjs out/traps.wasm thread 2>&1)" && status=0 ||
  status=$?
if [ "$status" != 70 ] || [ "$said" != "out/traps.wasm: unreachable
  in innermost < between < outermost < in-thread < thread-run" ]; then
  echo "FAIL a trap in a thread, under Node: status $status: $said"
  exit 1
fi
said="$(node tools/run.mjs out/built.wasm)"
if [ "$said" != "built: nothing
vectors: 29
fused: no" ] ||
   [ "$(node tools/run.mjs out/schwac.wasm --version)" != schwac ]; then
  echo "FAIL what a program says of how it was built, under Node: $said"
  exit 1
fi
if wasm2c_here; then
  ./build program tests/streams.schwa > /dev/null
  streams out/streams-program
  ./build program tests/high-host.schwa > /dev/null
  high out/high-host-program
  ./build program tests/rows.schwa > /dev/null
  said="$(out/rows-program)"
  if [ "$said" != "$rows" ]; then
    echo "FAIL rows of a picture by threads, with no engine: $said"
    exit 1
  fi
  # the C compiler writes a small function out in the one that calls it,
  # which is named; and every function, built so
  ./build program tests/traps.schwa > /dev/null
  traps out/traps-program main main deeper
  said="$(out/traps-program thread 2>&1)" && status=0 || status=$?
  if [ "$status" != 70 ] ||
     ! echo "$said" | grep -qx "  in in-thread < thread"; then
    echo "FAIL a trap in a thread, with no engine: status $status: $said"
    exit 1
  fi
  ./build program tests/traps.schwa --debug > /dev/null
  traps out/traps-program "$named" "$named" deeper
  ./build program tests/traps.schwa --strip > /dev/null
  if out/traps-program unreachable 2>&1 | grep -q "  in "; then
    echo "FAIL a program built --strip names the functions of a trap"
    exit 1
  fi
  if ./build program tests/traps.schwa --checks --strip \
      > /dev/null 2>&1; then
    echo "FAIL a program is built with checks and none of the names that \
say a mistake"
    exit 1
  fi
  # built with checks, or with names for a trap's functions: those that
  # only trap do the same, and are to stay apart. Without the word it
  # does not check, and frees a block twice
  ./build program tests/misuse.schwa --checks > /dev/null
  misuses out/misuse-program
  # and it is said of a program that looks at no block that it keeps
  said="$(./build program tests/args.schwa --checks)"
  if ! echo "$said" | grep -q "(heap-check!), and nothing in tests/args" ||
     ./build program tests/misuse.schwa --checks | grep -q "nothing in"; then
    echo "FAIL ./build program does not say what a program with checks \
never looks at: $said"
    exit 1
  fi
  # one that uses the GPU is told what makes a binary that has it
  said="$(./build program tests/compute.schwa 2>&1)" && status=0 || status=$?
  case "$status $said" in
    "1 build: tests/compute.schwa uses the GPU, "*": ./build native"*) ;;
    *) echo "FAIL ./build program takes a program that uses the GPU: \
$status, $said"; exit 1 ;;
  esac
  FOR=wasm+checks ./build program tests/misuse.schwa > /dev/null
  misuses out/misuse-program
  ./build program tests/misuse.schwa --debug > /dev/null
  said="$(for how in frame memory freed-twice; do
    out/misuse-program "$how" 2>&1 || true
  done)"
  if [ "$(echo "$said" | sed -n 's/^  in \([^ ]*\).*/\1/p' | tr '\n' ' ')" \
       != "frame-used-up memory-used-up " ]; then
    echo "FAIL a program built --debug, of functions that only trap: $said"
    exit 1
  fi
  # for this machine's processor, which may have a multiply and add in
  # one instruction
  ./build program tests/built.schwa --native > /dev/null
  said="$(out/built-program)"
  commit="$(git describe --always --dirty 2> /dev/null || true)"
  if [ "$said" != "built: ${commit:-nothing}
vectors: 29
fused: no" ]; then
    echo "FAIL what a program says of how it was built, with no engine: \
$said"
    exit 1
  fi
  # under a limit of 800 MB of addresses: wasm2c's way keeps 8 GB, and
  # says so; with its bounds checked, it runs, threads and all, and its
  # calls are counted
  ./build program tests/streams.schwa > /dev/null
  said="$(few_addresses && out/streams-program cat < /dev/null 2>&1)" &&
    status=0 || status=$?
  if [ "$status" != 70 ] || ! echo "$said" | grep -q -- "--bounds"; then
    echo "FAIL a program with too few addresses: status $status: $said"
    exit 1
  fi
  ./build program tests/streams.schwa --bounds > /dev/null
  ./build program tests/rows.schwa --bounds > /dev/null
  said="$(few_addresses && out/streams-program cat < /dev/null 2>&1 &&
          out/rows-program)" || true
  if [ "$said" != "read 0 bytes
$rows" ]; then
    echo "FAIL a program built --bounds, with 800 MB of addresses: $said"
    exit 1
  fi
  ./build program tests/traps.schwa --bounds --debug > /dev/null
  (few_addresses && traps out/traps-program "$named" "$named" deeper) ||
    exit 1
  # static, by musl: threads, and the names of a trap
  if command -v musl-gcc > /dev/null; then
    ./build program tests/streams.schwa --static > /dev/null
    streams out/streams-program
    ./build program tests/rows.schwa --static > /dev/null
    ./build program tests/traps.schwa --static > /dev/null
    if [ "$(out/rows-program)" != "$rows" ]; then
      echo "FAIL a program built --static: rows by threads"
      exit 1
    fi
    traps out/traps-program main main deeper
    built=", static,"
  else
    built=", not static (there is no musl-gcc),"
  fi
  # relaxed SIMD, which wasm2c makes no C of: said so, in words
  printf '%s\n' "(module (out relaxed)" "  (import (ggg base) (ggg program)))" \
    "" "(impl (main) -> i32" "  (let ([a (f64x2 1.0 2.0)])" \
    "    (i32 (lane (f64x2.relaxed_madd a a a) 0))))" > out/relaxed.schwa
  said="$(./build program out/relaxed.schwa 2>&1)" && status=0 || status=$?
  if [ "$status" = 0 ] || ! echo "$said" | grep -q "relaxed SIMD"; then
    echo "FAIL relaxed SIMD made a binary: status $status: $said"
    exit 1
  fi
  echo "a program reads its input as it comes and writes its output and \
files a piece at a time, says why what failed failed, makes a picture by \
threads, says where it trapped and the commit it was built at, by Node \
and with no engine: built for this processor$built with its bounds \
checked, without names and with every frame"
else
  echo "a program reads its input as it comes and writes its output and \
files a piece at a time, says why what failed failed, makes a picture by \
threads and says where it trapped, by Node; with no engine it was not \
tried: there is no wasm2c"
fi
echo "a program whose memory is past 2 GB has its log, arguments, files, \
folders and random bytes there as anywhere; and a file of 2 GB or more is \
said to be too big for file-size"
node tests/high-host.mjs

# a stream over a connection (ggg/net/tcp.schwa), and URLs downloaded
# over HTTP/1.1 (ggg/net/download.schwa), from servers of this
# machine's, by Node and, where wasm2c is, with no engine
node tools/run.mjs out/schwac.wasm tests/echo.schwa out/echo.wasm > /dev/null
node tools/run.mjs out/schwac.wasm tests/get.schwa out/get.wasm > /dev/null
if wasm2c_here; then
  ./build program tests/echo.schwa > /dev/null
  ./build program tests/get.schwa > /dev/null
  node tests/net.mjs out/echo.wasm out/echo-program
  node tests/http.mjs out/get.wasm out/get-program
  node tests/tls.mjs out/get.wasm out/get-program
else
  node tests/net.mjs out/echo.wasm
  node tests/http.mjs out/get.wasm
  node tests/tls.mjs out/get.wasm
fi
# and built with checks: what is read after it was given back is seen
node tools/run.mjs out/schwac.wasm tests/echo.schwa out/echo-checks.wasm \
  wasm+checks > /dev/null
node tools/run.mjs out/schwac.wasm tests/get.schwa out/get-checks.wasm \
  wasm+checks > /dev/null
for of in "net out/echo-checks" "http out/get-checks" "tls out/get-checks"; do
  said="$(node "tests/${of% *}.mjs" "${of#* }.wasm")" || {
    echo "built with checks, tests/${of% *}.mjs says: $said"
    exit 1
  }
done
echo "a stream, a download and TLS do the same built with checks"

# the functions of f64s, the same bits by Node and, where wasm2c is,
# with no engine: a change to any of them changes the hash here too
bits=-6797931260893878521
node tools/run.mjs out/schwac.wasm tests/same-bits.schwa out/same-bits.wasm \
  > /dev/null
said="$(node tools/run.mjs out/same-bits.wasm)"
if [ "$said" != "$bits" ]; then
  echo "FAIL same-bits: by Node the hash is $said, not $bits"
  exit 1
fi
if [ -e host/c/unpacked/wabt/bin/wasm2c ] || command -v wasm2c > /dev/null
then
  ./build program tests/same-bits.schwa > /dev/null
  said="$(out/same-bits-program)"
  if [ "$said" != "$bits" ]; then
    echo "FAIL same-bits: with no engine the hash is $said, not $bits"
    exit 1
  fi
  echo "the functions of f64s give the same bits by Node and with no engine"
else
  echo "the functions of f64s give the bits they gave"
fi

scheme --script meta/build.ss tests/read-forms.schwa
files=0
# the tree's own files: not what was built, nor another session's tree
for file in $(find . -name '*.schwa' -not -path './out/*' \
                -not -path './.claude/*' | sort); do
  files=$((files + 1))
  # a file of mistakes (tests/fixtures/headers.schwa) may have one that a
  # reader says: then both must, in the same words
  if ! node tools/run.mjs out/read-forms.wasm "$file" \
      out/forms-schwa.txt > out/forms-said.txt 2>&1; then
    cp out/forms-said.txt out/forms-schwa.txt
  fi
  if ! scheme --script tests/forms.ss "$file" \
      out/forms-chez.txt > out/forms-said.txt 2>&1; then
    cp out/forms-said.txt out/forms-chez.txt
  fi
  if ! cmp -s out/forms-schwa.txt out/forms-chez.txt; then
    echo "FAIL the readers differ on $file:"
    diff out/forms-schwa.txt out/forms-chez.txt | head -4 | cut -c1-200
    exit 1
  fi
done
echo "schwa's reader and Chez's agree on $files files"

# floats: the hard ones, and a few thousand drawn
scheme --script tests/floats.ss out/floats.schwa
node tools/run.mjs out/read-forms.wasm out/floats.schwa out/forms-schwa.txt
scheme --script tests/forms.ss out/floats.schwa out/forms-chez.txt
if ! cmp -s out/forms-schwa.txt out/forms-chez.txt; then
  echo "FAIL the readers differ on a float:"
  diff out/forms-schwa.txt out/forms-chez.txt | head -4 | cut -c1-200
  exit 1
fi
echo "and on $(wc -l < out/floats.schwa) floats, each read to the nearest"

# a mistake in what is read: the text, and what must be said of it, by
# the compiler's own reader and by the one of the compiler that Chez runs
misread() {
  printf "$1" > out/mistake.txt
  for reader in schwa chez; do
    status=0
    if [ $reader = schwa ]; then
      said="$(node tools/run.mjs out/read-forms.wasm out/mistake.txt \
        out/forms-schwa.txt)" || status=$?
    else
      said="$(scheme --script tests/forms.ss out/mistake.txt \
        out/forms-chez.txt)" || status=$?
    fi
    if [ "$status" != 1 ] || [ "$said" != "out/mistake.txt:$2" ]; then
      echo "FAIL a mistake, read by $reader's reader: status $status, \
and it said: $said"
      exit 1
    fi
  done
}
misread '(a\n  (b c\n' \
  '2: a list that begins here, at column 3, never ends'
# the list that a line begins left of, as if it had ended before it
misread '(f\n  (let ([v 0]\n    (g v)))\n(h)\n' \
  "1: a list that begins here, at column 1, never ends; line 3 begins \
at or left of the ( of line 2, column 8, as if that list had ended before it"
misread '(f (g x]))\n' '1: a ] at column 8 closes the ( at column 4'
misread '(f\n  (g x)\n  (h y]))\n' \
  '3: a ] at column 7 closes the ( at column 3'
misread '(f (g x)))\n' '1: a ) at column 10 closes what was never opened'
misread '(f "one\ntwo)\n' '1: a string that begins here never ends'
misread '(f\n  "a\\q")\n' '2: a \ in a string escapes nothing it knows'
misread '(f #;(g))\n' '1: a # begins nothing that is read'
misread '(f #\\x41)\n' '1: #\ is followed by no character it knows'
misread '(f 18446744073709551616)\n' '1: a number has too many digits'
misread "(f '" '1: the text ends where a form should be'
echo "a mistake in what is read is said by both readers alike, with its \
file, line and column, and the bracket that it closes"

# what Chez's own reader reads otherwise, as Scheme: a dot, which makes
# a pair there and is a name in schwa, and a quote, a bar, a rational
printf '(a . b)\n(`c ,d |e {f} 1/2 +nan.0)\n' > out/odd.schwa
node tools/run.mjs out/read-forms.wasm out/odd.schwa out/forms-schwa.txt
scheme --script tests/forms.ss out/odd.schwa out/forms-chez.txt
if ! cmp -s out/forms-schwa.txt out/forms-chez.txt; then
  echo "FAIL the readers differ on what Scheme reads otherwise:"
  diff out/forms-schwa.txt out/forms-chez.txt | head -4 | cut -c1-200
  exit 1
fi
echo "and they read a dot as a name, which is no pair, as schwa has it"

scheme --script meta/build.ss tests/recode.schwa
files=0
for file in out/*.wasm; do
  files=$((files + 1))
  node tools/run.mjs out/recode.wasm "$file" out/again.bin
  if ! cmp -s "$file" out/again.bin; then
    echo "FAIL $file is not what it is read and written again as:"
    cmp "$file" out/again.bin | head -2
    exit 1
  fi
done
echo "schwa's decoder and encoder give $files modules back, to the byte"

printf 'not a module' > out/mistake.bin
status=0
said="$(node tools/run.mjs out/recode.wasm out/mistake.bin out/again.bin)" \
  || status=$?
if [ "$status" != 1 ] || [ "$said" != "out/mistake.bin:4: the bytes are \
no module" ]; then
  echo "FAIL bytes that are no module: status $status, and it said: $said"
  exit 1
fi
echo "and bytes that are no module are said to be none"

[ -e out/schwac.wasm ] ||
  scheme --script meta/build.ss schwa/schwac.schwa > /dev/null
node tools/run.mjs out/schwac.wasm schwa/repl.schwa out/repl.wasm
node tools/repl.mjs "(ggg base)" "(ggg math)" < tests/session.schwa \
  > out/session.txt 2>&1
fold -s -w 80 out/session.txt | sed 's/ *$//' > out/session-folded.txt
if ! cmp -s out/session-folded.txt tests/session.txt; then
  echo "FAIL the session answers otherwise than tests/session.txt:"
  diff out/session-folded.txt tests/session.txt | head -6 | cut -c1-200
  exit 1
fi
echo "a session answers $(grep -c '^> ' tests/session.txt) statements \
as it should"
node tools/repl.mjs < tests/depends.schwa > out/depends.txt 2>&1
if ! cmp -s out/depends.txt tests/depends.txt; then
  echo "FAIL the session answers otherwise than tests/depends.txt:"
  diff out/depends.txt tests/depends.txt | head -6 | cut -c1-200
  exit 1
fi
echo "and builds again what was made of what changed, and no more, in \
$(grep -c '^> ' tests/depends.txt) statements"
# and by both compilers' sessions, whatever is given again: each line of
# tests/again.schwa that asks answers 1
for how in "" --chez; do
  node tools/repl.mjs $how < tests/again.schwa > out/again.txt 2>&1
  asked="$(grep -c '^> (= ' out/again.txt)" || true
  held="$(grep -c '^1$' out/again.txt)" || true
  if [ "$asked" = 0 ] || [ "$asked" != "$held" ]; then
    echo "FAIL a session${how:+ on Chez} makes again what it shouldn't, or \
doesn't what it should: $held of $asked hold"
    grep -v '^1$' out/again.txt | grep -A 3 '^> (= ' | head -8
    exit 1
  fi
done
echo "and what is given again changes what was made of it, by $asked \
questions, in both sessions"
node tools/repl.mjs < tests/tree.schwa > out/tree.txt 2>&1
if ! cmp -s out/tree.txt tests/tree.txt; then
  echo "FAIL sessions below a session answer otherwise than tests/tree.txt:"
  diff out/tree.txt tests/tree.txt | head -6 | cut -c1-200
  exit 1
fi
echo "and sessions below it, each with its own memory, have its names and \
what it defines again, in $(grep -c '^> ' tests/tree.txt) statements"
if ! node tests/load.mjs out/load.txt; then
  diff out/load.txt tests/load.txt | head -6 | cut -c1-200
  exit 1
fi
node tools/sessions.mjs tests/pieces.schwa "(ggg base)"
# and imports that are refused, of which nothing is left
node tools/sessions.mjs tests/imports.schwa "(ggg base)"
# and a mistake in what is read, which no file of the tree can have:
# said with no place, and nothing of the text is built; and a name that
# Scheme would write otherwise, written as it was read; and a statement
# that was to define, by a word with two letters changed about
printf '(func (one) -> i32 1)\n(one #(1))\n#| a |#\n(one) (one 1/2)\n' \
  > out/misread.schwa
printf '(fucn (two) -> i32 2)\n(+ 1 (fucn 2))\n(cosnt three 3)\n' \
  >> out/misread.schwa
node tools/sessions.mjs out/misread.schwa "(ggg base)"
# and what is written out in others, defined again after a sum-layout:
# the session on Chez makes the others again, from what it was given
cat > out/redefined.schwa << 'END'
(layout thing [kind i32])
(layout ball (sub thing) [size i32])
(sum-layout (thing t) (thing.kind t) [1 ball])
(func inline (size) -> i32 1)
(func (twice) -> i32 (* 2 (size)))
(func inline (size) -> i32 21)
(twice)
END
said="$(node tools/repl.mjs --chez < out/redefined.schwa 2>&1 | tail -n 1)"
if [ "$said" != 42 ]; then
  echo "FAIL a function defined again after a sum-layout: $said"
  exit 1
fi
echo "and a session on Chez makes again what a sum-layout is before"
node tests/mended.mjs
node tests/session-threads.mjs
# and one that goes on and on: what it had is given back, and nothing
# that there is
node tests/forever.mjs
sh tests/swept.sh

# mistakes, a program each (tests/mistakes.schwa): what both compilers
# say of each, in the same words and with the line that it is on
node tests/mistakes.mjs
scheme --script tests/mistakes.ss
node tests/judged.mjs
fold -s -w 80 out/mistakes.txt | sed 's/ *$//' > out/mistakes-folded.txt
if ! cmp -s out/mistakes-folded.txt tests/mistakes.txt; then
  echo "FAIL a mistake is said otherwise than tests/mistakes.txt has it:"
  diff out/mistakes-folded.txt tests/mistakes.txt | head -6 | cut -c1-200
  exit 1
fi
# and a value that is given a name where it stands changes no answer
node tests/naming.mjs

# a name that is exposed twice, or as the module's memory, is no module
# that an engine takes: both compilers refuse it, in the same words
mkdir -p out/twice
for case in 'f' 'memory'; do
  {
    echo '(module (out twice m))'
    echo '(func (f) -> i32 1)'
    echo '(func (g) -> i32 2)'
    echo '(expose "f" f)'
    echo "(expose \"$case\" g)"
  } > out/twice/m.schwa
  by_chez="$(scheme --script meta/build.ss out/twice/m.schwa twice 2>&1 |
    grep 'Exception' | sed 's/^Exception in schwa: //')" || true
  by_schwa="$(node tools/run.mjs out/schwac.wasm out/twice/m.schwa \
    out/twice.wasm 2>&1)" || true
  case "$by_schwa" in
    *exposed*) ;;
    *) echo "FAIL \"$case\" exposed twice is taken: $by_schwa"; exit 1 ;;
  esac
  if [ "$by_chez" != "$by_schwa" ]; then
    echo "FAIL the compilers say of \"$case\" exposed twice:"
    echo "  $by_chez"
    echo "  $by_schwa"
    exit 1
  fi
done
echo "a name is exposed once, and the module's memory is its own"

# what is exposed for tests, as (ggg base) does where the frame's memory
# is taken up to and where it begins, is given by a module that has a
# test and uses it, and is nothing exposed of one that exposes nothing
# else
for case in '(test t (check (frame-alloc 8)))+check:frame test:t' \
            '(test t (frame-reset!))+check:frame check:frame-from test:t' \
            '(test t (check (str-len "a")))+test:t' \
            '(expose "f" frame-alloc)+f' \
            '(func (f) -> i32 (frame-alloc 8))+'; do
  {
    echo '(module (out twice m) (import (ggg base)))'
    echo "${case%+*}"
  } > out/twice/m.schwa
  rm -f out/twice.wasm out/twice-chez.wasm
  by_chez="$(scheme --script meta/build.ss out/twice/m.schwa twice-chez \
    2>&1)" || true
  by_schwa="$(node tools/run.mjs out/schwac.wasm out/twice/m.schwa \
    out/twice.wasm 2>&1)" || true
  if [ -z "${case#*+}" ]; then
    empty="nothing is exposed to the host: the module is empty"
    if [ "$by_schwa" != "$empty" ] ||
       [ "$by_chez" != "Exception in schwa: $empty" ]; then
      echo "FAIL a module that exposes nothing is taken:"
      echo "  $by_chez"
      echo "  $by_schwa"
      exit 1
    fi
  else
    given="$(node -e "
      const bytes = require('fs').readFileSync('out/twice.wasm');
      console.log(WebAssembly.Module.exports(new WebAssembly.Module(bytes))
        .map((e) => e.name).filter((name) => name !== 'memory').join(' '));
    ")"
    if [ "$given" != "${case#*+}" ] ||
       ! cmp -s out/twice.wasm out/twice-chez.wasm; then
      echo "FAIL ${case%+*}: the host is given $given"
      exit 1
    fi
  fi
done
echo "what is exposed for tests is given by a module of tests alone"

# (strict) was a header's, when code could be loose: both compilers
# refuse it now, in the same words
{
  echo '(module (out twice m)'
  echo '  (strict))'
  echo '(func (f) -> i32 1)'
  echo '(expose "f" f)'
} > out/twice/m.schwa
said="(strict) is no part of a module's header"
by_chez="$(scheme --script meta/build.ss out/twice/m.schwa twice 2>&1)" || true
by_schwa="$(node tools/run.mjs out/schwac.wasm out/twice/m.schwa \
  out/twice.wasm 2>&1)" || true
case "$by_chez" in *"$said"*) ;; *)
  echo "FAIL the compiler that Chez runs takes (strict): $by_chez"; exit 1 ;;
esac
case "$by_schwa" in *"$said"*) ;; *)
  echo "FAIL the compiler in schwa takes (strict): $by_schwa"; exit 1 ;;
esac
echo "no header says (strict): all code is"

# files whose headers are mistaken (tests/fixtures/headers.schwa): what
# both compilers say of each, in the same words and with its line
node tests/headers.mjs
fold -s -w 80 out/headers.txt | sed 's/ *$//' > out/headers-folded.txt
if ! cmp -s out/headers-folded.txt tests/fixtures/headers.txt; then
  echo "FAIL a header's mistake is said otherwise than \
tests/fixtures/headers.txt has it:"
  diff out/headers-folded.txt tests/fixtures/headers.txt | head -6 |
    cut -c1-200
  exit 1
fi
echo "of $(cat out/headers/count) files, each with a header mistaken or \
none, both compilers say the same: the mistake, and its line"

# what is interruptible: a module, whose every kind of code that goes
# round is stopped, and whose heap is whole after a stop; a session, as
# ctrl-C stops what it runs; and the
# compiler itself built so, which must build the compiler as it is
node tools/run.mjs out/schwac.wasm tests/stops.schwa out/stops.wasm \
  > /dev/null
node tests/stops.mjs out/stops.wasm
node tools/run.mjs out/schwac.wasm tests/whole.schwa out/whole.wasm \
  > /dev/null
node tests/whole.mjs out/whole.wasm
node tests/interrupt.mjs
node tests/long.mjs
# the console, an app with the compiler in it, with no screen
# (built for a host that takes WGSL: a session's shaders are written by
# the writers of the languages that its app is built for)
node tools/run.mjs out/schwac.wasm apps/console.schwa out/console.wasm \
  wgsl > /dev/null
node tests/console.mjs out/console.wasm
{
  sed 's/^(module (schwa schwac)/(module (out schwac-stops)/' \
    schwa/schwac.schwa
  echo "(interruptible)"
} > out/schwac-stops.schwa
node tools/run.mjs out/schwac.wasm out/schwac-stops.schwa \
  out/schwac-stops.wasm > /dev/null
node tools/run.mjs out/schwac-stops.wasm schwa/schwac.schwa \
  out/schwac-again.wasm > /dev/null
if ! cmp -s out/schwac.wasm out/schwac-again.wasm; then
  echo "FAIL the compiler built interruptible builds the compiler otherwise"
  exit 1
fi
echo "the compiler, built interruptible, builds the compiler as it is"

# a test of more checks than the frame's memory would hold the words of:
# the compiler keeps what each says where the forms are, and takes the
# frame back, since a program of the command line has one frame for all
{
  echo "(module (out checks)"
  echo "  (import (ggg base)))"
  echo "(var one i32 1)                         ; a number not known as built"
  echo "(test many"
  i=0
  while [ $i -lt 4000 ]; do
    echo "  (check (= (+ one $i) $((i + 1))))"
    i=$((i + 1))
  done
  echo "  (check (= 1 1)))"
} > out/checks.schwa
node tools/run.mjs out/schwac.wasm out/checks.schwa out/checks.wasm \
  > /dev/null || {
  echo "FAIL a test of 4000 checks is not built"
  exit 1
}
node tools/test.mjs out/checks.wasm > /dev/null || {
  echo "FAIL a test of 4000 checks fails"
  exit 1
}
echo "a test of 4000 checks is built, and the frame is not used up"

node tests/tools.mjs

# a mistake that thousands of others follow from is the one that is said:
# a layout whose field has no type, and 3000 functions that use it
{
  echo "(module (out mistaken))"
  echo "(layout thing [a] [b i32])"
  for k in $(seq 1 3000); do
    echo "(func (f$k [x i32]) -> i32 (thing.b ((@ thing) x)))"
    echo "(expose \"f$k\" f$k)"
  done
} > out/mistaken.schwa
said="$(node tools/run.mjs out/schwac.wasm out/mistaken.schwa \
  out/mistaken.wasm 2>&1)" && {
  echo "FAIL a layout whose field has no type is built"
  exit 1
}
if ! echo "$said" | head -1 | grep -q "^out/mistaken.schwa:2: "; then
  echo "FAIL of 3000 mistakes that follow from one, not that one is said:"
  echo "$said" | cut -c1-200 | head -4
  exit 1
fi
echo "a mistake that 3000 others follow from is the one that is said"

# a module's shader, of its functions
node tests/shade.mjs

# and in SPIR-V; the languages that a module is built for
node tests/spirv.mjs

# and in MSL, which Metal is asked of where there is a Mac
node tests/msl.mjs

# the flock of apps/starlings, on the CPU: its model's own functions, held
# to what was measured of starlings in the field
node tools/run.mjs out/schwac.wasm tests/flock.schwa out/flock.wasm \
  > /dev/null
node tests/flock.mjs out/flock.wasm
# and its sky under a sun: the functions that its shaders run with
# tables, run the long way, held to the same sums made in C
node tools/run.mjs out/schwac.wasm tests/sky.schwa out/sky.wasm \
  > /dev/null
node tests/sky.mjs out/sky.wasm
node tools/run.mjs out/schwac.wasm apps/starlings.schwa \
  out/starlings.wasm wgsl > /dev/null
node tests/flock-clock.mjs out/starlings.wasm

# Fireflies as it is heard: the game played on a clock of its own, with
# what it says is to be heard read as it goes by, and made into frames
node tools/run.mjs out/schwac.wasm games/fireflies.schwa \
  out/fireflies-heard.wasm > /dev/null
node tests/fireflies.mjs out/fireflies-heard.wasm

# Tailwind flown by a hand that sees nothing, for what it says is to be
# heard: a game, its end and the next. And a copy of it begun in each
# of its zones, with the zone's great machine first, where the hand
# flies under the machine until one is shot down, by its gun alone:
# a copy has many lives and its missiles at their strongest, which no
# hit takes from it, since a hand that sees nothing is hit all the time
node tools/run.mjs out/schwac.wasm games/tailwind.schwa \
  out/tailwind-flown.wasm > /dev/null
for zone in 0 1 2; do
  sed -e "s/^(module (games tailwind)/(module (out tailwind-zone$zone)/" \
    -e "s/^  (set! round 0)\$/  (set! round $zone)/" \
    -e 's/^  (set! arm arm-vulcan)$/  (set! arm arm-missile)/' \
    -e 's/^  (set! gun 1)$/  (set! gun 4)/' \
    -e 's/^  (set! lives 3)$/  (set! lives 30)/' \
    -e 's/^     (set! arm arm-vulcan)$/     (nop)/' \
    -e 's/^     (set! gun 1)$/     (nop)/' \
    -e "s/^  (zone-go! 0 stretches)\$/  (zone-go! $zone stretches)/" \
    -e 's/^(data waves-[a-z]* f32$/&\n  3.0 12 1 0.5 1/' \
    games/tailwind.schwa > "out/tailwind-zone$zone.schwa"
  node tools/run.mjs out/schwac.wasm "out/tailwind-zone$zone.schwa" \
    "out/tailwind-zone$zone.wasm" > /dev/null
done
node tests/tailwind.mjs out/tailwind-flown.wasm out/tailwind-zone0.wasm \
  out/tailwind-zone1.wasm out/tailwind-zone2.wasm
node tests/open.mjs out/tailwind-flown.wasm out/fireflies-heard.wasm
# and apps side by side below a desktop's core each have their modules'
# shaders, and none of the other's
node tools/run.mjs out/schwac.wasm desktop/core.schwa out/core.wasm \
  > /dev/null
for app in apps/sand apps/widgets games/tailwind; do
  node tools/run.mjs out/schwac.wasm "$app.schwa" "out/${app#*/}.wasm" wgsl \
    > /dev/null
done
node tests/side.mjs out/core.wasm
if command -v chromium > /dev/null; then
  # the desktop in a browser (host/web/desktop.html): sessions of the
  # core's tree in windows, each with a thread, a GPU device and a canvas
  # of its own; the pointer goes to the window it is over, the keys to
  # the one clicked, a window closed by its button ends its session, an
  # app is stopped by its button and goes on by it, code that never ends
  # is broken off, and a window made smaller draws at its new size in the
  # same canvas (tests/desktop.js); the desktop's ground and two apps
  # opened below it each draw (tests/desktop-apps.js); the desktop says
  # where the windows are and which has the keys, and keeps keys of its
  # own (tests/desktop-windows.js), and draws their bars, a taskbar,
  # menus and a launcher, which do what they say (tests/desktop-bars.js);
  # an app in a window is heard, by a sound side made of its session's
  # pieces (tests/desktop-sound.js);
  # Monitor is told how every window draws, and an app in a page of its
  # own beside the desktop, and reads it (tests/desktop-monitor.js);
  # a console, an app in a window, has another window's session change as
  # it runs, and the desktop's own (tests/desktop-console.js); and the
  # apps are drawn in the desktop's theme, but for one that has its own
  # (tests/desktop-theme.js); and an app in a window has as many threads
  # as the machine runs, which run what is typed, stop, go on and end
  # with it (tests/desktop-threads.js); and what the apps, the desktop
  # and the bars are drawn by, loaded again from its changed file, draws
  # them from then on (tests/desktop-reload.js).
  # Each is a browser of its own, and they are run side by side
  top="$PWD"
  desktop() {
    (cd "${4:-.}" && node --experimental-websocket "$top/tools/shot.mjs" x \
      --ms 1000 --size "$2" --no-picture \
      --page "host/web/desktop.html?$3&headless" \
      --eval "$(cat "$top/tests/$1.js")") > "out/$1.txt" 2>&1 || true
  }
  # some have a library's file written as the apps are at work, each in
  # a tree that is this one but for a ggg/ of its own, and next/, what
  # some of that is to be: wider buttons, a theme with a field more, a
  # shader that draws darker, lists with no tree; a sound half as loud;
  # and a pool of threads that does all that it is given twice
  for one in reload sound threads; do
    rm -rf "out/again-$one"
    mkdir -p "out/again-$one/next/ui"
    for part in apps desktop games host meta out; do
      ln -s "../../$part" "out/again-$one/$part"
    done
    cp -r ggg "out/again-$one/ggg"
    # as old as files are that a browser keeps, and doesn't ask for again
    find "out/again-$one/ggg" -exec touch -t 202001010000 {} +
  done
  next() {
    sed "$3" "ggg/$2" > "out/again-$1/next/$2"
  }
  next reload ui/controls.schwa \
    's/(then (+ p p (text-w/(then (+ 100.0 p p (text-w/'
  next reload ui/kit.schwa 's/^(layout theme$/(layout theme [extra i32]/'
  next reload record.schwa 's/(f32x4 (\* rgb a) a)))/(f32x4 (* rgb a 0.5) a)))/'
  next reload ui/lists.schwa 's/ui-tree-item/ui-tree-row/'
  next sound sound.schwa \
    's/(\* (voice.loud v) \([cs]\))/(* 0.5 (voice.loud v) \1)/'
  next threads pool.schwa \
    's/^ *(range-body (each-job.body job) .*$/&\n&/'
  desktop desktop 1000x700 "desktop=" &
  desktop desktop-apps 1300x800 "open=games/fireflies,games/tailwind" &
  desktop desktop-windows 1300x800 "open=games/fireflies,apps/sand" &
  desktop desktop-bars 1300x800 "open=games/fireflies,apps/sand" &
  desktop desktop-sound 1300x800 "desktop=&open=apps/beeps" \
    out/again-sound &
  desktop desktop-monitor 1400x900 "open=apps/monitor,games/fireflies" &
  desktop desktop-console 1500x860 "open=games/fireflies" &
  desktop desktop-theme 1500x900 "open=apps/widgets,apps/monitor" &
  desktop desktop-threads 1300x860 "open=apps/galaxy" out/again-threads &
  desktop desktop-reload 1500x900 "open=apps/widgets,apps/monitor" \
    out/again-reload &
  wait
  for one in "desktop:ok" "desktop-apps:apps ok" \
    "desktop-windows:windows ok" "desktop-bars:bars ok" \
    "desktop-sound:sound ok" \
    "desktop-monitor:monitor ok" "desktop-console:console ok" \
    "desktop-theme:theme ok" "desktop-threads:threads ok" \
    "desktop-reload:reload ok"; do
    if ! grep -q "^\[log\] desktop: ${one#*:}" "out/${one%%:*}.txt"; then
      echo "FAIL a desktop in a browser (tests/${one%%:*}.js):"
      grep "desktop:\|sound\|failed" "out/${one%%:*}.txt" | head -6
      exit 1
    fi
  done
  echo "a desktop in a browser has sessions in windows, each its own \
thread and GPU device: the pointer and the keys go each to its window, \
one closed ends, one stopped draws nothing until it goes on, one made \
smaller draws as big as it is; its ground and two games opened below it \
each draw; it says where the windows are and which has the keys, and \
draws their bars, menus and a launcher, which do as they say; an app \
in a window is heard, a coin as loud as it is in a module; Monitor \
is told how each window draws, and an app alone in another page; a \
console changes, asks and stops an app that goes on, and mends the \
desktop; the apps are drawn in the desktop's theme, as it changes; and \
an app has threads of its own, which end with it; and a library of \
ggg's that has changed is loaded again under the apps, which go on by it"
  node tools/run.mjs out/schwac.wasm games/fireflies.schwa \
    out/shade-game.wasm wgsl > /dev/null
  # the same functions on the CPU and on the GPU (tests/twin.schwa),
  # and what only a GPU does (tests/gpu.schwa)
  node tools/run.mjs out/schwac.wasm tests/twin.schwa out/twin.wasm wgsl \
    > /dev/null
  node tools/run.mjs out/schwac.wasm tests/gpu.schwa out/gpu.wasm wgsl \
    > /dev/null
  # the starlings' shaders are long: a browser with no GPU of its own
  # is three or four seconds at them, and six at them all
  said="$(node --experimental-websocket tools/shot.mjs x --ms 10000 \
    --page "tests/shade.html?out/shade.wasm,out/shade-game.wasm,\
out/twin.wasm,out/gpu.wasm,out/starlings.wasm" 2>&1)"
  if ! echo "$said" | grep -q "^out/shade.wasm: ok, 4 shaders, 3 run" ||
     ! echo "$said" | grep -q "^out/shade-game.wasm: ok" ||
     ! echo "$said" | grep -q "^out/starlings.wasm: ok, 24 shaders, 1 run" ||
     ! echo "$said" | grep -q "^out/twin.wasm: ok, 1 shaders, 1 run" ||
     ! echo "$said" | grep -q "^out/gpu.wasm: ok, 14 shaders, [0-9]* run"; then
    echo "FAIL a browser doesn't take the shaders, or its GPU computes \
otherwise by them:"
    echo "$said" | grep -v "^\[" | head -16
    exit 1
  fi
  echo "a browser's compiler takes the shaders, and its GPU computes by \
three of them what they should, one with atomic instructions"
  echo "a GPU and the CPU agree on what 66 functions return, of every \
instruction that a shader has; and a GPU does what only it does, by 14 \
shaders, but for what it has none of: memories of four kinds, gone to \
by indexes and by places, groups that wait, a grid of three, its own \
functions, numbers written out that WGSL would refuse, and pixels given \
values as a shader's form says"
  # a buffer of the GPU's read back by its module, which runs in the
  # page's own thread, and in one of its own
  node tools/run.mjs out/schwac.wasm tests/back.schwa out/back.wasm wgsl \
    > /dev/null
  sed -e 's/^(shader-memory marks i32)/(interruptible)\n&/' \
    -e 's/^(module (tests back)/(module (out back-apart)/' \
    tests/back.schwa > out/back-apart.schwa
  node tools/run.mjs out/schwac.wasm out/back-apart.schwa \
    out/back-apart.wasm wgsl > /dev/null
  for app in back back-apart; do
    said="$(node --experimental-websocket tools/shot.mjs "$app" \
      "out/$app.png" --ms 2500 2>&1)" || true
    if ! echo "$said" | grep -q "read back 1 8 16 2680"; then
      echo "FAIL $app is not given the words it asked of a buffer:"
      echo "$said" | grep -v "^\[debug" | head -6
      exit 1
    fi
  done
  echo "a module is given the words it asks of a buffer of the GPU's, \
in the page's thread and in its own"
  # textures (tests/pictures.schwa): painted by the module, with smaller
  # levels made of it, sampled three ways; written by a shader; and
  # drawn on, two at once, with depths that decide what is drawn
  node tools/run.mjs out/schwac.wasm tests/pictures.schwa \
    out/pictures.wasm wgsl > /dev/null
  sed -e 's/^(shader-memory out i32)/(interruptible)\n&/' \
    -e 's/^(module (tests pictures)/(module (out pictures-apart)/' \
    tests/pictures.schwa > out/pictures-apart.schwa
  node tools/run.mjs out/schwac.wasm out/pictures-apart.schwa \
    out/pictures-apart.wasm wgsl > /dev/null
  for app in pictures pictures-apart; do
    said="$(node --experimental-websocket tools/shot.mjs "$app" \
      "out/$app.png" --ms 3000 2>&1)" || true
    if ! echo "$said" | grep -q \
      "$pictures_said"
    then
      echo "FAIL $app: its textures are not as they should be:"
      echo "$said" | grep -v "^\[debug" | head -8
      exit 1
    fi
  done
  echo "textures are painted, sampled between texels and at them, written \
by a shader, and drawn on with depths, two at once"
  # corners and passes (tests/meshes.schwa): corners numbered by a
  # buffer and read from buffers, a draw and a run of as many as a
  # buffer says, a stencil, a part and one number of a color drawn
  # alone, a grid of three, a texture and an image read back, a run
  # timed
  node tools/run.mjs out/schwac.wasm tests/meshes.schwa out/meshes.wasm \
    wgsl > /dev/null
  sed -e 's/^(shader-memory points f32) /(interruptible)\n&/' \
    -e 's/^(module (tests meshes)/(module (out meshes-apart)/' \
    tests/meshes.schwa > out/meshes-apart.schwa
  node tools/run.mjs out/schwac.wasm out/meshes-apart.schwa \
    out/meshes-apart.wasm wgsl > /dev/null
  for app in meshes meshes-apart; do
    said="$(node --experimental-websocket tools/shot.mjs "$app" \
      "out/$app.png" --ms 3500 2>&1)" || true
    for line in "drawn -16776961 -16777216 -65281 -65536" "marked 64" \
      "counted 128" "image 4 4" "texel -16744193" "timed 1 1" \
      "made 1"; do
      if ! echo "$said" | grep -q "$line\$"; then
        echo "FAIL $app: it was to say: $line"
        echo "$said" | grep -v "^\[debug" | head -10
        exit 1
      fi
    done
  done
  # images (tests/images.schwa): stretched sharp and smooth, cut by a
  # clip, over and under boxes, made, changed, given back and moved in
  # a pool made again, and heat pictures by ramps; the module reads its
  # frame back and says what it found. A frame is drawn here only when
  # it is read, so it is read until the module has its
  node tools/run.mjs out/schwac.wasm tests/images.schwa out/images.wasm \
    wgsl > /dev/null
  said="$(node --experimental-websocket tools/shot.mjs images \
    out/images.png --size 480x200 --ms 1500 --eval \
    '(async () => { for (let i = 0; i < 30; i++) await ggg.read(); })()' \
    2>&1)" || true
  if ! echo "$said" | grep -q "^\[log\] images: ok"; then
    echo "FAIL images, drawn among the frame's shapes:"
    echo "$said" | grep -v "^\[debug" | head -8
    exit 1
  fi
  echo "images are drawn among the frame's shapes, sharp and smooth, and \
heat pictures by ramps of three colors"
  # text past ASCII (tests/letters.schwa): German, Latin Extended-A,
  # quotes, dashes and guillemets, each where its box says, and the
  # stand-in for what the font has not; read back as images are
  node tools/run.mjs out/schwac.wasm tests/letters.schwa \
    out/letters.wasm wgsl > /dev/null
  said="$(node --experimental-websocket tools/shot.mjs letters \
    out/letters.png --size 480x160 --ms 1500 --eval \
    '(async () => { for (let i = 0; i < 30; i++) await ggg.read(); })()' \
    2>&1)" || true
  if ! echo "$said" | grep -q "^\[log\] letters: ok"; then
    echo "FAIL text past ASCII, in a browser:"
    echo "$said" | grep -v "^\[debug" | head -8
    exit 1
  fi
  echo "text past ASCII is drawn: German, Latin Extended-A, quotes, \
dashes and guillemets, each within its box, and one stand-in for each \
character that no font has, and for bytes that are no UTF-8"
  # groups that are moved, turned and sized, and gfx drawn onto a
  # texture (tests/groups.schwa)
  node tools/run.mjs out/schwac.wasm tests/groups.schwa \
    out/groups.wasm wgsl > /dev/null
  said="$(node --experimental-websocket tools/shot.mjs groups \
    out/groups.png --size 480x320 --ms 1500 --eval \
    '(async () => { for (let i = 0; i < 30; i++) await ggg.read(); })()' \
    2>&1)" || true
  if ! echo "$said" | grep -q "^\[log\] groups: ok"; then
    echo "FAIL groups, and what is drawn onto a texture, in a browser:"
    echo "$said" | grep -v "^\[debug" | head -8
    exit 1
  fi
  echo "what is drawn in a group is moved, turned and sized with it, text \
and clips too, and a texture that gfx draws onto has what the screen has"
  # any character, where the module imports ggg/unicode
  # (tests/scripts.schwa), and the atlas emptied as it is near full
  node tools/run.mjs out/schwac.wasm tests/scripts.schwa \
    out/scripts.wasm wgsl > /dev/null
  said="$(node --experimental-websocket tools/shot.mjs scripts \
    out/scripts.png --size 480x160 --ms 1500 --eval \
    '(async () => { for (let i = 0; i < 30; i++) await ggg.read(); })()' \
    2>&1)" || true
  if ! echo "$said" | grep -q "^\[log\] scripts: ok"; then
    echo "FAIL characters past the repertoire, in a browser:"
    echo "$said" | grep -v "^\[debug" | head -8
    exit 1
  fi
  echo "and a module that imports ggg/unicode draws any character as \
itself: Greek, Cyrillic, Chinese, kana, Hangul, arrows, signs of \
mathematics, in fonts that have them; the atlas is emptied once it is \
near full, and no glyph is lost"
  # a scene of three ways on the screen's own frame, with a depth for
  # each pixel and four samples to one (tests/solid.schwa): the frame
  # is read back, for the near thing in front and an edge that is smooth
  node tools/run.mjs out/schwac.wasm tests/solid.schwa out/solid.wasm wgsl \
    > /dev/null
  said="$(node --experimental-websocket tools/shot.mjs solid out/solid.png \
    --ms 2000 --eval "$(cat tests/solid.js)" 2>&1)" || true
  if ! echo "$said" | grep -q "^\[log\] solid: ok"; then
    echo "FAIL the frame on the screen, with depths and samples:"
    echo "$said" | grep -v "^\[debug" | head -8
    exit 1
  fi
  echo "the screen's frame has a depth for each pixel and four samples to \
one, where its app says, and a matrix brings a scene to it"
  # the box of sand (apps/sand.schwa), as it begins: its frame is read
  # back for the table, the stone, the sand and the water, and its GPU
  # is to have refused none of its shaders; its glass is to show the
  # frame before, pixel for pixel; and a box of half as many cells
  # each way is to begin as well. What it does from there is checked
  # by hand, by the checks that it shows
  node tools/run.mjs out/schwac.wasm apps/sand.schwa out/sand.wasm wgsl \
    > /dev/null
  said="$(node --experimental-websocket tools/shot.mjs sand out/sand.png \
    --ms 500 --eval "$(cat tests/sand.js)" 2>&1)" || true
  if ! echo "$said" | grep -q "^\[log\] sand: ok"; then
    echo "FAIL the box of sand, as it begins:"
    echo "$said" | grep -v "^\[debug" | head -8
    exit 1
  fi
  echo "the box of sand begins as it should: a table, stone, sand and \
water, by shaders that the GPU takes; a part of a frame is kept as a \
texture; and the box is made again of another size"
  echo "corners are numbered by a buffer and read from buffers, as many \
are drawn and run as a buffer says, a stencil holds a draw to another's \
pixels, and a texture and an image are read back"
  # the console with its shaders, in a browser: what the host does with
  # those that its session gives it as it draws
  node tools/run.mjs out/schwac.wasm apps/console.schwa \
    out/console-shaded.wasm wgsl > /dev/null
  said="$(node --experimental-websocket tools/shot.mjs console-shaded \
    out/console-shaded.png --eval "$(cat tests/rewrite.js)" 2>&1)" || true
  if ! echo "$said" | grep -q "^\[log\] rewrite: ok"; then
    echo "FAIL a host and the shaders that a session gives it:"
    echo "$said" | grep "exception\|Error\|ggg:" | head -12
    exit 1
  fi
  echo "a host is given the shaders that are another and makes those, \
draws as it did when the GPU refuses one, and does what is asked once \
with the shader as it was when it was asked"
  # a text pasted to an app that runs in the page's own thread, long
  # enough that the app's memory grows to take it: the host writes the
  # text where the memory is then, and the app goes on
  node tools/run.mjs out/schwac.wasm apps/demos.schwa out/demos.wasm wgsl \
    > /dev/null
  said="$(node --experimental-websocket tools/shot.mjs demos out/paste.png \
    --ms 1500 --eval "(async () => { ggg.app.paste('x'.repeat(3 << 20)); \
      await new Promise((done) => setTimeout(done, 300)); \
      if (ggg.stopped) throw new Error(ggg.stopped); })()" 2>&1)" || true
  if echo "$said" | grep -q "stopped\|failed"; then
    echo "FAIL an app stops at a pasted text that its memory grows for:"
    echo "$said" | grep "stopped\|failed" | head -3
    exit 1
  fi
  echo "an app is pasted a text that its memory grows for, and goes on"
  # a key that is held while Shift goes down or comes up types another
  # character by the time it comes up: the app is told of it as up by
  # the code that it was told of it as down by (tests/keys.js)
  said="$(node --experimental-websocket tools/shot.mjs demos out/keys.png \
    --ms 1500 --eval "$(cat tests/keys.js)" 2>&1)" || true
  if ! echo "$said" | grep -q "^\[log\] keys: ok"; then
    echo "FAIL a key that came up was not told as up, in a browser:"
    echo "$said" | grep -v "^\[debug" | head -8
    exit 1
  fi
  echo "a key that is held is told as up by the code it went down by, \
whatever it types by then"
  # an app that checks itself, and does something wrong
  node tools/run.mjs out/schwac.wasm tests/misuse-app.schwa \
    out/misuse-app.wasm wgsl+checks > /dev/null
  app_misuses "a browser" misuse_page
  # an app run with arguments, which the page is given as &arg=
  node tools/run.mjs out/schwac.wasm tests/app-args.schwa out/app-args.wasm \
    wgsl > /dev/null
  said="$(node --experimental-websocket tools/shot.mjs app-args --no-picture \
    --ms 300 --page "host/web/index.html?app=app-args&headless&arg=one\
&arg=two%20words" 2>&1)" || true
  if ! echo "$said" | grep -qxF "[log] args: 2 |one| |two words|"; then
    echo "FAIL an app's arguments, in a browser:"
    echo "$said" | grep -v "^\[debug" | head -6
    exit 1
  fi
  # Tailwind, flown by the mouse and the keys: how long what was done
  # took to be given to the screen, and to be on it, which a browser
  # says of a key or a button (host/js/ggg.js)
  node tools/run.mjs out/schwac.wasm games/tailwind.schwa out/tailwind.wasm \
    wgsl > /dev/null
  said="$(node --experimental-websocket tools/shot.mjs tailwind \
    --no-picture --ms 1500 --eval "setTimeout(() => console.log('latency ' \
      + JSON.stringify(ggg.latency)), 2000); 0" \
    --do click:480:320,wait:200,move:500:340,wait:200,key:d,wait:200,\
click:480:320,wait:1500 2>&1)" || true
  latency="$(echo "$said" \
    | sed -n 's/^\[log\] latency \[\([0-9.e-]*\),\([0-9.e-]*\)\]$/\1 \2/p')"
  if ! awk "BEGIN { split(\"$latency\", l, \" \"); exit !(l[1] > 0 \
    && l[1] < 100 && l[2] > 0 && l[2] < 500) }"; then
    echo "FAIL how long what was done took to be seen, in a browser:"
    echo "$said" | grep -v "^\[debug" | head -8
    exit 1
  fi
  echo "a browser says how long what was done took to be given to the \
screen, $(echo "$latency" | cut -d' ' -f1 | cut -c1-4) ms, and to be on it"

  # an app that has the page hold the pointer for it, as the starlings'
  # eye does to be turned by the mouse: a pointer that is held is told
  # on past the app's edge, by how far the mouse went; and the app is
  # told when a browser refuses it or takes it back (tests/pointer.js,
  # where the browser's part is played)
  node tools/run.mjs out/schwac.wasm apps/starlings.schwa \
    out/starlings.wasm wgsl > /dev/null
  # (no picture is taken: the browser that the suite has draws by the
  # processor, and is minutes at the first frame of the starlings'
  # scene, which this does not look at)
  said="$(node --experimental-websocket tools/shot.mjs starlings \
    --no-picture --ms 3000 --eval "$(cat tests/pointer.js)" 2>&1)" || true
  if ! echo "$said" | grep -q "^\[log\] pointer: ok"; then
    echo "FAIL a pointer held for an app, in a browser:"
    echo "$said" | grep -v "^\[debug" | head -8
    exit 1
  fi
  echo "a page holds the pointer for an app: told on past the edge, and \
the app told when it is refused or taken back"
  # an app that is heard (apps/beeps.schwa), by nobody: no device until
  # a key goes down; then the key's sound, made in the device's thread
  # of the record that the page sent there; eight loud voices that come
  # out within 1; and a tune that it records, heard as it was written.
  # What the sounds are like is checked by ear, by the checks that the
  # app shows
  node tools/run.mjs out/schwac.wasm apps/beeps.schwa out/beeps.wasm wgsl \
    > /dev/null
  said="$(node --experimental-websocket tools/shot.mjs beeps out/beeps.png \
    --ms 500 --eval "$(cat tests/beeps.js)" \
    --do "wait:900,key:1,wait:1200,key:9,wait:4500,key:r,wait:5500" \
    2>&1)" || true
  if ! echo "$said" | grep -q "^\[log\] beeps: ok"; then
    echo "FAIL an app that is heard, in a browser:"
    echo "$said" | grep -v "^\[debug" | head -8
    exit 1
  fi
  echo "an app is heard once a key is pressed: its sound side makes the \
frames in the device's thread, of what the page sends it, within 1; and \
a recording, as it was written"
else
  echo "no browser here: the shaders were not given to one's compiler"
fi

# a window with no browser (host/node-sdl/), where its packages are
# installed and there is a screen to open one on: never shown, and with
# nothing heard
if [ -d host/node-sdl/node_modules/@kmamal/sdl ] \
  && screen; then
  # the apps it runs, each with its shaders: the tests above built some
  # of them for no host
  for app in apps/demos games/tailwind apps/galaxy tests/folders; do
    node tools/run.mjs out/schwac.wasm "$app.schwa" \
      "out/$(basename "$app").wasm" wgsl > /dev/null
  done
  node tools/run.mjs out/schwac.wasm apps/console.schwa \
    out/console-shaded.wasm wgsl > /dev/null
  said="$(node tests/window.mjs 2>&1)" || true
  if ! echo "$said" | grep -q "^a window with no browser runs the apps"; then
    echo "$said" | grep -v "^Warning: max" | head -8
    exit 1
  fi
  echo "$said" | grep "^a window with no browser"
  node tools/run.mjs out/schwac.wasm tests/letters.schwa \
    out/letters.wasm wgsl > /dev/null
  said="$(node host/node-sdl/shot.mjs letters out/letters-window.png \
    --size 480x160 --ms 2500 2>&1)" || true
  if ! echo "$said" | grep -q "^letters: ok"; then
    echo "FAIL a window with no browser: text past ASCII:"
    echo "$said" | grep -v "^Warning: max" | head -6
    exit 1
  fi
  node tools/run.mjs out/schwac.wasm tests/groups.schwa \
    out/groups.wasm wgsl > /dev/null
  said="$(node host/node-sdl/shot.mjs groups out/groups-window.png \
    --size 480x320 --ms 2000 2>&1)" || true
  if ! echo "$said" | grep -q "^groups: ok"; then
    echo "FAIL a window with no browser: groups, and drawing onto a texture:"
    echo "$said" | grep -v "^Warning: max" | head -6
    exit 1
  fi
  node tools/run.mjs out/schwac.wasm tests/scripts.schwa \
    out/scripts.wasm wgsl > /dev/null
  said="$(node host/node-sdl/shot.mjs scripts out/scripts-window.png \
    --size 480x160 --ms 2500 2>&1)" || true
  if ! echo "$said" | grep -q "^scripts: ok"; then
    echo "FAIL a window with no browser: characters past the repertoire:"
    echo "$said" | grep -v "^Warning: max" | head -6
    exit 1
  fi
  node tools/run.mjs out/schwac.wasm tests/misuse-app.schwa \
    out/misuse-app.wasm wgsl+checks > /dev/null
  app_misuses "a window with no browser" node host/node-sdl/shot.mjs \
    misuse-app out/misuse-app.png --ms 600 --
  echo "and draws text past ASCII, and any character where it is asked"
else
  echo "no window was tried: host/node-sdl has no packages installed, \
or there is no screen"
fi

# the host in C (host/c/), where its libraries are unpacked and there is
# a screen: a program with no JavaScript in it, which runs a module in a
# window; here one that is never shown, with nothing heard
if [ -e host/c/unpacked/wasmtime/include/wasmtime.h ] \
  && [ -e host/c/unpacked/dawn/include/webgpu/webgpu.h ] \
  && screen; then
  ./build host > /dev/null
  for app in apps/demos games/tailwind apps/galaxy apps/sand \
    apps/starlings tests/folders; do
    node tools/run.mjs out/schwac.wasm "$app.schwa" \
      "out/$(basename "$app").wasm" wgsl > /dev/null
  done
  node tools/run.mjs out/schwac.wasm tests/meshes.schwa out/meshes.wasm \
    wgsl > /dev/null
  node tools/run.mjs out/schwac.wasm tests/images.schwa out/images.wasm \
    wgsl > /dev/null
  node tools/run.mjs out/schwac.wasm tests/letters.schwa \
    out/letters.wasm wgsl > /dev/null
  node tools/run.mjs out/schwac.wasm tests/groups.schwa \
    out/groups.wasm wgsl > /dev/null
  node tools/run.mjs out/schwac.wasm tests/scripts.schwa \
    out/scripts.wasm wgsl > /dev/null
  node tools/run.mjs out/schwac.wasm apps/console.schwa \
    out/console-shaded.wasm wgsl > /dev/null
  # Runs an app in the host, and says what it said; fails if it stopped,
  # or a shader of it was refused.
  hosted() {
    said="$(out/ggg "$@" --hidden --mute 2>&1)" || {
      echo "FAIL the host in C, at $1:"
      echo "$said" | grep -v "^Warning: max" | head -8
      exit 1
    }
    said="$(echo "$said" | grep -v "^Warning: max")"
  }
  # the directory; a click on the second card, which is the game, and
  # one that begins it: it is heard
  hosted demos --ms 500 --do click:480:198,wait:900,click:480:300,wait:900
  loudest="$(echo "$said" | sed -n 's/.*"loudest":\([0-9.e-]*\).*/\1/p')"
  if ! awk "BEGIN { exit !(\"$loudest\" + 0 > 0.01) }"; then
    echo "FAIL the host in C: a game that is left for is not heard: $said"
    exit 1
  fi
  # and back from it, to the directory, which has no sound
  hosted demos --ms 500 --do click:480:198,wait:900,back,wait:700
  if echo "$said" | grep -q '"sound"'; then
    echo "FAIL the host in C: nothing was gone back to: $said"
    exit 1
  fi
  # Tailwind, flown by the mouse and the keys: how long what was done
  # took to be given to the screen. Dawn never says when a frame is on
  # the screen
  hosted tailwind --ms 500 \
    --do click:480:300,wait:200,move:500:320,wait:200,key:d,wait:200,up:d
  latency="$(echo "$said" \
    | sed -n 's/.*"latency":\[\([0-9.e-]*\),\([0-9.e-]*\)\].*/\1 \2/p')"
  if ! awk "BEGIN { split(\"$latency\", l, \" \"); exit !(l[1] > 0 \
    && l[1] < 100 && l[2] == -1) }"; then
    echo "FAIL the host in C: how long what was done took to be seen: $said"
    exit 1
  fi
  tests/frames.sh ggg
  # a program, which has no window: one that computes on the GPU
  node tools/run.mjs out/schwac.wasm tests/compute.schwa out/compute.wasm \
    wgsl > /dev/null
  computes "$computed" out/ggg compute --
  # an app run with arguments, which are what follows --, options of
  # the host's among them; and --help, which says what the host takes
  node tools/run.mjs out/schwac.wasm tests/app-args.schwa out/app-args.wasm \
    wgsl > /dev/null
  said="$(out/ggg app-args --hidden --mute --ms 100 -- one "two words" \
    --size 2>&1)"
  if ! echo "$said" | grep -qxF "args: 3 |one| |two words| |--size|"; then
    echo "FAIL the host in C: an app's arguments: $said"
    exit 1
  fi
  if ! out/ggg --help | grep -q "^  click:X:Y"; then
    echo "FAIL the host in C: --help does not say the steps"
    exit 1
  fi
  if out/ggg --hiden > /dev/null 2>&1; then
    echo "FAIL the host in C: an option that is none is taken"
    exit 1
  fi
  # an app that checks itself, and does something wrong
  node tools/run.mjs out/schwac.wasm tests/misuse-app.schwa \
    out/misuse-app.wasm wgsl+checks > /dev/null
  app_misuses "the host in C" out/ggg misuse-app --hidden --mute --ms 600 --
  # an app that lists a folder, and says what it found
  hosted folders --ms 300
  if ! echo "$said" | grep -qxF "$folders"; then
    echo "FAIL the host in C: a folder's list: $said"
    exit 1
  fi
  # a tune that an app records, heard as a recording is, sent across as
  # it plays to the device's thread: its loudest frames are 13000 in
  # 32768, as it wrote them
  node tools/run.mjs out/schwac.wasm apps/beeps.schwa out/beeps.wasm wgsl \
    > /dev/null
  hosted beeps --ms 500 --do key:r,wait:1500
  loudest="$(echo "$said" | sed -n 's/.*"loudest":\([0-9.e-]*\).*/\1/p')"
  if ! awk "BEGIN { l = \"$loudest\" + 0; exit !(l > 0.392 && l < 0.402) }"
  then
    echo "FAIL the host in C: a recording is heard at $loudest: $said"
    exit 1
  fi
  # an app with threads, which says how many it runs
  hosted galaxy --ms 2000
  if ! echo "$said" | grep -q "^galaxy: [0-9]* threads"; then
    echo "FAIL the host in C: an app's threads: $said"
    exit 1
  fi
  # one that computes on the GPU, draws on textures and reads back. Its
  # frames wait for the screen while they are made within the screen's
  # turn, and are shown as they come when they take longer: told a turn
  # that every frame is made in, and one that none is
  hosted sand --ms 1500 --turn 1000
  if ! echo "$said" | grep -q '"waits":true'; then
    echo "FAIL the host in C: frames made in time don't wait for the \
screen: $said"
    exit 1
  fi
  hosted sand --ms 1500 --turn 0.01
  if echo "$said" | grep -q '"waits":true'; then
    echo "FAIL the host in C: frames that are late still wait for the \
screen: $said"
    exit 1
  fi
  # the starlings, whose scene is a shader that goes to 17 memories,
  # textures and samplers, where the host kept 16 and the GPU refused
  # it: the dusk's sky is drawn over the lake, and nothing is refused
  hosted starlings --size 960x600 --scale 1 --ms 2500 --pixel 300:140 \
    --shot out/starlings-dawn.png
  if echo "$said" | grep -q "refused" ||
     ! echo "$said" | awk '/^pixel/ { blue = $4 > 200 } END { exit !blue }'
  then
    echo "FAIL the host in C: the starlings' sky is not drawn:"
    echo "$said" | head -4
    exit 1
  fi
  # and a test's own shaders, for what they say (tests/meshes.schwa)
  hosted meshes --ms 3000
  for line in "drawn -16776961 -16777216 -65281 -65536" "marked 64" \
    "counted 128" "image 4 4" "texel -16744193" "timed 1 1" \
    "made 1"; do
    if ! echo "$said" | grep -q "^$line\$"; then
      echo "FAIL the host in C: meshes was to say: $line"
      echo "$said" | head -10
      exit 1
    fi
  done
  # images, which read their frame back (tests/images.schwa)
  hosted images --scale 1 --size 480x200 --ms 1500
  if ! echo "$said" | grep -q "^images: ok"; then
    echo "FAIL the host in C: images were not drawn as they should be:"
    echo "$said" | grep -v "^Warning: max" | head -6
    exit 1
  fi
  # textures (tests/pictures.schwa), as in a browser: among them, a
  # pass's samples made one on a level of a texture that has two, which
  # Dawn refused while the whole texture was its target
  node tools/run.mjs out/schwac.wasm tests/pictures.schwa \
    out/pictures.wasm wgsl > /dev/null
  hosted pictures --ms 2000
  if ! echo "$said" | grep -q \
    "^$pictures_said"
  then
    echo "FAIL the host in C: pictures' textures are not as they should be:"
    echo "$said" | head -6
    exit 1
  fi
  # text past ASCII (tests/letters.schwa), at two scales
  for scale in 1 2; do
    hosted letters --scale $scale --size 480x160 --ms 1500
    if ! echo "$said" | grep -q "^letters: ok"; then
      echo "FAIL the host in C: text past ASCII, at a scale of $scale:"
      echo "$said" | head -6
      exit 1
    fi
    # groups that are turned and sized, and gfx drawn onto a texture
    hosted groups --scale $scale --size 480x320 --ms 1000
    if ! echo "$said" | grep -q "^groups: ok"; then
      echo "FAIL the host in C: groups, at a scale of $scale:"
      echo "$said" | head -6
      exit 1
    fi
    # any character, in a font that fontconfig finds where the family's
    # has it not
    hosted scripts --scale $scale --size 480x160 --ms 1500
    if ! echo "$said" | grep -q "^scripts: ok"; then
      echo "FAIL the host in C: characters past the repertoire, at a \
scale of $scale:"
      echo "$said" | head -6
      exit 1
    fi
  done
  # the console, an app in a thread of its own with the compiler in it:
  # statements typed to it are built and run; one that never ends is
  # stopped by Escape, or the next would never be seen to; and what the
  # session draws, all of its pane red, is on the screen, and then blue
  # once (ggg image) is imported, whose paint reads a memory that the
  # session binds as each frame is presented; and yellow by a statement
  # that gives a paint that reads a memory and binds it as its next
  # frame is drawn, which the shader that asks for it waits for
  hosted console-shaded --scale 1 --ms 2500 --pixel 720:180 \
    --shot out/host-console.png --do "type:(var turns i32 0),key:return,\
wait:900,type:(func (spin) (loop again (inc! turns) (br again))),key:return,\
wait:900,type:(spin),key:return,wait:1200,key:escape,wait:1000,\
type:(impl (app-draw [w f32] [h f32]) (fill-box 0.0 0.0 w h (rgb #xff0000))),\
key:return,wait:1500,type:(import (ggg image)),key:return,wait:900,\
type:(impl (app-draw [w f32] [h f32]) (fill-box 0.0 0.0 w h (rgb #x0000ff))),\
key:return,wait:1500,type:(begin (shader-memory tint f32) \
(var tint-buf i32 0) (func (tinted [p f32x2] [with f32x4]) -> f32x4 \
(f32x4 1.0 1.0 (^ tint) 1.0)) (impl (app-draw [w f32] [h f32]) \
(when (= tint-buf 0) (set! tint-buf (gpu-buffer 1)) (gpu-bind tint tint-buf)) \
(fill-box 0.0 0.0 w h (shaded tinted 0.0 0.0 0.0 0.0)))),key:return,wait:4000"
  if ! echo "$said" | grep -q "^pixel 255 255 0\$"; then
    echo "FAIL the host in C: the console's session was to paint its pane:"
    echo "$said" | head -6
    exit 1
  fi
  echo "the host in C runs the apps, with no JavaScript: a game heard, an \
app left for another and gone back to, a folder listed, threads, what a \
GPU does with buffers, textures and passes, and the console, whose \
session is stopped and draws"
else
  echo "the host in C was not tried: its libraries are not unpacked, or \
there is no screen"
fi

# the same host on Vulkan itself (host/c/gpu-vulkan.c), where there are
# Vulkan's headers too: a program with no compiler of a shading
# language in it, which runs the modules with their shaders in SPIR-V,
# as the compiler in schwa writes them
if [ -e host/c/unpacked/wasmtime/include/wasmtime.h ] \
  && pkg-config --exists vulkan sdl3 \
  && screen; then
  ./build host-vulkan > /dev/null
  mkdir -p out/spirv
  for top in apps/demos games/tailwind apps/galaxy apps/sand tests/meshes \
    tests/solid tests/pictures tests/back tests/images tests/letters \
    tests/groups \
    tests/scripts apps/starlings; do
    node tools/run.mjs out/schwac.wasm "$top.schwa" \
      "out/spirv/$(basename "$top").wasm" spirv > /dev/null
  done
  node tools/run.mjs out/schwac.wasm apps/console.schwa \
    out/spirv/console-shaded.wasm spirv > /dev/null
  # Runs an app in it, and says what it said; fails if it stopped, or a
  # shader of it was not taken.
  vulkaned() {
    said="$(out/ggg-vulkan "$@" --hidden --mute 2>&1)" || {
      echo "FAIL the host on Vulkan, at $1:"
      echo "$said" | head -8
      exit 1
    }
  }
  vulkaned demos --ms 500 --do click:480:198,wait:900,click:480:300,wait:900
  loudest="$(echo "$said" | sed -n 's/.*"loudest":\([0-9.e-]*\).*/\1/p')"
  if ! awk "BEGIN { exit !(\"$loudest\" + 0 > 0.01) }"; then
    echo "FAIL the host on Vulkan: a game that is left for is not heard: $said"
    exit 1
  fi
  vulkaned demos --ms 500 --do click:480:198,wait:900,back,wait:700
  if echo "$said" | grep -q '"sound"'; then
    echo "FAIL the host on Vulkan: nothing was gone back to: $said"
    exit 1
  fi
  # how long what was done took to be given to the screen; a window that
  # is never shown has its frames on no screen
  vulkaned tailwind --ms 500 \
    --do click:480:300,wait:200,move:500:320,wait:200,key:d,wait:200,up:d
  latency="$(echo "$said" \
    | sed -n 's/.*"latency":\[\([0-9.e-]*\),\([0-9.e-]*\)\].*/\1 \2/p')"
  if ! awk "BEGIN { split(\"$latency\", l, \" \"); exit !(l[1] > 0 \
    && l[1] < 100) }"; then
    echo "FAIL the host on Vulkan: how long what was done took to be seen: \
$said"
    exit 1
  fi
  tests/frames.sh ggg-vulkan
  vulkaned galaxy --ms 2000
  if ! echo "$said" | grep -q "^galaxy: [0-9]* threads"; then
    echo "FAIL the host on Vulkan: an app's threads: $said"
    exit 1
  fi
  vulkaned sand --ms 1500 --turn 1000
  if ! echo "$said" | grep -q '"waits":true'; then
    echo "FAIL the host on Vulkan: frames made in time don't wait for the \
screen: $said"
    exit 1
  fi
  vulkaned sand --ms 1500 --turn 0.01
  if echo "$said" | grep -q '"waits":true'; then
    echo "FAIL the host on Vulkan: frames that are late still wait for \
the screen: $said"
    exit 1
  fi
  # an app that has the host hold the pointer for it, the starlings'
  # eye, which the mouse turns: the mouse gone 300 pixels to the right
  # with the pointer where it was, as SDL tells one that is held, turns
  # the eye off the reed bed, which is dark at this place of the
  # picture, to the lake, which is blue at the dusk that the app begins
  # at
  vulkaned starlings --size 1280x800 --scale 1 --ms 2500 --pixel 800:502 \
    --shot out/vulkan-held.png \
    --do mouse:1:0,mouse:300:0,wait:300
  if ! echo "$said" |
    awk '/^pixel/ { blue = $4 > 120 } END { exit !blue }'; then
    echo "FAIL the host on Vulkan: a pointer held for an app was to turn \
the starlings' eye off the reed bed: $said"
    exit 1
  fi
  # a key is told as it comes, and once: N puts a low sun in the
  # starlings' sky, which is the dusk's blue at this place and the
  # sun's yellow under it (157 of blue for 249); told twice, as a key
  # and then as its text, N would take the sun out again
  vulkaned starlings --size 1280x800 --scale 1 --ms 2500 --pixel 1100:330 \
    --shot out/vulkan-keys.png --do key:n,up:n,wait:600
  if ! echo "$said" |
    awk '/^pixel/ { sun = $4 < 200 } END { exit !sun }'; then
    echo "FAIL the host on Vulkan: a key was to be told once, and N to \
put a sun in the starlings' sky: $said"
    exit 1
  fi
  # and a repeat of a key that is not down is of no key: one that came
  # after its key came up would leave the key down for good. N, so: the
  # sky stays the dusk's
  vulkaned starlings --size 1280x800 --scale 1 --ms 2500 --pixel 1100:330 \
    --shot out/vulkan-again.png --do again:n,wait:600
  if ! echo "$said" |
    awk '/^pixel/ { dusk = $4 > 220 } END { exit !dusk }'; then
    echo "FAIL the host on Vulkan: a repeat of a key that was not down \
was told as the key: $said"
    exit 1
  fi
  # and a key that the app has as down and the keyboard has as up is
  # told up, whatever became of the word that it came up: W, down at
  # its own place with no keyboard under it
  export GGG_TRACE=out/vulkan-held.trace
  vulkaned starlings --ms 500 --do held:w,wait:300
  unset GGG_TRACE
  if ! grep -q "key let go 119" out/vulkan-held.trace; then
    echo "FAIL the host on Vulkan: a key that the keyboard has up was \
left down for the app:"
    grep "key " out/vulkan-held.trace | head -4
    exit 1
  fi
  vulkaned meshes --ms 3000
  for line in "drawn -16776961 -16777216 -65281 -65536" "marked 64" \
    "counted 128" "image 4 4" "texel -16744193" "timed 1 1" \
    "made 1"; do
    if ! echo "$said" | grep -q "^$line\$"; then
      echo "FAIL the host on Vulkan: meshes was to say: $line"
      echo "$said" | head -10
      exit 1
    fi
  done
  vulkaned images --scale 1 --size 480x200 --ms 1500
  if ! echo "$said" | grep -q "^images: ok"; then
    echo "FAIL the host on Vulkan: images were not drawn as they should be:"
    echo "$said" | head -6
    exit 1
  fi
  vulkaned letters --scale 1 --size 480x160 --ms 1500
  if ! echo "$said" | grep -q "^letters: ok"; then
    echo "FAIL the host on Vulkan: text past ASCII:"
    echo "$said" | head -6
    exit 1
  fi
  vulkaned groups --scale 1 --size 480x320 --ms 1000
  if ! echo "$said" | grep -q "^groups: ok"; then
    echo "FAIL the host on Vulkan: groups, and drawing onto a texture:"
    echo "$said" | head -6
    exit 1
  fi
  vulkaned scripts --scale 1 --size 480x160 --ms 1500
  if ! echo "$said" | grep -q "^scripts: ok"; then
    echo "FAIL the host on Vulkan: characters past the repertoire:"
    echo "$said" | head -6
    exit 1
  fi
  # a texture that the GPU can't make stops the app that asks for it, in
  # words, and not the host: too large, of too many levels, of more
  # memory than there is; and one that it can, does not
  node tools/run.mjs out/schwac.wasm tests/oversized.schwa \
    out/spirv/oversized.wasm spirv > /dev/null
  for width in 600 602 604; do
    said="$(timeout 20 out/ggg-vulkan oversized --ms 300 --scale 1 \
      --size "${width}x200" --hidden --mute 2>&1)" || true
    if ! echo "$said" | grep -q "^stopped: the GPU .* texture of the format"
    then
      echo "FAIL the host on Vulkan: a texture that is too much, $width:"
      echo "$said" | head -6
      exit 1
    fi
  done
  vulkaned oversized --ms 300 --scale 1 --size 606x200
  # a scene with depths and four samples to a pixel, which stands still:
  # the frame is the one that the host by Dawn draws, where that host
  # is, to the byte
  vulkaned solid --ms 1200 --shot out/solid-vulkan.png
  if [ -x out/ggg ]; then
    node tools/run.mjs out/schwac.wasm tests/solid.schwa out/solid.wasm \
      wgsl > /dev/null
    out/ggg solid --hidden --mute --ms 1200 --shot out/solid-dawn.png \
      > /dev/null 2>&1
    if ! cmp -s out/solid-vulkan.png out/solid-dawn.png; then
      echo "FAIL the host on Vulkan draws another frame than the host by \
Dawn: out/solid-vulkan.png, out/solid-dawn.png"
      exit 1
    fi
  fi
  # and the one that it draws of another compiler's SPIR-V of the same
  # shaders, tint's of their WGSL, where tint is
  if tint_spirv; then
    node tools/run.mjs out/schwac.wasm tests/solid.schwa out/solid.wasm \
      wgsl > /dev/null
    node tools/spirv.mjs out/solid.wasm out/tint/solid.wasm > /dev/null
    vulkaned out/tint/solid.wasm --ms 1200 --shot out/solid-tint.png
    if ! cmp -s out/solid-vulkan.png out/solid-tint.png; then
      echo "FAIL the host on Vulkan draws another frame of the \
compiler's SPIR-V than of tint's: out/solid-vulkan.png, out/solid-tint.png"
      exit 1
    fi
  fi
  # words asked of a buffer; and textures: painted, sampled three ways,
  # written by a shader, and drawn on with depths that a fragment
  # function gives, the last number here the depth of a texel
  vulkaned back --ms 1500
  if ! echo "$said" | grep -q "read back 1 8 16 2680"; then
    echo "FAIL the host on Vulkan: back was to be given its words: $said"
    exit 1
  fi
  # an app that checks itself, and does something wrong
  node tools/run.mjs out/schwac.wasm tests/misuse-app.schwa \
    out/spirv/misuse-app.wasm spirv+checks > /dev/null
  app_misuses "the host on Vulkan" out/ggg-vulkan misuse-app --hidden \
    --mute --ms 600 --
  # a program, which has no window
  node tools/run.mjs out/schwac.wasm tests/compute.schwa \
    out/spirv/compute.wasm spirv > /dev/null
  computes "$computed" out/ggg-vulkan compute --
  vulkaned pictures --ms 2000
  if ! echo "$said" | grep -q \
    "$pictures_said"
  then
    echo "FAIL the host on Vulkan: pictures' textures are not as they \
should be:"
    echo "$said" | head -6
    exit 1
  fi
  # the console, whose session writes its shaders as it goes, in the
  # language that this host takes: what it draws is on the screen, and
  # goes on being once a library's paint reads a memory of its own, and
  # once a statement gives a paint that reads a memory and binds it as
  # its next frame is drawn: all of the pane yellow at the end
  vulkaned console-shaded --scale 1 --ms 2500 --pixel 720:180 \
    --shot out/vulkan-console.png --do "type:(var turns i32 0),key:return,\
wait:900,type:(func (spin) (loop again (inc! turns) (br again))),key:return,\
wait:900,type:(spin),key:return,wait:1200,key:escape,wait:1000,\
type:(impl (app-draw [w f32] [h f32]) (fill-box 0.0 0.0 w h (rgb #xff0000))),\
key:return,wait:1500,type:(import (ggg image)),key:return,wait:900,\
type:(impl (app-draw [w f32] [h f32]) (fill-box 0.0 0.0 w h (rgb #x0000ff))),\
key:return,wait:1500,type:(begin (shader-memory tint f32) \
(var tint-buf i32 0) (func (tinted [p f32x2] [with f32x4]) -> f32x4 \
(f32x4 1.0 1.0 (^ tint) 1.0)) (impl (app-draw [w f32] [h f32]) \
(when (= tint-buf 0) (set! tint-buf (gpu-buffer 1)) (gpu-bind tint tint-buf)) \
(fill-box 0.0 0.0 w h (shaded tinted 0.0 0.0 0.0 0.0)))),key:return,wait:4000"
  if ! echo "$said" | grep -q "^pixel 255 255 0\$"; then
    echo "FAIL the host on Vulkan: the console's session was to paint its \
pane, with shaders that it wrote in SPIR-V:"
    echo "$said" | head -6
    exit 1
  fi
  echo "the same host on Vulkan itself, with no compiler of a shading \
language in it, runs the apps of the SPIR-V that the compiler writes: it \
draws a frame as the host by Dawn does, to the byte, and as it does of \
another compiler's SPIR-V; it holds the pointer for an app, and tells \
a key once, as it comes; and the console's session draws there, by \
shaders written in SPIR-V as it runs"
  # ---- an app's code compiled ahead of time, two ways
  # by the engine, for one that only runs what was compiled: a test's
  # own shaders, for what they say; a frame, which is the first host's;
  # and an app that compiles as it runs is refused, by name
  if [ -e host/c/unpacked/wasmtime/min/lib/libwasmtime.a ]; then
    ./build host-vulkan-ahead > /dev/null
    out/ggg-vulkan --ahead meshes solid sand > /dev/null
    aheaded() {
      said="$(out/ggg-vulkan-ahead "$@" --hidden --mute 2>&1)" || {
        echo "FAIL the host of what was compiled ahead, at $1:"
        echo "$said" | head -8
        exit 1
      }
    }
    aheaded sand --ms 1000
    aheaded meshes --ms 3000
    for line in "drawn -16776961 -16777216 -65281 -65536" "marked 64" \
      "counted 128" "image 4 4" "texel -16744193" "timed 1 1" \
      "made 1"; do
      if ! echo "$said" | grep -q "^$line\$"; then
        echo "FAIL the host of what was compiled ahead: meshes was to \
say: $line"
        echo "$said" | head -10
        exit 1
      fi
    done
    aheaded solid --ms 1200 --shot out/solid-ahead.png
    if ! cmp -s out/solid-vulkan.png out/solid-ahead.png; then
      echo "FAIL code compiled ahead draws another frame than the engine \
that compiles: out/solid-vulkan.png, out/solid-ahead.png"
      exit 1
    fi
    # the console as it was built for this host above: out/spirv has
    # no other, in a tree where nothing else built one
    if out/ggg-vulkan-ahead console-shaded --hidden --mute --ms 300 \
      > out/ahead-console.txt 2>&1 ||
      ! grep -q "compiled ahead" out/ahead-console.txt; then
      echo "FAIL the host of what was compiled ahead was to say that the \
console is not compiled for it:"
      head -4 out/ahead-console.txt
      exit 1
    fi
    echo "the host on Vulkan runs code that was compiled ahead of time, \
by an engine with no compiler in it: it says and draws the same"
  else
    echo "the host of what was compiled ahead was not tried: wasmtime's \
small library is not unpacked"
  fi
  # and with no engine: the module made into C by wasm2c, and compiled
  # with the host into one program
  if { [ -e host/c/unpacked/wabt/bin/wasm2c ] ||
       command -v wasm2c > /dev/null; } &&
     { [ -e host/c/unpacked/simde/simde/wasm/simd128.h ] ||
       [ -e /usr/include/simde/wasm/simd128.h ]; }; then
    for app in sand meshes solid; do
      ./build native "$app" > /dev/null
    done
    alone() {
      app="$1"
      shift
      said="$("out/$app-native" "$@" --hidden --mute 2>&1)" || {
        echo "FAIL an app as a program with no engine, $app:"
        echo "$said" | head -8
        exit 1
      }
    }
    alone sand --ms 1000
    alone meshes --ms 3000
    for line in "drawn -16776961 -16777216 -65281 -65536" "marked 64" \
      "counted 128" "image 4 4" "texel -16744193" "timed 1 1" \
      "made 1"; do
      if ! echo "$said" | grep -q "^$line\$"; then
        echo "FAIL an app as a program with no engine: meshes was to \
say: $line"
        echo "$said" | head -10
        exit 1
      fi
    done
    # one that checks itself, which FOR asks for besides the language
    # that it is built for
    FOR=wgsl+checks ./build native misuse-app > /dev/null
    app_misuses "an app with no engine" out/misuse-app-native --hidden \
      --mute --ms 600 --
    # and a program, which has no window
    ./build native tests/compute.schwa > /dev/null
    computes "" out/compute-native
    alone solid --ms 1200 --shot out/solid-native.png
    if ! cmp -s out/solid-vulkan.png out/solid-native.png; then
      echo "FAIL an app with no engine draws another frame than the \
engine's: out/solid-vulkan.png, out/solid-native.png"
      exit 1
    fi
    # an app with threads, where the tool was taught them (./build
    # wasm2c): each thread an instance on one memory, which sleep and
    # wake one another
    if ./build native galaxy > /dev/null 2>&1; then
      alone galaxy --ms 2000
      if ! echo "$said" | grep -q "^galaxy: [0-9]* threads"; then
        echo "FAIL an app as a program with no engine: its threads: $said"
        exit 1
      fi
      threaded=", and an app's threads run"
    else
      threaded="; an app with threads was not tried, the tool being as it \
is released"
    fi
    echo "an app is a program with no engine in it, its module made \
into C: it says and draws the same, and so does one that computes with \
no window$threaded"
  else
    echo "an app as a program with no engine was not tried: wabt or \
simde is not unpacked"
  fi
else
  echo "the host on Vulkan was not tried: Vulkan's headers or a screen \
is missing"
fi

# the same host on Metal itself (host/c/gpu-metal.m), on a Mac: a
# program with nothing between it and the GPU, which runs the modules
# with their shaders in MSL, as the compiler in schwa writes them, and
# has Metal compile them
if [ "$(uname)" = Darwin ] \
  && [ -e host/c/unpacked/wasmtime/include/wasmtime.h ] \
  && pkg-config --exists sdl3 && screen; then
  ./build host-metal > /dev/null
  mkdir -p out/msl
  for top in apps/demos games/tailwind apps/galaxy apps/sand tests/meshes \
    tests/solid tests/pictures tests/back tests/letters tests/scripts \
    tests/groups \
    apps/starlings; do
    node tools/run.mjs out/schwac.wasm "$top.schwa" \
      "out/msl/$(basename "$top").wasm" msl > /dev/null
  done
  node tools/run.mjs out/schwac.wasm apps/console.schwa \
    out/msl/console-shaded.wasm msl > /dev/null
  # Runs an app in it, and says what it said; fails if it stopped, or a
  # shader of it was not taken.
  metaled() {
    said="$(out/ggg-metal "$@" --hidden --mute 2>&1)" || {
      echo "FAIL the host on Metal, at $1:"
      echo "$said" | head -8
      exit 1
    }
    if echo "$said" | grep -q "^ggg: the shader .* is not used"; then
      echo "FAIL the host on Metal, at $1: Metal refused a shader:"
      echo "$said" | head -8
      exit 1
    fi
  }
  metaled demos --ms 500 --do click:480:198,wait:900,click:480:300,wait:900
  loudest="$(echo "$said" | sed -n 's/.*"loudest":\([0-9.e-]*\).*/\1/p')"
  if ! awk "BEGIN { exit !(\"$loudest\" + 0 > 0.01) }"; then
    echo "FAIL the host on Metal: a game that is left for is not heard: $said"
    exit 1
  fi
  metaled galaxy --ms 2000
  if ! echo "$said" | grep -q "^galaxy: [0-9]* threads"; then
    echo "FAIL the host on Metal: an app's threads: $said"
    exit 1
  fi
  metaled sand --ms 1500 --turn 1000
  if ! echo "$said" | grep -q '"waits":true'; then
    echo "FAIL the host on Metal: frames made in time don't wait for the \
screen: $said"
    exit 1
  fi
  # the starlings' eye, which the mouse turns off the reed bed to the
  # lake; and N, which puts a low sun in their sky, told once: as of
  # the host on Vulkan above
  metaled starlings --size 1280x800 --scale 1 --ms 2500 --pixel 800:502 \
    --shot out/metal-held.png \
    --do mouse:1:0,mouse:300:0,wait:300
  if ! echo "$said" |
    awk '/^pixel/ { blue = $4 > 120 } END { exit !blue }'; then
    echo "FAIL the host on Metal: a pointer held for an app was to turn \
the starlings' eye off the reed bed: $said"
    exit 1
  fi
  metaled starlings --size 1280x800 --scale 1 --ms 2500 --pixel 1100:330 \
    --shot out/metal-keys.png --do key:n,up:n,wait:600
  if ! echo "$said" |
    awk '/^pixel/ { sun = $4 < 200 } END { exit !sun }'; then
    echo "FAIL the host on Metal: a key was to be told once, and N to \
put a sun in the starlings' sky: $said"
    exit 1
  fi
  metaled meshes --ms 3000
  for line in "drawn -16776961 -16777216 -65281 -65536" "marked 64" \
    "counted 128" "image 4 4" "texel -16744193" "timed 1 1" \
    "made 1"; do
    if ! echo "$said" | grep -q "^$line\$"; then
      echo "FAIL the host on Metal: meshes was to say: $line"
      echo "$said" | head -10
      exit 1
    fi
  done
  # a scene with depths and four samples to a pixel, which stands still:
  # the frame is the one that the host by Dawn draws, where that host
  # is, to the byte
  metaled letters --scale 1 --size 480x160 --ms 1500
  if ! echo "$said" | grep -q "^letters: ok"; then
    echo "FAIL the host on Metal: text past ASCII:"
    echo "$said" | head -6
    exit 1
  fi
  metaled groups --scale 1 --size 480x320 --ms 1000
  if ! echo "$said" | grep -q "^groups: ok"; then
    echo "FAIL the host on Metal: groups, and drawing onto a texture:"
    echo "$said" | head -6
    exit 1
  fi
  metaled scripts --scale 1 --size 480x160 --ms 1500
  if ! echo "$said" | grep -q "^scripts: ok"; then
    echo "FAIL the host on Metal: characters past the repertoire:"
    echo "$said" | head -6
    exit 1
  fi
  metaled solid --ms 1200 --shot out/solid-metal.png
  if [ -x out/ggg ]; then
    node tools/run.mjs out/schwac.wasm tests/solid.schwa out/solid.wasm \
      wgsl > /dev/null
    out/ggg solid --hidden --mute --ms 1200 --shot out/solid-dawn.png \
      > /dev/null 2>&1
    if ! cmp -s out/solid-metal.png out/solid-dawn.png; then
      echo "FAIL the host on Metal draws another frame than the host by \
Dawn: out/solid-metal.png, out/solid-dawn.png"
      exit 1
    fi
  fi
  metaled back --ms 1500
  if ! echo "$said" | grep -q "read back 1 8 16 2680"; then
    echo "FAIL the host on Metal: back was to be given its words: $said"
    exit 1
  fi
  metaled pictures --ms 2000
  if ! echo "$said" | grep -q \
    "$pictures_said"
  then
    echo "FAIL the host on Metal: pictures' textures are not as they \
should be:"
    echo "$said" | head -6
    exit 1
  fi
  # the console, whose session writes its shaders as it goes, in the
  # language that this host takes: what it draws is on the screen, and
  # goes on being once a library's paint reads a memory of its own, and
  # once a statement gives a paint that reads a memory and binds it as
  # its next frame is drawn: all of the pane yellow at the end
  metaled console-shaded --scale 1 --ms 2500 --pixel 720:180 \
    --shot out/metal-console.png --do "type:(var turns i32 0),key:return,\
wait:900,type:(func (spin) (loop again (inc! turns) (br again))),key:return,\
wait:900,type:(spin),key:return,wait:1200,key:escape,wait:1000,\
type:(impl (app-draw [w f32] [h f32]) (fill-box 0.0 0.0 w h (rgb #xff0000))),\
key:return,wait:1500,type:(import (ggg image)),key:return,wait:900,\
type:(impl (app-draw [w f32] [h f32]) (fill-box 0.0 0.0 w h (rgb #x0000ff))),\
key:return,wait:1500,type:(begin (shader-memory tint f32) \
(var tint-buf i32 0) (func (tinted [p f32x2] [with f32x4]) -> f32x4 \
(f32x4 1.0 1.0 (^ tint) 1.0)) (impl (app-draw [w f32] [h f32]) \
(when (= tint-buf 0) (set! tint-buf (gpu-buffer 1)) (gpu-bind tint tint-buf)) \
(fill-box 0.0 0.0 w h (shaded tinted 0.0 0.0 0.0 0.0)))),key:return,wait:4000"
  if ! echo "$said" | grep -q "^pixel 255 255 0\$"; then
    echo "FAIL the host on Metal: the console's session was to paint its \
pane, with shaders that it wrote in MSL:"
    echo "$said" | head -6
    exit 1
  fi
  # programs, which have no window: one that computes on the GPU, and
  # those that do what a program does under Node
  node tools/run.mjs out/schwac.wasm tests/compute.schwa \
    out/msl/compute.wasm msl > /dev/null
  computes "$computed" out/ggg-metal compute --
  streams out/ggg-metal out/streams.wasm --
  high out/ggg-metal out/high-host.wasm --
  misuses out/ggg-metal out/misuse.wasm --
  named="innermost < between < outermost < main"
  traps "out/ggg-metal out/traps.wasm --" "$named" "$named" deeper
  said="$(out/ggg-metal out/rows.wasm --)"
  if [ "$said" != "$rows" ]; then
    echo "FAIL rows of a picture by threads, by the host on Metal: $said"
    exit 1
  fi
  said="$(out/ggg-metal out/traps.wasm -- thread 2>&1)" && status=0 ||
    status=$?
  if [ "$status" != 70 ] || ! echo "$said" | grep -qx \
    "  in innermost < between < outermost < in-thread < thread-run"; then
    echo "FAIL a trap in a thread, by the host on Metal: status $status: \
$said"
    exit 1
  fi
  natively=""
  # and with no engine: the module made into C by wasm2c, and compiled
  # with this host into one program
  if { [ -e host/c/unpacked/wabt/bin/wasm2c ] ||
       command -v wasm2c > /dev/null; } &&
     { [ -e host/c/unpacked/simde/simde/wasm/simd128.h ] ||
       [ -e /usr/include/simde/wasm/simd128.h ]; }; then
    ./build native-metal solid > /dev/null
    out/solid-metal --hidden --mute --ms 1200 \
      --shot out/solid-metal-native.png > /dev/null 2>&1 || {
      echo "FAIL an app as a program with no engine, on Metal: solid"
      exit 1
    }
    if ! cmp -s out/solid-metal.png out/solid-metal-native.png; then
      echo "FAIL an app with no engine draws another frame on Metal than \
the engine's: out/solid-metal.png, out/solid-metal-native.png"
      exit 1
    fi
    ./build native-metal tests/compute.schwa > /dev/null
    computes "" out/compute-metal
    natively="; and an app is a program with no engine in it there too, \
which draws the same, and so is one that computes with no window"
  fi
  echo "the same host on Metal itself, with nothing between it and a \
Mac's GPU, runs the apps of the MSL that the compiler writes: it draws a \
frame as the host by Dawn does, to the byte; it holds the pointer for an \
app, and tells a key once; and the console's session draws there, by \
shaders written in MSL as it runs; and it runs a program with no window, \
which computes on the GPU and has files, threads and traps as under \
Node$natively"
else
  echo "the host on Metal was not tried: this is no Mac, or its \
libraries or a screen are missing"
fi
