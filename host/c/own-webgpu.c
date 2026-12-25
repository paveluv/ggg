// host/c/own-webgpu.c - what a module does with buffers and textures of its own
// on the GPU, with passes that draw onto textures, and with its shaders
// that compute (ggg/gpu.schwa): the rest of the GPU of the host in C
// (gpu.h). A buffer's or a texture's number is the host's to give, and
// what a module asks to read comes back to it later, when the GPU has
// it: own_given hands those over, one at a time.

#include <math.h>
#include <png.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <SDL3/SDL_timer.h>
#include "gpu-webgpu.h"

static uint32_t numbered;       // the buffers and textures made so far

// What has come back for the module, in the order it came.
static Given came[128];
static int ncame;

static void comes(Given one) {
  if (ncame < 128) came[ncame++] = one;
  else free(one.bytes);
}

bool own_given(Given *one) {
  if (!ncame) return false;
  *one = came[0];
  memmove(came, came + 1, --ncame * sizeof came[0]);
  return true;
}

// The app is left: the numbers begin again.
void own_left(void) {
  numbered = 0;
  for (int k = 0; k < ncame; k++) free(came[k].bytes);
  ncame = 0;
}

static bool starts(const char *text, const char *with) {
  return !strncmp(text, with, strlen(with));
}

// How many bytes a texel of a format is, of those that are read back;
// 0 of the others.
static uint32_t texel_bytes(const char *kind) {
  if (starts(kind, "rgba32")) return 16;
  if (starts(kind, "rgba16") || starts(kind, "rg32")) return 8;
  if (starts(kind, "rgba8") || starts(kind, "bgra8") || starts(kind, "rg16")
      || starts(kind, "r32") || starts(kind, "rgb10a2")
      || starts(kind, "rg11b10") || !strcmp(kind, "depth32float")) return 4;
  if (starts(kind, "rg8") || starts(kind, "r16") || starts(kind, "depth16")) {
    return 2;
  }
  return starts(kind, "r8") ? 1 : 0;
}

// ---- buffers

// A buffer is whatever a shader or a draw has it as: words that shaders
// read and write, corners' numbers, what corners are read from, how
// many to draw or to run.
uint32_t own_buffer(Layer *of, uint32_t words) {
  uint32_t id = ++numbered;
  Own *own = gpu_own(of, id);
  WGPUBufferDescriptor as = { 0 };
  as.size = words ? (uint64_t)words * 4 : 4;
  as.usage = WGPUBufferUsage_Storage | WGPUBufferUsage_Uniform
    | WGPUBufferUsage_CopyDst | WGPUBufferUsage_CopySrc
    | WGPUBufferUsage_Index | WGPUBufferUsage_Vertex
    | WGPUBufferUsage_Indirect;
  own->buffer = wgpuDeviceCreateBuffer(gpu_device, &as);
  own->size = as.size;
  return id;
}

void own_write(Layer *of, uint32_t id, uint32_t at, const uint8_t *words,
               uint32_t count) {
  Own *to = gpu_own(of, id);
  if (to->buffer) {
    wgpuQueueWriteBuffer(gpu_queue, to->buffer, (uint64_t)at * 4, words,
                         (size_t)count * 4);
  }
}

// What is being read back: a buffer that the GPU copies to, and what
// is made of its bytes once they are there.
typedef struct {
  Layer *of;
  WGPUBuffer back;
  uint32_t id, at;
  size_t size;
  uint32_t w, h, each, stride; // of a texture's level, or 0s
  bool timed;
  WGPUBuffer kept;
  WGPUQuerySet set;
  bool asked;                   // the GPU was asked for it
  uint8_t *to;                  // where it is waited for (own_take), and
  int *done;                    // what is told: 1 if it came, -1 if not
} Reading;

int own_owed;                   // how many of them have not come

