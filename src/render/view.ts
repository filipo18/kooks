import { DirectionalLight, Mesh, Vector3, WebGLRenderer } from 'three';
import { buildBoard } from '../sim/boardShape.ts';
import type { Tuning } from '../sim/tuning.ts';
import { TOW_HEIGHT } from '../sim/world.ts';
import { boardMesh } from './boardMesh.ts';
import { ChaseCamera } from './camera.ts';
import { Film } from './film.ts';
import { KiteFigure, WindStreaks } from './kite.ts';
import { Motion } from './motion.ts';
import { PaddleCamera } from './paddler.ts';
import type { Pose } from './pose.ts';
import { RiderFigure } from './rider.ts';
import { SurfCamera } from './surfCamera.ts';
import { SurferFigure } from './surfRider.ts';
import { SurfQuality } from './surfQuality.ts';
import { Sky } from './sky.ts';
import { SurfSpray } from './surfSpray.ts';
import type { SurfSheet } from './surfSheet.ts';
import { SurfWaveSurface } from './surfWave.ts';
import { SUNLIGHT } from './sun.ts';
import { Tow } from './tow.ts';
import { Wake, WakeMap } from './wake.ts';
import { WaterSurface } from './water.ts';
import { WaterLook } from './waterLook.ts';
import { waveHeight } from '../sim/waves.ts';

/** Never draw more than a 1080p screen's worth of pixels, however sharp the display is. */
const MOST_PIXELS = 1920 * 1080;

/** Draws the ride. It reads poses and never touches the physics. */
export class View {
  readonly renderer: WebGLRenderer;
  readonly chase = new ChaseCamera();
  private readonly surfWave: SurfWaveSurface;
  private readonly quality = new SurfQuality();
  private readonly surfCamera = new SurfCamera();
  private readonly spray: SurfSpray;
  readonly film: Film;
  private readonly surfer = new SurferFigure();
  private readonly paddleCamera = new PaddleCamera();
  private readonly rider = new RiderFigure();
  private readonly tow = new Tow(TOW_HEIGHT);
  private readonly kite = new KiteFigure();
  private readonly streaks: WindStreaks;
  private readonly motion = new Motion();
  private readonly wake = new Wake();
  private readonly towWake = new Wake(0.5);
  private readonly wakes = new WakeMap([this.wake, this.towWake]);
  private readonly sun = new DirectionalLight();
  private readonly sky: Sky;
  private readonly waterLook: WaterLook;
  private readonly water: WaterSurface;
  private board;
  private ropeLength: number;
  private readonly tuning: Tuning;
  private restarts = -1;

  constructor(canvas: HTMLCanvasElement, tuning: Tuning) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;

    const { motion, sun } = this;
    this.sky = new Sky(this.renderer, motion);
    this.film = new Film(this.renderer, motion);
    const { things, nature, flying } = this.film;
    this.waterLook = new WaterLook(this.renderer, this.sky, motion, sun);
    this.water = new WaterSurface(this.waterLook, this.wakes);
    this.surfWave = new SurfWaveSurface(this.waterLook);
    this.spray = new SurfSpray(this.sky, motion, this.film);
    this.streaks = new WindStreaks(motion, this.film);

    sun.color.setRGB(...SUNLIGHT);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const reach = sun.shadow.camera;
    reach.left = reach.bottom = -4;
    reach.right = reach.top = 4;
    reach.near = 1;
    reach.far = 40;
    sun.shadow.bias = -0.0008;
    things.add(sun, sun.target);

