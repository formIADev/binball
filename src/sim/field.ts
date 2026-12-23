import type { Vec3 } from './types';

/** Meuble plein, posé au sol : un ballon manqué ou perdu rebondit dessus. */
export interface Obstacle {
  min: Vec3;
  max: Vec3;
}

/** Terrain d'un lieu. Partout, les joueurs sont à la même distance de la poubelle : seules leurs places autour changent. */
export interface Field {
  /** Angle de chaque joueur autour de la poubelle, en radians. 0 est à droite, π/2 au fond. */
  places(count: number): number[];
  obstacles: readonly Obstacle[];
}

const box = (x: readonly [number, number], z: readonly [number, number], height: number): Obstacle => ({
  min: { x: x[0], y: 0, z: z[0] },
  max: { x: x[1], y: height, z: z[1] },
});

/** Joueurs en cercle régulier, au milieu d'une pièce dégagée. */
export const OPEN_FIELD: Field = {
  // Pas de joueur dans l'axe de la caméra (z négatif) : de dos, il cacherait le ballon.
  places: (count) => Array.from({ length: count }, (_, i) => -Math.PI / 2 + ((i - 0.5) * 2 * Math.PI) / count),
  obstacles: [],
};

/**
 * Le couloir de l'accueil, large de 1,85 m, d'après photo. Les largeurs et les hauteurs sont réelles, les
 * longueurs étirées d'une moitié pour laisser jouer. La poubelle est au milieu du passage.
 */
export const HALLWAY = {
  /** Comptoir à lattes, à gauche. */
  counter: box([-1.42, -1], [0.75, 4.5], 1.1),
  /** Bloc blanc, à gauche au premier plan : une partie haute, puis un bureau plus bas. */
  block: box([-1.65, -1], [-1.95, -0.5], 1.09),
  lowDesk: box([-1.65, -1], [-6, -1.95], 0.74),
  /** Meuble bas, à droite. */
  cabinet: box([0.8, 1.36], [1.1, 3.7], 0.76),
  /** Table à plateau de verre, à droite au premier plan. */
  table: box([0.86, 1.75], [-4.7, -0.3], 0.75),
} as const;

/** Écart entre deux voisins du même côté du couloir. */
const FAN = (35 * Math.PI) / 180;

/**
 * Les joueurs jouent par-dessus les meubles : la moitié derrière le comptoir, l'autre derrière la
 * table. En nombre impair, le dernier est au bout du couloir. Regroupés sur les côtés, ils ont
 * assez de recul pour que leurs passes franchissent le comptoir.
 */
export const HALLWAY_FIELD: Field = {
  places(count) {
    const perSide = Math.floor(count / 2);
    const step = perSide === 2 ? 1.3 * FAN : FAN;
    const fan = Array.from({ length: perSide }, (_, i) => (i - (perSide - 1) / 2) * step);
    // Dans le même sens que `OPEN_FIELD` : la droite, le fond, puis la gauche, en partant du premier plan.
    const end = count % 2 ? [Math.PI / 2] : [];
    return [...fan, ...end, ...fan.map((angle) => angle + Math.PI)];
  },
  obstacles: Object.values(HALLWAY),
};
