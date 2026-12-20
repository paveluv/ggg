// tests/solid.js - what tests/solid.schwa drew on the screen's frame,
// read back: the near square in front of the far one, though it was
// drawn first, and its slanted edge smooth, a pixel there being
// something of both. Run in the page by tools/shot.mjs, as its --eval.
(async () => {
  await new Promise((done) => setTimeout(done, 600));
  const { width, height, data } = await ggg.read();
  const at = (x, y) => {
    const k = (Math.round(x) + Math.round(y) * width) * 4;
    return [data[k], data[k + 1], data[k + 2]];
  };
  const is = (pixel, r, g) => pixel[0] === r && pixel[1] === g;
  const middle = [width / 2, height / 2];
  // the near one is red, at the middle; the far one green, beside it
  if (!is(at(...middle), 255, 0)) {
    throw new Error(`the middle is ${at(...middle)}, and not the near one`);
  }
  const beside = [middle[0] + height / 4, middle[1]];
  if (!is(at(...beside), 0, 255)) {
    throw new Error(`beside it is ${at(...beside)}, and not the far one`);
  }
  // along a row above the middle, from the one into the other: some
  // pixel is of both, where four samples are made one
  let both = 0;
  for (let x = middle[0]; x < beside[0]; x++) {
    const [r, g] = at(x, middle[1] - height / 8);
    if (r > 0 && r < 255 && g > 0 && g < 255) both++;
  }
  if (both === 0) throw new Error('no pixel of an edge is of both sides');
  // the disc that a square's alpha cuts out, as coverage: blue at its
  // middle, and at the square's corner what is behind
  const disc = [width * 0.15, height * 0.85];
  if (!(at(...disc)[2] === 255 && at(...disc)[0] === 0)) {
    throw new Error(`the disc's middle is ${at(...disc)}, and not blue`);
  }
  const corner = [width * 0.15 - width * 0.095, height * 0.85 + height * 0.095];
  if (at(...corner)[2] !== 0) {
    throw new Error(`the square's corner is ${at(...corner)}, where alpha \
was 0`);
  }
  console.log(`solid: ok, ${both} of an edge`);
})()
