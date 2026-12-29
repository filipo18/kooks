import {
  BackSide, Color, GLSL3, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, LinearSRGBColorSpace, Mesh, type MeshStandardMaterial, PMREMGenerator, RepeatWrapping, RGBAFormat, Scene,
  ShaderMaterial, SphereGeometry, SRGBColorSpace, Texture, Vector3, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import type { BreakId } from '../sim/surf/breaks.ts';
import type { Aurora } from './sky/aurora.ts';
import type { Motion } from './motion.ts';
import { fullscreen, paint } from './passes.ts';
import { COMMON } from './shaders/common.ts';
import { SKY_BAKE, SKY_FRAGMENT, SKY_LOOKUP, SKY_VERTEX } from './shaders/sky.ts';
import { daylight, SUN, SUNLIGHT, TURNED } from './sun.ts';

/** A wave that breaks to the right, one that breaks to the left, or no wave. */
export type Facing = 1 | -1 | 0;

const PHOTO = new URL('./sky/sky.webp', import.meta.url).href;
const BRIGHTNESS = new URL('./sky/light.png', import.meta.url).href;

const photos = {
  jetty: [PHOTO, BRIGHTNESS],
  nursery: [new URL('./sky/nursery/sky.webp', import.meta.url).href, new URL('./sky/nursery/light.png?no-inline', import.meta.url).href],
  point: [new URL('./sky/point/sky.webp', import.meta.url).href, new URL('./sky/point/light.png?no-inline', import.meta.url).href],
  shelf: [new URL('./sky/shelf/sky.webp', import.meta.url).href, new URL('./sky/shelf/light.png?no-inline', import.meta.url).href],
  widow: [new URL('./sky/widow/sky.webp', import.meta.url).href, new URL('./sky/widow/light.png?no-inline', import.meta.url).href],
  lofoten: [new URL('./sky/lofoten/sky.webp', import.meta.url).href, new URL('./sky/lofoten/light.png?no-inline', import.meta.url).href],
};

async function load(url: string, colours: boolean, signal: AbortSignal): Promise<Texture> {
  const answer = await fetch(url, { signal });
  if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
  const texture = new Texture(await createImageBitmap(await answer.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
  texture.flipY = false;
  texture.colorSpace = colours ? SRGBColorSpace : LinearSRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/**
 * The photographed sky, our own sun in it, and the far shore. It is what you see, what the water mirrors, and the
 * light all round everything else. Until the photograph has loaded there is a plain blue one.
 */
export class Sky {
  /** The sun and the sky as every shader reads them. */
  readonly uniforms = {
    curtains: { value: null as Texture | null },
    skyMap: { value: null as Texture | null },
    skySide: { value: 1 },
    skyTurn: { value: 0 },
    sun: { value: new Vector3(...SUN) },
    sunlight: { value: new Color(...SUNLIGHT) },
    hazeScale: { value: 1 },
    sunDisc: { value: 1 },
  };
  readonly dome: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly skies: (ShaderMaterial | MeshStandardMaterial)[] = [];
  private lights?: Aurora;

  /** Only the materials that see the curtains need the extra texture lookup. */
  underLights(material: ShaderMaterial | MeshStandardMaterial) {
    this.skies.push(material);
  }

  get night() { return !!this.lights; }

  shine(dt: number, calm: boolean, fine = true, things?: Scene, rider?: Vector3) {
    const lights = this.lights;
    if (!lights) return;
    lights.update(dt, calm, this.uniforms.sunlight.value, fine, things, rider, this.uniforms.skySide.value);
    // The menu and the first environment bake need the lights now. In a ride, draw them just before the water.
    if (!things || !this.around.has(this.facing)) lights.draw(this.renderer);
    else return () => lights.draw(this.renderer);
  }

  private readonly relief = {
    mountains: { value: null as Texture | null },
    detail: { value: null as Texture | null },
    brightness: { value: null as Texture | null },
  };
  /** Done when the photograph is up, or when it turns out there is none to be had. */
  ready: Promise<void> = Promise.resolve();
  private request?: { place: BreakId | null; controller: AbortController };
  private place: BreakId | null = null;
  private facing: Facing = 1;

  get backdrop(): ShaderMaterial | null {
    return this.relief.mountains.value ? this.dome.material : null;
  }

  get exposure(): number {
    return daylight(this.place).exposure;
  }

  private readonly renderer: WebGLRenderer;
  private readonly map = new WebGLRenderTarget(4096, 1024, {
    format: RGBAFormat, type: HalfFloatType, wrapS: RepeatWrapping, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, depthBuffer: false,
  });
  /** Light from all round for things with ordinary materials. */
  private readonly pmrem: PMREMGenerator;
  private readonly fill = { value: 1 };
  private readonly reflectionScene = this.makeReflectionScene();
  private readonly around = new Map<Facing, WebGLRenderTarget>();
  private readonly panorama = fullscreen(COMMON + SKY_BAKE, {
    ...this.relief, photo: { value: 0 },
    shoreSun: { value: new Vector3(...SUN) }, shoreLight: this.uniforms.sunlight,
    beach: { value: true }, jetty: { value: false },
  });

  constructor(renderer: WebGLRenderer, motion: Motion) {
    this.renderer = renderer;
    this.pmrem = new PMREMGenerator(renderer);
    const { uniforms } = this;
    uniforms.skyMap.value = this.map.texture;
    this.draw(null, null);
    this.dome = new Mesh(new SphereGeometry(1, 32, 24), new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: SKY_VERTEX, fragmentShader: COMMON + SKY_LOOKUP + SKY_FRAGMENT, uniforms: { ...uniforms, ...this.relief, ...motion.uniforms }, side: BackSide, depthWrite: false,
    }));
    this.underLights(this.dome.material);
    this.dome.frustumCulled = false;
    // After the water, so the card only draws the part that shows.
    this.dome.renderOrder = 1;
    this.go(null);
  }

  private draw(detail: Texture | null, brightness: Texture | null): void {
    const { renderer, panorama } = this;
    const u = panorama.uniforms;
    u.detail.value = detail;
    u.brightness.value = brightness;
    u.photo.value = detail ? 1 : 0;
    u.beach.value = this.place === null || this.place === 'jetty';
    u.jetty.value = this.place === 'jetty';
    paint(renderer, panorama, this.map);
    if (!u.mountains.value) u.detail.value = u.brightness.value = null;
    this.refresh();
  }

  private refresh() {
    this.renderer.setRenderTarget(null);
    for (const map of this.around.values()) map.dispose();
    this.around.clear();
  }

  private makeReflectionScene(): Scene {
    // Below the horizon is the sea: dark, green, and a little bright from the sky in it.
    const around = new Mesh(new SphereGeometry(10, 48, 32), new ShaderMaterial({
      glslVersion: GLSL3, side: BackSide,
      uniforms: { ...this.uniforms, fill: this.fill },
      vertexShader: 'out vec3 vWay; void main() { vWay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `${COMMON}${SKY_LOOKUP}
        uniform float fill;
        in vec3 vWay;
        out vec4 outColour;
        void main() {
          vec3 d = normalize(vWay);
          outColour = vec4(d.y > 0.0 ? sky(d, 2.0) : mix(sky(vec3(d.x, 0.0, d.z), 6.0) * 0.5, vec3(0.03, 0.085, 0.085), smoothstep(0.0, -0.35, d.y)), 1.0);
          #ifdef AURORA
          outColour.rgb *= mix(vec3(0.18, 0.19, 0.31), vec3(1.0), smoothstep(-0.25, 0.10, d.y));
          outColour.rgb += vec3(0.026, 0.044, 0.085) * max(0.0, d.y);
          #endif
          outColour.rgb *= fill;
        }`,
    }));
    this.underLights(around.material);
    return new Scene().add(around);
  }

  /** The sky, the sun and the shore of this break. */
  go(place: BreakId | null): void {
    if (this.request?.place === place) return;
    this.request?.controller.abort();
    const controller = new AbortController();
    this.request = { place, controller };
    this.ready = this.replace(place, controller.signal);
  }

  // Only the high resolution coast needs the source textures after baking the reflections.
  private coast(mountains: Texture | null, shader: string): void {
    if (!mountains && !this.relief.mountains.value) return;
    for (const texture of Object.values(this.relief)) {
      if (texture.value !== mountains) texture.value?.dispose();
      texture.value = null;
    }
    this.relief.mountains.value = mountains;
    this.panorama.fragmentShader = COMMON + shader + SKY_BAKE;
    this.dome.material.fragmentShader = COMMON + shader + SKY_LOOKUP + SKY_FRAGMENT;
    this.panorama.needsUpdate = this.dome.material.needsUpdate = true;
  }

  private async replace(place: BreakId | null, signal: AbortSignal): Promise<void> {
    // Keep the old panorama until both halves are decoded. Even an aborted fetch can finish decoding.
    const [bay, night] = await Promise.all([
      place === 'lofoten' || place === 'aurora' ? import('./sky/lofoten.ts').catch(() => null) : null,
      place === 'aurora' ? import('./sky/aurora.ts').catch(() => null) : null,
    ]);
    if (signal.aborted) return;
    const urls = place === 'aurora' ? [] : photos[place ?? 'jetty'];
    const cached = bay && this.relief.mountains.value;
    const pending = urls.map((url, i) => load(url, i === 0, signal));
    if (bay && !cached) pending.push(load(bay.land, false, signal));
    const pictures = await Promise.allSettled(pending);
    try {
      if (signal.aborted) return;
      const land = pictures[urls.length];
      const mountains = cached ?? (land?.status === 'fulfilled' ? land.value : null);
      if (place === 'aurora' && (!night || !mountains)) {
        this.request = undefined;
        console.warn('The northern lights did not load');
        return;
      }
      const [detail, brightness] = pictures;
      const complete = detail?.status === 'fulfilled' && brightness?.status === 'fulfilled';
      if ((night || complete) && bay && mountains) {
        this.coast(mountains, night ? night.COAST : bay.DAY);
      } else {
        this.coast(null, '');
        if (place === 'lofoten') {
          this.request = undefined;
          console.warn('The mountains did not load');
        }
      }
      this.place = place;
      this.face(this.facing);
      const light = daylight(place);
      this.uniforms.sunlight.value.setRGB(...light.sunlight);
      this.uniforms.hazeScale.value = light.haze;
      this.uniforms.sunDisc.value = light.disc;
      this.fill.value = light.fill;
      if (this.lights || night) {
        this.lights?.dispose();
        this.lights = night && mountains ? new night.Aurora(this.renderer, this.map, mountains) : undefined;
        if (this.lights) this.dome.material.uniforms.activity = this.lights.strength;
        this.uniforms.curtains.value = this.lights?.texture ?? null;
        for (const material of this.skies) {
          const defines = material.defines ??= {};
          if (night) defines.AURORA = 1;
          else delete defines.AURORA;
          material.needsUpdate = true;
        }
        if (night) return this.refresh();
      }
      if (complete) {
        this.draw(detail.value, brightness.value);
      } else {
        this.request = undefined;
        console.warn('The photographed sky did not load', place);
        this.draw(null, null);
      }
    } finally {
      for (const picture of pictures) if (picture.status === 'fulfilled') {
        if (signal.aborted || !this.relief.mountains.value) picture.value.dispose();
        (picture.value.image as ImageBitmap).close();
      }
    }
  }

  /** Turns the sun and the sky to a wave that breaks this way, or to a ride with no wave. */
  face(facing: Facing): void {
    this.facing = facing;
    const { skySide, skyTurn, sun } = this.uniforms;
    const [x, y, z] = daylight(this.place).sun;
    skySide.value = facing || 1;
    // On the beach at night look through the gap between the high peaks.
    skyTurn.value = facing ? 0 : this.place === 'aurora' ? 312 * Math.PI / 180 : TURNED;
    const [cos, sin] = [Math.cos(skyTurn.value), Math.sin(skyTurn.value)];
    sun.value.set(x * cos + z * sin, y, (z * cos - x * sin) * skySide.value);
  }

  /** The light all round, for the way the sky is turned now. */
  get light(): Texture {
    let map = this.around.get(this.facing);
    if (!map) {
      map = this.pmrem.fromScene(this.reflectionScene, 0, 1, 20);
      this.around.set(this.facing, map);
      this.renderer.setRenderTarget(null);
    }
    return map.texture;
  }
}
