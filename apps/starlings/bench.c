// apps/starlings/bench.c - the flock's model flown on the CPU by many
// threads, and measured: what apps/starlings/model.schwa says, said again
// in C, for flocks of up to 131,072 birds to be flown some minutes in
// some seconds, with a rule changed or left out. It is what the model
// was found with (apps/starlings/model.md), and neither the build nor the
// tests need it.
//
//   gcc -O2 -fopenmp -o out/bench apps/starlings/bench.c -lpng -lm
//   out/bench n=16384 T=180 out=out/flight
//
// A word of the command is a number of the run or of the model, by its
// name here: n=4096 turn_bank=0.5 pull=0. The run says what the birds
// are (one body, how far apart, how alike their headings, the slab they
// are in) and what a watcher on the shore sees of them, beside the same
// numbers measured from a film of starlings; and writes frames of the
// flight, a few seconds apart, in one picture. Lengths are metres,
// times seconds, forces newtons; y is up, 0 the roost's own height, and
// the water 60 under it.
#include <math.h>
#include <omp.h>
#include <png.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct { float x, y, z; } V;
static inline V v3(float x, float y, float z) { V a = {x, y, z}; return a; }
static inline V add(V a, V b) { return v3(a.x + b.x, a.y + b.y, a.z + b.z); }
static inline V sub(V a, V b) { return v3(a.x - b.x, a.y - b.y, a.z - b.z); }
static inline V mul(V a, float s) { return v3(a.x * s, a.y * s, a.z * s); }
static inline float dot(V a, V b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
static inline V cross(V a, V b) {
  return v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z,
            a.x * b.y - a.y * b.x);
}
static inline float len(V a) { return sqrtf(dot(a, a)); }
static inline V unit(V a) {
  return mul(a, 1 / sqrtf(fmaxf(1e-12f, dot(a, a))));
}
static inline float clampf(float x, float lo, float hi) {
  return x < lo ? lo : x > hi ? hi : x;
}
static inline float clamp01(float x) { return clampf(x, 0, 1); }
static inline V level_right(V e) {
  V s = cross(e, v3(0, 1, 0));
  return dot(s, s) > 1e-10f ? unit(s) : v3(1, 0, 0);
}

// ---- the numbers: the run's, then the model's as model.schwa has them
#define NUMBERS \
  X(n, 16384) X(T, 180) X(dt, 1.0 / 60) X(roost, 0) X(headon, 0) \
  X(from, 20) X(every, 0.25) X(sheet_every, 12) X(frames, 12) X(eye, 0) \
  X(gain, 7) X(hawk, -1) \
  X(cruise, 10) X(mass, 0.08) X(gravity, 9.81) X(glide, 3.3) X(settle, 1) \
  X(slowest, 5) X(fastest, 18) X(roll_in, 0.2) X(bank_most, 1.3) \
  X(slip, 0.3) X(reach, 2.4) X(hollow, 0.2) X(halo, 1.37) X(push, 1) \
  X(pull, 1) X(along, 5) X(along_most, 0.5) X(sheet, 0.03) \
  X(sheet_most, 0.3) X(edge_pull, 0.6) X(few, 6) X(back, 0.5) \
  X(back_from, 0.4) X(roost_in, 0.01) X(roost_most, 1) X(level, 0.2) \
  X(band, 25) X(keep, -28) X(sway, 22) X(water, -59) X(reaction, 0.08) \
  X(fresh, 0.35) X(turn_bank, 0.7) X(turn_odds, 0.5) X(turn_skew, 0.6) \
  X(turn_most, 12) X(turn_rest, 2) X(turn_flock, 0) \
  X(roll_bank, 1) X(roll_all, 0.55) X(roll_rest, 1) X(roll_fade, 0.92) \
  X(roll_least, 0.08) X(ripple, 0.00002) X(alarm_far, 50) \
  X(alarm_near, 16) X(flee, 1) X(huddle, 0) X(gust, 0.06) X(back_lead, 3) \
  X(back_full, 20) \
  X(hawk_stays, 0) X(hawks, 1) \
  X(bed, 60) X(bed_wide, 15) X(aim_bed, 0) X(turn_ramp, 0.05) \
  X(dip_rate, 0.06) X(dip_seeds, 15) X(dip_fade, 0.92) X(dip_least, 0.3) \
  X(dip_all, 6) X(dip_rest, 20) X(dip_low, -55) X(dip_pull, 1) \
  X(dip_in, 0.2) X(wind, -1) X(breeze, 20) X(track, 0) X(skew_any, 0) \
  X(turn_any, 0) X(stadium, 0) X(skew_lo, 0.2) X(skew_hi, 1.3) \
  X(dip_band, 8) X(dip_deep, 12) \
  X(clear_least, 5) X(clear_more, 7) X(clear_push, 2) X(room, 0.022)
typedef struct {
#define X(k, d) float k;
  NUMBERS
#undef X
} Numbers;
static Numbers P = {
#define X(k, d) d,
  NUMBERS
#undef X
};

// ---- the birds: as the app's four vectors have them
typedef struct {
  V at; float time;                     // where; its manoeuvre's time
  V going; float bank;
  float to_x, to_z, roll, ends;         // its manoeuvre
  float rest, fear, turn;               // the turn it last took, by number
  float dip, dip_s;                     // a descent to the reeds: its time,
} Bird;                                 // and how much of one it is
static int N;
static Bird *birds, *next;
static V middle, way;                   // the flock's, by 256 of its birds
static V hawks_at[8], hawks_going[8]; static int hawk_there;

