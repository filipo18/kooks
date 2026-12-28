/** Relief and colour for both hands, in the coordinates of the right hand. */
export const HANDS = /* glsl */ `
  uniform vec3 fingerJoints[15];

  // Across each knuckle the long crease has two shorter folds beside it.
  vec3 handDetail(vec3 q) {
    if (q.z < hand.z - 0.079 || distance(q, hand) > 0.26) return vec3(0.0);
    vec3 alongHand = normalize(fingerJoints[6] - hand);
    vec3 back = normalize(cross(fingerJoints[12] - fingerJoints[3], alongHand));
    float dorsal = smoothstep(0.0, 0.016, dot(q - hand, back));
    float knuckle = 0.0, crease = 0.0, tendon = 0.0;
    for (int i = 0; i < 5; i++) {
      vec3 base = fingerJoints[3 * i];
      vec3 ray = base - hand;
      float run = dot(q - hand, ray) / dot(ray, ray);
      float across = dot(q - hand, normalize(cross(ray, back)));
      tendon += line(across, 0.0045) * line(run - 0.65, 0.43);
      for (int j = 0; j < 3; j++) {
        vec3 from = fingerJoints[3 * i + j];
        vec3 to = j == 2 ? tips[i] : fingerJoints[3 * i + j + 1];
        vec3 axis = normalize(to - from);
        vec3 d = q - from;
        float longways = dot(d, axis);
        float side = dot(d, normalize(cross(axis, back)));
        float r = length(d);
        float near = fade(0.01, j == 0 ? 0.024 : 0.015, r);
        knuckle = max(knuckle, near);
        float a = longways + side * side * 24.0 - 0.001;
        float shortLines = line(a - 0.0028, 0.0011) + line(a + 0.0025, 0.001);
        crease += near * line(side, 0.01) * (line(a, 0.0015) + 0.65 * shortLines);
      }
    }
    return vec3(knuckle, crease, dorsal * tendon);
  }
`;
