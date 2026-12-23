import type { Place } from './field';
import type { Vec3 } from './types';

export const clamp = (t: number): number => Math.min(1, Math.max(0, t));

/** Adoucit aux deux bouts un avancement de 0 à 1. */
export const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Distance au sol, sans tenir compte de la hauteur. */
export const flatDistance = (a: Place, b: Place): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Éloigne un point de la poubelle de `distance` mètres au sol, ou l'en rapproche si c'est négatif. */
export function awayFromBin({ x, z }: Place, distance: number, y = 0): Vec3 {
  const scale = 1 + distance / (Math.hypot(x, z) || 1);
  return { x: x * scale, y, z: z * scale };
}
