import { describe, expect, it } from 'vitest';
import { createGame, step } from '../sim/step';
import { shotTimeScale } from './slowMotion';

describe('ralenti', () => {
  it('ne touche jamais aux passes, et ralentit la fin des tirs', () => {
    const state = createGame(1);
    step(state, [{ playerId: state.active, kind: 'pass', target: 2, style: 'normal' }]);
    const contact = state.flight!.contactTick;
    while (state.tick < contact) {
      expect(shotTimeScale(state)).toBe(1);
      step(state, []);
    }
    step(state, [{ playerId: 2, kind: 'shot' }]);
    expect(shotTimeScale(state)).toBe(1);

    let slowest = 1;
    while (state.phase === 'shot') {
      slowest = Math.min(slowest, shotTimeScale(state));
      step(state, []);
    }
    expect(slowest).toBeCloseTo(0.35);
    expect(shotTimeScale(state)).toBe(1);
  });
});
