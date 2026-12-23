import { PLAY } from './config';
import type { Vec3 } from './types';

/** Meuble ou mur plein, posé au sol : un ballon manqué ou perdu rebondit dessus. */
export interface Obstacle {
  min: Vec3;
  max: Vec3;
}

/** Position au sol. La poubelle est en (0, 0), x va vers la droite et z vers le fond. */
export type Place = Readonly<Pick<Vec3, 'x' | 'z'>>;

/** Terrain d'un lieu : où se tiennent les joueurs, et ce qui les entoure. */
export interface Field {
  /** Place de chaque joueur, tourné vers la poubelle. */
  places(count: number): Place[];
  obstacles: readonly Obstacle[];
}

const box = (x: readonly [number, number], z: readonly [number, number], height: number): Obstacle => ({
  min: { x: x[0], y: 0, z: z[0] },
  max: { x: x[1], y: height, z: z[1] },
});

/** Joueurs en cercle régulier, au milieu d'une pièce dégagée. */
export const OPEN_FIELD: Field = {
  // Pas de joueur dans l'axe de la caméra (z négatif) : de dos, il cacherait le ballon.
  places: (count) =>
    Array.from({ length: count }, (_, i) => {
      const angle = -Math.PI / 2 + ((i - 0.5) * 2 * Math.PI) / count;
      return { x: PLAY.circleRadius * Math.cos(angle), z: PLAY.circleRadius * Math.sin(angle) };
    }),
  obstacles: [],
};

/** Assez haut pour qu'aucun ballon ne passe par-dessus. */
const WALL = 8;

/**
 * Le couloir, d'après photos, élargi à 2,80 m pour jouer. À gauche, un mur ferme la
 * pièce juste derrière le comptoir, avec un renfoncement d'un mètre. La poubelle est au milieu du passage.
 */
export const HALLWAY = {
  /** Comptoir à lattes, à gauche. */
  counter: box([-1.9, -1.4], [0.75, 4.5], 1.1),
  /** Bloc blanc, à gauche au premier plan : une partie haute, puis un bureau plus bas. */
  block: box([-2.05, -1.4], [-1.95, -0.5], 1.09),
  lowDesk: box([-2.05, -1.4], [-7, -1.95], 0.74),
  /** Meuble bas, à droite : du mur du fond jusqu'à deux mètres de la table. */
  cabinet: box([1.4, 1.95], [0.8, 5], 0.76),
  /** Table à plateau de verre, à droite : elle part du couloir et s'allonge vers le mur. */
  table: box([1.4, 3.9], [-2.4, -1.2], 0.75),
  /** Les murs, plus proches que ceux de la salle (`ROOM`). */
  leftWall: box([-7, -3.1], [-10, -0.9], WALL),
  /** Le renfoncement s'ouvre entre ce pilier et le dernier pan de mur. */
  pillar: box([-7, -2.75], [-0.9, -0.5], WALL),
  nookBack: box([-7, -3.75], [-0.5, 3.2], WALL),
  nookEnd: box([-7, -2.4], [3.2, 5], WALL),
  rightWall: box([4.85, 7], [-10, 5], WALL),
} as const;

/**
 * Places dans le couloir : un joueur de chaque côté, dans les passages entre les meubles, un ou deux
 * au fond et jusqu'à deux devant. Ceux de devant sont plus serrés, pour ne pas cacher les autres, et
 * jamais au milieu : de dos, ils cacheraient la poubelle.
 */
const SPOTS = {
  /** Entre la table et le meuble du fond. */
  right: { x: 1.45, z: -0.18 },
  backRight: { x: 0.78, z: 2.4 },
  back: { x: 0, z: 2.8 },
  backLeft: { x: -0.78, z: 2.4 },
  /** Entre le comptoir et le bloc blanc. */
  left: { x: -1.45, z: 0.12 },
  frontLeft: { x: -0.62, z: -1.75 },
  frontRight: { x: 0.62, z: -1.75 },
} as const satisfies Record<string, Place>;

/** Dans l'ordre où on les rencontre en tournant autour de la poubelle. */
function hallwayPlaces(count: number): Place[] {
  const { right, backRight, back, backLeft, left, frontLeft, frontRight } = SPOTS;
  const far = count <= 4 ? [back] : [backRight, backLeft];
  return [right, ...far, left, ...[frontLeft, frontRight].slice(0, count - 2 - far.length)];
}

export const HALLWAY_FIELD: Field = { places: hallwayPlaces, obstacles: Object.values(HALLWAY) };
