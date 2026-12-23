import {
  BufferAttribute, BufferGeometry, CapsuleGeometry, CylinderGeometry, Group, LatheGeometry, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, TorusGeometry, Vector2,
  Vector3, type Material,
} from 'three';
import { smoothstep } from '../sim/math.ts';
import { braid, Cord, neverThin } from './cord.ts';

const SEGMENTS = 48;
/** A rope pulling this hard is drawn all but straight, N. */
const TIGHT_PULL = 400;
/** The most a rope pulling that hard still sags, m. */
const TIGHT_SAG = 0.05;
/** The drawn sag takes this long to close most of the gap, so a pull that comes quickly doesn't make the rope jump, s. */
const SAG_EASE = 0.06;
/** The rope and the two lines to the ends of the handle: how thick, how long the handle is, and how far ahead of it they meet, m. */
const ROPE = 0.0055;
const LINES = 0.0035;
const HANDLE = 0.36;
const MEET = 0.42;
/** How long the rope is made. It is laid along whatever gap there is. */
const MADE = 14;

/** Eases the rope onto the water instead of bending it sharply there. */
const float = (y: number) => 0.02 + 0.2 * Math.log1p(Math.exp(Math.min(40, y / 0.2)));

/** One float of the sled: a long hull with a sharp bow, a soft chine and a flat deck. */
function pontoon(long: number, wide: number, tall: number): BufferGeometry {
  const [stations, round] = [22, 16];
  const [position, index]: number[][] = [[], []];
  for (let i = 0; i <= stations; i++) {
    const t = i / stations;
    const x = -long / 2 + long * t;
    const bow = smoothstep(0.62, 1, t);
    const w = wide * Math.sqrt(Math.max(0.0004, 1 - bow ** 1.8)) * (0.9 + 0.1 * smoothstep(0, 0.2, t));
    const rise = 0.13 * bow * bow;
    for (let j = 0; j <= round; j++) {
      const a = (j / round) * 2 * Math.PI;
      const [s, c] = [Math.sin(a), -Math.cos(a)];
      const across = Math.sign(s) * Math.abs(s) ** 0.55;
      const up = c < 0 ? -(Math.abs(c) ** 1.1) : c ** 0.4;
      position.push(x, up * tall * (up < 0 ? 1 - bow * 0.75 : 0.72) + rise, (across * w) / 2);
    }
  }
  const n = round + 1;
  for (let i = 0; i < stations; i++) for (let j = 0; j < round; j++) {
    const a = i * n + j;
    index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
  }
  const first = position.length / 3;
  for (let j = 0; j <= round; j++) position.push(...position.slice(j * 3, j * 3 + 3));
  for (let j = 1; j < round - 1; j++) index.push(first, first + j, first + j + 1);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** The thing doing the pulling: a small sled with a mast, and the rope from its top. */
export class Tow {
  readonly group = new Group();
  readonly sled = new Group();
  private readonly rope: Cord;
  private readonly lines: Cord[];
  private readonly points = Array.from({ length: SEGMENTS + 1 }, () => new Vector3());
  private readonly bar = new Group();
  private readonly mast: Mesh;
  private readonly ring = new Group();
  /** The sag as drawn, m, or null to draw the next one without easing. */
  private sag: number | null = null;

  constructor(height: number) {
    const paint = new MeshPhysicalMaterial({ color: '#e39a17', roughness: 0.38, clearcoat: 0.8, clearcoatRoughness: 0.12 });
    const dark = new MeshStandardMaterial({ color: '#15191c', roughness: 0.75 });
    const steel = new MeshStandardMaterial({ color: '#b9bec2', roughness: 0.24, metalness: 1 });
    const foam = new MeshStandardMaterial({ color: '#1d2022', roughness: 0.85 });
    const put = <T extends Group>(into: T, shape: BufferGeometry, material: Material, x = 0, y = 0, z = 0) => {
      const mesh = new Mesh(shape, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      into.add(mesh);
      return mesh;
    };
    const { sled, ring, bar } = this;
    for (const z of [-0.55, 0.55]) {
      put(sled, pontoon(2.7, 0.32, 0.19), paint, 0.15, 0.1, z);
      // A rubber strip to step on, and a rail each side.
      put(sled, new CapsuleGeometry(0.018, 1.7, 4, 8), dark, 0, 0.245, z).rotation.z = Math.PI / 2;
      put(sled, new CapsuleGeometry(0.016, 1.1, 4, 10), steel, -0.1, 0.5, z).rotation.z = Math.PI / 2;
      for (const x of [-0.6, 0.4]) put(sled, new CylinderGeometry(0.013, 0.016, 0.28, 10), steel, x, 0.36, z);
    }
    // Beams across, with the deck on them, and slats so it isn't one flat plate.
    for (const x of [-0.65, 0.5]) put(sled, new CapsuleGeometry(0.03, 1.12, 4, 10), steel, x, 0.24, 0).rotation.x = Math.PI / 2;
    for (let i = 0; i < 9; i++) put(sled, new CapsuleGeometry(0.056, 0.86, 2, 8), dark, -0.62 + i * 0.13, 0.27, 0).rotation.set(Math.PI / 2, 0, 0);
    // The motor behind.
    put(sled, new CapsuleGeometry(0.13, 0.2, 8, 18), dark, -1.02, 0.42, 0).scale.set(1.15, 1, 0.85);
    put(sled, new CylinderGeometry(0.035, 0.03, 0.55, 12), steel, -1.02, 0.02, 0);
    for (const s of [-1, 1]) {
      const stay = put(sled, new CylinderGeometry(0.014, 0.014, 0.62, 8), steel, 0.02, 0.5, s * 0.17);
      stay.rotation.x = s * 0.55;
    }
    // The rope is pulled from a fixed height, so the mast slides up and down through the sled as it bobs.
    this.mast = put(this.group, new CylinderGeometry(0.028, 0.045, height - 0.27, 18), steel, 0, (height + 0.27) / 2, 0);
    put(ring, new TorusGeometry(0.05, 0.009, 10, 24), steel).rotation.y = Math.PI / 2;
    put(ring, new LatheGeometry([[0, 0.05], [0.03, 0.045], [0.04, 0.02], [0.036, -0.03], [0.03, -0.05]].map(([x, y]) => new Vector2(x, y)), 18), steel, 0, 0.07, 0);

    const weave = braid();
    const cord = neverThin(new MeshStandardMaterial({ color: '#e6d9a6', roughness: 0.68, normalMap: weave }), ROPE);
    this.rope = new Cord(SEGMENTS + 1, MADE, ROPE, cord, 8);
    this.lines = [0, 1].map(() => new Cord(5, MEET, LINES, neverThin(new MeshStandardMaterial({ color: '#2a3134', roughness: 0.6, normalMap: weave }), LINES)));
    this.group.add(sled, ring, bar, this.rope.mesh, ...this.lines.map((line) => line.mesh));

    // The handle: soft foam in two halves, ridged where the hands go, with caps where the lines come out.
    const grip: Vector2[] = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const end = Math.min(1, Math.min(t, 1 - t) / 0.03);
      grip.push(new Vector2(0.0145 * Math.sqrt(end) + 0.0008 * Math.sin(t * 38 * Math.PI) * end + 0.0001, (t - 0.5) * (HANDLE - 0.03)));
    }
    put(bar, new LatheGeometry(grip, 18), foam);
    for (const s of [-1, 1]) {
      const cap = put(bar, new CapsuleGeometry(0.0155, 0.02, 6, 16), paint, 0, (s * HANDLE) / 2, 0);
      cap.scale.set(1, 0.9, 1);
    }
  }

  /** Forgets the last ride's sag. */
  cut(): void {
    this.sag = null;
  }

  /** `slack` is how much longer the rope is than the gap it has to cross, m. `pull` is in N. `sea` gives the water's height. */
  update(top: Vector3, handle: Vector3, slack: number, pull: number, held: boolean, across: Vector3, dt: number, sea: (x: number, z: number) => number): void {
    this.sled.position.set(top.x, sea(top.x, top.z), top.z);
    this.sled.rotation.z = Math.atan((sea(top.x + 1, top.z) - sea(top.x - 1, top.z)) / 2);
    this.sled.rotation.x = -Math.atan((sea(top.x, top.z + 0.5) - sea(top.x, top.z - 0.5)));
    this.mast.position.set(top.x, (top.y + 0.27 + this.sled.position.y) / 2, top.z);
    this.mast.scale.y = Math.max(0.05, top.y - 0.27 - this.sled.position.y) / (top.y - 0.27);
    this.ring.position.copy(top);
    const grip = held ? handle : new Vector3(top.x - 14, 0.03 + sea(top.x - 14, top.z), top.z);
    const away = top.clone().sub(grip).normalize();
    // The rope ends where the two lines from the handle meet.
    const end = grip.clone().addScaledVector(away, MEET * 0.96);
    let sag = 1.1;
    if (held) {
      const loose = Math.min(2.2, Math.sqrt(Math.max(0, slack) * 6));
      const target = loose + (Math.min(loose, TIGHT_SAG) - loose) * smoothstep(0, TIGHT_PULL, pull);
      sag = this.sag === null ? target : target + (this.sag - target) * Math.exp(-dt / SAG_EASE);
      this.sag = sag;
    }
    end.y -= sag * 0.11;
    if (!held) end.y = Math.max(end.y, sea(end.x, end.z) + 0.02);
    for (let i = 0; i <= SEGMENTS; i++) {
      const t = i / SEGMENTS;
      const [x, z] = [top.x + (end.x - top.x) * t, top.z + (end.z - top.z) * t];
      const level = sea(x, z);
      const y = top.y + (end.y - top.y) * t - sag * 4 * t * (1 - t) - level;
      this.points[i].set(x, level + (held ? float(y) : Math.max(0.02, y)), z);
    }
    this.rope.lay(this.points);
    const meet = this.points[SEGMENTS];
    // The bar lies square to its lines.
    const lay = across.clone().addScaledVector(away, -across.dot(away)).normalize();
    this.bar.position.copy(grip);
    this.bar.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), lay);
    this.lines.forEach((line, i) => {
      const tip = grip.clone().addScaledVector(lay, ((i === 0 ? -1 : 1) * HANDLE) / 2);
      line.lay(Array.from({ length: 5 }, (_, k) => tip.clone().lerp(meet, k / 4)));
    });
  }
}
