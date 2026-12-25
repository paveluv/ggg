// host/c/session.c - a session's host, in the host in C: what makes and
// runs the code that a compiler in a module builds a statement at a
// time (schwa/session.schwa). The module, an app with the compiler in
// it, can't make a module of bytes, nor call into one: that is the
// host's. This is host/js/ggg-session.js again, said in C to wasmtime.
//
// The app hands over what the compiler answered, lines that say which
// pieces to make and what to run. Each piece is made on the session's
// one memory and its one table of functions, and what it exports is
// kept by its library's name, for the pieces after it to import. The
// app is told every line that is to be written, with what kind of line
// it is, and then that the answer is done.
//
// The session's code runs in the app's own thread, between the app's
// calls: what the app asks is seen to once the app has returned from
// where it asked (session_turn). So the screen waits for what runs, as
// in a browser whose engine can't set a call aside; and what runs is
// stopped by the bit that the window's thread raises in the word that
// the code looks at.
//
// A session that has the shell among its libraries is an app being
// written. The app that has the session shows it, in a pane: it asks
// for a frame of a size, and the session's shell is called as a host
// calls an app's. What that draws is a layer of the frame, "pane", with
// its own shaders and glyphs.

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "gpu.h"

// All of it is for an engine that compiles (gpu.h).
#ifdef WASMTIME_FEATURE_COMPILER

// The kinds of line that the app is told (apps/console.schwa).
enum { SAID, MISTAKE, VALUE, LOGGED, STOPPED };

static wasmtime_context_t *context;     // the app's: pieces are made in it
static bool has_memory, has_table, has_tag;
static wasmtime_memory_t memory;
static wasmtime_sharedmemory_t *shared;
static wasmtime_table_t table;
static wasmtime_tag_t tag;
static int32_t *word;           // what the session's code looks at
static bool running, stopping, stopped;
static bool at_once;                    // stopped so, asked twice

// What the pieces export, by their library's name.
typedef struct {
  char *library, *name;
  wasmtime_extern_t item;
} Kept;
static Kept *kept;
static size_t nkept;

// What the app asked, to be seen to in turn.
typedef struct {
  enum { DO, PANE, READ, TIMED, POINT } what;
  char *text;
  double n[4];
  uint32_t id, at;
  uint8_t *bytes;
  size_t size;
} Task;
static Task tasks[64];
static int ntasks;

// The pane: the size that the session's shell was last told, whether
// the shell has begun, whether a frame is asked for and not yet made,
// and whether what the session draws has stopped; where it is on the
// screen, in pixels; and the session's last frame, if it was not drawn
// yet.
static struct { char size[80]; bool begun, asked, halted; } shown;
static struct { bool is; float view[4]; } pane;
static struct {
  bool is;
  uint32_t shader, count, words;
  uint8_t *records, *extras;
} fresh;

GuestMemory session_memory(void) {
  if (!has_memory) return (GuestMemory){ 0 };
  if (shared) return (GuestMemory){ wasmtime_sharedmemory_data(shared),
                                    wasmtime_sharedmemory_data_size(shared) };
  return (GuestMemory){ wasmtime_memory_data(context, &memory),
                        wasmtime_memory_data_size(context, &memory) };
}

// The window's thread raises the word while this one may forget the
// memory that it is in, so it says that it is at it.
static int raising;
static bool left;                       // the app is left: nothing runs on

static void forget_memory(void) {
  __atomic_store_n(&word, NULL, __ATOMIC_SEQ_CST);
  while (__atomic_load_n(&raising, __ATOMIC_SEQ_CST)) {}
  if (shared) wasmtime_sharedmemory_delete(shared);
  shared = NULL;
  has_memory = false;
}

