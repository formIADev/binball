import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import '@babylonjs/loaders/glTF/glTFFileLoader';
import menUrl from '../assets/characters/men.glb?url';
import womenUrl from '../assets/characters/women.glb?url';
import { BALL, BODY, GAME_SPEED, PLAY, TOUCHES } from '../sim/config';
import { toPlayerFrame, type Offset } from '../sim/receive';
import type { GameState, Touch, Vec3 } from '../sim/types';
import { KICK_CONTACT, kickProgress, reachProgress } from './kick';
import { SHIRTS, surface } from './palette';
import { createPoser, type Leg, type Poser } from './pose';
import type { Stage } from './scene';

/** Le pied droit passe à côté de l'axe du corps : on décale d'autant pour frapper au centre du ballon. */
const FOOT_SIDE = 0.12;

const MOOD_SECONDS = 1.3 / GAME_SPEED;
const IDLE_SECONDS = 1.7;
const STRIDE_SECONDS = 0.8 / GAME_SPEED;
/** Vitesse à partir de laquelle la course remplace tout à fait l'attente. */
const JOG_SPEED = 0.45 * PLAY.runSpeed;
/** Au-delà, la frappe est finie et le joueur revient à son attente. */
const KICK_RECOVERY = 0.75;

/** Position de la cheville par rapport au ballon quand le cou-de-pied le touche, mesurée sur l'animation `kick`. */
const ANKLE = { back: 0.185, below: 0.11 };
/** Le ballon rebondit au bout de la cuisse droite : sa place par rapport au corps. */
const THIGH_SPOT = { side: 0.1, front: 0.45 };
const THIGH_THICKNESS = 0.075;
/** Le genou accompagne le ballon d'autant, en `POP_SECONDS`. */
const THIGH_POP = 0.14;
const POP_SECONDS = 0.26 / GAME_SPEED;
/** Distance maximale dont le bassin avance quand la jambe seule ne suffit pas. */
const LUNGE = 0.4;
/** Rotation maximale du corps vers le ballon, en radians. */
const MAX_TURN = 0.7;
/** Engagement à partir duquel le pied d'appui ne bouge plus. */
const PLANT_FROM = 0.3;
/** Hauteur du petit pas qui ramène ensuite ce pied sous le corps. */
const STEP_HEIGHT = 0.06;
/** Durée du retour à la posture normale. */
const RELEASE_SECONDS = 0.45 / GAME_SPEED;
/** Inclinaison du buste selon le geste, en arrière si négatif. La tête compense pour suivre le ballon. */
const LEAN: Record<Touch, number> = { foot: 0, stretch: -0.35, thigh: -0.7 };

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
  /** Frappe le ballon, qui se trouve en `ball`. `touch` vaut null au service. */
  swing(playerId: number, touch: Touch | null, ball: Vec3): void;
  react(mood: 'joy' | 'dismay'): void;
  update(state: GameState, positions: readonly Vec3[], seconds: number): void;
}

