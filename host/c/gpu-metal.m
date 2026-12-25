// host/c/gpu-metal.m - the GPU of the host in C by Metal itself, on a
// Mac: the device, the window's layer, a module's shaders, and the
// frame that is drawn of its records (gpu.h says how it is laid out).
// The shaders come with the module, in Metal's own language
// (schwa/msl.schwa), and Metal compiles them as the module begins: so
// this host has no library between it and the GPU, and no compiler of
// another language in it.
//
// A shader is handed what it reads as memories of its host's, each by
// a name, and says ahead of its text which it goes to. This host has
// four for a shader that draws a frame's records (ggg/gfx.schwa):
// "records" and "extras", as the module wrote them; "screen", the size
// of the part of the screen that is drawn in and then its corner, four
// floats; and "atlas", the glyphs, a byte of cover for each pixel.
//
// Metal has no bindings that are made and kept: a pass is told each
// buffer and texture as it draws, the memory of number k as the buffer
// or the texture k, and a sampler by its place among the shader's.

#include <ctype.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <SDL3/SDL.h>
#include <SDL3/SDL_metal.h>
#import <QuartzCore/CAMetalLayer.h>
#include "gpu-metal.h"

id<MTLDevice> gpu_device;
id<MTLCommandQueue> gpu_queue;
MTLPixelFormat gpu_format = MTLPixelFormatBGRA8Unorm;
Framing gpu_framing = { 1, false };
uint32_t gpu_made, gpu_refused;

static CAMetalLayer *surface;
static SDL_MetalView view;
static uint32_t width, height;          // of the surface, in pixels
static char failed[400];                // what the module asked wrongly
static id<MTLCommandBuffer> last;       // what the GPU was last given

#define FRAME_DEPTH MTLPixelFormatDepth32Float

// ---- names

// Returns the number of a name, as a module says it: the case and the
// dashes are nothing to it.
uint32_t gpu_named(const Name *names, const char *word, uint32_t otherwise) {
  char plain[80];
  size_t n = 0;
  for (; *word && n < sizeof plain - 1; word++) {
    if (*word != '-' && *word != '_') plain[n++] = tolower(*word);
  }
  plain[n] = 0;
  for (; names->name; names++) {
    if (!strcmp(names->name, plain)) return names->value;
  }
  return otherwise;
}

// The formats of textures, by the names that WebGPU has for them, which
// are a module's. A depth of 24 bits or more is Metal's of 32.
static const Name FORMATS[] = {
  { "r8unorm", MTLPixelFormatR8Unorm }, { "r8snorm", MTLPixelFormatR8Snorm },
  { "r8uint", MTLPixelFormatR8Uint }, { "r8sint", MTLPixelFormatR8Sint },
  { "r16unorm", MTLPixelFormatR16Unorm },
  { "r16snorm", MTLPixelFormatR16Snorm },
  { "r16uint", MTLPixelFormatR16Uint }, { "r16sint", MTLPixelFormatR16Sint },
  { "r16float", MTLPixelFormatR16Float },
  { "rg8unorm", MTLPixelFormatRG8Unorm },
  { "rg8snorm", MTLPixelFormatRG8Snorm },
  { "rg8uint", MTLPixelFormatRG8Uint }, { "rg8sint", MTLPixelFormatRG8Sint },
  { "r32uint", MTLPixelFormatR32Uint }, { "r32sint", MTLPixelFormatR32Sint },
  { "r32float", MTLPixelFormatR32Float },
  { "rg16unorm", MTLPixelFormatRG16Unorm },
  { "rg16snorm", MTLPixelFormatRG16Snorm },
  { "rg16uint", MTLPixelFormatRG16Uint },
  { "rg16sint", MTLPixelFormatRG16Sint },
  { "rg16float", MTLPixelFormatRG16Float },
  { "rgba8unorm", MTLPixelFormatRGBA8Unorm },
  { "rgba8unormsrgb", MTLPixelFormatRGBA8Unorm_sRGB },
  { "rgba8snorm", MTLPixelFormatRGBA8Snorm },
  { "rgba8uint", MTLPixelFormatRGBA8Uint },
  { "rgba8sint", MTLPixelFormatRGBA8Sint },
  { "bgra8unorm", MTLPixelFormatBGRA8Unorm },
  { "bgra8unormsrgb", MTLPixelFormatBGRA8Unorm_sRGB },
  { "rgb10a2uint", MTLPixelFormatRGB10A2Uint },
  { "rgb10a2unorm", MTLPixelFormatRGB10A2Unorm },
  { "rg11b10ufloat", MTLPixelFormatRG11B10Float },
  { "rgb9e5ufloat", MTLPixelFormatRGB9E5Float },
  { "rg32uint", MTLPixelFormatRG32Uint },
  { "rg32sint", MTLPixelFormatRG32Sint },
  { "rg32float", MTLPixelFormatRG32Float },
  { "rgba16unorm", MTLPixelFormatRGBA16Unorm },
  { "rgba16snorm", MTLPixelFormatRGBA16Snorm },
  { "rgba16uint", MTLPixelFormatRGBA16Uint },
  { "rgba16sint", MTLPixelFormatRGBA16Sint },
  { "rgba16float", MTLPixelFormatRGBA16Float },
  { "rgba32uint", MTLPixelFormatRGBA32Uint },
  { "rgba32sint", MTLPixelFormatRGBA32Sint },
  { "rgba32float", MTLPixelFormatRGBA32Float },
  { "stencil8", MTLPixelFormatStencil8 },
  { "depth16unorm", MTLPixelFormatDepth16Unorm },
  { "depth24plus", MTLPixelFormatDepth32Float },
  { "depth24plusstencil8", MTLPixelFormatDepth32Float_Stencil8 },
  { "depth32float", MTLPixelFormatDepth32Float },
  { "depth32floatstencil8", MTLPixelFormatDepth32Float_Stencil8 },
  { "bc1rgbaunorm", MTLPixelFormatBC1_RGBA },
  { "bc1rgbaunormsrgb", MTLPixelFormatBC1_RGBA_sRGB },
  { "bc2rgbaunorm", MTLPixelFormatBC2_RGBA },
  { "bc2rgbaunormsrgb", MTLPixelFormatBC2_RGBA_sRGB },
  { "bc3rgbaunorm", MTLPixelFormatBC3_RGBA },
  { "bc3rgbaunormsrgb", MTLPixelFormatBC3_RGBA_sRGB },
  { "bc4runorm", MTLPixelFormatBC4_RUnorm },
  { "bc4rsnorm", MTLPixelFormatBC4_RSnorm },
  { "bc5rgunorm", MTLPixelFormatBC5_RGUnorm },
  { "bc5rgsnorm", MTLPixelFormatBC5_RGSnorm },
  { "bc6hrgbufloat", MTLPixelFormatBC6H_RGBUfloat },
  { "bc6hrgbfloat", MTLPixelFormatBC6H_RGBFloat },
  { "bc7rgbaunorm", MTLPixelFormatBC7_RGBAUnorm },
  { "bc7rgbaunormsrgb", MTLPixelFormatBC7_RGBAUnorm_sRGB },
  { "etc2rgb8unorm", MTLPixelFormatETC2_RGB8 },
  { "etc2rgb8unormsrgb", MTLPixelFormatETC2_RGB8_sRGB },
  { "etc2rgb8a1unorm", MTLPixelFormatETC2_RGB8A1 },
  { "etc2rgb8a1unormsrgb", MTLPixelFormatETC2_RGB8A1_sRGB },
  { "etc2rgba8unorm", MTLPixelFormatEAC_RGBA8 },
  { "etc2rgba8unormsrgb", MTLPixelFormatEAC_RGBA8_sRGB },
  { "eacr11unorm", MTLPixelFormatEAC_R11Unorm },
  { "eacr11snorm", MTLPixelFormatEAC_R11Snorm },
  { "eacrg11unorm", MTLPixelFormatEAC_RG11Unorm },
  { "eacrg11snorm", MTLPixelFormatEAC_RG11Snorm },
  { "astc4x4unorm", MTLPixelFormatASTC_4x4_LDR },
  { "astc4x4unormsrgb", MTLPixelFormatASTC_4x4_sRGB },
  { "astc5x5unorm", MTLPixelFormatASTC_5x5_LDR },
  { "astc5x5unormsrgb", MTLPixelFormatASTC_5x5_sRGB },
  { "astc6x6unorm", MTLPixelFormatASTC_6x6_LDR },
  { "astc6x6unormsrgb", MTLPixelFormatASTC_6x6_sRGB },
  { "astc8x8unorm", MTLPixelFormatASTC_8x8_LDR },
  { "astc8x8unormsrgb", MTLPixelFormatASTC_8x8_sRGB },
  { "astc10x10unorm", MTLPixelFormatASTC_10x10_LDR },
  { "astc10x10unormsrgb", MTLPixelFormatASTC_10x10_sRGB },
  { "astc12x12unorm", MTLPixelFormatASTC_12x12_LDR },
  { "astc12x12unormsrgb", MTLPixelFormatASTC_12x12_sRGB },
  { NULL, 0 },
};

