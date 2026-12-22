import type { PassStyle } from './types';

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

export const PLAY = {
  circleRadius: 3,
  shotApex: 2.4,
  kickHeight: 0.85,
  /** Distance maximale que le receveur parcourt autour de sa place. */
  stepRadius: 0.6,
  stepSpeed: 1.5 * GAME_SPEED,
  /** Distance entre le ballon et le point de frappe au-delà de laquelle il est perdu. */
  kickReach: 0.25,
  /** Temps mort après un panier ou une chute. */
  pauseSeconds: 1.4 / GAME_SPEED,
} as const;

export const TIMING = {
  /**
   * L'appui idéal précède le contact de cette durée, le temps que la jambe parte.
   * C'est aussi ce qui rend le jeu praticable : le ballon touche le sol environ
   * 0,12 s après le contact, trop vite pour qui réagit à l'anneau au lieu de l'anticiper.
   * À augmenter si `GAME_SPEED` augmente, pour garder la même marge en retard.
   */
  swing: 0.15,
  /** Écarts tolérés autour de l'appui idéal. Au-delà de `good`, la frappe est limite. */
  perfect: 0.05,
  good: 0.11,
  /** Appuis ignorés juste après une frappe, pour qu'un double clic ne gâche pas l'essai suivant. */
  ignoreAfterKick: 0.25,
} as const;

/** Rayon du disque dans lequel la trajectoire est dispersée, selon la qualité. */
export const SPREAD = {
  pass: { perfect: 0, good: 0.35, poor: 1 },
  shot: { perfect: 0, good: 0.28, poor: 0.6 },
} as const;

/**
 * Les trois passes. `apex` fixe la hauteur, donc la durée de vol ; `spread` multiplie
 * la dispersion ; `points` est le gain, multiplié si la passe est parfaite.
 * Avec `lob`, même une frappe limite reste à portée du receveur.
 */
export const PASSES: Record<PassStyle, { apex: number; spread: number; points: number }> = {
  normal: { apex: 2.4, spread: 1, points: 10 },
  lob: { apex: 3.2, spread: 0.6, points: 5 },
  direct: { apex: 1.45, spread: 1.3, points: 15 },
};
export const PERFECT_FACTOR = 2;
