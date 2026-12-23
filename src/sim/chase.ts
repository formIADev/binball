import { integrate } from './ballistics';
import { blockPlayer, bodyAxis, enteredBin, resolveCollisions } from './collisions';
import { BALL, BIN, CHASE, DIFFICULTY, TICK_RATE } from './config';
import type { Obstacle } from './field';
import { flatDistance } from './math';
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
    const { floor } = resolveCollisions(ball, BALL.wallBounce, obstacles);
    points.push({ ...ball.p });
    if (!floor) continue;
    if (landing || !bounce) break;
    landing = points.length;
  }
  return { points, landing: landing || points.length };
}

/** Joueur le plus proche de l'endroit où le ballon sera perdu. */
export function nearestPlayer(players: readonly Player[], { points }: LoosePath): number {
  const end = points.at(-1)!;
  const gaps = players.map(({ p }) => flatDistance(p, end));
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
  const planAt = (contactTicks: number) => attempt(player, points[contactTicks - 1]!, contactTicks, reaction, obstacles);
  const moments = points.map((_, i) => i + 1).filter((contactTicks) => {
    const ball = points[contactTicks - 1]!;
    const falling = contactTicks <= landing ? landing : points.length;
    // Trop près du sol, il serait perdu avant une frappe à peine en retard. Au-dessus de la poubelle, le joueur la heurterait.
    return falling - contactTicks >= MARGIN_TICKS && Math.hypot(ball.x, ball.z) >= BIN.topRadius;
  });
  if (!moments.length) return planAt(Math.max(1, landing - 1));

  // Un ballon qui s'éloigne n'est jamais aussi près que maintenant : sans ce délai, le joueur ne courrait même pas.
  const ready = moments.filter((contactTicks) => contactTicks >= READY_TICKS);
  // Simuler une course coûte cher : du moment préféré au moins bon, on s'arrête au premier qui convient.
  const tried: ChasePlan[] = [];
  const beforeFloor = ready.filter((contactTicks) => contactTicks <= landing);
  const afterBounce = ready.slice(beforeFloor.length);
  for (const contactTicks of [...beforeFloor.reverse(), ...afterBounce.reverse()]) {
    const plan = planAt(contactTicks);
    if (plan.strain <= CHASE.comfort) return plan;
    tried.push(plan);
  }
  const attempts = tried.length ? tried.sort((a, b) => a.contactTicks - b.contactTicks) : moments.map(planAt);
  return attempts.reduce((best, plan) => (plan.strain < best.strain ? plan : best));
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
  if (flatDistance(p, free.p) > flatDistance(moved, start)) {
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
