// host/c/gpu-vulkan.c - the GPU of the host in C by Vulkan itself: the
// device, the window's frames, a module's shaders, and the frame that
// is drawn of its records (gpu-vulkan.h says how it is laid out, and
// what it keeps plain). The shaders come with the module in SPIR-V, in
// a section named "spirv", as the compiler writes it (schwa/spirv.schwa):
// a driver takes those as they are, and no compiler of a shading
// language is in this program.
//
// A shader is handed what it reads as memories of its host's, each by
// a name, as in gpu-webgpu.c: "records", "extras", "screen" and "atlas" for a
// shader that draws a frame's records. The lines of a shader's text
// that say something to its host, "//! ...", come with its SPIR-V as
// they were written, and are read here as gpu-webgpu.c reads them.
//
// A frame is drawn as WebGPU has one: up is up, as a shader of the
// module's places a corner, which Vulkan has by a view of the screen
// that is turned over.

#include <ctype.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <SDL3/SDL.h>
#include <SDL3/SDL_vulkan.h>
#ifdef __APPLE__
#include <dlfcn.h>
#endif
#include "gpu-vulkan.h"

VkDevice vk_device;
VkPhysicalDevice vk_physical;
VkPhysicalDeviceFeatures vk_features;
VkPhysicalDeviceLimits vk_limits;
VkFormat vk_format;
Framing gpu_framing = { 1, false };
uint32_t gpu_made, gpu_refused, gpu_frames, gpu_records;

static VkInstance instance;
static VkSurfaceKHR surface;
static VkColorSpaceKHR space;
static VkQueue queue;
static uint32_t family;
static VkCommandPool pool;
static VkDescriptorPool sets;
static VkPhysicalDeviceMemoryProperties kinds;
static VkSwapchainKHR swapchain;
static VkImage shown[16];
static VkImageView shown_as[16];
static uint32_t nshown;
static uint32_t width, height;          // of the frames, in pixels
static uint32_t asked_w, asked_h;       // of the window, as it was told
static bool copies;                     // a frame can be copied of
static VkSemaphore acquired, rendered;
// The image of the screen's that the next frame is to be drawn on, once
// it is taken (gpu_ready), and that `acquired` is raised for.
static bool taken;
static uint32_t taken_index;
// When a frame was on the screen, where the driver says
// (VK_KHR_present_wait): the last one given to the screen, by the
// number that it was given there and the one it has of gpu_frames.
static PFN_vkWaitForPresentKHR wait_for_present;
static uint64_t present_id;             // 0 for none, on this swapchain
static uint32_t present_frame;
static char failed[400];                // what the module asked wrongly

#define STAGES (VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT \
                | VK_SHADER_STAGE_COMPUTE_BIT)

// This GPU takes a module's shaders in SPIR-V.
int gpu_shading(void) {
  return 2;
}

const char *gpu_section(void) {
  return "spirv";
}

// What a window is to be made with for this GPU. SDL loads Vulkan's
// library itself as it makes the window, by a name that a Mac finds no
// file by where brew keeps it: so SDL is told the file that this
// program is linked with.
uint64_t gpu_window(void) {
#ifdef __APPLE__
  Dl_info linked;
  if (dladdr((void *)vkCreateInstance, &linked) && linked.dli_fname) {
    SDL_SetHint(SDL_HINT_VULKAN_LIBRARY, linked.dli_fname);
  }
#endif
  return SDL_WINDOW_VULKAN;
}

// Whether `name` is among `count` extensions.
static bool extends(const VkExtensionProperties *has, uint32_t count,
                    const char *name) {
  for (uint32_t k = 0; k < count; k++) {
    if (!strcmp(has[k].extensionName, name)) return true;
  }
  return false;
}

const char *gpu_layer_name(const Layer *of) {
  return of->name;
}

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

// Nothing is waited for here: what the GPU is asked is done by the time
// it has been asked.
void gpu_pump(void) {
}

// What is read back is there once the GPU has done what it was given,
// which own-vulkan.c and a frame both wait for.
bool gpu_owes(void) {
  return false;
}

// ---- names

// A texture's format, by the name that WebGPU has for it and a module
// says, the dashes left out.
static const struct { const char *name; VkFormat format; } FORMATS[] = {
  { "r8unorm", VK_FORMAT_R8_UNORM }, { "r8snorm", VK_FORMAT_R8_SNORM },
  { "r8uint", VK_FORMAT_R8_UINT }, { "r8sint", VK_FORMAT_R8_SINT },
  { "r16unorm", VK_FORMAT_R16_UNORM }, { "r16snorm", VK_FORMAT_R16_SNORM },
  { "r16uint", VK_FORMAT_R16_UINT }, { "r16sint", VK_FORMAT_R16_SINT },
  { "r16float", VK_FORMAT_R16_SFLOAT },
  { "rg8unorm", VK_FORMAT_R8G8_UNORM }, { "rg8snorm", VK_FORMAT_R8G8_SNORM },
  { "rg8uint", VK_FORMAT_R8G8_UINT }, { "rg8sint", VK_FORMAT_R8G8_SINT },
  { "r32uint", VK_FORMAT_R32_UINT }, { "r32sint", VK_FORMAT_R32_SINT },
  { "r32float", VK_FORMAT_R32_SFLOAT },
  { "rg16unorm", VK_FORMAT_R16G16_UNORM },
  { "rg16snorm", VK_FORMAT_R16G16_SNORM },
  { "rg16uint", VK_FORMAT_R16G16_UINT }, { "rg16sint", VK_FORMAT_R16G16_SINT },
  { "rg16float", VK_FORMAT_R16G16_SFLOAT },
  { "rgba8unorm", VK_FORMAT_R8G8B8A8_UNORM },
  { "rgba8unormsrgb", VK_FORMAT_R8G8B8A8_SRGB },
  { "rgba8snorm", VK_FORMAT_R8G8B8A8_SNORM },
  { "rgba8uint", VK_FORMAT_R8G8B8A8_UINT },
  { "rgba8sint", VK_FORMAT_R8G8B8A8_SINT },
  { "bgra8unorm", VK_FORMAT_B8G8R8A8_UNORM },
  { "bgra8unormsrgb", VK_FORMAT_B8G8R8A8_SRGB },
  { "rgb10a2unorm", VK_FORMAT_A2B10G10R10_UNORM_PACK32 },
  { "rgb10a2uint", VK_FORMAT_A2B10G10R10_UINT_PACK32 },
  { "rg11b10ufloat", VK_FORMAT_B10G11R11_UFLOAT_PACK32 },
  { "rgb9e5ufloat", VK_FORMAT_E5B9G9R9_UFLOAT_PACK32 },
  { "rg32uint", VK_FORMAT_R32G32_UINT }, { "rg32sint", VK_FORMAT_R32G32_SINT },
  { "rg32float", VK_FORMAT_R32G32_SFLOAT },
  { "rgba16unorm", VK_FORMAT_R16G16B16A16_UNORM },
  { "rgba16snorm", VK_FORMAT_R16G16B16A16_SNORM },
  { "rgba16uint", VK_FORMAT_R16G16B16A16_UINT },
  { "rgba16sint", VK_FORMAT_R16G16B16A16_SINT },
  { "rgba16float", VK_FORMAT_R16G16B16A16_SFLOAT },
  { "rgba32uint", VK_FORMAT_R32G32B32A32_UINT },
  { "rgba32sint", VK_FORMAT_R32G32B32A32_SINT },
  { "rgba32float", VK_FORMAT_R32G32B32A32_SFLOAT },
  { "stencil8", VK_FORMAT_S8_UINT },
  { "depth16unorm", VK_FORMAT_D16_UNORM },
  // a depth of 24 bits or more, which is 32 here
  { "depth24plus", VK_FORMAT_D32_SFLOAT },
  { "depth24plusstencil8", VK_FORMAT_D32_SFLOAT_S8_UINT },
  { "depth32float", VK_FORMAT_D32_SFLOAT },
  { "depth32floatstencil8", VK_FORMAT_D32_SFLOAT_S8_UINT },
  { "bc1rgbaunorm", VK_FORMAT_BC1_RGBA_UNORM_BLOCK },
  { "bc1rgbaunormsrgb", VK_FORMAT_BC1_RGBA_SRGB_BLOCK },
  { "bc2rgbaunorm", VK_FORMAT_BC2_UNORM_BLOCK },
  { "bc2rgbaunormsrgb", VK_FORMAT_BC2_SRGB_BLOCK },
  { "bc3rgbaunorm", VK_FORMAT_BC3_UNORM_BLOCK },
  { "bc3rgbaunormsrgb", VK_FORMAT_BC3_SRGB_BLOCK },
  { "bc4runorm", VK_FORMAT_BC4_UNORM_BLOCK },
  { "bc4rsnorm", VK_FORMAT_BC4_SNORM_BLOCK },
  { "bc5rgunorm", VK_FORMAT_BC5_UNORM_BLOCK },
  { "bc5rgsnorm", VK_FORMAT_BC5_SNORM_BLOCK },
  { "bc6hrgbufloat", VK_FORMAT_BC6H_UFLOAT_BLOCK },
  { "bc6hrgbfloat", VK_FORMAT_BC6H_SFLOAT_BLOCK },
  { "bc7rgbaunorm", VK_FORMAT_BC7_UNORM_BLOCK },
  { "bc7rgbaunormsrgb", VK_FORMAT_BC7_SRGB_BLOCK },
  { NULL, VK_FORMAT_UNDEFINED },
};

// How what a buffer has for a corner is kept, by WebGPU's name for it.
static const struct { const char *name; VkFormat format; } KEPT[] = {
  { "float32", VK_FORMAT_R32_SFLOAT },
  { "float32x2", VK_FORMAT_R32G32_SFLOAT },
  { "float32x3", VK_FORMAT_R32G32B32_SFLOAT },
  { "float32x4", VK_FORMAT_R32G32B32A32_SFLOAT },
  { "uint32", VK_FORMAT_R32_UINT }, { "uint32x2", VK_FORMAT_R32G32_UINT },
  { "uint32x3", VK_FORMAT_R32G32B32_UINT },
  { "uint32x4", VK_FORMAT_R32G32B32A32_UINT },
  { "sint32", VK_FORMAT_R32_SINT }, { "sint32x2", VK_FORMAT_R32G32_SINT },
  { "sint32x3", VK_FORMAT_R32G32B32_SINT },
  { "sint32x4", VK_FORMAT_R32G32B32A32_SINT },
  { "unorm8x4", VK_FORMAT_R8G8B8A8_UNORM },
  { "snorm8x4", VK_FORMAT_R8G8B8A8_SNORM },
  { "uint8x4", VK_FORMAT_R8G8B8A8_UINT },
  { "sint8x4", VK_FORMAT_R8G8B8A8_SINT },
  { "unorm8x2", VK_FORMAT_R8G8_UNORM }, { "uint8x2", VK_FORMAT_R8G8_UINT },
  { "uint16x2", VK_FORMAT_R16G16_UINT },
  { "uint16x4", VK_FORMAT_R16G16B16A16_UINT },
  { "sint16x2", VK_FORMAT_R16G16_SINT },
  { "sint16x4", VK_FORMAT_R16G16B16A16_SINT },
  { "unorm16x2", VK_FORMAT_R16G16_UNORM },
  { "unorm16x4", VK_FORMAT_R16G16B16A16_UNORM },
  { "float16x2", VK_FORMAT_R16G16_SFLOAT },
  { "float16x4", VK_FORMAT_R16G16B16A16_SFLOAT },
  { NULL, VK_FORMAT_UNDEFINED },
};

