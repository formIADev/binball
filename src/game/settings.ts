import { PLAYER_COUNT } from '../sim/config';
import type { Difficulty } from '../sim/types';

/** Un choix de l'écran « Nouvelle partie ». */
export interface Choice<Value> {
  value: Value;
  label: string;
}

/** Nombre de joueurs au total, autour de la poubelle. */
export const PLAYER_COUNTS = [3, 4, 5, 6] as const;
export const MAX_PLAYERS = Math.max(...PLAYER_COUNTS);

/**
 * Lieux proposés. Leur décor est décrit dans `render/venues.ts`, leur photo dans `ui/menu.ts`.
 * Attention, les noms affichés ont été échangés : dans le code, `office` reste la pièce au parquet
 * (`room.ts`), et `reception` le couloir au comptoir (`reception.ts`).
 */
export const VENUES = [{ value: 'office', label: 'L’accueil' }, { value: 'reception', label: 'Le bureau' }] as const satisfies readonly Choice<string>[];
export type Venue = (typeof VENUES)[number]['value'];

/**
 * Vitesse d'écoulement du temps, 1 étant la normale. Trajectoires, points et tolérances
 * restent les mêmes en temps de jeu : seul le rythme change, réflexes compris.
 */
export const SPEEDS = [
  { value: 0.75, label: 'Lente' },
  { value: 1, label: 'Normale' },
  { value: 1.2, label: 'Rapide' },
] as const satisfies readonly Choice<number>[];

/** Ce que chaque niveau change est décrit par `DIFFICULTY`, dans `sim/config.ts`. */
export const DIFFICULTIES = [
  { value: 'easy', label: 'Facile' },
  { value: 'normal', label: 'Normal' },
  { value: 'expert', label: 'Expert' },
] as const satisfies readonly Choice<Difficulty>[];

export interface GameSettings {
  players: number;
  venue: Venue;
  speed: number;
  difficulty: Difficulty;
}

export const DEFAULT_SETTINGS: GameSettings = { players: PLAYER_COUNT, venue: 'office', speed: 1, difficulty: 'normal' };
