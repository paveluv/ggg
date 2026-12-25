// host/c/native/native.c - what wasmtime.h here declares, done with no
// engine: the program's module is C that wabt's wasm2c made of it, with
// that tool's own code to run it by (wasm-rt). An instance is wasm2c's
// record of one, with what it was given beside it; a call into the
// module is a call of a C function, and a call out of it comes here by
// the import's number, to the function that the host gave for it.
//
// An app's threads are each an instance, on a memory that they share;
// and a thread sleeps on a place in that memory until another wakes it
// (waits.c here), which the tool as it is released has no C for:
// wabt.patch here teaches it, and ./build wasm2c makes it so.
//
// A trap leaves the module's code by a jump to where it was called
// from (wasm-rt's own way), and is a trap as wasmtime has one, with
// what it was in words. The host stops the module by giving back a trap
// from a function of its own: that is jumped out by, the same way. In a
// program that is built with checks, a trap says its functions too, as
// an engine's does; in another, nothing for that is there.

#define _GNU_SOURCE                     // for what frames.h asks
#include <pthread.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "wasm-rt.h"
#include "wasm-rt-exceptions.h"
#include "wasm-rt-impl.h"
#include "wasmtime.h"

// ./build has wasm-rt call ggg_trapped where the module's code traps, if
// it is built with checks: it takes the return addresses, and jumps to
// where the thread called into the module. Otherwise wasm-rt jumps
// there itself, by a place of its own.
#ifdef WASM_RT_TRAP_HANDLER
#include "../frames.h"

static _Thread_local wasm_rt_jmp_buf caught;
static _Thread_local Frames at_trap;

void ggg_trapped(wasm_rt_trap_t code) {
  frames_take(&at_trap);
  WASM_RT_LONGJMP(caught, code);
}

// A trap by a page that nobody may touch comes in the system's signal, on
// a stack of its own, which is to have room to walk the other.
static void room_for_traps(void) {
  static const size_t room = 1 << 16;
  stack_t stack = { .ss_sp = malloc(room), .ss_size = room };
  if (stack.ss_sp) sigaltstack(&stack, NULL);
}

#else
#define caught g_wasm_rt_jmp_buf
#define room_for_traps()
#endif

struct wasmtime_error { char *message; };
struct wasm_trap_t {
  char *message;
#ifdef WASM_RT_TRAP_HANDLER
  Frames frames;
#endif
};

// What is to be freed with a store: each thing, and what frees it.
struct wasmtime_store {
  struct { void *thing; void (*gone)(void *); } *owned;
  size_t count;
};

typedef struct {
  wasmtime_func_callback_t callback;
  void *env;
  void (*gone)(void *);
} Hosted;

typedef struct {
  const wasmtime_module_t *module;
  wasmtime_extern_t *given;     // for each import, in the module's order
  void *code;                   // wasm2c's own of the instance
} Instance;

struct wasmtime_caller { Instance *instance; };

struct wasmtime_sharedmemory { wasm_rt_shared_memory_t memory; };

// ---- words

static char *copied(const char *text, size_t length) {
  char *copy = malloc(length + 1);
  memcpy(copy, text, length);
  copy[length] = 0;
  return copy;
}

static void said_of(const char *text, wasm_byte_vec_t *said) {
  said->size = strlen(text);
  said->data = copied(text, said->size);
}

void wasm_byte_vec_delete(wasm_byte_vec_t *of) {
  free(of->data);
  of->data = NULL;
  of->size = 0;
}

static wasmtime_error_t *mistake(const char *message) {
  wasmtime_error_t *error = malloc(sizeof *error);
  error->message = copied(message, strlen(message));
  return error;
}

void wasmtime_error_message(const wasmtime_error_t *error,
                            wasm_byte_vec_t *said) {
  said_of(error->message, said);
}

void wasmtime_error_delete(wasmtime_error_t *error) {
  free(error->message);
  free(error);
}