// A word of a list, by its place in the list; or `otherwise`.
static uint32_t among(const char *word, const char *list, uint32_t otherwise) {
  size_t n = strlen(word);
  uint32_t k = 0;
  for (const char *at = list; *at; k++) {
    const char *end = strchr(at, ' ');
    size_t length = end ? (size_t)(end - at) : strlen(at);
    if (length == n && !memcmp(at, word, n)) return k;
    at += length + (end ? 1 : 0);
  }
  return otherwise;
}

// Vulkan numbers these as WebGPU names them, in this order.
#define COMPARES "never less equal less-equal greater not-equal " \
  "greater-equal always"
#define STENCILS "keep zero replace increment-clamp decrement-clamp " \
  "invert increment-wrap decrement-wrap"
#define BLENDS "add subtract reverse-subtract min max"
#define FACTORS "zero one src one-minus-src dst one-minus-dst src-alpha " \
  "one-minus-src-alpha dst-alpha one-minus-dst-alpha constant " \
  "one-minus-constant - - src-alpha-saturated src1 one-minus-src1 " \
  "src1-alpha one-minus-src1-alpha"

VkFormat vk_format_named(const char *word) {
  char plain[48];
  size_t n = 0;
  for (; *word && n < sizeof plain - 1; word++) {
    if (*word != '-' && *word != '_') plain[n++] = tolower(*word);
  }
  plain[n] = 0;
  for (int k = 0; FORMATS[k].name; k++) {
    if (!strcmp(FORMATS[k].name, plain)) return FORMATS[k].format;
  }
  return VK_FORMAT_UNDEFINED;
}

static const char *format_name(VkFormat format) {
  for (int k = 0; FORMATS[k].name; k++) {
    if (FORMATS[k].format == format) return FORMATS[k].name;
  }
  return "";
}

VkImageAspectFlags vk_aspects(VkFormat format) {
  switch (format) {
    case VK_FORMAT_D16_UNORM: case VK_FORMAT_D32_SFLOAT:
    case VK_FORMAT_X8_D24_UNORM_PACK32:
      return VK_IMAGE_ASPECT_DEPTH_BIT;
    case VK_FORMAT_S8_UINT:
      return VK_IMAGE_ASPECT_STENCIL_BIT;
    case VK_FORMAT_D24_UNORM_S8_UINT: case VK_FORMAT_D32_SFLOAT_S8_UINT:
      return VK_IMAGE_ASPECT_DEPTH_BIT | VK_IMAGE_ASPECT_STENCIL_BIT;
    default:
      return VK_IMAGE_ASPECT_COLOR_BIT;
  }
}

// ---- memory, buffers, commands

// Memory of a kind: of the card's own first, where it has that kind
// there, since what the GPU reads from elsewhere it reads slowly.
static bool vk_memory(VkMemoryRequirements needs, VkMemoryPropertyFlags how,
                      VkDeviceMemory *made) {
  for (int near = 1; near >= 0; near--) {
    VkMemoryPropertyFlags wanted = how
      | (near ? VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT : 0);
    for (uint32_t k = 0; k < kinds.memoryTypeCount; k++) {
      if (!(needs.memoryTypeBits >> k & 1)
          || (kinds.memoryTypes[k].propertyFlags & wanted) != wanted) continue;
      VkMemoryAllocateInfo as = {
        .sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO,
        .allocationSize = needs.size, .memoryTypeIndex = k,
      };
      if (vkAllocateMemory(vk_device, &as, NULL, made) == VK_SUCCESS) {
        return true;
      }
    }
  }
  return false;
}

// Whether the GPU makes images as one is described: of its format for
// its uses, as large, of as many layers, levels and samples. What it is
// asked for past that it may do anything with, and a driver may crash.
static bool vk_takes(const VkImageCreateInfo *as) {
  VkImageFormatProperties most;
  if (vkGetPhysicalDeviceImageFormatProperties(
        vk_physical, as->format, as->imageType, as->tiling, as->usage,
        as->flags, &most) != VK_SUCCESS
      || as->extent.width > most.maxExtent.width
      || as->extent.height > most.maxExtent.height
      || as->extent.depth > most.maxExtent.depth) return false;
  // a level for each time that the longest side halves, down to one texel
  uint32_t longest = as->extent.width > as->extent.height
    ? as->extent.width : as->extent.height;
  if (as->extent.depth > longest) longest = as->extent.depth;
  uint32_t levels = 1;
  while (longest >> levels) levels++;
  return as->arrayLayers <= most.maxArrayLayers
    && as->mipLevels <= most.maxMipLevels && as->mipLevels <= levels
    && !(as->samples & (as->samples - 1))
    && (as->samples & most.sampleCounts);
}

// An image, and memory of the card's for it; or nothing, if the GPU
// makes none such, or has no room for it. `why` says which.
bool vk_image(const VkImageCreateInfo *as, VkImage *image,
              VkDeviceMemory *memory, const char **why) {
  *image = VK_NULL_HANDLE;
  *memory = VK_NULL_HANDLE;
  *why = "makes no";
  if (!vk_takes(as)) return false;
  if (vkCreateImage(vk_device, as, NULL, image) != VK_SUCCESS) {
    *image = VK_NULL_HANDLE;
    return false;
  }
  VkMemoryRequirements needs;
  vkGetImageMemoryRequirements(vk_device, *image, &needs);
  if (vk_memory(needs, VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT, memory)) {
    if (vkBindImageMemory(vk_device, *image, *memory, 0) == VK_SUCCESS) {
      return true;
    }
    vkFreeMemory(vk_device, *memory, NULL);
  }
  vkDestroyImage(vk_device, *image, NULL);
  *image = VK_NULL_HANDLE;
  *memory = VK_NULL_HANDLE;
  *why = "has no room for a";
  return false;
}

// A buffer that the CPU reaches too: what is written to it is there
// for the GPU, and what the GPU wrote is there to read. The card's own
// memory is written so as fast as any and read a thousand times slower:
// so a buffer that the GPU only copies to, which is there to be read, is
// of what the CPU's cache holds.
bool vk_buffer(Buffer *made, uint64_t size, VkBufferUsageFlags usage) {
  memset(made, 0, sizeof *made);
  VkBufferCreateInfo as = {
    .sType = VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO, .size = size ? size : 4,
    .usage = usage, .sharingMode = VK_SHARING_MODE_EXCLUSIVE,
  };
  if (vkCreateBuffer(vk_device, &as, NULL, &made->buffer) != VK_SUCCESS) {
    return false;
  }
  VkMemoryRequirements needs;
  vkGetBufferMemoryRequirements(vk_device, made->buffer, &needs);
  void *at = NULL;
  VkMemoryPropertyFlags how = VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT
    | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT;
  bool read = usage == VK_BUFFER_USAGE_TRANSFER_DST_BIT;
  if (!((read && vk_memory(needs, how | VK_MEMORY_PROPERTY_HOST_CACHED_BIT,
                           &made->memory))
        || vk_memory(needs, how, &made->memory))
      || vkBindBufferMemory(vk_device, made->buffer, made->memory, 0)
      || vkMapMemory(vk_device, made->memory, 0, VK_WHOLE_SIZE, 0, &at)) {
    vkDestroyBuffer(vk_device, made->buffer, NULL);
    memset(made, 0, sizeof *made);
    return false;
  }
  made->at = at;
  made->size = as.size;
  memset(made->at, 0, as.size);
  return true;
}

void vk_buffer_gone(Buffer *gone) {
  if (gone->buffer) vkDestroyBuffer(vk_device, gone->buffer, NULL);
  if (gone->memory) vkFreeMemory(vk_device, gone->memory, NULL);
  memset(gone, 0, sizeof *gone);
}

// Commands for the GPU, begun; and run, which returns once it has done
// them.
VkCommandBuffer vk_begin(void) {
  VkCommandBufferAllocateInfo as = {
    .sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO,
    .commandPool = pool, .level = VK_COMMAND_BUFFER_LEVEL_PRIMARY,
    .commandBufferCount = 1,
  };
  VkCommandBuffer commands;
  vkAllocateCommandBuffers(vk_device, &as, &commands);
  VkCommandBufferBeginInfo once = {
    .sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO,
    .flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT,
  };
  vkBeginCommandBuffer(commands, &once);
  return commands;
}

void vk_run(VkCommandBuffer commands) {
  vkEndCommandBuffer(commands);
  VkSubmitInfo as = {
    .sType = VK_STRUCTURE_TYPE_SUBMIT_INFO, .commandBufferCount = 1,
    .pCommandBuffers = &commands,
  };
  vkQueueSubmit(queue, 1, &as, VK_NULL_HANDLE);
  vkQueueWaitIdle(queue);
  vkFreeCommandBuffers(vk_device, pool, 1, &commands);
}

VkImageView vk_view(VkImage image, VkFormat format, VkImageViewType as,
                    uint32_t level, uint32_t levels, uint32_t layer,
                    uint32_t layers, VkImageAspectFlags aspects) {
  VkImageViewCreateInfo of = {
    .sType = VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO, .image = image,
    .viewType = as, .format = format,
    .subresourceRange = { aspects, level, levels, layer, layers },
  };
  VkImageView made = VK_NULL_HANDLE;
  vkCreateImageView(vk_device, &of, NULL, &made);
  return made;
}

// Has an image go from one layout to another.
static void moved(VkCommandBuffer commands, VkImage image, VkImageLayout from,
                  VkImageLayout to) {
  VkImageMemoryBarrier as = {
    .sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER,
    .dstAccessMask = VK_ACCESS_MEMORY_READ_BIT | VK_ACCESS_MEMORY_WRITE_BIT,
    .oldLayout = from, .newLayout = to,
    .srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
    .dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED, .image = image,
    .subresourceRange = { VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1 },
  };
  vkCmdPipelineBarrier(commands, VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
                       VK_PIPELINE_STAGE_ALL_COMMANDS_BIT, 0, 0, NULL, 0, NULL,
                       1, &as);
}

// ---- the device, and the window's frames

// Makes the window's frames again, of so many pixels, or of as many as
// the window is. Returns whether there are any to draw on: a window
// that is put away has none.
static VkPresentModeKHR presenting = VK_PRESENT_MODE_FIFO_KHR;

