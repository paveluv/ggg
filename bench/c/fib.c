// bench/c/fib.c - Fibonacci's numbers by the definition, two calls for
// each (bench/fib.schwa): a call and a return, and little else.
#include "bench.h"

void setup(void) {}

static int fib(int n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }

double run(int n) { return fib(n); }
