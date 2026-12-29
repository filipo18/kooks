import { COMMON } from './common.ts';
import { SKY_LOOKUP } from './sky.ts';

/**
 * Broken water as a cloud with a body: thick, lumpy foam on top of the sheet, the splash where the lip lands, and
 * mist off the top. Marched through at half size, stopping at whatever is already in the picture. The roof map (the
 * sheet seen from above) says where the foam is, so any wave table works. All lengths are in half wave heights.
 */
export const WHITEWATER = /* glsl */ `
precision highp sampler3D;
uniform vec3 eye;
uniform float time;
uniform float spindrift;
uniform vec2 shoulder;
uniform float veilReach;
uniform vec3 foamTint;
uniform vec4 waveAt;
/** half the wave's height, m */
uniform float unit;
uniform float crestAt;
/** How much of it to clear away before a covered rider, and where the rider is. */
uniform float veil;
uniform vec3 veilAt;
/** top of the water, foam, how flat it is, splash height */
uniform sampler2D roofMap;
/** the back and the front of the roof map, and how far it reaches along the wave from the break */
uniform vec4 roofSpan;
uniform sampler3D heapTile;
uniform sampler2D foamTile;
uniform sampler2D depthMap;
uniform mat4 unproject;
/** Where the lip throws, where it lands, and where the tube has shut, from the break. */
uniform vec3 turns;
/** How wide one pixel of this pass is, as an angle. */
uniform float pixelAngle;
/** Changes with every picture, so the noise of one is evened out by the next. */
uniform float turn;
in vec2 vUv;
layout(location = 0) out vec4 outColour;
layout(location = 1) out vec4 outFar;
${COMMON}
${SKY_LOOKUP}
const vec3 LOWEST = vec3(-9.0, -0.25, -40.0);
const vec3 HIGHEST = vec3(6.8, 3.9, 6.0);

vec4 roofAt(vec3 p) {
  return textureLod(roofMap, vec2((p.x - roofSpan.x) / (roofSpan.y - roofSpan.x), (p.z - roofSpan.z) / (roofSpan.w - roofSpan.z)), 0.0);
}
/** Follow the front down and out towards the flat. The outer strands fan out near the foot. */
vec3 inFoam(vec3 p) {
  float along = p.z * waveAt.z + waveAt.y / unit;
  return vec3(p.x + p.y * 0.92, p.y + time * 0.94, along + 0.14 * p.y * (p.x - 1.7));
}
/** Foam per metre here, how far under the lumpy top this is, and 0 down in a crease to 1 out on a lump. Distant shadows leave out the small lumps. */
vec3 foamHere(vec3 p, bool fine, float grainy) {
  vec4 roof = roofAt(p);
  // Counted straight out from the surface, not straight up.
  float over = (p.y - roof.x) * roof.z;
  // The splash stands on the flat, not on the lip above it.
  float clear = p.y - roof.w * 1.9;
  if (roof.y > 0.02) clear = min(clear, over - 0.62 * roof.y);
  if (clear > 0.02 || p.y < -0.2) return vec3(0.0, -max(clear, 0.05), 0.0);
  if (over < -0.6 && roof.w < 0.02) return vec3(0.0, -0.05, 0.0);
  vec3 q = inFoam(p);
  vec4 big = textureLod(heapTile, vec3(q.x - 0.63 * p.y, q.y, q.z) * vec3(0.61, 0.59, 0.74), 0.0);
  float lump = 1.25 * (big.b - 0.32) + 0.65 * (big.r - 0.44);
  // Bend narrow ropes around the larger surges. The last shred is small across the flow and long down it.
  q.xz += 0.29 * (big.ba - 0.5);
  vec4 ropes = fine ? textureLod(heapTile, q * vec3(1.53, 0.60, 3.4), 0.0) : vec4(0.5);
  float small = 0.55 * ropes.r + 0.45 * ropes.a;
  float tiny = 0.45;
  if (fine && grainy > 0.0) tiny = mix(0.45, textureLod(heapTile, q * vec3(3.9, 2.6, 5.3) + ropes.b * 0.31, 0.0).g, grainy);
  float rise = (0.38 * lump + (small - 0.45) * 0.68 + (tiny - 0.45) * 0.21) * roof.y;
  float body = (rise - over) * (1.0 - smoothstep(0.4, 0.6, -over));
  float dense = smoothstep(0.0, 0.03, body) * smoothstep(0.22, 0.83, roof.y + 0.25 * (big.a - 0.5)) * 76.0;
  // The splash is torn, with air in it: thick at the foot, threads at the top.
  if (roof.w > 0.02) {
    // Each bit of it jumps to its own height.
    float plume = textureLod(heapTile, vec3((p.x - 0.31 * p.y) * 0.38, time * 0.23, q.z * 0.47), 0.0).a;
    float jumped = roof.w * clamp(0.89 + 3.3 * (plume - 0.5), 0.26, 1.75);
    float share = max(p.y, 0.0) / (jumped + 0.02);
    float torn = lump * 0.48 + (small - 0.45) * 2.3 + (tiny - 0.4) * 0.84 + 0.56 - share;
    torn *= smoothstep(0.05, 0.32, roof.w + 0.42 * (big.a - 0.5));
    dense = max(dense, smoothstep(0.0, 0.25, torn) * mix(38.0, 6.0, sat(share)));
    body = max(body, torn * 0.3);
  }
  return vec3(dense, body, clamp(0.38 + 0.52 * lump + 2.6 * (small - 0.45) + 1.3 * (tiny - 0.45), 0.0, 1.0));
}
/** 0 in clear air to 1 well inside. Soft, because a hard edge here would speckle every shadow. */
float deepIn(float body) { return smoothstep(-0.04, 0.22, body); }
/** Mist blown back off the top of the lip by wind from the land. */
float mistHere(vec3 p) {
  float along = smoothstep(2.5 + spindrift, 0.0, p.z - turns.x) * smoothstep(-9.0, 0.0, p.z - turns.y);
  // And the fog a tube blows out as it shuts.
  float fog = 0.0;
  if (p.z < turns.y + 1.6 && p.z > turns.z - 2.0 && p.y < 1.9) {
    vec2 off = (p.xy - vec2(0.55, 0.75)) / vec2(1.15, 0.85);
    fog = (1.0 - smoothstep(0.1, 1.2, dot(off, off))) * smoothstep(turns.y + 1.6, turns.z, p.z);
    fog *= 1.6 * smoothstep(0.32, 0.62, textureLod(heapTile, vec3(p.x + crestAt / unit, p.y, p.z * waveAt.z + waveAt.y / unit - time * 4.0) * 0.8, 0.0).b);
  }
  if (along <= 0.0) return fog;
  float back = -(p.x - 0.4);
  if (back < 0.0) return fog;
  float base = 1.96 - 0.02 * back * back;
  float up = (p.y - base) / (0.10 + (0.13 + 0.04 * spindrift) * back);
  if (abs(up - 0.7) > 1.6) return fog;
  vec3 q = vec3(p.x + crestAt / unit + time * (1.0 + 2.0 * spindrift), p.y, p.z * waveAt.z + waveAt.y / unit);
  float shred = textureLod(heapTile, q * vec3(0.10, 0.45, 0.30), 0.0).b * 0.6 + textureLod(heapTile, q * vec3(0.4, 1.3, 1.1), 0.0).a * 0.4;
  return fog + along * exp(-back * 0.42) * exp(-(up - 0.7) * (up - 0.7) * 2.2) * smoothstep(0.42, 0.72, shred) * 1.5 * spindrift;
}
void main() {
  float depth = texture(depthMap, vUv).r;
  vec4 far = unproject * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec3 stop = far.xyz / far.w;
  vec3 way = stop - eye;
  float reach = length(way);
  way /= reach;
  // From here on everything is counted from the crest and the break, with z running along the wave.
  vec3 turned = vec3(1.0, 1.0, waveAt.z);
  float toSun = dot(way, sun);
  vec3 from = (eye - vec3(waveAt.x, 0.0, waveAt.y)) * turned / unit;
  reach /= unit;
  vec3 rider = (veilAt - eye) * turned / unit;
  float gap = length(rider);
  way *= turned;
  vec3 sunWay = sun * turned;
  vec3 a = (LOWEST - from) / way, b = (HIGHEST - from) / way;
  vec3 low = min(a, b), high = max(a, b);
  float t = max(max(low.x, low.y), max(low.z, 0.05));
  float end = min(min(high.x, high.y), min(high.z, reach));
  outFar = vec4(1000.0);
  // Beyond the breaking lip, the storm strips a thin sheet of spray off the unbroken shoulder.
  // Three slices behind the crest keep it out of the expensive foam march.
  float spray = 0.0;
  float sprayAt = 0.0;
  if (spindrift > 1.0 && way.x < -0.02) {
    for (int i = 0; i < 3; i++) {
      float back = 0.14 + 0.49 * float(i);
      float at = (-back - from.x) / way.x;
      if (at >= reach || at <= 0.0) continue;
      vec3 p = from + way * at;
      float rise = p.y - mix(shoulder.x, shoulder.y, (p.z - 4.0) / 16.0);
      if (rise < -0.1 || rise > 0.94 || p.z < 1.0 || p.z > 26.0) continue;
      vec3 q = vec3(p.z * waveAt.z + waveAt.y / unit, rise - time * 0.8, p.x + 2.4 * time);
      float torn = textureLod(heapTile, q * vec3(0.38, 0.83, 0.27), 0.0).b;
      torn += 0.42 * textureLod(heapTile, q * vec3(2.4, 3.2, 0.74), 0.0).a;
      float amount = smoothstep(1.0, 5.0, p.z) * smoothstep(26.0, 12.0, p.z) * smoothstep(0.55, 1.0, torn);
      amount *= 0.29 * exp(-max(0.0, rise) * 5.5) * smoothstep(0.9, 0.5, rise);
      spray += amount;
      sprayAt += amount * at;
    }
  }
  if (t >= end && spray == 0.0) { outColour = vec4(0.0, 0.0, 0.0, 1.0); return; }

  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + turn);
  float mistGlow = phase(toSun, 0.72) + 0.12;
  if (spindrift > 1.0) mistGlow = min(0.21, mistGlow * 0.68);
  // Lit from the front it would burn out, as it does in photographs exposed for the water.
  float whiteness = mix(0.15, 0.20, smoothstep(-0.6, 0.3, toSun));
  vec3 light = vec3(0.0);
  float left = 1.0, shade = 0.0, sumFar = 0.0;
  // In the barrel the mist fills the screen. Take longer steps as the lip closes over the rider.
  float stride = 1.0 + 0.74 * smoothstep(0.0, 3.0, (waveAt.y - veilAt.z) * waveAt.z / unit);
  t += grain * 0.05;
  for (int i = 0; i < 72; i++) {
    if (t > end || left < 0.02) break;
    vec3 p = from + way * t;
    // Lumps smaller than a pixel would only sparkle.
    float grainy = 1.0 - smoothstep(0.006, 0.018, pixelAngle * t);
    vec3 foam = foamHere(p, true, grainy);
    float mist = mistHere(p);
    if (veil > 0.0) {
      float along = dot(p - from, rider) / gap;
      float seen = 1.0 - veil * (1.0 - smoothstep(1.0, 2.1, length(p - from - rider * (along / gap)) * unit)) * (1.0 - smoothstep(-0.6, 0.3, along - gap - veilReach));
      foam.x *= seen * seen;
      mist *= seen;
    }
    // Long steps through clear air, short ones near and inside the foam.
    float step = clamp(foam.x > 0.0 ? 0.035 : abs(foam.y) * 0.55, 0.035 + pixelAngle * t, 0.30 + 0.01 * t);
    if (mist > 0.0) step = min(step, 0.16);
    step *= stride;
    if (foam.x > 0.01) {
      // How much foam lies between here and the sun. Deep inside it hardly shows, so the last answer will do.
      if (left > 0.6) {
        shade = deepIn(foamHere(p + sunWay * 0.05, true, grainy).y) * 2.5;
        shade += deepIn(foamHere(p + sunWay * 0.14, true, 0.0).y) * 6.0;
        shade += deepIn(foamHere(p + sunWay * 0.38, false, 0.0).y) * 14.0;
      }
      // Light that has bounced around inside comes through long after the straight beam is gone.
      vec3 direct = sunlight * (0.80 * exp(-shade * 0.7) + 0.16 * exp(-shade * 0.06) + 0.04);
      float edge = exp(-max(foam.y, 0.0) * 7.0);
      vec3 colour = direct * (whiteness + 0.24 * edge * phase(toSun, 0.5) * 4.0) + skylight(vec3(0.0, 1.0, 0.0)) * vec3(1.0, 0.94, 0.82) * (0.06 + 0.24 * edge) + sunlight * vec3(0.018, 0.026, 0.022);
      // Less light finds its way into the creases. In the shade that is all there is to see of the lumps.
      colour *= mix(vec3(0.11, 0.18, 0.22), vec3(1.42), foam.z);
      // Deep in the cracks light has gone through water too.
      colour *= mix(vec3(0.84, 0.95, 0.96), vec3(1.0), edge);
      // Long wet gaps between rafts of bubbles stay dark even when the sun catches the spray.
      vec3 flow = inFoam(p);
      vec4 froth = textureLod(foamTile, flow.zy * vec2(0.84, 0.44) + flow.x * vec2(0.075, -0.13), max(0.0, log2(pixelAngle * t * 490.0)));
      float net = smoothstep(0.44, 0.94, froth.r + 0.41 * (froth.g - 0.65));
      colour *= mix(vec3(0.38, 0.46, 0.54), vec3(1.46), net);
      float gone = 1.0 - exp(-foam.x * step);
      light += left * gone * colour;
      sumFar += left * gone * t;
      left *= 1.0 - gone;
    }
    if (mist > 0.0) {
      float gone = 1.0 - exp(-mist * step);
      sumFar += left * gone * t;
      light += left * gone * (sunlight * mistGlow * 0.9 + skylight(vec3(0.0, 1.0, 0.0)) / PI);
      left *= 1.0 - gone;
    }
    t += step;
  }
  light += left * spray * sunlight * 0.16;
  sumFar += left * sprayAt;
  left *= 1.0 - spray;
  outColour = vec4(light * foamTint, left);
  if (left < 0.999) outFar = vec4(sumFar / (1.0 - left) * unit);
}
`;
