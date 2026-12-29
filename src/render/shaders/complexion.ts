/** Pigment and fine relief baked once, in the resting face's coordinates. */
export const COMPLEXION = /* glsl */ `
  void complexion(vec3 p, vec3 d, float front, float ear, float socket, float lips, float dy,
                  inout vec3 colour, inout float shine) {
    vec3 q = body(p);
    float cheek = fade(0.007, 0.042, length((d - vec3(0.014, -0.027, 0.014)) * vec3(0.76, 1.33, 1.0)));
    float nose = front * fade(0.006, 0.025, length(vec2(q.z, d.y + 0.034)));
    float brow = front * smoothstep(0.009, 0.034, d.y);
    float jaw = smoothstep(-0.124, -0.09, d.y) * smoothstep(-0.09, -0.03, d.x) * fade(-0.055, -0.021, d.y) * (1.0 - lips);
    float flush = max(cheek, max(ear, nose));
    float sun = max(cheek, max(nose, 0.54 * brow));
    float mottling = rough3(p * 91.0) - 0.5;
    float speckle = noise(p * 575.0 + 1.7 * mottling);
    float spots = smoothstep(0.65, 0.93, speckle + 0.39 * mottling);
    float strength = rider == 0 || rider == 3 ? 0.45 : 0.31;
    float marks = smoothstep(0.71, 0.87, noise(p * 310.0 + 0.57 * speckle) + 0.22 * mottling);
    spots += (rider == 3 ? 0.6 : 0.27) * marks;
    colour *= 1.0 + vec3(0.072, -0.103, -0.042) * flush * (1.0 + 1.65 * mottling);
    colour *= 1.0 + vec3(0.015, 0.035, -0.044) * brow - vec3(0.12, 0.056, 0.015) * jaw;
    colour *= 1.0 - vec3(0.06, 0.08, 0.005) * socket;
    colour *= 1.0 - vec3(0.71, 0.92, 1.0) * strength * sun * (spots + 0.61 * mottling);
    colour *= 1.0 + (0.12 * (speckle - 0.5) + 0.14 * mottling) * front;

    // The underside of the nose and the fold below the lower lip see little sky.
    float hollow = max(nose, front * line(dy + 0.014, 0.011) * fade(0.012, 0.03, q.z));
    colour *= 1.0 - 0.4 * hollow * smoothstep(0.1, 0.82, -vOut.y);
    float furrow = noise(p * vec3(180.0, 92.0, 660.0)) - 0.5;
    vec3 lipTone = vec3(dot(colour, vec3(0.38, 0.48, 0.14))) * vec3(1.25, 0.83, 0.85);
    colour = mix(colour, lipTone, 0.24 * lips);
    colour *= 1.0 + lips * (0.47 * furrow - 0.14 * smoothstep(0.0, 0.005, dy));
    shine += front * (0.058 - 0.064 * max(nose, cheek) + 0.16 * mottling + 0.16 * (speckle - 0.5));
    shine = mix(shine, 0.46 + 0.31 * furrow + 0.08 * smoothstep(0.0, 0.005, dy), lips);
  }
`;
