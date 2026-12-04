// host/c/font.c - a module's fonts, in the host in C: the glyphs of each,
// drawn by FreeType into an atlas, a byte of cover for each pixel, in
// rows; and what the module is told of them. fontconfig finds the file
// of a family, as "sans-serif" is one. The shader reads glyphs from the
// atlas: the rows that were drawn on since they were last asked for go
// up to the GPU before the next frame.

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <fontconfig/fontconfig.h>
#include <ft2build.h>
#include FT_FREETYPE_H
#include FT_SYNTHESIS_H
#include "host.h"

#define GLYPH_FIRST 32
#define GLYPH_COUNT 95

static FT_Library library;

// A sheet of glyphs: an app has one, and what an app shows of something
// else has another, as a layer of a frame has its own (gpu.h).
typedef struct {
  uint8_t *atlas;
  int rowX, rowY, rowHeight;
  int dirtyFrom, dirtyTo;
} Glyphs;
static Glyphs sheets[2];

// The faces that were asked for, each read once.
static struct {
  char family[120];
  int weight;
  FT_Face face;
  bool embolden;
} faces[16];
static int nfaces;

void font_reset(int which) {
  Glyphs *g = &sheets[which];
  if (!g->atlas) g->atlas = malloc((size_t)ATLAS_SIZE * ATLAS_SIZE);
  memset(g->atlas, 0, (size_t)ATLAS_SIZE * ATLAS_SIZE);
  g->rowX = g->rowY = g->rowHeight = 0;
  g->dirtyFrom = 0;
  g->dirtyTo = ATLAS_SIZE;
}

// Returns the face of a family at a weight, as CSS says both: families
// between commas, the first that there is; a weight from 100 to 900.
static int face_of(const char *family, int weight) {
  for (int k = 0; k < nfaces; k++) {
    if (faces[k].weight == weight && !strcmp(faces[k].family, family)) {
      return k;
    }
  }
  if (nfaces == 16) return 0;
  if (!library) FT_Init_FreeType(&library);
  FcPattern *wanted = FcPatternCreate();
  char names[120];
  snprintf(names, sizeof names, "%s", family);
  for (char *name = strtok(names, ","); name; name = strtok(NULL, ",")) {
    while (*name == ' ' || *name == '"' || *name == '\'') name++;
    char *end = name + strlen(name);
    while (end > name && (end[-1] == ' ' || end[-1] == '"'
                          || end[-1] == '\'')) *--end = 0;
    FcPatternAddString(wanted, FC_FAMILY, (const FcChar8 *)name);
  }
  FcPatternAddInteger(wanted, FC_WEIGHT, FcWeightFromOpenType(weight));
  FcConfigSubstitute(NULL, wanted, FcMatchPattern);
  FcDefaultSubstitute(wanted);
  FcResult result;
  FcPattern *found = FcFontMatch(NULL, wanted, &result);
  FcChar8 *file = NULL;
  int index = 0;
  FcBool embolden = FcFalse;
  FT_Face face = NULL;
  if (found && FcPatternGetString(found, FC_FILE, 0, &file) == FcResultMatch) {
    FcPatternGetInteger(found, FC_INDEX, 0, &index);
    FcPatternGetBool(found, FC_EMBOLDEN, 0, &embolden);
    FT_New_Face(library, (const char *)file, index, &face);
  }
  if (!face) fprintf(stderr, "ggg: no font for %s\n", family);
  snprintf(faces[nfaces].family, sizeof faces[0].family, "%s", family);
  faces[nfaces].weight = weight;
  faces[nfaces].face = face;
  faces[nfaces].embolden = embolden;
  if (found) FcPatternDestroy(found);
  FcPatternDestroy(wanted);
  return nfaces++;
}

// Writes at `out` the font's ascent and descent, then for each glyph
// its box in the atlas (u v w h), where the box's left edge is from the
// pen, how far its top is above the baseline, and its advance.
void font_load(int sheet, const char *family, float px, int weight,
               float *out) {
  Glyphs *g = &sheets[sheet];
  if (!g->atlas) font_reset(sheet);
  int which = face_of(family, weight);
  FT_Face face = faces[which].face;
  float table[2 + 7 * GLYPH_COUNT];
  memset(table, 0, sizeof table);
  if (face) {
    FT_Set_Char_Size(face, 0, (FT_F26Dot6)(px * 64 + 0.5f), 72, 72);
    table[0] = face->size->metrics.ascender / 64.0f;
    table[1] = -face->size->metrics.descender / 64.0f;
  }
  for (int i = 0; face && i < GLYPH_COUNT; i++) {
    // as a browser on Linux draws text: hinted lightly, up and down
    // only, and each glyph as wide as its outline says
    if (FT_Load_Char(face, GLYPH_FIRST + i, FT_LOAD_TARGET_LIGHT)) continue;
    FT_GlyphSlot slot = face->glyph;
    if (faces[which].embolden) FT_GlyphSlot_Embolden(slot);
    float advance = slot->linearHoriAdvance / 65536.0f;
    if (FT_Render_Glyph(slot, FT_RENDER_MODE_NORMAL)) continue;
    float *row = table + 2 + 7 * i;
    row[6] = advance;
    const FT_Bitmap *drawn = &slot->bitmap;
    if (!drawn->width || !drawn->rows) continue;
    // a pixel to spare on each side
    int w = drawn->width + 2, h = drawn->rows + 2;
    if (g->rowX + w > ATLAS_SIZE) {
      g->rowX = 0;
      g->rowY += g->rowHeight;
      g->rowHeight = 0;
    }
    if (g->rowY + h > ATLAS_SIZE) {
      fprintf(stderr, "ggg: the glyph atlas is full\n");
      break;
    }
    for (unsigned y = 0; y < drawn->rows; y++) {
      memcpy(g->atlas + (size_t)(g->rowY + 1 + y) * ATLAS_SIZE + g->rowX + 1,
             drawn->buffer + (size_t)y * drawn->pitch, drawn->width);
    }
    row[0] = g->rowX;
    row[1] = g->rowY;
    row[2] = w;
    row[3] = h;
    row[4] = slot->bitmap_left - 1;
    row[5] = slot->bitmap_top + 1;
    if (g->rowY < g->dirtyFrom) g->dirtyFrom = g->rowY;
    if (g->rowY + h > g->dirtyTo) g->dirtyTo = g->rowY + h;
    g->rowX += w;
    if (h > g->rowHeight) g->rowHeight = h;
  }
  memcpy(out, table, sizeof table);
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
