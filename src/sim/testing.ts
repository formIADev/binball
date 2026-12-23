import { PASS_POWER, TICK_RATE, TIMING } from './config';
import { step } from './step';
import type { GameEvent, GameState, PassStyle } from './types';

/** Pour les tests : lève le ballon, puis fait la passe d'engagement au moment idéal. S'arrête juste après son départ. */
export function kickOff(
  state: GameState,
  target: number,
  style: PassStyle = 'normal',
  power: number = PASS_POWER.enough,
): GameEvent[] {
  const playerId = state.active;
  const events = step(state, [{ playerId, kind: 'roll' }, { playerId, kind: 'lift' }]);
  while (state.phase === 'service') events.push(...step(state, []));
  const contact = state.flight!.contactTick;
  while (state.tick < contact - TIMING.swing * TICK_RATE) events.push(...step(state, []));
  events.push(...step(state, [{ playerId, kind: 'pass', target, style, power }]));
  while (state.tick <= contact) events.push(...step(state, []));
  return events;
}
