// apps/starlings/sky.c - the sky by its air, said again in C with twice
// the digits, to have numbers and pictures to hold the app's sky to
// (apps/starlings/sky.schwa): the light that air scatters once
// (Rayleigh's and Mie's), what it scatters again (Hillaire 2020, a
// table by the height and the sun's height), and what the air takes of
// the light that passes through it (a table by the height and the
// way, Bruneton and Neyret 2008). Lengths are kilometres.
//   gcc -O2 -o out/sky apps/starlings/sky.c -lm
//   out/sky                      numbers by the sun's height
//   out/sky ref                  the numbers that tests/sky.mjs has
//   out/sky pic 5 out/sky5.ppm   a picture, the sun 5 degrees up
//   out/sky haze=3 ground=0.3    with more dust, over brighter ground
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define PI 3.14159265358979
#define RG 6360.0               // the ground, from the Earth's middle
#define TOP 100.0               // the air's top, over the ground
static const double RAY[3] = { 5.802e-3, 13.558e-3, 33.1e-3 };
static const double MIE_S = 3.996e-3, MIE_A = 4.40e-3;
static const double OZ[3] = { 0.650e-3, 1.881e-3, 0.085e-3 };
static double HAZE = 1.0;       // times the clear air's dust
static int LONG = 0;            // no tables: every sum the long way
static double GROUND = 0.1;     // how much the ground gives back

typedef struct { double v[3]; } rgb;
static rgb mk(double a, double b, double c) { rgb r = {{a, b, c}}; return r; }

// What air at a height scatters and takes, by the kilometre.
static void air(double h, rgb *scatter_r, double *scatter_m, rgb *takes) {
  double r = exp(-h / 8.0), m = HAZE * exp(-h / 1.2);
  double o = fmax(0.0, 1.0 - fabs(h - 25.0) / 15.0);
  for (int i = 0; i < 3; i++) {
    scatter_r->v[i] = RAY[i] * r;
    takes->v[i] = RAY[i] * r + (MIE_S + MIE_A) * m + OZ[i] * o;
  }
  *scatter_m = MIE_S * m;
}

// From a height, a way whose cosine from straight up is mu: how far to
// the air's top, and how far to the ground or -1 if the way misses it.
static double to_top(double h, double mu) {
  double r = RG + h;
  double disc = r * r * (mu * mu - 1.0) + (RG + TOP) * (RG + TOP);
  return -r * mu + sqrt(fmax(0.0, disc));
}
static double to_ground(double h, double mu) {
  double r = RG + h;
  double disc = r * r * (mu * mu - 1.0) + RG * RG;
  if (mu >= 0.0 || disc < 0.0) return -1.0;
  return -r * mu - sqrt(disc);
}
// The height after going t that way.
static double height_at(double h, double mu, double t) {
  double r = RG + h;
  double r1 = sqrt(r * r + 2.0 * r * mu * t + t * t);
  return (2.0 * r * mu * t + t * t + h * (2.0 * RG + h)) / (r1 + RG);
}

// What is left of light after the way to the air's top: the long way.
static rgb thin_slow(double h, double mu) {
  double d = to_top(h, mu), tau[3] = {0, 0, 0};
  int n = 200;
  for (int i = 0; i < n; i++) {
    double t = d * (i + 0.5) / n, m;
    rgb s, e;
    air(height_at(h, mu, t), &s, &m, &e);
    for (int c = 0; c < 3; c++) tau[c] += e.v[c] * d / n;
  }
  return mk(exp(-tau[0]), exp(-tau[1]), exp(-tau[2]));
}

