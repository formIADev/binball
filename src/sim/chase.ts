import { integrate } from './ballistics';
import { blockPlayer, bodyAxis, enteredBin, resolveCollisions } from './collisions';
import { BIN, CHASE, DIFFICULTY, TICK_RATE } from './config';
import type { Obstacle } from './field';
import { movePlayer, stanceFor, strain } from './receive';
import type { Ball, Difficulty, Player, Vec3 } from './types';

const LONGEST = 5 * TICK_RATE;
const MARGIN_TICKS = Math.round(CHASE.margin * TICK_RATE);
const READY_TICKS = Math.round(CHASE.ready * TICK_RATE);

/** Délai avant que le joueur se mette à courir. */
export const reactionTicks = (difficulty: Difficulty): number =>
  Math.round(CHASE.reaction * DIFFICULTY[difficulty].reaction * TICK_RATE);

/** Trajet d'un ballon que personne ne touche. */
export interface LoosePath {
  /** Position après chaque tick, jusqu'à ce que le ballon soit perdu. */
  points: Vec3[];
  /** Nombre de ticks avant de toucher le sol pour la première fois. */
  landing: number;
}

/**
 * Prévoit le trajet du ballon, rebonds compris, avec la physique de la partie. Il est perdu au
 * premier contact avec le sol, ou au second si `bounce`. Null s'il finit dans la poubelle.
 */
export function foresee({ p, v }: Ball, obstacles: readonly Obstacle[], bounce: boolean): LoosePath | null {
  const ball: Ball = { p: { ...p }, v: { ...v } };
  const points: Vec3[] = [];
  let landing = 0;
  while (points.length < LONGEST) {
    const before = { ...ball.p };
    integrate(ball);
    if (enteredBin(before, ball.p)) return null;
    const { floor } = resolveCollisions(ball, undefined, obstacles);
    points.push({ ...ball.p });
    if (!floor) continue;
    if (landing || !bounce) return { points, landing: landing || points.length };
    landing = points.length;
  }
  return { points, landing: landing || points.length };
}

/** Joueur le plus proche de l'endroit où le ballon sera perdu. */
export function nearestPlayer(players: readonly Player[], { points }: LoosePath): number {
  const end = points.at(-1)!;
  const gaps = players.map(({ p }) => Math.hypot(p.x - end.x, p.z - end.z));
  return gaps.indexOf(Math.min(...gaps));
}

export interface ChasePlan {
  stance: Vec3;
  /** Durée jusqu'au contact, en ticks. */
  contactTicks: number;
  contactPoint: Vec3;
  /** Éloignement du ballon au contact. Au-delà de 1, il est manqué. */
  strain: number;
}

/**
 * Où et quand un joueur peut reprendre un ballon libre, jambe tendue. De préférence avant que le
 * ballon touche le sol, et le plus tard possible, pour laisser le temps de frapper. S'il
 * n'y arrive nulle part, il tente quand même sa chance, là où il en est le moins loin.
 * `reaction` : ticks avant qu'il se mette à courir.
 */
export function planChase(player: Player, { points, landing }: LoosePath, reaction: number, obstacles: readonly Obstacle[]): ChasePlan {
  const attempts = points.flatMap((ball, i) => {
    const contactTicks = i + 1;
    const falling = contactTicks <= landing ? landing : points.length;
    // Trop près du sol, il serait perdu avant une frappe à peine en retard. Au-dessus de la poubelle, le joueur la heurterait.
    if (falling - contactTicks < MARGIN_TICKS || Math.hypot(ball.x, ball.z) < BIN.topRadius) return [];
    return [attempt(player, ball, contactTicks, reaction, obstacles)];
  });
  if (!attempts.length) {
    const last = Math.max(1, landing - 1);
    return attempt(player, points[last - 1]!, last, reaction, obstacles);
  }
  // Un ballon qui s'éloigne n'est jamais aussi près que maintenant : sans ce délai, le joueur ne courrait même pas.
  const ready = attempts.filter((plan) => plan.contactTicks >= READY_TICKS);
  const playable = ready.filter((plan) => plan.strain <= CHASE.comfort);
  return playable.findLast((plan) => plan.contactTicks <= landing)
    ?? playable.at(-1)
    ?? (ready.length ? ready : attempts).reduce((best, plan) => (plan.strain < best.strain ? plan : best));
}

/** Simule la course du joueur vers un ballon joué à ce moment-là. */
function attempt(player: Player, contactPoint: Vec3, contactTicks: number, reaction: number, obstacles: readonly Obstacle[]): ChasePlan {
  const stance = chaseStance(player, contactPoint);
  const runner: Player = { home: player.home, p: { ...player.p }, v: { ...player.v } };
  for (let i = 0; i < contactTicks; i++) chaseStep(runner, i < reaction ? runner.p : stance, obstacles);
  return { stance, contactTicks, contactPoint, strain: strain(runner.p, 'stretch', contactPoint) };
}

/** Avance d'un tick un joueur qui court après le ballon, sans traverser les meubles. */
export function chaseStep(player: Player, goal: Vec3, obstacles: readonly Obstacle[]): void {
  const { p, v } = player;
  const start = bodyAxis(player);
  movePlayer(player, goal, 1);
  const moved = bodyAxis(player);
  const free = { p: { ...p }, v: { ...v } };
  blockPlayer(player, obstacles);
  // Repoussé de plus que son pas : une passe l'avait déjà amené dans ce meuble, l'en sortir d'un coup se verrait.
  if (Math.hypot(p.x - free.p.x, p.z - free.p.z) > Math.hypot(moved.x - start.x, moved.z - start.z)) {
    Object.assign(p, free.p);
    Object.assign(v, free.v);
  }
}

/** Place à prendre : ni dans la poubelle, ni dans les meubles qui entourent le terrain. */
function chaseStance(player: Player, ball: Vec3): Vec3 {
  const { x, z } = stanceFor(player, 'stretch', ball, ball);
  const distance = Math.hypot(x, z) || 1;
  const furthest = Math.hypot(player.home.x, player.home.z) + CHASE.outward;
  const scale = Math.min(furthest, Math.max(BIN.topRadius, distance)) / distance;
  return { x: x * scale, y: 0, z: z * scale };
}

/** Tick où l'on voit qu'un tir est franchement manqué. */
export const readTickOf = (startTick: number, contactTick: number): number =>
  startTick + Math.round(CHASE.readShare * (contactTick - startTick));
