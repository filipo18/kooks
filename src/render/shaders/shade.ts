/** Fills only a part of the picture, given by its lower left and upper right corners from -1 to 1. */
export const PART = /* glsl */ `
uniform vec4 part;
out vec2 vUv;
void main() {
  vec2 at = mix(part.xy, part.zw, position.xy * 0.5 + 0.5);
  vUv = at * 0.5 + 0.5;
  gl_Position = vec4(at, 0.0, 1.0);
}
`;

/**
 * Soft shade where things come close together: feet on the deck, arms against the body, the board on the water. It
 * looks at how much of the open air round a spot is taken up by its neighbours in the picture. The way of adding them
 * up is from McGuire and others' Alchemy shade (2011). Each picture looks at other neighbours, and time evens them out.
 */
export const SHADE = /* glsl */ `
uniform highp sampler2D depthMap;
uniform mat4 unproject;
uniform vec3 eye;
/** The rider, and how far round them shade is worked out, m. */
uniform vec4 about;
/** How many picture heights a metre is, a metre away. */
uniform float tall;
uniform float turn;
in vec2 vUv;
layout(location = 0) out vec4 outColour;
layout(location = 1) out vec4 outMoved;
const int NEIGHBOURS = 12;
const float REACH = 0.42;
vec3 placeAt(ivec2 at, vec2 size) {
  vec4 p = unproject * vec4((vec2(at) + 0.5) / size * 2.0 - 1.0, texelFetch(depthMap, at, 0).r * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
void main() {
  outMoved = vec4(1.0);
  vec2 size = vec2(textureSize(depthMap, 0));
  ivec2 here = ivec2(gl_FragCoord.xy);
  vec3 p = placeAt(here, size);
  float edge = 1.0 - smoothstep(0.7 * about.w, about.w, distance(p, about.xyz));
  if (edge <= 0.0) discard;
  // The flatter side of two neighbours is the one on the same thing.
  vec3 r = placeAt(here + ivec2(1, 0), size) - p, l = p - placeAt(here - ivec2(1, 0), size);
  vec3 u = placeAt(here + ivec2(0, 1), size) - p, d = p - placeAt(here - ivec2(0, 1), size);
  vec3 n = normalize(cross(dot(r, r) < dot(l, l) ? r : l, dot(u, u) < dot(d, d) ? u : d));
  float far = distance(p, eye);
  float wide = REACH * tall / far * size.y;
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + turn);
  float sum = 0.0;
  for (int i = 0; i < NEIGHBOURS; i++) {
    float share = (float(i) + noise) / float(NEIGHBOURS);
    float angle = 6.2831853 * (noise + float(i) * 0.38196601);
    ivec2 at = here + ivec2(vec2(cos(angle), sin(angle)) * max(share * wide, 1.5));
    vec3 v = placeAt(clamp(at, ivec2(0), ivec2(size) - 1), size) - p;
    float long2 = dot(v, v);
    float fall = max(0.0, 1.0 - long2 / (REACH * REACH));
    sum += fall * fall * max(0.0, dot(v, n) - 0.006) / (sqrt(long2) + 0.01) * (0.4 + share);
  }
  float shade = max(0.0, 1.0 - 1.9 * sum / float(NEIGHBOURS));
  outColour = vec4(vec3(mix(1.0, shade, 0.9 * edge)), 1.0);
}
`;
