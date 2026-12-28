# Memory

Where a program's memory comes from, the collections of `ggg/`, and
threads. How an address says what is there is in
[places.md](places.md).

## Where memory comes from

No collector. Three kinds, cheapest first:

- **Static**: `buffer`, `data`, strings. Free; fixed addresses. Each
  is placed as it is first used: a string at a multiple of 4, its
  length as a u32 and then its bytes; the others at a multiple of 16.
- **A frame's**: `(frame-alloc n)`: a bump of a pointer, all taken back
  when the next frame begins (`string-of` uses it). A program of the
  command line has one frame for all it does: what it builds there in
  a loop it takes back with `(with-frame (r) body ...)` or
  `(let ([mark (frame-mark)]) ... (frame-back! mark))`, keeping what
  lasts elsewhere: `(str-make who (str-span s))` is a copy of a string,
  in memory from `who`, freed by `(heap-free (i32 s) (str-room (str-len
  s)))`. A string that is built by hand, `(sb-begin)`, `(sb-str s)`,
  `(sb-byte b)`, `(sb-int n)` and `(sb-end)`, may be so while others are
  and while the frame gives memory: what there is of it then moves. A
  frame used up traps in `frame-used-up`, and a heap that can't grow in
  `memory-used-up`, so that the trace says which.
- **The heap** (`ggg/heap.schwa`): `(heap-alloc n)`, `(heap-free at n)`:
  the size is said again on freeing, no header. Both are of addresses,
  so what `mem-new` gave is freed by `(heap-free (i32 p) (size-of
  shot))`. `(arena-new)`, `(arena-alloc a n)`, `(arena-reset! a)` for
  many blocks given back at once. `mem-alloc who n` takes from the heap
  or from an arena: `who` is an `(@? arena)`, and `none` is the heap.
  Each of these gives an address, a number: nothing is there yet.
  `(mem-new who shot)` takes room for a shot and gives its place, an `(@
  shot)`; `(mem-new who shot 64)` the place of the first of 64.
  `(frame-new shot)` is the same of the frame's memory. Any count may be
  given: one that memory has no room for stops in `memory-used-up`, or
  in `frame-used-up`. That is one compare where the count is worked out
  as the code runs, and nothing for a constant or for things of one
  byte. `(mem-alloc who (* n size))` has no such check, so `n * size`
  may come out small: use `mem-new`.

`(frame-memory! room n)` gives a thread other memory for its frames, and
takes back all that the frame had handed out. It uses `room` from the
first multiple of 8 to the last, so up to 7 bytes at each end are not
used.

## Collections

Collections, each told who gives its memory: `vec`, `map` (i32 to
i32), `text` (a string that grows), `atoms` (names as numbers).

A vector says what it holds, `(vec shot)`, `(vec i32)`, `(vec (@
shot))`, and what comes out of it is a place of that:

```scheme
(layout game [shots (vec shot)] [foes (@? (vec (@ foe)))])
(vec-begin! (game.shots g) who)      ; a field or a buffer made empty
(vec-of who (@ foe))                 ; a new one: an (@ (vec (@ foe)))
(vec-push! v) (vec-at v i)           ; an (@ shot), for its fields
(vec-add! foes e) (vec-ref foes i)   ; a number or a place, itself
(vec-count v) (vec-pop! v) (vec-shorten! v n) (vec-free! v)
(vec-each (f v) ...)                 ; f the place of each, of none too
```

A vector, a map or a text is made as a place that says what it holds, by
`vec-of`, `map-of` or `text-of`: no maker gives a number. `(vec-begin!
(game.shots g) who)` is the same bytes as `(vec-init! (game.shots g) who
(size-of shot))`, and takes the size from the type. Reaching past a
vector's end, or taking from an empty one, is a trap. A vector that is
all zeros, as one in a buffer is at first, must be begun before anything
is added to it: if it wasn't, the first push traps. `(vec-i32 v i)` and
`(vec-push-i32! v x)` are of whole numbers.

`(ggg sort)` puts things in order: `(vec-sort! v (function before
sooner))` a vector's elements, by a function of two addresses that says
whether what is at the first goes before what is at the second; `(sort!
at n (function before sooner))` the n things from a place on; and
`sort-f64!`, `sort-f32!`, `sort-i32!` and `sort-strs!` numbers and
strings from the least up. What is equal stays in the order it was.

```scheme
(func (sooner [a i32] [b i32]) -> i32
  (< (shot.at ((@ shot) a)) (shot.at ((@ shot) b))))
```

