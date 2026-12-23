import { describe, expect, it } from 'vitest';
import { PASS_POWER, SERVICE, TICK_RATE, TIMING } from '../sim/config';
import { createGame, step } from '../sim/step';
import { kickOff } from '../sim/testing';
import { KICK_CONTACT, KICK_WINDUP, kickProgress, reachProgress, servePose } from './kick';

const NEVER = Infinity;

/** Une passe vole vers le joueur 2, qui a demandé sa frappe `early` ticks avant l'appui idéal. */
function receiving(early: number) {
  const state = createGame(1);
  kickOff(state, 2);
  const press = state.flight!.contactTick - TIMING.swing * TICK_RATE - early;
  while (state.tick < press) step(state, []);
  return state;
}

describe('animation de frappe', () => {
  it('au service, pose la semelle sur le ballon, glisse le pied dessous, puis le lâche', () => {
    const state = createGame(1);
    expect([kickProgress(state, 0, NEVER), reachProgress(state, 0), servePose(state, 0)]).toEqual([null, 0, null]);
    step(state, [{ playerId: 0, kind: 'roll' }]);
    for (let i = 0; i < SERVICE.rollSeconds * TICK_RATE; i++) step(state, []);
    expect(servePose(state, 0)).toEqual({ progress: 1, under: 0 });
    expect(servePose(state, 1)).toBeNull();

    step(state, [{ playerId: 0, kind: 'lift' }]);
    let last = 0;
    while (state.phase === 'service') {
      const { under } = servePose(state, 0)!;
      expect(under).toBeGreaterThanOrEqual(last);
      last = under;
      step(state, []);
    }
    expect(last).toBeGreaterThan(0.9);
    expect(servePose(state, 0)).toEqual({ progress: 1, under: 1 });
    while (state.tick < state.flight!.startTick + 0.1 * TICK_RATE) step(state, []);
    expect(servePose(state, 0)).toBeNull();
  });

  it('ne bouge pas tant que le receveur n’a pas appuyé', () => {
    expect(kickProgress(receiving(0), 2, NEVER)).toBeNull();
  });

  it('arme la jambe, puis amène le pied sur le ballon au tick de contact', () => {
    const state = receiving(20);
    const { contactTick } = state.flight!;
    step(state, [{ playerId: 2, kind: 'pass', target: 0, style: 'normal', power: PASS_POWER.enough }]);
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

  it('retombe après une tête manquée au lieu de rester en l’air', () => {
    const state = receiving(20);
    state.flight!.reception!.touch = 'head';
    while (state.tick < state.flight!.contactTick) step(state, []);
    expect(reachProgress(state, 2)).toBe(1);
    step(state, []);
    expect(state.phase).toBe('rally');
    expect(reachProgress(state, 2)).toBe(0);
  });

  it('reprend au contact après la frappe, puis se termine', () => {
    const state = receiving(0);
    expect(kickProgress(state, 0, 0)).toBeCloseTo(KICK_CONTACT);
    expect(kickProgress(state, 0, 0.1)).toBeGreaterThan(KICK_CONTACT);
    expect(kickProgress(state, 0, 1)).toBeNull();
  });
});
