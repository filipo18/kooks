import { REPEAT } from './surfTextures.ts';

/**
 * How the water of a surfed wave looks. All of it is laid out by vRest, the place the water had before the wave
 * reached it. So the pattern stays with the water, and is drawn up the face as the wave runs through it.
 */
export const WATER_VARYINGS = `
/** metres ahead of the crest, height, foam, and how close to a thrown lip */
varying vec4 vWave;
varying vec2 vRest;
/** along the wave, and metres along the sheet: for foam that rides with the wave */
varying vec2 vRoll;
varying vec3 vAcross;
/** how high a lump of whitewater stands, about 0 to 1 */
varying float vBoil;
varying vec3 vUpright;
`;

export const WATER_UNIFORMS = `
uniform sampler2D surfTile;
uniform sampler2D surfTrack;
uniform float waveTime;
uniform float waveHeight;
/** how much of the water before a covered rider to clear away, and where the rider is from the camera */
uniform float veil;
uniform vec3 veilAt;
`;

const tile = (at: string) => `texture2D(surfTile, ${at})`;

export const WATER_COLOUR = `
  float high = vWave.y / waveHeight;
  vec3 upright = normalize(vUpright);
  // 0 on the flat, 1 where the water stands upright or hangs over.
  float steep = clamp(1.0 - upright.y, 0.0, 1.0);
  float tilted = length(upright.xz);
  vec4 broad = ${tile('vRest / 25.6')};
  vec4 close = ${tile('vRest / 6.4 + 0.37')};
  vec4 tiny = ${tile('vRest * 0.46875 + 0.11')};
  vec4 marks = texture2D(surfTrack, vRest / ${REPEAT.toFixed(1)});
  float slick = marks.r * marks.r;

  // Deep and dark at the bottom, green and full of light near the top: height on the wave as colour.
  float thin = smoothstep(0.45, 1.0, high) * (0.35 + 0.65 * smoothstep(0.1, 0.6, steep));
  vec3 water = mix(vec3(0.006, 0.07, 0.105), vec3(0.012, 0.19, 0.215), smoothstep(0.02, 0.6, high));
  water = mix(water, vec3(0.07, 0.43, 0.36), thin);
  water *= 0.72 + 0.42 * broad.g + 0.3 * (close.g - 0.5);
  water *= 1.0 - 0.3 * slick;

  // Old foam in a loose net on the flat. On the face it is pulled into long lines that run up it.
  float wall = smoothstep(0.15, 0.6, tilted) * smoothstep(0.03, 0.2, high);
  float lines = ${tile(`vec2(vRest.x / ${REPEAT.toFixed(1)}, vRest.y / 6.4)`)}.r;
  float faint = ${tile(`vec2(vRest.x / 25.6 + 0.3, vRest.y / 3.2)`)}.r;
  float net = smoothstep(0.45, 1.1, broad.r * (0.35 + 1.1 * close.g) + 0.25 * tiny.r * broad.r) * 0.42;
  float white = mix(net, max(0.75 * smoothstep(0.3, 0.9, lines * (0.5 + broad.g)), 0.32 * smoothstep(0.35, 1.0, faint)), wall);
  // Too fine to draw far off, where it would only sparkle.
  float away = length(vViewPosition);
  white *= (1.0 - 0.95 * slick) * (1.0 - 0.8 * smoothstep(25.0, 110.0, away));
  float torn = 0.55 * close.g + 0.45 * tiny.g + 0.25 * tiny.r;
  white = max(white, 0.95 * smoothstep(0.98 - marks.g, 1.3 - marks.g, torn + 0.1 * marks.g));

  // Foam from the wave itself. It rolls with the wave instead of staying with the water.
  float foam = vWave.z;
  float body = 0.0;
  if (foam > 0.01) {
    vec2 roll = vec2(vRoll.x, vRoll.y - 2.2 * waveTime);
    vec4 lumps = ${tile('roll / 6.4')};
    vec4 crumbs = ${tile('roll * 0.46875 + 0.3')};
    body = 0.6 * lumps.g + 0.4 * crumbs.g;
    float cover = smoothstep(1.0 - foam, 1.35 - foam, 0.25 + 0.6 * body + 0.3 * crumbs.r + 0.25 * foam);
    white = max(white, cover);
    body = cover * clamp(1.5 * body + 1.5 * (vBoil - 0.5) - 0.1, 0.12, 1.3);
  }
  // A thrown lip breaks into threads.
  white = max(white, smoothstep(0.35, 1.0, vWave.w) * smoothstep(0.35, 0.8, lines * 0.8 + 0.5 * tiny.g));
  white = clamp(white, 0.0, 1.0);
  vec3 froth = vec3(0.8, 0.87, 0.88) * mix(1.0, 0.45 + 0.62 * body, step(0.001, body));
  diffuseColor.rgb = mix(water, froth, white);

  // A covered rider shows through the water between them and the camera.
  if (veil > 0.0) {
    vec3 eye = -vViewPosition;
    float far = length(veilAt);
    float at = dot(eye, veilAt) / far;
    float off = length(eye - veilAt * (at / far));
    float clear = veil * (1.0 - smoothstep(1.0, 2.1, off)) * (1.0 - smoothstep(far - 1.1, far - 0.6, at));
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (grain < 1.1 * clear) discard;
  }
`;

export const WATER_ROUGHNESS = `
  float roughnessFactor = mix(mix(0.36, 0.2, slick), 0.95, white);
`;

export const WATER_NORMAL = `
  {
    vec2 slope = (close.ba - 0.5) * 0.5 + (tiny.ba - 0.5) * 0.35 + (broad.ba - 0.5) * 0.3;
    // Ripples are too small to draw far away, where they would only flicker.
    slope *= (1.0 - 0.85 * slick) * (1.0 - 0.7 * white) / (1.0 + 0.03 * away);
    if (body > 0.0) slope += (${tile('vec2(vRoll.x, vRoll.y - 2.2 * waveTime) / 6.4')}.ab - 0.5) * 1.6;
    vec3 across = normalize((viewMatrix * vec4(vAcross, 0.0)).xyz) * faceDirection;
    vec3 along = cross(across, normal);
    normal = normalize(normal - across * slope.x - along * slope.y);
  }
`;

/** No glitter from the sun: it hides the lines that show how the water moves. The sky still shines on the water. */
export const WATER_SHINE = `
#include <lights_fragment_end>
  reflectedLight.directSpecular = vec3(0.0);
`;

export const WATER_GLOW = `
  // Light comes through the thin top of the wave.
  totalEmissiveRadiance += (1.0 - white) * thin * vec3(0.02, 0.2, 0.16) * (0.7 + 0.6 * broad.g);
  totalEmissiveRadiance += white * 0.1;
`;
