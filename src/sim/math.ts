export type Vec3 = [number, number, number];
/** x, y, z, w */
export type Quat = [number, number, number, number];
/** Column-major: the body's x, y and z axes in world space. */
export type Mat3 = Float64Array;

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const DEG = Math.PI / 180;

export function smoothstep(lo: number, hi: number, v: number): number {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Moves `from` towards `to` by at most `maxChange`. */
export function approach(from: number, to: number, maxChange: number): number {
  return from + clamp(to - from, -maxChange, maxChange);
}

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = (a: Vec3) => Math.sqrt(dot(a, a));
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export function rotationMatrix(q: Quat, out: Mat3): Mat3 {
  const [x, y, z, w] = q;
  out[0] = 1 - 2 * (y * y + z * z);
  out[1] = 2 * (x * y + z * w);
  out[2] = 2 * (x * z - y * w);
  out[3] = 2 * (x * y - z * w);
  out[4] = 1 - 2 * (x * x + z * z);
  out[5] = 2 * (y * z + x * w);
  out[6] = 2 * (x * z + y * w);
  out[7] = 2 * (y * z - x * w);
  out[8] = 1 - 2 * (x * x + y * y);
  return out;
}

/** Turns `q` by the rotation vector `w * dt`, in world space. */
export function integrateRotation(q: Quat, w: Vec3, dt: number): void {
  const angle = length(w) * dt;
  const s = angle < 1e-9 ? dt / 2 : (Math.sin(angle / 2) / angle) * dt;
  const [ax, ay, az] = [w[0] * s, w[1] * s, w[2] * s];
  const aw = Math.cos(angle / 2);
  const [x, y, z, qw] = q;
  const nx = aw * x + ax * qw + ay * z - az * y;
  const ny = aw * y - ax * z + ay * qw + az * x;
  const nz = aw * z + ax * y - ay * x + az * qw;
  const nw = aw * qw - ax * x - ay * y - az * z;
  const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw);
  q[0] = nx * inv;
  q[1] = ny * inv;
  q[2] = nz * inv;
  q[3] = nw * inv;
}
