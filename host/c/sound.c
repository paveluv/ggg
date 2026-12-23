// host/c/sound.c - a module's sound side, in the host in C: an instance of
// the module of its own, with a memory of its own, in the thread that
// the sound device calls (ggg/sound.schwa). SDL's device asks for more
// frames as it plays, and is given what the instance makes; the
// window's thread hands over the records that the module's game side
// says, and the device's thread writes them where the instance has
// room. No sample is made here: a host has the device, and knows
// nothing of what is heard.
//
// No key has to go down first, as in a browser: a window is heard from
// the start. Muted, no device is opened: the frames are made in the
// window's thread, as many as the time that has passed, and nobody
// hears them, which is how a test has it.

#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <SDL3/SDL.h>
#include "host.h"

#define RATE 48000
#define BLOCK 256               // the frames made at a time

static wasmtime_module_t *module;
static Made side;               // the instance, once its thread has made it
static bool made, stopped, muted;
static SDL_AudioStream *stream;
static SDL_Mutex *lock;
static struct { uint8_t *bytes; uint32_t size; } said[256];
static int nsaid;
static uint64_t frames;         // made so far
static float loudest;           // among them, since it was last asked
static Uint64 turned;           // when frames were last made, muted

// the sound side's own log
static void logged(const wasmtime_val_t *a, wasmtime_val_t *r) {
  (void)r;
  uint32_t length;
  const uint8_t *text = host_import_string((uint32_t)a[0].of.i32, &length);
  if (text) printf("%.*s\n", length > INT_MAX ? INT_MAX : (int)length,
                   (const char *)text);
}

static const Hosted HOSTS[] = { { "host", "log", logged, "i", "" } };

static void stop(const char *name, const char *why) {
  fprintf(stderr, "ggg: its sound: %s: %s\n", name, why);
  stopped = true;
}

// Calls a function of the sound side's that takes two numbers, or one,
// and gives an address. If it stops, by a trap or by what it throws,
// that is said, and it is not called again.
static bool asked(const char *name, int32_t first, float second, int count,
                  uint32_t *at) {
  wasmtime_extern_t item;
  if (!wasmtime_instance_export_get(side.context, &side.instance, name,
                                    strlen(name), &item)) return false;
  if (item.kind != WASMTIME_EXTERN_FUNC) {
    stop(name, "the sound export is not a function");
    return false;
  }
  wasmtime_val_t args[2], result;
  args[0].kind = WASMTIME_I32;
  args[0].of.i32 = first;
  args[1].kind = WASMTIME_F32;
  args[1].of.f32 = second;
  wasm_trap_t *trap = NULL;
  wasmtime_error_t *error = wasmtime_func_call(
    side.context, &item.of.func, args, count, &result, 1, &trap);
  if (!error && !trap) {
    if (result.kind != WASMTIME_I32) {
      stop(name, "the sound export did not return a memory address");
      return false;
    }
    *at = (uint32_t)result.of.i32;
    return true;
  }
  wasm_byte_vec_t why = { 0 };
  if (trap) wasm_trap_message(trap, &why);
  else wasmtime_error_message(error, &why);
  fprintf(stderr, "ggg: its sound: %.*s\n", (int)why.size, why.data);
  wasm_byte_vec_delete(&why);
  if (trap) wasm_trap_delete(trap);
  if (error) wasmtime_error_delete(error);
  stopped = true;
  return false;
}

