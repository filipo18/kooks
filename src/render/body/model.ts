import {
  Bone, CylinderGeometry, Group, Matrix4, Mesh, MeshStandardMaterial,
  Skeleton as Bones, SkinnedMesh, Vector2, Vector3, type WebGLRenderer,
} from 'three';
import type { RiderId } from '../../sim/surf/gear.ts';
import type { Pose } from '../pose.ts';
import { Leash } from '../leash.ts';
import { type BodyFile, theBody } from './bodyFile.ts';
import { BONES, WITH_SHORTS } from './bones.ts';
import { CALM, type Feeling } from './face.ts';
import { eyes } from './eyes.ts';
import { eyelashes } from './lashes.ts';
import { Contact } from './contact.ts';
import { Hair } from './hair.ts';
import { TIE } from './ponytail.ts';
import { Shorts } from './shorts.ts';
import { Skeleton } from './skeleton.ts';
import { disposeSkin, prepareSkin, type Skin, suitMaterial } from './skin.ts';

const HEAD = BONES.indexOf('head');

/** One set of geometry, textures and bones moves between the beach, surf and rope scenes. */
export class Model {
  readonly body: BodyFile;
  readonly contact: Contact;
  readonly skeleton: Skeleton;
  readonly mesh: SkinnedMesh;
  readonly hair: Hair;
  readonly leash: Leash;
  readonly shorts?: Shorts;
  readonly group = new Group();
  readonly dry = { value: 0 };
  readonly gaze = { value: new Vector2() };
  readonly head = new Matrix4();
  private readonly wash = { value: new Vector3() };
  private readonly bends = { value: new Float32Array(WITH_SHORTS.length) };
  private readonly lashes;
  private readonly opening = { value: 0 };
  private readonly tie?: Mesh;
  private readonly bones: Bone[];

  constructor(body: BodyFile, pictures: Skin, contact: Contact) {
    this.contact = contact;
    this.body = body;
    this.bones = (body.rider === 'teo' ? WITH_SHORTS : BONES).map(() => new Bone());
    if (body.rider === 'teo') this.shorts = new Shorts(this.bones);
    this.skeleton = new Skeleton(body.joints);
    this.mesh = new SkinnedMesh(body.full, suitMaterial(body, pictures, this.bends, this.gaze, this.dry, this.wash, contact));
    this.mesh.bind(new Bones(this.bones, this.bones.map(() => new Matrix4())), new Matrix4());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.hair = new Hair(body, this.skeleton);
    this.leash = new Leash(body);
    this.lashes = eyelashes(body);
    this.lashes.add(eyes(body, this.gaze, this.opening));
    if (body.rider === 'maya') {
      const band = new CylinderGeometry(0.019, 0.021, 0.013, 18);
      band.rotateZ(Math.PI / 2).translate(...TIE);
      this.tie = new Mesh(band, new MeshStandardMaterial({ color: '#592236', roughness: 0.67 }));
      this.tie.matrixAutoUpdate = false;
      this.group.add(this.tie);
    }
    this.group.add(this.mesh, this.hair.mesh, this.leash.group);
  }

  // Spray drains away more slowly than the turn that put it there.
  soak(pose: Pose, cover: number, fresh: boolean, dt: number): void {
    if (this.mesh.geometry === this.body.simple) return;
    const water = this.wash.value;
    const turn = Math.min(1, Math.abs(pose.turnRate) * 0.32 * Math.max(0, pose.load - 0.4));
    const splash = pose.mode === 'riding' ? Math.min(1, turn + cover + Math.abs(pose.slide) + pose.splash / 6000) : 1;
    const last = fresh ? 0 : water.x;
    water.set(last + (splash - last) * (1 - Math.exp(-dt * (splash > last ? 9 : 1.25))), pose.time, cover);
  }

