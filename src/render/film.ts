import {
  AdditiveBlending, DepthTexture, HalfFloatType, LinearFilter, RGBAFormat, UnsignedIntType, Vector2, WebGLRenderTarget, type PerspectiveCamera, type Scene,
  type Texture, type WebGLRenderer,
} from 'three';
import type { CardTimer } from './cardTimer.ts';
import { fullscreen, paint } from './passes.ts';
import { FINISH, GROW, PLAIN, SHRINK, SMOOTH_EDGES } from './shaders/camera.ts';

/** How much light the camera lets in. */
const EXPOSURE = 0.62;
/** How many times the picture is halved for the light that spills over. */
const HALVINGS = 5;

/** Something drawn between the scene and the film, at half the size, that needs to know how far everything is. */
export interface Cloud {
  paint(renderer: WebGLRenderer, into: WebGLRenderTarget, depth: Texture, camera: PerspectiveCamera): void;
}

/** Takes the picture: draws the scene as light, then does what a camera and film do to it. */
export class Film {
  /** Share of the screen's width and height that is really drawn. The last step stretches it. */
  scale = 1;
  spills = true;
  /** For measuring. Unset in the game. */
  timer: CardTimer | null = null;
  private readonly renderer: WebGLRenderer;
  private readonly size = new Vector2();
  private readonly drawn = new Vector2();
  private readonly from = { value: null as Texture | null };
  private readonly pixel = { value: new Vector2() };
  private readonly first = { value: 0 };
  private readonly shrink = fullscreen(SHRINK, { picture: this.from, pixel: this.pixel, first: this.first });
  private readonly grow = fullscreen(GROW, { picture: this.from, pixel: this.pixel });
  private readonly smooth = fullscreen(SMOOTH_EDGES, { picture: this.from, pixel: this.pixel });
  private readonly plain = fullscreen(PLAIN, { picture: this.from });
  private readonly finish = fullscreen(FINISH, {
    picture: { value: null }, spill: { value: null }, volume: { value: null }, exposure: { value: EXPOSURE }, time: { value: 0 }, pixel: { value: new Vector2() },
    depthMap: { value: null as Texture | null }, reach: { value: new Vector2() }, clouds: { value: 0 }, spills: { value: 0 },
  });
  /** Everything film needs, or what plain drawing needs. Never both, because they are large. */
  private rolls: { picture: WebGLRenderTarget; cloud: WebGLRenderTarget; developed: WebGLRenderTarget; steps: WebGLRenderTarget[] } | null = null;
  private sheet: WebGLRenderTarget | null = null;

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer;
    this.grow.blending = AdditiveBlending;
    this.grow.transparent = true;
  }

  private clear(): void {
    const { rolls, sheet } = this;
    if (rolls) for (const target of [rolls.picture, rolls.cloud, rolls.developed, ...rolls.steps]) target.dispose();
    rolls?.picture.depthTexture?.dispose();
    sheet?.dispose();
    this.rolls = this.sheet = null;
  }

  /** Makes sure the pictures it draws into fit the screen. */
  private fit(film: boolean): void {
    this.renderer.getDrawingBufferSize(this.size);
    const w = Math.max(2, Math.round(this.size.x * (film ? this.scale : 1)));
    const h = Math.max(2, Math.round(this.size.y * (film ? this.scale : 1)));
    if (this.drawn.x === w && this.drawn.y === h && (film ? this.rolls : this.sheet)) return;
    this.clear();
    this.drawn.set(w, h);
    const target = (width: number, height: number, samples = 0) => new WebGLRenderTarget(width, height, {
      type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, samples, depthBuffer: false,
    });
    if (!film) {
      this.sheet = target(w, h, 4);
      this.sheet.depthBuffer = true;
      return;
    }
    const picture = target(w, h);
    picture.depthBuffer = true;
    picture.depthTexture = new DepthTexture(w, h, UnsignedIntType);
    this.rolls = {
      picture, cloud: target(Math.ceil(w / 2), Math.ceil(h / 2)), developed: new WebGLRenderTarget(w, h, { depthBuffer: false }),
      steps: Array.from({ length: HALVINGS }, (_, i) => target(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1)))),
    };
  }

  private timed(name: string, step: () => void): void {
    if (this.timer) this.timer.run(name, step);
    else step();
  }

  /** Draws the scene as it is, with smooth edges. */
  copy(scene: Scene, camera: PerspectiveCamera): void {
    this.fit(false);
    const { renderer, sheet } = this;
    renderer.setRenderTarget(sheet);
    renderer.render(scene, camera);
    this.from.value = sheet!.texture;
    paint(renderer, this.plain, null);
  }

  /** Draws the scene on film. Time only moves the grain. */
  shoot(scene: Scene, camera: PerspectiveCamera, cloud: Cloud | null, time: number): void {
    this.fit(true);
    const { renderer, from, pixel, finish } = this;
    const { picture, cloud: puffs, developed, steps } = this.rolls!;
    this.timed('scene', () => {
      renderer.setRenderTarget(picture);
      renderer.render(scene, camera);
    });
    if (cloud) this.timed('whitewater', () => cloud.paint(renderer, puffs, picture.depthTexture!, camera));
    if (this.spills) this.timed('spill', () => this.spill(picture, steps));
    const { uniforms } = finish;
    uniforms.picture.value = picture.texture;
    uniforms.volume.value = puffs.texture;
    uniforms.spill.value = steps[0].texture;
    uniforms.depthMap.value = picture.depthTexture;
    uniforms.reach.value.set(camera.near, camera.far);
    uniforms.clouds.value = cloud ? 1 : 0;
    uniforms.spills.value = this.spills ? 1 : 0;
    uniforms.time.value = time % 10;
    this.timed('film', () => {
      paint(renderer, finish, developed);
      from.value = developed.texture;
      pixel.value.set(1 / developed.width, 1 / developed.height);
      paint(renderer, this.smooth, null);
    });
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
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    for (let i = steps.length - 1; i > 0; i--) {
      from.value = steps[i].texture;
      pixel.value.set(1 / steps[i].width, 1 / steps[i].height);
      paint(renderer, this.grow, steps[i - 1]);
    }
    renderer.autoClear = auto;
  }
}
