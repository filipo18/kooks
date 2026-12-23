import {
  GLSL3, ShaderMaterial,  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, Group, Line,
  LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshStandardMaterial, SRGBColorSpace, TubeGeometry, Vector3,
} from 'three';
import { LAID_OVER, type Film } from './film.ts';
import type { Motion } from './motion.ts';
import type { Pose } from './pose.ts';
import { OVER } from './shaders/drops.ts';
import { MOVED, MOVED_FROM } from './shaders/motion.ts';

const SEGMENTS = 14;
const UP = new Vector3(0, 1, 0);
/** Shape of a 12 square metre kite: half its arch from tip to tip, its height and its depth, m. */
const ARCH = 3.1;
const RISE = 2.1;
const CHORD = 1.9;

/** A point on the kite. `s` runs from -1 at the left tip to 1 at the right, `c` from 0 at the front to 1 at the back. */
function onKite(s: number, c: number): Vector3 {
  const angle = s * 1.42;
  const x = (Math.sin(angle) / Math.sin(1.42)) * ARCH;
  const y = (Math.cos(angle) - 1) * RISE;
  // The tips are swept back and narrow.
  const front = 0.62 * CHORD - 0.75 * Math.abs(s) ** 2.2;
  const deep = CHORD * (1 - 0.52 * Math.abs(s) ** 2.4);
  const belly = 0.22 * Math.sin(Math.PI * Math.min(1, c * 1.15)) * (1 - 0.5 * Math.abs(s));
  return new Vector3(x, y + belly, front - c * deep);
}

/** Colours that show at a glance which way the kite points: a bright front edge and an arrow towards it. */
function canopyTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ink = canvas.getContext('2d')!;
  ink.fillStyle = '#e4572e';
  ink.fillRect(0, 0, 512, 128);
  ink.fillStyle = '#f2b134';
  ink.fillRect(0, 0, 512, 34);
  ink.fillStyle = '#1d2b33';
  ink.fillRect(0, 0, 58, 128);
  ink.fillRect(454, 0, 58, 128);
  ink.fillStyle = '#f3efe4';
  ink.beginPath();
  ink.moveTo(256, 12);
  ink.lineTo(330, 108);
  ink.lineTo(256, 84);
  ink.lineTo(182, 108);
  ink.fill();
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** The kite, its four lines, and the bar. */
export class KiteFigure {
  readonly group = new Group();
  private readonly wing = new Group();
  private readonly bar: Mesh;
  private readonly lines: Line[] = [];
  private readonly loose = new Vector3();
  private wasHeld = true;
  private sag = 0;

