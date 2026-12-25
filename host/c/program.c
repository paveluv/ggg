/* host/c/program.c - the host of a command-line program that is built to
 * run with no engine: the program's module is made into C (wabt's
 * wasm2c, as the module "program"), and that C is compiled with this
 * file into one binary. ./build schwac-native makes the compiler so.
 *
 * It provides what host/node/node.mjs does of the groups "host", "args",
 * "file" and "net" of ggg/host.schwa: a log, the time, random bytes,
 * the arguments, a file's size, reading and writing one, files open (the
 * standard input, output and error, and files opened) read and written a
 * piece at a time, why a call of these failed (files.h), the list of a
 * folder (folder.h), and connections and names looked up (net.h), whose
 * wait truly sleeps. The program's "main" is called once, and what it
 * returns is the status. A trap is a failure, said with status 70, as
 * tools/run.mjs has it.
 *
 * A pipe whose reader is gone makes a write fail, and does not end the
 * program, as under Node: the program says what then.
 *
 * A module whose memory is shared has its threads, "thread" of
 * ggg/host.schwa: each is a thread of the system's with an instance of
 * its own, on the memory that this makes, as a worker is under Node. A
 * thread has no network, as on every host. A trap in one ends the
 * program, as one in the first thread does.
 *
 * A trap says which of the module's functions it was in, by their
 * names (frames.h), unless the binary was stripped of them.
 *
 * wasm2c gives its function that makes an instance a parameter for each
 * group that the module imports from: the build says how many, as
 * INSTANTIATE in instantiate.h, and says there whether the module's
 * memory is the host's to make (HOST_MEMORY) and whether it starts
 * threads (THREADS). */
#ifndef _GNU_SOURCE                     /* sched_getaffinity, frames.h */
#define _GNU_SOURCE
#endif
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <errno.h>
#include <pthread.h>
#include <signal.h>
#include <sys/resource.h>
#include <time.h>
#include <unistd.h>
#ifdef __linux__
#include <sched.h>
#endif
#ifdef __APPLE__
#include <mach/mach.h>
#endif

#include "files.h"
#include "folder.h"
#include "frames.h"
#include "net.h"
#include "program.h"
#include "instantiate.h"
#include "wasm-rt-exceptions.h"
#include "wasm-rt-impl.h"

/* the groups, of which a program imports from some: the functions of
 * all of them are here all the same */
struct w2c_host;
struct w2c_args;
struct w2c_file;
struct w2c_thread;
struct w2c_net;
struct w2c_compiler;

/* the commit that the program was built at, which the build says */
#ifndef GGG_BUILT
#define GGG_BUILT ""
#endif

static w2c_program program;
static const char* called;              /* what the program was run as */
static int given_count;
static char** given;
static _Thread_local int a_thread;      /* one that the program started */

#ifdef HOST_MEMORY
/* the memory that the threads share, which the host makes, of the size
 * that the module says; it never moves */
static wasm_rt_shared_memory_t shared;

wasm_rt_shared_memory_t* w2c_host_memory(struct w2c_host* host) {
  (void)host;
  return &shared;
}
#endif

/* Check the complete range before accessing the program's memory. */
static u8* address(u64 at, u64 bytes) {
#ifdef HOST_MEMORY
  u8* data = (u8*)shared.data;
  u64 size = __atomic_load_n(&shared.size, __ATOMIC_ACQUIRE);
#else
  wasm_rt_memory_t* memory = w2c_program_memory(&program);
  u8* data = memory->data;
  u64 size = memory->size;
#endif
  if (!data || at > size || bytes > size - at) {
    wasm_rt_trap(WASM_RT_TRAP_OOB);
  }
  return data + (size_t)at;
}

/* ---- a trap
 *
 * wasm2c's code calls this where it traps, as WASM_RT_TRAP_HANDLER
 * (the build says so to all of it): it takes the return addresses, and
 * jumps to where the thread called into the module. A trap by a page
 * that nobody may touch comes here in the system's signal, on a stack
 * of its own, which the thread is given room enough on to walk the
 * other (room_for_traps). */
static _Thread_local wasm_rt_jmp_buf caught;
static _Thread_local Frames at_trap;