// The same from a table, 256 by 64: by the way across, by the height up.
#define TW 256
#define TH 64
static rgb thin_table[TH][TW];
static void thin_fill(int steps) {
  double H = sqrt((RG + TOP) * (RG + TOP) - RG * RG);
  for (int j = 0; j < TH; j++)
    for (int i = 0; i < TW; i++) {
      double xm = i / (TW - 1.0), xr = j / (TH - 1.0);
      double rho = H * xr, r = sqrt(rho * rho + RG * RG);
      double h = rho * rho / (r + RG);
      double dmin = RG + TOP - r, dmax = rho + H;
      double d = dmin + xm * (dmax - dmin);
      double mu = d == 0.0 ? 1.0 : (H * H - rho * rho - d * d) / (2.0 * r * d);
      mu = fmax(-1.0, fmin(1.0, mu));
      double tau[3] = {0, 0, 0};
      for (int k = 0; k < steps; k++) {
        double t = d * (k + 0.5) / steps, m;
        rgb s, e;
        air(height_at(h, mu, t), &s, &m, &e);
        for (int c = 0; c < 3; c++) tau[c] += e.v[c] * d / steps;
      }
      thin_table[j][i] = mk(exp(-tau[0]), exp(-tau[1]), exp(-tau[2]));
    }
}
static rgb thin(double h, double mu) {
  double H = sqrt((RG + TOP) * (RG + TOP) - RG * RG);
  double rho = sqrt(fmax(0.0, h * (2.0 * RG + h))), r = RG + h;
  double d = to_top(h, mu), dmin = TOP - h, dmax = rho + H;
  double x = (d - dmin) / (dmax - dmin) * (TW - 1), y = rho / H * (TH - 1);
  x = fmax(0.0, fmin(TW - 1.001, x));
  y = fmax(0.0, fmin(TH - 1.001, y));
  int i = (int)x, j = (int)y;
  double fx = x - i, fy = y - j;
  rgb o;
  (void)r;
  for (int c = 0; c < 3; c++)
    o.v[c] = (thin_table[j][i].v[c] * (1 - fx) + thin_table[j][i + 1].v[c] * fx)
               * (1 - fy)
           + (thin_table[j + 1][i].v[c] * (1 - fx)
              + thin_table[j + 1][i + 1].v[c] * fx) * fy;
  return o;
}
// Light of the sun at a height, the sun's cosine from straight up mus:
// none where the ground is in the way; and as the sun goes behind the
// ground's edge, as much as is still seen of its disc.
#define SUN_WIDE 0.00465
static rgb sunlit(double h, double mus) {
  double edge = -sqrt(fmax(0.0, h * (2.0 * RG + h))) / (RG + h);
  double seen = fmax(0.0, fmin(1.0, 0.5 + (mus - edge) / (2.0 * SUN_WIDE)));
  rgb t = seen <= 0.0 ? mk(0, 0, 0) : LONG ? thin_slow(h, mus) : thin(h, mus);
  return mk(t.v[0] * seen, t.v[1] * seen, t.v[2] * seen);
}

// What air scatters again, by height and the sun's height: 32 by 32,
// its places closest together for a sun at the horizon (by the root of
// the sun's cosine from straight up; by the cosine itself, the sky
// away from a sun 1 degree up was a tenth too blue).
#define MW 32
static rgb more_table[MW][MW];
static int more_ready = 0;
static int ROOTED = 1;
static rgb more_long(double h, double mus);
static rgb more(double h, double mus) {
  if (!more_ready) return mk(0, 0, 0);
  if (LONG) return more_long(h, mus);
  double across = ROOTED ? (mus < 0 ? -1 : 1) * sqrt(fabs(mus)) : mus;
  double x = (0.5 + 0.5 * across) * (MW - 1), y = h / TOP * (MW - 1);
  x = fmax(0.0, fmin(MW - 1.001, x));
  y = fmax(0.0, fmin(MW - 1.001, y));
  int i = (int)x, j = (int)y;
  double fx = x - i, fy = y - j;
  rgb o;
  for (int c = 0; c < 3; c++)
    o.v[c] = (more_table[j][i].v[c] * (1 - fx) + more_table[j][i + 1].v[c] * fx)
               * (1 - fy)
           + (more_table[j + 1][i].v[c] * (1 - fx)
              + more_table[j + 1][i + 1].v[c] * fx) * fy;
  return o;
}

static double phase_r(double c) { return 3.0 / (16.0 * PI) * (1.0 + c * c); }
static double phase_m(double c) {
  double g = 0.8;
  return 3.0 / (8.0 * PI) * (1.0 - g * g) * (1.0 + c * c)
         / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * c, 1.5));
}

