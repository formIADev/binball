import { describe, expect, it } from 'vitest';
import { DIFFICULTIES } from '../game/settings';
import { PASS_POWER } from './config';
import { HALLWAY_FIELD, OPEN_FIELD } from './field';
import { strain } from './receive';
import { createGame, judgeTiming } from './step';
import { advance, has, kickOff, strike } from './testing';
import type { Difficulty, GameState } from './types';

const LEVELS = DIFFICULTIES.map(({ value }) => value);

/** Part des parties où l'essai réussit. */
function rate(difficulty: Difficulty, attempt: (state: GameState) => boolean, games = 400): number {
  let won = 0;
  for (let seed = 0; seed < games; seed++) {
    const state = createGame(seed, 5, OPEN_FIELD, difficulty);
    kickOff(state, 1 + (seed % 4));
    if (attempt(state)) won++;
  }
  return won / games;
}

const shot = (early: number) => (state: GameState) => {
  strike(state, { playerId: state.active, kind: 'shot' }, early);
  return has(advance(state, (latest) => state.phase === 'pause' || has(latest, 'loose')), 'basket');
};

/** La passe arrive à portée du receveur. */
const pass = (early: number) => (state: GameState) => {
  const target = (state.active + 2) % 5;
  strike(state, { playerId: state.active, kind: 'pass', target, style: 'direct', power: PASS_POWER.enough }, early);
  if (state.flight!.kind !== 'pass') return false;
  advance(state, () => state.tick === state.flight!.contactTick);
  return strain(state.players[target]!.p, state.flight!.reception!.touch, state.ball.p) <= 1;
};

describe('difficulté', () => {
  it('le même appui, un peu décalé, est jugé plus sévèrement', () => {
    expect(LEVELS.map((level) => judgeTiming(0.06, level))).toEqual(['perfect', 'good', 'good']);
    expect(LEVELS.map((level) => judgeTiming(0.1, level))).toEqual(['good', 'good', 'poor']);
    for (const level of LEVELS) expect(judgeTiming(0, level)).toBe('perfect');
  });

  it('un tir parfait marque à tous les niveaux', () => {
    for (const level of LEVELS) expect(rate(level, shot(0), 150)).toBe(1);
  });

  it.each([['tirs', shot(12)], ['passes', pass(20)]] as const)('imprécis, les %s réussissent de moins en moins', (_name, attempt) => {
    const [easy, normal, expert] = LEVELS.map((level) => rate(level, attempt));
    expect(easy).toBeGreaterThan(normal! + 0.05);
    expect(normal).toBeGreaterThan(expert! + 0.05);
  });

  it('même en expert, une passe parfaite arrive presque toujours', () => {
    expect(rate('expert', pass(0))).toBeGreaterThan(0.98);
  });
});

it('à 4 dans le couloir : un joueur à droite, un au fond, un à gauche et un devant', () => {
  const [right, back, left, front] = HALLWAY_FIELD.places(4);
  expect(right!.x).toBeGreaterThan(1);
  expect(left!.x).toBeLessThan(-0.7);
  expect(back!.z).toBeGreaterThan(2);
  expect(front!.z).toBeLessThan(-1.5);
});

it('dans le couloir, un joueur seul devant est un peu à droite, et deux se partagent les côtés', () => {
  const inFront = (count: number) => HALLWAY_FIELD.places(count).filter(({ z }) => z < -1).map(({ x }) => x);
  expect(inFront(3)).toEqual([]);
  // Entre la poubelle et le ballon du joueur de droite, sans cacher ni l'un ni l'autre.
  expect(inFront(4)).toEqual([0.4]);
  expect(inFront(5)).toEqual([0.4]);
  const [left, right] = inFront(6);
  expect(left).toBeLessThan(-0.6);
  expect(right).toBeGreaterThan(0.6);
});
