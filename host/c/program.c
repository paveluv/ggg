/* host/c/program.c - the host of a command-line program that is built to
 * run with no engine: the program's module is made into C (wabt's
 * wasm2c, as the module "program"), and that C is compiled with this
 * file into one binary. ./build schwac-native makes the compiler so.
 *
 * It provides what host/node/node.mjs does of the groups "host", "args",
 * "file" and "net" of ggg/host.schwa: a log, the time, random bytes,
 * the arguments, a file's size, reading and writing one, the list of a
 * folder (folder.h), files open (the standard input, output and error,
 * and files opened) read and written a piece at a time, why a call of
 * these failed, and connections and names looked up (net.h), whose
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
#include <fcntl.h>
#include <poll.h>
#include <pthread.h>
#include <signal.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>
#ifdef __linux__
#include <sched.h>
#endif
#ifdef __APPLE__
#include <mach/mach.h>
#endif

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

/* Why the last call of the files' that failed in this thread failed:
 * the kind that ggg/host.schwa's file-error says, and errno. Each such
 * call returns what this does where it fails. */
static _Thread_local u32 failure, failure_code;

static u32 failed(int e) {
  switch (e) {
  case ENOENT: failure = 2; break;
  case EACCES: case EPERM: case EROFS: failure = 3; break;
  case EISDIR: failure = 4; break;
  case ENOTDIR: failure = 5; break;
  case ENOSPC:
#ifdef EDQUOT
  case EDQUOT:
#endif
    failure = 6;
    break;
  case EMFILE: case ENFILE: failure = 7; break;
  case EPIPE: failure = 8; break;
  case EBADF: failure = 9; break;
  case ENAMETOOLONG: failure = 10; break;
  case EBUSY: case ETXTBSY: failure = 11; break;
  case EIO: failure = 12; break;
  case EFBIG: failure = 13; break;
  default: failure = 1;
  }
  failure_code = (u32)e;
  return (u32)-1;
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

/* "file": a file's size, or -1 if there is none, or it is 2 GB or more,
 * which a program has no room for; its bytes read into memory, as many
 * as were read, or -1; and bytes of memory written as a file, 0 if they
 * were, or -1. Each says why it failed (failed). */

u32 w2c_file_size(struct w2c_file* file, u32 path) {
  char* name = string_at(path);
  struct stat st;
  u32 size = (u32)-1;
  (void)file;
  if (stat(name, &st) != 0) {
    failed(errno);
  } else if (S_ISREG(st.st_mode)) {
    size = st.st_size <= 0x7fffffff ? (u32)st.st_size : failed(EFBIG);
  } else {
    /* no file to read, of which the system has nothing to say */
    failure = S_ISDIR(st.st_mode) ? 4 : 1;
    failure_code = 0;
  }
  free(name);
  return size;
}

/* Reads or writes all of `bytes` bytes at `to`, but for the end of what
 * is read: how many, or -1 and why. A descriptor that is not to block
 * is waited for until it can. */
static u32 all_of(int fd, u8* to, u32 bytes, int writing) {
  u32 done = 0;
  while (done < bytes) {
    ssize_t n = writing ? write(fd, to + done, bytes - done)
                        : read(fd, to + done, bytes - done);
    if (n > 0) {
      done += (u32)n;
    } else if (n == 0) {
      break;
    } else if (errno == EAGAIN || errno == EWOULDBLOCK) {
      struct pollfd ready = { fd, writing ? POLLOUT : POLLIN, 0 };
      poll(&ready, 1, -1);
    } else if (errno != EINTR) {
      return failed(errno);
    }
  }
  return done;
}

u32 w2c_file_read(struct w2c_file* file, u32 path, u32 at, u32 bytes) {
  u8* to = address(at, bytes);
  char* name = string_at(path);
  int fd = open(name, O_RDONLY | O_CLOEXEC);
  u32 n;
  (void)file;
  free(name);
  if (fd < 0) return failed(errno);
  n = all_of(fd, to, bytes, 0);
  close(fd);
  return n;
}

u32 w2c_file_write(struct w2c_file* file, u32 path, u32 at, u32 bytes) {
  u8* from = address(at, bytes);
  char* name = string_at(path);
  int fd = open(name, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0666);
  u32 n;
  (void)file;
  free(name);
  if (fd < 0) return failed(errno);
  n = all_of(fd, from, bytes, 1);
  if (close(fd) != 0 && n == bytes) return failed(errno);
  return n == bytes ? 0 : (u32)-1;
}

u32 w2c_file_error(struct w2c_file* file) {
  (void)file;
  return failure;
}

u32 w2c_file_error0x2Dcode(struct w2c_file* file) {
  (void)file;
  return failure_code;
}

/* Files open: a handle is the file's descriptor and 1, the same in
 * every thread: 1, 2 and 3 are the standard input, output and error.
 * What the program logged waits in stdio's buffer, and goes before
 * what it writes to its standard output. */

u32 w2c_file_open(struct w2c_file* file, u32 path, u32 how) {
  static const int flags[3] = {
    O_RDONLY, O_WRONLY | O_CREAT | O_TRUNC, O_WRONLY | O_CREAT | O_APPEND
  };
  char* name;
  int fd;
  (void)file;
  if (how > 2) return failed(EINVAL);
  name = string_at(path);
  fd = open(name, flags[how] | O_CLOEXEC, 0666);
  free(name);
  return fd < 0 ? failed(errno) : (u32)fd + 1;
}

u32 w2c_file_take(struct w2c_file* file, u32 h, u32 at, u32 bytes) {
  u8* to = address(at, bytes);
  (void)file;
  if ((s32)h < 1) return failed(EBADF);
  for (;;) {
    ssize_t n = read((int)h - 1, to, bytes);
    if (n >= 0) return (u32)n;
    if (errno == EAGAIN || errno == EWOULDBLOCK) {
      struct pollfd ready = { (int)h - 1, POLLIN, 0 };
      poll(&ready, 1, -1);
    } else if (errno != EINTR) {
      return failed(errno);
    }
  }
}

u32 w2c_file_put(struct w2c_file* file, u32 h, u32 at, u32 bytes) {
  u8* from = address(at, bytes);
  (void)file;
  if ((s32)h < 1) return failed(EBADF);
  if (h == 2) fflush(stdout);
  return all_of((int)h - 1, from, bytes, 1);
}

u32 w2c_file_close(struct w2c_file* file, u32 h) {
  (void)file;
  if (h >= 1 && h <= 3) return 0;
  if ((s32)h < 1) return failed(EBADF);
  return close((int)h - 1) == 0 ? 0 : failed(errno);
}

/* Removes a file: one that isn't there is no failure. */
u32 w2c_file_remove(struct w2c_file* file, u32 path) {
  char* name = string_at(path);
  u32 said = unlink(name) != 0 && errno != ENOENT ? failed(errno) : 0;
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
  u32 said = list && size <= 0x7fffffff ? (u32)size : failed(errno);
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
