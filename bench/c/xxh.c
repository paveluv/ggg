// bench/c/xxh.c - xxHash32 over 256 KiB, again and again, each seeded by
// the hash before: four words at a time, each a multiply, a rotate and
// another multiply, the four apart (bench/xxh.schwa).
#include "bench.h"

#define SIZE 262144
#define P1 2654435761u
#define P2 2246822519u
#define P3 3266489917u

static uint32_t words[SIZE / 4];

void setup(void) {
  uint8_t *bytes = (uint8_t *)words;
  uint32_t x = 1;
  for (int i = 0; i < SIZE; i++) {
    x = next(x);
    bytes[i] = x >> 24;
  }
}

static inline uint32_t rotl(uint32_t x, int r) {
  return (x << r) | (x >> (32 - r));
}

static inline uint32_t round_of(uint32_t v, uint32_t word) {
  return rotl(v + word * P2, 13) * P1;
}

static uint32_t xxh(uint32_t seed) {
  uint32_t v1 = seed + P1 + P2, v2 = seed + P2, v3 = seed, v4 = seed - P1;
  for (const uint32_t *p = words; p < words + SIZE / 4; p += 4) {
    v1 = round_of(v1, p[0]);
    v2 = round_of(v2, p[1]);
    v3 = round_of(v3, p[2]);
    v4 = round_of(v4, p[3]);
  }
  uint32_t h = rotl(v1, 1) + rotl(v2, 7) + rotl(v3, 12) + rotl(v4, 18);
  h += SIZE;
  h ^= h >> 15;
  h *= P2;
  h ^= h >> 13;
  h *= P3;
  h ^= h >> 16;
  return h;
}

double run(int n) {
  uint32_t h = 0;
  for (int r = 0; r < n; r++) h = xxh(h);
  return h;
}
