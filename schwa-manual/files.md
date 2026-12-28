# Files, JSON and a program's arguments

Reading and writing files, reading JSON, and the arguments that a
module is run with. `who` says who gives the memory: `none` is the heap,
and an arena is the other choice. That and a text (`t`) are in
[memory.md](memory.md). A result that may be `none` is tested as
[places.md](places.md) says.

## Files

Files (`ggg/file.schwa`), by a path as the host has it: a file is read
whole, and a folder's names are listed at once, in memory from `who`:

```scheme
(file-string who "notes/a.txt")      ; an (@? str); none: not read
(file-save "out/b.txt" s)            ; whether it was written
(file-save-bytes "out/c.png" at n)   ; the same of n bytes at a place
(folder-make "out/2026/may")         ; whether it is there now: made,
                                     ; with those on the way to it
(file-rename "out/b.new" "out/b.txt")   ; 0, or -1 (ggg/host)
(when-some (f (folder-list who "notes"))    ; none: no folder there,
  (each (e (folder-at f 0) (folder.count f))  ; or a host that lists
    (listed.name e) (listed.size e) (listed.time e))   ; none
  (folder-free! who f))
(path-join who "notes" "a.txt")      ; "notes/a.txt"; "notes/" too
```

`file-write`, `file-remove`, `file-make-folder` and `file-rename` are the
host's own, and return 0 where they did it and -1 where they didn't;
those of `ggg/file` return a truth.

`file-save` empties the file and then writes it, so a program that is
killed in between leaves a part of it. What must be whole at any time is
written under another name in the same folder, and then given its own by
`file-rename`, which takes the other's place at once: whoever opens the
path has the old one or the new one.

The names are in the order of their bytes, the same on every host. A
folder's ends in "/" (`listed-folder?`), and its size, an i64, is -1, as
is any that the host can't tell. The time is when it last changed, as
`host-now` says a time (thousandths of a second since 1970), or -1. That
time goes by a clock that is never set back, on every host: from when
the host began by the system's clock, as `performance.timeOrigin +
performance.now()` in JavaScript, so the time between two calls is what
passed. The host is asked once, with room for some dozens of names, and
again with room for all if there are more. A browser lists none, nor
does a thread that a module starts in the window under Node.

A file of 2 GB or more has no size that an i32 can say: `file-size` gives
-1, `file-string` none, and in a program `(file-error)` is then
`file-too-big`. It is read a piece at a time, or where it is wanted
(below), and its size is an i64 in the list of its folder, as it is by
`file-end` of an open file. An address or a length
outside memory, given to any of these, stops the module.

A program's files open, read and written a piece at a time (and an
app's, on the hosts in C), are a handle each: `std-in`, `std-out` and
`std-err` from the start, and what `file-open` gives, the same in every
thread.

```scheme
(let ([h (file-open "out/log.txt" open-append)])   ; or open-read,
  (when (> h 0)                          ; open-write, open-new; -1,
                                         ; or 0: none
    (drop (file-put-str h "a line\n"))   ; whether all of it went
    (drop (file-close h))))
(file-take std-in at room)   ; bytes that came, up to room; 0: the end
(file-end h)                 ; how many it has, an i64; -1: a pipe
(file-take-from h from at n) ; n bytes from byte `from` of it, an i64;
                             ; fewer: it ends there
(file-put std-out at bytes)  ; all of them, or -1: nothing is added
(file-rest who std-in)       ; the rest, an (@? str); none: not read
(file-error-text (file-error))         ; "no such file or folder"
```

`open-new` makes a file where the path has nothing, and else fails as
`already-there`: of two programs that ask at once, one makes it, so such
a file is a lock between them. `file-take-from` leaves alone where
`file-take` goes on, and threads may read one handle by it at once. An
archive's list, which is at its end, or some seconds of a long recording
are read so, whatever the file's size; for a WAV, `ggg/wav-file` does it
([sound.md](sound.md)).

A read sleeps until something has come, of a pipe or a terminal. What
`host-log` says and what goes to `std-out` come in the order they were
given. Each function of the files' that fails returns -1 (`file-rest`
and `file-string` none), and `(file-error)` says why the last that
failed in the thread did: `no-such-file`, `no-permission`,
`is-a-folder`, `not-a-folder`, `no-room`, `too-many-open`,
`broken-pipe` (the reader of a pipe is gone: a program that writes
until it is told so stops there), `bad-handle`, `name-too-long`,
`file-busy`, `device-failed`, `file-too-big`, `already-there`, or
`failed-otherwise`; 0 where none has failed. `(file-error-code)` is the
system's own number, errno. The programs' hosts have these, Node's and
the one in C; a host with none, a browser's or a window's, returns 0 of
each, which reads as the end.
`(program-built who)` from `(ggg program-base)` returns the commit used
to build the native binary. Under Node it returns an empty string.

## JSON

`ggg/json` reads JSON where it lies: a value is the place in the text
where it begins, an `(@? u8)`, none for no value, and nothing is built
of it. A file of a million bytes asked for forty numbers is walked,
and left as it was.

```scheme
(json-in! bytes n)                      ; the text read from now on
(let ([top (json-top)]                  ; its value
      [list (json-key top "list")])     ; an object's, by name, or none
  (json-kind list)                      ; json-array; json-none of none
  (json-count list) (json-item list 2)  ; an item by number, from 0
  (json-first list) (json-next item)    ; a walk: an array's items, or
                                        ; an object's names, then none
  (json-value name)                     ; the value after a name
  (json-f64 v 0.0) (json-i32 v -1)      ; a number, or what is given
  (json-is? v "Ada")                    ; what a string says, compared
  (json-str who v)                      ; it, as a string: \u00e9 is é
  (json-text v))                        ; its bytes as written: where,
                                        ; how many
(json-quote! t s)                       ; s written as JSON, to a text
```

- A string says what its escapes mean: `\n` a new line, `\u00e9` an é
  in UTF-8, a pair of `\u`s one character, and half of a pair alone
  U+FFFD. A name is compared by what it says.
- Nothing is read past the text's end, and what is written wrongly is
  not complained of: a walk that meets what it does not know ends, and
  gives none.
- An item is found by walking those before it, a name by walking the
  names: where a program comes back to them many times, it notes where
  they are, as `(json-first ...)` and `(json-next ...)` find them.

## Arguments

`(ggg args)` has the arguments that a module is run with, each a
string: `(arg-count)`, and `(arg who i)` from 0. A program's are what
follows its module on the command line; an app's what follows `--` in
the host in C and under Node (`out/ggg app -- a b`), and `&arg=` in a
browser's page, one for each (host/README.md). `(arg-named who "out")`
returns the text after `out=` in the last matching argument, or `none`.

For a command-line program, import `(ggg program-base)` for `main`,
`program-built` and these three argument functions. Import `(ggg program)`
for the same interface plus numeric options. For example,
`(arg-f64 "rate" 48000.0)` and `(arg-i32 "count" 1)` read numbers from
`rate=` and `count=`. A missing option selects the given default. A
malformed value such as `rate=48k` stops the program with a diagnostic.