// Asks what runs to stop at its next look, from any thread: bit 1 of the
// word. If it was asked before and hasn't looked since, the top bit has
// it stop though it be in the middle of a change (ggg/host.schwa); a key
// that is held down and repeats doesn't ask for that. It is one step: a
// second request that comes as what runs ends is not left for what runs
// next. Once the app is left, nothing is to run on, now or later.
void session_raise(Stop how) {
  if (how == STOP_LEFT) __atomic_store_n(&left, true, __ATOMIC_SEQ_CST);
  __atomic_add_fetch(&raising, 1, __ATOMIC_SEQ_CST);
  int32_t *at = __atomic_load_n(&word, __ATOMIC_SEQ_CST);
  if (at) {
    int32_t was = __atomic_load_n(at, __ATOMIC_SEQ_CST), now;
    do {
      now = was | 1;
      if (how == STOP_LEFT || (how == STOP_PRESSED && (was & 1))) {
        now |= INT32_MIN;
      }
    } while (!__atomic_compare_exchange_n(at, &was, now, false,
                                          __ATOMIC_SEQ_CST,
                                          __ATOMIC_SEQ_CST));
  }
  __atomic_sub_fetch(&raising, 1, __ATOMIC_SEQ_CST);
}

// What is about to run was not asked to stop yet, unless the app is left.
static void word_clear(void) {
  if (!word) return;
  __atomic_store_n(word, 0, __ATOMIC_SEQ_CST);
  if (__atomic_load_n(&left, __ATOMIC_SEQ_CST)) session_raise(STOP_LEFT);
}

static Kept *found(const char *library, size_t llen, const char *name,
                   size_t nlen) {
  for (size_t k = 0; k < nkept; k++) {
    if (strlen(kept[k].library) == llen && strlen(kept[k].name) == nlen
        && !memcmp(kept[k].library, library, llen)
        && !memcmp(kept[k].name, name, nlen)) return &kept[k];
  }
  return NULL;
}

// ---- what the session's code is given of its own

static void logged(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  uint32_t length;
  const uint8_t *text = host_import_string((uint32_t)a[0].of.i32, &length);
  if (!text) return;
  if (length > INT32_MAX) {
    host_import_fail("session log is too long");
    return;
  }
  // Sending a line can call guest exports and move unshared memory.
  char *copy = malloc(length ? length : 1);
  if (!copy) {
    host_import_fail("could not allocate session log");
    return;
  }
  memcpy(copy, text, length);
  host_said(LOGGED, copy, length);
  free(copy);
}

// What the session's code asks when its word was raised: whether to
// stop.
static void attention(const wasmtime_val_t *a, wasmtime_val_t *r) {
  bool now = stopping || (a[0].of.i32 & 1) != 0;
  if (now) {
    stopping = false;
    stopped = true;
    at_once = a[0].of.i32 < 0;
  }
  r[0].kind = WASMTIME_I32;
  r[0].of.i32 = now ? 1 : 0;
}

static const Hosted OWN[] = {
  { "host", "log", logged, "i", "" },
  { "host", "attention", attention, "i", "i" },
};

// ---- pieces

static const char *kind_named(wasm_externkind_t kind) {
  return kind == WASM_EXTERN_FUNC ? "function"
    : kind == WASM_EXTERN_GLOBAL ? "global"
    : kind == WASM_EXTERN_TABLE ? "table"
    : kind == WASM_EXTERN_MEMORY ? "memory" : "tag";
}

static void told(char *why, size_t room, wasmtime_error_t *error,
                 wasm_trap_t *trap) {
  wasm_byte_vec_t said = { 0 };
  if (trap) wasm_trap_message(trap, &said);
  else wasmtime_error_message(error, &said);
  snprintf(why, room, "%.*s", (int)said.size, said.data);
  char *line = strchr(why, '\n');
  if (line) *line = 0;
  wasm_byte_vec_delete(&said);
  if (trap) wasm_trap_delete(trap);
  if (error) wasmtime_error_delete(error);
}

