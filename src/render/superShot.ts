import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { bodyAxis, slideTo } from '../sim/collisions';
import { BODY, DT, SUPER } from '../sim/config';
import type { Obstacle, Place } from '../sim/field';
import { clamp, smooth } from '../sim/math';
import type { GameState, SuperShot, Vec3 } from '../sim/types';
import type { ArmPose, Poser, Side } from './pose';
import { facing, slide } from './specials';

export interface SuperRig {
  root: TransformNode;
  body: TransformNode;
  poser: Poser;
  build: { ankle: { back: number; below: number } };
}

export interface SuperPose {
  /** À quel point le super-tir remplace la posture normale, de 0 à 1. */
  weight: number;
  /** Inclinaison du buste et de la tête vers l'avant. */
  lean: number;
  nod: number;
  arms: Record<Side, ArmPose>;
}

/** Durées en secondes de jeu, comptées depuis la frappe si négatives ou `SHOOTER`, depuis l'impact sinon. */
const SHOOTER = {
  /** Il recule en armant sa jambe, s'élance, puis fouette le ballon. */
  settle: [-0.58, -0.38],
  arm: [-0.42, -0.18],
  rush: [-0.3, 0],
  whip: [-0.08, 0],
  follow: [0, 0.14],
  recover: [0.4, 0.95],
} as const;
/** Distance du corps au ballon, derrière lui : pendant l'élan, à la frappe, puis emporté par son geste. */
const RUN_UP = 1.35;
const STRIKE_FROM = 0.84;
const CARRIED_TO = 0.5;
/** Il frappe en l'air. */
const LEAP = { height: 0.34, seconds: 0.3 };

const TARGET = {
  /** Elle se tourne vers le tireur, puis comprend ce qui lui arrive. */
  turn: [-0.4, -0.15],
  fear: [-0.3, -0.1],
  /** Esquive finie, elle se redresse. */
  recover: [0.12, 0.55],
  fold: [0, 0.05],
  fall: [0.14, 0.42],
  /** Avant le service suivant. */
  riseSeconds: 0.6,
} as const;
/** Hauteur du bassin quand elle est assise par terre. */
const SEAT = 0.16;
/** Place à garder derrière elle : assise, elle se penche en arrière, mains au sol. */
const SEAT_ROOM = 0.5;
/** Place d'un pied lancé en arrière. */
const FOOT_ROOM = 0.12;

const UP = Vector3.Up();
/** Avancement entre deux instants, adouci aux deux bouts. */
const during = (t: number, [from, to]: readonly [number, number]) => smooth(clamp((t - from) / (to - from)));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Somme de vecteurs, chacun multiplié par son poids. */
const sum = (...parts: readonly (readonly [Vector3, number])[]) =>
  parts.reduce((total, [vector, scale]) => total.addInPlace(vector.scale(scale)), Vector3.Zero());

/** Où arrive un geste parti de `from` vers `to`, sans traverser les meubles. La hauteur ne change pas. */
function reachPast(from: Place, to: Vector3, radius: number, obstacles: readonly Obstacle[]): Vector3 {
  const { x, z } = slideTo(from, to, radius, obstacles);
  return new Vector3(x, to.y, z);
}

/** Secondes de jeu depuis la frappe. Négatif pendant l'élan. */
export const sinceStrike = ({ tick }: GameState, shot: SuperShot): number => (tick - shot.strikeTick) * DT;
export const sinceImpact = ({ tick }: GameState, shot: SuperShot): number => (tick - shot.impactTick) * DT;

/** Trajet du ballon au sol, connu dès l'élan : le tireur prend déjà sa course dans cet axe. */
export function superDirection({ players }: GameState, { shooter, target }: SuperShot): Vector3 {
  const from = players[shooter]!.home;
  const to = bodyAxis({ p: players[target]!.home });
  return new Vector3(to.x - from.x, 0, to.z - from.z).normalize();
}

