import { DT } from '../sim/config';
import type { GameState } from '../sim/types';

const SLOWEST = 0.35;
/** Le ralenti commence ce temps avant l'arrivée du ballon au rebord, et s'installe en `RAMP`. */
const LEAD = 0.42;
const RAMP = 0.12;
/** Il se prolonge un peu si le ballon joue avec le rebord. */
const TAIL = 0.25;

/**
 * Vitesse d'écoulement du jeu, 1 étant la normale. Ne ralentit que la fin d'un tir,
 * quand personne ne joue : ralentir une passe fausserait le timing.
 */
export function shotTimeScale(state: GameState): number {
  if (state.phase !== 'shot' || !state.flight) return 1;
  const left = (state.flight.contactTick - state.tick) * DT;
  if (left > LEAD || left < -TAIL) return 1;
  return 1 - (1 - SLOWEST) * Math.min(1, (LEAD - left) / RAMP);
}
