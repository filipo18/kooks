import { HANDS } from './hands.ts';
import { CLOTH } from './cloth.ts';
import { BUMPS } from './bumps.ts';

/** Draws the body's picture: each point of the body lands where its picture has it, and carries where it is on the standing body. */
export const SUIT_VERTEX = /* glsl */ `
  in vec2 kind;
  in float shade;
  out float vShade;
  out vec3 vPlace;
  out vec3 vOut;
  out float vInside;
  out float vEye, vNail;
  out vec2 vAt;
  void main() {
    vShade = shade;
    vPlace = position;
    vOut = normal;
    // How far inside the suit, m.
    vInside = kind.x / 2000.0;
    vEye = max(0.0, kind.y);
    vNail = max(0.0, -kind.y / 127.0);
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
  in float vEye, vNail;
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
  float fade(float start, float stop, float d) { return 1.0 - smoothstep(start, stop, d); }
  float line(float d, float wide) { return 1.0 - smoothstep(0.0, wide, abs(d)); }

  ${CLOTH}
  ${HANDS}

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
      h += clothHeight(p, inside);
    } else {
      h += 0.00016 * (rough3(p * 420.0) - 0.5);
      vec3 relief = handDetail(q);
      h += 0.00055 * relief.x - 0.00047 * relief.y + 0.00062 * relief.z;
      float skin = smoothstep(0.35, 0.5, along(q, elbow, hand) - 0.5);
      h += 0.00048 * skin * (noise(p * vec3(150.0, 90.0, 150.0)) - 0.5);
      if (rider == 3) h -= 0.00034 * lines(q);
    }
    return h;
  }

  void main() {
    if (vAt.x > 0.975 && vAt.y > 0.975) {
      vec3 swatch = vAt.x > 0.986 ? vec3(0.78, 0.69, 0.55) : vec3(0.077, 0.081, 0.094);
      outLook = vec4(swatch, 0.74);
      outSlopes = vec4(0.5);
      return;
    }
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
      vec4 cloth = fabric(p, inside, runs);
      colour = cloth.rgb;
      shine = cloth.a;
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
    }
    vec3 detail = handDetail(q);
    colour *= vec3(1.0) + vec3(0.044, -0.084, -0.088) * detail.x - 0.23 * detail.y;
    float nail = smoothstep(0.19, 0.56, vNail);
    colour = mix(colour, colour * vec3(1.06, 0.82, 0.84) + vec3(0.13, 0.09, 0.094), nail);
    shine = mix(shine, 0.34, nail);
    colour *= vShade;
    outLook = vec4(pow(max(colour, 0.0), vec3(1.0 / 2.2)), clamp(shine, 0.04, 1.0));
    outSlopes = vec4(clamp(slope, -1.0, 1.0), clamp(fold, -1.0, 1.0)) * 0.5 + 0.5;
  }`;
