import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { BALL, GAME_SPEED } from '../sim/config';
import { clamp, smooth } from '../sim/math';
import type { SpecialTouch, Vec3 } from '../sim/types';
import type { Clip, Poser, Side } from './pose';

/** Mesures du corps utiles aux gestes spéciaux. */
export interface SpecialBuild {
  /** Le ballon posé sur le front, par rapport à la base du crâne. */
  brow: { front: number; up: number };
  /** De même, le ballon sur les lèvres. */
  lips: { front: number; up: number };
  /** Rayon de la jambe au genou. */
  knee: number;
  /** De la cheville au bout du talon. */
  heel: number;
}

export interface SpecialRig {
  root: TransformNode;
  body: TransformNode;
  poser: Poser;
  build: SpecialBuild;
  /** Penche le buste d'autant, tête droite. Le même angle négatif l'annule. */
  bow(lean: number): void;
}

export interface SpecialMoment {
  /** De 0 à 1 en allant vers le contact, puis de 1 à 0 en revenant à la normale. */
  progress: number;
  /** Le ballon est joué ou passé. */
  released: boolean;
}

/** Inclinaison du buste vers l'avant, et rotation de la tête, en radians. `nod` : inclinaison de la tête, droite par défaut. */
export interface Attitude {
  lean: number;
  nod?: number;
  look: number;
}

/** Durée du retour à la posture normale. */
export const SPECIAL_RELEASE: Record<SpecialTouch, number> = {
  head: 0.42 / GAME_SPEED,
  knee: 0.42 / GAME_SPEED,
  heel: 0.55 / GAME_SPEED,
  kiss: 0.5 / GAME_SPEED,
  scorpion: 0.6 / GAME_SPEED,
};

/** Repris en retard, après être retombé, le geste revient en ce temps au lieu d'apparaître d'un coup. */
export const LATE_STRIKE_SECONDS = 0.07;

/** Bras de chaque geste, pris à une autre animation : écartés pour l'équilibre, ou lancés avec le genou. */
const ARMS: Record<SpecialTouch, { clip: Clip; at: number; weight: number }> = {
  head: { clip: 'cheer', at: 0.14, weight: 0.9 },
  knee: { clip: 'runForward', at: 0.82, weight: 0.8 },
  heel: { clip: 'cheer', at: 0.12, weight: 0.6 },
  kiss: { clip: 'cheer', at: 0.08, weight: 0.5 },
  scorpion: { clip: 'cheer', at: 0.14, weight: 0.9 },
};

/** Le joueur fléchit, puis saute à partir de cette part du geste. */
const TAKE_OFF = 0.35;
const CROUCH = 0.09;
/** Il ne se tasse ni ne s'envole davantage pour un ballon repris en retard, quitte à le frôler. */
const LOWEST = -0.12;
const HIGHEST = 0.36;
/** La bijou se fait debout : le buste se penche vers le ballon, et un pied se lève derrière. */
const KISS_LEAN = 0.9;
/** Hauteur maximale sur la pointe des pieds. */
const TIPTOE = 0.1;
/** Le scorpion : angle du plongeon, et avance du bassin sur le ballon. */
const DIVE = 1.05;
const DIVE_AHEAD = 0.4;
const UP = Vector3.Up();

/**
 * Pose le joueur pour un geste spécial : au contact, le front, le genou, le talon ou les lèvres sont
 * exactement sur le ballon. À appeler sur un corps droit, avant d'incliner le buste.
 */
export function poseSpecial(rig: SpecialRig, touch: SpecialTouch, ball: Vec3, moment: SpecialMoment): Attitude {
  const target = new Vector3(ball.x, ball.y, ball.z);
  // Seuls les bras viennent de l'autre animation : les pieds repartent de leur place actuelle.
  const stand: Stand = { L: rig.poser.leg('L').ankle, R: rig.poser.leg('R').ankle };
  const { clip, at, weight } = ARMS[touch];
  rig.poser.blend(clip, at, weight * smooth(moment.progress));
  return POSES[touch](rig, stand, target, moment);
}

/** Chevilles du joueur avant le geste. */
type Stand = Record<Side, Vector3>;

