import { DT, GAME_SPEED, TIMING } from '../sim/config';
import type { GameState } from '../sim/types';

/** Avancement de l'animation de frappe, de 0 à 1 : jambe armée, puis pied sur le ballon. */
export const KICK_WINDUP = 0.16;
export const KICK_CONTACT = 0.34;
const KICK_SECONDS = 0.92 / GAME_SPEED;

/**
 * Où en est la frappe d'un joueur, ou null s'il n'a rien à frapper. Avant le contact,
 * elle suit le tick prévu par la simulation et non une horloge : le pied rencontre
 * donc le ballon quel que soit le moment de l'appui.
 */
export function kickProgress(state: GameState, id: number, sinceKick: number): number | null {
  const followThrough = KICK_CONTACT + sinceKick / KICK_SECONDS;
  if (followThrough < 1) return followThrough;
  if (id !== state.active) return null;
  // Au service, le ballon est en équilibre sur le pied.
  if (state.phase === 'service') return KICK_CONTACT;
  if (!state.buffered || !state.flight) return null;
  const left = Math.max(0, (state.flight.contactTick - state.tick) * DT);
  return KICK_CONTACT - (KICK_CONTACT - KICK_WINDUP) * Math.min(1, left / TIMING.swing);
}

/** Le receveur tend la jambe ou lève le genou ce temps avant le contact, qu'il ait appuyé ou non. */
const REACH_SECONDS = 0.36 / GAME_SPEED;

/** À quel point le joueur est engagé vers le ballon, de 0 à 1 au contact. */
export function reachProgress(state: GameState, id: number): number {
  if (id !== state.active) return 0;
  if (state.phase === 'service') return 1;
  if (state.phase !== 'rally' || !state.flight) return 0;
  const left = Math.max(0, (state.flight.contactTick - state.tick) * DT);
  return Math.max(0, 1 - left / REACH_SECONDS);
}