A vector or a map that grows moves what it holds, so a place in it is
good only until something is added. `(vec-add! v x)` and `(map-set! m
key x)` work `x` out first, so `x` may add to the same vector or map. In
`(set! (^ (vec-push! v)) x)` it may not. `(vec-append! v from n)` may be
given elements of `v` itself.

A map says what its values are, numbers or places, four bytes each:

```scheme
(map-of who (@ def))                 ; a new one: an (@ (map (@ def)))
(map-set! defs atom d)               ; puts a value
(map-ref defs atom other)            ; the value, or `other` with no key
(map-at defs atom)                   ; where it is: an (@? (@ def))
(map-place! defs atom)               ; where it is to be: an (@ (@ def))
(map-has? m key) (map-remove! m key) (map-count m)
(map-clear! m)                       ; removes every key, keeps capacity
(map-next m i) (map-key-at m i) (map-place-at m i)   ; going through it
```

A `(map i32)` has `(map-get m key default)` and `(map-put! m key
value)` too. Clearing a map visits all its slots and invalidates all
places in it. An `atoms` has a layout of that name.

A text is a `(vec u8)` that strings and numbers are written into:

```scheme
(text-of who)                        ; a new one, an (@ (vec u8))
(text-str! t s) (text-byte! t b)     ; a string, a byte
(text-bytes! t from n) (text-int! t n)   ; n bytes; an i64 in decimal
(text-clear! t) (text->str who t)    ; emptied; what it has, a string
```

Numbers with decimals are in [numbers.md](numbers.md). Each collection
is a library of its name: `(ggg vec)`, `(ggg map)`, `(ggg text)`,
`(ggg atoms)`. A file that says `(vec T)` imports `(ggg vec)`.

## Memory with checks

A build with `checks` ([tools.md](tools.md)) has a heap and a frame that
look at what is done with them, and stop the module in a function that is
named for the mistake. No other build has any of this. A normal test run
of the tree is made both ways.

What it does:

- New memory and freed memory are filled with `#x7f`. As a place that is
  past what memory there is, and traps when it is read. As a count it is
  2,139,062,143. As a float it is near the biggest there is.
- A freed block is not used again at once. It waits until 1 MB of blocks
  of its size have been freed after it, or 16 MB for blocks of 64 KB and
  more. Memory use is higher for it.
- Each block has a head before it and a guard of 8 bytes or more after
  it. A resized block always moves. So do not rely on where a block is.
- A thread has two frame memories and uses them by turns. What a frame
  handed out is filled as the next one begins.

`(heap-check!)` looks at every block and at the thread's frame. Call it
at the end of a program, or a block that is never given back is not
looked at. `(expose "heap-check" heap-check!)` in a module of tests has
`tools/test.mjs` call it after each test, so that the test that did the
damage is the one that fails. An app's frames look at some of the blocks
in use by themselves. To find what did some damage, put `(heap-check!)`
between the parts of what ran, and run it again: the first call that
stops comes after the part that did it. In a build with no checks the
calls do nothing.

The names that a trace says first:

- `block-freed-twice`: a block was given back again.
- `block-used-after-free`: a freed block was to be resized, as by a push
  to a vector whose arena was reset.
- `freed-with-another-size`: not the size that it was taken with.
- `written-past-a-block`: something wrote after its end.
- `written-before-a-block`: something wrote over its head.
- `no-such-block`: an address that the heap never gave, one inside a
  block, or an arena's block given to the heap.
- `written-after-free`: something wrote in a freed block.
- `arena-used-after-free`: an arena that was freed, or never set.
- `freed-or-never-set`: a count, a size, an owner or a string's length
  was read from memory that is the fill. A string that is kept past its
  frame stops here when it is drawn, copied or compared.
- `no-such-mark`: `frame-back!` was given no mark of this frame.
- `written-after-its-frame`: a write through a place of the frame before,
  found as the next frame begins.
- `written-past-the-frame`: a write past what the frame handed out, or in
  what `frame-back!` took back.
- `memory-used-up` and `frame-used-up`, which every build has.

What was damaged is mended before the module stops, so the tests after it
run on. Only an overwritten head of a block in use keeps stopping.

What it does not see:

- a buffer used past its end;
- a store that goes past a guard into another block;
- a read past a block or of a freed one, unless what is read is used as a
  place, a count or a size;
