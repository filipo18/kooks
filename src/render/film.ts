import {
  AddEquation, AdditiveBlending, CustomBlending, DepthTexture, HalfFloatType, LinearFilter, Matrix4, NearestFilter, OneFactor, RedFormat, RGBAFormat, RGFormat, Scene,
  SrcAlphaFactor, UnsignedIntType, Vector2, Vector3, WebGLRenderTarget, ZeroFactor, type PerspectiveCamera, type Texture, type WebGLRenderer,
} from 'three';
import type { CardTimer } from './cardTimer.ts';
import type { Motion } from './motion.ts';
import { fullscreen, paint } from './passes.ts';
import { FINISH, GROW, LAY_OVER, SHRINK } from './shaders/camera.ts';
import { RESOLVE } from './shaders/motion.ts';

/** How much light the camera lets in. */
const EXPOSURE = 0.62;
/** How many times the picture is halved for the light that spills over. */
const HALVINGS = 5;

/** How see-through things go into the picture: their own light, and as much of what is behind as their alpha says. */
export const LAID_OVER = {
  transparent: true, depthTest: false, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: SrcAlphaFactor,
  blendSrcAlpha: ZeroFactor, blendDstAlpha: SrcAlphaFactor,
} as const;

/** Something drawn between the scene and what flies in front of it, at half the size, that needs to know how far everything is. */
export interface Cloud {
  /** Fills two pictures: light with what is let through, and how far off it is. */
  paint(renderer: WebGLRenderer, into: WebGLRenderTarget, depth: Texture, camera: PerspectiveCamera): void;
  /** How it moves, m/s. */
  readonly rolls: Vector3;
}

/** The pictures of one frame on its way. The first four are different ways to draw into the same three. */
interface Rolls {
  /** Light and depth. */
  things: WebGLRenderTarget;
  /** Motion and depth. */
  ways: WebGLRenderTarget;
  /** Light, motion and depth. */
  all: WebGLRenderTarget;
  /** Light and motion, so that depth can be read. */
  over: WebGLRenderTarget;
  depth: DepthTexture;
  cloud: WebGLRenderTarget;
  /** What the pictures so far add up to, and the one before. They swap every time. */
  kept: [WebGLRenderTarget, WebGLRenderTarget];
  steps: WebGLRenderTarget[];
}

/**
 * Takes the picture, always in this order: things with ordinary materials, how they moved, water and sky, whitewater,
 * what flies, then everything laid over the pictures before it, and last what a camera and film do.
 */
export class Film {
  /** Boards, riders and boats: ordinary meshes, solid or with holes, lit by the scene's lights. */
  readonly things = new Scene();
  /** Water and sky. Their shaders write light and motion, and know their own light. */
  readonly nature = new Scene();
  /** Spray and other see-through things, drawn with LAID_OVER. */
  readonly flying = new Scene();
  /** For what flies: how far off everything behind it is. */
  readonly behind = { depthMap: { value: null as Texture | null }, reach: { value: new Vector2() } };
  /** Share of the screen's width and height that is really drawn. Laying pictures over each other brings the rest back. */
  scale = 1;
  spills = true;
  /** For measuring. Unset in the game. */
  timer: CardTimer | null = null;
  private readonly renderer: WebGLRenderer;
  private readonly motion: Motion;
  private readonly size = new Vector2();
  private readonly drawn = new Vector2();
  private readonly from = { value: null as Texture | null };
  private readonly pixel = { value: new Vector2() };
  private readonly first = { value: 0 };
  private readonly shrink = fullscreen(SHRINK, { picture: this.from, pixel: this.pixel, first: this.first });
  private readonly grow = fullscreen(GROW, { picture: this.from, pixel: this.pixel });
  private readonly layOver;
  private readonly resolve;
  private readonly finish = fullscreen(FINISH, { picture: { value: null }, spill: { value: null }, exposure: { value: EXPOSURE }, time: { value: 0 }, spills: { value: 0 } });
  private rolls: Rolls | null = null;

  constructor(renderer: WebGLRenderer, motion: Motion) {
    this.renderer = renderer;
    this.motion = motion;
    this.grow.blending = AdditiveBlending;
    this.grow.transparent = true;
    this.layOver = fullscreen(LAY_OVER, {
      ...motion.uniforms, ...this.behind, volume: { value: null }, volumeFar: { value: null }, unproject: { value: new Matrix4() }, rolled: { value: new Vector3() }, eye: { value: new Vector3() },
    });
    Object.assign(this.layOver, LAID_OVER);
    this.resolve = fullscreen(RESOLVE, { ...motion.uniforms, ...this.behind, picture: { value: null }, movedMap: { value: null }, history: { value: null }, fresh: { value: 1 } });
  }

