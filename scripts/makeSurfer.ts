/**
 * Makes the four surfers in src/render/body from the MakeHuman base mesh. Run it only to change the body:
 *
 *   node scripts/makeSurfer.ts <folder with the MakeHuman files>
 *
 * The files are listed in src/render/body/LICENCE.md. The body is one of MakeHuman's general ones, not a real person.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BONES } from '../src/render/body/bones.ts';
import { RIDER_IDS, type RiderId } from '../src/sim/surf/gear.ts';
import { drawStrands } from './strands.ts';
import { BASE_END, BODY_END, BREAK_END, ESCAPES, FLY_END, LOCKS, TAIL_LOCKS, TIE } from '../src/render/body/ponytail.ts';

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
    maya: [0.6, 0.4, 0, 0.7, 0.49, 0.37],
    teo: [0.84, 0.08, 0, 0.58, 0.34, 0.21],
    noa: [0.68, 0.3, 0, 0.45, 0.52, 0.34],
    sal: [0.52, 0.37, 0.72, 0.35, 0.32, 0.22],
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
  targets.push(['head/head-oval', rider === 'maya' ? 0.58 : 0.15], ['head/head-square', rider === 'teo' ? 0.45 : 0],
    ['chin/chin-width-incr', woman ? 0 : 0.24], ['mouth/mouth-angles-up', 0.39],
    ['mouth/mouth-lowerlip-volume-incr', woman ? 0.2 : 0], ['mouth/mouth-upperlip-volume-incr', woman ? 0.29 : 0],
    ['mouth/mouth-laugh-lines-in', 0.4 * older], ['mouth/mouth-dimples-in', 0.2],
    [expression + 'mouth-corner-puller', smile], [expression + 'eyebrows-left-extern-up', 0.16],
    [expression + 'eye-left-slit', squint], [expression + 'eye-right-slit', squint]);
  for (const side of ['l', 'r']) {
    targets.push(['cheek/' + side + '-cheek-bones-incr', 0.32], ['eyes/' + side + '-eye-bag-incr', 0.35 * older],
      ['eyes/' + side + '-eye-corner2-up', woman ? 0.22 : 0]);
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

drawStrands();
for (const rider of RIDER_IDS) make(rider);

function make(rider: RiderId) {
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
  const bones = new Uint8Array(count * 4);
  const share = new Uint8Array(count * 4);
  /** How far inside the suit, in half millimetres, and which part: 0 for the body, 1 for the eyes. */
  const kind = new Int8Array(count * 2);
  const lids: number[] = [];
  const shadow = new Uint8Array(count);
  const lashes = [102, 60, 57, 54, 1, 0, 6, 9, 12, 15, 18].map((id) => points.findIndex(({ p }) => p === id));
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
