import {
  BackSide, DirectionalLight, GLSL3, HalfFloatType, type Group, type Material, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, PointLight, Scene,
  ShaderMaterial, SphereGeometry, SpotLight, Vector2, Vector3, Vector4, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { buildBoard, surfBoard } from '../sim/boardShape.ts';
import { geared } from '../sim/surf/gear.ts';
import { defaultTuning } from '../sim/tuning.ts';
import { boardMesh } from './boardMesh.ts';
import { attention, beachCentre, resting } from './body/beach.ts';
import { Wardrobe } from './body/model.ts';
import type { Showing } from './dress.ts';
import { fullscreen, paint } from './passes.ts';
import { FINISH } from './shaders/camera.ts';
import { COMMON } from './shaders/common.ts';
import { SKY_LOOKUP } from './shaders/sky.ts';
import type { Sky } from './sky.ts';

const ACROSS = 0.737;
const ZERO = new Vector3();
const MIN_SIZE = new Vector2(1, 1);

/** Damp sand, a shallow wash and parallel lines of foam out to the horizon. */
function beach(time: { value: number }, sky: Sky) {
  const material = new MeshStandardMaterial({ roughness: 0.82 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.seconds = time;
    Object.assign(shader.uniforms, sky.uniforms);
    shader.vertexShader = 'varying vec3 beachAt;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      #include <project_vertex>
      beachAt = (modelMatrix * vec4(position, 1.0)).xyz;`);
    shader.fragmentShader = 'varying vec3 beachAt; uniform float seconds;\n' + shader.fragmentShader
      .replace('#include <common>', `#include <common>
        #ifdef AURORA
        ${SKY_LOOKUP}
        #endif
        float grain(vec2 p) { vec3 v = fract(p.xyx * vec3(0.123, 0.312, 0.211)); v += dot(v, v.yzx + 33.33); return fract((v.x + v.y) * v.z); }
        float swell(vec2 p) {
          vec2 i = floor(p), f = smoothstep(0.0, 1.0, fract(p));
          return mix(mix(grain(i), grain(i + vec2(1, 0)), f.x), mix(grain(i + vec2(0, 1)), grain(i + 1.0), f.x), f.y);
        }`)
      .replace('#include <opaque_fragment>', `
        #ifdef AURORA
        vec3 way = normalize(beachAt - cameraPosition);
        way.y = abs(way.y + 0.16 * (glitter - 0.5) + 0.13 * (tide - 0.5));
        outgoingLight = outgoingLight * mix(0.38, 0.18, smoothstep(0.0, 20.0, depth))
          + sky(normalize(way), 4.0) * smoothstep(-1.0, 9.0, depth) * (0.32 + ripples);
        #endif
        #include <opaque_fragment>`)
      .replace('#include <color_fragment>', `
        vec2 p = beachAt.xz;
        float grit = swell(p * 4.0) * 0.24 + grain(floor(p * 260.0)) * 0.14;
        float ripples = swell(p * vec2(13.0, 2.0) - 0.5 * seconds) * 0.5 + swell(p * vec2(30, 8)) * 0.25 + 0.25 * grit;
        float far = -p.x + 0.16 * p.y + 0.24 * sin(p.y * 1.4) + 0.28 * ripples;
        float depth = far - 3.8 - 0.44 * sin(seconds * 1.2 + p.y * 0.25);
        vec3 sand = vec3(0.56, 0.419, 0.27) * (0.8 + grit - 0.32 * smoothstep(1.5, 3.8, far));
        vec3 sea = mix(vec3(0.06, 0.34, 0.34), vec3(0.038, 0.12, 0.145), smoothstep(0.0, 12.0, depth));
        float tide = swell(p * vec2(0.81, 0.58) + 0.1 * seconds);
        float waves = sin(2.2 * far + seconds * 2.1 + ripples + 1.2 * tide);
        float glitter = swell(p * vec2(27.0, 3.2) + vec2(1.3, 0.7) * seconds);
        sea *= 0.8 + 0.4 * tide;
        sea += vec3(0.19, 0.24, 0.27) * smoothstep(0.67, 1.0, glitter) * (1.0 - smoothstep(6.0, 26.0, far));
        sea *= 0.75 + 0.38 * ripples + 0.12 * waves;
        float foam = max(1.0 - smoothstep(0.07, 0.65, depth), smoothstep(0.88, 1.18, waves + ripples * 0.41 + 0.34 * (tide - 0.45)));
        sea = mix(sea, vec3(0.83, 0.88, 0.85), foam * (0.18 + ripples + 0.25 * glitter) * (1.0 - smoothstep(5.0, 20.0, far)));
        sea = mix(sea, vec3(0.195, 0.29, 0.355), smoothstep(14.0, 110.0, far));
        diffuseColor.rgb = mix(sand, sea, smoothstep(-0.03, 0.035, depth));
      `);
  };
  const floor = new Mesh(new PlaneGeometry(1200, 1200), material);
  floor.rotation.x = -Math.PI / 2;
  sky.underLights(material);
  floor.receiveShadow = true;
  return floor;
}

/** A surfer and a board on the beach, close enough to see their face, for the menus. */
export class Showroom {
  private readonly renderer: WebGLRenderer;
  private readonly sky: Sky;
  private readonly scene = new Scene();
  private readonly sun = new DirectionalLight();
  private readonly key = new PointLight();
  private readonly rim = new SpotLight(0xffffff, 1, 0, 0.68, 0.92);
  private readonly camera = new PerspectiveCamera(28, 1, 0.04, 610);
  private readonly time = { value: 0 };
  private readonly picture = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 2 });
  private readonly portrait = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 });
  private readonly bounds = new Vector4();
  private readonly headCentre = new Vector3();
  private readonly finish = fullscreen(FINISH, {
    portrait: { value: this.portrait.texture }, bounds: { value: this.bounds },
    picture: { value: this.picture.texture }, exposure: { value: 0.62 }, time: this.time, sharp: { value: 0.16 },
    shutter: { value: 0 }, spills: { value: 0 }, jitter: { value: new Vector2() }, reach: { value: new Vector2() },
    movedMap: { value: null }, depthMap: { value: null }, spill: { value: null },
  });
  private board?: Group;
  private boardId?: Showing['board'];
  private length = 0;
  private focus?: number;
  private readonly wardrobe: Wardrobe;
  private readonly size = new Vector2();

  constructor(renderer: WebGLRenderer, sky: Sky) {
    this.renderer = renderer;
    this.finish.defines.PORTRAIT = 1;
    this.wardrobe = Wardrobe.for(renderer);
    this.sky = sky;
    const { sun, scene } = this;
    this.key.position.set(0.55, 2.0, 1.75);
    this.key.color.setRGB(0.37, 0.79, 0.89);
    this.rim.position.set(-1.25, 2.28, 1.04);
    this.rim.target.position.set(0, 1.5, 0);
    this.rim.castShadow = true;
    this.rim.shadow.mapSize.set(768, 768);
    this.rim.shadow.normalBias = 0.002;
    this.rim.shadow.bias = -0.0004;
    this.rim.shadow.camera.near = 0.7;
    this.rim.shadow.camera.far = 4;
    scene.add(this.rim, this.rim.target);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1536, 1536);
    Object.assign(sun.shadow.camera, { left: -1.9, right: 1.9, top: 1.9, bottom: -1.9, near: 16, far: 24 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.normalBias = 0.0012;
    sun.shadow.radius = 2.3;
    sun.shadow.bias = -0.00026;
    sun.target.position.set(0, 1, -0.32);
    const dome = new Mesh(new SphereGeometry(500, 32, 24), new ShaderMaterial({
      glslVersion: GLSL3, uniforms: sky.uniforms, side: BackSide, depthWrite: false,
      vertexShader: 'out vec3 way; void main(){ way = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); }',
      fragmentShader: `${COMMON}${SKY_LOOKUP}
        in vec3 way; out vec4 colour;
        void main(){ colour = vec4(sky(normalize(way), 0.7), 1.0); }`,
    }));
    const soft = dome.material;
    scene.onBeforeRender = () => { dome.material = sky.backdrop ?? soft; };
    dome.renderOrder = 1;
    scene.add(sun, sun.target, dome, beach(this.time, sky));
  }

  private standBoard({ rider, board }: Showing): void {
    if (this.boardId === board) return;
    if (this.board) {
      this.board.removeFromParent();
      const materials = new Set<Material>();
      this.board.traverse((part) => {
        if (!(part instanceof Mesh)) return;
        part.geometry.dispose();
        materials.add(part.material);
      });
      for (const material of materials) material.dispose();
    }
    const tuning = geared(defaultTuning(), rider, board);
    this.length = tuning.boardLength;
    this.board = boardMesh(buildBoard(surfBoard(tuning)), this.length, this.renderer, board);
    this.board.rotation.set(0.065, Math.PI - 0.24, Math.PI / 2, 'YXZ');
    this.board.position.set(-0.14, this.length / 2 - 0.035, -ACROSS);
    this.boardId = board;
    this.scene.add(this.board);
  }

  render(showing: Showing, dt: number, fine: boolean, ratio: number): void {
    const { sky, renderer, sun, scene, camera, time, wardrobe } = this;
    void wardrobe.wear(showing.rider);
    const model = wardrobe.model;
    time.value += dt;
    const t = time.value;
    const fresh = model && model.group.parent !== scene;
    if (model) {
      if (fresh) {
        scene.add(model.group);
        model.leash.group.visible = false;
        model.plain(false);
      }
      const gaze = attention(model.body.rider, t);
      model.skeleton.solve(resting(model.skeleton, model.body.rider, t, gaze));
      model.gaze.value.set(gaze.x, gaze.y).multiplyScalar(0.07 / 180);
      model.move(gaze.blink, true, gaze.feeling);
      model.shorts?.follow(undefined, ZERO, !!fresh, dt);
      model.hair.follow(model.head, ZERO, [0, 0, 0.06 * Math.sin(t * 1.4)], !!fresh, dt);
      if (model.body.rider === showing.rider) this.standBoard(showing);
    }
    const target = showing.focus === 'board' ? 1 : 0;
    this.focus = this.focus === undefined ? target : this.focus + (target - this.focus) * (1 - Math.exp(-6 * dt));
    const f = this.focus;
    const { x, y } = renderer.getSize(this.size).multiplyScalar(ratio).floor().max(MIN_SIZE);
    const aspect = x / y;
    const wide = Math.min(1, Math.max(0, (aspect - 0.75) / 0.7));
    const span = (1 - f) * (1.52 - 0.26 * wide) + f * (Math.max(1.85, this.length) + 0.29) * (1.58 - 0.58 * wide);
    const high = (1 - f) * (1.37 - 0.035 * wide) + f * (this.length * 0.5 - (1 - wide) * span * 0.19);
    const centre = beachCentre(model?.body.rider ?? showing.rider);
    const z = wide * aspect * span * (0.165 - 0.085 * f) + (1 - wide) * (centre * (1 - f) - ACROSS * f);
    camera.aspect = aspect;
    camera.position.set(span / (2 * Math.tan(camera.fov * Math.PI / 360)), high + 0.065, z);
    camera.lookAt(0, high, z);
    camera.updateProjectionMatrix();
    sky.face(0);
    scene.environment = sky.light;
    // Keep the sun on the seaward side, high enough to shade the sockets
    // and chin. A cooler strip of sky catches the opposite shoulder.
    sun.position.copy(sky.uniforms.sun.value);
    sun.position.y = Math.max(sun.position.y, 0.47);
    sun.position.x = Math.max(sun.position.x, 0.62);
    sun.position.normalize().multiplyScalar(20).add(sun.target.position);
    sun.color.copy(sky.uniforms.sunlight.value);
    scene.environmentIntensity = sky.night ? 0.78 : 0.98;
    this.rim.color.setRGB(5.4, 6.7, 7.8);
    if (sky.night) {
      // Light reflected from the snow reaches the side of the face turned away from the moon.
      sun.position.set(0.39, 0.58, -0.71).normalize().multiplyScalar(20).add(sun.target.position);
      sun.color.setRGB(1.12, 1.42, 2.1);
      this.rim.color.setRGB(0.59, 2.19, 2.55);
      if (!this.key.parent) scene.add(this.key);
    }
    if (!sky.night && this.key.parent) this.key.removeFromParent();
    this.finish.uniforms.exposure.value = sky.night ? 0.62 * sky.exposure : 0.62;
    this.picture.setSize(x, y);
    renderer.setRenderTarget(this.picture);
    renderer.render(scene, camera);
    // Spend four shading samples per pixel on the head. Snap the crop to whole
    // pixels. Dense displays can show those samples directly, up to 4K.
    this.bounds.set(0, 0, 0, 0);
    if (model && fine) {
      const centre = this.headCentre.copy(model.body.joints.eyeR);
      centre.z = 0;
      centre.x -= 0.045;
      centre.applyMatrix4(model.head).project(camera);
      const side = Math.min(544, Math.ceil(y * 0.47));
      const left = Math.round((1 + centre.x) * x * 0.5 - side / 2);
      const bottom = Math.round((1 + centre.y) * y * 0.5 - side / 2);
      this.bounds.set(left / x, bottom / y, x / side, y / side);
      this.portrait.setSize(side * 2, side * 2);
      camera.setViewOffset(x, y, left, y - bottom - side, side, side);
      sun.shadow.autoUpdate = this.rim.shadow.autoUpdate = false;
      renderer.setRenderTarget(this.portrait);
      renderer.render(scene, camera);
      sun.shadow.autoUpdate = this.rim.shadow.autoUpdate = true;
      camera.clearViewOffset();
    }
    paint(renderer, this.finish, null);
  }
}
