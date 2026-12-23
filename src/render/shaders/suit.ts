/** Draws the body's picture: each point of the body lands where its picture has it, and carries where it is on the standing body. */
export const SUIT_VERTEX = /* glsl */ `
  in vec2 kind;
  out vec3 vPlace;
  out vec3 vOut;
  out float vInside;
  out float vEye;
  out vec2 vAt;
  void main() {
    vPlace = position;
    vOut = normal;
    // How far inside the suit, m.
    vInside = kind.x / 2000.0;
    vEye = kind.y;
    vAt = uv;
    gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
  }`;

const NOISE = /* glsl */ `
  float hash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float rough3(vec3 p) { return 0.5 * noise(p) + 0.3 * noise(p * 2.1 + 7.0) + 0.2 * noise(p * 4.3 + 3.0); }`;

/**
 * The suit, the skin and the eyes. The body stands with its arms a little out, facing x, y up. Heights are in metres, and
 * become slopes at the end. Both sides are alike, so z is always taken as positive.
 */
export const SUIT_FRAGMENT = /* glsl */ `
  precision highp float;
  in vec3 vPlace;
  in vec3 vOut;
  in float vInside;
  in float vEye;
  in vec2 vAt;
  layout(location = 0) out vec4 outLook;
  layout(location = 1) out vec4 outSlopes;
  uniform vec3 shoulder, elbow, hand, hip, knee, foot, toes, head, neck, eye;
  uniform vec3 tips[5];
  uniform vec3 middleOfEye;
  ${NOISE}

  vec3 body(vec3 p) { return vec3(p.xy, abs(p.z)); }
  float along(vec3 p, vec3 a, vec3 b) { vec3 d = b - a; return dot(p - a, d) / dot(d, d); }
  float sleeve(vec3 q) { return q.z - (0.075 + max(0.0, 1.5 - q.y) * 0.5); }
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
      if (q.y < 1.02 && q.y > 0.62) SEAM((q.x - 0.035 - 0.12 * (q.y - 0.8)) * step(hip.z - 0.02, q.z) + step(q.z, hip.z - 0.02), q.y)
      // Round the thigh above the knee pad and the calf below it.
      SEAM(q.y - knee.y - 0.115 - 0.25 * q.x, q.z * 1.4 + q.x)
      SEAM(q.y - knee.y + 0.12 - 0.2 * q.x, q.z * 1.4 + q.x)
      if (q.y < knee.y - 0.1) SEAM(q.x + 0.018, q.y)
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

  // Which panel: x is the coloured sleeves, y is smooth rubber, z is the knee pads.
  vec3 panel(vec3 q) {
    float arm = sleeve(q);
    float colour = smoothstep(-0.0008, 0.0008, arm) * smoothstep(-0.001, 0.001, 0.62 - along(q, shoulder, elbow));
    float low = 1.0 - smoothstep(-0.001, 0.001, abs(q.y - knee.y - 0.0025 - 0.225 * q.x) - 0.1175);
    float smoothed = step(arm, 0.0) * step(1.075 + 0.5 * q.z * q.z + 0.1 * q.x, q.y) * step(q.y, 1.4);
    return vec3(colour, smoothed, low * smoothstep(-0.03, 0.0, q.x - 0.01));
  }

  float drops(vec3 p, float size, float many) {
    vec3 g = p / size;
    vec3 i = floor(g);
    float best = 0.0;
    for (int n = 0; n < 8; n++) {
      vec3 c = i + vec3(n & 1, (n >> 1) & 1, (n >> 2) & 1);
      float r = hash(c + 3.7);
      if (r > many) continue;
      vec3 at = c + 0.5 * (vec3(hash(c), hash(c + 11.0), hash(c + 23.0)) - 0.5);
      float wide = 0.12 + 0.2 * hash(c + 5.0) * hash(c + 9.0);
      best = max(best, max(0.0, 1.0 - dot(g - at, g - at) / (wide * wide)) * wide);
    }
    return best * size;
  }

  float height(vec3 p, float inside) {
    vec3 q = body(p);
    float h = 0.0;
    float wet = drops(p, 0.011, 0.3);
    if (inside > 0.0) {
      vec2 s = seam(q);
      // A flat, stitched seam: two rows of thread over a shallow ridge.
      float ridge = smoothstep(0.0052, 0.0035, s.x);
      float thread = line(s.x - 0.0024, 0.0011) * (0.55 + 0.45 * sin(s.y * 2100.0));
      h += 0.0005 * ridge + 0.00045 * thread - 0.0007 * line(s.x, 0.0009);
      // The edge is folded back and stitched.
      h += 0.0009 * smoothstep(0.0, 0.0025, inside) - 0.0006 * line(inside - 0.02, 0.0014);
      vec3 k = panel(q);
      // Knee pads have ribs, the smooth rubber fine lines.
      h += k.z * 0.0008 * smoothstep(0.35, 0.65, 0.5 + 0.5 * sin((q.y - 1.4 * abs(q.z - knee.z)) * 420.0)) * smoothstep(0.004, 0.01, s.x);
      h += 0.00012 * k.y * sin(q.y * 1900.0);
      h += 0.0022 * (rough3(p * vec3(24.0, 30.0, 24.0)) - 0.5) * (1.0 - 0.5 * k.y);
    } else {
      h += 0.0006 * (rough3(p * 260.0) - 0.5);
      // Knuckles and the backs of the hands.
      float skin = smoothstep(0.35, 0.5, along(q, elbow, hand) - 0.5);
      h += 0.0012 * skin * (noise(p * vec3(150.0, 90.0, 150.0)) - 0.5);
      wet *= 0.7;
    }
    return h + 0.4 * wet;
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
      bent = mix(1.0, smoothstep(-0.03, 0.03, across.x), smoothstep(0.07, 0.0, abs(run - 0.26)));
    } else {
      run = q.y;
      across = q - vec3(0.0, q.y, q.y < 0.95 ? mix(knee.z, hip.z, smoothstep(0.53, 0.95, q.y)) : 0.0);
      float back = smoothstep(0.02, -0.03, q.x);
      bent = mix(mix(1.0, back, smoothstep(0.16, 0.05, abs(q.y - knee.y))), 1.0 - 0.6 * back, smoothstep(0.75, 0.95, q.y));
    }
    float turn = atan(across.x, across.z + 0.001);
    vec3 w = vec3(cos(turn), sin(turn), 0.0) * 1.3;
    float bump = 0.035 * (noise(vec3(w.xy * 1.6, run * 9.0)) - 0.5);
    float lines = noise(vec3(w.xy * 1.1 + 4.0, (run + bump) * 62.0));
    float fine = noise(vec3(w.xy * 2.0 + 9.0, (run - bump) * 130.0));
    return bent * (0.0052 * smoothstep(0.25, 0.85, lines) + 0.0016 * fine);
  }

  void main() {
    if (vEye > 0.5) {
      float far = distance(vAt, middleOfEye.xy) / middleOfEye.z * 180.0;
      float turn = atan(vAt.y - middleOfEye.y, vAt.x - middleOfEye.x);
      vec3 white = mix(vec3(0.74, 0.68, 0.62), vec3(0.62, 0.36, 0.3), smoothstep(35.0, 70.0, far));
      vec3 iris = mix(vec3(0.16, 0.1, 0.05), vec3(0.06, 0.035, 0.02), noise(vec3(turn * 6.0, far * 0.1, 0.0))) * (0.6 + 0.5 * smoothstep(12.0, 24.0, far));
      vec3 colour = mix(mix(vec3(0.004), iris, smoothstep(9.0, 11.0, far)), white, smoothstep(26.0, 30.0, far));
      outLook = vec4(pow(colour, vec3(1.0 / 2.2)), 0.12);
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
    float wet = drops(p, 0.011, 0.3);
    float runs = rough3(p * vec3(26.0, 7.0, 26.0));
    if (inside > 0.0) {
      vec3 k = panel(q);
      vec2 s = seam(q);
      vec3 rubber = vec3(0.016, 0.019, 0.023);
      colour = mix(rubber, vec3(0.42, 0.085, 0.028), k.x);
      colour = mix(colour, vec3(0.011, 0.012, 0.014), max(k.y, k.z));
      colour *= 0.82 + 0.36 * rough3(p * 60.0);
      // Thread, tape at the edges, and the salt that dries on the shoulders.
      float thread = line(s.x - 0.0024, 0.0012) * (0.55 + 0.45 * sin(s.y * 2100.0));
      colour = mix(colour, mix(colour * 1.9 + 0.01, vec3(0.05, 0.055, 0.06), 0.5), thread * 0.8);
      colour *= 1.0 - 0.5 * line(s.x, 0.0014);
      colour = mix(colour, rubber * 0.8, smoothstep(0.0225, 0.0215, inside));
      shine = mix(0.5, 0.28, k.y) + 0.1 * k.z;
      shine = mix(shine, 0.3, smoothstep(0.022, 0.02, inside));
      shine -= 0.16 * smoothstep(0.42, 0.62, runs);
    } else {
      float face = smoothstep(-0.02, 0.05, q.y - head.y + 0.6 * (q.x - 0.06));
      vec3 base = vec3(0.42, 0.205, 0.115);
      float patches = rough3(p * 45.0);
      colour = base * (0.86 + 0.28 * patches);
      // Blood shows through on the cheeks, nose, ears, knuckles and toes.
      float nose = exp(-pow(distance(q, vec3(0.158, eye.y - 0.035, 0.0)) / 0.022, 2.0));
      float cheek = exp(-pow(distance(q, vec3(0.115, eye.y - 0.045, 0.048)) / 0.03, 2.0));
      float ear = smoothstep(0.066, 0.078, q.z) * step(head.y - 0.02, q.y);
      float tip = 0.0;
      for (int i = 0; i < 5; i++) tip = max(tip, exp(-pow(distance(q, tips[i]) / 0.018, 2.0)));
      float toe = exp(-pow(distance(q, toes + vec3(0.02, -0.01, 0.0)) / 0.045, 2.0));
      colour = mix(colour, colour * vec3(1.22, 0.8, 0.74), clamp(0.75 * nose + 0.6 * cheek + 0.6 * ear + 0.7 * tip + 0.5 * toe, 0.0, 1.0));
      // Palms and soles are paler.
      float sole = smoothstep(-0.4, -0.8, vOut.y) * step(q.y, 0.05);
      colour = mix(colour, vec3(0.5, 0.28, 0.19), 0.6 * sole);
      // Stubble, brows and lips.
      vec3 chin = q - vec3(0.12, eye.y - 0.09, 0.0);
      float beard = smoothstep(0.075, 0.045, length(chin * vec3(0.7, 0.85, 0.8))) * smoothstep(0.012, -0.012, q.y - eye.y + 0.052 - 0.25 * q.z);
      colour *= 1.0 - 0.38 * beard * (0.6 + 0.4 * noise(p * 900.0));
      vec3 brow = q - vec3(0.14, eye.y + 0.021 - 0.12 * pow(abs(q.z - 0.036), 1.0) * step(0.036, q.z), 0.036);
      float hair = smoothstep(0.0052, 0.0024, abs(brow.y)) * smoothstep(0.024, 0.016, abs(brow.z)) * step(0.06, q.x);
      colour = mix(colour, vec3(0.05, 0.026, 0.014), hair * (0.65 + 0.35 * noise(vec3(q.z * 900.0, q.y * 300.0, 1.0))));
      vec3 lip = q - vec3(0.15, eye.y - 0.0755, 0.0);
      float lips = smoothstep(1.0, 0.75, length(vec2(lip.y / 0.0085, lip.z / 0.025))) * step(0.11, q.x);
      colour = mix(colour, vec3(0.36, 0.125, 0.085), 0.7 * lips);
      float lash = smoothstep(0.0165, 0.0135, distance(q, eye + vec3(0.004, 0.0, 0.0)));
      colour *= 1.0 - 0.55 * lash;
      shine = 0.46 - 0.14 * smoothstep(0.4, 0.65, runs) - 0.06 * face + 0.08 * patches;
    }
    // A bead of water is smooth, and darkens what it sits on.
    float bead = smoothstep(0.0, 0.0004, wet);
    shine = mix(shine, 0.1, bead);
    colour *= 1.0 - 0.1 * bead;
    outLook = vec4(pow(max(colour, 0.0), vec3(1.0 / 2.2)), clamp(shine, 0.04, 1.0));
    outSlopes = vec4(clamp(slope, -1.0, 1.0), clamp(fold, -1.0, 1.0)) * 0.5 + 0.5;
  }`;

/** Grows a picture over its edges, so the empty parts next to them don't bleed in. */
export const GROW_EDGES = /* glsl */ `
  precision highp float;
  uniform sampler2D look, slopes;
  uniform int far;
  layout(location = 0) out vec4 outLook;
  layout(location = 1) out vec4 outSlopes;
  void main() {
    ivec2 at = ivec2(gl_FragCoord.xy), most = textureSize(look, 0) - 1;
    outLook = texelFetch(look, at, 0);
    outSlopes = texelFetch(slopes, at, 0);
    if (outLook.a > 0.0) return;
    vec4 a = vec4(0.0), b = vec4(0.0);
    float n = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      ivec2 to = clamp(at + ivec2(x, y) * far, ivec2(0), most);
      vec4 c = texelFetch(look, to, 0);
      if (c.a > 0.0) { a += c; b += texelFetch(slopes, to, 0); n++; }
    }
    if (n > 0.0) { outLook = a / n; outSlopes = b / n; }
  }`;
