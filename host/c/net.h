// host/c/net.h - the group "net" of ggg/host.schwa, and "host" "random",
// for both hosts in C: the program in a window (window.c) and the
// program of the command line (program.c), which each give the module
// these functions over its memory (NETWORK.md, What a host does).
//
// A connection is a socket of the system's that never blocks: it is
// known to be made once it can be written to, and the system says then
// whether it was. A name is looked up by getaddrinfo, which may take
// seconds, in a thread of its own that writes the answer under a lock
// and a byte to a pipe, which net_wait wakes by. net_wait sleeps in
// poll, on what the module last waited for: a connection's bytes, its
// room, its being made. Random bytes are getentropy's.
//
// Nothing else of the network is here: which address to try, for how
// long, and what then, are the module's to decide.

#ifndef GGG_NET_H
#define GGG_NET_H

#include <errno.h>
#include <fcntl.h>
#include <netdb.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <pthread.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/types.h>
#include <unistd.h>
#ifdef __APPLE__
#include <sys/random.h>
#endif

#ifndef MSG_NOSIGNAL
#define MSG_NOSIGNAL 0          // a Mac's socket says SO_NOSIGPIPE instead
#endif

// What a lookup's thread and its handle share: freed by whichever of
// the two lets go of it last.
typedef struct {
  char *name;
  int holders;                  // the thread, the handle
  int end;                      // 0 until it is answered; then -1, or why
                                // it failed
  uint8_t *answer;              // 16 bytes an address
  size_t size;
} NetLookup;

typedef struct {
  int kind;                     // 0: free; 1: a lookup; 2: a connection
  int fd;
  int end;                      // 0 while it goes on; -1 ended in order;
                                // below that, why it failed
  bool connecting;              // being made, and not known to be
  bool want_read, want_write;   // the module waits for bytes, for room
  NetLookup *lookup;
  size_t read;                  // of a lookup's answer, how much is read
} NetHandle;

// Handle k is net_handles[k], from 1.
#define NET_MOST 256
static NetHandle net_handles[NET_MOST + 1];
static pthread_mutex_t net_lock = PTHREAD_MUTEX_INITIALIZER;
static int net_wake[2] = { -1, -1 };    // a lookup's thread writes here

// What a failure is to a module (ggg/host.schwa), by errno.
static int32_t net_failed(int e) {
  switch (e) {
    case ECONNREFUSED: return -2;
    case ENETUNREACH: case EHOSTUNREACH: case ENETDOWN: case EADDRNOTAVAIL:
#ifdef EHOSTDOWN
    case EHOSTDOWN:
#endif
      return -3;
    case ETIMEDOUT: return -4;
    case ECONNRESET: case EPIPE: case ECONNABORTED: return -5;
    default: return -7;
  }
}

// Writes `n` random bytes at `to`, and returns how many: all, or 0.
static int32_t net_random(uint8_t *to, uint32_t n) {
  for (uint32_t at = 0; at < n; at += 256) {
    size_t part = n - at < 256 ? n - at : 256;
    if (getentropy(to + at, part)) return 0;
  }
  return (int32_t)n;
}

static void net_nonblocking(int fd) {
  fcntl(fd, F_SETFL, fcntl(fd, F_GETFL) | O_NONBLOCK);
  fcntl(fd, F_SETFD, FD_CLOEXEC);
}

// A free handle's number, made of that kind; or -1. Under the lock.
static int32_t net_made(int kind) {
  for (int32_t h = 1; h <= NET_MOST; h++) {
    if (!net_handles[h].kind) {
      memset(&net_handles[h], 0, sizeof net_handles[h]);
      net_handles[h].kind = kind;
      net_handles[h].fd = -1;
      return h;
    }
  }
  return -1;
}

static NetHandle *net_of(int32_t h) {
  return h >= 1 && h <= NET_MOST && net_handles[h].kind ? &net_handles[h]
    : NULL;
}

// Lets go of a lookup: its last holder frees it. Under the lock.
static void net_let_go(NetLookup *l) {
  if (--l->holders) return;
  free(l->name);
  free(l->answer);
  free(l);
}