/** Déformation du ballon : allongé dans l'axe du tir, puis écrasé contre le ventre. 1 : rond. */
export function ballStretch(state: GameState): number {
  const shot = state.superShot;
  if (!shot) return 1;
  if (shot.stage === 'charge') return 1;
  if (shot.stage === 'flight') return 1 + 0.8 * clamp(sinceStrike(state, shot) / 0.05);
  if (shot.stage === 'dodged') return 1.8 - 0.8 * clamp(sinceImpact(state, shot) / 0.2);
  const pressed = clamp(sinceImpact(state, shot) / SUPER.digSeconds);
  return pressed < 0.2 ? mix(1.8, 0.6, pressed / 0.2) : mix(0.6, 1, (pressed - 0.2) / 0.8);
}

/** Pose un joueur mêlé à un super-tir, ou renvoie null. */
export function poseSuper(rig: SuperRig, state: GameState, id: number, spot: Vec3): SuperPose | null {
  const shot = state.superShot;
  if (!shot) return null;
  const direction = superDirection(state, shot);
  if (id === shot.shooter) return poseShooter(rig, state.players[id]!.home, direction, sinceStrike(state, shot), state.obstacles);
  if (id !== shot.target) return null;
  if (shot.stage === 'hit') {
    const left = state.phase === 'pause' ? (state.resumeTick - state.tick) * DT : Infinity;
    return poseVictim(rig, direction, sinceImpact(state, shot), left, state.obstacles);
  }
  const { home } = state.players[id]!;
  const moved = new Vector3(spot.x - home.x, 0, spot.z - home.z);
  return poseDodger(rig, direction, moved, sinceStrike(state, shot), sinceImpact(state, shot));
}

/** Recule, arme sa jambe loin derrière lui, s'élance et frappe en l'air, face à sa cible. */
function poseShooter(rig: SuperRig, home: Vec3, ahead: Vector3, t: number, obstacles: readonly Obstacle[]): SuperPose | null {
  const { root, body, poser, build } = rig;
  const weight = during(t, SHOOTER.settle) * (1 - during(t, SHOOTER.recover));
  if (weight === 0) return null;
  const arm = during(t, SHOOTER.arm);
  const whip = clamp((t - SHOOTER.whip[0]) / (SHOOTER.whip[1] - SHOOTER.whip[0])) ** 1.5;
  const follow = during(t, SHOOTER.follow);

  // Un pas en arrière : les jambes trottent avant de s'armer.
  poser.blend('runBack', ((t + 1) * 1.7) % 1, 0.7 * weight * (1 - arm));
  const stand = { L: poser.leg('L').ankle, R: poser.leg('R').ankle };
  const sole = stand.L.y;

  // Les hanches s'ouvrent avec la jambe armée, puis se referment dans la frappe.
  const twist = mix(0.5 * arm, -0.3, whip);
  face(rig, ahead, weight, twist);
  const behind = mix(mix(RUN_UP, STRIKE_FROM, during(t, SHOOTER.rush)), CARRIED_TO, follow);
  const leap = LEAP.height * Math.max(0, 1 - (t / LEAP.seconds) ** 2);
  // Un meuble derrière lui : il prend son élan le long.
  const place = reachPast(home, new Vector3(home.x, leap, home.z).subtractInPlace(ahead.scale(behind)), BODY.girth, obstacles);
  slide(body, root.rotation.y, place.subtract(body.getAbsolutePosition()).scaleInPlace(weight));

  const right = Vector3.Cross(UP, ahead);
  const leg = poser.leg('R');
  const armed = reachPast(leg.hip, leg.hip.add(sum([ahead, -0.6], [UP, -0.1], [right, 0.12])), FOOT_ROOM, obstacles);
  const ball = new Vector3(home.x, SUPER.strikeHeight, home.z);
  const contact = ball.subtract(ahead.scale(build.ankle.back)).subtractInPlace(UP.scale(build.ankle.below));
  const high = leg.hip.add(sum([ahead, 0.72], [UP, 0.2], [right, -0.12]));
  const swing = Vector3.Lerp(armed, contact, whip).subtractInPlace(UP.scale(0.3 * Math.sin(Math.PI * whip)));
  const foot = Vector3.Lerp(swing, high, follow);
  // Genou vers le bas quand le talon touche presque la fesse, vers l'avant pour frapper.
  const knee = Vector3.Lerp(sum([ahead, 0.5], [UP, -1]), sum([ahead, 0.5], [UP, 1]), whip);
  poser.bendLeg('R', Vector3.Lerp(leg.ankle, foot, weight * Math.max(arm, whip)), knee, true);

  const under = poser.leg('L');
  const trail = reachPast(under.hip, under.hip.add(sum([ahead, mix(0.12, -0.36, whip)], [right, -0.06])), FOOT_ROOM, obstacles);
  // En l'air, elle se replie sous lui.
  trail.y = sole + 1.5 * leap;
  poser.bendLeg('L', Vector3.Lerp(under.ankle, trail, weight * arm), ahead, leap > 0.05);

  return {
    weight,
    lean: mix(-1.1 * arm, 0.7, whip),
    nod: mix(0.6 * arm, -0.4, whip),
    arms: {
      L: blendArms(sum([ahead, 0.8], [UP, 0.45], [right, -0.5]), sum([ahead, -0.5], [UP, 0.1], [right, -0.9]), whip),
      R: blendArms(sum([ahead, -0.7], [UP, 0.35], [right, 0.7]), sum([ahead, 0.6], [UP, 0.1], [right, 0.7]), whip),
    },
  };
}

