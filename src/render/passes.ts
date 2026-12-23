import { GLSL3, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, type IUniform, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { FULLSCREEN } from './shaders/tiles.ts';

const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
const square = new Mesh(new PlaneGeometry(2, 2));
square.frustumCulled = false;
const stage = new Scene();
stage.add(square);

/** A shader that fills a whole picture. */
export function fullscreen(fragmentShader: string, uniforms: Record<string, IUniform>): ShaderMaterial {
  return new ShaderMaterial({ glslVersion: GLSL3, vertexShader: FULLSCREEN, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending });
}

/** Runs one shader over a whole picture. Null is the screen. */
export function paint(renderer: WebGLRenderer, material: ShaderMaterial, target: WebGLRenderTarget | null, layer = 0): void {
  square.material = material;
  renderer.setRenderTarget(target, layer);
  renderer.render(stage, flat);
}
