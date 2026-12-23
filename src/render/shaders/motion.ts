/**
 * How everything says how far it has moved since the last picture. A vertex shader works out where its point was, and
 * runs it through `before`. The pixel then writes the way it came, as a share of the picture.
 */
export const MOVED_FROM = /* glsl */ `
/** From a place in this picture's space to where the last picture showed it. */
uniform mat4 before;
/** Time since the last picture, s. */
uniform float since;
out vec4 vBefore;
`;
export const MOVED = /* glsl */ `
/** Every picture is nudged by less than a pixel, so that several in a row together show finer edges. From -1 to 1 across the picture. */
uniform vec2 jitter;
/** The size of one pixel, as a share of the picture. */
uniform vec2 dot1;
in vec4 vBefore;
vec2 moved() { return 0.5 * (gl_FragCoord.xy * dot1 * 2.0 - 1.0 - jitter - vBefore.xy / max(vBefore.w, 1e-4)); }
`;

/** Draws how ordinary things have moved, by where their matrices were for the last picture. */
export const THING_VERTEX = /* glsl */ `
${MOVED_FROM}
uniform mat4 modelBefore;
#include <common>
#include <skinning_pars_vertex>
#ifdef USE_SKINNING
  uniform highp sampler2D bonesBefore;
  mat4 previousBone(float index) {
    int i = int(index);
    return mat4(texelFetch(bonesBefore, ivec2(0, i), 0), texelFetch(bonesBefore, ivec2(1, i), 0),
                texelFetch(bonesBefore, ivec2(2, i), 0), texelFetch(bonesBefore, ivec2(3, i), 0));
  }
#endif
void main() {
  #include <begin_vertex>
  #include <skinbase_vertex>
  #include <skinning_vertex>
  vec4 at = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    at = instanceMatrix * at;
  #endif
  #ifdef USE_SKINNING
    vec4 was = previousBone(skinIndex.x) * skinVertex * skinWeight.x + previousBone(skinIndex.y) * skinVertex * skinWeight.y
             + previousBone(skinIndex.z) * skinVertex * skinWeight.z + previousBone(skinIndex.w) * skinVertex * skinWeight.w;
    vBefore = before * (modelBefore * was);
  #else
    vBefore = before * (modelBefore * at);
  #endif
  gl_Position = projectionMatrix * modelViewMatrix * at;
}
`;
export const THING_FRAGMENT = /* glsl */ `
${MOVED}
out vec4 outMoved;
void main() { outMoved = vec4(moved(), 0.0, 1.0); }
`;

/**
 * Lays each new picture over the ones before it, moved to where they belong now. Edges come out smooth, and noise and
 * glitter calm down. A colour the new picture has nowhere near is pulled back to one that it has, so nothing leaves a
 * trail. The idea is Brian Karis' (2014), with Marco Salvi's way of finding which colours are near enough (2016).
 */
export const RESOLVE = /* glsl */ `
uniform sampler2D picture;
uniform sampler2D movedMap;
uniform sampler2D history;
uniform highp sampler2D depthMap;
uniform vec2 jitter;
/** 1 when the last picture has nothing to do with this one. */
uniform float fresh;
in vec2 vUv;
out vec4 outColour;
/** Squeezed so that one very bright pixel can't outweigh the rest, then split into brightness and two colours. */
vec3 pack(vec3 c) {
  c = max(c, 0.0);
  c /= 1.0 + max(c.r, max(c.g, c.b));
  return vec3(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * (c.r - c.b), 0.5 * c.g - 0.25 * (c.r + c.b));
}
vec3 unpack(vec3 c) {
  vec3 rgb = clamp(vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z), 0.0, 0.995);
  return rgb / (1.0 - max(rgb.r, max(rgb.g, rgb.b)));
}
/** A sharp reading of the last picture between its pixels. A plain one would blur it a little more each time. */
vec3 past(vec2 uv) {
  vec2 size = vec2(textureSize(history, 0));
  vec2 at = uv * size - 0.5, f = fract(at), low = floor(at) + 0.5;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w3 = f * f * (-0.5 + 0.5 * f), w2 = 1.0 - w0 - w1 - w3;
  vec2 w12 = w1 + w2, mid = (low + w2 / w12) / size, first = (low - 1.0) / size, last = (low + 2.0) / size;
  vec4 sum = vec4(texture(history, mid).rgb, 1.0) * w12.x * w12.y;
  sum += vec4(texture(history, vec2(mid.x, first.y)).rgb, 1.0) * w12.x * w0.y;
  sum += vec4(texture(history, vec2(first.x, mid.y)).rgb, 1.0) * w0.x * w12.y;
  sum += vec4(texture(history, vec2(last.x, mid.y)).rgb, 1.0) * w3.x * w12.y;
  sum += vec4(texture(history, vec2(mid.x, last.y)).rgb, 1.0) * w12.x * w3.y;
  return sum.rgb / sum.a;
}
void main() {
  ivec2 most = textureSize(picture, 0) - 1;
  vec2 drawn = vec2(most + 1);
  vec2 at = vUv * drawn + jitter * 0.5 * drawn;
  ivec2 mid = clamp(ivec2(at), ivec2(0), most);
  vec3 sum = vec3(0.0), mean = vec3(0.0), square = vec3(0.0), low = vec3(9.0), high = vec3(-9.0);
  float weight = 0.0, near = 2.0, clear = 1.0;
  ivec2 nearest = mid;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 to = clamp(mid + ivec2(x, y), ivec2(0), most);
    vec4 texel = texelFetch(picture, to, 0);
    vec3 c = pack(texel.rgb);
    clear = min(clear, texel.a);
    vec2 off = vec2(mid + ivec2(x, y)) + 0.5 - at;
    float w = exp(-2.29 * dot(off, off));
    sum += c * w;
    weight += w;
    mean += c;
    square += c * c;
    low = min(low, c);
    high = max(high, c);
    float depth = texelFetch(depthMap, to, 0).r;
    if (depth < near) { near = depth; nearest = to; }
  }
  vec3 now = sum / weight;
  // The edge of something near moves with it, so take the way from whatever is nearest here.
  vec2 from = vUv - texelFetch(movedMap, nearest, 0).xy;
  if (fresh > 0.5 || any(lessThan(from, vec2(0.0))) || any(greaterThan(from, vec2(1.0)))) { outColour = vec4(unpack(now), 1.0); return; }
  mean /= 9.0;
  vec3 spread = sqrt(max(square / 9.0 - mean * mean, 0.0)) * 1.15;
  low = max(low, mean - spread);
  high = min(high, mean + spread);
  vec3 old = pack(past(from));
  vec3 middle = 0.5 * (low + high), room = 0.5 * (high - low) + 1e-4;
  vec3 out3 = abs((old - middle) / room);
  float over = max(out3.x, max(out3.y, out3.z));
  if (over > 1.0) old = middle + (old - middle) / over;
  // Spray and mist have no place of their own to look up, so there the new picture counts for more.
  float share = mix(0.22, 0.09, clear);
  outColour = vec4(unpack(mix(old, now, share)), 1.0);
}
`;