// The light that comes along a way from a height: what the air between
// scatters into it, of a sun of 1 in every color before the air. mu is
// the way's cosine from straight up, mus the sun's, nu the cosine of
// the angle between them. `even` scatters evenly all round and counts
// what is scattered at all (for the table of what is scattered again).
static rgb sky(double h, double mu, double mus, double nu, int steps,
               int even, rgb *all) {
  double hit = to_ground(h, mu);
  double far = hit >= 0.0 ? hit : to_top(h, mu);
  double r = RG + h;
  rgb light = mk(0, 0, 0), through = mk(1, 1, 1);
  if (all) *all = mk(0, 0, 0);
  for (int i = 0; i < steps; i++) {
    double a = (double)i / steps, b = (double)(i + 1) / steps;
    double t0 = far * a * a, t1 = far * b * b;
    double t = t0 + (t1 - t0) * 0.3, dt = t1 - t0, m;
    rgb s, e;
    double hh = height_at(h, mu, t);
    double rr = RG + hh;
    double mus1 = fmax(-1.0, fmin(1.0, (r * mus + t * nu) / rr));
    air(hh, &s, &m, &e);
    rgb lit = sunlit(hh, mus1), again = more(hh, mus1);
    for (int c = 0; c < 3; c++) {
      double pr = even ? 1.0 / (4.0 * PI) : phase_r(nu);
      double pm = even ? 1.0 / (4.0 * PI) : phase_m(nu);
      double sc = s.v[c] + m;
      double in = lit.v[c] * (s.v[c] * pr + m * pm) + again.v[c] * sc;
      double keep = exp(-e.v[c] * dt);
      light.v[c] += through.v[c] * in * (1.0 - keep) / e.v[c];
      if (all) all->v[c] += through.v[c] * sc * (1.0 - keep) / e.v[c];
      through.v[c] *= keep;
    }
  }
  if (hit >= 0.0) {             // the ground, lit by the sun
    double hh = 0.0, rr = RG;
    double mus1 = fmax(-1.0, fmin(1.0, (r * mus + far * nu) / rr));
    rgb lit = sunlit(hh, mus1);
    for (int c = 0; c < 3; c++)
      light.v[c] += through.v[c] * lit.v[c] * fmax(0.0, mus1) * GROUND / PI;
  }
  return light;
}

// The long way, for one height and one height of the sun: the mean
// light from all round, of light scattered once (and the ground's); a
// part of it is scattered again, and of that the same part again, and
// so on.
static rgb more_long(double h, double mus) {
  rgb second = mk(0, 0, 0), part = mk(0, 0, 0), o;
  int n = 8, was = more_ready;
  more_ready = 0;
  for (int a = 0; a < n; a++)
    for (int b = 0; b < n; b++) {
      double mu = 1.0 - 2.0 * (a + 0.5) / n;
      double phi = 2.0 * PI * (b + 0.5) / n;
      // the sun in the plane of phi = 0
      double nu = mu * mus
                + sqrt(fmax(0, 1 - mu * mu)) * sqrt(fmax(0, 1 - mus * mus))
                  * cos(phi);
      rgb all, l = sky(h, mu, mus, nu, 20, 1, &all);
      for (int c = 0; c < 3; c++) {
        second.v[c] += l.v[c] / (n * n);
        part.v[c] += all.v[c] / (n * n);
      }
    }
  more_ready = was;
  for (int c = 0; c < 3; c++) o.v[c] = second.v[c] / (1.0 - part.v[c]);
  return o;
}

static void more_fill(void) {
  static rgb fresh[MW][MW];
  more_ready = 0;
  for (int j = 0; j < MW; j++)
    for (int i = 0; i < MW; i++) {
      double across = 2.0 * i / (MW - 1.0) - 1.0, h = TOP * j / (MW - 1.0);
      double mus = ROOTED ? across * fabs(across) : across;
      fresh[j][i] = more_long(fmax(0.001, fmin(TOP - 0.001, h)), mus);
    }
  memcpy(more_table, fresh, sizeof fresh);
  more_ready = 1;
}

