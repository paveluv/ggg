// host/c/gpu.h - what the host in C asks of its GPU, whichever library
// that is by: a module's shaders, the frame that is drawn of its
// records, and what a module does with buffers and textures of its
// own, with passes onto them and with shaders that compute
// (ggg/gpu.schwa). Three say it: gpu-webgpu.c and own-webgpu.c, to a
// library that is WebGPU, which takes a module's shaders in WGSL;
// gpu-vulkan.c and own-vulkan.c, to Vulkan itself, which takes them in
// SPIR-V; and gpu-metal.m and own-metal.m, to Metal itself, on a Mac,
// which takes them in MSL. A program has one of the three.
//
// A frame is drawn in layers, one over another: an app's own frame is
// one, and what an app shows of something else is another. Each layer
// has its shaders, its glyphs and its buffers.

#ifndef GGG_GPU_H
#define GGG_GPU_H

#include "host.h"

struct SDL_Window;

// A layer of the frame, by its name: "app", or "pane".
typedef struct Layer Layer;

#define SHADERS 64
#define DRAWS 256
// The most memories, textures and samplers that one shader goes to,
// all told; a shader that goes to more is refused. The starlings'
// scene goes to 17.
#define SHADER_MEMORIES 32

// What a draw says: so many things of so many corners, numbered by a
// buffer's words or from 0, or as many as a buffer says; or what the
// draws after it are drawn with.
typedef struct {
  enum { DRAW, VIEW, CLIP, REFERENCE, CONSTANT } what;
  uint32_t by, first, count, after;      // the things first..first+count
  uint32_t indices, from, corners, counts, at;
  bool hasCorners;
  float box[4];
  uint32_t number;
} Draw;

// One layer of a frame: its records and extras as the module wrote
// them, by the shader of that number; the rows of its glyph atlas that
// are new, if any; and the part of the screen that it is drawn in, or
// all of it. A layer that is as it was last drawn has no records here.
typedef struct {
  Layer *of;
  uint32_t shader;
  const uint8_t *records, *extras;
  uint32_t count, words;
  bool fresh;                   // it has records: it is not as it was
  const uint8_t *coverage;      // `rows` rows of the atlas, from `from`
  uint32_t from, rows;
  bool part;
  float view[4];
} Sheet;

// How the frame on the screen is drawn, as its app says.
typedef struct { uint32_t samples; bool depth; } Framing;

extern Framing gpu_framing;
extern uint32_t gpu_made, gpu_refused;  // shaders given, and refused
extern uint32_t gpu_frames, gpu_records;        // drawn; of the last

// How long a frame takes to make. The GPU does all that a frame gave it
// before the frame is shown, and gpu_took is how long that was from
// when the frame's turn began, in thousandths of a second: the app's
// own code and the GPU's work. The wait for the screen is not in it:
// the GPU is waited for before the screen is asked for somewhere to
// draw, which is where a frame waits, and again after the drawing. It
// is -1 until a frame was drawn. gpu_since is when the turn began, by
// SDL's clock, which the window's code says.
extern uint64_t gpu_since;
extern double gpu_took;

// What has come back for a module of what it asked of the GPU: the
// bytes of a buffer or of a texture's level, by its number and where
// they were asked from; or how long a shader's run took, by the
// shader's number, in milliseconds.
typedef struct {
  Layer *of;                    // whose it is
  uint32_t id, at;
  uint8_t *bytes;
  size_t size;
  bool timed;
  float ms;
} Given;

// own-webgpu.c
bool own_given(Given *one);
void own_left(void);
uint32_t own_buffer(Layer *of, uint32_t words);
void own_write(Layer *of, uint32_t id, uint32_t at, const uint8_t *words,
               uint32_t count);
void own_read(Layer *of, uint32_t id, uint32_t at, uint32_t words);
bool own_take(Layer *of, uint32_t id, uint32_t at, uint32_t words,
              uint8_t *to);
void own_read_texture(Layer *of, uint32_t id, uint32_t level, uint32_t slice);
void own_free(Layer *of, uint32_t id);
void own_bind(Layer *of, const char *name, uint32_t id);
void own_time(Layer *of, uint32_t by);
uint32_t own_texture(Layer *of, const char *named, uint32_t w, uint32_t h,
                     uint32_t deep, uint32_t levels, uint32_t samples,
                     bool volume);
void own_paint(Layer *of, uint32_t id, uint32_t level, uint32_t layer,
               const uint8_t *bytes, uint32_t size, uint32_t w, uint32_t h);
void own_mips(Layer *of, uint32_t id);
uint32_t own_image(Layer *of, const char *path);
void own_pass(Layer *of, uint32_t color, uint32_t layer, uint32_t level,
              uint32_t depth, int32_t clear);
void own_pass_also(Layer *of, uint32_t color, uint32_t layer, uint32_t level);
void own_pass_resolve(Layer *of, uint32_t color, uint32_t layer,
                      uint32_t level);