static float chance(int32_t n) {
  uint32_t x = (uint32_t)n;
  x = (x ^ (x >> 16)) * 0x7feb352dU;
  x = (x ^ (x >> 15)) * 0x846ca68bU;
  x ^= x >> 16;
  return (x & 0xffffff) * (1.0f / 16777216.0f);
}
static float roost_of(int n) {
  return 40 + 1.2f * sqrtf(n * (0.5f / (float)M_PI));
}
// The air that moves: so fast 10 m over the water, slower under that
// and faster over it, as wind is over open water.
static V wind_at(V p) {
  float fast = P.wind < 0 ? P.breeze * P.gust : P.wind;
  if (fast <= 0) return v3(0, 0, 0);
  // by the eighth root of the height, as three square roots
  return mul(v3(0.2f, 0, 0.98f),
             fast * sqrtf(sqrtf(sqrtf(0.1f * fmaxf(1, p.y + 60)))));
}
// The reed bed's place nearest a bird: the bed lies along z, so far to
// each side of the roost's middle.
static V bed_near(V p) {
  return v3(0, 0, clampf(p.z, -P.bed, P.bed));
}
static float height_at(V p, float time) {
  return P.keep + P.room * (sqrtf(fmaxf(N, 1024)) - 32) + P.sway *
    (0.6f * sinf(0.011f * p.x + 0.007f * p.z + 0.09f * time) +
     0.4f * sinf(-0.009f * p.x + 0.015f * p.z + 0.13f * time + 2.1f));
}
// The air's unrest at a place: a push that is another some tens of
// metres on and a second or two later.
static V gust_at(V p, float time) {
  V a = mul(v3(0.6f, 0.5f, -0.6f),
            sinf(0.105f * p.x + 0.061f * p.z + 0.7f * time));
  V b = mul(v3(-0.5f, 0.6f, 0.6f),
            sinf(-0.093f * p.x + 0.11f * p.y + 0.17f * p.z + 0.9f * time +
                 1.7f));
  V c = mul(v3(0.4f, -0.5f, 0.75f),
            sinf(0.27f * p.x + 0.19f * p.y - 0.15f * p.z + 1.3f * time + 4.1f));
  return add(a, add(b, c));
}
static void hatch(void) {
  float lng = sqrtf(N * 0.05f);
  for (int i = 0; i < N; i++) {
    int k = 7 * i;
    Bird *b = &birds[i];
    memset(b, 0, sizeof *b);
    b->at = v3(0.3f * roost_of(N) + 2 * lng * (2 * chance(k) - 1),
               P.keep + 10 * (chance(k + 1) - 0.5f),
               lng * (2 * chance(k + 2) - 1));
    b->going = mul(unit(v3(0.05f * (chance(k + 3) - 0.5f),
                           0.02f * (chance(k + 4) - 0.5f), 1)), P.cruise);
    if (P.headon) {                     // from the roost's middle, straight out
      b->at.x -= 0.3f * roost_of(N);
    }
  }
}

// ---- the birds by where they are, in cells as wide as their reach
#define BUCKETS (1 << 18)
static int *head, *link_;
static inline int cell_of(float x) { return (int)floorf(x / P.reach); }
static inline uint32_t bucket(int x, int y, int z) {
  return ((uint32_t)x * 73856093U ^ (uint32_t)y * 19349663U ^
          (uint32_t)z * 83492791U) & (BUCKETS - 1);
}
static void list_birds(void) {
  memset(head, -1, BUCKETS * sizeof(int));
  for (int i = 0; i < N; i++) {
    V p = birds[i].at;
    uint32_t b = bucket(cell_of(p.x), cell_of(p.y), cell_of(p.z));
    link_[i] = head[b];
    head[b] = i;
  }
}

// ---- the count of birds in wide cells, and its slope
#define WIDE 48
#define HIGH 24
#define CELL 12.0f
#define UNDER 60.0f
static int counted[WIDE * HIGH * WIDE];
static float slopes[WIDE * HIGH * WIDE][4];
static int field_of(V p) {
  int x = (int)floorf(p.x / CELL + WIDE / 2);
  int y = (int)floorf((p.y + UNDER) / CELL);
  int z = (int)floorf(p.z / CELL + WIDE / 2);
  if (x < 0 || x >= WIDE || y < 0 || y >= HIGH || z < 0 || z >= WIDE)
    return -1;
  return x + WIDE * (y + HIGH * z);
}
static int count_at(int x, int y, int z) {
  if (x < 0 || x >= WIDE || y < 0 || y >= HIGH || z < 0 || z >= WIDE)
    return 0;
  return counted[x + WIDE * (y + HIGH * z)];
}
static void count_birds(void) {
  memset(counted, 0, sizeof counted);
  for (int i = 0; i < N; i++) {
    int c = field_of(birds[i].at);
    if (c >= 0) counted[c]++;
  }
#pragma omp parallel for
  for (int z = 0; z < WIDE; z++)
    for (int y = 0; y < HIGH; y++)
      for (int x = 0; x < WIDE; x++) {
        float *s = slopes[x + WIDE * (y + HIGH * z)];
        s[0] = (count_at(x + 1, y, z) - count_at(x - 1, y, z)) * (0.5f / CELL);
        s[1] = (count_at(x, y + 1, z) - count_at(x, y - 1, z)) * (0.5f / CELL);
        s[2] = (count_at(x, y, z + 1) - count_at(x, y, z - 1)) * (0.5f / CELL);
        s[3] = count_at(x, y, z);
      }
}
// The slope and the count where a bird is, its own part taken off.
static void field_at(V p, float got[4]) {
  float a[3] = {p.x / CELL + WIDE / 2 - 0.5f, (p.y + UNDER) / CELL - 0.5f,
                p.z / CELL + WIDE / 2 - 0.5f};
  int c[3]; float t[3], o[3];
  for (int k = 0; k < 3; k++) {
    c[k] = (int)floorf(a[k]);
    t[k] = a[k] - c[k];
    o[k] = fmaxf(t[k], 1 - t[k]);
  }
  got[0] = got[1] = got[2] = got[3] = 0;
  if (c[0] < 0 || c[0] >= WIDE - 1 || c[1] < 0 || c[1] >= HIGH - 1 ||
      c[2] < 0 || c[2] >= WIDE - 1)
    return;
  for (int k = 0; k < 8; k++) {
    float w = ((k & 1) ? t[0] : 1 - t[0]) * ((k & 2) ? t[1] : 1 - t[1]) *
              ((k & 4) ? t[2] : 1 - t[2]);
    int cell = c[0] + (k & 1) +
               WIDE * (c[1] + ((k >> 1) & 1) + HIGH * (c[2] + (k >> 2)));
    float *s = slopes[cell];
    for (int j = 0; j < 4; j++) got[j] += w * s[j];
  }
  float h = 0.5f / CELL;
  got[0] -= (1 - o[0]) * o[1] * o[2] * (t[0] >= 0.5f ? h : -h);
  got[1] -= o[0] * (1 - o[1]) * o[2] * (t[1] >= 0.5f ? h : -h);
  got[2] -= o[0] * o[1] * (1 - o[2]) * (t[2] >= 0.5f ? h : -h);
  got[3] -= o[0] * o[1] * o[2];
}

