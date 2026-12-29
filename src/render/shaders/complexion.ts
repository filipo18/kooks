/** Colour, roughness and fine relief baked once in the resting face's coordinates. */
export const COMPLEXION = /* glsl */ `
  float freckles(vec2 p) {
    vec3 cell = vec3(floor(p), 2.0);
    vec2 centre = 0.26 + 0.48 * vec2(hash(cell), hash(cell + 1.7));
    float size = 0.1 + 0.22 * hash(cell + 3.2);
    return fade(0.12, 1.0, length(fract(p) - centre) / size) * smoothstep(0.45, 0.94, hash(cell + 9.0));
  }

  void complexion(vec3 p, vec3 d, float front, float ear, float socket, float lips, float dy,
                  inout vec3 colour, inout float shine, inout float height) {
    vec3 q = body(p);
    float cheek = fade(0.002, 0.047, length((d - vec3(0.014, -0.029, 0.013)) * vec3(0.65, 1.38, 1.0)));
    float nose = front * fade(0.0, 0.03, length(vec2(q.z, d.y + 0.034)));
    float brow = front * smoothstep(0.009, 0.034, d.y);
    float mottling = rough3(p * 91.0) - 0.5;
    float grain = noise(p * 750.0 + 1.7 * mottling) - 0.5;
    float sun = max(cheek, 0.83 * nose);
    float flush = max(cheek, max(ear, 0.26 * nose));
    colour *= 1.0 + vec3(0.079, -0.075, -0.041) * flush * (1.0 + 1.1 * mottling);
    colour *= 1.0 + vec3(0.015, 0.035, -0.044) * brow;
    if (rider == 1 || rider == 3) {
      float jaw = smoothstep(-0.124, -0.09, d.y) * smoothstep(-0.09, -0.03, d.x) * fade(-0.055, -0.021, d.y) * (1.0 - lips);
      colour *= 1.0 - vec3(0.12, 0.056, 0.015) * jaw;
    }
    colour *= 1.0 + (rider == 0 ? vec3(0.11, 0.1, 0.026) : vec3(-0.06, -0.08, -0.005)) * socket;
    vec2 at = vec2(p.z, d.y + 0.26 * d.x);
    float spots = freckles(at * 216.0) + 0.62 * freckles(at * 359.0 + 53.0);
    colour *= 1.0 - vec3(0.29, 0.46, 0.53) * sun * spots * (rider == 0 ? 1.0 : 0.6);
    if (rider == 3) colour *= 1.0 - 0.24 * max(sun, 0.6 * brow) * smoothstep(0.68, 0.91, noise(p * 315.0) + 0.3 * mottling);
    colour *= 1.0 + (0.17 * grain + 0.21 * mottling) * front;

    float hollow = max(nose, front * line(dy + 0.014, 0.011) * fade(0.012, 0.03, q.z));
    colour *= 1.0 - 0.28 * hollow * smoothstep(0.1, 0.82, -vOut.y);
    float furrow = noise(p * vec3(180.0, 94.0, 750.0)) - 0.5;
    vec3 lipTone = vec3(dot(colour, vec3(0.38, 0.48, 0.14))) * vec3(1.25, 0.83, 0.85);
    colour = mix(colour, lipTone, 0.19 * lips);
    colour *= 1.0 + lips * (0.49 * furrow - 0.12 * smoothstep(0.0, 0.005, dy));
    shine += front * (0.05 - 0.049 * sun + 0.16 * mottling + 0.19 * grain);
    shine = mix(shine, 0.46 + 0.31 * furrow + 0.08 * smoothstep(0.0, 0.005, dy), lips);

    // Folds follow the skin when the forehead, cheeks and lips move.
    float fold = d.y - 0.004 * cos(p.z * 54.0) + 0.0015 * mottling;
    float lines = line(fold - 0.032, 0.00087) + line(fold - 0.042, 0.00074) + line(fold - 0.051, 0.00064);
    lines *= brow * fade(0.009, 0.045, q.z) * (rider == 3 ? 0.75 : 0.31);
    float lidAt = p.y - lid.y + 21.0 * d.z * d.z - 0.09 * d.z;
    float lidWidth = fade(0.008, 0.016, abs(d.z)) * front;
    float lidCrease = line(lidAt - 0.0048, 0.0018) * lidWidth;
    colour *= 1.0 - 0.54 * line(lidAt, 0.00155) * lidWidth;
    float smile = q.z - 0.019 + 0.42 * (d.y + 0.042) + 0.001 * mottling;
    lines += 0.54 * line(smile, 0.0022) * line(d.y + 0.055, 0.024) * front;
    lines += (rider == 0 ? 0.31 : 0.55) * line(d.y + 0.013 - 15.0 * d.z * d.z, 0.0013) * socket;
    colour *= 1.0 - 0.21 * lines - 0.44 * lidCrease;
    height = front * (0.000105 * grain + 0.000095 * lips * furrow) - 0.00015 * lines - 0.00032 * lidCrease;
  }
`;
