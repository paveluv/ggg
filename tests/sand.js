// tests/sand.js - apps/sand.schwa as it begins, read back from the
// screen's frame: the table's boards, the stone, the sand and the
// water are there, and the GPU refused none of its shaders; its glass
// shows the frame before, about the pointer, pixel for pixel; and a
// box of half as many cells each way begins as the first did. It is
// no more than that: what the app does is checked by hand, by the
// checks that it shows. Run in the page by tools/shot.mjs, as its
// --eval.
(async () => {
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  // The things of a frame, by their colors: how many pixels of each.
  const things = ({ width, height, data }, of) => {
    const seen = { boards: 0, stone: 0, sand: 0, water: 0 };
    for (let k = 0; k < width * height * 4; k += 4) {
      const [r, g, b] = [data[k], data[k + 1], data[k + 2]];
      if (r > 120 && r > g + 25 && g > b + 25) seen.boards++;
      if (Math.abs(r - g) < 8 && b >= g && b < g + 30 && r > 60) seen.stone++;
      if (r > 170 && g > 140 && b > 70 && b < 150 && r > b + 60) seen.sand++;
      if (b > 150 && b > r + 80 && b > g + 40) seen.water++;
    }
    for (const thing of of) {
      if (seen[thing] < 200) {
        throw new Error(`${seen[thing]} pixels of the frame are ${thing}`);
      }
    }
    return Object.values(seen).join(' ');
  };
  await wait(5000);
  if (ggg.refused) throw new Error(`${ggg.refused} shaders were refused`);
  // the pointer on the stone's edge: what is about it is kept of this
  // frame, and the next has it in the glass, a texel for a pixel
  const at = { x: 276, y: 420 };
  ggg.app.pointer(0, at.x, at.y, 0);
  await wait(500);
  const first = await ggg.read();
  const began = things(first, ['boards', 'stone', 'sand', 'water']);
  const { width, height, data } = await ggg.read();
  const side = 48;
  const times = Math.max(2, Math.floor(Math.min(288, 0.4 * height) / side));
  const left = Math.floor(width - side * times - 16), top = 128;
  const colors = new Set();
  let wrong = 0;
  for (let j = 1; j < side - 1; j++) {
    for (let i = 1; i < side - 1; i++) {
      const from = 4 * ((at.y - side / 2 + j) * first.width
                        + at.x - side / 2 + i);
      colors.add(first.data.slice(from, from + 3).join(' '));
      for (const [dx, dy] of [[0, 0], [times - 1, times - 1]]) {
        const to = 4 * ((top + times * j + dy) * width + left + times * i + dx);
        for (let c = 0; c < 3; c++) {
          if (data[to + c] !== first.data[from + c]) wrong++;
        }
      }
    }
  }
  if (wrong || colors.size < 8) {
    throw new Error(`the glass differs from the frame before it in ${wrong} `
                    + `places, of ${colors.size} colors`);
  }
  // a box of half as many cells each way, in place of this one
  ggg.app.key(45, 0);
  await wait(2500);
  const smaller = things(await ggg.read(), ['boards', 'stone']);
  if (ggg.refused) throw new Error(`${ggg.refused} shaders were refused`);
  console.log(`sand: ok, ${began}; a glass of ${colors.size} colors; `
              + `and half as big, ${smaller}`);
})()
