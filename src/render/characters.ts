import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/loaders/glTF/2.0/Extensions/EXT_texture_webp';
import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import { GLTFLoaderAnimationStartMode } from '@babylonjs/loaders/glTF/glTFFileLoader';
import animationsUrl from '../assets/characters/animations.glb?url';
import blueUrl from '../assets/characters/blue.glb?url';
import menUrl from '../assets/characters/men.glb?url';
import orangeUrl from '../assets/characters/orange.glb?url';
import tealUrl from '../assets/characters/teal.glb?url';
import violetUrl from '../assets/characters/violet.glb?url';
import whiteUrl from '../assets/characters/white.glb?url';
import womenUrl from '../assets/characters/women.glb?url';
import yellowUrl from '../assets/characters/yellow.glb?url';
import { BALL, BODY, GAME_SPEED, PLAY, TOUCHES } from '../sim/config';
import { flatDistance, smooth } from '../sim/math';
import { aimFor, isSpecial, toPlayerFrame, type Offset } from '../sim/receive';
import type { GameState, SpecialTouch, Touch, Vec3 } from '../sim/types';
import { createFace, type Face } from './face';
import { KICK_CONTACT, kickProgress, reachProgress, servePose } from './kick';
import { MAX_LIGHTS, SHIRTS, surface } from './palette';
import { createPoser, type ClipNames, type Leg, type Poser } from './pose';
import { REALISTIC } from './realism';
import type { Stage } from './scene';
import { createSprings, type Springs } from './springs';
import { facing, LATE_STRIKE_SECONDS, poseSpecial, SPECIAL_RELEASE, type SpecialBuild } from './specials';
import { poseSuper } from './superShot';

/** Les avatars réalistes portent la couleur de leur maillot, dans l'ordre de `SHIRTS`. */
const AVATARS = { orange: orangeUrl, yellow: yellowUrl, teal: tealUrl, violet: violetUrl, white: whiteUrl, blue: blueUrl };
const MODELS = { men: menUrl, women: womenUrl, animations: animationsUrl, ...AVATARS };

/** Ce qui dépend du corps du modèle, mesuré sur ses animations. */
interface Build extends SpecialBuild {
  /** Le pied droit passe à côté de l'axe du corps : on décale d'autant pour frapper au centre du ballon. */
  footSide: number;
  /** Position de la cheville par rapport au ballon quand le cou-de-pied le touche. */
  ankle: { back: number; below: number };
  /** Le ballon rebondit au bout de la cuisse droite : sa place par rapport au corps, et l'épaisseur de la cuisse. */
  thigh: { side: number; front: number; thickness: number };
  /** Durée de l'animation d'attente. */
  idleSeconds: number;
}

const STYLIZED_BUILD: Build = {
  footSide: 0.12,
  ankle: { back: 0.185, below: 0.11 },
  thigh: { side: 0.1, front: 0.45, thickness: 0.075 },
  brow: { front: 0.2, up: 0.23 },
  lips: { front: 0.2, up: 0.06 },
  knee: 0.07,
  heel: 0.02,
  idleSeconds: 1.7,
};

/** Jambes plus courtes que les modèles stylisés, et cheville à sa vraie hauteur au lieu du talon. */
const WOMAN_BUILD: Build = {
  footSide: 0.1,
  ankle: { back: 0.23, below: 0.15 },
  thigh: { side: 0.1, front: 0.33, thickness: 0.07 },
  brow: { front: 0.2, up: 0.2 },
  lips: { front: 0.2, up: 0.06 },
  knee: 0.045,
  heel: 0.08,
  idleSeconds: 14.9,
};

/** Cuisses plus courtes et plus épaisses, front plus haut, et des chaussures épaisses. */
const MAN_BUILD: Build = {
  footSide: 0.1,
  ankle: { back: 0.265, below: 0.15 },
  thigh: { side: 0.1, front: 0.31, thickness: 0.085 },
  brow: { front: 0.2, up: 0.215 },
  lips: { front: 0.2, up: 0.06 },
  knee: 0.055,
  heel: 0.1,
  idleSeconds: 11.6,
};

