// bench/c/sieve.c - Eratosthenes' sieve of the numbers below 8,000,000,
// a byte each: each that is still unmarked is a prime, counted, and
// marks its multiples, if its square is below the end
// (bench/sieve.schwa). A test and a jump at every byte.
#include <string.h>
#include "bench.h"

#define SIZE 8000000
#define ROOT 2829   // the least whose square is SIZE or more
static uint8_t marks[SIZE];

void setup(void) {}

static int sieve(void) {
  memset(marks, 0, SIZE);
  int found = 0;
  for (int i = 2; i < SIZE; i++)
    if (!marks[i]) {
      found++;
      if (i < ROOT)
        for (int j = i * i; j < SIZE; j += i) marks[j] = 1;
    }
  return found;
}

double run(int n) {
  int found = 0;
  for (int r = 0; r < n; r++) found += sieve();
  return found;
}
