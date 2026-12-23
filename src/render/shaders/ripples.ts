/**
 * Small waves on the surface, too small for the mesh. They belong to the water, so they slide through the wave with
 * it. Three sizes, turned against each other, so the eye finds no repeat. Gives slopes along z and along the flow, and
 * the roughness that is too fine to see from here, which is what spreads the sun's glitter with distance. The last
 * number is how the ripples gather light like small lenses: above 0 under their tops, below 0 under their hollows.
 */
export const RIPPLES = /* glsl */ `
uniform sampler2D rippleTile;
/** How the pattern on the water is drawn out along the flow: two scales, and how much of the second one. */
vec2 pullA = vec2(1.0), pullB = vec2(1.0);
float pullMix = 0.0;
/** How the place on the water changes from one pixel to the next. */
vec2 waterX, waterY;
/**
 * Water that slows down squeezes its pattern together, and water on a steep face is drawn out into streaks. The
 * pattern has to stay with the water, so it can't be stretched little by little. It goes over to a longer one instead.
 */
void pull(vec2 water, float much) {
  waterX = dFdx(water);
  waterY = dFdy(water);
  float level = clamp(log2(max(much, 1.0)), 0.0, 2.999);
  float whole = floor(level);
  pullMix = smoothstep(0.38, 0.62, level - whole);
  pullA = vec2(1.0, exp2(-whole));
  pullB = vec2(1.0, exp2(-whole - 1.0));
}
vec4 pulled(sampler2D tile, vec2 water, mat2 turn, vec2 shift, float metres) {
  mat2 m = turn / metres;
  vec4 t = vec4(0.0);
  if (pullMix < 0.99) t = textureGrad(tile, m * (water * pullA) + shift, m * (waterX * pullA), m * (waterY * pullA)) * (1.0 - pullMix);
  if (pullMix > 0.01) t += textureGrad(tile, m * (water * pullB) + shift, m * (waterX * pullB), m * (waterY * pullB)) * pullMix;
  return t;
}
vec4 oneRipple(vec2 at, float metres, float turn, vec2 drift, float strength) {
  mat2 m = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  vec4 t = pulled(rippleTile, at, m, drift * time / metres, metres);
  // Whatever the smaller copies of the picture have averaged away has turned into roughness.
  float lost = max(0.0, t.w - dot(t.xy, t.xy));
  return vec4((t.xy * m) * strength, lost * strength * strength, t.z * strength * min(1.0, 1.7 / metres));
}
vec4 ripples(vec2 water, float steep, float far) {
  vec4 sum = vec4(0.0);
  // Clean wind from the land smooths the face and leaves the flat a little rougher.
  float calm = mix(1.0, 0.75, steep);
  sum += oneRipple(water, 23.0, 0.3, vec2(1.1, 0.5), 0.095 * calm);
  sum += oneRipple(water, 6.1, 1.9, vec2(-0.55, 0.40), 0.10 * calm);
  if (fine > 0.5) {
    if (far < 60.0) sum += oneRipple(water, 1.7, -0.7, vec2(0.25, 0.31), 0.10 * calm * smoothstep(60.0, 35.0, far));
    if (far < 16.0) sum += oneRipple(water, 0.47, 2.3, vec2(-0.14, 0.11), 0.09 * calm * smoothstep(16.0, 6.0, far));
  }
  // Threads drawn up the face by the water: short across, long along the flow. They come in bands, with smooth glass between.
  if (steep > 0.02) {
    vec2 thin = vec2(1.0, 0.13);
    float band = smoothstep(0.35, 0.75, textureGrad(foamTile, water * vec2(0.13, 0.03), waterX * vec2(0.13, 0.03), waterY * vec2(0.13, 0.03)).a);
    vec4 t = textureGrad(rippleTile, water * thin / 1.9, waterX * thin / 1.9, waterY * thin / 1.9);
    float strength = steep * mix(0.06, 0.24, band);
    sum += vec4(t.xy, max(0.0, t.w - dot(t.xy, t.xy)) * strength, t.z) * strength * vec4(1.0, 0.3, 1.0, 1.0);
  }
  return sum;
}
`;
