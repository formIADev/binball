import { ticksToHeight, positionAfter } from './ballistics';
import { blockPlayer, slideTo } from './collisions';
import { BALL, BODY, COMFORT, DT, PLAY, TOUCHES } from './config';
import type { Obstacle, Place } from './field';
import { awayFromBin, flatDistance } from './math';
import type { Ball, Player, SpecialTouch, Touch, Vec3 } from './types';

/** Position au sol dans le repère d'un joueur, qui fait face à la poubelle. */
export interface Offset {
  /** Vers sa droite. */
  side: number;
  /** Vers la poubelle. */
  front: number;
}

/** Décompose le déplacement (dx, dz) dans le repère du joueur placé en `spot`. */
export function toPlayerFrame(spot: Vec3, dx: number, dz: number): Offset {
  const distance = Math.hypot(spot.x, spot.z) || 1;
  return {
    side: (dz * spot.x - dx * spot.z) / distance,
    front: -(dx * spot.x + dz * spot.z) / distance,
  };
}

/** Éloignement du ballon par rapport à ce que ce geste peut atteindre : 1 est la limite. */
export function strain(spot: Vec3, touch: Touch, ball: Vec3): number {
  const { height, front, reach } = TOUCHES[touch];
  const offset = toPlayerFrame(spot, ball.x - spot.x, ball.z - spot.z);
  return Math.hypot(offset.side, offset.front - front, ball.y - height) / reach;
}

/**
 * Avance un joueur d'un tick vers `goal`, avec de l'élan : il accélère, puis freine pour
 * s'arrêter dessus. `hurry` va de 0, sa course normale, à 1, un sprint. Rien ne l'arrête :
 * dans une partie, c'est `walkPlayer` qui déplace les joueurs.
 */
export function movePlayer({ p, v }: Player, goal: Vec3, hurry = 0): void {
  const dx = goal.x - p.x;
  const dz = goal.z - p.z;
  const distance = Math.hypot(dx, dz);
  const { front } = toPlayerFrame(p, dx, dz);
  const backward = distance > 0 ? Math.max(0, -front / distance) : 0;
  const { sprint } = PLAY;
  const top = (PLAY.runSpeed + (PLAY.backSpeed - PLAY.runSpeed) * backward) * (1 + (sprint.speed - 1) * hurry);
  const acceleration = PLAY.acceleration * (1 + (sprint.acceleration - 1) * hurry);
  const speed = Math.min(top, Math.sqrt(2 * acceleration * distance), distance / DT);
  const ratio = distance > 0 ? speed / distance : 0;

  const changeX = dx * ratio - v.x;
  const changeZ = dz * ratio - v.z;
  const limit = Math.min(1, (acceleration * DT) / (Math.hypot(changeX, changeZ) || 1));
  v.x += changeX * limit;
  v.z += changeZ * limit;
  p.x += v.x * DT;
  p.z += v.z * DT;
}

/** Le même pas, sans traverser les meubles ni les murs. */
export function walkPlayer(player: Player, goal: Vec3, hurry: number, obstacles: readonly Obstacle[]): void {
  movePlayer(player, goal, hurry);
  blockPlayer(player, obstacles);
}

export interface ReceptionPlan {
  touch: Touch;
  stance: Vec3;
  /** Durées depuis la frappe de la passe, en ticks. */
  readTicks: number;
  contactTicks: number;
  contactPoint: Vec3;
  /** Éloignement du ballon au contact. Au-delà de 1, la passe est manquée. */
  strain: number;
}

const SPECIAL_TOUCHES: ReadonlySet<string> = new Set<SpecialTouch>(['head', 'knee', 'heel', 'kiss', 'scorpion']);

/** Vrai même pour un geste retiré de `SPECIALS.touches` : une tête reprise en retard peut se finir du genou. */
export const isSpecial = (touch: string): touch is SpecialTouch => SPECIAL_TOUCHES.has(touch);

