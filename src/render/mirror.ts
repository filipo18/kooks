import { HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, PerspectiveCamera, RGBAFormat, Vector3, Vector4, WebGLRenderTarget, type Scene, type Texture, type WebGLRenderer } from 'three';

const PIXELS = 320;
/** Everything this near the rider shows in the water, m. */
const ROUND = 1.7;

/**
 * The rider and the board as the water sees them. A flat piece of water by the board stands in for all of it: they are
 * drawn as seen by an eye under that piece, and the water looks along its own ripples into that picture.
 */
export class Mirror {
  /** From a place on the rider or the board to its spot in the picture. */
  readonly uniforms = { mirrorMap: { value: null as Texture | null }, mirrorAt: { value: new Matrix4() }, mirrored: { value: new Vector4() } };
  private readonly target = new WebGLRenderTarget(PIXELS, PIXELS, {
    type: HalfFloatType, format: RGBAFormat, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true,
  });
  private readonly eye = new PerspectiveCamera();

  constructor() {
    this.uniforms.mirrorMap.value = this.target.texture;
  }

  /** Nothing near the water to show. */
  empty(): void {
    this.uniforms.mirrored.value.w = 0;
  }

  /** rider is the middle of what to show. The water goes through `water` and faces `out`. */
  draw(renderer: WebGLRenderer, things: Scene, camera: PerspectiveCamera, rider: Vector3, water: Vector3, out: Vector3): void {
    const { eye, target, uniforms } = this;
    const high = camera.position.clone().sub(water).dot(out);
    const off = rider.clone().sub(water).dot(out);
    if (high < 0.3 || off > 2 * ROUND + 1) return this.empty();
    eye.position.copy(camera.position).addScaledVector(out, -2 * high);
    eye.up.copy(Math.abs(out.y) > 0.3 ? out : new Vector3(0, 1, 0));
    eye.lookAt(rider);
    const far = eye.position.distanceTo(rider);
    eye.near = Math.max(0.1, far - ROUND);
    eye.far = far + ROUND;
    eye.fov = (Math.asin(Math.min(0.95, ROUND / far)) * 360) / Math.PI;
    eye.updateProjectionMatrix();
    eye.updateMatrixWorld();
    // The nearest thing it can see is moved onto the water, so nothing under the water shows (Lengyel's way, 2005).
    const inverse = eye.matrixWorldInverse;
    const n = out.clone().transformDirection(inverse);
    const cut = new Vector4(n.x, n.y, n.z, -water.clone().addScaledVector(out, -0.02).applyMatrix4(inverse).dot(n));
    const m = eye.projectionMatrix.elements;
    const corner = new Vector4((Math.sign(cut.x) + m[8]) / m[0], (Math.sign(cut.y) + m[9]) / m[5], -1, (1 + m[10]) / m[14]);
    cut.multiplyScalar(2 / cut.dot(corner));
    [m[2], m[6], m[10], m[14]] = [cut.x, cut.y, cut.z + 1, cut.w];
    uniforms.mirrorAt.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(inverse);
    uniforms.mirrored.value.set(rider.x, rider.y, rider.z, 1);
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(things, eye);
    renderer.shadowMap.autoUpdate = shadows;
  }
}