static void on_back(WGPUMapAsyncStatus status, WGPUStringView message,
                    void *with, void *u2) {
  (void)message; (void)u2;
  Reading *r = with;
  if (r->asked) own_owed--;
  if (status == WGPUMapAsyncStatus_Success) {
    const uint8_t *bytes = wgpuBufferGetConstMappedRange(r->back, 0, r->size);
    Given one = { 0 };
    one.of = r->of;
    one.id = r->id;
    one.at = r->at;
    if (r->timed) {
      // when the pass began and when it ended, in a billionth of a
      // second each
      uint64_t times[2];
      memcpy(times, bytes, 16);
      one.timed = true;
      one.ms = (float)((double)(times[1] - times[0]) / 1e6);
    } else if (r->each) {
      // its texels row after row, filled out to whole words
      size_t row = (size_t)r->w * r->each;
      one.size = (row * r->h + 3) / 4 * 4;
      one.bytes = calloc(1, one.size);
      for (uint32_t y = 0; y < r->h; y++) {
        memcpy(one.bytes + y * row, bytes + (size_t)y * r->stride, row);
      }
    } else if (r->to) {
      memcpy(r->to, bytes, r->size);
    } else {
      one.size = r->size;
      one.bytes = malloc(r->size);
      memcpy(one.bytes, bytes, r->size);
    }
    wgpuBufferUnmap(r->back);
    if (!r->to) comes(one);
  }
  if (r->done) *r->done = status == WGPUMapAsyncStatus_Success ? 1 : -1;
  wgpuBufferDestroy(r->back);
  if (r->kept) wgpuBufferDestroy(r->kept);
  if (r->set) wgpuQuerySetDestroy(r->set);
  free(r);
}

static void awaited(Reading *r) {
  WGPUBufferMapCallbackInfo told = { 0 };
  told.mode = WGPUCallbackMode_AllowProcessEvents;
  told.callback = on_back;
  told.userdata1 = r;
  r->asked = true;
  own_owed++;
  wgpuBufferMapAsync(r->back, WGPUMapMode_Read, 0, r->size, told);
}

static WGPUBuffer back_of(uint64_t size) {
  WGPUBufferDescriptor as = { 0 };
  as.size = size;
  as.usage = WGPUBufferUsage_CopyDst | WGPUBufferUsage_MapRead;
  return wgpuDeviceCreateBuffer(gpu_device, &as);
}

static void submitted(WGPUCommandEncoder encoder) {
  WGPUCommandBuffer commands = wgpuCommandEncoderFinish(encoder, NULL);
  wgpuQueueSubmit(gpu_queue, 1, &commands);
  wgpuCommandBufferRelease(commands);
  wgpuCommandEncoderRelease(encoder);
}

// Has the GPU copy a buffer's words to where they are read, once it has
// done what it was asked so far; nothing is asked of no buffer.
static Reading *reading(Layer *of, uint32_t id, uint32_t at,
                        uint32_t words) {
  Own *from = gpu_own(of, id);
  if (!from->buffer || words < 1
      || ((uint64_t)at + words) * 4 > from->size) return NULL;
  Reading *r = calloc(1, sizeof *r);
  r->of = of;
  r->id = id;
  r->at = at;
  r->size = (size_t)words * 4;
  r->back = back_of(r->size);
  WGPUCommandEncoder encoder = wgpuDeviceCreateCommandEncoder(gpu_device, NULL);
  wgpuCommandEncoderCopyBufferToBuffer(encoder, from->buffer,
                                       (uint64_t)at * 4, r->back, 0, r->size);
  submitted(encoder);
  return r;
}

// Asks for a buffer's words back: they come to the module later.
void own_read(Layer *of, uint32_t id, uint32_t at, uint32_t words) {
  Reading *r = reading(of, id, at, words);
  if (r) awaited(r);
}

// Reads a buffer's words, once the GPU has done all that it was asked,
// which is waited for. Returns whether there are such words.
bool own_take(Layer *of, uint32_t id, uint32_t at, uint32_t words,
              uint8_t *to) {
  Reading *r = reading(of, id, at, words);
  if (!r) return false;
  int done = 0;
  r->to = to;
  r->done = &done;
  awaited(r);
  while (!done) {
    gpu_pump();
    if (!done) SDL_DelayNS(20000);
  }
  return done > 0;
}

// Asks for a level of a layer of a texture back; nothing comes of no
// texture, or of one whose texels are not read so.
void own_read_texture(Layer *of, uint32_t id, uint32_t level,
                      uint32_t slice) {
  Own *has = gpu_own(of, id);
  uint32_t each = has->texture ? texel_bytes(gpu_format_name(has->format)) : 0;
  if (!each || has->samples > 1) return;
  Reading *r = calloc(1, sizeof *r);
  r->of = of;
  r->id = id;
  r->at = level;
  r->w = has->w >> level ? has->w >> level : 1;
  r->h = has->h >> level ? has->h >> level : 1;
  r->each = each;
  r->stride = (r->w * each + 255) / 256 * 256;
  r->size = (size_t)r->stride * r->h;
  r->back = back_of(r->size);
  WGPUTexelCopyTextureInfo source = { 0 };
  source.texture = has->texture;
  source.mipLevel = level;
  source.origin.z = slice;
  WGPUTexelCopyBufferInfo to = { 0 };
  to.buffer = r->back;
  to.layout.bytesPerRow = r->stride;
  to.layout.rowsPerImage = r->h;
  WGPUExtent3D size = { r->w, r->h, 1 };
  WGPUCommandEncoder encoder = wgpuDeviceCreateCommandEncoder(gpu_device, NULL);
  wgpuCommandEncoderCopyTextureToBuffer(encoder, &source, &to, &size);
  submitted(encoder);
  awaited(r);
}