const MOOD_SECONDS = 1.3 / GAME_SPEED;
const STRIDE_SECONDS = 0.8 / GAME_SPEED;
/** Vitesse à partir de laquelle la course remplace tout à fait l'attente. */
const JOG_SPEED = 0.45 * PLAY.runSpeed;
/** Au-delà, la frappe est finie et le joueur revient à son attente. */
const KICK_RECOVERY = 0.75;

/** Le genou accompagne le ballon d'autant, en `POP_SECONDS`. */
const THIGH_POP = 0.14;
const POP_SECONDS = 0.26 / GAME_SPEED;
/** Distance maximale dont le bassin avance quand la jambe seule ne suffit pas. */
const LUNGE = 0.4;
/** Rotation maximale de la tête vers le ballon, en radians, et vitesse à laquelle elle le suit. */
const MAX_GAZE = 0.55;
const GAZE_RATE = 7;
/** Rotation maximale du corps vers le ballon, en radians. */
const MAX_TURN = 0.7;
/** Engagement à partir duquel le pied d'appui ne bouge plus. */
const PLANT_FROM = 0.3;
/** Écart maximal entre ce pied et sa place sous le corps : lancé dans un sprint, le joueur le traîne. */
const MAX_DRAG = 0.35;
/** Hauteur du petit pas qui ramène ensuite ce pied sous le corps. */
const STEP_HEIGHT = 0.06;
/** Durée du retour à la posture normale. */
const RELEASE_SECONDS = 0.45 / GAME_SPEED;
/** Durée minimale pour entrer dans un geste spécial. */
const CATCH_UP_SECONDS = 0.12 / GAME_SPEED;
/** Plus court après avoir levé le ballon, qui monte juste devant le genou. */
const SERVE_RELEASE_SECONDS = 0.16 / GAME_SPEED;
/** Ce que fait la jambe droite : jouer un ballon en l'air, ou engager un ballon au sol. */
type Gesture = Touch | 'serve';
/** Inclinaison du buste selon le geste, en arrière si négatif. La tête compense pour suivre le ballon. */
const LEAN: Record<Exclude<Gesture, SpecialTouch>, number> = { foot: 0, stretch: -0.35, thigh: -0.7, serve: 0.12 };
/** Quand la semelle est sur le ballon, la cheville est en retrait de cette part de `ankle.back`. */
const SOLE_BACK = 0.55;

/** Inclinaison de chaque vertèbre quand le ballon tombe, en radians. */
const SLUMP: Record<string, number> = { Abdomen: 0.16, Torso: 0.18, Chest: 0.18, Neck: 0.25, Head: 0.3 };

/** Un personnage à assembler et à peindre, ou livré entier avec ses textures. */
type Look = PaintedLook | Avatar;

interface Avatar {
  model: keyof typeof AVATARS;
  build: Build;
  clips?: ClipNames;
  /** Assombrit les vêtements, de 0 à 1 : sous les lampes de jeu, un blanc pur brillerait comme une ampoule. */
  cloth?: number;
}

const MAN = { build: MAN_BUILD, clips: { idle: 'idleMan' } };
const WOMAN = { build: WOMAN_BUILD };

interface PaintedLook {
  model: 'men' | 'women';
  /** Pièces du modèle à assembler ; les autres sont retirées. */
  parts: readonly string[];
  skin: string;
  hair: string;
}

