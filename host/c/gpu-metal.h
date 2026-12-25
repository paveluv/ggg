// host/c/gpu-metal.h - what gpu-metal.m and own-metal.m have between
// them: the GPU of the host in C by Metal itself, which a Mac has and
// nothing else (gpu.h says what the rest of the host asks of them).
// The two are Objective-C, which Metal is said in, and keep what they
// make themselves: they are built without ARC.

#ifndef GGG_GPU_METAL_H
#define GGG_GPU_METAL_H

#import <Metal/Metal.h>
#include "gpu.h"

typedef struct { const char *name; uint32_t value; } Name;

// Where a shader has what is not its memories: the words of the host's
// own (schwa/msl.schwa), and the buffers that its corners are read
// from, the first at CORNERS_BUFFER and each next one below it.
#define SIZES_BUFFER 30
#define SIZES_GROUPS 32
#define CORNERS_BUFFER 29

// A buffer or a texture of a module's own, by the number it has there.
typedef struct {
  id<MTLBuffer> buffer;
  uint64_t size;
  id<MTLTexture> texture;
  MTLPixelFormat format;
  const char *kind;             // the format's name, as a module says it
  uint32_t samples, w, h, deep, levels;
  bool volume;
} Own;

// A memory that a shader goes to, by the number the shader has it by:
// a buffer, by its name; a texture, as the shader sees it; or how a
// texture is sampled, and which of the shader's samplers that is.
typedef struct {
  uint32_t binding;
  char name[48];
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
  struct { uint32_t place; MTLVertexFormat format; uint64_t offset; }
    attributes[16];
  size_t count;
} Corners;

typedef struct {
  MTLCompareFunction compare;
  MTLStencilOperation pass, fail, depthFail;
} Face;

typedef struct {
  MTLBlendOperation operation;
  MTLBlendFactor source, destination;
} Blend;

// What a shader that draws says of how what it draws is put on what it
// is drawn on (ggg/gpu.schwa; the lines "//! draw ..." of its text).
typedef struct {
  uint32_t corners;
  MTLPrimitiveType shape;
  bool blends;
  Blend color, alpha;
  bool depth, depthWrite;
  MTLCompareFunction depthCompare;
  MTLCullMode cull;
  MTLWinding front;
  bool stencil, stencilBackSaid, masked, biased;
  Face stencilFront, stencilBack;
  uint32_t masks[2];
  float bias[3];
  MTLColorWriteMask write;
  bool coverage, unclipped;
  Corners buffers[4];
  int nbuffers;
  uint32_t targets;
  struct { char param[48]; uint32_t at; } attributes[16];
  int nattributes;
} Said;

// A shader's pipeline for what it is drawn on, and how the depths and
// the stencil of that are held to.
typedef struct {
  char key[200];
  id<MTLRenderPipelineState> pipeline;
  id<MTLDepthStencilState> held;
} Pipe;

// What a shader's memory is bound to, once it was found.
typedef struct {
  id<MTLBuffer> buffer;
  id<MTLTexture> texture;
  id<MTLSamplerState> sampler;
  uint32_t at;                  // where the shader has it, of its kind
} Bound;

typedef struct {
  bool there, broken, computes;
  id<MTLFunction> vs, fs;
  Said said;
  Memory memories[SHADER_MEMORIES];
  int nmemories;
  Pipe pipes[8];
  int npipes;
  id<MTLComputePipelineState> compute;
  Bound bound[SHADER_MEMORIES];
  bool isBound;
  uint32_t sizes[SIZES_GROUPS + 3];     // the host's own words for it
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

struct Layer {
  char name[16];
  id<MTLBuffer> screen, atlas, records, extras;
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
};

extern id<MTLDevice> gpu_device;
extern id<MTLCommandQueue> gpu_queue;
extern MTLPixelFormat gpu_format;       // of the frame on the screen

// gpu-metal.m
uint32_t gpu_named(const Name *names, const char *word, uint32_t otherwise);
MTLPixelFormat gpu_format_named(const char *word, const char **kind);
Own *gpu_own(Layer *of, uint32_t id);
void gpu_unbound(Layer *of);
void gpu_take_over(Layer *of);
// What the GPU was given is done in order. The host waits until all of
// it is, or asks whether it is, before it writes itself what the GPU may
// yet read.
void gpu_settled(void);
bool gpu_idle(void);
void gpu_given(id<MTLCommandBuffer> commands);
bool gpu_pipeline(Shader *by, const MTLPixelFormat *formats, size_t nformats,
                  MTLPixelFormat depth, const char *depthKind,
                  uint32_t samples, Pipe **pipe);
// Has a pass draw with a shader's pipeline, on its memories; and has a
// shader that computes run on its own. Each returns whether it can.
bool gpu_bound(Layer *of, Shader *by);
bool gpu_set(id<MTLRenderCommandEncoder> pass, Layer *of, Shader *by,
             Pipe *pipe);
void gpu_drawn(id<MTLRenderCommandEncoder> pass, Layer *of, Shader *own,
               const Draw *d);

// own-metal.m
void own_pump(void);

#endif
