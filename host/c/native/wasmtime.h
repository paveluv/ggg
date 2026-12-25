// host/c/native/wasmtime.h - the part of wasmtime's interface that the
// host in C uses, for a program that has no engine: its module was made
// into C ahead of time, by wabt's wasm2c, and is compiled into the
// program with the host (native.c, and what tools/native.mjs writes of
// the module). The host's own files are built as they are, with this
// header found where wasmtime's would be.
//
// What is here is what window.c and sound.c ask, and no more; it means
// what wasmtime's means. There is one module, the program's own, and
// as many instances of it as are made: the app, its sound side, its
// threads.

#ifndef GGG_NATIVE_WASMTIME_H
#define GGG_NATIVE_WASMTIME_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// The module is in the program: the host asks for what it says of
// itself by wasmtime_module_within, and reads no file. There is no
// compiler here, so no session (gpu.h); there are threads, each an
// instance on a memory that they share. wasm2c as it is released makes
// no C of a thread's waiting for another, nor of its waking one, and
// stops at them: it is taught to by wabt.patch here, and what the two
// do is in native.c.
#define WASMTIME_MODULE_WITHIN 1
#define WASMTIME_FEATURE_THREADS 1

// ---- kinds, names, types

typedef uint8_t wasm_valkind_t;
enum { WASM_I32, WASM_I64, WASM_F32, WASM_F64 };
typedef uint8_t wasm_externkind_t;
enum { WASM_EXTERN_FUNC, WASM_EXTERN_GLOBAL, WASM_EXTERN_TABLE,
       WASM_EXTERN_MEMORY };

typedef struct { size_t size; char *data; } wasm_byte_vec_t;
typedef wasm_byte_vec_t wasm_name_t;
void wasm_byte_vec_delete(wasm_byte_vec_t *of);

typedef struct { wasm_valkind_t kind; } wasm_valtype_t;
typedef struct { size_t size; wasm_valtype_t **data; } wasm_valtype_vec_t;
static inline wasm_valkind_t wasm_valtype_kind(const wasm_valtype_t *of) {
  return of->kind;
}

typedef struct { wasm_valtype_vec_t params, results; } wasm_functype_t;
static inline const wasm_valtype_vec_t *
wasm_functype_params(const wasm_functype_t *of) {
  return &of->params;
}
static inline const wasm_valtype_vec_t *
wasm_functype_results(const wasm_functype_t *of) {
  return &of->results;
}
void wasm_functype_delete(wasm_functype_t *of);

typedef struct { uint32_t first, most; bool shared; } wasm_memorytype_t;
static inline bool wasmtime_memorytype_isshared(const wasm_memorytype_t *of) {
  return of->shared;
}

typedef struct {
  wasm_externkind_t kind;
  wasm_functype_t func;
  wasm_memorytype_t memory;
} wasm_externtype_t;
static inline wasm_externkind_t
wasm_externtype_kind(const wasm_externtype_t *of) {
  return of->kind;
}
static inline const wasm_functype_t *
wasm_externtype_as_functype_const(const wasm_externtype_t *of) {
  return &of->func;
}
static inline const wasm_memorytype_t *
wasm_externtype_as_memorytype_const(const wasm_externtype_t *of) {
  return &of->memory;
}

typedef struct { wasm_name_t module, name; wasm_externtype_t type; }
  wasm_importtype_t;
typedef struct { size_t size; wasm_importtype_t **data; }
  wasm_importtype_vec_t;
static inline const wasm_name_t *
wasm_importtype_module(const wasm_importtype_t *of) {
  return &of->module;
}
static inline const wasm_name_t *
wasm_importtype_name(const wasm_importtype_t *of) {
  return &of->name;
}
static inline const wasm_externtype_t *
wasm_importtype_type(const wasm_importtype_t *of) {
  return &of->type;
}
void wasm_importtype_vec_delete(wasm_importtype_vec_t *of);

typedef struct { wasm_name_t name; } wasm_exporttype_t;
typedef struct { size_t size; wasm_exporttype_t **data; }
  wasm_exporttype_vec_t;
