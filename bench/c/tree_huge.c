// bench/c/tree_huge.c - bench/c/tree.c with its nodes in memory that
// is asked to be in pages of 2 MiB, as all of V8's memory for a module
// is here, where a static array is in some: what the pages of the
// walk cost.
#define _GNU_SOURCE
#include <stddef.h>
#include <stdlib.h>
#include <sys/mman.h>
#include "bench.h"

#define COUNT 524288
typedef struct node { int32_t key; struct node *left, *right; } node;
#define PAGE (2 << 20)
#define BYTES ((sizeof(node) * COUNT + PAGE - 1) / PAGE * PAGE)
static node *nodes;
static int used;

void setup(void) {
  nodes = aligned_alloc(PAGE, BYTES);
  madvise(nodes, BYTES, MADV_HUGEPAGE);
}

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
