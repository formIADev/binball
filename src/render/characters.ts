import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import '@babylonjs/loaders/glTF/glTFFileLoader';
import menUrl from '../assets/characters/men.glb?url';
import womenUrl from '../assets/characters/women.glb?url';
import { GAME_SPEED, PLAY } from '../sim/config';
import type { GameState, Vec3 } from '../sim/types';
import { kickProgress } from './kick';
import { SHIRTS, surface } from './palette';
import { createPoser, type Poser } from './pose';
import type { Stage } from './scene';

/** Le corps se tient en retrait du point de frappe, à la portée du pied. */
export const BODY_OFFSET = 0.72;
/** Le pied droit passe à côté de l'axe du corps : on décale d'autant pour frapper au centre du ballon. */
const FOOT_SIDE = 0.12;

const MOOD_SECONDS = 1.3 / GAME_SPEED;
const IDLE_SECONDS = 1.7;
const STRIDE_SECONDS = 0.8 / GAME_SPEED;
/** Au-delà, la frappe est finie et le joueur revient à son attente. */
const KICK_RECOVERY = 0.75;

/** Inclinaison de chaque vertèbre quand le ballon tombe, en radians. */
const SLUMP: Record<string, number> = { Abdomen: 0.16, Torso: 0.18, Chest: 0.18, Neck: 0.25, Head: 0.3 };

interface Look {
  model: 'men' | 'women';
  /** Pièces du modèle à assembler ; les autres sont retirées. */
  parts: readonly string[];
  skin: string;
  hair: string;
}

const LOOKS: readonly Look[] = [
  { model: 'men', parts: ['short-hair-head', 'suit-body', 'suit-legs', 'suit-feet'], skin: '#f0c4a0', hair: '#3a2618' },
  { model: 'women', parts: ['bob-head', 'tshirt-body', 'trousers-legs', 'shoes-feet'], skin: '#8d5a3b', hair: '#17120f' },
  { model: 'men', parts: ['ponytail-head', 'tshirt-body', 'jeans-legs', 'sneakers-feet'], skin: '#d9a07a', hair: '#7a4a24' },
  { model: 'women', parts: ['bun-head', 'dress-body', 'dress-legs', 'pumps-feet'], skin: '#f3d2b5', hair: '#d8b25e' },
  { model: 'men', parts: ['bearded-head', 'suit-body', 'suit-legs', 'suit-feet'], skin: '#5f3d2a', hair: '#1d1a1a' },
];

/** Couleur de chaque matériau des modèles, d'après son nom. */
function colorsOf(look: Look, shirt: string): Record<string, string> {
  return {
    Top: shirt,
    Skin: look.skin,
    Stubble: look.skin,
    Hair: look.hair,
    HairShade: look.hair,
    Brows: look.hair,
    Eyes: '#1b1b1f',
    Shirt: '#f5f5f0',
    Tie: '#1d2a44',
    Belt: '#f5f5f0',
    Trousers: '#2b3242',
    Shoes: '#1f2129',
    Soles: '#f5f5f0',
  };
}

/** Ce qui n'est pas du tissu mat. */
const ROUGHNESS: Record<string, number> = { Skin: 0.55, Stubble: 0.7, Hair: 0.75, HairShade: 0.75, Eyes: 0.1, Shoes: 0.5 };

export interface CharactersView {
  swing(playerId: number): void;
  react(mood: 'joy' | 'dismay'): void;
  update(state: GameState, positions: readonly Vec3[], seconds: number): void;
}

interface Rig {
  root: TransformNode;
  /** Le modèle dans `root`, décalé pendant la frappe. */
  body: TransformNode;
  poser: Poser;
  spine: { node: TransformNode; bend: number }[];
  /** Vitesse lissée, dans le repère du joueur. Null avant la première image. */
  velocity: { side: number; front: number } | null;
  stride: number;
  /** Temps écoulé depuis la dernière frappe. */
  sinceKick: number;
  kick: { progress: number; weight: number };
}

