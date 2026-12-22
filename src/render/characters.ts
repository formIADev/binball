import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { GAME_SPEED } from '../sim/config';
import type { GameState, Vec3 } from '../sim/types';
import { flat, SHIRTS } from './palette';
import type { Stage } from './scene';

/** Le corps se tient en retrait du point de frappe, à la portée du pied. */
export const BODY_OFFSET = 0.72;

/** Angles (hanche, genou) en radians. Négatif : vers l'avant. */
const REST = { hip: 0, knee: 0 };
const WINDUP = { hip: 0.55, knee: 0.9 };
const CONTACT = { hip: -1.6, knee: 0.45 };

const SWING_SECONDS = 0.42 / GAME_SPEED;
const MOOD_SECONDS = 1.3 / GAME_SPEED;

export interface CharactersView {
  swing(playerId: number): void;
  react(mood: 'joy' | 'dismay'): void;
  update(state: GameState, positions: readonly Vec3[], seconds: number): void;
}

interface Rig {
  root: TransformNode;
  torso: TransformNode;
  hip: TransformNode;
  knee: TransformNode;
  arms: [TransformNode, TransformNode];
  /** Temps écoulé depuis la dernière frappe. */
  sinceKick: number;
}

export function buildCharacters(stage: Stage, count: number): CharactersView {
  const rigs = Array.from({ length: count }, (_, id) => buildRig(stage, id));
  let mood: 'joy' | 'dismay' = 'joy';
  let sinceMood = Infinity;
  let clock = 0;

  return {
    swing(playerId) {
      const rig = rigs[playerId];
      if (rig) rig.sinceKick = 0;
    },
    react(next) {
      mood = next;
      sinceMood = 0;
    },
    update(state, positions, seconds) {
      clock += seconds;
      sinceMood += seconds;
      // Monte puis redescend sur la durée de la réaction.
      const feeling = sinceMood < MOOD_SECONDS ? Math.sin((Math.PI * sinceMood) / MOOD_SECONDS) : 0;
      const joy = mood === 'joy' ? feeling : 0;
      const dismay = mood === 'dismay' ? feeling : 0;

      rigs.forEach((rig, id) => {
        const spot = positions[id];
        if (!spot) return;
        const distance = Math.hypot(spot.x, spot.z) || 1;
        const outward = { x: spot.x / distance, z: spot.z / distance };
        const hop = joy * Math.abs(Math.sin(clock * 9 + id)) * 0.28;
        rig.root.position.set(spot.x + outward.x * BODY_OFFSET, hop, spot.z + outward.z * BODY_OFFSET);
        rig.root.rotation.y = Math.atan2(-outward.x, -outward.z);

        rig.sinceKick += seconds;
        const pose = legPose(state, id, rig.sinceKick);
        const ease = 1 - Math.exp(-28 * seconds);
        rig.hip.rotation.x += (pose.hip - rig.hip.rotation.x) * ease;
        rig.knee.rotation.x += (pose.knee - rig.knee.rotation.x) * ease;

        const lift = Math.max(0, rig.hip.rotation.x / CONTACT.hip);
        const breath = Math.sin(clock * 2.2 + id * 1.3);
        rig.torso.rotation.x = -0.16 * lift + 0.4 * dismay + 0.015 * breath;
        rig.arms.forEach((arm, side) => {
          const sign = side === 0 ? -1 : 1;
          arm.rotation.z = sign * (0.14 + 0.75 * lift + 0.03 * breath);
          arm.rotation.x = -2.8 * joy + 0.15 * dismay;
        });
      });
    },
  };
}

function legPose(state: GameState, id: number, sinceKick: number): { hip: number; knee: number } {
  if (sinceKick < SWING_SECONDS) {
    const amount = 1 - Math.max(0, (sinceKick - 0.1) / (SWING_SECONDS - 0.1));
    return { hip: CONTACT.hip * amount, knee: CONTACT.knee * amount };
  }
  if (id !== state.active) return REST;
  // Au service, le ballon est en équilibre sur le pied.
  if (state.phase === 'service') return CONTACT;
  return state.buffered ? WINDUP : REST;
}

function buildRig({ scene, shadows }: Stage, id: number): Rig {
  const skins = ['#f0c4a0', '#8d5a3b', '#d9a07a', '#f3d2b5', '#5f3d2a'];
  const hairs = ['#3a2618', '#17120f', '#7a4a24', '#d8b25e', '#1d1a1a'];
  const shirt = flat(scene, SHIRTS[id % SHIRTS.length]!);
  const skin = flat(scene, skins[id % skins.length]!);
  const hair = flat(scene, hairs[id % hairs.length]!);
  const trousers = flat(scene, '#2b3242');
  const shoe = flat(scene, '#f5f5f0');
  const tie = flat(scene, '#1d2a44');

  const root = new TransformNode(`player-${id}`, scene);
  const node = (parent: TransformNode, x: number, y: number, z = 0) => {
    const created = new TransformNode('joint', scene);
    created.parent = parent;
    created.position.set(x, y, z);
    return created;
  };
  const attach = (mesh: Mesh, material: Mesh['material'], parent: TransformNode, x: number, y: number, z = 0) => {
    mesh.material = material;
    mesh.parent = parent;
    mesh.position.set(x, y, z);
    mesh.receiveShadows = true;
    shadows.addShadowCaster(mesh);
    return mesh;
  };
  const limb = (top: number, bottom: number, height: number) => {
    const mesh = CreateCylinder('limb', { diameterTop: top, diameterBottom: bottom, height, tessellation: 7 }, scene);
    mesh.convertToFlatShadedMesh();
    return mesh;
  };
  const box = (width: number, height: number, depth: number) => CreateBox('box', { width, height, depth }, scene);

  const leg = (x: number) => {
    const hip = node(root, x, 0.84);
    attach(limb(0.19, 0.15, 0.42), trousers, hip, 0, -0.2);
    const knee = node(hip, 0, -0.4);
    attach(limb(0.15, 0.12, 0.38), trousers, knee, 0, -0.18);
    attach(box(0.13, 0.09, 0.27), shoe, knee, 0, -0.395, 0.06);
    return { hip, knee };
  };
  leg(-0.12);
  const kicking = leg(0.12);

  const torso = node(root, 0, 0.84);
  const chest = attach(limb(0.46, 0.34, 0.56), shirt, torso, 0, 0.3);
  chest.scaling.z = 0.66;
  attach(box(0.07, 0.34, 0.02), tie, torso, 0, 0.34, 0.145).rotation.x = -0.09;
  attach(limb(0.12, 0.12, 0.1), skin, torso, 0, 0.61);
  attach(CreateIcoSphere('head', { radius: 0.17, subdivisions: 2, flat: true }, scene), skin, torso, 0, 0.77);
  const cap = attach(CreateIcoSphere('hair', { radius: 0.18, subdivisions: 2, flat: true }, scene), hair, torso, 0, 0.82, -0.035);
  cap.scaling.y = 0.8;

  const arm = (side: number) => {
    const shoulder = node(torso, side * 0.24, 0.52);
    attach(limb(0.13, 0.1, 0.3), shirt, shoulder, 0, -0.14);
    attach(limb(0.085, 0.07, 0.26), skin, shoulder, 0, -0.4);
    return shoulder;
  };

  return { root, torso, hip: kicking.hip, knee: kicking.knee, arms: [arm(-1), arm(1)], sinceKick: Infinity };
}