static double lum(rgb c) {
  return 0.2126 * c.v[0] + 0.7152 * c.v[1] + 0.0722 * c.v[2];
}

int main(int argc, char **argv) {
  for (int i = 1; i < argc; i++) {
    if (!strncmp(argv[i], "haze=", 5)) HAZE = atof(argv[i] + 5);
    if (!strncmp(argv[i], "ground=", 7)) GROUND = atof(argv[i] + 7);
  }
  thin_fill(40);
  more_fill();
  if (argc > 3 && !strcmp(argv[1], "pic")) {
    // a picture: all the way round across, from the horizon to
    // straight up, the sun in the middle; exposed for the sky
    double el = atof(argv[2]) * PI / 180.0, mus = sin(el);
    int w = 720, hgt = 180;
    static rgb img[180][720];
    double mean = 0.0;
    for (int y = 0; y < hgt; y++)
      for (int x = 0; x < w; x++) {
        double up = (hgt - 0.5 - y) / hgt * PI / 2.0;
        double az = (x + 0.5 - w / 2.0) / w * 2.0 * PI;
        double mu = sin(up);
        double nu = mu * mus + cos(up) * cos(el) * cos(az);
        img[y][x] = sky(0.002, mu, mus, nu, 30, 0, NULL);
        mean += log(fmax(1e-9, lum(img[y][x]))) * cos(up);
      }
    double norm = 0.0;
    for (int y = 0; y < hgt; y++)
      norm += cos((hgt - 0.5 - y) / hgt * PI / 2.0) * w;
    double expose = 0.755 / exp(mean / norm);
    FILE *f = fopen(argv[3], "wb");
    fprintf(f, "P6\n%d %d\n255\n", w, hgt);
    for (int y = 0; y < hgt; y++)
      for (int x = 0; x < w; x++)
        for (int c = 0; c < 3; c++)
          fputc((int)(255.0 * pow(1.0 - exp(-img[y][x].v[c] * expose),
                                  1.0 / 2.2) + 0.5), f);
    fclose(f);
    printf("sun %s up: exposure %.3g\n", argv[2], expose);
    return 0;
  }
  if (argc > 1 && !strcmp(argv[1], "ref")) {
    // numbers for tests/sky.mjs to hold the app's own functions to
    double hs[] = { 0.002, 1.0, 9.0, 30.0, 70.0 };
    double mus_[] = { 1.0, 0.3, 0.02, -0.05 };
    printf("const THINS = [\n");
    for (int a = 0; a < 5; a++)
      for (int b = 0; b < 4; b++) {
        if (to_ground(hs[a], mus_[b]) >= 0.0) continue;
        rgb t = thin_slow(hs[a], mus_[b]);
        printf("  [%g, %g, %.6f, %.6f, %.6f],\n", hs[a], mus_[b],
               t.v[0], t.v[1], t.v[2]);
      }
    printf("];\nconst AGAIN = [\n");
    double ah[] = { 0.002, 4.0, 20.0 }, am[] = { 0.8, 0.1, -0.05 };
    LONG = 1;
    for (int a = 0; a < 3; a++)
      for (int b = 0; b < 3; b++) {
        rgb m = more_long(ah[a], am[b]);
        printf("  [%g, %g, %.6f, %.6f, %.6f],\n", ah[a], am[b],
               m.v[0], m.v[1], m.v[2]);
      }
    printf("];\nconst SKY = [\n");
    double ups[] = { 40, 8, 1, -3 };
    double looks[][2] = { {90, 0}, {20, 0}, {2, 0}, {2, 180}, {45, 90} };
    for (int a = 0; a < 4; a++)
      for (int b = 0; b < 5; b++) {
        double el = ups[a] * PI / 180.0, mus = sin(el);
        double up = looks[b][0] * PI / 180.0, az = looks[b][1] * PI / 180.0;
        double mu = sin(up), nu = mu * mus + cos(up) * cos(el) * cos(az);
        rgb l = sky(0.002, mu, mus, nu, 30, 0, NULL);
        printf("  [%g, %g, %g, %.6g, %.6g, %.6g],\n", ups[a], looks[b][0],
               looks[b][1], l.v[0], l.v[1], l.v[2]);
      }
    printf("];\n");
    // and how far the tables are from the long way, for the record
    for (int rooted = 0; rooted < 2; rooted++) {
      double off = 0.0;
      ROOTED = rooted;
      LONG = 0;
      more_fill();
      for (int a = 0; a < 4; a++)
        for (int b = 0; b < 5; b++) {
          double el = ups[a] * PI / 180.0, mus = sin(el);
          double up = looks[b][0] * PI / 180.0, az = looks[b][1] * PI / 180.0;
          double mu = sin(up), nu = mu * mus + cos(up) * cos(el) * cos(az);
          LONG = 0;
          rgb t = sky(0.002, mu, mus, nu, 30, 0, NULL);
          LONG = 1;
          rgb l = sky(0.002, mu, mus, nu, 30, 0, NULL);
          for (int c = 0; c < 3; c++)
            off = fmax(off, fabs(t.v[c] - l.v[c]) / (l.v[c] + 1e-5));
        }
      printf("// by tables, the sky is off by %.1f%% at the most (what is "
             "scattered again by the %s)\n", 100.0 * off,
             rooted ? "root of the sun's cosine" : "sun's cosine");
    }
    return 0;
  }
  // the table against the long way
  double worst = 0.0;
  for (int k = 0; k < 2000; k++) {
    double h = 60.0 * pow((k % 40 + 0.5) / 40.0, 3.0);
    double mu = -0.15 + 1.15 * ((k / 40) + 0.5) / 50.0;
    if (to_ground(h, mu) >= 0.0) continue;
    rgb a = thin(h, mu), b = thin_slow(h, mu);
    for (int c = 0; c < 3; c++) worst = fmax(worst, fabs(a.v[c] - b.v[c]));
  }
  printf("the table of what air takes, against the long way: off by "
         "%.4f at the most\n", worst);
  printf("sun up | sunlight at the ground   | zenith                   "
         "| horizon, away           | 20 up, at the sun        "
         "| on level ground: sun, sky\n");
  double ups[] = { 60, 30, 10, 5, 2, 0, -2, -4, -6 };
  for (int k = 0; k < 9; k++) {
    double el = ups[k] * PI / 180.0, mus = sin(el);
    rgb sun = sunlit(0.002, mus);
    rgb zen = sky(0.002, 1.0, mus, mus, 30, 0, NULL);
    double up = 1.0 * PI / 180.0;
    rgb away = sky(0.002, sin(up), mus,
                   sin(up) * mus - cos(up) * cos(el), 30, 0, NULL);
    up = 20.0 * PI / 180.0;
    rgb at = sky(0.002, sin(up), mus, sin(up) * mus + cos(up) * cos(el), 30,
                 0, NULL);
    // the sky's light on level ground
    rgb dome = mk(0, 0, 0);
    int n = 24;
    for (int a = 0; a < n; a++)
      for (int b = 0; b < 2 * n; b++) {
        double mu = (a + 0.5) / n, phi = PI * (b + 0.5) / n;
        double nu = mu * mus + sqrt(1 - mu * mu) * cos(el) * cos(phi);
        rgb l = sky(0.002, mu, mus, nu, 30, 0, NULL);
        for (int c = 0; c < 3; c++)
          dome.v[c] += l.v[c] * mu * (1.0 / n) * (PI / n);
      }
    printf("%6.0f | %.4f %.4f %.4f | %.5f %.5f %.5f | %.5f %.5f %.5f "
           "| %.5f %.5f %.5f | %.4f, %.4f\n", ups[k],
           sun.v[0], sun.v[1], sun.v[2], zen.v[0], zen.v[1], zen.v[2],
           away.v[0], away.v[1], away.v[2], at.v[0], at.v[1], at.v[2],
           lum(sun) * fmax(0.0, mus), lum(dome));
  }
  return 0;
}