export async function buildCharacters(stage: Stage, count: number): Promise<CharactersView> {
  const load = (url: string) => LoadAssetContainerAsync(url, stage.scene, { pluginExtension: '.glb' });
  const [men, women] = await Promise.all([load(menUrl), load(womenUrl)]);
  const models = { men, women };
  const rigs = Array.from({ length: count }, (_, id) => {
    const look = LOOKS[id % LOOKS.length]!;
    return buildRig(stage, models[look.model], look, id);
  });
  // Chaque joueur a sa copie, qui partage la géométrie : ne libérer que les matériaux d'origine.
  for (const model of [men, women]) for (const material of model.materials) material.dispose();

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
        const { poser } = rig;
        rig.sinceKick += seconds;

        const hop = joy * Math.abs(Math.sin(clock * 9 + id)) * 0.28;
        const { side, front } = place(rig, spot, hop, seconds);
        poser.set('idle', (clock / IDLE_SECONDS + id * 0.23) % 1);

        const speed = Math.hypot(side, front);
        const run = Math.min(1, speed / PLAY.stepSpeed);
        if (run > 0.01) {
          rig.stride = (rig.stride + seconds / STRIDE_SECONDS) % 1;
          poser.blend(side < 0 ? 'runLeft' : 'runRight', rig.stride, run);
          poser.blend(front < 0 ? 'runBack' : 'runForward', rig.stride, run * (front / speed) ** 2);
        }

        updateKick(rig, kickProgress(state, id, rig.sinceKick), seconds);
        if (rig.kick.weight > 0.01) poser.blend('kick', rig.kick.progress, rig.kick.weight);
        rig.body.position.x = -FOOT_SIDE * rig.kick.weight;

        if (joy > 0) poser.blend('cheer', sinceMood / MOOD_SECONDS, Math.min(1, 2 * joy));
        poser.settle();
        for (const { node, bend } of rig.spine) node.addRotation(bend * dismay, 0, 0);
      });
    },
  };
}

/** Place le joueur face à la poubelle et renvoie sa vitesse, vers sa droite et vers l'avant. */
function place(rig: Rig, spot: Vec3, height: number, seconds: number): { side: number; front: number } {
  const distance = Math.hypot(spot.x, spot.z) || 1;
  const outward = { x: spot.x / distance, z: spot.z / distance };
  const x = spot.x + outward.x * BODY_OFFSET;
  const z = spot.z + outward.z * BODY_OFFSET;
  const dx = x - rig.root.position.x;
  const dz = z - rig.root.position.z;
  rig.root.position.set(x, height, z);
  rig.root.rotation.y = Math.atan2(-outward.x, -outward.z);

  if (!rig.velocity) {
    rig.velocity = { side: 0, front: 0 };
  } else if (seconds > 0) {
    const ease = 1 - Math.exp(-14 * seconds);
    rig.velocity.side += ((dz * outward.x - dx * outward.z) / seconds - rig.velocity.side) * ease;
    rig.velocity.front += (-(dx * outward.x + dz * outward.z) / seconds - rig.velocity.front) * ease;
  }
  return rig.velocity;
}

/** Fondu rapide vers la frappe, pour qu'un appui tardif touche quand même le ballon, et retour plus doux. */
function updateKick({ kick }: Rig, progress: number | null, seconds: number): void {
  if (progress !== null) kick.progress = progress;
  const kicking = progress !== null && progress < KICK_RECOVERY;
  kick.weight += ((kicking ? 1 : 0) - kick.weight) * (1 - Math.exp(-(kicking ? 28 : 9) * seconds));
}

function buildRig({ scene, cast }: Stage, model: AssetContainer, look: Look, id: number): Rig {
  const root = new TransformNode(`player-${id}`, scene);
  const body = new TransformNode('body', scene);
  body.parent = root;

  // De vraies copies et non des instances : chaque joueur a son squelette et ses couleurs.
  const copy = model.instantiateModelsToScene((name) => name, false, { doNotInstantiate: true });
  for (const node of copy.rootNodes) node.parent = body;
  const poser = createPoser(body, copy.animationGroups);
  for (const group of copy.animationGroups) group.dispose();

  const colors = colorsOf(look, SHIRTS[id % SHIRTS.length]!);
  const materials = new Map<string, PBRMaterial>();
  const paint = (name: string) => {
    let material = materials.get(name);
    if (!material) {
      const color = colors[name];
      if (!color) throw new Error(`Matériau sans couleur : ${name}`);
      material = surface(scene, color, { roughness: ROUGHNESS[name] ?? 0.85 });
      materials.set(name, material);
    }
    return material;
  };
  for (const mesh of body.getChildMeshes()) {
    if (!mesh.skeleton) continue;
    // Une pièce à plusieurs matériaux est découpée en `nom_primitive0`, `nom_primitive1`…
    if (!look.parts.includes(mesh.name.replace(/_primitive\d+$/, ''))) {
      mesh.dispose();
      continue;
    }
    mesh.material = paint(mesh.material!.name);
    // Les bras levés sortent du volume calculé au repos.
    mesh.alwaysSelectAsActiveMesh = true;
    cast(mesh);
  }

  const spine = body
    .getChildTransformNodes(false, (node) => node.name in SLUMP)
    .map((node) => ({ node: node as TransformNode, bend: SLUMP[node.name]! }));
  return {
    root,
    body,
    poser,
    spine,
    velocity: null,
    stride: 0,
    sinceKick: Infinity,
    kick: { progress: 0, weight: 0 },
  };
}
