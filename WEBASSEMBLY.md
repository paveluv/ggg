# WebAssembly in schwa: the ledger

What of WebAssembly schwa can write, where each part of it runs, and what
is left out, with the reason. It is kept so that schwa can keep up as the
standard moves: when a proposal ships, or a browser catches up, this file
says what that changes here.

Each feature is named as webassembly.org names it, with its key in that
site's table in backquotes, so that the table and this file can be laid
side by side.

## The rule

- **What every engine ships is in schwa.** A feature that Chrome,
  Firefox, Safari, Node and Wasmtime all have, with no flag to set, is to
  be written by schwa, whole. Those five are where the stack runs: the
  browsers, Node for the tests and the tools, and Wasmtime for the Linux
  host that is to come.
- **What only some ship may be in schwa, for an app that asks.** It is in
  a module only if the app names it, a second memory by defining one; the
  stack's own libraries (`ggg/`) and the demos keep to what is
  everywhere, and `tests/portable.sh` refuses a demo that doesn't.
- **What none ships without a flag waits**, however far its proposal has
  come.
- **What is not the language's is the host's.** A feature of the
  JavaScript API or of the text format is nothing for schwa to write;
  the hosts in `host/` may use it.

## Keeping it up

The numbers below were taken from <https://webassembly.org/features.json>
on 2026-11-30, and `tools/ledger.json` holds them, with what schwa has of
each feature.

```bash
node tools/ledger.mjs            # this file against the snapshot
node tools/ledger.mjs --fetch    # the snapshot against the site, now
node tools/ledger.mjs --update   # and the snapshot written again
```

The first is a part of `./build test`: it fails if a feature of the
snapshot is not named here, and it says what is owed by the rule. When
`--fetch` says that something changed:

1. `--update` writes the snapshot with the site's numbers; a feature that
   is new is put down as `out`.
2. For each change, bring its entry here up to date. A feature that has
   come to be everywhere is owed: write it into schwa (`meta/instrs.ss`,
   `meta/schwa.ss`, `meta/asm.ss`), test it (`tests/units.schwa`,
   `tests/meta.ss`), and set it to `in` in the snapshot. If it is an
   instruction that compares, or reads or sets a variable, see whether
   what trims a function's code must know it (`schwa/trim.schwa`,
   `meta/trim.ss`).
3. A feature that stopped being only some engines' can leave
   `tests/portable.sh`, and the stack's own libraries may use it.

## Owed

Nothing, as of the snapshot: what all five engines ship is in schwa.
What an entry below says is left out is left out on purpose, with its
reason, and is the place to look when a need for it comes up.

## In schwa, and everywhere

Each runs in every one of the five engines; the versions are the first
that had it.

### The first WebAssembly (1.0)

- **Written as:** all of it is schwa's ground: functions, `func`;
  what the host gives and is given, `host-func`, `host-var`,
  `host-table`, `host-memory`, `expose`; globals, `var`; the module's
  memory, `buffer`, `data`, and every load and store; a table of
  functions behind function values, `signature`, `function`, and
  `call_indirect`; what a table holds as the module starts, `elem`;
  `block`, `loop`, `if`, `br`, `br_if`, `br_table`, `return`, `select`,
  `local.tee`; `start`; every instruction on i32, i64, f32 and f64 by
  its own name, and by the operators.
- **Runs in:** every engine, from its first version that ran
  WebAssembly.
- **To know:** `(host-memory)` makes the module's own memory one that
  the host gives, as "host" "memory"; the module says its pages in a
  section named "memory", which is how the stack's hosts know what to
  make. A memory that threads share is given the same way.
- **Left out:** a global of the module's own that is never set: a
  `const` is known as the module is built, which is more, and a `var`
  is set.

### Import and export of mutable globals (`mutableGlobals`)

- **Written as:** `(host-var name (mut i32) "module" "field")` for one
  that both set, and `(expose "name" var)`.
- **Runs in:** Chrome 74, Firefox 61, Safari 13.1, Node 12.0, Wasmtime.

### Sign-extension operators (`signExtensions`)