// A format by its name, and the name as it is kept here; none of a name
// that is no format's.
MTLPixelFormat gpu_format_named(const char *word, const char **kind) {
  char plain[80];
  size_t n = 0;
  for (; *word && n < sizeof plain - 1; word++) {
    if (*word != '-' && *word != '_') plain[n++] = tolower(*word);
  }
  plain[n] = 0;
  for (const Name *f = FORMATS; f->name; f++) {
    if (!strcmp(f->name, plain)) {
      if (kind) *kind = f->name;
      return f->value;
    }
  }
  if (kind) *kind = "";
  return MTLPixelFormatInvalid;
}

static const char *format_name(MTLPixelFormat format) {
  for (const Name *f = FORMATS; f->name; f++) {
    if (f->value == (uint32_t)format) return f->name;
  }
  return "";
}

static const Name COMPARES[] = {
  { "never", MTLCompareFunctionNever }, { "less", MTLCompareFunctionLess },
  { "equal", MTLCompareFunctionEqual },
  { "lessequal", MTLCompareFunctionLessEqual },
  { "greater", MTLCompareFunctionGreater },
  { "notequal", MTLCompareFunctionNotEqual },
  { "greaterequal", MTLCompareFunctionGreaterEqual },
  { "always", MTLCompareFunctionAlways }, { NULL, 0 },
};

static const Name STENCILS[] = {
  { "keep", MTLStencilOperationKeep }, { "zero", MTLStencilOperationZero },
  { "replace", MTLStencilOperationReplace },
  { "invert", MTLStencilOperationInvert },
  { "incrementclamp", MTLStencilOperationIncrementClamp },
  { "decrementclamp", MTLStencilOperationDecrementClamp },
  { "incrementwrap", MTLStencilOperationIncrementWrap },
  { "decrementwrap", MTLStencilOperationDecrementWrap }, { NULL, 0 },
};

static const Name BLENDS[] = {
  { "add", MTLBlendOperationAdd }, { "subtract", MTLBlendOperationSubtract },
  { "reversesubtract", MTLBlendOperationReverseSubtract },
  { "min", MTLBlendOperationMin }, { "max", MTLBlendOperationMax },
  { NULL, 0 },
};

static const Name FACTORS[] = {
  { "zero", MTLBlendFactorZero }, { "one", MTLBlendFactorOne },
  { "src", MTLBlendFactorSourceColor },
  { "oneminussrc", MTLBlendFactorOneMinusSourceColor },
  { "srcalpha", MTLBlendFactorSourceAlpha },
  { "oneminussrcalpha", MTLBlendFactorOneMinusSourceAlpha },
  { "dst", MTLBlendFactorDestinationColor },
  { "oneminusdst", MTLBlendFactorOneMinusDestinationColor },
  { "dstalpha", MTLBlendFactorDestinationAlpha },
  { "oneminusdstalpha", MTLBlendFactorOneMinusDestinationAlpha },
  { "srcalphasaturated", MTLBlendFactorSourceAlphaSaturated },
  { "constant", MTLBlendFactorBlendColor },
  { "oneminusconstant", MTLBlendFactorOneMinusBlendColor },
  { "src1", MTLBlendFactorSource1Color },
  { "oneminussrc1", MTLBlendFactorOneMinusSource1Color },
  { "src1alpha", MTLBlendFactorSource1Alpha },
  { "oneminussrc1alpha", MTLBlendFactorOneMinusSource1Alpha }, { NULL, 0 },
};

static const Name VERTEX_FORMATS[] = {
  { "uint8", MTLVertexFormatUChar }, { "uint8x2", MTLVertexFormatUChar2 },
  { "uint8x4", MTLVertexFormatUChar4 }, { "sint8", MTLVertexFormatChar },
  { "sint8x2", MTLVertexFormatChar2 }, { "sint8x4", MTLVertexFormatChar4 },
  { "unorm8", MTLVertexFormatUCharNormalized },
  { "unorm8x2", MTLVertexFormatUChar2Normalized },
  { "unorm8x4", MTLVertexFormatUChar4Normalized },
  { "snorm8", MTLVertexFormatCharNormalized },
  { "snorm8x2", MTLVertexFormatChar2Normalized },
  { "snorm8x4", MTLVertexFormatChar4Normalized },
  { "uint16", MTLVertexFormatUShort }, { "uint16x2", MTLVertexFormatUShort2 },
  { "uint16x4", MTLVertexFormatUShort4 }, { "sint16", MTLVertexFormatShort },
  { "sint16x2", MTLVertexFormatShort2 }, { "sint16x4", MTLVertexFormatShort4 },
  { "unorm16", MTLVertexFormatUShortNormalized },
  { "unorm16x2", MTLVertexFormatUShort2Normalized },
  { "unorm16x4", MTLVertexFormatUShort4Normalized },
  { "snorm16", MTLVertexFormatShortNormalized },
  { "snorm16x2", MTLVertexFormatShort2Normalized },
  { "snorm16x4", MTLVertexFormatShort4Normalized },
  { "float16", MTLVertexFormatHalf }, { "float16x2", MTLVertexFormatHalf2 },
  { "float16x4", MTLVertexFormatHalf4 }, { "float32", MTLVertexFormatFloat },
  { "float32x2", MTLVertexFormatFloat2 },
  { "float32x3", MTLVertexFormatFloat3 },
  { "float32x4", MTLVertexFormatFloat4 }, { "uint32", MTLVertexFormatUInt },
  { "uint32x2", MTLVertexFormatUInt2 }, { "uint32x3", MTLVertexFormatUInt3 },
  { "uint32x4", MTLVertexFormatUInt4 }, { "sint32", MTLVertexFormatInt },
  { "sint32x2", MTLVertexFormatInt2 }, { "sint32x3", MTLVertexFormatInt3 },
  { "sint32x4", MTLVertexFormatInt4 },
  { "unorm1010102", MTLVertexFormatUInt1010102Normalized },
  { "unorm8x4bgra", MTLVertexFormatUChar4Normalized_BGRA }, { NULL, 0 },
};

static const Name VIEWS[] = {
  { "2d", MTLTextureType2D }, { "2darray", MTLTextureType2DArray },
  { "cube", MTLTextureTypeCube }, { "cubearray", MTLTextureTypeCubeArray },
  { "3d", MTLTextureType3D }, { "1d", MTLTextureType1D }, { NULL, 0 },
};

// What the module asked that can't be done stops it, with these words.
void gpu_fail(const char *why, const char *what) {
  if (!failed[0]) snprintf(failed, sizeof failed, why, what);
}

const char *gpu_failed(void) {
  static char said[400];
  if (!failed[0]) return NULL;
  memcpy(said, failed, sizeof said);
  failed[0] = 0;
  return said;
}

// ---- the device

// Metal has the screen's queue, and says nothing of its room.
bool gpu_ready(void) {
  return true;
}

// Metal says of each frame when it was on the screen, once it was (a
// handler of its drawable's, in another thread): the last frame so
// told of, and when it was seen, by SDL's clock, or 0 if it never was.
static SDL_Mutex *seeing;
static SDL_Condition *told_seen;
static uint32_t seen_frame;
static uint64_t seen_at;

int gpu_shown(uint32_t frame, uint64_t wait, uint64_t *at) {
  if (!seeing) return -1;
  uint64_t until = SDL_GetTicksNS() + wait;
  SDL_LockMutex(seeing);
  while (seen_frame < frame) {
    uint64_t now = SDL_GetTicksNS();
    if (now >= until) break;
    SDL_WaitConditionTimeout(told_seen, seeing,
                             (Sint32)((until - now + 999999) / 1000000));
  }
  bool is = seen_frame == frame && seen_at;
  if (is) *at = seen_at;
  SDL_UnlockMutex(seeing);
  return is ? 1 : 0;
}

// What was read back comes to the module once the GPU has it.
void gpu_pump(void) {
  own_pump();
}

// Gives the GPU commands to do, after all that it was given before.
void gpu_given(id<MTLCommandBuffer> commands) {
  [commands commit];
  [last release];
  last = [commands retain];
}

// Waits until the GPU has done all that it was given.
void gpu_settled(void) {
  if (!last) return;
  [last waitUntilCompleted];
  [last release];
  last = nil;
}