// Makes a piece: a module of the bytes, said in hexadecimal, with what
// it imports found among the host's own and what the pieces before it
// export. Returns whether it was made; if not, `why` says.
static bool make(const char *library, const char *hex, char *why,
                 size_t room) {
  size_t size = strlen(hex) / 2;
  uint8_t *bytes = malloc(size + 1);
  for (size_t k = 0; k < size; k++) {
    unsigned byte = 0;
    sscanf(hex + 2 * k, "%2x", &byte);
    bytes[k] = (uint8_t)byte;
  }
  wasmtime_module_t *module = NULL;
  wasmtime_error_t *error =
    wasmtime_module_new(host_engine(), bytes, size, &module);
  if (error) {
    told(why, room, error, NULL);
    free(bytes);
    return false;
  }
  size_t length = 0;
  const uint8_t *mark = host_section(bytes, size, "interruptible", &length);
  bool marked = mark != NULL;
  bool first_piece = !has_memory;
  if (first_piece) {
    // the first piece says what memory the session is to have, if it
    // is one that threads share
    size_t sized = 0;
    const uint8_t *pages = host_section(bytes, size, "memory", &sized);
    unsigned long first = 256, most = 0;
    bool shared_memory = false;
    if (pages) {
      char paged[48];
      bool valid = sized && sized < sizeof paged && !memchr(pages, 0, sized);
      if (valid) {
        memcpy(paged, pages, sized);
        paged[sized] = 0;
        char *end;
        first = strtoul(paged, &end, 10);
        valid = end > paged && first <= 65536;
        if (valid && *end == ' ') {
          char *maximum = end + 1;
          most = strtoul(maximum, &end, 10);
          valid = end > maximum && most <= 65536;
          shared_memory = true;
        }
        valid = valid && !*end;
      }
      if (!valid) {
        snprintf(why, room, "a piece of %s has invalid memory metadata",
                 library);
        wasmtime_module_delete(module);
        free(bytes);
        return false;
      }
    }
    wasm_memorytype_t *of = NULL;
    error = wasmtime_memorytype_new(first, shared_memory, most, false,
                                    shared_memory, 16, &of);
    if (!error) {
      if (shared_memory) error = wasmtime_sharedmemory_new(host_engine(), of,
                                                            &shared);
      else error = wasmtime_memory_new(context, of, &memory);
    }
    if (of) wasm_memorytype_delete(of);
    if (error) {
      told(why, room, error, NULL);
      wasmtime_module_delete(module);
      free(bytes);
      return false;
    }
    has_memory = true;
    if (mark && shared) {
      __atomic_store_n(&word, guest_word(session_memory(), mark, length),
                       __ATOMIC_SEQ_CST);
      if (!word) {
        snprintf(why, room, "a piece of %s has an invalid stop word", library);
        forget_memory();
        wasmtime_module_delete(module);
        free(bytes);
        return false;
      }
    }
  }
  free(bytes);
  // a session that can be stopped takes no piece that can't be
  if (word && !marked) {
    snprintf(why, room, "a piece of %s is not interruptible", library);
    wasmtime_module_delete(module);
    return false;
  }
  wasm_importtype_vec_t wanted;
  wasmtime_module_imports(module, &wanted);
  wasmtime_extern_t *given = calloc(wanted.size + 1, sizeof *given);
  bool ok = true;
  for (size_t k = 0; k < wanted.size && ok; k++) {
    const wasm_name_t *from = wasm_importtype_module(wanted.data[k]);
    const wasm_name_t *name = wasm_importtype_name(wanted.data[k]);
    const wasm_externtype_t *type = wasm_importtype_type(wanted.data[k]);
    wasm_externkind_t kind = wasm_externtype_kind(type);
    Kept *has = found(from->data, from->size, name->data, name->size);
    bool of_host = from->size == 4 && !memcmp(from->data, "host", 4);
    if (from->size && from->data[0] == '(') {
      // what a piece before it exports
      if (!has) {
        snprintf(why, room, "%.*s of %.*s is in no piece (a %s)",
                 (int)name->size, name->data, (int)from->size, from->data,
                 kind_named(kind));
        ok = false;
      } else given[k] = has->item;
    } else if (kind == WASM_EXTERN_MEMORY) {
      if (shared) {
        given[k].kind = WASMTIME_EXTERN_SHAREDMEMORY;
        given[k].of.sharedmemory = shared;
      } else {
        given[k].kind = WASMTIME_EXTERN_MEMORY;
        given[k].of.memory = memory;
      }
    } else if (kind == WASM_EXTERN_FUNC) {
      ok = host_function(context, wasm_externtype_as_functype_const(type), from,
                         name, 1, OWN, sizeof OWN / sizeof OWN[0],
                         &given[k].of.func);
      if (!ok)
        snprintf(why, room, "import %.*s.%.*s has an incompatible signature",
                 (int)from->size, from->data, (int)name->size, name->data);
      given[k].kind = WASMTIME_EXTERN_FUNC;
    } else if (kind == WASM_EXTERN_TABLE) {
      // the one table that every piece's functions are in, made longer
      // as a piece says: it fills and calls no place past that
      wasmtime_val_t none;
      none.kind = WASMTIME_FUNCREF;
      wasmtime_funcref_set_null(&none.of.funcref);
      if (!has_table) {
        wasm_limits_t limits = { 1, wasm_limits_max_default };
        wasm_tabletype_t *of =
          wasm_tabletype_new(wasm_valtype_new(WASM_FUNCREF), &limits);
        error = wasmtime_table_new(context, of, &none, &table);
        wasm_tabletype_delete(of);
        if (error) {
          told(why, room, error, NULL);
          ok = false;
        }
        has_table = !error;
      }
      uint64_t least =
        wasmtime_tabletype_minimum(wasm_externtype_as_tabletype_const(type));
      uint64_t now = has_table ? wasmtime_table_size(context, &table) : least;
      if (least > now) {
        uint64_t was;
        error = wasmtime_table_grow(context, &table, least - now, &none, &was);
        if (error) {
          told(why, room, error, NULL);
          ok = false;
        }
      }
      given[k].kind = WASMTIME_EXTERN_TABLE;
      given[k].of.table = table;
    } else if (kind == WASM_EXTERN_TAG && of_host) {
      // the tag of what a host throws
      if (!has_tag) {
        error = wasmtime_tag_new(
          context, wasm_externtype_as_tagtype_const(type), &tag);
        if (error) {
          told(why, room, error, NULL);
          ok = false;
        }
        has_tag = !error;
      }
      given[k].kind = WASMTIME_EXTERN_TAG;
      given[k].of.tag = tag;
    } else {
      snprintf(why, room, "%.*s of %.*s is nothing this host has (a %s)",
               (int)name->size, name->data, (int)from->size, from->data,
               kind_named(kind));
      ok = false;
    }
  }
  wasmtime_instance_t instance;
  if (ok) {
    wasm_trap_t *trap = NULL;
    // a stop asked for while it was compiled is not for its start
    word_clear();
    error = wasmtime_instance_new(context, module, given, wanted.size,
                                  &instance, &trap);
    if (error || trap) {
      told(why, room, error, trap);
      ok = false;
    }
  }
  wasm_importtype_vec_delete(&wanted);
  free(given);
  wasmtime_module_delete(module);
  if (!ok) {
    if (first_piece) {
      forget_memory();
      has_table = has_tag = false;
    }
    return false;
  }
  // what it exports is its library's, from here on
  char *name;
  size_t named;
  wasmtime_extern_t item;
  for (size_t k = 0; wasmtime_instance_export_nth(context, &instance, k,
                                                  &name, &named, &item); k++) {
    Kept *has = found(library, strlen(library), name, named);
    if (!has) {
      kept = realloc(kept, (nkept + 1) * sizeof *kept);
      has = &kept[nkept++];
      has->library = strdup(library);
      has->name = strndup(name, named);
    }
    has->item = item;
  }
  return true;
}

