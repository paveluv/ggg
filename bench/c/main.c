// bench/c/main.c - times one benchmark of bench/, written in C: its
// setup() once, run(n) once to warm the caches, and then run(n) again
// and again, each timed. It says what run gave and each time, in
// milliseconds, as a line of JSON:
//
//   out/bench/gcc-fnv 1000 7
//   {"result": 1234, "ms": [12.3, 12.1, ...]}
//
// The benchmark is a file of its own, so that nothing of it is written
// out here: run(n) is a call that the compiler can't see into.
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

void setup(void);
double run(int n);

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
  setup();
  double result = run(n);
  printf("{\"result\": %.17g, \"ms\": [", result);
  for (int k = 0; k < times; k++) {
    double began = now();
    double again = run(n);
    double took = now() - began;
    if (again != result) {
      fprintf(stderr, "run %d gave %.17g, and the first %.17g\n", k,
              again, result);
      return 1;
    }
    printf("%s%.4f", k ? ", " : "", took);
  }
  printf("]}\n");
  return 0;
}