// Whether the GPU has done all that it was given.
bool gpu_idle(void) {
  if (last && last.status < MTLCommandBufferStatusCompleted) return false;
  [last release];
  last = nil;
  return true;
}

// A frame waits for the screen's next turn as it is shown, or is shown
// as it comes: the layer has both ways.
bool gpu_waits(bool waits) {
  surface.displaySyncEnabled = waits;
  return true;
}

// This GPU takes a module's shaders in MSL, Metal's own language.
int gpu_shading(void) {
  return 4;
}

const char *gpu_section(void) {
  return "msl";
}

// What a window is to be made with for this GPU: a view that Metal
// draws on.
uint64_t gpu_window(void) {
  return SDL_WINDOW_METAL;
}

const char *gpu_layer_name(const Layer *of) {
  return of->name;
}

// Begins: the GPU that the system would have a program use, and the
// layer of Metal's that SDL gives the window, of so many pixels; or the
// GPU alone, with no window. Returns whether there is a GPU, to draw
// with if there is a window.
bool gpu_begin(SDL_Window *shown, uint32_t w, uint32_t h) {
  if (shown) {
    view = SDL_Metal_CreateView(shown);
    surface = view ? (CAMetalLayer *)SDL_Metal_GetLayer(view) : nil;
    if (!surface) return false;
    seeing = SDL_CreateMutex();
    told_seen = SDL_CreateCondition();
  }
  gpu_device = MTLCreateSystemDefaultDevice();
  if (!gpu_device) return false;
  gpu_queue = [gpu_device newCommandQueue];
  if (!shown) return true;
  surface.device = gpu_device;
  surface.pixelFormat = gpu_format;
  // a frame can be read back, and a part of it kept
  surface.framebufferOnly = NO;
  width = w ? w : 1;
  height = h ? h : 1;
  surface.drawableSize = CGSizeMake(width, height);
  return true;
}

// The window is so many pixels now.
void gpu_resize(uint32_t w, uint32_t h) {
  if (!w || !h || (w == width && h == height)) return;
  width = w;
  height = h;
  surface.drawableSize = CGSizeMake(width, height);
}

// How many words the biggest buffer is that a shader may have.
uint32_t gpu_most_words(void) {
  uint64_t bytes = gpu_device.maxBufferLength;
  return bytes / 4 > 0x7fffffff ? 0x7fffffff : (uint32_t)(bytes / 4);
}

// ---- layers

static Layer *layers[4];

static id<MTLBuffer> storage(uint64_t size) {
  return [gpu_device newBufferWithLength:size
                                 options:MTLResourceStorageModeShared];
}

Layer *gpu_layer(const char *name) {
  int k = 0;
  for (; k < 4 && layers[k]; k++) {
    if (!strcmp(layers[k]->name, name)) return layers[k];
  }
  if (k == 4) return layers[0];
  Layer *of = calloc(1, sizeof *of);
  snprintf(of->name, sizeof of->name, "%s", name);
  of->screen = storage(16);
  of->atlas = storage((uint64_t)ATLAS_SIZE * ATLAS_SIZE);
  layers[k] = of;
  return of;
}

// A buffer or a texture of a layer's, by its number; one that is not
// there yet has neither.
Own *gpu_own(Layer *of, uint32_t id) {
  if (id >= of->nowns) {
    uint32_t more = id + 64;
    of->owns = realloc(of->owns, more * sizeof(Own));
    memset(of->owns + of->nowns, 0, (more - of->nowns) * sizeof(Own));
    of->nowns = more;
  }
  return &of->owns[id];
}

static void released(Shader *by) {
  for (int k = 0; k < by->nmemories; k++) {
    [by->bound[k].buffer release];
    [by->bound[k].texture release];
    memset(&by->bound[k], 0, sizeof by->bound[k]);
  }
  by->isBound = false;
}

// A layer's shaders are bound again when next they draw: what they go
// to is another buffer, or another texture.
void gpu_unbound(Layer *of) {
  for (int s = 0; s < SHADERS; s++) released(&of->shaders[s]);
}

// Returns a buffer of a layer's of at least `bytes`: `buffer` if it is
// big enough.
static id<MTLBuffer> grown(Layer *of, id<MTLBuffer> buffer, uint64_t *size,
                           uint64_t bytes) {
  if (buffer && *size >= bytes) return buffer;
  [buffer release];
  gpu_unbound(of);
  *size = 4096;
  while (*size < bytes) *size *= 2;
  return storage(*size);
}

// ---- shaders

// The words of a line of a shader's text that says something to its
// host: "//! word ...". Returns how many there are.
static int said_words(const char *line, const char *end, char words[][48],
                      int most) {
  int n = 0;
  const char *at = line + 4;
  while (at < end && n < most) {
    while (at < end && *at == ' ') at++;
    const char *from = at;
    while (at < end && *at != ' ') at++;
    if (at == from) break;
    size_t length = at - from < 47 ? at - from : 47;
    memcpy(words[n], from, length);
    words[n++][length] = 0;
  }
  return n;
}

static Face stencil_of(char words[][48], int n) {
  Face face;
  face.compare = gpu_named(COMPARES, words[2], MTLCompareFunctionAlways);
  face.pass = n > 3 ? gpu_named(STENCILS, words[3], MTLStencilOperationKeep)
    : MTLStencilOperationKeep;
  face.fail = n > 4 ? gpu_named(STENCILS, words[4], MTLStencilOperationKeep)
    : MTLStencilOperationKeep;
  face.depthFail = n > 5
    ? gpu_named(STENCILS, words[5], MTLStencilOperationKeep)
    : MTLStencilOperationKeep;
  return face;
}

// Of a color's alpha, the constant that is blended with is its alpha.
static Blend blend_of(char words[][48], bool alpha) {
  Blend part;
  part.operation = gpu_named(BLENDS, words[0], MTLBlendOperationAdd);
  part.source = gpu_named(FACTORS, words[1], MTLBlendFactorOne);
  part.destination = gpu_named(FACTORS, words[2], MTLBlendFactorZero);
  if (alpha) {
    MTLBlendFactor *both[2] = { &part.source, &part.destination };
    for (int k = 0; k < 2; k++) {
      if (*both[k] == MTLBlendFactorBlendColor) {
        *both[k] = MTLBlendFactorBlendAlpha;
      } else if (*both[k] == MTLBlendFactorOneMinusBlendColor) {
        *both[k] = MTLBlendFactorOneMinusBlendAlpha;
      }
    }
  }
  return part;
}

