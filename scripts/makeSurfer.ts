/**
 * Makes the four surfers in src/render/body from the MakeHuman base mesh. Run it only to change the body:
 *
 *   node scripts/makeSurfer.ts <folder with the MakeHuman files>
 *
 * The files are listed in src/render/body/LICENCE.md. The body is one of MakeHuman's general ones, not a real person.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { skinPicture } from './skinPicture.ts';
import { BONES } from '../src/render/body/bones.ts';
import { RIDER_IDS, type RiderId } from '../src/sim/surf/gear.ts';
import { TAIL_LOCKS, TIE, WISPS } from '../src/render/body/ponytail.ts';

type P = [number, number, number];
const from = process.argv[2];
if (!from) throw new Error('Which folder has the MakeHuman files?');
const read = (name: string) => readFileSync(join(from, name), 'utf8');

/** Age, build and expression are independent of the ride tuning. */
function portrait(rider: RiderId) {
  const woman = rider === 'maya' || rider === 'noa';
  const sex = woman ? 'female' : 'male';
  const origin = rider === 'noa' ? 'african' : 'caucasian';
  const expression = 'expression/units/' + origin + '/';
  const [muscle, slim, older, ideal, smile, squint] = {
    maya: [0.6, 0.4, 0, 0.7, 0.19, 0.13],
    teo: [0.84, 0.08, 0, 0.58, 0.17, 0.09],
    noa: [0.68, 0.3, 0, 0.45, 0.21, 0.11],
    sal: [0.52, 0.37, 0.72, 0.35, 0.18, 0.08],
  }[rider];
  const targets: [string, number][] = [];
  for (const [age, share] of [['young', 1 - older], ['old', older]] as const) {
    if (!share) continue;
    const base = sex + '-' + age;
    targets.push(['macrodetails/' + origin + '-' + base, share]);
    for (const [build, part] of [['averagemuscle', 1 - muscle], ['maxmuscle', muscle]] as const) {
      const stem = base + '-' + build;
      targets.push(['macrodetails/universal-' + stem + '-averageweight', share * part * (1 - slim)],
        ['macrodetails/universal-' + stem + '-minweight', share * part * slim],
        ['macrodetails/proportions/' + stem + '-averageweight-idealproportions', share * part * ideal]);
    }
  }
  const shape: Record<RiderId, [string, number][]> = {
    maya: [['head/head-oval', 0.44], ['chin/chin-width-decr', 0.32], ['chin/chin-height-decr', 0.04],
      ['nose/nose-curve-concave', 0.24], ['nose/nose-point-up', 0.22], ['nose/nose-scale-depth-decr', 0.15],
      ['mouth/mouth-scale-horiz-incr', 0.24], ['mouth/mouth-cupidsbow-incr', 0.17],
      ['mouth/mouth-upperlip-volume-incr', 0.18], ['mouth/mouth-lowerlip-volume-incr', 0.12]],
    teo: [['head/head-square', 0.53], ['chin/chin-width-incr', 0.27], ['chin/chin-prominent-incr', 0.3],
      ['nose/nose-hump-incr', 0.28], ['nose/nose-width2-incr', 0.16], ['eyebrows/eyebrows-trans-forward', 0.2],
      ['mouth/mouth-scale-horiz-incr', 0.17], ['mouth/mouth-upperlip-height-incr', 0.16]],
    noa: [['head/head-diamond', 0.31], ['chin/chin-triangle', 0.2], ['chin/chin-height-decr', 0.13],
      ['nose/nose-flaring-incr', 0.23], ['nose/nose-point-width-incr', 0.24], ['nose/nose-point-up', 0.12],
      ['mouth/mouth-upperlip-volume-incr', 0.21], ['mouth/mouth-lowerlip-height-incr', 0.16], ['mouth/mouth-scale-horiz-incr', 0.25]],
    sal: [['head/head-rectangular', 0.4], ['chin/chin-width-incr', 0.18], ['chin/chin-cleft-incr', 0.23],
      ['nose/nose-curve-convex', 0.26], ['nose/nose-point-down', 0.16], ['nose/nose-volume-incr', 0.29],
      ['mouth/mouth-laugh-lines-in', 0.25], ['mouth/mouth-scale-horiz-incr', 0.19]],
  };
  const side = rider === 'teo' || rider === 'noa' ? 'r' : 'l';
  targets.push(...shape[rider], ['asym/asym-nose-1-' + side, 0.17], ['asym/asym-jaw-2-' + side, 0.11],
    ['asym/asym-cheek-1-' + side, 0.14], ['mouth/mouth-angles-up', 0.15],
    [expression + 'mouth-corner-puller', smile], [expression + 'eyebrows-left-extern-up', 0.08],
    [expression + 'eye-left-slit', squint], [expression + 'eye-right-slit', squint + 0.04]);
  for (const s of ['l', 'r']) {
    targets.push(['cheek/' + s + '-cheek-bones-incr', rider === 'maya' ? 0.36 : rider === 'noa' ? 0.46 : 0.27],
      ['cheek/' + s + '-cheek-volume-incr', rider === 'noa' ? 0.23 : 0.04], ['eyes/' + s + '-eye-bag-incr', 0.28 * older],
      ['eyes/' + s + '-eye-corner2-up', woman ? 0.17 : 0]);
  }
  return { targets, expression };
}

