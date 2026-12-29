import {
  AdditiveBlending, Color, DoubleSide, FogExp2, GLSL3, HalfFloatType, LinearMipmapLinearFilter, InstancedMesh, OrthographicCamera, PlaneGeometry, PointLight,
  Scene, ShaderMaterial, type Texture, Vector3, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { fullscreen, paint } from '../passes.ts';
import { CURTAIN, GLOW, NIGHT } from '../shaders/aurora.ts';
import { daylight } from '../sun.ts';

export { COAST } from '../shaders/aurora.ts';

const moon = daylight('aurora');

export class Aurora {
  private readonly air = new FogExp2(0x0b1c2f, 0.068);
  private readonly rim = new PointLight();
  private readonly camera = new OrthographicCamera();
  private readonly scene = new Scene();
  private readonly seconds = { value: 0 };
  readonly strength = { value: 1 };
  private readonly curtain = new InstancedMesh(new PlaneGeometry(1, 1, 2048, 1), new ShaderMaterial({
    glslVersion: GLSL3, vertexShader: CURTAIN, fragmentShader: GLOW, depthTest: false, depthWrite: false,
    side: DoubleSide, forceSinglePass: true, transparent: true, blending: AdditiveBlending,
    uniforms: { seconds: this.seconds, strength: this.strength },
  }), 5);
  private readonly target = new WebGLRenderTarget(1792, 288, {
    type: HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter,
  });
  readonly texture = this.target.texture;

  constructor(renderer: WebGLRenderer, sky: WebGLRenderTarget, mountains: Texture) {
    const night = fullscreen(NIGHT, { mountains: { value: mountains }, moon: { value: new Vector3(...moon.sun) } });
    paint(renderer, night, sky);
    night.dispose();
    this.curtain.frustumCulled = false;
    this.scene.add(this.curtain);
  }

  update(dt: number, calm: boolean, light: Color, fine: boolean, things?: Scene, rider?: Vector3, side = 1) {
    const t = this.seconds.value += dt * (calm ? 0.22 : 1);
    const power = this.strength.value = 0.86 + 0.27 * Math.cos(t * 0.21) + 0.14 * Math.sin(t * 0.51);
    light.setRGB(...moon.sunlight);
    light.g += 0.085 * power;
    light.b += 0.036 * power;
    if (things && rider) {
      this.rim.position.set(1.0 + Math.sin(t * 0.18), 2.5, 6.5 * side).add(rider);
      this.rim.color.setRGB(4, 35, 22).multiplyScalar(power);
      things.fog = this.air;
      if (!this.rim.parent) things.add(this.rim);
    }
    this.target.setSize(fine ? 1792 : 1024, fine ? 288 : 192);
  }

  draw(renderer: WebGLRenderer) {
    renderer.setRenderTarget(this.target);
    if (!renderer.autoClear) renderer.clear();
    renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.target.dispose();
    if (this.rim.parent instanceof Scene) this.rim.parent.fog = null;
    this.rim.removeFromParent();
    this.curtain.dispose();
    this.curtain.material.dispose();
    this.curtain.geometry.dispose();
  }
}
