import {
  AddEquation, AdditiveBlending, CustomBlending, DepthTexture, HalfFloatType, LinearFilter, Matrix4, NearestFilter, OneFactor, RedFormat, RGBAFormat, RGFormat, Scene,
  SrcAlphaFactor, SrcColorFactor, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderTarget, ZeroFactor, type PerspectiveCamera, type Texture, type WebGLRenderer,
} from 'three';
import type { CardTimer } from './cardTimer.ts';
import type { Motion } from './motion.ts';
import type { Mirror } from './mirror.ts';
import { fullscreen, paint } from './passes.ts';
import { FINISH, GROW, LAY_OVER, SHRINK } from './shaders/camera.ts';
import { RESOLVE } from './shaders/motion.ts';
import { PART, SHADE } from './shaders/shade.ts';

/** How much light the camera lets in. */
const EXPOSURE = 0.62;
/** A short exposure keeps the wall legible even when the camera swings round. */
const SHUTTER = 1 / 200;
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

/** The rider, for everything that is only done round them. */
export interface About {
  /** The middle of the rider, and the nearest water with the way it faces. */
  rider: Vector3;
  water: Vector3;
  out: Vector3;
}
/** Soft shade is worked out this far round the rider, m. */
const SHADED = 1.9;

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
 * Takes the picture, always in this order: things with ordinary materials, how they moved, water and sky, what flies,
 * whitewater, then everything laid over the pictures before it, and last what a camera and film do.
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
  /** From a spot in the picture to a place, and where it is seen from. */
  private readonly places = { unproject: { value: new Matrix4() }, eye: { value: new Vector3() } };
  /** Share of the screen's width and height that is really drawn. Laying pictures over each other brings the rest back. */
  scale = 1;
  spills = true;
  blur = true;
  /** How much more light the camera lets in than out in the open. */
  opened = 1;
  /** For measuring. Unset in the game. */
  timer: CardTimer | null = null;
  private readonly renderer: WebGLRenderer;
  private readonly motion: Motion;
  private readonly mirror: Mirror;
  /** Whether the water mirrors the rider, and whether soft shade is worked out. */
  mirrors = true;
  shades = true;
  private readonly size = new Vector2();
  private readonly drawn = new Vector2();
  private readonly from = { value: null as Texture | null };
  private readonly pixel = { value: new Vector2() };
  private readonly first = { value: 0 };
  private readonly shrink = fullscreen(SHRINK, { picture: this.from, pixel: this.pixel, first: this.first });
  private readonly grow = fullscreen(GROW, { picture: this.from, pixel: this.pixel });
  private readonly layOver;
  private readonly shade;
  private readonly resolve;
  private readonly finish = fullscreen(FINISH, {
    picture: { value: null }, spill: { value: null }, exposure: { value: EXPOSURE }, time: { value: 0 }, spills: { value: 0 }, sharp: { value: 0.9 },
    movedMap: { value: null }, depthMap: { value: null }, jitter: { value: new Vector2() }, shutter: { value: 0 }, reach: this.behind.reach,
  });
  private rolls: Rolls | null = null;

  constructor(renderer: WebGLRenderer, motion: Motion, mirror: Mirror) {
    this.renderer = renderer;
    this.mirror = mirror;
    // Where nothing is drawn the water mirrors only sky.
    renderer.setClearColor(0x000000, 0);
    this.motion = motion;
    this.grow.blending = AdditiveBlending;
    this.grow.transparent = true;
    this.layOver = fullscreen(LAY_OVER, { ...motion.uniforms, ...this.behind, ...this.places, volume: { value: null }, volumeFar: { value: null }, rolled: { value: new Vector3() } });
    this.shade = fullscreen(SHADE, { ...motion.uniforms, ...this.behind, ...this.places, about: { value: new Vector4() }, tall: { value: 1 }, part: { value: new Vector4() } });
    this.shade.vertexShader = PART;
    Object.assign(this.shade, { transparent: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: ZeroFactor, blendDst: SrcColorFactor });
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
    // Initialize single attachments first. Otherwise Three counts the same storage again on every resize.
    for (const target of [this.rolls.things, this.rolls.ways, this.rolls.all, this.rolls.over]) renderer.initRenderTarget(target);
    return this.rolls;
  }

  private timed(name: string, step: () => void): void {
    if (this.timer) this.timer.run(name, step);
    else step();
  }

  /** Takes one picture. originX is where the picture's zero is in the world. */
  shoot(camera: PerspectiveCamera, cloud: Cloud | null, about: About, time: number, originX: number, curtains?: () => void): void {
    const rolls = this.fit();
    const { renderer, motion, layOver, resolve, finish, behind } = this;
    const { depth, steps } = rolls;
    renderer.autoClear = false;
    motion.begin(camera, time, originX, this.drawn.x, this.drawn.y, this.scale);
    behind.depthMap.value = null;
    behind.reach.value.set(camera.near, camera.far);
    this.places.unproject.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
    this.places.eye.value.copy(camera.position);
    this.timed('things', () => {
      renderer.setRenderTarget(rolls.all);
      renderer.clear();
      renderer.setRenderTarget(rolls.things);
      renderer.render(this.things, camera);
      renderer.setRenderTarget(rolls.ways);
      motion.draw(renderer, this.things, camera);
      if (this.mirrors) this.mirror.draw(renderer, this.things, camera, about.rider, about.water, about.out);
      else this.mirror.empty();
    });
    if (curtains) this.timed('aurora', curtains);
    this.timed('nature', () => {
      renderer.setRenderTarget(rolls.all);
      renderer.render(this.nature, camera);
    });
    behind.depthMap.value = depth;
    if (this.shades) this.timed('shade', () => this.shadeRound(camera, about.rider, rolls.over));
    // The broken wave hides the trail of drops behind it.
    this.timed('flying', () => {
      renderer.setRenderTarget(rolls.over);
      renderer.render(this.flying, camera);
    });
    if (cloud) {
      this.timed('whitewater', () => {
        cloud.paint(renderer, rolls.cloud, depth, camera);
        const { uniforms } = layOver;
        uniforms.volume.value = rolls.cloud.textures[0];
        uniforms.volumeFar.value = rolls.cloud.textures[1];
        uniforms.rolled.value.copy(cloud.rolls).multiplyScalar(motion.uniforms.since.value);
        paint(renderer, layOver, rolls.over);
      });
    }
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
    uniforms.movedMap.value = rolls.all.textures[1];
    uniforms.depthMap.value = depth;
    uniforms.jitter.value.copy(motion.uniforms.jitter.value);
    const dt = motion.uniforms.since.value;
    uniforms.shutter.value = this.blur && dt > 0 ? Math.min(1, SHUTTER / dt) : 0;
    uniforms.spills.value = this.spills ? 1 : 0;
    uniforms.time.value = time % 10;
    uniforms.exposure.value = EXPOSURE * this.opened;
    this.timed('film', () => paint(renderer, finish, null));
    renderer.autoClear = true;
    this.timer?.collect();
  }

  /** Darkens folds and touching things near the rider. Only the part of the picture round them is gone through. */
  private shadeRound(camera: PerspectiveCamera, rider: Vector3, into: WebGLRenderTarget): void {
    const { about, tall, part } = this.shade.uniforms;
    const at = rider.clone().applyMatrix4(camera.matrixWorldInverse);
    if (-at.z < SHADED) return;
    const [wide, high] = [camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]];
    const [x, y] = [(at.x * wide) / -at.z, (at.y * high) / -at.z];
    const [dx, dy] = [(SHADED * wide) / (-at.z - SHADED * 0.5), (SHADED * high) / (-at.z - SHADED * 0.5)];
    part.value.set(Math.max(-1, x - dx), Math.max(-1, y - dy), Math.min(1, x + dx), Math.min(1, y + dy));
    if (part.value.x >= part.value.z || part.value.y >= part.value.w) return;
    about.value.set(rider.x, rider.y, rider.z, SHADED);
    tall.value = high / 2;
    paint(this.renderer, this.shade, into);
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
