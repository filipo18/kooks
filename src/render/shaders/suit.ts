import { BUMPS } from './bumps.ts';

/** Draws the body's picture: each point of the body lands where its picture has it, and carries where it is on the standing body. */
export const SUIT_VERTEX = /* glsl */ `
  in vec2 kind;
  in float shade;
  out float vShade;
  out vec3 vPlace;
  out vec3 vOut;
  out float vInside;
  out float vEye;
  out vec2 vAt;
  void main() {
    vShade = shade;
    vPlace = position;
    vOut = normal;
    // How far inside the suit, m.
    vInside = kind.x / 2000.0;
    vEye = kind.y;
    vAt = uv;
    gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
  }`;

/**
 * The suit, the skin and the eyes. The body stands with its arms a little out, facing x, y up. Heights are in metres, and
 * become slopes at the end. Both sides are alike, so z is always taken as positive.
 */
export const SUIT_FRAGMENT = /* glsl */ `
  precision highp float;
  in vec3 vPlace;
  in float vShade;
  in vec3 vOut;
  in float vInside;
  in float vEye;
  in vec2 vAt;
  layout(location = 0) out vec4 outLook;
  layout(location = 1) out vec4 outSlopes;
  uniform vec3 shoulder, elbow, hand, hip, knee, foot, toes, head, neck, eye;
  uniform vec3 tips[5];
  uniform vec3 lip, corner, lid, lower;
  uniform int rider;
  uniform vec3 middleOfEye;
  ${BUMPS}

  vec3 body(vec3 p) { return vec3(p.xy, abs(p.z)); }
  float along(vec3 p, vec3 a, vec3 b) { vec3 d = b - a; return dot(p - a, d) / dot(d, d); }
  float sleeve(vec3 q) { return q.z - (0.075 + max(0.0, 1.5 - q.y) * 0.5); }
  float fade(float start, float stop, float d) { return 1.0 - smoothstep(start, stop, d); }
  float line(float d, float wide) { return 1.0 - smoothstep(0.0, wide, abs(d)); }

  // How far the nearest seam is, m, and how far along it, for the stitches.
  vec2 seam(vec3 q) {
    vec2 best = vec2(1.0, 0.0);
    #define SEAM(d, run) { float far = abs(d); if (far < best.x) best = vec2(far, run); }
    float arm = sleeve(q);
    if (q.y > 1.12) SEAM(arm * 0.9, q.y + q.x)
    if (arm < 0.0) {
      // Down the sides, round the small of the back, and over the hips.
      if (q.z > 0.06 && q.y > 0.98) SEAM((q.x + 0.012 - 0.05 * sin((q.y - 0.95) * 7.0)) * 0.95, q.y)
      if (q.x < 0.06) SEAM(q.y - 1.075 - 0.5 * q.z * q.z - 0.1 * q.x, q.z + q.x)
      // The zip lies across the chest.
      if (q.x > 0.02 && q.y > 1.33) SEAM((q.y - 1.415 - 0.18 * q.z) * step(q.z, 0.15) + step(0.15, q.z), q.z)
    } else {
      // Along the back of the sleeve.
      float t = along(q, shoulder, elbow);
      vec3 mid = t < 1.0 ? mix(shoulder, elbow, t) : mix(elbow, hand, along(q, elbow, hand));
      if (q.x < mid.x) SEAM((q.y - mid.y + 0.4 * (q.z - mid.z) + 0.02), t * 0.3)
      SEAM((along(q, shoulder, elbow) - 0.62) * 0.26, q.x * 1.3)
    }
    return best;
  }

  float smoothPanel(vec3 q) {
    return step(sleeve(q), 0.0) * step(1.075 + 0.5 * q.z * q.z + 0.1 * q.x, q.y) * step(q.y, 1.4);
  }

  // Weathering radiates out from the outer corner and follows the lower lid.
  float lines(vec3 p) {
    vec2 d = vec2(p.z - eye.z, p.y - lid.y);
    float h = d.y + 0.005 - 0.002 * sin(d.x * 91.0 + 1.0);
    float crow = line(h + d.x * 0.29, 0.0013) + line(h + 0.001, 0.001)
      + line(h - (d.x - 0.01) * 0.39, 0.0011);
    float under = line(d.y + 0.014 - 11.0 * d.x * d.x, 0.0017);
    return (crow * smoothstep(0.011, 0.02, d.x) * fade(0.026, 0.04, d.x)
      + under * fade(0.011, 0.022, abs(d.x))) * smoothstep(eye.x - 0.035, eye.x, p.x);
  }

  float height(vec3 p, float inside) {
    vec3 q = body(p);
    float h = 0.0;

    if (inside > 0.0) {
      vec2 s = seam(q);
      // A flat, stitched seam: two rows of thread over a shallow ridge.
      float ridge = fade(0.0035, 0.0052, s.x);
      float thread = line(s.x - 0.0024, 0.0011) * (0.55 + 0.45 * sin(s.y * 2100.0));
      h += 0.0005 * ridge + 0.00045 * thread - 0.0007 * line(s.x, 0.0009);
      // The edge is folded back and stitched.
      h += 0.0009 * smoothstep(0.0, 0.0025, inside) - 0.0006 * line(inside - 0.009, 0.0014);
      float smoothRubber = smoothPanel(q);
      h += 0.000035 * smoothRubber * sin(q.y * 1900.0);
      h += 0.0022 * (rough3(p * vec3(24.0, 30.0, 24.0)) - 0.5) * (1.0 - 0.5 * smoothRubber);
    } else {
      h += 0.00016 * (rough3(p * 420.0) - 0.5);
      // Knuckles and the backs of the hands.
      float skin = smoothstep(0.35, 0.5, along(q, elbow, hand) - 0.5);
      h += 0.00048 * skin * (noise(p * vec3(150.0, 90.0, 150.0)) - 0.5);
      if (rider == 3) h -= 0.00034 * lines(q);
    }
    return h;
  }

  // Folds across the limbs, on the side where a bent joint squeezes them. How deep they are drawn depends on the bend.
  float folds(vec3 p, float inside) {
    if (inside <= 0.0) return 0.0;
    vec3 q = body(p);
    float arm = sleeve(q);
    float bent, run;
    vec3 across;
    if (arm > -0.02) {
      float t = along(q, shoulder, elbow);
      run = t < 1.0 ? t * 0.26 : 0.26 + along(q, elbow, hand) * 0.27;
      vec3 mid = t < 1.0 ? mix(shoulder, elbow, t) : mix(elbow, hand, clamp(along(q, elbow, hand), 0.0, 1.0));
      across = q - mid;
      bent = mix(1.0, smoothstep(-0.03, 0.03, across.x), fade(0.0, 0.07, abs(run - 0.26)));
    } else {
      run = q.y;
      across = q - vec3(0.0, q.y, q.y < 0.95 ? mix(knee.z, hip.z, smoothstep(0.53, 0.95, q.y)) : 0.0);
      float back = fade(-0.03, 0.02, q.x);
      bent = mix(mix(1.0, back, fade(0.05, 0.16, abs(q.y - knee.y))), 1.0 - 0.6 * back, smoothstep(0.75, 0.95, q.y));
    }
    float turn = atan(across.x, across.z + 0.001);
    vec3 w = vec3(cos(turn), sin(turn), 0.0) * 1.3;
    float bump = 0.035 * (noise(vec3(w.xy * 1.6, run * 9.0)) - 0.5);
    float lines = noise(vec3(w.xy * 1.9 + 4.0, (run + bump) * 46.0)) * (0.45 + 0.8 * noise(vec3(w.xy * 1.4, run * 21.0 + 5.0)));
    float fine = noise(vec3(w.xy * 2.0 + 9.0, (run - bump) * 130.0));
    // There is no direction around a limb right at its axis.
    bent *= smoothstep(0.022, 0.057, length(across.xz));
    bent *= smoothstep(0.0, 0.018, abs(arm + 0.02));
    bent *= smoothstep(0.0, 0.022, abs(q.y - 0.95));
    return bent * (0.0038 * smoothstep(0.2, 0.85, lines) + 0.00084 * fine);
  }

  void main() {
    if (vEye > 0.5) {
      vec2 at = (vAt - middleOfEye.xy) / middleOfEye.z * 180.0 + vec2(0.0, rider == 3 ? 10.4 : rider == 1 ? 7.5 : 2.8);
      float far = length(at);
      float turn = atan(at.y, at.x);
      vec3 white = mix(vec3(0.42, 0.37, 0.32), vec3(0.25, 0.12, 0.085), smoothstep(32.0, 55.0, far));
      vec3 base = rider == 0 ? vec3(0.122, 0.184, 0.16) : rider == 3 ? vec3(0.13, 0.17, 0.13)
        : rider == 1 ? vec3(0.18, 0.078, 0.025) : vec3(0.115, 0.042, 0.015);
      vec3 iris = base * (0.42 + noise(vec3(turn * 28.0, far * 0.12, 0.0))) * smoothstep(11.0, 17.0, far);
      iris *= 1.0 - 0.77 * smoothstep(19.0, 22.0, far);
      vec3 colour = mix(iris + 0.004, white, smoothstep(22.0, 24.0, far));
      // Shade under the curved upper lid, leaving the lower iris in the light.
      float shadow = at.y + 0.007 * at.x * at.x;
      colour *= 0.17 + 0.83 * fade(-5.0, 8.0, shadow);
      colour += 1.04 * line(length(at - vec2(-7.0, 3.0)), 4.7);
      outLook = vec4(pow(colour, vec3(1.0 / 2.2)), 0.16);
      outSlopes = vec4(0.5);
      return;
    }
    vec3 p = vPlace, q = body(p);
    float inside = vInside;
    vec3 px = dFdx(p), py = dFdy(p);
    float ix = dFdx(inside), iy = dFdy(inside);
    float h = height(p, inside), f = folds(p, inside);
    vec2 size = max(vec2(length(px), length(py)), 1e-6);
    vec2 slope = -vec2(height(p + px, inside + ix) - h, height(p + py, inside + iy) - h) / size;
    vec2 fold = -vec2(folds(p + px, inside + ix) - f, folds(p + py, inside + iy) - f) / size;

    vec3 colour;
    float shine;
    float runs = rough3(p * vec3(26.0, 7.0, 26.0));
    if (inside > 0.0) {
      vec2 s = seam(q);
      vec3 wine = rider == 0 ? vec3(0.215, 0.014, 0.037) : rider == 1 ? vec3(0.013, 0.029, 0.044)
        : rider == 2 ? vec3(0.008, 0.165, 0.16) : vec3(0.013, 0.016, 0.021);
      float arm = smoothstep(-0.002, 0.002, sleeve(q));
      colour = wine * (1.0 + 0.34 * arm);
      if (rider == 1) {
        float hem = p.y - knee.y - 0.084;
        float waist = hip.y + 0.114 - q.y - 0.09 * q.x;
        colour *= 1.0 - 0.55 * fade(0.047, 0.049, waist);
        if (q.x > 0.08) {
          float tie = line(q.z - 0.011, 0.0026) * line(waist - 0.025, 0.011)
            + line(waist - 0.026 + 0.45 * q.z, 0.002) * fade(0.009, 0.014, q.z);
          colour = mix(colour, vec3(0.56, 0.45, 0.3), clamp(tie, 0.0, 1.0));
        }
        colour = mix(colour, vec3(0.51, 0.19, 0.085), line(hem - 0.045 + 0.18 * q.x, 0.009));
        colour = mix(colour, vec3(0.63, 0.54, 0.42), line(hem - 0.063 + 0.18 * q.x, 0.003));
      } else if (rider == 2) {
        colour *= mix(1.0, 0.42, arm);
        colour += vec3(0.08, 0.35, 0.28) * line(sleeve(q), 0.003);
      } else if (rider == 3) {
        colour *= mix(1.0, 1.65, smoothPanel(q));
      }
      colour *= 0.82 + 0.36 * rough3(p * 60.0);
      // Thread, tape at the edges, and the salt that dries on the shoulders.
      float thread = line(s.x - 0.0024, 0.0012) * (0.55 + 0.45 * sin(s.y * 2100.0));
      colour = mix(colour, mix(colour * 1.9 + 0.01, vec3(0.05, 0.055, 0.06), 0.5), thread * 0.8);
      colour *= 1.0 - 0.5 * line(s.x, 0.0014);
      colour = mix(colour, wine * 0.55, fade(0.01, 0.011, inside));
      shine = mix(0.54, 0.44, smoothPanel(q));
      shine = mix(shine, 0.3, fade(0.009, 0.011, inside));
      if (rider == 1) shine += 0.18;
      shine -= 0.095 * smoothstep(0.42, 0.62, runs);
    } else {
      float face = smoothstep(-0.02, 0.05, q.y - head.y + 0.6 * (q.x - 0.06));
      vec3 base = rider == 0 ? vec3(0.57, 0.273, 0.166) : rider == 1 ? vec3(0.42, 0.179, 0.085)
        : rider == 2 ? vec3(0.198, 0.071, 0.036) : vec3(0.46, 0.202, 0.11);
      float patches = rough3(p * 45.0);
      colour = base * (0.86 + 0.28 * patches);
      if (rider == 1) {
        float pec = distance(q, vec3(0.14, 1.318, 0.098));
        colour *= mix(vec3(1.0), vec3(0.54, 0.36, 0.33), fade(0.008, 0.015, pec + 0.003 * (noise(p * 420.0) - 0.5)));
        colour *= 1.0 - 0.24 * fade(0.002, 0.0045, pec);
      }
      // Blood shows through on the cheeks, nose, ears, knuckles and toes.
      float nose = exp(-pow(distance(q, vec3(eye.x + 0.047, eye.y - 0.035, 0.0)) / 0.022, 2.0));
      vec3 flush = q - vec3(eye.x + 0.014, eye.y - 0.035, 0.048);
      flush.y -= 0.31 * flush.z;
      float cheek = exp(-pow(length(flush * vec3(0.81, 1.38, 0.72)) / 0.03, 2.0));
      float warmth = (0.25 * nose + 0.2 * cheek) * (0.7 + 0.6 * patches);
      float ear = smoothstep(0.066, 0.078, q.z) * step(head.y - 0.02, q.y);
      float tip = 0.0;
      for (int i = 0; i < 5; i++) tip = max(tip, exp(-pow(distance(q, tips[i]) / 0.018, 2.0)));
      float toe = exp(-pow(distance(q, toes + vec3(0.02, -0.01, 0.0)) / 0.045, 2.0));
      colour = mix(colour, colour * vec3(1.22, 0.8, 0.74), clamp(warmth + 0.6 * ear + 0.7 * tip + 0.5 * toe, 0.0, 1.0));
      // Palms and soles are paler.
      float sole = fade(-0.8, -0.4, vOut.y) * step(q.y, 0.05);
      colour = mix(colour, vec3(0.5, 0.28, 0.19), 0.6 * sole);
      vec3 d = q - eye;
      float front = smoothstep(-0.027, 0.0, d.x);
      float arch = (rider == 0 || rider == 2 ? 0.005 : 0.003) * sin((d.z + 0.009) * 106.0);
      float y = d.y - 0.017 - arch + 0.00085 * (noise(p * 660.0) - 0.5);
      float brow = fade(0.0014, 0.0055, abs(y) + 0.1 * max(0.0, d.z)) * fade(0.014, 0.024, abs(d.z)) * front;
      vec3 browColour = rider == 0 ? vec3(0.104, 0.049, 0.021) : rider == 3 ? vec3(0.085, 0.069, 0.055) : vec3(0.025, 0.01, 0.005);
      colour = mix(colour, browColour, brow * (0.76 + 0.24 * noise(vec3(q.z * 1360.0 - q.y * 530.0, 0.0, 1.0))));
      float u = q.z / corner.z;
      float level = mix(lip.y, corner.y, min(1.0, u * u));
      float dy = q.y - level;
      float cupid = 0.0014 * sin(min(u * 7.0, 3.14));
      float lips = fade(0.76, 1.1, length(vec2(u, dy / (dy > 0.0 ? 0.0076 + cupid : 0.008)))) * front;
      vec3 tint = rider == 0 || rider == 2 ? vec3(0.84, 0.4, 0.56) : vec3(0.79, 0.60, 0.68);
      colour = mix(colour, base * tint, lips);
      colour *= 1.0 - 0.66 * line(dy, 0.0019) * lips;
      colour *= 1.0 - 0.27 * fade(0.012, 0.034, length(d * vec3(0.62, 1.4, 1.0)));
      float crease = line(q.y - lid.y - 0.005 + 14.0 * d.z * d.z, 0.0016);
      colour *= 1.0 - 0.31 * crease * fade(0.009, 0.02, abs(d.z)) * front;
      float mascara = line(q.y - lid.y + 14.0 * d.z * d.z - 0.05 * d.z, 0.0026);
      float rim = line(q.y - lower.y - 13.0 * d.z * d.z, 0.0018);
      colour *= 1.0 - (0.84 * mascara + 0.38 * rim) * fade(0.012, 0.0165, abs(d.z)) * front;
      if (rider == 3) {
        float wrinkle = lines(q) + 0.5 * line(sin((d.y + d.z * d.z + 0.002 * patches) * 333.0), 0.45)
          * fade(0.008, 0.019, abs(d.y - 0.043)) * front;
        colour *= 1.0 - 0.28 * wrinkle;
        colour *= 0.8 + 0.38 * rough3(p * 122.0);
      }
      float stubble = 0.0;
      if (rider == 1 || rider == 3) {
        // The moustache meets the beard at the corners, leaving the top lip clear.
        float grain = noise(p * vec3(620.0, 245.0, 740.0));
        float fuzz = 0.013 * (rough3(p * 155.0) - 0.5);
        float side = smoothstep(0.008, 0.072, q.z);
        float beard = fade(-0.014, 0.017, dy + fuzz + 0.015 - 0.054 * side);
        float burns = line(q.x - 0.083, 0.022) * smoothstep(0.052, 0.068, q.z) * fade(-0.009, 0.005, d.y);
        beard = max(beard, burns);
        beard = max(beard, fade(0.002, 0.01, abs(dy - 0.012 + 0.005 * u + fuzz)) * fade(0.021, 0.03, q.z));
        beard *= smoothstep(0.052, 0.08, q.x) * smoothstep(-0.064, -0.035, dy) * (1.0 - lips);
        float density = 0.37 + 0.52 * grain + 0.36 * rough3(p * 77.0);
        stubble = beard * (rider == 1 ? min(0.97, density) : 0.14 + 0.32 * grain);
        colour = mix(colour, browColour * (0.31 + 1.9 * grain), stubble);
      }
      float hairline = eye.y - 0.045 + 0.064 * smoothstep(-0.116, -0.064, d.x) + 0.056 * smoothstep(-0.048, 0.006, d.x);
      if (rider == 3) hairline += 0.008 * smoothstep(-0.04, 0.01, d.x);
      float temple = line(d.x + 0.042 + d.y * 0.15, 0.013) * smoothstep(0.058, 0.072, q.z) * smoothstep(-0.012, 0.016, d.y);
      float scalp = smoothstep(-0.012, 0.009, q.y - hairline + 0.011 * (noise(p * 280.0) - 0.5));
      scalp *= 1.0 - smoothstep(0.077, 0.085, q.z) * fade(eye.y + 0.005, eye.y + 0.024, q.y);
      vec3 roots = rider == 3 ? vec3(0.1, 0.085, 0.08) : browColour;
      colour = mix(colour, roots, 0.94 * max(temple * (0.6 + 0.4 * noise(p * 700.0)), scalp));
      float freckles = smoothstep(0.76, 0.94, noise(p * 493.0)) * fade(0.026, 0.052, abs(d.y + 0.026));
      colour *= 1.0 - 0.16 * freckles * front;
      shine = 0.54 - 0.088 * smoothstep(0.4, 0.65, runs) - 0.012 * face + 0.056 * patches + 0.018 * lips + 0.32 * stubble;
      float underHair = max(scalp, smoothstep(-0.022, 0.0, q.y - hairline) * smoothstep(-0.05, 0.0, d.x));
      colour *= 1.0 - 0.36 * underHair;
      shine = mix(shine, 0.98, underHair);
    }
    colour *= vShade;
    outLook = vec4(pow(max(colour, 0.0), vec3(1.0 / 2.2)), clamp(shine, 0.04, 1.0));
    outSlopes = vec4(clamp(slope, -1.0, 1.0), clamp(fold, -1.0, 1.0)) * 0.5 + 0.5;
  }`;
