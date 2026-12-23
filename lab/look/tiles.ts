import {
  GLSL3, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, RepeatWrapping,
  RGBAFormat, Scene, ShaderMaterial, UnsignedByteType, WebGL3DRenderTarget, WebGLRenderTarget, type IUniform, type WebGLRenderer,
} from 'three';
import { COMMON } from './shaders/common.ts';
import { SKY_BAKE } from './shaders/sky.ts';
import { FOAM_TILE, FULLSCREEN, HEAP_TILE, RIPPLE_TILE } from './shaders/tiles.ts';
import type { Vector3 } from 'three';

const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
const square = new Mesh(new PlaneGeometry(2, 2));
square.frustumCulled = false;
const stage = new Scene();
stage.add(square);

export function fullscreen(fragmentShader: string, uniforms: Record<string, IUniform>, defines: Record<string, string> = {}): ShaderMaterial {
  return new ShaderMaterial({ glslVersion: GLSL3, vertexShader: FULLSCREEN, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false, blending: NoBlending });
}

/** Runs one shader over a whole picture. */
export function paint(renderer: WebGLRenderer, material: ShaderMaterial, target: WebGLRenderTarget | null, layer = 0): void {
  square.material = material;
  renderer.setRenderTarget(target, layer);
  renderer.render(stage, flat);
}

/** Everything that is drawn once when the page opens. */
export function makeTiles(renderer: WebGLRenderer, sun: Vector3) {
  const tile = (size: number, type: typeof HalfFloatType | typeof UnsignedByteType) => {
    const target = new WebGLRenderTarget(size, size, {
      format: RGBAFormat, type, wrapS: RepeatWrapping, wrapT: RepeatWrapping, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
      generateMipmaps: true, depthBuffer: false, anisotropy: 8,
    });
    return target;
  };
  const ripple = tile(512, HalfFloatType);
  paint(renderer, fullscreen(COMMON + RIPPLE_TILE, { seed: { value: 3 }, band: { value: { x: 2, y: 90, z: 1 } } }), ripple);
  const foam = tile(1024, UnsignedByteType);
  paint(renderer, fullscreen(COMMON + FOAM_TILE, {}), foam);
  const sky = new WebGLRenderTarget(4096, 1024, {
    format: RGBAFormat, type: HalfFloatType, wrapS: RepeatWrapping, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, depthBuffer: false,
  });
  paint(renderer, fullscreen(COMMON + SKY_BAKE, { sun: { value: sun } }), sky);
  const size = 64;
  const heap = new WebGL3DRenderTarget(size, size, size, {
    format: RGBAFormat, type: UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false,
    wrapS: RepeatWrapping, wrapT: RepeatWrapping,
  });
  heap.texture.wrapR = RepeatWrapping;
  const slice = fullscreen(COMMON + HEAP_TILE, { layer: { value: 0 } });
  for (let i = 0; i < size; i++) {
    slice.uniforms.layer.value = (i + 0.5) / size;
    paint(renderer, slice, heap, i);
  }
  renderer.setRenderTarget(null);
  return { ripple: ripple.texture, foam: foam.texture, sky: sky.texture, heap: heap.texture };
}