/** Where the suit ends: above the wrist, at the hip, and up the neck, m. */
const WRIST = 0.03;
const HIP_RISE = 0.165;
const COLLAR = 0.05;
/** How thick the suit is, m, and how far from its edge it is that thick. */
const THICK = 0.0035;
const EDGE = 0.012;
/** Where the eyes' own picture is, in the empty corner of the body's. */
const EYE = [0.9, 0.9, 0.07];
/** Triangles left in the simple body. */
const SIMPLE = 7000;

const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: P, b: P, s = 1): P => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: P, b: P): P => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: P): P => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

for (const rider of RIDER_IDS) await make(rider);

async function make(rider: RiderId) {
  const { targets, expression } = portrait(rider);
  // The mesh.
  let v: P[] = [];
  const vt: [number, number][] = [];
  const faces: { part: 0 | 1; at: [number, number][] }[] = [];
  let part: 0 | 1 | null = null;
  for (const line of read('3dobjs/base.obj').split('\n')) {
    const w = line.trim().split(/\s+/);
    if (w[0] === 'v') v.push([+w[1], +w[2], +w[3]]);
    else if (w[0] === 'vt') vt.push([+w[1], +w[2]]);
    else if (w[0] === 'g') part = w[1] === 'body' ? 0 : /^helper-[lr]-eye$/.test(w[1]) ? 1 : null;
    else if (w[0] === 'f' && part !== null) faces.push({ part, at: w.slice(1).map((q) => q.split('/').slice(0, 2).map((n) => +n - 1) as [number, number]) });
  }
  function apply(name: string, share: number, points: P[]) {
    if (!share) return;
    for (const line of read('targets/' + name + '.target').split('\n')) {
      if (!line || line[0] === '#') continue;
      const [i, ...d] = line.trim().split(/\s+/).map(Number);
      points[i] = add(points[i], d as P, share);
    }
  }
  for (const [name, share] of targets) apply(name, share, v);
  const inBody = new Set(faces.filter((f) => f.part === 0).flatMap((f) => f.at.map((q) => q[0])));
  let [low, high] = [Infinity, -Infinity];
  for (const i of inBody) [low, high] = [Math.min(low, v[i][1]), Math.max(high, v[i][1])];
  const scale = 1.8 / (high - low);
  // Forward along x, up along y, and the right hand towards z.
  v = v.map(([x, y, z]) => [z * scale, (y - low) * scale, -x * scale]);

  // Joints, which MakeHuman gives as the middles of groups of points.
  const rig = JSON.parse(read('rigs/default.mhskel')) as { bones: Record<string, { head: string; tail: string }>; joints: Record<string, number[]> };
  const middle = (points: number[]): P => points.reduce<P>((s, i) => add(s, v[i], 1 / points.length), [0, 0, 0]);
  const head = (bone: string) => middle(rig.joints[rig.bones[bone].head]);
  const tail = (bone: string) => middle(rig.joints[rig.bones[bone].tail]);
  const joints: Record<string, P> = {
    pelvis: head('spine05'), spine1: head('spine05'), spine2: head('spine04'), spine3: head('spine03'), spine4: head('spine02'), chest: head('spine01'),
    neck1: head('neck01'), neck2: head('neck02'), head: head('head'), crown: tail('head'),
  };
  for (const s of ['L', 'R']) {
    Object.assign(joints, {
      [`clavicle${s}`]: head(`clavicle.${s}`), [`shoulder${s}`]: head(`upperarm01.${s}`), [`elbow${s}`]: head(`lowerarm01.${s}`), [`hand${s}`]: head(`wrist.${s}`),
      [`hip${s}`]: head(`upperleg01.${s}`), [`knee${s}`]: head(`lowerleg01.${s}`), [`foot${s}`]: head(`foot.${s}`), [`eye${s}`]: head(`eye.${s}`),
      [`toes${s}`]: [2, 3, 4].reduce<P>((p, n) => add(p, head(`toe${n}-1.${s}`), 1 / 3), [0, 0, 0]),
      [`toeTip${s}`]: [2, 3, 4].reduce<P>((p, n) => add(p, tail(`toe${n}-3.${s}`), 1 / 3), [0, 0, 0]),
    });
    for (let f = 1; f <= 5; f++) {
      for (let k = 1; k <= 3; k++) joints[`finger${f}${k}${s}`] = head(`finger${f}-${k}.${s}`);
      joints[`finger${f}4${s}`] = tail(`finger${f}-3.${s}`);
    }
  }

  // Keep landmarks on the actual lip and lids after the face targets have moved them.
  joints.lip = v[474];
  joints.corner = v[442];
  joints.lid = v[1];
  joints.lower = v[44];
  if (rider === 'maya') {
    // Narrow the jaw below the cheekbones, keeping the ears and mouth in place.
    for (const i of inBody) {
      const [x, y, z] = v[i];
      const below = joints.eyeR[1] - y;
      const jaw = smooth(0.018, 0.061, below) * smooth(0.128, 0.084, below);
      v[i][2] -= Math.sign(z) * 0.0044 * jaw * smooth(0.026, 0.056, Math.abs(z)) * smooth(0.032, 0.068, x);
    }
  }
  const blink: P[] = v.map(() => [0, 0, 0]);
  for (const side of ['left', 'right']) apply(expression + 'eye-' + side + '-closure', 1, blink);

  // Weights, from MakeHuman's many bones to these.
  const NAMES: [RegExp, string][] = [
    [/^(root|pelvis)$/, 'pelvis'], [/^spine05$/, 'spine1'], [/^spine04$/, 'spine2'], [/^spine03$/, 'spine3'], [/^(spine02|breast)$/, 'spine4'], [/^spine01$/, 'chest'],
    [/^neck01$/, 'neck1'], [/^neck0[23]$/, 'neck2'], [/^(clavicle|shoulder01)$/, 'clavicle#'], [/^upperarm01$/, 'upper1#'], [/^upperarm02$/, 'upper2#'],
    [/^lowerarm01$/, 'fore1#'], [/^lowerarm02$/, 'fore2#'], [/^(wrist|metacarpal\d)$/, 'hand#'], [/^upperleg01$/, 'thigh1#'], [/^upperleg02$/, 'thigh2#'],
    [/^lowerleg01$/, 'shin1#'], [/^lowerleg02$/, 'shin2#'], [/^foot$/, 'foot#'], [/^toe/, 'toes#'],
  ];
  const weights: Map<string, number>[] = v.map(() => new Map());
  for (const [bone, list] of Object.entries((JSON.parse(read('rigs/default_weights.mhw')) as { weights: Record<string, [number, number][]> }).weights)) {
    const [, name, s] = /^(.*?)(?:\.([LR]))?$/.exec(bone)!;
    const finger = /^finger(\d)-(\d)$/.exec(name);
    const to = finger ? `finger${finger[1]}${finger[2]}${s}` : (NAMES.find(([like]) => like.test(name))?.[1] ?? 'head').replace('#', s);
    for (const [i, w] of list) weights[i].set(to, (weights[i].get(to) ?? 0) + w);
  }
  const HALVES: [string, string[], string[]][] = [
    ['shoulderHalf', ['clavicle#', 'chest', 'spine4', 'spine3'], ['upper1#', 'upper2#']],
    ['elbowHalf', ['upper1#', 'upper2#'], ['fore1#', 'fore2#']],
    ['hipHalf', ['pelvis', 'spine1', 'spine2'], ['thigh1#', 'thigh2#']],
    ['kneeHalf', ['thigh1#', 'thigh2#'], ['shin1#', 'shin2#']],
  ];
  for (const of of weights) {
    for (const s of ['L', 'R']) {
      for (const [half, before, after] of HALVES) {
        const [a, b] = [before, after].map((names) => names.map((n) => n.replace('#', s)));
        const sum = (names: string[]) => names.reduce((t, n) => t + (of.get(n) ?? 0), 0);
        const [wa, wb] = [sum(a), sum(b)];
        const both = Math.min(wa, wb);
        if (both <= 0) continue;
        for (const [names, w] of [[a, wa], [b, wb]] as const) for (const n of names) if (of.has(n)) of.set(n, of.get(n)! * (1 - both / w));
        of.set(half + s, 2 * both);
      }
    }
  }

  // The suit: how far inside its edge each point is.
  const suit = v.map((p, i) => {
    const of = weights[i];
    const has = (like: RegExp) => [...of].some(([n, w]) => w > 0.02 && like.test(n));
    if (rider === 'teo') {
      if (has(/^(upper|fore|hand|finger|elbow|shoulder)/)) return -0.2;
      return Math.min(p[1] - joints.kneeR[1] - 0.084, joints.hipR[1] + 0.114 - p[1] - 0.09 * p[0]);
    }
    let inside = 0.2;
    for (const s of ['L', 'R']) {
      if (rider === 'noa' && has(new RegExp(`^(upper[12]|elbowHalf|fore[12]|hand|finger[1-5][1-3])${s}$`))) {
        const way = unit(sub(joints[`elbow${s}`], joints[`shoulder${s}`]));
        inside = Math.min(inside, 0.19 - dot(sub(p, joints[`shoulder${s}`]), way));
      } else if (has(new RegExp(`^(fore\\d|hand|finger\\d\\d)${s}$`))) {
        const way = unit(sub(joints[`hand${s}`], joints[`elbow${s}`]));
        inside = Math.min(inside, dot(sub(joints[`hand${s}`], p), way) - WRIST);
      }
    }
    if (has(/^(pelvis|spine1|hipHalf|thigh|kneeHalf|shin|foot|toes)/)) {
      // The leg opening rises to the side of the hip, with more coverage across the seat.
      const front = smooth(-0.1, 0.08, p[0]);
      const rise = HIP_RISE * smooth(0.043 - 0.028 * front, 0.17 - 0.025 * front, Math.abs(p[2]));
      const hem = rider === 'sal' ? joints.footR[1] + 0.036 : rider === 'noa' ? joints.kneeR[1] + 0.19 : 0.79 + rise;
      inside = Math.min(inside, p[1] - hem);
    }
    if (has(/^(neck\d|head|chest|clavicle.)$/)) {
      // The collar slopes down to the throat.
      const way = unit([0.42, 1, 0]);
      inside = Math.min(inside, COLLAR - dot(sub(p, joints.neck1), way));
    }
    return inside;
  });

  const near: Set<number>[] = v.map(() => new Set());
  for (const f of faces) f.at.forEach(([i], k) => { const j = f.at[(k + 1) % f.at.length][0]; near[i].add(j); near[j].add(i); });
  const normalsOf = (points: P[]) => {
    const n: P[] = points.map(() => [0, 0, 0]);
    for (const f of faces) {
      const [a, b, c, d] = [0, 1, 2, f.at.length - 1].map((k) => points[f.at[k][0]]);
      const flat = cross(sub(c, a), sub(d, b));
      for (const [i] of f.at) n[i] = add(n[i], flat);
    }
    return n.map(unit);
  };
  // Soften the transition from the shoulder blade to the upper arm over a few rings of skin.
  for (let pass = 0; pass < 5; pass++) {
    const previous = weights.slice();
    for (const i of inBody) {
      const d = Math.hypot(...sub(v[i], v[i][2] > 0 ? joints.shoulderR : joints.shoulderL));
      const blur = 0.62 * smooth(0.165, 0.07, d);
      if (!blur) continue;
      const mixed = new Map<string, number>();
      const take = (j: number, share: number) => {
        for (const [name, w] of previous[j]) mixed.set(name, (mixed.get(name) ?? 0) + w * share);
      };
      take(i, 1 - blur);
      for (const j of near[i]) take(j, blur / near[i].size);
      weights[i] = mixed;
    }
  }
  // Rubber pulls smooth over the body, so what is under it shows softly. Every second pass grows it back.
  for (let pass = 0; pass < 24; pass++) {
    v = v.map((p, i) => {
      const share = smooth(0, 0.03, suit[i]) * (pass % 2 ? -0.53 : 0.5);
      if (!inBody.has(i) || !share) return p;
      let m: P = [0, 0, 0];
      for (const j of near[i]) m = add(m, v[j], 1 / near[i].size);
      return add(p, sub(m, p), share);
    });
  }
  // Thicker lining over the chest hides the fine anatomy under the neoprene.
  if (rider !== 'teo') {
    for (let pass = 0; pass < 28; pass++) {
      v = v.map((p, i) => {
        const cover = smooth(0.109, 0.147, p[0]) * smooth(0.19, 0.085, Math.abs(p[2])) * smooth(0.16, 0.07, Math.abs(p[1] - 1.31));
        if (!cover || !inBody.has(i)) return p;
        const mean = [...near[i]].reduce((x, j) => x + v[j][0], 0) / near[i].size;
        return [p[0] + (mean - p[0]) * 0.52 * cover, p[1], p[2]];
      });
    }
  }
  // It bridges the hollow of the seat instead of going into it.
  for (let pass = 0; pass < 90; pass++) {
    v = v.map((p, i) => {
      const share = 0.6 * smooth(0.075, 0.03, Math.abs(p[2])) * smooth(0.74, 0.8, p[1]) * smooth(1.1, 1.02, p[1]) * smooth(0.045, -0.01, p[0]);
      if (!inBody.has(i) || !share) return p;
      let m: P = [0, 0, 0];
      for (const j of near[i]) m = add(m, v[j], 1 / near[i].size);
      return add(p, sub(m, p), share);
    });
  }
  // Board shorts hang from the waist, leaving a little room around the thighs.
  if (rider === 'teo') {
    v = v.map((p, i) => {
      if (!inBody.has(i) || suit[i] < 0) return p;
      const loose = smooth(1.02, 0.72, p[1]);
      const round = unit([p[0] - 0.015, 0, p[2] - Math.sign(p[2]) * 0.095]);
      return add(p, round, Math.min(0.019, Math.abs(p[2]) * 0.16) * loose * (1 + 0.19 * Math.cos(p[2] * 127 + p[1] * 7)));
    });
  }
  const out = normalsOf(v);
  v = v.map((p, i) => (inBody.has(i) ? add(p, out[i], THICK * smooth(-0.002, EDGE, suit[i])) : p));

  // One point for each place on the body and in its picture.
  const eyes = { L: joints.eyeL, R: joints.eyeR };
  const known = new Map<string, number>();
  const points: { p: number; u: [number, number]; part: 0 | 1 }[] = [];
  const index: number[] = [];
  for (const { part: which, at } of faces) {
    const ids = at.map(([p, t]) => {
      let u = vt[t];
      if (which === 1) {
        const eye = v[p][2] > 0 ? eyes.R : eyes.L;
        const d = unit(sub(v[p], eye));
        // Round the pupil: the angle from straight ahead is the distance from the middle.
        const far = Math.acos(Math.min(1, Math.max(-1, d[0]))) / Math.PI;
        const flat = Math.hypot(d[1], d[2]) || 1;
        u = [EYE[0] + (EYE[2] * far * d[2]) / flat, EYE[1] + (EYE[2] * far * d[1]) / flat];
      }
      const key = `${p}/${u}`;
      if (!known.has(key)) {
        known.set(key, points.length);
        points.push({ p, u, part: which });
      }
      return known.get(key)!;
    });
    for (let k = 2; k < ids.length; k++) index.push(ids[0], ids[k - 1], ids[k]);
  }

  /** Fewer triangles between the same points: takes out the edge that changes the shape least, again and again. */
  function simpler(all: number[], wanted: number): number[] {
    const n = points.length;
    const cost = Array.from({ length: n }, () => new Float64Array(10));
    const edges = new Map<string, number>();
    const tris: ([number, number, number] | null)[] = [];
    const of: Set<number>[] = Array.from({ length: n }, () => new Set());
    const place = (i: number) => v[points[i].p];
    for (let t = 0; t < all.length; t += 3) {
      const tri = [all[t], all[t + 1], all[t + 2]] as [number, number, number];
      const id = tris.push(tri) - 1;
      const area = cross(sub(place(tri[1]), place(tri[0])), sub(place(tri[2]), place(tri[0])));
      const m = unit(area);
      const w = Math.hypot(...area);
      const d = -dot(m, place(tri[0]));
      const q = [m[0], m[1], m[2], d];
      tri.forEach((i, k) => {
        of[i].add(id);
        let c = 0;
        for (let a = 0; a < 4; a++) for (let b = a; b < 4; b++) cost[i][c++] += w * q[a] * q[b];
        const j = tri[(k + 1) % 3];
        const key = i < j ? `${i},${j}` : `${j},${i}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      });
    }
    // Points on an edge of the picture stay, or it would tear there. So does the suit's edge.
    const fixed = new Uint8Array(n);
    for (const [key, count] of edges) if (count < 2) for (const i of key.split(',')) fixed[+i] = 1;
    const price = (a: number, b: number) => {
      const [x, y, z] = place(b);
      const q = cost[a].map((c, i) => c + cost[b][i]);
      const shape = q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9];
      const far = Math.hypot(...sub(place(a), place(b)));
      return shape + 1e-9 * far + (Math.abs(suit[points[a].p]) < 0.012 ? 1e-7 : 0);
    };
    let left = tris.length;
    while (left > wanted) {
      const list: [number, number, number][] = [];
      for (let a = 0; a < n; a++) {
        if (fixed[a] || !of[a].size) continue;
        let best: [number, number, number] | null = null;
        for (const t of of[a]) for (const b of tris[t]!) if (b !== a) { const c = price(a, b); if (!best || c < best[0]) best = [c, a, b]; }
        if (best) list.push(best);
      }
      list.sort((a, b) => a[0] - b[0]);
      const touched = new Uint8Array(n);
      let done = 0;
      for (const [, a, b] of list.slice(0, Math.max(50, list.length >> 2))) {
        if (left <= wanted) break;
        if (touched[a] || touched[b]) continue;
        const shared = [...of[a]].filter((t) => tris[t]!.includes(b));
        const others = [...of[a]].filter((t) => !tris[t]!.includes(b));
        const ring = (i: number) => new Set([...of[i]].flatMap((t) => tris[t]!).filter((j) => j !== i));
        const [ra, rb] = [ring(a), ring(b)];
        if ([...ra].filter((j) => rb.has(j)).length !== 2) continue;
        const flips = others.some((t) => {
          const was = tris[t]!.map(place) as [P, P, P];
          const now = tris[t]!.map((i) => place(i === a ? b : i)) as [P, P, P];
          const [m, k] = [was, now].map(([p, q, r]) => unit(cross(sub(q, p), sub(r, p))));
          return dot(m, k) < 0.5;
        });
        if (flips) continue;
        for (const t of shared) {
          for (const i of tris[t]!) of[i].delete(t);
          tris[t] = null;
          left--;
        }
        for (const t of others) {
          tris[t] = tris[t]!.map((i) => (i === a ? b : i)) as [number, number, number];
          of[b].add(t);
        }
        of[a].clear();
        cost[b] = cost[b].map((c, i) => c + cost[a][i]);
        for (const i of [...ra, ...rb]) touched[i] = 1;
        done++;
      }
      if (!done) break;
    }
    return tris.filter((t) => t !== null).flat();
  }
  const simple = simpler(index, SIMPLE);
  // Round the longest facets on the jaw and cheeks. A cubic edge with
  // tangents from the smooth normals sets the midpoint of each shared edge.
  const curves = new Map<number, { a: number; b: number; lift: P; count: number }>();
  for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = index[t + k], b = index[t + (k + 1) % 3];
    const i = points[a].p, j = points[b].p;
    const cheek = ([x, y, z]: P) => x > 0.073 && Math.abs(z) > 0.022 && y > joints.lip[1] - 0.047 && y < joints.eyeR[1] + 0.05;
    if (!cheek(v[i]) || !cheek(v[j]) || points[a].part || !near[i].has(j)) continue;
    const key = Math.min(a, b) * 65536 + Math.max(a, b);
    const edge = curves.get(key);
    if (edge) edge.count++;
    else {
      const d = sub(v[j], v[i]);
      const lift = add(add([0, 0, 0], out[i], -dot(d, out[i]) / 8), out[j], dot(d, out[j]) / 8);
      curves.set(key, { a, b, lift, count: 1 });
    }
  }
  const bends = [...curves.values()].filter(({ count }) => count === 2);
  bends.sort((a, b) => dot(b.lift, b.lift) - dot(a.lift, a.lift));
  for (const { a, b, lift } of bends.slice(0, 90)) {
    const i = points[a].p, j = points[b].p, p = v.length;
    const u = points[a].u, w = points[b].u, mid = points.length;
    v.push(add(add(v[i], sub(v[j], v[i]), 0.5), lift));
    near.push(new Set([i, j]));
    out.push(unit(add(out[i], out[j])));
    blink.push([0, 0, 0]);
    weights.push(weights[i]);
    suit.push(suit[i]);
    points.push({ p, u: [(u[0] + w[0]) / 2, (u[1] + w[1]) / 2], part: 0 });
    for (let t = 0; t < index.length; t += 3) {
      const tri = [index[t], index[t + 1], index[t + 2]];
      if (!tri.includes(a) || !tri.includes(b)) continue;
      index[t + tri.indexOf(b)] = mid;
      tri[tri.indexOf(a)] = mid;
      index.push(...tri);
    }
  }
  await skinPicture(from, rider, points, index, suit);

  // Wet hair, combed back by the wind and the water: locks that each start on the scalp and follow the head.
  let seed = 11;
  const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const eye = joints.eyeR;
  const centre: P = [eye[0] - 0.074, eye[1] + 0.023, 0];
  joints.scalp = centre;
  // Meet the skull along a ray from its centre. Ignore the ears where hair tucks behind them.
  const skull = faces.filter((f) => f.part === 0 && f.at.every(([i]) => v[i][1] > eye[1] - 0.105))
    .flatMap(({ at }) => at.slice(2).map((_, i) => {
      const a = sub(v[at[0][0]], centre);
      const b = sub(v[at[i + 1][0]], centre);
      const c = sub(v[at[i + 2][0]], centre);
      const normal = cross(sub(b, a), sub(c, a));
      return { ab: cross(a, b), bc: cross(b, c), ca: cross(c, a), normal, height: dot(a, normal) };
    })).filter((t) => t.height > 0);
  function scalp(ray: P, lift: number) {
    let radius = Infinity;
    for (const { ab, bc, ca, normal, height } of skull) {
      if (dot(ab, ray) < 0 || dot(bc, ray) < 0 || dot(ca, ray) < 0) continue;
      radius = Math.min(radius, height / dot(normal, ray));
    }
    if (!Number.isFinite(radius)) radius = 0.09;
    const ear = smooth(0.48, 0.18, Math.abs(ray[0])) * smooth(0.12, -0.16, ray[1]) * smooth(0.28, 0.68, Math.abs(ray[2]));
    const p = add(centre, ray, radius + lift);
    p[2] = Math.sign(p[2]) * mix(Math.abs(p[2]), Math.min(Math.abs(p[2]), 0.068), ear);
    return p;
  }
  const LOCKS = 1330;
  const KNOTS = 10;
  const hair: number[] = [];
  const tails = rider === 'maya' ? TAIL_LOCKS : 0;
  // Layers of wet hair fan from the tie, then gather into tapered, wavy ends.
  for (let l = 0; l < tails; l++) {
    const phase = l * 2.4;
    const radius = Math.sqrt(chance());
    const length = mix(0.24, 0.39, chance());
    for (let k = 0; k < KNOTS; k++) {
      const t = k / (KNOTS - 1);
      const spread = radius * (0.014 + 0.031 * Math.sin(2.6 * t));
      const wave = 0.011 * t * Math.sin(t * 12 + phase);
      hair.push(TIE[0] - 0.104 * (1 - Math.exp(-6 * t)) + spread * Math.cos(phase) * t + wave,
        TIE[1] + 0.048 * Math.sin(4 * t) - length * t ** 1.55 + spread * Math.cos(phase) * (1 - t),
        spread * Math.sin(phase) + wave);
    }
  }
  // A broken, rounded hairline, with a dip over the temples and a clear arch around the ear.
  // Seed extra locks along the edge where they are seen against skin.
  for (let l = tails; l < LOCKS; l++) {
    const wisp = l >= LOCKS - WISPS;
    const angle = l * 2.399963 + 0.08 * (chance() - 0.5);
    const x = Math.cos(angle), z = Math.sin(angle);
    const recede = rider === 'sal' ? 0.2 * smooth(0.2, 0.65, x) : 0;
    const edge = -0.96 + 0.81 * smooth(-0.73, -0.1, x) - 0.35 * smooth(0.08, 0.32, x)
      + 0.69 * smooth(0.31, 0.58, x) + 0.31 * smooth(0.58, 0.96, x) + recede;
    const latitude = wisp ? edge - 0.075 * chance()
      : mix(edge, 1.57, l % 5 === 0 ? 0 : chance() ** 1.42) + 0.115 * (chance() - 0.5);
    const root: P = [x * Math.cos(latitude), Math.sin(latitude), z * Math.cos(latitude)];
    const crest = smooth(0.02, 0.65, root[1]);
    const turn = chance() - 0.5;
    const phase = chance() * 6.28;
    const wave = rider === 'teo' ? 0.008 : 0.002;
    const wavePhase = rider === 'teo' ? root[0] * 8 + root[2] * 6 + 0.26 * phase : phase;
    const temple = smooth(0.44, 0.25, root[0]) * smooth(0.15, -0.1, root[1]);
    const length = mix(0.52, 0.98, chance()) * (1 + crest * 0.38);
    const lift = wisp ? mix(0.0015, 0.0034, chance())
      : mix(0.006, 0.014, chance()) + crest * (rider === 'teo' ? 0.024 : 0.008);
    const toTie = unit(sub([...TIE], centre));
    const sweep: P = rider === 'maya' ? toTie : [-0.68, -0.66 + 0.92 * crest, turn * 0.49 + 0.63 * crest];
    const tangent = unit(add(sweep, root, -dot(sweep, root)));
    const across = cross(tangent, root);
    const arc = wisp ? mix(0.19, 0.44, chance()) : rider === 'maya' ? Math.min(1.47, Math.acos(dot(root, toTie))) : length * (1 - 0.64 * temple);
    const base = scalp(root, 0);
    for (let k = 0; k < KNOTS; k++) {
      const t = k / (KNOTS - 1);
      const bend = Math.sin(wavePhase + 6.7 * t);
      if (rider === 'noa') {
        // Tightly wound, with the last half turn curling back into the crown.
        const curl = t * (10.7 + 2.1 * turn) + phase;
        const radius = (wisp ? 0.002 : 0.0048 + 0.003 * turn) * (0.74 + 0.5 * t);
        const rise = wisp ? lift + 0.003 : lift + 0.013 * crest + 0.006;
        const p = add(base, root, Math.sin(t * 1.99) * rise - 0.002);
        hair.push(...add(add(p, tangent, Math.cos(curl) * radius), across, Math.sin(curl) * radius));
      } else {
        const twist = (rider === 'maya' ? 0.27 * Math.sin(root[2] * 4 - 0.8) * crest : 0) + turn * 0.34;
        const drift = wisp ? turn * 0.17 + 0.012 * bend : twist + wave * 14 * bend;
        const way = add(add(root, tangent, Math.tan(t * arc)), across, t * drift);
        const up = Math.sin(Math.min(1, t * 1.9) * 1.57) * (lift + (wisp ? 0 : wave * bend * (0.32 + crest * 0.68)));
        const p = scalp(unit(way), up * (1 - (wisp ? 0.5 : 0.28) * t) - 0.0007);
        if (rider !== 'maya' && rider !== 'sal' && p[1] < eye[1] - 0.055) p[1] = eye[1] - 0.055 + 0.15 * (p[1] - eye[1] + 0.055);
        hair.push(...p);
      }
    }
  }

  const count = points.length;
  const place = new Int16Array(count * 3);
  const picture = new Uint16Array(count * 2);
  const bones = new Uint8Array(count * 4);
  const share = new Uint8Array(count * 4);
  /** How far inside the suit, in half millimetres, and which part: 0 for the body, 1 for the eyes. */
  const kind = new Int8Array(count * 2);
  const lids: number[] = [];
  const shadow = new Uint8Array(count);
  // Upper and lower rims from the tear duct outwards, right eye then left.
  const rim = [102, 60, 57, 54, 1, 0, 6, 9, 12, 15, 18, 72, 53, 50, 47, 44, 41, 36, 33, 30, 27, 24];
  const lashes = [0, 6784].flatMap((side) => rim.map((id) => points.findIndex(({ p }) => p === id + side)));
  points.forEach(({ p, u, part: which }, i) => {
    const [x, y, z] = blink[p];
    if (x || y || z) lids.push(i, ...[z, y, -x].map((d) => Math.round(d * scale * 100000)));
    // Small hollows that a screen space shadow misses, especially in the face and between fingers.
    let hollow = 0;
    for (const j of near[p]) hollow += dot(out[p], unit(sub(v[j], v[p]))) / near[p].size;
    shadow[i] = 255 * Math.max(0.25, Math.min(1, 1 - 1.75 * hollow));
    v[p].forEach((x, k) => (place[i * 3 + k] = Math.round(x * 16000)));
    u.forEach((x, k) => (picture[i * 2 + k] = Math.round(x * 65535)));
    const top = (which === 1 ? [['head', 1] as [string, number]] : [...weights[p]]).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const all = top.reduce((s, [, w]) => s + w, 0);
    let rest = 255;
    top.forEach(([name, w], k) => {
      const id = BONES.indexOf(name);
      if (id < 0) throw new Error(`No bone called ${name}`);
      bones[i * 4 + k] = id;
      rest -= share[i * 4 + k] = Math.round((w / all) * 255);
    });
    share[i * 4] += rest;
    kind[i * 2] = which === 1 ? -127 : Math.max(-127, Math.min(127, Math.round(suit[p] * 2000)));
    kind[i * 2 + 1] = which;
  });
  const parts = [place, picture, bones, share, kind, new Uint16Array(index), new Uint16Array(simple), Int16Array.from(hair, (x) => Math.round(x * 16000)), shadow, new Int16Array(lids)];
  const about = Buffer.from(JSON.stringify({ rider, lashes, lids: lids.length, points: count, triangles: index.length / 3, simple: simple.length / 3, locks: LOCKS, knots: KNOTS, joints: Object.fromEntries(Object.entries(joints).map(([n, p]) => [n, p.map((x) => +x.toFixed(4))])) }));
  const pad = (b: Buffer) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, 32)]);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(pad(about).length);
  const file = Buffer.concat([size, pad(about), ...parts.map((a) => pad(Buffer.from(a.buffer, a.byteOffset, a.byteLength)))]);
  writeFileSync(new URL(`../src/render/body/${rider}.bin`, import.meta.url), file);
  console.log(`${rider}: ${count} points, ${index.length / 3} triangles, ${simple.length / 3} in the simple one, ${(file.length / 1024).toFixed(0)} KB`);
}