// A lookup's thread: the answer, as the module reads it, 16 bytes an
// address, each once, IPv4's as ::ffff:a.b.c.d.
static void *net_looking(void *with) {
  NetLookup *l = with;
  struct addrinfo hints, *found = NULL;
  memset(&hints, 0, sizeof hints);
  hints.ai_family = AF_UNSPEC;
  hints.ai_socktype = SOCK_STREAM;
  int e = getaddrinfo(l->name, NULL, &hints, &found);
  size_t count = 0, size = 0;
  for (struct addrinfo *a = found; a; a = a->ai_next) count++;
  uint8_t *answer = count ? malloc(16 * count) : NULL;
  for (struct addrinfo *a = answer ? found : NULL; a; a = a->ai_next) {
    uint8_t one[16] = { 0 };
    if (a->ai_family == AF_INET) {
      one[10] = one[11] = 0xff;
      memcpy(one + 12, &((struct sockaddr_in *)a->ai_addr)->sin_addr, 4);
    } else if (a->ai_family == AF_INET6) {
      struct sockaddr_in6 *six = (struct sockaddr_in6 *)a->ai_addr;
      // one with a zone is no address that 16 bytes say
      if (six->sin6_scope_id) continue;
      memcpy(one, &six->sin6_addr, 16);
    } else {
      continue;
    }
    bool again = false;
    for (size_t k = 0; k < size; k += 16) {
      again = again || !memcmp(answer + k, one, 16);
    }
    if (!again) {
      memcpy(answer + size, one, 16);
      size += 16;
    }
  }
  if (found) freeaddrinfo(found);
  pthread_mutex_lock(&net_lock);
  l->answer = answer;
  l->size = size;
  l->end = size ? -1
    : e == EAI_NONAME || !e
#ifdef EAI_NODATA
    || e == EAI_NODATA
#endif
    ? -6 : -7;
  bool told = l->holders == 2;
  net_let_go(l);
  pthread_mutex_unlock(&net_lock);
  if (told && write(net_wake[1], "", 1) < 0) {
    // a pipe that is full has news in it already
  }
  return NULL;
}

// Begins to look a name up: its handle, or -1.
static int32_t net_lookup(const char *name) {
  pthread_mutex_lock(&net_lock);
  if (net_wake[0] < 0) {
    if (pipe(net_wake)) {
      pthread_mutex_unlock(&net_lock);
      return -1;
    }
    net_nonblocking(net_wake[0]);
    net_nonblocking(net_wake[1]);
  }
  int32_t h = net_made(1);
  NetLookup *l = h > 0 ? calloc(1, sizeof *l) : NULL;
  pthread_t thread;
  if (l) {
    l->name = strdup(name);
    l->holders = 2;
    net_handles[h].lookup = l;
  }
  if (!l || !l->name || pthread_create(&thread, NULL, net_looking, l)) {
    if (l) {
      free(l->name);
      free(l);
    }
    if (h > 0) net_handles[h].kind = 0;
    pthread_mutex_unlock(&net_lock);
    return -1;
  }
  pthread_detach(thread);
  pthread_mutex_unlock(&net_lock);
  return h;
}

// Begins to connect to an address of 16 bytes and a port: its handle,
// or -1. A connection that fails at once says so to the first send or
// receive, as one that fails later does.
static int32_t net_open(int32_t kind, const uint8_t *address, int32_t port) {
  if (kind != 0 || port < 0 || port > 65535) return -1;
  pthread_mutex_lock(&net_lock);
  int32_t h = net_made(2);
  pthread_mutex_unlock(&net_lock);
  if (h < 0) return -1;
  NetHandle *n = &net_handles[h];
  static const uint8_t mapped[12] = { 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
                                      0xff, 0xff };
  struct sockaddr_storage to;
  socklen_t length;
  memset(&to, 0, sizeof to);
  if (!memcmp(address, mapped, 12)) {
    struct sockaddr_in *four = (struct sockaddr_in *)&to;
    four->sin_family = AF_INET;
    four->sin_port = htons((uint16_t)port);
    memcpy(&four->sin_addr, address + 12, 4);
    length = sizeof *four;
  } else {
    struct sockaddr_in6 *six = (struct sockaddr_in6 *)&to;
    six->sin6_family = AF_INET6;
    six->sin6_port = htons((uint16_t)port);
    memcpy(&six->sin6_addr, address, 16);
    length = sizeof *six;
  }
  n->fd = socket(to.ss_family, SOCK_STREAM, 0);
  if (n->fd < 0) {
    n->end = net_failed(errno);
    return h;
  }
  net_nonblocking(n->fd);
  int yes = 1;
  setsockopt(n->fd, IPPROTO_TCP, TCP_NODELAY, &yes, sizeof yes);
#ifdef SO_NOSIGPIPE
  setsockopt(n->fd, SOL_SOCKET, SO_NOSIGPIPE, &yes, sizeof yes);
#endif
  if (connect(n->fd, (struct sockaddr *)&to, length) == 0) return h;
  if (errno == EINPROGRESS) n->connecting = true;
  else n->end = net_failed(errno);
  return h;
}

