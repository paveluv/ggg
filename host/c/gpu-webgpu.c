// host/c/gpu-webgpu.c - the GPU of the host in C: the device, the window's
// surface, a module's shaders, and the frame that is drawn of its
// records (gpu.h says how it is laid out). The shaders come with the
// module, in WGSL, and the library takes them as they are.
//
// A shader is handed what it reads as memories of its host's, each by
// a name, and says ahead of its text which it goes to. This host has
// four for a shader that draws a frame's records (ggg/gfx.schwa):
// "records" and "extras", as the module wrote them; "screen", the size
// of the part of the screen that is drawn in and then its corner, four
// floats; and "atlas", the glyphs, a byte of cover for each pixel.

#include <ctype.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <SDL3/SDL.h>
#include "gpu-webgpu.h"
#include "names.h"

WGPUInstance gpu_instance;
WGPUDevice gpu_device;
WGPUQueue gpu_queue;
WGPUTextureFormat gpu_format;
Framing gpu_framing = { 1, false };
uint32_t gpu_made, gpu_refused;

static WGPUAdapter adapter;
static WGPUSurface surface;
static uint32_t width, height;          // of the surface, in pixels
static bool copies;                     // a frame can be copied of
static char failed[400];                // what the module asked wrongly

#define FRAME_DEPTH WGPUTextureFormat_Depth24Plus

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

WGPUTextureFormat gpu_format_named(const char *word) {
  return gpu_named(NAMES_TextureFormat, word, WGPUTextureFormat_Undefined);
}

const char *gpu_format_name(WGPUTextureFormat format) {
  for (const Name *n = NAMES_TextureFormat; n->name; n++) {
    if (n->value == (uint32_t)format) return n->name;
  }
  return "";
}

