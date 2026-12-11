// bench/c/fnv.c - FNV-1a, 32 bits, over 256 KiB, again and again: a byte
// read, an xor and a multiply, each on the one before (bench/fnv.schwa).
#include "bench.h"

#define SIZE 262144
static uint8_t bytes[SIZE];

void setup(void) {
  uint32_t x = 1;
  for (int i = 0; i < SIZE; i++) {
    x = next(x);
    bytes[i] = x >> 24;
  }
}

static uint32_t hash(uint32_t h) {
  for (int i = 0; i < SIZE; i++) h = (h ^ bytes[i]) * 16777619u;
  return h;
}

double run(int n) {
  uint32_t h = 2166136261u;
  for (int r = 0; r < n; r++) h = hash(h);
  return h;
}
