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
import { WITH_SHORTS } from '../src/render/body/bones.ts';
import { RIDER_IDS, type RiderId } from '../src/sim/surf/gear.ts';
import { drawStrands } from './strands.ts';
import { BASE_END, BODY_END, BREAK_END, ESCAPES, FLY_END, LOCKS, TAIL_LOCKS, TIE } from '../src/render/body/ponytail.ts';
import { dress, type Point } from './clothes.ts';
import { add, build, contours, cross, dot, lerp, restFingers, smooth, sub, unit, type P } from './shape.ts';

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
    maya: [0.6, 0.4, 0, 0.7, 0.34, 0.09],
    teo: [0.84, 0.08, 0, 0.58, 0.3, 0.06],
    noa: [0.68, 0.3, 0, 0.45, 0.35, 0.07],
    sal: [0.52, 0.37, 0.72, 0.35, 0.29, 0.035],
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
  targets.push(...shape[rider], ['asym/asym-nose-1-' + side, 0.27], ['asym/asym-jaw-2-' + side, 0.18],
    ['asym/asym-cheek-1-' + side, 0.28], ['asym/asym-mouth-1-' + side, 0.33], ['mouth/mouth-angles-up', 0.26],
    [expression + 'mouth-corner-puller', smile], [expression + 'eyebrows-left-extern-up', 0.16],
    [expression + 'eye-left-slit', squint], [expression + 'eye-right-slit', squint + 0.04]);
  for (const s of ['l', 'r']) {
    targets.push(['cheek/' + s + '-cheek-bones-incr', rider === 'maya' ? 0.44 : rider === 'noa' ? 0.49 : 0.35],
      ['cheek/' + s + '-cheek-volume-incr', (woman ? 0.27 : 0.13) + (side === s ? 0.055 : 0)], ['eyes/' + s + '-eye-bag-incr', 0.09 + 0.35 * older],
      ['eyes/' + s + '-eye-corner2-up', woman ? 0.17 : 0]);
  }
  return { targets, expression };
}

// Estimate the share of the sky hidden by the nearby face, including the
// opposite side of a fold. Each triangle stands for a disc of the same area.
function faceShade(points: Point[], index: number[], v: P[], normal: P[], throat: number) {
  const discs: { centre: P; out: P; radius2: number }[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const a = points[index[t]], b = points[index[t + 1]], c = points[index[t + 2]];
    if (a.part !== 0 || v[a.p][1] < throat) continue;
    const first = v[a.p], second = v[b.p], third = v[c.p];
    const area = cross(sub(second, first), sub(third, first));
    discs.push({ centre: lerp(lerp(first, second, 0.5), third, 1 / 3), out: unit(area), radius2: Math.hypot(...area) / (2 * Math.PI) });
  }
  return (i: number) => {
    const p = v[i];
    if (p[1] < throat) return 1;
    let obscured = 0;
    for (const { centre, out, radius2 } of discs) {
      const d = sub(centre, p);
      const r2 = dot(d, d);
      if (r2 > 0.08 ** 2 || r2 < 1e-10) continue;
      const facing = dot(d, normal[i]), back = -dot(d, out);
      if (facing <= 0 || back <= 0) continue;
      obscured += facing * back / r2 * radius2 / (radius2 + r2) * (1 - r2 / 0.08 ** 2);
    }
    return 1 - smooth(throat, throat + 0.034, p[1]) * Math.min(0.82, obscured * 1.15);
  };
}

/** Wrist clearance, rise at the side of the thigh and collar height, m. */
const WRIST = 0.03;
const HIP_RISE = 0.047;
const COLLAR = 0.039;
/** Where the eyes' own picture is, in the empty corner of the body's. */
const EYE = [0.9, 0.9, 0.07];
/** Triangles left in the simple body. */
const SIMPLE = 7000;

