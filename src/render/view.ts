import { Color, DirectionalLight, type Material, Mesh, Vector3, WebGLRenderer } from 'three';
import { buildBoard, surfBoard } from '../sim/boardShape.ts';
import type { Tuning } from '../sim/tuning.ts';
import { TOW_HEIGHT } from '../sim/world.ts';
import { boardMesh } from './boardMesh.ts';
import { Wardrobe } from './body/model.ts';
import { ChaseCamera } from './camera.ts';
import type { Dress, Showing } from './dress.ts';
import { Film } from './film.ts';
import { KiteFigure, WindStreaks } from './kite.ts';
import { Mirror } from './mirror.ts';
import { Motion } from './motion.ts';
import { PaddleCamera } from './paddler.ts';
import type { Pose } from './pose.ts';
import { RiderFigure } from './rider.ts';
import { Showroom } from './showroom.ts';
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
import { emptySample } from '../sim/water.ts';
import { waveHeight } from '../sim/waves.ts';

/** Cap the ride and the wide beach view at 1080p worth of pixels. */
const MOST_PIXELS = 1920 * 1080;

/** Draws the ride. It reads poses and never touches the physics. */
export class View {
  readonly renderer: WebGLRenderer;
  readonly chase = new ChaseCamera();
  private readonly surfWave: SurfWaveSurface;
  private readonly quality = new SurfQuality();
  /** The menu draws a face up close, so it has to find for itself what the computer keeps up with. */
  private readonly menuQuality = new SurfQuality();
  private readonly surfCamera = new SurfCamera();
  private readonly spray: SurfSpray;
  readonly film: Film;
  private readonly surfer: SurferFigure;
  private readonly paddleCamera = new PaddleCamera();
  private readonly rider: RiderFigure;
  private readonly tow = new Tow(TOW_HEIGHT);
  private readonly kite = new KiteFigure();
  private readonly streaks: WindStreaks;
  private readonly motion = new Motion();
  private readonly mirror = new Mirror();
  private readonly sample = emptySample();
  private readonly wake = new Wake();
  private readonly towWake = new Wake(0.5);
  private readonly wakes = new WakeMap([this.wake, this.towWake]);
  private readonly sun = new DirectionalLight();
  private readonly sky: Sky;
  /** The share of the sun and of the sky that reaches the rider. */
  private readonly sunHere = new Color(1, 1, 1);
  private open = 1;
  private readonly waterLook: WaterLook;
  private readonly water: WaterSurface;
  private board;
  private ropeLength: number;
  private readonly tuning: Tuning;
  private restarts = -1;
  private plain = false;
  private dressed: Dress = { rider: 'maya', board: 'shortboard', place: null };
  private readonly showroom: Showroom;
  private rideRatio = 1;
  private menuRatio = 1;

  constructor(canvas: HTMLCanvasElement, tuning: Tuning, surfing: boolean) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.rider = new RiderFigure(this.renderer);

    const { motion, sun } = this;
    this.sky = new Sky(this.renderer, motion);
    this.film = new Film(this.renderer, motion, this.mirror);
    const { things, nature, flying } = this.film;
    this.waterLook = new WaterLook(this.renderer, this.sky, motion, this.mirror, sun);
    this.water = new WaterSurface(this.waterLook, this.wakes);
    this.surfWave = new SurfWaveSurface(this.waterLook);
    this.sky.underLights(this.surfWave.mesh.material);
    this.spray = new SurfSpray(this.sky, motion, this.film, this.waterLook);
    this.streaks = new WindStreaks(motion, this.film);

    sun.color.setRGB(...SUNLIGHT);
    sun.castShadow = true;
    // Tight round the rider, so a shadow meets what throws it.
    sun.shadow.mapSize.set(2048, 2048);
    const reach = sun.shadow.camera;
    reach.left = reach.bottom = -3;
    reach.right = reach.top = 3;
    reach.near = 16;
    reach.far = 30;
    sun.shadow.bias = -0.00017;
    sun.shadow.normalBias = 0.003;
    things.add(sun, sun.target);

