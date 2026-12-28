#include <cmath>
#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
using namespace std;

const int W = 2048, H = 1024;
float grid[128 * 128 * 128];
unsigned char img[H][W][3];

inline float mixf(float a, float b, float t) { return a + (b - a) * t; }
inline float sat(float a) { return min(1.f, max(a, 0.f)); }
inline float smooth(float t) { return t * t * (3.f - 2.f * t); }
inline float smoothstep(float e0, float e1, float x) {
  return smooth(sat((x - e0) / (e1 - e0)));
}

float noise3(float x, float y, float z) {
  int a = (int)floor(x), b = (int)floor(y), c = (int)floor(z);
  float u = smooth(x - a), v = smooth(y - b), w = smooth(z - c);
  int k = (a + 128 * b + 16384 * c) & 2097151;
  auto n = [&](int i) { return grid[(k + i) & 2097151]; };
  auto m = [&](int i) {
    return mixf(mixf(n(i), n(i + 1), u), mixf(n(i + 128), n(i + 129), u), v);
  };
  return mixf(m(0), m(16384), w);
}

float fbm2(float x, float y, int oct, float seed) {
  float v = 0, a = 0.5f;
  for (int k = 0; k < oct; k++) {
    v += a * noise3(x, y, seed + k * 7.3f);
    x = x * 2.04f + 11.7f;
    y = y * 2.04f + 5.3f;
    a *= 0.52f;
  }
  return v;
}

// Volumetric cloud raymarcher (Dusk, Sakura, Iris)
float cloudDensity(float x, float y, float z, int steps, float seed, float shapeBias) {
  float f = 0.58f - fabsf(z) * 0.65f - y + shapeBias * cosf(x * 2.4f + seed) +
            0.24f * sinf(x * 4.3f + seed * 1.7f) + 0.42f * fabsf(x) - 1.08f;
  if (f < -1.2f) return -1.f;
  float a = 0.62f;
  x += seed;
  for (int k = 0; k < steps; k++) {
    f += a * noise3(x, y, z);
    a *= 0.54f;
    x = x * 2.07f + 1.3f;
    y = y * 2.07f + 13.1f;
    z = z * 2.07f + 22.7f;
  }
  return f;
}

void renderClouds(
    float skyBot[3], float skyTop[3],
    float cldShadow[3], float cldLit[3],
    float seed, float shapeBias, bool petals) {
  struct Petal { float x, y, r, alpha, rcol, gcol, bcol; };
  Petal ps[64];
  srand((unsigned)(seed * 1000 + 42));
  for (int k = 0; k < 64; k++) {
    ps[k].x = (rand() / (float)RAND_MAX) * W;
    float py = rand() / (float)RAND_MAX;
    ps[k].y = H * (0.42f + 0.58f * py * py);
    ps[k].r = 10.f + (rand() / (float)RAND_MAX) * 34.f;
    ps[k].alpha = 0.08f + (rand() / (float)RAND_MAX) * 0.22f;
    float warm = rand() / (float)RAND_MAX;
    ps[k].rcol = mixf(255.f, 250.f, warm);
    ps[k].gcol = mixf(212.f, 185.f, warm);
    ps[k].bcol = mixf(226.f, 206.f, warm);
  }

  #pragma omp parallel for schedule(dynamic)
  for (int j = 0; j < H; j++) {
    for (int i = 0; i < W; i++) {
      float x = (i - W * 0.5f) / 225.f;
      float y = (H - j) / 225.f;
      float A = 0, L = 0;
      for (float z = -1.8f; z < 1.8f && A < 0.996f; z += 0.036f) {
        float d = cloudDensity(x, y, z, 7, seed, shapeBias);
        if (d <= 0) continue;
        float l = sat(0.28f + (d - cloudDensity(x + 0.1f, y + 0.24f, z - 0.14f, 5, seed, shapeBias)) * 1.05f);
        float k = (1.f - A) * sat(d * 0.44f);
        A += k;
        L += k * l;
      }
      float t = sat(y / 4.3f);
      float bg[3], col[3];
      for (int c = 0; c < 3; c++) {
        bg[c] = mixf(skyBot[c], skyTop[c], powf(t, 0.85f));
        float cloud = cldShadow[c] * A + (cldLit[c] - cldShadow[c]) * L;
        col[c] = bg[c] * (1.f - A) + cloud;
      }
      if (petals) {
        for (int k = 0; k < 64; k++) {
          float dx = (i - ps[k].x) * 0.78f;
          float dy = (j - ps[k].y) * 1.15f;
          float dist = sqrtf(dx * dx + dy * dy);
          if (dist < ps[k].r) {
            float w = smoothstep(ps[k].r, 0.f, dist) * ps[k].alpha;
            col[0] = mixf(col[0], ps[k].rcol, w);
            col[1] = mixf(col[1], ps[k].gcol, w);
            col[2] = mixf(col[2], ps[k].bcol, w);
          }
        }
      }
      float grain = noise3(i * 0.9f, j * 0.9f, seed) * 3.5f;
      for (int c = 0; c < 3; c++) {
        img[j][i][c] = (unsigned char)clamp(col[c] + grain, 0.f, 255.f);
      }
    }
  }
}