// Reads what a shader says to its host, the lines of its text that
// begin "//! " (gpu.h, and host/js/ggg.js, which says each).
static void said_of(Shader *by, const char *text, size_t length) {
  Said *said = &by->said;
  Blend over = {
    MTLBlendOperationAdd, MTLBlendFactorOne,
    MTLBlendFactorOneMinusSourceAlpha,
  };
  said->corners = 6;
  said->shape = MTLPrimitiveTypeTriangle;
  said->blends = true;
  said->color = over;
  said->alpha = over;
  said->cull = MTLCullModeNone;
  said->front = MTLWindingCounterClockwise;
  said->write = MTLColorWriteMaskAll;
  said->targets = 1;
  by->group[0] = 8;
  by->group[1] = 8;
  by->group[2] = 1;
  int samplers = 0;
  const char *end = text + length;
  // the attributes first: a buffer's parts are placed by them
  for (int round = 0; round < 2; round++) {
    for (const char *line = text; line < end;) {
      const char *next = memchr(line, '\n', end - line);
      if (!next) next = end;
      char w[40][48];
      int n = strncmp(line, "//! ", 4) ? 0 : said_words(line, next, w, 40);
      line = next + 1;
      if (!n) continue;
      if (round == 0) {
        if (!strcmp(w[0], "attribute") && n > 2 && said->nattributes < 16) {
          said->attributes[said->nattributes].at = atoi(w[1]);
          snprintf(said->attributes[said->nattributes++].param, 48, "%s", w[2]);
        }
        continue;
      }
      if (!strcmp(w[0], "targets") && n > 1) said->targets = atoi(w[1]);
      else if (!strcmp(w[0], "group") && n > 3) {
        for (int k = 0; k < 3; k++) by->group[k] = atoi(w[k + 1]);
      } else if ((!strcmp(w[0], "memory") || !strcmp(w[0], "texture")
                  || !strcmp(w[0], "sampler")) && n > 2) {
        // one more than there is room for is refused, and not left out:
        // the GPU would be asked for what it was never given
        if (by->nmemories == SHADER_MEMORIES) {
          gpu_fail("a shader goes to more than %s memories, textures and "
                   "samplers", "32");
          continue;
        }
        Memory *m = &by->memories[by->nmemories++];
        memset(m, 0, sizeof *m);
        m->binding = atoi(w[1]);
        snprintf(m->name, sizeof m->name, "%s", w[2]);
        if (w[0][0] == 'm') {
          // a memory's number is its buffer's, and the last are kept
          // for the host's own words and the corners' buffers
          if (m->binding + 4 > CORNERS_BUFFER) {
            gpu_fail("a shader goes to more than %s memories", "26");
          }
        } else if (w[0][0] == 't') {
          snprintf(m->view, sizeof m->view, "%s", n > 3 ? w[3] : "2d");
          m->storage = n > 4 && !strcmp(w[4], "storage");
        } else {
          // a sampler is of its place among the shader's
          m->sampler = true;
          m->binding = samplers++;
          for (int k = 3; k < n; k++) {
            strncat(m->words, w[k], sizeof m->words - strlen(m->words) - 2);
            strcat(m->words, " ");
          }
        }
      }
      if (strcmp(w[0], "draw") || n < 2) continue;
      const char *word = w[1];
      if (!strcmp(word, "corners") && n > 2) said->corners = atoi(w[2]);
      else if (!strcmp(word, "shape") && n > 2) {
        said->shape = !strcmp(w[2], "strip") ? MTLPrimitiveTypeTriangleStrip
          : !strcmp(w[2], "lines") ? MTLPrimitiveTypeLine
          : !strcmp(w[2], "line-strip") ? MTLPrimitiveTypeLineStrip
          : !strcmp(w[2], "points") ? MTLPrimitiveTypePoint
          : MTLPrimitiveTypeTriangle;
      } else if (!strcmp(word, "cull") && n > 2) {
        said->cull = !strcmp(w[2], "front") ? MTLCullModeFront
          : !strcmp(w[2], "back") ? MTLCullModeBack : MTLCullModeNone;
      } else if (!strcmp(word, "front") && n > 2) {
        said->front = !strcmp(w[2], "cw") ? MTLWindingClockwise
          : MTLWindingCounterClockwise;
      } else if (!strcmp(word, "depth") && n > 2) {
        said->depth = true;
        said->depthCompare = gpu_named(COMPARES, w[2],
                                       MTLCompareFunctionAlways);
        said->depthWrite = !(n > 3 && !strcmp(w[3], "keep"));
      } else if (!strcmp(word, "blend") && n > 2) {
        said->blends = strcmp(w[2], "none") != 0;
        if (said->blends && n > 4) {
          said->color = blend_of(w + 2, false);
          said->alpha = blend_of(n > 7 ? w + 5 : w + 2, true);
        }
      } else if (!strcmp(word, "stencil") && n > 2) {
        said->stencil = true;
        said->stencilFront = stencil_of(w, n);
      } else if (!strcmp(word, "stencil-back") && n > 2) {
        said->stencilBackSaid = true;
        said->stencilBack = stencil_of(w, n);
      } else if (!strcmp(word, "stencil-masks") && n > 3) {
        said->masked = true;
        said->masks[0] = strtoul(w[2], NULL, 0);
        said->masks[1] = strtoul(w[3], NULL, 0);
      } else if (!strcmp(word, "bias") && n > 2) {
        said->biased = true;
        for (int k = 0; k < 3; k++) {
          said->bias[k] = n > k + 2 ? strtof(w[k + 2], NULL) : 0;
        }
      } else if (!strcmp(word, "coverage")) said->coverage = true;
      else if (!strcmp(word, "unclipped")) said->unclipped = true;
      else if (!strcmp(word, "write") && n > 2) {
        said->write = MTLColorWriteMaskNone;
        if (strcmp(w[2], "none")) {
          for (const char *c = w[2]; *c; c++) {
            said->write |= *c == 'r' ? MTLColorWriteMaskRed
              : *c == 'g' ? MTLColorWriteMaskGreen
              : *c == 'b' ? MTLColorWriteMaskBlue
              : *c == 'a' ? MTLColorWriteMaskAlpha : 0;
          }
        }
      } else if ((!strcmp(word, "vertices") || !strcmp(word, "instances"))
                 && n > 3 && said->nbuffers < 4) {
        Corners *from = &said->buffers[said->nbuffers++];
        memset(from, 0, sizeof *from);
        snprintf(from->name, sizeof from->name, "%s", w[2]);
        from->stride = strtoull(w[3], NULL, 10);
        from->instances = word[0] == 'i';
        for (int k = 4; k + 2 < n && from->count < 16; k += 3) {
          int which = -1;
          for (int a = 0; a < said->nattributes; a++) {
            if (!strcmp(said->attributes[a].param, w[k])) which = a;
          }
          if (which < 0) {
            fprintf(stderr, "ggg: a shader reads %s from a buffer, and its "
                    "vertex function takes none such\n", w[k]);
            continue;
          }
          from->attributes[from->count].place = said->attributes[which].at;
          from->attributes[from->count].format =
            gpu_named(VERTEX_FORMATS, w[k + 1], MTLVertexFormatFloat4);
          from->attributes[from->count++].offset = strtoull(w[k + 2], NULL, 10);
        }
      } else {
        fprintf(stderr, "ggg: a shader says %s, which is unknown\n", word);
      }
    }
  }
}

static bool ends_with(const char *text, const char *end) {
  size_t n = strlen(text), m = strlen(end);
  return n >= m && !strcmp(text + n - m, end);
}

static MTLStencilDescriptor *face_of(const Face *face, const uint32_t *masks) {
  MTLStencilDescriptor *of = [[MTLStencilDescriptor new] autorelease];
  of.stencilCompareFunction = face->compare;
  of.depthStencilPassOperation = face->pass;
  of.stencilFailureOperation = face->fail;
  of.depthFailureOperation = face->depthFail;
  of.readMask = masks ? masks[0] : 0xffffffff;
  of.writeMask = masks ? masks[1] : 0xffffffff;
  return of;
}

// Returns whether a shader has a pipeline for what it is drawn on, and
// gives it: the formats of the colors, the depth's or none with its
// name, and the samples of a pixel. Why Metal would make none is said.
static bool pipeline(Shader *by, const MTLPixelFormat *formats,
                     size_t nformats, MTLPixelFormat depth,
                     const char *depthKind, uint32_t samples, Pipe **pipe,
                     char *why, size_t room) {
  char key[200];
  int at = snprintf(key, sizeof key, "%u/%s/%u/", (unsigned)depth, depthKind,
                    samples);
  for (size_t k = 0; k < nformats; k++) {
    at += snprintf(key + at, sizeof key - at, "%u ", (unsigned)formats[k]);
  }
  for (int p = 0; p < by->npipes; p++) {
    if (!strcmp(by->pipes[p].key, key)) {
      if (pipe) *pipe = &by->pipes[p];
      return by->pipes[p].pipeline != nil;
    }
  }
  if (by->npipes == 8) {
    gpu_fail("a shader is drawn with on more than %s kinds of thing", "8");
    return false;
  }
  const Said *said = &by->said;
  MTLRenderPipelineDescriptor *of =
    [[MTLRenderPipelineDescriptor new] autorelease];
  of.vertexFunction = by->vs;
  // with no color to draw on, no pixel is colored: the depths are the
  // corners' own
  if (nformats) of.fragmentFunction = by->fs;
  if (said->nbuffers) {
    MTLVertexDescriptor *read = [MTLVertexDescriptor vertexDescriptor];
    for (int k = 0; k < said->nbuffers; k++) {
      const Corners *from = &said->buffers[k];
      int index = CORNERS_BUFFER - k;
      read.layouts[index].stride = from->stride;
      read.layouts[index].stepFunction = from->instances
        ? MTLVertexStepFunctionPerInstance : MTLVertexStepFunctionPerVertex;
      read.layouts[index].stepRate = 1;
      for (size_t a = 0; a < from->count; a++) {
        uint32_t place = from->attributes[a].place;
        read.attributes[place].format = from->attributes[a].format;
        read.attributes[place].offset = from->attributes[a].offset;
        read.attributes[place].bufferIndex = index;
      }
    }
    of.vertexDescriptor = read;
  }
  for (size_t k = 0; k < nformats && k < 8; k++) {
    MTLRenderPipelineColorAttachmentDescriptor *target = of.colorAttachments[k];
    target.pixelFormat = formats[k];
    target.writeMask = said->write;
    // whole numbers are put where they are drawn as they are
    if (said->blends && !ends_with(format_name(formats[k]), "int")) {
      target.blendingEnabled = YES;
      target.rgbBlendOperation = said->color.operation;
      target.sourceRGBBlendFactor = said->color.source;
      target.destinationRGBBlendFactor = said->color.destination;
      target.alphaBlendOperation = said->alpha.operation;
      target.sourceAlphaBlendFactor = said->alpha.source;
      target.destinationAlphaBlendFactor = said->alpha.destination;
    }
  }
  // of a format that has depths, and of one that has the numbers a
  // stencil is
  bool depths = strstr(depthKind, "depth") != NULL;
  bool stencils = strstr(depthKind, "stencil") != NULL;
  if (depths) of.depthAttachmentPixelFormat = depth;
  if (stencils) of.stencilAttachmentPixelFormat = depth;
  of.rasterSampleCount = samples;
  // of a pixel's samples, and so with one, none, as WebGPU has it
  of.alphaToCoverageEnabled = said->coverage && samples > 1;
  NSError *error = nil;
  Pipe *made = &by->pipes[by->npipes++];
  memset(made, 0, sizeof *made);
  memcpy(made->key, key, sizeof key);
  made->pipeline = [gpu_device newRenderPipelineStateWithDescriptor:of
                                                              error:&error];
  if (!made->pipeline) {
    snprintf(why, room, "%s", error.localizedDescription.UTF8String);
    return false;
  }
  if (depths || stencils) {
    MTLDepthStencilDescriptor *held =
      [[MTLDepthStencilDescriptor new] autorelease];
    held.depthCompareFunction = depths && said->depth ? said->depthCompare
      : MTLCompareFunctionAlways;
    held.depthWriteEnabled = depths && said->depth && said->depthWrite;
    if (said->stencil && stencils) {
      const uint32_t *masks = said->masked ? said->masks : NULL;
      held.frontFaceStencil = face_of(&said->stencilFront, masks);
      held.backFaceStencil = face_of(
        said->stencilBackSaid ? &said->stencilBack : &said->stencilFront,
        masks);
    }
    made->held = [gpu_device newDepthStencilStateWithDescriptor:held];
  }
  if (pipe) *pipe = made;
  return true;
}