// Whether a connection is made, or known to have failed: as soon as it
// can be written to, the system says which.
static bool net_made_yet(NetHandle *n) {
  if (!n->connecting) return true;
  struct pollfd p = { n->fd, POLLOUT, 0 };
  if (poll(&p, 1, 0) <= 0) return false;
  int e = 0;
  socklen_t length = sizeof e;
  getsockopt(n->fd, SOL_SOCKET, SO_ERROR, &e, &length);
  n->connecting = false;
  if (e) n->end = net_failed(e);
  return true;
}

// Hands over up to `bytes` at `from`: how many the system took, 0, or
// how the connection ended. Of none, whether it is made: 1 or 0.
static int32_t net_send(int32_t h, const uint8_t *from, uint32_t bytes) {
  NetHandle *n = net_of(h);
  if (!n || n->kind != 2) return -7;
  if (n->end) return n->end;
  if (!net_made_yet(n)) {
    n->want_write = true;
    return 0;
  }
  if (n->end) return n->end;
  if (!bytes) return 1;
  ssize_t sent = send(n->fd, from, bytes, MSG_NOSIGNAL);
  if (sent >= 0) return (int32_t)sent;
  if (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR) {
    n->want_write = true;
    return 0;
  }
  return n->end = net_failed(errno);
}

// Writes up to `room` bytes that have come at `to`: how many, 0, or how
// the handle ended.
static int32_t net_receive(int32_t h, uint8_t *to, uint32_t room) {
  NetHandle *n = net_of(h);
  if (!n) return -7;
  if (n->kind == 1) {
    pthread_mutex_lock(&net_lock);
    NetLookup *l = n->lookup;
    int32_t got = 0;
    if (!l->end) {
      got = 0;
    } else if (n->read < l->size) {
      size_t part = l->size - n->read < room ? l->size - n->read : room;
      memcpy(to, l->answer + n->read, part);
      n->read += part;
      got = (int32_t)part;
    } else {
      got = l->end;
    }
    pthread_mutex_unlock(&net_lock);
    return got;
  }
  if (n->end) return n->end;
  if (!room) return 0;
  if (!net_made_yet(n)) {
    n->want_read = true;
    return 0;
  }
  if (n->end) return n->end;
  ssize_t got = recv(n->fd, to, room, 0);
  if (got > 0) return (int32_t)got;
  if (got == 0) return n->end = -1;
  if (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR) {
    n->want_read = true;
    return 0;
  }
  return n->end = net_failed(errno);
}

// Ends a connection or a lookup, and gives its handle back.
static void net_close(int32_t h) {
  NetHandle *n = net_of(h);
  if (!n) return;
  if (n->fd >= 0) close(n->fd);
  pthread_mutex_lock(&net_lock);
  if (n->lookup) net_let_go(n->lookup);
  n->kind = 0;
  pthread_mutex_unlock(&net_lock);
}

// Sleeps until there is news or `ms` have gone (0: at once), and says
// whether there may be: what the module last waited for, a lookup's
// answer, a connection's being made or failing.
static int32_t net_wait(int32_t ms) {
  struct pollfd ps[NET_MOST + 1];
  nfds_t count = 0;
  if (net_wake[0] >= 0) ps[count++] = (struct pollfd){ net_wake[0], POLLIN, 0 };
  for (int32_t h = 1; h <= NET_MOST; h++) {
    NetHandle *n = &net_handles[h];
    if (n->kind != 2 || n->end || n->fd < 0) continue;
    short events = (n->connecting || n->want_write ? POLLOUT : 0)
      | (n->want_read ? POLLIN : 0);
    if (events) ps[count++] = (struct pollfd){ n->fd, events, 0 };
  }
  int news = poll(ps, count, ms < 0 ? 0 : ms);
  if (net_wake[0] >= 0) {
    char drained[64];
    while (read(net_wake[0], drained, sizeof drained) > 0) {
      // what a lookup said is read by net_receive
    }
  }
  for (int32_t h = 1; h <= NET_MOST; h++) {
    net_handles[h].want_read = net_handles[h].want_write = false;
  }
  return news > 0;
}

#endif
