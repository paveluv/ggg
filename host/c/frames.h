// host/c/frames.h - the functions that a trap was in, by the names that
// the module has for them, for a binary made of a module's C by wabt's
// wasm2c, whose functions it names w2c_ and the module's name and the
// function's, escaped (the 0x2D of w2c_program_heap0x2Dalloc is a -).
//
// The return addresses are taken where the trap is, before the jump
// out of the module's code (frames_take), and named after it, from the
// binary's own table of symbols (frames_say): ELF's on Linux, read from
// /proc/self/exe, and dladdr's elsewhere. A binary stripped of the
// table names none. The C compiler writes a small function out where it
// is called: the one it is written in is named, as it was there.

#ifndef GGG_FRAMES_H
#define GGG_FRAMES_H

#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unwind.h>
#ifdef __linux__
#include <elf.h>
#include <link.h>
#else
#include <dlfcn.h>
#endif

#define FRAMES_MOST 64
// how many of a trap's functions are said, the innermost first, as
// tools/run.mjs says them
#define FRAMES_SAID 12

typedef struct {
  uintptr_t at[FRAMES_MOST];
  int count;
} Frames;

static _Unwind_Reason_Code frame_taken(struct _Unwind_Context *c, void *to) {
  Frames *f = to;
  int before = 0;
  uintptr_t ip = _Unwind_GetIPInfo(c, &before);
  if (f->count == FRAMES_MOST) return _URC_END_OF_STACK;
  // a return address is after the call, and a signal's where it was
  f->at[f->count++] = before ? ip : ip - 1;
  return _URC_NO_REASON;
}

// Takes the return addresses of the functions that this is called in.
static void frames_take(Frames *f) {
  f->count = 0;
  _Unwind_Backtrace(frame_taken, f);
}

// Writes a function's name as the module has it, of the C one that
// begins with `prefix`, at `to`: what wasm2c escaped is the byte again,
// and what the C compiler added after a dot (a part, a copy) is not
// said. Returns 0 of a name that is not the module's.
static int frame_named(const char *c, const char *prefix, char *to,
                       size_t room) {
  size_t n = 0, p = strlen(prefix);
  // what wasm2c calls a function by where the module holds it as a
  // value, which the function is often written out in
  if (!strncmp(c, "wrap_", 5)) c += 5;
  if (strncmp(c, prefix, p) != 0) return 0;
  for (c += p; *c && *c != '.' && n + 1 < room; c++) {
    unsigned byte;
    if (c[0] == '0' && c[1] == 'x' && sscanf(c + 2, "%2x", &byte) == 1) {
      to[n++] = (char)byte;
      c += 3;
    } else {
      to[n++] = *c;
    }
  }
  to[n] = 0;
  return n > 0;
}

#if defined(__linux__) && !defined(__GLIBC__)
// libgcc's unwinder, as a glibc system's C compiler has it, asks glibc
// where the tables are that unwind a function at an address: musl has
// no _dl_find_object, and this finds them as libgcc did before glibc
// had one, in the object that has the address.
struct dl_find_object {
  unsigned long long dlfo_flags;
  void *dlfo_map_start;
  void *dlfo_map_end;
  struct link_map *dlfo_link_map;
  void *dlfo_eh_frame;
  unsigned long long reserved[7];
};

typedef struct {
  uintptr_t at;
  struct dl_find_object *found;
} Finding;

static int frame_object(struct dl_phdr_info *info, size_t size, void *to) {
  Finding *f = to;
  const ElfW(Phdr) *tables = NULL;
  int in = 0;
  (void)size;
  for (int i = 0; i < info->dlpi_phnum; i++) {
    const ElfW(Phdr) *p = &info->dlpi_phdr[i];
    uintptr_t from = info->dlpi_addr + p->p_vaddr;
    if (p->p_type == PT_LOAD && f->at >= from && f->at < from + p->p_memsz) {
      in = 1;
      f->found->dlfo_map_start = (void *)from;
      f->found->dlfo_map_end = (void *)(from + p->p_memsz);
    }
    if (p->p_type == PT_GNU_EH_FRAME) tables = p;
  }
  if (!in || !tables) return 0;
  f->found->dlfo_eh_frame = (void *)(info->dlpi_addr + tables->p_vaddr);
  return 1;
}

int _dl_find_object(void *at, struct dl_find_object *found) {
  Finding f = { (uintptr_t)at, found };
  memset(found, 0, sizeof *found);
  return dl_iterate_phdr(frame_object, &f) ? 0 : -1;
}
#endif

#ifdef __linux__
static int frame_bias(struct dl_phdr_info *info, size_t size, void *to) {
  (void)size;
  *(uintptr_t *)to = info->dlpi_addr;
  return 1;
}

