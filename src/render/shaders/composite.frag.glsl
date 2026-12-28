#version 300 es
// Final pass: gravitational-wave ripples, bloom, film response, grain.
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uScene, uBloom;
uniform vec2 uRippleCenter;
uniform float uRippleAge;   // seconds since the merger, negative when idle
uniform float uAspect, uTime;

uniform vec2 uTexel;

vec3 film(vec3 x) { // ACES fit by Krzysztof Narkowicz
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
// Edge smoothing (a short FXAA): find the direction of the edge under this
// pixel from its corners' brightness, then blur along it and not across it.
float luma(vec3 c) { return dot(c / (1.0 + c), vec3(0.3, 0.59, 0.11)); }
vec3 smoothScene(vec2 uv) {
  vec3 m = texture(uScene, uv).rgb;
  float nw = luma(texture(uScene, uv + uTexel * vec2(-1, -1)).rgb);
  float ne = luma(texture(uScene, uv + uTexel * vec2( 1, -1)).rgb);
  float sw = luma(texture(uScene, uv + uTexel * vec2(-1,  1)).rgb);
  float se = luma(texture(uScene, uv + uTexel * vec2( 1,  1)).rgb);
  float l = luma(m), lo = min(l, min(min(nw, ne), min(sw, se))), hi = max(l, max(max(nw, ne), max(sw, se)));
  if (hi - lo < 0.05) return m;
  vec2 dir = vec2((sw + se) - (nw + ne), (nw + sw) - (ne + se));
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + 0.02), -6.0, 6.0) * uTexel;
  vec3 a = 0.5 * (texture(uScene, uv - dir / 6.0).rgb + texture(uScene, uv + dir / 6.0).rgb);
  vec3 b = 0.5 * a + 0.25 * (texture(uScene, uv - dir * 0.5).rgb + texture(uScene, uv + dir * 0.5).rgb);
  float lb = luma(b);
  return lb < lo || lb > hi ? a : b;
}

void main() {
  vec2 uv = vUv, push = vec2(0);
  if (uRippleAge >= 0.0) {
    vec2 d = (vUv - uRippleCenter) * vec2(uAspect, 1.0);
    float r = length(d) + 1e-4;
    float behind = uRippleAge * 0.75 - r; // distance behind the wavefront
    float wave = sin(behind * 46.0) * smoothstep(0.0, 0.05, behind) * exp(-behind * 4.5);
    // Real waves stretch one axis while squeezing the other.
    float angle = atan(d.y, d.x);
    push = d / r * wave * 0.036 * exp(-uRippleAge * 0.9) * (0.7 + 0.3 * cos(2.0 * angle));
    push.x /= uAspect;
    uv += push;
  }
  vec3 c = smoothScene(uv);
  if (dot(push, push) > 1e-8) { // the wave splits colours slightly as it passes
    c.r = texture(uScene, uv + push * 0.35).r;
    c.b = texture(uScene, uv - push * 0.35).b;
  }
  c += texture(uBloom, uv).rgb * 0.32;
  vec2 q = vUv - 0.5;
  c *= 1.0 - dot(q, q) * 0.7;
  c = pow(film(c * 0.92), vec3(1.0 / 2.2));
  float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 91.7, vec2(12.9898, 78.233))) * 43758.5453);
  outColor = vec4(c + (grain - 0.5) * 0.022, 1.0);
}