static bool frames(uint32_t w, uint32_t h) {
  if (taken) {
    // the image that was taken goes with the frames that it was one
    // of; what was raised for it is waited for, and is to raise again
    taken = false;
    VkPipelineStageFlags when = VK_PIPELINE_STAGE_ALL_COMMANDS_BIT;
    VkSubmitInfo none = {
      .sType = VK_STRUCTURE_TYPE_SUBMIT_INFO, .waitSemaphoreCount = 1,
      .pWaitSemaphores = &acquired, .pWaitDstStageMask = &when,
    };
    vkQueueSubmit(queue, 1, &none, VK_NULL_HANDLE);
  }
  vkDeviceWaitIdle(vk_device);
  VkSurfaceCapabilitiesKHR can;
  vkGetPhysicalDeviceSurfaceCapabilitiesKHR(vk_physical, surface, &can);
  VkExtent2D size = can.currentExtent;
  if (size.width == UINT32_MAX) {
    size.width = w < can.minImageExtent.width ? can.minImageExtent.width
      : w > can.maxImageExtent.width ? can.maxImageExtent.width : w;
    size.height = h < can.minImageExtent.height ? can.minImageExtent.height
      : h > can.maxImageExtent.height ? can.maxImageExtent.height : h;
  }
  if (!size.width || !size.height) return false;
  // The frames that are done wait for the screen in a queue, each for
  // a turn of the screen, and a queue is as long as there are images:
  // so no more are made than the screen asks for, and three at the
  // least, of which one is shown, one waits and one is drawn on. One
  // more was a sixtieth of a second more between a key and what is
  // seen of it.
  uint32_t count = can.minImageCount < 3 ? 3 : can.minImageCount;
  if (can.maxImageCount && count > can.maxImageCount) {
    count = can.maxImageCount;
  }
  if (getenv("GGG_TRACE")) {
    // for whoever traces the keys (window.c): the frames that wait for
    // the screen are between a key and what is seen of it
    VkPhysicalDeviceProperties of;
    vkGetPhysicalDeviceProperties(vk_physical, &of);
    VkPresentModeKHR modes[16];
    uint32_t nmodes = 16;
    vkGetPhysicalDeviceSurfacePresentModesKHR(vk_physical, surface, &nmodes,
                                              modes);
    fprintf(stderr, "ggg: %s; the screen's queue has %u images at the "
            "least and %u at the most, %u are made; it can be shown by",
            of.deviceName, can.minImageCount, can.maxImageCount, count);
    for (uint32_t k = 0; k < nmodes; k++) {
      fprintf(stderr, " %s", modes[k] == VK_PRESENT_MODE_IMMEDIATE_KHR
              ? "immediate" : modes[k] == VK_PRESENT_MODE_MAILBOX_KHR
              ? "mailbox" : modes[k] == VK_PRESENT_MODE_FIFO_KHR ? "fifo"
              : modes[k] == VK_PRESENT_MODE_FIFO_RELAXED_KHR ? "fifo-relaxed"
              : "another");
    }
    fprintf(stderr, "; it %s when a frame is on the screen\n",
            wait_for_present ? "says" : "does not say");
  }
  // COPY, so that a frame can be read back and a part of it kept
  copies = (can.supportedUsageFlags & VK_IMAGE_USAGE_TRANSFER_SRC_BIT) != 0;
  VkSwapchainCreateInfoKHR as = {
    .sType = VK_STRUCTURE_TYPE_SWAPCHAIN_CREATE_INFO_KHR, .surface = surface,
    .minImageCount = count, .imageFormat = vk_format,
    .imageColorSpace = space, .imageExtent = size, .imageArrayLayers = 1,
    .imageUsage = VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT
      | (copies ? VK_IMAGE_USAGE_TRANSFER_SRC_BIT : 0),
    .imageSharingMode = VK_SHARING_MODE_EXCLUSIVE,
    .preTransform = can.currentTransform,
    .compositeAlpha = can.supportedCompositeAlpha
      & VK_COMPOSITE_ALPHA_OPAQUE_BIT_KHR ? VK_COMPOSITE_ALPHA_OPAQUE_BIT_KHR
      : VK_COMPOSITE_ALPHA_INHERIT_BIT_KHR,
    .presentMode = presenting, .clipped = VK_TRUE,
    .oldSwapchain = swapchain,
  };
  VkSwapchainKHR made;
  if (vkCreateSwapchainKHR(vk_device, &as, NULL, &made) != VK_SUCCESS) {
    return false;
  }
  for (uint32_t k = 0; k < nshown; k++) {
    vkDestroyImageView(vk_device, shown_as[k], NULL);
  }
  if (swapchain) vkDestroySwapchainKHR(vk_device, swapchain, NULL);
  swapchain = made;
  present_id = 0;
  nshown = 16;
  vkGetSwapchainImagesKHR(vk_device, swapchain, &nshown, shown);
  for (uint32_t k = 0; k < nshown; k++) {
    shown_as[k] = vk_view(shown[k], vk_format, VK_IMAGE_VIEW_TYPE_2D, 0, 1, 0,
                          1, VK_IMAGE_ASPECT_COLOR_BIT);
  }
  width = size.width;
  height = size.height;
  return true;
}

// Begins: a device with everything that the GPU has, and the window's
// frames, of so many pixels; or the device alone, with no window.
// Returns whether there is a GPU, to draw with if there is a window.
bool gpu_begin(SDL_Window *window, uint32_t w, uint32_t h) {
  Uint32 count = 0;
  const char *const *wanted =
    window ? SDL_Vulkan_GetInstanceExtensions(&count) : NULL;
  VkApplicationInfo app = {
    .sType = VK_STRUCTURE_TYPE_APPLICATION_INFO, .pApplicationName = "ggg",
    .apiVersion = VK_API_VERSION_1_3,
  };
  // GGG_VALIDATE has Vulkan's own checks look at what is asked of it,
  // where they are installed, and say what is wrong
  const char *layer = "VK_LAYER_KHRONOS_validation";
  VkInstanceCreateInfo at = {
    .sType = VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO, .pApplicationInfo = &app,
    .enabledExtensionCount = count, .ppEnabledExtensionNames = wanted,
    .enabledLayerCount = getenv("GGG_VALIDATE") ? 1 : 0,
    .ppEnabledLayerNames = &layer,
  };
  // A driver that is Vulkan by way of another GPU's own, as MoltenVK is
  // of Metal on a Mac, is told of only to who asks for such: so it is
  // asked for, where Vulkan knows the asking
  static VkExtensionProperties known[256];
  uint32_t nknown = 256;
  vkEnumerateInstanceExtensionProperties(NULL, &nknown, known);
  const char *asked[64];
  if (count < 63 && extends(known, nknown, "VK_KHR_portability_enumeration")) {
    if (count) memcpy(asked, wanted, count * sizeof *asked);
    asked[count] = "VK_KHR_portability_enumeration";
    at.enabledExtensionCount = count + 1;
    at.ppEnabledExtensionNames = asked;
    at.flags |= VK_INSTANCE_CREATE_ENUMERATE_PORTABILITY_BIT_KHR;
  }
  if (vkCreateInstance(&at, NULL, &instance) != VK_SUCCESS) {
    at.enabledLayerCount = 0;
    if (vkCreateInstance(&at, NULL, &instance) != VK_SUCCESS) return false;
  }
  if (window
      && !SDL_Vulkan_CreateSurface(window, instance, NULL, &surface)) {
    fprintf(stderr, "ggg: the window has no surface for Vulkan: %s\n",
            SDL_GetError());
    return false;
  }
  // the card that draws to the window: one of its own before one that
  // is part of the processor
  VkPhysicalDevice cards[16];
  uint32_t ncards = 16;
  vkEnumeratePhysicalDevices(instance, &ncards, cards);
  int best = -1;
  for (uint32_t c = 0; c < ncards; c++) {
    VkQueueFamilyProperties families[32];
    uint32_t nfamilies = 32;
    vkGetPhysicalDeviceQueueFamilyProperties(cards[c], &nfamilies, families);
    VkPhysicalDeviceProperties its;
    vkGetPhysicalDeviceProperties(cards[c], &its);
    if (its.apiVersion < VK_API_VERSION_1_3) continue;
    for (uint32_t f = 0; f < nfamilies; f++) {
      VkBool32 shows = !window;
      if (window) {
        vkGetPhysicalDeviceSurfaceSupportKHR(cards[c], f, surface, &shows);
      }
      VkQueueFlags both = VK_QUEUE_GRAPHICS_BIT | VK_QUEUE_COMPUTE_BIT;
      if (!shows || (families[f].queueFlags & both) != both) continue;
      int worth = its.deviceType == VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU ? 2
        : its.deviceType == VK_PHYSICAL_DEVICE_TYPE_CPU ? 0 : 1;
      if (worth > best) {
        best = worth;
        vk_physical = cards[c];
        family = f;
        vk_limits = its.limits;
      }
      break;
    }
  }
  if (best < 0) return false;
  vkGetPhysicalDeviceMemoryProperties(vk_physical, &kinds);
  if (getenv("GGG_VALIDATE")) {
    for (uint32_t k = 0; k < kinds.memoryTypeCount; k++) {
      fprintf(stderr, "ggg: memory of kind %u: flags %x, in heap %u of %llu "
              "MB\n", k, kinds.memoryTypes[k].propertyFlags,
              kinds.memoryTypes[k].heapIndex, (unsigned long long)
              (kinds.memoryHeaps[kinds.memoryTypes[k].heapIndex].size >> 20));
    }
  }
  // with everything that the GPU has
  VkPhysicalDeviceVulkan13Features third = {
    .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_3_FEATURES,
  };
  VkPhysicalDeviceVulkan12Features second = {
    .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_2_FEATURES,
    .pNext = &third,
  };
  VkPhysicalDeviceVulkan11Features first = {
    .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_1_FEATURES,
    .pNext = &second,
  };
  VkPhysicalDeviceFeatures2 all = {
    .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2, .pNext = &first,
  };
  // such a driver says that it is not all of Vulkan by an extension,
  // which is to be asked for where it is; and one may say when a frame
  // is on the screen, by two
  static VkExtensionProperties its[512];
  uint32_t nits = 512;
  vkEnumerateDeviceExtensionProperties(vk_physical, NULL, &nits, its);
  VkPhysicalDevicePresentWaitFeaturesKHR waits = {
    .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_PRESENT_WAIT_FEATURES_KHR,
  };
  VkPhysicalDevicePresentIdFeaturesKHR ids = {
    .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_PRESENT_ID_FEATURES_KHR,
    .pNext = &waits,
  };
  bool says = window && extends(its, nits, VK_KHR_PRESENT_ID_EXTENSION_NAME)
    && extends(its, nits, VK_KHR_PRESENT_WAIT_EXTENSION_NAME);
  if (says) third.pNext = &ids;
  vkGetPhysicalDeviceFeatures2(vk_physical, &all);
  vk_features = all.features;
  if (!third.dynamicRendering) return false;
  says = says && ids.presentId && waits.presentWait;
  if (!says) third.pNext = NULL;
  float first_in_line = 1;
  VkDeviceQueueCreateInfo one = {
    .sType = VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO,
    .queueFamilyIndex = family, .queueCount = 1,
    .pQueuePriorities = &first_in_line,
  };
  const char *shows[4];
  uint32_t nshows = 0;
  if (window) shows[nshows++] = VK_KHR_SWAPCHAIN_EXTENSION_NAME;
  if (extends(its, nits, "VK_KHR_portability_subset")) {
    shows[nshows++] = "VK_KHR_portability_subset";
  }
  if (says) {
    shows[nshows++] = VK_KHR_PRESENT_ID_EXTENSION_NAME;
    shows[nshows++] = VK_KHR_PRESENT_WAIT_EXTENSION_NAME;
  }
  VkDeviceCreateInfo of = {
    .sType = VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO, .pNext = &all,
    .queueCreateInfoCount = 1, .pQueueCreateInfos = &one,
    .enabledExtensionCount = nshows, .ppEnabledExtensionNames = shows,
  };
  if (vkCreateDevice(vk_physical, &of, NULL, &vk_device) != VK_SUCCESS) {
    return false;
  }
  if (says) {
    wait_for_present = (PFN_vkWaitForPresentKHR)
      vkGetDeviceProcAddr(vk_device, "vkWaitForPresentKHR");
  }
  vkGetDeviceQueue(vk_device, family, 0, &queue);
  VkCommandPoolCreateInfo commands = {
    .sType = VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO,
    .flags = VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT,
    .queueFamilyIndex = family,
  };
  vkCreateCommandPool(vk_device, &commands, NULL, &pool);
  VkDescriptorPoolSize each[] = {
    { VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 16384 },
    { VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER, 4096 },
    { VK_DESCRIPTOR_TYPE_SAMPLED_IMAGE, 8192 },
    { VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, 4096 },
    { VK_DESCRIPTOR_TYPE_SAMPLER, 8192 },
  };
  VkDescriptorPoolCreateInfo bound = {
    .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO,
    .flags = VK_DESCRIPTOR_POOL_CREATE_FREE_DESCRIPTOR_SET_BIT,
    .maxSets = 4096, .poolSizeCount = 5, .pPoolSizes = each,
  };
  vkCreateDescriptorPool(vk_device, &bound, NULL, &sets);
  VkSemaphoreCreateInfo flag = {
    .sType = VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO,
  };
  vkCreateSemaphore(vk_device, &flag, NULL, &acquired);
  vkCreateSemaphore(vk_device, &flag, NULL, &rendered);
  // the frame's format: the one that a page's canvas has, if the
  // window has it
  vk_format = VK_FORMAT_B8G8R8A8_UNORM;
  if (!window) return true;
  VkSurfaceFormatKHR has[64];
  uint32_t nhas = 64;
  vkGetPhysicalDeviceSurfaceFormatsKHR(vk_physical, surface, &nhas, has);
  if (!nhas) return false;
  vk_format = has[0].format;
  space = has[0].colorSpace;
  for (uint32_t k = 0; k < nhas; k++) {
    if (has[k].format == VK_FORMAT_B8G8R8A8_UNORM) {
      vk_format = has[k].format;
      space = has[k].colorSpace;
      break;
    }
  }
  asked_w = w;
  asked_h = h;
  return frames(w, h);
}