// The bytes of this program's own file, as many as `n` says, or NULL.
static unsigned char *frames_file(size_t *n) {
  FILE *f = fopen("/proc/self/exe", "rb");
  unsigned char *bytes = NULL;
  long size;
  if (!f) return NULL;
  if (fseek(f, 0, SEEK_END) == 0 && (size = ftell(f)) > 0 &&
      fseek(f, 0, SEEK_SET) == 0 && (bytes = malloc((size_t)size)) &&
      fread(bytes, 1, (size_t)size, f) == (size_t)size) {
    *n = (size_t)size;
  } else {
    free(bytes);
    bytes = NULL;
  }
  fclose(f);
  return bytes;
}

// Says the module's functions that the frames are in, after `said`:
// the names of its functions in its C begin with `prefix`. A function
// that is exported has a function of that name that calls it, whose
// own then ends in _0: both are said by the name, once, and the C
// compiler often writes the one out in the other.
static void frames_say(const Frames *f, const char *prefix, FILE *said) {
  size_t size = 0;
  unsigned char *file = frames_file(&size);
  const Elf64_Ehdr *e = (const Elf64_Ehdr *)file;
  const Elf64_Shdr *sections, *table = NULL;
  const Elf64_Sym *symbols;
  const char *names;
  uintptr_t bias = 0;
  char last[256] = "", name[256];
  int count = 0;
  if (!file || size < sizeof *e || memcmp(e->e_ident, ELFMAG, SELFMAG) ||
      e->e_ident[EI_CLASS] != ELFCLASS64 ||
      e->e_shoff + (size_t)e->e_shnum * sizeof *sections > size) {
    free(file);
    return;
  }
  sections = (const Elf64_Shdr *)(file + e->e_shoff);
  for (int i = 0; i < e->e_shnum; i++) {
    if (sections[i].sh_type == SHT_SYMTAB) table = &sections[i];
  }
  if (!table || table->sh_link >= e->e_shnum ||
      table->sh_offset + table->sh_size > size ||
      sections[table->sh_link].sh_offset +
        sections[table->sh_link].sh_size > size) {
    free(file);
    return;
  }
  symbols = (const Elf64_Sym *)(file + table->sh_offset);
  names = (const char *)(file + sections[table->sh_link].sh_offset);
  size_t n = table->sh_size / sizeof *symbols;
  dl_iterate_phdr(frame_bias, &bias);
  for (int k = 0; k < f->count && count < FRAMES_SAID; k++) {
    uintptr_t at = f->at[k] - bias;
    const Elf64_Sym *in = NULL;
    for (size_t i = 0; i < n; i++) {
      const Elf64_Sym *s = &symbols[i];
      if (ELF64_ST_TYPE(s->st_info) == STT_FUNC && s->st_value <= at &&
          at < s->st_value + s->st_size) {
        in = s;
        break;
      }
    }
    if (!in || !frame_named(names + in->st_name, prefix, name,
                            sizeof name)) {
      continue;
    }
    // an exported function's own, whose name the one that calls it has
    size_t length = strlen(name);
    if (length > 2 && !strcmp(name + length - 2, "_0")) {
      char called[300];
      const char *c = names + in->st_name;
      if (!strncmp(c, "wrap_", 5)) c += 5;
      snprintf(called, sizeof called, "%.*s", (int)strcspn(c, ".") - 2, c);
      for (size_t i = 0; i < n; i++) {
        if (ELF64_ST_BIND(symbols[i].st_info) == STB_GLOBAL &&
            !strcmp(names + symbols[i].st_name, called)) {
          name[length - 2] = 0;
          break;
        }
      }
    }
    // a function and the part of it that the C compiler made apart
    if (!strcmp(name, last)) continue;
    fprintf(said, "%s%s", count ? " < " : "  in ", name);
    strcpy(last, name);
    count++;
  }
  if (count) fputc('\n', said);
  free(file);
}
#else
// Whether the C function `own` is an exported function's own: there is
// one of its name without the _0, for others to call.
static int frame_exported(const char *own) {
  char called[300];
  size_t n;
  if (!strncmp(own, "wrap_", 5)) own += 5;
  n = strcspn(own, ".");
  if (n < 3 || n >= sizeof called || strncmp(own + n - 2, "_0", 2) != 0) {
    return 0;
  }
  memcpy(called, own, n - 2);
  called[n - 2] = 0;
  return dlsym(RTLD_DEFAULT, called) != NULL;
}

// The same, by what the system says of an address.
static void frames_say(const Frames *f, const char *prefix, FILE *said) {
  char last[256] = "", name[256];
  int count = 0;
  for (int k = 0; k < f->count && count < FRAMES_SAID; k++) {
    Dl_info info;
    if (!dladdr((void *)f->at[k], &info) || !info.dli_sname ||
        !frame_named(info.dli_sname, prefix, name, sizeof name)) {
      continue;
    }
    if (frame_exported(info.dli_sname)) name[strlen(name) - 2] = 0;
    if (!strcmp(name, last)) continue;
    fprintf(said, "%s%s", count ? " < " : "  in ", name);
    strcpy(last, name);
    count++;
  }
  if (count) fputc('\n', said);
}
#endif

#endif
