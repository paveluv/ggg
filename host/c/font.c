// host/c/font.c - a module's fonts, in the host in C: glyphs drawn by
// FreeType into an atlas, a byte of cover for each pixel, in rows, each
// as the module first asks for it; and what the module is told of
// them. fontconfig finds the file of a family, as "sans-serif" is one,
// and for a character that its face has not, a face that has it, as a
// browser does. The shader reads glyphs from the atlas: the rows that
// were drawn on since they were last asked for go up to the GPU before
// the next frame.

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <fontconfig/fontconfig.h>
#include <ft2build.h>
#include FT_FREETYPE_H
#include FT_SYNTHESIS_H
#include "host.h"

static FT_Library library;

// A sheet of glyphs: an app has one, and what an app shows of something
// else has another, as a layer of a frame has its own (gpu.h).
typedef struct {
  uint8_t *atlas;
  int rowX, rowY, rowHeight;
  int dirtyFrom, dirtyTo;
} Glyphs;
static Glyphs sheets[2];

// The faces that were asked for, each read once; and those found for
// the characters that one of them has not, its fallbacks, in the order
// they were found.
#define FACES 64
#define FALLBACKS 8
static struct {
  char family[120];             // as it was asked for; a fallback's is ""
  int weight;
  FT_Face face;
  bool embolden;
  float px;                     // the size it was last set to
  FcCharSet *has;               // a fallback's characters
  int fallbacks[FALLBACKS], nfallbacks;
} faces[FACES];
static int nfaces;

// Characters that no face has, the last NONE of them: fontconfig is slow
// to look through every font, and is asked once for each.
#define NONE 256
static int none_has[NONE], nnone;

void font_reset(int which) {
  Glyphs *g = &sheets[which];
  if (!g->atlas) g->atlas = malloc((size_t)ATLAS_SIZE * ATLAS_SIZE);
  memset(g->atlas, 0, (size_t)ATLAS_SIZE * ATLAS_SIZE);
  // what was drawn is not sent again: the rows drawn on after are, and
  // the glyphs that the module asks for from here on are all in them
  g->rowX = g->rowY = g->rowHeight = 0;
}

// Returns what fontconfig is to look for, of a family at a weight, as
// CSS says both: families between commas, the first that there is; a
// weight from 100 to 900.
static FcPattern *wanted_of(const char *family, int weight) {
  FcPattern *wanted = FcPatternCreate();
  char names[120];
  snprintf(names, sizeof names, "%s", family);
  char *others;
  for (char *name = strtok_r(names, ",", &others); name;
       name = strtok_r(NULL, ",", &others)) {
    while (*name == ' ' || *name == '"' || *name == '\'') name++;
    char *end = name + strlen(name);
    while (end > name && (end[-1] == ' ' || end[-1] == '"'
                          || end[-1] == '\'')) *--end = 0;
    FcPatternAddString(wanted, FC_FAMILY, (const FcChar8 *)name);
  }
  FcPatternAddInteger(wanted, FC_WEIGHT, FcWeightFromOpenType(weight));
  FcConfigSubstitute(NULL, wanted, FcMatchPattern);
  FcDefaultSubstitute(wanted);
  return wanted;
}

// Reads the face of a font that fontconfig found, and notes it among the
// faces; returns where, or -1 if it can't be read.
static int face_read(FcPattern *found, const char *family, int weight) {
  FcChar8 *file = NULL;
  int index = 0;
  FcBool embolden = FcFalse;
  FT_Face face = NULL;
  if (!library) FT_Init_FreeType(&library);
  if (FcPatternGetString(found, FC_FILE, 0, &file) == FcResultMatch) {
    FcPatternGetInteger(found, FC_INDEX, 0, &index);
    FcPatternGetBool(found, FC_EMBOLDEN, 0, &embolden);
    FT_New_Face(library, (const char *)file, index, &face);
  }
  if (!face) return -1;
  int k = nfaces++;
  memset(&faces[k], 0, sizeof faces[k]);
  snprintf(faces[k].family, sizeof faces[k].family, "%s", family);
  faces[k].weight = weight;
  faces[k].face = face;
  faces[k].embolden = embolden;
  return k;
}

// Returns the face of a family at a weight.
static int face_of(const char *family, int weight) {
  for (int k = 0; k < nfaces; k++) {
    if (faces[k].weight == weight && !strcmp(faces[k].family, family)) {
      return k;
    }
  }
  if (nfaces == FACES) return 0;
  FcPattern *wanted = wanted_of(family, weight);
  FcResult result;
  FcPattern *found = FcFontMatch(NULL, wanted, &result);
  int k = found ? face_read(found, family, weight) : -1;
  if (k < 0) {
    fprintf(stderr, "ggg: no font for %s\n", family);
    k = nfaces++;
    memset(&faces[k], 0, sizeof faces[k]);
    snprintf(faces[k].family, sizeof faces[k].family, "%s", family);
    faces[k].weight = weight;
  }
  if (found) FcPatternDestroy(found);
  FcPatternDestroy(wanted);
  return k;
}

