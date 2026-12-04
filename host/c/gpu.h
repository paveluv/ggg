// host/c/gpu.h - what the host in C has of the GPU, between the files
// that make it up: gpu.c, which has the device, the window's surface,
// a module's shaders and the frame that is drawn of its records; and
// own.c, which has what a module does with buffers and textures of its
// own, with passes onto them, and with shaders that compute
// (ggg/gpu.schwa). It is the host in JavaScript again (host/js/ggg.js),
// said in C to a library that is WebGPU: Dawn.
//
// A frame is drawn in layers, one over another: an app's own frame is
// one, and what an app shows of something else is another. Each layer
// has its shaders, its glyphs and its buffers.

#ifndef GGG_GPU_H
#define GGG_GPU_H

#include <webgpu/webgpu.h>
#include "host.h"

typedef struct { const char *name; uint32_t value; } Name;

// A buffer or a texture of a module's own, by the number it has there.
typedef struct {
  WGPUBuffer buffer;
  uint64_t size;
  WGPUTexture texture;
  WGPUTextureFormat format;
  uint32_t samples, w, h, deep, levels;
} Own;

// A memory that a shader goes to, where the shader has it bound: a
// buffer, by its name; a texture, as the shader sees it; or how a
// texture is sampled.
typedef struct {
  uint32_t binding;
  char name[48];
  uint64_t size;                // of one that is uniform, or 0
  char view[48];                // of a texture, or ""
  bool storage;
  bool sampler;
  char words[80];
} Memory;

// A buffer that a shader's corners are read from.
typedef struct {
  char name[48];
  uint64_t stride;
  bool instances;
  WGPUVertexAttribute attributes[16];
  size_t count;
} Corners;

// What a shader that draws says of how what it draws is put on what it
// is drawn on (ggg/gpu.schwa; the lines "//! draw ..." of its text).
typedef struct {
  uint32_t corners;
  WGPUPrimitiveTopology topology;
  bool blends;
  WGPUBlendState blend;
  bool depth, depthWrite;
  WGPUCompareFunction depthCompare;
  WGPUCullMode cull;
  WGPUFrontFace front;
  bool stencil, stencilBackSaid, masked, biased;
  WGPUStencilFaceState stencilFront, stencilBack;
  uint32_t masks[2];
  float bias[3];
  WGPUColorWriteMask write;
  bool coverage, unclipped;
  Corners buffers[4];
  int nbuffers;
  uint32_t targets;
  struct { char param[48]; uint32_t at; } attributes[16];
  int nattributes;
} Said;

// A shader's pipeline for what it is drawn on, with its bindings.
typedef struct {
  char key[200];
  WGPURenderPipeline pipeline;
  WGPUBindGroup group;
} Pipe;

typedef struct {
  bool there, broken, computes;
  WGPUShaderModule module;
  Said said;
  Memory memories[16];
  int nmemories;
  Pipe pipes[8];
  int npipes;
  WGPUComputePipeline compute;
  WGPUBindGroup computeGroup;
  WGPUBuffer with, grid;        // a run's four numbers, its grid's size
  uint32_t group[3];
  bool timed;
} Shader;

// What a draw says: so many things of so many corners, numbered by a
// buffer's words or from 0, or as many as a buffer says; or what the
// draws after it are drawn with.
typedef struct {
  enum { DRAW, VIEW, CLIP, REFERENCE, CONSTANT } what;
  uint32_t by, count, after;
  uint32_t indices, from, corners, counts, at;
  bool hasCorners;
  float box[4];
  uint32_t number;
} Draw;

typedef struct {
  struct { uint32_t id, layer, level; } colors[8];
  int ncolors;
  uint32_t depth, resolve;
  int32_t clear;
  Draw draws[256];
  int ndraws;
} Pass;

#define SHADERS 64
#define DRAWS 256

typedef struct {
  char name[16];
  WGPUBuffer screen, atlas, records, extras;
  uint64_t recordsSize, extrasSize;
  Own *owns;                    // by number
  uint32_t nowns;
  struct { char name[48]; uint32_t id; } bound[32];
  int nbound;
  Shader shaders[SHADERS];
  uint32_t shader;              // the one its records are drawn by
  uint32_t count;               // the records it has
  Draw asked[DRAWS], drawing[DRAWS];
  int nasked, ndrawing;
  struct { uint32_t id; int32_t x, y; } keeps[16];
  int nkeeps;
  Pass pass;
  bool passing;
} Layer;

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

extern WGPUInstance gpu_instance;
extern WGPUDevice gpu_device;
extern WGPUQueue gpu_queue;
extern WGPUTextureFormat gpu_format;    // of the frame on the screen
extern Framing gpu_framing;
extern uint32_t gpu_made, gpu_refused;  // shaders given, and refused

// gpu.c
uint32_t gpu_named(const Name *names, const char *word, uint32_t otherwise);
WGPUTextureFormat gpu_format_named(const char *word);
const char *gpu_format_name(WGPUTextureFormat format);
WGPUStringView gpu_text(const char *text);
void gpu_pump(void);
Layer *gpu_layer(const char *name);
Own *gpu_own(Layer *of, uint32_t id);
void gpu_unbound(Layer *of);
WGPURenderPipeline gpu_pipeline(Shader *by, const WGPUTextureFormat *formats,
                                size_t nformats, WGPUTextureFormat depth,
                                uint32_t samples, Pipe **pipe);
WGPUBindGroup gpu_bound(Layer *of, Shader *by, Pipe *pipe);
WGPUSampler gpu_sampler(const char *words);
void gpu_drawn(WGPURenderPassEncoder pass, Layer *of, Shader *own,
               const Draw *d);
bool gpu_refused_since(void (*made)(void *), void *with, char *why,
                       size_t room);
void gpu_fail(const char *why, const char *what);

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

// own.c
bool own_given(Given *one);
void own_left(void);
uint32_t own_buffer(Layer *of, uint32_t words);
void own_write(Layer *of, uint32_t id, uint32_t at, const uint8_t *words,
               uint32_t count);
void own_read(Layer *of, uint32_t id, uint32_t at, uint32_t words);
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
void own_pass_resolve(Layer *of, uint32_t color);
void own_pass_said(Layer *of, Draw what);
void own_pass_end(Layer *of);
void own_draw(Layer *of, Draw what);
void own_keep(Layer *of, uint32_t id, int32_t x, int32_t y);
void own_compute(Layer *of, uint32_t by, uint32_t across, uint32_t down,
                 uint32_t deep, const float numbers[4], uint32_t counts,
                 uint32_t at);

// session.c
void session_begin(wasmtime_context_t *in);
void session_left(void);
uint8_t *session_memory(void);
int32_t *session_word(void);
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

// what the rest of the host asks of gpu.c
extern uint32_t gpu_frames, gpu_records;
bool gpu_begin(void *display, uint64_t window, void *wayland, uint32_t w,
               uint32_t h);
void gpu_resize(uint32_t w, uint32_t h);
void gpu_left(void);
void gpu_end(void);
uint32_t gpu_most_words(void);
const char *gpu_failed(void);
void gpu_shaders(const char *layer, const char *text, size_t length);
bool gpu_sheets(Sheet *sheets, int nsheets, uint32_t clear);
bool gpu_submit(uint32_t shader, const uint8_t *records, uint32_t count,
                const uint8_t *extras, uint32_t words, uint32_t clear,
                const uint8_t *coverage, uint32_t from, uint32_t rows);
void gpu_read(void (*to)(uint32_t w, uint32_t h, const uint8_t *pixels));

#endif