void own_free(Layer *of, uint32_t id) {
  Own *gone = gpu_own(of, id);
  if (!gone->buffer && !gone->texture) return;
  for (int k = 0; k < of->nbound;) {
    if (of->bound[k].id == id) of->bound[k] = of->bound[--of->nbound];
    else k++;
  }
  if (gone->buffer) wgpuBufferDestroy(gone->buffer);
  if (gone->texture) wgpuTextureDestroy(gone->texture);
  if (gone->empty) wgpuTextureDestroy(gone->empty);
  memset(gone, 0, sizeof *gone);
  gpu_unbound(of);
}

// A buffer, or a texture: whichever the number is of, as the memory
// that shaders have by a name.
void own_bind(Layer *of, const char *name, uint32_t id) {
  int k = 0;
  while (k < of->nbound && strcmp(of->bound[k].name, name)) k++;
  if (k == of->nbound) {
    if (k == 32) return;
    of->nbound++;
    snprintf(of->bound[k].name, sizeof of->bound[k].name, "%s", name);
  }
  of->bound[k].id = id;
  gpu_unbound(of);
}

void own_first(Layer *of, bool is) {
  if (of->ownFirst == is) return;
  for (int k = 0; k < of->nbound; k++) {
    if (of->bound[k].id && gpu_frames_own(of->bound[k].name)) {
      of->ownFirst = is;
      gpu_unbound(of);
      return;
    }
  }
}

// ---- timing

// Asks that a shader's next run be timed, by the GPU's own clock: the
// module is told the shader and how long it took, in milliseconds, or
// -1 where the GPU tells no time.
void own_time(Layer *of, uint32_t by) {
  if (by >= SHADERS || !of->shaders[by].there) return;
  if (wgpuDeviceHasFeature(gpu_device, WGPUFeatureName_TimestampQuery)) {
    of->shaders[by].timed = true;
    return;
  }
  Given one = { 0 };
  one.of = of;
  one.timed = true;
  one.id = by;
  one.ms = -1;
  comes(one);
}

// What times a pass for a shader that asked to be timed, or nothing.
static Reading *timing(Layer *of, Shader *s, uint32_t by,
                       WGPUPassTimestampWrites *as) {
  if (!s->timed) return NULL;
  s->timed = false;
  Reading *r = calloc(1, sizeof *r);
  r->of = of;
  r->timed = true;
  r->id = by;
  r->size = 16;
  WGPUQuerySetDescriptor two = { 0 };
  two.type = WGPUQueryType_Timestamp;
  two.count = 2;
  r->set = wgpuDeviceCreateQuerySet(gpu_device, &two);
  WGPUBufferDescriptor kept = { 0 };
  kept.size = 16;
  kept.usage = WGPUBufferUsage_QueryResolve | WGPUBufferUsage_CopySrc;
  r->kept = wgpuDeviceCreateBuffer(gpu_device, &kept);
  r->back = back_of(16);
  memset(as, 0, sizeof *as);
  as->querySet = r->set;
  as->beginningOfPassWriteIndex = 0;
  as->endOfPassWriteIndex = 1;
  return r;
}

static void timed(Reading *r, WGPUCommandEncoder encoder) {
  if (!r) return;
  wgpuCommandEncoderResolveQuerySet(encoder, r->set, 0, 2, r->kept, 0);
  wgpuCommandEncoderCopyBufferToBuffer(encoder, r->kept, 0, r->back, 0, 16);
}

// ---- textures

// The formats of textures that shaders may write texels of.
static const char *STORED[] = {
  "rgba8unorm", "rgba8snorm", "rgba8uint", "rgba8sint", "rgba16uint",
  "rgba16sint", "rgba16float", "r32uint", "r32sint", "r32float", "rg32uint",
  "rg32sint", "rg32float", "rgba32uint", "rgba32sint", "rgba32float", NULL,
};

