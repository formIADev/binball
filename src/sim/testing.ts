import { PLAYER_COUNTS } from '../game/settings';
import { PASS_POWER, TICK_RATE, TIMING } from './config';
import { HALLWAY_FIELD, OPEN_FIELD } from './field';
import { step } from './step';
import type { GameEvent, GameState, PassStyle, Strike } from './types';

// Outils partagés par les tests.

/** L'appui idéal précède le contact de ce nombre de ticks. */
export const SWING = TIMING.swing * TICK_RATE;

/** Chaque lieu, avec chaque nombre de joueurs. */
export const FIELD_CASES = ([['dans la pièce dégagée', OPEN_FIELD], ['dans le couloir', HALLWAY_FIELD]] as const)
  .flatMap(([name, field]) => PLAYER_COUNTS.map((count) => [name, count, field] as const));

export const has = (events: readonly GameEvent[], type: GameEvent['type']): boolean => events.some((event) => event.type === type);

/** Avance jusqu'à ce que la condition soit vraie, et renvoie les événements traversés. `latest` : ceux du dernier tick. */
export function advance(state: GameState, until: (latest: GameEvent[]) => boolean): GameEvent[] {
  const events: GameEvent[] = [];
  let latest: GameEvent[] = [];
  for (let i = 0; !until(latest); i++) {
    if (i > 10 * TICK_RATE) throw new Error(`Bloqué en phase ${state.phase}`);
    latest = step(state, []);
    events.push(...latest);
  }
  return events;
}

/** Joue le ballon attendu avec `early` ticks d'avance sur l'appui idéal, et s'arrête juste après la frappe. */
export function strike(state: GameState, command: Strike, early = 0): GameEvent[] {
  const { contactTick } = state.flight!;
  const events = advance(state, () => state.tick === contactTick - SWING - early);
  events.push(...step(state, [command]), ...advance(state, () => state.tick > contactTick));
  return events;
}

/** Lève le ballon, puis fait la passe d'engagement au moment idéal. S'arrête juste après son départ. */
export function kickOff(
  state: GameState,
  target: number,
  style: PassStyle = 'normal',
  power: number = PASS_POWER.enough,
): GameEvent[] {
  const playerId = state.active;
  const events = step(state, [{ playerId, kind: 'roll' }, { playerId, kind: 'lift' }]);
  events.push(...advance(state, () => state.phase !== 'service'));
  events.push(...strike(state, { playerId, kind: 'pass', target, style, power }));
  return events;
}
