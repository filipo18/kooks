/** Foam lying on the water: how much of each spot it covers, its relief, and how milky the bubbles make the water under it. */
export const FOAM = /* glsl */ `
uniform float oldFoam;
struct Foam { float cover; float net; float thick; float milk; float tone; vec2 slope; };
Foam foamAt(vec2 water, float amount, float steep, float ahead, float s, float far) {
  float level = max(0.0, log2(far * 0.18));
  // Never the same tile twice at the same size and angle, so its repeat stays hidden.
  mat2 turn = mat2(0.829, 0.559, -0.559, 0.829);
  vec2 a = water / 4.3;
  vec2 b = turn * water / 11.7;
  vec4 near = texture(foamTile, a);
  float high = near.b + 0.5 * near.r;
  vec4 wide = texture(foamTile, b + 0.37);
  float patches = texture(foamTile, water / 61.0).a * 0.6 + wide.a * 0.4;
  // Left over from the waves before: rafts and trails on the flat, thinned out where the face stretches them.
  float raft = smoothstep(0.30, 0.56, patches);
  float left = oldFoam * raft * mix(1.0, 1.45, steep) * (1.0 - 0.85 * smoothstep(-0.2, -3.0, ahead));
  float much = max(amount, left);
  // Evened out, so that a third of the water is above two thirds, and the amount asked for is the amount seen.
  float sum = near.r * 0.62 + wide.r * 0.38 + 0.16 * (near.g - 0.69);
  #ifdef FINE_FOAM
  // Close by, the lines break up into bubbles.
  float close = smoothstep(14.0, 3.0, far);
  vec4 bubbles = texture(foamTile, turn * water / 1.13 + 0.7);
  sum += close * (0.17 * (bubbles.r - 0.69) + 0.12 * (bubbles.g - 0.69));
  near.g = mix(near.g, bubbles.r, 0.6 * close);
  near.b += 0.35 * close * (bubbles.g - 0.6);
  #endif
  float net = 1.0 / (1.0 + exp(-13.0 * (sum - 0.70)));
  float edge = 1.0 - much;
  float body = smoothstep(edge - 0.02, edge + 0.13, net);
  // Old foam is full of small holes. Fresh foam is not.
  float holes = smoothstep(0.42, 0.70, near.g + 0.45 * much);
  Foam f;
  f.net = net;
  f.cover = body * mix(holes, 1.0, sat(much * 1.4 - 0.5)) * smoothstep(0.02, 0.10, much);
  f.cover = max(f.cover, smoothstep(0.80, 1.0, much));
  f.thick = sat(body * (0.25 + 0.9 * much));
  f.milk = sat(amount * 1.15 + left * 0.25) * (0.35 + 0.65 * smoothstep(edge - 0.32, edge + 0.1, net));
  // Relief from how the froth rises and falls between neighbouring pixels of the tile.
  vec2 step = vec2(0.006, 0.0);
  // Bubbles of every size leave darker gaps, also where foam covers everything.
  f.tone = 0.55 + 0.38 * smoothstep(0.25, 0.85, near.g) + 0.30 * smoothstep(0.35, 0.9, high - 0.35);
  f.slope = vec2(0.0);
  if (f.cover > 0.01) {
    vec4 right = textureLod(foamTile, a + step.xy, level), over = textureLod(foamTile, a + step.yx, level);
    f.slope = vec2(right.b + 0.5 * right.r, over.b + 0.5 * over.r) - high;
    f.slope *= 1.7 * f.thick;
  }
  return f;
}
/** Froth is a heap of tiny mirrors: white, lit by sun and sky, and lit through a little from behind. */
vec3 foamLight(vec3 n, vec3 toEye, vec3 sunHere, float open, float thick) {
  float wrap = sat((dot(n, sun) + 0.25) / 1.25);
  float behind = 0.18 * sat(dot(-toEye, sun)) * (1.0 - 0.6 * thick);
  return 0.82 / PI * (sunHere * (wrap + behind) + skylight(n) * vec3(1.0, 0.97, 0.90) * open + sunlight * vec3(0.05, 0.075, 0.065));
}
`;