// A texture: of a format, by the GPU's name for it; so many texels
// across and down; `deep` layers, or slices if it is a volume; so many
// levels, each half the one before; and so many samples to a pixel. It
// is all that its format lets it be: one that shaders sample, that is
// drawn on, that shaders write. "screen" is the format of the frame on
// the screen, whichever that is here.
uint32_t own_texture(Layer *of, const char *named, uint32_t w, uint32_t h,
                     uint32_t deep, uint32_t levels, uint32_t samples,
                     bool volume) {
  uint32_t id = ++numbered;
  Own *own = gpu_own(of, id);
  own->format = !strcmp(named, "screen") ? gpu_format
    : gpu_format_named(named);
  const char *kind = gpu_format_name(own->format);
  bool depth = starts(kind, "depth") || starts(kind, "stencil");
  bool drawable = depth || !(strstr(kind, "snorm") || strstr(kind, "rgb9e5")
                             || starts(kind, "bc") || starts(kind, "etc")
                             || starts(kind, "eac") || starts(kind, "astc"));
  bool stored = false;
  for (const char **s = STORED; *s; s++) stored = stored || !strcmp(*s, kind);
  own->samples = samples ? samples : 1;
  own->w = w ? w : 1;
  own->h = h ? h : 1;
  own->deep = deep ? deep : 1;
  own->levels = levels ? levels : 1;
  WGPUTextureDescriptor as = { 0 };
  as.usage = WGPUTextureUsage_TextureBinding
    | (drawable ? WGPUTextureUsage_RenderAttachment : 0)
    | (own->samples > 1 ? 0 : WGPUTextureUsage_CopySrc
       | WGPUTextureUsage_CopyDst
       | (stored ? WGPUTextureUsage_StorageBinding : 0));
  as.dimension = volume ? WGPUTextureDimension_3D : WGPUTextureDimension_2D;
  as.size.width = own->w;
  as.size.height = own->h;
  as.size.depthOrArrayLayers = own->deep;
  as.format = own->format;
  as.mipLevelCount = own->levels;
  as.sampleCount = own->samples;
  own->texture = wgpuDeviceCreateTexture(gpu_device, &as);
  return id;
}

// Writes a level of a layer of a texture, all of it: `bytes` is its
// texels, row after row, w by h of them.
void own_paint(Layer *of, uint32_t id, uint32_t level, uint32_t layer,
               const uint8_t *bytes, uint32_t size, uint32_t w, uint32_t h) {
  Own *has = gpu_own(of, id);
  if (!has->texture) return;
  // a format that is kept in blocks has a row of bytes for each row of
  // blocks
  const char *kind = gpu_format_name(has->format);
  uint32_t block = starts(kind, "bc") || starts(kind, "etc2")
    || starts(kind, "eac") ? 4 : 1;
  if (starts(kind, "astc")) {
    const char *by = strchr(kind + 4, 'x');
    block = by ? (uint32_t)atoi(by + 1) : 4;
  }
  uint32_t rows = (h + block - 1) / block;
  WGPUTexelCopyTextureInfo to = { 0 };
  to.texture = has->texture;
  to.mipLevel = level;
  to.origin.z = layer;
  WGPUTexelCopyBufferLayout laid = { 0 };
  laid.bytesPerRow = rows ? size / rows : size;
  laid.rowsPerImage = rows;
  WGPUExtent3D all = { w, h, 1 };
  wgpuQueueWriteTexture(gpu_queue, &to, bytes, size, &laid, &all);
}