/** Fait face au tireur, mains devant soi, puis se couche sur le côté si elle esquive. */
function poseDodger(rig: SuperRig, incoming: Vector3, moved: Vector3, t: number, passed: number): SuperPose | null {
  const { root, body, poser } = rig;
  const weight = during(t, TARGET.turn) * (1 - during(passed, TARGET.recover));
  if (weight === 0) return null;
  const toward = incoming.scale(-1);
  const right = Vector3.Cross(UP, toward);
  const fear = during(t, TARGET.fear);
  const dodge = smooth(clamp(moved.length() / (0.7 * SUPER.dodge.distance)));
  const side = Math.sign(Vector3.Dot(moved, right)) || 1;
  const away = right.scale(side);

  const sole = { L: poser.leg('L').ankle.y, R: poser.leg('R').ankle.y };
  face(rig, toward, weight);
  body.rotation.z = -side * 0.55 * dodge * weight;
  slide(body, root.rotation.y, UP.scale(-(0.05 * fear + 0.12 * dodge) * weight));
  // Pieds écartés : la jambe côté ballon reste tendue derrière le mouvement.
  const base = root.getAbsolutePosition();
  for (const [leg, lateral] of [['L', -1], ['R', 1]] as const) {
    const trailing = lateral !== side;
    const offset = mix(0.15 * lateral, (trailing ? -0.5 : 0.12) * side, dodge);
    const ankle = base.add(right.scale(offset));
    ankle.y = sole[leg];
    poser.bendLeg(leg, Vector3.Lerp(poser.leg(leg).ankle, ankle, weight * Math.max(0.7 * fear, dodge)), sum([toward, 1], [away, 0.3]));
  }

  const guard = (lateral: number): ArmPose => ({
    upper: sum([toward, 0.7], [UP, -0.5], [right, 0.35 * lateral]),
    lower: sum([toward, 0.45], [UP, 0.9], [right, -0.1 * lateral]),
  });
  const spread = (lateral: number): ArmPose => {
    const wide = sum([right, lateral], [UP, lateral === side ? 0.15 : 0.7], [toward, 0.15]);
    return { upper: wide, lower: wide };
  };
  const arms = (lateral: number) => {
    const [from, to] = [guard(lateral), spread(lateral)];
    return { upper: Vector3.Lerp(from.upper, to.upper, dodge), lower: Vector3.Lerp(from.lower, to.lower, dodge) };
  };
  return {
    weight: weight * Math.max(fear, dodge),
    lean: mix(-0.35, 0.1, dodge),
    nod: 0.1,
    arms: { L: arms(-1), R: arms(1) },
  };
}

