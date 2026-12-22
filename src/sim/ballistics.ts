import { DT, GRAVITY } from './config';
import type { Ball, Vec3 } from './types';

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