bool gpu_pipeline(Shader *by, const MTLPixelFormat *formats, size_t nformats,
                  MTLPixelFormat depth, const char *depthKind,
                  uint32_t samples, Pipe **pipe) {
  char why[600] = "";
  bool made = pipeline(by, formats, nformats, depth, depthKind, samples, pipe,
                       why, sizeof why);
  if (why[0]) fprintf(stderr, "ggg: the GPU refused something: %s\n", why);
  return made;
}

// How a texture is sampled, from the words that its shader says of it:
// nearest or linear between texels, linear unless said; mips, if
// between its levels too; repeat, mirror or clamp past its edges, clamp
// unless said; compare=how, of a depth; anisotropy=n.
static id<MTLSamplerState> sampler_of(const char *words) {
  static struct { char words[80]; id<MTLSamplerState> sampler; } kept[32];
  static int nkept;
  for (int k = 0; k < nkept; k++) {
    if (!strcmp(kept[k].words, words)) return kept[k].sampler;
  }
  char padded[84];
  snprintf(padded, sizeof padded, " %s ", words);
  MTLSamplerMinMagFilter filter = strstr(padded, " nearest ")
    ? MTLSamplerMinMagFilterNearest : MTLSamplerMinMagFilterLinear;
  MTLSamplerAddressMode address = strstr(padded, " repeat ")
    ? MTLSamplerAddressModeRepeat
    : strstr(padded, " mirror ") ? MTLSamplerAddressModeMirrorRepeat
    : MTLSamplerAddressModeClampToEdge;
  MTLSamplerDescriptor *of = [[MTLSamplerDescriptor new] autorelease];
  of.magFilter = filter;
  of.minFilter = filter;
  of.mipFilter = strstr(padded, " mips ") ? MTLSamplerMipFilterLinear
    : MTLSamplerMipFilterNearest;
  of.sAddressMode = of.tAddressMode = of.rAddressMode = address;
  of.lodMaxClamp = 32;
  const char *compare = strstr(padded, " compare=");
  if (compare) {
    char how[32];
    sscanf(compare + 9, "%31s", how);
    of.compareFunction = gpu_named(COMPARES, how, MTLCompareFunctionNever);
  }
  const char *anisotropy = strstr(padded, " anisotropy=");
  if (anisotropy && atoi(anisotropy + 12) > 1) {
    of.maxAnisotropy = atoi(anisotropy + 12);
  }
  id<MTLSamplerState> made = [gpu_device newSamplerStateWithDescriptor:of];
  if (nkept < 32) {
    snprintf(kept[nkept].words, sizeof kept[0].words, "%s", words);
    kept[nkept++].sampler = made;
  }
  return made;
}

// What a layer's module has bound by a name, if anything.
static bool given_of(Layer *of, const char *name, id<MTLBuffer> *buffer,
                     Own **own) {
  for (int k = 0; k < of->nbound; k++) {
    if (strcmp(of->bound[k].name, name)) continue;
    Own *has = gpu_own(of, of->bound[k].id);
    if (!has->buffer && !has->texture) return false;
    *own = has;
    *buffer = has->buffer;
    return true;
  }
  return false;
}

// A memory of a layer's, by the name a shader asks by: a buffer of the
// host's or one of the module's own.
static bool memory_of(Layer *of, const char *name, id<MTLBuffer> *buffer,
                      Own **own) {
  *buffer = nil;
  *own = NULL;
  if (of->ownFirst && given_of(of, name, buffer, own)) return true;
  if (!strcmp(name, "screen")) *buffer = of->screen;
  else if (!strcmp(name, "atlas")) *buffer = of->atlas;
  else if (!strcmp(name, "records")) *buffer = of->records;
  else if (!strcmp(name, "extras")) *buffer = of->extras;
  return *buffer || given_of(of, name, buffer, own);
}

// A texture as a shader sees it: as it is, if it is of that shape; and
// if not, a view of it that is. One that shaders write is one level of
// it, the first.
static id<MTLTexture> seen(Own *own, const Memory *m) {
  id<MTLTexture> all = own->texture;
  MTLTextureType wants = gpu_named(VIEWS, m->view, MTLTextureType2D);
  if (own->samples > 1) return [all retain];
  NSUInteger levels = m->storage ? 1 : all.mipmapLevelCount;
  if (all.textureType == wants && levels == all.mipmapLevelCount) {
    return [all retain];
  }
  NSUInteger slices = all.textureType == MTLTextureType2DArray
    ? all.arrayLength : 1;
  if (wants == MTLTextureType2D || wants == MTLTextureType3D) slices = 1;
  if (wants == MTLTextureTypeCube) slices = 6;
  if (wants == MTLTextureTypeCubeArray) slices = slices / 6 * 6;
  // a cube is six layers, and a volume and a row are no layers' view
  if ((wants == MTLTextureType3D) != (all.textureType == MTLTextureType3D)
      || wants == MTLTextureType1D
      || ((wants == MTLTextureTypeCube || wants == MTLTextureTypeCubeArray)
          && (all.arrayLength < 6 || all.width != all.height))) {
    return nil;
  }
  return [all newTextureViewWithPixelFormat:all.pixelFormat
                                textureType:wants
                                     levels:NSMakeRange(0, levels)
                                     slices:NSMakeRange(0, slices)];
}

// Finds the memories that a shader of a layer goes to, each for where
// the shader has it, and returns whether all are there. They are kept
// until what the layer has bound is another thing.
bool gpu_bound(Layer *of, Shader *by) {
  if (by->isBound) return true;
  memset(by->sizes, 0, sizeof by->sizes);
  for (int k = 0; k < by->nmemories; k++) {
    const Memory *m = &by->memories[k];
    Bound *to = &by->bound[k];
    memset(to, 0, sizeof *to);
    to->at = m->binding;
    if (m->sampler) {
      to->sampler = sampler_of(m->words);
      continue;
    }
    // a run's four numbers and its grid's size are handed to each run
    if (by->computes && (!strcmp(m->name, "with")
                         || !strcmp(m->name, "grid"))) continue;
    id<MTLBuffer> buffer = nil;
    Own *own = NULL;
    if (!memory_of(of, m->name, &buffer, &own)) {
      gpu_fail("a shader asks for the memory %s, which nothing has given it",
               m->name);
      break;
    }
    if (m->view[0]) {
      if (!own || !own->texture) {
        gpu_fail("%s is a texture to a shader, and is given a buffer",
                 m->name);
        break;
      }
      to->texture = seen(own, m);
      if (!to->texture) {
        gpu_fail("the texture %s is not of the shape that its shader has it "
                 "as", m->name);
        break;
      }
      continue;
    }
    if (!buffer) {
      gpu_fail("%s is a buffer to a shader, and is given a texture", m->name);
      break;
    }
    to->buffer = [buffer retain];
    if (m->binding < SIZES_GROUPS) {
      by->sizes[m->binding] = (uint32_t)(buffer.length / 4);
    }
  }
  if (failed[0]) {
    released(by);
    return false;
  }
  by->isBound = true;
  return true;
}

