import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { resting } from '../src/render/body/beach.ts';
import { readBody } from '../src/render/body/bodyFile.ts';
import { Contact } from '../src/render/body/contact.ts';
import { Skeleton } from '../src/render/body/skeleton.ts';
import { copyStance, emptyStance } from '../src/render/body/stance.ts';

test('limb and foot shadows follow the rider across a change of picture origin', () => {
  const file = readFileSync(new URL('../src/render/body/teo.bin', import.meta.url));
  const body = readBody(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
  const skeleton = new Skeleton(body.joints);
  const pose = resting(skeleton, 'teo', 1);
  const contact = new Contact();
  const points = () => [
    ...contact.limbs.value.map(({ x, y, z }) => new Vector3(x, y, z)),
    ...contact.soles.value.map(p => p.clone()),
  ];
  skeleton.solve(pose);
  contact.follow(skeleton);
  const before = points();
  for (const p of contact.soles.value) expect(Math.abs(p.y)).toBeLessThan(0.035);
  for (const side of ['L', 'R']) {
    const elbow = skeleton.at('fore1' + side, 'elbow' + side);
    const knee = skeleton.at('shin1' + side, 'knee' + side);
    for (const joint of [elbow, knee]) expect(before.filter(p => p.equals(joint))).toHaveLength(2);
  }

  const offset = new Vector3(-200, 1, 24);
  skeleton.solve(copyStance(pose, emptyStance(), offset));
  contact.follow(skeleton);
  points().forEach((p, i) => expect(p.sub(offset).distanceTo(before[i])).toBeLessThan(1e-8));
});
