import { GLSL3, Matrix4, NoBlending, ShaderMaterial, Vector2, type Object3D, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import { THING_FRAGMENT, THING_VERTEX } from './shaders/motion.ts';

/** Pictures in a row that together make a finer one. */
const NUDGES = 8;
/** A gap longer than this is a cut, s. */
const LONGEST = 0.25;

/** Evenly scattered numbers from 0 to 1 (Halton's). */
function scatter(index: number, base: number): number {
  let [sum, share] = [0, 1];
  for (let i = index; i > 0; i = Math.floor(i / base)) {
    share /= base;
    sum += share * (i % base);
  }
  return sum;
}

/**
 * Knows where everything was in the last picture. Water, sky and spray work it out in their own shaders. Everything
 * else is an ordinary mesh moved by its matrix, and needs nothing done to it.
 */
export class Motion {
  readonly uniforms = { before: { value: new Matrix4() }, since: { value: 0 }, jitter: { value: new Vector2() }, dot1: { value: new Vector2() }, turn: { value: 0 } };
  /** Whether the last picture is any use for this one. */
  fresh = true;
  private readonly seen = new Matrix4();
  private readonly matrices = new WeakMap<Object3D, Matrix4>();
  private readonly material = new ShaderMaterial({
    glslVersion: GLSL3, vertexShader: THING_VERTEX, fragmentShader: THING_FRAGMENT, uniforms: { ...this.uniforms, modelBefore: { value: new Matrix4() } },
    // The same corners again, so they have to win against themselves.
    side: 2, blending: NoBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
  });
  private time = 0;
  private originX = 0;
  private shift = 0;
  private count = 0;

  /** The next picture has nothing to do with the last one. */
  cut(): void {
    this.fresh = true;
  }

  /** Gets ready for a picture of this many pixels, and nudges the camera. scale is how much of the screen is really drawn. */
  begin(camera: PerspectiveCamera, time: number, originX: number, wide: number, tall: number, scale: number): void {
    const { uniforms } = this;
    camera.updateMatrixWorld();
    const since = time - this.time;
    if (since < 0 || since > LONGEST) this.fresh = true;
    this.shift = originX - this.originX;
    this.time = time;
    this.originX = originX;
    uniforms.since.value = this.fresh ? 0 : since;
    const now = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (this.fresh) uniforms.before.value.copy(now);
    else uniforms.before.value.copy(this.seen).multiply(new Matrix4().makeTranslation(this.shift, 0, 0));
    this.seen.copy(now);
    this.count = (this.count + 1) % 4096;
    const at = 1 + (this.count % Math.round(NUDGES / scale ** 2));
    uniforms.turn.value = (this.count * 0.61803399) % 1;
    uniforms.jitter.value.set(((scatter(at, 2) - 0.5) * 2) / wide, ((scatter(at, 3) - 0.5) * 2) / tall);
    uniforms.dot1.value.set(1 / wide, 1 / tall);
    camera.projectionMatrix.elements[8] -= uniforms.jitter.value.x;
    camera.projectionMatrix.elements[9] -= uniforms.jitter.value.y;
  }

  /** Puts the camera back. */
  end(camera: PerspectiveCamera): void {
    camera.updateProjectionMatrix();
    this.fresh = false;
  }

  /** Draws how the things in a scene have moved, over a picture that already has them in it. */
  draw(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): void {
    const { material } = this;
    const { modelBefore } = material.uniforms;
    const drawn: Object3D[] = [];
    scene.traverseVisible((thing) => {
      if (!('geometry' in thing)) return;
      drawn.push(thing);
      if ('ways' in thing.userData) return;
      thing.userData.ways = true;
      // Whatever else it does before it's drawn goes on as it was.
      const already = thing.onBeforeRender;
      thing.onBeforeRender = (...all) => {
        already.apply(thing, all);
        if (all[4] !== material) return;
        modelBefore.value.copy((!this.fresh && this.matrices.get(thing)) || thing.matrixWorld);
        if (!this.fresh && this.matrices.has(thing)) modelBefore.value.elements[12] -= this.shift;
        material.uniformsNeedUpdate = true;
      };
    });
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    scene.overrideMaterial = material;
    renderer.render(scene, camera);
    scene.overrideMaterial = null;
    renderer.shadowMap.autoUpdate = shadows;
    for (const thing of drawn) this.matrices.set(thing, (this.matrices.get(thing) ?? new Matrix4()).copy(thing.matrixWorld));
  }
}
