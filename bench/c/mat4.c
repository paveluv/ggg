// bench/c/mat4.c - 1024 products of two 4 by 4 matrices of floats, as a
// game multiplies its transforms: each matrix by columns, and each
// column of the product the sum of a's columns, each times one number
// of b's column, in order (bench/mat4.schwa).
#include "bench.h"

#define COUNT 1024
typedef struct { float m[4][4]; } mat;   // m[column][row]
static mat as[COUNT], bs[COUNT], cs[COUNT];

void setup(void) {
  uint32_t x = 1;
  for (int i = 0; i < COUNT; i++)
    for (int j = 0; j < 4; j++)
      for (int r = 0; r < 4; r++) {
        x = next(x);
        as[i].m[j][r] = unit(x);
        x = next(x);
        bs[i].m[j][r] = unit(x);
      }
}

static void mul(mat *c, const mat *a, const mat *b) {
  for (int j = 0; j < 4; j++)
    for (int r = 0; r < 4; r++)
      c->m[j][r] = a->m[0][r] * b->m[j][0] + a->m[1][r] * b->m[j][1] +
                   a->m[2][r] * b->m[j][2] + a->m[3][r] * b->m[j][3];
}

double run(int n) {
  for (int k = 0; k < n; k++) {
    fence();
    for (int i = 0; i < COUNT; i++) mul(&cs[i], &as[i], &bs[i]);
  }
  double total = 0.0;
  for (int i = 0; i < COUNT; i++)
    for (int j = 0; j < 4; j++)
      for (int r = 0; r < 4; r++) total += cs[i].m[j][r];
  return total;
}
