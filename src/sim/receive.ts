import { ticksToHeight, positionAfter } from './ballistics';
import { COMFORT, DT, PLAY, TOUCHES } from './config';
import type { Ball, Player, Touch, Vec3 } from './types';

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

/** Avance un joueur d'un tick vers `goal`, avec de l'élan : il accélère, puis freine pour s'arrêter dessus. */
export function movePlayer({ p, v }: Player, goal: Vec3): void {
  const dx = goal.x - p.x;
  const dz = goal.z - p.z;
  const distance = Math.hypot(dx, dz);
  const { front } = toPlayerFrame(p, dx, dz);
  const backward = distance > 0 ? Math.max(0, -front / distance) : 0;
  const top = PLAY.runSpeed + (PLAY.backSpeed - PLAY.runSpeed) * backward;
  const speed = Math.min(top, Math.sqrt(2 * PLAY.acceleration * distance), distance / DT);
  const ratio = distance > 0 ? speed / distance : 0;

  const changeX = dx * ratio - v.x;
  const changeZ = dz * ratio - v.z;
  const limit = Math.min(1, (PLAY.acceleration * DT) / (Math.hypot(changeX, changeZ) || 1));
  v.x += changeX * limit;
  v.z += changeZ * limit;
  p.x += v.x * DT;
  p.z += v.z * DT;
}

export interface ReceptionPlan {
  touch: Touch;
  stance: Vec3;
  /** Durées depuis la frappe de la passe, en ticks. */
  readTicks: number;
  contactTicks: number;
  contactPoint: Vec3;
}

/**
 * Choisit comment jouer le ballon qui vient d'être frappé. Le receveur joue du pied s'il
 * a le temps de se placer, sinon avec le geste qui atteint le mieux le ballon. Si aucun
 * n'y arrive, il tente quand même sa chance, et la passe sera manquée.
 */
export function planReception(player: Player, ball: Ball): ReceptionPlan {
  const readTicks = Math.round(PLAY.readShare * ticksToHeight(ball, PLAY.kickHeight));
  const attempt = (touch: Touch) => {
    const contactTicks = ticksToHeight(ball, TOUCHES[touch].height);
    const contactPoint = positionAfter(ball, contactTicks);
    const stance = stanceFor(player, touch, contactPoint);
    const runner: Player = { home: player.home, p: { ...player.p }, v: { ...player.v } };
    for (let i = 0; i < contactTicks; i++) movePlayer(runner, i < readTicks ? player.home : stance);
    return { touch, stance, readTicks, contactTicks, contactPoint, strain: strain(runner.p, touch, contactPoint) };
  };

  const foot = attempt('foot');
  if (foot.strain <= 1) return foot;
  const [stretch, thigh] = [attempt('stretch'), attempt('thigh')];
  return thigh.strain < stretch.strain ? thigh : stretch;
}

/** Place à prendre pour ce geste : au plus près, sans trop s'éloigner de la sienne. */
function stanceFor({ home, p }: Player, touch: Touch, ball: Vec3): Vec3 {
  const { front, reach } = TOUCHES[touch];
  const distance = Math.hypot(ball.x, ball.z) || 1;
  const ideal = { x: ball.x * (1 + front / distance), z: ball.z * (1 + front / distance) };
  const gap = Math.hypot(p.x - ideal.x, p.z - ideal.z);
  const slack = Math.min(1, (COMFORT * reach) / (gap || 1));
  const dx = ideal.x + (p.x - ideal.x) * slack - home.x;
  const dz = ideal.z + (p.z - ideal.z) * slack - home.z;
  const scale = Math.min(1, PLAY.stepRadius / (Math.hypot(dx, dz) || 1));
  return { x: home.x + dx * scale, y: 0, z: home.z + dz * scale };
}
