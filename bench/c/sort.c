// bench/c/sort.c - quicksort of a million random whole numbers: the
// middle one the pivot, Hoare's partition, the smaller part sorted by
// a call and the larger by going round again, and an insertion sort
// for 16 or fewer (bench/sort.schwa). Tests and jumps, and calls.
#include "bench.h"

#define COUNT 1000000
static int32_t keys[COUNT];

void setup(void) {}

static void sort(int32_t *a, int lo, int hi) {   // a[lo] to a[hi]
  while (hi - lo > 16) {
    int32_t pivot = a[lo + (hi - lo) / 2];
    int i = lo, j = hi;
    while (i <= j) {
      while (a[i] < pivot) i++;
      while (a[j] > pivot) j--;
      if (i <= j) {
        int32_t t = a[i];
        a[i] = a[j];
        a[j] = t;
        i++;
        j--;
      }
    }
    if (j - lo < hi - i) {
      sort(a, lo, j);
      lo = i;
    } else {
      sort(a, i, hi);
      hi = j;
    }
  }
  for (int i = lo + 1; i <= hi; i++) {
    int32_t v = a[i];
    int j = i - 1;
    while (j >= lo && a[j] > v) {
      a[j + 1] = a[j];
      j--;
    }
    a[j + 1] = v;
  }
}

double run(int n) {
  uint32_t x = 1;
  for (int r = 0; r < n; r++) {
    for (int i = 0; i < COUNT; i++) {
      x = next(x);
      keys[i] = (int32_t)x;
    }
    sort(keys, 0, COUNT - 1);
  }
  uint32_t h = 0;
  for (int i = 0; i < COUNT; i++) h = h * 31u + (uint32_t)keys[i];
  return h;
}
