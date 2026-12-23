import {
  AddEquation, BufferAttribute, BufferGeometry, CustomBlending, DynamicDrawUsage, LinearFilter, MaxEquation, Mesh, OneFactor, OrthographicCamera,
  PlaneGeometry, RepeatWrapping, ReverseSubtractEquation, Scene, ShaderMaterial, UnsignedByteType, Vector2, WebGLRenderTarget, type WebGLRenderer,
} from 'three';

/** Marks on the water repeat within this many metres. By then the old ones have faded. */
export const REPEAT = 51.2;

const SIZE = 1024;
/** How long the smooth water and the foam beside it last, s. */
const SMOOTH_FOR = 7;
const FOAM_FOR = 4.5;
/** A repeating picture needs the same mark on up to four edges. */
const COPIES = [[0, 0], [1, 0], [0, 1], [1, 1]];

const FLAT = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';

/**
 * The marks boards leave, painted on the water itself: red is water smoothed by the board, green is foam at its edges.
 * The picture is laid out by where the water was before the wave came, so a track is carried up the face and over the
 * back with the water it was made in.
 */
export class SurfTrack {
  readonly target = new WebGLRenderTarget(SIZE, SIZE, { type: UnsignedByteType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping });
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly fade: ShaderMaterial;
  private readonly position = new BufferAttribute(new Float32Array(COPIES.length * 4 * 3), 3);
  private readonly mark = new BufferAttribute(new Float32Array(COPIES.length * 4 * 3), 3);
  private readonly stroke: Mesh;
  private readonly owed = [0, 0];
  private last: number[] | null = null;
  private fresh = true;

  constructor() {
    this.fade = new ShaderMaterial({
      uniforms: { less: { value: new Vector2() } },
      vertexShader: FLAT,
      fragmentShader: 'uniform vec2 less; void main() { gl_FragColor = vec4(less, 0.0, 0.0); }',
      blending: CustomBlending, blendEquation: ReverseSubtractEquation, blendEquationAlpha: AddEquation, blendSrc: OneFactor, blendDst: OneFactor,
      depthTest: false, depthWrite: false, transparent: true,
    });
    const all = new Mesh(new PlaneGeometry(2, 2), this.fade);
    const geometry = new BufferGeometry();
    for (const [name, attribute] of [['position', this.position], ['mark', this.mark]] as const) {
      attribute.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
    }
    geometry.setIndex(COPIES.flatMap((_, i) => [0, 1, 2, 2, 1, 3].map((k) => i * 4 + k)));
    this.stroke = new Mesh(geometry, new ShaderMaterial({
      // Across the track from -1 to 1, then how smooth and how foamy it is.
      vertexShader: 'attribute vec3 mark; varying vec3 vMark; void main() { vMark = mark; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `varying vec3 vMark;
        void main() {
          float off = abs(vMark.x);
          float smoothed = 1.0 - smoothstep(0.45, 0.8, off);
          float edge = smoothstep(0.3, 0.75, off) * (1.0 - smoothstep(0.75, 1.0, off));
          gl_FragColor = vec4(smoothed * vMark.y, edge * vMark.z, 0.0, 1.0);
        }`,
      blending: CustomBlending, blendEquation: MaxEquation, blendSrc: OneFactor, blendDst: OneFactor,
      depthTest: false, depthWrite: false, transparent: true, side: 2,
    }));
    for (const [order, mesh] of [all, this.stroke].entries()) {
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      this.scene.add(mesh);
    }
  }

  clear(): void {
    this.fresh = true;
    this.last = null;
  }

  /**
   * x and z say where the water under the board was before the wave came. Wet 0 leaves a gap. Foam is for each side
   * of the track, first the side with x turned a quarter back from z.
   */
  paint(renderer: WebGLRenderer, x: number, z: number, width: number, wet: number, foam: readonly [number, number], dt: number): void {
    const less = [SMOOTH_FOR, FOAM_FOR].map((long, i) => {
      this.owed[i] += (dt * 255) / long;
      const whole = Math.floor(this.owed[i]);
      this.owed[i] -= whole;
      return whole / 255;
    });
    this.fade.uniforms.less.value.set(less[0], less[1]);

    const { last } = this;
    const [dx, dz] = last ? [x - last[0], z - last[1]] : [0, 0];
    const step = Math.hypot(dx, dz);
    // Too short to have a direction, or a jump to somewhere else.
    this.stroke.visible = last !== null && step > 0.01 && step < 3;
    if (this.stroke.visible) {
      const sides = [-(dz / step) * width * 0.5, (dx / step) * width * 0.5];
      const before = last!.slice(2);
      const lap = [Math.floor(Math.min(x, last![0]) / REPEAT - 0.02), Math.floor(Math.min(z, last![1]) / REPEAT - 0.02)];
      COPIES.forEach(([cx, cz], copy) => {
        for (let k = 0; k < 4; k++) {
          const old = k < 2;
          const side = k % 2 ? 1 : -1;
          const now = old ? before : [sides[0], sides[1], wet, foam[0], foam[1]];
          const px = (old ? last![0] : x) + side * now[0];
          const pz = (old ? last![1] : z) + side * now[1];
          this.position.setXYZ(copy * 4 + k, ((px / REPEAT - lap[0] - cx) * 2) - 1, ((pz / REPEAT - lap[1] - cz) * 2) - 1, 0);
          this.mark.setXYZ(copy * 4 + k, side, now[2], now[k % 2 ? 4 : 3]);
        }
      });
      this.position.needsUpdate = this.mark.needsUpdate = true;
      this.last = [x, z, sides[0], sides[1], wet, foam[0], foam[1]];
    } else if (!last || step >= 3) this.last = [x, z, 0, 0, wet, foam[0], foam[1]];

    const was = renderer.getRenderTarget();
    const cleared = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.target);
    if (this.fresh) {
      renderer.clearColor();
      this.fresh = false;
    }
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(was);
    renderer.autoClear = cleared;
  }
}