    const shape = buildBoard(tuning);
    this.ropeLength = tuning.ropeLength;
    this.tuning = tuning;
    this.board = boardMesh(shape, tuning.boardLength);
    things.add(this.board, this.rider.group, this.surfer.group, this.tow.group, this.kite.group);
    nature.add(this.surfWave.mesh, this.water.mesh, this.sky.dome);
    flying.add(this.spray.drops, this.streaks.lines);
    this.resize();
  }

  /** A new board shape or rope length needs new drawings. */
  rebuild(tuning: Tuning): void {
    const shape = buildBoard(tuning);
    this.ropeLength = tuning.ropeLength;
    this.film.things.remove(this.board);
    this.board.traverse((part) => part instanceof Mesh && part.geometry.dispose());
    this.board = boardMesh(shape, tuning.boardLength);
    this.film.things.add(this.board);
  }

  /** Draws surf mode as lightly as it can. Otherwise it only leaves things out when the computer can't keep up. */
  lighter(on: boolean): void {
    this.quality.choose(on);
  }

  resize(): void {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, Math.sqrt(MOST_PIXELS / (width * height))));
    this.renderer.setSize(width, height, false);
    this.chase.camera.aspect = width / height;
    this.chase.camera.updateProjectionMatrix();
  }

  /** Gets the next wave ready, or brings the light for this one, a part at a time. Call it once a picture. */
  prepare(sheet: SurfSheet): void {
    this.surfWave.prepare(sheet, this.renderer);
  }

  render(pose: Pose, dt: number): void {
    // The picture's zero moves along with the ride, because graphics cards lose precision far from it.
    const originX = Math.round(pose.boardPos[0] / 200) * 200;
    const restarted = pose.restarts !== this.restarts;
    if (restarted) {
      this.restarts = pose.restarts;
      this.wake.clear();
      this.towWake.clear();
      this.spray.clear();
      this.surfWave.track.clear();
      this.chase.cut();
      this.motion.cut();
      this.tow.cut();
    }

    this.board.position.set(pose.boardPos[0] - originX, pose.boardPos[1], pose.boardPos[2]);
    this.board.quaternion.set(...pose.boardRot);

    const top = pose.kite
      ? new Vector3(pose.kitePos[0] - originX, pose.kitePos[1], pose.kitePos[2])
      : new Vector3(pose.towX - originX, TOW_HEIGHT, 0);
    const surfing = pose.wave !== null;
    this.rider.group.visible = this.water.mesh.visible = !surfing;
    this.surfer.group.visible = surfing;
    this.sky.face(pose.wave?.side ?? 0);
    this.film.things.environment = this.sky.light;
    (surfing ? this.surfer : this.rider).update(pose, originX, top, dt);
    const hips = new Vector3(pose.riderPos[0] - originX, pose.riderPos[1], pose.riderPos[2]);
    const line = top.clone().sub(hips);
    const slack = this.ropeLength - line.length() - pose.armsIn;
    const held = pose.roped && pose.mode === 'riding';
    this.kite.group.visible = this.streaks.lines.visible = pose.kite;
    this.tow.group.visible = this.towWake.mesh.visible = !pose.kite && !pose.wave;
    this.wake.mesh.visible = !pose.wave;
    if (pose.kite) {
      this.kite.update(pose, originX, this.rider.handle, held, this.tuning.lineLength, dt);
      this.streaks.update(pose.riderPos[0], pose.riderPos[2], originX, this.tuning.windSpeed, dt);
    } else if (!pose.wave) {
      this.tow.update(top, this.rider.handle, slack, pose.tension, held, new Vector3(-line.z, 0, line.x).normalize(), dt, (x, z) => waveHeight(pose.sea, x + originX, z));
    }

    const { boardVel: v, boardPos: p } = pose;
    const wet = pose.mode === 'riding' && pose.clearance < 0.01 ? Math.min(1, pose.speed / 5) : 0;
    const width = 0.42 + 0.5 * Math.min(1, Math.abs(pose.bank) + Math.abs(pose.slide));
    const size = Math.hypot(v[0], v[2]) || 1;
    const { camera } = this.chase;
    this.surfWave.follow(pose.wave, pose.time, pose.boardPos[2], originX, dt);
    const { sheet } = this.surfWave;
    if (sheet) {
      this.surfWave.mark(this.renderer, pose, dt);
      this.surfCamera.update(camera, pose, sheet, dt, originX, restarted);
      this.paddleCamera.update(camera, pose, dt, originX, restarted);
      this.surfCamera.keepDry(camera, pose, sheet, originX);
      this.surfWave.seeThrough(hips.clone().setY(hips.y + 0.1), this.surfCamera.covered);
    } else {
      this.wake.update(dt, p[0] - (v[0] / size) * 0.8, p[2] - (v[2] / size) * 0.8, v[0], v[2], width, wet, originX, pose.sea);
      this.towWake.update(dt, pose.towX - 0.9, 0, 1, 0, 1.3, 0.8, originX, pose.sea);
      this.chase.update(pose, dt, originX);
      this.wakes.draw(this.renderer, p[0], p[2], originX);
      this.water.follow(pose.sea, camera.position.x + originX, camera.position.z, originX);
    }
    this.spray.update(pose, sheet, dt, originX, this.renderer.domElement.height);
    this.sun.target.position.copy(hips);
    this.sun.position.copy(hips).addScaledVector(this.sky.uniforms.sun.value, 20);
    this.quality.look(dt);
    const { pixels, fine, whitewater } = this.quality.step;
    this.film.scale = pixels;
    this.film.spills = whitewater;
    this.waterLook.uniforms.fine.value = fine ? 1 : 0;
    this.surfWave.heap(whitewater);
    this.waterLook.look(camera, this.board.position, pose.time);
    this.spray.look(camera.position);
    this.film.shoot(camera, surfing ? this.surfWave.cloud : null, pose.time, originX);
  }

  /** Where the kite is on screen, from -1 to 1 each way, and whether it's in the picture. */
  findKite(pose: Pose): { x: number; y: number; seen: boolean } {
    const { camera } = this.chase;
    const at = new Vector3(pose.kitePos[0] - Math.round(pose.boardPos[0] / 200) * 200, pose.kitePos[1], pose.kitePos[2]);
    at.applyMatrix4(camera.matrixWorldInverse);
    const tall = Math.tan((camera.fov * Math.PI) / 360);
    const [across, up, away] = [at.x / (tall * camera.aspect), at.y / tall, -at.z];
    if (away > 0.1 && Math.abs(across) < away && Math.abs(up) < away) return { x: across / away, y: up / away, seen: true };
    const most = Math.max(Math.abs(across), Math.abs(up), 1e-6);
    return { x: across / most, y: up / most, seen: false };
  }

  /** The way the wind blows on screen, clockwise from straight ahead, rad. */
  windAngle(): number {
    const ahead = this.chase.camera.getWorldDirection(new Vector3());
    return Math.atan2(1, 0) - Math.atan2(ahead.z, ahead.x);
  }
}
