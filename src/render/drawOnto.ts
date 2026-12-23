import {
  DoubleSide, GLSL3, LinearFilter, LinearMipmapLinearFilter, Mesh, NoBlending, OrthographicCamera, RGBAFormat, Scene, ShaderMaterial, WebGLRenderTarget,
  type BufferGeometry, type IUniform, type Texture, type WebGLRenderer,
} from 'three';
import { fullscreen, paint } from './passes.ts';
import { GROW_EDGES } from './shaders/bumps.ts';

/**
 * Draws two pictures for a shape, once, with a shader that knows where on the shape each pixel is. The first holds colour
 * and roughness, the second slopes. So a shape has maps as fine as you like, and nothing to download.
 */
export function drawOnto(
  renderer: WebGLRenderer, shape: BufferGeometry, vertexShader: string, fragmentShader: string, uniforms: Record<string, IUniform>, wide: number, high: number,
): Texture[] {
  const target = (last: boolean) => new WebGLRenderTarget(wide, high, {
    count: 2, format: RGBAFormat, depthBuffer: false, magFilter: LinearFilter, minFilter: last ? LinearMipmapLinearFilter : LinearFilter, generateMipmaps: last, anisotropy: last ? 4 : 1,
  });
  const [first, second] = [target(true), target(false)];
  const material = new ShaderMaterial({
    glslVersion: GLSL3, vertexShader, fragmentShader, side: DoubleSide, depthTest: false, depthWrite: false, blending: NoBlending, uniforms,
  });
  const flat = new Mesh(shape, material);
  flat.frustumCulled = false;
  const stage = new Scene();
  stage.add(flat);
  const clear = renderer.getClearAlpha();
  renderer.setClearAlpha(0);
  renderer.setRenderTarget(first);
  renderer.render(stage, new OrthographicCamera());
  const pictures = { look: { value: null as Texture | null }, slopes: { value: null as Texture | null }, far: { value: 1 } };
  const grow = fullscreen(GROW_EDGES, pictures);
  let [from, to] = [first, second];
  for (const far of [1, 2, 4, 8]) {
    [pictures.look.value, pictures.slopes.value] = from.textures;
    pictures.far.value = far;
    paint(renderer, grow, to);
    [from, to] = [to, from];
  }
  renderer.setRenderTarget(null);
  renderer.setClearAlpha(clear);
  material.dispose();
  grow.dispose();
  second.dispose();
  return first.textures;
}
