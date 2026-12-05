// host/c/native/vectors.h - a vector's type, ahead of the C that wasm2c
// writes of a module. Its header names the type, of a function that
// returns several vectors, before its code has said what the type is:
// this says it first, the same way, and is read before either.

#ifndef GGG_NATIVE_VECTORS_H
#define GGG_NATIVE_VECTORS_H

#include <simde/wasm/simd128.h>

typedef simde_v128_t v128;

#endif
