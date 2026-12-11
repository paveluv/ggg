// bench/c/nbody.c - the sun and the four great planets, moved by each
// other's pull in steps of a hundredth of a day: doubles, a square
// root and a division for each pair, records in records
// (bench/nbody.schwa). It says the energy at the end.
#include "bench.h"

typedef struct { double x, y, z; } v3;
typedef struct { v3 pos, vel; double mass; } body;
#define BODIES 5
static body bodies[BODIES];

// read as the program runs, so that both languages work out the same
// products in the same doubles
static volatile double pi = 3.141592653589793, days = 365.24;

static const double start[BODIES][7] = {
  {0, 0, 0, 0, 0, 0, 1},
  {4.84143144246472090e+00, -1.16032004402742839e+00,
   -1.03622044471123109e-01, 1.66007664274403694e-03,
   7.69901118419740425e-03, -6.90460016972063023e-05,
   9.54791938424326609e-04},
  {8.34336671824457987e+00, 4.12479856412430479e+00,
   -4.03523417114321381e-01, -2.76742510726862411e-03,
   4.99852801234917238e-03, 2.30417297573763929e-05,
   2.85885980666130812e-04},
  {1.28943695621391310e+01, -1.51111514016986312e+01,
   -2.23307578892655734e-01, 2.96460137564761618e-03,
   2.37847173959480950e-03, -2.96589568540237556e-05,
   4.36624404335156298e-05},
  {1.53796971148509165e+01, -2.59193146099879641e+01,
   1.79258772950371181e-01, 2.68067772490389322e-03,
   1.62824170038242295e-03, -9.51592254519715870e-05,
   5.15138902046611451e-05}};

void setup(void) {}

static void begin(void) {
  double solar = 4.0 * pi * pi, d = days;
  double px = 0, py = 0, pz = 0;
  for (int i = 0; i < BODIES; i++) {
    body *b = &bodies[i];
    b->pos = (v3){start[i][0], start[i][1], start[i][2]};
    b->vel = (v3){start[i][3] * d, start[i][4] * d, start[i][5] * d};
    b->mass = start[i][6] * solar;
    px += b->vel.x * b->mass;
    py += b->vel.y * b->mass;
    pz += b->vel.z * b->mass;
  }
  bodies[0].vel = (v3){-px / solar, -py / solar, -pz / solar};
}

static void advance(double dt) {
  for (int i = 0; i < BODIES; i++) {
    body *a = &bodies[i];
    for (int j = i + 1; j < BODIES; j++) {
      body *b = &bodies[j];
      double dx = a->pos.x - b->pos.x;
      double dy = a->pos.y - b->pos.y;
      double dz = a->pos.z - b->pos.z;
      double d2 = dx * dx + dy * dy + dz * dz;
      double mag = dt / (d2 * sqrt(d2));
      double mb = b->mass * mag, ma = a->mass * mag;
      a->vel.x -= dx * mb;
      a->vel.y -= dy * mb;
      a->vel.z -= dz * mb;
      b->vel.x += dx * ma;
      b->vel.y += dy * ma;
      b->vel.z += dz * ma;
    }
  }
  for (int i = 0; i < BODIES; i++) {
    body *b = &bodies[i];
    b->pos.x += dt * b->vel.x;
    b->pos.y += dt * b->vel.y;
    b->pos.z += dt * b->vel.z;
  }
}

static double energy(void) {
  double e = 0.0;
  for (int i = 0; i < BODIES; i++) {
    body *a = &bodies[i];
    e += 0.5 * a->mass *
         (a->vel.x * a->vel.x + a->vel.y * a->vel.y + a->vel.z * a->vel.z);
    for (int j = i + 1; j < BODIES; j++) {
      body *b = &bodies[j];
      double dx = a->pos.x - b->pos.x;
      double dy = a->pos.y - b->pos.y;
      double dz = a->pos.z - b->pos.z;
      e -= a->mass * b->mass / sqrt(dx * dx + dy * dy + dz * dz);
    }
  }
  return e;
}

double run(int n) {
  begin();
  for (int k = 0; k < n; k++) advance(0.01);
  return energy();
}
