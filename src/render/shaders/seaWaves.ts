import { WAVE_COUNT } from '../../sim/waves.ts';

/**
 * What one wave adds at a spot. The same sum as the physics, written for the graphics card. Plain numbers only, so
 * a test can run these very lines and compare them with the physics.
 */
export const WAVE_LINES = `
  float angle = kx * x + kz * z + phase;
  float c = cos(angle);
  float s = sin(angle);
  float k = sqrt(kx * kx + kz * kz) + 0.000001;
  height += size * c + 0.5 * k * size * size * (2.0 * c * c - 1.0);
  slope = -size * s * (1.0 + 2.0 * k * size * c);
  slopeX += kx * slope;
  slopeZ += kz * slope;
  movedX -= size * s * kx / k;
  movedZ -= size * s * kz / k;
`;

const sea = (name: string, waves: string) => `
uniform vec4 ${waves}[${WAVE_COUNT}];
/** The sea at a spot counted from seaCentre. Short waves melt away in the distance, where a pixel can't hold them. */
Sea ${name}(vec2 spot) {
  float x = spot.x;
  float z = spot.y;
  float far = length(spot);
  float height = 0.0;
  float slope = 0.0;
  float slopeX = 0.0;
  float slopeZ = 0.0;
  float movedX = 0.0;
  float movedZ = 0.0;
  for (int i = 0; i < ${WAVE_COUNT}; i++) {
    float kx = ${waves}[i].x;
    float kz = ${waves}[i].y;
    float phase = ${waves}[i].w;
    float reach = 80.0 / length(vec2(kx, kz) + 0.000001);
    float size = ${waves}[i].z * (1.0 - smoothstep(0.5 * reach, reach, far));
    ${WAVE_LINES}
  }
  return Sea(height, vec2(slopeX, slopeZ), vec2(movedX, movedZ));
}
`;

export const SEA_CODE = `
uniform vec2 seaCentre;
struct Sea { float height; vec2 slope; vec2 moved; };
${sea('seaAt', 'seaWaves')}`;
/** The same for the picture before. */
export const SEA_BEFORE = sea('seaBefore', 'seaWavesBefore');