// Makes each smaller level of a texture of the one before it: drawn on,
// by a shader of the host's own that samples between four texels.
static void smaller(WGPUTexture texture, WGPUTextureFormat kind) {
  static struct { WGPUTextureFormat kind; WGPURenderPipeline by; } halving[8];
  static int nhalving;
  static WGPUShaderModule module;
  if (!module) {
    WGPUShaderSourceWGSL source = { 0 };
    source.chain.sType = WGPUSType_ShaderSourceWGSL;
    source.code = gpu_text(
      "@group(0) @binding(0) var larger: texture_2d<f32>;\n"
      "@group(0) @binding(1) var how: sampler;\n"
      "struct Corner {\n"
      "  @builtin(position) at: vec4f, @location(0) uv: vec2f,\n"
      "}\n"
      "@vertex fn vs(@builtin(vertex_index) k: u32) -> Corner {\n"
      "  let p = vec2f(f32((k << 1u) & 2u), f32(k & 2u));\n"
      "  return Corner(vec4f(p * 2.0 - 1.0, 0.0, 1.0),\n"
      "                vec2f(p.x, 1.0 - p.y));\n"
      "}\n"
      "@fragment fn fs(c: Corner) -> @location(0) vec4f {\n"
      "  return textureSample(larger, how, c.uv);\n"
      "}\n");
    WGPUShaderModuleDescriptor of = { 0 };
    of.nextInChain = &source.chain;
    module = wgpuDeviceCreateShaderModule(gpu_device, &of);
  }
  WGPURenderPipeline by = NULL;
  for (int k = 0; k < nhalving; k++) {
    if (halving[k].kind == kind) by = halving[k].by;
  }
  if (!by) {
    WGPUColorTargetState target = { 0 };
    target.format = kind;
    target.writeMask = WGPUColorWriteMask_All;
    WGPUFragmentState fragment = { 0 };
    fragment.module = module;
    fragment.entryPoint = gpu_text("fs");
    fragment.targetCount = 1;
    fragment.targets = &target;
    WGPURenderPipelineDescriptor of = { 0 };
    of.vertex.module = module;
    of.vertex.entryPoint = gpu_text("vs");
    of.primitive.topology = WGPUPrimitiveTopology_TriangleList;
    of.multisample.count = 1;
    of.multisample.mask = 0xffffffff;
    of.fragment = &fragment;
    by = wgpuDeviceCreateRenderPipeline(gpu_device, &of);
    if (nhalving < 8) {
      halving[nhalving].kind = kind;
      halving[nhalving++].by = by;
    }
  }
  WGPUSampler how = gpu_sampler("linear");
  WGPUCommandEncoder encoder = wgpuDeviceCreateCommandEncoder(gpu_device, NULL);
  uint32_t layers = wgpuTextureGetDepthOrArrayLayers(texture);
  uint32_t levels = wgpuTextureGetMipLevelCount(texture);
  for (uint32_t layer = 0; layer < layers; layer++) {
    for (uint32_t level = 1; level < levels; level++) {
      WGPUTextureViewDescriptor one = { 0 };
      one.dimension = WGPUTextureViewDimension_2D;
      one.mipLevelCount = 1;
      one.baseArrayLayer = layer;
      one.arrayLayerCount = 1;
      one.baseMipLevel = level;
      WGPUTextureView to = wgpuTextureCreateView(texture, &one);
      one.baseMipLevel = level - 1;
      WGPUTextureView from = wgpuTextureCreateView(texture, &one);
      WGPURenderPassColorAttachment color = { 0 };
      color.view = to;
      color.depthSlice = WGPU_DEPTH_SLICE_UNDEFINED;
      color.loadOp = WGPULoadOp_Clear;
      color.storeOp = WGPUStoreOp_Store;
      WGPURenderPassDescriptor on = { 0 };
      on.colorAttachmentCount = 1;
      on.colorAttachments = &color;
      WGPURenderPassEncoder drawing =
        wgpuCommandEncoderBeginRenderPass(encoder, &on);
      WGPUBindGroupEntry entries[2];
      memset(entries, 0, sizeof entries);
      entries[0].binding = 0;
      entries[0].textureView = from;
      entries[1].binding = 1;
      entries[1].sampler = how;
      WGPUBindGroupLayout layout = wgpuRenderPipelineGetBindGroupLayout(by, 0);
      WGPUBindGroupDescriptor group = { 0 };
      group.layout = layout;
      group.entryCount = 2;
      group.entries = entries;
      WGPUBindGroup bound = wgpuDeviceCreateBindGroup(gpu_device, &group);
      wgpuRenderPassEncoderSetPipeline(drawing, by);
      wgpuRenderPassEncoderSetBindGroup(drawing, 0, bound, 0, NULL);
      wgpuRenderPassEncoderDraw(drawing, 3, 1, 0, 0);
      wgpuRenderPassEncoderEnd(drawing);
      wgpuRenderPassEncoderRelease(drawing);
      wgpuBindGroupRelease(bound);
      wgpuBindGroupLayoutRelease(layout);
      wgpuTextureViewRelease(to);
      wgpuTextureViewRelease(from);
    }
  }
  submitted(encoder);
}

// Makes a texture's smaller levels of its first, each of the one before
// it, a texel of four.
void own_mips(Layer *of, uint32_t id) {
  Own *has = gpu_own(of, id);
  if (has->texture) smaller(has->texture, has->format);
}

