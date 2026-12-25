// host/c/own-vulkan.c - what a module does with buffers and textures of
// its own on the GPU, with passes that draw onto textures, and with its
// shaders that compute (ggg/gpu.schwa), by Vulkan itself: the rest of
// gpu-vulkan.c, as own-webgpu.c is the rest of gpu-webgpu.c. A buffer's or a
// texture's number is the host's to give, and what a module asks to
// read comes back to it at its next turn: own_given hands those over,
// one at a time.

#include <math.h>
#include <png.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "gpu-vulkan.h"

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
  vk_buffer(&vk_own(of, id)->buffer, words ? (uint64_t)words * 4 : 4,
            VK_BUFFER_USAGE_STORAGE_BUFFER_BIT
            | VK_BUFFER_USAGE_UNIFORM_BUFFER_BIT
            | VK_BUFFER_USAGE_TRANSFER_SRC_BIT
            | VK_BUFFER_USAGE_TRANSFER_DST_BIT
            | VK_BUFFER_USAGE_INDEX_BUFFER_BIT
            | VK_BUFFER_USAGE_VERTEX_BUFFER_BIT
            | VK_BUFFER_USAGE_INDIRECT_BUFFER_BIT);
  return id;
}

void own_write(Layer *of, uint32_t id, uint32_t at, const uint8_t *words,
               uint32_t count) {
  Buffer *to = &vk_own(of, id)->buffer;
  if (!to->buffer || ((uint64_t)at + count) * 4 > to->size) return;
  memcpy(to->at + (size_t)at * 4, words, (size_t)count * 4);
}

// Reads a buffer's words, as they are now: the GPU has done all that it
// was asked. Returns whether there are such words.
bool own_take(Layer *of, uint32_t id, uint32_t at, uint32_t words,
              uint8_t *to) {
  Buffer *from = &vk_own(of, id)->buffer;
  if (!from->buffer || words < 1
      || ((uint64_t)at + words) * 4 > from->size) return false;
  size_t size = (size_t)words * 4;
  // the few are read where they are; more of them the GPU copies to
  // where the CPU reads them fast
  Buffer back = { 0 };
  bool copied = size > 1024
    && vk_buffer(&back, size, VK_BUFFER_USAGE_TRANSFER_DST_BIT);
  if (copied) {
    VkBufferCopy part = { (VkDeviceSize)at * 4, 0, size };
    VkCommandBuffer commands = vk_begin();
    vkCmdCopyBuffer(commands, from->buffer, back.buffer, 1, &part);
    vk_run(commands);
  }
  memcpy(to, copied ? back.at : from->at + (size_t)at * 4, size);
  vk_buffer_gone(&back);
  return true;
}

// The same, given to the module with what else comes back. Nothing
// comes of no buffer.
void own_read(Layer *of, uint32_t id, uint32_t at, uint32_t words) {
  Buffer *from = &vk_own(of, id)->buffer;
  if (!from->buffer || ((uint64_t)at + words) * 4 > from->size) return;
  Given one = { 0 };
  one.of = of;
  one.id = id;
  one.at = at;
  one.size = (size_t)words * 4;
  one.bytes = malloc(one.size);
  if (own_take(of, id, at, words, one.bytes)) comes(one);
  else free(one.bytes);
}