wasm_trap_t *wasmtime_trap_new(const char *message, size_t length) {
  wasm_trap_t *trap = calloc(1, sizeof *trap);
  trap->message = copied(message, length);
  return trap;
}

void native_trap_functions(const wasm_trap_t *trap, char *why, size_t size) {
#ifdef WASM_RT_TRAP_HANDLER
  char *said = NULL;
  size_t length = 0, used = strlen(why);
  FILE *to = open_memstream(&said, &length);
  if (!to) return;
  frames_say(&trap->frames, "w2c_app_", to);
  fclose(to);
  // "  in a < b", and a line's end
  if (length > 3) {
    snprintf(why + used, size - used, ", %.*s", (int)length - 3, said + 2);
  }
  free(said);
#else
  (void)trap, (void)why, (void)size;
#endif
}

void wasm_trap_message(const wasm_trap_t *trap, wasm_byte_vec_t *said) {
  said_of(trap->message, said);
}

void wasm_trap_delete(wasm_trap_t *trap) {
  free(trap->message);
  free(trap);
}

// ---- the engine

static struct wasm_config_t { int none; } the_config;
static struct wasm_engine_t { int none; } the_engine;
static _Thread_local bool ready;        // wasm-rt is, in this thread

wasm_config_t *wasm_config_new(void) {
  return &the_config;
}

// A thread that runs the module's code is made ready for it once: the
// first by the tool's own beginning, and the others each by theirs.
static void here(void) {
  if (ready) return;
  if (!wasm_rt_is_initialized()) wasm_rt_init();
  else wasm_rt_init_thread();
  room_for_traps();
  ready = true;
}

wasm_engine_t *wasm_engine_new_with_config(wasm_config_t *config) {
  (void)config;
  here();
  return &the_engine;
}

// ---- types, as the host reads them of the module

static wasm_valtype_t KINDS[4] = {
  { WASM_I32 }, { WASM_I64 }, { WASM_F32 }, { WASM_F64 },
};

static wasm_valkind_t kind_of(char letter) {
  switch (letter) {
    case 'I': return WASM_I64;
    case 'f': return WASM_F32;
    case 'F': return WASM_F64;
    default: return WASM_I32;
  }
}

static void kinds_of(const char *letters, wasm_valtype_vec_t *out) {
  out->size = strlen(letters);
  out->data = calloc(out->size + 1, sizeof *out->data);
  for (size_t k = 0; k < out->size; k++) {
    out->data[k] = &KINDS[kind_of(letters[k])];
  }
}

static void functype_of(const NativeItem *item, wasm_functype_t *out) {
  kinds_of(item->takes ? item->takes : "", &out->params);
  kinds_of(item->gives ? item->gives : "", &out->results);
}

void wasm_functype_delete(wasm_functype_t *of) {
  free(of->params.data);
  free(of->results.data);
  free(of);
}

static void name_of(const char *text, wasm_name_t *out) {
  out->size = strlen(text);
  out->data = (char *)text;
}

void wasmtime_module_imports(const wasmtime_module_t *module,
                             wasm_importtype_vec_t *out) {
  out->size = module->nimports;
  out->data = calloc(out->size + 1, sizeof *out->data);
  for (size_t k = 0; k < out->size; k++) {
    const NativeItem *item = &module->imports[k];
    wasm_importtype_t *one = calloc(1, sizeof *one);
    name_of(item->group, &one->module);
    name_of(item->name, &one->name);
    one->type.kind = item->kind;
    if (item->kind == WASM_EXTERN_FUNC) functype_of(item, &one->type.func);
    one->type.memory.first = item->first;
    one->type.memory.most = item->most;
    one->type.memory.shared = item->shared;
    out->data[k] = one;
  }
}

void wasm_importtype_vec_delete(wasm_importtype_vec_t *of) {
  for (size_t k = 0; k < of->size; k++) {
    free(of->data[k]->type.func.params.data);
    free(of->data[k]->type.func.results.data);
    free(of->data[k]);
  }
  free(of->data);
  of->data = NULL;
  of->size = 0;
}

