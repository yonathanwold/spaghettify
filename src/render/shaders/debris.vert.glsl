#version 300 es
// Debris is drawn as points instead of being ray-traced, so the lensing is
// applied here with the thin-lens equation: a point behind a hole appears
// pushed outward to b' = (b + sqrt(b² + 4 θE²)) / 2.
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aColor; // rgb, remaining life

uniform vec3 uCamPos, uCamRight, uCamUp, uCamForward;
uniform vec2 uLens;
uniform float uPointScale;
uniform int uHoleCount;
uniform vec4 uHole[2];

out vec3 vColor;

void main() {
  vec3 rel = aPos - uCamPos;
  float depth = dot(rel, uCamForward);
  float hidden = aColor.a <= 0.0 || depth < 0.5 ? 1.0 : 0.0;

  for (int i = 0; i < uHoleCount; i++) {
    vec3 toHole = uHole[i].xyz - uCamPos;
    float dl = dot(toHole, uCamForward);
    if (depth <= dl) continue;
    vec3 offset = rel * (dl / depth) - toHole; // where the sight line passes the hole
    float b = length(offset) + 1e-5;
    float einstein2 = 2.0 * uHole[i].w * dl * (depth - dl) / depth;
    float seen = 0.5 * (b + sqrt(b * b + 4.0 * einstein2));
    if (seen < 2.6 * uHole[i].w) hidden = 1.0;
    rel += offset / b * (seen - b) * (depth / dl);
  }

  vec2 xy = vec2(dot(rel, uCamRight), dot(rel, uCamUp)) / (depth * uLens);
  gl_Position = hidden > 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(xy, 0.0, 1.0);
  gl_PointSize = clamp(uPointScale / depth, 1.3, 9.0);
  vColor = aColor.rgb * aColor.rgb * smoothstep(0.0, 0.35, aColor.a) * 1.1;
}
