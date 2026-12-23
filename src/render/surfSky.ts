import {
  BackSide, Color, GLSL3, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, PMREMGenerator, RepeatWrapping, RGBAFormat, Scene,
  ShaderMaterial, SphereGeometry, Vector3, WebGLRenderTarget, type Texture, type WebGLRenderer,
} from 'three';
import { fullscreen, paint } from './passes.ts';
import { COMMON } from './shaders/common.ts';
import { SKY_BAKE, SKY_FRAGMENT, SKY_LOOKUP, SKY_VERTEX } from './shaders/sky.ts';
import { SUN, SUNLIGHT } from './surfSun.ts';

/** The sky, the sun and the far shore over a surfed wave. Drawn once when the page opens. */
export class SurfSky {
  /** The sun and the sky as every shader in surf mode reads them. */
  readonly uniforms = {
    skyMap: { value: null as Texture | null },
    skySide: { value: 1 },
    sun: { value: new Vector3(...SUN) },
    sunlight: { value: new Color(...SUNLIGHT) },
  };
  readonly dome: Mesh;
  /** Light from all round for the rider and the board, for a wave that breaks to the right and to the left. */
  private readonly around: Record<1 | -1, Texture>;

  constructor(renderer: WebGLRenderer) {
    const { uniforms } = this;
    const map = new WebGLRenderTarget(4096, 1024, {
      format: RGBAFormat, type: HalfFloatType, wrapS: RepeatWrapping, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, depthBuffer: false,
    });
    const once = fullscreen(COMMON + SKY_BAKE, { sun: { value: new Vector3(...SUN) } });
    paint(renderer, once, map);
    renderer.setRenderTarget(null);
    once.dispose();
    uniforms.skyMap.value = map.texture;
    this.dome = new Mesh(new SphereGeometry(1, 32, 24), new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: SKY_VERTEX, fragmentShader: COMMON + SKY_LOOKUP + SKY_FRAGMENT, uniforms, side: BackSide, depthWrite: false,
    }));
    this.dome.frustumCulled = false;
    // After the water, so the card only draws the part that shows.
    this.dome.renderOrder = 1;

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
    const drawn = (side: 1 | -1) => {
      this.turn(side);
      return pmrem.fromScene(alone, 0, 1, 20).texture;
    };
    this.around = { 1: drawn(1), [-1]: drawn(-1) } as Record<1 | -1, Texture>;
    pmrem.dispose();
    around.geometry.dispose();
    around.material.dispose();
    this.turn(1);
  }

  /** Turns the sun and the sky to a wave that breaks this way. Returns the light all round. */
  turn(side: 1 | -1): Texture {
    this.uniforms.skySide.value = side;
    this.uniforms.sun.value.set(SUN[0], SUN[1], SUN[2] * side);
    return this.around?.[side];
  }
}