// Has a pass draw by a shader from here on: its pipeline, how it holds
// to the depths, which faces it leaves out, and its memories, which
// both of its stages are handed.
bool gpu_set(id<MTLRenderCommandEncoder> pass, Layer *of, Shader *by,
             Pipe *pipe) {
  if (!gpu_bound(of, by)) return false;
  const Said *said = &by->said;
  [pass setRenderPipelineState:pipe->pipeline];
  if (pipe->held) [pass setDepthStencilState:pipe->held];
  [pass setCullMode:said->cull];
  [pass setFrontFacingWinding:said->front];
  [pass setDepthBias:said->biased ? said->bias[0] : 0
          slopeScale:said->biased ? said->bias[1] : 0
               clamp:said->biased ? said->bias[2] : 0];
  // what is nearer or farther than is drawn is drawn at the nearest
  // and the farthest, and not cut
  [pass setDepthClipMode:said->unclipped ? MTLDepthClipModeClamp
                                         : MTLDepthClipModeClip];
  for (int k = 0; k < by->nmemories; k++) {
    const Bound *to = &by->bound[k];
    if (to->sampler) {
      [pass setVertexSamplerState:to->sampler atIndex:to->at];
      [pass setFragmentSamplerState:to->sampler atIndex:to->at];
    } else if (to->texture) {
      [pass setVertexTexture:to->texture atIndex:to->at];
      [pass setFragmentTexture:to->texture atIndex:to->at];
    } else if (to->buffer) {
      [pass setVertexBuffer:to->buffer offset:0 atIndex:to->at];
      [pass setFragmentBuffer:to->buffer offset:0 atIndex:to->at];
    }
  }
  [pass setVertexBytes:by->sizes length:sizeof by->sizes atIndex:SIZES_BUFFER];
  [pass setFragmentBytes:by->sizes
                  length:sizeof by->sizes
                 atIndex:SIZES_BUFFER];
  return true;
}

static void forgotten(Shader *by) {
  released(by);
  for (int p = 0; p < by->npipes; p++) {
    [by->pipes[p].pipeline release];
    [by->pipes[p].held release];
  }
  [by->compute release];
  [by->vs release];
  [by->fs release];
}

// What waits for a shader's place, if anything, is forgotten.
static void unwaited(Layer *of, unsigned at) {
  if (!of->waiting[at]) return;
  forgotten(of->waiting[at]);
  free(of->waiting[at]);
  of->waiting[at] = NULL;
}

// The shaders that wait to draw in a layer take the places of those
// they were given for: its module draws anew, a frame or a pass.
void gpu_take_over(Layer *of) {
  for (unsigned at = 0; at < SHADERS; at++) {
    if (!of->waiting[at]) continue;
    if (of->shaders[at].there) forgotten(&of->shaders[at]);
    of->shaders[at] = *of->waiting[at];
    free(of->waiting[at]);
    of->waiting[at] = NULL;
  }
}

// Has Metal make a shader of its text, and for one that draws the
// pipeline that it is first wanted by, the screen's. Returns whether
// it was refused, with why.
static bool refused(Shader *by, const char *text, size_t length, char *why,
                    size_t room) {
  NSString *source = [[[NSString alloc] initWithBytes:text
                                               length:length
                                             encoding:NSUTF8StringEncoding]
                       autorelease];
  if (!source) {
    snprintf(why, room, "its text is not UTF-8");
    return true;
  }
  // a float is the number that its arithmetic says, and nothing
  // quicker that is near it: a module's own code has the same
  MTLCompileOptions *options = [[MTLCompileOptions new] autorelease];
  if (@available(macOS 15.0, *)) {
    options.mathMode = MTLMathModeSafe;
  } else {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    options.fastMathEnabled = NO;
#pragma clang diagnostic pop
  }
  NSError *error = nil;
  id<MTLLibrary> library = [gpu_device newLibraryWithSource:source
                                                    options:options
                                                      error:&error];
  if (!library) {
    snprintf(why, room, "%s", error.localizedDescription.UTF8String);
    return true;
  }
  bool wrong = false;
  if (by->computes) {
    id<MTLFunction> cs = [library newFunctionWithName:@"cs"];
    by->compute = cs
      ? [gpu_device newComputePipelineStateWithFunction:cs error:&error] : nil;
    [cs release];
    if (!by->compute) {
      snprintf(why, room, "%s", cs ? error.localizedDescription.UTF8String
               : "it has no function cs");
      wrong = true;
    }
  } else {
    by->vs = [library newFunctionWithName:@"vs"];
    by->fs = [library newFunctionWithName:@"fs"];
    if (!by->vs || !by->fs) {
      snprintf(why, room, "it has no function %s", by->vs ? "fs" : "vs");
      wrong = true;
    } else if (by->said.targets == 1) {
      wrong = !pipeline(by, &gpu_format, 1, MTLPixelFormatInvalid, "", 1, NULL,
                        why, room);
    }
  }
  [library release];
  return wrong;
}

// Whether the GPU has what a shader says it needs, by the name that
// WebGPU has for it. What is a matter of the language alone was seen to
// as the shader was made MSL, and Metal says if it has none of it.
static bool has(const char *need) {
  if (strchr(need, '_')) return true;
  if (!strcmp(need, "texture-compression-bc")) {
    return gpu_device.supportsBCTextureCompression;
  }
  if (!strcmp(need, "float32-filterable")) {
    return gpu_device.supports32BitFloatFiltering;
  }
  // a GPU of Apple's own has these two, and another has neither
  if (!strcmp(need, "texture-compression-etc2")
      || !strcmp(need, "texture-compression-astc")) {
    return gpu_device.hasUnifiedMemory;
  }
  return !strcmp(need, "subgroups") || !strcmp(need, "timestamp-query")
    || !strcmp(need, "depth-clip-control")
    || !strcmp(need, "dual-source-blending")
    || !strcmp(need, "clip-distances")
    || !strcmp(need, "indirect-first-instance")
    || !strcmp(need, "depth32float-stencil8")
    || !strcmp(need, "rg11b10ufloat-renderable")
    || !strcmp(need, "bgra8unorm-storage")
    || !strcmp(need, "float32-blendable") || !strcmp(need, "shader-f16");
}

// Gives a layer shaders, as a compiler wrote them: one after another,
// each begun by a line that says its number, its name and what it
// does, and then a line for each memory that it goes to. The layer's
// other shaders are left as they are: what is given is what is new, or
// another now.
//
// A shader that is new and that the GPU refuses is there, and nothing
// is drawn or run by it. One that there was stays as it was if the GPU
// refuses the new text: so no frame is lost to a text that is no
// shader. One that draws, taken in place of one that draws, waits
// until the module draws anew, a frame or a pass of the layer's
// (gpu_take_over): the frame that the layer has until then was made
// for the one there was, and is drawn by it again as often as the
// screen is, while the new one may ask for a memory that the module
// binds only as it draws anew.
void gpu_shaders(const char *layer, const char *text, size_t length) {
  @autoreleasepool {
    Layer *of = gpu_layer(layer);
    const char *end = text + length;
    const char *part = text;
    while (part < end) {
      // the part is up to the next line that begins a shader
      const char *next = part + 1;
      while (next < end) {
        next = memchr(next, '\n', end - next);
        if (!next) { next = end; break; }
        next++;
        if (end - next > 11 && !strncmp(next, "//! shader ", 11)) break;
      }
      unsigned at = 0;
      char called[80] = "", does[40] = "";
      bool head = !strncmp(part, "//! shader ", 11)
        && sscanf(part + 11, "%u %79s %39s", &at, called, does) == 3;
      if (head && at < SHADERS) {
        Shader fresh;
        memset(&fresh, 0, sizeof fresh);
        fresh.there = true;
        fresh.computes = strcmp(does, "draws") != 0;
        said_of(&fresh, part, next - part);
        // what it needs of the GPU that not every GPU has
        char lacks[160] = "";
        for (const char *line = part; line < next;) {
          const char *stop = memchr(line, '\n', next - line);
          if (!stop) stop = next;
          char need[80];
          if (!strncmp(line, "//! needs ", 10)
              && sscanf(line + 10, "%79s", need) == 1 && !has(need)) {
            snprintf(lacks + strlen(lacks), sizeof lacks - strlen(lacks),
                     "%s%s", lacks[0] ? ", " : "", need);
          }
          line = stop + 1;
        }
        Shader *was = &of->shaders[at];
        char why[2000] = "";
        gpu_made++;
        if (lacks[0]) {
          fprintf(stderr, "ggg: the shader %s of %s needs %s, which this GPU "
                  "has none of\n", called, layer, lacks);
          gpu_made--;
          gpu_refused++;
          if (!was->there) {
            was->there = was->broken = true;
            was->computes = fresh.computes;
          }
        } else if (refused(&fresh, part, next - part, why, sizeof why)) {
          gpu_refused++;
          bool kept = was->there && !was->broken;
          fprintf(stderr, "the shader %s of %s: %s\nggg: the shader %s of %s "
                  "is %s\n", called, layer, why, called, layer,
                  kept ? "kept as it was" : "not used");
          forgotten(&fresh);
          if (!kept) {
            was->there = was->broken = true;
            was->computes = fresh.computes;
          }
        } else if (was->there && !was->broken && !was->computes
                   && !fresh.computes
                   && (of->waiting[at]
                       || (of->waiting[at] = calloc(1, sizeof fresh)))) {
          // one that draws in place of one that draws waits until the
          // module draws anew (gpu_take_over)
          if (of->waiting[at]->there) forgotten(of->waiting[at]);
          *of->waiting[at] = fresh;
        } else {
          unwaited(of, at);
          if (was->there) forgotten(was);
          *was = fresh;
        }
      }
      part = next;
    }
  }
}

