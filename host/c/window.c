// host/c/window.c - the host in C for a module of the stack: a program of
// the machine's own, with no JavaScript in it, that runs a module in a
// window:
//   out/ggg [app] [--size WxH] [--scale N] [--fullscreen] [--mute]
// `app` is the name of a built module, out of out/, or the path of one;
// the directory of them if none is named.
//
// wasmtime runs the module; SDL has the window, the keys, the mouse and
// the sound device; a library that is WebGPU, Dawn, has the GPU, and
// takes the module's shaders as they are, in WGSL (gpu-webgpu.c); FreeType
// draws the glyphs (font.c). This file gives the module what
// ggg/host.schwa names and calls what ggg/shell.schwa exports, as the
// host in JavaScript does (host/js/ggg.js); a function that it has none
// of does nothing and returns 0.
//
// A module that is a program (ggg/program.schwa: it has a "main", and
// makes no frames) is run here too, with no window: its main is called
// once, and what it returns is the status, as tools/run.mjs has it. It
// has the GPU, to compute with, which is what it is run here for.
//
// An app that is interruptible, as the console is, runs in a thread of
// its own, which has the GPU too; the window's thread then only tells
// it what the keys and the mouse do, and can stop what it runs. Such an
// app may have a session in it, whose host is session.c.
//
// For a test: --hidden never shows the window; --do STEPS does things
// with the keys and the mouse, as SDL would tell them (move:X:Y,
// click:X:Y, right:X:Y, key:NAME, up:NAME, again:NAME for a key's
// repeat, held:NAME for a key down that no keyboard has down,
// type:TEXT, wheel:DY,
// wait:MS, resize:W:H, back; and mouse:DX:DY, the mouse gone so far
// with the pointer where it was, as one that is held for an app is
// told); --ms N lets the app run so long first;
// --turn MS says how long the screen takes to turn, in thousandths of a
// second, in place of the screen's own word;
// --shot FILE.png then writes the frame as a picture, --pixel X:Y says
// the color of a place in it, and the program ends, saying what it
// counted. --frames N ends it after the app's Nth frame, and the picture
// is of that one; --fps R has a clock that goes a second in R frames,
// however long a frame takes to make; and --record FOLDER writes each
// frame as a picture, from the one at --start S seconds.

#include <math.h>
#include <png.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <SDL3/SDL.h>
#include <wasmtime.h>
#include "files.h"
#include "folder.h"
#include "gpu.h"
#include "host.h"
#include "net.h"

// ---- the app: a module, and its instance

static wasm_engine_t *engine;
static SDL_Window *window;
static float zoom = 1;          // SDL's units to one of the app's

typedef struct {
  Made made;                    // its instance, and the memory it has
  wasmtime_store_t *store;
  wasmtime_context_t *context;
  wasmtime_module_t *module;
  wasmtime_instance_t instance;
  char name[200];
  char stopped[WHY_MOST];       // why it stopped, if it has
  bool drew;                    // the frame being made was drawn
  char *offered;                // what a copy takes
  uint8_t *bytes;               // the module's, until it is begun
  size_t size;
} App;

static App app;
static bool programmed;         // it is a program, and there is no window

// Whose code is calling the host: the app's, 0, or that of the session
// which the app has, 1 (session.c). A session has a memory, a layer of
// the frame and glyphs of its own.
static _Thread_local int side;

typedef struct {
  Made *made;
  wasmtime_caller_t *caller;
  const char *failure;
} ImportCall;

static _Thread_local ImportCall *active_import;

uint8_t *guest_span(GuestMemory memory, uint64_t at, uint64_t bytes) {
  if (!memory.data || at > memory.size || bytes > memory.size - at) {
    return NULL;
  }
  return memory.data + (size_t)at;
}

int32_t *guest_word(GuestMemory memory, const uint8_t *digits, size_t length) {
  if (!length || length > 10) return NULL;
  uint64_t at = 0;
  for (size_t k = 0; k < length; k++) {
    if (digits[k] < '0' || digits[k] > '9') return NULL;
    at = at * 10 + (digits[k] - '0');
  }
  if (at > UINT32_MAX || at % _Alignof(int32_t)) return NULL;
  return (int32_t *)guest_span(memory, at, sizeof(int32_t));
}

static GuestMemory unshared_memory(wasmtime_context_t *context,
                                   const wasmtime_memory_t *memory) {
  return (GuestMemory){ wasmtime_memory_data(context, memory),
                        wasmtime_memory_data_size(context, memory) };
}

static GuestMemory import_memory(void) {
  Made *made = active_import->made;
  if (!made) return session_memory();
  // Instantiation can call imports before the instance's memory export
  // has been recorded in Made. Ask the actual caller for that memory.
  wasmtime_extern_t item;
  if (active_import->caller &&
      wasmtime_caller_export_get(active_import->caller, "memory", 6, &item)) {
    if (item.kind == WASMTIME_EXTERN_MEMORY) {
      return unshared_memory(made->context, &item.of.memory);
    }
#if defined(WASMTIME_FEATURE_THREADS) && !defined(WASMTIME_MODULE_WITHIN)
    if (item.kind == WASMTIME_EXTERN_SHAREDMEMORY) {
      GuestMemory memory = {
        wasmtime_sharedmemory_data(item.of.sharedmemory),
        wasmtime_sharedmemory_data_size(item.of.sharedmemory)
      };
      wasmtime_extern_delete(&item);
      return memory;
    }
#endif
  }
  return host_memory(made);
}

static uint8_t *import_span(GuestMemory memory, uint64_t at, uint64_t bytes) {
  uint8_t *data = guest_span(memory, at, bytes);
  if (!data) host_import_fail("guest memory access out of bounds");
  return data;
}

void host_import_fail(const char *reason) {
  active_import->failure = reason;
}

uint8_t *host_import_span(uint64_t at, uint64_t bytes) {
  return import_span(import_memory(), at, bytes);
}

const uint8_t *host_import_string(uint32_t at, uint32_t *length) {
  GuestMemory memory = import_memory();
  const uint8_t *header = import_span(memory, at, sizeof *length);
  if (!header) return NULL;
  memcpy(length, header, sizeof *length);
  return import_span(memory, (uint64_t)at + sizeof *length, *length);
}

// An app that is interruptible runs in a thread of its own, where it
// can be long at a thing while the window goes on, and be stopped. That
// thread has the app's instance and all of the GPU; the window's has
// the keys and the mouse, and sends it what happens: each a call of
// what the app exports, with its numbers, and a text if one is given
// first.
typedef struct {
  char name[16];
  int count;
  double numbers[6];
  char *text;
  size_t length;
  Uint64 stamp;                 // when what it tells of happened, if it
                                // is a key, the mouse, the wheel
} Sent;
static bool apart;
static SDL_Thread *apart_thread;
static SDL_ThreadID apart_id;
static SDL_Mutex *sending;
static Sent sent[256];
static int nsent;
static bool apart_over;         // the thread is to end
static int cursor;              // 1 to show the pointer, 2 to hide it,
                                // 3 to hold it for the app
// A pointer that is held is not seen and does not stop at the window's
// edge: SDL says how far the mouse went, and where the pointer is told
// to be goes on from where it was held, by that.
static bool holding;
static bool unseen;             // for a test: the mouse is left alone
static float at_x, at_y;        // where the pointer is, as the app is told
static bool retitle;            // the window's title is to say more
// GGG_TRACE=FILE writes there how long each key took: from the
// keyboard to the window, as SDL stamps it; from there to the app; and
// until the frame that was drawn next had been given to the screen;
// and of each frame that the GPU saw on the screen, how long what it
// answered took to be seen, and how the frames are timed to it.
static FILE *trace;
static Uint64 told_at;          // when the app was last told of a key
static Uint64 moves, moves_late;  // the mouse's, since they were said

#ifdef WASMTIME_FEATURE_THREADS
static const Hosted *const THREAD_HOSTS;
static const size_t THREAD_HOSTS_COUNT;
#endif

// A string in the module's memory: its length, then its UTF-8. The
// bytes are copied out, and are the caller's to free.
static char *string(uint32_t at) {
  uint32_t length;
  const uint8_t *bytes = host_import_string(at, &length);
  if (!bytes) return NULL;
  if ((uint64_t)length + 1 > SIZE_MAX) {
    host_import_fail("guest string is too large");
    return NULL;
  }
  char *text = malloc((size_t)length + 1);
  if (!text) {
    host_import_fail("could not allocate guest string");
    return NULL;
  }
  memcpy(text, bytes, length);
  text[length] = 0;
  return text;
}

// The app has stopped: nothing of it is called from here on.
static void stop(const char *reason) {
  if (app.stopped[0]) return;
  snprintf(app.stopped, sizeof app.stopped, "%s", reason);
  fprintf(stderr, "ggg: the app stopped: %s\n", reason);
  // whoever has the window says so, on its title
  retitle = true;
}

static bool calling;            // the app's thread is in a call of the app's
static bool turning;            // or sees to what the app asked its session

// Writes after what is in `why` which of the module's functions a trap
// was in, or the call of a function of the host's that failed, the
// innermost first, by the names that the module has for them, a function
// that called itself once: as many as there is room for, and twelve at
// most, as Node says them.
static void functions_of(const wasm_trap_t *trap,
                         const wasmtime_error_t *error, char *why,
                         size_t size) {
#ifdef WASMTIME_MODULE_WITHIN
  // there what a function of the host's refuses is a trap too
  if (trap) native_trap_functions(trap, why, size);
  (void)error;
#else
  wasm_frame_vec_t frames = { 0 };
  const wasm_name_t *last = NULL;
  int count = 0;
  if (trap) wasm_trap_trace(trap, &frames);
  else wasmtime_error_wasm_trace(error, &frames);
  for (size_t k = 0; k < frames.size && count < 12; k++) {
    const wasm_name_t *name = wasmtime_frame_func_name(frames.data[k]);
    size_t used = strlen(why);
    if (!name || (last && last->size == name->size
                  && !memcmp(last->data, name->data, name->size))) continue;
    if (used + name->size + 6 > size) break;
    snprintf(why + used, size - used, "%s%.*s", count ? " < " : ", in ",
             (int)name->size, name->data);
    last = name;
    count++;
  }
  wasm_frame_vec_delete(&frames);
#endif
}

// Writes why a call of a module's stopped, in a line: what a trap says,
// as a read outside the memory does, or what the host said where it
// refused the app something. Wasmtime says where the call was first, and
// then, after "Caused by:", why; what the module threw itself and nothing
// in it caught has no more to say than its first line.
static void cause_of(wasm_trap_t *trap, wasmtime_error_t *error, char *why,
                     size_t size) {
  static const char by[] = "\nCaused by:\n";
  wasm_byte_vec_t said = { 0 };
  if (trap) wasm_trap_message(trap, &said);
  else wasmtime_error_message(error, &said);
  // the cause, or all that was said, to the end of its line
  const char *from = said.data, *end = said.data + said.size;
  for (const char *at = from; at + sizeof by - 1 <= end; at++) {
    if (!memcmp(at, by, sizeof by - 1)) {
      from = at + sizeof by - 1;
      while (from < end && *from == ' ') from++;
      break;
    }
  }
  const char *to = from;
  while (to < end && *to && *to != '\n') to++;
  snprintf(why, size, "%.*s", (int)(to - from), from);
  wasm_byte_vec_delete(&said);
}

// The same, with the functions that it was in. A module that checks
// itself stops in a function that is named for the mistake.
void host_why(wasm_trap_t *trap, wasmtime_error_t *error, char *why,
              size_t size) {
  cause_of(trap, error, why, size);
  functions_of(trap, error, why, size);
}

// Says why a program stopped, as tools/run.mjs does: a line after its
// name, and one of the functions. Returns the status that it ends with.
static int program_stopped(wasm_trap_t *trap, wasmtime_error_t *error) {
  char why[WHY_MOST], in[WHY_MOST] = "";
  cause_of(trap, error, why, sizeof why);
  functions_of(trap, error, in, sizeof in);
  fflush(stdout);
  fprintf(stderr, "%s: %s\n", app.name, why);
  if (in[0]) fprintf(stderr, "  %s\n", in + 2);   // ", in ..." as it is
  return 70;
}

// Calls what the app exports by a name, if it does, with numbers that
// are made what the function takes, in the thread that has the app.
// Returns whether it was called and came back; if it stops here, that
// is said. Once the app has returned, what it asked of its session is
// seen to.
static bool called(const char *name, int count, const double *numbers) {
  if (app.stopped[0] || !app.store) return false;
  wasmtime_extern_t item;
  if (!wasmtime_instance_export_get(app.context, &app.instance, name,
                                    strlen(name), &item)
      || item.kind != WASMTIME_EXTERN_FUNC) return false;
  wasm_functype_t *type = wasmtime_func_type(app.context, &item.of.func);
  const wasm_valtype_vec_t *takes = wasm_functype_params(type);
  wasmtime_val_t args[8], results[4];
  for (size_t k = 0; k < takes->size && k < 8; k++) {
    double number = (int)k < count ? numbers[k] : 0;
    wasm_valkind_t kind = wasm_valtype_kind(takes->data[k]);
    if (kind == WASM_F64) {
      args[k].kind = WASMTIME_F64;
      args[k].of.f64 = number;
    } else if (kind == WASM_F32) {
      args[k].kind = WASMTIME_F32;
      args[k].of.f32 = (float)number;
    } else if (kind == WASM_I64) {
      args[k].kind = WASMTIME_I64;
      args[k].of.i64 = (int64_t)number;
    } else {
      args[k].kind = WASMTIME_I32;
      args[k].of.i32 = (int32_t)(int64_t)number;
    }
  }
  size_t gives = wasm_functype_results(type)->size;
  size_t wants = takes->size;
  wasm_functype_delete(type);
  wasm_trap_t *trap = NULL;
  bool nested = calling;
  int whose = side;
  calling = true;
  side = 0;
  wasmtime_error_t *error = wasmtime_func_call(
    app.context, &item.of.func, args, wants < 8 ? wants : 8, results,
    gives < 4 ? gives : 4, &trap);
  side = whose;
  calling = nested;
  if (error || trap) {
    char why[WHY_MOST];
    host_why(trap, error, why, sizeof why);
    stop(why);
    if (trap) wasm_trap_delete(trap);
    if (error) wasmtime_error_delete(error);
    return false;
  }
  if (apart && !calling && !turning) {
    turning = true;
    session_turn();
    turning = false;
  }
  return true;
}

