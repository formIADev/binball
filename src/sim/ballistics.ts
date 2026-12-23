import { DT, GRAVITY, PASS_POWER, PASSES, PLAY } from './config';
import { flatDistance } from './math';
import type { Ball, PassStyle, Vec3 } from './types';

/**
 * Vitesse initiale pour aller de `from` à `to` en culminant vers `apex`.
 * La durée est arrondie à un nombre entier de ticks : le ballon est exactement
 * sur `to` au dernier, et le timing se juge sur ce tick.
 */
export function solveLaunch(from: Vec3, to: Vec3, apex: number): { velocity: Vec3; ticks: number } {
  const rise = Math.sqrt((2 * Math.max(0, apex - from.y)) / GRAVITY);
  const fall = Math.sqrt((2 * Math.max(0, apex - to.y)) / GRAVITY);
  const ticks = Math.max(1, Math.round((rise + fall) / DT));
  const time = ticks * DT;
  return {
    ticks,
    velocity: {
      x: (to.x - from.x) / time,
      y: (to.y - from.y) / time + (GRAVITY * time) / 2,
      z: (to.z - from.z) / time,
    },
  };
}

/** Ce qui manque à une passe pour arriver sur le receveur : 1 pour une simple tape, 0 si elle est assez dosée. */
export const passLack = (power: number): number => Math.max(0, 1 - power / PASS_POWER.enough);

/** Ce qu'elle a de trop : 0 jusqu'au bon dosage, 1 à pleine puissance. */
export const passExcess = (power: number): number => Math.max(0, (power - PASS_POWER.enough) / (1 - PASS_POWER.enough));

/**
 * Sommet d'une passe frappée à la hauteur `from` : trop puissante, elle devient tendue. Frappée
 * plus haut que du pied, elle monte d'autant plus, pour voler aussi longtemps : le receveur
 * garde le même temps pour jouer.
 */
export function passApex(from: number, style: PassStyle, power: number): number {
  const { apex, strongApex } = PASSES[style];
  const usual = apex + (strongApex - apex) * passExcess(power);
  const extra = Math.max(0, from - PLAY.kickHeight);
  // De √(sommet - from) + √(sommet - kickHeight) = 2·√(usual - kickHeight).
  const rise = Math.sqrt(usual - PLAY.kickHeight);
  return Math.min(PLAY.maxApex, PLAY.kickHeight + (rise + extra / (4 * rise)) ** 2);
}

/** Point visé par une passe de `from` vers la place `home` : trop faible, elle tombe avant. */
export function passAim(from: Vec3, home: Vec3, style: PassStyle, power: number): Vec3 {
  const distance = flatDistance(from, home) || 1;
  const share = Math.min(PASS_POWER.maxShortShare, (PASSES[style].short * passLack(power)) / distance);
  return { x: home.x + (from.x - home.x) * share, y: PLAY.kickHeight, z: home.z + (from.z - home.z) * share };
}

/** Intégration exacte sous gravité constante, donc sans dérive par rapport à `solveLaunch`. */
export function integrate(ball: Ball): void {
  ball.p.x += ball.v.x * DT;
  ball.p.y += ball.v.y * DT - (GRAVITY * DT * DT) / 2;
  ball.p.z += ball.v.z * DT;
  ball.v.y -= GRAVITY * DT;
}

/** Nombre de ticks avant que le ballon redescende à la hauteur `y`. */
export function ticksToHeight({ p, v }: Ball, y: number): number {
  const time = (v.y + Math.sqrt(Math.max(0, v.y * v.y + 2 * GRAVITY * (p.y - y)))) / GRAVITY;
  return Math.max(1, Math.round(time / DT));
}

/** Position du ballon en vol libre après `ticks`. */
export function positionAfter({ p, v }: Ball, ticks: number): Vec3 {
  const time = ticks * DT;
  return { x: p.x + v.x * time, y: p.y + v.y * time - (GRAVITY * time * time) / 2, z: p.z + v.z * time };
}
