/** Foam lying on the water: how much of each spot it covers, its relief, and how milky the bubbles make the water under it. */
export const FOAM = /* glsl */ `
struct Foam { float cover; float net; float thick; float milk; float tone; vec2 slope; };
/** old is how much is left over here from waves before, track is foam in the board's track, and slick is water the board has smoothed. */
Foam foamAt(vec2 water, float amount, float old, float steep, float far, float slick, float track) {
  // Never the same tile twice at the same size and angle, so its repeat stays hidden.
  const mat2 turn = mat2(0.829, 0.559, -0.559, 0.829);
  vec4 near = pulled(foamTile, water, mat2(1.0), vec2(0.0), 4.3);
  float high = near.b + 0.5 * near.r;
  vec4 wide = pulled(foamTile, water, turn, vec2(0.37), 11.7);
  float patches = textureGrad(foamTile, water / 61.0, waterX / 61.0, waterY / 61.0).a * 0.6 + wide.a * 0.4;
  // It lies in rafts and trails, thinned out where the face stretches them.
  float left = old * smoothstep(0.30, 0.56, patches) * (1.0 - 0.95 * slick);
  float much = max(amount, left);
  // Evened out, so that a third of the water is above two thirds, and the amount asked for is the amount seen.
  float sum = near.r * 0.62 + wide.r * 0.38 + 0.16 * (near.g - 0.69);
  if (fine > 0.5 && far < 14.0) {
    // Close by, the lines break up into bubbles.
    float close = smoothstep(14.0, 3.0, far);
    vec4 bubbles = pulled(foamTile, water, turn, vec2(0.7), 1.13);
    sum += close * (0.17 * (bubbles.r - 0.69) + 0.12 * (bubbles.g - 0.69));
    near.g = mix(near.g, bubbles.r, 0.6 * close);
    near.b += 0.35 * close * (bubbles.g - 0.6);
  }
  float net = 1.0 / (1.0 + exp(-13.0 * (sum - 0.70)));
  float edge = 1.0 - much;
  // Seen from far off a net of foam is only a paler sea. Its edges get softer, so they don't flicker.
  float soft = 0.13 + 0.5 * smoothstep(20.0, 130.0, far);
  // Nor may an edge be sharper than a pixel.
  float pixel = min(0.6, fwidth(net));
  float body = smoothstep(edge - 0.02 - 0.4 * (soft - 0.13) - 0.6 * pixel, edge + soft + 0.6 * pixel, net);
  // Old foam is full of small holes. Fresh foam is not.
  float grain = min(0.4, fwidth(near.g));
  float holes = smoothstep(0.42 - 0.6 * grain, 0.70 + 0.6 * grain, near.g + 0.45 * much);
  Foam f;
  f.net = net;
  f.cover = body * mix(holes, 1.0, sat(much * 1.4 - 0.5)) * smoothstep(0.02, 0.10, much);
  f.cover = max(f.cover, smoothstep(0.80, 1.0, much));
  f.thick = sat(body * (0.25 + 0.9 * much));
  f.milk = sat(amount * 1.15 + left * 0.25 + track * 0.5) * (0.35 + 0.65 * smoothstep(edge - 0.32, edge + 0.1, net));
  if (track > 0.001) {
    // The thin film behind the rail never packs as tightly as broken whitewater.
    float lace = smoothstep(0.52, 0.85, 0.64 * near.g + 0.22 * near.r + 0.14 * wide.b);
    float flecks = min(1.0, track * (0.12 + lace * 1.18) * (0.59 + 0.57 * net));
    f.cover = max(f.cover, flecks);
    f.thick = max(f.thick, 0.57 * flecks);
  }
  // Bubbles of every size leave darker gaps, also where foam covers everything.
  f.tone = 0.55 + 0.38 * smoothstep(0.25, 0.85, near.g) + 0.30 * smoothstep(0.35, 0.9, high - 0.35);
  f.slope = vec2(0.0);
  if (f.cover > 0.01 && far < 40.0) {
    // Relief from how the froth rises and falls between neighbouring points of the tile.
    vec2 at = water * (pullMix > 0.5 ? pullB : pullA) / 4.3;
    float level = max(0.0, log2(far * 0.18));
    vec4 here = textureLod(foamTile, at, level), right = textureLod(foamTile, at + vec2(0.006, 0.0), level), over = textureLod(foamTile, at + vec2(0.0, 0.006), level);
    f.slope = vec2(right.b + 0.5 * right.r, over.b + 0.5 * over.r) - here.b - 0.5 * here.r;
    f.slope *= 1.7 * f.thick;
  }
  return f;
}
/** Froth is a heap of tiny mirrors: white, lit by sun and sky, and lit through a little from behind. */
vec3 foamLight(vec3 n, vec3 toEye, vec3 sunHere, float open, float thick) {
  float wrap = sat((dot(n, sun) + 0.25) / 1.25);
  float behind = 0.18 * sat(dot(-toEye, sun)) * (1.0 - 0.6 * thick);
  return 0.70 / PI * (sunHere * (wrap + behind) + skylight(n) * vec3(1.0, 0.97, 0.90) * open + sunlight * vec3(0.05, 0.075, 0.065));
}
`;
