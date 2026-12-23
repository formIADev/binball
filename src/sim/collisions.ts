import { BALL, BIN, BODY, ROOM } from './config';
import type { Obstacle, Place } from './field';
import { awayFromBin, clamp, flatDistance } from './math';
import type { Ball, Player, Vec3 } from './types';

export interface Contacts {
  /** Le sol, ou le dessus d'un meuble, qui compte comme lui. */
  floor: boolean;
  /** Vitesse d'impact sur la poubelle, 0 sans contact. */
  binSpeed: number;
  /** De même sur le plafond. */
  ceilingSpeed: number;
}

/** Rayon de la paroi à la hauteur `y`. */
function binRadiusAt(y: number): number {
  const t = clamp(y / BIN.height);
  return BIN.bottomRadius + (BIN.topRadius - BIN.bottomRadius) * t;
}

function isInsideBin(p: Vec3): boolean {
  return p.y < BIN.height && Math.hypot(p.x, p.z) < binRadiusAt(p.y);
}

/** Vrai si le ballon vient de traverser le plan du rebord en descendant, dans l'ouverture. */
export function enteredBin(before: Vec3, after: Vec3): boolean {
  if (before.y <= BIN.height || after.y > BIN.height) return false;
  const t = (before.y - BIN.height) / (before.y - after.y);
  const x = before.x + (after.x - before.x) * t;
  const z = before.z + (after.z - before.z) * t;
  return Math.hypot(x, z) < BIN.topRadius;
}

/** Replace le ballon hors des obstacles et le fait rebondir. */
export function resolveCollisions(ball: Ball, wallBounce: number, obstacles: readonly Obstacle[]): Contacts {
  const inside = isInsideBin(ball.p);
  const binSpeed = collideBinShell(ball, inside ? BALL.insideBinBounce : BALL.rimBounce);
  const ceilingSpeed = collideRoom(ball, wallBounce);
  const landed = obstacles.map((obstacle) => collideObstacle(ball, obstacle, wallBounce)).includes(true);
  return { floor: collideGround(ball, inside) || landed, binSpeed, ceilingSpeed };
}

/** Axe du corps, au sol : il se tient en retrait de son point de frappe. */
export const bodyAxis = ({ p }: Pick<Player, 'p'>): Vec3 => awayFromBin(p, BODY.offset);

/**
 * Le ballon bute contre un joueur, assimilé à un cylindre. Seule la vitesse change : un
 * ballon attendu sur la cuisse peut déjà être dans le cylindre, le déplacer se verrait.
 */
export function collideBody({ p, v }: Ball, player: Player): void {
  if (p.y > BODY.height) return;
  const axis = bodyAxis(player);
  const dx = p.x - axis.x;
  const dz = p.z - axis.z;
  const distance = Math.hypot(dx, dz);
  if (distance === 0 || distance > BODY.radius + BALL.radius) return;
  const approach = -(v.x * dx + v.z * dz) / distance;
  if (approach <= 0) return;
  v.x += (dx / distance) * approach * (1 + BODY.bounce);
  v.z += (dz / distance) * approach * (1 + BODY.bounce);
}

function collideGround(ball: Ball, inside: boolean): boolean {
  const { p, v } = ball;
  const ground = (inside ? BIN.baseHeight : 0) + BALL.radius;
  if (p.y > ground) return false;
  p.y = ground;
  if (v.y < 0) {
    v.y *= -(inside ? BALL.insideBinBounce : BALL.floorBounce);
    v.x *= BALL.floorGrip;
    v.z *= BALL.floorGrip;
  }
  return !inside;
}

/**
 * Écarte un point du sol des meubles et des murs, à `radius` au moins. Il ressort par le côté le plus proche.
 * Renvoie `point` lui-même s'il est déjà libre.
 */
export function clearOf(point: Place, radius: number, obstacles: readonly Obstacle[]): Place {
  let { x, z } = point;
  let touched = false;
  for (const { min, max } of obstacles) {
    if (x <= min.x - radius || x >= max.x + radius || z <= min.z - radius || z >= max.z + radius) continue;
    const dx = x - Math.min(max.x, Math.max(min.x, x));
    const dz = z - Math.min(max.z, Math.max(min.z, z));
    const gap = Math.hypot(dx, dz);
    if (gap >= radius) continue;
    touched = true;
    if (gap > 0) {
      x += dx * (radius / gap - 1);
      z += dz * (radius / gap - 1);
      continue;
    }
    const exits = [min.x - radius - x, max.x + radius - x, min.z - radius - z, max.z + radius - z];
    const nearest = exits.reduce((best, exit) => (Math.abs(exit) < Math.abs(best) ? exit : best));
    if (exits.indexOf(nearest) < 2) x += nearest;
    else z += nearest;
  }
  return touched ? { x, z } : point;
}

/** Bien plus court que l'épaisseur d'un meuble : aucun pas ne passe de l'autre côté. */
const SLIDE_STEP = 0.05;

/** Va de `from` vers `to` en glissant le long des meubles et des murs, sans jamais les traverser. */
export function slideTo(from: Place, to: Place, radius: number, obstacles: readonly Obstacle[]): Place {
  const steps = Math.ceil(flatDistance(from, to) / SLIDE_STEP);
  let at = from;
  for (let i = 0; i < steps; i++) at = clearOf({ x: at.x + (to.x - from.x) / steps, z: at.z + (to.z - from.z) / steps }, radius, obstacles);
  return at;
}

