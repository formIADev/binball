import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Axis, Space } from '@babylonjs/core/Maths/math.axis';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { BALL } from '../sim/config';
import type { Vec3 } from '../sim/types';
import { BALL_COLOR, linear, surface } from './palette';
import type { Stage } from './scene';

export interface BallView {
  update(position: Vec3, velocity: Vec3, seconds: number): void;
}

export function buildBall({ scene, cast }: Stage): BallView {
  const mesh = CreateIcoSphere('ball', { radius: BALL.radius, subdivisions: 2, flat: true, updatable: true }, scene);
  mesh.material = surface(scene, '#ffffff', { roughness: 0.55, glow: 0.05 });
  cast(mesh);

  // Facettes de deux teintes, pour que la rotation se voie.
  const light = linear(BALL_COLOR);
  const pale = linear('#fff3dc');
  const colors: number[] = [];
  const faces = mesh.getTotalVertices() / 3;
  for (let face = 0; face < faces; face++) {
    const color = face % 4 === 0 ? pale : light;
    for (let corner = 0; corner < 3; corner++) colors.push(color.r, color.g, color.b, 1);
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colors);

  return {
    update(position, velocity, seconds) {
      mesh.position.set(position.x, position.y, position.z);
      const speed = Math.hypot(velocity.x, velocity.z);
      if (speed > 0.01) {
        const axis = Vector3.Cross(Axis.Y, new Vector3(velocity.x, 0, velocity.z)).normalize();
        mesh.rotate(axis, (speed / BALL.radius) * 0.35 * seconds, Space.WORLD);
      }
    },
  };
}
