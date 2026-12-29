export const land = new URL('./lofoten/land.webp', import.meta.url).href;

// The same relief for the dome, the water and the environment. uv follows skySpot.
// The red and blue planes carry the response to the low sun and the higher moon.
export const LOFOTEN = /* glsl */ `
uniform sampler2D mountains;
vec3 lofoten(vec2 uv, vec3 skyColour, vec3 direct, vec3 ambient, vec3 mist, vec3 windows, float night, out float sky) {
  sky = 1.0;
  float elevation = uv.y * uv.y * 90.0;
  if (elevation >= 24.0) return skyColour;
  float strip = fract(uv.x + 10.0 / 360.0) * 4.0;
  vec2 p = vec2((fract(strip) * 3240.0 + 1.0) / 3242.0, (floor(strip) + clamp(elevation * 36.0, 0.5, 863.5) / 864.0) * 0.25);
  vec4 relief = textureLod(mountains, p, 0.0);
  float kind = relief.a * 255.0;
  vec3 weight = relief.rgb * relief.rgb;
  vec3 ground = ambient * weight.g + direct * mix(weight.r, weight.b, night);
  float fog = mix(0.038, 0.49, clamp((180.0 - kind) / 80.0, 0.0, 1.0)) * exp(-0.092 * elevation);
  if (kind > 200.0 && kind < 225.0) ground *= vec3(1.0, 0.8, 0.44);
  if (kind > 230.0) ground *= vec3(1.0, 0.066, 0.035);
  if (kind > 250.0) ground = windows;
  float land = smoothstep(25.0, 80.0, kind);
  sky = 1.0 - land;
  return mix(skyColour, mix(ground, mist, fog), land);
}
`;

export const DAY = /* glsl */ `
#define LOFOTEN
${LOFOTEN}
vec3 bay(vec2 uv, vec3 clouds, vec3 sunlight) {
  float glare = 1.0 - smoothstep(0.0, 0.128, abs(fract(uv.x + 0.53333) - 0.5));
  vec3 mist = mix(vec3(0.37, 0.48, 0.68), vec3(1.24, 0.72, 0.37), glare);
  float sky;
  return lofoten(uv, clouds, sunlight * vec3(0.39, 0.30, 0.24), vec3(0.195, 0.283, 0.45), mist, vec3(0.03, 0.05, 0.08), 0.0, sky);
}
`;
