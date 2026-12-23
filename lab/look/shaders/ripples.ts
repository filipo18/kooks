/**
 * Small waves on the surface, too small for the mesh. They belong to the water, so they slide through the wave with
 * it. Three sizes, turned against each other, so the eye finds no repeat. Gives slopes along z and up the flow, and
 * the roughness that is too fine to see from here, which is what spreads the sun's glitter with distance. The last
 * number is how the ripples gather light like small lenses: above 0 under their tops, below 0 under their hollows.
 */
export const RIPPLES = /* glsl */ `
uniform sampler2D rippleTile;
uniform float rippleSize;
vec4 oneRipple(vec2 at, float metres, float turn, vec2 drift, float strength) {
  mat2 m = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  vec4 t = texture(rippleTile, (m * at + drift * time) / metres);
  // Whatever the smaller copies of the picture have averaged away has turned into roughness.
  float lost = max(0.0, t.w - dot(t.xy, t.xy));
  return vec4((t.xy * m) * strength, lost * strength * strength, t.z * strength * min(1.0, 1.7 / metres));
}
vec4 ripples(vec2 water, float steep, float far) {
  vec4 sum = vec4(0.0);
  // Clean wind from the land smooths the face and leaves the flat a little rougher.
  float calm = mix(1.0, 0.75, steep) * rippleSize;
  sum += oneRipple(water, 23.0, 0.3, vec2(1.1, 0.5), 0.095 * calm);
  sum += oneRipple(water, 6.1, 1.9, vec2(-0.55, 0.40), 0.10 * calm);
  #ifdef FINE_RIPPLES
  sum += oneRipple(water, 1.7, -0.7, vec2(0.25, 0.31), 0.10 * calm);
  if (far < 16.0) sum += oneRipple(water, 0.47, 2.3, vec2(-0.14, 0.11), 0.10 * calm * mix(1.0, 0.9, steep) * smoothstep(16.0, 6.0, far));
  // Threads drawn up the face by the water: short across, long along the flow.
  // They come in bands, with smooth glass between.
  float band = smoothstep(0.35, 0.75, texture(foamTile, water * vec2(0.13, 0.03)).a);
  vec4 thread = oneRipple(water * vec2(1.0, 0.13), 1.9, 0.12, vec2(0.02, 0.0), steep * mix(0.06, 0.24, band));
  sum += thread * vec4(1.0, 0.3, 1.0, 1.0);
  #endif
  return sum;
}
`;
