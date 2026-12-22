import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { ROOM } from '../sim/config';
import { flat } from './palette';
import type { Stage } from './scene';

/** Sol prolongé vers la caméra : le mur proche existe dans la simulation, mais n'est pas affiché. */
const FRONT_OVERHANG = 5;

/** Un bureau le soir. Le mobilier longe les murs, hors de la zone de jeu. */
export function buildRoom({ scene, shadows }: Stage): void {
  const { halfX, halfZ, height } = ROOM;
  const paint = {
    wall: flat(scene, '#c9c3b4', 0.22),
    side: flat(scene, '#b8b3a8', 0.2),
    trim: flat(scene, '#5a6a75'),
    wood: flat(scene, '#c08f5e'),
    metal: flat(scene, '#39434f'),
    screen: flat(scene, '#86d3e6', 0.55),
    plastic: flat(scene, '#e9ecee'),
    seat: flat(scene, '#355c7d'),
    leaf: flat(scene, '#4c9a5f'),
    pot: flat(scene, '#d96c4a'),
    night: flat(scene, '#17223d', 0.6),
    lit: flat(scene, '#ffd98a', 0.9),
    water: flat(scene, '#7fc4ea', 0.25),
  };

  const box = (material: StandardMaterial, w: number, h: number, d: number, x: number, y: number, z: number, parent?: TransformNode): Mesh => {
    const mesh = CreateBox('box', { width: w, height: h, depth: d }, scene);
    mesh.position.set(x, y, z);
    mesh.material = material;
    mesh.receiveShadows = true;
    if (parent) mesh.parent = parent;
    return mesh;
  };

  // Sol
  const depth = 2 * halfZ + FRONT_OVERHANG;
  const floor = CreateGround('floor', { width: 2 * halfX, height: depth }, scene);
  floor.position.z = -FRONT_OVERHANG / 2;
  floor.receiveShadows = true;
  floor.material = carpet(scene, 2 * halfX, depth);

  // Murs et plinthes
  const thick = 0.2;
  box(paint.wall, 2 * halfX + 2 * thick, height, thick, 0, height / 2, halfZ + thick / 2);
  box(paint.trim, 2 * halfX, 0.14, 0.04, 0, 0.07, halfZ - 0.02);
  box(paint.metal, 2 * halfX + 2 * thick, 0.03, thick, 0, height + 0.015, halfZ + thick / 2);
  for (const side of [-1, 1]) {
    box(paint.side, thick, height, depth, side * (halfX + thick / 2), height / 2, -FRONT_OVERHANG / 2);
    box(paint.trim, 0.04, 0.14, depth, side * (halfX - 0.02), 0.07, -FRONT_OVERHANG / 2);
    box(paint.metal, thick, 0.03, depth, side * (halfX + thick / 2), height + 0.015, -FRONT_OVERHANG / 2);
  }

  // Fenêtre sur la ville
  const windowX = -2.7;
  box(paint.trim, 3.3, 1.7, 0.06, windowX, 2.15, halfZ - 0.03);
  box(paint.night, 3.1, 1.5, 0.06, windowX, 2.15, halfZ - 0.05);
  const skyline = [0.5, 0.95, 0.7, 1.2, 0.6, 1.05, 0.8];
  skyline.forEach((h, i) => {
    const x = windowX - 1.32 + i * 0.44;
    box(paint.metal, 0.36, h, 0.02, x, 1.4 + h / 2, halfZ - 0.09);
    for (let row = 0; row * 0.2 + 0.2 < h; row++) {
      for (let col = 0; col < 2; col++) {
        if ((i * 5 + row * 3 + col * 7) % 4 < 2) box(paint.lit, 0.07, 0.08, 0.01, x - 0.08 + col * 0.16, 1.55 + row * 0.2, halfZ - 0.105);
      }
    }
  });
  box(paint.trim, 0.06, 1.5, 0.05, windowX, 2.15, halfZ - 0.12);

  // Tableau blanc
  const board = CreatePlane('board', { width: 2.2, height: 1.3 }, scene);
  board.position.set(1.9, 2.15, halfZ - 0.07);
  board.material = tactics(scene);
  box(paint.trim, 2.32, 1.42, 0.05, 1.9, 2.15, halfZ - 0.035);

  // Bureaux
  const desk = (x: number, z: number, turn: number) => {
    const node = new TransformNode('desk', scene);
    node.position.set(x, 0, z);
    node.rotation.y = turn;
    const top = box(paint.wood, 1.7, 0.06, 0.75, 0, 0.74, 0, node);
    for (const sx of [-0.78, 0.78]) for (const sz of [-0.3, 0.3]) box(paint.metal, 0.05, 0.72, 0.05, sx, 0.36, sz, node);
    box(paint.metal, 0.66, 0.42, 0.04, -0.25, 1.09, 0.16, node);
    box(paint.screen, 0.6, 0.36, 0.01, -0.25, 1.09, 0.135, node);
    box(paint.metal, 0.08, 0.14, 0.08, -0.25, 0.83, 0.18, node);
    box(paint.plastic, 0.46, 0.02, 0.15, -0.25, 0.78, -0.16, node);
    box(paint.plastic, 0.22, 0.05, 0.3, 0.52, 0.795, 0.02, node);
    shadows.addShadowCaster(top);
  };
  desk(-3.5, halfZ - 0.42, 0);
  desk(-1.6, halfZ - 0.42, 0);
  desk(halfX - 0.42, 1.9, Math.PI / 2);
  desk(-halfX + 0.42, 1.5, -Math.PI / 2);

  // Armoire à dossiers
  box(paint.metal, 0.9, 1.25, 0.5, 3.9, 0.625, halfZ - 0.27);
  for (const y of [0.24, 0.63, 1.02]) {
    box(paint.trim, 0.8, 0.33, 0.02, 3.9, y, halfZ - 0.53);
    box(paint.plastic, 0.2, 0.03, 0.03, 3.9, y + 0.06, halfZ - 0.55);
  }

  // Fontaine à eau
  box(paint.plastic, 0.4, 0.95, 0.4, 2.3, 0.475, halfZ - 0.24);
  const bottle = CreateCylinder('bottle', { diameterBottom: 0.2, diameterTop: 0.34, height: 0.42, tessellation: 10 }, scene);
  bottle.position.set(2.3, 1.16, halfZ - 0.24);
  bottle.material = paint.water;

  // Plantes
  for (const [x, z, size] of [[0.1, halfZ - 0.35, 1], [-halfX + 0.5, -2.6, 1.15], [halfX - 0.5, -2.9, 0.95]] as const) {
    const pot = CreateCylinder('pot', { diameterTop: 0.44 * size, diameterBottom: 0.32 * size, height: 0.4 * size, tessellation: 8 }, scene);
    pot.position.set(x, 0.2 * size, z);
    pot.material = paint.pot;
    shadows.addShadowCaster(pot);
    for (const [dx, y, dz, radius] of [[0, 0.85, 0, 0.32], [0.17, 0.62, 0.08, 0.22], [-0.17, 0.66, -0.06, 0.24]] as const) {
      const leaves = CreateIcoSphere('leaves', { radius: radius * size, subdivisions: 1, flat: true }, scene);
      leaves.position.set(x + dx * size, y * size, z + dz * size);
      leaves.material = paint.leaf;
      shadows.addShadowCaster(leaves);
    }
  }
}