- a write from one thing of the frame into the next;
- a write in a block after it left the queue, or, if nobody calls
  `(heap-check!)`, in one that waits;
- an element that `vec-pop!` took off;
- a block that nobody gives back.

A library with memory of its own may use the same: `mem-unset!` fills
memory, `mem-unset?` asks whether it is still so, `must-be-set` stops at
a number that is the fill, `size-must-be-set` at a size that was worked
out of it, and `str-must-be-set` at a string that is gone.

## Threads

An app that has threads says `(shared-memory pages)`, and starts a pool
once, before the work: `(pool-start! (- (thread-cores) 1))`. With no
pool started, the thread that asks does all of the work alone.

```scheme
(func (f [from i32] [to i32] [arg i32]) ...)
(parallel-for (function range-body f) from to arg)
```

`parallel-for` shares the range among the pool, a stretch to a thread.
`parallel-each` does the same a piece at a time, each thread taking the
next as it is done: for pieces whose work is unlike. If `f` throws in
the thread that asked, the throw goes on from there once the other
threads are done with their pieces. If it throws in a thread of the
pool, that thread ends. These are in `ggg/pool`, `thread-cores` is in
`ggg/thread`, and `lock!` and `unlock!` are in `ggg/lock`.
`(i32.atomic.rmw.add at 1)` and the other atomic instructions are there
by name. A `var` is each thread's own; what is shared is in memory.

All this works in a session too. After `(import (ggg pool))` and
`(pool-start! 7)`, a function that is defined again is what every thread
runs from then on.

## Stopping from outside

A module that says `(interruptible)` can be stopped by its host, as a
session is by Control-C. It can stop at the top of any loop, and on entry
to a function that calls itself or calls a function value. Nothing is
cleaned up, and the module can be called again.

If your library must never be left half way, because it takes a lock or
changes a record in several steps, say so in its header:

```scheme
(library (my table)
  (layer 1) (uninterruptible)
  (import (ggg heap))
  (export table-add!))
```

Its functions then finish before the code stops. In return:

- They may call only the host and libraries that say the word too:
  `ggg/heap`, `ggg/lock`, `ggg/base`, `ggg/vec`, `ggg/map`, `ggg/atoms`.
  An inline function or a macro of any other library may be used as well,
  if what it calls keeps to this rule, since its code becomes part of
  yours.
- They may not call a function value, since its code could be stopped. Nor
  should they call a host function that calls the module back: the
  compiler can't see that.
- A `hook` of the library can get its body only from a library that says
  the word. A hook of a library that doesn't say it can't be called.
- An inline function of the library may have no loop, since it is written
  out in code that can be stopped. So it may not take a lock either:
  `lock!` waits in a loop. A macro may have a loop, and it can be stopped
  there.
- A stop waits for them. So keep long work, and waiting for something
  from outside, out of such a library.

The compiler checks all this in every module, interruptible or not, in
the code that the module has. Code behind `(if (interruptible?) ...)`, as
the loop of `lock!` is, is checked only where it is built. In a module
that isn't interruptible the word changes nothing else.

**A second stop doesn't wait.** Whoever asks for a stop again, before the
code has seen the first, stops it at once: a second Control-C, or a second
Escape in the console. That ends a loop of such a library that has no end,
as when memory was freed more than once, and a wait for a lock that is
never given up. What was being changed may then be half changed.

What a first stop leaves behind, and what a trap leaves in an
interruptible module that is called again:

- **The heap, vectors, maps, tables of names, arenas**: whole.
  - After a trap a block or two of memory may be lost. One of these that
    was being freed is neither whole nor gone, so set the variable that
    has it to `none` before you free it.
  - In a module built with `checks`, a stack that ran out may leave any
    of these broken. Begin again there.
  - A thread that trapped inside the heap keeps the other threads out of
    it until it uses the heap again. If that thread is gone, they wait
    until they are stopped.
- **Frame memory**: what was taken stays taken until `(frame-reset!)`.
- **A lock of your own**: held, if the stop or the trap came between
  `lock!` and `unlock!`. Whoever waits for it can be stopped too. To keep
  a stop from coming there, put both in a function of an uninterruptible
  library. A trap can still come there. Then a wait in such a function
  takes a second stop to end.
- **The pool**: a stop ends whichever thread sees it first. That may be
  one of the pool's, and then it takes another stop to end the thread that
  asked for the work. From then on that thread does all its work alone,
  and `pool-start!`, `pool-stop!` and a `parallel-for` of any other thread
  wait until they are stopped.