// Sends the app's thread a call, from the window's; with a text to give
// the app first, if there is one. One that the app has no time for is
// dropped: where the pointer is, if the thread is long at something.
// ---- how long what happens takes to be seen
//
// Each thing that happens that the app is told of, a key down or up,
// the mouse, the wheel, a paste, is timed from when it happened, as SDL
// stamps it: to when the frame that the app drew next was given to the
// screen, which this host always knows; and to when that frame was on
// the screen, where the GPU says (gpu_shown). The app asks for the mean
// of each since it last asked ("host" "latency"), and a test is told
// the mean of all of them.
typedef struct { double sum; uint64_t count; } Mean;
static Mean lately[2], all_told[2];     // to the present, to the screen
static _Thread_local Uint64 stamping;   // when what is being told happened
static uint64_t owing;                  // told of, and in no frame yet;
static double owing_at;                 // when they were, all told, in ms
static struct { uint32_t frame; uint64_t count; double at; } owed[8];
static int nowed;                       // those of frames not yet seen

static void told(Uint64 stamp) {
  owing++;
  owing_at += stamp / 1e6;
}

static void timed(int to, uint64_t count, double at, double now) {
  double sum = (double)count * now - at;
  lately[to].sum += sum;
  lately[to].count += count;
  all_told[to].sum += sum;
  all_told[to].count += count;
}

// The frame of that number was given to the screen: it answers what
// the app was told of before it.
static void answered(uint32_t frame) {
  if (!owing) return;
  timed(0, owing, owing_at, SDL_GetTicksNS() / 1e6);
  if (nowed == 8) memmove(owed, owed + 1, --nowed * sizeof owed[0]);
  owed[nowed].frame = frame;
  owed[nowed].count = owing;
  owed[nowed++].at = owing_at;
  owing = 0;
  owing_at = 0;
}

// The frame of that number was on the screen at `at`, by SDL's clock;
// those before it that were not said to be never will be.
static void saw(uint32_t frame, uint64_t at) {
  int k = 0;
  while (k < nowed && owed[k].frame < frame) k++;
  if (k < nowed && owed[k].frame == frame) {
    double was = owed[k].at / (double)owed[k].count;
    timed(1, owed[k].count, owed[k].at, at / 1e6);
    if (trace) {
      fprintf(trace, "%9.1f frame %u on the screen, %.1f ms after what "
              "it answered (%llu things), at the mean\n", at / 1e6, frame,
              at / 1e6 - was, (unsigned long long)owed[k].count);
    }
    k++;
  }
  nowed -= k;
  memmove(owed, owed + k, nowed * sizeof owed[0]);
}

static bool send_apart(const char *name, int count, const double *numbers,
                       char *text, size_t length, Uint64 stamp) {
  SDL_LockMutex(sending);
  bool room = nsent < 256 && !(nsent > 200 && !strcmp(name, "pointer")
                               && numbers[0] == 0);
  if (room) {
    Sent *one = &sent[nsent++];
    memset(one, 0, sizeof *one);
    snprintf(one->name, sizeof one->name, "%s", name);
    one->count = count;
    memcpy(one->numbers, numbers, sizeof(double) * (count < 6 ? count : 6));
    one->text = text;
    one->length = length;
    one->stamp = stamp;
  } else free(text);
  SDL_UnlockMutex(sending);
  return room;
}

static char *giving;            // a text for the app's thread, to go
static size_t giving_length;    // with the call that is sent next

static bool call(const char *name, int count, ...) {
  double numbers[8];
  va_list given;
  va_start(given, count);
  for (int k = 0; k < count && k < 8; k++) numbers[k] = va_arg(given, double);
  va_end(given);
  Uint64 stamp = stamping;
  if (apart && SDL_GetCurrentThreadID() != apart_id) {
    char *text = giving;
    giving = NULL;
    return send_apart(name, count, numbers, text, giving_length, stamp);
  }
  bool done = called(name, count, numbers);
  if (stamp) told(stamp);
  return done;
}

// Gives the app a text: writes it where the module has room for it.
static bool give(const char *text, size_t length) {
  if (app.stopped[0] || !app.store) return false;
  if (length > INT32_MAX) {
    stop("it was given too much text");
    return false;
  }
  if (apart && SDL_GetCurrentThreadID() != apart_id) {
    // it goes with the call that is sent next
    free(giving);
    giving = malloc(length + 1);
    if (!giving) {
      stop("could not copy text for it");
      return false;
    }
    memcpy(giving, text, length);
    giving_length = length;
    return true;
  }
  wasmtime_extern_t item;
  if (!wasmtime_instance_export_get(app.context, &app.instance, "room", 4,
                                    &item)
      || item.kind != WASMTIME_EXTERN_FUNC) return false;
  wasmtime_val_t arg, result = { .kind = UINT8_MAX };
  arg.kind = WASMTIME_I32;
  arg.of.i32 = (int32_t)length;
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error = wasmtime_func_call(
    app.context, &item.of.func, &arg, 1, &result, 1, &trap);
  if (error || trap) {
    if (error) wasmtime_error_delete(error);
    if (trap) wasm_trap_delete(trap);
    stop("it had no room for a text");
    return false;
  }
  // the room first: the module's memory may grow to give it
  uint8_t *to = result.kind == WASMTIME_I32
    ? guest_span(host_memory(&app.made), (uint32_t)result.of.i32, length)
    : NULL;
  if (!to) {
    stop("it gave an invalid range for text");
    return false;
  }
  memcpy(to, text, length);
  return true;
}

// ---- what the module is given (ggg/host.schwa, ggg/gpu.schwa)

#define I(k) (a[k].of.i32)
#define U(k) ((uint32_t)a[k].of.i32)
#define F(k) (a[k].of.f32)
#define GIVES_I32(v) (r[0].kind = WASMTIME_I32, r[0].of.i32 = (int32_t)(v))
#define GIVES_F64(v) (r[0].kind = WASMTIME_F64, r[0].of.f64 = (v))
#define GIVES_F32(v) (r[0].kind = WASMTIME_F32, r[0].of.f32 = (float)(v))

static void host_log(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  char *text = string(U(0));
  if (!text) return;
  printf("%s\n", text);
  fflush(stdout);
  free(text);
}

// The time, in milliseconds since 1970: the system's clock when the
// host began, and how long since by a clock that is never set, as
// performance.timeOrigin + performance.now() is in a browser. So the
// time between two is what passed, whatever the system's clock was set
// to meanwhile.
static double now_origin;

// The time by a clock of the frames' own (--fps): in milliseconds since
// the app began, and the same all through a frame. It begins at the
// same moment each time, the first of the year 2000, so that an app
// that asks what day it is draws the same.
static double by_fps;           // frames to a second of it, or 0
static volatile double by_ms;

static double test_ms(void) {
  return by_fps > 0 ? by_ms : (double)SDL_GetTicksNS() / 1e6;
}

static double now_since(void) {
  struct timespec now;
  clock_gettime(CLOCK_MONOTONIC, &now);
  return now.tv_sec * 1000.0 + now.tv_nsec / 1e6;
}

static void now_begin(void) {
  struct timespec wall;
  clock_gettime(CLOCK_REALTIME, &wall);
  now_origin = wall.tv_sec * 1000.0 + wall.tv_nsec / 1e6 - now_since();
}

static void host_now(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)a;
  GIVES_F64(by_fps > 0 ? 946684800000.0 + by_ms : now_origin + now_since());
}

// How long what the app was told of took since it last asked, at the
// mean, in milliseconds: to the screen's having the frame drawn after
// it (0), or to that frame's being on the screen (1). 0 where nothing
// was so since.
static void host_latency(const wasmtime_val_t *a, wasmtime_val_t *r) {
  Mean *of = &lately[I(0) ? 1 : 0];
  // by a clock of the frames' own nothing takes any time that is known
  GIVES_F64(of->count && !(by_fps > 0) ? of->sum / (double)of->count : 0);
  *of = (Mean){ 0 };
}

// What a module that is interruptible asks when the word it looks at
// was raised, with the bits that were: bit 1 is to stop, and the rest
// is nothing to this host.
static void host_attention(const wasmtime_val_t *a, wasmtime_val_t *r) {
  GIVES_I32(I(0) & 1);
}

// The app to leave for, once the one that asked has returned from
// where it asked; and the apps that were left, to go back to.
static char next[200];
static char before[32][200];
static int nbefore;

static void host_open(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  char *name = string(U(0));
  if (!name) return;
  snprintf(next, sizeof next, "%s", name);
  if (nbefore < 32) snprintf(before[nbefore++], 200, "%s", app.name);
  free(name);
}

// the pointer is the window's thread's to show, hide or hold
static void host_pointer(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  cursor = I(0) == 2 ? 3 : I(0) ? 1 : 2;
}

static void gpu_shading_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)a;
  GIVES_I32(gpu_shading());
}

// A frame. The app's is drawn: its records, and over them the pane, if
// the app has a session that draws, with the session's last frame. A
// session's is kept until then.
static void gpu_submit_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  if (programmed) return;
  GuestMemory memory = import_memory();
  const uint8_t *records =
      import_span(memory, U(1), (uint64_t)U(2) * RECORD_BYTES);
  const uint8_t *extras = import_span(memory, U(3), (uint64_t)U(4) * 4);
  if (!records || !extras) return;
  if (side) {
    session_fresh(U(0), records, U(2), extras, U(4));
    return;
  }
  Sheet sheets[2];
  memset(sheets, 0, sizeof sheets);
  sheets[0].of = gpu_layer("app");
  sheets[0].shader = U(0);
  sheets[0].records = records;
  sheets[0].count = U(2);
  sheets[0].extras = extras;
  sheets[0].words = U(4);
  sheets[0].fresh = true;
  sheets[0].coverage = font_drawn(0, &sheets[0].from, &sheets[0].rows);
  int count = apart && session_sheet(&sheets[1]) ? 2 : 1;
  if (gpu_sheets(sheets, count, U(5))) app.drew = true;
}

static void gpu_most(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)a;
  GIVES_I32(gpu_most_words());
}

// How long the last frame took to make, in thousandths of a second; and
// -1, not known, by a clock of the frames' own: what an app draws by it
// is then the same each time.
static void gpu_took_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)a;
  GIVES_F32(by_fps > 0 ? -1 : gpu_took);
}

static void gpu_frame_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  gpu_framing.samples = I(0) >= 4 ? 4 : 1;
  gpu_framing.depth = I(1) != 0;
}

// What a module does with buffers and textures of its own, with passes
// onto them and with shaders that compute (own-webgpu.c), in the app's layer.
#define APP gpu_layer(side ? "pane" : "app")
#define OWN(name, does) \
  static void name(const wasmtime_val_t *a, wasmtime_val_t *r) { \
    (void)a; (void)r; \
    does; \
  }
#define SAYS(name, said, fields) \
  static void name(const wasmtime_val_t *a, wasmtime_val_t *r) { \
    (void)r; \
    Draw d = { 0 }; \
    fields; \
    said(APP, d); \
  }

static char modules[400];
// A file or a folder to be read, by its path: one of the tree's, by its
// path there, is found wherever an app is run from. A program's is what
// it said.
static const char *filed(const char *path) {
  static _Thread_local char found[900];
  if (programmed || SDL_GetPathInfo(path, NULL)) return path;
  snprintf(found, sizeof found, "%s/../%s", modules, path);
  return found;
}

OWN(gpu_buffer_, GIVES_I32(own_buffer(APP, U(0))))
static void gpu_write_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  const uint8_t *words = host_import_span(U(2), (uint64_t)U(3) * 4);
  if (words) own_write(APP, U(0), U(1), words, U(3));
}
OWN(gpu_read_, own_read(APP, U(0), U(1), U(2)))
static void gpu_take(const wasmtime_val_t *a, wasmtime_val_t *r) {
  uint8_t *to = host_import_span(U(2), (uint64_t)U(3) * 4);
  if (to) GIVES_I32(own_take(APP, U(0), U(1), U(3), to));
}
OWN(gpu_read_texture, own_read_texture(APP, U(0), U(1), U(2)))
OWN(gpu_free_, own_free(APP, U(0)))
OWN(gpu_time, own_time(APP, U(0)))
OWN(gpu_mips, own_mips(APP, U(0)))
OWN(gpu_keep, own_keep(APP, U(0), I(1), I(2)))
static void gpu_paint(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  const uint8_t *bytes = host_import_span(U(3), U(4));
  if (bytes) own_paint(APP, U(0), U(1), U(2), bytes, U(4), U(5), U(6));
}
OWN(gpu_pass, own_pass(APP, U(0), U(1), U(2), U(3), I(4)))
OWN(gpu_pass_also, own_pass_also(APP, U(0), U(1), U(2)))
OWN(gpu_pass_resolve, own_pass_resolve(APP, U(0), U(1), U(2)))

// A pass may draw text ahead of the frame, so the glyphs that were drawn
// since the frame before go to the GPU first; and what the module has
// bound is what the pass has.
static void pass_ends(Layer *of) {
  uint32_t from, rows;
  const uint8_t *coverage = font_drawn(side, &from, &rows);
  if (coverage) gpu_atlas(of, coverage, from, rows);
  own_first(of, true);
  own_pass_end(of);
  own_first(of, false);
}

OWN(gpu_pass_end, pass_ends(APP))

static void gpu_bind_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  char *name = string(U(0));
  if (!name) return;
  own_bind(APP, name, U(1));
  free(name);
}

static void gpu_texture(const wasmtime_val_t *a, wasmtime_val_t *r) {
  char *kind = string(U(0));
  if (!kind) return;
  GIVES_I32(own_texture(APP, kind, U(1), U(2), U(3), U(4), U(5), I(6) != 0));
  free(kind);
}

static void gpu_image(const wasmtime_val_t *a, wasmtime_val_t *r) {
  char *path = string(U(0));
  if (!path) return;
  GIVES_I32(own_image(APP, filed(path)));
  free(path);
}

static void gpu_compute(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  float numbers[4] = { F(3), F(4), F(5), F(6) };
  own_compute(APP, U(0), U(1), U(2), 1, numbers, 0, 0);
}

static void gpu_compute_deep(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  float numbers[4] = { F(4), F(5), F(6), F(7) };
  own_compute(APP, U(0), U(1), U(2), U(3), numbers, 0, 0);
}

static void gpu_compute_by(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  float numbers[4] = { F(3), F(4), F(5), F(6) };
  own_compute(APP, U(0), 0xffffffff, 0xffffffff, 0xffffffff, numbers, U(1),
              U(2));
}

SAYS(gpu_draw, own_draw,
      (d.by = U(0), d.first = U(1), d.count = U(2), d.after = U(3)))
SAYS(gpu_draw_by, own_draw,
      (d.by = U(0), d.indices = U(1), d.from = U(2), d.corners = U(3),
       d.hasCorners = true, d.first = U(4), d.count = U(5), d.after = U(6)))
SAYS(gpu_draw_from, own_draw,
      (d.by = U(0), d.indices = U(1), d.counts = U(2), d.at = U(3),
       d.count = 1, d.after = U(4)))
