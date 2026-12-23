import { PLAYER_COUNT } from '../sim/config';

/** Un choix de l'écran « Nouvelle partie ». */
export interface Choice<Value> {
  value: Value;
  label: string;
}

/** Nombre de joueurs au total, autour de la poubelle. */
export const PLAYER_COUNTS = [3, 4, 5, 6, 7] as const;
export const MAX_PLAYERS = Math.max(...PLAYER_COUNTS);

/** Lieux proposés. Leur décor est décrit dans `render/venues.ts`, leur photo dans `ui/menu.ts`. */
export const VENUES = [{ value: 'office', label: 'Le bureau' }, { value: 'reception', label: 'L’accueil' }] as const satisfies readonly Choice<string>[];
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

export interface GameSettings {
  players: number;
  venue: Venue;
  speed: number;
}

export const DEFAULT_SETTINGS: GameSettings = { players: PLAYER_COUNT, venue: 'office', speed: 1 };
