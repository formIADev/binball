import { PLAY } from './config';
import type { Vec3 } from './types';

/** Meuble ou mur plein, posé au sol : il arrête les joueurs, et un ballon manqué ou perdu rebondit dessus. */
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

/** Meuble donné par son centre, sa largeur (x), sa profondeur (z) et sa hauteur. */
const around = (x: number, z: number, width: number, depth: number, height: number): Obstacle =>
  box([x - width / 2, x + width / 2], [z - depth / 2, z + depth / 2], height);

/** L'assise d'une chaise, bras compris. Le ballon passe au-dessus, contre le dossier. */
const seat = (x: number, z: number): Obstacle => around(x, z, 0.6, 0.6, 0.52);
/** Un pot et le bas de son feuillage, que les joueurs peuvent frôler. */
const pot = (x: number, z: number): Obstacle => around(x, z, 0.6, 0.6, 0.55);

/** Les meubles posés au sol dans la salle, le long des murs. Le décor les place d'après leur centre. */
export const ROOM_FURNITURE = {
  /** Mur du fond, sous la fenêtre. */
  backLeftDesk: around(-3.55, 4.58, 1.64, 0.74, 0.74),
  backLeftChair: seat(-3.7, 4.02),
  backDesk: around(-1.7, 4.58, 1.64, 0.74, 0.74),
  backChair: seat(-1.85, 4.02),
  /** Mur du fond, à droite. */
  sideboard: around(2, 4.76, 2.1, 0.46, 0.72),
  waterCooler: around(3.3, 4.78, 0.34, 0.36, 1.36),
  filingCabinet: around(4.05, 4.74, 0.78, 0.5, 1.09),
  floorLamp: around(4.95, 4.45, 0.54, 0.54, 1.68),
  /** Murs latéraux : le bureau est reculé, un joueur peut s'approcher du mur à hauteur de z = 1. */
  leftDesk: around(-5.08, 2.55, 0.74, 1.64, 0.74),
  leftChair: seat(-4.6, 2.65),
  rightDesk: around(5.08, 2.55, 0.74, 1.64, 0.74),
  rightChair: seat(4.6, 2.45),
  backPlant: pot(-4.95, 4.4),
  leftPlant: pot(-4.85, -1.9),
  /** Plus près de z = 0, elle gênerait un receveur : à 6 joueurs, l'un d'eux se tient juste devant ce mur. */
  rightPlant: pot(4.95, -1.9),
} as const;

/** Joueurs en cercle régulier, au milieu d'une pièce dégagée. */
export const OPEN_FIELD: Field = {
  // Pas de joueur dans l'axe de la caméra (z négatif) : de dos, il cacherait le ballon.
  places: (count) =>
    Array.from({ length: count }, (_, i) => {
      const angle = -Math.PI / 2 + ((i - 0.5) * 2 * Math.PI) / count;
      return { x: PLAY.circleRadius * Math.cos(angle), z: PLAY.circleRadius * Math.sin(angle) };
    }),
  obstacles: Object.values(ROOM_FURNITURE),
};

/** Assez haut pour qu'aucun ballon ne passe par-dessus. */
const WALL = 8;

/**
 * Le couloir, d'après photos, élargi à 2,80 m pour jouer. À gauche, le mur longe le dos du bloc blanc et de
 * son bureau, puis s'ouvre sur un renfoncement, derrière le comptoir. La poubelle est au milieu du passage.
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
  leftWall: box([-7, -2.05], [-10, -0.5], WALL),
  /** Le renfoncement s'ouvre entre ce mur et le dernier pan. */
  nookBack: box([-7, -3.75], [-0.5, 3.2], WALL),
  nookEnd: box([-7, -2.4], [3.2, 5], WALL),
  rightWall: box([4.85, 7], [-10, 5], WALL),
} as const;

/**
 * Places dans le couloir : un joueur de chaque côté, dans les passages entre les meubles, un ou deux
 * au fond et jusqu'à deux devant. À deux devant, ils sont plus serrés que ceux du fond, pour ne pas cacher
 * les autres.
 */
const SPOTS = {
  /** Entre la table et le meuble du fond. */
  right: { x: 1.15, z: -0.18 },
  backRight: { x: 0.78, z: 2.4 },
  back: { x: 0, z: 2.8 },
  backLeft: { x: -0.78, z: 2.4 },
  /** Entre le comptoir et le bloc blanc. */
  left: { x: -0.85, z: 0.12 },
  /** Seul devant. De dos, il cacherait la poubelle plus à gauche, et le ballon du joueur de droite plus à droite. */
  front: { x: 0.4, z: -1.75 },
  frontLeft: { x: -0.62, z: -1.75 },
  frontRight: { x: 0.62, z: -1.75 },
} as const satisfies Record<string, Place>;

/** Dans l'ordre où on les rencontre en tournant autour de la poubelle. */
function hallwayPlaces(count: number): Place[] {
  const { right, backRight, back, backLeft, left, front, frontLeft, frontRight } = SPOTS;
  const far = count <= 4 ? [back] : [backRight, backLeft];
  const near = count <= 3 ? [] : count <= 5 ? [front] : [frontLeft, frontRight];
  return [right, ...far, left, ...near];
}

export const HALLWAY_FIELD: Field = { places: hallwayPlaces, obstacles: Object.values(HALLWAY) };
