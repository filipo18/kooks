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
  ${BUMPS}

  // Wax goes from the front foot back to the pad, thinner towards its edges.
  float waxed(vec3 p, float top) {
    float edge = 0.03 * (noise(p * 14.0) - 0.5) + 0.02 * (noise(p * 45.0) - 0.5);
    float at = smoothstep(-0.47, -0.42, p.x + edge) * smoothstep(0.42, 0.34, p.x + edge) * smoothstep(0.86, 0.78, (abs(p.z) + edge) / max(vHalf, 0.01));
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
    float w = waxed(p, top), t = trodden(p) * w;
    float h = w * (0.0011 * wax(p) * (1.0 - 0.75 * t) + 0.0005 * rough3(p * 160.0));
    // Glass is never quite flat, and heels leave dents.
    h += 0.0006 * noise(p * vec3(9.0, 9.0, 16.0)) - 0.0011 * smoothstep(0.7, 0.85, top) * smoothstep(0.62, 0.8, noise(p * vec3(17.0, 1.0, 17.0) + 2.0));
    h += 0.5 * (1.0 - w) * drops(p, 0.012, 0.34) + 0.35 * (1.0 - w) * drops(p + 3.0, 0.006, 0.25);
    return h;
  }

  float band(float x, float a, float b) { return smoothstep(-0.0007, 0.0007, x - a) * smoothstep(-0.0007, 0.0007, b - x); }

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
    // The stringer, with its grain.
    float wood = smoothstep(0.0024, 0.0017, abs(p.z));
    colour = mix(colour, mix(vec3(0.33, 0.18, 0.08), vec3(0.16, 0.075, 0.03), noise(vec3(p.x * 40.0, p.z * 2500.0, 0.0))), wood * (1.0 - 0.75 * lap));
    // A small mark under the glass, on the deck and on the bottom: a wave in a ring.
    vec2 m = vec2(p.z, p.x - 0.32) / 0.055;
    float ring = smoothstep(0.07, 0.04, abs(length(m) - 1.0));
    float sea = smoothstep(0.09, 0.05, abs(m.y + 0.12 - 0.28 * sin(m.x * 3.6))) + smoothstep(0.08, 0.04, abs(m.y + 0.42 - 0.18 * sin(m.x * 3.6 + 0.6)));
    colour = mix(colour, tint, clamp(ring + sea * step(length(m), 0.95), 0.0, 1.0) * step(vTop, 0.05));

    float w = waxed(p, vTop), t = trodden(p) * w, lump = wax(p);
    float grime = rough3(p * 21.0);
    vec3 paste = mix(vec3(0.62, 0.59, 0.5), vec3(0.36, 0.33, 0.26), smoothstep(0.35, 0.75, grime + 0.35 * t));
    colour = mix(colour, paste, w * (0.32 + 0.5 * lump) * (1.0 - 0.35 * t));
    float wet = max(drops(p, 0.012, 0.34), drops(p + 3.0, 0.006, 0.25)) * (1.0 - w);
    // Under 0.3 is glass with a clear coat, over 0.45 has none.
    float shine = mix(0.2 + 0.08 * rough3(p * 30.0), 0.62 - 0.2 * t, w);
    shine = mix(shine, 0.1, smoothstep(0.0, 0.0004, wet));
    // Salt and fine scratches dull the glass here and there.
    shine += 0.05 * (1.0 - w) * smoothstep(0.55, 0.8, noise(vec3(p.x * 6.0, 0.0, p.z * 210.0)));
    outLook = vec4(pow(max(colour, 0.0), vec3(1.0 / 2.2)), clamp(shine, 0.04, 1.0));
    outSlopes = vec4(clamp(slope, -1.0, 1.0), 0.0, 0.0) * 0.5 + 0.5;
  }`;