// ---- running

// Why a call of the session's ended early, as the app is told.
static void why_of(char *why, size_t room, wasmtime_error_t *error,
                   wasm_trap_t *trap) {
  wasmtime_trap_code_t code = 0;
  bool coded = trap && wasmtime_trap_code(trap, &code);
  bool threw = (coded && code == WASMTIME_TRAP_CODE_UNCAUGHT_EXCEPTION)
    || wasmtime_context_has_exception(context);
  if (threw) {
    wasmtime_exnref_t thrown;
    wasmtime_context_take_exception(context, &thrown);
    snprintf(why, room, "it threw, and nothing caught it");
  } else if (coded && code == WASMTIME_TRAP_CODE_UNREACHABLE_CODE_REACHED) {
    snprintf(why, room, "%s", !stopped ? "it stopped: unreachable"
             : at_once ? "it was stopped, perhaps in the middle of a change"
             : "it was stopped");
  } else if (coded) {
    // in an engine's own words, those of the one that a browser has
    const char *said =
      code == WASMTIME_TRAP_CODE_MEMORY_OUT_OF_BOUNDS
        ? "memory access out of bounds"
      : code == WASMTIME_TRAP_CODE_INTEGER_DIVISION_BY_ZERO
        ? "divide by zero"
      : code == WASMTIME_TRAP_CODE_INTEGER_OVERFLOW
        ? "divide result unrepresentable"
      : code == WASMTIME_TRAP_CODE_BAD_CONVERSION_TO_INTEGER
        ? "float unrepresentable in integer range"
      : code == WASMTIME_TRAP_CODE_STACK_OVERFLOW
        ? "Maximum call stack size exceeded"
      : code == WASMTIME_TRAP_CODE_TABLE_OUT_OF_BOUNDS
        ? "table index is out of bounds"
      : code == WASMTIME_TRAP_CODE_INDIRECT_CALL_TO_NULL
        || code == WASMTIME_TRAP_CODE_BAD_SIGNATURE
        ? "null function or function signature mismatch" : NULL;
    if (said) snprintf(why, room, "it stopped: %s", said);
  }
  char more[240];
  bool had = why[0];
  told(more, sizeof more, error, trap);
  if (!had) snprintf(why, room, "it stopped: %s", more);
}

