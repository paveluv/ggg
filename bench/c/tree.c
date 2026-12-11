// bench/c/tree.c - a binary tree of 524,288 random keys, made by
// inserting each, and then each key found again, the depth that it is
// at added up (bench/tree.schwa): a walk through records by the places
// in them, a test and a jump at each. A node is 24 bytes here, its
// two pointers 8 each, and 12 in WebAssembly's memory, where they are 4.
#include <stddef.h>
#include "bench.h"

#define COUNT 524288
typedef struct node { int32_t key; struct node *left, *right; } node;
static node nodes[COUNT];
static int used;

void setup(void) {}

static node *fresh(int32_t key) {
  node *n = &nodes[used++];
  n->key = key;
  n->left = NULL;
  n->right = NULL;
  return n;
}

static void insert(node *at, int32_t key) {
  for (;;) {
    if (key < at->key) {
      if (at->left) at = at->left;
      else {
        at->left = fresh(key);
        return;
      }
    } else if (key > at->key) {
      if (at->right) at = at->right;
      else {
        at->right = fresh(key);
        return;
      }
    } else return;
  }
}

static int depth_of(node *at, int32_t key) {
  int d = 1;
  while (at) {
    if (key == at->key) return d;
    d++;
    at = key < at->key ? at->left : at->right;
  }
  return 0;
}

double run(int n) {
  double total = 0.0;
  for (int r = 0; r < n; r++) {
    used = 0;
    uint32_t x = next(r);
    node *root = fresh((int32_t)x);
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