interface Rig {
  root: TransformNode;
  /** Le modèle dans `root`, décalé pendant la frappe. */
  body: TransformNode;
  poser: Poser;
  spine: { node: TransformNode; bend: number; head: boolean }[];
  /** Vitesse lissée, dans le repère du joueur. Null avant la première image. */
  velocity: Offset | null;
  stride: number;
  /** Temps écoulé depuis la dernière frappe. */
  sinceKick: number;
  kick: { progress: number; weight: number };
  /** Engagement du corps vers le ballon. */
  reach: { touch: Touch; ball: Vec3; progress: number };
  /** Où le pied d'appui est posé au sol pendant le geste, ou null s'il est libre. */
  plant: { x: number; z: number } | null;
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
    swing(playerId, touch, ball) {
      const rig = rigs[playerId];
      if (!rig) return;
      rig.sinceKick = 0;
      rig.reach = { touch: touch ?? 'foot', ball, progress: 1 };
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

        updateReach(rig, state, id, seconds);
        const { touch } = rig.reach;
        const engaged = smooth(rig.reach.progress);

        const speed = Math.hypot(side, front);
        // Jambe tendue ou genou levé, il ne court plus ; du pied, il ajuste ses pas jusqu'à la frappe.
        const run = Math.min(1, speed / JOG_SPEED) * (touch === 'foot' ? 1 : 1 - engaged);
        if (run > 0.01) {
          rig.stride = (rig.stride + seconds / STRIDE_SECONDS) % 1;
          poser.blend(side < 0 ? 'runLeft' : 'runRight', rig.stride, run);
          poser.blend(front < 0 ? 'runBack' : 'runForward', rig.stride, run * (front / speed) ** 2);
        }

        updateKick(rig, touch === 'thigh' ? null : kickProgress(state, id, rig.sinceKick), seconds);
        // Jambe tendue, le geste commence sans attendre l'appui.
        const kick = touch === 'stretch' ? Math.max(rig.kick.weight, engaged) : rig.kick.weight;
        if (kick > 0.01) poser.blend('kick', rig.kick.progress, kick);
        rig.body.position.set(-FOOT_SIDE * kick, 0, 0);
        rig.body.rotation.y = 0;

        if (joy > 0) poser.blend('cheer', sinceMood / MOOD_SECONDS, Math.min(1, 2 * joy));
        const weight = touch === 'foot' ? engaged * rig.kick.weight : engaged;
        // Au service, le joueur finit peut-être de revenir à sa place : le pied reste libre.
        const serving = state.phase === 'service' && id === state.active;
        if (serving || weight <= 0.01) rig.plant = null;
        if (weight > 0.01) reachBall(rig, spot, weight, !serving);
        poser.settle();
        const lean = LEAN[touch] * weight;
        for (const { node, bend, head } of rig.spine) node.addRotation(bend * (dismay + (head ? -lean : lean)), 0, 0);
      });
    },
  };
}

/** Place le joueur face à la poubelle et renvoie sa vitesse, vers sa droite et vers l'avant. */
function place(rig: Rig, spot: Vec3, height: number, seconds: number): Offset {
  const distance = Math.hypot(spot.x, spot.z) || 1;
  const outward = { x: spot.x / distance, z: spot.z / distance };
  const x = spot.x + outward.x * BODY.offset;
  const z = spot.z + outward.z * BODY.offset;
  const dx = x - rig.root.position.x;
  const dz = z - rig.root.position.z;
  rig.root.position.set(x, height, z);
  rig.root.rotation.y = Math.atan2(-outward.x, -outward.z);

  if (!rig.velocity) {
    rig.velocity = { side: 0, front: 0 };
  } else if (seconds > 0) {
    const ease = 1 - Math.exp(-14 * seconds);
    const moved = toPlayerFrame(spot, dx, dz);
    rig.velocity.side += (moved.side / seconds - rig.velocity.side) * ease;
    rig.velocity.front += (moved.front / seconds - rig.velocity.front) * ease;
  }
  return rig.velocity;
}