/** Où envoyer le ballon pour qu'un joueur placé en `spot` le reçoive avec ce geste. */
export function aimFor(touch: Touch, spot: Vec3): Vec3 {
  const { front, height } = TOUCHES[touch];
  return awayFromBin(spot, -front, height);
}

/**
 * Point de chute d'une passe qui visait `spot`. Même trop courte ou mal frappée, elle tombe là où
 * le receveur peut aller depuis sa place, et où ni son corps ni le ballon ne sont dans un meuble.
 */
export function playableSpot({ home }: Player, spot: Place, obstacles: readonly Obstacle[]): Place {
  const ball = slideTo(home, spot, BALL.radius, obstacles);
  const body = slideTo(awayFromBin(home, BODY.offset), awayFromBin(ball, BODY.offset), BODY.girth, obstacles);
  return awayFromBin(body, -BODY.offset);
}

/**
 * Choisit comment jouer le ballon qui vient d'être frappé. Le receveur joue du pied s'il
 * a le temps de se placer, sinon avec le geste qui atteint le mieux le ballon. Si aucun
 * n'y arrive, il tente quand même sa chance, et la passe sera manquée. `aim` est le point
 * visé par la passe, avant dispersion, et `hurry` son allure pour y aller.
 */
export function planReception(player: Player, ball: Ball, aim: Vec3, hurry: number, obstacles: readonly Obstacle[]): ReceptionPlan {
  const foot = planTouch('foot', player, ball, aim, hurry, obstacles);
  if (foot.strain <= 1) return foot;
  const stretch = planTouch('stretch', player, ball, aim, hurry, obstacles);
  const thigh = planTouch('thigh', player, ball, aim, hurry, obstacles);
  return thigh.strain < stretch.strain ? thigh : stretch;
}

/** Temps que met le receveur à comprendre où tombe le ballon qui vient d'être frappé. */
function readingTicks(ball: Ball, hurry: number): number {
  const readShare = PLAY.readShare + (PLAY.sprint.readShare - PLAY.readShare) * hurry;
  return Math.round(readShare * ticksToHeight(ball, PLAY.kickHeight));
}

/** Ce que donnerait la réception avec ce geste, en simulant la course du receveur. */
export function planTouch(
  touch: Touch,
  player: Player,
  ball: Ball,
  aim: Vec3,
  hurry: number,
  obstacles: readonly Obstacle[],
  readTicks: number = readingTicks(ball, hurry),
): ReceptionPlan {
  const contactTicks = ticksToHeight(ball, TOUCHES[touch].height);
  const contactPoint = positionAfter(ball, contactTicks);
  const stance = stanceFor(player, touch, contactPoint, aim);
  const runner: Player = { home: player.home, p: { ...player.p }, v: { ...player.v } };
  for (let i = 0; i < contactTicks; i++) walkPlayer(runner, i < readTicks ? player.home : stance, hurry, obstacles);
  return { touch, stance, readTicks, contactTicks, contactPoint, strain: strain(runner.p, touch, contactPoint) };
}

/** Place à prendre pour ce geste : au plus près, sans trop s'éloigner de `aim`, le point visé par la passe. */
export function stanceFor({ p }: Player, touch: Touch, ball: Vec3, aim: Vec3): Vec3 {
  const { front, reach } = TOUCHES[touch];
  const ideal = awayFromBin(ball, front);
  const gap = flatDistance(p, ideal);
  const slack = Math.min(1, (COMFORT * reach) / (gap || 1));
  const dx = ideal.x + (p.x - ideal.x) * slack - aim.x;
  const dz = ideal.z + (p.z - ideal.z) * slack - aim.z;
  const scale = Math.min(1, PLAY.stepRadius / (Math.hypot(dx, dz) || 1));
  return { x: aim.x + dx * scale, y: 0, z: aim.z + dz * scale };
}