// Has the sound side make so many frames, in the thread that this is
// called in, which is the only one that the instance is ever in; and
// hands them to `stream`, if there is one. The records that were said
// meanwhile are written to it first.
static void fill(int wanted) {
  if (stopped) return;
  if (!made) {
    made = true;
    if (!host_made(module, HOSTS, 1, NULL, &side, "its sound")) {
      stopped = true;
      return;
    }
  }
  SDL_LockMutex(lock);
  int count = nsaid;
  struct { uint8_t *bytes; uint32_t size; } taken[256];
  memcpy(taken, said, sizeof said[0] * count);
  nsaid = 0;
  SDL_UnlockMutex(lock);
  for (int k = 0; k < count; k++) {
    uint32_t to = 0;
    if (!stopped && asked("sound-room", (int32_t)taken[k].size, 0, 1, &to)
        && to) {
      uint8_t *out = guest_span(host_memory(&side), to, taken[k].size);
      if (out) memcpy(out, taken[k].bytes, taken[k].size);
      else stop("sound-room",
                "the sound export returned an invalid memory range");
    }
    free(taken[k].bytes);
  }
  for (; wanted > 0 && !stopped; wanted -= BLOCK) {
    uint32_t at = 0;
    if (!asked("sound-fill", BLOCK, RATE, 2, &at)) return;
    size_t size = BLOCK * 2 * sizeof(float);
    const uint8_t *data = guest_span(host_memory(&side), at, size);
    if (!data || at % _Alignof(float)) {
      stop("sound-fill", "the sound export returned an invalid memory range");
      return;
    }
    const float *samples = (const float *)data;
    float most = loudest;
    for (int k = 0; k < BLOCK * 2; k++) {
      float size = samples[k] < 0 ? -samples[k] : samples[k];
      if (size > most) most = size;
    }
    loudest = most;
    frames += BLOCK;
    if (stream) SDL_PutAudioStreamData(stream, samples, (int)size);
  }
}

// The device asks for more: so many bytes, of eight to a frame.
static void wanted(void *with, SDL_AudioStream *to, int more, int total) {
  (void)with; (void)to; (void)total;
  if (more > 0) fill((more + 7) / 8);
}

// Begins the sound of a module that has a sound side. `now` is the
// time, in billionths of a second, of the clock that sound_turn is told.
void sound_begin(wasmtime_module_t *of, bool mute, uint64_t now) {
  module = of;
  muted = mute;
  made = stopped = false;
  frames = 0;
  loudest = 0;
  if (!lock) lock = SDL_CreateMutex();
  turned = now;
  if (mute) return;
  SDL_AudioSpec as = { SDL_AUDIO_F32, 2, RATE };
  stream = SDL_OpenAudioDeviceStream(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK, &as,
                                     wanted, NULL);
  if (!stream) {
    fprintf(stderr, "ggg: its sound: no device plays it (%s)\n",
            SDL_GetError());
    muted = true;
    return;
  }
  SDL_ResumeAudioStreamDevice(stream);
}

// Records from the game side, which are copied: the bytes are the
// module's to write over.
void sound_say(const uint8_t *records, uint32_t bytes) {
  if (!module || stopped || !bytes) return;
  uint8_t *copy = malloc(bytes);
  if (!copy) return;
  memcpy(copy, records, bytes);
  SDL_LockMutex(lock);
  if (nsaid < 256) {
    said[nsaid].bytes = copy;
    said[nsaid++].size = bytes;
    copy = NULL;
  }
  SDL_UnlockMutex(lock);
  free(copy);
}

// A turn of the window's thread: with no device, the frames of the
// time that has passed are made here.
void sound_turn(uint64_t now) {
  if (!module || !muted) return;
  int owed = (int)((now - turned) * RATE / 1000000000ull);
  if (owed > RATE / 10) owed = RATE / 10;
  owed -= owed % BLOCK;
  if (owed < BLOCK) return;
  turned += (Uint64)owed * 1000000000ull / RATE;
  if (now - turned > 200000000ull) turned = now;
  fill(owed);
}

// The window is not seen, or is again: nothing is heard of one that
// isn't, and the sound goes on from where it was.
void sound_hide(bool is) {
  if (!stream) return;
  if (is) SDL_PauseAudioStreamDevice(stream);
  else SDL_ResumeAudioStreamDevice(stream);
}

// For a test: how many frames have been made, and the loudest sample
// among them since this was last asked. Returns whether there is a
// sound side.
bool sound_told(uint64_t *count, float *most) {
  if (!module) return false;
  *count = frames;
  *most = loudest;
  loudest = 0;
  return true;
}

// The app is left: its device is another's to have.
void sound_end(void) {
  if (stream) SDL_DestroyAudioStream(stream);
  stream = NULL;
  if (made && side.store) wasmtime_store_delete(side.store);
  memset(&side, 0, sizeof side);
  for (int k = 0; k < nsaid; k++) free(said[k].bytes);
  nsaid = 0;
  module = NULL;
  made = false;
}
