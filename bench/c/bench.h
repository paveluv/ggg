// bench/c/bench.h - what each benchmark in C has: the two functions
// that bench/c/main.c calls, the numbers that make its inputs, and a
// fence between rounds of work.
#include <math.h>
#include <stdint.h>

void setup(void);
double run(int n);

// The next of a sequence of numbers that look random, the same in C and
// in schwa: x * 1664525 + 1013904223, as 32 bits.
static inline uint32_t next(uint32_t x) { return x * 1664525u + 1013904223u; }

// A float in [0, 1), of the top 24 bits of such a number.
static inline float unit(uint32_t x) {
  return (float)(x >> 8) * (1.0f / 16777216.0f);
}

// A round of work that reads what is in memory and gives the same
// answer each time could be done once by gcc, which sees that nothing
// between the rounds writes there; this says that anything may have.
// It is no instruction. WebAssembly's engines do no such thing, and the
// schwa has none.
#define fence() __asm__ volatile("" ::: "memory")