  constructor() {
    const across = 24;
    const deep = 6;
    const points: number[] = [];
    const uvs: number[] = [];
    const faces: number[] = [];
    for (let i = 0; i <= across; i++) {
      for (let j = 0; j <= deep; j++) {
        points.push(...onKite((i / across) * 2 - 1, j / deep));
        uvs.push(i / across, 1 - j / deep);
        if (i < across && j < deep) {
          const at = i * (deep + 1) + j;
          faces.push(at, at + 1, at + deep + 1, at + 1, at + deep + 2, at + deep + 1);
        }
      }
    }
    const cloth = new BufferGeometry();
    cloth.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
    cloth.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
    cloth.setIndex(faces);
    cloth.computeVertexNormals();
    const map = canopyTexture();
    this.wing.add(new Mesh(cloth, new MeshStandardMaterial({
      map, side: DoubleSide, roughness: 0.75, emissive: new Color('#ffffff'), emissiveMap: map, emissiveIntensity: 0.28,
    })));
    const tube = new MeshStandardMaterial({ color: '#fff3d6', roughness: 0.6, emissive: '#5a5040', emissiveIntensity: 0.5 });
    const edge = new CatmullRomCurve3(Array.from({ length: 25 }, (_, i) => onKite(i / 12 - 1, 0)));
    this.wing.add(new Mesh(new TubeGeometry(edge, 48, 0.1, 8), tube));
    for (const s of [-0.62, -0.22, 0.22, 0.62]) {
      const strut = new CatmullRomCurve3(Array.from({ length: 6 }, (_, i) => onKite(s, i / 5).add(new Vector3(0, -0.04, 0))));
      this.wing.add(new Mesh(new TubeGeometry(strut, 8, 0.045, 6), tube));
    }
    this.group.add(this.wing);

    this.bar = new Mesh(new CylinderGeometry(0.017, 0.017, 0.52, 8), new MeshStandardMaterial({ color: '#1d2b33', roughness: 0.6 }));
    const float = new Mesh(new BoxGeometry(0.05, 0.1, 0.05), new MeshStandardMaterial({ color: '#d8402a' }));
    float.position.y = 0.22;
    this.bar.add(float);
    this.bar.castShadow = true;
    this.group.add(this.bar);

    for (const colour of ['#fff6dc', '#fff6dc', '#ff9d7d', '#9ad7ff']) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array((SEGMENTS + 1) * 3), 3));
      const line = new Line(geometry, new LineBasicMaterial({ color: colour }));
      line.frustumCulled = false;
      this.lines.push(line);
      this.group.add(line);
    }
  }

  /** `hands` is where the bar is held. Everything is in picture space. */
  update(pose: Pose, originX: number, hands: Vector3, held: boolean, lineLength: number, dt: number): void {
    const at = new Vector3(pose.kitePos[0] - originX, pose.kitePos[1], pose.kitePos[2]);
    const nose = new Vector3(...pose.kiteNose).normalize();
    // A bar that was let go trails behind the kite and sinks to the water.
    if (held) this.loose.copy(hands);
    else {
      this.loose.y = Math.max(0.03, this.loose.y - 2.5 * dt);
      const gap = this.loose.clone().sub(at);
      const long = gap.length();
      if (long > lineLength) this.loose.copy(at).addScaledVector(gap, lineLength / long);
      this.loose.y = Math.max(0.03, this.loose.y);
    }
    if (this.wasHeld && !held) this.sag = Math.max(this.sag, 1);
    this.wasHeld = held;
    const end = this.loose;

    const up = at.clone().sub(end).normalize();
    nose.addScaledVector(up, -nose.dot(up)).normalize();
    const right = new Vector3().crossVectors(up, nose);
    this.wing.position.copy(at);
    this.wing.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(right, up, nose));
    this.wing.updateMatrix();

    // The bar tips with the steering, and slides away along the lines as it's let out.
    const tilt = held ? pose.steering * 0.45 : 0;
    const reach = held ? 0.02 + 0.28 * (1 - pose.bar) : 0;
    const barAt = end.clone().addScaledVector(up, reach);
    const barAcross = right.clone().applyAxisAngle(nose, tilt).normalize();
    this.bar.position.copy(barAt);
    this.bar.quaternion.setFromUnitVectors(UP, barAcross.clone().negate());

    // Lines hang by about this much for the length they have to spare.
    const spare = held ? pose.slack : Math.max(0, lineLength - at.distanceTo(end));
    const wanted = Math.min(6, Math.sqrt(spare * 9)) + 0.3 * Math.exp(-pose.tension / 60);
    this.sag += (wanted - this.sag) * (1 - Math.exp(-dt / 0.08));
    const tips = [onKite(-0.8, 0.12), onKite(0.8, 0.12), onKite(-0.98, 0.8), onKite(0.98, 0.8)];
    const holds = [-0.03, 0.03, -0.25, 0.25];
    this.lines.forEach((line, i) => {
      const top = tips[i].applyMatrix4(this.wing.matrix);
      const from = i < 2 ? end.clone().addScaledVector(right, holds[i]) : barAt.clone().addScaledVector(barAcross, holds[i]);
      const points = line.geometry.attributes.position as BufferAttribute;
      for (let k = 0; k <= SEGMENTS; k++) {
        const t = k / SEGMENTS;
        const y = from.y + (top.y - from.y) * t - this.sag * (i < 2 ? 1 : 1.25) * 4 * t * (1 - t);
        points.setXYZ(k, from.x + (top.x - from.x) * t, Math.max(0.02, y), from.z + (top.z - from.z) * t);
      }
      points.needsUpdate = true;
    });
  }
}

const STREAKS = 70;
const FIELD = 60;

/** Faint streaks sliding over the water with the wind. */
export class WindStreaks {
  readonly lines: LineSegments;
  private readonly spots = Array.from({ length: STREAKS }, () => ({ x: Math.random() * FIELD, z: Math.random() * FIELD, long: 1.2 + 2.4 * Math.random(), pace: 0.35 + 0.35 * Math.random() }));
  private readonly points = new BufferAttribute(new Float32Array(STREAKS * 6), 3);

  constructor(motion: Motion, film: Film) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', this.points);
    this.lines = new LineSegments(geometry, new ShaderMaterial({
      glslVersion: GLSL3, uniforms: { ...motion.uniforms, ...film.behind }, ...LAID_OVER,
      vertexShader: `${MOVED_FROM} out float vDeep;
        void main() { vBefore = before * vec4(position, 1.0); vec4 at = viewMatrix * vec4(position, 1.0); vDeep = -at.z; gl_Position = projectionMatrix * at; }`,
      fragmentShader: `${MOVED}${OVER} in float vDeep; void main() { layOver(vec3(0.9, 1.0, 1.05), 0.22 * inFront(vDeep, 0.02), moved()); }`,
    }));
    this.lines.frustumCulled = false;
  }

  update(x: number, z: number, originX: number, wind: number, dt: number): void {
    const wrap = (v: number, middle: number) => middle + ((((v - middle + FIELD / 2) % FIELD) + FIELD) % FIELD) - FIELD / 2;
    this.spots.forEach((spot, i) => {
      spot.z += wind * spot.pace * dt;
      spot.x = wrap(spot.x, x);
      spot.z = wrap(spot.z, z);
      this.points.setXYZ(i * 2, spot.x - originX, 0.03, spot.z);
      this.points.setXYZ(i * 2 + 1, spot.x - originX, 0.03, spot.z + spot.long);
    });
    this.points.needsUpdate = true;
  }
}