// A texture of an image file's pixels, with its smaller levels. The
// module is told its size, two words, across and down, or two of 0 if
// there is no such image, and then the texture is one texel of nothing.
uint32_t own_image(Layer *of, const char *path) {
  uint32_t id = ++numbered;
  Own *own = gpu_own(of, id);
  png_image image;
  memset(&image, 0, sizeof image);
  image.version = PNG_IMAGE_VERSION;
  uint8_t *pixels = NULL;
  uint32_t w = 1, h = 1;
  if (png_image_begin_read_from_file(&image, path)) {
    image.format = PNG_FORMAT_RGBA;
    pixels = malloc(PNG_IMAGE_SIZE(image));
    if (png_image_finish_read(&image, NULL, pixels, 0, NULL)) {
      w = image.width;
      h = image.height;
      // its colors are kept premultiplied by its alpha
      for (size_t k = 0; k < (size_t)w * h * 4; k += 4) {
        uint32_t alpha = pixels[k + 3];
        for (int c = 0; c < 3; c++) {
          pixels[k + c] = (uint8_t)((pixels[k + c] * alpha + 127) / 255);
        }
      }
    } else {
      free(pixels);
      pixels = NULL;
    }
  }
  if (!pixels) fprintf(stderr, "ggg: no image %s: %s\n", path, image.message);
  own->format = WGPUTextureFormat_RGBA8Unorm;
  own->samples = 1;
  own->w = w;
  own->h = h;
  own->deep = 1;
  own->levels = pixels ? 1 + (uint32_t)floor(log2(w > h ? w : h)) : 1;
  WGPUTextureDescriptor as = { 0 };
  as.usage = WGPUTextureUsage_TextureBinding | WGPUTextureUsage_CopyDst
    | WGPUTextureUsage_CopySrc | WGPUTextureUsage_RenderAttachment;
  as.dimension = WGPUTextureDimension_2D;
  as.size.width = w;
  as.size.height = h;
  as.size.depthOrArrayLayers = 1;
  as.format = own->format;
  as.mipLevelCount = own->levels;
  as.sampleCount = 1;
  own->texture = wgpuDeviceCreateTexture(gpu_device, &as);
  Given one = { 0 };
  one.of = of;
  one.id = id;
  one.size = 8;
  one.bytes = calloc(1, 8);
  if (pixels) {
    own_paint(of, id, 0, 0, pixels, w * h * 4, w, h);
    smaller(own->texture, own->format);
    uint32_t size[2] = { w, h };
    memcpy(one.bytes, size, 8);
    free(pixels);
  }
  comes(one);
  return id;
}

// ---- passes onto textures

// Begins a pass that draws on a texture, by shaders that draw: on a
// level of a layer of it, with a depth for each pixel if a texture is
// given for that. What is there is cleared first, the colors to `clear`
// and the depths to the farthest, unless `clear` is -1, when it is
// drawn over as it is. With 0 for the color it draws on a depth
// texture alone.
void own_pass(Layer *of, uint32_t color, uint32_t layer, uint32_t level,
              uint32_t depth, int32_t clear) {
  gpu_take_over(of);
  memset(&of->pass, 0, sizeof of->pass);
  of->passing = true;
  if (color) {
    of->pass.colors[0].id = color;
    of->pass.colors[0].layer = layer;
    of->pass.colors[0].level = level;
    of->pass.ncolors = 1;
  }
  of->pass.depth = depth;
  of->pass.clear = clear;
}

// One more texture that the pass draws on: a shader gives a color for
// each.
void own_pass_also(Layer *of, uint32_t color, uint32_t layer,
                   uint32_t level) {
  if (!of->passing || of->pass.ncolors == 8) return;
  of->pass.colors[of->pass.ncolors].id = color;
  of->pass.colors[of->pass.ncolors].layer = layer;
  of->pass.colors[of->pass.ncolors++].level = level;
}

// Where the samples of the pass's pixels are made one: a level of a
// layer of a texture of one sample, as a pass draws on one.
void own_pass_resolve(Layer *of, uint32_t color, uint32_t layer,
                      uint32_t level) {
  if (!of->passing) return;
  of->pass.resolve.id = color;
  of->pass.resolve.layer = layer;
  of->pass.resolve.level = level;
}

// A draw of the pass's, or what the draws after it are drawn with.
void own_pass_said(Layer *of, Draw what) {
  if (of->passing && of->pass.ndraws < DRAWS) {
    of->pass.draws[of->pass.ndraws++] = what;
  }
}

// With the frame that is being drawn, once the first `after` of its
// records are.
void own_draw(Layer *of, Draw what) {
  if (of->nasked < DRAWS) of->asked[of->nasked++] = what;
}

// Once the frame that is being made is drawn, a part of it is copied
// to a texture, one of the format "screen".
void own_keep(Layer *of, uint32_t id, int32_t x, int32_t y) {
  if (of->nkeeps == 16) return;
  of->keeps[of->nkeeps].id = id;
  of->keeps[of->nkeeps].x = x;
  of->keeps[of->nkeeps++].y = y;
}

static WGPUColor color_of(uint32_t packed) {
  WGPUColor c = {
    ((packed >> 16) & 255) / 255.0, ((packed >> 8) & 255) / 255.0,
    (packed & 255) / 255.0, ((packed >> 24) & 255) / 255.0,
  };
  return c;
}

