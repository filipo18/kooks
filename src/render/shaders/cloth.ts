/** Baked once into the surfer's map. All measurements follow the standing body, in metres. */
export const CLOTH = /* glsl */ `
  float sleeve(vec3 q) { return q.z - (0.075 + max(0.0, 1.5 - q.y) * 0.5); }
  float waist(vec3 q) { return hip.y + 0.114 - q.y - 0.09 * q.x; }
  float sidePanel(vec3 q) { return q.x - 0.054 + 0.025 * sin((q.y - 1.12) * 10.0); }
  float yoke(vec3 q) { return q.y - shoulder.y + 0.028 - 0.22 * q.z; }
  float belt(vec3 q) { return q.y - 1.06 + 0.24 * q.z - 0.1 * q.x; }

  // Distance across the nearest line of stitches and distance along it.
  vec2 seam(vec3 q) {
    vec2 best = vec2(1.0, 0.0);
    #define SEAM(d, run) { float offset = d; if (abs(offset) < abs(best.x)) best = vec2(offset, run); }
    if (rider == 1) {
      SEAM(waist(q) - 0.048, q.z + q.x)
      if (q.z > 0.106) SEAM(q.x - 0.012 - 0.075 * (q.y - 0.83), q.y)
      if (q.x > 0.07 && waist(q) < 0.17) SEAM(q.z - 0.016, q.y)
      return best;
    }
    float arm = sleeve(q);
    if (q.y > 1.12) SEAM(arm * 0.9, q.y + q.x)
    if (arm < 0.0) {
      if (q.z > 0.085 && belt(q) > 0.0) {
        SEAM(sidePanel(q), q.y)
        SEAM(sidePanel(q) + 0.105, q.y)
      }
      if (q.x < 0.06 || rider == 3) SEAM(belt(q), q.z + q.x)
      if (q.x > 0.02) SEAM(yoke(q), q.z)
      if (q.x < -0.02 && q.y > 1.115) SEAM(q.z - 0.007, q.y)
      if (q.z > 0.12 && q.y < 0.97) SEAM(q.x - 0.012, q.y)
      if (rider == 3 && q.y < 0.76 && q.x > knee.x) {
        SEAM(abs(q.y - knee.y) - 0.104 + 0.39 * abs(q.z - knee.z), q.z)
      }
    } else {
      float t = along(q, shoulder, elbow);
      vec3 mid = t < 1.0 ? mix(shoulder, elbow, t) : mix(elbow, hand, along(q, elbow, hand));
      if (q.x < mid.x) SEAM(q.y - mid.y + 0.4 * (q.z - mid.z) + 0.02, t * 0.3)
    }
    #undef SEAM
    return best;
  }

  float thread(vec2 s) {
    // Crossing stitches join the cut edges in a single flat band.
    float across = 0.002 * (4.0 * abs(fract(s.y / 0.005) - 0.5) - 1.0);
    return line(s.x - across, 0.0011) + 0.5 * line(abs(s.x) - 0.002, 0.0007);
  }
  float weave(vec3 p) {
    vec2 yarn = vec2(p.x + p.z * 0.86, p.y - p.z * 0.34);
    float slub = noise(p * 391.0);
    return sin(2150.0 * yarn.x + 3.2 * slub) * sin(1980.0 * yarn.y);
  }
  float clothHeight(vec3 p, float inside) {
    vec3 q = body(p);
    vec2 s = seam(q);
    float h = 0.000095 * thread(s) - 0.00014 * line(s.x, 0.0026);
    h += 0.00016 * line(abs(s.x) - 0.0047, 0.0036) * sin(472.0 * s.y);
    h += 0.00035 * smoothstep(0.0, 0.0025, inside) - 0.00017 * line(inside - 0.012, 0.0015);
    return h + 0.000071 * weave(p) + 0.00016 * (noise(p * 595.0) - 0.5);
  }

  // A compressed strip buckles to either side of a pinched valley.
  float tuck(float d, float width) {
    float x = d / width;
    return exp(-x * x) - 0.65 * exp(-2.7 * (x - 1.1) * (x - 1.1));
  }
  float folds(vec3 p, float inside) {
    if (inside <= 0.0) return muscle(body(p));
    vec3 q = body(p);
    float d, h = 0.0;
    if (rider == 1) {
      float run = waist(q);
      // The belt gathers the front while the outer leg crushes into
      // oblique folds under the hip. The two sides drape differently.
      float outer = smoothstep(0.103, 0.191, q.z);
      float hanging = smoothstep(0.068, 0.22, run) * fade(0.398, 0.484, run);
      float pull = run - 0.234 - 0.51 * q.x + 0.024 * sin(21.0 * q.x + sign(p.z));
      h += outer * hanging * (0.008 * tuck(pull, 0.022) + 0.006 * tuck(pull - 0.048 + 0.24 * q.x, 0.016)
        - 0.004 * tuck(pull - 0.109 - 0.48 * q.x, 0.023));
      float side = q.x - 0.056 + 0.057 * run + 0.019 * sin(19.0 * q.y + sign(p.z));
      h += outer * hanging * (0.007 * tuck(side, 0.019) - 0.005 * tuck(side + 0.081 + 0.11 * run, 0.023));
      d = q.z - 0.096 - 0.24 * run;
      h += (0.012 * tuck(d, 0.017) + 0.009 * tuck(d + 0.051 - 0.17 * run, 0.013)
         + 0.006 * tuck(d - 0.037, 0.011)) * smoothstep(0.036, 0.1, run) * fade(0.31, 0.53, run);
      h += 0.004 * tuck(run - 0.15 + q.z * 0.28, 0.014) * smoothstep(0.036, 0.106, q.z) * smoothstep(0.05, 0.11, q.x);
    } else if (sleeve(q) > 0.0) {
      vec3 axis = normalize(hand - shoulder);
      vec3 r = q - elbow;
      d = dot(r, axis) + 0.35 * r.x - 0.24 * r.z;
      // Tension pulls the sleeve smooth over the point of the elbow.
      float inner = smoothstep(-0.046, 0.018, r.x - 0.42 * r.z);
      float sidePull = line(r.x + 0.024, 0.063) * line(dot(r, axis), 0.154);
      h = inner * (0.009 * tuck(d, 0.018) + 0.006 * tuck(d - 0.041 + 0.35 * r.z, 0.014)
        + 0.0045 * tuck(d + 0.041 - 0.27 * r.x, 0.012));
      h += sidePull * (0.0062 * tuck(d + 0.056 - 0.49 * r.x, 0.018) + 0.005 * tuck(d - 0.043 + 0.74 * r.x, 0.016));
      vec3 pit = q - shoulder;
      h += (0.006 * tuck(pit.y + 0.073 + 0.47 * pit.z, 0.013) + 0.0045 * tuck(pit.y + 0.106 + 0.8 * pit.z, 0.011))
        * fade(0.04, 0.105, abs(pit.z));
    } else {
      vec3 pit = q - shoulder;
      d = pit.y + 0.09 - 0.37 * pit.z - 0.32 * abs(pit.x);
      h += (0.005 * tuck(d, 0.015) + 0.003 * tuck(d + 0.032 + 0.17 * pit.z, 0.011))
        * smoothstep(0.071, 0.16, q.z) * fade(0.11, 0.19, abs(pit.y));
      vec3 k = q - knee;
      d = k.y - 0.25 * k.z;
      h += fade(-0.027, 0.024, k.x) * (0.0076 * tuck(d, 0.017) + 0.006 * tuck(d - 0.044 + 0.43 * k.z, 0.014)
        + 0.0047 * tuck(d + 0.046 - 0.14 * k.z, 0.013));
      float besideKnee = line(k.x + 0.014, 0.071) * smoothstep(0.012, 0.049, abs(k.z));
      h += besideKnee * (0.007 * tuck(k.y + 0.079 + k.x * 0.62, 0.019)
        + 0.0058 * tuck(k.y - 0.086 - k.x * 0.41, 0.016));
      // Folds converge at the loaded hip and spread toward the back.
      float hipSide = smoothstep(0.077, 0.157, q.z);
      d = q.y - hip.y - 0.059 + 0.48 * q.x + 0.28 * q.z + 0.012 * sin(25.0 * p.z);
      h += hipSide * (0.0073 * tuck(d, 0.022) + 0.0055 * tuck(d + 0.053 - 0.24 * q.x, 0.016));
      d = q.y - hip.y + 0.48 * q.z;
      h += smoothstep(0.025, 0.112, q.x) * smoothstep(0.015, 0.087, q.z) * (0.006 * tuck(d - 0.015, 0.016) + 0.0036 * tuck(d + 0.047 - q.z * 0.25, 0.011));
      d = q.y - hip.y - 0.167 - 0.21 * q.x + 0.014 * sin(28.0 * p.z);
      float side = smoothstep(0.024, 0.126, q.z) * (0.93 + 0.24 * sin(22.0 * q.x + 12.0 * p.z));
      h += (0.0035 * tuck(d + 0.072 + 0.3 * q.x, 0.013) + 0.004 * tuck(d - 0.08 - 0.32 * q.z, 0.014)) * side;
      h += 0.006 * tuck(q.y - hip.y - 0.014 + 0.45 * q.x + 0.13 * p.z, 0.016) * side;
      d += 0.013 * sin(15.0 * q.x);
      h += (0.19 + 0.81 * side) * (0.005 * tuck(d + 0.036, 0.013) + 0.0056 * tuck(d - 0.005 + q.x * 0.23, 0.015)
        + 0.0028 * tuck(d - 0.051, 0.011));
    }
    return h * smoothstep(0.007, 0.032, inside);
  }

  vec4 fabric(vec3 p, float inside, float runs, float foldHeight) {
    vec3 q = body(p);
    vec2 s = seam(q);
    vec3 dye = rider == 0 ? vec3(0.178, 0.011, 0.034) : rider == 1 ? vec3(0.043, 0.084, 0.128)
      : rider == 2 ? vec3(0.006, 0.19, 0.17) : vec3(0.024, 0.031, 0.043);
    vec3 colour = dye;
    float panel = 0.0;
    if (rider == 1) {
      float hem = p.y - knee.y - 0.059;
      float gusset = smoothstep(0.13, 0.15, q.z) * fade(0.027, 0.032, abs(q.x - 0.017 + 0.1 * (q.y - 0.83)));
      colour *= 1.0 - 0.46 * gusset;
      colour *= 1.0 - 0.55 * fade(0.047, 0.049, waist(q));
      colour = mix(colour, vec3(0.51, 0.19, 0.085), line(hem - 0.045 + 0.18 * q.x, 0.013));
      colour = mix(colour, vec3(0.63, 0.54, 0.42), line(hem - 0.063 + 0.18 * q.x, 0.003));
    } else {
      float arm = smoothstep(-0.002, 0.002, sleeve(q));
      float side = step(0.085, q.z) * step(0.0, belt(q)) * step(abs(sidePanel(q) + 0.0525), 0.0525);
      float back = fade(-0.066, -0.024, q.x) * (1.0 - arm);
      float shoulderCut = smoothstep(-0.002, 0.002, yoke(q) - 0.012) * back;
      float spine = back * fade(0.006, 0.014, q.z) * smoothstep(1.09, 1.13, q.y);
      colour *= 1.0 - 0.41 * shoulderCut - 0.39 * spine;
      panel = mix(side, 0.56, arm);
      colour *= mix(1.0 - 0.65 * side, rider == 2 ? 0.42 : 0.61, arm);
      if (q.x > 0.02 && arm < 0.5 && yoke(q) > 0.0) {
        colour *= 0.72;
        panel = 0.85;
      }
      if (rider == 3 && q.y < 0.76 && q.x > knee.x) {
        float pad = abs(q.y - knee.y) - 0.104 + 0.39 * abs(q.z - knee.z);
        colour *= 0.62 + 0.38 * smoothstep(-0.002, 0.002, pad);
      }
      if (rider == 3 && belt(q) > 0.0 && yoke(q) < 0.0 && arm < 0.5) colour *= 1.7;
      if (q.x < -0.02 && q.y > 1.115) colour *= mix(1.0, 0.28 + 0.28 * sin(q.y * 1795.0), fade(0.004, 0.007, q.z));
    }
    colour *= 0.94 + 0.12 * rough3(p * 60.0) + 0.046 * weave(p);
    float seamBand = fade(0.0018, 0.003, abs(s.x));
    colour *= 1.0 - 0.36 * seamBand + 0.47 * thread(s);
    float binding = rider != 1 && q.y > 1.49 ? 0.028 : 0.017;
    colour = mix(colour, dye * (binding > 0.02 ? 0.63 : 0.34), fade(binding - 0.001, binding, inside));
    colour *= 1.0 - 0.25 * line(inside - binding + 0.004, 0.0012);
    // A broad tide mark survives the ride mip levels. Narrower runs
    // break up the reflection while the thread stays matte.
    float tide = fade(0.72, 1.29, q.y + 0.104 * sin(14.0 * p.z + 21.0 * p.x));
    float pool = noise(p * vec3(9.0, 5.0, 8.0)) * 0.51 + 0.49 * runs;
    float wet = smoothstep(0.39, 0.665, pool + 0.093 * tide);
    float crease = clamp(foldHeight * (rider == 1 ? 36.0 : 61.0), -0.37, 0.28);
    colour *= (1.16 - 0.29 * wet - 0.23 * tide) * (1.0 + crease);
    float roughness = rider == 1 ? 0.91 - 0.09 * wet : 0.76 + 0.035 * panel - (0.11 + 0.17 * runs) * wet;
    return vec4(colour, mix(roughness, 0.91, seamBand));
  }
`;