/** Un joueur s'arrête contre les meubles et les murs, ou glisse le long. */
export function blockPlayer({ p, v }: Player, obstacles: readonly Obstacle[]): void {
  // À l'arrêt, il n'a pas pu en approcher un. C'est le cas le plus fréquent, et les prévisions simulent beaucoup de pas.
  if (v.x === 0 && v.z === 0) return;
  const body = bodyAxis({ p });
  const free = clearOf(body, BODY.girth, obstacles);
  if (free === body) return;
  const { x, z } = awayFromBin(free, -BODY.offset);
  const push = flatDistance({ x, z }, p);
  // Déjà tout contre : l'écart n'est qu'un arrondi.
  if (push === 0) return;
  const normal = { x: (x - p.x) / push, z: (z - p.z) / push };
  const approach = Math.min(0, v.x * normal.x + v.z * normal.z);
  v.x -= normal.x * approach;
  v.z -= normal.z * approach;
  p.x = x;
  p.z = z;
}

/** Repousse le ballon hors d'un meuble. Vrai s'il est tombé dessus. */
function collideObstacle({ p, v }: Ball, { min, max }: Obstacle, wallBounce: number): boolean {
  const axes = ['x', 'y', 'z'] as const;
  const near = { x: 0, y: 0, z: 0 };
  for (const axis of axes) near[axis] = Math.min(max[axis], Math.max(min[axis], p[axis]));
  const n = { x: p.x - near.x, y: p.y - near.y, z: p.z - near.z };
  let depth = BALL.radius - Math.hypot(n.x, n.y, n.z);
  if (depth <= 0) return false;
  if (depth < BALL.radius) {
    for (const axis of axes) n[axis] /= BALL.radius - depth;
  } else {
    // Centre déjà à l'intérieur : il ressort par la face la plus proche, jamais par le dessous.
    const faces = [
      ['x', -1, p.x - min.x], ['x', 1, max.x - p.x],
      ['z', -1, p.z - min.z], ['z', 1, max.z - p.z],
      ['y', 1, max.y - p.y],
    ] as const;
    const [axis, side, gap] = faces.reduce((best, face) => (face[2] < best[2] ? face : best));
    n[axis] = side;
    depth = BALL.radius + gap;
  }
  const approach = -(v.x * n.x + v.y * n.y + v.z * n.z);
  const onTop = n.y > 0.7;
  const bounce = onTop ? BALL.floorBounce : wallBounce;
  for (const axis of axes) {
    p[axis] += n[axis] * depth;
    if (approach > 0) v[axis] += n[axis] * approach * (1 + bounce);
  }
  return onTop;
}

/** Les murs et le plafond. Renvoie la vitesse d'impact sur ce dernier. */
function collideRoom({ p, v }: Ball, wallBounce: number): number {
  const top = ROOM.height - BALL.radius;
  let ceilingSpeed = 0;
  if (p.y > top) {
    ceilingSpeed = Math.abs(v.y);
    p.y = top;
    v.y = -ceilingSpeed * wallBounce;
  }
  for (const [axis, half] of [['x', ROOM.halfX], ['z', ROOM.halfZ]] as const) {
    const limit = half - BALL.radius;
    if (Math.abs(p[axis]) <= limit) continue;
    const side = Math.sign(p[axis]);
    p[axis] = side * limit;
    v[axis] = -side * Math.abs(v[axis]) * wallBounce;
  }
  return ceilingSpeed;
}

/**
 * La poubelle est un tronc de cône fin. Par symétrie, on cherche le point le plus
 * proche dans le plan (distance à l'axe, hauteur) ; quand c'est l'extrémité haute,
 * le contact se fait sur le rebord.
 */
function collideBinShell({ p, v }: Ball, bounce: number): number {
  const rho = Math.hypot(p.x, p.z);
  const dirX = rho > 0 ? p.x / rho : 1;
  const dirZ = rho > 0 ? p.z / rho : 0;

  const slope = BIN.topRadius - BIN.bottomRadius;
  const along =
    ((rho - BIN.bottomRadius) * slope + p.y * BIN.height) / (slope * slope + BIN.height * BIN.height);
  const t = clamp(along);
  const gapRho = rho - (BIN.bottomRadius + slope * t);
  const gapY = p.y - BIN.height * t;
  const gap = Math.hypot(gapRho, gapY);
  if (gap >= BALL.radius || gap === 0) return 0;

  const nRho = gapRho / gap;
  const n: Vec3 = { x: nRho * dirX, y: gapY / gap, z: nRho * dirZ };
  const push = BALL.radius - gap;
  p.x += n.x * push;
  p.y += n.y * push;
  p.z += n.z * push;

  const approach = -(v.x * n.x + v.y * n.y + v.z * n.z);
  if (approach <= 0) return 0;
  const impulse = (1 + bounce) * approach;
  v.x += n.x * impulse;
  v.y += n.y * impulse;
  v.z += n.z * impulse;
  return approach;
}