SAYS(gpu_pass_draw, own_pass_said,
      (d.by = U(0), d.first = U(1), d.count = U(2)))
SAYS(gpu_pass_draw_by, own_pass_said,
      (d.by = U(0), d.indices = U(1), d.from = U(2), d.corners = U(3),
       d.hasCorners = true, d.first = U(4), d.count = U(5)))
SAYS(gpu_pass_draw_from, own_pass_said,
      (d.by = U(0), d.indices = U(1), d.counts = U(2), d.at = U(3),
       d.count = 1))
SAYS(gpu_pass_view, own_pass_said,
      (d.what = VIEW, d.box[0] = F(0), d.box[1] = F(1), d.box[2] = F(2),
       d.box[3] = F(3)))
SAYS(gpu_pass_clip, own_pass_said,
      (d.what = CLIP, d.box[0] = I(0), d.box[1] = I(1), d.box[2] = I(2),
       d.box[3] = I(3)))
SAYS(gpu_pass_stencil, own_pass_said, (d.what = REFERENCE, d.number = U(0)))
SAYS(gpu_pass_constant, own_pass_said, (d.what = CONSTANT, d.number = U(0)))

static void font_load_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  float line[2];
  uint8_t *to = host_import_span(U(3), sizeof line);
  if (!to) return;
  char *family = string(U(0));
  if (!family) return;
  font_load(family, F(1), I(2), line);
  memcpy(to, line, sizeof line);
  free(family);
}

static void font_glyph_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  float glyph[7];
  GIVES_I32(0);
  uint8_t *to = host_import_span(U(4), sizeof glyph);
  if (!to) return;
  char *family = string(U(0));
  if (!family) return;
  GIVES_I32(font_glyph(side, family, F(1), I(2), I(3), glyph));
  memcpy(to, glyph, sizeof glyph);
  free(family);
}

static void font_reset_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)a; (void)r;
  font_reset(side);
}

// ---- files (files.h), whole and open. An app with a compiler in it
// reads the libraries so.

// A function of a file by its path: `does` has it as `path`.
#define BY_PATH(name, does) \
  static void name(const wasmtime_val_t *a, wasmtime_val_t *r) { \
    char *path = string(U(0)); \
    if (!path) return; \
    GIVES_I32(does); \
    free(path); \
  }
// One of bytes in the module's memory, which are `bytes`: so many, by
// the number `n` of what was passed, where the one before it says.
#define OF_BYTES(name, n, does) \
  static void name(const wasmtime_val_t *a, wasmtime_val_t *r) { \
    uint8_t *bytes = host_import_span(U((n) - 1), U(n)); \
    if (bytes) GIVES_I32(does); \
  }

BY_PATH(file_size, files_size(filed(path)))
BY_PATH(file_open, files_open(I(1) ? path : filed(path), U(1)))
BY_PATH(file_remove, files_remove(path))
BY_PATH(file_make_folder, files_make_folder(path))

static void file_read(const wasmtime_val_t *a, wasmtime_val_t *r) {
  uint8_t *to = host_import_span(U(1), U(2));
  char *path = to ? string(U(0)) : NULL;
  if (!path) return;
  GIVES_I32(files_read(filed(path), to, U(2)));
  free(path);
}

static void file_write(const wasmtime_val_t *a, wasmtime_val_t *r) {
  uint8_t *from = host_import_span(U(1), U(2));
  char *path = from ? string(U(0)) : NULL;
  if (!path) return;
  GIVES_I32(files_write(path, from, U(2)));
  free(path);
}

static void file_rename(const wasmtime_val_t *a, wasmtime_val_t *r) {
  char *from = string(U(0)), *to = from ? string(U(1)) : NULL;
  if (to) GIVES_I32(files_rename(from, to));
  free(from);
  free(to);
}

OF_BYTES(file_take, 2, files_take(U(0), bytes, U(2)))
OF_BYTES(file_put, 2, files_put(U(0), bytes, U(2)))
OF_BYTES(file_take_from, 3,
         files_take_from(U(0), (uint64_t)a[1].of.i64, bytes, U(3)))

static void file_how_long(const wasmtime_val_t *a, wasmtime_val_t *r) {
  GIVES_F64(files_how_long(U(0)));
}

static void file_close(const wasmtime_val_t *a, wasmtime_val_t *r) {
  GIVES_I32(files_close(U(0)));
}

static void file_error(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)a;
  GIVES_I32(file_failure);
}

static void file_error_code(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)a;
  GIVES_I32(file_failure_code);
}

// The arguments that the app is run with: what follows `--` on the
// program's command line (main), as ggg/program.schwa reads a program's.
static int app_argc;
static char **app_argv;

static void args_count(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)a;
  GIVES_I32(app_argc);
}

static void args_size(const wasmtime_val_t *a, wasmtime_val_t *r) {
  int i = I(0);
  GIVES_I32(i >= 0 && i < app_argc ? strlen(app_argv[i]) : 0);
}

static void args_read(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  int i = I(0);
  if (i < 0 || i >= app_argc) return;
  size_t n = strlen(app_argv[i]);
  uint8_t *to = host_import_span(U(1), (uint32_t)n);
  if (to) memcpy(to, app_argv[i], n);
}

// What a folder of the tree's holds (folder.h), written where the
// module said if it fits: how many bytes it is, or -1.
static void file_list(const wasmtime_val_t *a, wasmtime_val_t *r) {
  char *path = string(U(0));
  if (!path) return;
  size_t size = 0;
  uint8_t *list = folder_listing(filed(path), &size);
  uint32_t said = list && size <= INT32_MAX ? (uint32_t)size
    : file_failed(errno);
  free(path);
  if (list && size && size <= U(2)) {
    uint8_t *to = host_import_span(U(1), size);
    if (to) memcpy(to, list, size);
  }
  free(list);
  GIVES_I32(said);
}

// What an app with a session in it asks of the session's host
// (session.c).
static double app_scale = 1;    // the screen's pixels to one of the app's

static void session_do_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  char *answer = string(U(0));
  if (!answer) return;
  session_do(answer);
  free(answer);
}

static void session_stop_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)a; (void)r;
  session_stop();
}

// the app says where the pane is as it draws a frame, in its own
// units, and the session is asked for a frame of that size
static void session_pane_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  float k = (float)app_scale;
  float view[4] = { F(0) * k, F(1) * k, F(2) * k, F(3) * k };
  session_pane(view, F(2) >= 1 && F(3) >= 1, F(2), F(3), app_scale,
               a[4].of.f64);
}

static void session_point_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  session_point(I(0), F(1), F(2), I(3));
}

static void clip_offer(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  char *text = string(U(0));
  if (!text) return;
  free(app.offered);
  app.offered = text;
}

// ---- threads (ggg/thread.schwa)

// A thread of a module is a thread of the machine's with an instance of
// its own, made of the same module on the memory of the thread that
// started it, which calls what the instance exports as "thread". It is
// over when that returns. A thread has the log, the time, files and
// threads of its own to start; what draws, or computes on the GPU, is
// the first thread's, and does nothing there.
//
// A thread of an app that is left is not ended with it, as a browser
// ends a page's: one that waits is left waiting, on a memory that
// nobody wakes it by, until the program ends.
typedef struct {
  wasmtime_module_t *module;
  Shared *shared;
  int32_t body, arg;
} Starting;

static SDL_Mutex *telling;
static char thread_stopped[WHY_MOST];   // why a thread stopped, if one has

#ifdef WASMTIME_FEATURE_THREADS
static _Thread_local Starting *mine;    // what this thread was started as

static int threaded(void *with) {
  Starting *as = with;
  mine = as;
  Made made;
  char why[WHY_MOST] = "";
  if (host_made(as->module, THREAD_HOSTS, THREAD_HOSTS_COUNT, as->shared,
                &made, "a thread")) {
    wasmtime_extern_t item;
    if (wasmtime_instance_export_get(made.context, &made.instance, "thread",
                                     6, &item)
        && item.kind == WASMTIME_EXTERN_FUNC) {
      wasmtime_val_t args[2];
      args[0].kind = args[1].kind = WASMTIME_I32;
      args[0].of.i32 = as->body;
      args[1].of.i32 = as->arg;
      wasm_trap_t *trap = NULL;
      wasmtime_error_t *error = wasmtime_func_call(
        made.context, &item.of.func, args, 2, NULL, 0, &trap);
      // a program is over then, whatever its first thread is at
      if ((error || trap) && programmed) _exit(program_stopped(trap, error));
      if (error || trap) {
        char cause[WHY_MOST - 20];
        host_why(trap, error, cause, sizeof cause);
        snprintf(why, sizeof why, "a thread of it: %s", cause);
      }
    }
    wasmtime_store_delete(made.store);
  }
  if (why[0]) {
    // whoever has the window says so, when it next turns
    SDL_LockMutex(telling);
    if (!thread_stopped[0]) memcpy(thread_stopped, why, sizeof why);
    SDL_UnlockMutex(telling);
  }
  wasmtime_module_delete(as->module);
  free(as);
  return 0;
}

#endif

// An engine that has no threads starts none.
static void thread_start(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
#ifndef WASMTIME_FEATURE_THREADS
  (void)a;
#else
  wasmtime_module_t *module = mine ? mine->module : app.module;
  wasmtime_sharedmemory_t *shared = mine ? mine->shared : app.made.shared;
  if (!module || !shared) return;
  Starting *as = calloc(1, sizeof *as);
  as->module = wasmtime_module_clone(module);
  as->shared = wasmtime_sharedmemory_clone(shared);
  as->body = I(0);
  as->arg = I(1);
  SDL_Thread *thread = SDL_CreateThread(threaded, "a module's thread", as);
  if (thread) SDL_DetachThread(thread);
#endif
}

static void thread_cores(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)a;
  GIVES_I32(SDL_GetNumLogicalCPUCores());
}

// ---- the network (net.h), and the system's random bytes

static void host_random(const wasmtime_val_t *a, wasmtime_val_t *r) {
  uint8_t *to = host_import_span(U(0), U(1));
  if (to) GIVES_I32(net_random(to, U(1)));
}

static void net_lookup_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  char *name = string(U(0));
  if (!name) return;
  GIVES_I32(net_lookup(name));
  free(name);
}

static void net_open_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  const uint8_t *address = host_import_span(U(1), 16);
  if (address) GIVES_I32(net_open(I(0), address, I(2)));
}

static void net_send_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  const uint8_t *from = host_import_span(U(1), U(2));
  if (from) GIVES_I32(net_send(I(0), from, U(2)));
}

static void net_receive_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  uint8_t *to = host_import_span(U(1), U(2));
  if (to) GIVES_I32(net_receive(I(0), to, U(2)));
}

static void net_close_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  net_close(I(0));
}

// An app with a window never sleeps for the network: a frame would
// wait. It says at once whether there may be news.
static void net_wait_(const wasmtime_val_t *a, wasmtime_val_t *r) {
  GIVES_I32(net_wait(programmed ? I(0) : 0));
}

// what is to be heard goes to the module's sound side (sound.c)
static void sound_send(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  const uint8_t *records = host_import_span(U(0), U(1));
  if (records) sound_say(records, U(1));
}

// what a thread has too
#define FILES \
  { "file", "size", file_size, "i", "i" }, \
  { "file", "read", file_read, "iii", "i" }, \
  { "file", "write", file_write, "iii", "i" }, \
  { "file", "list", file_list, "iii", "i" }, \
  { "file", "open", file_open, "ii", "i" }, \
  { "file", "take", file_take, "iii", "i" }, \
  { "file", "take-from", file_take_from, "iIii", "i" }, \
  { "file", "how-long", file_how_long, "i", "F" }, \
  { "file", "put", file_put, "iii", "i" }, \
  { "file", "close", file_close, "i", "i" }, \
  { "file", "remove", file_remove, "i", "i" }, \
  { "file", "rename", file_rename, "ii", "i" }, \
  { "file", "make-folder", file_make_folder, "i", "i" }, \
  { "file", "error", file_error, "", "i" }, \
  { "file", "error-code", file_error_code, "", "i" }, \
  { "args", "count", args_count, "", "i" }, \
  { "args", "size", args_size, "i", "i" }, \
  { "args", "read", args_read, "ii", "" }, \
  { "host", "random", host_random, "ii", "i" }

static const Hosted HOSTS[] = {
  { "host", "log", host_log, "i", "" },
  { "host", "now", host_now, "", "F" },
  { "host", "latency", host_latency, "i", "F" },
  { "host", "attention", host_attention, "i", "i" },
  { "host", "pointer", host_pointer, "i", "" },
  { "host", "open", host_open, "i", "" },
  { "gpu", "shading", gpu_shading_, "", "i" },
  { "gpu", "submit", gpu_submit_, "iiiiii", "" },
  { "gpu", "most-words", gpu_most, "", "i" },
  { "gpu", "took", gpu_took_, "", "f" },
  { "gpu", "frame", gpu_frame_, "ii", "" },
  { "gpu", "frame-keep", gpu_keep, "iii", "" },
  { "gpu", "buffer", gpu_buffer_, "i", "i" },
  { "gpu", "write", gpu_write_, "iiii", "" },
  { "gpu", "read", gpu_read_, "iii", "" },
  { "gpu", "take", gpu_take, "iiii", "i" },
  { "gpu", "read-texture", gpu_read_texture, "iii", "" },
  { "gpu", "free", gpu_free_, "i", "" },
  { "gpu", "bind", gpu_bind_, "ii", "" },
  { "gpu", "time", gpu_time, "i", "" },
  { "gpu", "compute", gpu_compute, "iiiffff", "" },
  { "gpu", "compute-deep", gpu_compute_deep, "iiiiffff", "" },
  { "gpu", "compute-by", gpu_compute_by, "iiiffff", "" },
  { "gpu", "draw", gpu_draw, "iiii", "" },
  { "gpu", "draw-by", gpu_draw_by, "iiiiiii", "" },
  { "gpu", "draw-from", gpu_draw_from, "iiiii", "" },
  { "gpu", "texture", gpu_texture, "iiiiiii", "i" },
  { "gpu", "paint", gpu_paint, "iiiiiii", "" },
  { "gpu", "mips", gpu_mips, "i", "" },
  { "gpu", "image", gpu_image, "i", "i" },
  { "gpu", "pass", gpu_pass, "iiiii", "" },
  { "gpu", "pass-also", gpu_pass_also, "iii", "" },
  { "gpu", "pass-resolve", gpu_pass_resolve, "iii", "" },
  { "gpu", "pass-draw", gpu_pass_draw, "iii", "" },
  { "gpu", "pass-draw-by", gpu_pass_draw_by, "iiiiii", "" },
  { "gpu", "pass-draw-from", gpu_pass_draw_from, "iiii", "" },
  { "gpu", "pass-view", gpu_pass_view, "ffff", "" },
  { "gpu", "pass-clip", gpu_pass_clip, "iiii", "" },
  { "gpu", "pass-stencil", gpu_pass_stencil, "i", "" },
  { "gpu", "pass-constant", gpu_pass_constant, "i", "" },
  { "gpu", "pass-end", gpu_pass_end, "", "" },
  { "font", "load", font_load_, "ifii", "" },
  { "font", "glyph", font_glyph_, "ifiii", "i" },
  { "font", "reset", font_reset_, "", "" },
  { "clip", "offer", clip_offer, "i", "" },
  { "sound", "send", sound_send, "ii", "" },
  { "thread", "start", thread_start, "ii", "" },
  { "thread", "cores", thread_cores, "", "i" },
  FILES,
  { "net", "lookup", net_lookup_, "i", "i" },
  { "net", "open", net_open_, "iii", "i" },
  { "net", "send", net_send_, "iii", "i" },
  { "net", "receive", net_receive_, "iii", "i" },
  { "net", "close", net_close_, "i", "" },
  { "net", "wait", net_wait_, "i", "i" },
  { "session", "do", session_do_, "i", "" },
  { "session", "stop", session_stop_, "", "" },
  { "session", "pane", session_pane_, "ffffF", "" },
  { "session", "point", session_point_, "iffi", "" },
};
static const size_t HOSTS_COUNT = sizeof HOSTS / sizeof HOSTS[0];

