// The aurora adds a point light beside the rider. At night the daylight painted into
// the hair and cloth must fall with the moon and the light reaching them from that side.
export const BOUNCE = /* glsl */ `
#if NUM_POINT_LIGHTS > 0 && NUM_DIR_LIGHTS == 1
  vec3 toCurtain = pointLights[0].position + vViewPosition;
  vec3 skyFill = 0.13 * directionalLights[0].color + 0.055 * pointLights[0].color / max(1.0, dot(toCurtain, toCurtain));
#else
  vec3 skyFill = vec3(1.0);
#endif
`;