// A level of a layer of a texture; nothing comes of no texture, or of
// one whose texels are not read so.
void own_read_texture(Layer *of, uint32_t id, uint32_t level,
                      uint32_t slice) {
  Own *has = vk_own(of, id);
  uint32_t each = has->image ? texel_bytes(has->kind) : 0;
  if (!each || has->samples > 1) return;
  uint32_t w = has->w >> level ? has->w >> level : 1;
  uint32_t h = has->h >> level ? has->h >> level : 1;
  Buffer back;
  if (!vk_buffer(&back, (uint64_t)w * h * each,
                 VK_BUFFER_USAGE_TRANSFER_DST_BIT)) return;
  VkImageAspectFlags aspects = vk_aspects(has->format);
  if (aspects & VK_IMAGE_ASPECT_DEPTH_BIT) aspects = VK_IMAGE_ASPECT_DEPTH_BIT;
  VkBufferImageCopy all = {
    .imageSubresource = { aspects, level, has->volume ? 0 : slice, 1 },
    .imageOffset = { 0, 0, has->volume ? (int32_t)slice : 0 },
    .imageExtent = { w, h, 1 },
  };
  VkCommandBuffer commands = vk_begin();
  vkCmdCopyImageToBuffer(commands, has->image, VK_IMAGE_LAYOUT_GENERAL,
                         back.buffer, 1, &all);
  vk_run(commands);
  // its texels row after row, filled out to whole words
  Given one = { 0 };
  one.of = of;
  one.id = id;
  one.at = level;
  one.size = ((size_t)w * h * each + 3) / 4 * 4;
  one.bytes = calloc(1, one.size);
  memcpy(one.bytes, back.at, (size_t)w * h * each);
  vk_buffer_gone(&back);
  comes(one);
}

void own_free(Layer *of, uint32_t id) {
  Own *gone = vk_own(of, id);
  if (!gone->buffer.buffer && !gone->image) return;
  for (int k = 0; k < of->nbound;) {
    if (of->bound[k].id == id) of->bound[k] = of->bound[--of->nbound];
    else k++;
  }
  vk_unbound(of);
  vk_buffer_gone(&gone->buffer);
  if (gone->image) {
    vkDestroyImage(vk_device, gone->image, NULL);
    vkFreeMemory(vk_device, gone->memory, NULL);
  }
  memset(gone, 0, sizeof *gone);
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
  vk_unbound(of);
}