- **Written as:** `i32.extend8_s` and the other four, by name.
- **Runs in:** Chrome 74, Firefox 62, Safari 14.1 (iOS 14.5), Node 12.0,
  Wasmtime.

### Non-trapping float-to-int conversions (`saturatedFloatToInt`)

- **Written as:** `(i32 x)` and `(i64 x)` of a float are these, so that
  no conversion traps; and `i32.trunc_sat_f32_s` and the rest by name.
- **Runs in:** Chrome 75, Firefox 64, Safari 15, Node 12.5, Wasmtime.

### Multi-value (`multiValue`)

- **Written as:** `-> (i32 i32)`, `(values a b)`, `(let ([(q r) (f)])
  ...)`, `(set! (values a b) (f))`; a block, an `if` and a jump may have
  several values.
- **Runs in:** Chrome 85, Firefox 78, Safari 13.1, Node 15.0, Wasmtime
  0.17.
- **Left out:** a block that takes values as it begins (parameters of a
  block). Nothing in schwa needs one: a `let` before the block does it.

### Bulk memory operations (`bulkMemory`)

- **Written as:** `memory.copy`, `memory.fill`; data kept aside,
  `data-aside`, `memory.init`, `data.drop`; `table.copy`; elements kept
  aside, `elem-aside`, `table.init`, `elem.drop`. A module whose memory
  is shared keeps all its data aside and fills the memory once.
- **Runs in:** Chrome 75, Firefox 79, Safari 15, Node 12.5, Wasmtime
  0.20.

### Reference types (`referenceTypes`)

- **Written as:** the types `funcref` and `externref`; `ref.null`,
  `ref.is_null`, `ref.func`; `(table name type size most)` and
  `table.get`, `set`, `size`, `grow`, `fill`; a `select` of references;
  `(call_indirect table kind place ...)`.
- **Runs in:** Chrome 96, Firefox 79, Safari 15, Node 17.2, Wasmtime
  0.20.
- **Left out:** elements that are anything but functions, and a table
  whose first value in every place is said as it is made. A table begins
  with none in every place and is filled by `elem`, `table.init`,
  `table.fill` and `table.set`, which is all a table that may hold none
  needs.

### Fixed-width SIMD (`simd`)

- **Written as:** the type `v128`, and the lanes types `f32x4`, `i32x4`
  and the rest, which the operators take; all 236 instructions by name;
  `(v128.const i32x4 1 2 3 4)`.
- **Runs in:** Chrome 91, Firefox 89, Safari 16.4, Node 16.4, Wasmtime
  0.33.

### Threads (`threads`)

- **Written as:** `(shared-memory pages)`; the 67 atomic instructions by
  name; `ggg/thread.schwa`, `ggg/lock.schwa`, `ggg/pool.schwa` over
  them. The proposal is at phase 4, and every engine ships it. A
  module that is `(interruptible)` takes the word it looks at with one
  of them, in a memory of its own too.
- **Runs in:** Chrome 74, Firefox 79, Safari 14.1 (iOS 14.5), Node 16.4,
  Wasmtime 15. In a browser the page must be isolated from other sites;
  `host/web/isolate.js` sees to it where a server doesn't.

### Tail calls (`tailCall`)

- **Written as:** `(return_call f x)`, `(return_call kind v x)`,
  `(return_call_indirect table kind place x)`, `(return_call_ref kind r
  x)`.
- **Runs in:** Chrome 112, Firefox 121, Safari 18.2, Node 20.0, Wasmtime
  22.

### Extended constant expressions (`extendedConst`)

- **Written as:** a `var` whose first value is made of the host's
  globals, added, taken away and multiplied: `(var twice i32 (* given
  2))`. What is made of numbers alone, schwa works out as the module is
  built, and needs no engine for.
- **Runs in:** Chrome 114, Firefox 112, Safari 17.4, Node 21.0, Wasmtime
  25.

### Exception handling with exnref (`exceptionsFinal`)

- **Written as:** `tag`, `host-tag`, `throw`, `try` with `catch` and
  `catch_all`, `rethrow`; `try_table` with its four kinds of catch;
  `throw_ref`; the type `exnref`.
