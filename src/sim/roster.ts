import { SERVICE, TICK_RATE } from './config';
import type { Field, Place } from './field';
import { flatDistance } from './math';
import type { GameState, Player } from './types';

// Qui occupe quelle place. En ligne, on arrive et on part en pleine partie ; `state.active` désigne toujours un présent.

export function playerAt({ players }: Pick<GameState, 'players'>, id: number): Player {
  const player = players[id];
  if (!player) throw new Error(`Joueur inconnu : ${id}`);
  return player;
}

export const isAlone = ({ players }: GameState): boolean => players.filter(Boolean).length === 1;

/** Joueur présent le plus proche d'un point du sol. `except` : un joueur à écarter, s'il en reste un autre. */
export function nearestPlayer(players: GameState['players'], spot: Place, except: number | null = null): number {
  const gaps = players.map((player, id) => (player && id !== except ? flatDistance(player.p, spot) : Infinity));
  return gaps.indexOf(Math.min(...gaps));
}

/** Un joueur à sa place, immobile. */
export function standAt({ x, z }: Place): Player {
  const home = { x, y: 0, z };
  return { home, p: { ...home }, v: { x: 0, y: 0, z: 0 } };
}

/**
 * Installe un nouveau venu à la place libre la plus éloignée des autres, le fond d'abord. Personne d'autre
 * ne bouge. Renvoie sa place, ou null si tout est pris.
 */
export function addPlayer(state: GameState, field: Field): number | null {
  const places = field.places(state.players.length);
  const taken = places.filter((_, id) => state.players[id]);
  // Au centimètre près : à distance égale, un arrondi ne doit pas l'emporter sur la profondeur.
  const room = (place: Place) => Math.round(100 * Math.min(...taken.map((other) => flatDistance(place, other))));
  const [best] = places
    .map((place, id) => ({ id, place, room: room(place) }))
    .filter(({ id }) => !state.players[id])
    .sort((a, b) => (a.room === b.room ? b.place.z - a.place.z : b.room - a.room));
  if (!best) return null;
  state.players[best.id] = standAt(best.place);
  return best.id;
}

/**
 * Libère une place, entre deux ticks. Si l'échange ne peut pas continuer sans ce joueur, un présent
 * engage : la série n'est pas perdue, sa cagnotte et son rebond restent les mêmes.
 */
export function removePlayer(state: GameState, id: number): void {
  const { home } = playerAt(state, id);
  if (isAlone(state)) throw new Error('Une partie garde au moins un joueur');
  const { buffered, phase, superShot } = state;
  const expected = state.active === id;
  const inSuper = superShot !== null && (superShot.shooter === id || superShot.target === id);
  state.players[id] = null;
  if (expected) state.active = nearestPlayer(state.players, home);
  // Même pendant la pause qui suit : la caméra et les poses lisent les deux joueurs jusqu'au service.
  if (inSuper) state.superShot = null;
  if (buffered && 'target' in buffered.command && buffered.command.target === id) {
    // Il n'y est pour rien : le passeur retrouve son essai.
    state.buffered = null;
    state.attemptUsed = false;
  }
  // Un tir va au bout, même sans son tireur, comme une passe déjà partie.
  const stuck = phase === 'super' ? inSuper : expected && (phase === 'service' || phase === 'rally');
  if (stuck) suspendRally(state, SERVICE.retrySeconds);
}

/** Arrête l'échange, sans toucher à la série. Un service suit. */
export function suspendRally(state: GameState, pauseSeconds: number): void {
  state.phase = 'pause';
  state.resumeTick = state.tick + Math.round(pauseSeconds * TICK_RATE);
  state.flight = null;
  state.serve = null;
  state.buffered = null;
  state.attemptUsed = false;
}
