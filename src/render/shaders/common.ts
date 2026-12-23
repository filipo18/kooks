/** Small helpers every other piece uses. */
export const COMMON = /* glsl */ `
#define PI 3.14159265
float sat(float x) { return clamp(x, 0.0, 1.0); }
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 hash3(vec3 p) {
  uvec3 v = uvec3(ivec3(p)) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3(v >> 8u) / 16777216.0;
}
/** How strongly haze or cloudy water passes light on at an angle (Henyey and Greenstein's curve). */
float phase(float cosine, float g) {
  float a = 1.0 + g * g - 2.0 * g * cosine;
  return (1.0 - g * g) / (4.0 * PI * a * sqrt(a));
}
`;