/** Saute front en avant : le buste s'arme en arrière, puis fouette le ballon. */
function header({ root, body, poser, build }: SpecialRig, stand: Stand, ball: Vector3, moment: SpecialMoment): Attitude {
  const { progress, released } = moment;
  const ahead = facing(root.rotation.y);
  const brow = poser.head().addInPlace(ahead.scale(build.brow.front)).addInPlace(UP.scale(build.brow.up));
  const moved = jump(body, root.rotation.y, ball.subtract(brow), moment);

  const tuck = smooth(progress);
  for (const [side, back, up] of [['R', 0.26, 0.18], ['L', 0.1, 0.05]] as const) {
    const trail = moved.subtract(ahead.scale(back * tuck)).addInPlace(UP.scale(up * tuck));
    poser.bendLeg(side, carry(stand[side], trail), ahead, true);
  }
  const swing = Math.sin(Math.PI * progress);
  return { lean: released ? 0.55 * swing : -0.45 * swing, look: 0 };
}

/** Lève haut le genou, tibia replié dessous, en décollant s'il le faut. */
function kneeStrike({ root, body, poser, build }: SpecialRig, stand: Stand, ball: Vector3, moment: SpecialMoment): Attitude {
  const { progress, released } = moment;
  const ahead = facing(root.rotation.y);
  const right = poser.leg('R');
  // Le ballon repose sur le dessus du genou, un peu en avant ; la cuisse dépasse l'horizontale.
  const knee = ball.subtract(ahead.scale(0.5).addInPlace(UP.scale(0.87)).scaleInPlace(BALL.radius + build.knee));
  const hip = knee.subtract(ahead.scale(0.98).addInPlace(UP.scale(0.2)).scaleInPlace(right.thigh));
  const moved = jump(body, root.rotation.y, hip.subtract(right.hip), moment);

  const weight = smooth(progress);
  const folded = knee.subtract(ahead.scale(0.45 * right.shin)).subtractInPlace(UP.scale(0.88 * right.shin));
  const lifted = Vector3.Lerp(carry(stand.R, moved), folded, weight);
  poser.bendLeg('R', lifted, ahead.scale(0.8).addInPlace(UP.scale(0.6)), true);
  poser.bendLeg('L', carry(stand.L, moved.subtract(ahead.scale(0.16 * weight))), ahead, true);
  const swing = Math.sin(Math.PI * progress);
  return { lean: released ? 0.3 * swing : -0.25 * swing, look: 0 };
}

/** Tourne le dos à la poubelle, frappe du talon derrière lui, et finit son tour sur lui-même. */
function backheel(rig: SpecialRig, stand: Stand, ball: Vector3, { progress, released }: SpecialMoment): Attitude {
  const { root, body, poser, build } = rig;
  const inward = facing(root.rotation.y);
  const axis = body.getAbsolutePosition().clone();
  body.rotation.y = Math.PI * (released ? 2 - smooth(progress) : smooth(clamp(progress / 0.7)));

  const weight = smooth(released ? progress : clamp((progress - 0.45) / 0.55));
  const heel = ball.subtract(inward.scale(BALL.radius + build.heel));
  const rest = poser.leg('R');
  const missing = heel.subtract(inward.scale(0.92 * rest.shin)).subtractInPlace(rest.hip);
  missing.y = 0;
  const moved = missing.scaleInPlace(weight);
  slide(body, root.rotation.y, moved);

  // Les pieds pivotent avec le corps.
  const spun = (ankle: Vector3) => {
    const turn = Matrix.RotationY(body.rotation.y);
    return Vector3.TransformCoordinates(ankle.subtract(axis), turn).addInPlace(axis).addInPlace(moved);
  };
  const front = facing(root.rotation.y + body.rotation.y);
  poser.bendLeg('R', Vector3.Lerp(spun(stand.R), heel, weight), Vector3.Lerp(front, inward.scale(-1), weight), true);
  poser.bendLeg('L', spun(stand.L), front);
  return { lean: 0.22 * weight, look: 0.7 * weight };
}

