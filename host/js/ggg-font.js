// host/js/ggg-font.js - a module's fonts: glyphs drawn on a 2D canvas,
// white on clear, in rows, each as the module first asks for it, and
// what the module is told of them. The canvas is an atlas, which the
// shader reads glyphs from: what was drawn on it since it was last
// asked for goes up to the GPU before the next frame. The thread that
// runs the module draws the glyphs, since the module is told their
// sizes as it asks; the thread that has the GPU may be another
// (ggg-app.js), and is then sent the rows.

export const ATLAS_SIZE = 2048;

// Returns the fonts of a module: `string` reads a string of the module's
// memory, and `memory` returns that memory.
export function fonts(string, memory) {
  const sheet = new OffscreenCanvas(ATLAS_SIZE, ATLAS_SIZE);
  const pen = sheet.getContext('2d', { willReadFrequently: true });
  pen.textBaseline = 'alphabetic';
  pen.fillStyle = '#fff';
  let rowX = 0, rowY = 0, rowHeight = 0;
  let dirtyFrom = ATLAS_SIZE, dirtyTo = 0;
  let face = '';

  // What was drawn is not sent again: the rows drawn on after are, and
  // the glyphs that the module asks for from here on are all in them.
  function reset() {
    pen.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
    rowX = rowY = rowHeight = 0;
  }

  // Has the pen write in a font, as CSS says one, where it writes in
  // another: a canvas reads what it is told each time.
  function use(family, px, weight) {
    const css = `${weight} ${px}px ${string(family)}`;
    if (css !== face) pen.font = face = css;
  }

  // Writes at `out` the font's ascent and descent.
  function load(family, px, weight, out) {
    use(family, px, weight);
    const line = pen.measureText('Mg');
    new Float32Array(memory().buffer, out >>> 0, 2)
      .set([line.fontBoundingBoxAscent, line.fontBoundingBoxDescent]);
  }

  // Draws the glyph of character `code`, and writes at `out` its box in
  // the atlas (u v w h), where the box's left edge is from the pen, how
  // far its top is above the baseline, and its advance. Returns 1 where
  // the atlas had no room for it, and 0 where all is well. A character
  // that the font has not is drawn in another font, as a page does.
  function glyph(family, px, weight, code, out) {
    use(family, px, weight);
    const char = String.fromCodePoint(code);
    const m = pen.measureText(char);
    const row = [0, 0, 0, 0, 0, 0, m.width];
    let full = 0;
    // a pixel to spare on each side, for what antialiasing spills
    const left = Math.ceil(m.actualBoundingBoxLeft) + 1;
    const top = Math.ceil(m.actualBoundingBoxAscent) + 1;
    const w = left + Math.ceil(m.actualBoundingBoxRight) + 1;
    const h = top + Math.ceil(m.actualBoundingBoxDescent) + 1;
    const inked = m.actualBoundingBoxRight + m.actualBoundingBoxLeft > 0
      && m.actualBoundingBoxAscent + m.actualBoundingBoxDescent > 0;
    if (inked && rowX + w > ATLAS_SIZE) {
      rowX = 0;
      rowY += rowHeight;
      rowHeight = 0;
    }
    if (inked && rowY + h > ATLAS_SIZE) full = 1;
    else if (inked) {
      pen.fillText(char, rowX + left, rowY + top);
      row.splice(0, 6, rowX, rowY, w, h, -left, top);
      dirtyFrom = Math.min(dirtyFrom, rowY);
      dirtyTo = Math.max(dirtyTo, rowY + h);
      rowX += w;
      rowHeight = Math.max(rowHeight, h);
    }
    new Float32Array(memory().buffer, out >>> 0, 7).set(row);
    return full;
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

  return { load, glyph, reset, drawn };
}
