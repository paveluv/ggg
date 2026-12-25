// host/c/own-metal.m - what a module does with buffers and textures of its
// own on the GPU, with passes that draw onto textures, and with its
// shaders that compute (ggg/gpu.schwa): the rest of the GPU of the
// host in C by Metal (gpu.h). A buffer's or a texture's number is the
// host's to give, and what a module asks to read comes back to it
// later, when the GPU has it: own_given hands those over, one at a
// time.
//
// Metal does what it is given in the order it was given it, and what a
// module writes to a buffer goes with that: a run given before it is to
// read what was there before. So the bytes are put in a buffer of the
// host's, which the GPU copies from when it is so far, and nobody waits.
// Only where the GPU has nothing left to do does the host write the
// buffer itself. A texture's texels, and what is read back, go by the
// GPU in that order too.

#include <math.h>
#include <png.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "gpu-metal.h"

static uint32_t numbered;       // the buffers and textures made so far

// What has come back for the module, in the order it came.
static Given came[128];
static int ncame;

static void comes(Given one) {
  if (ncame < 128) came[ncame++] = one;
  else free(one.bytes);
}

bool own_given(Given *one) {
  own_pump();
  if (!ncame) return false;
  *one = came[0];
  memmove(came, came + 1, --ncame * sizeof came[0]);
  return true;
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

// ---- what is read back

// What is being read back: the commands that the GPU copies it by, the
// buffer that it copies to, and what is made of its bytes once they
// are there. Or what times a shader's run: the commands of the run.
typedef struct {
  Layer *of;
  id<MTLCommandBuffer> commands;
  id<MTLBuffer> back;
  uint32_t id, at;
  size_t size;
  bool texels, timed;
} Reading;

static Reading awaited[128];
static int nawaited;

static void awaits(Reading r, id<MTLCommandBuffer> commands) {
  if (nawaited == 128) {
    [r.back release];
    return;
  }
  r.commands = [commands retain];
  awaited[nawaited++] = r;
}

bool gpu_owes(void) {
  return nawaited > 0;
}

// Hands over what the GPU has done of what is awaited, in the order it
// was asked.
void own_pump(void) {
  while (nawaited
         && awaited[0].commands.status >= MTLCommandBufferStatusCompleted) {
    Reading r = awaited[0];
    memmove(awaited, awaited + 1, --nawaited * sizeof awaited[0]);
    bool done = r.commands.status == MTLCommandBufferStatusCompleted;
    Given one = { 0 };
    one.of = r.of;
    one.id = r.id;
    one.at = r.at;
    if (r.timed) {
      // when the GPU began the run and when it ended it, in seconds
      one.timed = true;
      one.ms = done
        ? (float)((r.commands.GPUEndTime - r.commands.GPUStartTime) * 1e3)
        : -1;
      comes(one);
    } else if (done) {
      // a texture's texels are filled out to whole words
      one.size = (r.size + 3) / 4 * 4;
      one.bytes = calloc(1, one.size);
      memcpy(one.bytes, r.back.contents, r.size);
      comes(one);
    }
    [r.back release];
    [r.commands release];
  }
}

// The app is left: the numbers begin again, and nothing is awaited.
void own_left(void) {
  numbered = 0;
  for (int k = 0; k < ncame; k++) free(came[k].bytes);
  ncame = 0;
  for (int k = 0; k < nawaited; k++) {
    [awaited[k].back release];
    [awaited[k].commands release];
  }
  nawaited = 0;
}

static id<MTLBuffer> shared(uint64_t size) {
  return [gpu_device newBufferWithLength:size ? size : 4
                                 options:MTLResourceStorageModeShared];
}

// ---- buffers

// A buffer is whatever a shader or a draw has it as: words that shaders
// read and write, corners' numbers, what corners are read from, how
// many to draw or to run.
uint32_t own_buffer(Layer *of, uint32_t words) {
  uint32_t number = ++numbered;
  Own *own = gpu_own(of, number);
  own->size = words ? (uint64_t)words * 4 : 4;
  own->buffer = shared(own->size);
  return number;
}

// So many bytes at the most are held for writes that the GPU has not
// come to: past them the host waits until it has done all.
enum { WRITES_MOST = 256 << 20 };
static uint64_t written;        // since the GPU last had nothing to do

void own_write(Layer *of, uint32_t number, uint32_t at, const uint8_t *words,
               uint32_t count) {
  Own *to = gpu_own(of, number);
  uint64_t size = (uint64_t)count * 4;
  if (!count || !to->buffer || (uint64_t)at * 4 + size > to->size) return;
  bool idle = gpu_idle();
  if (!idle && written + size > WRITES_MOST) {
    gpu_settled();
    idle = true;
  }
  if (idle) {
    written = 0;
    memcpy((uint8_t *)to->buffer.contents + (size_t)at * 4, words, size);
    return;
  }
  written += size;
  @autoreleasepool {
    id<MTLBuffer> from =
      [gpu_device newBufferWithBytes:words
                              length:size
                             options:MTLResourceStorageModeShared];
    id<MTLCommandBuffer> commands = [gpu_queue commandBuffer];
    id<MTLBlitCommandEncoder> copy = [commands blitCommandEncoder];
    [copy copyFromBuffer:from
            sourceOffset:0
                toBuffer:to->buffer
       destinationOffset:(NSUInteger)at * 4
                    size:size];
    [copy endEncoding];
    gpu_given(commands);
    [from release];             // the commands hold it until they are done
  }
}

// Reads a buffer's words, once the GPU has done all that it was asked,
// which is waited for. Returns whether there are such words.
bool own_take(Layer *of, uint32_t number, uint32_t at, uint32_t words,
              uint8_t *to) {
  Own *from = gpu_own(of, number);
  if (!from->buffer || words < 1
      || ((uint64_t)at + words) * 4 > from->size) return false;
  gpu_settled();
  memcpy(to, (const uint8_t *)from->buffer.contents + (size_t)at * 4,
         (size_t)words * 4);
  return true;
}

// Asks for a buffer's words back, once the GPU has done what it was
// asked so far; nothing comes of no buffer.
void own_read(Layer *of, uint32_t number, uint32_t at, uint32_t words) {
  Own *from = gpu_own(of, number);
  if (!from->buffer || words < 1
      || ((uint64_t)at + words) * 4 > from->size) return;
  @autoreleasepool {
    Reading r = { 0 };
    r.of = of;
    r.id = number;
    r.at = at;
    r.size = (size_t)words * 4;
    r.back = shared(r.size);
    id<MTLCommandBuffer> commands = [gpu_queue commandBuffer];
    id<MTLBlitCommandEncoder> copy = [commands blitCommandEncoder];
    [copy copyFromBuffer:from->buffer
            sourceOffset:(NSUInteger)at * 4
                toBuffer:r.back
       destinationOffset:0
                    size:r.size];
    [copy endEncoding];
    gpu_given(commands);
    awaits(r, commands);
  }
}

// Asks for a level of a layer of a texture back; nothing comes of no
// texture, or of one whose texels are not read so.
void own_read_texture(Layer *of, uint32_t number, uint32_t level,
                      uint32_t slice) {
  Own *has = gpu_own(of, number);
  uint32_t each = has->texture ? texel_bytes(has->kind) : 0;
  if (!each || has->samples > 1 || level >= has->levels
      || slice >= has->deep) return;
  @autoreleasepool {
    uint32_t w = has->w >> level ? has->w >> level : 1;
    uint32_t h = has->h >> level ? has->h >> level : 1;
    Reading r = { 0 };
    r.of = of;
    r.id = number;
    r.at = level;
    r.texels = true;
    r.size = (size_t)w * each * h;
    r.back = shared(r.size);
    id<MTLCommandBuffer> commands = [gpu_queue commandBuffer];
    id<MTLBlitCommandEncoder> copy = [commands blitCommandEncoder];
    [copy copyFromTexture:has->texture
              sourceSlice:has->volume ? 0 : slice
              sourceLevel:level
             sourceOrigin:MTLOriginMake(0, 0, has->volume ? slice : 0)
               sourceSize:MTLSizeMake(w, h, 1)
                 toBuffer:r.back
        destinationOffset:0
   destinationBytesPerRow:(NSUInteger)w * each
 destinationBytesPerImage:r.size];
    [copy endEncoding];
    gpu_given(commands);
    awaits(r, commands);
  }
}

void own_free(Layer *of, uint32_t number) {
  Own *gone = gpu_own(of, number);
  if (!gone->buffer && !gone->texture) return;
  for (int k = 0; k < of->nbound;) {
    if (of->bound[k].id == number) of->bound[k] = of->bound[--of->nbound];
    else k++;
  }
  // what the GPU was given of it holds it until that is done
  [gone->buffer release];
  [gone->texture release];
  memset(gone, 0, sizeof *gone);
  gpu_unbound(of);
}

// A buffer, or a texture: whichever the number is of, as the memory
// that shaders have by a name.
void own_bind(Layer *of, const char *name, uint32_t number) {
  int k = 0;
  while (k < of->nbound && strcmp(of->bound[k].name, name)) k++;
  if (k == of->nbound) {
    if (k == 32) return;
    of->nbound++;
    snprintf(of->bound[k].name, sizeof of->bound[k].name, "%s", name);
  }
  of->bound[k].id = number;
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
// module is told the shader and how long it took, in milliseconds.
// Metal times what it is given together, and a run is given alone.
void own_time(Layer *of, uint32_t by) {
  if (by >= SHADERS || !of->shaders[by].there) return;
  of->shaders[by].timed = true;
}

static void timed(Layer *of, Shader *s, uint32_t by,
                  id<MTLCommandBuffer> commands) {
  if (!s || !s->timed) return;
  s->timed = false;
  Reading r = { 0 };
  r.of = of;
  r.timed = true;
  r.id = by;
  awaits(r, commands);
}

// ---- textures

// The formats of textures that shaders may write texels of.
static const char *STORED[] = {
  "rgba8unorm", "rgba8snorm", "rgba8uint", "rgba8sint", "rgba16uint",
  "rgba16sint", "rgba16float", "r32uint", "r32sint", "r32float", "rg32uint",
  "rg32sint", "rg32float", "rgba32uint", "rgba32sint", "rgba32float", NULL,
};

static bool in_blocks(const char *kind) {
  return starts(kind, "bc") || starts(kind, "etc") || starts(kind, "eac")
    || starts(kind, "astc");
}

// A texture: of a format, by the name that a module has for it; so many
// texels across and down; `deep` layers, or slices if it is a volume;
// so many levels, each half the one before; and so many samples to a
// pixel. It is all that its format lets it be: one that shaders sample,
// that is drawn on, that shaders write. "screen" is the format of the
// frame on the screen. The GPU alone has its texels: they are written
// and read by what the GPU is given to do.
uint32_t own_texture(Layer *of, const char *named, uint32_t w, uint32_t h,
                     uint32_t deep, uint32_t levels, uint32_t samples,
                     bool volume) {
  uint32_t number = ++numbered;
  Own *own = gpu_own(of, number);
  own->format = gpu_format_named(!strcmp(named, "screen") ? "bgra8unorm"
                                 : named, &own->kind);
  if (own->format == MTLPixelFormatInvalid) {
    gpu_fail("a texture is of the format %s, which this GPU has none of",
             named);
    memset(own, 0, sizeof *own);
    return number;
  }
  const char *kind = own->kind;
  bool depth = starts(kind, "depth") || starts(kind, "stencil");
  bool drawable = depth || !(strstr(kind, "snorm") || strstr(kind, "rgb9e5")
                             || in_blocks(kind));
  bool stored = false;
  for (const char **s = STORED; *s; s++) stored = stored || !strcmp(*s, kind);
  own->samples = samples ? samples : 1;
  own->w = w ? w : 1;
  own->h = h ? h : 1;
  own->deep = deep ? deep : 1;
  own->levels = levels ? levels : 1;
  own->volume = volume;
  @autoreleasepool {
    MTLTextureDescriptor *as = [[MTLTextureDescriptor new] autorelease];
    as.textureType = volume ? MTLTextureType3D
      : own->samples > 1 ? MTLTextureType2DMultisample
      : own->deep > 1 ? MTLTextureType2DArray : MTLTextureType2D;
    as.pixelFormat = own->format;
    as.width = own->w;
    as.height = own->h;
    as.depth = volume ? own->deep : 1;
    as.arrayLength = volume || own->samples > 1 ? 1 : own->deep;
    as.mipmapLevelCount = own->levels;
    as.sampleCount = own->samples;
    as.storageMode = MTLStorageModePrivate;
    as.usage = MTLTextureUsageShaderRead
      | (drawable ? MTLTextureUsageRenderTarget : 0)
      | (stored && own->samples == 1 ? MTLTextureUsageShaderWrite : 0);
    own->texture = [gpu_device newTextureWithDescriptor:as];
  }
  return number;
}

// Writes a level of a layer of a texture, all of it: `bytes` is its
// texels, row after row, w by h of them. The GPU copies them in, after
// what it was given before.
void own_paint(Layer *of, uint32_t number, uint32_t level, uint32_t layer,
               const uint8_t *bytes, uint32_t size, uint32_t w, uint32_t h) {
  Own *has = gpu_own(of, number);
  if (!has->texture || !size || !w || !h || level >= has->levels
      || layer >= has->deep || has->samples > 1) return;
  // a format that is kept in blocks has a row of bytes for each row of
  // blocks
  const char *kind = has->kind;
  uint32_t block = starts(kind, "bc") || starts(kind, "etc2")
    || starts(kind, "eac") ? 4 : 1;
  if (starts(kind, "astc")) {
    const char *by = strchr(kind + 4, 'x');
    block = by ? (uint32_t)atoi(by + 1) : 4;
  }
  uint32_t rows = (h + block - 1) / block;
  uint32_t row = size / rows;
  // no more texels than the level has, and no fewer bytes than they are
  uint32_t lw = has->w >> level ? has->w >> level : 1;
  uint32_t lh = has->h >> level ? has->h >> level : 1;
  uint32_t each = texel_bytes(kind);
  if (w > lw || h > lh || !row || (each && (uint64_t)w * each > row)
      || (strstr(kind, "depth") && strstr(kind, "stencil"))) return;
  @autoreleasepool {
    id<MTLBuffer> from = [[gpu_device newBufferWithBytes:bytes
                                                  length:size
                                                 options:0] autorelease];
    id<MTLCommandBuffer> commands = [gpu_queue commandBuffer];
    id<MTLBlitCommandEncoder> copy = [commands blitCommandEncoder];
    [copy copyFromBuffer:from
            sourceOffset:0
       sourceBytesPerRow:row
     sourceBytesPerImage:(NSUInteger)row * rows
              sourceSize:MTLSizeMake(w, h, 1)
               toTexture:has->texture
        destinationSlice:has->volume ? 0 : layer
        destinationLevel:level
       destinationOrigin:MTLOriginMake(0, 0, has->volume ? layer : 0)];
    [copy endEncoding];
    gpu_given(commands);
  }
}

// Makes a texture's smaller levels of its first, each of the one before
// it, a texel of four: Metal's own doing, of a format whose texels it
// can draw and sample between.
void own_mips(Layer *of, uint32_t number) {
  Own *has = gpu_own(of, number);
  const char *kind = has->kind;
  if (!has->texture || has->levels < 2 || has->samples > 1) return;
  if (strstr(kind, "int") || starts(kind, "depth") || starts(kind, "stencil")
      || strstr(kind, "snorm") || strstr(kind, "rgb9e5") || in_blocks(kind)
      || (strstr(kind, "32float")
          && !gpu_device.supports32BitFloatFiltering)) return;
  @autoreleasepool {
    id<MTLCommandBuffer> commands = [gpu_queue commandBuffer];
    id<MTLBlitCommandEncoder> copy = [commands blitCommandEncoder];
    [copy generateMipmapsForTexture:has->texture];
    [copy endEncoding];
    gpu_given(commands);
  }
}

// A texture of an image file's pixels, with its smaller levels. The
// module is told its size, two words, across and down, or two of 0 if
// there is no such image, and then the texture is one texel of nothing.
uint32_t own_image(Layer *of, const char *path) {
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
  uint32_t levels = pixels ? 1 + (uint32_t)floor(log2(w > h ? w : h)) : 1;
  uint32_t number = own_texture(of, "rgba8unorm", w, h, 1, levels, 1, false);
  Given one = { 0 };
  one.of = of;
  one.id = number;
  one.size = 8;
  one.bytes = calloc(1, 8);
  if (pixels) {
    own_paint(of, number, 0, 0, pixels, w * h * 4, w, h);
    own_mips(of, number);
    uint32_t size[2] = { w, h };
    memcpy(one.bytes, size, 8);
    free(pixels);
  }
  comes(one);
  return number;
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
void own_keep(Layer *of, uint32_t number, int32_t x, int32_t y) {
  if (of->nkeeps == 16) return;
  of->keeps[of->nkeeps].id = number;
  of->keeps[of->nkeeps].x = x;
  of->keeps[of->nkeeps++].y = y;
}

static double part(uint32_t packed, int shift) {
  return ((packed >> shift) & 255) / 255.0;
}

// Runs the pass, ahead of the frame that is being drawn.
void own_pass_end(Layer *of) {
  if (!of->passing) return;
  of->passing = false;
  Pass *said = &of->pass;
  Own *colors[8];
  MTLPixelFormat formats[8];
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
  @autoreleasepool {
    MTLLoadAction load = said->clear == -1 ? MTLLoadActionLoad
      : MTLLoadActionClear;
    MTLRenderPassDescriptor *as =
      [MTLRenderPassDescriptor renderPassDescriptor];
    for (int k = 0; k < said->ncolors; k++) {
      MTLRenderPassColorAttachmentDescriptor *on = as.colorAttachments[k];
      on.texture = colors[k]->texture;
      on.level = said->colors[k].level;
      if (colors[k]->volume) on.depthPlane = said->colors[k].layer;
      else on.slice = said->colors[k].layer;
      Own *resolved = k == 0 && said->resolve.id
        ? gpu_own(of, said->resolve.id) : NULL;
      on.storeAction = MTLStoreActionStore;
      if (resolved && resolved->texture && colors[k]->samples > 1) {
        on.resolveTexture = resolved->texture;
        on.resolveLevel = said->resolve.level;
        on.resolveSlice = said->resolve.layer;
        on.storeAction = MTLStoreActionStoreAndMultisampleResolve;
      }
      uint32_t clear = (uint32_t)said->clear;
      on.clearColor = MTLClearColorMake(part(clear, 16), part(clear, 8),
                                        part(clear, 0), part(clear, 24));
      on.loadAction = load;
    }
    const char *kind = depth ? depth->kind : "";
    if (depth && strstr(kind, "depth")) {
      as.depthAttachment.texture = depth->texture;
      as.depthAttachment.clearDepth = 1;
      as.depthAttachment.loadAction = load;
      as.depthAttachment.storeAction = MTLStoreActionStore;
    }
    if (depth && strstr(kind, "stencil")) {
      as.stencilAttachment.texture = depth->texture;
      as.stencilAttachment.clearStencil = 0;
      as.stencilAttachment.loadAction = load;
      as.stencilAttachment.storeAction = MTLStoreActionStore;
    }
    // how big what is drawn on is: a part of it that is cut to is kept
    // within it
    Own *first = said->ncolors ? colors[0] : depth;
    uint32_t level = said->ncolors ? said->colors[0].level : 0;
    uint32_t tw = first->w >> level ? first->w >> level : 1;
    uint32_t th = first->h >> level ? first->h >> level : 1;
    id<MTLCommandBuffer> commands = [gpu_queue commandBuffer];
    id<MTLRenderCommandEncoder> drawing =
      [commands renderCommandEncoderWithDescriptor:as];
    uint32_t samples = first->samples;
    // the pass is timed for the first of its shaders that asked
    Shader *clocked = NULL;
    uint32_t clockedBy = 0;
    bool hidden = false;
    for (int k = 0; k < said->ndraws; k++) {
      const Draw *d = &said->draws[k];
      if (d->what == VIEW) {
        MTLViewport port = {
          d->box[0], d->box[1], d->box[2], d->box[3], 0, 1,
        };
        [drawing setViewport:port];
      } else if (d->what == CLIP) {
        uint32_t x = (uint32_t)d->box[0], y = (uint32_t)d->box[1];
        uint32_t w = (uint32_t)d->box[2], h = (uint32_t)d->box[3];
        if (x > tw) x = tw;
        if (y > th) y = th;
        if (w > tw - x) w = tw - x;
        if (h > th - y) h = th - y;
        // nothing is drawn where nothing is left of it
        hidden = !w || !h;
        if (!hidden) {
          MTLScissorRect cut = { x, y, w, h };
          [drawing setScissorRect:cut];
        }
      } else if (d->what == REFERENCE) {
        [drawing setStencilReferenceValue:d->number];
      } else if (d->what == CONSTANT) {
        [drawing setBlendColorRed:part(d->number, 16)
                            green:part(d->number, 8)
                             blue:part(d->number, 0)
                            alpha:part(d->number, 24)];
      }
      if (d->what != DRAW || hidden) continue;
      Shader *own = d->by < SHADERS ? &of->shaders[d->by] : NULL;
      if (!own || !own->there || own->computes || own->broken
          || d->count < 1) continue;
      // where there is no color to give, a shader's are not asked
      if (said->ncolors && own->said.targets != (uint32_t)said->ncolors) {
        gpu_fail("a shader gives another number of colors than its pass "
                 "draws on %s", "textures");
        break;
      }
      if (!clocked && own->timed) {
        clocked = own;
        clockedBy = d->by;
      }
      Pipe *pipe = NULL;
      if (!gpu_pipeline(own, formats, said->ncolors,
                        depth ? depth->format : MTLPixelFormatInvalid, kind,
                        samples, &pipe)
          || !gpu_set(drawing, of, own, pipe)) break;
      gpu_drawn(drawing, of, own, d);
    }
    [drawing endEncoding];
    gpu_given(commands);
    timed(of, clocked, clockedBy, commands);
  }
}

// ---- shaders that compute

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
  if (!gpu_bound(of, s)) {
    s->timed = false;
    return;
  }
  @autoreleasepool {
    uint32_t grid[4] = { across, down, deep, 0 };
    uint32_t sizes[SIZES_GROUPS + 3];
    memcpy(sizes, s->sizes, sizeof sizes);
    id<MTLCommandBuffer> commands = [gpu_queue commandBuffer];
    // how many groups are run is told as the buffer has it by then: the
    // GPU copies it among the host's words for the shader, first
    Own *said = counts ? gpu_own(of, counts) : NULL;
    if (said && (!said->buffer || ((uint64_t)at + 3) * 4 > said->size)) {
      said = NULL;
    }
    id<MTLBuffer> told = nil;
    if (said) {
      told = [[gpu_device newBufferWithBytes:sizes
                                      length:sizeof sizes
                                     options:MTLResourceStorageModeShared]
               autorelease];
      id<MTLBlitCommandEncoder> copy = [commands blitCommandEncoder];
      [copy copyFromBuffer:said->buffer
              sourceOffset:(NSUInteger)at * 4
                  toBuffer:told
         destinationOffset:SIZES_GROUPS * 4
                      size:12];
      [copy endEncoding];
    }
    id<MTLComputeCommandEncoder> pass = [commands computeCommandEncoder];
    [pass setComputePipelineState:s->compute];
    for (int k = 0; k < s->nmemories; k++) {
      const Memory *m = &s->memories[k];
      const Bound *to = &s->bound[k];
      if (to->sampler) [pass setSamplerState:to->sampler atIndex:to->at];
      else if (to->texture) [pass setTexture:to->texture atIndex:to->at];
      else if (to->buffer) [pass setBuffer:to->buffer offset:0 atIndex:to->at];
      // a run's four numbers and its grid's size are its own
      else if (!strcmp(m->name, "with")) {
        [pass setBytes:numbers length:16 atIndex:to->at];
      } else if (!strcmp(m->name, "grid")) {
        [pass setBytes:grid length:16 atIndex:to->at];
      }
    }
    // in groups of cells, as the shader says they are
    MTLSize group = MTLSizeMake(s->group[0] ? s->group[0] : 1,
                                s->group[1] ? s->group[1] : 1,
                                s->group[2] ? s->group[2] : 1);
    if (said) {
      [pass setBuffer:told offset:0 atIndex:SIZES_BUFFER];
      [pass dispatchThreadgroupsWithIndirectBuffer:said->buffer
                              indirectBufferOffset:(NSUInteger)at * 4
                             threadsPerThreadgroup:group];
    } else {
      uint32_t groups[3] = { across, down, deep };
      NSUInteger each[3] = { group.width, group.height, group.depth };
      for (int k = 0; k < 3; k++) {
        groups[k] = (uint32_t)((groups[k] + each[k] - 1) / each[k]);
        if (!groups[k]) groups[k] = 1;
        sizes[SIZES_GROUPS + k] = groups[k];
      }
      [pass setBytes:sizes length:sizeof sizes atIndex:SIZES_BUFFER];
      [pass dispatchThreadgroups:MTLSizeMake(groups[0], groups[1], groups[2])
           threadsPerThreadgroup:group];
    }
    [pass endEncoding];
    gpu_given(commands);
    timed(of, s, by, commands);
  }
}