// Calls a function of the session's by its library and its name, with
// numbers that are made what it takes, so that it can be stopped.
// Returns whether it came back, with what it gave; if not, why. What
// was asked for before it began is not for it.
static bool called(const char *library, const char *name, int count,
                   const double *numbers, wasmtime_val_t *results,
                   size_t *gave, char *why, size_t room) {
  why[0] = 0;
  Kept *has = found(library, strlen(library), name, strlen(name));
  if (!has || has->item.kind != WASMTIME_EXTERN_FUNC) {
    snprintf(why, room, "it stopped: the session has no %s", name);
    return false;
  }
  wasm_functype_t *type = wasmtime_func_type(context, &has->item.of.func);
  const wasm_valtype_vec_t *takes = wasm_functype_params(type);
  wasmtime_val_t args[8];
  for (size_t k = 0; k < takes->size && k < 8; k++) {
    double number = (int)k < count ? numbers[k] : 0;
    wasm_valkind_t kind = wasm_valtype_kind(takes->data[k]);
    args[k].kind = kind == WASM_F64 ? WASMTIME_F64 : kind == WASM_F32
      ? WASMTIME_F32 : kind == WASM_I64 ? WASMTIME_I64 : WASMTIME_I32;
    if (kind == WASM_F64) args[k].of.f64 = number;
    else if (kind == WASM_F32) args[k].of.f32 = (float)number;
    else if (kind == WASM_I64) args[k].of.i64 = (int64_t)number;
    else args[k].of.i32 = (int32_t)(int64_t)number;
  }
  size_t gives = wasm_functype_results(type)->size;
  size_t wants = takes->size < 8 ? takes->size : 8;
  wasm_functype_delete(type);
  wasmtime_val_t none[8];
  if (gave) *gave = gives < 8 ? gives : 8;
  word_clear();
  stopping = stopped = false;
  running = true;
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error = wasmtime_func_call(
    context, &has->item.of.func, args, wants, results ? results : none,
    gives < 8 ? gives : 8, &trap);
  running = false;
  if (!error && !trap) return true;
  why_of(why, room, error, trap);
  return false;
}

// A number as JavaScript writes one: the fewest digits that are that
// number, in full where it is neither very large nor very small.
static void written_number(double x, char *out, size_t room) {
  if (isnan(x)) {
    snprintf(out, room, "NaN");
    return;
  }
  if (isinf(x)) {
    snprintf(out, room, x > 0 ? "Infinity" : "-Infinity");
    return;
  }
  if (x == 0) {
    snprintf(out, room, "0");
    return;
  }
  char digits[40];
  int k = 1;
  for (; k <= 17; k++) {
    snprintf(digits, sizeof digits, "%.*e", k - 1, x);
    if (strtod(digits, NULL) == x) break;
  }
  // digits is d.ddde+xx: the digits, and where the point is
  bool minus = digits[0] == '-';
  char *at = digits + minus;
  char *e = strchr(at, 'e');
  int n = atoi(e + 1) + 1;
  char plain[24];
  int count = 0;
  for (char *c = at; c < e; c++) if (*c != '.') plain[count++] = *c;
  plain[count] = 0;
  char body[80];
  if (count <= n && n <= 21) {
    snprintf(body, sizeof body, "%s%.*s", plain, n - count,
             "000000000000000000000");
  } else if (0 < n && n <= 21) {
    snprintf(body, sizeof body, "%.*s.%s", n, plain, plain + n);
  } else if (-6 < n && n <= 0) {
    snprintf(body, sizeof body, "0.%.*s%s", -n, "000000", plain);
  } else if (count == 1) {
    snprintf(body, sizeof body, "%se%c%d", plain, n > 0 ? '+' : '-',
             abs(n - 1));
  } else {
    snprintf(body, sizeof body, "%c.%se%c%d", plain[0], plain + 1,
             n > 0 ? '+' : '-', abs(n - 1));
  }
  snprintf(out, room, "%s%s", minus ? "-" : "", body);
}