  move(blink: number, beach = false, feeling: Feeling = CALM): void {
    this.hair.closeUp(beach);
    if (beach) this.wash.value.set(0, 0, 0);
    this.dry.value = beach ? 0.235 : 0;
    this.skeleton.move(this.bones, this.bends.value);
    this.contact.follow(this.skeleton);
    this.head.copy(this.bones[HEAD].matrixWorld);
    if (this.tie) {
      this.tie.matrix.copy(this.head);
      this.tie.matrixWorldNeedsUpdate = true;
    }
    this.lashes.matrix.copy(this.head);
    this.lashes.matrixWorldNeedsUpdate = true;
    const [effort, wide, wince, grin] = feeling;
    const amount = { maya: 0.82, teo: 0.71, noa: 1, sal: 0.39 }[this.body.rider];
    const squint = Math.min(1, amount * (0.32 * effort + 0.48 * wince + 0.15 * grin));
    const rest = 0.04 + 0.05 * (1 - wide);
    const closed = rest + (1 - rest) * (blink + (1 - blink) * squint);
    // At riding distance both lids fit in a pixel. Leave the close-up meshes off the rider.
    if (beach && !this.lashes.parent) this.group.add(this.lashes);
    if (!beach) this.lashes.removeFromParent();
    const shapes = this.mesh.morphTargetInfluences!;
    shapes[0] = closed;
    shapes[1] = amount * effort;
    shapes[2] = amount * wide;
    shapes[3] = amount * wince;
    shapes[4] = amount * grin;
    shapes[5] = shapes[2] * (1 - blink);
    // A subpixel crack along closed lips would let specks of enamel through.
    const { full, beforeTeeth } = this.body;
    full.setDrawRange(0, shapes[2] + shapes[4] > 0.16 ? full.index!.count : beforeTeeth);
    this.lashes.morphTargetInfluences = shapes;
    const { lid, lower } = this.body.joints;
    this.opening.value = (lid.y - lower.y) * (0.45 - closed * 0.8) * 1000 + shapes[5] * 2.6;
  }

  plain(on: boolean): void {
    if (on) this.wash.value.set(0, 0, 0);
    this.mesh.geometry = on ? this.body.simple : this.body.full;
    this.lashes.visible = !on;
    this.hair.plain(on);
  }

  dispose(): void {
    this.group.removeFromParent();
    (this.mesh.geometry === this.body.full ? this.body.simple : this.body.full).dispose();
    if (!this.lashes.parent) this.group.add(this.lashes);
    this.group.traverse((child) => {
      if (!(child instanceof Mesh)) return;
      if (child instanceof SkinnedMesh) child.skeleton.dispose();
      if (child === this.hair.mesh) this.hair.dispose();
      else child.geometry.dispose();
      child.material.dispose();
    });
  }
}

const nextFrame = () => new Promise<void>((ready) => requestAnimationFrame(() => setTimeout(ready, 0)));

const active = new WeakMap<WebGLRenderer, Wardrobe>();

export class Wardrobe {
  readonly contact = new Contact();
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
    const fetchBody = (tries: number): Promise<void> => theBody(rider, signal).then(async (body) => {
      let pictures: Skin | undefined;
      let next: Model | undefined;
      let worn = false;
      try {
        if (signal.aborted) return;
        pictures = prepareSkin(this.renderer, body);
        const previous = this.model;
        const stagger = previous && typeof requestAnimationFrame === 'function';
        if (stagger) await nextFrame();
        if (signal.aborted) return;
        next = new Model(body, pictures, this.contact);
        if (stagger) await nextFrame();
        if (signal.aborted) return;
        previous?.group.removeFromParent();
        this.model = next;
        worn = true;
        // Keep shared shader programs alive until the first draw with the new material.
        if (stagger) await nextFrame();
        previous?.dispose();
      } finally {
        // Called off or broken halfway. Nobody else knows about these yet.
        if (next && !worn) next.dispose();
        else if (!next) {
          if (pictures) disposeSkin(pictures);
          body.full.dispose();
          body.simple.dispose();
        }
        body.photo?.close();
        delete body.photo;
      }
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