  /** Makes sure the pictures it draws into fit the screen. */
  private fit(): Rolls {
    const { renderer, drawn, size, rolls } = this;
    renderer.getDrawingBufferSize(size);
    const w = Math.max(2, Math.round(size.x * this.scale));
    const h = Math.max(2, Math.round(size.y * this.scale));
    if (rolls && drawn.x === w && drawn.y === h && rolls.kept[0].width === size.x && rolls.kept[0].height === size.y) return rolls;
    if (rolls) {
      for (const target of [rolls.things, rolls.ways, rolls.all, rolls.over, rolls.cloud, ...rolls.kept, ...rolls.steps]) target.dispose();
      rolls.depth.dispose();
    }
    this.motion.cut();
    drawn.set(w, h);
    const light = { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false } as const;
    const depth = new DepthTexture(w, h, UnsignedIntType);
    const all = new WebGLRenderTarget(w, h, { ...light, count: 2, depthBuffer: true, depthTexture: depth });
    const [colour, moved] = all.textures;
    moved.format = RGFormat;
    moved.minFilter = moved.magFilter = NearestFilter;
    const part = (textures: Texture[], deep: boolean) => {
      const target = new WebGLRenderTarget(w, h, { ...light, depthBuffer: deep, depthTexture: deep ? depth : null });
      target.textures = textures;
      return target;
    };
    const cloud = new WebGLRenderTarget(Math.ceil(w / 2), Math.ceil(h / 2), { ...light, count: 2 });
    cloud.textures[1].format = RedFormat;
    const keep = () => new WebGLRenderTarget(size.x, size.y, light);
    this.rolls = {
      all, things: part([colour], true), ways: part([moved], true), over: part([colour, moved], false), depth, cloud, kept: [keep(), keep()],
      steps: Array.from({ length: HALVINGS }, (_, i) => new WebGLRenderTarget(Math.max(1, size.x >> (i + 1)), Math.max(1, size.y >> (i + 1)), light)),
    };
    // They share their pictures, so all of them have to be there before the first one is drawn into.
    for (const target of [this.rolls.all, this.rolls.things, this.rolls.ways, this.rolls.over]) renderer.initRenderTarget(target);
    return this.rolls;
  }

  private timed(name: string, step: () => void): void {
    if (this.timer) this.timer.run(name, step);
    else step();
  }

  /** Takes one picture. originX is where the picture's zero is in the world. */
  shoot(camera: PerspectiveCamera, cloud: Cloud | null, time: number, originX: number): void {
    const rolls = this.fit();
    const { renderer, motion, layOver, resolve, finish, behind } = this;
    const { depth, steps } = rolls;
    renderer.autoClear = false;
    motion.begin(camera, time, originX, this.drawn.x, this.drawn.y, this.scale);
    behind.depthMap.value = null;
    behind.reach.value.set(camera.near, camera.far);
    this.timed('things', () => {
      renderer.setRenderTarget(rolls.all);
      renderer.clear();
      renderer.setRenderTarget(rolls.things);
      renderer.render(this.things, camera);
      renderer.setRenderTarget(rolls.ways);
      motion.draw(renderer, this.things, camera);
    });
    this.timed('nature', () => {
      renderer.setRenderTarget(rolls.all);
      renderer.render(this.nature, camera);
    });
    behind.depthMap.value = depth;
    if (cloud) {
      this.timed('whitewater', () => {
        cloud.paint(renderer, rolls.cloud, depth, camera);
        const { uniforms } = layOver;
        uniforms.volume.value = rolls.cloud.textures[0];
        uniforms.volumeFar.value = rolls.cloud.textures[1];
        uniforms.unproject.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
        uniforms.eye.value.copy(camera.position);
        uniforms.rolled.value.copy(cloud.rolls).multiplyScalar(motion.uniforms.since.value);
        paint(renderer, layOver, rolls.over);
      });
    }
    this.timed('flying', () => {
      renderer.setRenderTarget(rolls.over);
      renderer.render(this.flying, camera);
    });
    this.timed('resolve', () => {
      rolls.kept.reverse();
      const { uniforms } = resolve;
      uniforms.picture.value = rolls.all.textures[0];
      uniforms.movedMap.value = rolls.all.textures[1];
      uniforms.history.value = rolls.kept[1].texture;
      uniforms.fresh.value = motion.fresh ? 1 : 0;
      paint(renderer, resolve, rolls.kept[0]);
    });
    motion.end(camera);
    if (this.spills) this.timed('spill', () => this.spill(rolls.kept[0], steps));
    const { uniforms } = finish;
    uniforms.picture.value = rolls.kept[0].texture;
    uniforms.spill.value = steps[0].texture;
    uniforms.spills.value = this.spills ? 1 : 0;
    uniforms.time.value = time % 10;
    this.timed('film', () => paint(renderer, finish, null));
    renderer.autoClear = true;
    this.timer?.collect();
  }

  /** Bright light runs over into what is next to it. Halved again and again, then added back up. */
  private spill(picture: WebGLRenderTarget, steps: WebGLRenderTarget[]): void {
    const { renderer, from, pixel, first } = this;
    let source = picture;
    steps.forEach((to, i) => {
      from.value = source.texture;
      pixel.value.set(0.5 / to.width, 0.5 / to.height);
      first.value = i === 0 ? 1 : 0;
      paint(renderer, this.shrink, to);
      source = to;
    });
    for (let i = steps.length - 1; i > 0; i--) {
      from.value = steps[i].texture;
      pixel.value.set(1 / steps[i].width, 1 / steps[i].height);
      paint(renderer, this.grow, steps[i - 1]);
    }
  }
}