// What a session tells the app that has it: a line, of a kind, written
// where the app has room; and that an answer is done.
void host_said(int kind, const char *text, size_t length) {
  double of[1] = { kind };
  if (give(text, length)) called("said", 1, of);
}

void host_ran(void) {
  called("ran", 0, NULL);
}

#ifdef WASMTIME_FEATURE_THREADS
static const Hosted THREAD_HOSTED[] = {
  { "host", "log", host_log, "i", "" },
  { "host", "now", host_now, "", "F" },
  { "host", "attention", host_attention, "i", "i" },
  { "thread", "start", thread_start, "ii", "" },
  { "thread", "cores", thread_cores, "", "i" },
  FILES,
};
static const Hosted *const THREAD_HOSTS = THREAD_HOSTED;
static const size_t THREAD_HOSTS_COUNT =
  sizeof THREAD_HOSTED / sizeof THREAD_HOSTED[0];
#endif

// What stands behind a function that a module imports: the host's own
// of that name, or nothing; and the kinds of what it returns, which
// are 0 unless the host's own says.
typedef struct {
  Host *does;
  Made *made;
  int side;                     // whose code imports it: 0, or 1
  wasm_valkind_t kinds[4];
} Import;

// How long this thread has been in functions of the host's that a
// module called, in billionths of a second: what a frame took of the
// module's own code is its turn less this (turn).
static _Thread_local uint64_t hosting;
static uint64_t own_sum, own_count;     // the module's own, all told, and
                                        // of how many frames, for a test

static wasm_trap_t *imported(void *env, wasmtime_caller_t *caller,
                             const wasmtime_val_t *args, size_t nargs,
                             wasmtime_val_t *results, size_t nresults) {
  (void)nargs;
  Import *import = env;
  for (size_t k = 0; k < nresults && k < 4; k++) {
    memset(&results[k], 0, sizeof results[k]);
    results[k].kind = import->kinds[k] == WASM_I64 ? WASMTIME_I64
      : import->kinds[k] == WASM_F32 ? WASMTIME_F32
      : import->kinds[k] == WASM_F64 ? WASMTIME_F64 : WASMTIME_I32;
  }
  // the host's function reads the memory of whoever calls it, and draws
  // in its layer; how long it is at it is no time of the module's own
  int whose = side;
  ImportCall call = { .made = import->made, .caller = caller };
  ImportCall *previous = active_import;
  side = import->side;
  active_import = &call;
  uint64_t began = SDL_GetTicksNS();
  if (import->does) import->does(args, results);
  hosting += SDL_GetTicksNS() - began;
  active_import = previous;
  side = whose;
  // what the module asked of the GPU that can't be done stops it
  const char *gpu = gpu_failed();
  const char *failed = call.failure ? call.failure : gpu;
  return failed ? wasmtime_trap_new(failed, strlen(failed)) : NULL;
}

// Why a module could not be made, from what wasmtime says.
static void complain(const char *name, wasmtime_error_t *error,
                     wasm_trap_t *trap) {
  wasm_byte_vec_t said = { 0 };
  if (trap) wasm_trap_message(trap, &said);
  else wasmtime_error_message(error, &said);
  fprintf(stderr, "ggg: %s can't run here: %.*s\n", name, (int)said.size,
          said.data);
  wasm_byte_vec_delete(&said);
  if (trap) wasm_trap_delete(trap);
  if (error) wasmtime_error_delete(error);
}

static const Hosted *find_host(const Hosted *hosts, size_t count,
                               const wasm_name_t *group,
                               const wasm_name_t *what) {
  for (size_t k = 0; k < count; k++) {
    const Hosted *host = &hosts[k];
    if (strlen(host->group) == group->size
        && memcmp(host->group, group->data, group->size) == 0
        && strlen(host->name) == what->size
        && memcmp(host->name, what->data, what->size) == 0) return host;
  }
  return NULL;
}

static char kind_letter(wasm_valkind_t kind) {
  switch (kind) {
    case WASM_I32: return 'i';
    case WASM_I64: return 'I';
    case WASM_F32: return 'f';
    case WASM_F64: return 'F';
    default: return 0;
  }
}

static bool same_kinds(const wasm_valtype_vec_t *types, const char *letters) {
  if (types->size != strlen(letters)) return false;
  for (size_t k = 0; k < types->size; k++) {
    if (kind_letter(wasm_valtype_kind(types->data[k])) != letters[k])
      return false;
  }
  return true;
}

// Validate the import's declaration before binding a C callback, whose
// arguments and results follow the host's signature.
static bool bind_host(wasmtime_context_t *context, const wasm_functype_t *type,
                      const Hosted *host, int whose, Made *made,
                      wasmtime_func_t *function) {
  const wasm_valtype_vec_t *gives = wasm_functype_results(type);
  if (host && (!same_kinds(wasm_functype_params(type), host->takes)
               || !same_kinds(gives, host->gives))) return false;
  Import binding = { .does = host ? host->does : NULL, .side = whose,
                     .made = made };
  if (gives->size > sizeof binding.kinds / sizeof binding.kinds[0])
    return false;
  for (size_t k = 0; k < gives->size; k++) {
    binding.kinds[k] = wasm_valtype_kind(gives->data[k]);
    if (!kind_letter(binding.kinds[k])) return false;
  }
  Import *import = malloc(sizeof *import);
  if (!import) return false;
  *import = binding;
  wasmtime_func_new(context, type, imported, import, free, function);
  return true;
}

// Session-specific functions take precedence over the app's functions.
// A name absent from both tables is bound to a stub.
bool host_function(wasmtime_context_t *context, const wasm_functype_t *does,
                   const wasm_name_t *group, const wasm_name_t *what,
                   int whose, const Hosted *first, size_t nfirst,
                   wasmtime_func_t *made) {
  const Hosted *host = find_host(first, nfirst, group, what);
  if (!host) host = find_host(HOSTS, HOSTS_COUNT, group, what);
  return bind_host(context, does, host, whose, NULL, made);
}

wasm_engine_t *host_engine(void) {
  return engine;
}

GuestMemory host_memory(Made *made) {
#ifdef WASMTIME_FEATURE_THREADS
  if (made->shared) {
    return (GuestMemory){ wasmtime_sharedmemory_data(made->shared),
                          wasmtime_sharedmemory_data_size(made->shared) };
  }
#endif
  if (made->has_memory) return unshared_memory(made->context, &made->memory);
  return (GuestMemory){ 0 };
}

// Makes an instance of a module, in a store of its own, with the
// host's functions of a table: a function that the table has none of
// does nothing and returns 0. A module that asks to be given its memory
// is given `shared`, if there is one, as a thread is its starter's; or
// one that is made for it. Returns whether it was made; if not, why is
// said, of `name`.
bool host_made(wasmtime_module_t *module, const Hosted *hosts, size_t nhosts,
               Shared *shared, Made *made, const char *name) {
  memset(made, 0, sizeof *made);
  made->store = wasmtime_store_new(engine, NULL, NULL);
  made->context = wasmtime_store_context(made->store);
  wasm_importtype_vec_t wanted;
  wasmtime_module_imports(module, &wanted);
  wasmtime_extern_t *given = calloc(wanted.size + 1, sizeof *given);
  wasmtime_error_t *error = NULL;
  bool ok = true;
  for (size_t k = 0; k < wanted.size && ok && !error; k++) {
    const wasm_name_t *group = wasm_importtype_module(wanted.data[k]);
    const wasm_name_t *what = wasm_importtype_name(wanted.data[k]);
    const wasm_externtype_t *type = wasm_importtype_type(wanted.data[k]);
    wasm_externkind_t kind = wasm_externtype_kind(type);
    if (kind == WASM_EXTERN_MEMORY) {
      // the module's own memory, which it asks to be given: one that
      // its threads share, if it says so
      const wasm_memorytype_t *of = wasm_externtype_as_memorytype_const(type);
      if (wasmtime_memorytype_isshared(of)) {
#ifdef WASMTIME_FEATURE_THREADS
        if (shared) made->shared = wasmtime_sharedmemory_clone(shared);
        else error = wasmtime_sharedmemory_new(engine, of, &made->shared);
        given[k].kind = WASMTIME_EXTERN_SHAREDMEMORY;
        given[k].of.sharedmemory = made->shared;
#else
        (void)shared;
        fprintf(stderr, "ggg: %s can't run here: its threads share its "
                "memory, and this program's engine has no threads\n", name);
        ok = false;
#endif
      } else {
        error = wasmtime_memory_new(made->context, of, &made->memory);
        made->has_memory = !error;
        given[k].kind = WASMTIME_EXTERN_MEMORY;
        given[k].of.memory = made->memory;
      }
      continue;
    }
    if (kind != WASM_EXTERN_FUNC) {
      fprintf(stderr, "ggg: %s can't run here: it imports %.*s.%.*s, which "
              "this host has none of\n", name, (int)group->size, group->data,
              (int)what->size, what->data);
      ok = false;
      break;
    }
    const wasm_functype_t *does = wasm_externtype_as_functype_const(type);
    // of the table that was given, and of no other: a thread has less
    // than its app has
    const Hosted *host = find_host(hosts, nhosts, group, what);
    given[k].kind = WASMTIME_EXTERN_FUNC;
    ok = bind_host(made->context, does, host, 0, made, &given[k].of.func);
    if (!ok) {
      fprintf(stderr, "ggg: %s can't run here: import %.*s.%.*s has an "
              "incompatible signature\n", name, (int)group->size, group->data,
              (int)what->size, what->data);
    }
  }
  wasm_trap_t *trap = NULL;
  if (ok && !error) {
    error = wasmtime_instance_new(made->context, module, given, wanted.size,
                                  &made->instance, &trap);
  }
  wasm_importtype_vec_delete(&wanted);
  free(given);
  if (!ok || error || trap) {
    if (error || trap) complain(name, error, trap);
#if defined(WASMTIME_FEATURE_THREADS) && !defined(WASMTIME_MODULE_WITHIN)
    if (made->shared) wasmtime_sharedmemory_delete(made->shared);
#endif
    wasmtime_store_delete(made->store);
    memset(made, 0, sizeof *made);
    return false;
  }
  if (!made->shared) {
    wasmtime_extern_t item;
    if (wasmtime_instance_export_get(made->context, &made->instance,
                                     "memory", 6, &item)
        && item.kind == WASMTIME_EXTERN_MEMORY) {
      made->memory = item.of.memory;
      made->has_memory = true;
    }
  }
  return true;
}

// Whether a module imports something of a group, of any name if none is
// said; or exports something by a name.
static bool names(wasmtime_module_t *module, const char *group,
                  const char *what) {
  bool found = false;
  if (group) {
    wasm_importtype_vec_t wanted;
    wasmtime_module_imports(module, &wanted);
    for (size_t k = 0; k < wanted.size; k++) {
      const wasm_name_t *g = wasm_importtype_module(wanted.data[k]);
      const wasm_name_t *n = wasm_importtype_name(wanted.data[k]);
      found = found || (g->size == strlen(group)
                        && !memcmp(g->data, group, g->size)
                        && (!what || (n->size == strlen(what)
                                      && !memcmp(n->data, what, n->size))));
    }
    wasm_importtype_vec_delete(&wanted);
  } else {
    wasm_exporttype_vec_t gives;
    wasmtime_module_exports(module, &gives);
    for (size_t k = 0; k < gives.size; k++) {
      const wasm_name_t *n = wasm_exporttype_name(gives.data[k]);
      found = found || (n->size == strlen(what)
                        && !memcmp(n->data, what, n->size));
    }
    wasm_exporttype_vec_delete(&gives);
  }
  return found;
}

// Returns a section of a module's bytes that has a name, as its shaders
// have "wgsl": where its contents are, and how long; or nothing.
const uint8_t *host_section(const uint8_t *bytes, size_t size,
                            const char *name, size_t *length) {
  size_t at = 8;
  while (at < size) {
    uint8_t id = bytes[at++];
    uint64_t much = 0;
    for (int shift = 0; at < size; shift += 7) {
      uint8_t byte = bytes[at++];
      much |= (uint64_t)(byte & 127) << shift;
      if (!(byte & 128)) break;
    }
    if (at + much > size) break;
    if (id == 0) {
      size_t in = at;
      uint64_t named = 0;
      for (int shift = 0; in < at + much; shift += 7) {
        uint8_t byte = bytes[in++];
        named |= (uint64_t)(byte & 127) << shift;
        if (!(byte & 128)) break;
      }
      if (named == strlen(name) && !memcmp(bytes + in, name, named)) {
        *length = at + much - in - named;
        return bytes + in + named;
      }
    }
    at += much;
  }
  return NULL;
}

static char modules[400] = "out"; // where the built modules are
static bool muted;                // nothing is to be heard