// ---- a bird, a step on: model.schwa's `advance`, with the app's
// looking through the cells about it
static void step_bird(int i, int step, float roost) {
  const Bird *b = &birds[i];
  float dt = P.dt;
  V p = b->at, v = b->going;
  float s = fmaxf(0.1f, len(v));
  V e = mul(v, 1 / s);
  int near_j[7]; float near_d2[7]; int found = 0;
  V around = v3(0, 0, 0); float crowd = 0;
  float seen_turn[4] = {0, 0, 0, 0}, seen_roll[2] = {0, 0};
  float seen_dip = 0;
  int cx = cell_of(p.x), cy = cell_of(p.y), cz = cell_of(p.z);
  for (int dz = -1; dz <= 1; dz++)
    for (int dy = -1; dy <= 1; dy++)
      for (int dx = -1; dx <= 1; dx++)
        for (int j = head[bucket(cx + dx, cy + dy, cz + dz)]; j >= 0;
             j = link_[j]) {
          const Bird *o = &birds[j];
          V d = sub(o->at, p);
          float d2 = dot(d, d);
          if (j == i || d2 >= P.reach * P.reach ||
              cell_of(o->at.x) != cx + dx || cell_of(o->at.y) != cy + dy ||
              cell_of(o->at.z) != cz + dz)
            continue;
          around = add(around, mul(d, 1 / sqrtf(fmaxf(1e-12f, d2))));
          crowd++;
          // the nearest seven, the nearest first; ties by the index
          int k = found < 7 ? found : 6;
          if (found < 7 || d2 < near_d2[6] ||
              (d2 == near_d2[6] && j < near_j[6])) {
            while (k > 0 && (near_d2[k - 1] > d2 ||
                             (near_d2[k - 1] == d2 && near_j[k - 1] > j))) {
              near_d2[k] = near_d2[k - 1]; near_j[k] = near_j[k - 1]; k--;
            }
            near_d2[k] = d2; near_j[k] = j;
            if (found < 7) found++;
          }
          // a manoeuvre just begun: of turns the newest, of rolls the
          // strongest
          if (o->time > 0 && o->time < P.fresh) {
            if (o->to_x != 0 || o->to_z != 0) {
              if (o->turn > seen_turn[3]) {
                seen_turn[0] = o->to_x; seen_turn[1] = o->to_z;
                seen_turn[2] = o->roll; seen_turn[3] = o->turn;
              }
            } else if (fabsf(o->roll) > fabsf(seen_roll[0])) {
              seen_roll[0] = o->roll; seen_roll[1] = o->ends;
            }
          }
          // a descent just begun: the fullest
          if (o->dip > 0 && o->dip < P.fresh && o->dip_s > seen_dip)
            seen_dip = o->dip_s;
        }
  V near = v3(0, 0, 0); float near_far = 1e9f;
  V toward = v3(0, 0, 0), heads = v3(0, 0, 0); float fear_seen = 0;
  for (int k = 0; k < found; k++) {
    const Bird *o = &birds[near_j[k]];
    V d = sub(o->at, p);
    if (k == 0) {
      near_far = len(d);
      near = near_far > 1e-6f ? mul(d, 1 / near_far)
                              : v3(i < near_j[0] ? 1 : -1, 0, 0);
    }
    toward = add(toward, unit(d));
    heads = add(heads, unit(o->going));
    fear_seen = fmaxf(fear_seen, o->fear);
  }
  V side = level_right(e), over = cross(side, e);
  float sb = sinf(b->bank), cb = cosf(b->bank);
  V right = sub(mul(side, cb), mul(over, sb));
  V up = add(mul(over, cb), mul(side, sb));
  // the falcon that it minds: the nearest
  V hawk_at = hawks_at[0], hawk_going = hawks_going[0];
  for (int k = 1; k < (int)P.hawks; k++)
    if (len(sub(p, hawks_at[k])) < len(sub(p, hawk_at))) {
      hawk_at = hawks_at[k]; hawk_going = hawks_going[k];
    }
  V from = sub(p, hawk_at);
  float gap = len(from) + 1e-4f;
  V bearing = mul(from, 1 / gap);
  V closing_way = sub(hawk_going, v);
  float closing = dot(closing_way, bearing);
  int direct = hawk_there && gap < P.alarm_near && (closing > -1 || gap < 5);
  float scare = fmaxf(0.9f * fear_seen,
                      hawk_there ? clamp01(1 - gap / P.alarm_far) : 0);
  float fear = b->fear;
  fear = scare > fear ? fear + (scare - fear) * fminf(1, dt * 10)
                      : fear * (1 - fminf(1, dt / 3));
  V f = direct ? mul(bearing, P.flee * (1 - gap / P.alarm_near))
               : v3(0, 0, 0);
  // apart from the nearest
  float beyond = near_far - P.hollow;
  f = add(f, mul(near, -P.push * (beyond < 0 ? 1 : expf(-beyond * beyond /
                                                         (P.halo * P.halo)))));
  // toward the seven, and the way they go
  float sees = 1 / fmaxf(1, (float)found);
  V mean = mul(around, 1 / fmaxf(1, crowd));
  f = add(f, mul(toward, P.pull * len(mean) * (1 + P.huddle * fear) * sees));
  if (found) {
    V differ = sub(mul(heads, sees), e);
    f = add(f, mul(differ, fminf(P.along, P.along_most /
                                            fmaxf(1e-6f, len(differ)))));
  }
  // the sheet, the edge, and back from far off
  float field[4];
  field_at(p, field);
  V slope = v3(field[0], field[1], field[2]);
  V to_middle = sub(middle, p);
  float middle_far = sqrtf(fmaxf(1e-6f, dot(to_middle, to_middle)));
  if (field[3] > 1e-3f)
    f = add(f, mul(up, clampf(P.sheet * (0.5f * CELL * CELL) * dot(slope, up) /
                                field[3], -P.sheet_most, P.sheet_most)));
  float steep = len(slope);
  f = add(f, mul(steep > 1e-4f ? mul(slope, 1 / steep)
                               : mul(to_middle, 1 / middle_far),
                 P.edge_pull * clamp01(1 - crowd / P.few)));
  // from far off, back to the flock: to where its middle will be
  float beyond_it = middle_far - P.back_from * roost;
  V aim = unit(add(to_middle, mul(way, P.cruise * P.back_lead)));
  f = add(f, mul(aim, P.back * clamp01(beyond_it / P.back_full)));
  // the roost, and the height that is kept: the roost is the air
  // within so far of the reed bed, and a bird is where the air it
  // flies in takes it as well as where it flies
  V bed = bed_near(p);
  V from_bed = v3(p.x - bed.x, 0, p.z - bed.z);
  float bed_far = sqrtf(fmaxf(1e-6f, dot(from_bed, from_bed)));
  V out = P.stadium ? from_bed : v3(p.x, 0, p.z);
  float out_far = sqrtf(fmaxf(1e-6f, dot(out, out)));
  V outward = mul(out, 1 / out_far);
  V air = wind_at(p);
  V over_ground = unit(v3(v.x + air.x, 0, v.z + air.z));
  float heading_out = 0.5f + 0.5f * dot(over_ground, outward);
  f = add(f, mul(side, (dot(side, outward) > 0 ? -1 : 1) * heading_out *
                         fminf(P.roost_most,
                               P.roost_in * fmaxf(0, out_far - roost))));
  // a descent: down to the reeds, the more the fuller it is, and in
  // over them from beside them
  float dip = b->dip, dip_s = b->dip_s;
  float down = dip > 0 ? dip_s * clamp01(dip * 2) : 0;
  float keeps = height_at(p, step * dt);
  keeps += (P.dip_low + P.dip_deep * chance(i * 7 + 3) - keeps) * down;
  f.y -= (P.level + (P.dip_pull - P.level) * down) *
         clampf((p.y - keeps) / (P.band + (P.dip_band - P.band) * down),
                -1, 1);
  if (down > 0 && bed_far > P.bed_wide)
    f = add(f, mul(from_bed, -P.dip_in * down / bed_far));
  if (P.gust > 0) f = add(f, mul(gust_at(p, step * dt), P.gust));
  // the water: a bird keeps clear of it, from a height of its own, and
  // is pushed up by the square of how far into that it is
  if (P.clear_push > 0) {
    float clear = P.clear_least + P.clear_more * chance(i * 11 + 5);
    float low = clamp01((clear - (p.y + 60)) / clear);
    f.y += P.clear_push * low * low;
  }
  // its manoeuvre
  float time = b->time, to_x = b->to_x, to_z = b->to_z, roll = b->roll;
  float ends = b->ends, rest = b->rest, turn = b->turn;
  int turning = time != 0 && (to_x != 0 || to_z != 0);
  time = time > 0 ? time + dt
       : time < 0 ? (time + dt >= 0 ? 1e-4f : time + dt) : 0;
  // a turn is over when its heading is come round to
  int over_now = time > 1e-3f &&
    (time > ends ||
     (turning && e.x * to_x + e.z * to_z > 0 &&
      (side.x * to_x + side.z * to_z) * (roll > 0 ? 1 : -1) < 0.04f));
  rest = over_now ? (turning ? -P.turn_rest : P.roll_rest)
       : time != 0 ? rest
       : rest > 0 ? fmaxf(0, rest - dt) : fminf(0, rest + dt);
  if (over_now) { turning = 0; time = 0; to_x = 0; to_z = 0; }
  int can_turn = !turning && rest >= 0, can_roll = time == 0 && rest == 0;
  int event = i * 977 + step * 131;
  if (seen_turn[3] > turn) {
    // a newer turn than its last: taken up, whatever else it does
    to_x = seen_turn[0]; to_z = seen_turn[1]; roll = seen_turn[2];
    turn = seen_turn[3];
    ends = P.turn_most; time = -P.reaction; rest = 0;
  } else if (can_turn && time == 0 && out_far > roost &&
             chance(event) < (P.turn_any ? P.turn_any / N : P.turn_odds) *
                               dt * clamp01(dot(over_ground, outward)) *
                               clamp01(P.turn_ramp * (out_far - roost))) {
    // a turn back: the bird's own, or with turn_flock=1 the flock's,
    // by where its middle is and how it goes
    V flock_out = v3(middle.x, 0, middle.z);
    V o = P.turn_flock && dot(flock_out, flock_out) > 25 ? unit(flock_out)
                                                         : outward;
    V round = v3(-o.z, 0, o.x);
    float going = dot(round, P.turn_flock ? way : e);
    // on round by so much; or, each turn, by another amount and
    // either way
    float skew = P.skew_any
      ? P.skew_any * (2 * chance(step * 613 + 5) - 1)
      : (going < (P.turn_flock ? -0.3f : 0) ? -1 : 1) *
        (P.skew_hi > 0 ? P.skew_lo + (P.skew_hi - P.skew_lo) *
                                       chance(step * 613 + 5)
                       : P.turn_skew);
    V to = unit(sub(mul(round, skew), o));
    if (P.aim_bed) {
      // back to a place of the reed bed, another for each turn
      V place = v3(0, 0, P.bed * 0.9f * (2 * chance(step * 613 + 5) - 1));
      to = unit(v3(place.x - p.x, 0, place.z - p.z));
    }
    to_x = to.x; to_z = to.z;
    roll = dot(to, side) > 0 ? P.turn_bank : -P.turn_bank;
    turn = step + 1;
    ends = P.turn_most; time = 1e-4f; rest = 0;
  } else if (direct && (time == 0 || turning)) {
    // out of the falcon's way, whatever else it is at
    float ahead = clampf(closing * gap / fmaxf(0.01f, dot(closing_way,
                                                            closing_way)),
                         0, 0.6f);
    roll = dot(sub(from, mul(closing_way, ahead)), side) < 0 ? -P.roll_bank
                                                             : P.roll_bank;
    to_x = 0; to_z = 0; ends = P.roll_all; time = 1e-4f;
  } else if (can_roll && seen_roll[0] != 0) {
    if (fabsf(seen_roll[0] * P.roll_fade) > P.roll_least) {
      roll = seen_roll[0] * P.roll_fade; ends = seen_roll[1];
      time = -P.reaction;
    }
  } else if (can_roll && chance(event + 3) < P.ripple * dt) {
    roll = chance(event + 5) < 0.5f ? -P.roll_bank : P.roll_bank;
    ends = P.roll_all; time = 1e-4f;
  }
  // a descent: begun by a few birds over the reeds at once, now and
  // then; taken up from a neighbour that has just begun one, a little
  // less full; over after so long, and then none for a while
  if (dip > 0) {
    dip += dt;
    if (dip > P.dip_all) dip = -P.dip_rest;
  } else if (dip < -0.5f) {
    dip = dip + dt >= -0.5f ? 0 : dip + dt;
  } else if (dip < 0) {
    dip = dip + dt >= 0 ? 1e-4f : dip + dt;
  } else if (seen_dip * P.dip_fade > P.dip_least) {
    dip = -P.reaction; dip_s = seen_dip * P.dip_fade;
  } else if (P.dip_rate > 0 && chance(step * 7919 + 17) < P.dip_rate * dt &&
             bed_far < P.bed_wide &&
             chance(i * 31 + step * 57) < P.dip_seeds / N) {
    dip = 1e-4f; dip_s = 1;
  }
  // flight
  // the roll that its manoeuvre holds: a turn's eases off as the
  // heading comes round, a quick roll's goes as it came
  float held = 0;
  if (time > 0 && (to_x != 0 || to_z != 0)) {
    float left = (side.x * to_x + side.z * to_z) * (roll > 0 ? 1 : -1);
    held = roll * clamp01(time * 4) *
           (e.x * to_x + e.z * to_z > 0 ? clamp01(left * 4) : 1);
  } else if (time > 0) {
    held = roll * fminf(clamp01(time * 4), clamp01((ends - time) / 0.3f));
  }
  float u = s / P.cruise, lift = u * u * P.mass * P.gravity;
  float wants = dot(f, right);
  float tilt = clampf((1 - P.slip) * wants / lift, -0.95f, 0.95f);
  float goal = clampf(atan2f(tilt, sqrtf(1 - tilt * tilt)) + held,
                      -P.bank_most, P.bank_most);
  float bank = b->bank + (goal - b->bank) * fminf(1, dt / P.roll_in);
  V force = mul(up, clampf(lift + dot(f, up), 0, 3 * P.mass * P.gravity));
  force = add(force, mul(right, P.slip * wants));
  force = add(force, mul(e, (P.mass * P.gravity - lift) / P.glide +
                              (P.cruise - s) * P.mass / P.settle + dot(f, e)));
  force.y -= P.mass * P.gravity;
  v = add(v, mul(force, dt / P.mass));
  float fast = sqrtf(fmaxf(1e-12f, dot(v, v)));
  e = mul(v, 1 / fast);
  fast = clampf(fast, P.slowest, P.fastest);
  V q = add(add(p, mul(e, dt * fast)), mul(air, dt));
  float floor = P.clear_push > 0 ? -59 : P.water;
  if (q.y < floor) {
    if (e.y < 0) e = unit(v3(e.x, 0, e.z));
    q.y = floor;
  }
  Bird *w = &next[i];
  w->at = q; w->time = time; w->going = mul(e, fast); w->bank = bank;
  w->to_x = to_x; w->to_z = to_z; w->roll = roll; w->ends = ends;
  w->rest = rest; w->fear = fear; w->turn = turn;
  w->dip = dip; w->dip_s = dip_s;
}