// Mist: layered misty alpine ridges with atmospheric fog
void renderMist() {
  #pragma omp parallel for schedule(dynamic)
  for (int j = 0; j < H; j++) {
    for (int i = 0; i < W; i++) {
      float u = i / (float)W;
      float v = 1.f - j / (float)H; // 0 at bottom, 1 at top
      float r = mixf(212.f, 240.f, smoothstep(0.f, 0.9f, v));
      float g = mixf(235.f, 248.f, smoothstep(0.f, 0.9f, v));
      float b = mixf(224.f, 244.f, smoothstep(0.f, 0.9f, v));

      // Subtle warm sun glow near horizon center-right
      float glow = expf(-((u - 0.65f) * (u - 0.65f) * 3.f + (v - 0.28f) * (v - 0.28f) * 9.f));
      r += glow * 16.f;
      g += glow * 14.f;
      b += glow * 8.f;

      // 5 distant-to-near misty mountain layers
      const int layers = 5;
      for (int L = 0; L < layers; L++) {
        float depth = L / (float)(layers - 1); // 0 far -> 1 near
        float baseH = mixf(0.36f, 0.13f, depth);
        float freq = mixf(2.4f, 4.2f, depth);
        float amp = mixf(0.11f, 0.075f, depth);
        float ridge = baseH + amp * fbm2(u * freq + L * 4.7f, L * 1.9f, 5, 10.f + L * 3.f)
                      + 0.03f * sinf(u * 5.5f + L * 2.1f);
        float mask = smoothstep(ridge + 0.008f, ridge - 0.004f, v);
        if (mask > 0.001f) {
          // Fog fades the base of each ridge into mist
          float fog = smoothstep(ridge - 0.16f, ridge, v);
          float mr = mixf(192.f, 118.f, depth);
          float mg = mixf(220.f, 158.f, depth);
          float mb = mixf(206.f, 141.f, depth);
          float mistAmt = mixf(0.65f, 0.12f, fog) * mixf(0.85f, 0.45f, depth);
          mr = mixf(mr, 224.f, mistAmt);
          mg = mixf(mg, 241.f, mistAmt);
          mb = mixf(mb, 232.f, mistAmt);
          r = mixf(r, mr, mask);
          g = mixf(g, mg, mask);
          b = mixf(b, mb, mask);
        }
      }
      // Low drifting valley mist band
      float lowMist = smoothstep(0.24f, 0.f, v) * (0.35f + 0.25f * fbm2(u * 4.f, v * 6.f, 4, 33.f));
      r = mixf(r, 236.f, sat(lowMist));
      g = mixf(g, 247.f, sat(lowMist));
      b = mixf(b, 241.f, sat(lowMist));

      float grain = noise3(i * 0.9f, j * 0.9f, 12.f) * 3.2f;
      img[j][i][0] = (unsigned char)clamp(r + grain, 0.f, 255.f);
      img[j][i][1] = (unsigned char)clamp(g + grain, 0.f, 255.f);
      img[j][i][2] = (unsigned char)clamp(b + grain, 0.f, 255.f);
    }
  }
}

