import { HANDS } from './hands.ts';
import { ANATOMY } from './anatomy.ts';
import { CLOTH } from './cloth.ts';
import { COMPLEXION } from './complexion.ts';
import { BUMPS } from './bumps.ts';

/** Draws the body's picture: each point of the body lands where its picture has it, and carries where it is on the standing body. */
export const SUIT_VERTEX = /* glsl */ `
  uniform vec3 windowUV;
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
    gl_Position = vec4((uv - windowUV.xy) * windowUV.z * 2.0 - 1.0, 0.0, 1.0);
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
  uniform sampler2D skinPhoto;
  ${BUMPS}

  vec3 body(vec3 p) { return vec3(p.xy, abs(p.z)); }
  float along(vec3 p, vec3 a, vec3 b) { vec3 d = b - a; return dot(p - a, d) / dot(d, d); }
  float fade(float start, float stop, float d) { return 1.0 - smoothstep(start, stop, d); }
  float line(float d, float wide) { return 1.0 - smoothstep(0.0, wide, abs(d)); }

  ${ANATOMY}
  ${CLOTH}
  ${HANDS}
  ${COMPLEXION}

  float height(vec3 p, float inside) {
    vec3 q = body(p);
    float h = 0.0;

    if (inside > 0.0) {
      h += clothHeight(p, inside);
    } else {
      // The picture has the pores and creases. Only the hands need more shape.
      vec3 relief = handDetail(q);
      h += 0.00055 * relief.x - 0.00047 * relief.y + 0.00062 * relief.z;
    }
    return h;
  }

  void main() {
    // The inside of the mouth has its own patch. Direct sunlight barely reaches it.
    if (vAt.x > 0.75 && vAt.y < 0.14 && vPlace.y > neck.y && vPlace.x > head.x) {
      outLook = vec4(vec3(0.43, 0.235, 0.21) * vShade, 0.95);
      outSlopes = vec4(0.5);
      return;
    }
    if (vAt.x > 0.975 && vAt.y > 0.946 && vAt.y < 0.97) {
      float light = 0.85 - 0.44 * smoothstep(0.95, 0.965, vAt.y) - 0.14 * smoothstep(0.005, 0.009, abs(vAt.x - 0.9865));
      outLook = vec4(vec3(0.82, 0.78, 0.69) * light, 0.6);
      outSlopes = vec4(0.5);
      return;
    }
    if (vAt.x > 0.975 && vAt.y > 0.975) {
      vec3 swatch = vAt.x > 0.986 ? vec3(0.78, 0.69, 0.55) : vec3(0.077, 0.081, 0.094);
      if (vAt.y >= 0.99 && vAt.x < 0.986) {
        vec3 lining = rider == 0 ? vec3(0.385, 0.147, 0.209) : rider == 2 ? vec3(0.106, 0.368, 0.322) : vec3(0.235, 0.266, 0.31);
        swatch = lining * mix(1.0, 0.61, smoothstep(0.993, 0.997, vAt.y));
      }
      outLook = vec4(swatch, 0.84);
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
    float shine, reliefHeight = 0.0;
    float runs = rough3(p * vec3(26.0, 7.0, 26.0));
    if (inside > 0.0) {
      vec4 cloth = fabric(p, inside, runs, f);
      colour = cloth.rgb;
      shine = cloth.a;
    } else {
      // Remove broad changes in lighting, keeping the colour of the lips and ears.
      vec3 photo = textureLod(skinPhoto, vAt, 0.0).rgb;
      vec3 average = textureLod(skinPhoto, vAt, 4.0).rgb;
      vec3 source = rider == 0 ? vec3(0.89, 0.76, 0.66) : rider == 1 ? vec3(0.85, 0.68, 0.57)
        : rider == 2 ? vec3(0.4, 0.24, 0.17) : vec3(0.9, 0.72, 0.57);
      vec3 base = rider == 0 ? vec3(0.6, 0.31, 0.209) : rider == 1 ? vec3(0.41, 0.197, 0.112)
        : rider == 2 ? vec3(0.176, 0.07, 0.041) : vec3(0.448, 0.217, 0.147);
      float light = clamp(average.g / source.g, 0.76, 1.25);
      vec3 reflectance = max(photo / source, 0.04) / mix(1.0, light, 0.5);
      colour = base * pow(reflectance, vec3(2.2));
      if (rider == 1 && q.x > 0.05 && q.y > 1.15 && q.y < 1.47) {
        float warmth = smoothstep(0.02, 0.2, reflectance.r - reflectance.g);
        float centre = fade(0.021, 0.051, q.z) * line(p.y - 1.29, 0.085);
        colour = mix(colour, base * (0.49 + 0.51 * reflectance.g), warmth * 0.94);
        colour = mix(colour, base, centre);
      }
      // High frequencies in the pigment supply the fine relief and roughness.
      vec2 relief = vec2(
        textureLodOffset(skinPhoto, vAt, 0.0, ivec2(-1, 0)).g - textureLodOffset(skinPhoto, vAt, 0.0, ivec2(1, 0)).g,
        textureLodOffset(skinPhoto, vAt, 0.0, ivec2(0, -1)).g - textureLodOffset(skinPhoto, vAt, 0.0, ivec2(0, 1)).g
      ) / source.g;
      slope += clamp(0.48 * relief, -0.115, 0.115);
      float grainShade = clamp((average.g - photo.g) / source.g, -0.18, 0.2);
      vec3 d = q - eye;
      float front = smoothstep(-0.027, 0.0, d.x) * smoothstep(-0.14, -0.105, d.y);
      // Keep the shadows in the source off the bridge of the nose.
      float bridge = front * fade(0.0, 0.038, length(vec2(q.z, d.y + 0.03)));
      colour = mix(colour, base * (0.36 + 0.64 * dot(colour / base, vec3(0.42, 0.42, 0.16))), 0.48 * bridge);
      float patches = rough3(p * 45.0);
      colour *= 0.93 + 0.14 * patches;
      // Retain the fine changes in brightness without the red cast in the photographs.
      float socket = fade(0.015, 0.031, length((d.yz + vec2(0.004, 0.0)) * vec2(1.28, 1.0))) * front;
      float ear = smoothstep(0.034, 0.046, d.z) * fade(-0.049, -0.025, d.x)
        * fade(0.03, 0.051, abs(d.y + 0.014));
      float kneecap = fade(0.047, 0.109, abs(q.y - knee.y));
      float flush = max(max(0.55 * socket, 0.48 * ear), 0.75 * kneecap);
      float tone = dot(colour / base, vec3(0.52, 0.35, 0.13));
      colour = mix(colour, base * (0.18 + 0.82 * tone), flush);
      colour *= 1.0 - (rider == 0 ? 0.09 : 0.2) * fade(0.009, 0.029, length(d * vec3(0.5, 1.4, 0.95)));
      float u = q.z / corner.z;
      float dy = q.y - mix(lip.y, corner.y, min(1.0, u * u));
      float lips = fade(0.75, 1.15, length(vec2(u, dy / 0.0085))) * front;
      // The upper lip shades a narrow strip at the corner where the lips meet.
      float foldAtCorner = smoothstep(0.48, 0.83, u) * fade(1.0, 1.15, u)
        * fade(0.0018, 0.004, abs(dy - 0.0008)) * front * smoothstep(0.28, 0.8, vOut.y);
      float crease = line(dy, 0.0023) * lips;
      // Fade the photographed lip colour into the skin near the corners.
      float cornerBlend = line(u - 0.91, 0.24) * line(dy, 0.006) * front;
      colour = mix(colour, base * vec3(0.75, 0.46, 0.45), 0.58 * cornerBlend);
      colour = mix(colour, colour * vec3(0.16, 0.24, 0.26), max(0.56 * crease, 0.49 * foldAtCorner));
      vec3 browColour = rider == 0 ? vec3(0.104, 0.049, 0.021) : rider == 3 ? vec3(0.085, 0.069, 0.055) : vec3(0.025, 0.01, 0.005);
      // Diffuse shadow below the individual strands on the brow ridge.
      float t = clamp((d.z + 0.021) / 0.048, 0.0, 1.0);
      float arch = rider == 0 ? 0.0048 : rider == 1 ? 0.003 : rider == 2 ? 0.0045 : 0.004;
      float ridge = lid.y + 0.011 + arch * sin(t * 3.42 - 0.37) - 0.005 * pow(t, 7.0) + 0.00055 * sign(p.z);
      float densityAtRoot = smoothstep(0.0, 0.14, t) * fade(0.73, 1.0, t) * front;
      float rootsShade = line(p.y - ridge, (rider == 1 || rider == 3 ? 0.007 : 0.0058) * (1.0 - 0.39 * t));
      colour = mix(colour, browColour, densityAtRoot * rootsShade * 0.75);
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
        stubble = beard * (rider == 1 ? min(0.9, density * 0.94) : 0.14 + 0.32 * grain);
        colour = mix(colour, browColour * (0.31 + 1.9 * grain), stubble);
      }
      float hairline = eye.y - 0.045 + 0.064 * smoothstep(-0.116, -0.064, d.x) + 0.056 * smoothstep(-0.043, 0.017, d.x);
      float temple = line(d.x + 0.042 + d.y * 0.15, 0.011) * smoothstep(0.053, 0.066, q.z)
        * smoothstep(-0.015, 0.019, d.y) * fade(0.018, 0.043, d.y);
      float sweep = p.z + (0.42 * sign(p.z) * smoothstep(0.01, 0.07, q.z)
        + (rider == 3 ? -0.63 : 0.39)) * d.y + 0.0027 * sin(152.0 * d.y + 12.0 * p.z);
      float strands = noise(vec3(sweep * 940.0, d.y * 70.0, 4.1));
      if (rider == 0 || rider == 3) {
        vec3 ray = normalize(vec3(d.x + 0.074, d.y - 0.023, p.z));
        float x = ray.x / max(0.01, length(ray.xz));
        float edge = -0.74 + 0.45 * smoothstep(-0.44, -0.18, x) + 0.13 * smoothstep(0.09, 0.32, x)
          + 0.32 * smoothstep(0.28, 0.54, x)
          + 0.18 * smoothstep(0.59, 0.94, x);
        if (rider == 3) edge += (0.11 + 0.09 * smoothstep(0.26, 0.67, abs(ray.z))) * smoothstep(0.3, 0.8, x);
        float angle = atan(p.z, d.x + 0.074);
        if (rider == 0) edge += 0.059 * sin(6.0 * angle - 0.7) * smoothstep(0.59, 0.94, x) + 0.052 * smoothstep(0.62, 0.83, x);
        edge += 0.033 * sin(15.0 * angle) + 0.018 * sin(29.0 * angle) - 0.041 * cos(7.0 * angle) * smoothstep(0.59, 0.94, x);
        // Follow the roots round the ear and up from the nape.
        float comb = d.y + 0.31 * d.x + 0.002 * sin(131.0 * d.x);
        float side = smoothstep(-0.74, -0.3, x) * fade(0.28, 0.7, x);
        strands = mix(strands, noise(vec3(comb * 820.0, d.x * 64.0, 1.2)), side);
        hairline = eye.y + 0.023 + sin(edge) * length(vec3(d.x + 0.074, d.y - 0.023, p.z));
      }
      float scalp = smoothstep(-0.011, 0.024, q.y - hairline + 0.013 * (strands - 0.5) + 0.018 * (patches - 0.5));
      float cheek = rider == 0 ? 0.083 : 0.075;
      float rim = smoothstep(cheek, cheek + 0.004, q.z) * fade(-0.001, 0.016, d.y);
      scalp *= 1.0 - rim;
      vec3 roots = rider == 3 ? vec3(0.105, 0.099, 0.094) : browColour;
      roots *= 0.61 + 0.75 * strands;
      colour = mix(colour, roots, max(temple * (0.3 + 0.5 * noise(p * vec3(960.0, 110.0, 320.0))), scalp));
      float tZone = fade(0.01, 0.04, q.z) * front * fade(0.044, 0.075, abs(d.y));
      shine = 0.69 + 0.43 * grainShade - 0.045 * tZone + 0.24 * stubble - 0.055 * runs;
      // The collar and cuffs keep skylight off the skin immediately inside.
      float contact = fade(0.0, 0.014, -inside);
      colour *= 1.0 - vec3(0.48, 0.61, 0.65) * contact;
      float jaw = line(d.y + 0.126, 0.057) * fade(-0.081, 0.023, d.x) * fade(0.035, 0.087, q.z);
      colour *= 1.0 - vec3(0.13, 0.31, 0.39) * jaw;
      if (d.y > -0.14) complexion(p, d, front, ear, socket, lips, dy, colour, shine, reliefHeight);
      shine = mix(shine, 1.0, max(crease, foldAtCorner));
      float underHair = max(scalp, smoothstep(-0.025, 0.001, q.y - hairline + 0.009 * (patches - 0.5)) * smoothstep(-0.059, -0.013, d.x));
      colour *= 1.0 - 0.35 * underHair;
      shine = mix(shine, 0.98, underHair);
    }
    if (inside <= 0.0) limbsAndTrunk(p, inside, colour, shine, reliefHeight);
    // Water clings in thin tracks. Darken the material under the film and
    // break the reflection into small glints without raising the surface.
    float strand = noise(p * vec3(172.0, 17.0, 172.0) + 1.4 * runs);
    float trail = smoothstep(0.65, 0.88, strand) * smoothstep(0.37, 0.64, runs);
    float fleck = smoothstep(0.79, 0.96, noise(p * 580.0)) * trail;
    float damp = inside > 0.0 ? 1.0 : 1.0 - 0.6 * smoothstep(shoulder.y, eye.y, p.y);
    // Water barely darkens skin. More than this looks like dirt.
    colour *= 1.0 - (inside > 0.0 ? 0.12 : 0.03) * damp * trail;
    shine = mix(shine, 0.23, damp * (inside > 0.0 ? 0.14 * trail + 0.3 * fleck : 0.3 * trail + 0.64 * fleck));
    slope -= vec2(dFdx(reliefHeight), dFdy(reliefHeight)) / size;
    vec3 detail = handDetail(q);
    colour *= vec3(1.0) + vec3(0.044, -0.084, -0.088) * detail.x - 0.23 * detail.y;
    float nail = smoothstep(0.19, 0.56, vNail);
    colour = mix(colour, colour * vec3(1.06, 0.82, 0.84) + vec3(0.13, 0.09, 0.094), nail);
    shine = mix(shine, 0.34, nail);
    colour *= vShade;
    if (inside < 0.0) colour.r *= 1.0 + 0.48 * (1.0 - vShade);
    outLook = vec4(pow(max(colour, 0.0), vec3(1.0 / 2.2)), clamp(shine, 0.04, 1.0));
    outSlopes = vec4(clamp(slope, -1.0, 1.0), clamp(fold, -1.0, 1.0)) * 0.5 + 0.5;
  }`;