// ---- what the birds are
typedef struct {
  double one, nearest, alike, speed, bank, thick, wide, lng, thin_up, high;
  double crowded, least;                // with another within 0.3 m; and
} Body;                                 // how near the nearest two are
static int *part;
static int part_of(int a) {
  while (part[a] != a) { part[a] = part[part[a]]; a = part[a]; }
  return a;
}
static void axes3(double m[3][3], double size[3], double thin[3]) {
  double a[3][3], v[3][3] = {{1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
  memcpy(a, m, sizeof a);
  for (int sweep = 0; sweep < 60; sweep++) {
    int p = sweep % 3 == 2 ? 1 : 0, q = sweep % 3 == 0 ? 1 : 2;
    if (fabs(a[p][q]) < 1e-12) continue;
    double th = 0.5 * atan2(2 * a[p][q], a[q][q] - a[p][p]);
    double c = cos(th), s = sin(th);
    for (int k = 0; k < 3; k++) {
      double x = a[k][p], y = a[k][q];
      a[k][p] = c * x - s * y; a[k][q] = s * x + c * y;
      x = v[k][p]; y = v[k][q];
      v[k][p] = c * x - s * y; v[k][q] = s * x + c * y;
    }
    for (int k = 0; k < 3; k++) {
      double x = a[p][k], y = a[q][k];
      a[p][k] = c * x - s * y; a[q][k] = s * x + c * y;
    }
  }
  int o[3] = {0, 1, 2};
  for (int i = 0; i < 3; i++)
    for (int j = i + 1; j < 3; j++)
      if (a[o[j]][o[j]] < a[o[i]][o[i]]) {
        int t = o[i]; o[i] = o[j]; o[j] = t;
      }
  for (int i = 0; i < 3; i++) size[i] = sqrt(12 * fmax(0, a[o[i]][o[i]]));
  for (int k = 0; k < 3; k++) thin[k] = v[k][o[0]];
}
static Body body(void) {
  Body m = {0};
  for (int i = 0; i < N; i++) part[i] = i;
  // one body: birds within 3 m of one another are of one part. The
  // cells are as wide as a bird's reach, so two cells each way are
  // looked through
  double nearest = 0, crowded = 0, least = 1e9;
#pragma omp parallel for reduction(+ : nearest, crowded) \
  reduction(min : least) schedule(dynamic, 256)
  for (int i = 0; i < N; i++) {
    V p = birds[i].at;
    int cx = cell_of(p.x), cy = cell_of(p.y), cz = cell_of(p.z);
    float best = 1e9f;
    for (int dz = -2; dz <= 2; dz++)
      for (int dy = -2; dy <= 2; dy++)
        for (int dx = -2; dx <= 2; dx++)
          for (int j = head[bucket(cx + dx, cy + dy, cz + dz)]; j >= 0;
               j = link_[j]) {
            if (j == i) continue;
            V d = sub(birds[j].at, p);
            float d2 = dot(d, d);
            if (d2 < best) best = d2;
            if (d2 < 9 && j > i) {
#pragma omp critical
              {
                int a = part_of(i), c = part_of(j);
                if (a != c) part[a] = c;
              }
            }
          }
    nearest += best < 1e8f ? sqrtf(best) : 3;
    if (best < 0.09f) crowded++;
    if (best < least) least = best;
  }
  int *size = calloc(N, sizeof(int)), big = 0;
  for (int i = 0; i < N; i++) size[part_of(i)]++;
  for (int i = 0; i < N; i++) if (size[i] > size[big]) big = i;
  V h = v3(0, 0, 0); double c[3] = {0, 0, 0}, speed = 0, bank = 0;
  for (int i = 0; i < N; i++) {
    h = add(h, unit(birds[i].going));
    speed += len(birds[i].going); bank += fabsf(birds[i].bank);
    c[0] += birds[i].at.x; c[1] += birds[i].at.y; c[2] += birds[i].at.z;
  }
  double spread[3][3] = {{0}}, sizes[3], thin[3];
  for (int i = 0; i < N; i++) {
    double d[3] = {birds[i].at.x - c[0] / N, birds[i].at.y - c[1] / N,
                   birds[i].at.z - c[2] / N};
    for (int p = 0; p < 3; p++)
      for (int q = 0; q < 3; q++) spread[p][q] += d[p] * d[q] / N;
  }
  axes3(spread, sizes, thin);
  m.one = (double)size[big] / N; m.nearest = nearest / N;
  m.crowded = crowded / N; m.least = sqrt(least);
  m.alike = len(h) / N; m.speed = speed / N; m.bank = bank / N * 57.2958;
  m.thick = sizes[0]; m.wide = sizes[1]; m.lng = sizes[2];
  m.thin_up = fabs(thin[1]); m.high = c[1] / N + 60;
  free(size);
  return m;
}

// ---- what a watcher on the shore sees: the birds as ink on a sheet of
// blocks, 120 by 67 as the film's frames were measured, and a frame
#define BW 120
#define BH 67
#define FW 320
#define FH 180
#define G 32
#define Q 16
typedef struct {
  float area, one, aspect, turn, ink, uneven, fill; int ok;
  unsigned char bits[G * G]; float map[Q * Q];
} Sight;
static Sight *sights; static int nsights;
static float frame_wide = 400;          // metres across the frame, there
static unsigned char *page; static int page_w, page_h, page_n;

static void look(int keep) {
  V eye = v3(-(P.eye > 0 ? P.eye
                         : (P.roost > 0 ? P.roost : roost_of(N)) + 140),
             -58, 0);
  V ahead = unit(sub(middle, eye));
  V right = unit(cross(v3(0, 1, 0), ahead)), up = cross(ahead, right);
  float far = dot(sub(middle, eye), ahead);
  static float ink[BW * BH], img[FW * FH];
  memset(ink, 0, sizeof ink); memset(img, 0, sizeof img);
  float block = frame_wide / BW, px = frame_wide / FW;
  for (int i = 0; i < N; i++) {
    V d = sub(birds[i].at, eye);
    float z = dot(d, ahead);
    if (z < 1) continue;
    float x = dot(d, right) / z * far, y = dot(d, up) / z * far;
    // a bird's size to the eye, as the app draws it: its body, more of
    // it from the side than from ahead; its wings by how flat they
    // are to the eye
    V e = unit(birds[i].going), side = level_right(e), over = cross(side, e);
    V wing_up = add(mul(over, cosf(birds[i].bank)),
                    mul(side, sinf(birds[i].bank)));
    V sight = unit(d);
    float along = dot(e, sight);
    float size = (0.003f + 0.007f * sqrtf(fmaxf(0, 1 - along * along)) +
                  0.024f * fmaxf(0.12f, fabsf(dot(wing_up, sight)))) *
                 (far / z) * (far / z);
    int bx = (int)floorf(x / block + BW / 2.0f);
    int by = (int)floorf(BH / 2.0f - y / block);
    if (bx >= 0 && bx < BW && by >= 0 && by < BH)
      ink[by * BW + bx] += size / (block * block);
    int ix = (int)floorf(x / px + FW / 2.0f);
    int iy = (int)floorf(FH / 2.0f - y / px);
    if (ix >= 0 && ix < FW && iy >= 0 && iy < FH)
      img[iy * FW + ix] += size / (px * px);
  }
  if (keep && page_n < (int)P.frames) {
    int ox = (page_n % 4) * FW, oy = (page_n / 4) * FH;
    for (int y = 0; y < FH; y++)
      for (int x = 0; x < FW; x++) {
        float sky = 215 - 40.0f * y / FH;
        float o = 1 - expf(-P.gain * img[y * FW + x]);
        page[(oy + y) * page_w + ox + x] =
          (unsigned char)(sky * (1 - 0.93f * o));
      }
    page_n++;
  }
  // the flock's outline: blocks with ink, tidied, the largest part
  static float dark[BW * BH];
  static unsigned char in[BW * BH], tidy[BW * BH];
  static int lab[BW * BH], stack[BW * BH];
  enum { NB = BW * BH };
  for (int i = 0; i < NB; i++) {
    dark[i] = 0.9f * (1 - expf(-ink[i]));
    in[i] = dark[i] > 0.012f;
  }
  for (int pass = 0; pass < 2; pass++) {
    for (int y = 0; y < BH; y++)
      for (int x = 0; x < BW; x++) {
        int k = 0, n = 0;
        for (int dy = -1; dy <= 1; dy++)
          for (int dx = -1; dx <= 1; dx++) {
            int xx = x + dx, yy = y + dy;
            if (xx < 0 || xx >= BW || yy < 0 || yy >= BH) continue;
            n++; k += in[yy * BW + xx];
          }
        tidy[y * BW + x] = k * 2 > n ? 1 : k * 3 < n ? 0 : in[y * BW + x];
      }
    memcpy(in, tidy, NB);
  }
  memset(lab, 0, sizeof lab);
  int labels = 0, big = 0, big_size = 0, all = 0;
  for (int i = 0; i < NB; i++) {
    if (!in[i] || lab[i]) continue;
    int size = 0, top = 0;
    stack[top++] = i; lab[i] = ++labels;
    while (top) {
      int j = stack[--top], x = j % BW, y = j / BW;
      size++;
      int near4[4] = {x > 0 ? j - 1 : -1, x < BW - 1 ? j + 1 : -1,
                      y > 0 ? j - BW : -1, y < BH - 1 ? j + BW : -1};
      for (int k = 0; k < 4; k++)
        if (near4[k] >= 0 && in[near4[k]] && !lab[near4[k]]) {
          lab[near4[k]] = labels; stack[top++] = near4[k];
        }
    }
    if (size >= 6) all += size;
    if (size > big_size) { big_size = size; big = labels; }
  }
  Sight *s = &sights[nsights++];
  memset(s, 0, sizeof *s);
  s->area = (float)big_size / NB;
  s->one = all ? (float)big_size / all : 0;
  if (big_size < 30) { frame_wide *= 0.97f; return; }
  double n = 0, sum = 0, gx = 0, gy = 0; int edge = 0;
  for (int i = 0; i < NB; i++) {
    if (lab[i] != big) continue;
    int x = i % BW, y = i / BW;
    n++; sum += fmax(0.005, dark[i]); gx += x; gy += y;
    if (x < 1 || y < 1 || x >= BW - 1 || y >= BH - 1) edge++;
  }
  gx /= n; gy /= n;
  double mean = sum / n, xx = 0, xy = 0, yy = 0, var = 0;
  for (int i = 0; i < NB; i++) {
    if (lab[i] != big) continue;
    double dx = i % BW - gx, dy = i / BW - gy, o = fmax(0.005, dark[i]);
    xx += dx * dx / n; xy += dx * dy / n; yy += dy * dy / n;
    var += (o - mean) * (o - mean) / n;
  }
  double tr = xx + yy, disc = sqrt(fmax(0, tr * tr / 4 - (xx * yy - xy * xy)));
  double l1 = tr / 2 + disc, l2 = fmax(1e-6, tr / 2 - disc), scale = sqrt(n);
  s->aspect = sqrt(l1 / l2); s->turn = 0.5 * atan2(2 * xy, xx - yy);
  s->ink = mean; s->uneven = sqrt(var) / mean;
  s->fill = n / (M_PI * 4 * sqrt(l1 * l2));
  s->ok = edge == 0 && s->one > 0.9f && s->area > 0.01f && s->area < 0.45f;
  for (int j = 0; j < G; j++)
    for (int i = 0; i < G; i++) {
      int x = (int)lround(gx + ((i + 0.5) / G * 2 - 1) * 1.5 * scale);
      int y = (int)lround(gy + ((j + 0.5) / G * 2 - 1) * 1.5 * scale);
      s->bits[j * G + i] = x >= 0 && x < BW && y >= 0 && y < BH &&
                           lab[y * BW + x] == big;
    }
  for (int j = 0; j < Q; j++)
    for (int i = 0; i < Q; i++) {
      int x = (int)lround(gx + ((i + 0.5) / Q * 2 - 1) * 1.5 * scale);
      int y = (int)lround(gy + ((j + 0.5) / Q * 2 - 1) * 1.5 * scale);
      s->map[j * Q + i] = x >= 0 && x < BW && y >= 0 && y < BH &&
                          lab[y * BW + x] == big
                            ? fmax(0.005, dark[y * BW + x]) / mean : 0;
    }
  // whoever films a flock keeps it a tenth of the frame or so
  float want = clampf(frame_wide * sqrtf(s->area / 0.11f), 60, 4000);
  frame_wide += (want - frame_wide) * 0.08f;
}

static int by_size(const void *a, const void *b) {
  float x = *(const float *)a, y = *(const float *)b;
  return x < y ? -1 : x > y;
}
static float part_at(float *a, int n, float p) {
  if (!n) return 0;
  qsort(a, n, sizeof(float), by_size);
  return a[(int)fminf(n - 1, p * n)];
}
// The sights, said beside the film's: youtu.be/7IbeCwwhEpc, its 234
// clean seconds, four frames a second, measured the same way.
static void sights_said(void) {
  static const float lags[] = {1, 2, 4, 8, 12};
  int per = (int)lround(1 / P.every), n = 0, ndiff = 0;
  double outline[5] = {0}, inside[5] = {0}; int pairs[5] = {0};
  float *aspect = malloc(nsights * 4), *ink = malloc(nsights * 4);
  float *uneven = malloc(nsights * 4), *d_area = malloc(nsights * 4);
  float *d_ink = malloc(nsights * 4);
  double one = 0; int seen = 0;
  for (int i = 0; i < nsights; i++) {
    Sight *a = &sights[i];
    if (a->area > 0.01f) { one += a->one; seen++; }
    if (!a->ok) continue;
    aspect[n] = a->aspect; ink[n] = a->ink; uneven[n] = a->uneven; n++;
    for (int l = 0; l < 5; l++) {
      int j = i + (int)lround(lags[l] * per), clean = j < nsights;
      for (int k = i; clean && k <= j; k++) clean = sights[k].ok;
      if (!clean) continue;
      Sight *b = &sights[j];
      int both = 0, either = 0;
      for (int k = 0; k < G * G; k++) {
        both += a->bits[k] & b->bits[k]; either += a->bits[k] | b->bits[k];
      }
      outline[l] += (double)both / (either ? either : 1);
      double sa = 0, sb = 0, cc = 0, va = 0, vb = 0; int m = 0;
      for (int k = 0; k < Q * Q; k++)
        if (a->map[k] > 0 || b->map[k] > 0) {
          sa += a->map[k]; sb += b->map[k]; m++;
        }
      for (int k = 0; k < Q * Q; k++)
        if (a->map[k] > 0 || b->map[k] > 0) {
          double x = a->map[k] - sa / m, y = b->map[k] - sb / m;
          cc += x * y; va += x * x; vb += y * y;
        }
      inside[l] += cc / sqrt(fmax(1e-9, va * vb));
      pairs[l]++;
      if (l == 0) {
        d_area[ndiff] = fabsf(logf(b->area / a->area));
        d_ink[ndiff++] = fabsf(logf(b->ink / a->ink));
      }
    }
  }
  printf("seen: %.0f clean seconds; in one part %.2f (film 0.90)\n",
         n * P.every, seen ? one / seen : 0);
  printf("  as long as wide %.2f (film 1.80); unevenly dark %.2f (0.52)\n",
         part_at(aspect, n, 0.5f), part_at(uneven, n, 0.5f));
  printf("  dark, a tenth, half, nine tenths of the time: %.3f %.3f %.3f "
         "(film 0.027 0.053 0.206)\n", part_at(ink, n, 0.1f),
         part_at(ink, n, 0.5f), part_at(ink, n, 0.9f));
  printf("  the outline still the same after 1, 2, 4, 8, 12 s:");
  for (int l = 0; l < 5; l++)
    printf(" %.2f", pairs[l] ? outline[l] / pairs[l] : 0);
  printf("\n%52s\n", "(film 0.86 0.81 0.73 0.68 0.64)");
  printf("  the dark inside it:                               ");
  for (int l = 0; l < 5; l++)
    printf(" %.2f", pairs[l] ? inside[l] / pairs[l] : 0);
  printf("\n%52s\n", "(film 0.67 0.55 0.43 0.33 0.27)");
  printf("  in a second, half the time: its size by %.3f (film 0.070), "
         "its dark by %.3f (0.118)\n", part_at(d_area, ndiff, 0.5f),
         part_at(d_ink, ndiff, 0.5f));
}

static void write_png(const char *path, unsigned char *gray, int w, int h) {
  FILE *f = fopen(path, "wb");
  if (!f) return;
  png_structp png = png_create_write_struct(PNG_LIBPNG_VER_STRING, 0, 0, 0);
  png_infop info = png_create_info_struct(png);
  png_init_io(png, f);
  png_set_IHDR(png, info, w, h, 8, PNG_COLOR_TYPE_GRAY, PNG_INTERLACE_NONE,
               PNG_COMPRESSION_TYPE_DEFAULT, PNG_FILTER_TYPE_DEFAULT);
  png_write_info(png, info);
  for (int y = 0; y < h; y++) png_write_row(png, gray + y * w);
  png_write_end(png, 0);
  png_destroy_write_struct(&png, &info);
  fclose(f);
}

int main(int argc, char **argv) {
  const char *out = "out/flight";
  for (int a = 1; a < argc; a++) {
    char *eq = strchr(argv[a], '=');
    int known = 0;
    if (eq) *eq = 0;
#define X(k, d) \
    if (eq && !strcmp(argv[a], #k)) { P.k = atof(eq + 1); known = 1; }
    NUMBERS
#undef X
    if (eq && !strcmp(argv[a], "out")) { out = eq + 1; known = 1; }
    if (!known) { fprintf(stderr, "no such number: %s\n", argv[a]); return 2; }
  }
  N = (int)P.n;
  float roost = P.roost > 0 ? P.roost : roost_of(N);
  birds = malloc(N * sizeof(Bird)); next = malloc(N * sizeof(Bird));
  head = malloc(BUCKETS * sizeof(int)); link_ = malloc(N * sizeof(int));
  part = malloc(N * sizeof(int));
  int steps = (int)lround(P.T / P.dt), per = (int)lround(P.every / P.dt);
  int began = (int)lround(P.from / P.dt);
  int page_per = (int)lround(P.sheet_every / P.dt);
  sights = calloc(steps / per + 2, sizeof(Sight));
  page_w = 4 * FW; page_h = (((int)P.frames + 3) / 4) * FH;
  page = calloc(page_w * page_h, 1);
  hatch();
  double t0 = omp_get_wtime(), one = 0, least = 1, sum[9] = {0};
  double crowded = 0, nearest_two = 1e9, crowded_sum = 0;
  int bodies = 0;
  FILE *track = 0;
  if (P.track) {
    char name[512];
    snprintf(name, sizeof name, "%s.track", out);
    track = fopen(name, "w");
  }
  double dips_most = 0, low_least = 1e9; int dips = 0, dipping_was = 0;
  double layer_most = 0, layer_sum = 0; int layers = 0;
  for (int step = 0; step < steps; step++) {
    float time = step * P.dt;
    V sum_at = v3(0, 0, 0), sum_way = v3(0, 0, 0);
    for (int k = 0; k < 256; k++) {
      const Bird *b = &birds[(int)(((int64_t)k * N) >> 8)];
      sum_at = add(sum_at, b->at); sum_way = add(sum_way, unit(b->going));
    }
    middle = mul(sum_at, 1.0f / 256); way = mul(sum_way, 1.0f / 256);
    // a falcon, if one is asked for: across the flock from 100 m to
    // its side, and gone 8 s later
    if (P.hawk >= 0 && !hawk_there && time >= P.hawk && time < P.hawk + 20) {
      V side = level_right(unit(way));
      hawks_at[0] = add(sub(middle, mul(side, 100)), v3(0, 18, 0));
      hawks_going[0] = add(mul(side, 30), add(mul(way, 10), v3(0, -5, 0)));
      hawk_there = 1;
    }
    if (hawk_there && P.hawk_stays) {
      // falcons that hunt: each goes round in the flock, 25 m from
      // its middle, at 17 m/s as the birds see it
      for (int k = 0; k < (int)P.hawks; k++) {
        float turn = 0.7f * time + k * 6.2832f / P.hawks;
        float wide = 25 + 12 * sinf(0.31f * time + k);
        hawks_at[k] = add(middle, v3(wide * cosf(turn), 4 * sinf(1.3f * turn),
                                     wide * sinf(turn)));
        hawks_going[k] = add(mul(way, P.cruise),
                             v3(-0.7f * wide * sinf(turn), 0,
                                0.7f * wide * cosf(turn)));
      }
    } else if (hawk_there) {
      hawks_at[0] = add(hawks_at[0], mul(hawks_going[0], P.dt));
    }
    if (hawk_there && time > P.hawk + 20) { hawk_there = 0; P.hawk = -1; }
    list_birds();
    count_birds();
#pragma omp parallel for schedule(dynamic, 256)
    for (int i = 0; i < N; i++) step_bird(i, step, roost);
    Bird *was = birds; birds = next; next = was;
    if (step % 30 == 0) {
      // the whole flock's middle, its lowest tenth, and those in a descent
      double sx = 0, sy = 0, sz = 0; int dipping = 0, low = 0;
      for (int i = 0; i < N; i++) {
        sx += birds[i].at.x; sy += birds[i].at.y; sz += birds[i].at.z;
        dipping += birds[i].dip > 0;
        low += birds[i].at.y < -48;
      }
      // how many are at one height with the lowest bird
      float lowest = 1e9f; int with_it = 0;
      for (int i = 0; i < N; i++)
        if (birds[i].at.y < lowest) lowest = birds[i].at.y;
      for (int i = 0; i < N; i++) with_it += birds[i].at.y < lowest + 0.25f;
      if (step >= began) {
        double layer = (double)with_it / N;
        if (layer > layer_most) layer_most = layer;
        layer_sum += layer; layers++;
      }
      if (dipping > 0 && dipping_was == 0) dips++;
      dipping_was = dipping;
      if ((double)dipping / N > dips_most) dips_most = (double)dipping / N;
      if (step >= began && sy / N < low_least) low_least = sy / N;
      if (track)
        fprintf(track, "%.1f %.1f %.1f %.1f %.4f %.4f\n", step * P.dt,
                sx / N, sy / N + 60, sz / N, (double)dipping / N,
                (double)low / N);
    }
    if (step >= began && step % per == 0) look((step - began) % page_per == 0);
    if (hawk_there && step % 15 == 0) {
      list_birds();
      Body m = body();
      if (m.crowded > crowded) crowded = m.crowded;
      if (m.least < nearest_two) nearest_two = m.least;
    }
    if (step >= began && step % 120 == 0) {
      list_birds();
      Body m = body();
      if (m.crowded > crowded) crowded = m.crowded;
      if (m.least < nearest_two) nearest_two = m.least;
      crowded_sum += m.crowded;
      double v[9] = {m.nearest, m.alike, m.speed, m.bank, m.thick, m.wide,
                     m.lng, m.thin_up, m.high};
      for (int k = 0; k < 9; k++) sum[k] += v[k];
      one += m.one; if (m.one < least) least = m.one;
      bodies++;
    }
  }
  char path[512];
  snprintf(path, sizeof path, "%s.png", out);
  write_png(path, page, page_w, page_h);
  for (int k = 0; k < 9; k++) sum[k] /= bodies ? bodies : 1;
  printf("%d birds over a roost of %.0f m, %.0f s flown in %.0f s; %s\n", N,
         roost, P.T, omp_get_wtime() - t0, path);
  printf("one body: %.3f of them, at the least %.3f\n",
         bodies ? one / bodies : 0, least);
  printf("nearest neighbour %.2f m (field 0.68 to 1.51); headings alike "
         "%.3f (0.96 +- 0.03)\n", sum[0], sum[1]);
  printf("speed %.1f m/s (9 to 12); banked %.0f degrees\n", sum[2], sum[3]);
  printf("the nearest two birds ever: %.2f m (field: none within 0.2); with "
         "another\n  within 0.3 m, at the most: %.1f%% of them; on the average "
         "%.2f%%\n", nearest_two, 100 * crowded,
         100 * crowded_sum / (bodies ? bodies : 1));
  printf("a slab %.0f by %.0f by %.0f m, 1 : %.1f : %.1f (field 1 : 2.8 : "
         "5.6);\n  its thin way along gravity %.2f (0.93); %.0f m over the "
         "water\n", sum[4], sum[5], sum[6], sum[5] / sum[4], sum[6] / sum[4],
         sum[7], sum[8]);
  if (P.dip_rate > 0)
    printf("descents: %d begun; in one at once, at the most %.2f of the "
           "birds\n", dips, dips_most);
  printf("within 0.25 m of the lowest bird's height: at the most %.2f%% of "
         "the birds; on the average %.3f%%\n", 100 * layer_most,
         100 * layer_sum / (layers ? layers : 1));
  if (track) fclose(track);
  sights_said();
  return 0;
}
