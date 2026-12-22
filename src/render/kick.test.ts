import { describe, expect, it } from 'vitest';
import { TICK_RATE, TIMING } from '../sim/config';
import { createGame, step } from '../sim/step';
import { KICK_CONTACT, KICK_WINDUP, kickProgress, reachProgress } from './kick';

const NEVER = Infinity;

/** Une passe vole vers le joueur 2, qui a demandé sa frappe `early` ticks avant l'appui idéal. */
function receiving(early: number) {
  const state = createGame(1);
  step(state, [{ playerId: state.active, kind: 'pass', target: 2, style: 'normal' }]);
  const press = state.flight!.contactTick - TIMING.swing * TICK_RATE - early;
  while (state.tick < press) step(state, []);
  return state;
}

describe('animation de frappe', () => {
  it('tient le ballon sur le pied au service', () => {
    const state = createGame(1);
    expect(kickProgress(state, state.active, NEVER)).toBe(KICK_CONTACT);
    expect(kickProgress(state, state.active + 1, NEVER)).toBeNull();
  });

  it('ne bouge pas tant que le receveur n’a pas appuyé', () => {
    expect(kickProgress(receiving(0), 2, NEVER)).toBeNull();
  });

  it('arme la jambe, puis amène le pied sur le ballon au tick de contact', () => {
    const state = receiving(20);
    const { contactTick } = state.flight!;
    step(state, [{ playerId: 2, kind: 'pass', target: 0, style: 'normal' }]);
    expect(kickProgress(state, 2, NEVER)).toBe(KICK_WINDUP);

    let last = KICK_WINDUP;
    while (state.tick < contactTick) {
      step(state, []);
      const progress = kickProgress(state, 2, NEVER)!;
      expect(progress).toBeGreaterThanOrEqual(last);
      last = progress;
    }
    expect(last).toBeCloseTo(KICK_CONTACT);
  });

  it('engage le receveur vers le ballon sans attendre son appui', () => {
    const state = receiving(20);
    expect(reachProgress(state, 2)).toBe(0);
    while (state.tick < state.flight!.contactTick) step(state, []);
    expect(reachProgress(state, 2)).toBe(1);
    expect(reachProgress(state, 0)).toBe(0);
  });

  it('reprend au contact après la frappe, puis se termine', () => {
    const state = receiving(0);
    expect(kickProgress(state, 0, 0)).toBeCloseTo(KICK_CONTACT);
    expect(kickProgress(state, 0, 0.1)).toBeGreaterThan(KICK_CONTACT);
    expect(kickProgress(state, 0, 1)).toBeNull();
  });
});