#ifdef WASMTIME_FEATURE_COMPILER
// Compiles a module ahead of time, for the program of an engine that
// has no compiler: that engine has no threads either, nor exceptions,
// and the code is made for one that is so. Returns whether it was
// written, beside the module.
static bool ahead(const char *name) {
  char path[700];
  snprintf(path, sizeof path, "%s/%s.wasm", modules, name);
  FILE *file = fopen(path, "rb");
  if (!file) {
    fprintf(stderr, "ggg: there is no %s\n", path);
    return false;
  }
  fseek(file, 0, SEEK_END);
  size_t size = ftell(file);
  fseek(file, 0, SEEK_SET);
  uint8_t *bytes = malloc(size);
  if (fread(bytes, 1, size, file) != size) size = 0;
  fclose(file);
  wasm_config_t *config = wasm_config_new();
  wasmtime_config_wasm_tail_call_set(config, true);
  wasmtime_config_wasm_gc_set(config, false);
  wasmtime_config_wasm_function_references_set(config, false);
  wasmtime_config_gc_support_set(config, false);
  wasmtime_config_concurrency_support_set(config, false);
  wasmtime_config_wasm_threads_set(config, false);
  wasmtime_config_shared_memory_set(config, false);
  wasmtime_config_wasm_exceptions_set(config, false);
  wasmtime_config_wasm_component_model_set(config, false);
  // and no picture of the module's memory as it begins, which is as
  // long as the memory that the module lays out, zeros and all
  wasmtime_config_memory_init_cow_set(config, false);
  wasm_engine_t *plain = wasm_engine_new_with_config(config);
  wasmtime_module_t *module = NULL;
  wasmtime_error_t *error = wasmtime_module_new(plain, bytes, size, &module);
  free(bytes);
  wasm_byte_vec_t code = { 0 };
  if (!error) error = wasmtime_module_serialize(module, &code);
  if (error) {
    wasm_byte_vec_t said = { 0 };
    wasmtime_error_message(error, &said);
    fprintf(stderr, "ggg: %s is not compiled ahead: %.*s\n", name,
            (int)said.size, said.data);
    return false;
  }
  snprintf(path, sizeof path, "%s/%s.cwasm", modules, name);
  file = fopen(path, "wb");
  bool written = file && fwrite(code.data, 1, code.size, file) == code.size;
  if (file) fclose(file);
  printf("%s: %zu bytes\n", path, code.size);
  wasm_byte_vec_delete(&code);
  wasmtime_module_delete(module);
  wasm_engine_delete(plain);
  return written;
}
#endif

// Loads the module of a name, and compiles it. Returns whether it is
// there to be begun.
static bool load(const char *name) {
  if (app.module) {
    if (!strcmp(app.name, name)) return true;
    wasmtime_module_delete(app.module);
    free(app.bytes);
  }
#ifdef WASMTIME_MODULE_WITHIN
  // the module is in the program, made into C ahead of time, and so is
  // what it says of itself: its shaders, in sections of their names
  size_t size = 0;
  uint8_t *bytes = wasmtime_module_within(name, &size);
  if (!bytes) {
    fprintf(stderr, "ggg: %s can't run here: this program is one app, and "
            "no other is in it\n", name);
    return false;
  }
#else
  char path[700];
  snprintf(path, sizeof path, "%s/%s.wasm", modules, name);
  FILE *file = fopen(path, "rb");
  if (!file) {
    fprintf(stderr, "ggg: %s can't run here: there is no %s\n", name, path);
    return false;
  }
  fseek(file, 0, SEEK_END);
  size_t size = ftell(file);
  fseek(file, 0, SEEK_SET);
  uint8_t *bytes = malloc(size);
  if (fread(bytes, 1, size, file) != size) size = 0;
  fclose(file);
#endif

  memset(&app, 0, sizeof app);
  snprintf(app.name, sizeof app.name, "%s", name);
#if defined(WASMTIME_FEATURE_COMPILER) || defined(WASMTIME_MODULE_WITHIN)
  wasmtime_error_t *error =
    wasmtime_module_new(engine, bytes, size, &app.module);
#else
  // the module's code as it was compiled ahead, beside the module
  // (--ahead, of the program whose engine compiles): the module itself
  // is read for its shaders and what else it says of itself
  snprintf(path, sizeof path, "%s/%s.cwasm", modules, name);
  file = fopen(path, "rb");
  if (!file) {
    fprintf(stderr, "ggg: %s is to be compiled ahead for this program, "
            "which compiles nothing: ggg-vulkan --ahead %s\n", name, name);
    free(bytes);
    return false;
  }
  fclose(file);
  wasmtime_error_t *error =
    wasmtime_module_deserialize_file(engine, path, &app.module);
  if (!error && host_section(bytes, size, "interruptible", &size)) {
    fprintf(stderr, "ggg: %s can't run here: it has a session, which is "
            "compiled as it runs, and this program compiles nothing\n",
            name);
    free(bytes);
    return false;
  }
#endif
  if (error) {
    complain(name, error, NULL);
    free(bytes);
    app.module = NULL;
    return false;
  }
  app.bytes = bytes;
  app.size = size;
  return true;
}

// Begins the module that was loaded, in the window if there is one.
// Returns whether it began.
static bool start(void) {
  const char *name = app.name;
  uint8_t *bytes = app.bytes;
  size_t size = app.size;
  app.bytes = NULL;
  if (window) SDL_SetWindowTitle(window, name);
  // the module's shaders, in the language that this host's GPU takes
  size_t length = 0;
  const uint8_t *shaders = host_section(bytes, size, gpu_section(), &length);
  if (shaders) gpu_shaders("app", (const char *)shaders, length);
  // one that is interruptible, as it says, runs in a thread of its own
  size_t marked = 0;
  apart = window && host_section(bytes, size, "interruptible", &marked);
  free(bytes);

  if (names(app.module, "gpu", "submit") && !shaders) {
    fprintf(stderr, "ggg: %s can't run here: it draws, and has no shader in "
            "a section \"%s\", which this host takes: it was built for "
            "another host, or for none.\n", name, gpu_section());
    return false;
  }
  if (!host_made(app.module, HOSTS, sizeof HOSTS / sizeof HOSTS[0], NULL,
                 &app.made, name)) return false;
  app.store = app.made.store;
  app.context = app.made.context;
  app.instance = app.made.instance;
  if (programmed) return true;
  session_begin(app.context);
  // a module that is heard has a second instance of itself, its sound
  // side, which makes what the device plays
  if (names(app.module, NULL, "sound-fill")) {
    sound_begin(app.module, muted, (uint64_t)(test_ms() * 1e6));
  }
  // the thread that has the keys is not to sleep
  if (!apart) call("no-sleeping", 0);
  return true;
}

// ---- the window

static void sized(void);
static void settle(void);
static void screened(void);
static struct { SDL_Scancode place; int code; } down[64];
static int ndown;

// Leaves the app that the window has: no more of it is called, and what
// it had of the GPU and of the sound device is gone.
static void leave(void) {
  if (apart_thread) {
    // what runs there is stopped, if it can be, and the thread ends
    apart_over = true;
    session_raise(STOP_LEFT);
    SDL_WaitThread(apart_thread, NULL);
    apart_thread = NULL;
  }
  for (int k = 0; k < nsent; k++) free(sent[k].text);
  nsent = 0;
  apart = false;
  session_left();
  sound_end();
  gpu_left();
  own_left();
  font_reset(0);
  font_reset(1);
  if (app.store) {              // and one that is only loaded stays
    wasmtime_store_delete(app.store);
    wasmtime_module_delete(app.module);
    free(app.offered);
    memset(&app, 0, sizeof app);
  }
  ndown = 0;
  cursor = 1;
}

// Runs an app in the window in place of the one there, if any. Returns
// whether it began. One that is apart is sent its size, and that it is
// to begin, before it has its thread: that thread has it draw a frame
// after whatever was sent, so it would else, now and then, draw one
// before it had begun.
static int apart_runs(void *with);

static bool begin(const char *name) {
  leave();
  if (!load(name) || !start()) return false;
  apart_id = 0;
  sized();
  bool began = call("init", 0) || !app.stopped[0];
  if (apart) {
    apart_over = false;
    apart_thread = SDL_CreateThread(apart_runs, "the app", NULL);
  }
  return began;
}

// The app is told its size in the desktop's units, and how many of the
// screen's pixels there are to one of those, as a page is.
static void sized(void) {
  int w, h, pw, ph;
  SDL_GetWindowSize(window, &w, &h);
  SDL_GetWindowSizeInPixels(window, &pw, &ph);
  double across = fmax(1, round(w / zoom)), down = fmax(1, round(h / zoom));
  if (apart && SDL_GetCurrentThreadID() != apart_id) {
    // the thread that has the GPU brings the frame to that size
    double to[5] = { across, down, pw / across, pw, ph };
    send_apart("resize", 5, to, NULL, 0, 0);
    return;
  }
  gpu_resize(pw, ph);
  app_scale = pw / across;
  call("resize", 3, across, down, pw / across);
}

// A turn of the thread that has the app: a frame is asked of it, and it
// is given what it asked of the GPU and has come, bytes written where
// the module has room and then its hook, with what was asked for. What
// a session asked goes to the session.
static void given(uint32_t frame);
static uint32_t aimed;
static uint32_t frames_wanted;  // --frames: the program ends after so
                                // many; or 0

static void turn(void) {
  app.drew = false;
  gpu_since = SDL_GetTicksNS();
  hosting = 0;
  uint32_t drawn = gpu_frames;
  call("frame", 1, by_fps > 0 ? by_ms : gpu_since / 1e6);
  if (gpu_frames != drawn) given(gpu_frames);
  else aimed = 0;
  own_sum += SDL_GetTicksNS() - gpu_since - hosting;
  own_count++;
  if (trace && told_at && app.drew) {
    Uint64 now = SDL_GetTicksNS();
    fprintf(trace, "    the frame after it: begun %.1f ms after the app was "
            "told, and given to the screen %.1f ms after that\n",
            (gpu_since - told_at) / 1e6, (now - gpu_since) / 1e6);
    told_at = 0;
  }
  gpu_pump();
  // where frames are counted, what one asked of the GPU comes before the
  // next one, which is else as it happens: so it comes in the same frame
  // each time
  for (int tries = 0; (frames_wanted || by_fps > 0) && gpu_owes()
       && tries < 100000; tries++) {
    SDL_DelayNS(20000);
    gpu_pump();
  }
  Given one;
  while (own_given(&one)) {
    if (one.of && !strcmp(gpu_layer_name(one.of), "pane")) {
      session_given(&one);
    }
    else if (one.timed) {
      // nor does a shader take any time by a clock of the frames' own
      call("timed", 2, (double)one.id, by_fps > 0 ? -1.0 : (double)one.ms);
    }
    else if (give((const char *)one.bytes, one.size)) {
      call("read", 3, (double)one.id, (double)one.at, (double)(one.size / 4));
    }
    free(one.bytes);
  }
  if (apart && !turning) {
    turning = true;
    session_turn();
    turning = false;
  }
  sound_turn((uint64_t)(test_ms() * 1e6));
  settle();
}

// A frame waits for the screen as it is shown, which holds an app that
// makes frames faster than the screen shows them to the screen's rate,
// each frame shown once, for one turn of the screen. An app that makes
// them slower loses by the wait: the next frame is not begun until the
// last is on the screen, so each takes a whole number of the screen's
// turns, and one of 37 thousandths of a second, where a turn is 17,
// takes three turns and not the two and a bit that it was made in. So
// after some frames that each took longer to make than the screen
// turns in, frames are shown as they come, the newest at each turn;
// and after some that were each made well within a turn, they wait
// again. A GPU that has only the wait is asked once.
static double screen_turn = 1000.0 / 60;       // in thousandths of a second
static bool turn_said;          // by a test (--turn), and not the screen
static bool waiting = true, waits_only;
static int late, swift;

static double took_sum;         // how long the frames took, all told,
static uint64_t took_count;     // and how many they were, for a test

static void settle(void) {
  if (app.drew && gpu_took >= 0) {
    took_sum += gpu_took;
    took_count++;
  }
  if (!app.drew || gpu_took < 0 || waits_only || by_fps > 0) return;
  if (waiting) {
    late = gpu_took > screen_turn ? late + 1 : 0;
    if (late < 8) return;
    late = 0;
    if (gpu_waits(false)) waiting = false;
    else waits_only = true;
  } else {
    swift = gpu_took < 0.8 * screen_turn ? swift + 1 : 0;
    if (swift < 30) return;
    swift = 0;
    gpu_waits(true);
    waiting = true;
  }
}

// A frame that is counted is drawn, and so has the screen's room: a
// window that has just changed its size has none until it is asked
// again.
static void roomed(void) {
  for (int tries = 0; !gpu_ready() && tries < 100; tries++) {
    SDL_DelayNS(1000000);
  }
}

// How long the screen that the window is on takes to turn.
static void screened(void) {
  if (turn_said) return;
  const SDL_DisplayMode *mode =
    SDL_GetCurrentDisplayMode(SDL_GetDisplayForWindow(window));
  if (mode && mode->refresh_rate > 1) {
    screen_turn = 1000.0 / mode->refresh_rate;
  }
}

// A frame that was shown waited for the screen; one that drew nothing,
// or that nothing held back, waits here, a sixtieth of a second from
// when its turn began.
static void paced(Uint64 at) {
  Uint64 took = SDL_GetTicksNS() - at;
  if ((!app.drew || took < 3000000 || !waiting) && took < 16000000) {
    SDL_DelayNS(16000000 - took);
  }
}

// ---- frames timed to the screen
//
// A frame that waits for the screen's turn would wait in its queue
// behind others, made a turn or two before it is seen, and what the
// keys and the mouse did is as old in it. Where the GPU says when a
// frame was on the screen (gpu_shown), a frame first waits for the one
// before it to be seen, and then for as long as leaves time to make it
// before the screen's next turn: so it waits behind none, and begins
// as late as it can. How long a frame takes is the longest of the last
// 32 to be made, from the end of the wait until it was given to the
// screen; and it is given `spare` milliseconds more, a millisecond more
// each time a frame that took no longer than that came a turn late,
// and a quarter of one less after 120 that came in time. After a wait
// that the GPU didn't end, as for a window that is away, the next 120
// frames wait for no screen; and where frames that waited for nothing
// but the one before, and took less than half a turn, came a turn late
// 8 times in a row, as where a desktop wants a frame long before the
// screen turns, they wait no more. A frame that took longer, as the
// first ones of an app may, says nothing of the desktop.
static double spare = 3, works[32];
static int nworks, in_time, unsure, late_anyway;
static bool untold;                     // the GPU says nothing of it
static bool unpaced;                    // or frames are late even so
static uint32_t given_frame, asked_frame;
static bool aimed_slept;                // the frame that was timed slept,
static uint64_t aimed_from;             // to come a turn after this,
static double aimed_most, aimed_work;   // given so long, and took so long
static uint64_t frame_began;            // when this frame's wait ended

static void given(uint32_t frame) {
  answered(frame);
  given_frame = frame;
  double work = (SDL_GetTicksNS() - frame_began) / 1e6;
  works[nworks++ % 32] = work;
  if (aimed != frame) aimed = 0;
  aimed_work = work;
}

// For the trace: how a frame is timed now, and why.
static void timing(uint64_t at, const char *why) {
  if (!trace) return;
  fprintf(trace, "%9.1f frame %u %s: a frame is given %.2f ms to "
          "spare%s\n", at / 1e6, asked_frame, why, spare,
          unpaced ? ", and frames are no more timed to the screen" : "");
}

