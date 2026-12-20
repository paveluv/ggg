// host/c/native/waits.c - a thread's sleep on a place in memory, and its
// waking, for a module made into C by wabt's wasm2c whose threads share
// a memory: what memory.atomic.wait32, wait64 and notify do, which the
// module's C asks of whoever runs it. The tool as it is released has no
// C for them: wabt.patch here teaches it, and ./build wasm2c makes it
// so. An app with no engine (native.c) and a program of the command
// line (host/c/program.c) are each built with this.

#include <errno.h>
#include <limits.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>
#include <time.h>
#ifdef __linux__
#include <sys/syscall.h>
#include <unistd.h>
// the kernel's numbers, which musl's headers do not say
#ifndef FUTEX_WAIT_PRIVATE
#define FUTEX_WAIT_PRIVATE 128
#define FUTEX_WAKE_PRIVATE 129
#endif
#endif

// On Linux a sleep on four bytes is the kernel's own (futex), which the
// two instructions were made after: it looks at the number and sleeps
// in one step, and wakes all who sleep on a place at once, each on its
// own core. That matters to a pool of threads that is woken for a
// thousandth of a second's work: woken one after another, the last of
// forty-seven would begin when the work was done.
//
// Elsewhere, and for a sleep on eight bytes, those that sleep are in a
// row, each with the place it sleeps on, under one lock. A sleeper
// looks at the place with the lock held, and a waker takes the lock
// too: so one that changed the number and then wakes either finds the
// sleeper in the row, or the sleeper found the number changed. Who is
// woken is who has slept longest there; each takes the lock again as
// it wakes, so they begin one after another.

typedef struct Sleeper {
  void *at;
  bool woken;
  pthread_cond_t wake;
  struct Sleeper *next;
} Sleeper;

static pthread_mutex_t sleeping = PTHREAD_MUTEX_INITIALIZER;
static Sleeper *sleepers;
static _Atomic uint32_t in_row;         // how many are in the row

// Sleeps on a place until it is woken, or so many billionths of a
// second have passed: none, if the number is below 0. It is come to
// with the lock held, the sleeper counted, and the place seen to hold
// what was expected; and gives the lock up. The sleeper is counted
// before it looks at the place, and a waker changes the number before
// it looks at the count: so a waker that finds the count 0, and takes
// no lock, has left a number that the sleeper will see.
static uint32_t slept(void *at, int64_t timeout) {
  Sleeper me = { at, false, PTHREAD_COND_INITIALIZER, NULL };
  Sleeper **last = &sleepers;
  while (*last) last = &(*last)->next;
  *last = &me;
  if (timeout < 0) {
    while (!me.woken) pthread_cond_wait(&me.wake, &sleeping);
  } else {
    struct timespec until;
    clock_gettime(CLOCK_REALTIME, &until);
    until.tv_sec += timeout / 1000000000;
    until.tv_nsec += timeout % 1000000000;
    if (until.tv_nsec >= 1000000000) {
      until.tv_sec++;
      until.tv_nsec -= 1000000000;
    }
    while (!me.woken
           && pthread_cond_timedwait(&me.wake, &sleeping, &until)
              != ETIMEDOUT) {
    }
  }
  if (!me.woken) {
    // nobody woke it: it leaves the row itself
    for (Sleeper **in = &sleepers; *in; in = &(*in)->next) {
      if (*in == &me) {
        *in = me.next;
        break;
      }
    }
  }
  atomic_fetch_sub(&in_row, 1);
  pthread_mutex_unlock(&sleeping);
  pthread_cond_destroy(&me.wake);
  return me.woken ? 0 : 2;
}

uint32_t wasm_rt_atomic_wait32(void *at, uint32_t expected, int64_t timeout) {
#ifdef __linux__
  struct timespec span = { timeout / 1000000000, timeout % 1000000000 };
  for (;;) {
    if (syscall(SYS_futex, at, FUTEX_WAIT_PRIVATE, expected,
                timeout < 0 ? NULL : &span, NULL, 0) == 0) {
      return 0;
    }
    if (errno == EAGAIN) return 1;
    if (errno == ETIMEDOUT) return 2;
    // a signal cut the sleep short, and it is slept again
    if (errno != EINTR) return 0;
  }
#endif
  pthread_mutex_lock(&sleeping);
  atomic_fetch_add(&in_row, 1);
  if (atomic_load((_Atomic uint32_t *)at) != expected) {
    atomic_fetch_sub(&in_row, 1);
    pthread_mutex_unlock(&sleeping);
    return 1;
  }
  return slept(at, timeout);
}

uint32_t wasm_rt_atomic_wait64(void *at, uint64_t expected, int64_t timeout) {
  pthread_mutex_lock(&sleeping);
  atomic_fetch_add(&in_row, 1);
  if (atomic_load((_Atomic uint64_t *)at) != expected) {
    atomic_fetch_sub(&in_row, 1);
    pthread_mutex_unlock(&sleeping);
    return 1;
  }
  return slept(at, timeout);
}

uint32_t wasm_rt_atomic_notify(void *at, uint32_t count) {
  uint32_t woken = 0;
#ifdef __linux__
  long some = syscall(SYS_futex, at, FUTEX_WAKE_PRIVATE,
                      count > INT_MAX ? INT_MAX : (int)count, NULL, NULL, 0);
  if (some > 0) woken = (uint32_t)some;
  // and those in the row, if there are any: sleepers on eight bytes
  if (!atomic_load(&in_row)) return woken;
#endif
  pthread_mutex_lock(&sleeping);
  for (Sleeper **in = &sleepers; *in && woken < count;) {
    Sleeper *one = *in;
    if (one->at != at) {
      in = &one->next;
      continue;
    }
    *in = one->next;
    one->woken = true;
    pthread_cond_signal(&one->wake);
    woken++;
  }
  pthread_mutex_unlock(&sleeping);
  return woken;
}