- **Runs in:** Chrome 137, Firefox 131, Safari 18.4, Node 24.15,
  Wasmtime 47.

### Typed function references (`typedFunctionReferences`)

- **Written as:** the types `(ref null x)` and `(ref x)`, a reference
  that may be none and one that can't, where x is a struct's or an
  array's name, a signature's, or a kind's word; `(ref.func kind f)`,
  `(call_ref kind r x)`, `(return_call_ref kind r x)`;
  `ref.as_non_null`, `br_on_null`, `br_on_non_null`.
- **Runs in:** Chrome 119, Firefox 120, Safari 18, Node 22.0, Wasmtime
  47.
- **Left out:** a table of a type that can't be none, which would say
  what fills it as it is made (see reference types); and elements of a
  signature's type, so a table of such references is filled by
  `table.set`.

### Garbage collection (`gc`)

- **Written as:** `(struct name [field type] ...)`, with `(sub other)`
  for a kind of another and `(const type)` for a field that isn't set;
  `(array name type)`; their names are types. `struct.new`,
  `struct.new_default`, a field by `(name.field s)`; `array.new`,
  `new_default`, `new_fixed`, `new_data`, `new_elem`, `get`, `set`,
  `len`, `fill`, `copy`, `init_data`, `init_elem`; `ref.test`,
  `ref.cast`, `ref.eq`, `br_on_cast`, `br_on_cast_fail`; `ref.i31`,
  `i31.get_s`, `i31.get_u`; `any.convert_extern`, `extern.convert_any`;
  the types `anyref`, `eqref`, `i31ref`, `structref`, `arrayref`, and
  `nullref`, `nullfuncref`, `nullexternref`. A global reference begins
  as none, or as what `ref.func`, `struct.new`, `array.new` or
  `ref.i31` makes of constants: `(var home (ref point) (struct.new
  point 0.0 0.0))`.
- **Runs in:** Chrome 119, Firefox 120, Safari 18.2, Node 22.0, Wasmtime
  47.