static inline const wasm_name_t *
wasm_exporttype_name(const wasm_exporttype_t *of) {
  return &of->name;
}
void wasm_exporttype_vec_delete(wasm_exporttype_vec_t *of);

// ---- the engine, which is the program itself, and what it is told

typedef struct wasm_config_t wasm_config_t;
typedef struct wasm_engine_t wasm_engine_t;
wasm_config_t *wasm_config_new(void);
wasm_engine_t *wasm_engine_new_with_config(wasm_config_t *config);
static inline void wasm_engine_delete(wasm_engine_t *of) { (void)of; }
static inline void wasmtime_config_wasm_tail_call_set(wasm_config_t *config,
                                                      bool is) {
  (void)config; (void)is;
}
static inline void wasmtime_config_memory_init_cow_set(wasm_config_t *config,
                                                       bool is) {
  (void)config; (void)is;
}

// ---- values, mistakes, traps

typedef uint8_t wasmtime_valkind_t;
#define WASMTIME_I32 0
#define WASMTIME_I64 1
#define WASMTIME_F32 2
#define WASMTIME_F64 3
typedef struct {
  wasmtime_valkind_t kind;
  union { int32_t i32; int64_t i64; float f32; double f64; } of;
} wasmtime_val_t;

typedef struct wasmtime_error wasmtime_error_t;
void wasmtime_error_message(const wasmtime_error_t *error,
                            wasm_byte_vec_t *said);
void wasmtime_error_delete(wasmtime_error_t *error);

typedef struct wasm_trap_t wasm_trap_t;
wasm_trap_t *wasmtime_trap_new(const char *message, size_t length);
void wasm_trap_message(const wasm_trap_t *trap, wasm_byte_vec_t *said);
void wasm_trap_delete(wasm_trap_t *trap);
// Writes after what is in `why` the functions that a trap was in, as the
// program's own table of symbols has them (host/c/frames.h), in one that
// is built with checks; in another, nothing.
void native_trap_functions(const wasm_trap_t *trap, char *why, size_t size);

// ---- the module, a store, and what an instance is given and gives

typedef struct wasmtime_module wasmtime_module_t;
// What the module of a name says of itself, as a module's bytes with no
// code in them: its sections that have names. It is the caller's to
// free. Nothing, if the program's module has another name, which
// wasmtime_module_named says.
uint8_t *wasmtime_module_within(const char *name, size_t *size);
const char *wasmtime_module_named(void);
wasmtime_error_t *wasmtime_module_new(wasm_engine_t *engine,
                                      const uint8_t *bytes, size_t size,
                                      wasmtime_module_t **module);
static inline void wasmtime_module_delete(wasmtime_module_t *of) { (void)of; }
static inline wasmtime_module_t *wasmtime_module_clone(wasmtime_module_t *of) {
  return of;
}
void wasmtime_module_imports(const wasmtime_module_t *module,
                             wasm_importtype_vec_t *out);
void wasmtime_module_exports(const wasmtime_module_t *module,
                             wasm_exporttype_vec_t *out);

typedef struct wasmtime_store wasmtime_store_t;
typedef struct wasmtime_store wasmtime_context_t;
typedef struct wasmtime_caller wasmtime_caller_t;
wasmtime_store_t *wasmtime_store_new(wasm_engine_t *engine, void *data,
                                     void (*gone)(void *));
static inline wasmtime_context_t *wasmtime_store_context(wasmtime_store_t *of) {
  return of;
}
void wasmtime_store_delete(wasmtime_store_t *store);

// A function is the host's own, made of a callback; or what an
// instance exports, by its place among the module's exports.
typedef struct { void *of; uint32_t at; } wasmtime_func_t;
typedef struct { void *of; } wasmtime_memory_t;
typedef struct wasmtime_sharedmemory wasmtime_sharedmemory_t;
typedef struct { void *of; } wasmtime_instance_t;

