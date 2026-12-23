// host/c/gpu-webgpu.h - what gpu-webgpu.c and own-webgpu.c have between
// them: the GPU of the host in C by a library that is WebGPU, Dawn
// (gpu.h says what the rest of the host asks of them). It is the host
// in JavaScript again (host/js/ggg.js), said in C.

#ifndef GGG_GPU_WEBGPU_H
#define GGG_GPU_WEBGPU_H

#include <webgpu/webgpu.h>
#include "gpu.h"

typedef struct { const char *name; uint32_t value; } Name;

// A buffer or a texture of a module's own, by the number it has there.
typedef struct {
  WGPUBuffer buffer;
  uint64_t size;
  WGPUTexture texture;
  WGPUTextureFormat format;
  uint32_t samples, w, h, deep, levels;
  WGPUTexture empty;            // one of its kind, if it was wanted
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
  bool apart;                   // it is for one draw alone (gpu_bound)
} Pipe;

typedef struct {
  bool there, broken, computes;
  WGPUShaderModule module;
  Said said;
  Memory memories[SHADER_MEMORIES];
  int nmemories;
  Pipe pipes[8];
  int npipes;
  WGPUComputePipeline compute;
  WGPUBindGroup computeGroup;
  WGPUBuffer with, grid;        // a run's four numbers, its grid's size
  uint32_t group[3];
  bool timed;
} Shader;

typedef struct {
  struct { uint32_t id, layer, level; } colors[8];
  int ncolors;
  uint32_t depth;
  struct { uint32_t id, layer, level; } resolve;  // where samples are made one
  int32_t clear;
  Draw draws[256];
  int ndraws;
} Pass;

#define SHADERS 64
#define DRAWS 256

struct Layer {
  char name[16];
  WGPUBuffer screen, atlas, records, extras;
  uint64_t recordsSize, extrasSize;
  Own *owns;                    // by number
  uint32_t nowns;
  struct { char name[48]; uint32_t id; } bound[32];
  int nbound;
  Shader shaders[SHADERS];
  Shader *waiting[SHADERS];     // those taken that wait to draw in their
                                // places, by the same numbers
  uint32_t shader;              // the one its records are drawn by
  uint32_t count;               // the records it has
  Draw asked[DRAWS], drawing[DRAWS];
  int nasked, ndrawing;
  struct { uint32_t id; int32_t x, y; } keeps[16];
  int nkeeps;
  Pass pass;
  bool passing;
  bool ownFirst;                // own_first
  const Pass *onto;             // the pass that is being drawn
};

extern WGPUInstance gpu_instance;
extern WGPUDevice gpu_device;
extern WGPUQueue gpu_queue;
extern WGPUTextureFormat gpu_format;    // of the frame on the screen
extern int own_owed;            // what a module reads back and has not come

// gpu-webgpu.c
uint32_t gpu_named(const Name *names, const char *word, uint32_t otherwise);
WGPUTextureFormat gpu_format_named(const char *word);
const char *gpu_format_name(WGPUTextureFormat format);
WGPUStringView gpu_text(const char *text);
Own *gpu_own(Layer *of, uint32_t id);
void gpu_unbound(Layer *of);
void gpu_take_over(Layer *of);
WGPURenderPipeline gpu_pipeline(Shader *by, const WGPUTextureFormat *formats,
                                size_t nformats, WGPUTextureFormat depth,
                                uint32_t samples, Pipe **pipe);
WGPUBindGroup gpu_bound(Layer *of, Shader *by, Pipe *pipe);
WGPUSampler gpu_sampler(const char *words);
void gpu_drawn(WGPURenderPassEncoder pass, Layer *of, Shader *own,
               const Draw *d);
bool gpu_refused_since(void (*made)(void *), void *with, char *why,
                       size_t room);


#endif