/** Fondu rapide vers la frappe, pour qu'un appui tardif touche quand même le ballon, et retour plus doux. */
function updateKick({ kick }: Rig, progress: number | null, seconds: number): void {
  if (progress !== null) kick.progress = progress;
  const kicking = progress !== null && progress < KICK_RECOVERY;
  kick.weight += ((kicking ? 1 : 0) - kick.weight) * (1 - Math.exp(-(kicking ? 28 : 9) * seconds));
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** S'engage vers le ballon attendu, puis relâche une fois qu'il est joué ou perdu. */
function updateReach(rig: Rig, state: GameState, id: number, seconds: number): void {
  const { reach } = rig;
  const progress = reachProgress(state, id);
  if (progress > 0) {
    reach.touch = state.flight?.reception?.touch ?? 'foot';
    reach.ball = state.flight?.contactPoint ?? state.ball.p;
    // Jambe déjà en extension si le joueur n'a pas encore appuyé.
    if (reach.touch === 'stretch' && !state.buffered) rig.kick.progress = KICK_CONTACT;
  }
  reach.progress = Math.max(progress, reach.progress - seconds / RELEASE_SECONDS);
}

/** Amène le pied ou la cuisse sur le ballon, où qu'il soit. `planting` : le pied d'appui reste collé au sol. */
function reachBall(rig: Rig, spot: Vec3, weight: number, planting: boolean): void {
  const { root, body, poser, reach, sinceKick } = rig;
  const { touch } = reach;
  const ball = sinceKick < RELEASE_SECONDS ? reach.ball : withinReach(spot, touch, reach.ball);
  const support = poser.leg('L').ankle;
  if (planting && weight > PLANT_FROM) rig.plant ??= { x: support.x, z: support.z };
  if (rig.plant) {
    const hold = Math.min(1, weight / PLANT_FROM);
    support.x += (rig.plant.x - support.x) * hold;
    support.z += (rig.plant.z - support.z) * hold;
    support.y += STEP_HEIGHT * Math.sin(Math.PI * hold);
  }
  const offset = toPlayerFrame(spot, ball.x - spot.x, ball.z - spot.z);
  const front = offset.front + BODY.offset;

  if (touch === 'thigh') {
    body.position.x += (offset.side - THIGH_SPOT.side) * weight;
    body.position.z += (front - THIGH_SPOT.front) * weight;
  } else {
    // Un ballon joué très en retard est presque sous le joueur, qui ne se retourne pas pour autant.
    body.rotation.y = Math.max(-MAX_TURN, Math.min(MAX_TURN, Math.atan2(offset.side, front))) * weight;
  }

  const yaw = root.rotation.y + body.rotation.y;
  const ahead = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  let leg = poser.leg('R');
  const goal = new Vector3(ball.x, ball.y, ball.z);
  if (touch === 'thigh') {
    goal.y -= BALL.radius + THIGH_THICKNESS - THIGH_POP * Math.sin(Math.PI * Math.min(1, sinceKick / POP_SECONDS));
    const knee = goal.subtractInPlace(leg.hip).normalize().scaleInPlace(leg.thigh).addInPlace(leg.hip);
    // Tibia pendant, un peu en arrière du genou.
    knee.y -= leg.shin * 0.97;
    knee.subtractInPlace(ahead.scale(leg.shin * 0.2));
  } else {
    goal.y -= ANKLE.below;
    goal.subtractInPlace(ahead.scale(ANKLE.back));
    // Ce que la jambe ne peut pas atteindre, le bassin le fait en avançant et en descendant.
    const missing = Vector3.Distance(leg.hip, goal) - (leg.thigh + leg.shin) * 0.97;
    const lunge = Math.min(LUNGE, Math.max(0, missing) * 1.15) * weight;
    body.position.x += Math.sin(body.rotation.y) * lunge;
    body.position.z += Math.cos(body.rotation.y) * lunge;
    body.position.y -= 0.3 * lunge;
    leg = poser.leg('R');
  }

  Vector3.LerpToRef(leg.ankle, goal, weight, goal);
  poser.bendLeg('R', goal, kneeDirection(leg, ahead, weight));
  poser.bendLeg('L', support, kneeDirection(poser.leg('L'), ahead, weight));
}

/** Point visé par le joueur : le ballon, ou nettement avant s'il est hors de portée, pour qu'on voie qu'il le manque. */
function withinReach(spot: Vec3, touch: Touch, ball: Vec3): Vec3 {
  const { front, reach } = TOUCHES[touch];
  const scale = 1 - front / (Math.hypot(spot.x, spot.z) || 1);
  const center = { x: spot.x * scale, z: spot.z * scale };
  const gap = Math.hypot(ball.x - center.x, ball.z - center.z);
  if (gap <= reach) return ball;
  const ratio = Math.max(0.7 * reach, 2 * reach - gap) / gap;
  return { x: center.x + (ball.x - center.x) * ratio, y: ball.y, z: center.z + (ball.z - center.z) * ratio };
}

/** Garde le genou où l'animation l'a mis, puis le ramène vers l'avant et le haut. */
function kneeDirection({ hip, knee, ankle }: Leg, ahead: Vector3, weight: number): Vector3 {
  const current = knee.subtract(Vector3.Center(hip, ankle)).normalize();
  const wanted = new Vector3(ahead.x, 0.6, ahead.z).normalize();
  return Vector3.Lerp(current, wanted, weight);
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
    .map((node) => ({ node: node as TransformNode, bend: SLUMP[node.name]!, head: node.name === 'Neck' || node.name === 'Head' }));
  return {
    root,
    body,
    poser,
    spine,
    velocity: null,
    stride: 0,
    sinceKick: Infinity,
    kick: { progress: 0, weight: 0 },
    reach: { touch: 'foot', ball: { x: 0, y: 0, z: 0 }, progress: 0 },
    plant: null,
  };
}
