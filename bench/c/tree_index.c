// bench/c/tree_index.c - bench/c/tree.c with a node's two links 32-bit
// numbers, each one more than the index of the node that it is to, and
// 0 for none, where tree.c's are pointers: a node is then 12 bytes, as
// bench/tree.schwa's is, of places that are 4 bytes in WebAssembly's
// memory. What the size of a node costs.
#include "bench.h"

#define COUNT 524288
typedef struct { int32_t key; uint32_t left, right; } node;
static node nodes[COUNT + 1];   // nodes[0] is none
static uint32_t used;

void setup(void) {}

static uint32_t fresh(int32_t key) {
  uint32_t n = ++used;
  nodes[n].key = key;
  nodes[n].left = 0;
  nodes[n].right = 0;
  return n;
}

static void insert(uint32_t at, int32_t key) {
  for (;;) {
    node *a = &nodes[at];
    if (key < a->key) {
      if (a->left) at = a->left;
      else {
        uint32_t n = fresh(key);
        nodes[at].left = n;
        return;
      }
    } else if (key > a->key) {
      if (a->right) at = a->right;
      else {
        uint32_t n = fresh(key);
        nodes[at].right = n;
        return;
      }
    } else return;
  }
}

static int depth_of(uint32_t at, int32_t key) {
  int d = 1;
  while (at) {
    node *a = &nodes[at];
    if (key == a->key) return d;
    d++;
    at = key < a->key ? a->left : a->right;
  }
  return 0;
}

double run(int n) {
  double total = 0.0;
  for (int r = 0; r < n; r++) {
    used = 0;
    uint32_t x = next(r);
    uint32_t root = fresh((int32_t)x);
    for (int i = 1; i < COUNT; i++) {
      x = next(x);
      insert(root, (int32_t)x);
    }
    int depths = 0;
    x = next(r);
    for (int i = 0; i < COUNT; i++) {
      depths += depth_of(root, (int32_t)x);
      x = next(x);
    }
    total += depths;
  }
  return total;
}
