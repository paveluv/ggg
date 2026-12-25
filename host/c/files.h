/* host/c/files.h - files, as a module has them by "file" of
 * ggg/host.schwa: whole, by their paths; and open, a piece at a time.
 * Both hosts in C have these: that of a program built with no engine
 * (program.c) and that with a window (window.c). They take the names as
 * C strings and the bytes where they are: it is for the host to say
 * where in the module's memory that is, and whether it is there.
 *
 * What fails returns -1, and says why (file_failure): the kind that
 * file-error says, and the system's own number, of the last failure in
 * this thread. */
#ifndef GGG_FILES_H
#define GGG_FILES_H

#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <stdint.h>
#include <stdio.h>
#include <sys/stat.h>
#include <unistd.h>

static _Thread_local uint32_t file_failure, file_failure_code;

static uint32_t file_failed(int e) {
  switch (e) {
  case ENOENT: file_failure = 2; break;
  case EACCES: case EPERM: case EROFS: file_failure = 3; break;
  case EISDIR: file_failure = 4; break;
  case ENOTDIR: file_failure = 5; break;
  case ENOSPC:
#ifdef EDQUOT
  case EDQUOT:
#endif
    file_failure = 6;
    break;
  case EMFILE: case ENFILE: file_failure = 7; break;
  case EPIPE: file_failure = 8; break;
  case EBADF: file_failure = 9; break;
  case ENAMETOOLONG: file_failure = 10; break;
  case EBUSY: case ETXTBSY: file_failure = 11; break;
  case EIO: file_failure = 12; break;
  case EFBIG: file_failure = 13; break;
  case EEXIST: case ENOTEMPTY: file_failure = 14; break;
  default: file_failure = 1;
  }
  file_failure_code = (uint32_t)e;
  return (uint32_t)-1;
}

/* How many bytes there are of a file, by what the system says of it, or
 * -1: of what is there and is no file to read, of which the system has
 * nothing to say. */
static int64_t file_sized(const struct stat *st) {
  if (S_ISREG(st->st_mode)) return (int64_t)st->st_size;
  file_failure = S_ISDIR(st->st_mode) ? 4 : 1;
  file_failure_code = 0;
  return -1;
}

/* A file's size, or -1 if there is none, or it is 2 GB or more, which a
 * module has no room for. */
static uint32_t files_size(const char *name) {
  struct stat st;
  if (stat(name, &st) != 0) return file_failed(errno);
  int64_t size = file_sized(&st);
  return size <= 0x7fffffff ? (uint32_t)size : file_failed(EFBIG);
}

/* Reads or writes all of `bytes` bytes at `to`, but for the end of what
 * is read: how many, or -1 and why. A descriptor that is not to block
 * is waited for until it can. */
static uint32_t file_all_of(int fd, uint8_t *to, uint32_t bytes,
                            int writing) {
  uint32_t done = 0;
  while (done < bytes) {
    ssize_t n = writing ? write(fd, to + done, bytes - done)
                        : read(fd, to + done, bytes - done);
    if (n > 0) {
      done += (uint32_t)n;
    } else if (n == 0) {
      break;
    } else if (errno == EAGAIN || errno == EWOULDBLOCK) {
      struct pollfd ready = { fd, writing ? POLLOUT : POLLIN, 0 };
      poll(&ready, 1, -1);
    } else if (errno != EINTR) {
      return file_failed(errno);
    }
  }
  return done;
}

/* A file's bytes read, as many as there was room for: how many, or -1. */
static uint32_t files_read(const char *name, uint8_t *to, uint32_t bytes) {
  int fd = open(name, O_RDONLY | O_CLOEXEC);
  if (fd < 0) return file_failed(errno);
  uint32_t n = file_all_of(fd, to, bytes, 0);
  close(fd);
  return n;
}

/* Bytes written as a file: 0 if they were, or -1. */
static uint32_t files_write(const char *name, uint8_t *from,
                            uint32_t bytes) {
  int fd = open(name, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0666);
  if (fd < 0) return file_failed(errno);
  uint32_t n = file_all_of(fd, from, bytes, 1);
  if (close(fd) != 0 && n == bytes) return file_failed(errno);
  return n == bytes ? 0 : (uint32_t)-1;
}

/* ---- files open: a handle is the file's descriptor and 1, the same in
 * every thread: 1, 2 and 3 are the standard input, output and error.
 * What the module logged waits in stdio's buffer, and goes before what
 * it writes to its standard output. */

/* To be read (0); written anew (1); written on at its end (2); or
 * written if there is none yet (3). */
static uint32_t files_open(const char *name, uint32_t how) {
  static const int flags[4] = {
    O_RDONLY, O_WRONLY | O_CREAT | O_TRUNC, O_WRONLY | O_CREAT | O_APPEND,
    O_WRONLY | O_CREAT | O_EXCL
  };
  if (how > 3) return file_failed(EINVAL);
  int fd = open(name, flags[how] | O_CLOEXEC, 0666);
  return fd < 0 ? file_failed(errno) : (uint32_t)fd + 1;
}

static uint32_t files_take(uint32_t h, uint8_t *to, uint32_t bytes) {
  if ((int32_t)h < 1) return file_failed(EBADF);
  for (;;) {
    ssize_t n = read((int)h - 1, to, bytes);
    if (n >= 0) return (uint32_t)n;
    if (errno == EAGAIN || errno == EWOULDBLOCK) {
      struct pollfd ready = { (int)h - 1, POLLIN, 0 };
      poll(&ready, 1, -1);
    } else if (errno != EINTR) {
      return file_failed(errno);
    }
  }
}

static uint32_t files_take_from(uint32_t h, uint64_t from, uint8_t *to,
                                uint32_t bytes) {
  uint32_t got = 0;
  if ((int32_t)h < 1) return file_failed(EBADF);
  if ((int64_t)from < 0) return file_failed(EINVAL);
  while (got < bytes) {
    ssize_t n = pread((int)h - 1, to + got, bytes - got, (off_t)(from + got));
    if (n == 0) break;
    if (n > 0) got += (uint32_t)n;
    else if (errno != EINTR) return file_failed(errno);
  }
  return got;
}

static double files_how_long(uint32_t h) {
  struct stat st;
  if ((int32_t)h < 1) return (int32_t)file_failed(EBADF);
  if (fstat((int)h - 1, &st) != 0) return (int32_t)file_failed(errno);
  return (double)file_sized(&st);
}

static uint32_t files_put(uint32_t h, uint8_t *from, uint32_t bytes) {
  if ((int32_t)h < 1) return file_failed(EBADF);
  if (h == 2) fflush(stdout);
  return file_all_of((int)h - 1, from, bytes, 1);
}

static uint32_t files_close(uint32_t h) {
  if (h >= 1 && h <= 3) return 0;
  if ((int32_t)h < 1) return file_failed(EBADF);
  return close((int)h - 1) == 0 ? 0 : file_failed(errno);
}

/* ---- names. Removes a file: one that isn't there is no failure. */
static uint32_t files_remove(const char *name) {
  return unlink(name) != 0 && errno != ENOENT ? file_failed(errno) : 0;
}

static uint32_t files_rename(const char *from, const char *to) {
  return rename(from, to) != 0 ? file_failed(errno) : 0;
}

static uint32_t files_make_folder(const char *name) {
  return mkdir(name, 0777) != 0 ? file_failed(errno) : 0;
}

#endif
