import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { BALL, GAME_SPEED } from '../sim/config';
import type { SpecialTouch, Vec3 } from '../sim/types';
import type { Clip, Poser, Side } from './pose';

/** Mesures du corps utiles aux gestes spéciaux. */
export interface SpecialBuild {
  /** Le ballon posé sur le front, par rapport à la base du crâne. */
  brow: { front: number; up: number };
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
}

export interface SpecialMoment {
  /** De 0 à 1 en allant vers le contact, puis de 1 à 0 en revenant à la normale. */
  progress: number;
  /** Le ballon est joué ou passé. */
  released: boolean;
}

/** Inclinaison du buste vers l'avant, et rotation de la tête, en radians. */
export interface Attitude {
  lean: number;
  look: number;
}

/** Durée du retour à la posture normale. */
export const SPECIAL_RELEASE: Record<SpecialTouch, number> = {
  head: 0.42 / GAME_SPEED,
  knee: 0.42 / GAME_SPEED,
  heel: 0.55 / GAME_SPEED,
};

/** Repris en retard, après être retombé, le geste revient en ce temps au lieu d'apparaître d'un coup. */
export const LATE_STRIKE_SECONDS = 0.07;

/** Bras de chaque geste, pris à une autre animation : écartés pour l'équilibre, ou lancés avec le genou. */
const ARMS: Record<SpecialTouch, { clip: Clip; at: number; weight: number }> = {
  head: { clip: 'cheer', at: 0.14, weight: 0.9 },
  knee: { clip: 'runForward', at: 0.82, weight: 0.8 },
  heel: { clip: 'cheer', at: 0.12, weight: 0.6 },
};

/** Le joueur fléchit, puis saute à partir de cette part du geste. */
const TAKE_OFF = 0.35;
const CROUCH = 0.09;
/** Il ne se tasse ni ne s'envole davantage pour un ballon repris en retard, quitte à le frôler. */
const LOWEST = -0.12;
const HIGHEST = 0.36;
const UP = Vector3.Up();

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp = (t: number) => Math.min(1, Math.max(0, t));

/**
 * Pose le joueur pour un geste spécial : au contact, le front, le genou ou le talon est
 * exactement sur le ballon. À appeler sur un corps droit, avant d'incliner le buste.
 */
export function poseSpecial(rig: SpecialRig, touch: SpecialTouch, ball: Vec3, moment: SpecialMoment): Attitude {
  const target = new Vector3(ball.x, ball.y, ball.z);
  // Seuls les bras viennent de l'autre animation : les pieds repartent de leur place actuelle.
  const stand: Stand = { L: rig.poser.leg('L').ankle, R: rig.poser.leg('R').ankle };
  const { clip, at, weight } = ARMS[touch];
  rig.poser.blend(clip, at, weight * smooth(moment.progress));
  if (touch === 'heel') return backheel(rig, stand, target, moment);
  return touch === 'head' ? header(rig, stand, target, moment) : kneeStrike(rig, stand, target, moment);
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

const facing = (yaw: number) => new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