/** Se penche vers le ballon, lèvres en avant, et lève un pied derrière lui. */
function kiss({ root, body, poser, build, bow }: SpecialRig, stand: Stand, ball: Vector3, { progress }: SpecialMoment): Attitude {
  const ahead = facing(root.rotation.y);
  // Le buste ne s'incline qu'après cette fonction : on l'essaie pour savoir où il emmènera les lèvres.
  bow(KISS_LEAN);
  const lips = poser.head().addInPlace(ahead.scale(build.lips.front)).addInPlace(UP.scale(build.lips.up));
  bow(-KISS_LEAN);
  const weight = smooth(progress);
  const moved = ball.subtract(lips);
  moved.y = Math.min(TIPTOE, Math.max(2 * LOWEST, moved.y));
  moved.scaleInPlace(weight);
  slide(body, root.rotation.y, moved);
  // Trop haut, il monte sur la pointe du pied ; trop bas, il plie le genou.
  poser.bendLeg('L', carry(stand.L, moved), ahead);
  const popped = moved.subtract(ahead.scale(0.32 * weight)).addInPlace(UP.scale(0.3 * weight));
  poser.bendLeg('R', carry(stand.R, popped), ahead, true);
  return { lean: KISS_LEAN * weight, look: 0 };
}

/** Plonge en avant sur un pied, laisse passer le ballon par-dessus son dos, et le rattrape du talon. */
function scorpion({ root, body, poser, build }: SpecialRig, stand: Stand, ball: Vector3, { progress }: SpecialMoment): Attitude {
  const ahead = facing(root.rotation.y);
  const weight = smooth(progress);
  const before = poser.leg('L').hip;
  body.rotation.x = DIVE * weight;
  const { hip } = poser.leg('R');
  const goal = ball.add(ahead.scale(DIVE_AHEAD));
  const moved = new Vector3((goal.x - hip.x) * weight, 0, (goal.z - hip.z) * weight);
  // En basculant, le corps tourne autour des pieds : le bassin garde sa hauteur, à peine fléchi.
  moved.y = before.y - 0.05 * weight - hip.y;
  slide(body, root.rotation.y, moved);

  // Le pied d'appui reste sous le bassin.
  const planted = poser.leg('L').hip.addInPlace(ahead.scale(-0.04));
  planted.y = stand.L.y;
  poser.bendLeg('L', Vector3.Lerp(stand.L, planted, weight), ahead, true);
  // Cuisse vers l'arrière, tibia relevé : le talon prend le ballon par-dessous et par-derrière.
  const heel = ball.subtract(ahead.scale(0.45).addInPlace(UP.scale(0.89)).scaleInPlace(BALL.radius + build.heel));
  const back = ahead.scale(-1);
  const knee = Vector3.Lerp(ahead, back.addInPlace(UP.scale(-0.8)), clamp(2 * weight));
  poser.bendLeg('R', Vector3.Lerp(stand.R, heel, weight), knee, true);
  return { lean: -0.5 * weight, nod: -1.1 * weight, look: 0 };
}

const POSES: Record<SpecialTouch, (rig: SpecialRig, stand: Stand, ball: Vector3, moment: SpecialMoment) => Attitude> = {
  head: header,
  knee: kneeStrike,
  heel: backheel,
  kiss,
  scorpion,
};

/** Fléchit, puis décolle : au contact, le corps s'est déplacé de `offset`. Renvoie le déplacement en cours. */
function jump(body: TransformNode, yaw: number, offset: Vector3, { progress, released }: SpecialMoment): Vector3 {
  const rise = released ? smooth(progress) : smooth(clamp((progress - TAKE_OFF) / (1 - TAKE_OFF)));
  const crouch = released ? 0 : CROUCH * Math.sin(Math.PI * clamp(progress / TAKE_OFF));
  const along = smooth(progress);
  const height = Math.min(HIGHEST, Math.max(LOWEST, offset.y));
  const moved = new Vector3(offset.x * along, height * rise - crouch, offset.z * along);
  slide(body, yaw, moved);
  return moved;
}

/** Emmène une cheville avec le corps, sans qu'elle passe sous le sol quand il fléchit. */
function carry(ankle: Vector3, moved: Vector3): Vector3 {
  const carried = ankle.add(moved);
  carried.y = Math.max(carried.y, ankle.y);
  return carried;
}

/** Déplace le corps d'autant dans le repère du monde ; il est placé dans celui du joueur, tourné de `yaw`. */
export function slide(body: TransformNode, yaw: number, { x, y, z }: Vector3): void {
  body.position.x += x * Math.cos(yaw) - z * Math.sin(yaw);
  body.position.y += y;
  body.position.z += x * Math.sin(yaw) + z * Math.cos(yaw);
}

/** Direction regardée quand on est tourné de `yaw`. */
export const facing = (yaw: number) => new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