const PAINTED_LOOKS: readonly PaintedLook[] = [
  { model: 'men', parts: ['short-hair-head', 'suit-body', 'suit-legs', 'suit-feet'], skin: '#f0c4a0', hair: '#3a2618' },
  { model: 'women', parts: ['bob-head', 'tshirt-body', 'trousers-legs', 'shoes-feet'], skin: '#8d5a3b', hair: '#17120f' },
  { model: 'men', parts: ['ponytail-head', 'tshirt-body', 'jeans-legs', 'sneakers-feet'], skin: '#d9a07a', hair: '#7a4a24' },
  { model: 'women', parts: ['bun-head', 'dress-body', 'dress-legs', 'pumps-feet'], skin: '#f3d2b5', hair: '#d8b25e' },
  { model: 'men', parts: ['bearded-head', 'suit-body', 'suit-legs', 'suit-feet'], skin: '#5f3d2a', hair: '#1d1a1a' },
  { model: 'men', parts: ['short-hair-head', 'tshirt-body', 'jeans-legs', 'sneakers-feet'], skin: '#f3cdb0', hair: '#a8502a' },
];

const AVATAR_LOOKS: readonly Avatar[] = [
  { model: 'orange', ...MAN },
  { model: 'yellow', ...WOMAN },
  { model: 'teal', ...MAN },
  { model: 'violet', ...WOMAN },
  { model: 'white', ...MAN, cloth: 0.64 },
  { model: 'blue', ...MAN },
];

const LOOKS: readonly Look[] = REALISTIC ? AVATAR_LOOKS : PAINTED_LOOKS;

/** Couleur de chaque matériau des modèles, d'après son nom. */
function colorsOf(look: PaintedLook, shirt: string): Record<string, string> {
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
  /** Frappe le ballon, qui se trouve en `ball`. */
  swing(playerId: number, touch: Touch, ball: Vec3): void;
  react(mood: 'joy' | 'dismay'): void;
  /** Oublie les gestes en cours, pour une nouvelle partie. */
  reset(): void;
  /** Un personnage sans position est caché, et oublie ses gestes : quelqu'un d'autre prendra peut-être sa place. */
  update(state: GameState, positions: readonly (Vec3 | undefined)[], seconds: number): void;
}

interface Rig extends Motion {
  root: TransformNode;
  build: Build;
  bow(lean: number): void;
  /** Le modèle dans `root`, décalé pendant la frappe. */
  body: TransformNode;
  poser: Poser;
  springs: Springs;
  /** Null pour les personnages stylisés, au visage figé. */
  face: Face | null;
  /** Rotation de la tête vers le ballon, en radians. */
  gaze: { turn: number };
  spine: { node: TransformNode; bend: number; head: boolean }[];
}

/** Ce qui évolue au fil du jeu. */
interface Motion {
  /** Vitesse lissée, dans le repère du joueur. Null avant la première image. */
  velocity: Offset | null;
  stride: number;
  /** Temps écoulé depuis la dernière frappe. */
  sinceKick: number;
  kick: { progress: number; weight: number };
  /**
   * Engagement du corps vers le ballon. `under` : pendant un service, passage du pied sous le ballon.
   * `released` : le ballon est joué ou perdu. `striking` : frappe tardive d'un joueur déjà retombé.
   */
  reach: { touch: Gesture; ball: Vec3; progress: number; under: number; released: boolean; striking: boolean };
  /** Où le pied d'appui est posé au sol pendant le geste, ou null s'il est libre. */
  plant: { x: number; z: number } | null;
}

const atRest = (): Motion => ({
  velocity: null,
  stride: 0,
  sinceKick: Infinity,
  kick: { progress: 0, weight: 0 },
  reach: { touch: 'foot', ball: { x: 0, y: 0, z: 0 }, progress: 0, under: 0, released: true, striking: false },
  plant: null,
});

/** Oublie les gestes en cours, et l'élan des cheveux et des vêtements. */
function rest(rig: Rig): void {
  Object.assign(rig, atRest());
  rig.springs.settle();
}

/**
 * `count` : le plus grand nombre de joueurs possible. `update` n'en montre que ce qu'il faut.
 * `arrived` suit le chargement : les joueurs dont le modèle vient d'être prêt, s'il y en a, et la part des fichiers déjà reçue.
 */