- **Left out:** a kind that narrows a field of the struct it is a kind
  of (it has the other's fields as they are); a type marked as having no
  kinds where it has none is written so by schwa itself.
- **To know:** the types are written in groups, each the types that
  refer to one another: to the engine a type is its group, so a struct
  is the same type in two modules that both define it, and a session's
  pieces hand structs to one another.

## In schwa, for an app that asks

Not every engine has these, so a module has one only if its app names
it, and `tests/portable.sh` keeps them out of the demos.

### Multiple memories (`multiMemory`)

- **Written as:** `(memory name pages most)`, or `(host-memory name
  pages most "module" "field")` for one that the host gives. A
  place's type says the memory, `(@ i32 name)`, and what goes to a
  place goes there; `memory.copy` takes two places, each in its own.
- **To know:** what a host gives comes before what a module makes, and
  the module's own memory is the first: so a module with a memory of
  the host's is given its own by the host as well.
- **Left out:** data that is in another memory as the module starts;
  `memory.init` puts it there. A memory besides the module's own that
  threads share.
- **Runs in:** Chrome 120, Firefox 125, Node 22.0, Wasmtime 15. **Not
  Safari**, which is every browser on an iPhone.

### Memory64 (`memory64`)

- **Written as:** `(memory name i64 pages most)` and `(table name i64
  type size most)`, whose addresses and places are i64; `host-memory`
  and `host-table` say `i64` the same way. The module's own
  memory keeps i32 addresses, and the stack's libraries with it: making
  them i64 would change every address in the stack, for a memory that
  an iPhone can't have.
- **Runs in:** Chrome 133, Firefox 134, Node 24.0, Wasmtime 30. **Not
  Safari**, where it is in Technology Preview only.

### Relaxed SIMD (`relaxedSimd`)

- **Written as:** the 20 instructions by name, `f32x4.relaxed_madd` and
  the rest.
- **Runs in:** Chrome 114, Firefox 145, Node 21.0, Wasmtime 15. **Not
  Safari**, where it is behind a flag.
- **Not the same bits everywhere:** an engine may round `relaxed_madd`
  once or twice. `fma-f64` and `fma-f64x2` (`ggg/math.schwa`) are
  rounded once, in every engine, Safari's too.

## Not the language's

Features of the JavaScript API, of the text format, or of how a module
is delivered. Schwa writes nothing for them; a host may use them.

- **JS BigInt to Wasm i64 integration** (`bigInt`): an i64 that a
  function is given by a JavaScript host, or gives it, is a BigInt
  there. Chrome 85, Firefox 78, Safari 15, Node 15.0.
- **JS String Builtins** (`jsStringBuiltins`): a host's strings as
  `externref`, with functions on them that the engine knows. Chrome 130,
  Firefox 134, Safari 26.2; Node behind a flag. Not used: schwa's
  strings are bytes in memory, and the tests run under Node.
- **JS Promise Integration** (`jspi`): lets a function of the host's
  that waits (a file, the network) look to the module like one that
  returns. Chrome 137, Firefox 153, Safari 27, Node 26.0. It is how a
  module that is interruptible is made to wait and then goes on: a
  session's host (`host/js/ggg-session.js`) has what a statement runs
  wait while its app sees to the keys, where the engine has this, and
  does without where it hasn't. The browser's host could read files
  by it too.
- **Type reflection for the JS API** (`typeReflection`): flags
  everywhere. The hosts use only what every engine has:
  `WebAssembly.Module.imports` and `customSections`.
- **Custom text format annotations**
  (`customAnnotationSyntaxInTheTextFormat`): schwa writes one, `(@custom
  "memory" ...)`, for a module's own section, and `meta/asm.ss` reads
  it.
- **Numeric values in WAT data segments** (`numericValuesInWat`): of the
  text; schwa's `data` says its numbers' types itself.
- **Web Content Security Policy** (`webContentSecurityPolicy`): a page
  with a policy must allow WebAssembly in it. Chrome 97, Firefox 102,
  Safari 16.
- **ESM integration** (`esmIntegration`), **Profiles** (`profiles`),
  **the C and C++ API** (`wasmCApi`): of how a module is loaded and
  embedded. The Linux host in C will use the last.

## Not in schwa

- **Legacy exception handling** (`exceptions`): the older instructions,
  `try` and `catch` as blocks. Left out for good: the proposal is
  inactive, every engine has the newer form above, and schwa's `try` is
  written over that.
- **Branch hinting** (`branchHinting`), phase 5: a note to the engine of
  which way a jump mostly goes. Chrome 137 and Safari 16; Firefox, Node
  and Wasmtime behind flags. It changes no behaviour, so it waits for
  the rest.
- **Wide arithmetic** (`wideArithmetic`), phase 4: 128-bit adds and
  multiplies. Behind a flag in every engine. Until it ships,
  `mul-high-u64` (`ggg/math.schwa`) is the high half of a product of
  u64s by four products of halves, as `i64.mul_wide_u` would give it;
  the shortest decimal and a far angle's reduction are of it.
- **Compact import section** (`compactImportSection`), phase 4: Chrome
  behind a flag, and nowhere else.
- **Stack switching** (`stackSwitching`), phase 3: Chrome behind a
  flag.
- **Custom page sizes** (`customPageSizes`), phase 3: Wasmtime behind a
  flag.
- **Custom descriptors** (`customDescriptors`), phase 3: nowhere.
- At phase 2, in no engine or behind flags: `acquireReleaseAtomics`,
  `compilationHints`, `extendedNameSection`, `jsPrimitiveBuiltins`,
  `multibyteArrayAccess`, `relaxedDeadCodeValidation`,
  `roundingVariants`.
- At phase 1, in no engine: `componentModel`, `flexibleVectors`,
  `frozenValues`, `halfPrecision`, `jitInterface`, `memoryControl`,
  `moreArrayConstructors`, `sharedEverythingThreads`, `stringref`,
  `typeImports`.
- Inactive: `instrumentAndTracingTechnology`.
