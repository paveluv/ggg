// bench/c/dot4.c - the dot product of two rows of 16384 floats, in four
// sums, one of every fourth product, added together at the end: the
// order that four lanes of a vector add in (bench/dot4.schwa). gcc
// makes the four one vector.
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

static float dot4(void) {
  float s[4] = {0.0f, 0.0f, 0.0f, 0.0f};
  for (int i = 0; i < COUNT; i += 4)
    for (int k = 0; k < 4; k++) s[k] += xs[i + k] * ys[i + k];
  return (s[0] + s[1]) + (s[2] + s[3]);
}

double run(int n) {
  double total = 0.0;
  for (int r = 0; r < n; r++) {
    fence();
    total += dot4();
  }
  return total;
}
