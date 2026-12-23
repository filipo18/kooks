import { DataTexture, FloatType, GLSL3, Matrix4, NoBlending, RGBAFormat, ShaderMaterial, SkinnedMesh, Vector2, type Object3D, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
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

/** Bones live in world space. Keep one matrix per texture row before Three updates them for the next frame. */
class PreviousPose {
  readonly model = new Matrix4();
  readonly bones: DataTexture | null;
  private readonly rows: Float32Array | null;
  frame = -1;

  constructor(thing: Object3D) {
    const count = thing instanceof SkinnedMesh ? thing.skeleton.bones.length : 0;
    this.rows = count ? new Float32Array(count * 16) : null;
    this.bones = this.rows ? new DataTexture(this.rows, 4, count, RGBAFormat, FloatType) : null;
  }

  save(thing: Object3D, frame: number): void {
    this.frame = frame;
    this.model.copy(thing.matrixWorld);
    if (thing instanceof SkinnedMesh && this.rows && this.bones) {
      this.model.multiply(thing.bindMatrixInverse);
      this.rows.set(thing.skeleton.boneMatrices!.subarray(0, this.rows.length));
      this.bones.needsUpdate = true;
    }
  }
}

/** Water, sky and spray track their own motion. For meshes we track the model and each joint. */
export class Motion {
  readonly uniforms = { before: { value: new Matrix4() }, since: { value: 0 }, jitter: { value: new Vector2() }, dot1: { value: new Vector2() }, turn: { value: 0 } };
  /** Whether the last picture is any use for this one. */
  fresh = true;
  private readonly seen = new Matrix4();
  private readonly poses = new WeakMap<Object3D, PreviousPose>();
  private readonly material = new ShaderMaterial({
    glslVersion: GLSL3, vertexShader: THING_VERTEX, fragmentShader: THING_FRAGMENT,
    uniforms: { ...this.uniforms, modelBefore: { value: new Matrix4() }, bonesBefore: { value: null } },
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
    this.count++;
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
    const { modelBefore, bonesBefore } = material.uniforms;
    const drawn: Object3D[] = [];
    scene.traverseVisible((thing) => {
      if (!('geometry' in thing)) return;
      drawn.push(thing);
      if (this.poses.has(thing)) return;
      const pose = new PreviousPose(thing);
      if (thing instanceof SkinnedMesh) thing.geometry.addEventListener('dispose', () => pose.bones?.dispose());
      this.poses.set(thing, pose);
      // Whatever else it does before it's drawn goes on as it was.
      const already = thing.onBeforeRender;
      thing.onBeforeRender = (...all) => {
        already.apply(thing, all);
        if (all[4] !== material) return;
        const continuous = !this.fresh && pose.frame === this.count - 1;
        if (!continuous) pose.save(thing, this.count);
        modelBefore.value.copy(pose.model);
        if (continuous) modelBefore.value.elements[12] -= this.shift;
        bonesBefore.value = pose.bones;
        material.uniformsNeedUpdate = true;
      };
    });
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    scene.overrideMaterial = material;
    renderer.render(scene, camera);
    scene.overrideMaterial = null;
    renderer.shadowMap.autoUpdate = shadows;
    for (const thing of drawn) this.poses.get(thing)!.save(thing, this.count);
  }
}
