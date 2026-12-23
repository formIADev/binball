import { describe, expect, it } from 'vitest';
import { createGame, step } from '../sim/step';
import { kickOff, SWING } from '../sim/testing';
import { shotTimeScale } from './slowMotion';

describe('ralenti', () => {
  it('ne touche jamais aux passes, et ralentit la fin des tirs', () => {
    const state = createGame(1);
    kickOff(state, 2);
    const contact = state.flight!.contactTick;
    while (state.phase === 'rally') {
      expect(shotTimeScale(state)).toBe(1);
      step(state, state.tick === contact - SWING ? [{ playerId: 2, kind: 'shot' }] : []);
    }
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
