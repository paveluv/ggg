# Places

A place is an address with a type: `(@ shot)` is where a `shot` is. This
file has the forms that make, read and move places, and the rules that
both compilers check. Where the memory comes from is in
[memory.md](memory.md).

## The forms

An address may say what is there. `(@ shot)` is the type of a place of a
`shot`, a layout's record; `(@ f32)` of a float, or of what else a field
can be; `(@ (@ shot))` of a place that is kept in memory. `(@? shot)` is
a place of a shot, or `none`. Each is an `i32` to WebAssembly, and costs
nothing as the code runs. `(^ p)` is what a place holds, C's `*p`: read
by the instruction that its type says.

```scheme
(buffer shots shot 128)              ; 128 shots: no size by hand
(layout node [value i32] [next (@? node)]   ; a field that is a place,
  [marks u8 6])                             ; and one of several things

((@ shot) a)                         ; the place that an address is
(i32 p)                              ; its address
(+ p n) (- p n)                      ; n shots on, or back; of an i32
                                     ; address, n bytes: keep a place
(- p q)                              ; how many shots from q to p
(= p q) (< p q)                      ; of two places of one thing; <
                                     ; is unsigned, right past 2 GB
(shot.x p) (set! (shot.x p) 1.5)     ; a field, of a place of its layout
(i32.load p) (f32.store p x)         ; of a place of what is read there
(^ p) (set! (^ p) x)                 ; what a place holds, by its type
(place-of (shot.x p))                ; an (@ f32): where the field is,
                                     ; in the memory that p is in
(memory.copy p q n) (memory.fill p 0 n)   ; places of anything; n bytes,
                                     ; each place in its own memory
(data-aside kept i32 5 6 7)          ; data kept aside: in no memory yet
(memory.init kept p 0 12)            ; 12 bytes of it, put at a place
((@ u8 far) a) (i64 p) (+ p n)       ; in a (memory far i64 1) a place
                                     ; is an i64; an i32 or i64 moves it
(v128.load32_lane 0 p v)             ; a lane, at a place of what it is
(mem-new who shot) (mem-new who shot 64)  ; memory for one, or for 64

(layout (row T) [data (@? T)] [count i32])   ; a layout that takes types
(@ (row shot))                       ; a place of a row of shots
(func (row-first [r (@ (row T))]) -> (@? T)  ; a function for any type
  (any T)
  (row.data r))

none                                 ; no place
(var raster (@? u8) none)            ; a place to be given later: never
                                     ; 0, which is no place either
(when-some (s (find i)) ...)         ; s is an (@ shot) in the body
(if-some (s m) (then ...) (else ...))
(while-some (at n (node.next at)) ...)   ; a list's walk: at is n,
                                     ; set to the step on the way back
(while-some (e (^ at) (edge.next e)) ...)  ; a walk from what is no
                                     ; variable: from one of its own
(while-some (job (next-job)) ...)    ; any other place, read each time
(some-or m other)                    ; m if it is one, and else other
(sure m)                             ; said to be one: nothing looked at
(each (s shots 128) ...)             ; s is each of 128 shots in turn

(layout def [index i32] [kind i32])  ; what each of several begins with
(layout fn (sub def) [params i32])   ; a layout that begins as another
(layout gvar (sub def) [type i32])   ; does: fn.kind is def.kind
(sum-layout (def d) (def.kind d)     ; a def is one of these, and this
  [def-fn fn] [def-global gvar])     ; number of it says which
(if-is (f fn d) (then ...) (else ...))   ; f is an (@ fn) in the then
(when-is (f fn d) ...)
(while-is (p pair l (pair.cdr p)) ...)   ; a list's walk, the same
(case-is d [(f fn) ...] [(g gvar) ...])  ; a jump by the number
(is? fn d)                           ; the test alone
(sure-is fn d)                       ; said to be one: nothing looked at
```

## What is checked