typedef uint8_t wasmtime_extern_kind_t;
#define WASMTIME_EXTERN_FUNC 0
#define WASMTIME_EXTERN_GLOBAL 1
#define WASMTIME_EXTERN_TABLE 2
#define WASMTIME_EXTERN_MEMORY 3
#define WASMTIME_EXTERN_SHAREDMEMORY 4
typedef struct {
  wasmtime_extern_kind_t kind;
  union {
    wasmtime_func_t func;
    wasmtime_memory_t memory;
    wasmtime_sharedmemory_t *sharedmemory;
  } of;
} wasmtime_extern_t;

typedef wasm_trap_t *(*wasmtime_func_callback_t)(
  void *env, wasmtime_caller_t *caller, const wasmtime_val_t *args,
  size_t nargs, wasmtime_val_t *results, size_t nresults);
void wasmtime_func_new(wasmtime_context_t *context,
                       const wasm_functype_t *type,
                       wasmtime_func_callback_t callback, void *env,
                       void (*gone)(void *), wasmtime_func_t *made);
wasm_functype_t *wasmtime_func_type(const wasmtime_context_t *context,
                                    const wasmtime_func_t *func);
wasmtime_error_t *wasmtime_func_call(wasmtime_context_t *context,
                                     const wasmtime_func_t *func,
                                     const wasmtime_val_t *args, size_t nargs,
                                     wasmtime_val_t *results, size_t nresults,
                                     wasm_trap_t **trap);
bool wasmtime_caller_export_get(wasmtime_caller_t *caller,
                                const char *name, size_t length,
                                wasmtime_extern_t *item);

wasmtime_error_t *wasmtime_memory_new(wasmtime_context_t *context,
                                      const wasm_memorytype_t *of,
                                      wasmtime_memory_t *made);
uint8_t *wasmtime_memory_data(const wasmtime_context_t *context,
                              const wasmtime_memory_t *memory);
size_t wasmtime_memory_data_size(const wasmtime_context_t *context,
                                 const wasmtime_memory_t *memory);
wasmtime_error_t *wasmtime_sharedmemory_new(const wasm_engine_t *engine,
                                            const wasm_memorytype_t *of,
                                            wasmtime_sharedmemory_t **made);
wasmtime_sharedmemory_t *
wasmtime_sharedmemory_clone(const wasmtime_sharedmemory_t *of);
uint8_t *wasmtime_sharedmemory_data(const wasmtime_sharedmemory_t *of);
size_t wasmtime_sharedmemory_data_size(const wasmtime_sharedmemory_t *of);

wasmtime_error_t *wasmtime_instance_new(wasmtime_context_t *context,
                                        const wasmtime_module_t *module,
                                        const wasmtime_extern_t *imports,
                                        size_t nimports,
                                        wasmtime_instance_t *instance,
                                        wasm_trap_t **trap);
bool wasmtime_instance_export_get(wasmtime_context_t *context,
                                  const wasmtime_instance_t *instance,
                                  const char *name, size_t length,
                                  wasmtime_extern_t *item);

// ---- what tools/native.mjs writes of the module, for native.c

// An import or an export: a function, with the kinds of what it takes
// and gives, a letter each (i, I, f, F); or a memory, with its pages.
// A function that is exported is called by `call`, and a memory that is
// exported is had by `memory`: wasm2c's own of it.
typedef struct {
  const char *group, *name;
  wasm_externkind_t kind;
  const char *takes, *gives;
  uint32_t first, most;
  bool shared;
  void (*call)(void *instance, const wasmtime_val_t *a, wasmtime_val_t *r);
  void *(*memory)(void *instance);
} NativeItem;

struct wasmtime_module {
  const char *name;
  const NativeItem *imports, *exports;
  size_t nimports, nexports;
  size_t size;                  // of an instance, in bytes
  // makes an instance, which is handed `given` wherever it imports
  void (*make)(void *instance, void *given);
  const uint8_t *sections;      // the module's bytes, with no code
  size_t sections_size;
};
extern const struct wasmtime_module native_module;

// What the module's code calls for what it imports, by the import's
// number: a function of the host's, or the memory that it was given.
void native_imported(void *given, uint32_t import, const wasmtime_val_t *a,
                     size_t na, wasmtime_val_t *r, size_t nr);
void *native_memory(void *given, uint32_t import);

#endif
