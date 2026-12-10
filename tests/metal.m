// tests/metal.m - has Metal take shaders that the compiler wrote in its
// language (schwa/msl.schwa), with no window and no host: the tool of
// tests/msl.mjs, which builds it where there is a Mac.
//
//   metal FILE...
//
// compiles each file, one shader's text, and makes its pipeline if it
// computes: a line each, "ok FILE" or "refused FILE" and why.
//
//   metal --run FILE ACROSS DOWN DEEP [--with A,B,C,D] NAME=WORDS... \
//     --read NAME WORDS...
//
// runs one that computes for each cell of a grid, as a host does: the
// memories it asks for by name are buffers, NAME=#N one of N words of
// 0 and NAME=1,2,3 one of those words; a run's four numbers are 0
// unless said. Then the first words of each buffer that is to be read
// are written, a line of whole numbers each.

#import <Foundation/Foundation.h>
#import <Metal/Metal.h>

#define SIZES_BUFFER 30
#define SIZES_GROUPS 32

static id<MTLLibrary> made(id<MTLDevice> device, const char *file,
                           NSString **text) {
  NSError *error = nil;
  *text = [NSString stringWithContentsOfFile:@(file)
                                    encoding:NSUTF8StringEncoding
                                       error:&error];
  if (!*text) {
    printf("refused %s\nno such file\n", file);
    return nil;
  }
  MTLCompileOptions *options = [MTLCompileOptions new];
  if (@available(macOS 15.0, *)) {
    options.mathMode = MTLMathModeSafe;
  } else {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    options.fastMathEnabled = NO;
#pragma clang diagnostic pop
  }
  id<MTLLibrary> library = [device newLibraryWithSource:*text
                                                options:options
                                                  error:&error];
  if (!library) {
    printf("refused %s\n%s\n", file, error.localizedDescription.UTF8String);
  }
  return library;
}

static id<MTLBuffer> buffer_of(id<MTLDevice> device, const char *words) {
  if (words[0] == '#') {
    return [device newBufferWithLength:(NSUInteger)atoi(words + 1) * 4
                               options:MTLResourceStorageModeShared];
  }
  NSArray<NSString *> *each = [@(words) componentsSeparatedByString:@","];
  id<MTLBuffer> buffer =
    [device newBufferWithLength:each.count * 4
                        options:MTLResourceStorageModeShared];
  int32_t *to = buffer.contents;
  for (NSUInteger k = 0; k < each.count; k++) to[k] = each[k].intValue;
  return buffer;
}

