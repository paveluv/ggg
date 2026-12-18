/* host/c/program.c - the host of a command-line program that is built to
 * run with no engine: the program's module is made into C (wabt's
 * wasm2c, as the module "program"), and that C is compiled with this
 * file into one binary. ./build schwac-native makes the compiler so.
 *
 * It provides what host/node/node.mjs does of the groups "host", "args" and
 * "file" of ggg/host.schwa: a log, the arguments, a file's size, reading
 * and writing one, and the list of a folder (folder.h). The program's
 * "main" is called once, and what it returns is the status. A trap is
 * a failure, said with status 70, as tools/run.mjs has it. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

#include "folder.h"
#include "program.h"
#include "wasm-rt-impl.h"

static w2c_program program;
static int given_count;
static char** given;

/* Check the complete range before accessing the program's memory. */
static u8* address(u64 at, u64 bytes) {
  wasm_rt_memory_t* memory = w2c_program_memory(&program);
  if (!memory->data || at > memory->size || bytes > memory->size - at) {
    wasm_rt_trap(WASM_RT_TRAP_OOB);
  }
  return memory->data + (size_t)at;
}

static const u8* string_bytes(u32 at, u32* length) {
  memcpy(length, address(at, sizeof *length), sizeof *length);
  return address((u64)at + sizeof *length, *length);
}

/* A string in the program's memory is its length, then its bytes. This
 * returns one as a C string, which the caller frees. */
static char* string_at(u32 at) {
  u32 length;
  const u8* bytes = string_bytes(at, &length);
  if ((u64)length + 1 > SIZE_MAX) wasm_rt_trap(WASM_RT_TRAP_OOB);
  char* s = malloc((size_t)length + 1);
  if (!s) abort();
  memcpy(s, bytes, length);
  s[length] = 0;
  return s;
}

/* "host" */

void w2c_host_log(struct w2c_host* host, u32 s) {
  u32 length;
  (void)host;
  const u8* bytes = string_bytes(s, &length);
  fwrite(bytes, 1, length, stdout);
  fputc('\n', stdout);
}

/* What a program that is interruptible asks when the word it looks at
 * was raised: bit 1 is to stop, and nothing raises it here. */
u32 w2c_host_attention(struct w2c_host* host, u32 raised) {
  (void)host;
  return raised & 1;
}

/* "args": the arguments that the program was run with */

u32 w2c_args_count(struct w2c_args* args) {
  (void)args;
  return (u32)given_count;
}

u32 w2c_args_size(struct w2c_args* args, u32 i) {
  (void)args;
  return i < (u32)given_count ? (u32)strlen(given[i]) : 0;
}

void w2c_args_read(struct w2c_args* args, u32 i, u32 at) {
  (void)args;
  if (i < (u32)given_count) {
    size_t length = strlen(given[i]);
    memcpy(address(at, length), given[i], length);
  }
}

/* "file": a file's size, or -1 if there is none; its bytes read into
 * memory, as many as were read, or -1; and bytes of memory written as
 * a file, 0 if they were, or -1. */

u32 w2c_file_size(struct w2c_file* file, u32 path) {
  char* name = string_at(path);
  struct stat st;
  u32 size = (u32)-1;
  (void)file;
  if (stat(name, &st) == 0 && S_ISREG(st.st_mode)) size = (u32)st.st_size;
  free(name);
  return size;
}

u32 w2c_file_read(struct w2c_file* file, u32 path, u32 at, u32 bytes) {
  u8* to = address(at, bytes);
  char* name = string_at(path);
  FILE* f = fopen(name, "rb");
  u32 n;
  (void)file;
  free(name);
  if (!f) return (u32)-1;
  n = (u32)fread(to, 1, bytes, f);
  fclose(f);
  return n;
}

u32 w2c_file_write(struct w2c_file* file, u32 path, u32 at, u32 bytes) {
  const u8* from = address(at, bytes);
  char* name = string_at(path);
  FILE* f = fopen(name, "wb");
  size_t n;
  (void)file;
  free(name);
  if (!f) return (u32)-1;
  n = fwrite(from, 1, bytes, f);
  return (fclose(f) == 0 && n == bytes) ? 0 : (u32)-1;
}

/* The list of a folder, if it fits in `bytes` at `at`: how many bytes it
 * is, or -1 if there is no folder at the path. A program that lists none
 * does not import this, and it is not called. */
u32 w2c_file_list(struct w2c_file* file, u32 path, u32 at, u32 bytes) {
  char* name = string_at(path);
  size_t size = 0;
  u8* list = folder_listing(name, &size);
  u32 said = list && size <= 0x7fffffff ? (u32)size : (u32)-1;
  (void)file;
  free(name);
  if (list && size <= bytes) memcpy(address(at, size), list, size);
  free(list);
  return said;
}

int main(int argc, char** argv) {
  wasm_rt_trap_t trap;
  given_count = argc - 1;
  given = argv + 1;
  wasm_rt_init();
  trap = wasm_rt_impl_try();
  if (trap != 0) {
    fprintf(stderr, "%s: %s\n", argv[0], wasm_rt_strerror(trap));
    return 70;
  }
  wasm2c_program_instantiate(&program, NULL, NULL, NULL);
  return (int)w2c_program_main(&program);
}