// Returns the fallback of face `base` that has character `code`: one of
// those found before, or the first that fontconfig has, of the fonts it
// would choose for the family, in its order; or -1 where none has it.
static int fallback_of(int base, int code) {
  for (int i = 0; i < faces[base].nfallbacks; i++) {
    int k = faces[base].fallbacks[i];
    if (FcCharSetHasChar(faces[k].has, (FcChar32)code)) return k;
  }
  for (int i = 0; i < NONE && i < nnone; i++) {
    if (none_has[i] == code) return -1;
  }
  if (faces[base].nfallbacks == FALLBACKS || nfaces == FACES) return -1;
  FcPattern *wanted = wanted_of(faces[base].family, faces[base].weight);
  FcResult result;
  FcFontSet *sorted = FcFontSort(NULL, wanted, FcTrue, NULL, &result);
  int found = -1;
  for (int i = 0; sorted && found < 0 && i < sorted->nfont; i++) {
    FcCharSet *has;
    if (FcPatternGetCharSet(sorted->fonts[i], FC_CHARSET, 0, &has)
            != FcResultMatch
        || !FcCharSetHasChar(has, (FcChar32)code)) {
      continue;
    }
    FcPattern *ready = FcFontRenderPrepare(NULL, wanted, sorted->fonts[i]);
    if (!ready) continue;
    found = face_read(ready, "", faces[base].weight);
    if (found >= 0) {
      faces[found].has = FcCharSetCopy(has);
      faces[base].fallbacks[faces[base].nfallbacks++] = found;
    }
    FcPatternDestroy(ready);
  }
  if (sorted) FcFontSetDestroy(sorted);
  FcPatternDestroy(wanted);
  if (found < 0) none_has[nnone++ % NONE] = code;
  return found;
}

// Sets face k to px pixels high, if it is not.
static void face_sized(int k, float px) {
  if (faces[k].face && faces[k].px != px) {
    FT_Set_Char_Size(faces[k].face, 0, (FT_F26Dot6)(px * 64 + 0.5f), 72, 72);
    faces[k].px = px;
  }
}

// Returns the glyph of character `code` in face `base`, or in one of its
// fallbacks, and which face it is in; or 0, where none has it.
static FT_UInt glyph_in(int base, int code, int *in) {
  *in = base;
  if (!faces[base].face) return 0;
  FT_UInt index = FT_Get_Char_Index(faces[base].face, (FT_ULong)code);
  if (index) return index;
  int k = fallback_of(base, code);
  if (k < 0) return 0;
  *in = k;
  return FT_Get_Char_Index(faces[k].face, (FT_ULong)code);
}

// Writes at `out` the font's ascent and descent.
void font_load(const char *family, float px, int weight, float out[2]) {
  int k = face_of(family, weight);
  face_sized(k, px);
  FT_Face face = faces[k].face;
  out[0] = face ? face->size->metrics.ascender / 64.0f : 0;
  out[1] = face ? -face->size->metrics.descender / 64.0f : 0;
}

// Draws the glyph of character `code` into the atlas, and writes at
// `out` its box there (u v w h), where the box's left edge is from the
// pen, how far its top is above the baseline, and its advance. Returns
// 1 where the atlas had no room for it, and 0 where all is well. A
// character that the face has not is drawn in a fallback that has it; one
// that no face has, as U+FFFD, or where there is none of that either, as
// the face's glyph for what it has not.
int font_glyph(int sheet, const char *family, float px, int weight,
               int code, float out[7]) {
  Glyphs *g = &sheets[sheet];
  if (!g->atlas) font_reset(sheet);
  memset(out, 0, 7 * sizeof *out);
  int base = face_of(family, weight), k;
  if (!faces[base].face) return 0;
  FT_UInt index = glyph_in(base, code, &k);
  if (!index) index = glyph_in(base, 0xfffd, &k);
  if (!index) k = base;
  face_sized(k, px);
  FT_Face face = faces[k].face;
  // as a browser on Linux draws text: hinted lightly, up and down
  // only, and each glyph as wide as its outline says
  if (FT_Load_Glyph(face, index, FT_LOAD_TARGET_LIGHT)) return 0;
  FT_GlyphSlot slot = face->glyph;
  if (faces[k].embolden) FT_GlyphSlot_Embolden(slot);
  out[6] = slot->linearHoriAdvance / 65536.0f;
  if (FT_Render_Glyph(slot, FT_RENDER_MODE_NORMAL)) return 0;
  const FT_Bitmap *drawn = &slot->bitmap;
  if (!drawn->width || !drawn->rows) return 0;
  // a pixel to spare on each side
  int w = drawn->width + 2, h = drawn->rows + 2;
  if (g->rowX + w > ATLAS_SIZE) {
    g->rowX = 0;
    g->rowY += g->rowHeight;
    g->rowHeight = 0;
  }
  if (g->rowY + h > ATLAS_SIZE) return 1;
  for (unsigned y = 0; y < drawn->rows; y++) {
    memcpy(g->atlas + (size_t)(g->rowY + 1 + y) * ATLAS_SIZE + g->rowX + 1,
           drawn->buffer + (size_t)y * drawn->pitch, drawn->width);
  }
  out[0] = g->rowX;
  out[1] = g->rowY;
  out[2] = w;
  out[3] = h;
  out[4] = slot->bitmap_left - 1;
  out[5] = slot->bitmap_top + 1;
  if (g->rowY < g->dirtyFrom) g->dirtyFrom = g->rowY;
  if (g->rowY + h > g->dirtyTo) g->dirtyTo = g->rowY + h;
  g->rowX += w;
  if (h > g->rowHeight) g->rowHeight = h;
  return 0;
}

// Returns the rows of the atlas that were drawn on since this was last
// asked, `rows` of them from `from`; or nothing, if there are none.
const uint8_t *font_drawn(int which, uint32_t *from, uint32_t *rows) {
  Glyphs *g = &sheets[which];
  *from = *rows = 0;
  if (!g->atlas || g->dirtyTo <= g->dirtyFrom) return NULL;
  *from = g->dirtyFrom;
  *rows = g->dirtyTo - g->dirtyFrom;
  g->dirtyFrom = ATLAS_SIZE;
  g->dirtyTo = 0;
  return g->atlas + (size_t)*from * ATLAS_SIZE;
}
