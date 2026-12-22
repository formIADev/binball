import type { PassStyle, Quality, Touch } from './types';

/**
 * Tous les réglages de gameplay sont ici. Unités : mètres, secondes.
 *
 * Gravité, sommet des passes, hauteur de frappe et plafond sont liés : ensemble,
 * ils fixent la durée de vol et la marge de retard avant que le ballon touche le
 * sol. En changer un seul modifie donc le ressenti du timing.
 */
export const TICK_RATE = 120;
export const DT = 1 / TICK_RATE;

/**
 * Vitesse du jeu. Les trajectoires restent identiques, elles sont parcourues plus
 * vite : les vitesses suivent ce facteur, la gravité son carré, les durées son inverse.
 * `TIMING` n'en dépend pas, car les réflexes du joueur, eux, n'accélèrent pas.
 */
export const GAME_SPEED = 1.3;

export const PLAYER_COUNT = 5;
export const GRAVITY = 6 * GAME_SPEED ** 2;

export const ROOM = { halfX: 5.5, halfZ: 5, height: 3.5 } as const;

export const BIN = {
  height: 0.45,
  topRadius: 0.28,
  bottomRadius: 0.22,
  /** Hauteur du fond intérieur au-dessus du sol. */
  baseHeight: 0.02,
} as const;

export const BALL = {
  radius: 0.11,
  floorBounce: 0.6,
  /** Part de vitesse horizontale conservée à chaque rebond au sol. */
  floorGrip: 0.75,
  wallBounce: 0.7,
  rimBounce: 0.55,
  /** Faible, pour qu'un ballon entré dans la poubelle y reste. */
  insideBinBounce: 0.2,
} as const;

export const BODY = {
  /** Le corps se tient en retrait du point de frappe, à la portée du pied. */
  offset: 0.72,
  radius: 0.17,
  height: 1.75,
  /** Le ballon s'amortit sur le corps plus qu'il n'y rebondit. */
  bounce: 0.25,
} as const;

export const PLAY = {
  circleRadius: 3,
  shotApex: 2.4,
  kickHeight: 0.85,
  /** Distance maximale que le receveur parcourt autour de sa place. Au-delà, il toucherait les meubles. */
  stepRadius: 0.9,
  runSpeed: 2 * GAME_SPEED,
  /** Plus lent en reculant : c'est ce qui rend gênant un ballon dans le corps. */
  backSpeed: 1.2 * GAME_SPEED,
  acceleration: 2.2 * GAME_SPEED ** 2,
  /** Part du vol avant que le receveur lise la trajectoire et se mette à bouger. */
  readShare: 0.55,
  /** Temps d'arrêt du frappeur avant de revenir à sa place. */
  followThrough: 0.3 / GAME_SPEED,
  /** Temps mort après un panier ou une chute. */
  pauseSeconds: 1.4 / GAME_SPEED,
} as const;

export const TIMING = {
  /**
   * L'appui idéal précède le contact de cette durée, le temps que la jambe parte.
   * C'est aussi ce qui rend le jeu praticable : le ballon touche le sol environ
   * 0,12 s après un contact du pied (0,07 s jambe tendue), trop vite pour qui réagit à l'anneau au lieu de l'anticiper.
   * À augmenter si `GAME_SPEED` augmente, pour garder la même marge en retard.
   */
  swing: 0.15,
  /** Écarts tolérés autour de l'appui idéal. Au-delà de `good`, la frappe est limite. */
  perfect: 0.05,
  good: 0.11,
  /** Appuis ignorés juste après une frappe, pour qu'un double clic ne gâche pas l'essai suivant. */
  ignoreAfterKick: 0.25,
} as const;

/**
 * Les trois façons de jouer un ballon reçu. Chacune couvre un disque de rayon `reach`,
 * centré à `front` mètres du point de frappe : vers la poubelle si positif, vers le
 * corps si négatif. `height` est la hauteur du contact, `spread` multiplie la dispersion
 * de la frappe : mal placé, on frappe moins bien.
 */
export const TOUCHES: Record<Touch, { height: number; front: number; reach: number; spread: number }> = {
  foot: { height: PLAY.kickHeight, front: 0, reach: 0.15, spread: 1 },
  stretch: { height: 0.65, front: 0.08, reach: 0.5, spread: 1.15 },
  thigh: { height: 0.9, front: -0.34, reach: 0.36, spread: 1.1 },
};
/** Part de `reach` dont le receveur se contente : il s'arrête dès que le ballon est jouable. */
export const COMFORT = 0.6;

/** Rayon du disque dans lequel une frappe est dispersée, selon la qualité du timing. */
type Spread = Record<Quality, number>;

/**
 * Les trois passes. `apex` fixe la hauteur, donc la durée de vol ; `points` est le gain,
 * multiplié si la passe est parfaite.
 *
 * Même parfaite, une passe n'arrive pas pile sur le pied : le receveur doit s'adapter.
 * Les dispersions se règlent avec sa mobilité (`PLAY`) et ses gestes (`TOUCHES`) : une
 * passe parfaite ou bonne est perdue moins d'une fois sur 1 000. Limite, une passe en
 * cloche reste jouable, et la directe est la plus souvent perdue.
 */
export const PASSES: Record<PassStyle, { apex: number; spread: Spread; points: number }> = {
  normal: { apex: 2.4, spread: { perfect: 0.64, good: 0.75, poor: 1.1 }, points: 10 },
  lob: { apex: 3.2, spread: { perfect: 0.6, good: 0.7, poor: 0.88 }, points: 5 },
  direct: { apex: 1.45, spread: { perfect: 0.3, good: 0.36, poor: 0.9 }, points: 15 },
};
/** Un tir parfait varie un peu, mais entre toujours. */
export const SHOT_SPREAD: Spread = { perfect: 0.07, good: 0.28, poor: 0.6 };
export const PERFECT_FACTOR = 2;