/** Name surfers after the folder to make only those. Run one of these for each surfer at the same time to finish sooner. */
const wanted = process.argv.slice(3);
drawStrands();
for (const rider of RIDER_IDS) if (!wanted.length || wanted.includes(rider)) await make(rider);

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
  const breadth = { maya: 0.014, noa: 0.019, sal: 0.015, teo: 0.011 }[rider];
  const inset = { maya: 0.016, noa: 0.019, sal: 0.02, teo: 0.023 }[rider];
  v = v.map(([x, y, z]) => build([z * scale, (y - low) * scale, -x * scale], breadth, inset));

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
      joints[`tip${f}${s}`] = tail(`toe${f}-${f === 1 ? 2 : 3}.${s}`);
      for (let k = 1; k <= 3; k++) joints[`finger${f}${k}${s}`] = head(`finger${f}-${k}.${s}`);
      joints[`finger${f}4${s}`] = tail(`finger${f}-3.${s}`);
    }
  }

  // Keep landmarks on the actual lip and lids after the face targets have moved them.
  joints.lip = v[474];
  joints.corner = v[442];
  joints.lid = v[1];
  joints.lower = v[44];
  // Bring the resting lips together along the rising corners. Leave the
  // outside of each lip full and let the expression shapes part them again.
  for (const i of inBody) {
    const [x, y, z] = v[i];
    const across = Math.abs(z) / joints.corner[2];
    const seam = joints.lip[1] + (joints.corner[1] - joints.lip[1]) * across ** 2;
    const dy = y - seam;
    const press = smooth(1, 0.52, across) * smooth(0.009, 0.0015, Math.abs(dy)) * smooth(-0.02, -0.01, x - joints.lip[0]);
    v[i][1] -= press * Math.max(-0.0014, Math.min(0.0014, dy)) * 0.91;
  }
  if (rider === 'maya') {
    // Narrow the jaw below the cheekbones, keeping the ears and mouth in place.
    for (const i of inBody) {
      const [x, y, z] = v[i];
      const below = joints.eyeR[1] - y;
      const jaw = smooth(0.018, 0.061, below) * smooth(0.128, 0.084, below);
      v[i][2] -= Math.sign(z) * 0.0044 * jaw * smooth(0.026, 0.056, Math.abs(z)) * smooth(0.032, 0.068, x);
    }
  }
  // Blink, effort, surprise, wince, grin and the extra lid lift in surprise.
  const face = (parts: Record<string, number>) => {
    const delta: P[] = v.map(() => [0, 0, 0]);
    for (const [part, share] of Object.entries(parts)) {
      if (part.includes('#')) {
        apply(expression + part.replace('#', 'left'), share, delta);
        apply(expression + part.replace('#', 'right'), share * (part.startsWith('eyebrows') ? 0.88 : 1), delta);
      } else apply(expression + part, share, delta);
    }
    return delta;
  };
  const expressions = [
    face({ 'eye-#-closure': 1 }),
    face({ 'eyebrows-#-down': 0.65, 'nose-#-dilatation': 0.38, 'mouth-pursing': 0.12, 'mouth-depression': 0.35 }),
    face({ 'eyebrows-#-up': 0.58, 'mouth-open': 0.12, 'mouth-pursing': 0.1 }),
    face({ 'eyebrows-#-down': 1, 'nose-#-elevation': 0.88, 'mouth-depression': 0.86, 'mouth-depression-retraction': 0.18, 'mouth-retraction': 0.44 }),
    face({ 'eyebrows-#-extern-up': 0.31, 'mouth-corner-puller': 0.54, 'mouth-upward-retraction': 0.22, 'mouth-part-later': 0.22 }),
    face({ 'eye-#-opened-up': 0.93 }),
  ];

  // In a wince one corner of the mouth pulls down harder than the other.
  for (const i of inBody) {
    const [x, y, z] = v[i];
    const corner = Math.hypot(x - joints.corner[0], y - joints.corner[1], Math.abs(z) - Math.abs(joints.corner[2]));
    expressions[3][i][1] -= (z > 0 ? 0.006 : 0.003) * smooth(0.026, 0.005, corner) / scale;
  }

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
      // The leg continues 45 mm up inside the open hem.
      return Math.min(p[1] - joints.kneeR[1] - 0.113, joints.hipR[1] + 0.114 - p[1] - 0.09 * p[0]);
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
      // Keep the entire opening on the thigh, clear of the fold at the hip.
      const rise = HIP_RISE * smooth(0.028, 0.19, Math.abs(p[2]));
      const hem = rider === 'sal' ? joints.footR[1] + 0.036 : rider === 'noa' ? joints.kneeR[1] + 0.19 : 0.747 + rise;
      inside = Math.min(inside, p[1] - hem);
    }
    if (has(/^(neck\d|head|chest|clavicle.)$/)) {
      // The collar slopes down to the throat.
      const way = unit([0.42, 1, 0]);
      const throat = rider === 'sal' ? 0.013 * smooth(0, 0.062, p[0] - joints.neck1[0]) : 0;
      inside = Math.min(inside, COLLAR - throat - dot(sub(p, joints.neck1), way));
      // Keep the head in the four strongest influences all around the collar.
      const collar = smooth(0.055, 0.021, Math.abs(inside)) * smooth(0.12, 0.07, Math.abs(p[2]));
      for (const name of ['clavicleL', 'clavicleR']) {
        const w = of.get(name);
        if (!collar || !w) continue;
        of.set(name, w * (1 - collar));
        of.set('chest', (of.get('chest') ?? 0) + w * collar);
      }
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
  // Spread the rotation over both sides of the joint, especially on the outside of a bend.
  for (let pass = 0; pass < 5; pass++) {
    const previous = weights.slice();
    for (const i of inBody) {
      const s = v[i][2] > 0 ? 'R' : 'L';
      const around = (bone: string, radius: number) => smooth(radius, radius * 0.48, Math.hypot(...sub(v[i], joints[bone + s])));
      const blur = Math.max(0.53 * around('shoulder', 0.16), 0.32 * around('elbow', 0.105),
        0.36 * around('hip', 0.16), 0.37 * around('knee', 0.12));
      if (!blur) continue;
      const mixed = new Map<string, number>();
      const take = (j: number, share: number) => {
        for (const [name, w] of previous[j]) mixed.set(name, (mixed.get(name) ?? 0) + w * share);
      };
      take(i, 1 - blur);
      for (const j of near[i]) take(j, blur / near[i].size);
      for (const joint of ['elbow', 'knee', 'hip', 'shoulder']) {
        const half = joint + 'Half' + s;
        const w = mixed.get(half) ?? 0;
        if (w) mixed.set(half, w * (1 + 0.14 * (1 - w)));
      }
      const total = [...mixed.values()].reduce((a, b) => a + b);
      for (const [bone, w] of mixed) mixed.set(bone, w / total);
      weights[i] = mixed;
    }
  }
  restFingers(v, joints, weights);
  const normals = normalsOf(v);
  const nails = new Float32Array(v.length);
  for (const i of inBody) {
    const { place, nail } = contours(v[i], normals[i], joints, weights[i]);
    v[i] = place;
    nails[i] = nail;
  }
  // Soften the line under the chin and across the jaw without moving the lips or ears.
  const jaw = ([x, y, z]: P) => {
    const h = y - joints.lip[1];
    return smooth(0.048, 0.084, x) * smooth(-0.073, -0.045, h)
      * Math.max(smooth(0.065, 0.026, h) * smooth(0.033, 0.052, Math.abs(z)), smooth(-0.012, -0.029, h));
  };
  for (let pass = 0; pass < 3; pass++) {
    const before = v.slice();
    for (const i of inBody) {
      const amount = jaw(before[i]);
      if (!amount) continue;
      let centre: P = [0, 0, 0];
      for (const j of near[i]) centre = add(centre, before[j], 1 / near[i].size);
      v[i] = lerp(before[i], centre, 0.31 * amount);
    }
  }
  const normal = normalsOf(v);

  // One point for each place on the body and in its picture.
  const eyes = { L: joints.eyeL, R: joints.eyeR };
  const known = new Map<string, number>();
  const points: Point[] = [];
  const triangles: number[] = [];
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
    for (let k = 2; k < ids.length; k++) triangles.push(ids[0], ids[k - 1], ids[k]);
  }

  const index = dress({ rider, joints, v, weights, suit, near, normal }, points, triangles);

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
    if (points[a].part || points[b].part || !near[i] || !near[j]) continue;
    if (!(jaw(v[i]) && jaw(v[j])) && !(cheek(v[i]) && cheek(v[j]) && near[i].has(j))) continue;
    const key = Math.min(a, b) * 65536 + Math.max(a, b);
    const edge = curves.get(key);
    if (edge) edge.count++;
    else {
      const d = sub(v[j], v[i]);
      const lift = add(add([0, 0, 0], normal[i], -dot(d, normal[i]) / 8), normal[j], dot(d, normal[j]) / 8);
      curves.set(key, { a, b, lift, count: 1 });
    }
  }
  const bends = [...curves.values()].filter(({ count }) => count === 2);
  bends.sort((a, b) => dot(b.lift, b.lift) - dot(a.lift, a.lift));
  for (const { a, b, lift } of bends.slice(0, 780)) {
    const i = points[a].p, j = points[b].p, p = v.length;
    const u = points[a].u, w = points[b].u, mid = points.length;
    v.push(add(add(v[i], sub(v[j], v[i]), 0.5), lift));
    // The clothes added points without neighbours, so these go in by number.
    near[p] = new Set([i, j]);
    normal[p] = unit(add(normal[i], normal[j]));
    for (const delta of expressions) delta[p] = lerp(delta[i], delta[j], 0.5);
    weights.push(weights[i]);
    suit.push(suit[i]);
    points.push({ p, u: [(u[0] + w[0]) / 2, (u[1] + w[1]) / 2], part: 0 });
    for (let t = 0; t < index.length; t += 3) {
      if (index[t] !== a && index[t + 1] !== a && index[t + 2] !== a) continue;
      const tri = [index[t], index[t + 1], index[t + 2]];
      if (!tri.includes(b)) continue;
      index[t + tri.indexOf(b)] = mid;
      tri[tri.indexOf(a)] = mid;
      index.push(...tri);
    }
  }
  await skinPicture(from, rider, points, index, suit);

  const beforeTeeth = index.length;
  // Tuck the crowns under the upper lip. Expose the rounded ends as the lips part.
  for (const sign of [-1, 1]) {
    const edges = [0, 0.0083, 0.015, 0.0206, 0.025];
    for (let k = 0; k < edges.length - 1; k++) {
      for (const t of [0, 0.12, 0.5, 0.88, 1]) {
        const z = edges[k] + t * (edges[k + 1] - edges[k]);
        const end = (t * 2 - 1) ** 6;
        const x = joints.lip[0] - 0.003 - 27 * z * z - 0.00055 * end;
        const y = joints.lip[1] + 0.002 + 5.5 * z * z + 0.00062 * end;
        const a = points.length;
        for (const h of [0, 1]) {
          const p = v.push([x, y + 0.008 * h, z * sign]) - 1;
          expressions[2][p] = [0, -0.006 / scale, -0.003 / scale];
          expressions[4][p] = [0, (rider === 'sal' ? -0.008 : -0.0058) / scale, rider === 'noa' ? 0.001 / scale : 0];
          weights.push(new Map([['head', 1]]));
          suit.push(-0.2);
          points.push({ p, u: [0.978 + t * 0.017, 0.949 + 0.018 * h], part: 0 });
        }
        if (t) {
          if (sign > 0) index.push(a - 2, a - 1, a, a, a - 1, a + 1);
          else index.push(a - 2, a, a - 1, a, a + 1, a - 1);
        }
      }
    }
  }

  // Draw the guides in the resting head so every layer follows its own skull.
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
  const gathered = rider === 'maya';
  function scalp(ray: P, lift: number) {
    let radius = Infinity;
    for (const { ab, bc, ca, normal, height } of skull) {
      if (dot(ab, ray) < 0 || dot(bc, ray) < 0 || dot(ca, ray) < 0) continue;
      radius = Math.min(radius, height / dot(normal, ray));
    }
    if (!Number.isFinite(radius)) radius = 0.09;
    const ear = gathered
      ? smooth(0.42, 0.15, Math.abs(ray[0] + 0.04)) * smooth(-0.1, -0.27, ray[1])
      : smooth(0.48, 0.26, Math.abs(ray[0] + 0.045)) * smooth(0.005, -0.19, ray[1]);
    const rim = gathered ? 0.083 + 0.78 * lift : 0.066 + 0.16 * lift;
    const p = add(centre, ray, radius + lift);
    p[2] = Math.sign(p[2]) * mix(Math.abs(p[2]), Math.min(Math.abs(p[2]), rim), ear * smooth(0.28, 0.68, Math.abs(ray[2])));
    return p;
  }
  const KNOTS = 10;
  const hair: number[] = [];
  const tails = rider === 'maya' ? TAIL_LOCKS : 0;
  // A shared bend carries the tail down from the tie. The ends separate into waves.
  for (let l = 0; l < tails; l++) {
    const phase = l * 2.4;
    const radius = Math.sqrt(chance());
    const length = mix(0.235, 0.39, chance());
    for (let k = 0; k < KNOTS; k++) {
      const t = k / (KNOTS - 1);
      const spread = radius * (0.012 + 0.023 * Math.sin(2.6 * t));
      const wave = 0.022 * t * Math.sin(t * 11 + phase);
      hair.push(TIE[0] + 0.012 - 0.1 * (1 - Math.exp(-5 * t)) + spread * Math.cos(phase) * t + wave + 0.018 * Math.sin(t * 6),
        TIE[1] + 0.026 * Math.sin(4 * t) - length * t ** 1.48 + spread * Math.cos(phase) * (1 - t),
        spread * Math.sin(phase) + wave + 0.031 * Math.sin(t * 8) * t);
    }
  }

  const toTie = unit(sub([...TIE], centre));
  for (let l = tails; l < LOCKS; l++) {
    const base = l < BASE_END;
    const fly = l >= BREAK_END && l < FLY_END;
    const wisp = l >= FLY_END;
    const escaped = rider === 'maya' && l >= LOCKS - ESCAPES;
    const angle = escaped ? (l % 2 ? 1 : -1) * ((l % 3 ? 1.116 : 2.04) + 0.052 * chance())
      : l * 2.399963 + 0.066 * (chance() - 0.5);
    const x = Math.cos(angle), z = Math.sin(angle);
    const recede = rider === 'sal' ? 0.18 * smooth(0.35, 0.68, x) * smooth(1.02, 0.8, x) + 0.064 : 0;
    // Raise the gathered roots off the neck. Let shorter hairs reach below the main sweep.
    const neck = gathered ? smooth(-0.36, -0.8, x) : 0;
    const edge = -0.91 + neck * (0.225 + 0.063 * Math.sin(angle * 19))
      + 0.72 * smooth(-0.74, -0.07, x) - (gathered ? 0.052 : 0.27) * smooth(0.04, 0.34, x)
      + (gathered ? 0.372 : 0.59) * smooth(0.32, 0.57, x) + 0.40 * smooth(0.57, 0.91, x) + recede
      + 0.025 * Math.sin(angle * 17) + 0.019 * Math.sin(angle * 9 + 1);
    const latitude = escaped ? (x > 0 ? -0.12 : -0.28) + 0.07 * chance()
      : wisp ? edge - (0.09 + 0.11 * neck) * chance()
      : mix(edge, 1.56, l % 5 === 0 ? 0 : chance() ** 1.4) + 0.105 * (chance() - 0.45);
    const root: P = [x * Math.cos(latitude), Math.sin(latitude), z * Math.cos(latitude)];
    const crest = smooth(0.02, 0.75, root[1]);
    const turn = chance() - 0.5;
    const phase = chance() * 6.28;
    const temple = smooth(0.51, 0.28, root[0]) * smooth(0.1, -0.21, root[1]) * smooth(-0.1, 0.2, root[0]);
    const length = mix(0.52, 1.09, chance()) * (1 + crest * 0.33);
    const volume = (rider === 'teo' ? 0.028 : rider === 'noa' ? 0.021 : 0.009) * crest;
    const lift = wisp ? mix(0.0023, 0.005, chance()) : base ? 0.006 + (rider === 'noa' ? 0.78 : 0.41) * volume
      : (mix(0.007, 0.014, chance()) + volume + (l >= BODY_END ? 0.004 : 0) + (fly ? 0.004 : 0)) * (1 - 0.47 * temple);
    // Send the sides down behind the ears. Turn the crown back and a little across.
    const front = smooth(0.42, 0.89, x);
    const back = smooth(-0.18, -0.78, root[0]);
    const sweep: P = rider === 'maya' ? toTie : [
      -0.86 + 0.2 * back, -0.64 + crest * 0.92 + 0.52 * front - 0.25 * back,
      turn * 0.29 + (rider === 'sal' ? 0.19 : 0.44) * crest + 0.36 * root[2] * back,
    ];
    const tangent = unit(add(sweep, root, -dot(sweep, root)));
    const across = cross(tangent, root);
    const nape = smooth(-0.2, -0.63, root[0]);
    const remaining = Math.max(0.07, latitude + 0.82);
    const arc = wisp ? mix(0.18, 0.43, chance()) : rider === 'maya' ? Math.min(1.85, Math.acos(dot(root, toTie)))
      : mix(length * (1 - 0.72 * temple), Math.min(length * 1.16, remaining * (0.9 + turn * 0.2)), nape);
    const start = scalp(root, 0);
    const wave = rider === 'teo' ? 0.007 : 0.0025;
    const offset = rider === 'teo' ? root[0] * 8 + root[2] * 6 + 0.21 * phase : phase;
    for (let k = 0; k < KNOTS; k++) {
      const t = k / (KNOTS - 1);
      const bend = Math.sin(offset + 7.4 * t);
      if (escaped) {
        const flow = t * ((x > 0 ? 0.076 : 0.064) + 0.017 * turn);
        const curl = Math.sin(t * 7.4 + 0.14 * phase);
        hair.push(start[0] + 0.006 * curl * t + (x > 0 ? 0.016 : -0.02) * t,
          start[1] - flow, start[2] + Math.sign(z) * (0.009 * Math.sin(4.1 * t) + 0.004 * t * curl + 0.003));
      } else if (rider === 'noa' && !base) {
        const curl = t * (10.4 + 3.2 * turn) + phase;
        const radius = (wisp ? 0.0014 : 0.0046 + 0.0026 * turn) * (0.74 + 0.5 * t);
        const rise = lift + (wisp ? 0.002 : 0.005);
        const p = add(add(start, root, Math.sin(t * 2.30) * rise - 0.001), tangent, t * 0.011);
        hair.push(...add(add(p, tangent, Math.cos(curl) * radius), across, Math.sin(curl) * radius));
      } else {
        const twist = (rider === 'maya' ? 0.14 * Math.sin(root[2] * 4 - 0.8) * crest : 0) + turn * 0.22;
        const drift = wisp ? turn * 0.11 : twist + wave * 10 * bend;
        const way = add(add([0, 0, 0], root, Math.cos(t * arc)), tangent, Math.sin(t * arc));
        const dir = unit(add(way, across, Math.sin(t * arc) * drift));
        const up = Math.sin(t * 2.29) * (lift + (wisp || base ? 0 : wave * bend * (0.35 + crest * 0.65)));
        // End the sweep before a ray can meet the neck or the far side of the head.
        if (dir[1] < -0.747) {
          dir[1] = -0.747 + 0.08 * (dir[1] + 0.747);
          const scale = Math.sqrt((1 - dir[1] ** 2) / (dir[0] ** 2 + dir[2] ** 2));
          dir[0] *= scale;
          dir[2] *= scale;
        }
        const p = scalp(dir, up - 0.00015);
        hair.push(...p);
      }
    }
  }

  const count = points.length;
  const place = new Int16Array(count * 3);
  const picture = new Uint16Array(count * 2);
  const bones: number[] = [];
  /** Signed distance inside the suit in half millimetres, then 1 for eyes, 0 for skin or cloth, -127..-1 for nails. */
  const kind = new Int8Array(count * 2);
  const shapes = expressions.map((): number[] => []);
  const shadow = new Uint8Array(count);
  const visible = faceShade(points, index, v, normal, joints.neck1[1] - 0.04);
  // Upper and lower rims from the tear duct outwards, right eye then left.
  const rim = [102, 60, 57, 54, 1, 0, 6, 9, 12, 15, 18, 72, 53, 50, 47, 44, 41, 36, 33, 30, 27, 24];
  const lashes = [0, 6784].flatMap((side) => rim.map((id) => points.findIndex(({ p }) => p === id + side)));
  points.forEach(({ p, u, part: which }, i) => {
    if (which === 0) expressions.forEach((delta, k) => {
      const [x, y, z] = delta[p] ?? [0, 0, 0];
      if (x || y || z) shapes[k].push(i, ...[z, y, -x].map((d) => Math.round(d * scale * 100000)));
    });
    // Small hollows that a screen space shadow misses, especially in the face and between fingers.
    let hollow = 0;
    if (which === 0 && near[p]) for (const j of near[p]) hollow += dot(normal[p], unit(sub(v[j], v[p]))) / near[p].size;
    const sky = which === 0 && near[p] ? visible(p) : 1;
    shadow[i] = 255 * sky * Math.max(0.25, Math.min(1, 1 - 1.75 * hollow));
    v[p].forEach((x, k) => (place[i * 3 + k] = Math.round(x * 16000)));
    u.forEach((x, k) => (picture[i * 2 + k] = Math.round(x * 65535)));
    const top = (which === 1 ? [['head', 1] as [string, number]] : [...weights[p]]).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const all = top.reduce((s, [, w]) => s + w, 0);
    // Mark the last bone with the high bit. Its share is all that is left of 255.
    const shares = top.map(([, w]) => Math.round((w / all) * 255));
    shares[0] += 255 - shares.reduce((a, b) => a + b);
    const used = shares.filter(Boolean).length;
    for (let k = 0; k < used; k++) {
      const id = WITH_SHORTS.indexOf(top[k][0]);
      if (id < 0 || id >= 128) throw new Error('Bad bone ' + top[k][0]);
      if (k === used - 1) bones.push(id | 128);
      else bones.push(id, shares[k]);
    }
    const distance = Math.min(127, Math.max(1, Math.round(Math.abs(suit[p]) * 2000)));
    kind[i * 2] = which === 1 ? -127 : which === 0 ? -distance : distance;
    kind[i * 2 + 1] = which === 1 ? 1 : -Math.round(127 * (nails[p] ?? 0));
  });
  const parts = [place, picture, new Uint8Array(bones), kind, new Uint16Array(index), new Uint16Array(simple), Int16Array.from(hair, (x) => Math.round(x * 16000)), shadow, ...shapes.map(shape => new Int16Array(shape))];
  const about = Buffer.from(JSON.stringify({ rider, lashes, beforeTeeth, bones: bones.length, shapes: shapes.map(shape => shape.length), points: count, triangles: index.length / 3, simple: simple.length / 3, locks: LOCKS, knots: KNOTS, joints: Object.fromEntries(Object.entries(joints).map(([n, p]) => [n, p.map((x) => +x.toFixed(4))])) }));
  const pad = (b: Buffer) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, 32)]);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(pad(about).length);
  const file = Buffer.concat([size, pad(about), ...parts.map((a) => pad(Buffer.from(a.buffer, a.byteOffset, a.byteLength)))]);
  writeFileSync(new URL(`../src/render/body/${rider}.bin`, import.meta.url), file);
  console.log(`${rider}: ${count} points, ${index.length / 3} triangles, ${simple.length / 3} in the simple one, ${(file.length / 1024).toFixed(0)} KB`);
}