/** Pliée en deux sur le ballon et projetée en arrière, elle tombe assise, puis se relève avant le service. */
function poseVictim(rig: SuperRig, incoming: Vector3, t: number, left: number, obstacles: readonly Obstacle[]): SuperPose {
  const { root, body, poser } = rig;
  const toward = incoming.scale(-1);
  const right = Vector3.Cross(UP, toward);
  const weight = smooth(clamp(left / TARGET.riseSeconds));
  const fold = during(t, TARGET.fold);
  const fall = during(t, TARGET.fall);

  const rest = { L: poser.leg('L').ankle, R: poser.leg('R').ankle };
  const standing = Vector3.Center(poser.leg('L').hip, poser.leg('R').hip);
  face(rig, toward, 1);
  body.rotation.y *= weight;
  body.rotation.x = mix(0.4 * fold, -0.45, fall) * weight;
  const hips = Vector3.Center(poser.leg('L').hip, poser.leg('R').hip);
  const axis = root.getAbsolutePosition();
  const behind = axis.subtract(toward.scale(mix(0.2 * fold, 0.32, fall)));
  // Projetée contre un meuble, elle tombe assise devant.
  const seat = reachPast(axis, behind, mix(BODY.girth, SEAT_ROOM, fall), obstacles);
  const base = axis.add(seat).subtractInPlace(behind);
  seat.y = mix(standing.y + 0.06 * fold, SEAT, fall);
  slide(body, root.rotation.y, Vector3.Lerp(standing, seat, weight).subtractInPlace(hips));

  for (const [leg, lateral] of [['L', -1], ['R', 1]] as const) {
    const { hip } = poser.leg(leg);
    // Les jambes traînent devant elle pendant le vol, puis se posent, genoux pliés.
    const flung = hip.add(sum([toward, 0.45], [UP, -0.6], [right, 0.05 * lateral]));
    const seated = base.add(sum([toward, 0.34], [right, 0.2 * lateral]));
    seated.y = rest[leg].y;
    const ankle = Vector3.Lerp(Vector3.Lerp(rest[leg], flung, fold), seated, fall);
    poser.bendLeg(leg, Vector3.Lerp(rest[leg], ankle, weight), sum([toward, 0.4], [UP, 1], [right, 0.25 * lateral]), fold > fall);
  }

  const arms = (lateral: number): ArmPose => {
    const flung = sum([toward, 1], [UP, -0.15], [right, 0.25 * lateral]);
    // Mains au sol, derrière elle.
    const propped = sum([toward, -0.55], [UP, -0.8], [right, 0.45 * lateral]);
    return blendArms(flung, propped, fall);
  };
  return {
    weight: weight * fold,
    lean: mix(1.7, 0.5, fall),
    nod: mix(1, 0.7, fall),
    arms: { L: arms(-1), R: arms(1) },
  };
}

/** Tourne le corps vers `ahead`, avec une torsion en plus vers la droite. */
function face({ root, body }: SuperRig, ahead: Vector3, weight: number, twist = 0): void {
  const inward = facing(root.rotation.y);
  const turn = Math.atan2(inward.z * ahead.x - inward.x * ahead.z, inward.x * ahead.x + inward.z * ahead.z);
  // Un joueur qui vient de tourner sur lui-même a fait un tour complet : ne pas le défaire.
  const current = Math.atan2(Math.sin(body.rotation.y), Math.cos(body.rotation.y));
  body.rotation.y = mix(current, turn + twist, weight);
}

function blendArms(from: Vector3, to: Vector3, t: number): ArmPose {
  const arm = Vector3.Lerp(from, to, t);
  return { upper: arm, lower: arm };
}
