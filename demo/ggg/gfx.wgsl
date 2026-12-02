// ggg/gfx.wgsl - the one shader that draws everything: a frame's records,
// each as a rectangle that covers its shape, in one instanced call.
// gfx.schwa writes the records, and gives the constants named here in
// capitals, ahead of this text.
//
// A record comes in as one instance's attributes, so a pixel reads
// nothing to learn what it draws: head and paint; x0 y0 x1 y1; a and b.
// Positions are device pixels from the screen's top-left corner. The
// screen may be a part of what is drawn on, as a pane of another app's
// is: the host says where its corner is there.

struct Frame {
  size: vec2f,                  // the screen's, in device pixels
  origin: vec2f,                // its corner, in what is drawn on
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<storage, read> extras: array<u32>;
@group(0) @binding(2) var atlas: texture_2d<f32>;

struct Instance {
  @builtin(vertex_index) corner: u32,
  @location(0) head_paint: vec2u,
  @location(1) box: vec4f,
  @location(2) ab: vec2f,
}

struct Pixel {
  @builtin(position) at: vec4f,
  @location(0) @interpolate(flat) head_paint: vec2u,
  @location(1) @interpolate(flat) box: vec4f,
  @location(2) @interpolate(flat) ab: vec2f,
}

// The rectangle of whole pixels that the record's shape can touch: its
// box, and for a shape with a soft edge a pixel more all around.
@vertex
fn vs(i: Instance) -> Pixel {
  let kind = i.head_paint.x & 7u;
  var grow = 1.0;
  if (kind == KIND_SEGMENT) {
    grow = 1.0 + 0.5 * i.ab.x;
  } else if (kind == KIND_GLYPH) {
    grow = 0.0;
  } else if (kind == KIND_BOX && i.ab.x == 0.0 && i.ab.y == 0.0) {
    grow = 0.0;
  }
  let low = floor(min(i.box.xy, i.box.zw) - grow);
  let high = ceil(max(i.box.xy, i.box.zw) + grow);
  let right = i.corner == 1u || i.corner == 3u || i.corner == 5u;
  let bottom = i.corner == 2u || i.corner == 4u || i.corner == 5u;
  let p = vec2f(select(low.x, high.x, right), select(low.y, high.y, bottom));
  var px: Pixel;
  px.at = vec4f(2.0 * p.x / frame.size.x - 1.0,
                1.0 - 2.0 * p.y / frame.size.y, 0.0, 1.0);
  px.head_paint = i.head_paint;
  px.box = i.box;
  px.ab = i.ab;
  return px;
}

// A color word, #xAARRGGBB, as premultiplied red, green, blue and alpha.
fn color_of(word: u32) -> vec4f {
  let a = f32((word >> 24u) & 255u) / 255.0;
  let rgb = vec3f(f32((word >> 16u) & 255u), f32((word >> 8u) & 255u),
                  f32(word & 255u)) / 255.0;
  return vec4f(rgb * a, a);
}

fn extra_f32(at: u32) -> f32 {
  return bitcast<f32>(extras[at]);
}

// How far p is outside a box with corners of radius r: negative inside.
fn box_distance(p: vec2f, box: vec4f, r: f32) -> f32 {
  let center = 0.5 * (box.xy + box.zw);
  let half = 0.5 * abs(box.zw - box.xy);
  let radius = min(r, min(half.x, half.y));
  let q = abs(p - center) - half + radius;
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - radius;
}

// How far p is from the segment from a to b.
fn segment_distance(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let len2 = dot(ba, ba);
  var h = 0.0;
  if (len2 > 0.0) {
    h = clamp(dot(pa, ba) / len2, 0.0, 1.0);
  }
  return length(pa - ba * h);
}

// How far p is outside a polygon of n points, the first at `first` in
// the extras: the distance to its nearest edge, negative if a ray from p
// crosses its edges an odd number of times.
fn polygon_distance(p: vec2f, first: u32, n: u32) -> f32 {
  var d2 = 1.0e12;
  var side = 1.0;
  var j = n - 1u;
  for (var k = 0u; k < n; k++) {
    let vk = vec2f(extra_f32(first + 2u * k), extra_f32(first + 2u * k + 1u));
    let vj = vec2f(extra_f32(first + 2u * j), extra_f32(first + 2u * j + 1u));
    let e = vj - vk;
    let w = p - vk;
    let len2 = dot(e, e);
    var t = 0.0;
    if (len2 > 0.0) {
      t = clamp(dot(w, e) / len2, 0.0, 1.0);
    }
    let q = w - e * t;
    d2 = min(d2, dot(q, q));
    let above = p.y >= vk.y;
    let below = p.y < vj.y;
    let left = e.x * w.y > e.y * w.x;
    if ((above && below && left) || (!above && !below && !left)) {
      side = -side;
    }
    j = k;
  }
  return side * sqrt(d2);
}

// The color of the gradient at `row` in the extras, at p.
fn gradient_at(row: u32, p: vec2f) -> vec4f {
  let a = vec2f(extra_f32(row + 1u), extra_f32(row + 2u));
  let b = vec2f(extra_f32(row + 3u), extra_f32(row + 4u));
  let count = extras[row + 5u];
  if (count < 2u) {
    return color_of(extras[row + 6u]);
  }
  var t = 0.0;
  if (extras[row] == GRADIENT_RADIAL) {
    t = length(p - a) / max(b.x, 1.0);
  } else {
    let e = b - a;
    t = dot(p - a, e) / max(dot(e, e), 1.0);
  }
  let place = clamp(t, 0.0, 1.0) * f32(count - 1u);
  let low = min(u32(place), count - 2u);
  let c = mix(color_of(extras[row + 6u + low]),
              color_of(extras[row + 7u + low]),
              place - f32(low));
  // less than a level of noise either way, by the pixel: a slow gradient
  // would show its 8-bit steps as bands
  let v = fract(0.06711056 * p.x + 0.00583715 * p.y);
  let noise = (fract(52.9829189 * v) - 0.5) / 255.0;
  return vec4f(c.rgb + noise * c.a, c.a);
}

// How much of the pixel a shape covers, from its distance to the shape's
// edge: a pixel on the edge is half covered.
fn coverage(d: f32) -> f32 {
  return clamp(0.5 - d, 0.0, 1.0);
}

@fragment
fn fs(px: Pixel) -> @location(0) vec4f {
  let p = px.at.xy - frame.origin;
  let head = px.head_paint.x;
  let kind = head & 7u;
  var cover = 0.0;
  if (kind == KIND_BOX) {
    let d = box_distance(p, px.box, px.ab.x);
    let line = px.ab.y;
    if (line > 0.0) {
      cover = coverage(abs(d + 0.5 * line) - 0.5 * line);
    } else {
      cover = coverage(d);
    }
  } else if (kind == KIND_SEGMENT) {
    let d = segment_distance(p, px.box.xy, px.box.zw);
    cover = coverage(d - 0.5 * px.ab.x);
  } else if (kind == KIND_POLYGON) {
    cover = coverage(polygon_distance(p, u32(px.ab.x), u32(px.ab.y)));
  } else if (kind == KIND_GLYPH) {
    cover = textureLoad(atlas, vec2i(px.ab + p - px.box.xy), 0).r;
  }
  var color: vec4f;
  if (((head >> 4u) & 15u) == PAINT_GRADIENT) {
    color = gradient_at(px.head_paint.y, p);
  } else {
    color = color_of(px.head_paint.y);
  }
  return color * cover;
}
