import { COMMON } from './common.ts';
import { FOAM } from './foam.ts';
import { OPTICS } from './optics.ts';
import { RIPPLES } from './ripples.ts';
import { SKY_LOOKUP } from './sky.ts';

/** Puts the pieces together for one pixel of water. */
export const WATER_FRAGMENT = /* glsl */ `
uniform vec3 eye;
uniform float time;
uniform vec3 turns;
uniform vec2 lipAt;
${COMMON}
${SKY_LOOKUP}
uniform sampler2D foamTile;
${RIPPLES}
${FOAM}
${OPTICS}
centroid in vec3 vWorld;
centroid in vec3 vOut;
centroid in vec3 vUpFlow;
centroid in vec4 vLight;
centroid in vec4 vWater;
centroid in vec4 vPlace;
out vec4 outColour;

void main() {
  vec3 toEye = eye - vWorld;
  float far = length(toEye);
  toEye /= far;
  vec3 plain = normalize(vOut);
  vec3 alongZ = vec3(0.0, 0.0, 1.0);
  vec3 upFlow = normalize(vUpFlow);
  float ahead = vPlace.x, s = vPlace.y;
  float steep = smoothstep(0.05, 0.55, 1.0 - plain.y) * step(-6.0, ahead);
  float crossed = max(0.0, vLight.x);
  float open = sat(vLight.y);

  // The face is never quite even: slow swellings along it bend its reflections.
  vec4 r = ripples(vWater.xy, steep, far);
  vec3 n = normalize(plain - alongZ * r.x - upFlow * r.y);
  // A ripple can't turn its back to the eye and still be seen.
  float facing = dot(n, toEye);
  n = normalize(n + toEye * 0.5 * (sqrt(facing * facing + 0.012) - facing));
  float rough = 0.0006 + r.z;
  float cosine = sat(dot(n, toEye));

  // Light in the water: sun that has come through the wave, and sky.
  vec3 sunHere = sunlight * exp(-(absorb + scatter * 0.25) * crossed);
  vec3 skyHere = skylight(plain) * open;
  float bodyMilk = 0.0;
  float shut = 0.0;
  float whole = 1.0;
  Foam foam = Foam(0.0, 0.0, 0.0, 0.0, 1.0, vec2(0.0));
  #ifdef SURFACE_FOAM
  // Where the tube shuts there is nothing but foam inside.
  shut = smoothstep(0.95, 0.6, open) * smoothstep(turns.z + 2.5, turns.z + 0.8, s);
  foam = foamAt(vWater.xy, max(vWater.z, shut), steep, ahead, s, far);
  // The edge of the lip is torn into fingers and holes, thinner towards the tip.
  float edge = 1.0 - smoothstep(2.0, 15.0, abs(vPlace.z - lipAt.x));
  float thrown = smoothstep(turns.x, turns.x - 0.8, s) * smoothstep(turns.z - 1.0, turns.y - 0.5, s);
  whole = smoothstep(-0.10, 0.10, foam.net + 0.12 - 0.95 * edge * thrown);
  bodyMilk = foam.milk;
  #endif
  // Light also spreads sideways in water, so no shadow on it is black.
  vec3 lightIn = (sunHere + 0.12 * sunlight) * max(0.25, sun.y) + skyHere;
  vec3 deepColour = deepLight(lightIn, bodyMilk);

  vec3 into = refract(-toEye, n, 0.75);
  float deep = min(vWater.w, 3.0) / max(0.22, -dot(into, plain));
  vec3 body = deepColour * (1.0 - exp(-2.0 * deep * (absorb + 0.4)));
  #ifdef GLOW
  body += glowLight(into, crossed, deep, bodyMilk);
  #endif
  body *= clamp(1.0 + 1.1 * r.w, 0.75, 1.4);
  // The lip is thin enough to see through: sky behind it from inside, the dark tube behind it from outside.
  vec3 tube = deepColour * 0.7 + vec3(0.004, 0.012, 0.012);
  float skyBehind = smoothstep(0.35, -0.2, plain.y) * smoothstep(-0.25, 0.05, -toEye.y + 0.1);
  vec3 behind = mix(tube, sky(normalize(-toEye + 0.15 * (into + toEye)), 3.0), skyBehind);
  body += behind * exp(-deep * (absorb * 1.5 + 1.6)) * 0.9;

  // Mirror image: sky where the way is open, and the wave itself where it isn't.
  float shine = fresnel(cosine, rough);
  vec3 away = reflect(-toEye, n);
  away = normalize(away + plain * max(0.0, 0.02 - dot(away, plain)));
  vec3 mirrored;
  #ifdef REFLECTIONS
  // There are always ripples too small to draw, so no cloud is mirrored sharply.
  float level = 0.5 * log2(1.0 + rough * 900.0) + 2.8;
  mirrored = sky(normalize(vec3(away.x, sqrt(away.y * away.y + 0.004), away.z)), level + 1.5 * smoothstep(0.35, 0.0, abs(away.y)));
  // A ray sent down by a ripple meets another ripple, and mostly goes up from there.
  float up = sqrt(away.y * away.y + 0.004);
  // Rays that run along the wave cross it slowly, so they count as steeper than they are.
  float angle = atan(up + 0.18 * abs(away.z), away.x);
  float soft = 0.10 + 1.6 * sqrt(rough) + 0.25 * abs(away.z);
  float clear = max(smoothstep(0.06, 0.02, vLight.z), smoothstep(vLight.z - soft, vLight.z + soft, angle)) * (1.0 - smoothstep(vLight.w - soft, vLight.w + soft, angle));
  clear *= mix(1.0, smoothstep(-0.05, 0.05, away.y), smoothstep(0.75, 0.45, open));
  clear = mix(clear, 1.0, smoothstep(0.93, 0.98, open));
  vec3 wall = mix(deepColour * 0.9, glowSize * sunlight * vec3(0.004, 0.030, 0.026), sat(away.y * 1.4 + 0.1));
  wall = mix(wall, vec3(0.42, 0.46, 0.48), smoothstep(turns.y + 1.0, turns.z, s + away.z * 2.0) * smoothstep(0.0, 1.0, ahead));
  mirrored = mix(wall, mirrored, clear);
  #else
  mirrored = skylight(n) / PI;
  #endif
  vec3 colour = mix(body, mirrored, shine);

  #ifdef GLITTER
  colour += sunHere * step(crossed, 3.0) * min(60.0, glitter(n, toEye, sun, rough + 0.0009, shine));
  #endif

  #ifdef SURFACE_FOAM
  vec3 frothOut = normalize(plain - alongZ * (foam.slope.x + r.x * 0.5) - upFlow * (foam.slope.y + r.y * 0.5));
  // Thin foam on glowing water glows with it.
  vec3 frothSun = mix(sunHere, vec3(dot(sunHere, vec3(0.33))), 0.5);
  vec3 froth = foamLight(frothOut, toEye, frothSun, open, foam.thick) * foam.tone + body * 0.55 * (1.0 - shut);
  colour = mix(colour, froth, foam.cover * (0.72 + 0.28 * foam.thick));
  #endif
  if (whole < 0.5) discard;
  outColour = vec4(clamp(haze(colour, -toEye, far), 0.0, 60.0), 1.0);
}
`;
