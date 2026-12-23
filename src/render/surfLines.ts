/** Plain lines painted on the water, so speed and height on the wave can be read. vWave is metres ahead, height, z and foam. */
export const WHITE_LINES = `
  float level = abs(fract(vWave.y / 0.5 + 0.5) - 0.5) / max(fwidth(vWave.y / 0.5), 0.0001);
  float post = abs(fract(vWave.z / 4.0 + 0.5) - 0.5) / max(fwidth(vWave.z / 4.0), 0.0001);
  float lines = 1.0 - min(1.0, min(level, post));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.9, 0.9), 0.35 * lines);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95), vWave.w);
`;
