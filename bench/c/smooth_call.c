// bench/c/smooth_call.c - smoothstep of 16384 floats, a function of a
// few floats each, called for each, never written out
// (bench/smooth-call.schwa).
#include "bench.h"

#define COUNT 16384
static float xs[COUNT], ys[COUNT];

void setup(void) {
  uint32_t x = 1;
  for (int i = 0; i < COUNT; i++) {
    x = next(x);
    xs[i] = unit(x);
  }
}

__attribute__((noinline)) static float smooth(float e0, float e1, float x) {
  float t = (x - e0) / (e1 - e0);
  t = t < 0.0f ? 0.0f : t;
  t = t > 1.0f ? 1.0f : t;
  return t * t * (3.0f - 2.0f * t);
}

double run(int n) {
  for (int r = 0; r < n; r++) {
    fence();
    for (int i = 0; i < COUNT; i++) ys[i] = smooth(0.25f, 0.75f, xs[i]);
  }
  double total = 0.0;
  for (int i = 0; i < COUNT; i++) total += ys[i];
  return total;
}