void wasmtime_module_exports(const wasmtime_module_t *module,
                             wasm_exporttype_vec_t *out) {
  out->size = module->nexports;
  out->data = calloc(out->size + 1, sizeof *out->data);
  for (size_t k = 0; k < out->size; k++) {
    out->data[k] = calloc(1, sizeof *out->data[k]);
    name_of(module->exports[k].name, &out->data[k]->name);
  }
}

void wasm_exporttype_vec_delete(wasm_exporttype_vec_t *of) {
  for (size_t k = 0; k < of->size; k++) free(of->data[k]);
  free(of->data);
  of->data = NULL;
  of->size = 0;
}

// ---- the module

const char *wasmtime_module_named(void) {
  return native_module.name;
}

uint8_t *wasmtime_module_within(const char *name, size_t *size) {
  if (strcmp(name, native_module.name)) return NULL;
  uint8_t *bytes = malloc(native_module.sections_size);
  memcpy(bytes, native_module.sections, native_module.sections_size);
  *size = native_module.sections_size;
  return bytes;
}

wasmtime_error_t *wasmtime_module_new(wasm_engine_t *engine,
                                      const uint8_t *bytes, size_t size,
                                      wasmtime_module_t **module) {
  (void)engine; (void)bytes; (void)size;
  *module = (wasmtime_module_t *)&native_module;
  return NULL;
}

// ---- a store

wasmtime_store_t *wasmtime_store_new(wasm_engine_t *engine, void *data,
                                     void (*gone)(void *)) {
  (void)engine; (void)data; (void)gone;
  return calloc(1, sizeof(wasmtime_store_t));
}

static void owned(wasmtime_store_t *store, void *thing, void (*gone)(void *)) {
  store->owned = realloc(store->owned,
                         (store->count + 1) * sizeof *store->owned);
  store->owned[store->count].thing = thing;
  store->owned[store->count].gone = gone;
  store->count++;
}

void wasmtime_store_delete(wasmtime_store_t *store) {
  for (size_t k = store->count; k > 0; k--) {
    store->owned[k - 1].gone(store->owned[k - 1].thing);
  }
  free(store->owned);
  free(store);
}

// ---- functions, the host's and the module's

static void hosted_gone(void *thing) {
  Hosted *of = thing;
  if (of->gone) of->gone(of->env);
  free(of);
}

void wasmtime_func_new(wasmtime_context_t *context,
                       const wasm_functype_t *type,
                       wasmtime_func_callback_t callback, void *env,
                       void (*gone)(void *), wasmtime_func_t *made) {
  (void)type;
  Hosted *of = calloc(1, sizeof *of);
  of->callback = callback;
  of->env = env;
  of->gone = gone;
  owned(context, of, hosted_gone);
  made->of = of;
  made->at = UINT32_MAX;
}

wasm_functype_t *wasmtime_func_type(const wasmtime_context_t *context,
                                    const wasmtime_func_t *func) {
  (void)context;
  wasm_functype_t *type = calloc(1, sizeof *type);
  if (func->at != UINT32_MAX) {
    const Instance *in = func->of;
    functype_of(&in->module->exports[func->at], type);
  } else {
    kinds_of("", &type->params);
    kinds_of("", &type->results);
  }
  return type;
}

// What the host said as it stopped the module from a function of its
// own, until the jump out of the module's code has landed.
static _Thread_local wasm_trap_t *raised;

static wasm_trap_t *trapped(wasm_rt_trap_t code) {
  wasm_trap_t *trap = raised;
  raised = NULL;
  if (!trap) {
    const char *what = wasm_rt_strerror(code);
    trap = wasmtime_trap_new(what, strlen(what));
  }
#ifdef WASM_RT_TRAP_HANDLER
  trap->frames = at_trap;
#endif
  return trap;
}