// A value that a statement gave, as it is written.
static void written(const wasmtime_val_t *value, const char *type, char *out,
                    size_t room) {
  if (value->kind == WASMTIME_I32) snprintf(out, room, "%d", value->of.i32);
  else if (value->kind == WASMTIME_I64) {
    snprintf(out, room, "%lld", (long long)value->of.i64);
  } else if (value->kind == WASMTIME_F64) {
    written_number(value->of.f64, out, room);
  } else if (value->kind == WASMTIME_F32) {
    // a float as the shortest number that is that float
    float x = value->of.f32;
    double shown_as = x;
    char digits[40];
    for (int k = 1; k < 10 && isfinite(x) && !strcmp(type, "f32"); k++) {
      snprintf(digits, sizeof digits, "%.*e", k - 1, (double)x);
      double shorter = strtod(digits, NULL);
      if ((float)shorter == x) {
        shown_as = shorter;
        break;
      }
    }
    written_number(shown_as, out, room);
  } else if (value->kind == WASMTIME_FUNCREF) {
    snprintf(out, room, wasmtime_funcref_is_null(&value->of.funcref)
             ? "none" : "a reference");
  } else {
    snprintf(out, room, "a reference");
  }
}

// Calls what a statement asked to have run, and says its values, each
// of the type that the compiler said.
static void run(char *types) {
  wasmtime_val_t results[8];
  size_t gave = 0;
  char why[300];
  if (!called("(repl)", "%run", 0, NULL, results, &gave, why, sizeof why)) {
    host_said(STOPPED, why, strlen(why));
    return;
  }
  if (!types[0]) return;
  char line[900] = "";
  size_t k = 0;
  char *left;
  for (char *type = strtok_r(types, " ", &left); type && k < gave;
       type = strtok_r(NULL, " ", &left), k++) {
    char one[120];
    written(&results[k], type, one, sizeof one);
    snprintf(line + strlen(line), sizeof line - strlen(line), "%s%s",
             k ? " " : "", one);
  }
  host_said(VALUE, line, strlen(line));
}

// A line of the compiler's with what it escaped as it was: \n is a new
// line, \t a tab, and any other character after \ is itself.
static void plain(char *text) {
  char *to = text;
  for (char *c = text; *c; c++) {
    if (*c == '\\' && c[1]) {
      c++;
      *to++ = *c == 'n' ? '\n' : *c == 't' ? '\t' : *c;
    } else *to++ = *c;
  }
  *to = 0;
}

// Takes every `gone` out of a text.
static void without(char *text, const char *gone) {
  size_t n = strlen(gone);
  for (char *at; (at = strstr(text, gone));) {
    memmove(at, at + n, strlen(at + n) + 1);
  }
}

// Does what the compiler answered, a line at a time. With a new
// statement, what the session draws has another go.
static void act(char *lines) {
  shown.halted = false;
  char *rest = lines;
  while (rest && *rest) {
    char *line = rest;
    rest = strchr(rest, '\n');
    if (rest) *rest++ = 0;
    if (!line[0]) continue;
    // what, and then two things, between tabs
    char *a = strchr(line, '\t');
    char *b = NULL;
    if (a) {
      *a++ = 0;
      b = strchr(a, '\t');
      if (b) *b++ = 0;
    } else a = "";
    char why[400] = "";
    if (!strcmp(line, "piece")) {
      if (!make(a, b ? b : "", why, sizeof why)) {
        char told_as[460];
        snprintf(told_as, sizeof told_as, "the host: %s", why);
        host_said(MISTAKE, told_as, strlen(told_as));
      }
    } else if (!strcmp(line, "run")) run(a);
    else if (!strcmp(line, "say")) {
      plain(a);
      host_said(SAID, a, strlen(a));
    } else if (!strcmp(line, "shader") && b) {
      // the session's shaders, those that are new or another: the
      // pane's. A frame that the session made before them is not
      // drawn, and the next that is was made by the code that they
      // were written for: one that draws in place of another draws
      // from that frame on (gpu_shaders)
      fresh.is = false;
      size_t size = strlen(b) / 2;
      char *text = malloc(size + 1);
      for (size_t k = 0; k < size; k++) {
        unsigned byte = 0;
        sscanf(b + 2 * k, "%2x", &byte);
        text[k] = (char)byte;
      }
      gpu_shaders("pane", text, size);
      free(text);
    } else if (!strcmp(line, "error")) {
      plain(a);
      without(a, "Exception in schwa: ");
      if (!strncmp(a, "%run: ", 6)) memmove(a, a + 6, strlen(a + 6) + 1);
      host_said(MISTAKE, a, strlen(a));
    }
  }
  host_ran();
}