static void timed_to_screen(void) {
  if (untold || !given_frame || given_frame == asked_frame) return;
  asked_frame = given_frame;
  bool pace = waiting && !unsure && !unpaced;
  if (unsure) unsure--;
  uint64_t at = 0;
  int shown = gpu_shown(asked_frame, pace ? 100000000 : 0, &at);
  if (shown < 0) untold = true;
  if (!shown && pace) {
    unsure = 120;
    timing(SDL_GetTicksNS(), "was not seen in a tenth of a second, and "
           "the next 120 are not timed");
  }
  if (shown <= 0 || !at) {
    aimed = 0;
    return;
  }
  saw(asked_frame, at);
  if (aimed == asked_frame) {
    bool late = (at - aimed_from) / 1e6 > 1.5 * screen_turn;
    if (late && aimed_slept && aimed_work <= aimed_most) {
      spare = fmin(spare + 1, screen_turn);
      in_time = 0;
      timing(at, "came a turn late");
    } else if (late && !aimed_slept && aimed_work < screen_turn / 2) {
      unpaced = ++late_anyway == 8;
      if (unpaced) timing(at, "came a turn late for the eighth time");
    } else if (late) {
      in_time = 0;
    } else {
      late_anyway = 0;
      if (++in_time == 120) {
        spare = fmax(spare - 0.25, 0.5);
        in_time = 0;
        timing(at, "came in time, as did the 119 before it");
      }
    }
  }
  aimed = 0;
  if (!pace) return;
  double most = 0;
  for (int k = 0; k < 32 && k < nworks; k++) most = fmax(most, works[k]);
  double wait = screen_turn - most - spare;
  Uint64 from = at + (Uint64)(fmax(wait, 0) * 1e6), now = SDL_GetTicksNS();
  aimed_slept = from > now;
  if (aimed_slept) SDL_DelayPrecise(from - now);
  aimed = gpu_frames + 1;
  aimed_from = at;
  aimed_most = most;
}

// Where frames are counted, an app that is apart makes one when the
// window's thread says so, which then waits until it is made: so what
// was done with the keys and the mouse is in the same frame each time.
static SDL_Semaphore *go_ahead, *made_one;

// What the app's own thread does: the calls that the window's thread
// sends it, in turn, and a frame after them, over and over.
static int apart_runs(void *with) {
  (void)with;
  apart_id = SDL_GetCurrentThreadID();
  while (!apart_over) {
    if (go_ahead && !SDL_WaitSemaphoreTimeout(go_ahead, 50)) continue;
    Uint64 at = SDL_GetTicksNS();
    // the screen is waited for before what was sent is seen to, as the
    // window's own thread waits before it asks the keys and the mouse
    if (!(by_fps > 0)) timed_to_screen();
    gpu_ready();
    frame_began = SDL_GetTicksNS();
    for (;;) {
      SDL_LockMutex(sending);
      bool some = nsent > 0;
      Sent one;
      if (some) {
        one = sent[0];
        memmove(sent, sent + 1, --nsent * sizeof sent[0]);
      }
      SDL_UnlockMutex(sending);
      if (!some || apart_over) break;
      if (one.text) {
        give(one.text, one.length);
        free(one.text);
      }
      if (!strcmp(one.name, "resize") && one.count == 5) {
        gpu_resize((uint32_t)one.numbers[3], (uint32_t)one.numbers[4]);
        app_scale = one.numbers[2];
        called("resize", 3, one.numbers);
      } else called(one.name, one.count, one.numbers);
      if (one.stamp) told(one.stamp);
    }
    if (go_ahead) roomed();
    turn();
    if (!(by_fps > 0)) paced(at);
    if (go_ahead) SDL_SignalSemaphore(made_one);
  }
  return 0;
}

// The keys that have a code of their own (ggg/shell.schwa); any other
// key that types a character is that character.
static int coded(SDL_Keycode key) {
  switch (key) {
    case SDLK_LEFT: return 1;
    case SDLK_RIGHT: return 2;
    case SDLK_UP: return 3;
    case SDLK_DOWN: return 4;
    case SDLK_HOME: return 5;
    case SDLK_END: return 6;
    case SDLK_BACKSPACE: return 8;
    case SDLK_TAB: return 9;
    case SDLK_PAGEUP: return 11;
    case SDLK_PAGEDOWN: return 12;
    case SDLK_RETURN: case SDLK_KP_ENTER: return 13;
    case SDLK_ESCAPE: return 27;
    case SDLK_DELETE: return 127;
    default: return 0;
  }
}

// What a key went down with, a bit each (ggg/shell.schwa).
static int mods(SDL_Keymod with) {
  return (with & SDL_KMOD_SHIFT ? 1 : 0) | (with & SDL_KMOD_CTRL ? 2 : 0)
    | (with & SDL_KMOD_ALT ? 4 : 0) | (with & SDL_KMOD_GUI ? 8 : 0);
}

// A key is told as a browser tells it: by its own code, if it has one,
// or as the character that it types with what is held with it, which
// the keyboard's layout says. The desktop is asked for no text: where
// it has an input method, SDL would ask the method of every key, down
// and up, and a key would be late by as long as the method takes. So
// what takes more keys than one is not typed here: a letter with an
// accent put on it by a key before, or what an input method makes of
// many keys. A key that the app was told of as down is told as up by
// the same code: when it comes up, and when the window is left.

// For the trace: a key was told to the app, having been stamped by SDL
// at `stamp` and seen by the window at `seen`.
static void traced(const char *what, int code, Uint64 stamp, Uint64 seen) {
  if (!trace) return;
  Uint64 now = SDL_GetTicksNS();
  fprintf(trace, "%9.1f key %s %d: %.1f ms from the keyboard to the "
          "window, %.1f ms more to the app\n", now / 1e6, what, code,
          stamp ? (seen - stamp) / 1e6 : 0.0, (now - seen) / 1e6);
  told_at = now;
}

// The character that a key types with what is held with it, as the
// keyboard's layout has it, where SDL knows the key by its place: a
// capital with Shift or Caps Lock, the sign over a digit, what Alt Gr
// gives. The keypad types its digits with Num Lock, and its signs. A
// key that SDL knows by no place, as a test's are, types what it is
// named for, a capital with Shift. 0 for a key that types nothing.
static int typed(SDL_Scancode place, SDL_Keycode key, SDL_Keymod with) {
  SDL_Keycode by = place < SDL_SCANCODE_COUNT
    ? SDL_GetKeyFromScancode(place, with, false) : 0;
  if (by >= 32 && by < 0x110000 && by != SDLK_DELETE) return (int)by;
  switch (key) {
    case SDLK_KP_DIVIDE: return '/';
    case SDLK_KP_MULTIPLY: return '*';
    case SDLK_KP_MINUS: return '-';
    case SDLK_KP_PLUS: return '+';
    case SDLK_KP_EQUALS: return '=';
    default: break;
  }
  if (with & SDL_KMOD_NUM) {
    if (key >= SDLK_KP_1 && key <= SDLK_KP_9) return '1' + (key - SDLK_KP_1);
    if (key == SDLK_KP_0) return '0';
    if (key == SDLK_KP_PERIOD) return '.';
  }
  if (key < 32 || key >= 0x110000 || key == SDLK_DELETE) return 0;
  int code = (int)key;
  if ((with & SDL_KMOD_SHIFT) && code >= 'a' && code <= 'z') code -= 32;
  return code;
}

static void press(SDL_Scancode place, int code, int held, bool again) {
  // what runs in a session can't be made to wait while its app sees to
  // the keys: so Escape and Control-G stop it from here, by the bit
  // that its code looks at
  if (apart && (code == 27 || (code == 103 && (held & 10)))) {
    session_raise(again ? STOP_HELD : STOP_PRESSED);
  }
  int k = 0;
  while (k < ndown && down[k].place != place) k++;
  if (k == ndown && ndown < 64) ndown++;
  if (k < 64) {
    down[k].place = place;
    down[k].code = code;
  }
  call("key", 2, (double)code, (double)held);
}

// A key that the app has as down and the keyboard has as up is told up.
// SDL keeps what the keyboard has, whatever became of its events: it
// has room for so many, and drops what comes when it is full, as when
// frames are slow and a mouse tells of itself thousands of times a
// second; and a key that came up so would be down for the app until
// it was pressed again. A test's keys are at places where SDL knows
// no key (300 and on): those are as the test says.
static void let_go(void) {
  int count = 0;
  const bool *has = SDL_GetKeyboardState(&count);
  for (int k = 0; k < ndown;) {
    int place = (int)down[k].place;
    if (place >= 300 || place >= count || has[place]) {
      k++;
      continue;
    }
    int code = down[k].code;
    down[k] = down[--ndown];
    Uint64 seen = SDL_GetTicksNS();
    call("key-up", 2, (double)code, 0.0);
    traced("let go", code, 0, seen);
  }
}

static void fills(void) {
  SDL_SetWindowFullscreen(
    window, !(SDL_GetWindowFlags(window) & SDL_WINDOW_FULLSCREEN));
}

static bool leaving;
static int held;                // the mouse's buttons that are down

static void happened(const SDL_Event *e) {
  // what the app is told of a key, the mouse or the wheel is timed from
  // when it happened, as SDL stamps it; a test's are stamped now
  Uint32 type = e->type;
  stamping = type == SDL_EVENT_MOUSE_MOTION
    || type == SDL_EVENT_MOUSE_BUTTON_DOWN
    || type == SDL_EVENT_MOUSE_BUTTON_UP || type == SDL_EVENT_MOUSE_WHEEL
    || type == SDL_EVENT_KEY_DOWN || type == SDL_EVENT_KEY_UP
    ? (e->common.timestamp ? e->common.timestamp : SDL_GetTicksNS()) : 0;
  switch (e->type) {
    case SDL_EVENT_QUIT:
    case SDL_EVENT_WINDOW_CLOSE_REQUESTED:
      leaving = true;
      break;
    case SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED:
    case SDL_EVENT_WINDOW_RESIZED:
      sized();
      break;
    case SDL_EVENT_WINDOW_DISPLAY_CHANGED:
      screened();
      break;
    case SDL_EVENT_MOUSE_MOTION:
      if (trace) {
        Uint64 late = SDL_GetTicksNS() - e->motion.timestamp;
        moves++;
        if (late > moves_late) moves_late = late;
      }
      if (holding) {
        at_x += e->motion.xrel;
        at_y += e->motion.yrel;
      } else {
        at_x = e->motion.x;
        at_y = e->motion.y;
      }
      call("pointer", 4, 0.0, at_x / zoom, at_y / zoom, -1.0);
      break;
    case SDL_EVENT_MOUSE_BUTTON_DOWN:
    case SDL_EVENT_MOUSE_BUTTON_UP: {
      // SDL counts the buttons left, middle, right from 1
      bool goes = e->type == SDL_EVENT_MOUSE_BUTTON_DOWN;
      if (goes && held++ == 0) SDL_CaptureMouse(true);
      if (!holding) {
        at_x = e->button.x;
        at_y = e->button.y;
      }
      call("pointer", 4, goes ? 1.0 : 2.0, at_x / zoom, at_y / zoom,
           (double)(e->button.button - 1));
      if (!goes && (held = held > 0 ? held - 1 : 0) == 0) {
        SDL_CaptureMouse(false);
      }
      break;
    }
    case SDL_EVENT_MOUSE_WHEEL: {
      // a notch is a hundred pixels, as a browser says; and SDL counts
      // up and away as more, where a browser counts down and toward
      float way = e->wheel.direction == SDL_MOUSEWHEEL_FLIPPED ? -1 : 1;
      call("wheel", 2, e->wheel.x * 100.0 * way, -e->wheel.y * 100.0 * way);
      break;
    }
    case SDL_EVENT_KEY_DOWN: {
      SDL_Keycode key = e->key.key;
      SDL_Keymod with = e->key.mod;
      if (with & SDL_KMOD_ALT) {
        // not the app's, as in a browser: Alt and the left arrow is
        // back, to the app that was left for this one
        if (key == SDLK_RETURN && !e->key.repeat) fills();
        if (key == SDLK_LEFT && !e->key.repeat && nbefore) {
          snprintf(next, sizeof next, "%s", before[--nbefore]);
        }
        break;
      }
      if (key == SDLK_F11) {
        if (!e->key.repeat) fills();
        break;
      }
      // with Control or Command a key is a command, by the key's own
      // name; else it is what it types
      bool commanded = (with & (SDL_KMOD_CTRL | SDL_KMOD_GUI)) != 0;
      bool named = key >= 32 && key < 0x110000 && key != SDLK_DELETE;
      Uint64 seen = SDL_GetTicksNS();
      int code = coded(key);
      if (!code && commanded && named) code = (int)key;
      if (!code && !commanded) code = typed(e->key.scancode, key, with);
      if (!code) break;
      if (e->key.repeat) {
        // a key that repeats is one that is down: a repeat that comes
        // after its key came up is of no key, and would leave the key
        // down for good
        int k = 0;
        while (k < ndown && down[k].place != e->key.scancode) k++;
        if (k == ndown) {
          traced("again, and not down", code, e->key.timestamp, seen);
          break;
        }
      }
      press(e->key.scancode, code, mods(with), e->key.repeat);
      traced(e->key.repeat ? "again" : "down", code, e->key.timestamp, seen);
      // a copy or a cut takes what the app last offered; a paste is the
      // app's to put where it will
      if (commanded && (key == 'c' || key == 'x') && app.offered
          && app.offered[0]) SDL_SetClipboardText(app.offered);
      if (commanded && key == 'v' && SDL_HasClipboardText()) {
        char *text = SDL_GetClipboardText();
        if (text && text[0] && give(text, strlen(text))) call("paste", 0);
        SDL_free(text);
      }
      break;
    }
    case SDL_EVENT_KEY_UP:
      for (int k = 0; k < ndown; k++) {
        if (down[k].place != e->key.scancode) continue;
        int code = down[k].code;
        down[k] = down[--ndown];
        Uint64 seen = SDL_GetTicksNS();
        call("key-up", 2, (double)code, (double)mods(e->key.mod));
        traced("up", code, e->key.timestamp, seen);
        break;
      }
      break;
    case SDL_EVENT_WINDOW_FOCUS_LOST:
      if (trace) {
        fprintf(trace, "%9.1f the window was left, with %d keys down\n",
                SDL_GetTicksNS() / 1e6, ndown);
      }
      for (int k = 0; k < ndown; k++) {
        call("key-up", 2, (double)down[k].code, 0.0);
      }
      ndown = 0;
      break;
    default:
      break;
  }
  stamping = 0;
}

