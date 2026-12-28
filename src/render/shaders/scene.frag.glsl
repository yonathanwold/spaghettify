#version 300 es
// Everything you see except the debris: for each pixel, follow a ray of light
// backwards from the camera, bending it as it goes, until it hits a planet,
// falls into a black hole, or escapes to the stars.
precision highp float;

#define MAX_HOLES 2
#define MAX_PLANETS 8

in vec2 vUv;
out vec4 outColor;

uniform vec3 uCamPos, uCamRight, uCamUp, uCamForward;
uniform vec2 uLens;        // tan(fov/2) * aspect, tan(fov/2)
uniform float uTime;
uniform int uSteps;
uniform float uDiskGlow;

uniform int uHoleCount;
uniform vec4 uHole[MAX_HOLES];       // xyz position, w Schwarzschild radius
uniform vec4 uHoleDisk[MAX_HOLES];   // xyz disk axis, w flare

uniform int uPlanetCount;
uniform vec4 uPlanet[MAX_PLANETS];      // xyz position, w radius
uniform vec4 uPlanetAxis[MAX_PLANETS];  // xyz stretch axis, w stretch
uniform vec4 uPlanetLook[MAX_PLANETS];  // kind, seed, rotation, heat

const float DISK_IN = 2.6, DISK_OUT = 7.4; // in units of rs

