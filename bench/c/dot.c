// bench/c/dot.c - the dot product of two rows of 16384 floats, one sum
// that each product is added to in turn (bench/dot.schwa). Without
// leave to add in another order (-ffast-math), gcc can't do four at
// once either.
#include "bench.h"

#define COUNT 16384
static float xs[COUNT], ys[COUNT];

void setup(void) {
  uint32_t x = 1;
  for (int i = 0; i < COUNT; i++) {
    x = next(x);
    xs[i] = unit(x);
    x = next(x);
    ys[i] = unit(x);
  }
}

static float dot(void) {
  float s = 0.0f;
  for (int i = 0; i < COUNT; i++) s += xs[i] * ys[i];
  return s;
}

double run(int n) {
  double total = 0.0;
  for (int r = 0; r < n; r++) {
    fence();
    total += dot();
  }
  return total;
}
