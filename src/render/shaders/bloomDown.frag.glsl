#version 300 es
// Bloom, downward half: shrink the image, keeping mostly the bright parts.
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uThreshold;
void main() {
  vec3 c = texture(uTex, vUv).rgb * 4.0;
  c += texture(uTex, vUv + uTexel * vec2(-1, -1)).rgb;
  c += texture(uTex, vUv + uTexel * vec2( 1, -1)).rgb;
  c += texture(uTex, vUv + uTexel * vec2(-1,  1)).rgb;
  c += texture(uTex, vUv + uTexel * vec2( 1,  1)).rgb;
  c /= 8.0;
  float peak = max(c.r, max(c.g, c.b));
  outColor = vec4(c * smoothstep(uThreshold * 0.4, uThreshold * 1.6 + 1e-4, peak), 1.0);
}
