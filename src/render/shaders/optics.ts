/**
 * Water as light meets it. Absorption per metre starts from Pope and Fry's (1997) pure water (about 0.27 red at
 * 620 nm, 0.05 green at 540 nm, 0.01 blue at 460 nm) with the yellow matter and bubbles of a real coast added.
 */
export const OPTICS = /* glsl */ `
uniform vec3 absorb;
uniform vec3 scatter;
uniform float glowSize;
/** Schlick's curve, flattened for water too rough to be a mirror (the fit from Bruneton and others, 2010). */
float fresnel(float cosine, float rough) {
  return 0.02 + 0.98 * pow(1.0 - cosine, 5.0 * exp(-2.69 * rough)) / (1.0 + 22.7 * pow(rough, 1.5));
}
/** The sun mirrored by ripples too small to see, as a share of its light. rough is the variance of the slopes. */
float glitter(vec3 n, vec3 toEye, vec3 toSun, float rough) {
  vec3 h = normalize(toEye + toSun);
  float up = max(dot(n, h), 1e-3);
  float tan2 = (1.0 - up * up) / (up * up);
  float spread = exp(-tan2 / (2.0 * rough)) / (2.0 * PI * rough * up * up * up * up);
  float over = max(dot(n, toSun), 0.0);
  // Only facets facing halfway between sun and eye send the sun to the eye. Use
  // their angle for Fresnel, then mask facets hidden by neighbours at grazing angles.
  float shine = 0.02 + 0.98 * pow(1.0 - sat(dot(toEye, h)), 5.0);
  float mask = 0.56 * sqrt(rough);
  return shine * spread * over / (4.0 * mix(max(dot(n, toEye), 0.0), 1.0, mask) * mix(over, 1.0, mask));
}
/** Light coming up out of deep water, for the light going in. */
vec3 deepLight(vec3 lightIn, float milk) {
  vec3 back = scatter * 0.008 + milk * vec3(0.14, 0.15, 0.15);
  return 0.33 * back / (absorb + back) * lightIn / PI;
}
/**
 * The glow of the thin top. Sun enters the back, loses red on its way, and is scattered on towards the eye, mostly
 * forwards. crossed is water between here and the sun, and deep is water along the line of sight, both m.
 */
vec3 glowLight(vec3 into, float crossed, float deep, float milk) {
  vec3 lose = absorb + scatter * 0.25;
  // Sunlight bends steeply down as it enters, so only steep water sends it on to the eye.
  vec3 sunInside = vec3(sun.x * 0.75, sqrt(1.0 - 0.5625 * (1.0 - sun.y * sun.y)), sun.z * 0.75);
  float turned = dot(into, sunInside);
  float lobe = 0.92 * phase(turned, 0.72) + 0.08 * phase(turned, 0.0);
  vec3 kept = exp(-lose * crossed);
  vec3 seen = (1.0 - exp(-(lose + 0.35) * deep)) / (lose + 0.35);
  return glowSize * sunlight * 0.95 * kept * seen * (scatter + milk * 1.5) * lobe;
}
`;
