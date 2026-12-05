// host/c/host.h - what the files of the host in C ask of one another,
// but for the GPU's own (gpu.h): a module's fonts (font.c) and what is
// heard of it (sound.c).

#ifndef GGG_HOST_H
#define GGG_HOST_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <wasmtime.h>

// The glyphs of a module's fonts are on a sheet of so many pixels each
// way, and a record of a frame is so many bytes (ggg/gfx.schwa).
#define ATLAS_SIZE 2048
#define RECORD_BYTES 32

// A function of the host's that a module imports, by its group and its
// name: it is given what the module passed, and says what it returns.
typedef void Host(const wasmtime_val_t *a, wasmtime_val_t *r);
typedef struct { const char *group, *name; Host *does; } Hosted;

// The engine may be one that only runs what was compiled ahead of time:
// wasmtime built with no compiler in it, a twenty-fifth of the size,
// whose header says so, and which this code is then built another way
// by. Such a program compiles nothing as it runs, so it has no session
// (session.c); and the library that there is of it has no threads, so
// no memory that threads share.
#ifdef WASMTIME_FEATURE_THREADS
typedef wasmtime_sharedmemory_t Shared;
#else
typedef void Shared;
#endif

// An instance of a module, in a store of its own, and its memory.
typedef struct {
  wasmtime_store_t *store;
  wasmtime_context_t *context;
  wasmtime_instance_t instance;
  wasmtime_memory_t memory;
  Shared *shared;
} Made;

// window.c
bool host_made(wasmtime_module_t *module, const Hosted *hosts, size_t nhosts,
               Shared *shared, Made *made, const char *name);
uint8_t *host_memory(Made *made);
wasm_engine_t *host_engine(void);
const uint8_t *host_section(const uint8_t *bytes, size_t size,
                            const char *name, size_t *length);
void host_function(wasmtime_context_t *context, const wasm_functype_t *does,
                   const wasm_name_t *group, const wasm_name_t *what,
                   int whose, const Hosted *first, size_t nfirst,
                   wasmtime_func_t *made);
void host_said(int kind, const char *text, size_t length);
void host_ran(void);

// sound.c
void sound_begin(wasmtime_module_t *module, bool mute);
void sound_say(const uint8_t *records, uint32_t bytes);
void sound_turn(void);
void sound_hide(bool is);
bool sound_told(uint64_t *frames, float *loudest);
void sound_end(void);

void font_reset(int which);
void font_load(int which, const char *family, float px, int weight,
               float *out);
const uint8_t *font_drawn(int which, uint32_t *from, uint32_t *rows);

#endif