void own_pass_said(Layer *of, Draw what);
void own_pass_end(Layer *of);
// Whether what the module has bound by the name of one of the frame's own
// memories is what a shader has by it: in a pass it is, which may draw
// records that are not the frame's, and in the frame it is not.
void own_first(Layer *of, bool is);
void own_draw(Layer *of, Draw what);
void own_keep(Layer *of, uint32_t id, int32_t x, int32_t y);
void own_compute(Layer *of, uint32_t by, uint32_t across, uint32_t down,
                 uint32_t deep, const float numbers[4], uint32_t counts,
                 uint32_t at);

// session.c, where the engine has a compiler: a session is made of
// pieces that are compiled as it runs. Where it has none there is no
// session, and an app that would have one is not run.
#ifdef WASMTIME_FEATURE_COMPILER
void session_begin(wasmtime_context_t *in);
void session_left(void);
GuestMemory session_memory(void);
// how a stop is asked for: by a key that is held and repeats, by a key
// that is pressed, or since the app is left
typedef enum { STOP_HELD, STOP_PRESSED, STOP_LEFT } Stop;
void session_raise(Stop how);
void session_turn(void);
void session_do(const char *answer);
void session_stop(void);
void session_pane(const float view[4], bool is, double w, double h,
                  double scale, double t);
void session_point(double what, double x, double y, double button);
void session_given(const Given *one);
void session_fresh(uint32_t shader, const uint8_t *records, uint32_t count,
                   const uint8_t *extras, uint32_t words);
bool session_sheet(Sheet *sheet);
#else
static inline void session_begin(wasmtime_context_t *in) { (void)in; }
static inline void session_left(void) {}
static inline GuestMemory session_memory(void) { return (GuestMemory){ 0 }; }
typedef enum { STOP_HELD, STOP_PRESSED, STOP_LEFT } Stop;
static inline void session_raise(Stop how) { (void)how; }
static inline void session_turn(void) {}
static inline void session_do(const char *answer) { (void)answer; }
static inline void session_stop(void) {}
static inline void session_pane(const float view[4], bool is, double w,
                                double h, double scale, double t) {
  (void)view; (void)is; (void)w; (void)h; (void)scale; (void)t;
}
static inline void session_point(double what, double x, double y,
                                 double button) {
  (void)what; (void)x; (void)y; (void)button;
}
static inline void session_given(const Given *one) { (void)one; }
static inline void session_fresh(uint32_t shader, const uint8_t *records,
                                 uint32_t count, const uint8_t *extras,
                                 uint32_t words) {
  (void)shader; (void)records; (void)count; (void)extras; (void)words;
}
static inline bool session_sheet(Sheet *sheet) { (void)sheet; return false; }
#endif

// The language that this GPU takes a shader in, as a module that has a
// compiler in it is told (ggg/host.schwa): 1 is WGSL, 2 SPIR-V, 4 MSL.
// And the
// name of the section of a module that has its shaders so.
int gpu_shading(void);
const char *gpu_section(void);

// What SDL is to know of the window as it makes it, for this GPU.
uint64_t gpu_window(void);

// With no window, NULL, the GPU is there to compute, and no frame is
// drawn: a program has it so (window.c).
bool gpu_begin(struct SDL_Window *window, uint32_t w, uint32_t h);
void gpu_resize(uint32_t w, uint32_t h);
// Whether a frame waits for the screen's next turn as it is shown, as
// it does at first, which holds an app to the screen's rate; or is
// shown as it comes. Returns whether it is now as asked: a GPU may
// have only the first way.
bool gpu_waits(bool waits);
void gpu_left(void);
void gpu_end(void);
void gpu_pump(void);
// Whether the GPU has yet to give what it was asked for: what a module
// reads back (own_given), and a frame's pixels (gpu_read). gpu_pump is
// where they come.
bool gpu_owes(void);
// Waits until the screen has room for a frame, where a GPU's frames
// wait for the screen in a queue: the window asks the keys and the
// mouse what they did after this, so that it is as new in the frame as
// it can be. Returns whether there is room.
bool gpu_ready(void);
// Waits until the frame of that number, as gpu_frames counts them, is
// on the screen, for so many nanoseconds at the most, and says when it
// was, by SDL's clock; or 0 for when, where it was there before the
// wait and the GPU can't tell when. Returns 1 if it was seen, 0 if not
// (yet, or ever: the screen may have shown another in its place, or
// been away), and -1 for a GPU that never tells (window.c).
int gpu_shown(uint32_t frame, uint64_t wait, uint64_t *at);
uint32_t gpu_most_words(void);
void gpu_fail(const char *why, const char *what);
const char *gpu_failed(void);
Layer *gpu_layer(const char *name);
const char *gpu_layer_name(const Layer *of);
void gpu_shaders(const char *layer, const char *text, size_t length);
bool gpu_sheets(Sheet *sheets, int nsheets, uint32_t clear);
// Gives the GPU new rows of a layer's glyph atlas, `rows` of them from
// `from`: with a frame's, and before a pass that may draw text.
void gpu_atlas(Layer *of, const uint8_t *coverage, uint32_t from,
               uint32_t rows);

// Whether a memory is one that a frame's shader is handed by its host, by
// the name.
static inline bool gpu_frames_own(const char *name) {
  return !strcmp(name, "screen") || !strcmp(name, "atlas")
    || !strcmp(name, "records") || !strcmp(name, "extras");
}
void gpu_read(void (*to)(uint32_t w, uint32_t h, const uint8_t *pixels));

#endif
