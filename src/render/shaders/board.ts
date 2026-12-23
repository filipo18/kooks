import { BOARD_IDS } from '../../sim/surf/gear.ts';
import { BUMPS } from './bumps.ts';

/** Lays the board's skin out flat: round it from left to right, and along it from tail to nose. */
export const BOARD_VERTEX = /* glsl */ `
  in float half_;
  in float top;
  out vec3 vPlace;
  out float vHalf;
  out float vTop;
  void main() {
    vPlace = position;
    vHalf = half_;
    vTop = top;
    gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
  }`;

/** Foam under glass: a bottom with a dark panel, a line round the rails, a band near the nose, a wooden stringer, and wax where people stand. */
export const BOARD_FRAGMENT = /* glsl */ `
  precision highp float;
  in vec3 vPlace;
  in float vHalf;
  in float vTop;
  layout(location = 0) out vec4 outLook;
  layout(location = 1) out vec4 outSlopes;
  uniform vec2 feet;
  uniform int design;
  uniform float lengthM;
  const int SHORT = ${BOARD_IDS.indexOf('shortboard')};
  const int DOOR = ${BOARD_IDS.indexOf('door')};
  const int FISH = ${BOARD_IDS.indexOf('fish')};
  const int NEEDLE = ${BOARD_IDS.indexOf('needle')};
  ${BUMPS}

  // Wax goes from the front foot back to the pad, thinner towards its edges.
  float waxed(vec3 p, float top) {
    if (design == DOOR) return 0.0;
    float edge = 0.03 * (noise(p * 14.0) - 0.5) + 0.02 * (noise(p * 45.0) - 0.5);
    float at = smoothstep(-0.47, -0.42, p.x + edge + (design == FISH ? 0.25 : 0.0)) * smoothstep(0.42, 0.34, p.x + edge) * smoothstep(0.86, 0.78, (abs(p.z) + edge) / max(vHalf, 0.01));
    if (design != SHORT) {
      at *= 0.43 + 0.57 * smoothstep(0.20, 0.61, rough3(p * 22.0));
      at *= smoothstep(0.44, 0.25, p.x + 0.25 * abs(p.z));
    }
    return at * smoothstep(0.7, 0.85, top);
  }

  // Where a foot has stood: flatter, and polished.
  float trodden(vec3 p) {
    vec2 a = vec2(p.x - feet.x - 0.35 * p.z * 0.6, p.z), b = vec2(p.x - feet.x - 0.14, p.z);
    float f = smoothstep(1.0, 0.5, length(a / vec2(0.062, 0.15)));
    return max(f, 0.55 * smoothstep(1.0, 0.4, length(b / vec2(0.07, 0.15)))) * (0.6 + 0.5 * noise(p * 26.0));
  }

  float wax(vec3 p) {
    vec3 g = vec3(p.x, 0.0, p.z) / 0.0085;
    if (design != SHORT) {
      g.xz += vec2(noise(p * 28.0), noise(p * 32.0 + 2.0)) * 1.65;
      g.xz = mat2(0.8, 0.6, -0.6, 0.8) * g.xz;
    }
    vec2 i = floor(g.xz);
    float best = 0.0;
    for (int n = 0; n < 9; n++) {
      vec2 c = i + vec2(n % 3 - 1, n / 3 - 1);
      vec3 k = vec3(c, 3.0);
      vec2 at = c + 0.5 + 0.55 * (vec2(hash(k), hash(k + 7.0)) - 0.5);
      best = max(best, 1.0 - length(g.xz - at) / (0.5 + 0.3 * hash(k + 13.0)));
    }
    return smoothstep(0.0, 0.55, best);
  }

  float height(vec3 p, float top) {
    if (design == DOOR && top > 0.4) return 0.00055 * noise(p * 580.0) + 0.0015 * noise(p * 15.0);
    float w = waxed(p, top), t = trodden(p) * w;
    float h = w * ((design == SHORT ? 0.0011 : 0.00052) * wax(p) * (1.0 - 0.75 * t) + 0.0005 * rough3(p * 160.0));
    // Glass is never quite flat, and heels leave dents.
    h += 0.0006 * noise(p * vec3(9.0, 9.0, 16.0)) - (design == SHORT ? 0.0011 : 0.00035) * smoothstep(0.7, 0.85, top) * smoothstep(0.62, 0.8, noise(p * vec3(17.0, 1.0, 17.0) + 2.0));
    h += 0.5 * (1.0 - w) * drops(p, 0.012, 0.34) + 0.35 * (1.0 - w) * drops(p + 3.0, 0.006, 0.25);
    return h;
  }

  float band(float x, float a, float b) { return smoothstep(-0.0007, 0.0007, x - a) * smoothstep(-0.0007, 0.0007, b - x); }

  // The shaper's stamp, cut from heavy slanted strokes.
  float stamp(vec2 p) {
    p.x -= 0.14 * p.y;
    if (abs(p.x) > 2.45 || abs(p.y) > 0.64) return 0.0;
    int letter = int(floor(p.x + 2.5));
    vec2 q = vec2(fract(p.x + 2.5) - 0.5, p.y);
    float ink;
    if (letter == 0 || letter == 3) {
      ink = min(abs(q.x + 0.27), abs(abs(q.y) - 0.94 * (q.x + 0.15)) * 0.74);
    } else if (letter == 4) {
      if (q.y < 0.0) q = -q;
      ink = q.x > 0.0 ? abs(q.y - 0.47) : abs(length(q - vec2(0, 0.235)) - 0.235);
      ink = min(ink, abs(q.y) + abs(q.x) * 0.42);
    } else {
      ink = abs(length(vec2(q.x, max(abs(q.y) - 0.2, 0.0))) - 0.282);
    }
    return smoothstep(0.135, 0.095, max(ink, max(abs(q.x) - 0.30, abs(q.y) - 0.47)));
  }

  // A soft top faded by salt and sun. Two repairs wrap the rail, with a ragged edge where the tape has lifted.
  vec3 softTop(vec3 p, float along, float lap, float wear) {
    vec3 blue = vec3(0.045, 0.38, 0.44);
    vec3 coral = vec3(0.86, 0.28, 0.115);
    vec3 cream = vec3(0.85, 0.74, 0.52);
    float line = along - p.z * 0.32;
    vec3 skin = mix(blue, coral, smoothstep(0.56, 0.565, line));
    skin = mix(skin, cream, band(line, 0.47, 0.545) + band(line, 0.415, 0.435));
    skin = mix(skin, vec3(0.018, 0.074, 0.112), smoothstep(0.61, 0.58, vTop));
    skin = mix(skin, cream, lap * smoothstep(0.4, 0.34, vTop));
    float repair = max(band(p.x + 0.23 * p.z, 0.195, 0.298) * step(0.14, p.z), band(p.x - 0.1 * p.z, -0.88, -0.74) * step(p.z, -0.11));
    float edge = abs(p.z) - vHalf + (p.z > 0.0 ? 0.064 : 0.089) + 0.012 * (wear - 0.5);
    vec3 tape = mix(vec3(0.23, 0.26, 0.25), vec3(0.52, 0.54, 0.52), wear);
    tape *= 0.9 + 0.1 * sin(2900.0 * p.x) * sin(2150.0 * p.z);
    skin = mix(skin, tape, repair * smoothstep(-0.002, 0.0, edge));
    return mix(skin, cream, 0.16 * wear + 0.23 * trodden(p));
  }

  void main() {
    vec3 p = vPlace;
    vec3 px = dFdx(p), py = dFdy(p);
    float tx = dFdx(vTop), ty = dFdy(vTop);
    float h = height(p, vTop);
    vec2 size = max(vec2(length(px), length(py)), 1e-6);
    vec2 slope = -vec2(height(p + px, vTop + tx) - h, height(p + py, vTop + ty) - h) / size;

    vec3 foam = vec3(0.77, 0.74, 0.66) * (0.96 + 0.08 * noise(p * 5.0));
    vec3 tint = vec3(0.012, 0.075, 0.098) * (0.85 + 0.35 * rough3(p * vec3(4.0, 8.0, 9.0)));
    vec3 hot = vec3(0.72, 0.1, 0.028);
    vec3 colour = foam;
    float x = p.x + 0.35 * abs(p.z) * abs(p.z) / 0.24;
    colour = mix(colour, hot, band(x, 0.45, 0.545));
    colour = mix(colour, hot, band(x, 0.557, 0.565));
    colour = mix(colour, tint, band(x, 0.425, 0.439));
    // The bottom's cloth laps over the rail, cut a little unevenly, under a line of paint.
    float lap = smoothstep(-0.02, 0.02, 0.6 + 0.03 * (noise(p * vec3(11.0, 0.0, 0.0)) - 0.5) - vTop);
    // A dark panel between the fins and the front foot, so the bottom still shows against the water.
    float panel = band(p.x + 0.9 * abs(p.z), -0.34, 0.24) * step(vTop, 0.3);
    colour = mix(colour, mix(foam * 0.93, tint, panel), lap);
    colour = mix(colour, tint, smoothstep(0.05, 0.03, abs(0.63 - vTop)));
    float along = 2.0 * p.x / lengthM;
    float wear = rough3(p * vec3(14.0, 40.0, 32.0));
    if (design == FISH) {
      // The tint pools in the cloth where it doubles back on the rail.
      float pooled = smoothstep(0.27, 0.42, vTop) * smoothstep(0.78, 0.55, vTop);
      colour = mix(vec3(0.54, 0.045, 0.008), vec3(0.99, 0.245, 0.022), wear + 0.13 * noise(p * 4.0));
      colour *= 1.0 - 0.63 * pooled;
      float chevron = p.x + 0.62 * abs(p.z);
      colour = mix(colour, foam, band(chevron, 0.41, 0.43) + band(chevron, 0.446, 0.451));
    }
    if (design == NEEDLE) {
      colour = mix(vec3(0.59, 0.70, 0.74), vec3(0.011, 0.023, 0.047), smoothstep(0.78, 0.745, vTop));
      colour = mix(colour, vec3(0.93, 0.054, 0.009), band(p.z, 0.037, 0.087));
    }
    // The stringer, with its grain.
    float wood = smoothstep(0.0024, 0.0017, abs(p.z));
    if (design != SHORT && vTop > 0.5) wood *= smoothstep(0.014, 0.019, abs(p.x - lengthM * 0.29));
    colour = mix(colour, mix(vec3(0.33, 0.18, 0.08), vec3(0.16, 0.075, 0.03), noise(vec3(p.x * 40.0, p.z * 2500.0, 0.0))), wood * (1.0 - 0.75 * lap));
    // A small mark under the glass, on the deck and on the bottom: a wave in a ring.
    vec2 m = vec2(p.z, p.x - 0.32) / 0.055;
    float ring = smoothstep(0.07, 0.04, abs(length(m) - 1.0));
    float sea = smoothstep(0.09, 0.05, abs(m.y + 0.12 - 0.28 * sin(m.x * 3.6))) + smoothstep(0.08, 0.04, abs(m.y + 0.42 - 0.18 * sin(m.x * 3.6 + 0.6)));
    colour = mix(colour, design == NEEDLE ? foam : tint, clamp(ring + sea * step(length(m), 0.95), 0.0, 1.0) * step(vTop, 0.05));

    if (design == DOOR) colour = softTop(p, along, lap, wear);
    if (design != SHORT) {
      // Cloth under the resin, fine gouges running down the board, and chips along the rails.
      float weave = sin(1990.0 * p.x) * sin(1870.0 * p.z);
      float scuff = smoothstep(0.77, 0.91, noise(vec3(p.x * 17.0, p.y * 140.0, (p.z - 0.06 * p.x) * 520.0)));
      float worn = scuff * (0.15 + 0.85 * smoothstep(0.68, 0.4, vTop));
      colour *= 0.96 + 0.086 * wear + 0.027 * weave;
      colour = mix(colour, foam, worn * (design == DOOR ? 0.75 : 0.038));
      float size = design == NEEDLE ? 0.024 : 0.035;
      vec2 label = vec2(p.z, p.x - lengthM * 0.29);
      if (design == DOOR) label.y -= 0.12;
      if (design == NEEDLE) label.x += 0.034;
      float ink = stamp(label / size);
      colour = mix(colour, vec3(0.011, 0.024, 0.037), ink * step(0.75, vTop) * (1.0 - 0.64 * worn));
    }
    float w = waxed(p, vTop), t = trodden(p) * w, lump = wax(p);
    float grime = rough3(p * 21.0);
    vec3 paste = mix(vec3(0.62, 0.59, 0.5), vec3(0.36, 0.33, 0.26), smoothstep(0.35, 0.75, grime + 0.35 * t));
    if (design == FISH) paste = mix(colour, paste, 0.63);
    colour = mix(colour, paste, w * (0.32 + 0.5 * lump) * (1.0 - 0.35 * t));
    float wet = max(drops(p, 0.012, 0.34), drops(p + 3.0, 0.006, 0.25)) * (1.0 - w);
    // Under 0.3 is glass with a clear coat, over 0.45 has none.
    float shine = mix(0.2 + 0.08 * rough3(p * 30.0), 0.62 - 0.2 * t, w);
    shine = mix(shine, 0.1, smoothstep(0.0, 0.0004, wet));
    // Salt and fine scratches dull the glass here and there.
    shine += 0.05 * (1.0 - w) * smoothstep(0.55, 0.8, noise(vec3(p.x * 6.0, 0.0, p.z * 210.0)));
    if (design == DOOR && vTop > 0.4) shine = 0.78 + 0.17 * wear;
    outLook = vec4(pow(max(colour, 0.0), vec3(1.0 / 2.2)), clamp(shine, 0.04, 1.0));
    outSlopes = vec4(clamp(slope, -1.0, 1.0), 0.0, 0.0) * 0.5 + 0.5;
  }`;
