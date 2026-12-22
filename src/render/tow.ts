import { BoxGeometry, BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, Group, Line, LineBasicMaterial, Mesh, MeshStandardMaterial, TorusGeometry, Vector3 } from 'three';
import { smoothstep } from '../sim/math.ts';

const SEGMENTS = 48;
/** A rope pulling this hard is drawn all but straight, N. */
const TIGHT_PULL = 400;
/** The most a rope pulling that hard still sags, m. */
const TIGHT_SAG = 0.05;
/** The drawn sag takes this long to close most of the gap, so a pull that comes quickly doesn't make the rope jump, s. */
const SAG_EASE = 0.06;

/** Eases the rope onto the water instead of bending it sharply there. */
const float = (y: number) => 0.02 + 0.2 * Math.log1p(Math.exp(Math.min(40, y / 0.2)));

/** The thing doing the pulling: a small sled with a mast, and the rope from its top. */
export class Tow {
  readonly group = new Group();
  readonly sled = new Group();
  private readonly rope: Line;
  private readonly points = new BufferAttribute(new Float32Array((SEGMENTS + 1) * 3), 3);
  private readonly bar: Mesh;
  /** The sag as drawn, m, or null to draw the next one without easing. */
  private sag: number | null = null;

  constructor(height: number) {
    const hull = new MeshStandardMaterial({ color: '#f2b134', roughness: 0.5 });
    const dark = new MeshStandardMaterial({ color: '#1d2b33', roughness: 0.6 });
    const add = (mesh: Mesh, x: number, y: number, z: number) => {
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      this.sled.add(mesh);
      return mesh;
    };
    for (const z of [-0.55, 0.55]) {
      add(new Mesh(new BoxGeometry(2.1, 0.26, 0.3), hull), 0, 0.1, z);
      const nose = add(new Mesh(new ConeGeometry(0.17, 0.6, 12), hull), 1.33, 0.12, z);
      nose.rotation.z = -Math.PI / 2;
    }
    add(new Mesh(new BoxGeometry(1.3, 0.07, 1.4), dark), -0.1, 0.27, 0);
    add(new Mesh(new CylinderGeometry(0.04, 0.06, height - 0.27, 10), dark), 0, (height + 0.27) / 2, 0);
    add(new Mesh(new TorusGeometry(0.09, 0.025, 8, 16), hull), 0, height, 0);
    this.group.add(this.sled);

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', this.points);
    this.rope = new Line(geometry, new LineBasicMaterial({ color: '#fff6dc' }));
    this.rope.frustumCulled = false;
    this.group.add(this.rope);
    this.bar = new Mesh(new CylinderGeometry(0.018, 0.018, 0.5, 8), dark);
    this.group.add(this.bar);
  }

  /** Forgets the last ride's sag. */
  cut(): void {
    this.sag = null;
  }

  /** `slack` is how much longer the rope is than the gap it has to cross, m. `pull` is in N. */
  update(top: Vector3, handle: Vector3, slack: number, pull: number, held: boolean, across: Vector3, dt: number): void {
    this.sled.position.set(top.x, 0, top.z);
    const end = held ? handle : new Vector3(top.x - 14, 0.03, top.z);
    let sag = 1.1;
    if (held) {
      const loose = Math.min(2.2, Math.sqrt(Math.max(0, slack) * 6));
      const target = loose + (Math.min(loose, TIGHT_SAG) - loose) * smoothstep(0, TIGHT_PULL, pull);
      sag = this.sag === null ? target : target + (this.sag - target) * Math.exp(-dt / SAG_EASE);
      this.sag = sag;
    }
    for (let i = 0; i <= SEGMENTS; i++) {
      const t = i / SEGMENTS;
      const y = top.y + (end.y - top.y) * t - sag * 4 * t * (1 - t);
      this.points.setXYZ(i, top.x + (end.x - top.x) * t, held ? float(y) : Math.max(0.02, y), top.z + (end.z - top.z) * t);
    }
    this.points.needsUpdate = true;
    this.bar.position.copy(end);
    this.bar.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), across);
  }
}
