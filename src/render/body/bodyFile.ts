import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import type { RiderId } from '../../sim/surf/gear.ts';
import { HEIGHT, TILE, TILES } from './ponytail.ts';

/** The surfer's body as the file keeps it: one set of points with a full and a simple set of triangles between them. */
export interface BodyFile {
  rider: RiderId;
  photo?: ImageBitmap;
  lashes: number[];
  /** Indices up to the teeth, which come last in full detail. */
  beforeTeeth: number;
  joints: Record<string, Vector3>;
  full: BufferGeometry;
  simple: BufferGeometry;
  /** The middles of the locks of hair, root to tip, m. */
  hair: { knots: number; places: Float32Array; strands?: Uint8Array<ArrayBuffer> };
}

/** Reads what scripts/makeSurfer.ts wrote. */
export function readBody(file: ArrayBuffer): BodyFile {
  const size = new DataView(file).getUint32(0, true);
  const about = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, size))) as {
    rider: RiderId; lashes: number[]; beforeTeeth: number; shapes: number[]; bones: number; points: number; triangles: number; simple: number; locks: number; knots: number; joints: Record<string, [number, number, number]>;
  };
  let at = 4 + size;
  const take = <T extends ArrayBufferView>(kind: { new (buffer: ArrayBuffer, offset: number, length: number): T; BYTES_PER_ELEMENT: number }, length: number): T => {
    const part = new kind(file, at, length);
    at += Math.ceil((length * kind.BYTES_PER_ELEMENT) / 4) * 4;
    return part;
  };
  const n = about.points;
  const place = Float32Array.from(take(Int16Array, n * 3), (x) => x / 16000);
  const uv = take(Uint16Array, n * 2);
  const bones = take(Uint8Array, about.bones);
  const indices = new Uint8Array(n * 4), weights = new Uint8Array(n * 4);
  for (let i = 0, k = 0; i < n; i++) {
    let left = 255;
    for (let j = 0; j < 4; j++) {
      const bone = bones[k++];
      indices[i * 4 + j] = bone & 127;
      left -= weights[i * 4 + j] = bone & 128 ? left : bones[k++];
      if (bone & 128) break;
    }
  }
  const attributes = {
    position: new BufferAttribute(place, 3),
    uv: new BufferAttribute(uv, 2, true),
    skinIndex: new BufferAttribute(indices, 4),
    skinWeight: new BufferAttribute(weights, 4, true),
    // x is signed distance inside the suit in half millimetres. y is 1 for an eye, 0 for skin or cloth, -127..-1 for nails.
    kind: new BufferAttribute(take(Int8Array, n * 2), 2),
  };
  const shape = (index: Uint16Array) => {
    const geometry = new BufferGeometry();
    for (const [name, attribute] of Object.entries(attributes)) geometry.setAttribute(name, attribute);
    return geometry.setIndex(new BufferAttribute(index, 1));
  };
  const full = shape(take(Uint16Array, about.triangles * 3));
  const simple = shape(take(Uint16Array, about.simple * 3));
  const hair = { knots: about.knots, places: Float32Array.from(take(Int16Array, about.locks * about.knots * 3), (x) => x / 16000) };
  full.setAttribute('shade', new BufferAttribute(take(Uint8Array, n), 1, true));
  full.morphAttributes.position = about.shapes.map((length) => {
    const deltas = take(Int16Array, length);
    const target = new BufferAttribute(new Float32Array(n * 3), 3);
    for (let k = 0; k < length; k += 4) target.setXYZ(deltas[k], deltas[k + 1] / 100000, deltas[k + 2] / 100000, deltas[k + 3] / 100000);
    return target;
  });
  full.morphTargetsRelative = true;
  full.computeVertexNormals();
  joinSeams(full);
  simple.setAttribute('normal', full.getAttribute('normal'));
  return { rider: about.rider, lashes: about.lashes, beforeTeeth: about.beforeTeeth, joints: Object.fromEntries(Object.entries(about.joints).map(([name, p]) => [name, new Vector3(...p)])), full, simple, hair };
}

/** The body's picture is cut open down the back. Points on both sides of a cut need the same normal, or it shows. */
function joinSeams(geometry: BufferGeometry): void {
  const place = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  const same = new Map<string, number[]>();
  for (let i = 0; i < place.count; i++) {
    // Keep the folded lip sharp where it meets the outside of a sleeve or trouser leg.
    const lining = uv.getX(i) > 0.975 && uv.getY(i) > 0.975;
    const key = `${lining},${place.getX(i)},${place.getY(i)},${place.getZ(i)}`;
    const list = same.get(key);
    if (list) list.push(i);
    else same.set(key, [i]);
  }
  const sum = new Vector3();
  for (const list of same.values()) {
    if (list.length < 2) continue;
    sum.set(0, 0, 0);
    for (const i of list) sum.add(new Vector3().fromBufferAttribute(normal, i));
    sum.normalize();
    for (const i of list) normal.setXYZ(i, sum.x, sum.y, sum.z);
  }
}

/** Every body is a separate local asset. Only the current choice is fetched. */
export async function theBody(rider: RiderId = 'maya', signal?: AbortSignal): Promise<BodyFile> {
  const [response, atlas, picture] = await Promise.all([
    fetch(new URL(`./${rider}.bin`, import.meta.url), { signal }),
    fetch(new URL('./strands.rgba', import.meta.url), { signal }),
    fetch(new URL(`./${rider}.webp`, import.meta.url), { signal }),
  ]);
  if (!response.ok || !atlas.ok || !picture.ok) throw new Error(`The surfer did not load (${response.status}, ${atlas.status}, ${picture.status})`);
  const [file, strands, blob] = await Promise.all([response.arrayBuffer(), atlas.arrayBuffer(), picture.blob()]);
  // Some hosts answer a missing file with a page and say all is well.
  if (strands.byteLength !== TILE * TILES * HEIGHT * 4) throw new Error(`The hair did not load whole (${strands.byteLength} bytes)`);
  const body = readBody(file);
  body.hair.strands = new Uint8Array(strands);
  body.photo = await createImageBitmap(blob, { imageOrientation: 'flipY', colorSpaceConversion: 'none' });
  return body;
}