static void halt_pane(const char *why) {
  shown.halted = true;
  char told_as[360];
  snprintf(told_as, sizeof told_as, "what the session draws: %s", why);
  host_said(STOPPED, told_as, strlen(told_as));
}

// Calls a function of the session's shell. If it stops, the app is told.
// An address from the shell must be a single i32 result.
static bool showing(const char *name, int count, const double *numbers,
                    uint32_t *address) {
  if (shown.halted) return false;
  char why[300];
  wasmtime_val_t results[8];
  size_t gave;
  if (!called("(ggg shell)", name, count, numbers, address ? results : NULL,
              &gave, why, sizeof why)) {
    halt_pane(why);
    return false;
  }
  if (address) {
    if (gave != 1 || results[0].kind != WASMTIME_I32) {
      halt_pane("the shell did not return a memory address");
      return false;
    }
    *address = (uint32_t)results[0].of.i32;
  }
  return true;
}

// Sees to what the app asked, in turn. The app is not in a call of its
// own when this is called: what is done here may call it.
void session_turn(void) {
  while (ntasks) {
    Task task = tasks[0];
    memmove(tasks, tasks + 1, --ntasks * sizeof tasks[0]);
    if (task.what == DO) act(task.text);
    else if (task.what == PANE) {
      // its shell is told the size if that is new, begun if it hasn't
      // been, and has a frame made
      char size[80];
      snprintf(size, sizeof size, "%g %g %g", task.n[0], task.n[1],
               task.n[2]);
      bool goes = true;
      if (strcmp(size, shown.size)) {
        snprintf(shown.size, sizeof shown.size, "%s", size);
        goes = showing("shell-resize", 3, task.n, NULL);
      }
      if (goes && !shown.begun) {
        shown.begun = true;
        goes = showing("shell-init", 0, NULL, NULL);
      }
      if (goes) showing("shell-frame", 1, &task.n[3], NULL);
      shown.asked = false;
    } else if (task.what == READ) {
      // written where its shell has room, as a text is
      double much = (double)task.size;
      uint32_t to;
      if (showing("shell-room", 1, &much, &to)) {
        uint8_t *out = guest_span(session_memory(), to, task.size);
        if (out) {
          memcpy(out, task.bytes, task.size);
          double what[3] = { task.id, task.at, (double)(task.size / 4) };
          showing("shell-read", 3, what, NULL);
        } else halt_pane("the shell returned an invalid memory range");
      }
    } else if (task.what == TIMED) {
      double what[2] = { task.id, task.n[0] };
      showing("shell-timed", 2, what, NULL);
    } else if (task.what == POINT) showing("shell-pointer", 4, task.n, NULL);
    free(task.text);
    free(task.bytes);
  }
}

static Task *asked(int what) {
  if (ntasks == 64) return NULL;
  Task *task = &tasks[ntasks++];
  memset(task, 0, sizeof *task);
  task->what = what;
  return task;
}

// ---- what the app asks (its group "session")

// The app's own store: the session's pieces are made in it.
void session_begin(wasmtime_context_t *in) {
  context = in;
}

// Takes what the compiler answered, and sees to it once the answers
// before it are done.
void session_do(const char *answer) {
  Task *task = asked(DO);
  if (task) task->text = strdup(answer);
}

// Stops what runs, at its next look.
void session_stop(void) {
  if (!running) return;
  stopping = true;
  session_raise(STOP_PRESSED);
}

