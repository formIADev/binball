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
