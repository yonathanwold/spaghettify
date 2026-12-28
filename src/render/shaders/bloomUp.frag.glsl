#version 300 es
// Bloom, upward half: enlarge with a soft tent filter, added onto the level above.
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uTexel;
void main() {
  vec3 c = vec3(0);
  for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++)
      c += texture(uTex, vUv + vec2(x, y) * uTexel).rgb * float((2 - abs(x)) * (2 - abs(y)));
  outColor = vec4(c / 16.0 * 0.85, 1.0);
}
