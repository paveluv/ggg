// host/c/gpu-vulkan.h - what gpu-vulkan.c and own-vulkan.c have between
// them: the GPU of the host in C by Vulkan itself, with no library
// between and so no compiler of a shading language in the program
// (gpu.h says what the rest of the host asks of them). A module's
// shaders come to it in SPIR-V, which a Vulkan driver takes as it is.
//
// It is plain where it could be clever. Everything that the GPU is
// asked is waited for before the next thing is, so that what a module
// writes to a buffer is there for what it then draws, in the order it
// said them; a module's buffers are kept where the CPU reaches them;
// and an image is kept as fit for every use, and never made fit for
// one.

#ifndef GGG_GPU_VULKAN_H
#define GGG_GPU_VULKAN_H

#include <vulkan/vulkan.h>
#include "gpu.h"

// A buffer of the GPU's, with its memory, which the CPU reaches too.
typedef struct {
  VkBuffer buffer;
  VkDeviceMemory memory;
  uint8_t *at;
  uint64_t size;
} Buffer;

// A buffer or a texture of a module's own, by the number it has there.
typedef struct {
  Buffer buffer;
  VkImage image;
  VkDeviceMemory memory;
  VkFormat format;
  char kind[40];                // the format, by the name a module says
  uint32_t samples, w, h, deep, levels;
  bool volume;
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
  uint32_t stride;
  bool instances;
  struct { uint32_t at, offset; VkFormat format; } attributes[16];
  uint32_t count;
} Corners;

// What a shader that draws says of how what it draws is put on what it
// is drawn on (ggg/gpu.schwa; the lines "//! draw ..." of its text).
typedef struct {
  uint32_t corners;
  VkPrimitiveTopology topology;
  bool blends;
  VkBlendOp colorOp, alphaOp;
  VkBlendFactor colorSrc, colorDst, alphaSrc, alphaDst;
  bool depth, depthWrite;
  VkCompareOp depthCompare;
  VkCullModeFlags cull;
  VkFrontFace front;
  bool stencil, stencilBackSaid, masked, biased;
  VkStencilOpState stencilFront, stencilBack;
  uint32_t masks[2];
  float bias[3];
  VkColorComponentFlags write;
  bool coverage, unclipped;
  Corners buffers[4];
  int nbuffers;
  uint32_t targets;
  struct { char param[48]; uint32_t at; } attributes[16];
  int nattributes;
} Said;

// A shader's pipeline for what it is drawn on.
typedef struct {
  char key[200];
  VkPipeline pipeline;
} Pipe;

typedef struct {
  bool there, broken, computes;
  VkShaderModule stages[3];     // a vertex's, a fragment's, one that computes
  Said said;
  Memory memories[SHADER_MEMORIES];
  int nmemories;
  VkDescriptorSetLayout bindings;
  VkPipelineLayout layout;
  Pipe pipes[8];
  int npipes;
  VkPipeline compute;
  VkDescriptorSet bound;        // what it goes to, as it is now
  VkImageView views[SHADER_MEMORIES];  // of the textures among them
  int nviews;
  Buffer with, grid;            // a run's four numbers, its grid's size
  uint32_t group[3];
  bool timed;
} Shader;

typedef struct {
  struct { uint32_t id, layer, level; } colors[8];
  int ncolors;
  uint32_t depth;
  struct { uint32_t id, layer, level; } resolve;  // where samples are made one
  int32_t clear;
  Draw draws[DRAWS];
  int ndraws;
} Pass;

struct Layer {
  char name[16];
  Buffer screen, atlas, records, extras;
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

extern VkDevice vk_device;
extern VkPhysicalDevice vk_physical;
extern VkPhysicalDeviceFeatures vk_features;
extern VkPhysicalDeviceLimits vk_limits;
extern VkFormat vk_format;      // of the frame on the screen

// gpu-vulkan.c
bool vk_buffer(Buffer *made, uint64_t size, VkBufferUsageFlags usage);
void vk_buffer_gone(Buffer *gone);
bool vk_image(const VkImageCreateInfo *as, VkImage *image,
              VkDeviceMemory *memory, const char **why);
VkCommandBuffer vk_begin(void);
void vk_run(VkCommandBuffer commands);
VkFormat vk_format_named(const char *word);
VkImageAspectFlags vk_aspects(VkFormat format);
VkImageView vk_view(VkImage image, VkFormat format, VkImageViewType as,
                    uint32_t level, uint32_t levels, uint32_t layer,
                    uint32_t layers, VkImageAspectFlags aspects);
Own *vk_own(Layer *of, uint32_t id);
void vk_unbound(Layer *of);
void vk_take_over(Layer *of);
VkPipeline vk_pipeline(Shader *by, const VkFormat *formats, uint32_t nformats,
                       VkFormat depth, uint32_t samples);
VkDescriptorSet vk_bound(Layer *of, Shader *by);
VkSampler vk_sampler(const char *words);
void vk_drawn(VkCommandBuffer commands, Layer *of, Shader *own,
              const Draw *d);
void vk_viewed(VkCommandBuffer commands, float x, float y, float w, float h);

#endif