void native_imported(void *given, uint32_t import, const wasmtime_val_t *a,
                     size_t na, wasmtime_val_t *r, size_t nr) {
  Instance *in = given;
  const wasmtime_extern_t *item = &in->given[import];
  if (item->kind != WASMTIME_EXTERN_FUNC) return;
  Hosted *of = item->of.func.of;
  wasmtime_caller_t caller = { in };
  wasm_trap_t *trap = of->callback(of->env, &caller, a, na, r, nr);
  if (trap) {
    raised = trap;
    wasm_rt_trap(WASM_RT_TRAP_UNREACHABLE);
  }
}

void *native_memory(void *given, uint32_t import) {
  Instance *in = given;
  const wasmtime_extern_t *item = &in->given[import];
  if (item->kind == WASMTIME_EXTERN_SHAREDMEMORY) {
    return &item->of.sharedmemory->memory;
  }
  return item->of.memory.of;
}

// The module's code is come into from a place that a trap jumps back
// to. A call of the module's that is made within another, from a
// function of the host's that the first called, has a place of its own
// meanwhile, and the first's is as it was once it is back.
#define GUARDED(code, does)                             \
  do {                                                  \
    wasm_rt_jmp_buf outer = caught;                     \
    WASM_RT_SAVE_STACK_DEPTH();                         \
    wasm_rt_set_unwind_target(&caught);                 \
    code = WASM_RT_SETJMP(caught);                      \
    if (code == WASM_RT_TRAP_NONE) { does; }            \
    caught = outer;                                     \
  } while (0)

wasmtime_error_t *wasmtime_func_call(wasmtime_context_t *context,
                                     const wasmtime_func_t *func,
                                     const wasmtime_val_t *args, size_t nargs,
                                     wasmtime_val_t *results, size_t nresults,
                                     wasm_trap_t **trap) {
  (void)context;
  if (func->at == UINT32_MAX) {
    Hosted *of = func->of;
    *trap = of->callback(of->env, NULL, args, nargs, results, nresults);
    return NULL;
  }
  Instance *in = func->of;
  const NativeItem *item = &in->module->exports[func->at];
  if (nargs != strlen(item->takes) || nresults != strlen(item->gives)) {
    return mistake("the app called an export with another signature");
  }
  for (size_t k = 0; k < nargs; k++) {
    // The shim uses the same kind numbers in valtypes and values.
    if (args[k].kind != kind_of(item->takes[k])) {
      return mistake("the app called an export with another signature");
    }
  }
  here();
  volatile wasm_rt_trap_t code = WASM_RT_TRAP_NONE;
  GUARDED(code, item->call(in->code, args, results));
  if (code != WASM_RT_TRAP_NONE) *trap = trapped(code);
  return NULL;
}

// ---- memories

static void memory_gone(void *thing) {
  wasm_rt_free_memory(thing);
  free(thing);
}

wasmtime_error_t *wasmtime_memory_new(wasmtime_context_t *context,
                                      const wasm_memorytype_t *of,
                                      wasmtime_memory_t *made) {
  wasm_rt_memory_t *memory = calloc(1, sizeof *memory);
  wasm_rt_allocate_memory(memory, of->first, of->most ? of->most : 65536,
                          false, 65536);
  owned(context, memory, memory_gone);
  made->of = memory;
  return NULL;
}

uint8_t *wasmtime_memory_data(const wasmtime_context_t *context,
                              const wasmtime_memory_t *memory) {
  (void)context;
  return memory->of ? ((wasm_rt_memory_t *)memory->of)->data : NULL;
}

size_t wasmtime_memory_data_size(const wasmtime_context_t *context,
                                 const wasmtime_memory_t *memory) {
  (void)context;
  return memory->of ? ((wasm_rt_memory_t *)memory->of)->size : 0;
}