// Runs the pass, ahead of the frame that is being drawn.
void own_pass_end(Layer *of) {
  if (!of->passing) return;
  of->passing = false;
  Pass *said = &of->pass;
  Own *colors[8];
  WGPUTextureFormat formats[8];
  for (int k = 0; k < said->ncolors; k++) {
    colors[k] = gpu_own(of, said->colors[k].id);
    if (!colors[k]->texture) {
      gpu_fail("a pass draws on what is no %s", "texture");
      return;
    }
    formats[k] = colors[k]->format;
  }
  Own *depth = said->depth ? gpu_own(of, said->depth) : NULL;
  if (depth && !depth->texture) depth = NULL;
  if (!said->ncolors && !depth) return;
  WGPULoadOp load = said->clear == -1 ? WGPULoadOp_Load : WGPULoadOp_Clear;
  // the pass is timed for the first of its shaders that asked
  WGPUPassTimestampWrites writes;
  Reading *clock = NULL;
  for (int k = 0; k < said->ndraws && !clock; k++) {
    const Draw *d = &said->draws[k];
    if (d->what == DRAW && d->by < SHADERS && of->shaders[d->by].there) {
      clock = timing(of, &of->shaders[d->by], d->by, &writes);
    }
  }
  WGPUTextureView views[18];
  int nviews = 0;
  WGPURenderPassColorAttachment on[8];
  for (int k = 0; k < said->ncolors; k++) {
    WGPUTextureViewDescriptor one = { 0 };
    one.dimension = WGPUTextureViewDimension_2D;
    one.baseMipLevel = said->colors[k].level;
    one.mipLevelCount = 1;
    one.baseArrayLayer = said->colors[k].layer;
    one.arrayLayerCount = 1;
    memset(&on[k], 0, sizeof on[k]);
    on[k].view = views[nviews++] =
      wgpuTextureCreateView(colors[k]->texture, &one);
    on[k].depthSlice = WGPU_DEPTH_SLICE_UNDEFINED;
    Own *resolved = k == 0 && said->resolve.id
      ? gpu_own(of, said->resolve.id) : NULL;
    if (resolved && resolved->texture) {
      // one level of one layer, as WebGPU will have it, of a texture
      // that may have more
      WGPUTextureViewDescriptor at = one;
      at.baseMipLevel = said->resolve.level;
      at.baseArrayLayer = said->resolve.layer;
      on[k].resolveTarget = views[nviews++] =
        wgpuTextureCreateView(resolved->texture, &at);
    }
    on[k].clearValue = color_of((uint32_t)said->clear);
    on[k].loadOp = load;
    on[k].storeOp = WGPUStoreOp_Store;
  }
  WGPURenderPassDepthStencilAttachment held = { 0 };
  held.depthClearValue = WGPU_DEPTH_CLEAR_VALUE_UNDEFINED;
  if (depth) {
    const char *kind = gpu_format_name(depth->format);
    held.view = views[nviews++] = wgpuTextureCreateView(depth->texture, NULL);
    if (strstr(kind, "depth")) {
      held.depthClearValue = 1;
      held.depthLoadOp = load;
      held.depthStoreOp = WGPUStoreOp_Store;
    }
    if (strstr(kind, "stencil")) {
      held.stencilClearValue = 0;
      held.stencilLoadOp = load;
      held.stencilStoreOp = WGPUStoreOp_Store;
    }
  }
  WGPURenderPassDescriptor as = { 0 };
  as.colorAttachmentCount = said->ncolors;
  as.colorAttachments = on;
  if (depth) as.depthStencilAttachment = &held;
  if (clock) as.timestampWrites = &writes;
  WGPUCommandEncoder encoder = wgpuDeviceCreateCommandEncoder(gpu_device, NULL);
  WGPURenderPassEncoder drawing =
    wgpuCommandEncoderBeginRenderPass(encoder, &as);
  uint32_t samples = said->ncolors ? colors[0]->samples : depth->samples;
  of->onto = said;
  for (int k = 0; k < said->ndraws; k++) {
    const Draw *d = &said->draws[k];
    if (d->what == VIEW) {
      wgpuRenderPassEncoderSetViewport(drawing, d->box[0], d->box[1],
                                       d->box[2], d->box[3], 0, 1);
    } else if (d->what == CLIP) {
      wgpuRenderPassEncoderSetScissorRect(
        drawing, (uint32_t)d->box[0], (uint32_t)d->box[1],
        (uint32_t)d->box[2], (uint32_t)d->box[3]);
    } else if (d->what == REFERENCE) {
      wgpuRenderPassEncoderSetStencilReference(drawing, d->number);
    } else if (d->what == CONSTANT) {
      WGPUColor constant = color_of(d->number);
      wgpuRenderPassEncoderSetBlendConstant(drawing, &constant);
    }
    if (d->what != DRAW) continue;
    Shader *own = d->by < SHADERS ? &of->shaders[d->by] : NULL;
    if (!own || !own->there || own->computes || own->broken
        || d->count < 1) continue;
    // where there is no color to give, a shader's are not asked
    if (said->ncolors && own->said.targets != (uint32_t)said->ncolors) {
      gpu_fail("a shader gives another number of colors than its pass "
               "draws on %s", "textures");
      break;
    }
    Pipe *pipe = NULL;
    WGPURenderPipeline with = gpu_pipeline(
      own, formats, said->ncolors,
      depth ? depth->format : WGPUTextureFormat_Undefined, samples, &pipe);
    WGPUBindGroup group = with ? gpu_bound(of, own, pipe) : NULL;
    if (!group) break;
    wgpuRenderPassEncoderSetPipeline(drawing, with);
    wgpuRenderPassEncoderSetBindGroup(drawing, 0, group, 0, NULL);
    gpu_drawn(drawing, of, own, d);
  }
  of->onto = NULL;
  wgpuRenderPassEncoderEnd(drawing);
  wgpuRenderPassEncoderRelease(drawing);
  timed(clock, encoder);
  submitted(encoder);
  if (clock) awaited(clock);
  for (int k = 0; k < nviews; k++) wgpuTextureViewRelease(views[k]);
}