// The window is so many pixels now.
void gpu_resize(uint32_t w, uint32_t h) {
  if (!w || !h) return;
  asked_w = w;
  asked_h = h;
  if (w != width || h != height) frames(w, h);
}

// How many words the biggest buffer is that a shader may have.
uint32_t gpu_most_words(void) {
  uint64_t words = vk_limits.maxStorageBufferRange / 4;
  return words > 0x7fffffff ? 0x7fffffff : (uint32_t)words;
}

// ---- layers

static Layer *layers[4];

#define HELD (VK_BUFFER_USAGE_STORAGE_BUFFER_BIT \
              | VK_BUFFER_USAGE_TRANSFER_DST_BIT)

Layer *gpu_layer(const char *name) {
  int k = 0;
  for (; k < 4 && layers[k]; k++) {
    if (!strcmp(layers[k]->name, name)) return layers[k];
  }
  if (k == 4) return layers[0];
  Layer *of = calloc(1, sizeof *of);
  snprintf(of->name, sizeof of->name, "%s", name);
  vk_buffer(&of->screen, 16, HELD);
  vk_buffer(&of->atlas, (uint64_t)ATLAS_SIZE * ATLAS_SIZE, HELD);
  layers[k] = of;
  return of;
}

// A buffer or a texture of a layer's, by its number; one that is not
// there yet has neither.
Own *vk_own(Layer *of, uint32_t id) {
  if (id >= of->nowns) {
    uint32_t more = id + 64;
    of->owns = realloc(of->owns, more * sizeof(Own));
    memset(of->owns + of->nowns, 0, (more - of->nowns) * sizeof(Own));
    of->nowns = more;
  }
  return &of->owns[id];
}

static void unbound(Shader *by) {
  if (by->bound) vkFreeDescriptorSets(vk_device, sets, 1, &by->bound);
  by->bound = VK_NULL_HANDLE;
  for (int k = 0; k < by->nviews; k++) {
    vkDestroyImageView(vk_device, by->views[k], NULL);
  }
  by->nviews = 0;
}

// A layer's shaders are bound again when next they draw: what they go
// to is another buffer, or another texture.
void vk_unbound(Layer *of) {
  for (int s = 0; s < SHADERS; s++) unbound(&of->shaders[s]);
}

