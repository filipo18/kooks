import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, TubeGeometry, Vector2, Vector3, type WebGLRenderer } from 'three';
import type { BoardShape } from '../sim/boardShape.ts';
import { BOARD_IDS, type BoardId } from '../sim/surf/gear.ts';
import { STANCE_CENTRE } from '../sim/world.ts';
import { shadeDeck, type Contact } from './body/contact.ts';
import { drawOnto } from './drawOnto.ts';
import { BOARD_FRAGMENT, BOARD_VERTEX } from './shaders/board.ts';

/** Slices along the board and points round each, and how large its pictures are, pixels. */
const STATIONS = 56;
const ROUND = 32;
const WIDE = 1024;
const LONG = 2048;
/** The pad under the back foot: from here to here along the board, m, how thick it is, and how high the back end kicks up. */
const PAD = [-0.79, -0.47] as const;
const PAD_THICK = 0.005;
const THIRD = 0.052;
const KICK = 0.024;
/** Where the leash is tied on, m from the middle, and how far a fin sticks out. */
export const PLUG = -0.8;
const FIN_DEEP = 0.115;

// The figure and mesh share the shape built for this ride. Keep the drawn outline with that shape so the feet
// can use it without changing the hull the simulation rides.
const designs = new WeakMap<BoardShape, BoardId>();

function widthAt(shape: BoardShape, s: number): number {
  const full = shape.halfWidth(0);
  const a = Math.min(1, Math.abs(s));
  switch (designs.get(shape)) {
    case 'door': return full * (s < 0 ? 1 - 0.18 * a ** 3 - 0.17 * a ** 28 : Math.sqrt(1 - a ** 3.8));
    case 'fish': return full * (s < 0 ? 1 - 0.44 * a ** 2.8 : (1 - a ** 2.9) ** 0.62);
    case 'needle': return full * (s < 0 ? (1 - a ** 2.5) ** 0.76 : (1 - a ** 2.25) ** 0.94);
    default: return shape.halfWidth(s);
  }
}

function hasPad(shape: BoardShape): boolean {
  const design = designs.get(shape);
  return design !== 'fish' && design !== 'door';
}

/** Across (share of half width) and up (share of thickness) round a slice, from the middle of the bottom. Rails are full, with a tucked edge. */
function slice(turn: number): [number, number] {
  const a = turn * 2 * Math.PI;
  const across = Math.sin(a);
  const up = -Math.cos(a);
  const side = Math.sign(across) * Math.abs(across) ** 0.62;
  return [side, up < 0 ? 0.42 - 0.42 * Math.abs(up) ** 0.42 : 0.42 + 0.58 * up ** 0.72];
}

/** How thick the board is, thinned to its ends, and how high its deck is over the middle of the bottom at this place, m. */
const thickAt = (shape: BoardShape, s: number) => shape.thickness * (1 - 0.55 * s ** 4);
export function deckAt(shape: BoardShape, length: number, x: number, z: number): number {
  const s = (2 * x) / length;
  const width = Math.max(0.0015, widthAt(shape, s));
  const across = Math.min(1, Math.abs(z) / width);
  // The same curve as the slice, solved for how high it is that far across.
  const turn = Math.asin(across ** (1 / 0.62));
  return shape.bottomHeight(s) + thickAt(shape, s) * Math.min(1, width / 0.03) * (0.42 + 0.58 * Math.cos(turn) ** 0.72);
}

