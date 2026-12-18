// host/c/folder.h - the list of a folder, as a module of the stack is
// given it ("file" "list", ggg/host.schwa), for both hosts in C that
// have files: the program in a window (window.c) and the program of
// the command line (program.c). Each copies it into the module's
// memory, where the module said, if it fits.

#ifndef GGG_FOLDER_H
#define GGG_FOLDER_H

#include <dirent.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

// Bytes that grow as a list is made.
typedef struct {
  uint8_t *bytes;
  size_t size, room;
} Growing;

// Returns the place of `more` bytes of 0 at the end, or NULL if there is
// no memory for them.
static uint8_t *folder_more(Growing *g, size_t more) {
  if (g->size + more > g->room) {
    size_t to = g->room ? g->room : 1024;
    while (to < g->size + more) to *= 2;
    uint8_t *moved = realloc(g->bytes, to);
    if (!moved) return NULL;
    g->bytes = moved;
    g->room = to;
  }
  uint8_t *at = g->bytes + g->size;
  memset(at, 0, more);
  g->size += more;
  return at;
}

// Returns the list of the folder at a path, laid out as ggg/host.schwa
// says, in memory that the caller frees, and says its size; or NULL if
// there is no folder there. A record of each name is made apart from
// the names as the folder is read, and the two are put together after:
// a name is then as far on as the records' end.
static uint8_t *folder_listing(const char *folder, size_t *size) {
  DIR *dir = opendir(folder);
  if (!dir) return NULL;
  Growing records = { 0 }, names = { 0 };
  uint32_t count = 0;
  int failed = 0;
  struct dirent *found;
  while ((found = readdir(dir))) {
    const char *name = found->d_name;
    if (!strcmp(name, ".") || !strcmp(name, "..")) continue;
    size_t length = strlen(name);
    char *path = malloc(strlen(folder) + length + 2);
    struct stat st;
    int known = 0;
    if (path) {
      sprintf(path, "%s/%s", folder, name);
      known = stat(path, &st) == 0;
      free(path);
    }
    // a folder's name ends in a slash; a size is a file's; a time is in
    // thousandths of a second, as the module's clock has it
    int inner = known && S_ISDIR(st.st_mode);
    int64_t bytes = known && S_ISREG(st.st_mode) ? (int64_t)st.st_size : -1;
    double changed = -1;
#ifdef __APPLE__
    if (known) {
      changed = st.st_mtimespec.tv_sec * 1000.0
        + st.st_mtimespec.tv_nsec / 1e6;
    }
#else
    if (known) {
      changed = st.st_mtim.tv_sec * 1000.0 + st.st_mtim.tv_nsec / 1e6;
    }
#endif
    uint32_t said = (uint32_t)(length + inner);
    uint32_t where = (uint32_t)names.size;
    uint8_t *record = folder_more(&records, 24);
    uint8_t *named = folder_more(&names, (4 + said + 3) & ~(size_t)3);
    if (!record || !named) {
      failed = 1;
      break;
    }
    memcpy(record, &bytes, 8);
    memcpy(record + 8, &changed, 8);
    memcpy(record + 16, &where, 4);
    memcpy(named, &said, 4);
    memcpy(named + 4, name, length);
    if (inner) named[4 + length] = '/';
    count++;
  }
  closedir(dir);
  size_t head = 8 + 24 * (size_t)count;
  uint8_t *list = failed ? NULL : calloc(1, head + names.size);
  if (list) {
    memcpy(list, &count, 4);
    for (uint32_t k = 0; k < count; k++) {
      uint8_t *record = list + 8 + 24 * (size_t)k;
      uint32_t where;
      memcpy(record, records.bytes + 24 * (size_t)k, 24);
      memcpy(&where, record + 16, 4);
      where += (uint32_t)head;
      memcpy(record + 16, &where, 4);
    }
    if (names.size) memcpy(list + head, names.bytes, names.size);
    *size = head + names.size;
  }
  free(records.bytes);
  free(names.bytes);
  return list;
}

#endif
