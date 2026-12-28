# Schwa development handoff

Work in **`~/git/ggg-schwa`**. Keep the separate `~/git/ggg` checkout
untouched. The cost review is on `schwa/cost-review`. Once it lands,
continue on `schwa/checked`. The branch includes main through `fa5c287`.
Use `a44a578` as the [baseline](#baseline-for-the-next-change).
**Next work is exact function table layout.** No compiler change for
that item has started.

## Restore on the other computer

Check that the transferred branch includes `a44a578` before continuing
this line of work. Run `git merge-base --is-ancestor a44a578 HEAD` in
the checkout. The archive made before the rebase contains the previous
branch at `5606ccf`. Use the following steps only to restore that
historical snapshot.

The archive contains one directory, `ggg-schwa/`, with its own `.git/`,
history, branches, sources and ignored `out/` directory. No other checkout
is needed. Copy or mount the archive and its checksum under `~/ddd`.
Use a local filesystem for development. In a fresh shell, run these
commands together. They stop if the destination already exists.

```sh
(
  set -e
  cd "$HOME/ddd"
  shasum -a 256 -c ggg-schwa.tar.gz.sha256
  mkdir -p "$HOME/git"
  mkdir "$HOME/git/ggg-schwa"
  tar -xzf ggg-schwa.tar.gz --exclude='ggg-schwa/out' -C "$HOME/git"
  cd "$HOME/git/ggg-schwa"
  git status --short --branch
  git log -3 --oneline
  git fsck --full --no-dangling
)
```

The checksum can also be checked with `sha256sum -c` on Linux. Expect a
clean `schwa/checked` branch. The source checkout's `origin` is the old
machine's local `/home/paveluv/git/ggg`. It may be absent or point to an
unrelated checkout on the new machine. Work locally. Review
`git remote -v` before any fetch, pull or push.

The command skips historical builds and benchmark copies. For a full
restore, omit the `--exclude` argument. The archived `out/` includes
a test FIFO at `out/headers/h53/a.schwa`. A clean build needs none of
those files. Keep the archive intact if you need old measurements.

## Bootstrap and check

Use **Node 26 and Chez Scheme 10**. The source machine used Node 26.14.0
and Chez 10.0.0 on x86-64 Linux. See [README](README.md#to-build) for
platform setup. On macOS, `./build` makes an `out/bin/scheme` link if
Homebrew provides only `chez`. Keep that directory on PATH for the
standalone tests below. No browser or GPU is needed for these checks.

```sh
cd "$HOME/git/ggg-schwa"
node --version
./build repl
export PATH="$PWD/out/bin:$PATH"
scheme --version
./build tool
node tools/run.mjs out/schwac.wasm schwa/schwac.schwa out/self.wasm
cmp out/schwac.wasm out/self.wasm
wc -c out/schwac.wasm out/repl.wasm out/schwa-tool.wasm
node tests/jobs.mjs
node tests/borrowed-predicate.mjs
node tests/existential-session.mjs
git status --short --branch
```

`./build repl` bootstraps the compiler and builds the REPL. The target
`./build core` builds the desktop. To force a fresh Chez bootstrap, run
`scheme --script meta/build.ss schwa/schwac.schwa` from the repository
root. Run `./build repl` and `./build tool` again after compiler edits.

## Decisions to carry forward

Read [MISSION.md](MISSION.md) first, then the
[active roadmap](schwa-review/ROADMAP.md#next-composition-tests) and the
[latest results](SCHWA-CHANGES.md#compiler-cost-after-the-rebase).
The [manual](schwa-manual/language.md) covers current behavior.
[M6E](schwa-review/M6E.md) gives design history. The original review's
`DESIGN.md` and `REPORT.md` live outside this checkout. The roadmap
supersedes their milestone sequence.

- **Zero overhead.** Pick an independent, efficient WAT program before
  designing the Schwa spelling. One safe spelling must reproduce the
  entire chosen module byte for byte with the same encoding. Freeze
  references in a separate commit before implementation. Measure the
  natural spelling too. Keep any discrepancy visible.
- **Compositional type safety with abstraction and local reasoning.**
  A client should need only the published contract. Check connections,
  ownership, effects, failure paths and edits even at an identical Wasm
  ABI. Change the implementation behind the contract and retest the
  unchanged client. Keep safety and exact output on the same program.
- Prefer simple general mechanisms. Breaking changes are fine when they
  serve the mission. Migrate examples, tests and tools together. Keep
  compilation fast and make errors actionable for an agent.
- Branch checking is universal. The safe CPU subset still uses
  `(checked)`. Raw operations and host assumptions remain explicit
  limitations. A Wasm trap can bypass cleanup.

## Where the implementation stopped

Records use `@` for shared loans, `@mut` for exclusive loans and `@own`
for owners. Other linear resources use `borrow` and `mut`. Consumption is
linear on completing paths. `with-cleanup` registers an explicit action.
`with-owned` is a prelude macro. Owners can cross checked libraries and
be stored in other owners. Only the defining library can inspect, split
or open its private representation.

In [the last example](examples/borrowed-predicate.schwa), a prefix with
neither a consuming slot nor `allocation-size` allows only shared loans.
`pack` preserves the frame lifetime. `unpack` ties a callback to its
own receiver. Both arms of a callback `select` are checked. The record
uses eight bytes. Structural release still needs the concrete size.
`allocation-source` was retired. An ordinary immutable word can preserve
its layout on the single heap.

Keep these gaps open until they are actually solved.

- [Direct walk](tests/reference-static-predicate.wat) matches all 96
  bytes. [Dynamic walk](tests/reference-borrowed-predicate.wat) matches
  all 238 bytes through the code section. The custom name section gives
  288 bytes total versus 282. The helper is `region-object` in Schwa
  and `reserve` in WAT. The point target needs the former name.
- [Recursive streams](schwa-review/ROADMAP.md#streams) still have two
  gaps. Shared is 809 versus 777 bytes. The call-site version is 797
  versus 782 and still builds recursively. Owner transfer around loops
  and combining adjacent callback stores remain general problems.
  Real network cleanup, host obligations and making checked CPU code
  the default come later.

## Next task to give a fresh agent

> Work in ~/git/ggg-schwa on schwa/checked. Read HANDOFF.md, MISSION.md
> and schwa-review/ROADMAP.md, “Next composition tests”, item 4. Implement
> exact function table layout. Freeze the independent WAT targets before
> changing either compiler. Preserve the old jobs target, nullable values,
> session behavior and safety checks. Measure compiler size, compilation
> time and arena use against a44a578. Update the tests, manual, roadmap
> and SCHWA-CHANGES.md. Commit locally. Leave ~/git/ggg untouched.

Start with [jobs](examples/jobs.schwa), its
[reference](tests/reference-jobs.wat) and [test](tests/jobs.mjs).
The test's `releaseReference('jobs', 16)` inserts the shared heap.
The existing table reserves null at 0 and uses slots 1 and 2. Freeze a
second reference with the two non-null callbacks at 0 and 1. Require
control of both layouts and callback order independently of first use.
A prior probe found two 685-byte modules differing in four bytes with
identical receipts and heap recovery over 24,000 calls. Keep the original
target. Decide whether syntax is needed only after comparing references.

- [Schwa slot assignment](schwa/defs.schwa) uses zero internally for
  unassigned. Search for `fn-slot!`, `fn.slot` and `c-table-fns`.
  [Expansion](schwa/expand.schwa) emits slot constants before
  [linking](schwa/link.schwa) sets table size and element offsets.
- Mirror semantics in [Chez](meta/schwa.ss). Check
  [Schwa sessions](schwa/session.schwa), [Chez pieces](meta/piece.ss)
  and [Chez REPL](meta/repl.ss) for slot reuse, redefinition, failed edits
  and rollback.
- [Checked build helpers](tests/checked-build.mjs) compare the two
  compilers and run the independent assembler. Register new tests in
  [tests/compile.sh](tests/compile.sh). Run `sh tests/compile.sh` for
  broad parity, preferably in a disposable copy. The larger
  `./build test` also exercises platform-specific components.

## Baseline for the next change

| Metric at a44a578 | Bytes |
|---|---:|
| Compiler | 399,944 |
| REPL | 349,376 |
| Tool backend | 412,092 |
| Self-build peak arena | 41,415,848 |

After the [cost review](SCHWA-CHANGES.md#compiler-cost-after-the-rebase)
fresh self-builds remained roughly 2.2% slower than before the rebase
on pinned CPUs. With cached modules they were slightly faster. Keep
measuring input growth separately from the cost of compiling fixed
sources. The compiler and inspector use `(ggg program-base)` for strings.
Clients that need numeric options can still import `(ggg program)`.

Make a separate baseline once. Set `base` again in later shells.
The detached checkout needs only the local history.

```sh
cd "$HOME/git/ggg-schwa"
base=$(mktemp -d)
git clone --quiet --no-local --no-checkout . "$base"
git -C "$base" checkout --quiet --detach a44a578
(cd "$base" && ./build repl && ./build tool)
printf 'Baseline directory %s\n' "$base"
```

After rebuilding the candidate, run from its root. Measure on the same
machine with other heavy tasks stopped. When possible, pin the paired
runs to a quiet CPU and repeat on a second one.

```sh
node tools/compiler-growth.mjs "$base" 61
node schwa-review/import-cost.mjs "$base" 101
node schwa-review/import-cost.mjs "$base" 101 --new-first
node schwa-review/cleanup-cost.mjs "$base" 201
node schwa-review/cleanup-cost.mjs "$base" 201 --new-first
node tools/compiler-arena.mjs
node schwa-review/check-mission.mjs
```

Report paired medians, p95, both module construction orders and
variability. Review increases above 1.5% for self-build and 1% for
fixed input. Re-establish timings on the new machine. Track cumulative
growth from M0 (345,180 bytes) and the 5,000-byte growth reference from
E2 (388,844 bytes). Keep the repeated-layout series and all safety
checks. Record findings in [SCHWA-CHANGES.md](SCHWA-CHANGES.md).