export async function buildCharacters(stage: Stage, count: number, arrived: (players: readonly number[], share: number) => void): Promise<CharactersView> {
  const looks = Array.from({ length: count }, (_, id) => LOOKS[id % LOOKS.length]!);
  const files = new Set<keyof typeof MODELS>(looks.map((look) => look.model));
  if (REALISTIC) files.add('animations');
  const models = new Map<keyof typeof MODELS, AssetContainer>();
  // En octets : tous téléchargés de front, les fichiers n'arrivent en entier que presque à la fin.
  const received = new Map<keyof typeof MODELS, number>();
  const progress = (name: keyof typeof MODELS, share: number, players: readonly number[] = []) => {
    received.set(name, share);
    arrived(players, [...received.values()].reduce((sum, value) => sum + value, 0) / files.size);
  };
  await Promise.all([...files].map(async (name) => {
    // Aucune animation ne démarre seule : `pose.ts` les lit, et a besoin de la pose de repos.
    const pluginOptions = { gltf: { animationStartMode: GLTFLoaderAnimationStartMode.NONE } };
    models.set(name, await LoadAssetContainerAsync(MODELS[name], stage.scene, {
      pluginExtension: '.glb',
      pluginOptions,
      // Sans taille annoncée, sa part n'est comptée qu'une fois le modèle prêt.
      onProgress: ({ lengthComputable, loaded, total }) => lengthComputable && progress(name, Math.min(1, loaded / total)),
    }));
    progress(name, 1, looks.flatMap(({ model }, id) => (model === name ? [id] : [])));
  }));
  const shared = models.get('animations')?.animationGroups;
  const rigs = looks.map((look, id) => buildRig(stage, models.get(look.model)!, shared, look, id));
  // Chaque joueur a sa copie, qui partage la géométrie : ne libérer que les matériaux d'origine, une fois repeints.
  if (!REALISTIC) for (const model of models.values()) for (const material of model.materials) material.dispose();

  let mood: 'joy' | 'dismay' = 'joy';
  let sinceMood = Infinity;
  let clock = 0;

  return {
    swing(playerId, touch, ball) {
      const rig = rigs[playerId];
      if (!rig) return;
      rig.sinceKick = 0;
      const striking = isSpecial(touch) && rig.reach.released;
      rig.reach = { touch, ball, progress: striking ? rig.reach.progress : 1, under: 0, released: true, striking };
    },
    react(next) {
      mood = next;
      sinceMood = 0;
    },
    reset() {
      sinceMood = Infinity;
      for (const rig of rigs) rest(rig);
    },
    update(state, positions, seconds) {
      clock += seconds;
      sinceMood += seconds;
      // Monte puis redescend sur la durée de la réaction.
      const feeling = sinceMood < MOOD_SECONDS ? Math.sin((Math.PI * sinceMood) / MOOD_SECONDS) : 0;
      const joy = mood === 'joy' ? feeling : 0;
      const dismay = mood === 'dismay' ? feeling : 0;
      // Le visage garde l'émotion plus longtemps que le corps.
      const smile = 1 - smooth(Math.min(1, Math.max(0, sinceMood / MOOD_SECONDS - 0.8)));
      const joyful = mood === 'joy' ? 1 : 0;

      rigs.forEach((rig, id) => {
        const spot = positions[id];
        if (!spot && rig.root.isEnabled()) rest(rig);
        rig.root.setEnabled(spot !== undefined);
        if (!spot) return;
        const { poser } = rig;
        rig.sinceKick += seconds;

        const hop = joy * Math.abs(Math.sin(clock * 9 + id)) * 0.28;
        const { side, front } = place(rig, spot, hop, seconds);
        poser.set('idle', (clock / rig.build.idleSeconds + id * 0.23) % 1);

        updateReach(rig, state, id, seconds);
        const { touch } = rig.reach;
        const engaged = smooth(rig.reach.progress);

        const speed = Math.hypot(side, front);
        // Jambe tendue ou genou levé, il ne court plus ; du pied, il ajuste ses pas jusqu'à la frappe.
        const run = Math.min(1, speed / JOG_SPEED) * (touch === 'foot' ? 1 : 1 - engaged);
        if (run > 0.01) {
          // En sprint, les pas s'accélèrent avec la vitesse.
          rig.stride = (rig.stride + (seconds / STRIDE_SECONDS) * Math.max(1, speed / PLAY.runSpeed)) % 1;
          poser.blend(side < 0 ? 'runLeft' : 'runRight', rig.stride, run);
          poser.blend(front < 0 ? 'runBack' : 'runForward', rig.stride, run * (front / speed) ** 2);
        }

        updateKick(rig, touch === 'thigh' || isSpecial(touch) ? null : kickProgress(state, id, rig.sinceKick), seconds);
        // Jambe tendue, le geste commence sans attendre l'appui.
        const kick = touch === 'stretch' ? Math.max(rig.kick.weight, engaged) : rig.kick.weight;
        if (kick > 0.01) poser.blend('kick', rig.kick.progress, kick);
        rig.body.position.set(-rig.build.footSide * kick, 0, 0);
        rig.body.rotation.setAll(0);

        if (joy > 0) poser.blend('cheer', sinceMood / MOOD_SECONDS, Math.min(1, 2 * joy));
        const weight = touch === 'foot' ? engaged * rig.kick.weight : engaged;
        let lean = 0;
        let look = 0;
        let nod: number | undefined;
        if (isSpecial(touch)) {
          rig.plant = null;
          if (engaged > 0) ({ lean, look, nod } = poseSpecial(rig, touch, rig.reach.ball, rig.reach));
        } else {
          if (weight > 0.01) reachBall(rig, spot, weight);
          else rig.plant = null;
          lean = LEAN[touch] * weight;
        }
        nod ??= -lean;
        const superPose = poseSuper(rig, state, id, spot);
        if (superPose) {
          lean += (superPose.lean - lean) * superPose.weight;
          nod += (superPose.nod - nod) * superPose.weight;
        }
        if (rig.face) look += followBall(rig, state.ball.p, 1 - Math.max(engaged, superPose?.weight ?? 0), seconds);
        poser.settle();
        bend(rig.spine, dismay + lean, dismay + nod, look);
        // Après le buste, qui emporte les épaules.
        if (superPose) for (const side of ['L', 'R'] as const) poser.pointArm(side, superPose.arms[side], superPose.weight);
        rig.face?.update({ target: new Vector3(state.ball.p.x, state.ball.p.y, state.ball.p.z), joy: smile * joyful, dismay: smile * (1 - joyful) }, seconds);
        // En dernier : cheveux et vêtements suivent le corps, avec un temps de retard.
        rig.springs.update(seconds);
      });
    },
  };
}