// ---------- noise ----------
float hash1(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 hash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash1(i), hash1(i + vec3(1,0,0)), f.x), mix(hash1(i + vec3(0,1,0)), hash1(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash1(i + vec3(0,0,1)), hash1(i + vec3(1,0,1)), f.x), mix(hash1(i + vec3(0,1,1)), hash1(i + vec3(1,1,1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p, int octaves) {
  float sum = 0.0, amp = 0.5;
  for (int i = 0; i < octaves; i++) {
    sum += amp * noise(p);
    p = p * 2.03 + 17.1;
    amp *= 0.5;
  }
  return sum;
}

// Colour of a glowing body at T kelvin (Tanner Helland's fit).
vec3 blackbody(float T) {
  T = clamp(T, 1000.0, 30000.0);
  vec3 c = vec3(
    T > 6500.0 ? 5.61e7 * pow(T, -1.5) + 148.0 : 255.0,
    T > 6500.0 ? 3.52e7 * pow(T, -1.5) + 184.0 : 100.04 * log(T) - 623.6,
    194.18 * log(T) - 1448.6);
  c = clamp(c / 255.0, 0.0, 1.0);
  return c * c; // roughly to linear light
}

// ---------- sky ----------
vec3 starLayer(vec3 d, float density, float cutoff, float size) {
  vec3 p = d * density, cell = floor(p);
  vec3 h = hash3(cell);
  if (h.z < cutoff) return vec3(0);
  float dist = length(fract(p) - 0.5 - (h - 0.5) * 0.55);
  float bright = pow((h.z - cutoff) / (1.0 - cutoff), 3.0) * 5.0 + 0.35;
  return blackbody(3200.0 + 11000.0 * h.x * h.x) * bright * smoothstep(size, 0.0, dist);
}
vec3 sky(vec3 d) {
  vec3 col = starLayer(d, 34.0, 0.93, 0.13) * 1.6
           + starLayer(d.zxy, 75.0, 0.90, 0.17) * 0.8
           + starLayer(d.yzx, 140.0, 0.86, 0.26) * 0.35;
  // The galaxy: a tilted band with dust lanes cut out of it.
  float h = dot(d, normalize(vec3(0.35, 0.86, -0.36)));
  float band = exp(-h * h * 11.0);
  float cloud = fbm(d * 3.1 + 4.0, 5);
  float dust = smoothstep(0.42, 0.66, fbm(d * 5.3 + 9.0, 5) + 0.12 * exp(-h * h * 90.0));
  vec3 glow = mix(vec3(0.03, 0.065, 0.085), vec3(0.16, 0.105, 0.08), smoothstep(0.35, 0.7, cloud));
  col += glow * band * cloud * cloud * 2.6 * (1.0 - 0.85 * dust);
  return col + vec3(0.0012, 0.0022, 0.003);
}

// ---------- accretion disk ----------
// Gas on circular orbits, hotter toward the inside. The side coming toward us
// is Doppler-shifted bluer and brighter, the far side redder and dimmer.
vec4 disk(vec3 rel, vec3 axis, float rs, float flare, vec3 toCamera) {
  float r = length(rel) / rs;
  if (r < DISK_IN || r > DISK_OUT) return vec4(0);

  vec3 e1 = normalize(cross(axis, vec3(0.31, 0.2, 0.93)));
  vec3 e2 = cross(axis, e1);
  float phi = atan(dot(rel, e2), dot(rel, e1));
  float omega = 3.2 / (pow(r, 1.5));

  // Inner gas laps outer gas, which would wind any texture into a blur, so
  // fade between two copies that restart half a cycle apart.
  float period = 14.0, density = 0.0;
  for (int k = 0; k < 2; k++) {
    float c = fract(uTime / period + 0.5 * float(k));
    float a = phi - omega * (c - 0.5) * period;
    vec3 q = vec3(cos(a) * 1.9, sin(a) * 1.9, r * 3.4 + 31.0 * float(k));
    float streaks = fbm(q, 4) * 0.62 + noise(vec3(q.xy * 1.6, r * 15.0)) * 0.38;
    density += streaks * (1.0 - abs(2.0 * c - 1.0));
  }
  density = smoothstep(0.24, 0.8, density);
  float edge = smoothstep(DISK_IN, DISK_IN + 0.45, r) * smoothstep(DISK_OUT, DISK_IN + 1.6, r);

  float beta = sqrt(0.5 / (r - 1.0));
  vec3 gas = normalize(cross(axis, rel));
  float shift = sqrt(1.0 - 1.5 / r) / (1.0 - beta * dot(gas, toCamera));
  float temp = 6300.0 * pow(DISK_IN / r, 0.85) * (1.0 + 0.18 * flare);
  float light = pow(shift, 2.6) * pow(DISK_IN / r, 2.0) * edge * (0.12 + 1.5 * density * density);
  vec3 col = blackbody(temp * shift) * light * 2.7 * uDiskGlow * (1.0 + 0.9 * flare);
  return vec4(col, clamp(edge * (0.25 + density) * 0.85, 0.0, 0.94));
}

// ---------- planets ----------
vec3 shadePlanet(int i, vec3 n, vec3 pos, vec3 toCamera) {
  int kind = int(uPlanetLook[i].x);
  float seed = uPlanetLook[i].y, rot = uPlanetLook[i].z, heat = uPlanetLook[i].w;
  float c = cos(rot), s = sin(rot);
  vec3 q = vec3(c * n.x + s * n.z, n.y, -s * n.x + c * n.z);
  vec3 sp = q * 2.2 + seed;
  vec3 albedo, emit = vec3(0), air = vec3(0);
  float gloss = 0.0;

  if (kind == 0) {        // ocean
    float land = fbm(sp, 5);
    float shore = smoothstep(0.50, 0.53, land);
    albedo = mix(mix(vec3(0.01, 0.05, 0.16), vec3(0.02, 0.17, 0.25), smoothstep(0.38, 0.5, land)),
                 mix(vec3(0.10, 0.19, 0.06), vec3(0.32, 0.25, 0.14), smoothstep(0.54, 0.66, land)), shore);
    albedo = mix(albedo, vec3(0.8), smoothstep(0.78, 0.86, abs(q.y) + 0.15 * land));
    float clouds = smoothstep(0.5, 0.68, fbm(sp * vec3(1.3, 2.4, 1.3) + 40.0 + uTime * 0.02, 5));
    albedo = mix(albedo, vec3(0.85), clouds * 0.85);
    gloss = (1.0 - shore) * (1.0 - clouds);
    air = vec3(0.22, 0.5, 1.0);
  } else if (kind == 1) { // desert
    float d = fbm(sp * 1.4, 5), dunes = noise(vec3(sp.x * 2.0, sp.y * 16.0 + d * 6.0, sp.z * 2.0));
    albedo = mix(vec3(0.27, 0.10, 0.04), vec3(0.72, 0.42, 0.2), smoothstep(0.3, 0.68, d)) * (0.75 + 0.35 * dunes);
    air = vec3(0.6, 0.33, 0.16);
  } else if (kind == 2) { // gas giant
    float warp = fbm(sp * vec3(1.0, 2.2, 1.0), 4);
    float b = noise(vec3(seed, q.y * 7.0 + warp * 1.5, 1.0)) * 0.7 + noise(vec3(seed + 9.0, q.y * 19.0 + warp * 2.4, 4.0)) * 0.3;
    albedo = mix(vec3(0.42, 0.19, 0.11), vec3(0.88, 0.74, 0.56), smoothstep(0.25, 0.72, b));
    float spot = length((q - normalize(vec3(0.75, -0.32, 0.6))) * vec3(1.0, 1.9, 1.0));
    albedo = mix(vec3(0.62, 0.16, 0.08), albedo, smoothstep(0.16, 0.27, spot));
    air = vec3(0.7, 0.52, 0.38);
  } else if (kind == 3) { // lava
    float crack = abs(fbm(sp * 1.7, 5) - 0.48);
    albedo = vec3(0.045, 0.035, 0.035);
    emit = vec3(2.6, 0.42, 0.05) * pow(smoothstep(0.075, 0.0, crack), 1.6);
    air = vec3(0.75, 0.2, 0.06);
  } else {                // ice
    float f = fbm(sp * 1.6, 5), line = abs(noise(sp * 2.6) - 0.5);
    albedo = mix(vec3(0.42, 0.62, 0.74), vec3(0.88, 0.94, 0.97), smoothstep(0.32, 0.62, f));
    albedo = mix(vec3(0.16, 0.4, 0.56), albedo, smoothstep(0.0, 0.05, line));
    gloss = 0.5;
    air = vec3(0.45, 0.72, 0.85);
  }

  // Lit by the glow of the disks, plus a faint fill so night sides still read.
  vec3 lit = vec3(0.035, 0.045, 0.06);
  float spec = 0.0;
  for (int k = 0; k < uHoleCount; k++) {
    vec3 l = uHole[k].xyz - pos;
    float d = length(l);
    l /= d;
    float power = (1.4 + 1.4 * uHoleDisk[k].w) * uDiskGlow * uHole[k].w * min(60.0 / (d * d), 2.2);
    lit += vec3(1.0, 0.86, 0.7) * power * smoothstep(-0.25, 1.0, dot(n, l));
    spec += power * pow(max(dot(n, normalize(l + toCamera)), 0.0), 60.0);
  }
  // A soft key light from the camera's side, so planets in front aren't silhouettes.
  lit += vec3(0.55, 0.62, 0.75) * 0.5 * pow(max(dot(n, normalize(toCamera + uCamUp * 0.8 - uCamRight * 0.7)), 0.0), 1.4);

  float rim = pow(1.0 - max(dot(n, toCamera), 0.0), 3.0);
  vec3 col = albedo * lit + spec * gloss * vec3(1.0, 0.9, 0.8) * 0.6 + air * rim * (0.25 + 0.4 * lit) + emit;
  // Tides knead the rock until it melts.
  float veins = smoothstep(0.12, 0.0, abs(fbm(sp * 2.1 + 5.0, 4) - 0.47));
  return col + heat * (vec3(1.9, 0.42, 0.07) * veins + vec3(0.28, 0.045, 0.006));
}

// First hit of the segment a → a + d with planet i, as a fraction of d.
// A stretched planet is a sphere in squashed coordinates.
float hitPlanet(int i, vec3 a, vec3 d, out vec3 normal) {
  vec3 axis = uPlanetAxis[i].xyz;
  float along = 1.0 / uPlanetAxis[i].w, across = sqrt(uPlanetAxis[i].w);
  vec3 o = a - uPlanet[i].xyz;
  float radius = uPlanet[i].w;
  vec3 os = o * across + axis * dot(o, axis) * (along - across);
  vec3 ds = d * across + axis * dot(d, axis) * (along - across);
  float A = dot(ds, ds), B = dot(os, ds), C = dot(os, os) - radius * radius;
  float disc = B * B - A * C;
  if (disc < 0.0) return -1.0;
  float t = (-B - sqrt(disc)) / A;
  if (t < 0.0 || t > 1.0) return -1.0;
  vec3 hit = os + ds * t;
  normal = normalize(hit * across + axis * dot(hit, axis) * (along - across));
  return t;
}

// ---------- light bending: see src/sim/geodesic.ts for the maths ----------
vec3 bend(vec3 p, vec3 v) {
  vec3 a = vec3(0);
  for (int i = 0; i < uHoleCount; i++) {
    vec3 r = p - uHole[i].xyz;
    float r2 = dot(r, r);
    vec3 h = cross(r, v);
    a -= 1.5 * uHole[i].w * dot(h, h) * r / (r2 * r2 * sqrt(r2));
  }
  return a;
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 p = uCamPos;
  vec3 v = normalize(uCamForward + uCamRight * ndc.x * uLens.x + uCamUp * ndc.y * uLens.y);
  vec3 col = vec3(0);
  float through = 1.0; // how much light still gets past what we've hit so far
  float jitter = hash1(vec3(gl_FragCoord.xy, 1.0));
  bool escaped = true;

  for (int s = 0; s < uSteps; s++) {
    float step = 1e9, farthest = 1e9;
    bool inside = false;
    for (int i = 0; i < uHoleCount; i++) {
      float rs = uHole[i].w, r = length(p - uHole[i].xyz);
      if (r < rs * 1.01) inside = true;
      step = min(step, max(0.05 * rs, 0.17 * (r - 0.75 * rs)));
      farthest = min(farthest, r);
    }
    if (inside) { escaped = false; break; }
    if (farthest > 34.0 && dot(v, p) > 0.0) break;
    if (s == 0) step *= 0.4 + 0.6 * jitter; // hides banding between pixels

    v += bend(p, v) * step * 0.5;
    vec3 d = v * step;

    // Nearest planet inside this step, if any.
    float tHit = 2.0;
    int hit = -1;
    vec3 normal;
    for (int i = 0; i < uPlanetCount; i++) {
      vec3 n;
      float t = hitPlanet(i, p, d, n);
      if (t >= 0.0 && t < tHit) { tHit = t; hit = i; normal = n; }
    }
    // Disk crossings in front of it.
    for (int i = 0; i < uHoleCount; i++) {
      vec3 axis = uHoleDisk[i].xyz, rel = p - uHole[i].xyz;
      float h0 = dot(rel, axis), h1 = h0 + dot(d, axis);
      if (h0 * h1 < 0.0) {
        float t = h0 / (h0 - h1);
        if (t < tHit) {
          vec4 g = disk(rel + d * t, axis, uHole[i].w, uHoleDisk[i].w, -normalize(v));
          col += g.rgb * through;
          through *= 1.0 - g.a;
        }
      }
    }
    if (hit >= 0) {
      col += shadePlanet(hit, normal, p + d * tHit, -normalize(v)) * through;
      through = 0.0;
      escaped = false;
      break;
    }
    if (through < 0.02) { escaped = false; break; }
    p += d;
    v += bend(p, v) * step * 0.5;
  }

  if (escaped) col += sky(normalize(v)) * through;
  outColor = vec4(min(col, vec3(40.0)), 1.0);
}