WGPUStringView gpu_text(const char *text) {
  WGPUStringView view = { text, text ? strlen(text) : 0 };
  return view;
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

// ---- the device

static void on_adapter(WGPURequestAdapterStatus status, WGPUAdapter given,
                       WGPUStringView message, void *u1, void *u2) {
  (void)status; (void)message; (void)u1; (void)u2;
  adapter = given;
}

static void on_device(WGPURequestDeviceStatus status, WGPUDevice given,
                      WGPUStringView message, void *u1, void *u2) {
  (void)status; (void)u1; (void)u2;
  gpu_device = given;
  if (!given) {
    fprintf(stderr, "ggg: no GPU device: %.*s\n", (int)message.length,
            message.data);
  }
}

static void on_error(WGPUDevice const *device, WGPUErrorType type,
                     WGPUStringView message, void *u1, void *u2) {
  (void)device; (void)type; (void)u1; (void)u2;
  fprintf(stderr, "ggg: the GPU refused something: %.*s\n",
          (int)message.length, message.data);
}

static void on_lost(WGPUDevice const *device, WGPUDeviceLostReason reason,
                    WGPUStringView message, void *u1, void *u2) {
  (void)device; (void)u1; (void)u2;
  // one that the host put away is not lost
  if (reason == WGPUDeviceLostReason_Destroyed) return;
  fprintf(stderr, "ggg: the GPU device is lost: %.*s\n", (int)message.length,
          message.data);
}

// The texture that the next frame is drawn on, taken from the screen
// ahead of the frame (gpu_ready), where `taken` is.
static WGPUSurfaceTexture ahead;
static bool taken;

static void configure(void);

// Waits until the screen's queue has room for a frame, and takes the
// texture that the frame is to be drawn on: the library waits for the
// screen as the texture is asked for. A window that asks its keys and
// its mouse after this, and not before, has what they did in the frame
// a turn of the screen sooner.
bool gpu_ready(void) {
  if (taken) return true;
  if (!surface) return false;
  ahead = (WGPUSurfaceTexture){ 0 };
  wgpuSurfaceGetCurrentTexture(surface, &ahead);
  if (ahead.status != WGPUSurfaceGetCurrentTextureStatus_SuccessOptimal
      && ahead.status
         != WGPUSurfaceGetCurrentTextureStatus_SuccessSuboptimal) {
    // the window is another size, or was away: the next frame is drawn
    if (ahead.texture) wgpuTextureRelease(ahead.texture);
    configure();
    return false;
  }
  taken = true;
  return true;
}

// Has the library call back what it has answers for.
void gpu_pump(void) {
  wgpuInstanceProcessEvents(gpu_instance);
}

static struct { bool done, wrong; char *why; size_t room; } scope;

static void on_scope(WGPUPopErrorScopeStatus status, WGPUErrorType type,
                     WGPUStringView message, void *u1, void *u2) {
  (void)status; (void)u1; (void)u2;
  scope.done = true;
  scope.wrong = type != WGPUErrorType_NoError;
  if (scope.wrong && scope.why) {
    snprintf(scope.why, scope.room, "%.*s", (int)message.length, message.data);
  }
}

// Has `made` make something of the GPU, and returns whether the GPU
// refused it, with why.
bool gpu_refused_since(void (*made)(void *), void *with, char *why,
                       size_t room) {
  wgpuDevicePushErrorScope(gpu_device, WGPUErrorFilter_Validation);
  made(with);
  scope.done = false;
  scope.wrong = false;
  scope.why = why;
  scope.room = room;
  WGPUPopErrorScopeCallbackInfo told = { 0 };
  told.mode = WGPUCallbackMode_AllowProcessEvents;
  told.callback = on_scope;
  wgpuDevicePopErrorScope(gpu_device, told);
  for (int tries = 0; tries < 10000 && !scope.done; tries++) gpu_pump();
  return scope.wrong;
}

static WGPUPresentMode presenting = WGPUPresentMode_Fifo;
static bool timed_waits;

static void configure(void) {
  // a texture taken under the old configuration is not drawn on
  if (taken) {
    wgpuTextureRelease(ahead.texture);
    taken = false;
  }
  WGPUSurfaceConfiguration to = { 0 };
  to.device = gpu_device;
  to.format = gpu_format;
  // COPY_SRC, so that a frame can be read back and a part of it kept
  to.usage = WGPUTextureUsage_RenderAttachment
    | (copies ? WGPUTextureUsage_CopySrc : 0);
  to.width = width;
  to.height = height;
  to.alphaMode = WGPUCompositeAlphaMode_Opaque;
  to.presentMode = presenting;
  wgpuSurfaceConfigure(surface, &to);
}

// A frame waits for the screen (Fifo), or is shown as it comes: the
// newest at each turn of the screen and none torn, where the surface
// has that way (Mailbox), and failing that at once (Immediate), which
// a desktop that puts windows together itself shows whole all the
// same.
bool gpu_waits(bool waits) {
  WGPUPresentMode to = WGPUPresentMode_Fifo;
  if (!waits) {
    WGPUSurfaceCapabilities can = { 0 };
    if (wgpuSurfaceGetCapabilities(surface, adapter, &can)
        == WGPUStatus_Success) {
      for (size_t k = 0; k < can.presentModeCount; k++) {
        if (can.presentModes[k] == WGPUPresentMode_Mailbox) {
          to = WGPUPresentMode_Mailbox;
        }
      }
      for (size_t k = 0; k < can.presentModeCount
           && to == WGPUPresentMode_Fifo; k++) {
        if (can.presentModes[k] == WGPUPresentMode_Immediate) {
          to = WGPUPresentMode_Immediate;
        }
      }
      wgpuSurfaceCapabilitiesFreeMembers(can);
    }
    if (to == WGPUPresentMode_Fifo) return false;
  }
  if (to != presenting) {
    presenting = to;
    configure();
  }
  return true;
}

// Waits until the GPU has done all that it was given. The library can
// wait for that itself where its instance was made to (timed_waits);
// where not, it is asked again and again.
static void on_done(WGPUQueueWorkDoneStatus status, WGPUStringView message,
                    void *done, void *u2) {
  (void)status; (void)message; (void)u2;
  *(bool *)done = true;
}

static void finished(void) {
  bool done = false;
  WGPUQueueWorkDoneCallbackInfo told = { 0 };
  told.mode = timed_waits ? WGPUCallbackMode_WaitAnyOnly
    : WGPUCallbackMode_AllowProcessEvents;
  told.callback = on_done;
  told.userdata1 = &done;
  WGPUFuture future = wgpuQueueOnSubmittedWorkDone(gpu_queue, told);
  if (timed_waits) {
    WGPUFutureWaitInfo one = { future, false };
    // five seconds at the most: a GPU that is lost never says
    for (int tries = 0; tries < 50 && !done; tries++) {
      wgpuInstanceWaitAny(gpu_instance, 1, &one, 100000000);
    }
  } else {
    for (int tries = 0; tries < 50000 && !done; tries++) {
      gpu_pump();
      if (!done) SDL_DelayNS(100000);
    }
  }
}

// This GPU takes a module's shaders in WGSL.
int gpu_shading(void) {
  return 1;
}

const char *gpu_section(void) {
  return "wgsl";
}

// What a window is to be made with for this GPU: on a Mac, a view that
// Metal draws on.
uint64_t gpu_window(void) {
#ifdef __APPLE__
  return SDL_WINDOW_METAL;
#else
  return 0;
#endif
}

const char *gpu_layer_name(const Layer *of) {
  return of->name;
}

// Begins: a device with everything that the GPU has of what WebGPU
// names, and the window's surface, of so many pixels: X11's, or
// Wayland's, or on a Mac the layer of Metal's that SDL gives the
// window; or the device alone, with no window. Returns whether there is
// a GPU, to draw with if there is a window.
bool gpu_begin(SDL_Window *shown, uint32_t w, uint32_t h) {
#ifdef __APPLE__
  SDL_MetalView view = shown ? SDL_Metal_CreateView(shown) : NULL;
  void *layer = view ? SDL_Metal_GetLayer(view) : NULL;
  if (shown && !layer) return false;
#else
  SDL_PropertiesID its = SDL_GetWindowProperties(shown);
  void *display = SDL_GetPointerProperty(
    its, SDL_PROP_WINDOW_X11_DISPLAY_POINTER, NULL);
  uint64_t window = SDL_GetNumberProperty(
    its, SDL_PROP_WINDOW_X11_WINDOW_NUMBER, 0);
  void *wayland = NULL;
  if (!display) {
    display = SDL_GetPointerProperty(
      its, SDL_PROP_WINDOW_WAYLAND_DISPLAY_POINTER, NULL);
    wayland = SDL_GetPointerProperty(
      its, SDL_PROP_WINDOW_WAYLAND_SURFACE_POINTER, NULL);
  }
  if (shown && !display) return false;
#endif
  // an instance that can wait for the GPU, if the library has one
  WGPUInstanceDescriptor at = { 0 };
  WGPUInstanceFeatureName waits = WGPUInstanceFeatureName_TimedWaitAny;
  WGPUInstanceLimits waited = { NULL, 4 };
  at.requiredFeatureCount = 1;
  at.requiredFeatures = &waits;
  at.requiredLimits = &waited;
  gpu_instance = wgpuCreateInstance(&at);
  timed_waits = gpu_instance != NULL;
  if (!gpu_instance) {
    WGPUInstanceDescriptor plain = { 0 };
    gpu_instance = wgpuCreateInstance(&plain);
  }
  WGPUSurfaceDescriptor on = { 0 };
#ifdef __APPLE__
  WGPUSurfaceSourceMetalLayer metal = { 0 };
  metal.chain.sType = WGPUSType_SurfaceSourceMetalLayer;
  metal.layer = layer;
  on.nextInChain = &metal.chain;
#else
  WGPUSurfaceSourceXlibWindow x11 = { 0 };
  x11.chain.sType = WGPUSType_SurfaceSourceXlibWindow;
  x11.display = display;
  x11.window = window;
  WGPUSurfaceSourceWaylandSurface wl = { 0 };
  wl.chain.sType = WGPUSType_SurfaceSourceWaylandSurface;
  wl.display = display;
  wl.surface = wayland;
  on.nextInChain = wayland ? &wl.chain : &x11.chain;
#endif
  if (shown) surface = wgpuInstanceCreateSurface(gpu_instance, &on);

  WGPURequestAdapterOptions wanted = { 0 };
  wanted.powerPreference = WGPUPowerPreference_HighPerformance;
  wanted.compatibleSurface = surface;
  WGPURequestAdapterCallbackInfo found = { 0 };
  found.mode = WGPUCallbackMode_AllowSpontaneous;
  found.callback = on_adapter;
  wgpuInstanceRequestAdapter(gpu_instance, &wanted, found);
  for (int tries = 0; tries < 1000 && !adapter; tries++) gpu_pump();
  if (!adapter) return false;

  // with everything that the GPU has besides what every GPU has, of
  // what WebGPU itself names: a shader says what it needs of that, and
  // is refused by name where the GPU has none of it. And with buffers
  // as big as it can have them
  WGPUSupportedFeatures has = { 0 };
  wgpuAdapterGetFeatures(adapter, &has);
  WGPUFeatureName features[64];
  size_t count = 0;
  for (size_t k = 0; k < has.featureCount && count < 64; k++) {
    if ((uint32_t)has.features[k] < 0x100) features[count++] = has.features[k];
  }
  WGPULimits most = WGPU_LIMITS_INIT, limits = WGPU_LIMITS_INIT;
  wgpuAdapterGetLimits(adapter, &most);
  limits.maxBufferSize = most.maxBufferSize;
  limits.maxStorageBufferBindingSize = most.maxStorageBufferBindingSize;
  // the GPU's clock as it is: the library would round what it says to
  // a ten-thousandth of a second, as a page's is for a page's safety,
  // which is longer than a shader of a few cells takes
  static const char *const exact[] = { "timestamp_quantization" };
  WGPUDawnTogglesDescriptor toggles = { 0 };
  toggles.chain.sType = WGPUSType_DawnTogglesDescriptor;
  toggles.disabledToggleCount = 1;
  toggles.disabledToggles = exact;
  WGPUDeviceDescriptor of = { 0 };
  of.nextInChain = &toggles.chain;
  of.requiredFeatureCount = count;
  of.requiredFeatures = features;
  of.requiredLimits = &limits;
  of.uncapturedErrorCallbackInfo.callback = on_error;
  of.deviceLostCallbackInfo.mode = WGPUCallbackMode_AllowSpontaneous;
  of.deviceLostCallbackInfo.callback = on_lost;
  WGPURequestDeviceCallbackInfo given = { 0 };
  given.mode = WGPUCallbackMode_AllowSpontaneous;
  given.callback = on_device;
  wgpuAdapterRequestDevice(adapter, &of, given);
  for (int tries = 0; tries < 1000 && !gpu_device; tries++) gpu_pump();
  if (!gpu_device) return false;
  gpu_queue = wgpuDeviceGetQueue(gpu_device);
  gpu_format = WGPUTextureFormat_BGRA8Unorm;
  if (!shown) return true;

  WGPUSurfaceCapabilities can = { 0 };
  wgpuSurfaceGetCapabilities(surface, adapter, &can);
  if (!can.formatCount) return false;
  gpu_format = can.formats[0];
  copies = (can.usages & WGPUTextureUsage_CopySrc) != 0;
  width = w ? w : 1;
  height = h ? h : 1;
  configure();
  return true;
}

// The window is so many pixels now.
void gpu_resize(uint32_t w, uint32_t h) {
  if (!w || !h || (w == width && h == height)) return;
  width = w;
  height = h;
  configure();
}

// How many words the biggest buffer is that a shader may have.
uint32_t gpu_most_words(void) {
  WGPULimits has = WGPU_LIMITS_INIT;
  wgpuDeviceGetLimits(gpu_device, &has);
  uint64_t bytes = has.maxBufferSize < has.maxStorageBufferBindingSize
    ? has.maxBufferSize : has.maxStorageBufferBindingSize;
  return bytes / 4 > 0x7fffffff ? 0x7fffffff : (uint32_t)(bytes / 4);
}

// ---- layers

static Layer *layers[4];

static WGPUBuffer storage(uint64_t size) {
  WGPUBufferDescriptor of = { 0 };
  of.size = size;
  of.usage = WGPUBufferUsage_Storage | WGPUBufferUsage_CopyDst;
  return wgpuDeviceCreateBuffer(gpu_device, &of);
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

static void released(Pipe *pipe) {
  if (pipe->group) wgpuBindGroupRelease(pipe->group);
  pipe->group = NULL;
  pipe->apart = false;
}

// A layer's shaders are bound again when next they draw: what they go
// to is another buffer, or another texture.
void gpu_unbound(Layer *of) {
  for (int s = 0; s < SHADERS; s++) {
    Shader *by = &of->shaders[s];
    for (int p = 0; p < by->npipes; p++) released(&by->pipes[p]);
    if (by->computeGroup) wgpuBindGroupRelease(by->computeGroup);
    by->computeGroup = NULL;
  }
}

// Returns a buffer of a layer's of at least `bytes`: `buffer` if it is
// big enough.
static WGPUBuffer grown(Layer *of, WGPUBuffer buffer, uint64_t *size,
                        uint64_t bytes) {
  if (buffer && *size >= bytes) return buffer;
  if (buffer) wgpuBufferDestroy(buffer);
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

static WGPUStencilFaceState stencil_of(char words[][48], int n) {
  WGPUStencilFaceState face;
  face.compare = gpu_named(NAMES_CompareFunction, words[2],
                           WGPUCompareFunction_Always);
  face.passOp = n > 3 ? gpu_named(NAMES_StencilOperation, words[3],
                                  WGPUStencilOperation_Keep)
    : WGPUStencilOperation_Keep;
  face.failOp = n > 4 ? gpu_named(NAMES_StencilOperation, words[4],
                                  WGPUStencilOperation_Keep)
    : WGPUStencilOperation_Keep;
  face.depthFailOp = n > 5 ? gpu_named(NAMES_StencilOperation, words[5],
                                       WGPUStencilOperation_Keep)
    : WGPUStencilOperation_Keep;
  return face;
}

static WGPUBlendComponent blend_of(char words[][48]) {
  WGPUBlendComponent part;
  part.operation = gpu_named(NAMES_BlendOperation, words[0],
                             WGPUBlendOperation_Add);
  part.srcFactor = gpu_named(NAMES_BlendFactor, words[1], WGPUBlendFactor_One);
  part.dstFactor = gpu_named(NAMES_BlendFactor, words[2],
                             WGPUBlendFactor_Zero);
  return part;
}

// Reads what a shader says to its host, the lines of its text that
// begin "//! " (gpu.h, and host/js/ggg.js, which says each).
static void said_of(Shader *by, const char *text, size_t length) {
  Said *said = &by->said;
  WGPUBlendComponent over = {
    WGPUBlendOperation_Add, WGPUBlendFactor_One,
    WGPUBlendFactor_OneMinusSrcAlpha,
  };
  said->corners = 6;
  said->topology = WGPUPrimitiveTopology_TriangleList;
  said->blends = true;
  said->blend.color = over;
  said->blend.alpha = over;
  said->cull = WGPUCullMode_None;
  said->front = WGPUFrontFace_CCW;
  said->write = WGPUColorWriteMask_All;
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
          ? WGPUPrimitiveTopology_TriangleStrip
          : !strcmp(w[2], "lines") ? WGPUPrimitiveTopology_LineList
          : !strcmp(w[2], "line-strip") ? WGPUPrimitiveTopology_LineStrip
          : !strcmp(w[2], "points") ? WGPUPrimitiveTopology_PointList
          : WGPUPrimitiveTopology_TriangleList;
      } else if (!strcmp(word, "cull") && n > 2) {
        said->cull = gpu_named(NAMES_CullMode, w[2], WGPUCullMode_None);
      } else if (!strcmp(word, "front") && n > 2) {
        said->front = gpu_named(NAMES_FrontFace, w[2], WGPUFrontFace_CCW);
      } else if (!strcmp(word, "depth") && n > 2) {
        said->depth = true;
        said->depthCompare = gpu_named(NAMES_CompareFunction, w[2],
                                       WGPUCompareFunction_Always);
        said->depthWrite = !(n > 3 && !strcmp(w[3], "keep"));
      } else if (!strcmp(word, "blend") && n > 2) {
        said->blends = strcmp(w[2], "none") != 0;
        if (said->blends && n > 4) {
          said->blend.color = blend_of(w + 2);
          said->blend.alpha = blend_of(n > 7 ? w + 5 : w + 2);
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
            said->write |= *c == 'r' ? WGPUColorWriteMask_Red
              : *c == 'g' ? WGPUColorWriteMask_Green
              : *c == 'b' ? WGPUColorWriteMask_Blue
              : *c == 'a' ? WGPUColorWriteMask_Alpha : 0;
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
          WGPUVertexAttribute *part = &from->attributes[from->count++];
          part->shaderLocation = said->attributes[which].at;
          part->format = gpu_named(NAMES_VertexFormat, w[k + 1],
                                   WGPUVertexFormat_Float32x4);
          part->offset = strtoull(w[k + 2], NULL, 10);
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
WGPURenderPipeline gpu_pipeline(Shader *by, const WGPUTextureFormat *formats,
                                size_t nformats, WGPUTextureFormat depth,
                                uint32_t samples, Pipe **pipe) {
  char key[200];
  int at = snprintf(key, sizeof key, "%u/%u/", (unsigned)depth, samples);
  for (size_t k = 0; k < nformats; k++) {
    at += snprintf(key + at, sizeof key - at, "%u ", (unsigned)formats[k]);
  }
  for (int p = 0; p < by->npipes; p++) {
    if (!strcmp(by->pipes[p].key, key)) {
      if (pipe) *pipe = &by->pipes[p];
      return by->pipes[p].pipeline;
    }
  }
  if (by->npipes == 8) {
    gpu_fail("a shader is drawn with on more than %s kinds of thing", "8");
    return NULL;
  }
  const Said *said = &by->said;
  WGPUVertexBufferLayout buffers[4];
  for (int k = 0; k < said->nbuffers; k++) {
    memset(&buffers[k], 0, sizeof buffers[k]);
    buffers[k].arrayStride = said->buffers[k].stride;
    buffers[k].stepMode = said->buffers[k].instances
      ? WGPUVertexStepMode_Instance : WGPUVertexStepMode_Vertex;
    buffers[k].attributeCount = said->buffers[k].count;
    buffers[k].attributes = said->buffers[k].attributes;
  }
  WGPUColorTargetState targets[8];
  WGPUBlendState blend = said->blend;
  for (size_t k = 0; k < nformats && k < 8; k++) {
    memset(&targets[k], 0, sizeof targets[k]);
    targets[k].format = formats[k];
    targets[k].writeMask = said->write;
    // whole numbers are put where they are drawn as they are
    if (said->blends && !ends_with(gpu_format_name(formats[k]), "int")) {
      targets[k].blend = &blend;
    }
  }
  WGPUFragmentState fragment = { 0 };
  fragment.module = by->module;
  fragment.entryPoint = gpu_text("fs");
  fragment.targetCount = nformats;
  fragment.targets = targets;
  WGPUDepthStencilState held = { 0 };
  const char *kind = gpu_format_name(depth);
  held.format = depth;
  WGPUStencilFaceState keep = {
    WGPUCompareFunction_Always, WGPUStencilOperation_Keep,
    WGPUStencilOperation_Keep, WGPUStencilOperation_Keep,
  };
  held.stencilFront = keep;
  held.stencilBack = keep;
  held.stencilReadMask = 0xffffffff;
  held.stencilWriteMask = 0xffffffff;
  // of a format that has depths, and of one that has the numbers a
  // stencil is
  if (strstr(kind, "depth")) {
    held.depthCompare = said->depth ? said->depthCompare
      : WGPUCompareFunction_Always;
    held.depthWriteEnabled = said->depth && said->depthWrite
      ? WGPUOptionalBool_True : WGPUOptionalBool_False;
  } else {
    held.depthCompare = WGPUCompareFunction_Always;
    held.depthWriteEnabled = WGPUOptionalBool_False;
  }
  if (said->biased) {
    held.depthBias = (int32_t)said->bias[0];
    held.depthBiasSlopeScale = said->bias[1];
    held.depthBiasClamp = said->bias[2];
  }
  if (said->stencil && strstr(kind, "stencil")) {
    held.stencilFront = said->stencilFront;
    held.stencilBack = said->stencilBackSaid ? said->stencilBack
      : said->stencilFront;
    if (said->masked) {
      held.stencilReadMask = said->masks[0];
      held.stencilWriteMask = said->masks[1];
    }
  }
  WGPURenderPipelineDescriptor of = { 0 };
  of.vertex.module = by->module;
  of.vertex.entryPoint = gpu_text("vs");
  of.vertex.bufferCount = said->nbuffers;
  of.vertex.buffers = buffers;
  of.primitive.topology = said->topology;
  of.primitive.cullMode = said->cull;
  of.primitive.frontFace = said->front;
  // where the GPU has it: what is nearer or farther than it draws is
  // drawn at its nearest and farthest, and not cut
  of.primitive.unclippedDepth = said->unclipped
    && wgpuDeviceHasFeature(gpu_device, WGPUFeatureName_DepthClipControl);
  of.multisample.count = samples;
  of.multisample.mask = 0xffffffff;
  // alpha as coverage is of a pixel's samples: with one there is
  // nothing to cover, and WebGPU refuses it; so does every host, and the
  // shader is tried so as it is made
  of.multisample.alphaToCoverageEnabled = said->coverage && samples > 1;
  // with no color to draw on, no pixel is colored: the depths are the
  // corners' own
  if (nformats) of.fragment = &fragment;
  if (depth != WGPUTextureFormat_Undefined) of.depthStencil = &held;
  Pipe *made = &by->pipes[by->npipes++];
  memset(made, 0, sizeof *made);
  memcpy(made->key, key, sizeof key);
  made->pipeline = wgpuDeviceCreateRenderPipeline(gpu_device, &of);
  if (pipe) *pipe = made;
  return made->pipeline;
}

// How a texture is sampled, from the words that its shader says of it:
// nearest or linear between texels, linear unless said; mips, if
// between its levels too; repeat, mirror or clamp past its edges, clamp
// unless said; compare=how, of a depth; anisotropy=n.
WGPUSampler gpu_sampler(const char *words) {
  static struct { char words[80]; WGPUSampler sampler; } kept[32];
  static int nkept;
  for (int k = 0; k < nkept; k++) {
    if (!strcmp(kept[k].words, words)) return kept[k].sampler;
  }
  char padded[84];
  snprintf(padded, sizeof padded, " %s ", words);
  WGPUFilterMode filter = strstr(padded, " nearest ") ? WGPUFilterMode_Nearest
    : WGPUFilterMode_Linear;
  WGPUAddressMode address = strstr(padded, " repeat ") ? WGPUAddressMode_Repeat
    : strstr(padded, " mirror ") ? WGPUAddressMode_MirrorRepeat
    : WGPUAddressMode_ClampToEdge;
  WGPUSamplerDescriptor of = { 0 };
  of.magFilter = filter;
  of.minFilter = filter;
  of.mipmapFilter = strstr(padded, " mips ") ? WGPUMipmapFilterMode_Linear
    : WGPUMipmapFilterMode_Nearest;
  of.addressModeU = of.addressModeV = of.addressModeW = address;
  of.lodMaxClamp = 32;
  of.maxAnisotropy = 1;
  const char *compare = strstr(padded, " compare=");
  if (compare) {
    char how[32];
    sscanf(compare + 9, "%31s", how);
    of.compare = gpu_named(NAMES_CompareFunction, how,
                           WGPUCompareFunction_Undefined);
  }
  const char *anisotropy = strstr(padded, " anisotropy=");
  if (anisotropy) of.maxAnisotropy = atoi(anisotropy + 12);
  WGPUSampler made = wgpuDeviceCreateSampler(gpu_device, &of);
  if (nkept < 32) {
    snprintf(kept[nkept].words, sizeof kept[0].words, "%s", words);
    kept[nkept++].sampler = made;
  }
  return made;
}

// What a layer's module has bound by a name, if anything.
static bool given_of(Layer *of, const char *name, WGPUBuffer *buffer,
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
static bool memory_of(Layer *of, const char *name, WGPUBuffer *buffer,
                      Own **own) {
  *buffer = NULL;
  *own = NULL;
  if (of->ownFirst && given_of(of, name, buffer, own)) return true;
  if (!strcmp(name, "screen")) *buffer = of->screen;
  else if (!strcmp(name, "atlas")) *buffer = of->atlas;
  else if (!strcmp(name, "records")) *buffer = of->records;
  else if (!strcmp(name, "extras")) *buffer = of->extras;
  return *buffer || given_of(of, name, buffer, own);
}

// Whether the pass that is being drawn draws onto what a shader has as
// a memory: a level of a layer of it that the shader could read.
static bool drawn_onto(Layer *of, const Memory *m, uint32_t id) {
  const Pass *on = of->onto;
  if (!m->view[0]) return false;
  bool first = !strcmp(m->view, "2d");    // the first layer, and no more
  for (int k = 0; k < on->ncolors; k++) {
    if (on->colors[k].id == id && !(first && on->colors[k].layer)
        && !(m->storage && on->colors[k].level)) return true;
  }
  return on->depth == id
    || (on->resolve.id == id && !(first && on->resolve.layer)
        && !(m->storage && on->resolve.level));
}

// What the module has bound by a shader's name for a memory, or 0.
static uint32_t number_of(Layer *of, const char *name) {
  for (int k = 0; k < of->nbound; k++) {
    if (!strcmp(of->bound[k].name, name)) return of->bound[k].id;
  }
  return 0;
}

// What a pass draws onto can't be bound in it for a shader to read, read
// or not. The shader that draws records has every paint of the app's in
// it, one that samples the texture among them, whatever the pass draws:
// so there it has an empty texture of the same kind in its place, for
// the pass alone. In an app's own shader it is a mistake, and the GPU
// says so.
static bool is_apart(Layer *of, Shader *by) {
  bool draws = false, onto = false;
  if (!of->onto) return false;
  for (int k = 0; k < by->nmemories; k++) {
    const Memory *m = &by->memories[k];
    if (m->sampler) continue;
    if (!strcmp(m->name, "records")) draws = true;
    uint32_t id = number_of(of, m->name);
    if (id && drawn_onto(of, m, id)) onto = true;
  }
  return draws && onto;
}

// An empty texture of a texture's kind, as small as one can be.
static WGPUTexture empty_of(Own *own) {
  if (own->empty) return own->empty;
  WGPUTextureDescriptor as = { 0 };
  as.usage = wgpuTextureGetUsage(own->texture);
  as.dimension = wgpuTextureGetDimension(own->texture);
  as.size.width = as.size.height = 1;
  as.size.depthOrArrayLayers = wgpuTextureGetDepthOrArrayLayers(own->texture);
  as.format = own->format;
  as.mipLevelCount = 1;
  as.sampleCount = wgpuTextureGetSampleCount(own->texture);
  own->empty = wgpuDeviceCreateTexture(gpu_device, &as);
  return own->empty;
}

static WGPUBindGroup bind(Layer *of, Shader *by, WGPUBindGroupLayout layout,
                          bool apart) {
  WGPUBindGroupEntry entries[SHADER_MEMORIES];
  WGPUTextureView views[SHADER_MEMORIES];
  int nviews = 0;
  for (int k = 0; k < by->nmemories; k++) {
    const Memory *m = &by->memories[k];
    WGPUBindGroupEntry *entry = &entries[k];
    memset(entry, 0, sizeof *entry);
    entry->binding = m->binding;
    if (m->sampler) {
      entry->sampler = gpu_sampler(m->words);
      continue;
    }
    WGPUBuffer buffer = NULL;
    Own *own = NULL;
    // a run's four numbers and its grid's size are the shader's own
    if (by->computes && !strcmp(m->name, "with")) buffer = by->with;
    else if (by->computes && !strcmp(m->name, "grid")) buffer = by->grid;
    else if (!memory_of(of, m->name, &buffer, &own)) {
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
      WGPUTextureViewDescriptor as = { 0 };
      as.dimension = gpu_named(NAMES_TextureViewDimension, m->view,
                               WGPUTextureViewDimension_2D);
      // one that shaders write is one level of it, the first
      as.mipLevelCount = m->storage ? 1 : WGPU_MIP_LEVEL_COUNT_UNDEFINED;
      as.arrayLayerCount = WGPU_ARRAY_LAYER_COUNT_UNDEFINED;
      bool empty = apart && drawn_onto(of, m, number_of(of, m->name));
      entry->textureView = views[nviews++] =
        wgpuTextureCreateView(empty ? empty_of(own) : own->texture, &as);
      continue;
    }
    if (!buffer) {
      gpu_fail("%s is a buffer to a shader, and is given a texture", m->name);
      break;
    }
    entry->buffer = buffer;
    entry->size = m->size ? m->size : WGPU_WHOLE_SIZE;
  }
  WGPUBindGroup made = NULL;
  if (!failed[0]) {
    WGPUBindGroupDescriptor group = { 0 };
    group.layout = layout;
    group.entryCount = by->nmemories;
    group.entries = entries;
    made = wgpuDeviceCreateBindGroup(gpu_device, &group);
  }
  for (int k = 0; k < nviews; k++) wgpuTextureViewRelease(views[k]);
  wgpuBindGroupLayoutRelease(layout);
  return made;
}

// Returns the memories that a shader of a layer goes to, each where the
// shader has it bound. A pipeline has its own bindings, though another
// of the same shader has the same: so they are kept by the pipeline.
// With no pipeline, the shader is one that computes.
WGPUBindGroup gpu_bound(Layer *of, Shader *by, Pipe *pipe) {
  if (!pipe) {
    if (!by->computeGroup) {
      by->computeGroup = bind(
        of, by, wgpuComputePipelineGetBindGroupLayout(by->compute, 0), false);
    }
    return by->computeGroup;
  }
  // one that is apart is for this draw alone: the next that this
  // pipeline draws has another
  bool apart = is_apart(of, by);
  if (apart || pipe->apart) released(pipe);
  if (!pipe->group) {
    pipe->group = bind(
      of, by, wgpuRenderPipelineGetBindGroupLayout(pipe->pipeline, 0), apart);
    pipe->apart = apart;
  }
  return pipe->group;
}

static void forgotten(Shader *by) {
  for (int p = 0; p < by->npipes; p++) {
    released(&by->pipes[p]);
    if (by->pipes[p].pipeline) wgpuRenderPipelineRelease(by->pipes[p].pipeline);
  }
  if (by->computeGroup) wgpuBindGroupRelease(by->computeGroup);
  if (by->compute) wgpuComputePipelineRelease(by->compute);
  if (by->module) wgpuShaderModuleRelease(by->module);
}

typedef struct { Shader *fresh; const char *text; size_t length; } Making;

// A layer's shader of a number is `fresh` from here on, in place of
// `was`, which is forgotten.
static void took(Shader *was, Shader *fresh) {
  if (was->there && was->computes && fresh->computes) {
    fresh->with = was->with;
    fresh->grid = was->grid;
  }
  if (was->there) forgotten(was);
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
void gpu_take_over(Layer *of) {
  for (unsigned at = 0; at < SHADERS; at++) {
    if (!of->waiting[at]) continue;
    took(&of->shaders[at], of->waiting[at]);
    free(of->waiting[at]);
    of->waiting[at] = NULL;
  }
}

// Has the GPU make a shader of its text: the one that it is first
// wanted by, for the screen, if it draws.
static void make(void *with) {
  Making *m = with;
  Shader *by = m->fresh;
  WGPUShaderSourceWGSL source = { 0 };
  source.chain.sType = WGPUSType_ShaderSourceWGSL;
  source.code.data = m->text;
  source.code.length = m->length;
  WGPUShaderModuleDescriptor of = { 0 };
  of.nextInChain = &source.chain;
  by->module = wgpuDeviceCreateShaderModule(gpu_device, &of);
  if (by->computes) {
    WGPUComputePipelineDescriptor runs = { 0 };
    runs.compute.module = by->module;
    runs.compute.entryPoint = gpu_text("cs");
    by->compute = wgpuDeviceCreateComputePipeline(gpu_device, &runs);
  } else if (by->said.targets == 1) {
    gpu_pipeline(by, &gpu_format, 1, WGPUTextureFormat_Undefined, 1, NULL);
  }
}

// Whether the GPU has what a shader says it needs, by the name that
// WebGPU has for it: a feature of the device's, or of the language.
static bool has(const char *need) {
  uint32_t feature = gpu_named(NAMES_FeatureName, need, 0);
  if (feature && wgpuDeviceHasFeature(gpu_device, feature)) return true;
  uint32_t language = gpu_named(NAMES_WGSLLanguageFeatureName, need, 0);
  return language
    && wgpuInstanceHasWGSLLanguageFeature(gpu_instance, language);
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
      char why[600] = "";
      Making making = { &fresh, part, (size_t)(next - part) };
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
      } else if (gpu_refused_since(make, &making, why, sizeof why)) {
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
        if (of->waiting[at]->there) forgotten(of->waiting[at]);
        *of->waiting[at] = fresh;
      } else {
        unwaited(of, at);
        took(was, &fresh);
      }
    }
    part = next;
  }
}

// Draws what one draw says, in a pass that has its shader's pipeline
// and bindings set: so many things of so many corners, numbered by a
// buffer's words or from 0; or as many as a buffer says.
void gpu_drawn(WGPURenderPassEncoder pass, Layer *of, Shader *own,
               const Draw *d) {
  for (int slot = 0; slot < own->said.nbuffers; slot++) {
    WGPUBuffer from;
    Own *has;
    if (!memory_of(of, own->said.buffers[slot].name, &from, &has) || !from) {
      gpu_fail("a shader reads its corners from %s, which nothing has given "
               "it a buffer for", own->said.buffers[slot].name);
      return;
    }
    wgpuRenderPassEncoderSetVertexBuffer(pass, slot, from, 0, WGPU_WHOLE_SIZE);
  }
  WGPUBuffer indices = d->indices ? gpu_own(of, d->indices)->buffer : NULL;
  if (indices) {
    wgpuRenderPassEncoderSetIndexBuffer(pass, indices, WGPUIndexFormat_Uint32,
                                        0, WGPU_WHOLE_SIZE);
  }
  if (d->counts) {
    WGPUBuffer counts = gpu_own(of, d->counts)->buffer;
    if (!counts) return;
    if (indices) {
      wgpuRenderPassEncoderDrawIndexedIndirect(pass, counts,
                                               (uint64_t)d->at * 4);
    } else {
      wgpuRenderPassEncoderDrawIndirect(pass, counts, (uint64_t)d->at * 4);
    }
  } else if (indices) {
    wgpuRenderPassEncoderDrawIndexed(pass, d->corners, d->count, d->from, 0,
                                     d->first);
  } else {
    wgpuRenderPassEncoderDraw(
      pass, d->hasCorners ? d->corners : own->said.corners, d->count, 0,
      d->first);
  }
}

// ---- a frame

// What the frame is drawn on besides the screen, if its app said: a
// texture with several samples to a pixel, which are made one on the
// screen, and a depth for each pixel. As big as the screen is.
static struct {
  uint32_t w, h, samples;
  bool depth;
  WGPUTexture several, depths;
} beside;

static WGPUTexture attachment(uint32_t w, uint32_t h, WGPUTextureFormat kind,
                              uint32_t samples) {
  WGPUTextureDescriptor of = { 0 };
  of.usage = WGPUTextureUsage_RenderAttachment;
  of.dimension = WGPUTextureDimension_2D;
  of.size.width = w;
  of.size.height = h;
  of.size.depthOrArrayLayers = 1;
  of.format = kind;
  of.mipLevelCount = 1;
  of.sampleCount = samples;
  return wgpuDeviceCreateTexture(gpu_device, &of);
}

static void beside_of(uint32_t w, uint32_t h) {
  if (beside.w == w && beside.h == h && beside.samples == gpu_framing.samples
      && beside.depth == gpu_framing.depth) return;
  if (beside.several) wgpuTextureDestroy(beside.several);
  if (beside.depths) wgpuTextureDestroy(beside.depths);
  beside.w = w;
  beside.h = h;
  beside.samples = gpu_framing.samples;
  beside.depth = gpu_framing.depth;
  beside.several = beside.samples > 1
    ? attachment(w, h, gpu_format, beside.samples) : NULL;
  beside.depths = beside.depth
    ? attachment(w, h, FRAME_DEPTH, beside.samples) : NULL;
}

// Who waits for the next frame's pixels, as RGBA bytes, row after row.
static void (*reader)(uint32_t w, uint32_t h, const uint8_t *pixels);
static struct {
  WGPUBuffer buffer;
  uint32_t w, h, stride;
  void (*reader)(uint32_t, uint32_t, const uint8_t *);
} reading;

void gpu_read(void (*to)(uint32_t w, uint32_t h, const uint8_t *pixels)) {
  reader = to;
}

bool gpu_owes(void) {
  return own_owed > 0 || reading.buffer;
}

static void on_read(WGPUMapAsyncStatus status, WGPUStringView message,
                    void *u1, void *u2) {
  (void)message; (void)u1; (void)u2;
  if (status != WGPUMapAsyncStatus_Success) {
    wgpuBufferDestroy(reading.buffer);
    reading.buffer = NULL;
    return;
  }
  const uint8_t *rows = wgpuBufferGetConstMappedRange(
    reading.buffer, 0, (size_t)reading.stride * reading.h);
  uint8_t *pixels = malloc((size_t)reading.w * reading.h * 4);
  bool bgra = !strncmp(gpu_format_name(gpu_format), "bgra", 4);
  for (uint32_t y = 0; y < reading.h; y++) {
    for (uint32_t x = 0; x < reading.w; x++) {
      const uint8_t *from = rows + (size_t)y * reading.stride + 4 * x;
      uint8_t *to = pixels + 4 * ((size_t)y * reading.w + x);
      to[0] = from[bgra ? 2 : 0];
      to[1] = from[1];
      to[2] = from[bgra ? 0 : 2];
      to[3] = from[3];
    }
  }
  wgpuBufferUnmap(reading.buffer);
  wgpuBufferDestroy(reading.buffer);
  reading.buffer = NULL;
  reading.reader(reading.w, reading.h, pixels);
  free(pixels);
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

// WebGPU says nothing of when a frame is on the screen.
int gpu_shown(uint32_t frame, uint64_t wait, uint64_t *at) {
  (void)frame;
  (void)wait;
  (void)at;
  return -1;
}

void gpu_atlas(Layer *of, const uint8_t *coverage, uint32_t from,
               uint32_t rows) {
  wgpuQueueWriteBuffer(gpu_queue, of->atlas, (uint64_t)from * ATLAS_SIZE,
                       coverage, (size_t)rows * ATLAS_SIZE);
}

// Draws a frame: its layers, the first under the rest, over a screen
// cleared to a color. Returns whether it was put on the screen.
bool gpu_sheets(Sheet *sheets, int nsheets, uint32_t clear) {
  // what the turn has given the GPU so far is done before the frame is
  // drawn: so long it took, from when the turn began. The wait for the
  // screen is not in it: the texture was taken before the turn
  // (window.c asks gpu_ready before the keys), or is taken here
  finished();
  double made = (double)(SDL_GetTicksNS() - gpu_since) / 1e6;
  if (!gpu_ready()) return false;
  uint64_t from = SDL_GetTicksNS();
  WGPUTexture target = ahead.texture;
  taken = false;
  uint32_t tw = wgpuTextureGetWidth(target), th = wgpuTextureGetHeight(target);
  beside_of(tw, th);
  WGPUTextureView on = wgpuTextureCreateView(target, NULL);
  WGPUTextureView several = beside.several
    ? wgpuTextureCreateView(beside.several, NULL) : NULL;
  WGPUTextureView depths = beside.depths
    ? wgpuTextureCreateView(beside.depths, NULL) : NULL;
  WGPURenderPassColorAttachment color = { 0 };
  color.view = several ? several : on;
  color.resolveTarget = several ? on : NULL;
  color.depthSlice = WGPU_DEPTH_SLICE_UNDEFINED;
  color.loadOp = WGPULoadOp_Clear;
  color.storeOp = several ? WGPUStoreOp_Discard : WGPUStoreOp_Store;
  color.clearValue.r = channel(clear, 16);
  color.clearValue.g = channel(clear, 8);
  color.clearValue.b = channel(clear, 0);
  color.clearValue.a = channel(clear, 24);
  WGPURenderPassDepthStencilAttachment depth = { 0 };
  depth.view = depths;
  depth.depthClearValue = 1;
  depth.depthLoadOp = WGPULoadOp_Clear;
  depth.depthStoreOp = WGPUStoreOp_Discard;
  WGPURenderPassDescriptor drawing = { 0 };
  drawing.colorAttachmentCount = 1;
  drawing.colorAttachments = &color;
  if (depths) drawing.depthStencilAttachment = &depth;
  WGPUCommandEncoder encoder = wgpuDeviceCreateCommandEncoder(gpu_device, NULL);
  WGPURenderPassEncoder pass =
    wgpuCommandEncoderBeginRenderPass(encoder, &drawing);
  WGPUTextureFormat held = gpu_framing.depth ? FRAME_DEPTH
    : WGPUTextureFormat_Undefined;
  uint32_t count = 0;
  for (int s = 0; s < nsheets; s++) {
    Sheet *f = &sheets[s];
    Layer *of = f->of;
    if (f->coverage) {
      gpu_atlas(of, f->coverage, f->from, f->rows);
    }
    if (f->fresh) {
      gpu_take_over(of);
      of->records = grown(of, of->records, &of->recordsSize,
                          (uint64_t)f->count * RECORD_BYTES);
      of->extras = grown(of, of->extras, &of->extrasSize,
                         (uint64_t)f->words * 4);
      if (f->count) {
        wgpuQueueWriteBuffer(gpu_queue, of->records, 0, f->records,
                             (size_t)f->count * RECORD_BYTES);
      }
      if (f->words) {
        wgpuQueueWriteBuffer(gpu_queue, of->extras, 0, f->extras,
                             (size_t)f->words * 4);
      }
      of->count = f->count;
      of->shader = f->shader;
      memcpy(of->drawing, of->asked, sizeof of->asked[0] * of->nasked);
      of->ndrawing = of->nasked;
      of->nasked = 0;
    }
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
    // the shader is told the part's size as its screen's, and where the
    // part's corner is: a pixel's place comes to it from the corner of
    // all that is drawn on
    float screen[4] = { (float)w, (float)h, (float)x, (float)y };
    wgpuQueueWriteBuffer(gpu_queue, of->screen, 0, screen, sizeof screen);
    count += of->count;
    wgpuRenderPassEncoderSetViewport(pass, x, y, w, h, 0, 1);
    wgpuRenderPassEncoderSetScissorRect(pass, x, y, w, h);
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
        WGPURenderPipeline with = gpu_pipeline(
          by, &gpu_format, 1, held, gpu_framing.samples, &pipe);
        WGPUBindGroup group = with ? gpu_bound(of, by, pipe) : NULL;
        if (group) {
          wgpuRenderPassEncoderSetPipeline(pass, with);
          wgpuRenderPassEncoderSetBindGroup(pass, 0, group, 0, NULL);
          wgpuRenderPassEncoderDraw(pass, 6, to - from, 0, from);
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
      WGPURenderPipeline with = gpu_pipeline(
        own, &gpu_format, 1, held, gpu_framing.samples, &pipe);
      WGPUBindGroup group = with ? gpu_bound(of, own, pipe) : NULL;
      if (!group) continue;
      wgpuRenderPassEncoderSetPipeline(pass, with);
      wgpuRenderPassEncoderSetBindGroup(pass, 0, group, 0, NULL);
      gpu_drawn(pass, of, own, d);
    }
  }
  gpu_frames++;
  gpu_records = count;
  wgpuRenderPassEncoderEnd(pass);
  wgpuRenderPassEncoderRelease(pass);
  // the parts of it that were asked for, as textures
  for (int s = 0; s < nsheets; s++) {
    Layer *of = sheets[s].of;
    for (int k = 0; k < of->nkeeps; k++) {
      Own *to = gpu_own(of, of->keeps[k].id);
      if (!to->texture) continue;
      if (to->format != gpu_format || to->samples > 1 || !copies) {
        fprintf(stderr, "ggg: a part of the frame is kept in a texture of "
                "the format \"screen\", of one sample to a pixel\n");
        continue;
      }
      uint32_t w = to->w < tw ? to->w : tw, h = to->h < th ? to->h : th;
      int32_t x = of->keeps[k].x, y = of->keeps[k].y;
      WGPUTexelCopyTextureInfo source = { 0 }, kept = { 0 };
      source.texture = target;
      source.origin.x = x < 0 ? 0 : (uint32_t)x > tw - w ? tw - w : (uint32_t)x;
      source.origin.y = y < 0 ? 0 : (uint32_t)y > th - h ? th - h : (uint32_t)y;
      kept.texture = to->texture;
      WGPUExtent3D size = { w, h, 1 };
      wgpuCommandEncoderCopyTextureToTexture(encoder, &source, &kept, &size);
    }
    of->nkeeps = 0;
  }
  bool reads = reader && copies && !reading.buffer;
  if (reads) {
    reading.w = tw;
    reading.h = th;
    reading.stride = (tw * 4 + 255) / 256 * 256;
    reading.reader = reader;
    reader = NULL;
    WGPUBufferDescriptor back = { 0 };
    back.size = (uint64_t)reading.stride * th;
    back.usage = WGPUBufferUsage_CopyDst | WGPUBufferUsage_MapRead;
    reading.buffer = wgpuDeviceCreateBuffer(gpu_device, &back);
    WGPUTexelCopyTextureInfo source = { 0 };
    source.texture = target;
    WGPUTexelCopyBufferInfo to = { 0 };
    to.buffer = reading.buffer;
    to.layout.bytesPerRow = reading.stride;
    to.layout.rowsPerImage = th;
    WGPUExtent3D size = { tw, th, 1 };
    wgpuCommandEncoderCopyTextureToBuffer(encoder, &source, &to, &size);
  }
  WGPUCommandBuffer commands = wgpuCommandEncoderFinish(encoder, NULL);
  wgpuQueueSubmit(gpu_queue, 1, &commands);
  wgpuCommandBufferRelease(commands);
  wgpuCommandEncoderRelease(encoder);
  // the GPU does what the frame gave it before the frame is shown: so
  // long the frame took to make
  finished();
  gpu_took = made + (double)(SDL_GetTicksNS() - from) / 1e6;
  if (reads) {
    WGPUBufferMapCallbackInfo told = { 0 };
    told.mode = WGPUCallbackMode_AllowProcessEvents;
    told.callback = on_read;
    wgpuBufferMapAsync(reading.buffer, WGPUMapMode_Read, 0,
                       (size_t)reading.stride * th, told);
  }
  wgpuSurfacePresent(surface);
  wgpuTextureViewRelease(on);
  if (several) wgpuTextureViewRelease(several);
  if (depths) wgpuTextureViewRelease(depths);
  wgpuTextureRelease(target);
  return true;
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
  for (int k = 0; k < 4 && layers[k]; k++) {
    Layer *of = layers[k];
    gpu_unbound(of);
    for (int s = 0; s < SHADERS; s++) {
      if (of->shaders[s].there) forgotten(&of->shaders[s]);
      unwaited(of, s);
    }
    for (uint32_t id = 0; id < of->nowns; id++) {
      if (of->owns[id].buffer) wgpuBufferDestroy(of->owns[id].buffer);
      if (of->owns[id].texture) wgpuTextureDestroy(of->owns[id].texture);
      if (of->owns[id].empty) wgpuTextureDestroy(of->owns[id].empty);
    }
    WGPUBuffer its[4] = { of->screen, of->atlas, of->records, of->extras };
    for (int b = 0; b < 4; b++) if (its[b]) wgpuBufferDestroy(its[b]);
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
  if (gpu_device) wgpuDeviceDestroy(gpu_device);
}