/** Incline le buste et la tête, à appliquer sur la pose en cours. */
function bend(spine: Rig['spine'], lean: number, nod: number, look = 0): void {
  for (const { node, bend, head } of spine) node.addRotation(bend * (head ? nod : lean), head ? look / 2 : 0, 0);
}

/** Tourne peu à peu la tête vers le ballon, et renvoie l'angle à lui donner. `free` : 0 quand un geste l'occupe déjà. */
function followBall({ root, gaze }: Rig, ball: Vec3, free: number, seconds: number): number {
  const angle = Math.atan2(ball.x - root.position.x, ball.z - root.position.z) - root.rotation.y;
  const wrapped = Math.atan2(Math.sin(angle), Math.cos(angle));
  // Les yeux font le reste du chemin.
  const goal = Math.max(-MAX_GAZE, Math.min(MAX_GAZE, 0.6 * wrapped));
  gaze.turn += (goal - gaze.turn) * (1 - Math.exp(-GAZE_RATE * seconds));
  // Les os de la tête sont dans un repère en miroir.
  return -gaze.turn * free;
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

/** S'engage vers le ballon attendu, puis relâche une fois qu'il est joué ou perdu. */
function updateReach(rig: Rig, state: GameState, id: number, seconds: number): void {
  const { reach } = rig;
  if (reach.striking) {
    reach.progress = Math.min(1, reach.progress + seconds / LATE_STRIKE_SECONDS);
    reach.striking = reach.progress < 1;
    return;
  }
  const serve = servePose(state, id);
  let progress = serve?.progress ?? reachProgress(state, id);
  if (serve) {
    reach.touch = 'serve';
    reach.ball = { ...state.ball.p };
    reach.under = serve.under;
  } else if (progress > 0) {
    const touch = state.flight?.reception?.touch ?? 'foot';
    // Un coup spécial demandé au dernier moment s'enchaîne vite, mais sans apparaître d'un coup.
    if (touch !== reach.touch) reach.progress = 0;
    if (isSpecial(touch)) progress = Math.min(progress, reach.progress + seconds / CATCH_UP_SECONDS);
    reach.touch = touch;
    reach.ball = state.flight?.contactPoint ?? state.ball.p;
    // Dos au jeu, il reste en position : son talon suit le ballon qui retombe.
    if (reach.touch === 'heel' && state.tick > state.flight!.contactTick) reach.ball = { ...state.ball.p };
    // Jambe déjà en extension si le joueur n'a pas encore appuyé.
    if (reach.touch === 'stretch' && !state.buffered) rig.kick.progress = KICK_CONTACT;
  }
  reach.released = progress === 0;
  const release = isSpecial(reach.touch)
    ? SPECIAL_RELEASE[reach.touch]
    : reach.touch === 'serve' ? SERVE_RELEASE_SECONDS : RELEASE_SECONDS;
  reach.progress = Math.max(progress, reach.progress - seconds / release);
}

/** Amène le pied ou la cuisse sur le ballon, où qu'il soit. Le pied d'appui reste collé au sol. */
function reachBall(rig: Rig, spot: Vec3, weight: number): void {
  const { root, body, poser, reach, sinceKick, build } = rig;
  const { touch } = reach;
  const ball = touch === 'serve' || sinceKick < RELEASE_SECONDS ? reach.ball : withinReach(spot, touch, reach.ball);
  const support = poser.leg('L').ankle;
  /** Hauteur de la cheville au-dessus de la semelle, lue sur le pied d'appui avant qu'il fasse un pas. */
  const soleHeight = support.y;
  if (weight > PLANT_FROM) rig.plant ??= { x: support.x, z: support.z };
  if (rig.plant) {
    const dragX = rig.plant.x - support.x;
    const dragZ = rig.plant.z - support.z;
    const drag = Math.min(1, MAX_DRAG / (Math.hypot(dragX, dragZ) || 1));
    rig.plant = { x: support.x + dragX * drag, z: support.z + dragZ * drag };
    const hold = Math.min(1, weight / PLANT_FROM);
    support.x += (rig.plant.x - support.x) * hold;
    support.z += (rig.plant.z - support.z) * hold;
    support.y += STEP_HEIGHT * Math.sin(Math.PI * hold);
  }
  const offset = toPlayerFrame(spot, ball.x - spot.x, ball.z - spot.z);
  const front = offset.front + BODY.offset;

  if (touch === 'thigh') {
    body.position.x += (offset.side - build.thigh.side) * weight;
    body.position.z += (front - build.thigh.front) * weight;
  } else {
    // Un ballon joué très en retard est presque sous le joueur, qui ne se retourne pas pour autant.
    body.rotation.y = Math.max(-MAX_TURN, Math.min(MAX_TURN, Math.atan2(offset.side, front))) * weight;
  }

  const yaw = root.rotation.y + body.rotation.y;
  const ahead = facing(yaw);
  let leg = poser.leg('R');
  const goal = new Vector3(ball.x, ball.y, ball.z);
  if (touch === 'thigh') {
    goal.y -= BALL.radius + build.thigh.thickness - THIGH_POP * Math.sin(Math.PI * Math.min(1, sinceKick / POP_SECONDS));
    const knee = goal.subtractInPlace(leg.hip).normalize().scaleInPlace(leg.thigh).addInPlace(leg.hip);
    // Tibia pendant, un peu en arrière du genou.
    knee.y -= leg.shin * 0.97;
    knee.subtractInPlace(ahead.scale(leg.shin * 0.2));
  } else {
    let { back } = build.ankle;
    if (touch === 'serve') {
      // De la semelle posée sur le ballon au bout du pied glissé dessous, sans jamais passer sous le sol.
      goal.y += soleHeight + BALL.radius * (1 - 2 * reach.under);
      back *= SOLE_BACK + (1 - SOLE_BACK) * reach.under;
    } else {
      goal.y -= build.ankle.below;
    }
    goal.subtractInPlace(ahead.scale(back));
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
  const { reach } = TOUCHES[touch];
  const center = aimFor(touch, spot);
  const gap = flatDistance(ball, center);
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

/** Ne garde que les pièces choisies, et les peint. */
function dress(scene: Scene, body: TransformNode, look: PaintedLook, shirt: string): void {
  const colors = colorsOf(look, shirt);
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
    if (look.parts.includes(mesh.name.replace(/_primitive\d+$/, ''))) mesh.material = paint(mesh.material!.name);
    else mesh.dispose();
  }
}

/** `shared` : les animations communes aux avatars. Les modèles stylisés apportent les leurs. */
function buildRig({ scene, cast }: Stage, model: AssetContainer, shared: AnimationGroup[] | undefined, look: Look, id: number): Rig {
  const root = new TransformNode(`player-${id}`, scene);
  const body = new TransformNode('body', scene);
  body.parent = root;

  // De vraies copies et non des instances : chaque joueur a son squelette et ses couleurs.
  const copy = model.instantiateModelsToScene((name) => name, false, { doNotInstantiate: true });
  for (const node of copy.rootNodes) node.parent = body;
  const avatar = 'build' in look ? look : null;
  const poser = createPoser(body, shared ?? copy.animationGroups, avatar?.clips);
  for (const group of copy.animationGroups) group.dispose();
  const springs = createSprings(body);
  const face = createFace(body);

  if ('parts' in look) {
    dress(scene, body, look, SHIRTS[id % SHIRTS.length]!);
  } else {
    for (const material of model.materials as PBRMaterial[]) {
      material.maxSimultaneousLights = MAX_LIGHTS;
      // Les cheveux ont des normales tournées vers l'extérieur : les retourner assombrirait l'envers des mèches.
      material.twoSidedLighting = false;
      if (look.cloth && material.name === 'Body') material.albedoColor.set(look.cloth, look.cloth, look.cloth);
    }
  }
  for (const mesh of body.getChildMeshes()) {
    if (!mesh.skeleton) continue;
    // Les bras levés sortent du volume calculé au repos.
    mesh.alwaysSelectAsActiveMesh = true;
    cast(mesh);
  }

  const spine = body
    .getChildTransformNodes(false, (node) => node.name in SLUMP)
    .map((node) => ({ node: node as TransformNode, bend: SLUMP[node.name]!, head: node.name === 'Neck' || node.name === 'Head' }));
  return {
    root,
    build: avatar?.build ?? STYLIZED_BUILD,
    body,
    poser,
    springs,
    face,
    gaze: { turn: 0 },
    spine,
    bow: (lean) => bend(spine, lean, -lean),
    ...atRest(),
  };
}