// Says where the pane is on the screen, in pixels, or that it is not
// shown; and asks the session for a frame of w by h, at so many pixels
// to one, for time t. One frame is asked for at a time.
void session_pane(const float view[4], bool is, double w, double h,
                  double scale, double t) {
  pane.is = is;
  memcpy(pane.view, view, sizeof pane.view);
  if (shown.asked || shown.halted || w < 1 || h < 1) return;
  if (!found("(ggg shell)", 11, "shell-frame", 11)) return;
  Task *task = asked(PANE);
  if (!task) return;
  shown.asked = true;
  task->n[0] = w;
  task->n[1] = h;
  task->n[2] = scale;
  task->n[3] = t;
}

// Tells the session's app of the pointer, at a place in the pane.
void session_point(double what, double x, double y, double button) {
  if (!shown.begun || shown.halted) return;
  Task *task = asked(POINT);
  if (!task) return;
  task->n[0] = what;
  task->n[1] = x;
  task->n[2] = y;
  task->n[3] = button;
}

// Gives the session's app what it asked of the GPU and has come: the
// words of a buffer, or how long a shader's run took.
void session_given(const Given *one) {
  if (!shown.begun || shown.halted) return;
  if (!one->timed && one->size > INT32_MAX) return;
  Task *task = asked(one->timed ? TIMED : READ);
  if (!task) return;
  task->id = one->id;
  task->at = one->at;
  task->n[0] = one->ms;
  if (!one->timed) {
    task->size = one->size;
    task->bytes = malloc(one->size ? one->size : 1);
    if (!task->bytes) {
      ntasks--;
      return;
    }
    memcpy(task->bytes, one->bytes, one->size);
  }
}

// The frame that the session's shell has just made: kept, in bytes of
// its own, until the app's next frame is drawn with it.
void session_fresh(uint32_t shader, const uint8_t *records, uint32_t count,
                   const uint8_t *extras, uint32_t words) {
  if ((uint64_t)count * RECORD_BYTES > SIZE_MAX
      || (uint64_t)words * 4 > SIZE_MAX) {
    host_import_fail("session frame is too large");
    return;
  }
  size_t record_bytes = (size_t)count * RECORD_BYTES;
  size_t extra_bytes = (size_t)words * 4;
  uint8_t *new_records = malloc(record_bytes ? record_bytes : 1);
  uint8_t *new_extras = malloc(extra_bytes ? extra_bytes : 1);
  if (!new_records || !new_extras) {
    free(new_records);
    free(new_extras);
    host_import_fail("could not copy session frame");
    return;
  }
  memcpy(new_records, records, record_bytes);
  memcpy(new_extras, extras, extra_bytes);
  free(fresh.records);
  free(fresh.extras);
  fresh.is = true;
  fresh.shader = shader;
  fresh.count = count;
  fresh.words = words;
  fresh.records = new_records;
  fresh.extras = new_extras;
}

// The pane's layer of the app's frame, if the pane is shown: the
// session's last frame, or only where it is if that frame was drawn
// already. The frame is drawn before this is asked again.
bool session_sheet(Sheet *sheet) {
  if (!pane.is) return false;
  memset(sheet, 0, sizeof *sheet);
  sheet->of = gpu_layer("pane");
  sheet->part = true;
  memcpy(sheet->view, pane.view, sizeof pane.view);
  sheet->coverage = font_drawn(1, &sheet->from, &sheet->rows);
  if (fresh.is) {
    sheet->fresh = true;
    sheet->shader = fresh.shader;
    sheet->records = fresh.records;
    sheet->extras = fresh.extras;
    sheet->count = fresh.count;
    sheet->words = fresh.words;
    fresh.is = false;
  }
  return true;
}

// The app is left, and its session with it.
void session_left(void) {
  for (size_t k = 0; k < nkept; k++) {
    free(kept[k].library);
    free(kept[k].name);
  }
  free(kept);
  kept = NULL;
  nkept = 0;
  for (int k = 0; k < ntasks; k++) {
    free(tasks[k].text);
    free(tasks[k].bytes);
  }
  ntasks = 0;
  forget_memory();
  has_table = has_tag = false;
  running = stopping = stopped = left = false;
  memset(&shown, 0, sizeof shown);
  pane.is = false;
  free(fresh.records);
  free(fresh.extras);
  memset(&fresh, 0, sizeof fresh);
  context = NULL;
}

#endif