void own_first(Layer *of, bool is) {
  if (of->ownFirst == is) return;
  for (int k = 0; k < of->nbound; k++) {
    if (of->bound[k].id && gpu_frames_own(of->bound[k].name)) {
      of->ownFirst = is;
      vk_unbound(of);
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
  if (vk_limits.timestampComputeAndGraphics) {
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

// What times a pass for a shader that asked to be timed, or nothing:
// two readings of the GPU's clock, one as the pass begins.
static VkQueryPool timing(Shader *s, VkCommandBuffer commands) {
  if (!s->timed) return VK_NULL_HANDLE;
  s->timed = false;
  VkQueryPoolCreateInfo two = {
    .sType = VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO,
    .queryType = VK_QUERY_TYPE_TIMESTAMP, .queryCount = 2,
  };
  VkQueryPool clock = VK_NULL_HANDLE;
  if (vkCreateQueryPool(vk_device, &two, NULL, &clock)) return VK_NULL_HANDLE;
  vkCmdResetQueryPool(commands, clock, 0, 2);
  vkCmdWriteTimestamp(commands, VK_PIPELINE_STAGE_ALL_COMMANDS_BIT, clock, 0);
  return clock;
}

// And the other as it ends; then the commands are run, and the module
// is told how long there was between.
static void timed(Layer *of, VkQueryPool clock, uint32_t by,
                  VkCommandBuffer commands) {
  if (clock) {
    vkCmdWriteTimestamp(commands, VK_PIPELINE_STAGE_ALL_COMMANDS_BIT, clock,
                        1);
  }
  vk_run(commands);
  if (!clock) return;
  uint64_t times[2] = { 0, 0 };
  vkGetQueryPoolResults(vk_device, clock, 0, 2, sizeof times, times, 8,
                        VK_QUERY_RESULT_64_BIT | VK_QUERY_RESULT_WAIT_BIT);
  vkDestroyQueryPool(vk_device, clock, NULL);
  Given one = { 0 };
  one.of = of;
  one.timed = true;
  one.id = by;
  one.ms = (float)((double)(times[1] - times[0]) * vk_limits.timestampPeriod
                   / 1e6);
  comes(one);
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
  Own *own = vk_own(of, id);
  own->format = !strcmp(named, "screen") ? vk_format : vk_format_named(named);
  size_t n = 0;
  for (const char *c = named; *c && n < sizeof own->kind - 1; c++) {
    if (*c != '-') own->kind[n++] = *c;
  }
  own->kind[n] = 0;
  if (!strcmp(named, "screen")) {
    snprintf(own->kind, sizeof own->kind, "bgra8unorm");
  }
  const char *kind = own->kind;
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
  own->volume = volume;
  if (own->format == VK_FORMAT_UNDEFINED) {
    gpu_fail("a texture is of the format %s, which this host has none of",
             named);
    return id;
  }
  VkImageCreateInfo as = {
    .sType = VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO,
    // six layers of a square may be seen as a cube's sides
    .flags = !volume && own->deep >= 6 && own->w == own->h
      ? VK_IMAGE_CREATE_CUBE_COMPATIBLE_BIT : 0,
    .imageType = volume ? VK_IMAGE_TYPE_3D : VK_IMAGE_TYPE_2D,
    .format = own->format,
    .extent = { own->w, own->h, volume ? own->deep : 1 },
    .mipLevels = own->levels, .arrayLayers = volume ? 1 : own->deep,
    .samples = own->samples, .tiling = VK_IMAGE_TILING_OPTIMAL,
    .usage = VK_IMAGE_USAGE_SAMPLED_BIT
      | (!drawable ? 0 : depth ? VK_IMAGE_USAGE_DEPTH_STENCIL_ATTACHMENT_BIT
         : VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)
      | (own->samples > 1 ? 0 : VK_IMAGE_USAGE_TRANSFER_SRC_BIT
         | VK_IMAGE_USAGE_TRANSFER_DST_BIT
         | (stored ? VK_IMAGE_USAGE_STORAGE_BIT : 0)),
    .initialLayout = VK_IMAGE_LAYOUT_UNDEFINED,
  };
  const char *why;
  if (!vk_image(&as, &own->image, &own->memory, &why)) {
    char asked[160];
    snprintf(asked, sizeof asked,
             "%s texture of the format %.32s, %u by %u, of %u layers, %u "
             "levels and %u samples", why, named, own->w, own->h, own->deep,
             own->levels, own->samples);
    gpu_fail("the GPU %s", asked);
    return id;
  }
  // fit for every use, from here on
  VkImageMemoryBarrier fit = {
    .sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER,
    .dstAccessMask = VK_ACCESS_MEMORY_READ_BIT | VK_ACCESS_MEMORY_WRITE_BIT,
    .oldLayout = VK_IMAGE_LAYOUT_UNDEFINED,
    .newLayout = VK_IMAGE_LAYOUT_GENERAL,
    .srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
    .dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED, .image = own->image,
    .subresourceRange = {
      vk_aspects(own->format), 0, VK_REMAINING_MIP_LEVELS, 0,
      VK_REMAINING_ARRAY_LAYERS,
    },
  };
  VkCommandBuffer commands = vk_begin();
  vkCmdPipelineBarrier(commands, VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
                       VK_PIPELINE_STAGE_ALL_COMMANDS_BIT, 0, 0, NULL, 0, NULL,
                       1, &fit);
  vk_run(commands);
  return id;
}

// Writes a level of a layer of a texture, all of it: `bytes` is its
// texels, row after row, w by h of them.
void own_paint(Layer *of, uint32_t id, uint32_t level, uint32_t layer,
               const uint8_t *bytes, uint32_t size, uint32_t w, uint32_t h) {
  Own *has = vk_own(of, id);
  Buffer from;
  if (!has->image || !vk_buffer(&from, size,
                                VK_BUFFER_USAGE_TRANSFER_SRC_BIT)) return;
  memcpy(from.at, bytes, size);
  VkImageAspectFlags aspects = vk_aspects(has->format);
  if (aspects & VK_IMAGE_ASPECT_DEPTH_BIT) aspects = VK_IMAGE_ASPECT_DEPTH_BIT;
  VkBufferImageCopy all = {
    .imageSubresource = { aspects, level, has->volume ? 0 : layer, 1 },
    .imageOffset = { 0, 0, has->volume ? (int32_t)layer : 0 },
    .imageExtent = { w, h, 1 },
  };
  VkCommandBuffer commands = vk_begin();
  vkCmdCopyBufferToImage(commands, from.buffer, has->image,
                         VK_IMAGE_LAYOUT_GENERAL, 1, &all);
  vk_run(commands);
  vk_buffer_gone(&from);
}

// Makes each smaller level of a texture of the one before it, a texel
// of the four that it covers.
void own_mips(Layer *of, uint32_t id) {
  Own *has = vk_own(of, id);
  if (!has->image || has->levels < 2) return;
  VkCommandBuffer commands = vk_begin();
  for (uint32_t level = 1; level < has->levels; level++) {
    int32_t fw = has->w >> (level - 1) ? has->w >> (level - 1) : 1;
    int32_t fh = has->h >> (level - 1) ? has->h >> (level - 1) : 1;
    int32_t tw = has->w >> level ? has->w >> level : 1;
    int32_t th = has->h >> level ? has->h >> level : 1;
    int32_t fd = 1, td = 1;
    if (has->volume) {
      fd = has->deep >> (level - 1) ? has->deep >> (level - 1) : 1;
      td = has->deep >> level ? has->deep >> level : 1;
    }
    VkImageBlit half = {
      .srcSubresource = { VK_IMAGE_ASPECT_COLOR_BIT, level - 1, 0,
                          has->volume ? 1 : has->deep },
      .srcOffsets = { { 0, 0, 0 }, { fw, fh, fd } },
      .dstSubresource = { VK_IMAGE_ASPECT_COLOR_BIT, level, 0,
                          has->volume ? 1 : has->deep },
      .dstOffsets = { { 0, 0, 0 }, { tw, th, td } },
    };
    vkCmdBlitImage(commands, has->image, VK_IMAGE_LAYOUT_GENERAL, has->image,
                   VK_IMAGE_LAYOUT_GENERAL, 1, &half, VK_FILTER_LINEAR);
  }
  vk_run(commands);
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
  uint32_t id = own_texture(of, "rgba8unorm", w, h, 1, levels, 1, false);
  Given one = { 0 };
  one.of = of;
  one.id = id;
  one.size = 8;
  one.bytes = calloc(1, 8);
  if (pixels) {
    own_paint(of, id, 0, 0, pixels, w * h * 4, w, h);
    own_mips(of, id);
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
  vk_take_over(of);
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

// Runs the pass, ahead of the frame that is being drawn.
void own_pass_end(Layer *of) {
  if (!of->passing) return;
  of->passing = false;
  Pass *said = &of->pass;
  Own *colors[8];
  VkFormat formats[8];
  for (int k = 0; k < said->ncolors; k++) {
    colors[k] = vk_own(of, said->colors[k].id);
    if (!colors[k]->image) {
      gpu_fail("a pass draws on what is no %s", "texture");
      return;
    }
    formats[k] = colors[k]->format;
  }
  Own *depth = said->depth ? vk_own(of, said->depth) : NULL;
  if (depth && !depth->image) depth = NULL;
  if (!said->ncolors && !depth) return;
  VkAttachmentLoadOp load = said->clear == -1 ? VK_ATTACHMENT_LOAD_OP_LOAD
    : VK_ATTACHMENT_LOAD_OP_CLEAR;
  VkImageView views[18];
  int nviews = 0;
  VkRenderingAttachmentInfo on[8];
  uint32_t clear = (uint32_t)said->clear;
  for (int k = 0; k < said->ncolors; k++) {
    memset(&on[k], 0, sizeof on[k]);
    on[k].sType = VK_STRUCTURE_TYPE_RENDERING_ATTACHMENT_INFO;
    on[k].imageView = views[nviews++] = vk_view(
      colors[k]->image, colors[k]->format, VK_IMAGE_VIEW_TYPE_2D,
      said->colors[k].level, 1, said->colors[k].layer, 1,
      VK_IMAGE_ASPECT_COLOR_BIT);
    on[k].imageLayout = VK_IMAGE_LAYOUT_GENERAL;
    Own *resolved = k == 0 && said->resolve.id
      ? vk_own(of, said->resolve.id) : NULL;
    if (resolved && resolved->image) {
      on[k].resolveMode = VK_RESOLVE_MODE_AVERAGE_BIT;
      on[k].resolveImageView = views[nviews++] = vk_view(
        resolved->image, resolved->format, VK_IMAGE_VIEW_TYPE_2D,
        said->resolve.level, 1, said->resolve.layer, 1,
        VK_IMAGE_ASPECT_COLOR_BIT);
      on[k].resolveImageLayout = VK_IMAGE_LAYOUT_GENERAL;
    }
    on[k].loadOp = load;
    on[k].storeOp = VK_ATTACHMENT_STORE_OP_STORE;
    on[k].clearValue.color.float32[0] = ((clear >> 16) & 255) / 255.0f;
    on[k].clearValue.color.float32[1] = ((clear >> 8) & 255) / 255.0f;
    on[k].clearValue.color.float32[2] = (clear & 255) / 255.0f;
    on[k].clearValue.color.float32[3] = ((clear >> 24) & 255) / 255.0f;
  }
  VkRenderingAttachmentInfo held = {
    .sType = VK_STRUCTURE_TYPE_RENDERING_ATTACHMENT_INFO,
    .imageLayout = VK_IMAGE_LAYOUT_GENERAL, .loadOp = load,
    .storeOp = VK_ATTACHMENT_STORE_OP_STORE,
    .clearValue.depthStencil = { 1, 0 },
  };
  VkImageAspectFlags has = depth ? vk_aspects(depth->format) : 0;
  if (depth) {
    held.imageView = views[nviews++] = vk_view(
      depth->image, depth->format, VK_IMAGE_VIEW_TYPE_2D, 0, 1, 0, 1, has);
  }
  Own *first = said->ncolors ? colors[0] : depth;
  uint32_t level = said->ncolors ? said->colors[0].level : 0;
  uint32_t w = first->w >> level ? first->w >> level : 1;
  uint32_t h = first->h >> level ? first->h >> level : 1;
  VkRenderingInfo as = {
    .sType = VK_STRUCTURE_TYPE_RENDERING_INFO,
    .renderArea = { { 0, 0 }, { w, h } }, .layerCount = 1,
    .colorAttachmentCount = said->ncolors, .pColorAttachments = on,
    .pDepthAttachment = has & VK_IMAGE_ASPECT_DEPTH_BIT ? &held : NULL,
    .pStencilAttachment = has & VK_IMAGE_ASPECT_STENCIL_BIT ? &held : NULL,
  };
  VkCommandBuffer commands = vk_begin();
  // the pass is timed for the first of its shaders that asked
  VkQueryPool clock = VK_NULL_HANDLE;
  uint32_t clocked = 0;
  for (int k = 0; k < said->ndraws && !clock; k++) {
    const Draw *d = &said->draws[k];
    if (d->what == DRAW && d->by < SHADERS && of->shaders[d->by].there) {
      clock = timing(&of->shaders[d->by], commands);
      clocked = d->by;
    }
  }
  vkCmdBeginRendering(commands, &as);
  float none[4] = { 0, 0, 0, 0 };
  vkCmdSetBlendConstants(commands, none);
  vkCmdSetStencilReference(commands, VK_STENCIL_FACE_FRONT_AND_BACK, 0);
  vk_viewed(commands, 0, 0, w, h);
  VkRect2D whole = { { 0, 0 }, { w, h } };
  vkCmdSetScissor(commands, 0, 1, &whole);
  for (int k = 0; k < said->ndraws; k++) {
    const Draw *d = &said->draws[k];
    if (d->what == VIEW) {
      vk_viewed(commands, d->box[0], d->box[1], d->box[2], d->box[3]);
    } else if (d->what == CLIP) {
      VkRect2D clip = {
        { (int32_t)d->box[0], (int32_t)d->box[1] },
        { (uint32_t)d->box[2], (uint32_t)d->box[3] },
      };
      vkCmdSetScissor(commands, 0, 1, &clip);
    } else if (d->what == REFERENCE) {
      vkCmdSetStencilReference(commands, VK_STENCIL_FACE_FRONT_AND_BACK,
                               d->number);
    } else if (d->what == CONSTANT) {
      float constant[4] = {
        ((d->number >> 16) & 255) / 255.0f, ((d->number >> 8) & 255) / 255.0f,
        (d->number & 255) / 255.0f, ((d->number >> 24) & 255) / 255.0f,
      };
      vkCmdSetBlendConstants(commands, constant);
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
    VkPipeline with = vk_pipeline(
      own, formats, said->ncolors, depth ? depth->format : VK_FORMAT_UNDEFINED,
      first->samples);
    VkDescriptorSet group = with ? vk_bound(of, own) : VK_NULL_HANDLE;
    if (!group) break;
    vkCmdBindPipeline(commands, VK_PIPELINE_BIND_POINT_GRAPHICS, with);
    vkCmdBindDescriptorSets(commands, VK_PIPELINE_BIND_POINT_GRAPHICS,
                            own->layout, 0, 1, &group, 0, NULL);
    vk_drawn(commands, of, own, d);
  }
  vkCmdEndRendering(commands);
  timed(of, clock, clocked, commands);
  for (int k = 0; k < nviews; k++) {
    vkDestroyImageView(vk_device, views[k], NULL);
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
  VkBufferUsageFlags four = VK_BUFFER_USAGE_STORAGE_BUFFER_BIT
    | VK_BUFFER_USAGE_UNIFORM_BUFFER_BIT;
  if (!s->with.buffer) vk_buffer(&s->with, 16, four);
  if (!s->grid.buffer) vk_buffer(&s->grid, 16, four);
  uint32_t grid[4] = { across, down, deep, 0 };
  memcpy(s->with.at, numbers, 16);
  memcpy(s->grid.at, grid, 16);
  VkDescriptorSet group = vk_bound(of, s);
  if (!group) return;
  VkCommandBuffer commands = vk_begin();
  VkQueryPool clock = timing(s, commands);
  vkCmdBindPipeline(commands, VK_PIPELINE_BIND_POINT_COMPUTE, s->compute);
  vkCmdBindDescriptorSets(commands, VK_PIPELINE_BIND_POINT_COMPUTE, s->layout,
                          0, 1, &group, 0, NULL);
  Own *said = counts ? vk_own(of, counts) : NULL;
  if (said && said->buffer.buffer) {
    vkCmdDispatchIndirect(commands, said->buffer.buffer, (uint64_t)at * 4);
  } else {
    // in groups of cells, as the shader says they are
    uint32_t groups[3] = { across, down, deep };
    for (int k = 0; k < 3; k++) {
      uint32_t size = s->group[k] ? s->group[k] : 1;
      groups[k] = (groups[k] + size - 1) / size;
      if (!groups[k]) groups[k] = 1;
    }
    vkCmdDispatch(commands, groups[0], groups[1], groups[2]);
  }
  timed(of, clock, by, commands);
}