// Dune: warm sunlit sculpted desert dunes in creamy pearl & champagne
void renderDune() {
  #pragma omp parallel for schedule(dynamic)
  for (int j = 0; j < H; j++) {
    for (int i = 0; i < W; i++) {
      float u = i / (float)W;
      float v = 1.f - j / (float)H;
      float r = mixf(238.f, 249.f, smoothstep(0.f, 0.85f, v));
      float g = mixf(224.f, 244.f, smoothstep(0.f, 0.85f, v));
      float b = mixf(204.f, 236.f, smoothstep(0.f, 0.85f, v));

      // Warm golden atmospheric glow
      float sun = expf(-((u - 0.3f) * (u - 0.3f) * 2.5f + (v - 0.32f) * (v - 0.32f) * 8.f));
      r += sun * 10.f;
      g += sun * 7.f;

      const int layers = 4;
      for (int L = 0; L < layers; L++) {
        float depth = L / (float)(layers - 1);
        float baseH = mixf(0.32f, 0.11f, depth);
        float phase = L * 1.85f + 0.6f;
        float crest = baseH + (0.065f - depth * 0.01f) * sinf(u * (3.2f + L * 0.9f) + phase)
                      + 0.028f * cosf(u * (6.1f + L * 1.1f) - phase)
                      + 0.015f * fbm2(u * 2.5f + L * 3.f, L * 1.1f, 3, 41.f);
        float mask = smoothstep(crest + 0.006f, crest - 0.003f, v);
        if (mask > 0.001f) {
          // Derivative of crest gives sunlit vs shaded slope
          float slope = cosf(u * (3.2f + L * 0.9f) + phase);
          float lit = smoothstep(-0.7f, 0.7f, slope);
          float distFromCrest = sat((crest - v) / 0.16f);
          float sr = mixf(212.f - depth * 22.f, 244.f - depth * 6.f, lit);
          float sg = mixf(192.f - depth * 24.f, 229.f - depth * 9.f, lit);
          float sb = mixf(168.f - depth * 26.f, 206.f - depth * 12.f, lit);
          // Subtle golden crest rim light
          float rim = expf(-distFromCrest * 14.f) * 0.45f;
          sr = mixf(sr, 253.f, rim);
          sg = mixf(sg, 244.f, rim);
          sb = mixf(sb, 228.f, rim);
          // Soft haze at distance
          float haze = (1.f - depth) * 0.38f;
          sr = mixf(sr, 241.f, haze);
          sg = mixf(sg, 230.f, haze);
          sb = mixf(sb, 214.f, haze);
          r = mixf(r, sr, mask);
          g = mixf(g, sg, mask);
          b = mixf(b, sb, mask);
        }
      }
      float grain = noise3(i * 0.9f, j * 0.9f, 21.f) * 3.4f;
      img[j][i][0] = (unsigned char)clamp(r + grain, 0.f, 255.f);
      img[j][i][1] = (unsigned char)clamp(g + grain, 0.f, 255.f);
      img[j][i][2] = (unsigned char)clamp(b + grain, 0.f, 255.f);
    }
  }
}

