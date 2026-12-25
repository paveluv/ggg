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
  without the cast, `((@ shot) a)` and `(i32 p)`; an `(@? T)` is no
  `(@ T)`, nor a test that can't fail a test; and a buffer's name, a
  `data`'s, a constant made of either, a record in a record, a field
  of several, and `place-of` are all places. A header says no
  `(strict)`: that was a library's word while code could be loose,
  and is refused now.
- **Refused in any code**: a place of one thing where a place of
  another is wanted; a field of a place of another layout; a load or
  a store of a place of something else (`(i32.load p)` takes an `(@
  i32)`, `(i32.load8_u p)` an `(@ u8)`); anything done to a place but
  the forms above; anything done to an `(@? T)` but `=`, `!=`, a test
  and the forms that name it.
- A place that is known as the module is built is one number in the
  code: `(shot.x (+ shots 3))` is a load from a constant. It is held to
  its buffer, where that says what it holds: of `(buffer shots shot
  128)`, `(+ shots 128)` is the place after the last and is taken, `(+
  shots 129)` is refused, and so is `(shot.x (+ shots 128))`. It is held
  to the buffer that it was made of even where another begins just after
  that one, and through a cast, a part of a record and `sure-is`: a
  field is read only where all of its bytes are in that buffer. A place
  that is worked out as the code runs is not looked at; but one of a
  buffer's first place by a count below 0, `(^ (+ words i))` where `i`
  is -1, is past what memory has and stops the module, since the
  buffer's address is the load's offset ([fast-cpu.md](fast-cpu.md)).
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
  variable `m`, `(when-some (s m) ...)` copies nothing: `s` is `m`
  there, and `m` is an `(@ T)` by its own name too, so neither is set
  to none in the body, and what sets one sets the other. Of anything
  else `s` is a new variable, set as it is tested: so of a module's
  own, `(var boss (@? foe) none)`, which a call in the body may set.
  That is one instruction more than testing it, and the body reads
  the function's variable, not the module's again. Write them, and
  keep `sure` for what no test shows.
- **A name that a form gives is the same variable, with a narrower
  type.** So while it is in scope, whatever sets the variable, by any of
  its names, must be right for all of them. If `x` is tested and named
  `z`, an `(@ fn)`, then `(set! x b)` of an `(@ gvar)` is refused, even
  if `z` is not read again:

  ```
  x is z here, an (@ fn): what sets it must be one, and this is an
  (@ gvar). To set it, test a copy, (let ([copy y]) ...)
  ```

  A copy costs two instructions and a variable. A jump back to a loop is
  held only to the names that were there at the loop's head, so a body
  may end with `(br again x (fn.next z))` inside the form that named
  `z`. A field, a module's variable and what a place holds are read
  once, when the form asks, and may be set meanwhile: the name keeps
  what was there.
- **A list's walk says its step in its head**, as a `for` does:
  `(while-some (at n (node.next at)) ...)`, and `(while-is (p pair l
  (pair.cdr p)) ...)`. `at` is `n`, an `(@ node)` in the body by
  either name, which nothing there sets to what may be none; and the
  step, which may be, is what `n` is set to on the way back to the
  test. It is the bytes of `(while n ... (set! n (node.next (sure
  n))))`. The variable is the function's, from before the walk; a
  walk from anything else, `(while-some (e (^ at) (edge.next e))
  ...)`, is from a variable of its own that it is put in first. With
  no step, `(while-some (at place) ...)`, the place is read each time
  round and the name is a variable of its own, two bytes more, and
  four where the function has no other: for a place that is no
  variable, and for a walk that steps in its middle, `(set! n
  (node.next at)) (free! at)`.
- **Ask by the form, not by hand and then `sure`.** Of a function's
  variable each of these is the same bytes as the test written out,
  and the compiler then checks the reads: `(when m ...)` with `(sure
  m)` in it is `(when-some (m m) ...)`; `(and d (= (def.kind (sure
  d)) def-fn))` is `(is? fn d)`; a `case` on a family's number is
  `case-is`. A `when` whose test is such a test and more is the form
  around a `when` of the rest, `(when-some (m m) (when (live? m)
  ...))`, which is three bytes less than the `and`. A list's walk
  by `while` and `sure` is `while-some` with its step in its head.
- **To read a module's variable again at each use, with nothing
  kept, say `sure` at each read**: `(when boss ... (foe.x (sure
  boss)) ...)`. It is the code as it was before places, to the byte,
  two less than the form that names it, and as unsafe: after a call
  that sets `boss` to none it reads what is near address 0, with
  nothing said. `tests/sure.mjs` holds both ways to their bytes.
- **Where the code leaves if a place is none, test it and then say
  `sure`**: `(unless path (fail ...))`, and `(sure path)` at each
  read after, is the code as it was. `[path (some-or found (fail
  ...))]` reads better and is two bytes more a site, the form's own
  variable; a let that names it again, `[path (sure found)]`, four.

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
    written out where it is asked, a compare, or a `case`'s jump.
    Where the place is a variable the name is that variable.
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