// Draws what one draw says, in a pass that has its shader set: so many
// things of so many corners, numbered by a buffer's words or from 0; or
// as many as a buffer says.
void gpu_drawn(id<MTLRenderCommandEncoder> pass, Layer *of, Shader *own,
               const Draw *d) {
  for (int slot = 0; slot < own->said.nbuffers; slot++) {
    id<MTLBuffer> from;
    Own *has;
    if (!memory_of(of, own->said.buffers[slot].name, &from, &has) || !from) {
      gpu_fail("a shader reads its corners from %s, which nothing has given "
               "it a buffer for", own->said.buffers[slot].name);
      return;
    }
    [pass setVertexBuffer:from offset:0 atIndex:CORNERS_BUFFER - slot];
  }
  MTLPrimitiveType shape = own->said.shape;
  id<MTLBuffer> indices = d->indices ? gpu_own(of, d->indices)->buffer : nil;
  if (d->counts) {
    id<MTLBuffer> counts = gpu_own(of, d->counts)->buffer;
    if (!counts) return;
    if (indices) {
      [pass drawIndexedPrimitives:shape
                        indexType:MTLIndexTypeUInt32
                      indexBuffer:indices
                indexBufferOffset:0
                   indirectBuffer:counts
             indirectBufferOffset:(NSUInteger)d->at * 4];
    } else {
      [pass drawPrimitives:shape
            indirectBuffer:counts
      indirectBufferOffset:(NSUInteger)d->at * 4];
    }
  } else if (indices) {
    // no more of them than the buffer has
    uint64_t has = indices.length / 4;
    if (!d->corners || (uint64_t)d->from + d->corners > has) return;
    [pass drawIndexedPrimitives:shape
                     indexCount:d->corners
                      indexType:MTLIndexTypeUInt32
                    indexBuffer:indices
              indexBufferOffset:(NSUInteger)d->from * 4
                  instanceCount:d->count
                     baseVertex:0
                   baseInstance:d->first];
  } else {
    uint32_t corners = d->hasCorners ? d->corners : own->said.corners;
    if (!corners) return;
    [pass drawPrimitives:shape
             vertexStart:0
             vertexCount:corners
           instanceCount:d->count
            baseInstance:d->first];
  }
}

// ---- a frame

// What the frame is drawn on besides the screen, if its app said: a
// texture with several samples to a pixel, which are made one on the
// screen, and a depth for each pixel. As big as the screen is.
static struct {
  uint32_t w, h, samples;
  bool depth;
  id<MTLTexture> several, depths;
} beside;

static id<MTLTexture> attachment(uint32_t w, uint32_t h, MTLPixelFormat kind,
                                 uint32_t samples) {
  MTLTextureDescriptor *of = [MTLTextureDescriptor
    texture2DDescriptorWithPixelFormat:kind width:w height:h mipmapped:NO];
  of.textureType = samples > 1 ? MTLTextureType2DMultisample
    : MTLTextureType2D;
  of.sampleCount = samples;
  of.usage = MTLTextureUsageRenderTarget;
  of.storageMode = MTLStorageModePrivate;
  return [gpu_device newTextureWithDescriptor:of];
}

static void beside_of(uint32_t w, uint32_t h) {
  if (beside.w == w && beside.h == h && beside.samples == gpu_framing.samples
      && beside.depth == gpu_framing.depth) return;
  [beside.several release];
  [beside.depths release];
  beside.w = w;
  beside.h = h;
  beside.samples = gpu_framing.samples;
  beside.depth = gpu_framing.depth;
  beside.several = beside.samples > 1
    ? attachment(w, h, gpu_format, beside.samples) : nil;
  beside.depths = beside.depth
    ? attachment(w, h, FRAME_DEPTH, beside.samples) : nil;
}

// Who waits for the next frame's pixels, as RGBA bytes, row after row.
static void (*reader)(uint32_t w, uint32_t h, const uint8_t *pixels);

void gpu_read(void (*to)(uint32_t w, uint32_t h, const uint8_t *pixels)) {
  reader = to;
}

static uint32_t within(float at, uint32_t most) {
  long v = (long)(at + 0.5f);
  return v < 0 ? 0 : v > (long)most ? most : (uint32_t)v;
}

static double channel(uint32_t color, int shift) {
  return ((color >> shift) & 255) / 255.0;
}

uint32_t gpu_frames, gpu_records;       // drawn, and of the last frame
uint64_t gpu_since;
double gpu_took = -1;

// The GPU has done all that it was given, for the frame before may read
// what is written over.
void gpu_atlas(Layer *of, const uint8_t *coverage, uint32_t from,
               uint32_t rows) {
  gpu_settled();
  memcpy((uint8_t *)of->atlas.contents + (size_t)from * ATLAS_SIZE, coverage,
         (size_t)rows * ATLAS_SIZE);
}