function hullOf(shape: BoardShape, length: number): BufferGeometry {
  const [position, uv, half, top, index]: number[][] = [[], [], [], [], []];
  const board = designs.get(shape);
  for (let i = 0; i <= STATIONS; i++) {
    // Closer together at the ends, where the outline bends most.
    const t = i / STATIONS;
    const station = board === 'shortboard' ? -Math.cos(t * Math.PI) * 0.35 + (2 * t - 1) * 0.65 : -Math.cos(t * Math.PI);
    for (let j = 0; j <= ROUND; j++) {
      const [across, up] = slice(j / ROUND);
      // Pull the centre of the tail forward into a V. Re-sample the rocker and foil at the new station.
      const notch = board === 'fish' ? 0.145 * (1 - Math.abs(across)) * Math.max(0, 1 - (station + 1) / 0.42) ** 2 : 0;
      const s = station + notch;
      const wide = Math.max(0.0015, widthAt(shape, s));
      const thick = thickAt(shape, s) * Math.min(1, wide / 0.03);
      position.push((s * length) / 2, shape.bottomHeight(s) + up * thick, across * wide);
      uv.push(j / ROUND, 0.004 + 0.992 * ((station + 1) / 2));
      half.push(wide);
      top.push(up);
    }
  }
  const n = ROUND + 1;
  for (let i = 0; i < STATIONS; i++) {
    for (let j = 0; j < ROUND; j++) {
      const a = i * n + j;
      index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
  }
  // Join the bottom to the deck in strips so the cut face follows both sides of the swallow tail.
  const first = position.length / 3;
  for (let j = 0; j <= ROUND; j++) {
    position.push(...position.slice(j * 3, j * 3 + 3));
    uv.push(j / ROUND, 0.002);
    half.push(half[j]);
    top.push(top[j]);
  }
  for (const start of [0, ROUND / 2]) {
    for (let j = 0; j < ROUND / 4; j++) {
      const a = first + start + j, b = first + start + ROUND / 2 - j;
      index.push(a, a + 1, b);
      if (j + 1 < ROUND / 4) index.push(a + 1, b - 1, b);
    }
  }
  const geometry = new BufferGeometry();
  for (const [name, list, size] of [['position', position, 3], ['uv', uv, 2], ['half_', half, 1], ['top', top, 1]] as const) {
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(list), size));
  }
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // Round the bottom's middle the skin meets itself.
  const normal = geometry.getAttribute('normal');
  for (let i = 0; i <= STATIONS; i++) {
    const [a, b] = [i * n, i * n + ROUND];
    const sum = new Vector3().fromBufferAttribute(normal, a).add(new Vector3().fromBufferAttribute(normal, b)).normalize();
    normal.setXYZ(a, sum.x, sum.y, sum.z);
    normal.setXYZ(b, sum.x, sum.y, sum.z);
  }
  return geometry;
}

