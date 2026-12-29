/** Drawn in metres in the body's UV bake. The second pair of slopes
 * catches the changes in relief as the shoulders roll and the knees fold. */
export const ANATOMY = /* glsl */ `
  float muscle(vec3 q) {
    if (q.y < 0.74) {
      vec3 k = q - knee;
      float side = k.z - k.y * (knee.z - foot.z) / (knee.y - foot.y);
      float patella = line(side, 0.044) * line(k.y, 0.049);
      float tendon = line(side + 0.004, 0.021) * line(k.y + 0.064, 0.05);
      float calf = line(side + 0.021, 0.034) * line(k.y + 0.157, 0.104)
        + line(side - 0.024, 0.029) * line(k.y + 0.123, 0.099);
      return mix(0.005 * calf - 0.003 * line(k.y + 0.18 * side, 0.018),
        0.0032 * patella + 0.002 * tendon, smoothstep(-0.027, 0.032, k.x));
    }
    if (q.z > 0.26) {
      float t = along(q, elbow, hand);
      vec3 r = q - mix(elbow, hand, t);
      return line(t - 0.28, 0.36) * (0.0036 * line(r.x + 0.022 - 0.046 * t, 0.028)
        - 0.0016 * line(r.x - 0.011 - 0.046 * t, 0.017));
    }
    if (rider != 1 || q.y > shoulder.y + 0.09) return 0.0;
    float y = q.y - shoulder.y;
    float blade = q.z - 0.093 - 0.34 * y;
    float back = (0.0075 * line(blade, 0.055) - 0.0027 * line(blade + 0.045, 0.019)) * line(y + 0.071, 0.13);
    back += 0.004 * line(y + 0.085 - 0.47 * q.z, 0.034) * line(q.z - 0.114, 0.083);
    back += (0.003 * line(q.z - 0.033, 0.032) - 0.004 * line(q.z, 0.019)) * line(y + 0.16, 0.254);
    float ribs = line(q.z - 0.133, 0.058) * line(y + 0.2, 0.122);
    float flank = 0.00112 * sin(133.0 * (y - 0.41 * q.x + 0.16 * q.z + 0.33 * y * y)) * ribs;
    float chest = line(q.z - 0.09, 0.088) * line(y + 0.13 - 1.8 * q.z * q.z, 0.057);
    float clavicle = line(y + 0.014 - 0.26 * q.z + 0.007 * sin(35.0 * q.z), 0.019) * line(q.z - 0.096, 0.103);
    float sternum = line(q.z, 0.024) * line(y + 0.098, 0.113);
    return flank + back * fade(-0.061, 0.004, q.x) +
      (0.008 * chest + 0.0026 * clavicle - 0.0025 * sternum) * smoothstep(0.04, 0.1, q.x);
  }

  // Short, slightly curved strokes following the long bone.
  float downHair(vec3 p, vec3 a, vec3 b) {
    vec3 alongBone = normalize(b - a);
    vec3 across = normalize(cross(alongBone, vec3(1, 0, 0)));
    vec3 radial = p - mix(a, b, along(p, a, b));
    float angle = atan(dot(radial, across), dot(radial, cross(across, alongBone)));
    vec2 grid = vec2(angle * (84.0 / 6.2831853), dot(p - a, alongBone) * 91.0);
    grid.x += 0.28 * sin(grid.y * 1.4 + grid.x * 0.45);
    grid.y += hash(vec3(floor(grid.x), 5.0, 7.0));
    float seed = hash(vec3(floor(grid), sign(vPlace.z)));
    vec2 at = fract(grid) - 0.5;
    float d = at.x - (seed - 0.5) * (0.72 * at.y + 0.44) + 0.37 * at.y * at.y;
    return line(d, 0.138) * line(at.y, 0.49) * smoothstep(0.13, 0.65, seed);
  }

  void limbsAndTrunk(vec3 p, float inside, inout vec3 colour, inout float shine, inout float relief) {
    vec3 q = body(p);
    if (q.y > neck.y + 0.041) return;
    float throat = line(q.y - neck.y + 0.024, 0.064) * fade(0.065, 0.119, q.z);
    colour *= vec3(1.0) - vec3(0.076, 0.185, 0.205) * throat;
    if (q.y > shoulder.y + 0.09) return;
    float arm = smoothstep(0.23, 0.31, q.z);
    float leg = fade(0.74, 0.805, q.y);
    float flush = max(line(length(q - knee), 0.142) * smoothstep(-0.039, 0.053, q.x - knee.x),
      line(length(q - elbow), 0.117));
    float feet = fade(0.028, 0.114, q.y);
    colour *= vec3(1.0) + vec3(0.026, -0.21, -0.26) * (flush + 0.71 * feet);
    float edge = fade(0.001, 0.013, -inside);
    float tan = 0.0;
    if (rider == 1 && leg > 0.0) {
      edge = smoothstep(knee.y + 0.051, knee.y + 0.092, q.y);
      tan = smoothstep(knee.y + 0.001, knee.y + 0.045, q.y);
    }
    colour *= (1.0 - 0.49 * edge) * (vec3(1.0) + vec3(0.05, 0.075, 0.09) * tan);
    float mottling = rough3(p * 24.0) - 0.5;
    colour *= vec3(1.0) + vec3(0.137, 0.37, 0.43) * mottling;
    // Islands of water interrupt the much rougher dry skin. Broad
    // patches survive the lower mip levels while the tiny flecks fade.
    float grain = noise(p * 517.0) - 0.5;
    float island = 0.65 * noise(p * vec3(32.0, 17.0, 36.0)) + 0.35 * noise(p * 103.0);
    float film = smoothstep(0.5, 0.72, island + 0.17 * grain);
    shine += 0.07 + 0.17 * mottling + 0.24 * grain - 0.28 * film;
    colour *= 1.0 + 0.145 * grain - 0.046 * film;
    relief += 0.00022 * grain;
    relief += 0.32 * muscle(q);

    float hair = 0.0;
    if (rider == 1) {
      float sun = line(q.y - shoulder.y, 0.173) * smoothstep(0.014, 0.14, q.z);
      colour *= vec3(1.0) - vec3(0.043, 0.17, 0.219) * sun;
      float cap = line(length(q - shoulder), 0.188);
      float clavicle = line(q.y - shoulder.y + 0.014 - 0.26 * q.z, 0.061) * line(q.z - 0.096, 0.123);
      float sternum = line(q.z, 0.059) * line(q.y - shoulder.y + 0.103, 0.16);
      float polished = max(cap, max(clavicle, sternum) * smoothstep(0.02, 0.077, q.x));
      shine -= 0.143 * polished;
      float fleck = smoothstep(0.77, 0.94, noise(p * 336.0));
      colour *= 1.0 - 0.2 * fleck * (0.4 + 0.6 * sun);
    }
    if (arm > 0.0) {
      float t = along(q, elbow, hand);
      vec3 r = q - mix(elbow, hand, t);
      float fore = smoothstep(-0.05, 0.21, t) * fade(0.88, 1.1, t);
      float knuckles = line(length(q - hand) - 0.091, 0.039);
      colour *= vec3(1.0) - vec3(0.071, 0.166, 0.2) * arm * (fore + 1.26 * knuckles);
      float vein = r.z + 0.021 - 0.024 * t + 0.004 * sin(13.0 * t) + 0.006 * mottling;
      float raised = line(vein, 0.0036) + 0.72 * line(vein - 0.061 * (t - 0.37), 0.0026) * smoothstep(0.37, 0.61, t);
      raised *= fore * arm * smoothstep(-0.01, 0.02, r.x);
      relief += 0.0007 * raised;
      colour *= vec3(1.0) - vec3(0.208, 0.072, 0.035) * raised;
      if (rider == 1 || rider == 3) {
        hair = mix(0.39 * downHair(q, shoulder, elbow), downHair(q, elbow, hand), smoothstep(-0.15, 0.16, t));
        hair *= arm * fade(1.02, 1.16, t);
      }
    } else if (leg > 0.0) {
      if (rider == 1 || rider == 3) hair = downHair(q, knee, foot) * leg * (1.0 - feet);
      float shin = line(q.z - mix(knee, foot, along(q, knee, foot)).z, 0.024);
      colour *= 1.0 + 0.115 * shin * line(q.y - knee.y + 0.21, 0.21) * smoothstep(foot.x, foot.x + 0.034, q.x);
    } else if (rider == 1) {
      float back = fade(-0.055, 0.0, q.x);
      float groove = line(q.z, 0.017) * line(q.y - 1.29, 0.25);
      colour *= 1.0 - 0.17 * groove * back;
      float hollow = line(q.y - 1.265 - 1.81 * q.z * q.z, 0.048) * line(q.z - 0.094, 0.109);
      float ribs = line(q.y - 1.235 + q.z * 0.55, 0.055) * line(q.z - 0.096, 0.091);
      float front = smoothstep(0.037, 0.094, q.x);
      colour *= 1.0 - front * (0.32 * hollow + 0.155 * ribs + 0.094 * groove);
    }
    colour *= 1.0 - 0.44 * hair;
    relief += hair * 0.000082;
  }
`;