// ---- shaders that compute

static WGPUBuffer four(void) {
  WGPUBufferDescriptor as = { 0 };
  as.size = 16;
  as.usage = WGPUBufferUsage_Storage | WGPUBufferUsage_CopyDst;
  return wgpuDeviceCreateBuffer(gpu_device, &as);
}

// Runs a shader that computes, at once, and so ahead of the frame that
// is being drawn: for each cell of a grid, `deep` being 1 of a grid of
// two ways, with four numbers. With `counts`, a buffer, the groups to
// run are the three words at its word `at`, and every cell of them is
// run.
void own_compute(Layer *of, uint32_t by, uint32_t across, uint32_t down,
                 uint32_t deep, const float numbers[4], uint32_t counts,
                 uint32_t at) {
  Shader *s = by < SHADERS ? &of->shaders[by] : NULL;
  if (!s || !s->there || !s->computes) {
    gpu_fail("a shader is run that does not %s", "compute");
    return;
  }
  if (s->broken) return;
  if (!s->with) s->with = four();
  if (!s->grid) s->grid = four();
  uint32_t grid[4] = { across, down, deep, 0 };
  wgpuQueueWriteBuffer(gpu_queue, s->with, 0, numbers, 16);
  wgpuQueueWriteBuffer(gpu_queue, s->grid, 0, grid, 16);
  WGPUPassTimestampWrites writes;
  Reading *clock = timing(of, s, by, &writes);
  WGPUComputePassDescriptor as = { 0 };
  if (clock) as.timestampWrites = &writes;
  WGPUBindGroup group = gpu_bound(of, s, NULL);
  if (!group) {
    if (clock) on_back(WGPUMapAsyncStatus_Aborted, gpu_text(""), clock, NULL);
    return;
  }
  WGPUCommandEncoder encoder = wgpuDeviceCreateCommandEncoder(gpu_device, NULL);
  WGPUComputePassEncoder pass =
    wgpuCommandEncoderBeginComputePass(encoder, &as);
  wgpuComputePassEncoderSetPipeline(pass, s->compute);
  wgpuComputePassEncoderSetBindGroup(pass, 0, group, 0, NULL);
  Own *said = counts ? gpu_own(of, counts) : NULL;
  if (said && said->buffer) {
    wgpuComputePassEncoderDispatchWorkgroupsIndirect(pass, said->buffer,
                                                     (uint64_t)at * 4);
  } else {
    // in groups of cells, as the shader says they are
    uint32_t groups[3] = { across, down, deep };
    for (int k = 0; k < 3; k++) {
      uint32_t size = s->group[k] ? s->group[k] : 1;
      groups[k] = (groups[k] + size - 1) / size;
      if (!groups[k]) groups[k] = 1;
    }
    wgpuComputePassEncoderDispatchWorkgroups(pass, groups[0], groups[1],
                                             groups[2]);
  }
  wgpuComputePassEncoderEnd(pass);
  wgpuComputePassEncoderRelease(pass);
  timed(clock, encoder);
  submitted(encoder);
  if (clock) awaited(clock);
}
