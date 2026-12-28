#version 300 es
precision highp float;
in vec3 vColor;
out vec4 outColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float a = max(1.0 - dot(p, p), 0.0);
  outColor = vec4(vColor * a * a, 1.0);
}
