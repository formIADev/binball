import { BALL, BIN, BODY, ROOM } from './config';
import type { Obstacle } from './field';
import type { Ball, Player, Vec3 } from './types';

export interface Contacts {
  /** Le sol, ou le dessus d'un meuble : dans les deux cas, le ballon est perdu. */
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
export function resolveCollisions(ball: Ball, wallBounce: number = BALL.wallBounce, obstacles: readonly Obstacle[] = []): Contacts {
  const inside = isInsideBin(ball.p);
  const binSpeed = collideBinShell(ball, inside ? BALL.insideBinBounce : BALL.rimBounce);
  collideRoom(ball, wallBounce);
  const landed = obstacles.map((obstacle) => collideObstacle(ball, obstacle, wallBounce)).includes(true);
  return { floor: collideGround(ball, inside) || landed, binSpeed };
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

/** Repousse le ballon hors d'un meuble. Vrai s'il est tombé dessus. */
/** Un joueur projeté ou qui esquive s'arrête contre les meubles et les murs. */
export function blockPlayer(player: Player, obstacles: readonly Obstacle[]): void {
  const { p, v } = player;
  for (const { min, max } of obstacles) {
    const body = bodyAxis(player);
    const exits = [
      { axis: 'x', to: min.x - BODY.radius },
      { axis: 'x', to: max.x + BODY.radius },
      { axis: 'z', to: min.z - BODY.radius },
      { axis: 'z', to: max.z + BODY.radius },
    ] as const;
    const inside = body.x > exits[0].to && body.x < exits[1].to && body.z > exits[2].to && body.z < exits[3].to;
    if (!inside) continue;
    const depth = ({ axis, to }: (typeof exits)[number]) => Math.abs(body[axis] - to);
    const exit = exits.reduce((best, next) => (depth(next) < depth(best) ? next : best));
    p[exit.axis] += exit.to - body[exit.axis];
    v[exit.axis] = 0;
  }
}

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