void ggg_trapped(wasm_rt_trap_t code) {
  frames_take(&at_trap);
  WASM_RT_LONGJMP(caught, code);
}

static void room_for_traps(void) {
  static const size_t room = 1 << 16;
  stack_t stack = { malloc(room), 0, room };
  if (stack.ss_sp) sigaltstack(&stack, NULL);
}

/* Says what a trap was, and in what functions, and returns the status
 * that a program ends with then. */
static int said_trap(wasm_rt_trap_t trap) {
  fflush(stdout);
  fprintf(stderr, "%s: %s\n", called, wasm_rt_strerror(trap));
  frames_say(&at_trap, "w2c_program_", stderr);
  return 70;
}

/* Calls into the module, with a trap caught: (CALLED_IN code) is the
 * code, and its trap is said, and the program ends. */
#define CALLED_IN(code)                                              \
  do {                                                               \
    wasm_rt_trap_t trap;                                             \
    WASM_RT_SAVE_STACK_DEPTH();                                      \
    wasm_rt_set_unwind_target(&caught);                              \
    trap = WASM_RT_SETJMP(caught);                                   \
    if (trap != 0) exit(said_trap(trap));                            \
    code;                                                            \
  } while (0)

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

/* The commit that the program was built at, if it fits: how long it
 * is. */
u32 w2c_host_built(struct w2c_host* host, u32 at, u32 bytes) {
  u32 length = (u32)strlen(GGG_BUILT);
  (void)host;
  if (length <= bytes) memcpy(address(at, length), GGG_BUILT, length);
  return length;
}

/* A standalone compiler has no embedding requesting a cooperative stop.
 * Ctrl-C keeps its usual process-level behavior. */
u32 w2c_compiler_cancelled(struct w2c_compiler* compiler) {
  (void)compiler;
  return 0;
}

/* What a program that is interruptible asks when the word it looks at
 * was raised: bit 1 is to stop, and nothing raises it here. */
u32 w2c_host_attention(struct w2c_host* host, u32 raised) {
  (void)host;
  return raised & 1;
}

/* The time, in milliseconds since 1970, as JavaScript's Date has it:
   the system's clock when it was first asked, and how long since then
   by a clock that is never set, as performance.timeOrigin +
   performance.now() is in JavaScript. So the time between two is what
   passed, whatever the system's clock was set to meanwhile. */
f64 w2c_host_now(struct w2c_host* host) {
  static f64 origin = -1;
  struct timespec now;
  (void)host;
  clock_gettime(CLOCK_MONOTONIC, &now);
  f64 since = (f64)now.tv_sec * 1e3 + (f64)now.tv_nsec / 1e6;
  if (origin < 0) {
    struct timespec wall;
    clock_gettime(CLOCK_REALTIME, &wall);
    origin = (f64)wall.tv_sec * 1e3 + (f64)wall.tv_nsec / 1e6 - since;
  }
  return origin + since;
}

/* Writes `bytes` random bytes at `at`, of the system's: how many. */
u32 w2c_host_random(struct w2c_host* host, u32 at, u32 bytes) {
  (void)host;
  return (u32)net_random(address(at, bytes), bytes);
}

/* "net": connections and names looked up (net.h), in the first thread
 * only */

u32 w2c_net_lookup(struct w2c_net* net, u32 name) {
  char* text;
  u32 h;
  (void)net;
  if (a_thread) return 0;
  text = string_at(name);
  h = (u32)net_lookup(text);
  free(text);
  return h;
}

u32 w2c_net_open(struct w2c_net* net, u32 kind, u32 at, u32 port) {
  if (a_thread) return 0;
  (void)net;
  return (u32)net_open((int32_t)kind, address(at, 16), (int32_t)port);
}

u32 w2c_net_send(struct w2c_net* net, u32 h, u32 at, u32 bytes) {
  if (a_thread) return 0;
  (void)net;
  return (u32)net_send((int32_t)h, address(at, bytes), bytes);
}

u32 w2c_net_receive(struct w2c_net* net, u32 h, u32 at, u32 room) {
  if (a_thread) return 0;
  (void)net;
  return (u32)net_receive((int32_t)h, address(at, room), room);
}

