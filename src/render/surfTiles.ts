import {
  HalfFloatType, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType, Vector3, WebGL3DRenderTarget, WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { fullscreen, paint } from './passes.ts';
import { COMMON } from './shaders/common.ts';
import { FOAM_TILE, HEAP_TILE, RIB_TILE, RIPPLE_TILE } from './shaders/tiles.ts';

const DEEP = 64;

/** Ripples, foam and lumps of whitewater, as pictures that repeat without a seam. The card draws them once, when the page opens. */
export function surfTiles(renderer: WebGLRenderer) {
  const once = (shader: string, uniforms: Record<string, { value: unknown }>, size: number, anisotropy: number, type: typeof HalfFloatType | typeof UnsignedByteType) => {
    const target = new WebGLRenderTarget(size, size, {
      format: RGBAFormat, type, wrapS: RepeatWrapping, wrapT: RepeatWrapping, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
      generateMipmaps: true, depthBuffer: false, anisotropy,
    });
    const material = fullscreen(COMMON + shader, uniforms);
    paint(renderer, material, target);
    material.dispose();
    return target.texture;
  };
  const ripple = once(RIPPLE_TILE, { seed: { value: 3 }, band: { value: new Vector3(2, 90, 1) } }, 512, 2, HalfFloatType);
  const ribs = once(RIB_TILE, {}, 512, 2, UnsignedByteType);
  const foam = once(FOAM_TILE, {}, 1024, 2, UnsignedByteType);
  const heap = new WebGL3DRenderTarget(DEEP, DEEP, DEEP, {
    format: RGBAFormat, type: UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, wrapS: RepeatWrapping, wrapT: RepeatWrapping,
  });
  heap.texture.wrapR = RepeatWrapping;
  const slice = fullscreen(COMMON + HEAP_TILE, { layer: { value: 0 } });
  for (let i = 0; i < DEEP; i++) {
    slice.uniforms.layer.value = (i + 0.5) / DEEP;
    paint(renderer, slice, heap, i);
  }
  slice.dispose();
  renderer.setRenderTarget(null);
  return { ripple, ribs, foam, heap: heap.texture };
}