// Has a buffer of a layer's be of at least `bytes`.
static void grown(Layer *of, Buffer *buffer, uint64_t bytes) {
  if (buffer->buffer && buffer->size >= bytes) return;
  vk_buffer_gone(buffer);
  vk_unbound(of);
  uint64_t size = 4096;
  while (size < bytes) size *= 2;
  vk_buffer(buffer, size, HELD);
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

static VkStencilOpState stencil_of(char words[][48], int n) {
  VkStencilOpState face = { 0 };
  face.compareOp = among(words[2], COMPARES, VK_COMPARE_OP_ALWAYS);
  face.passOp = n > 3 ? among(words[3], STENCILS, 0) : VK_STENCIL_OP_KEEP;
  face.failOp = n > 4 ? among(words[4], STENCILS, 0) : VK_STENCIL_OP_KEEP;
  face.depthFailOp = n > 5 ? among(words[5], STENCILS, 0)
    : VK_STENCIL_OP_KEEP;
  return face;
}

// Reads what a shader says to its host, the lines of its text that
// begin "//! " (gpu-webgpu.c says each, as host/js/ggg.js does).
static void said_of(Shader *by, const char *text, size_t length) {
  Said *said = &by->said;
  said->corners = 6;
  said->topology = VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST;
  said->blends = true;
  said->colorOp = said->alphaOp = VK_BLEND_OP_ADD;
  said->colorSrc = said->alphaSrc = VK_BLEND_FACTOR_ONE;
  said->colorDst = said->alphaDst = VK_BLEND_FACTOR_ONE_MINUS_SRC_ALPHA;
  said->cull = VK_CULL_MODE_NONE;
  said->front = VK_FRONT_FACE_COUNTER_CLOCKWISE;
  said->write = 15;
  said->targets = 1;
  by->group[0] = 8;
  by->group[1] = 8;
  by->group[2] = 1;
  const char *end = text + length;
  // the attributes first: a buffer's parts are placed by them
  for (int round = 0; round < 2; round++) {
    for (const char *line = text; line < end;) {
      const char *next = memchr(line, '\n', end - line);
      if (!next) next = end;
      char w[40][48];
      int n = end - line < 4 || strncmp(line, "//! ", 4) ? 0
        : said_words(line, next, w, 40);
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
          // one that is uniform is bound as so many words, and no more
          if (n > 5 && !strcmp(w[4], "uniform")) {
            m->size = (uint64_t)((atoi(w[5]) + 3) / 4) * 16;
          }
        } else if (w[0][0] == 't') {
          snprintf(m->view, sizeof m->view, "%s", n > 3 ? w[3] : "2d");
          m->storage = n > 4 && !strcmp(w[4], "storage");
        } else {
          m->sampler = true;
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
        said->topology = !strcmp(w[2], "strip")
          ? VK_PRIMITIVE_TOPOLOGY_TRIANGLE_STRIP
          : !strcmp(w[2], "lines") ? VK_PRIMITIVE_TOPOLOGY_LINE_LIST
          : !strcmp(w[2], "line-strip") ? VK_PRIMITIVE_TOPOLOGY_LINE_STRIP
          : !strcmp(w[2], "points") ? VK_PRIMITIVE_TOPOLOGY_POINT_LIST
          : VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST;
      } else if (!strcmp(word, "cull") && n > 2) {
        said->cull = !strcmp(w[2], "back") ? VK_CULL_MODE_BACK_BIT
          : !strcmp(w[2], "front") ? VK_CULL_MODE_FRONT_BIT
          : VK_CULL_MODE_NONE;
      } else if (!strcmp(word, "front") && n > 2) {
        said->front = !strcmp(w[2], "cw") ? VK_FRONT_FACE_CLOCKWISE
          : VK_FRONT_FACE_COUNTER_CLOCKWISE;
      } else if (!strcmp(word, "depth") && n > 2) {
        said->depth = true;
        said->depthCompare = among(w[2], COMPARES, VK_COMPARE_OP_ALWAYS);
        said->depthWrite = !(n > 3 && !strcmp(w[3], "keep"));
      } else if (!strcmp(word, "blend") && n > 2) {
        said->blends = strcmp(w[2], "none") != 0;
        if (said->blends && n > 4) {
          char (*alpha)[48] = n > 7 ? w + 5 : w + 2;
          said->colorOp = among(w[2], BLENDS, VK_BLEND_OP_ADD);
          said->colorSrc = among(w[3], FACTORS, VK_BLEND_FACTOR_ONE);
          said->colorDst = among(w[4], FACTORS, VK_BLEND_FACTOR_ZERO);
          said->alphaOp = among(alpha[0], BLENDS, VK_BLEND_OP_ADD);
          said->alphaSrc = among(alpha[1], FACTORS, VK_BLEND_FACTOR_ONE);
          said->alphaDst = among(alpha[2], FACTORS, VK_BLEND_FACTOR_ZERO);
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
        said->write = 0;
        if (strcmp(w[2], "none")) {
          for (const char *c = w[2]; *c; c++) {
            said->write |= *c == 'r' ? 1 : *c == 'g' ? 2 : *c == 'b' ? 4
              : *c == 'a' ? 8 : 0;
          }
        }
      } else if ((!strcmp(word, "vertices") || !strcmp(word, "instances"))
                 && n > 3 && said->nbuffers < 4) {
        Corners *from = &said->buffers[said->nbuffers++];
        memset(from, 0, sizeof *from);
        snprintf(from->name, sizeof from->name, "%s", w[2]);
        from->stride = strtoul(w[3], NULL, 10);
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
          from->attributes[from->count].at = said->attributes[which].at;
          from->attributes[from->count].format =
            VK_FORMAT_R32G32B32A32_SFLOAT;
          for (int f = 0; KEPT[f].name; f++) {
            if (!strcmp(KEPT[f].name, w[k + 1])) {
              from->attributes[from->count].format = KEPT[f].format;
            }
          }
          from->attributes[from->count++].offset = strtoul(w[k + 2], NULL, 10);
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

// Returns a shader's pipeline for what it is drawn on: the formats of
// the colors, the depth's or none, and the samples of a pixel.
VkPipeline vk_pipeline(Shader *by, const VkFormat *formats, uint32_t nformats,
                       VkFormat depth, uint32_t samples) {
  char key[200];
  int at = snprintf(key, sizeof key, "%u/%u/", (unsigned)depth, samples);
  for (uint32_t k = 0; k < nformats; k++) {
    at += snprintf(key + at, sizeof key - at, "%u ", (unsigned)formats[k]);
  }
  for (int p = 0; p < by->npipes; p++) {
    if (!strcmp(by->pipes[p].key, key)) return by->pipes[p].pipeline;
  }
  if (by->npipes == 8) {
    gpu_fail("a shader is drawn with on more than %s kinds of thing", "8");
    return VK_NULL_HANDLE;
  }
  const Said *said = &by->said;
  VkPipelineShaderStageCreateInfo stages[2] = {
    { .sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO,
      .stage = VK_SHADER_STAGE_VERTEX_BIT, .module = by->stages[0],
      .pName = "vs" },
    { .sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO,
      .stage = VK_SHADER_STAGE_FRAGMENT_BIT, .module = by->stages[1],
      .pName = "fs" },
  };
  VkVertexInputBindingDescription rows[4];
  VkVertexInputAttributeDescription parts[64];
  uint32_t nparts = 0;
  for (int k = 0; k < said->nbuffers; k++) {
    rows[k].binding = k;
    rows[k].stride = said->buffers[k].stride;
    rows[k].inputRate = said->buffers[k].instances
      ? VK_VERTEX_INPUT_RATE_INSTANCE : VK_VERTEX_INPUT_RATE_VERTEX;
    for (uint32_t a = 0; a < said->buffers[k].count; a++) {
      parts[nparts].location = said->buffers[k].attributes[a].at;
      parts[nparts].binding = k;
      parts[nparts].format = said->buffers[k].attributes[a].format;
      parts[nparts++].offset = said->buffers[k].attributes[a].offset;
    }
  }
  VkPipelineVertexInputStateCreateInfo corners = {
    .sType = VK_STRUCTURE_TYPE_PIPELINE_VERTEX_INPUT_STATE_CREATE_INFO,
    .vertexBindingDescriptionCount = said->nbuffers,
    .pVertexBindingDescriptions = rows,
    .vertexAttributeDescriptionCount = nparts,
    .pVertexAttributeDescriptions = parts,
  };
  VkPipelineInputAssemblyStateCreateInfo shape = {
    .sType = VK_STRUCTURE_TYPE_PIPELINE_INPUT_ASSEMBLY_STATE_CREATE_INFO,
    .topology = said->topology,
  };
  VkPipelineViewportStateCreateInfo view = {
    .sType = VK_STRUCTURE_TYPE_PIPELINE_VIEWPORT_STATE_CREATE_INFO,
    .viewportCount = 1, .scissorCount = 1,
  };
  VkPipelineRasterizationStateCreateInfo filled = {
    .sType = VK_STRUCTURE_TYPE_PIPELINE_RASTERIZATION_STATE_CREATE_INFO,
    // where the GPU has it: what is nearer or farther than it draws is
    // drawn at its nearest and farthest, and not cut
    .depthClampEnable = said->unclipped && vk_features.depthClamp,
    .polygonMode = VK_POLYGON_MODE_FILL, .cullMode = said->cull,
    .frontFace = said->front, .depthBiasEnable = said->biased,
    .depthBiasConstantFactor = said->bias[0],
    .depthBiasSlopeFactor = said->bias[1], .depthBiasClamp = said->bias[2],
    .lineWidth = 1,
  };
  VkPipelineMultisampleStateCreateInfo sampled = {
    .sType = VK_STRUCTURE_TYPE_PIPELINE_MULTISAMPLE_STATE_CREATE_INFO,
    .rasterizationSamples = samples,
    // of a pixel's samples, and so with one, none, as WebGPU has it
    .alphaToCoverageEnable = said->coverage && samples > 1,
  };
  VkImageAspectFlags has = depth ? vk_aspects(depth) : 0;
  VkStencilOpState keep = {
    VK_STENCIL_OP_KEEP, VK_STENCIL_OP_KEEP, VK_STENCIL_OP_KEEP,
    VK_COMPARE_OP_ALWAYS, 0xff, 0xff, 0,
  };
  VkStencilOpState front = keep, back = keep;
  bool stenciled = said->stencil && (has & VK_IMAGE_ASPECT_STENCIL_BIT);
  if (stenciled) {
    front = said->stencilFront;
    back = said->stencilBackSaid ? said->stencilBack : said->stencilFront;
    front.compareMask = back.compareMask = said->masked ? said->masks[0]
      : 0xffffffff;
    front.writeMask = back.writeMask = said->masked ? said->masks[1]
      : 0xffffffff;
  }
  bool deep = said->depth && (has & VK_IMAGE_ASPECT_DEPTH_BIT);
  VkPipelineDepthStencilStateCreateInfo held = {
    .sType = VK_STRUCTURE_TYPE_PIPELINE_DEPTH_STENCIL_STATE_CREATE_INFO,
    .depthTestEnable = deep, .depthWriteEnable = deep && said->depthWrite,
    .depthCompareOp = deep ? said->depthCompare : VK_COMPARE_OP_ALWAYS,
    .stencilTestEnable = stenciled, .front = front, .back = back,
    .maxDepthBounds = 1,
  };
  VkPipelineColorBlendAttachmentState put[8];
  for (uint32_t k = 0; k < nformats && k < 8; k++) {
    memset(&put[k], 0, sizeof put[k]);
    // whole numbers are put where they are drawn as they are
    put[k].blendEnable = said->blends
      && !ends_with(format_name(formats[k]), "int");
    put[k].colorBlendOp = said->colorOp;
    put[k].srcColorBlendFactor = said->colorSrc;
    put[k].dstColorBlendFactor = said->colorDst;
    put[k].alphaBlendOp = said->alphaOp;
    put[k].srcAlphaBlendFactor = said->alphaSrc;
    put[k].dstAlphaBlendFactor = said->alphaDst;
    put[k].colorWriteMask = said->write;
  }
  VkPipelineColorBlendStateCreateInfo blended = {
    .sType = VK_STRUCTURE_TYPE_PIPELINE_COLOR_BLEND_STATE_CREATE_INFO,
    .attachmentCount = nformats, .pAttachments = put,
  };
  VkDynamicState moving[] = {
    VK_DYNAMIC_STATE_VIEWPORT, VK_DYNAMIC_STATE_SCISSOR,
    VK_DYNAMIC_STATE_STENCIL_REFERENCE, VK_DYNAMIC_STATE_BLEND_CONSTANTS,
  };
  VkPipelineDynamicStateCreateInfo dynamic = {
    .sType = VK_STRUCTURE_TYPE_PIPELINE_DYNAMIC_STATE_CREATE_INFO,
    .dynamicStateCount = 4, .pDynamicStates = moving,
  };
  VkPipelineRenderingCreateInfo on = {
    .sType = VK_STRUCTURE_TYPE_PIPELINE_RENDERING_CREATE_INFO,
    .colorAttachmentCount = nformats, .pColorAttachmentFormats = formats,
    .depthAttachmentFormat = has & VK_IMAGE_ASPECT_DEPTH_BIT ? depth
      : VK_FORMAT_UNDEFINED,
    .stencilAttachmentFormat = has & VK_IMAGE_ASPECT_STENCIL_BIT ? depth
      : VK_FORMAT_UNDEFINED,
  };
  VkGraphicsPipelineCreateInfo of = {
    .sType = VK_STRUCTURE_TYPE_GRAPHICS_PIPELINE_CREATE_INFO, .pNext = &on,
    // with no color to draw on, no pixel is colored: the depths are the
    // corners' own
    .stageCount = nformats && by->stages[1] ? 2 : 1, .pStages = stages,
    .pVertexInputState = &corners, .pInputAssemblyState = &shape,
    .pViewportState = &view, .pRasterizationState = &filled,
    .pMultisampleState = &sampled, .pDepthStencilState = &held,
    .pColorBlendState = &blended, .pDynamicState = &dynamic,
    .layout = by->layout,
  };
  Pipe *made = &by->pipes[by->npipes];
  memset(made, 0, sizeof *made);
  memcpy(made->key, key, sizeof key);
  if (vkCreateGraphicsPipelines(vk_device, VK_NULL_HANDLE, 1, &of, NULL,
                                &made->pipeline) != VK_SUCCESS) {
    gpu_fail("the GPU made no pipeline of a %s", "shader");
    return VK_NULL_HANDLE;
  }
  by->npipes++;
  return made->pipeline;
}

// How a texture is sampled, from the words that its shader says of it
// (gpu-webgpu.c says which).
VkSampler vk_sampler(const char *words) {
  static struct { char words[80]; VkSampler sampler; } kept[32];
  static int nkept;
  for (int k = 0; k < nkept; k++) {
    if (!strcmp(kept[k].words, words)) return kept[k].sampler;
  }
  char padded[84];
  snprintf(padded, sizeof padded, " %s ", words);
  VkFilter filter = strstr(padded, " nearest ") ? VK_FILTER_NEAREST
    : VK_FILTER_LINEAR;
  VkSamplerAddressMode address = strstr(padded, " repeat ")
    ? VK_SAMPLER_ADDRESS_MODE_REPEAT : strstr(padded, " mirror ")
    ? VK_SAMPLER_ADDRESS_MODE_MIRRORED_REPEAT
    : VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE;
  const char *compare = strstr(padded, " compare=");
  const char *anisotropy = strstr(padded, " anisotropy=");
  char how[32] = "";
  if (compare) sscanf(compare + 9, "%31s", how);
  float most = anisotropy ? strtof(anisotropy + 12, NULL) : 1;
  VkSamplerCreateInfo of = {
    .sType = VK_STRUCTURE_TYPE_SAMPLER_CREATE_INFO, .magFilter = filter,
    .minFilter = filter,
    .mipmapMode = strstr(padded, " mips ") ? VK_SAMPLER_MIPMAP_MODE_LINEAR
      : VK_SAMPLER_MIPMAP_MODE_NEAREST,
    .addressModeU = address, .addressModeV = address, .addressModeW = address,
    .anisotropyEnable = most > 1 && vk_features.samplerAnisotropy,
    .maxAnisotropy = most, .compareEnable = compare != NULL,
    .compareOp = among(how, COMPARES, VK_COMPARE_OP_ALWAYS),
    .maxLod = VK_LOD_CLAMP_NONE,
  };
  VkSampler made = VK_NULL_HANDLE;
  vkCreateSampler(vk_device, &of, NULL, &made);
  if (nkept < 32) {
    snprintf(kept[nkept].words, sizeof kept[0].words, "%s", words);
    kept[nkept++].sampler = made;
  }
  return made;
}

// What a layer's module has bound by a name, if anything.
static bool given_of(Layer *of, const char *name, Buffer **buffer,
                     Own **own) {
  for (int k = 0; k < of->nbound; k++) {
    if (strcmp(of->bound[k].name, name)) continue;
    Own *has = vk_own(of, of->bound[k].id);
    if (!has->buffer.buffer && !has->image) return false;
    *own = has;
    if (has->buffer.buffer) *buffer = &has->buffer;
    return true;
  }
  return false;
}

// A memory of a layer's, by the name a shader asks by: a buffer of the
// host's or one of the module's own.
static bool memory_of(Layer *of, const char *name, Buffer **buffer,
                      Own **own) {
  *buffer = NULL;
  *own = NULL;
  if (of->ownFirst && given_of(of, name, buffer, own)) return true;
  if (!strcmp(name, "screen")) *buffer = &of->screen;
  else if (!strcmp(name, "atlas")) *buffer = &of->atlas;
  else if (!strcmp(name, "records")) *buffer = &of->records;
  else if (!strcmp(name, "extras")) *buffer = &of->extras;
  if (*buffer) return (*buffer)->buffer != VK_NULL_HANDLE;
  return given_of(of, name, buffer, own);
}

static VkImageViewType view_named(const char *as) {
  return !strcmp(as, "2d-array") ? VK_IMAGE_VIEW_TYPE_2D_ARRAY
    : !strcmp(as, "cube") ? VK_IMAGE_VIEW_TYPE_CUBE
    : !strcmp(as, "cube-array") ? VK_IMAGE_VIEW_TYPE_CUBE_ARRAY
    : !strcmp(as, "3d") ? VK_IMAGE_VIEW_TYPE_3D
    : !strcmp(as, "1d") ? VK_IMAGE_VIEW_TYPE_1D : VK_IMAGE_VIEW_TYPE_2D;
}

// Returns the memories that a shader of a layer goes to, each where the
// shader has it bound: a buffer of the host's or of the module's, by
// its name.
VkDescriptorSet vk_bound(Layer *of, Shader *by) {
  if (by->bound) return by->bound;
  VkDescriptorSetAllocateInfo as = {
    .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO,
    .descriptorPool = sets, .descriptorSetCount = 1,
    .pSetLayouts = &by->bindings,
  };
  if (vkAllocateDescriptorSets(vk_device, &as, &by->bound) != VK_SUCCESS) {
    gpu_fail("the GPU has no room to bind a %s", "shader");
    return VK_NULL_HANDLE;
  }
  VkWriteDescriptorSet writes[SHADER_MEMORIES];
  VkDescriptorBufferInfo buffers[SHADER_MEMORIES];
  VkDescriptorImageInfo images[SHADER_MEMORIES];
  for (int k = 0; k < by->nmemories; k++) {
    const Memory *m = &by->memories[k];
    VkWriteDescriptorSet *write = &writes[k];
    memset(write, 0, sizeof *write);
    write->sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET;
    write->dstSet = by->bound;
    write->dstBinding = m->binding;
    write->descriptorCount = 1;
    memset(&images[k], 0, sizeof images[k]);
    if (m->sampler) {
      write->descriptorType = VK_DESCRIPTOR_TYPE_SAMPLER;
      images[k].sampler = vk_sampler(m->words);
      write->pImageInfo = &images[k];
      continue;
    }
    Buffer *buffer = NULL;
    Own *own = NULL;
    // a run's four numbers and its grid's size are the shader's own
    if (by->computes && !strcmp(m->name, "with")) buffer = &by->with;
    else if (by->computes && !strcmp(m->name, "grid")) buffer = &by->grid;
    else if (!memory_of(of, m->name, &buffer, &own)) {
      gpu_fail("a shader asks for the memory %s, which nothing has given it",
               m->name);
      break;
    }
    if (m->view[0]) {
      if (!own || !own->image) {
        gpu_fail("%s is a texture to a shader, and is given a buffer",
                 m->name);
        break;
      }
      // one that shaders write is one level of it, the first; a depth
      // is sampled as its depths
      VkImageAspectFlags aspects = vk_aspects(own->format);
      if (aspects & VK_IMAGE_ASPECT_DEPTH_BIT) {
        aspects = VK_IMAGE_ASPECT_DEPTH_BIT;
      }
      VkImageViewType as_view = view_named(m->view);
      bool flat = as_view == VK_IMAGE_VIEW_TYPE_2D
        || as_view == VK_IMAGE_VIEW_TYPE_1D
        || as_view == VK_IMAGE_VIEW_TYPE_3D;
      VkImageView view = vk_view(
        own->image, own->format, as_view, 0, m->storage ? 1 : own->levels, 0,
        flat ? 1 : as_view == VK_IMAGE_VIEW_TYPE_CUBE ? 6 : own->deep,
        aspects);
      by->views[by->nviews++] = view;
      images[k].imageView = view;
      images[k].imageLayout = VK_IMAGE_LAYOUT_GENERAL;
      write->descriptorType = m->storage ? VK_DESCRIPTOR_TYPE_STORAGE_IMAGE
        : VK_DESCRIPTOR_TYPE_SAMPLED_IMAGE;
      write->pImageInfo = &images[k];
      continue;
    }
    if (!buffer || !buffer->buffer) {
      gpu_fail("%s is a buffer to a shader, and is given a texture", m->name);
      break;
    }
    buffers[k].buffer = buffer->buffer;
    buffers[k].offset = 0;
    buffers[k].range = m->size && m->size <= buffer->size ? m->size
      : VK_WHOLE_SIZE;
    write->descriptorType = m->size ? VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER
      : VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
    write->pBufferInfo = &buffers[k];
  }
  if (failed[0]) {
    unbound(by);
    return VK_NULL_HANDLE;
  }
  vkUpdateDescriptorSets(vk_device, by->nmemories, writes, 0, NULL);
  return by->bound;
}

static void forgotten(Shader *by);

// A layer's shader of a number is `fresh` from here on, in place of
// `was`, which is forgotten.
static void took(Shader *was, Shader *fresh) {
  if (was->there && was->computes && fresh->computes) {
    fresh->with = was->with;
    fresh->grid = was->grid;
    memset(&was->with, 0, sizeof was->with);
    memset(&was->grid, 0, sizeof was->grid);
  }
  if (was->there) {
    forgotten(was);
    vk_buffer_gone(&was->with);
    vk_buffer_gone(&was->grid);
  }
  *was = *fresh;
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
void vk_take_over(Layer *of) {
  for (unsigned at = 0; at < SHADERS; at++) {
    if (!of->waiting[at]) continue;
    took(&of->shaders[at], of->waiting[at]);
    free(of->waiting[at]);
    of->waiting[at] = NULL;
  }
}

static void forgotten(Shader *by) {
  unbound(by);
  for (int p = 0; p < by->npipes; p++) {
    vkDestroyPipeline(vk_device, by->pipes[p].pipeline, NULL);
  }
  if (by->compute) vkDestroyPipeline(vk_device, by->compute, NULL);
  if (by->layout) vkDestroyPipelineLayout(vk_device, by->layout, NULL);
  if (by->bindings) {
    vkDestroyDescriptorSetLayout(vk_device, by->bindings, NULL);
  }
  // two stages may be in one module
  for (int k = 0; k < 3; k++) {
    if (by->stages[k] && !(k > 0 && by->stages[k] == by->stages[k - 1])) {
      vkDestroyShaderModule(vk_device, by->stages[k], NULL);
    }
  }
}

// Whether the GPU has what a shader says it needs, by the name that
// WebGPU has for it. What is a matter of the language alone was seen to
// as the shader was made SPIR-V.
static bool has(const char *need) {
  if (strchr(need, '_')) return true;
  if (!strcmp(need, "timestamp-query")) {
    return vk_limits.timestampComputeAndGraphics;
  }
  if (!strcmp(need, "depth-clip-control")) return vk_features.depthClamp;
  if (!strcmp(need, "dual-source-blending")) return vk_features.dualSrcBlend;
  if (!strcmp(need, "clip-distances")) return vk_features.shaderClipDistance;
  if (!strcmp(need, "texture-compression-bc")) {
    return vk_features.textureCompressionBC;
  }
  if (!strcmp(need, "indirect-first-instance")) {
    return vk_features.drawIndirectFirstInstance;
  }
  // a GPU that Vulkan 1.3 runs on has these
  return !strcmp(need, "subgroups") || !strcmp(need, "float32-filterable")
    || !strcmp(need, "depth32float-stencil8")
    || !strcmp(need, "rg11b10ufloat-renderable")
    || !strcmp(need, "bgra8unorm-storage")
    || !strcmp(need, "float32-blendable");
}

static uint32_t word_at(const char *bytes) {
  uint32_t value;
  memcpy(&value, bytes, 4);
  return value;
}

// Gives a layer shaders, as the compiler wrote them (schwa/spirv.schwa),
// or as tools/spirv.mjs made them of the compiler's WGSL: one after
// another, each the lines that say something to its host, the first
// its number, its name and what it does, and then its stages in
// SPIR-V. A stage of no bytes is in the module of the stage before it:
// a vertex function and a fragment function may be in one. The layer's
// other shaders are left as they are. One that draws, taken in place
// of one that draws, waits until the module draws anew, a frame or a
// pass of the layer's (vk_take_over): the frame that the layer has
// until then was made for the one there was, and is drawn by it again
// as often as the screen is, while the new one may ask for a memory
// that the module binds only as it draws anew.
void gpu_shaders(const char *layer, const char *bytes, size_t length) {
  Layer *of = gpu_layer(layer);
  if (length > 4 && !strncmp(bytes, "//! ", 4)) {
    fprintf(stderr, "ggg: a shader of %s is given as text, and this host "
            "takes one in SPIR-V\n", layer);
    gpu_refused++;
    return;
  }
  size_t at = 0;
  while (at + 8 <= length) {
    uint32_t much = word_at(bytes + at);
    const char *text = bytes + at + 4;
    at += 4 + much;
    if (at + 4 > length) break;
    uint32_t stages = word_at(bytes + at);
    at += 4;
    unsigned number = 0;
    char called[80] = "", does[40] = "";
    char first[200];
    snprintf(first, sizeof first, "%.*s", much < 199 ? (int)much : 199, text);
    bool head = sscanf(first, "//! shader %u %79s %39s", &number, called,
                       does) == 3 && number < SHADERS;
    Shader fresh;
    memset(&fresh, 0, sizeof fresh);
    fresh.there = true;
    fresh.computes = strcmp(does, "draws") != 0;
    if (head) said_of(&fresh, text, much);
    bool taken = head;
    int before = -1;
    for (uint32_t s = 0; s < stages && at + 8 <= length; s++) {
      uint32_t which = word_at(bytes + at), size = word_at(bytes + at + 4);
      at += 8;
      if (at + size > length) break;
      if (size == 0) {
        if (!head || which > 2 || before < 0) taken = false;
        else fresh.stages[which] = fresh.stages[before];
        continue;
      }
      // its words, where words may be
      uint32_t *code = malloc(size ? size : 4);
      memcpy(code, bytes + at, size);
      at += size;
      VkShaderModuleCreateInfo as = {
        .sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO,
        .codeSize = size, .pCode = code,
      };
      if (!head || which > 2 || vkCreateShaderModule(
            vk_device, &as, NULL, &fresh.stages[which]) != VK_SUCCESS) {
        taken = false;
      } else {
        before = (int)which;
      }
      free(code);
    }
    if (!head) continue;
    // what it needs of the GPU that not every GPU has
    char lacks[160] = "";
    for (const char *line = text; line < text + much;) {
      const char *stop = memchr(line, '\n', text + much - line);
      if (!stop) stop = text + much;
      char need[80], row[120];
      snprintf(row, sizeof row, "%.*s", (int)(stop - line < 119 ? stop - line
                                              : 119), line);
      if (sscanf(row, "//! needs %79s", need) == 1 && !has(need)) {
        snprintf(lacks + strlen(lacks), sizeof lacks - strlen(lacks), "%s%s",
                 lacks[0] ? ", " : "", need);
      }
      line = stop + 1;
    }
    Shader *was = &of->shaders[number];
    gpu_made++;
    if (lacks[0]) {
      fprintf(stderr, "ggg: the shader %s of %s needs %s, which this GPU "
              "has none of\n", called, layer, lacks);
      gpu_made--;
      taken = false;
    }
    if (taken) {
      // where each memory is bound, and what it is bound as
      VkDescriptorSetLayoutBinding places[SHADER_MEMORIES];
      for (int k = 0; k < fresh.nmemories; k++) {
        const Memory *m = &fresh.memories[k];
        memset(&places[k], 0, sizeof places[k]);
        places[k].binding = m->binding;
        places[k].descriptorCount = 1;
        places[k].stageFlags = STAGES;
        places[k].descriptorType = m->sampler ? VK_DESCRIPTOR_TYPE_SAMPLER
          : m->view[0] ? (m->storage ? VK_DESCRIPTOR_TYPE_STORAGE_IMAGE
                          : VK_DESCRIPTOR_TYPE_SAMPLED_IMAGE)
          : m->size ? VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER
          : VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
      }
      VkDescriptorSetLayoutCreateInfo bound = {
        .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO,
        .bindingCount = fresh.nmemories, .pBindings = places,
      };
      vkCreateDescriptorSetLayout(vk_device, &bound, NULL, &fresh.bindings);
      VkPipelineLayoutCreateInfo laid = {
        .sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO,
        .setLayoutCount = 1, .pSetLayouts = &fresh.bindings,
      };
      vkCreatePipelineLayout(vk_device, &laid, NULL, &fresh.layout);
      if (fresh.computes) {
        VkComputePipelineCreateInfo runs = {
          .sType = VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO,
          .stage = {
            .sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO,
            .stage = VK_SHADER_STAGE_COMPUTE_BIT, .module = fresh.stages[2],
            .pName = "cs",
          },
          .layout = fresh.layout,
        };
        taken = fresh.stages[2] && vkCreateComputePipelines(
          vk_device, VK_NULL_HANDLE, 1, &runs, NULL, &fresh.compute)
          == VK_SUCCESS;
      } else if (fresh.said.targets == 1) {
        taken = vk_pipeline(&fresh, &vk_format, 1, VK_FORMAT_UNDEFINED, 1)
          != VK_NULL_HANDLE;
        failed[0] = 0;
      }
    }
    if (!taken) {
      gpu_refused++;
      bool kept = was->there && !was->broken;
      if (!lacks[0]) {
        fprintf(stderr, "ggg: the shader %s of %s is %s\n", called, layer,
                kept ? "kept as it was" : "not used");
      }
      forgotten(&fresh);
      if (!kept) {
        was->there = was->broken = true;
        was->computes = fresh.computes;
      }
      continue;
    }
    Shader **waits = &of->waiting[number];
    if (was->there && !was->broken && !was->computes && !fresh.computes
        && (*waits || (*waits = calloc(1, sizeof fresh)))) {
      if ((*waits)->there) forgotten(*waits);
      **waits = fresh;
      continue;
    }
    unwaited(of, number);
    took(was, &fresh);
  }
}

// Draws what one draw says, in a pass that has its shader's pipeline
// and bindings set: so many things of so many corners, numbered by a
// buffer's words or from 0; or as many as a buffer says.
void vk_drawn(VkCommandBuffer commands, Layer *of, Shader *own,
              const Draw *d) {
  for (int slot = 0; slot < own->said.nbuffers; slot++) {
    Buffer *from;
    Own *has_it;
    if (!memory_of(of, own->said.buffers[slot].name, &from, &has_it)
        || !from) {
      gpu_fail("a shader reads its corners from %s, which nothing has given "
               "it a buffer for", own->said.buffers[slot].name);
      return;
    }
    VkDeviceSize none = 0;
    vkCmdBindVertexBuffers(commands, slot, 1, &from->buffer, &none);
  }
  VkBuffer indices = d->indices ? vk_own(of, d->indices)->buffer.buffer
    : VK_NULL_HANDLE;
  if (indices) {
    vkCmdBindIndexBuffer(commands, indices, 0, VK_INDEX_TYPE_UINT32);
  }
  if (d->counts) {
    VkBuffer counts = vk_own(of, d->counts)->buffer.buffer;
    if (!counts) return;
    if (indices) {
      vkCmdDrawIndexedIndirect(commands, counts, (uint64_t)d->at * 4, 1, 20);
    } else {
      vkCmdDrawIndirect(commands, counts, (uint64_t)d->at * 4, 1, 16);
    }
  } else if (indices) {
    vkCmdDrawIndexed(commands, d->corners, d->count, d->from, 0, d->first);
  } else {
    vkCmdDraw(commands, d->hasCorners ? d->corners : own->said.corners,
              d->count, 0, d->first);
  }
}

// ---- a frame

// What the frame is drawn on besides the screen, if its app said: a
// texture with several samples to a pixel, which are made one on the
// screen, and a depth for each pixel. As big as the screen is.
static struct {
  uint32_t w, h, samples;
  bool depth;
  VkImage several, depths;
  VkDeviceMemory several_in, depths_in;
  VkImageView several_as, depths_as;
} beside;

#define FRAME_DEPTH VK_FORMAT_D32_SFLOAT

static bool attachment(uint32_t w, uint32_t h, VkFormat kind, uint32_t samples,
                       VkImageUsageFlags usage, VkImage *image,
                       VkDeviceMemory *memory, VkImageView *view) {
  VkImageCreateInfo of = {
    .sType = VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO,
    .imageType = VK_IMAGE_TYPE_2D, .format = kind, .extent = { w, h, 1 },
    .mipLevels = 1, .arrayLayers = 1, .samples = samples,
    .tiling = VK_IMAGE_TILING_OPTIMAL, .usage = usage,
    .initialLayout = VK_IMAGE_LAYOUT_UNDEFINED,
  };
  const char *why;
  if (!vk_image(&of, image, memory, &why)) return false;
  *view = vk_view(*image, kind, VK_IMAGE_VIEW_TYPE_2D, 0, 1, 0, 1,
                  vk_aspects(kind));
  return true;
}

static bool beside_of(uint32_t w, uint32_t h) {
  if (beside.w == w && beside.h == h && beside.samples == gpu_framing.samples
      && beside.depth == gpu_framing.depth) return true;
  if (beside.several) {
    vkDestroyImageView(vk_device, beside.several_as, NULL);
    vkDestroyImage(vk_device, beside.several, NULL);
    vkFreeMemory(vk_device, beside.several_in, NULL);
  }
  if (beside.depths) {
    vkDestroyImageView(vk_device, beside.depths_as, NULL);
    vkDestroyImage(vk_device, beside.depths, NULL);
    vkFreeMemory(vk_device, beside.depths_in, NULL);
  }
  memset(&beside, 0, sizeof beside);
  beside.w = w;
  beside.h = h;
  beside.samples = gpu_framing.samples;
  beside.depth = gpu_framing.depth;
  if ((beside.samples > 1
       && !attachment(w, h, vk_format, beside.samples,
                      VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT, &beside.several,
                      &beside.several_in, &beside.several_as))
      || (beside.depth
          && !attachment(w, h, FRAME_DEPTH, beside.samples,
                         VK_IMAGE_USAGE_DEPTH_STENCIL_ATTACHMENT_BIT,
                         &beside.depths, &beside.depths_in,
                         &beside.depths_as))) {
    beside.w = 0;               // asked again at the next frame
    gpu_fail("the GPU has no room for a frame's %s", "samples and depths");
    return false;
  }
  return true;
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

// A part of what is drawn on is drawn in, with up as a shader has it:
// the view is turned over, as Vulkan counts down.
void vk_viewed(VkCommandBuffer commands, float x, float y, float w,
               float h) {
  VkViewport view = { x, y + h, w, -h, 0, 1 };
  vkCmdSetViewport(commands, 0, 1, &view);
}

uint64_t gpu_since;
double gpu_took = -1;

// A frame waits for the screen (FIFO), or is shown as it comes: the
// newest at each turn of the screen and none torn, where the surface
// has that way (MAILBOX), and failing that at once (IMMEDIATE), which
// a desktop that puts windows together itself shows whole all the
// same.
bool gpu_waits(bool waits) {
  VkPresentModeKHR to = VK_PRESENT_MODE_FIFO_KHR;
  if (!waits) {
    uint32_t count = 16;
    VkPresentModeKHR ways[16];
    vkGetPhysicalDeviceSurfacePresentModesKHR(vk_physical, surface, &count,
                                              ways);
    for (uint32_t k = 0; k < count; k++) {
      if (ways[k] == VK_PRESENT_MODE_MAILBOX_KHR) to = ways[k];
    }
    for (uint32_t k = 0; k < count && to == VK_PRESENT_MODE_FIFO_KHR; k++) {
      if (ways[k] == VK_PRESENT_MODE_IMMEDIATE_KHR) to = ways[k];
    }
    if (to == VK_PRESENT_MODE_FIFO_KHR) return false;
  }
  if (to != presenting) {
    presenting = to;
    if (swapchain) frames(asked_w, asked_h);
  }
  return true;
}

// Waits until the screen's queue has room for a frame, and takes the
// image that the frame is to be drawn on. The wait is for the screen: a
// window that asks its keys and its mouse after it, and not before,
// has what they did in the frame a turn of the screen sooner.
bool gpu_ready(void) {
  if (!swapchain) return false;
  if (taken) return true;
  VkResult got = vkAcquireNextImageKHR(vk_device, swapchain, UINT64_MAX,
                                       acquired, VK_NULL_HANDLE,
                                       &taken_index);
  if (got != VK_SUCCESS && got != VK_SUBOPTIMAL_KHR) {
    // the window is another size, or was away: the next frame is drawn
    frames(asked_w, asked_h);
    return false;
  }
  taken = true;
  return true;
}

// The driver says when the last frame given to the screen is on it,
// as it is: where a frame is waited for, when the wait ends is when
// the frame was seen.
int gpu_shown(uint32_t frame, uint64_t wait, uint64_t *at) {
  if (!wait_for_present) return -1;
  if (!present_id || frame != present_frame) return 0;
  uint64_t from = SDL_GetTicksNS();
  VkResult got = wait_for_present(vk_device, swapchain, present_id, wait);
  if (got != VK_SUCCESS) return 0;
  uint64_t now = SDL_GetTicksNS();
  // a wait that ended at once was for a frame seen before it
  *at = now - from > 100000 ? now : 0;
  return 1;
}

// The GPU has done all that it was given, for the frame before may read
// what is written over.
void gpu_atlas(Layer *of, const uint8_t *coverage, uint32_t from,
               uint32_t rows) {
  vkQueueWaitIdle(queue);
  memcpy(of->atlas.at + (size_t)from * ATLAS_SIZE, coverage,
         (size_t)rows * ATLAS_SIZE);
}

// Draws a frame: its layers, the first under the rest, over a screen
// cleared to a color. Returns whether it was put on the screen.
bool gpu_sheets(Sheet *sheets, int nsheets, uint32_t clear) {
  if (!swapchain && !frames(asked_w, asked_h)) return false;
  // what the turn has given the GPU so far is done before the frame is
  // drawn: so long it took, from when the turn began. The wait for the
  // screen is not in it: the image was taken before the turn (window.c
  // asks gpu_ready before the keys), or is taken here, after it
  vkQueueWaitIdle(queue);
  double made = (double)(SDL_GetTicksNS() - gpu_since) / 1e6;
  if (!gpu_ready()) return false;
  uint64_t drawing = SDL_GetTicksNS();
  uint32_t index = taken_index;
  uint32_t tw = width, th = height;
  if (!beside_of(tw, th)) return false;
  taken = false;
  VkFormat held = gpu_framing.depth ? FRAME_DEPTH : VK_FORMAT_UNDEFINED;
  // what the layers have that is new goes to the GPU first
  uint32_t count = 0;
  for (int s = 0; s < nsheets; s++) {
    Sheet *f = &sheets[s];
    Layer *of = f->of;
    if (f->coverage) {
      gpu_atlas(of, f->coverage, f->from, f->rows);
    }
    if (f->fresh) {
      vk_take_over(of);
      grown(of, &of->records, (uint64_t)f->count * RECORD_BYTES);
      grown(of, &of->extras, (uint64_t)f->words * 4);
      memcpy(of->records.at, f->records, (size_t)f->count * RECORD_BYTES);
      memcpy(of->extras.at, f->extras, (size_t)f->words * 4);
      of->count = f->count;
      of->shader = f->shader;
      memcpy(of->drawing, of->asked, sizeof of->asked[0] * of->nasked);
      of->ndrawing = of->nasked;
      of->nasked = 0;
    }
  }
  VkCommandBuffer commands = vk_begin();
  moved(commands, shown[index], VK_IMAGE_LAYOUT_UNDEFINED,
        VK_IMAGE_LAYOUT_GENERAL);
  VkRenderingAttachmentInfo color = {
    .sType = VK_STRUCTURE_TYPE_RENDERING_ATTACHMENT_INFO,
    .imageView = beside.several ? beside.several_as : shown_as[index],
    .imageLayout = beside.several ? VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL
      : VK_IMAGE_LAYOUT_GENERAL,
    .resolveMode = beside.several ? VK_RESOLVE_MODE_AVERAGE_BIT
      : VK_RESOLVE_MODE_NONE,
    .resolveImageView = beside.several ? shown_as[index] : VK_NULL_HANDLE,
    .resolveImageLayout = VK_IMAGE_LAYOUT_GENERAL,
    .loadOp = VK_ATTACHMENT_LOAD_OP_CLEAR,
    .storeOp = beside.several ? VK_ATTACHMENT_STORE_OP_DONT_CARE
      : VK_ATTACHMENT_STORE_OP_STORE,
    .clearValue.color.float32 = {
      ((clear >> 16) & 255) / 255.0f, ((clear >> 8) & 255) / 255.0f,
      (clear & 255) / 255.0f, ((clear >> 24) & 255) / 255.0f,
    },
  };
  VkRenderingAttachmentInfo depth = {
    .sType = VK_STRUCTURE_TYPE_RENDERING_ATTACHMENT_INFO,
    .imageView = beside.depths_as,
    .imageLayout = VK_IMAGE_LAYOUT_DEPTH_STENCIL_ATTACHMENT_OPTIMAL,
    .loadOp = VK_ATTACHMENT_LOAD_OP_CLEAR,
    .storeOp = VK_ATTACHMENT_STORE_OP_DONT_CARE,
    .clearValue.depthStencil = { 1, 0 },
  };
  // what is drawn on besides the screen is made fit for that as the
  // frame begins: nothing of it is kept from the frame before
  if (beside.several) {
    moved(commands, beside.several, VK_IMAGE_LAYOUT_UNDEFINED,
          VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL);
  }
  if (beside.depths) {
    VkImageMemoryBarrier as = {
      .sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER,
      .dstAccessMask = VK_ACCESS_MEMORY_READ_BIT | VK_ACCESS_MEMORY_WRITE_BIT,
      .oldLayout = VK_IMAGE_LAYOUT_UNDEFINED,
      .newLayout = VK_IMAGE_LAYOUT_DEPTH_STENCIL_ATTACHMENT_OPTIMAL,
      .srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
      .dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED, .image = beside.depths,
      .subresourceRange = { VK_IMAGE_ASPECT_DEPTH_BIT, 0, 1, 0, 1 },
    };
    vkCmdPipelineBarrier(commands, VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
                         VK_PIPELINE_STAGE_ALL_COMMANDS_BIT, 0, 0, NULL, 0,
                         NULL, 1, &as);
  }
  VkRenderingInfo on = {
    .sType = VK_STRUCTURE_TYPE_RENDERING_INFO,
    .renderArea = { { 0, 0 }, { tw, th } }, .layerCount = 1,
    .colorAttachmentCount = 1, .pColorAttachments = &color,
    .pDepthAttachment = beside.depths ? &depth : NULL,
  };
  vkCmdBeginRendering(commands, &on);
  float none[4] = { 0, 0, 0, 0 };
  vkCmdSetBlendConstants(commands, none);
  vkCmdSetStencilReference(commands, VK_STENCIL_FACE_FRONT_AND_BACK, 0);
  for (int s = 0; s < nsheets; s++) {
    Sheet *f = &sheets[s];
    Layer *of = f->of;
    Shader *by = of->shader < SHADERS ? &of->shaders[of->shader] : NULL;
    if (!by || !by->there || by->computes || by->broken
        || !of->records.buffer) continue;
    // its part of the screen, kept within the screen
    uint32_t x = f->part ? within(f->view[0], tw) : 0;
    uint32_t y = f->part ? within(f->view[1], th) : 0;
    uint32_t w = f->part ? within(f->view[2], tw - x) : tw;
    uint32_t h = f->part ? within(f->view[3], th - y) : th;
    if (w < 1 || h < 1) continue;
    // the shader is told the part's size as its screen's, and where the
    // part's corner is
    float screen[4] = { (float)w, (float)h, (float)x, (float)y };
    memcpy(of->screen.at, screen, sizeof screen);
    count += of->count;
    vk_viewed(commands, x, y, w, h);
    VkRect2D clip = { { x, y }, { w, h } };
    vkCmdSetScissor(commands, 0, 1, &clip);
    // the records in order, and between them what the module draws by
    // shaders of its own, each where it was asked
    uint32_t from = 0;
    for (int k = 0; k <= of->ndrawing; k++) {
      const Draw *d = k < of->ndrawing ? &of->drawing[k] : NULL;
      uint32_t to = d ? (d->after < from ? from
                         : d->after > of->count ? of->count : d->after)
        : of->count;
      if (to > from) {
        VkPipeline with = vk_pipeline(by, &vk_format, 1, held,
                                      gpu_framing.samples);
        VkDescriptorSet group = with ? vk_bound(of, by) : VK_NULL_HANDLE;
        if (group) {
          vkCmdBindPipeline(commands, VK_PIPELINE_BIND_POINT_GRAPHICS, with);
          vkCmdBindDescriptorSets(commands, VK_PIPELINE_BIND_POINT_GRAPHICS,
                                  by->layout, 0, 1, &group, 0, NULL);
          vkCmdDraw(commands, 6, to - from, 0, from);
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
      VkPipeline with = vk_pipeline(own, &vk_format, 1, held,
                                    gpu_framing.samples);
      VkDescriptorSet group = with ? vk_bound(of, own) : VK_NULL_HANDLE;
      if (!group) continue;
      vkCmdBindPipeline(commands, VK_PIPELINE_BIND_POINT_GRAPHICS, with);
      vkCmdBindDescriptorSets(commands, VK_PIPELINE_BIND_POINT_GRAPHICS,
                              own->layout, 0, 1, &group, 0, NULL);
      vk_drawn(commands, of, own, d);
    }
  }
  gpu_frames++;
  gpu_records = count;
  vkCmdEndRendering(commands);
  // the parts of it that were asked for, as textures
  for (int s = 0; s < nsheets; s++) {
    Layer *of = sheets[s].of;
    for (int k = 0; k < of->nkeeps; k++) {
      Own *to = vk_own(of, of->keeps[k].id);
      if (!to->image) continue;
      if (to->format != vk_format || to->samples > 1 || !copies) {
        fprintf(stderr, "ggg: a part of the frame is kept in a texture of "
                "the format \"screen\", of one sample to a pixel\n");
        continue;
      }
      uint32_t w = to->w < tw ? to->w : tw, h = to->h < th ? to->h : th;
      int32_t x = of->keeps[k].x, y = of->keeps[k].y;
      VkImageCopy part = {
        .srcSubresource = { VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1 },
        .srcOffset = {
          x < 0 ? 0 : (uint32_t)x > tw - w ? (int32_t)(tw - w) : x,
          y < 0 ? 0 : (uint32_t)y > th - h ? (int32_t)(th - h) : y, 0,
        },
        .dstSubresource = { VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1 },
        .extent = { w, h, 1 },
      };
      vkCmdCopyImage(commands, shown[index], VK_IMAGE_LAYOUT_GENERAL,
                     to->image, VK_IMAGE_LAYOUT_GENERAL, 1, &part);
    }
    of->nkeeps = 0;
  }
  Buffer back = { 0 };
  bool reads = reader && copies
    && vk_buffer(&back, (uint64_t)tw * th * 4,
                 VK_BUFFER_USAGE_TRANSFER_DST_BIT);
  if (reads) {
    VkBufferImageCopy all = {
      .imageSubresource = { VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1 },
      .imageExtent = { tw, th, 1 },
    };
    vkCmdCopyImageToBuffer(commands, shown[index], VK_IMAGE_LAYOUT_GENERAL,
                           back.buffer, 1, &all);
  }
  moved(commands, shown[index], VK_IMAGE_LAYOUT_GENERAL,
        VK_IMAGE_LAYOUT_PRESENT_SRC_KHR);
  vkEndCommandBuffer(commands);
  VkPipelineStageFlags when = VK_PIPELINE_STAGE_ALL_COMMANDS_BIT;
  VkSubmitInfo as = {
    .sType = VK_STRUCTURE_TYPE_SUBMIT_INFO, .waitSemaphoreCount = 1,
    .pWaitSemaphores = &acquired, .pWaitDstStageMask = &when,
    .commandBufferCount = 1, .pCommandBuffers = &commands,
    .signalSemaphoreCount = 1, .pSignalSemaphores = &rendered,
  };
  vkQueueSubmit(queue, 1, &as, VK_NULL_HANDLE);
  // the GPU does what the frame gave it before the frame is shown: so
  // long the frame took to make
  vkQueueWaitIdle(queue);
  gpu_took = made + (double)(SDL_GetTicksNS() - drawing) / 1e6;
  vkFreeCommandBuffers(vk_device, pool, 1, &commands);
  if (reads) {
    void (*to)(uint32_t, uint32_t, const uint8_t *) = reader;
    reader = NULL;
    uint8_t *pixels = malloc((size_t)tw * th * 4);
    bool bgra = vk_format == VK_FORMAT_B8G8R8A8_UNORM
      || vk_format == VK_FORMAT_B8G8R8A8_SRGB;
    for (size_t k = 0; k < (size_t)tw * th * 4; k += 4) {
      pixels[k] = back.at[k + (bgra ? 2 : 0)];
      pixels[k + 1] = back.at[k + 1];
      pixels[k + 2] = back.at[k + (bgra ? 0 : 2)];
      pixels[k + 3] = back.at[k + 3];
    }
    to(tw, th, pixels);
    free(pixels);
  }
  vk_buffer_gone(&back);
  uint64_t id = present_id + 1;
  VkPresentIdKHR numbered = {
    .sType = VK_STRUCTURE_TYPE_PRESENT_ID_KHR, .swapchainCount = 1,
    .pPresentIds = &id,
  };
  VkPresentInfoKHR put = {
    .sType = VK_STRUCTURE_TYPE_PRESENT_INFO_KHR,
    .pNext = wait_for_present ? &numbered : NULL, .waitSemaphoreCount = 1,
    .pWaitSemaphores = &rendered, .swapchainCount = 1,
    .pSwapchains = &swapchain, .pImageIndices = &index,
  };
  VkResult put_as = vkQueuePresentKHR(queue, &put);
  if (put_as == VK_SUCCESS || put_as == VK_SUBOPTIMAL_KHR) {
    present_id = id;
    present_frame = gpu_frames;
  }
  if (put_as == VK_ERROR_OUT_OF_DATE_KHR || put_as == VK_SUBOPTIMAL_KHR
      || asked_w != width || asked_h != height) {
    frames(asked_w, asked_h);
  }
  return true;
}

// The app is left: its layers are gone, with their shaders, and its
// buffers and textures; and the frame is drawn as it is unless said.
void gpu_left(void) {
  if (!vk_device) return;
  vkDeviceWaitIdle(vk_device);
  for (int k = 0; k < 4 && layers[k]; k++) {
    Layer *of = layers[k];
    for (int s = 0; s < SHADERS; s++) {
      Shader *by = &of->shaders[s];
      unwaited(of, s);
      if (!by->there) continue;
      forgotten(by);
      vk_buffer_gone(&by->with);
      vk_buffer_gone(&by->grid);
    }
    for (uint32_t id = 0; id < of->nowns; id++) {
      vk_buffer_gone(&of->owns[id].buffer);
      if (of->owns[id].image) {
        vkDestroyImage(vk_device, of->owns[id].image, NULL);
        vkFreeMemory(vk_device, of->owns[id].memory, NULL);
      }
    }
    vk_buffer_gone(&of->screen);
    vk_buffer_gone(&of->atlas);
    vk_buffer_gone(&of->records);
    vk_buffer_gone(&of->extras);
    free(of->owns);
    free(of);
    layers[k] = NULL;
  }
  gpu_framing.samples = 1;
  gpu_framing.depth = false;
  failed[0] = 0;
}

// Puts the device away.
void gpu_end(void) {
  if (!vk_device) return;
  vkDeviceWaitIdle(vk_device);
  for (uint32_t k = 0; k < nshown; k++) {
    vkDestroyImageView(vk_device, shown_as[k], NULL);
  }
  if (swapchain) vkDestroySwapchainKHR(vk_device, swapchain, NULL);
  vkDestroySemaphore(vk_device, acquired, NULL);
  vkDestroySemaphore(vk_device, rendered, NULL);
  vkDestroyDescriptorPool(vk_device, sets, NULL);
  vkDestroyCommandPool(vk_device, pool, NULL);
  vkDestroyDevice(vk_device, NULL);
  if (surface) vkDestroySurfaceKHR(instance, surface, NULL);
  vkDestroyInstance(instance, NULL);
  vk_device = VK_NULL_HANDLE;
}
