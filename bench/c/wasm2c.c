// bench/c/wasm2c.c - times one benchmark of bench/ as schwa wrote it,
// a WebAssembly module that wabt's wasm2c made into C (module.h, of
// `wasm2c -n bench`), and gcc compiled: no engine, and the module's
// memory guarded by pages that no one may touch, as V8's is, so that
// no read is checked by an instruction. It says what bench/c/main.c
// says, the same way.
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include "module.h"

static double now(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return t.tv_sec * 1e3 + t.tv_nsec / 1e6;
}

int main(int argc, char **argv) {
  if (argc < 2) {
    fprintf(stderr, "usage: %s n [times]\n", argv[0]);
    return 2;
  }
  int n = atoi(argv[1]);
  int times = argc > 2 ? atoi(argv[2]) : 7;
  wasm_rt_init();
  static w2c_bench module;
  wasm2c_bench_instantiate(&module);
  w2c_bench_setup(&module);
  double result = w2c_bench_run(&module, n);
  printf("{\"result\": %.17g, \"ms\": [", result);
  for (int k = 0; k < times; k++) {
    double began = now();
    double again = w2c_bench_run(&module, n);
    double took = now() - began;
    if (again != result) {
      fprintf(stderr, "run %d gave %.17g, and the first %.17g\n", k,
              again, result);
      return 1;
    }
    printf("%s%.4f", k ? ", " : "", took);
  }
  printf("]}\n");
  wasm2c_bench_free(&module);
  wasm_rt_free();
  return 0;
}