    const shape = buildBoard(surfing ? surfBoard(tuning) : tuning);
    this.surfer = new SurferFigure(this.renderer, shape, tuning.boardLength);
    this.ropeLength = tuning.ropeLength;
    this.tuning = tuning;
    this.board = boardMesh(shape, tuning.boardLength, this.renderer, this.dressed.board, Wardrobe.for(this.renderer).contact.soles);
    things.add(this.board, this.rider.group, this.surfer.group, this.tow.group, this.kite.group);
    nature.add(this.surfWave.mesh, this.water.mesh, this.sky.dome);
    flying.add(this.spray.wash, this.spray.fan.mesh, this.spray.drops, this.streaks.lines);
    this.sizeBoard(tuning);
    this.showroom = new Showroom(this.renderer, this.sky);
    this.resize();
  }

  /** Changes who rides, on what, and where. Call it before a ride begins, and rebuild() after it if the board changed. */
  dress(dress: Dress): void {
    this.dressed = { ...dress };
    this.surfer.wear(dress.rider);
    this.sky.go(dress.place);
    this.waterLook.go(dress.place);
  }

  /** Draws a surfer and a board on the beach instead of the ride. */
  show(showing: Showing, dt: number): void {
    this.sky.shine(dt, this.chase.calm);
    this.menuQuality.look(dt);
    const { pixels, fine: smooth } = this.menuQuality.step;
    const fine = smooth && this.quality.step.fine;
    const ratio = (fine ? this.menuRatio : this.rideRatio) * pixels;
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    this.showroom.render(showing, dt, fine, this.rideRatio * pixels);
  }

  /** A new board shape or rope length needs new drawings. */
  rebuild(tuning: Tuning, surfing: boolean): void {
    const shape = buildBoard(surfing ? surfBoard(tuning) : tuning);
    this.surfer.setBoard(shape, tuning.boardLength);
    this.ropeLength = tuning.ropeLength;
    this.film.things.remove(this.board);
    const materials = new Set<Material>();
    this.board.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      part.geometry.dispose();
      materials.add(part.material);
    });
    for (const material of materials) material.dispose();
    this.board = boardMesh(shape, tuning.boardLength, this.renderer, this.dressed.board, Wardrobe.for(this.renderer).contact.soles);
    this.film.things.add(this.board);
    this.sizeBoard(tuning);
  }

  private sizeBoard({ boardLength, boardWidth }: Tuning): void {
    this.waterLook.uniforms.boardSize.value.set(boardLength / 2, 0.03, boardWidth / 2);
  }

  /** Draws surf mode as lightly as it can. Otherwise it only leaves things out when the computer can't keep up. */
  lighter(on: boolean): void {
    this.quality.choose(on);
    this.menuQuality.choose(on);
  }

  resize(): void {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const limit = Math.sqrt(MOST_PIXELS / (width * height));
    this.rideRatio = Math.min(window.devicePixelRatio, limit);
    this.menuRatio = Math.min(window.devicePixelRatio, 2 * limit);
    this.renderer.setPixelRatio(this.rideRatio);
    this.renderer.setSize(width, height, false);
    this.chase.camera.aspect = width / height;
    this.chase.camera.updateProjectionMatrix();
  }

  /** Gets the next wave ready, or brings the light for this one, a part at a time. Call it once a picture. */
  prepare(sheet: SurfSheet): void {
    this.surfWave.prepare(sheet, this.renderer);
  }

  render(pose: Pose, dt: number): void {
    if (this.renderer.getPixelRatio() !== this.rideRatio) this.renderer.setPixelRatio(this.rideRatio);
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
      this.surfWave.seeThrough(hips.clone().setY(hips.y + 0.1), pose.mode === 'riding' ? this.surfCamera.covered : 0);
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
    // Under the lip, and behind a wave that hides the sun, it is darker and greener.
    const lit = this.surfWave.lightAt(...pose.riderPos, pose.time);
    const soon = restarted ? 1 : 1 - Math.exp(-9 * dt);
    this.sunHere.lerp(lit.sun, soon);
    this.open += (lit.open - this.open) * soon;
    this.sun.color.copy(this.sky.uniforms.sunlight.value).multiply(this.sunHere);
    // An eye gets used to the dark of the tube, but slowly.
    this.film.opened += (this.sky.exposure * (1 + 0.45 * (1 - lit.open)) - this.film.opened) * (restarted ? 1 : 1 - Math.exp(-1.2 * dt));
    this.film.things.environmentIntensity = 0.25 + 0.75 * this.open;
    if (this.sky.night) {
      this.film.things.environmentIntensity = 0.39 + 0.21 * this.open;
      this.sun.color.setRGB(0.64, 1.24, 2.15).multiply(this.sunHere);
    }
    this.quality.look(dt);
    const { pixels, fine, whitewater } = this.quality.step;
    this.film.scale = pixels;
    this.film.spills = whitewater;
    this.film.blur = fine && !this.chase.calm;
    const plain = !whitewater;
    if (this.plain !== plain) {
      this.plain = plain;
      this.surfer.plain(this.plain);
      this.rider.plain(this.plain);
    }
    this.waterLook.uniforms.fine.value = fine ? 1 : 0;
    this.surfWave.heap(whitewater);
    this.waterLook.look(camera, this.board, pose.time);
    this.spray.look(camera.position, this.sunHere, this.open, this.film.blur, this.sky.night ? 1 : this.dressed.place === 'lofoten' ? 0.52 : 0);
    const curtains = this.sky.shine(dt, this.chase.calm, fine, this.film.things, this.board.position);
    this.film.things.environment = this.sky.light;
    this.film.shoot(camera, surfing ? this.surfWave.cloud : null, { rider: hips, ...this.waterBy(pose, originX) }, pose.time, originX, curtains);
  }

  /** The nearest water to the board, and the way it faces. */
  private waterBy(pose: Pose, originX: number): { water: Vector3; out: Vector3 } {
    const [x, y, z] = pose.boardPos;
    if (pose.wave) {
      const { sample } = this;
      pose.wave.sample(x, y, z, pose.time, sample);
      const out = new Vector3(...sample.normal).normalize();
      return { water: new Vector3(x - originX, y, z).addScaledVector(out, sample.depth), out };
    }
    const at = (dx: number, dz: number) => waveHeight(pose.sea, x + dx, z + dz);
    return { water: new Vector3(x - originX, at(0, 0), z), out: new Vector3(at(-0.5, 0) - at(0.5, 0), 1, at(0, -0.5) - at(0, 0.5)).normalize() };
  }

  /** Where the kite is on screen, from -1 to 1 each way, and whether it's in the picture. */
  findKite(pose: Pose): { x: number; y: number; seen: boolean } {
    return this.find(pose, pose.kitePos);
  }

  /** The same for the surfer. */
  findRider(pose: Pose): { x: number; y: number; seen: boolean } {
    return this.find(pose, pose.riderPos);
  }

  private find(pose: Pose, [x, y, z]: Pose['riderPos']): { x: number; y: number; seen: boolean } {
    const { camera } = this.chase;
    const at = new Vector3(x - Math.round(pose.boardPos[0] / 200) * 200, y, z);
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