// A memory that threads share is theirs for as long as the program
// runs: nothing counts who has it.
wasmtime_error_t *wasmtime_sharedmemory_new(const wasm_engine_t *engine,
                                            const wasm_memorytype_t *of,
                                            wasmtime_sharedmemory_t **made) {
  (void)engine;
  wasmtime_sharedmemory_t *shared = calloc(1, sizeof *shared);
  wasm_rt_allocate_memory_shared(&shared->memory, of->first,
                                 of->most ? of->most : 65536, false, 65536);
  *made = shared;
  return NULL;
}

wasmtime_sharedmemory_t *
wasmtime_sharedmemory_clone(const wasmtime_sharedmemory_t *of) {
  return (wasmtime_sharedmemory_t *)of;
}

uint8_t *wasmtime_sharedmemory_data(const wasmtime_sharedmemory_t *of) {
  return (uint8_t *)of->memory.data;
}

size_t wasmtime_sharedmemory_data_size(const wasmtime_sharedmemory_t *of) {
  // Use wasm2c's growth lock when reading the current shared size.
  wasm_rt_shared_memory_t *memory = (wasm_rt_shared_memory_t *)&of->memory;
#if WASM_RT_USE_CRITICALSECTION
  EnterCriticalSection(&memory->mem_lock);
  size_t size = memory->size;
  LeaveCriticalSection(&memory->mem_lock);
#else
  if (pthread_mutex_lock(&memory->mem_lock) != 0) abort();
  size_t size = memory->size;
  if (pthread_mutex_unlock(&memory->mem_lock) != 0) abort();
#endif
  return size;
}

// ---- instances

static void instance_gone(void *thing) {
  Instance *in = thing;
  free(in->code);
  free(in->given);
  free(in);
}

wasmtime_error_t *wasmtime_instance_new(wasmtime_context_t *context,
                                        const wasmtime_module_t *module,
                                        const wasmtime_extern_t *imports,
                                        size_t nimports,
                                        wasmtime_instance_t *instance,
                                        wasm_trap_t **trap) {
  if (nimports != module->nimports) {
    return mistake("it is given another number of things than it imports");
  }
  Instance *in = calloc(1, sizeof *in);
  in->module = module;
  in->given = calloc(nimports + 1, sizeof *in->given);
  memcpy(in->given, imports, nimports * sizeof *imports);
  // a vector in it is to be at a multiple of sixteen
  size_t size = (module->size + 63) & ~(size_t)63;
  in->code = aligned_alloc(64, size);
  memset(in->code, 0, size);
  owned(context, in, instance_gone);
  here();
  volatile wasm_rt_trap_t code = WASM_RT_TRAP_NONE;
  GUARDED(code, module->make(in->code, in));
  if (code != WASM_RT_TRAP_NONE) {
    *trap = trapped(code);
    return NULL;
  }
  instance->of = in;
  return NULL;
}

bool wasmtime_instance_export_get(wasmtime_context_t *context,
                                  const wasmtime_instance_t *instance,
                                  const char *name, size_t length,
                                  wasmtime_extern_t *item) {
  (void)context;
  Instance *in = instance->of;
  if (!in) return false;
  for (size_t k = 0; k < in->module->nexports; k++) {
    const NativeItem *one = &in->module->exports[k];
    if (strlen(one->name) != length || memcmp(one->name, name, length)) {
      continue;
    }
    if (one->kind == WASM_EXTERN_FUNC) {
      item->kind = WASMTIME_EXTERN_FUNC;
      item->of.func.of = in;
      item->of.func.at = (uint32_t)k;
      return true;
    }
    if (one->kind == WASM_EXTERN_MEMORY && !one->shared) {
      item->kind = WASMTIME_EXTERN_MEMORY;
      item->of.memory.of = one->memory(in->code);
      return true;
    }
    return false;
  }
  return false;
}

bool wasmtime_caller_export_get(wasmtime_caller_t *caller,
                                const char *name, size_t length,
                                wasmtime_extern_t *item) {
  wasmtime_instance_t instance = { .of = caller->instance };
  return wasmtime_instance_export_get(NULL, &instance, name, length, item);
}