/** Dalles de moquette, avec une légère variation de teinte. */
function carpet(scene: Stage['scene'], width: number, depth: number): StandardMaterial {
  const scale = 64;
  const texture = new DynamicTexture('carpet', { width: width * scale, height: depth * scale }, scene, true);
  const ctx = texture.getContext();
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < depth; y++) {
      const shade = 34 + ((x + y) % 2) * 3 + ((x * 7 + y * 13) % 3);
      ctx.fillStyle = `hsl(216 24% ${shade}%)`;
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }
  texture.update();
  texture.anisotropicFilteringLevel = 8;
  const material = new StandardMaterial('carpet', scene);
  material.diffuseTexture = texture;
  material.specularColor = Color3.Black();
  return material;
}

/** Le schéma tactique du soir : cinq joueurs, une poubelle. */
function tactics(scene: Stage['scene']): StandardMaterial {
  const texture = new DynamicTexture('tactics', { width: 1100, height: 650 }, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = '#f7f8f6';
  ctx.fillRect(0, 0, 1100, 650);
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';

  const spot = (i: number, radius: number) => {
    const angle = Math.PI / 2 + (i * 2 * Math.PI) / 5;
    return [550 + radius * 1.45 * Math.cos(angle), 335 + radius * Math.sin(angle)] as const;
  };
  ctx.strokeStyle = '#2b5fa8';
  for (let i = 0; i < 5; i++) {
    const [x, y] = spot(i, 235);
    ctx.beginPath();
    ctx.moveTo(x - 24, y - 24);
    ctx.lineTo(x + 24, y + 24);
    ctx.moveTo(x + 24, y - 24);
    ctx.lineTo(x - 24, y + 24);
    ctx.stroke();
  }
  ctx.setLineDash([22, 20]);
  ctx.beginPath();
  [0, 2, 4, 1].forEach((i, n) => {
    const [x, y] = spot(i, 185);
    if (n === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = '#d2432f';
  ctx.strokeRect(515, 300, 70, 78);
  ctx.beginPath();
  ctx.moveTo(500, 296);
  ctx.lineTo(600, 296);
  ctx.stroke();
  texture.update();

  const material = new StandardMaterial('tactics', scene);
  material.diffuseTexture = texture;
  material.specularColor = Color3.Black();
  material.emissiveColor = new Color3(0.12, 0.12, 0.12);
  return material;
}
