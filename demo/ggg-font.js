// host/js/ggg-font.js - a module's fonts: the glyphs of each, drawn on a 2D
// canvas, white on clear, in rows, and what the module is told of them.
// The canvas is an atlas, which the shader reads glyphs from: what was
// drawn on it since it was last asked for goes up to the GPU before the
// next frame. The thread that runs the module draws the glyphs, since
// the module is told their sizes as it asks; the thread that has the
// GPU may be another (ggg-app.js), and is then sent the rows.

export const ATLAS_SIZE = 2048;
const GLYPH_FIRST = 32;
const GLYPH_COUNT = 95;

// Returns the fonts of a module: `string` reads a string of the module's
// memory, and `memory` returns that memory.
export function fonts(string, memory) {
  const sheet = new OffscreenCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const pen = sheet.getContext('2d', { willReadFrequently: true });
  let rowX = 0, rowY = 0, rowHeight = 0;
  let dirtyFrom = ATLAS_SIZE, dirtyTo = 0;

  function reset() {
    pen.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
    rowX = rowY = rowHeight = 0;
    dirtyFrom = 0;
    dirtyTo = ATLAS_SIZE;
  }

  // Writes at `out` the font's ascent and descent, then for each glyph
  // its box in the atlas (u v w h), where the box's left edge is from
  // the pen, how far its top is above the baseline, and its advance.
  function load(family, px, weight, out) {
    pen.font = `${weight} ${px}px ${string(family)}`;
    pen.textBaseline = 'alphabetic';
    pen.fillStyle = '#fff';
    const line = pen.measureText('Mg');
    const table = new Float32Array(2 + 7 * GLYPH_COUNT);
    table[0] = line.fontBoundingBoxAscent;
    table[1] = line.fontBoundingBoxDescent;
    for (let i = 0; i < GLYPH_COUNT; i++) {
      const char = String.fromCharCode(GLYPH_FIRST + i);
      const m = pen.measureText(char);
      // a pixel to spare on each side, for what antialiasing spills
      const left = Math.ceil(m.actualBoundingBoxLeft) + 1;
      const top = Math.ceil(m.actualBoundingBoxAscent) + 1;
      const w = left + Math.ceil(m.actualBoundingBoxRight) + 1;
      const h = top + Math.ceil(m.actualBoundingBoxDescent) + 1;
      const inked = m.actualBoundingBoxRight + m.actualBoundingBoxLeft > 0
        && m.actualBoundingBoxAscent + m.actualBoundingBoxDescent > 0;
      const row = 2 + 7 * i;
      table[row + 6] = m.width;
      if (!inked) continue;
      if (rowX + w > ATLAS_SIZE) {
        rowX = 0;
        rowY += rowHeight;
        rowHeight = 0;
      }
      if (rowY + h > ATLAS_SIZE) {
        console.warn('ggg: the glyph atlas is full');
        break;
      }
      pen.fillText(char, rowX + left, rowY + top);
      table.set([rowX, rowY, w, h, -left, top], row);
      dirtyFrom = Math.min(dirtyFrom, rowY);
      dirtyTo = Math.max(dirtyTo, rowY + h);
      rowX += w;
      rowHeight = Math.max(rowHeight, h);
    }
    new Float32Array(memory().buffer, out, table.length).set(table);
  }

  // Returns the rows of the atlas that were drawn on since this was last
  // asked, as { from, rows, coverage }, a byte for each pixel; or null
  // if there are none.
  function drawn() {
    if (dirtyTo <= dirtyFrom) return null;
    const from = dirtyFrom, rows = dirtyTo - dirtyFrom;
    const rgba = pen.getImageData(0, from, ATLAS_SIZE, rows).data;
    const coverage = new Uint8Array(ATLAS_SIZE * rows);
    for (let i = 0; i < coverage.length; i++) coverage[i] = rgba[4 * i + 3];
    dirtyFrom = ATLAS_SIZE;
    dirtyTo = 0;
    return { from, rows, coverage };
  }

  return { load, reset, drawn };
}