void w2c_net_close(struct w2c_net* net, u32 h) {
  if (a_thread) return;
  (void)net;
  net_close((int32_t)h);
}

u32 w2c_net_wait(struct w2c_net* net, u32 ms) {
  if (a_thread) return 0;
  (void)net;
  return (u32)net_wait((int32_t)ms);
}

/* a browser's own: a program has connections, and none of this */
u32 w2c_net_fetch(struct w2c_net* net, u32 url, u32 head, u32 head_size,
                  u32 body, u32 body_size) {
  (void)net;
  (void)url;
  (void)head;
  (void)head_size;
  (void)body;
  (void)body_size;
  return 0;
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

/* "file" (files.h): whole files by their paths, and files open. Where
 * the bytes are in the program's memory is looked at first. */

u32 w2c_file_size(struct w2c_file* file, u32 path) {
  char* name = string_at(path);
  u32 said = files_size(name);
  (void)file;
  free(name);
  return said;
}

u32 w2c_file_read(struct w2c_file* file, u32 path, u32 at, u32 bytes) {
  u8* to = address(at, bytes);
  char* name = string_at(path);
  u32 said = files_read(name, to, bytes);
  (void)file;
  free(name);
  return said;
}

u32 w2c_file_write(struct w2c_file* file, u32 path, u32 at, u32 bytes) {
  u8* from = address(at, bytes);
  char* name = string_at(path);
  u32 said = files_write(name, from, bytes);
  (void)file;
  free(name);
  return said;
}

u32 w2c_file_error(struct w2c_file* file) {
  (void)file;
  return file_failure;
}

u32 w2c_file_error0x2Dcode(struct w2c_file* file) {
  (void)file;
  return file_failure_code;
}

u32 w2c_file_open(struct w2c_file* file, u32 path, u32 how) {
  char* name = string_at(path);
  u32 said = files_open(name, how);
  (void)file;
  free(name);
  return said;
}

u32 w2c_file_take(struct w2c_file* file, u32 h, u32 at, u32 bytes) {
  (void)file;
  return files_take(h, address(at, bytes), bytes);
}

u32 w2c_file_take0x2Dfrom(struct w2c_file* file, u32 h, u64 from, u32 at,
                         u32 bytes) {
  (void)file;
  return files_take_from(h, from, address(at, bytes), bytes);
}

f64 w2c_file_how0x2Dlong(struct w2c_file* file, u32 h) {
  (void)file;
  return files_how_long(h);
}

u32 w2c_file_put(struct w2c_file* file, u32 h, u32 at, u32 bytes) {
  (void)file;
  return files_put(h, address(at, bytes), bytes);
}

u32 w2c_file_close(struct w2c_file* file, u32 h) {
  (void)file;
  return files_close(h);
}

u32 w2c_file_remove(struct w2c_file* file, u32 path) {
  char* name = string_at(path);
  u32 said = files_remove(name);
  (void)file;
  free(name);
  return said;
}

u32 w2c_file_rename(struct w2c_file* file, u32 from, u32 to) {
  char* was = string_at(from);
  char* is = string_at(to);
  u32 said = files_rename(was, is);
  (void)file;
  free(was);
  free(is);
  return said;
}

u32 w2c_file_make0x2Dfolder(struct w2c_file* file, u32 path) {
  char* name = string_at(path);
  u32 said = files_make_folder(name);
  (void)file;
  free(name);
  return said;
}

/* The list of a folder, if it fits in `bytes` at `at`: how many bytes it
 * is, or -1 if there is no folder at the path. A program that lists none
 * does not import this, and it is not called. */
u32 w2c_file_list(struct w2c_file* file, u32 path, u32 at, u32 bytes) {
  char* name = string_at(path);
  size_t size = 0;
  u8* list = folder_listing(name, &size);
  u32 said = list && size <= 0x7fffffff ? (u32)size : file_failed(errno);
  (void)file;
  free(name);
  if (list && size <= bytes) memcpy(address(at, size), list, size);
  free(list);
  return said;
}

/* "thread" */

#ifdef THREADS
typedef struct {
  u32 body, arg;
} Job;

/* A thread: an instance of its own, made on the shared memory, which
 * calls what the module exports as "thread", and is over when that
 * returns. */
static void* thread_run(void* given_job) {
  Job job = *(Job*)given_job;
  w2c_program* instance = calloc(1, sizeof *instance);
  free(given_job);
  if (!instance) abort();
  a_thread = 1;
  wasm_rt_init_thread();
  room_for_traps();
  CALLED_IN({
    INSTANTIATE(instance);
    w2c_program_thread(instance, job.body, job.arg);
  });
  return NULL;
}

void w2c_thread_start(struct w2c_thread* thread, u32 body, u32 arg) {
  Job* job = malloc(sizeof *job);
  pthread_attr_t attributes;
  pthread_t made;
  (void)thread;
  if (!job) abort();
  job->body = body;
  job->arg = arg;
  /* the stack that the first thread has, where musl would give 128 KB */
  pthread_attr_init(&attributes);
  pthread_attr_setstacksize(&attributes, 8 << 20);
  pthread_attr_setdetachstate(&attributes, PTHREAD_CREATE_DETACHED);
  if (pthread_create(&made, &attributes, thread_run, job) != 0) abort();
  pthread_attr_destroy(&attributes);
}
#endif

/* How many threads the machine can run at once: of its processors,
 * those that this program may run on, as Node's availableParallelism
 * says. */
u32 w2c_thread_cores(struct w2c_thread* thread) {
  long cores = sysconf(_SC_NPROCESSORS_ONLN);
  (void)thread;
#ifdef __linux__
  cpu_set_t may;
  if (sched_getaffinity(0, sizeof may, &may) == 0) cores = CPU_COUNT(&may);
#endif
  return cores > 0 ? (u32)cores : 1;
}

#if WASM_RT_MEMCHECK_GUARD_PAGES
/* How many bytes of addresses the program has already, of those that it
 * may have: a Mac's has hundreds of GB as it begins, the system's own,
 * and its limit counts them. Linux's are too few to count. */
static rlim_t addresses_had(void) {
#ifdef __APPLE__
  struct mach_task_basic_info info;
  mach_msg_type_number_t count = MACH_TASK_BASIC_INFO_COUNT;
  if (task_info(mach_task_self(), MACH_TASK_BASIC_INFO, (task_info_t)&info,
                &count) == KERN_SUCCESS) {
    return info.virtual_size;
  }
#endif
  return 0;
}
#endif

/* wasm2c's memory, where its bounds are found by pages that nobody may
 * touch, is 8 GB of addresses kept for it, of which only what is used
 * is memory: where the program may have fewer addresses than that, it
 * says so, where wasm2c's code would abort with "os_mmap failed". */
static int room_for_memory(void) {
#if WASM_RT_MEMCHECK_GUARD_PAGES
  struct rlimit most;
  const rlim_t needed = ((rlim_t)8 << 30) + ((rlim_t)256 << 20);
  const rlim_t had = addresses_had();
  if (getrlimit(RLIMIT_AS, &most) == 0 && most.rlim_cur != RLIM_INFINITY &&
      most.rlim_cur < had + needed) {
    rlim_t left = most.rlim_cur > had ? most.rlim_cur - had : 0;
    fprintf(stderr, "%s: it may have %llu MB of addresses, and keeps 8 GB "
            "of them for its memory, whose bounds are found by pages that "
            "nobody may touch: ./build program --bounds makes one that "
            "checks them, and keeps only what it uses\n", called,
            (unsigned long long)(left >> 20));
    return 0;
  }
#endif
  return 1;
}

int main(int argc, char** argv) {
  u32 status = 0;
  called = argv[0];
  given_count = argc - 1;
  given = argv + 1;
  signal(SIGPIPE, SIG_IGN);
  if (!room_for_memory()) return 70;
  wasm_rt_init();
  room_for_traps();
#ifdef HOST_MEMORY
  wasm_rt_allocate_memory_shared(&shared, wasm2c_program_min_host_memory,
                                 wasm2c_program_max_host_memory, false,
                                 WASM_DEFAULT_PAGE_SIZE);
#endif
  CALLED_IN({
    INSTANTIATE(&program);
    status = w2c_program_main(&program);
  });
  return (int)status;
}