// ---- for a test: things done with the keys and the mouse, and a
// picture

typedef struct { Uint64 after; SDL_Event event; } Step;
static Step *steps;
static int nsteps, atstep;
static double stepped;          // when the step before was done

static SDL_Keycode keyed(const char *name) {
  return !strcmp(name, "left") ? SDLK_LEFT : !strcmp(name, "right")
    ? SDLK_RIGHT : !strcmp(name, "up") ? SDLK_UP : !strcmp(name, "down")
    ? SDLK_DOWN : !strcmp(name, "return") ? SDLK_RETURN
    : !strcmp(name, "escape") ? SDLK_ESCAPE : !strcmp(name, "space") ? ' '
    : !strcmp(name, "home") ? SDLK_HOME : !strcmp(name, "tab") ? SDLK_TAB
    : !strcmp(name, "backspace") ? SDLK_BACKSPACE
    : (SDL_Keycode)(unsigned char)name[0];
}

static Step *step(Uint64 after, Uint32 type) {
  steps = realloc(steps, (nsteps + 1) * sizeof *steps);
  Step *s = &steps[nsteps++];
  memset(s, 0, sizeof *s);
  s->after = after;
  s->event.type = type;
  return s;
}

static void key_step(Uint64 after, SDL_Keycode key, bool goes,
                     SDL_Keymod with) {
  Step *s = step(after, goes ? SDL_EVENT_KEY_DOWN : SDL_EVENT_KEY_UP);
  s->event.key.key = key;
  // `again:KEY` is a repeat of the key, as a keyboard makes them
  s->event.key.repeat = (with & SDL_KMOD_MODE) != 0;
  with &= ~SDL_KMOD_MODE;
  // a place on the keyboard, made up, one for each key: SDL knows no
  // key there, so the key types what it is named for
  s->event.key.scancode = (SDL_Scancode)(300 + (key & 127));
  s->event.key.mod = with;
}

// strtok_r, here and in what else the host cuts up: where strtok is, is
// the same for every thread, and a GPU's driver uses it too, in threads
// of its own that make shaders: a list was cut short by one now and then
static void planned(char *list) {
  Uint64 wait = 0;
  char *left;
  for (char *one = strtok_r(list, ",", &left); one;
       one = strtok_r(NULL, ",", &left)) {
    char *rest = strchr(one, ':');
    if (rest) *rest++ = 0;
    else rest = "";
    float x = 0, y = 0;
    // how far the mouse went is from where the step before left it
    static float was_x, was_y;
    sscanf(rest, "%f:%f", &x, &y);
    if (!strcmp(one, "wait")) wait += (Uint64)x;
    else if (!strcmp(one, "mouse")) {
      Step *s = step(wait + 40, SDL_EVENT_MOUSE_MOTION);
      s->event.motion.x = was_x;
      s->event.motion.y = was_y;
      s->event.motion.xrel = x * zoom;
      s->event.motion.yrel = y * zoom;
      wait = 0;
    } else if (!strcmp(one, "move") || !strcmp(one, "click")
               || !strcmp(one, "right")) {
      Step *s = step(wait + 40, SDL_EVENT_MOUSE_MOTION);
      s->event.motion.x = x * zoom;
      s->event.motion.y = y * zoom;
      s->event.motion.xrel = x * zoom - was_x;
      s->event.motion.yrel = y * zoom - was_y;
      was_x = x * zoom;
      was_y = y * zoom;
      if (strcmp(one, "move")) {
        for (int goes = 1; goes >= 0; goes--) {
          s = step(goes ? 0 : 60, goes ? SDL_EVENT_MOUSE_BUTTON_DOWN
                   : SDL_EVENT_MOUSE_BUTTON_UP);
          s->event.button.x = x * zoom;
          s->event.button.y = y * zoom;
          s->event.button.button = one[0] == 'c' ? 1 : 3;
        }
      }
      wait = 0;
    } else if (!strcmp(one, "wheel")) {
      step(wait + 40, SDL_EVENT_MOUSE_WHEEL)->event.wheel.y = x;
      wait = 0;
    } else if (!strcmp(one, "key") || !strcmp(one, "up")) {
      SDL_Keycode key = keyed(rest);
      key_step(wait + 40, key, one[0] == 'k', 0);
      wait = 0;
    } else if (!strcmp(one, "held")) {
      // a key that went down at its own place on the keyboard, with no
      // keyboard that has it down: one whose coming up was never told
      SDL_Keycode key = keyed(rest);
      Step *s = step(wait + 40, SDL_EVENT_KEY_DOWN);
      s->event.key.key = key;
      s->event.key.scancode = SDL_GetScancodeFromKey(key, NULL);
      wait = 0;
    } else if (!strcmp(one, "again")) {
      // a repeat of a key, with no word of whether the key is down
      key_step(wait + 40, keyed(rest), true, SDL_KMOD_MODE);
      wait = 0;
    } else if (!strcmp(one, "type")) {
      for (const char *c = rest; *c; c++) {
        SDL_Keycode key = (SDL_Keycode)(unsigned char)*c;
        key_step(wait + 10, key, true, 0);
        key_step(0, key, false, 0);
        wait = 0;
      }
    } else if (!strcmp(one, "back")) {
      key_step(wait + 40, SDLK_LEFT, true, SDL_KMOD_LALT);
      key_step(0, SDLK_LEFT, false, SDL_KMOD_LALT);
      wait = 0;
    } else if (!strcmp(one, "resize")) {
      Step *s = step(wait + 40, SDL_EVENT_USER);
      s->event.user.code = (Sint32)x << 16 | (Sint32)y;
      wait = 0;
    } else {
      fprintf(stderr, "ggg: %s is not a step\n", one);
      exit(2);
    }
  }
  step(wait, SDL_EVENT_LAST);     // what is waited after the last
}

// Does the steps that are due, each as SDL would tell it. Returns
// whether all are done.
static bool steps_done(void) {
  // by a clock of the frames' own each is due at a time of its own, and
  // done before the first frame that is no sooner
  while (atstep < nsteps
         && test_ms() - stepped >= (double)steps[atstep].after - 1e-6) {
    Step *s = &steps[atstep++];
    stepped = by_fps > 0 ? stepped + (double)s->after : test_ms();
    if (s->event.type == SDL_EVENT_USER) {
      SDL_SetWindowSize(window, (int)((s->event.user.code >> 16) * zoom),
                        (int)((s->event.user.code & 0xffff) * zoom));
    } else if (s->event.type != SDL_EVENT_LAST) {
      happened(&s->event);
    }
  }
  return atstep >= nsteps;
}

static const char *shot;        // the file a picture is written to
static bool shot_done;
static bool unpictured;         // a picture that was asked for is not there
static float pixel[2] = { -1, -1 };     // a place whose color is said

// Writes a picture, a PNG. One of many, `soon`, is written several times
// sooner, for a file that is a little longer. Returns whether it is
// there.
static bool picture(const char *path, bool soon, uint32_t w, uint32_t h,
                    const uint8_t *pixels) {
  png_image image;
  memset(&image, 0, sizeof image);
  image.version = PNG_IMAGE_VERSION;
  image.width = w;
  image.height = h;
  image.format = PNG_FORMAT_RGBA;
  if (soon) image.flags = PNG_IMAGE_FLAG_FAST;
  if (png_image_write_to_file(&image, path, 0, pixels, 0, NULL)) return true;
  fprintf(stderr, "ggg: no picture at %s: %s\n", path, image.message);
  unpictured = true;
  return false;
}

static void pictured(uint32_t w, uint32_t h, const uint8_t *pixels) {
  if (pixel[0] >= 0) {
    uint32_t x = (uint32_t)(pixel[0] * app_scale);
    uint32_t y = (uint32_t)(pixel[1] * app_scale);
    const uint8_t *at = pixels + 4 * ((size_t)(y < h ? y : h - 1) * w
                                      + (x < w ? x : w - 1));
    printf("pixel %u %u %u\n", at[0], at[1], at[2]);
  }
  if (shot) picture(shot, false, w, h, pixels);
  shot_done = true;
}

// ---- frames that are counted
//
// A frame is a turn of the app's, whether it draws or leaves the screen
// as it was: the picture of one that draws nothing is the one before's.
// By a clock of the frames' own, frame k is k/fps of a second after
// --start. An app that is wanted from a time on runs until then from its
// beginning, at the same rate, in frames that are numbered below 0: so
// one that adds up the time between its frames is where it would be.
static const char *record;      // the folder that each is written to
static double by_start;         // the first one's time, in seconds
static int64_t frame_next;      // which is made next
static struct { uint8_t *pixels; uint32_t w, h; size_t room; } newest;

static void keep(uint32_t w, uint32_t h, const uint8_t *pixels) {
  size_t size = (size_t)w * h * 4;
  if (size > newest.room) {
    newest.pixels = realloc(newest.pixels, size);
    newest.room = size;
  }
  memcpy(newest.pixels, pixels, size);
  newest.w = w;
  newest.h = h;
}

static double begins_ms(int64_t frame) {
  return fmax(0, 1000 * (by_start + (double)frame / by_fps));
}

// A frame was made. Returns whether another is wanted.
static bool goes_on(void) {
  int64_t was = frame_next++;
  if (app.stopped[0]) return false;
  if (was < 0 || !frames_wanted) return true;
  bool ends = was + 1 == frames_wanted;
  bool shown = ends && (shot || pixel[0] >= 0);
  if ((record || shown) && !newest.pixels) {
    fprintf(stderr, "ggg: no picture of frame %lld: the app has drawn "
            "nothing yet, or this screen's frames can't be read\n",
            (long long)was);
    unpictured = true;
    return false;
  }
  if (record) {
    char path[4200];
    snprintf(path, sizeof path, "%s/%05lld.png", record, (long long)was);
    if (!picture(path, true, newest.w, newest.h, newest.pixels)) return false;
  }
  if (shown) pictured(newest.w, newest.h, newest.pixels);
  return !ends;
}

// What a test is told as it ends of what is not as it asked: steps that
// the last frame came before; and a longer recording's pictures, which
// would be taken for this one's.
static void frames_ended(void) {
  if (atstep < nsteps) {
    fprintf(stderr, "ggg: the last frame came before %d of the steps\n",
            nsteps - atstep);
  }
  char path[4200];
  if (record) {
    snprintf(path, sizeof path, "%s/%05u.png", record, frames_wanted);
    if (SDL_GetPathInfo(path, NULL)) {
      fprintf(stderr, "ggg: %s and what follows it are of a recording "
              "before this one\n", path);
    }
  }
}

// The number that an option of a test's says, which is `least` or more.
static double said_number(const char *name, const char *said, double least) {
  char *end;
  double value = strtod(said, &end);
  if (end > said && !*end && value >= least && value < 1e9) return value;
  fprintf(stderr, "ggg: %s %s: it is a number, %g or more\n", name, said,
          least);
  exit(2);
}

// ---- a program: a module that is run once, with no window

// Whether the module that was loaded is one.
static bool is_program(void) {
  return names(app.module, NULL, "main") && !names(app.module, NULL, "frame");
}

// Runs it, and returns its status: what its main returned; or 70, as
// tools/run.mjs has it, where it stopped, which is said. One that uses
// the GPU can't do without: a shader that this GPU refuses ends it too.
static int program(void) {
  programmed = true;
  // a pipe whose reader is gone makes a write fail, which it is told
  signal(SIGPIPE, SIG_IGN);
  if (names(app.module, "gpu", NULL) && !gpu_begin(NULL, 0, 0)) {
    fprintf(stderr, "ggg: %s can't run here: it uses a GPU, and there is "
            "none\n", app.name);
    return 1;
  }
  if (!start() || gpu_refused) return 1;
  wasmtime_extern_t item;
  wasmtime_val_t result = { .kind = WASMTIME_I32 };
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error = NULL;
  if (wasmtime_instance_export_get(app.context, &app.instance, "main", 4,
                                   &item)
      && item.kind == WASMTIME_EXTERN_FUNC) {
    error = wasmtime_func_call(app.context, &item.of.func, NULL, 0, &result,
                               1, &trap);
  }
  fflush(stdout);
  if (error || trap) return program_stopped(trap, error);
  // its threads, if any are left asleep, end with it
  gpu_end();
  return gpu_refused ? 1 : result.of.i32;
}

// ---- the host's own command

// What `--help` says.
static const char usage[] =
  "out/ggg [APP] [options] [-- ARGS...]\n"
  "\n"
  "Runs APP, a module built into out/ (./build makes them), or the path\n"
  "of one; the directory of the demos if none is named. What follows\n"
  "-- is the app's own: it reads it as a program reads its arguments\n"
  "(ggg/program.schwa, arg-count and arg).\n"
  "\n"
  "An APP that is a program, with a main and no frames, is run with no\n"
  "window, and what its main returns is the status. It has the GPU, to\n"
  "compute with, and none of these options.\n"
  "\n"
  "  --size WxH      the window, in the desktop's units (960x600)\n"
  "  --scale N       the screen's pixels to one of those\n"
  "  --fullscreen    fills the screen\n"
  "  --mute          nothing is heard\n"
  "  --hidden        the window is never shown: for a test, with --ms\n"
  "  --ms N          runs so many milliseconds after the steps, and\n"
  "                  says what was done (below), for a test\n"
  "  --do STEPS      does the steps, one after another, as the keys and\n"
  "                  the mouse would; places are the window's own\n"
  "  --shot FILE     a picture of the last frame, a PNG\n"
  "  --pixel X:Y     says the color of a pixel of the last frame\n"
  "  --turn MS       takes the screen's turn to be so long\n"
  "  --frames N      ends after the app's Nth frame, whatever the steps:\n"
  "                  --shot and --pixel are of that one\n"
  "  --fps R         a clock that goes a second in R frames, however\n"
  "                  long one takes to make: the app's, the steps' and\n"
  "                  --ms's; nothing is heard, or waits for the screen\n"
  "  --record DIR    writes each of the N frames, DIR/00000.png on\n"
  "  --start S       counts them from S seconds on: the app runs until\n"
  "                  then at the same rate, and nothing is written\n"
  "\n"
  "Steps, separated by commas:\n"
  "  wait:MS         waits so long before the next\n"
  "  move:X:Y        the mouse goes to a place\n"
  "  click:X:Y       goes there, and the left button goes down and up\n"
  "  right:X:Y       the same, of the right button\n"
  "  mouse:DX:DY     moves by so much, as a held pointer is told\n"
  "  wheel:N         the wheel turns, N up, -N down\n"
  "  key:NAME        a key goes down: a character, or left, right, up,\n"
  "                  down, return, escape, space, home, tab, backspace\n"
  "  up:NAME         it comes up\n"
  "  held:NAME       goes down, as one that the keyboard never says\n"
  "                  came up\n"
  "  again:NAME      repeats, as a key that is held does\n"
  "  type:TEXT       each character goes down and up\n"
  "  back            Alt and left: back to the app left from\n"
  "  resize:W:H      the window becomes so big\n"
  "\n"
  "With --ms, it says at the end, in a line of JSON: frames, how many\n"
  "were drawn; records, how many records the last of them had; took, how\n"
  "many ms the last took to make, the app's code and the GPU's work, the\n"
  "wait for the screen not in it; mean, the same at the mean, of all;\n"
  "own, the ms of the app's own code in a frame at the mean, the host's\n"
  "functions that it called not in it; waits, whether frames wait for\n"
  "the screen (\"only\" where the GPU has no other way); latency, how\n"
  "many ms what was done with the keys and the mouse took to be given to\n"
  "the screen, and to be on it, at the mean, -1 where nothing was or it\n"
  "is not known; sound, if anything was heard: how many frames of it,\n"
  "and the loudest, of 1, heard or not. Its status is 1 where the app\n"
  "stopped or a shader was refused.\n";

