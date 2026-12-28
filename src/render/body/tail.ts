import { Vector3 } from 'three';
import type { Skeleton } from './skeleton.ts';

/** The tail hangs from a point above the neck. Each plane through that point
 * skims a sphere on the body, with room for the width of the moving locks. */
export function tailClearance(pose: Skeleton, tie: Vector3) {
  const back = new Vector3(-1, 0, 0).applyQuaternion(pose.turn('chest'));
  const away = new Vector3(-1, 0, 0).applyQuaternion(pose.turn('head')).add(back).normalize();
  const normals: Vector3[] = [];
  function avoid(centre: Vector3, radius: number) {
    const axis = centre.sub(tie);
    const sine = Math.min(0.98, radius / axis.length());
    axis.normalize();
    const out = away.clone().addScaledVector(axis, -axis.dot(away)).normalize();
    normals.push(out.multiplyScalar(Math.sqrt(1 - sine * sine)).addScaledVector(axis, -sine));
  }
  avoid(pose.at('neck2', 'neck2'), 0.118);
  avoid(pose.at('neck1', 'neck1'), 0.126);
  avoid(pose.at('chest', 'chest'), 0.172);
  for (const side of ['L', 'R']) {
    const shoulder = pose.at('upper1' + side, 'shoulder' + side);
    avoid(shoulder.clone().lerp(pose.at('chest', 'chest'), 0.46), 0.16);
    avoid(shoulder, 0.133);
  }
  return (direction: Vector3) => {
    for (const n of normals) direction.addScaledVector(n, Math.max(0, -direction.dot(n)));
    return direction.normalize();
  };
}
