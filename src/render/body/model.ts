import {
  Bone, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  Skeleton as Bones, SkinnedMesh, Vector2, Vector3, type WebGLRenderer,
} from 'three';
import type { RiderId } from '../../sim/surf/gear.ts';
import { Leash } from '../leash.ts';
import { type BodyFile, theBody } from './bodyFile.ts';
import { BONES } from './bones.ts';
import { Hair } from './hair.ts';
import { TIE } from './ponytail.ts';
import { Skeleton } from './skeleton.ts';
import { suitMaterial } from './skin.ts';

const HEAD = BONES.indexOf('head');

/** Fine tapered lashes rooted on the moving upper lid. */
function eyelashes(body: BodyFile) {
  const rim = body.lashes;
  const { position } = body.full.attributes;
  const closing = body.full.morphAttributes.position![0];
  const points: number[] = [], blink: number[] = [];
  const long = body.rider === 'maya' || body.rider === 'noa';
  for (const sign of [-1, 1]) {
    for (let k = 0; k < 64; k++) {
      const t = (k + 0.5) / 64;
      const at = (rim.length - 1) * t;
      const i = Math.floor(at);
      const along = (attribute: typeof position) => {
        const a = new Vector3().fromBufferAttribute(attribute, rim[i]);
        const b = new Vector3().fromBufferAttribute(attribute, rim[i + 1]);
        const p = a.lerp(b, at - i);
        p.z *= sign;
        return p;
      };
      const root = along(position);
      const drop = along(closing);
      const length = (long ? 0.007 : 0.0045) * (0.85 + 0.15 * Math.sin(k * 22.7)) * Math.sin(Math.PI * t) ** 0.38;
      const dx = (t - 0.24) * sign + 0.08 * Math.sin(k * 3);
      for (const [f, side] of [[0, -1], [0, 1], [0.55, -0.5], [0, 1], [0.55, 0.5], [0.55, -0.5], [0.55, -0.5], [0.55, 0.5], [1, 0]]) {
        points.push(root.x + f * length, root.y + f * length * (0.56 * f - 0.21), root.z + dx * f * length + side * 0.00029);
        blink.push(drop.x, drop.y - f * length * 0.6, drop.z);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.morphAttributes.position = [new BufferAttribute(new Float32Array(blink), 3)];
  geometry.morphTargetsRelative = true;
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ color: 0x261815, side: DoubleSide }));
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** One set of geometry, textures and bones moves between the beach, surf and rope scenes. */
export class Model {
  readonly body: BodyFile;
  readonly skeleton: Skeleton;
  readonly mesh: SkinnedMesh;
  readonly hair: Hair;
  readonly leash: Leash;
  readonly group = new Group();
  readonly dry = { value: 0 };
  readonly gaze = { value: new Vector2() };
  readonly head = new Matrix4();
  private readonly bends = { value: new Float32Array(BONES.length) };
  private readonly lashes;
  private readonly tie?: Mesh;
  private readonly bones = BONES.map(() => new Bone());

  constructor(renderer: WebGLRenderer, body: BodyFile) {
    this.body = body;
    this.skeleton = new Skeleton(body.joints);
    this.mesh = new SkinnedMesh(body.full, suitMaterial(renderer, body, this.bends, this.gaze, this.dry));
    this.mesh.bind(new Bones(this.bones, this.bones.map(() => new Matrix4())), new Matrix4());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.hair = new Hair(body, this.skeleton);
    this.leash = new Leash(body);
    this.lashes = eyelashes(body);
    if (body.rider === 'maya') {
      const band = new CylinderGeometry(0.019, 0.021, 0.013, 18);
      band.rotateZ(Math.PI / 2).translate(...TIE);
      this.tie = new Mesh(band, new MeshStandardMaterial({ color: '#592236', roughness: 0.67 }));
      this.tie.matrixAutoUpdate = false;
      this.group.add(this.tie);
    }
    this.group.add(this.mesh, this.hair.mesh, this.leash.group, this.lashes);
  }

  move(blink: number, beach = false): void {
    this.hair.closeUp(beach);
    this.dry.value = beach ? 0.235 : 0;
    this.skeleton.move(this.bones, this.bends.value);
    this.head.copy(this.bones[HEAD].matrixWorld);
    if (this.tie) {
      this.tie.matrix.copy(this.head);
      this.tie.matrixWorldNeedsUpdate = true;
    }
    this.lashes.matrix.copy(this.head);
    this.lashes.matrixWorldNeedsUpdate = true;
    this.mesh.morphTargetInfluences![0] = this.lashes.morphTargetInfluences![0] = 0.09 + 0.91 * blink;
  }

  plain(on: boolean): void {
    this.mesh.geometry = on ? this.body.simple : this.body.full;
    this.lashes.visible = !on;
    this.hair.plain(on);
  }

  dispose(): void {
    this.group.removeFromParent();
    (this.mesh.geometry === this.body.full ? this.body.simple : this.body.full).dispose();
    this.group.traverse((child) => {
      if (!(child instanceof Mesh)) return;
      if (child instanceof SkinnedMesh) child.skeleton.dispose();
      if (child === this.hair.mesh) this.hair.dispose();
      else child.geometry.dispose();
      child.material.dispose();
    });
  }
}

const active = new WeakMap<WebGLRenderer, Wardrobe>();

export class Wardrobe {
  model?: Model;
  private readonly ready = Promise.resolve();
  private request?: { rider: RiderId; controller: AbortController; ready: Promise<void> };
  private readonly renderer: WebGLRenderer;

  private constructor(renderer: WebGLRenderer) {
    this.renderer = renderer;
  }

  static for(renderer: WebGLRenderer): Wardrobe {
    if (!active.has(renderer)) active.set(renderer, new Wardrobe(renderer));
    return active.get(renderer)!;
  }

  wear(rider: RiderId): Promise<void> {
    if (this.request?.rider === rider) return this.request.ready;
    this.request?.controller.abort();
    if (this.model?.body.rider === rider) {
      this.request = undefined;
      return this.ready;
    }
    const controller = new AbortController();
    const { signal } = controller;
    // Whoever was there stays until the next one has arrived. If that fails it is tried again, less and less often.
    const fetchBody = (tries: number): Promise<void> => theBody(rider, signal).then((body) => {
      if (signal.aborted) return;
      const next = new Model(this.renderer, body);
      this.model?.dispose();
      this.model = next;
    }).catch((error) => {
      if (signal.aborted) return;
      console.warn('The surfer did not load', error);
      setTimeout(() => !signal.aborted && void fetchBody(tries + 1), Math.min(30, 2 ** tries) * 1000);
    });
    const ready = fetchBody(0);
    this.request = { rider, controller, ready };
    return ready;
  }
}
