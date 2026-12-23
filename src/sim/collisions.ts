import { BALL, BIN, BODY, ROOM } from './config';
import type { Ball, Player, Vec3 } from './types';

export interface Contacts {
  floor: boolean;
  /** Vitesse d'impact sur la poubelle, 0 sans contact. */
  binSpeed: number;
}

/** Rayon de la paroi à la hauteur `y`. */
function binRadiusAt(y: number): number {
  const t = Math.min(1, Math.max(0, y / BIN.height));
  return BIN.bottomRadius + (BIN.topRadius - BIN.bottomRadius) * t;
}

export function isInsideBin(p: Vec3): boolean {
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
export function resolveCollisions(ball: Ball, wallBounce: number = BALL.wallBounce): Contacts {
  const inside = isInsideBin(ball.p);
  const binSpeed = collideBinShell(ball, inside ? BALL.insideBinBounce : BALL.rimBounce);
  collideRoom(ball, wallBounce);
  return { floor: collideGround(ball, inside), binSpeed };
}

/** Axe du corps, au sol : il se tient en retrait de son point de frappe. */
export function bodyAxis({ p }: Player): Vec3 {
  const scale = 1 + BODY.offset / (Math.hypot(p.x, p.z) || 1);
  return { x: p.x * scale, y: 0, z: p.z * scale };
}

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

function collideRoom({ p, v }: Ball, wallBounce: number): void {
  const top = ROOM.height - BALL.radius;
  if (p.y > top) {
    p.y = top;
    v.y = -Math.abs(v.y) * wallBounce;
  }
  for (const [axis, half] of [['x', ROOM.halfX], ['z', ROOM.halfZ]] as const) {
    const limit = half - BALL.radius;
    if (Math.abs(p[axis]) <= limit) continue;
    const side = Math.sign(p[axis]);
    p[axis] = side * limit;
    v[axis] = -side * Math.abs(v[axis]) * wallBounce;
  }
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
  const t = Math.min(1, Math.max(0, along));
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