// Lagoon: airy pale glacial-aqua sky with shimmering turquoise sea ripples
void renderLagoon() {
  #pragma omp parallel for schedule(dynamic)
  for (int j = 0; j < H; j++) {
    for (int i = 0; i < W; i++) {
      float u = i / (float)W;
      float v = 1.f - j / (float)H;
      float horizon = 0.34f;
      float r, g, b;
      if (v >= horizon) {
        float t = smoothstep(horizon, 0.95f, v);
        r = mixf(202.f, 236.f, t);
        g = mixf(236.f, 249.f, t);
        b = mixf(241.f, 251.f, t);
        // Soft sunlit mist above horizon
        float mist = expf(-(v - horizon) * 9.f) * (0.5f + 0.5f * fbm2(u * 3.5f, v * 5.f, 4, 55.f));
        r = mixf(r, 245.f, mist * 0.45f);
        g = mixf(g, 253.f, mist * 0.45f);
        b = mixf(b, 254.f, mist * 0.45f);
      } else {
        float depth = (horizon - v) / horizon; // 0 at horizon -> 1 at bottom
        float persp = 1.f / (depth + 0.08f);
        float w1 = fbm2(u * 5.f + persp * 0.15f, persp * 1.4f, 4, 62.f);
        float w2 = fbm2(u * 11.f - persp * 0.25f, persp * 2.6f, 3, 71.f);
        float ripple = sat(0.5f + w1 * 0.55f + w2 * 0.35f);
        r = mixf(190.f, 118.f, depth * 0.85f);
        g = mixf(232.f, 198.f, depth * 0.85f);
        b = mixf(238.f, 212.f, depth * 0.85f);
        // Sunlit specular shimmer near center
        float glintMask = expf(-((u - 0.5f) * (u - 0.5f) * 5.5f)) * smoothstep(0.55f, 0.92f, ripple);
        float shimmer = glintMask * (0.45f + 0.45f * (1.f - depth));
        r = mixf(r, 250.f, shimmer);
        g = mixf(g, 254.f, shimmer);
        b = mixf(b, 255.f, shimmer);
        // Soft horizon blend
        float edge = smoothstep(0.14f, 0.f, depth);
        r = mixf(r, 212.f, edge * 0.7f);
        g = mixf(g, 240.f, edge * 0.7f);
        b = mixf(b, 244.f, edge * 0.7f);
      }
      float grain = noise3(i * 0.9f, j * 0.9f, 31.f) * 3.2f;
      img[j][i][0] = (unsigned char)clamp(r + grain, 0.f, 255.f);
      img[j][i][1] = (unsigned char)clamp(g + grain, 0.f, 255.f);
      img[j][i][2] = (unsigned char)clamp(b + grain, 0.f, 255.f);
    }
  }
}

int main(int argc, char** argv) {
  if (argc < 2) return 1;
  srand(1337);
  for (float& v : grid) v = rand() / (float)RAND_MAX * 2.f - 1.f;
  string mode = argv[1];
  if (mode == "dusk") {
    float sb[3] = {247, 189, 174}, st[3] = {254, 242, 236};
    float cs[3] = {234, 168, 165}, cl[3] = {255, 243, 224};
    renderClouds(sb, st, cs, cl, 3.1f, 0.36f, false);
  } else if (mode == "sakura") {
    float sb[3] = {248, 206, 221}, st[3] = {254, 243, 247};
    float cs[3] = {238, 184, 206}, cl[3] = {255, 246, 250};
    renderClouds(sb, st, cs, cl, 8.7f, 0.28f, true);
  } else if (mode == "iris") {
    float sb[3] = {196, 190, 248}, st[3] = {241, 239, 254};
    float cs[3] = {174, 167, 235}, cl[3] = {250, 246, 255};
    renderClouds(sb, st, cs, cl, 14.3f, 0.32f, false);
  } else if (mode == "mist") {
    renderMist();
  } else if (mode == "dune") {
    renderDune();
  } else if (mode == "lagoon") {
    renderLagoon();
  } else {
    return 2;
  }
  fwrite(img, 1, sizeof(img), stdout);
  return 0;
}