// Draws a frame: its layers, the first under the rest, over a screen
// cleared to a color. Returns whether it was put on the screen.
bool gpu_sheets(Sheet *sheets, int nsheets, uint32_t clear) {
  @autoreleasepool {
    // what the turn has given the GPU so far is done before the screen
    // is asked for a texture, which is where a frame waits for the
    // screen; and before the host writes the frame's own buffers
    gpu_settled();
    double made = (double)(SDL_GetTicksNS() - gpu_since) / 1e6;
    id<CAMetalDrawable> shown = [surface nextDrawable];
    uint64_t from = SDL_GetTicksNS();
    // the window is away: the next frame is drawn
    if (!shown) return false;
    id<MTLTexture> target = shown.texture;
    uint32_t tw = (uint32_t)target.width, th = (uint32_t)target.height;
    beside_of(tw, th);
    MTLRenderPassDescriptor *drawing =
      [MTLRenderPassDescriptor renderPassDescriptor];
    MTLRenderPassColorAttachmentDescriptor *color =
      drawing.colorAttachments[0];
    color.texture = beside.several ? beside.several : target;
    color.resolveTexture = beside.several ? target : nil;
    color.loadAction = MTLLoadActionClear;
    color.storeAction = beside.several ? MTLStoreActionMultisampleResolve
      : MTLStoreActionStore;
    color.clearColor = MTLClearColorMake(
      channel(clear, 16), channel(clear, 8), channel(clear, 0),
      channel(clear, 24));
    if (beside.depths) {
      drawing.depthAttachment.texture = beside.depths;
      drawing.depthAttachment.clearDepth = 1;
      drawing.depthAttachment.loadAction = MTLLoadActionClear;
      drawing.depthAttachment.storeAction = MTLStoreActionDontCare;
    }
    // the frame's buffers are written before its pass is begun: the GPU
    // has nothing in hand, and so reads them as they are now
    for (int s = 0; s < nsheets; s++) {
      Sheet *f = &sheets[s];
      Layer *of = f->of;
      if (f->coverage) {
        gpu_atlas(of, f->coverage, f->from, f->rows);
      }
      if (!f->fresh) continue;
      gpu_take_over(of);
      of->records = grown(of, of->records, &of->recordsSize,
                          (uint64_t)f->count * RECORD_BYTES);
      of->extras = grown(of, of->extras, &of->extrasSize,
                         (uint64_t)f->words * 4);
      if (f->count) {
        memcpy(of->records.contents, f->records,
               (size_t)f->count * RECORD_BYTES);
      }
      if (f->words) {
        memcpy(of->extras.contents, f->extras, (size_t)f->words * 4);
      }
      of->count = f->count;
      of->shader = f->shader;
      memcpy(of->drawing, of->asked, sizeof of->asked[0] * of->nasked);
      of->ndrawing = of->nasked;
      of->nasked = 0;
    }
    id<MTLCommandBuffer> commands = [gpu_queue commandBuffer];
    id<MTLRenderCommandEncoder> pass =
      [commands renderCommandEncoderWithDescriptor:drawing];
    MTLPixelFormat held = gpu_framing.depth ? FRAME_DEPTH
      : MTLPixelFormatInvalid;
    const char *heldKind = gpu_framing.depth ? "depth32float" : "";
    uint32_t count = 0;
    for (int s = 0; s < nsheets; s++) {
      Sheet *f = &sheets[s];
      Layer *of = f->of;
      Shader *by = of->shader < SHADERS ? &of->shaders[of->shader] : NULL;
      if (!by || !by->there || by->computes || by->broken || !of->records) {
        continue;
      }
      // its part of the screen, kept within the screen
      uint32_t x = f->part ? within(f->view[0], tw) : 0;
      uint32_t y = f->part ? within(f->view[1], th) : 0;
      uint32_t w = f->part ? within(f->view[2], tw - x) : tw;
      uint32_t h = f->part ? within(f->view[3], th - y) : th;
      if (w < 1 || h < 1) continue;
      // the shader is told the part's size as its screen's, and where
      // the part's corner is: a pixel's place comes to it from the
      // corner of all that is drawn on. A layer is one part of one
      // frame, and so its four numbers are in a buffer of its own
      float screen[4] = { (float)w, (float)h, (float)x, (float)y };
      memcpy(of->screen.contents, screen, sizeof screen);
      count += of->count;
      MTLViewport port = { x, y, w, h, 0, 1 };
      MTLScissorRect cut = { x, y, w, h };
      [pass setViewport:port];
      [pass setScissorRect:cut];
      // the records in order, and between them what the module draws by
      // shaders of its own, each where it was asked
      uint32_t from = 0;
      for (int k = 0; k <= of->ndrawing; k++) {
        const Draw *d = k < of->ndrawing ? &of->drawing[k] : NULL;
        uint32_t to = d ? (d->after < from ? from
                           : d->after > of->count ? of->count : d->after)
          : of->count;
        if (to > from) {
          Pipe *pipe = NULL;
          if (gpu_pipeline(by, &gpu_format, 1, held, heldKind,
                           gpu_framing.samples, &pipe)
              && gpu_set(pass, of, by, pipe)) {
            [pass drawPrimitives:by->said.shape
                     vertexStart:0
                     vertexCount:6
                   instanceCount:to - from
                    baseInstance:from];
          }
        }
        from = to;
        if (!d) break;
        Shader *own = d->by < SHADERS ? &of->shaders[d->by] : NULL;
        if (!own || !own->there || own->computes || own->broken
            || d->count < 1) continue;
        if (own->said.targets != 1) {
          fprintf(stderr, "ggg: a shader that gives several colors draws on "
                  "textures, in a pass, and not on the screen\n");
          continue;
        }
        Pipe *pipe = NULL;
        if (!gpu_pipeline(own, &gpu_format, 1, held, heldKind,
                          gpu_framing.samples, &pipe)
            || !gpu_set(pass, of, own, pipe)) continue;
        gpu_drawn(pass, of, own, d);
      }
    }
    gpu_frames++;
    gpu_records = count;
    [pass endEncoding];
    // the parts of it that were asked for, as textures; and all of it,
    // for who waits for its pixels
    void (*reads)(uint32_t, uint32_t, const uint8_t *) = reader;
    reader = NULL;
    id<MTLBuffer> back = reads ? storage((uint64_t)tw * th * 4) : nil;
    id<MTLBlitCommandEncoder> copy = [commands blitCommandEncoder];
    for (int s = 0; s < nsheets; s++) {
      Layer *of = sheets[s].of;
      for (int k = 0; k < of->nkeeps; k++) {
        Own *to = gpu_own(of, of->keeps[k].id);
        if (!to->texture) continue;
        if (to->format != gpu_format || to->samples > 1) {
          fprintf(stderr, "ggg: a part of the frame is kept in a texture of "
                  "the format \"screen\", of one sample to a pixel\n");
          continue;
        }
        uint32_t w = to->w < tw ? to->w : tw, h = to->h < th ? to->h : th;
        int32_t x = of->keeps[k].x, y = of->keeps[k].y;
        MTLOrigin at = {
          x < 0 ? 0 : (uint32_t)x > tw - w ? tw - w : (uint32_t)x,
          y < 0 ? 0 : (uint32_t)y > th - h ? th - h : (uint32_t)y, 0,
        };
        [copy copyFromTexture:target
                  sourceSlice:0
                  sourceLevel:0
                 sourceOrigin:at
                   sourceSize:MTLSizeMake(w, h, 1)
                    toTexture:to->texture
             destinationSlice:0
             destinationLevel:0
            destinationOrigin:MTLOriginMake(0, 0, 0)];
      }
      of->nkeeps = 0;
    }
    if (back) {
      [copy copyFromTexture:target
                sourceSlice:0
                sourceLevel:0
               sourceOrigin:MTLOriginMake(0, 0, 0)
                 sourceSize:MTLSizeMake(tw, th, 1)
                   toBuffer:back
          destinationOffset:0
     destinationBytesPerRow:(NSUInteger)tw * 4
   destinationBytesPerImage:(NSUInteger)tw * th * 4];
    }
    [copy endEncoding];
    gpu_given(commands);
    // the GPU does what the frame gave it before the frame is shown: so
    // long the frame took to make
    gpu_settled();
    gpu_took = made + (double)(SDL_GetTicksNS() - from) / 1e6;
    // when it is seen, by the clock that CACurrentMediaTime reads, and 0
    // if it never is (gpu_shown)
    uint32_t number = gpu_frames;
    [shown addPresentedHandler:^(id<MTLDrawable> drawable) {
      CFTimeInterval when = drawable.presentedTime;
      uint64_t at = 0;
      if (when > 0) {
        double off = SDL_GetTicksNS() / 1e9 - CACurrentMediaTime();
        at = (uint64_t)((when + off) * 1e9);
      }
      SDL_LockMutex(seeing);
      if (number >= seen_frame) {
        seen_frame = number;
        seen_at = at;
      }
      SDL_BroadcastCondition(told_seen);
      SDL_UnlockMutex(seeing);
    }];
    [shown present];
    if (back) {
      // the screen's bytes are blue first
      const uint8_t *rows = back.contents;
      uint8_t *pixels = malloc((size_t)tw * th * 4);
      for (size_t k = 0; k < (size_t)tw * th * 4; k += 4) {
        pixels[k] = rows[k + 2];
        pixels[k + 1] = rows[k + 1];
        pixels[k + 2] = rows[k];
        pixels[k + 3] = rows[k + 3];
      }
      reads(tw, th, pixels);
      free(pixels);
      [back release];
    }
    return true;
  }
}

// An app's frame: `count` records at `records` and `words` words at
// `extras`, drawn by its shader of that number over a screen cleared
// to a color; with the rows of its glyphs that are new.
bool gpu_submit(uint32_t shader, const uint8_t *records, uint32_t count,
                const uint8_t *extras, uint32_t words, uint32_t clear,
                const uint8_t *coverage, uint32_t from, uint32_t rows) {
  Sheet sheet = { 0 };
  sheet.of = gpu_layer("app");
  sheet.shader = shader;
  sheet.records = records;
  sheet.extras = extras;
  sheet.count = count;
  sheet.words = words;
  sheet.fresh = true;
  sheet.coverage = rows ? coverage : NULL;
  sheet.from = from;
  sheet.rows = rows;
  return gpu_sheets(&sheet, 1, clear);
}

// The app is left: its layers are gone, with their shaders, and its
// buffers and textures; and the frame is drawn as it is unless said.
void gpu_left(void) {
  gpu_settled();
  for (int k = 0; k < 4 && layers[k]; k++) {
    Layer *of = layers[k];
    for (int s = 0; s < SHADERS; s++) {
      if (of->shaders[s].there) forgotten(&of->shaders[s]);
      unwaited(of, s);
    }
    for (uint32_t id = 0; id < of->nowns; id++) {
      [of->owns[id].buffer release];
      [of->owns[id].texture release];
    }
    [of->screen release];
    [of->atlas release];
    [of->records release];
    [of->extras release];
    free(of->owns);
    free(of);
    layers[k] = NULL;
  }
  gpu_framing.samples = 1;
  gpu_framing.depth = false;
  failed[0] = 0;
}

// Puts the device away, and the app's layers with it.
void gpu_end(void) {
  gpu_settled();
  [gpu_queue release];
  gpu_queue = nil;
  [gpu_device release];
  gpu_device = nil;
  if (view) SDL_Metal_DestroyView(view);
  view = NULL;
}
