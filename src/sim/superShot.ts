import { solveLaunch } from './ballistics';
import { bodyAxis } from './collisions';
import { BALL, BODY, DT, PLAY, SUPER, TICK_RATE } from './config';
import { nextRandom } from './rng';
import { playerAt } from './roster';
import type { GameEvent, GameState, Player, SuperShot, Touch, Vec3 } from './types';

const FLIGHT_TICKS = Math.round(SUPER.flightSeconds * TICK_RATE);
const DIG_TICKS = Math.round(SUPER.digSeconds * TICK_RATE);
const LEAP_TICKS = Math.round(SUPER.dodge.lead * TICK_RATE);
/** Distance du centre du ballon à l'axe du corps quand ils se touchent. */
const TOUCHING = BODY.radius + BALL.radius;
/** De quoi parcourir la distance d'esquive en freinant jusqu'à l'arrêt. */
const DODGE_SPEED = Math.sqrt(2 * PLAY.acceleration * PLAY.sprint.acceleration * SUPER.dodge.distance);

/**
 * Le joueur actif se lève le ballon au-dessus de sa place, et court l'y frapper : un super-tir
 * part donc toujours du même endroit, même si une passe trop courte l'en a éloigné.
 */
export function chargeSuper(state: GameState, target: number, touch: Touch, events: GameEvent[]): void {
  const { active, ball, tick } = state;
  const { home } = playerAt(state, active);
  const strikePoint: Vec3 = { x: home.x, y: SUPER.strikeHeight, z: home.z };
  const { velocity, ticks } = solveLaunch(ball.p, strikePoint, Math.max(SUPER.apex, ball.p.y + SUPER.minRise));
  ball.v = velocity;
  state.superShot = {
    shooter: active,
    target,
    strikeTick: tick + ticks,
    impactTick: tick + ticks + FLIGHT_TICKS,
    direction: { x: 0, y: 0, z: 0 },
    stance: { ...playerAt(state, target).home },
    dodge: drawDodge(state),
    stage: 'charge',
  };
  // C'est la cible qui engagera ensuite.
  state.active = target;
  state.phase = 'super';
  state.flight = null;
  state.buffered = null;
  events.push({ type: 'superCharge', playerId: active, target, touch });
}

function drawDodge(state: GameState): SuperShot['dodge'] {
  const draw = nextRandom(state) / SUPER.dodge.share;
  return draw < 1 ? (draw < 0.5 ? -1 : 1) : null;
}

/** La frappe, l'esquive, puis l'arrivée du ballon sur la cible. */
export function advanceSuper(state: GameState, events: GameEvent[]): void {
  const shot = state.superShot;
  if (!shot) return;
  if (state.tick === shot.strikeTick) {
    strike(state, shot);
    events.push({ type: 'superStrike', playerId: shot.shooter, target: shot.target });
  }
  if (shot.dodge && state.tick === shot.impactTick - LEAP_TICKS) {
    leap(playerAt(state, shot.target), shot, shot.dodge);
  }
  if (state.tick === shot.impactTick) {
    const outcome = shot.dodge ? 'dodged' : 'hit';
    shot.stage = outcome;
    if (outcome === 'hit') push(playerAt(state, shot.target).v, shot.direction, SUPER.knockSpeed);
    events.push({ type: 'superImpact', playerId: shot.target, outcome });
  }
  if (shot.stage === 'hit' && state.tick === shot.impactTick + DIG_TICKS) push(state.ball.v, shot.direction, -SUPER.dropSpeed);
}

/** Vise le ventre de la cible, là où elle se trouve. */
function strike(state: GameState, shot: SuperShot): void {
  const { ball } = state;
  const target = playerAt(state, shot.target);
  const body = bodyAxis(target);
  const dx = body.x - ball.p.x;
  const dz = body.z - ball.p.z;
  const distance = Math.hypot(dx, dz);
  const seconds = FLIGHT_TICKS * DT;
  shot.direction = { x: dx / distance, y: 0, z: dz / distance };
  push(ball.v, shot.direction, (distance - TOUCHING) / seconds);
  ball.v.y = (SUPER.impactHeight - ball.p.y) / seconds;
  shot.stance = { ...target.p };
  shot.stage = 'flight';
}

/** Bondit de côté, en travers du trajet du ballon. */
function leap(target: Player, shot: SuperShot, side: -1 | 1): void {
  const { direction, stance } = shot;
  const aside: Vec3 = { x: side * direction.z, y: 0, z: -side * direction.x };
  shot.stance = {
    x: stance.x + aside.x * SUPER.dodge.distance,
    y: 0,
    z: stance.z + aside.z * SUPER.dodge.distance,
  };
  push(target.v, aside, DODGE_SPEED);
}

/**
 * Déplace le ballon d'un tick quand il échappe à la pesanteur : lancé vers la cible, il file
 * tout droit ; enfoncé dans son ventre, il recule avec elle. Faux s'il vole librement.
 */
export function moveSuperBall({ ball, players, superShot: shot, tick }: GameState): boolean {
  if (!shot || tick < shot.strikeTick) return false;
  if (tick < shot.impactTick) {
    for (const axis of ['x', 'y', 'z'] as const) ball.p[axis] += ball.v[axis] * DT;
    return true;
  }
  if (shot.stage !== 'hit' || tick >= shot.impactTick + DIG_TICKS) return false;
  const target = playerAt({ players }, shot.target);
  const body = bodyAxis(target);
  ball.p.x = body.x - shot.direction.x * TOUCHING;
  ball.p.z = body.z - shot.direction.z * TOUCHING;
  ball.v = { ...target.v };
  return true;
}

/** Donne à `velocity` cette vitesse au sol, et rien en hauteur. */
function push(velocity: Vec3, direction: Vec3, speed: number): void {
  velocity.x = direction.x * speed;
  velocity.y = 0;
  velocity.z = direction.z * speed;
}
