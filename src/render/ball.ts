import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Axis, Space } from '@babylonjs/core/Maths/math.axis';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { BALL } from '../sim/config';
import type { Vec3 } from '../sim/types';
import { BALL_COLOR, linear, surface } from './palette';
import { REALISTIC } from './realism';
import type { Stage } from './scene';
import { leather, leatherHeight, painted, relief } from './textures';

/**
 * Jamais tout à fait rond, sans que cela se voie : Babylon a un shader à part pour les objets
 * déformés, et le compiler au moment d'un super-tir ferait saccader le jeu.
 */
const BARELY_STRETCHED = 1.006;

export interface BallView {
  /** `stretch` : longueur du ballon dans l'axe de sa vitesse, 1 s'il est rond. */
  update(position: Vec3, velocity: Vec3, stretch: number, seconds: number): void;
}

/** Ballon de foot cousu, aux couleurs du jeu : pentagones clairs sur fond orange. */
function leatherBall(scene: Scene): Mesh {
  const mesh = CreateSphere('ball', { diameter: 2 * BALL.radius, segments: 24 }, scene);
  const material = surface(scene, '#ffffff', { roughness: 0.48 });
  material.name = 'leather';
  const { r, g, b } = Color3.FromHexString(BALL_COLOR).scale(255);
  const color = painted(scene, 'leather', 1024, 1024, leather([r, g, b], [250, 238, 216]));
  const bump = relief(scene, 'leather-relief', 1024, 2.2, leatherHeight());
  // L'image ne couvre qu'une moitié du ballon.
  for (const texture of [color, bump]) {
    texture.wrapU = Texture.WRAP_ADDRESSMODE;
    texture.uScale = 2;
  }
  material.albedoTexture = color;
  material.bumpTexture = bump;
  mesh.material = material;
  return mesh;
}

/** Celui du rendu stylisé : des facettes de deux teintes, pour que la rotation se voie. */
function facetedBall(scene: Scene): Mesh {
  const mesh = CreateIcoSphere('ball', { radius: BALL.radius, subdivisions: 2, flat: true, updatable: true }, scene);
  mesh.material = surface(scene, '#ffffff', { roughness: 0.55, glow: 0.05 });
  const light = linear(BALL_COLOR);
  const pale = linear('#fff3dc');
  const colors: number[] = [];
  const faces = mesh.getTotalVertices() / 3;
  for (let face = 0; face < faces; face++) {
    const color = face % 4 === 0 ? pale : light;
    for (let corner = 0; corner < 3; corner++) colors.push(color.r, color.g, color.b, 1);
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colors);
  return mesh;
}

export function buildBall({ scene, cast }: Stage): BallView {
  const mesh = REALISTIC ? leatherBall(scene) : facetedBall(scene);
  cast(mesh);
  // Le premier l'étire selon son propre axe z, le second annule sa rotation : seule reste la déformation.
  const stretched = new TransformNode('ball-stretch', scene);
  const upright = new TransformNode('ball-upright', scene);
  upright.parent = stretched;
  mesh.parent = upright;

  const reshape = (stretch: number) => {
    const length = Math.abs(stretch - 1) < BARELY_STRETCHED - 1 ? BARELY_STRETCHED : stretch;
    const width = 1 / Math.sqrt(length);
    stretched.scaling.set(width, width, length);
  };
  reshape(1);

  return {
    update(position, velocity, stretch, seconds) {
      stretched.position.set(position.x, position.y, position.z);
      const speed = Math.hypot(velocity.x, velocity.z);
      if (speed > 0.01) stretched.rotation.y = Math.atan2(velocity.x, velocity.z);
      upright.rotation.y = -stretched.rotation.y;
      reshape(stretch);
      if (speed > 0.01) {
        const axis = Vector3.Cross(Axis.Y, new Vector3(velocity.x, 0, velocity.z)).normalize();
        mesh.rotate(axis, (speed / BALL.radius) * 0.35 * seconds, Space.WORLD);
      }
    },
  };
}