static const char *option(int *argc, char **argv, const char *name,
                          bool valued) {
  for (int k = 1; k < *argc; k++) {
    if (strcmp(argv[k], name)) continue;
    const char *value = valued && k + 1 < *argc ? argv[k + 1] : "";
    int gone = valued && k + 1 < *argc ? 2 : 1;
    memmove(argv + k, argv + k + gone, (*argc - k - gone) * sizeof *argv);
    *argc -= gone;
    return value;
  }
  return NULL;
}

// The engine that runs the modules.
static wasm_engine_t *engine_of(void) {
  wasm_config_t *config = wasm_config_new();
  wasmtime_config_wasm_tail_call_set(config, true);
#ifdef WASMTIME_FEATURE_COMPILER
  wasmtime_config_wasm_exceptions_set(config, true);
  wasmtime_config_wasm_threads_set(config, true);
  wasmtime_config_shared_memory_set(config, true);
#else
  // as the code that it runs was compiled (ahead)
  wasmtime_config_memory_init_cow_set(config, false);
#endif
  return wasm_engine_new_with_config(config);
}

int main(int argc, char **argv) {
  now_begin();
  telling = SDL_CreateMutex();
  sending = SDL_CreateMutex();
#ifdef WASMTIME_MODULE_WITHIN
  // where the one module in this is a program, what follows is all its
  // own
  engine = engine_of();
  if (!load(wasmtime_module_named())) return 1;
  if (is_program()) {
    app_argv = argv + 1;
    app_argc = argc - 1;
    return program();
  }
#endif
  // what follows -- is the app's own, and none of the options below
  for (int k = 1; k < argc; k++) {
    if (strcmp(argv[k], "--")) continue;
    app_argv = argv + k + 1;
    app_argc = argc - k - 1;
    argc = k;
    break;
  }
  if (option(&argc, argv, "--help", false)
      || option(&argc, argv, "-h", false)) {
    fputs(usage, stdout);
    return 0;
  }
  const char *size = option(&argc, argv, "--size", true);
  const char *scale = option(&argc, argv, "--scale", true);
  const char *ms = option(&argc, argv, "--ms", true);
  const char *turned = option(&argc, argv, "--turn", true);
  if (turned) {
    screen_turn = strtod(turned, NULL);
    turn_said = true;
  }
  const char *doing = option(&argc, argv, "--do", true);
  const char *many = option(&argc, argv, "--frames", true);
  const char *rate = option(&argc, argv, "--fps", true);
  const char *from = option(&argc, argv, "--start", true);
  record = option(&argc, argv, "--record", true);
  if (many) frames_wanted = (uint32_t)said_number("--frames", many, 1);
  if (rate) by_fps = said_number("--fps", rate, 0.001);
  if (from) by_start = said_number("--start", from, 0);
  if ((record || from) && !(rate && many)) {
    fprintf(stderr, "ggg: %s wants --fps R and --frames N: how many frames, "
            "and how many to a second\n", record ? "--record" : "--start");
    return 2;
  }
  shot = option(&argc, argv, "--shot", true);
  const char *place = option(&argc, argv, "--pixel", true);
  if (place) sscanf(place, "%f:%f", &pixel[0], &pixel[1]);
  bool fullscreen = option(&argc, argv, "--fullscreen", false);
  bool hidden = option(&argc, argv, "--hidden", false);
  unseen = hidden;
  // a clock of the frames' own is not the one that is heard by
  muted = option(&argc, argv, "--mute", false) || by_fps > 0;
  // an option that is none of those is said to be, and not taken for
  // the name of an app
  for (int k = 1; k < argc; k++) {
    if (argv[k][0] != '-' || !strcmp(argv[k], "--ahead")) continue;
    fprintf(stderr, "ggg: %s is no option of this program's: --help says "
            "what they are\n", argv[k]);
    return 2;
  }
#ifdef WASMTIME_MODULE_WITHIN
  // a program that is one app runs that one
  const char *name = argc > 1 ? argv[1] : wasmtime_module_named();
#else
  const char *name = argc > 1 ? argv[1] : "demos";
#endif
  // the modules that a host of SPIR-V runs are made beside the others,
  // and so are those that a host of Metal's language runs
  if (gpu_shading() == 2) snprintf(modules, sizeof modules, "out/spirv");
  if (gpu_shading() == 4) snprintf(modules, sizeof modules, "out/msl");
#ifdef WASMTIME_FEATURE_COMPILER
  // --ahead NAME...: compiles each module for the program whose engine
  // has no compiler, and writes its code beside it, NAME.cwasm
  if (argc > 2 && !strcmp(argv[1], "--ahead")) {
    int failed = 0;
    for (int k = 2; k < argc; k++) failed |= !ahead(argv[k]);
    return failed;
  }
#endif
  // a module by its path is found where it is, and so are the apps
  // that it leaves for
  static char named[200];
  const char *slash = strrchr(name, '/');
  if (slash || strstr(name, ".wasm")) {
    snprintf(modules, sizeof modules, "%.*s",
             slash ? (int)(slash - name) : 1, slash ? name : ".");
    snprintf(named, sizeof named, "%s", slash ? slash + 1 : name);
    char *dot = strstr(named, ".wasm");
    if (dot) *dot = 0;
    name = named;
  }
  int w = 960, h = 600;
  if (size) sscanf(size, "%dx%d", &w, &h);
  if (!engine) engine = engine_of();
  if (!load(name)) return 1;
  if (is_program()) return program();

#ifdef __linux__
  // the window is X11's: Dawn is given its display and its number
  SDL_SetHint(SDL_HINT_VIDEO_DRIVER, "x11,wayland");
#endif
  if (!SDL_Init(SDL_INIT_VIDEO | SDL_INIT_AUDIO)) {
    fprintf(stderr, "ggg: no window here: %s\n", SDL_GetError());
    return 1;
  }
  // an app is as large in the window as in a page, by how many of the
  // screen's pixels the desktop has to one of its own units. SDL says
  // that two ways: as the display's scale where it counts a window in
  // pixels (X11), and as its density where it counts one in the
  // desktop's units (a Mac, whose scale it says is 1); the greater is
  // it. --scale says it in the desktop's place. A window's size is
  // asked in SDL's units, of which there are `zoom` to one of the
  // app's
  SDL_DisplayID screen = SDL_GetPrimaryDisplay();
  const SDL_DisplayMode *mode = SDL_GetCurrentDisplayMode(screen);
  float dense = mode && mode->pixel_density > 0 ? mode->pixel_density : 1;
  float content = SDL_GetDisplayContentScale(screen);
  float pixels = scale ? strtof(scale, NULL)
    : content > dense ? content : dense;
  if (!(pixels > 0)) pixels = 1;
  zoom = pixels / dense;
  window = SDL_CreateWindow(
    name, (int)(w * zoom), (int)(h * zoom),
    SDL_WINDOW_RESIZABLE | SDL_WINDOW_HIGH_PIXEL_DENSITY | gpu_window()
    | (hidden ? SDL_WINDOW_HIDDEN : 0)
    | (fullscreen ? SDL_WINDOW_FULLSCREEN : 0));
  if (!window) {
    fprintf(stderr, "ggg: no window here: %s\n", SDL_GetError());
    return 1;
  }
  // and by the window's own density, where that is another
  float density = SDL_GetWindowPixelDensity(window);
  if (density > 0 && density != dense) {
    zoom = pixels / density;
    SDL_SetWindowSize(window, (int)(w * zoom), (int)(h * zoom));
  }
  screened();
  int pw, ph;
  SDL_GetWindowSizeInPixels(window, &pw, &ph);
  if (!gpu_begin(window, pw, ph)) {
    fprintf(stderr, "ggg: there is no GPU to draw with here\n");
    return 1;
  }
  const char *traced_to = getenv("GGG_TRACE");
  if (traced_to && traced_to[0]) trace = fopen(traced_to, "w");
  if (trace) {
    setvbuf(trace, NULL, _IOLBF, 0);
    fprintf(trace, "%s, on SDL's %s; times are in milliseconds\n", name,
            SDL_GetCurrentVideoDriver());
  }
  Uint64 said_at = SDL_GetTicksNS();

  if (record && !SDL_CreateDirectory(record)) {
    fprintf(stderr, "ggg: no folder %s: %s\n", record, SDL_GetError());
    return 1;
  }
  if (by_fps > 0) {
    // the frames before the first that is wanted; none of them waits for
    // the screen
    frame_next = -(int64_t)floor(by_start * by_fps + 1e-6);
    by_ms = begins_ms(frame_next);
    if (gpu_waits(false)) waiting = false;
  }
  if (frames_wanted || by_fps > 0) {
    go_ahead = SDL_CreateSemaphore(0);
    made_one = SDL_CreateSemaphore(0);
  }
  if (!begin(name)) return 1;

  if (doing) {
    char *list = strdup(doing);
    planned(list);
  }
  double began = by_fps > 0 ? 0 : test_ms();
  double lets = ms ? strtod(ms, NULL) : frames_wanted ? 0 : 1500;
  stepped = began + lets;         // the steps begin once it has run so long
  bool testing = shot || doing || ms || pixel[0] >= 0 || frames_wanted;
  while (!leaving) {
    Uint64 at = SDL_GetTicksNS();
    // the screen's room for a frame is waited for before the keys and
    // the mouse are asked, not after it: what they did is then as new
    // in the frame as it can be; and where the GPU says when a frame
    // is on the screen, for the one before to be seen, and then until
    // it is time to make this one. An app that is apart draws in its
    // own thread, and waits there
    if (by_fps > 0) by_ms = begins_ms(frame_next);
    if (!apart) {
      if (!(by_fps > 0)) timed_to_screen();
      gpu_ready();
      frame_began = SDL_GetTicksNS();
    }
    SDL_Event e;
    Uint64 asked = SDL_GetTicksNS();
    while (SDL_PollEvent(&e)) happened(&e);
    let_go();
    if (trace && SDL_GetTicksNS() - asked > 4000000) {
      // SDL asks an input method of a key in here, and waits for it
      fprintf(trace, "%9.1f the window was %.1f ms at its events\n",
              SDL_GetTicksNS() / 1e6, (SDL_GetTicksNS() - asked) / 1e6);
    }
    bool over = testing && test_ms() >= began + lets && steps_done();
    if (frames_wanted) {
      if (record || shot || pixel[0] >= 0) gpu_read(keep);
    } else if (over) {
      if (!(shot || pixel[0] >= 0) || shot_done || app.stopped[0]) break;
      gpu_read(pictured);
    }
    // an app that is apart has its turns in its own thread
    if (!apart) {
      if (go_ahead) roomed();
      turn();
    } else if (go_ahead) {
      SDL_SignalSemaphore(go_ahead);
      while (!SDL_WaitSemaphoreTimeout(made_one, 4)) SDL_PumpEvents();
    }
    if (!goes_on()) break;
    if (trace && SDL_GetTicksNS() - said_at > 1000000000 && moves) {
      fprintf(trace, "%9.1f the mouse: %llu moves, the latest %.1f ms "
              "from the mouse to the window\n", SDL_GetTicksNS() / 1e6,
              (unsigned long long)moves, moves_late / 1e6);
      moves = moves_late = 0;
      said_at = SDL_GetTicksNS();
    }
    if (cursor) {
      // a window that is never shown holds nobody's mouse: its test
      // says how far the mouse went, and that is all there is to it
      if ((cursor == 3) != holding) {
        holding = cursor == 3;
        if (!unseen) SDL_SetWindowRelativeMouseMode(window, holding);
      }
      if (cursor == 1) SDL_ShowCursor();
      else SDL_HideCursor();
      cursor = 0;
    }
    if (retitle) {
      retitle = false;
      char title[WHY_MOST + 220];
      snprintf(title, sizeof title, "%s stopped: %s", app.name, app.stopped);
      SDL_SetWindowTitle(window, title);
    }
    if (thread_stopped[0]) {
      // what a thread was at is half done, and what waits for it may
      // wait for good
      stop(thread_stopped);
      thread_stopped[0] = 0;
    }
    if (next[0]) {
      // the app has returned from where it asked to be left
      char to[200];
      memcpy(to, next, sizeof to);
      next[0] = 0;
      begin(to);
    }
    // the app's thread is sent what happens as it happens
    if (apart && !go_ahead) SDL_WaitEventTimeout(NULL, 4);
    else if (!apart && !(by_fps > 0)) paced(at);
  }
  if (frames_wanted) frames_ended();
  if (testing) {
    uint64_t frames;
    float loudest;
    // with how long the last frame took to make, and a frame at the
    // mean, and whether frames wait for the screen
    printf("{\"frames\":%u,\"records\":%u,\"took\":%.3f,\"mean\":%.3f,"
           "\"own\":%.4f,\"waits\":%s",
           gpu_frames, gpu_records, gpu_took,
           took_count ? took_sum / (double)took_count : -1.0,
           own_count ? (double)own_sum / (double)own_count / 1e6 : -1.0,
           waits_only ? "\"only\"" : waiting ? "true" : "false");
    // and how long what happened took to be given to the screen, and to
    // be seen, at the mean, or -1
    printf(",\"latency\":[%.2f,%.2f]",
           all_told[0].count ? all_told[0].sum / all_told[0].count : -1.0,
           all_told[1].count ? all_told[1].sum / all_told[1].count : -1.0);
    if (sound_told(&frames, &loudest)) {
      printf(",\"sound\":{\"frames\":%llu,\"loudest\":%g}",
             (unsigned long long)frames, loudest);
    }
    printf("}\n");
    if (app.stopped[0]) printf("stopped: %s\n", app.stopped);
  }
  int status = app.stopped[0] || gpu_refused || unpictured ? 1 : 0;
  leave();
  gpu_end();
  SDL_DestroyWindow(window);
  SDL_Quit();
  return status;
}
