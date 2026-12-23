import {
  BackSide, Color, GLSL3, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, LinearSRGBColorSpace, Mesh, PMREMGenerator, RepeatWrapping, RGBAFormat, Scene,
  ShaderMaterial, SphereGeometry, SRGBColorSpace, Texture, Vector3, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import type { BreakId } from '../sim/surf/breaks.ts';
import type { Motion } from './motion.ts';
import { fullscreen, paint } from './passes.ts';
import { COMMON } from './shaders/common.ts';
import { SKY_BAKE, SKY_FRAGMENT, SKY_LOOKUP, SKY_VERTEX } from './shaders/sky.ts';
import { SUN, SUNLIGHT, TURNED } from './sun.ts';

/** A wave that breaks to the right, one that breaks to the left, or no wave. */
export type Facing = 1 | -1 | 0;

const PHOTO = new URL('./sky/sky.webp', import.meta.url).href;
const BRIGHTNESS = new URL('./sky/light.png', import.meta.url).href;

async function load(url: string, colours: boolean): Promise<Texture> {
  const answer = await fetch(url);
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
    skyMap: { value: null as Texture | null },
    skySide: { value: 1 },
    skyTurn: { value: 0 },
    sun: { value: new Vector3(...SUN) },
    sunlight: { value: new Color(...SUNLIGHT) },
  };
  readonly dome: Mesh;
  /** Done when the photograph is up, or when it turns out there is none to be had. */
  readonly ready: Promise<void>;
  private readonly renderer: WebGLRenderer;
  private readonly map = new WebGLRenderTarget(4096, 1024, {
    format: RGBAFormat, type: HalfFloatType, wrapS: RepeatWrapping, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, depthBuffer: false,
  });
  /** Light from all round for things with ordinary materials. */
  private readonly around = new Map<Facing, WebGLRenderTarget>();

  constructor(renderer: WebGLRenderer, motion: Motion) {
    this.renderer = renderer;
    const { uniforms } = this;
    uniforms.skyMap.value = this.map.texture;
    this.draw(null, null);
    this.dome = new Mesh(new SphereGeometry(1, 32, 24), new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: SKY_VERTEX, fragmentShader: COMMON + SKY_LOOKUP + SKY_FRAGMENT, uniforms: { ...uniforms, ...motion.uniforms }, side: BackSide, depthWrite: false,
    }));
    this.dome.frustumCulled = false;
    // After the water, so the card only draws the part that shows.
    this.dome.renderOrder = 1;
    this.ready = Promise.all([load(PHOTO, true), load(BRIGHTNESS, false)]).then(([detail, brightness]) => {
      this.draw(detail, brightness);
      for (const picture of [detail, brightness]) {
        picture.dispose();
        (picture.image as ImageBitmap).close();
      }
    }, (reason) => console.warn('The photographed sky did not load', reason));
  }

  private draw(detail: Texture | null, brightness: Texture | null): void {
    const { renderer, uniforms } = this;
    const once = fullscreen(COMMON + SKY_BAKE, {
      detail: { value: detail }, brightness: { value: brightness }, photo: { value: detail ? 1 : 0 },
      shoreSun: { value: new Vector3(...SUN) }, shoreLight: uniforms.sunlight,
    });
    paint(renderer, once, this.map);
    once.dispose();
    const pmrem = new PMREMGenerator(renderer);
    const alone = new Scene();
    // Below the horizon is the sea: dark, green, and a little bright from the sky in it.
    const around = new Mesh(new SphereGeometry(10, 48, 32), new ShaderMaterial({
      glslVersion: GLSL3, uniforms, side: BackSide,
      vertexShader: 'out vec3 vWay; void main() { vWay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `${COMMON}${SKY_LOOKUP}
        in vec3 vWay;
        out vec4 outColour;
        void main() {
          vec3 d = normalize(vWay);
          outColour = vec4(d.y > 0.0 ? sky(d, 2.0) : mix(sky(vec3(d.x, 0.0, d.z), 6.0) * 0.5, vec3(0.03, 0.085, 0.085), smoothstep(0.0, -0.35, d.y)), 1.0);
        }`,
    }));
    alone.add(around);
    const was = uniforms.skySide.value as Facing;
    for (const facing of [1, -1, 0] as const) {
      this.face(facing);
      this.around.get(facing)?.dispose();
      this.around.set(facing, pmrem.fromScene(alone, 0, 1, 20));
    }
    pmrem.dispose();
    around.geometry.dispose();
    around.material.dispose();
    renderer.setRenderTarget(null);
    this.face(was);
  }

  /** The sky, the sun and the shore of this break. */
  go(_place: BreakId | null): void {}

  /** Turns the sun and the sky to a wave that breaks this way, or to a ride with no wave. */
  face(facing: Facing): void {
    const { skySide, skyTurn, sun } = this.uniforms;
    skySide.value = facing || 1;
    skyTurn.value = facing ? 0 : TURNED;
    const [cos, sin] = [Math.cos(skyTurn.value), Math.sin(skyTurn.value)];
    sun.value.set(SUN[0] * cos + SUN[2] * sin, SUN[1], (SUN[2] * cos - SUN[0] * sin) * skySide.value);
  }

  /** The light all round, for the way the sky is turned now. */
  get light(): Texture {
    return this.around.get(this.uniforms.skyTurn.value ? 0 : (this.uniforms.skySide.value as Facing))!.texture;
  }
}