/** One fin, from its base down, thickest near the front and thin at the edges. */
function finShape(flat: boolean, keel: boolean): BufferGeometry {
  const [rows, columns] = [9, 10];
  const position: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const chord = keel ? 0.205 * (1 - t ** 1.65) ** 0.65 + 0.002 : 0.112 * Math.sqrt(Math.max(0, 1 - t ** 2.1)) * (1 - 0.28 * t) + 0.002;
    const front = keel ? 0.10 - 0.19 * t ** 1.15 : 0.06 - 0.075 * t - 0.035 * t * t;
    for (const face of [1, -1]) {
      for (let j = 0; j <= columns; j++) {
        const c = j / columns;
        const thick = 0.0045 * (1 - 0.6 * t) * (chord / 0.112) * (2.6 * Math.sqrt(c) * (1 - c));
        position.push(front - c * chord, -t * FIN_DEEP, face * thick * (flat && face < 0 ? 0.15 : 1));
      }
    }
  }
  const n = columns + 1;
  for (let i = 0; i < rows; i++) {
    for (let f = 0; f < 2; f++) {
      for (let j = 0; j < columns; j++) {
        const a = (i * 2 + f) * n + j;
        const b = a + 2 * n;
        if (f === 0) index.push(a, a + 1, b, b, a + 1, b + 1);
        else index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function padThickness(u: number, z: number, centre: boolean): number {
  const arch = centre ? 0.006 * Math.cos((Math.min(1, Math.abs(z) / THIRD) * Math.PI) / 2) ** 2 * Math.sin(Math.PI * Math.min(1, u * 1.4)) : 0;
  const kick = KICK * Math.max(0, 1 - u / 0.24) ** 1.5;
  return PAD_THICK + arch + kick;
}

const slantAt = (z: number) => 0.35 * Math.max(0, Math.abs(z) - 0.03);
const padWidth = (shape: BoardShape, s: number) => Math.min(0.158, widthAt(shape, s) * 0.8);

export function footingAt(shape: BoardShape, length: number, x: number, z: number): number {
  const deck = deckAt(shape, length, x, z);
  if (!hasPad(shape)) return deck;
  const across = Math.abs(z);
  const slant = slantAt(z);
  const u = (x - PAD[0]) / (PAD[1] - PAD[0] - slant);
  if (u < 0 || u > 1 || Math.abs(across - THIRD) < 0.003 || across > padWidth(shape, 2 * (x + slant * u) / length)) return deck;
  return deck + padThickness(u, z, across < THIRD);
}

/** The pad: three pieces of soft foam with grooves, an arch along the middle one, and a kick at the back. */
function padShape(shape: BoardShape, length: number): BufferGeometry {
  const [position, uv, index]: number[][] = [[], [], []];
  for (const piece of [-1, 0, 1]) {
    const [rows, columns] = [26, 9];
    const first = position.length / 3;
    for (let i = -1; i <= rows + 1; i++) {
      for (let j = -1; j <= columns + 1; j++) {
        const edge = i < 0 || j < 0 || i > rows || j > columns;
        const [u, w] = [Math.min(1, Math.max(0, i / rows)), Math.min(1, Math.max(0, j / columns))];
        const x = PAD[0] + (PAD[1] - PAD[0]) * u;
        const reach = padWidth(shape, (2 * x) / length);
        const [from, to] = piece === 0 ? [-THIRD + 0.003, THIRD - 0.003] : [piece * (THIRD + 0.003), piece * reach];
        const z = from + (to - from) * (piece < 0 ? 1 - w : w);
        // The front ends are cut at an angle.
        const slant = x - slantAt(z) * u;
        const deck = deckAt(shape, length, slant, z);
        position.push(slant, deck + (edge ? -0.001 : padThickness(u, z, piece === 0)), z);
        uv.push(slant / 0.05, z / 0.05);
      }
    }
    const n = columns + 3;
    for (let i = 0; i < rows + 2; i++) {
      for (let j = 0; j < columns + 2; j++) {
        const a = first + i * n + j;
        index.push(a, a + 1, a + n, a + n, a + 1, a + n + 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Foam and glass: reads the board's pictures, with a clear coat only where there is no wax. */
function glass(renderer: WebGLRenderer, hull: BufferGeometry, board: BoardId, length: number, soles?: Contact['soles']): MeshPhysicalMaterial {
  const [look, slopes] = drawOnto(renderer, hull, BOARD_VERTEX, BOARD_FRAGMENT, {
    feet: { value: new Vector2(STANCE_CENTRE + 0.31, STANCE_CENTRE - 0.37) },
    design: { value: BOARD_IDS.indexOf(board) }, lengthM: { value: length },
  }, WIDE, LONG);
  const material = new MeshPhysicalMaterial({ map: look, normalMap: slopes, clearcoat: 1, clearcoatRoughness: 0.06 });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', 'vec4 look = texture2D(map, vMapUv);\ndiffuseColor.rgb *= pow(look.rgb, vec3(2.2));')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = max(look.a, 0.25);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(tbn * normalize(vec3(texture2D(normalMap, vNormalMapUv).xy * 2.0 - 1.0, 1.0)));')
      .replace('#include <clearcoat_normal_fragment_begin>', 'vec3 clearcoatNormal = normal;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= 1.0 - smoothstep(0.3, 0.45, look.a);');
    shadeDeck(shader, soles);
  };
  // Both maps belong to one framebuffer. Free it when switching boards.
  material.addEventListener('dispose', () => look.renderTarget?.dispose());
  return material;
}

/** Grooved foam. The grooves are worked out where they are seen, because they are only straight lines. */
function foam(soles?: Contact['soles']): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ color: '#23282b', roughness: 0.78 });
  material.defines = { USE_UV: '' };
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
      vec2 at = vec2(vUv.x + vUv.y, vUv.x - vUv.y) * 4.0;
      vec2 near = fract(at) - 0.5;
      float blur = clamp(1.0 - max(fwidth(at.x), fwidth(at.y)) * 1.6, 0.0, 1.0);
      vec2 dip = sign(near) * smoothstep(0.32, 0.5, abs(near)) * blur * 0.7;
      vec3 du = dFdx(-vViewPosition), dv = dFdy(-vViewPosition);
      vec2 a = dFdx(vUv), b = dFdy(vUv);
      float turn = a.x * b.y - a.y * b.x;
      vec3 alongX = normalize((du * b.y - dv * a.y) * sign(turn) + 1e-9), alongZ = normalize((dv * a.x - du * b.x) * sign(turn) + 1e-9);
      normal = normalize(normal + alongX * (dip.x + dip.y) + alongZ * (dip.x - dip.y));
      diffuseColor.rgb *= 1.0 - 0.5 * max(smoothstep(0.36, 0.5, abs(near.x)), smoothstep(0.36, 0.5, abs(near.y))) * blur;`);
    shadeDeck(shader, soles);
  };
  return material;
}

/** A surfboard drawn from the same shape the physics uses. */
export function boardMesh(shape: BoardShape, length: number, renderer: WebGLRenderer, board: BoardId = 'shortboard', soles?: Contact['soles']): Group {
  const group = new Group();
  const add = (geometry: BufferGeometry, material: MeshStandardMaterial) => {
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  designs.set(shape, board);
  const hull = hullOf(shape, length);
  add(hull, glass(renderer, hull, board, length, soles));
  if (hasPad(shape)) add(padShape(shape, length), foam(soles));
  if (board === 'fish') {
    // The leash starts inside the swallow cut. Tie it to the deck with a loop over the edge.
    const x = -0.406 * length;
    const y = deckAt(shape, length, x, 0);
    const loop = new CatmullRomCurve3([
      new Vector3(x, y - 0.003, -0.004), new Vector3(x - 0.012, y + 0.008, -0.005),
      new Vector3(x - 0.052, y + 0.006, -0.005), new Vector3(PLUG + 0.006, 0.032, -0.005),
      new Vector3(PLUG, 0.03, 0), new Vector3(PLUG + 0.006, 0.032, 0.005),
      new Vector3(x - 0.052, y + 0.006, 0.005), new Vector3(x - 0.012, y + 0.008, 0.005),
      new Vector3(x, y - 0.003, 0.004),
    ]);
    add(new TubeGeometry(loop, 36, 0.002, 6), new MeshStandardMaterial({ color: '#222027', roughness: 0.85 }));
  }
  const colour = { door: '#324355', shortboard: '#0f4c5a', fish: '#882e14', needle: '#162233' }[board];
  const resin = new MeshPhysicalMaterial({ color: colour, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.1 });
  shape.fins.forEach(({ position: [x, , z] }) => {
    const out = Math.sign(z);
    if (board === 'fish' && !out) return;
    if (board === 'needle' && out) z = out * widthAt(shape, 2 * x / length) * 0.66;
    const fin = add(finShape(out !== 0, board === 'fish'), resin);
    fin.position.set(x, shape.bottomHeight((2 * x) / length) + 0.004, z);
    // The outer two lean out and point a little towards the nose's middle. Their flat faces look in.
    if (out < 0) fin.scale.z = -1;
    const slope = (shape.bottomHeight((2 * x + 0.01) / length) - shape.bottomHeight((2 * x - 0.01) / length)) / 0.01;
    fin.rotation.set(-out * 0.11, out * 0.05, board === 'shortboard' ? 0 : Math.atan(slope));
    if (board === 'door') fin.scale.y = 0.75;
    if (board === 'needle') fin.scale.y = 1.15;
  });
  return group;
}