static int run(id<MTLDevice> device, int argc, char **argv) {
  if (argc < 6) return 2;
  NSString *text;
  id<MTLLibrary> library = made(device, argv[2], &text);
  if (!library) return 1;
  NSError *error = nil;
  id<MTLFunction> cs = [library newFunctionWithName:@"cs"];
  id<MTLComputePipelineState> pipeline = cs
    ? [device newComputePipelineStateWithFunction:cs error:&error] : nil;
  if (!pipeline) {
    printf("refused %s\n%s\n", argv[2],
           cs ? error.localizedDescription.UTF8String : "no function cs");
    return 1;
  }
  uint32_t grid[4] = {
    (uint32_t)atoi(argv[3]), (uint32_t)atoi(argv[4]), (uint32_t)atoi(argv[5]),
    0,
  };
  float with[4] = { 0, 0, 0, 0 };
  NSMutableDictionary<NSString *, id<MTLBuffer>> *memories =
    [NSMutableDictionary new];
  int at = 6;
  for (; at < argc && strcmp(argv[at], "--read"); at++) {
    if (!strcmp(argv[at], "--with") && at + 1 < argc) {
      sscanf(argv[++at], "%f,%f,%f,%f", &with[0], &with[1], &with[2],
             &with[3]);
      continue;
    }
    char *is = strchr(argv[at], '=');
    if (!is) return 2;
    NSString *name = [[NSString alloc] initWithBytes:argv[at]
                                              length:is - argv[at]
                                            encoding:NSUTF8StringEncoding];
    memories[name] = buffer_of(device, is + 1);
  }
  id<MTLCommandQueue> queue = [device newCommandQueue];
  id<MTLCommandBuffer> commands = [queue commandBuffer];
  id<MTLComputeCommandEncoder> pass = [commands computeCommandEncoder];
  [pass setComputePipelineState:pipeline];
  // what the shader says to its host, the lines ahead of its text
  NSUInteger group[3] = { 8, 8, 1 };
  uint32_t sizes[SIZES_GROUPS + 3] = { 0 };
  for (NSString *line in [text componentsSeparatedByString:@"\n"]) {
    if (![line hasPrefix:@"//! "]) continue;
    NSArray<NSString *> *w = [line componentsSeparatedByString:@" "];
    if ([w[1] isEqual:@"group"] && w.count > 4) {
      for (int k = 0; k < 3; k++) group[k] = w[k + 2].intValue;
    } else if ([w[1] isEqual:@"memory"] && w.count > 3) {
      NSUInteger k = w[2].intValue;
      if ([w[3] isEqual:@"with"]) {
        [pass setBytes:with length:16 atIndex:k];
      } else if ([w[3] isEqual:@"grid"]) {
        [pass setBytes:grid length:16 atIndex:k];
      } else if (memories[w[3]]) {
        [pass setBuffer:memories[w[3]] offset:0 atIndex:k];
        if (k < SIZES_GROUPS) sizes[k] = (uint32_t)(memories[w[3]].length / 4);
      } else {
        printf("refused %s\nno memory %s is given\n", argv[2],
               w[3].UTF8String);
        return 1;
      }
    }
  }
  // in groups of cells: those past the grid are not run
  NSUInteger groups[3];
  for (int k = 0; k < 3; k++) {
    groups[k] = (grid[k] + group[k] - 1) / group[k];
    if (!groups[k]) groups[k] = 1;
    sizes[SIZES_GROUPS + k] = (uint32_t)groups[k];
  }
  [pass setBytes:sizes length:sizeof sizes atIndex:SIZES_BUFFER];
  [pass dispatchThreadgroups:MTLSizeMake(groups[0], groups[1], groups[2])
       threadsPerThreadgroup:MTLSizeMake(group[0], group[1], group[2])];
  [pass endEncoding];
  [commands commit];
  [commands waitUntilCompleted];
  if (commands.status != MTLCommandBufferStatusCompleted) {
    printf("refused %s\n%s\n", argv[2],
           commands.error.localizedDescription.UTF8String);
    return 1;
  }
  for (at++; at + 1 < argc; at += 2) {
    id<MTLBuffer> from = memories[@(argv[at])];
    if (!from) return 2;
    const int32_t *words = from.contents;
    NSUInteger count = (NSUInteger)atoi(argv[at + 1]);
    if (count > from.length / 4) count = from.length / 4;
    for (NSUInteger k = 0; k < count; k++) {
      printf(k ? " %d" : "%d", words[k]);
    }
    printf("\n");
  }
  return 0;
}

int main(int argc, char **argv) {
  @autoreleasepool {
    id<MTLDevice> device = MTLCreateSystemDefaultDevice();
    if (!device) {
      fprintf(stderr, "metal: no GPU\n");
      return 3;
    }
    if (argc > 1 && !strcmp(argv[1], "--run")) return run(device, argc, argv);
    int wrong = 0;
    for (int k = 1; k < argc; k++) {
      NSString *text;
      id<MTLLibrary> library = made(device, argv[k], &text);
      NSError *error = nil;
      // one that computes is made all the way: its pipeline says what
      // its text alone does not
      id<MTLFunction> cs = [library newFunctionWithName:@"cs"];
      if (library && cs
          && ![device newComputePipelineStateWithFunction:cs error:&error]) {
        printf("refused %s\n%s\n", argv[k],
               error.localizedDescription.UTF8String);
        library = nil;
      }
      if (library && !cs && (![library newFunctionWithName:@"vs"]
                             || ![library newFunctionWithName:@"fs"])) {
        printf("refused %s\nit has no function vs, or none fs\n", argv[k]);
        library = nil;
      }
      if (library) printf("ok %s\n", argv[k]);
      else wrong++;
    }
    return wrong ? 1 : 0;
  }
}