- **All code is strict.** A number is no place and a place no number
  without the cast, `((@ shot) a)` and `(i32 p)`; an `(@? T)` is an
  `(@ T)` only where the code before it shows that it is one ("What the
  compiler knows", below); and a buffer's name, a `data`'s, a constant
  made of either, a record in a record, a field of several, and
  `place-of` are all places. A header says no
  `(strict)`: that was a library's word while code could be loose,
  and is refused now.
- **Refused in any code**: a place of one thing where a place of
  another is wanted; a field of a place of another layout; a load or
  a store of a place of something else (`(i32.load p)` takes an `(@
  i32)`, `(i32.load8_u p)` an `(@ u8)`); anything done to a place but
  the forms above; anything done to an `(@? T)` that may be none there,
  but `=`, `!=`, a test and the forms that name it.
- A place that is known as the module is built is one number in the
  code: `(shot.x (+ shots 3))` is a load from a constant.
- A place that is known is held to its buffer, where that says what it
  holds, whether its number is written there or comes through a
  variable: of `(buffer shots shot 128)`, `(+ shots 128)` is the place
  after the last and is taken, `(+ shots 129)` is refused, and so is
  `(shot.x (+ shots 128))`. It is held to the buffer that it was made of
  even where another begins just after that one, and through a cast, a
  part of a record and `sure-is`: a field is read only where all of its
  bytes are in that buffer. A place that is worked out as the code runs
  is not looked at; but one of a buffer's first place by a count below
  0, `(^ (+ words i))` where `i` is -1, is past what memory has and
  stops the module, since the buffer's address is the load's offset
  ([fast-cpu.md](fast-cpu.md)).
- A place of a place, `(@ (@ fn))`, is read by `^` or by any
  instruction that reads four bytes, and set by `^` alone. To keep a
  number there, to compare and swap, or to move the place on by bytes,
  say that it holds a number: `(inc! (^ ((@ i32) p)) bytes)`. `place-of`
  takes a field or a load, but no load of a place of a place: `p` is
  itself where its place is, and `(+ p 1)` is the next.
- `(@ node)` inside `node` is of the layout being defined; and a
  field may be a place of a layout that its library defines further
  on, so two layouts can name each other. (A field of several of one
  can't: its size is not known yet.)

## What the compiler knows

A test says something about the value that it tests, and the compiler
in schwa uses that in all the code that only runs if the test went that
way. Nothing has to be written for it, and the code is the same bytes
with it and without.

```scheme
(func (x-of [p (@? shot)]) -> f32
  (unless p (return 0.0))
  (shot.x p))                        ; p is one here

(if (and p q) (+ (shot.x p) (shot.x q)) 0.0)
(cond [(= n 1) 5.0] [p (shot.x p)] [else 0.0])
(let ([found (!= p none)]) (when found (draw p)))  ; draw takes an (@ shot)
(while p (draw p) (set! p (find)))
(when (is? fn d) (fn.params d))      ; d is an (@ def), and of fn here
```

It knows four things of a value:

| What | From |
| --- | --- |
| that it is a place, or that it is none | a test, an `(@ T)`, `sure` |
| of which kind it is | `is?`, `case-is`, an `(@ fn)`, `sure-is` |
| which number it is | a number, and what is worked out of such |
| in which buffer it is, and how far in | a buffer's name, moved by those |

- **It is known of the value, not of the variable.** After `(set! p
  (find))` nothing is known of `p`. After `(let ([copy p]) (when copy
  ...))` it is known of `p` too, since both have one value.
- **Where two ways meet**, what both know is known. A way that ends in a
  `return`, a `break`, a `throw` or a call that never returns doesn't
  count, so a guard at the top of a function is enough for the rest.
- **In a loop**, a variable that the loop sets is still a place, or of a
  kind, if it was before the loop and is each time round. Which number
  it is, is not known.
- **What is read from memory is a new value each time.** `(if
  (node.next n) (node.value (node.next n)) 0)` is refused: name the
  field, `(if-some (m (node.next n)) ...)`.
- **A variable of the module's** keeps what is known of it until a call,
  which may set it. In an interruptible module a loop is such a call
  too. A `let` keeps the value.
- **A function knows nothing of its callers**, an inline one neither: its
  parameters' types are all there is. `(func inline (by [n i32]) -> i32
  (shl 1 n))` is accepted, and so is `(by 40)`.
- **Not followed**: a flag that is set by hand, `(when p (set! ok 1))`
  and then `(when ok ...)`; that two variables stay equal in a loop; a
  record's kind that is changed after it was tested.

A field of a place, `^`, and what is given, set or returned as an `(@ T)`
or as a kind all need the place to be one, or to be of that kind: where
that isn't known, they are refused. The others are refused only where it
is known that they are wrong: a place past its buffer's end, a read, a
write, a fill or a copy that goes past it, a shift by too many bits, a
division by 0, and a number that doesn't fit a narrow field. Where the
compiler knows that code is never come to, it asks nothing of it.

**`sure` and `sure-is` claim what nothing shows**, and are believed from
there on, so one is enough: `(+ (shot.x (sure p)) (shot.y p))`. One that
is known to be false is refused. To list those that say what is known
already:

```bash
node tools/run.mjs out/schwac.wasm games/tailwind.schwa out/x.wasm sures
```

The compiler that Chez runs doesn't look at any of this. It takes such
code, and writes the same bytes.

## Moving a place

- **A place moves by things, so take the scale off every add to
  one.** `(+ rows (shl i 2))` of a `(buffer rows f32 64)` builds, and
  is sixteen bytes a step: nothing says so. In code brought from
  numbers to places, look for each `(+ name (shl` and `(+ name (*` of
  the name, and compare the module's functions with what they were:
  one that changed and should not have is this.
- **What follows a record in its block is at `(+ (i32 m) (size-of
  T))`**, an address and bytes, then cast: `(+ m (size-of T))` of the
  record's place is that many records on, and builds. A modulus's
  numbers were laid out so, a kilobyte away over other blocks, and a
  curve's prime was written over three tests later (WISHLIST.md, The
  bytes after a record).

## A place that may be none

- **A form that names a place costs what its test does.** `if-some`
  is the compiler's own and the three beside it are made of it. Of a
  variable `m`, `(when-some (s m) ...)` copies nothing. Of anything
  else, a call, a field or a variable of the module's, `s` is set as it
  is tested, one instruction more than the test, and the body reads the
  function's variable and not the memory or the module's again.
- **The name is a variable of its own**, with the value that was tested.
  `m` may be set in the body, to none too, and `s` is what it was. Only
  there does the name cost anything, an instruction and a variable:
  where it is read after `m` may have been set, or is itself set.

  ```scheme
  (when-some (s m)
    (set! m (find 2))
    (shot.x s))                      ; of the shot that was tested
  ```
- **A list's walk says its step in its head**, as a `for` does:
  `(while-some (at n (node.next at)) ...)`, and `(while-is (p pair l
  (pair.cdr p)) ...)`. `at` is an `(@ node)` in the body, and the
  step is what `n` is set to on the way back to the test. It is the
  bytes of `(while n ... (set! n (node.next n)))`. The variable is the
  function's, from before the walk, and is none after it, or where a
  `break` left it. A walk from anything else, `(while-some (e (^ at)
  (edge.next e)) ...)`, is from a variable of its own that it is put
  in first. With no step, `(while-some (at place) ...)`, the place is
  read each time round, two bytes more, and four where the function
  has no other variable: for a place that is no variable, and for a
  walk that steps in its middle, `(set! n (node.next at)) (free! at)`.
- **A function's variable needs no form and no `sure`**: `(when m
  (shot.x m))`, or a guard, `(unless path (fail ...))`, and then `path`
  to the function's end. The forms are for what has no variable yet: a
  call, a field, what a place holds. Ask a kind by `(is? fn d)` and not
  by its number, `(= (def.kind d) def-fn)`, which tells the compiler
  nothing. `(when m (when (live? m) ...))` is three bytes less than
  `(when (and m (live? m)) ...)`.
- **A module's variable is read again at each use** by `(when boss ...
  (foe.x boss) ...)`, which is two bytes less than the form that names
  it, or four where the function has no other variable. After a call it
  needs the name, or a `sure`: with `(foe.x (sure boss))` after a call
  that set `boss` to none, the code reads what is near address 0, and
  nothing says so. `tests/sure.mjs` holds both ways to their bytes.

## Records of several kinds

- **A layout may be one of several, a sum.** Where records of
  several layouts are told apart by a number, say it once:
  `(sum-layout (def d) (def.kind d) [def-fn fn] ...)`. The expression
  is yours, of the place `d`: a field, some bits of one, two fields
  together; a kind may have several numbers, `[(3 4) curve]`. Nothing
  is laid out for you and no mark kept, and making a record of a kind
  is yours: write what says its kind. It is said in the library that
  the family's layout is in.
  - A kind is any layout. One that begins as the family does says
    `(sub def)`, and has the family's fields by its own word too;
    every layout that says `(sub def)` is one of def's kinds.
  - A place of a kind is taken wherever the family's is wanted, with
    nothing said, and two kinds in an `if`'s branches are the
    family's. Down is by a form that tests and names: `if-is`,
    `when-is`, `case-is`. A `case-is` with no `else` has a clause for
    every kind, or is refused and told which it lacks; its last
    clause is then what is left, untested. `[(_ sig tagdef) ...]` is
    a clause of several kinds, with no name.
  - Each costs what the test written by hand does: the expression is
    written out where it is asked, a compare, or a `case`'s jump. The
    name costs nothing where the place is a variable, as above.
  - **A place that may be none is of no kind.** `is?`, `if-is`,
    `when-is` and `while-is` take an `(@? def)` too, and none is not
    of the kind: one test of the place, and then the number's, as
    `(and d (= (def.kind d) def-fn))` is by hand. So a list that ends
    in none is walked by `(while-is (p pair l (pair.cdr p)) ...)`. A
    `case-is` of such a place has an `else`, which none goes to.
  - `((@ fn) d)` is refused: say `(sure-is fn d)`. So are `(is? fn
    x)` of an `(@ fn)`, which is one always, and of an `(@ gvar)`,
    which never is; and `(+ d 1)` of a family whose kinds are bigger
    than it.

## Layouts and functions for any type

- **A layout may take types, and a function be written for any.**
  A layout's head names them, `(layout (row T) ...)`, and a field has
  one only behind a place, `[data (@? T)]`: the record is the same
  bytes whatever T is. `(row shot)` is then what a place may be of, a
  buffer hold, or a field be; `row` alone is none, but `(size-of row)`
  is its size. A function says `(any T ...)` first in its body, and
  each T is in some parameter's type: what a call gives it says what T
  is there, and what comes back is of that. Nothing is made for a
  type:
  - a function that is compiled once knows nothing of T. It can pass a
    place of one on, compare it, cast it and say its address; `(^
    p)`, `+` and `(size-of T)` are refused;
  - a `func inline` knows T at each call, and all of those work. It
    has no code but where it is called: its value can't be taken, and
    `(call f ...)` of it is refused.

## Strings and tables of them

- **A string is a place of `str`**, the prelude's `(layout str [length
  i32])`, with its bytes after its length. A string that is written out
  is an `(@ str)` wherever a value stands: given, returned, chosen by an
  `if`, a variable's, a field's. Where there may be none it is an `(@?
  str)`, which a written string and `none` are both given for. It is the
  address that it was, and no instruction (`tests/strings.mjs`).
  `(str-bytes s)` is its bytes, an `(@ u8)`; `(i32 s)` its address.
  `(string-of ...)` is told what each part is still: `(str s)` of an `(@
  str)`, `(int n)`.
- **A table of strings says so**: `(data names (@ str) "one" "two")` is
  data of a place's type. `names` is an `(@ (@ str))`, `(^ (+ names k))`
  the string there, with no cast and no scale written; `(size-of names)`
  is four bytes a value. The type is any `(@ T)` or `(@? T)` of the
  module's own memory, and a value is a string, a place known as the
  module is built (`(+ shots 2)` of a buffer, another table), or `none`
  under `(@? T)`. Any other is refused. It costs nothing: the bytes are
  those of `(data names i32 "one" "two")`, and the read those of a load
  and a cast (`tests/strings.mjs`). Rows that mix strings and numbers are
  data of a layout, `(data tracks track ("one" 1.5 12) ...)`
  ([language.md](language.md), "Definitions"). Data kept aside holds no
  place.
- **A vector of strings is numbers, with a cast where one is read**:
  a `(vec i32)`, `(vec-push-i32! v (i32 s))` and `((@ str) (vec-i32
  v i))`. Neither cast is an instruction, and a `(vec (@ str))` is
  three bytes more a push.

## Changing code to places

- **Giving a function's result or a field a place's type, look at every
  caller.** `(+ (array-elem a) 4)` built before and builds after, and is
  four slots on, not four bytes: a session answered wrongly for two
  commits by this. Compare the functions of every module that holds a
  caller with what they were, not of the one you are in alone
  (`out/repl.wasm` holds all of the compiler's).
- **A function that is of a kind keeps the kind's types**: one whose
  value is taken, `(function does-2 end!)`, and an `(impl ...)` of a
  hook. Where the kind says numbers it names what it is given again
  in a let around its body, `(let ([m ((@ memdef) m)]) ...)`: the
  same name, and no instruction.
- To write a library again with places, ask the compiler what its
  numbers are used as: `node tools/run.mjs out/schwac.wasm top.schwa
  out/x.wasm places` says, a line for each, `ggg/vec.schwa: vec-at: v
  is used as (@ vec)`, of every name that code with no place's type
  gives to a field's word or to a load. `(word ...)` there is what a
  field or a function gave.
- The names may still change: `sure`, `none`, `if-some`, `when-some`,
  `while-some`, `some-or`, `each`. PLACES.md is the design, and says
  what is built.
