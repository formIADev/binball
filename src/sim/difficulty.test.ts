import { describe, expect, it } from 'vitest';
import { DIFFICULTIES } from '../game/settings';
import { PASS_POWER, TICK_RATE, TIMING } from './config';
import { HALLWAY_FIELD, OPEN_FIELD } from './field';
import { strain } from './receive';
import { createGame, judgeTiming, step } from './step';
import { kickOff } from './testing';
import type { Difficulty, GameEvent, GameState, Strike } from './types';

const SWING = TIMING.swing * TICK_RATE;
const LEVELS = DIFFICULTIES.map(({ value }) => value);

/** Joue le ballon reçu avec `early` ticks d'avance, puis laisse le jeu suivre son cours jusqu'à `until`. */
function play(state: GameState, command: Strike, early: number, until: (events: GameEvent[]) => boolean): GameEvent[] {
  const { contactTick } = state.flight!;
  const events: GameEvent[] = [];
  let latest: GameEvent[] = [];
  while (!until(latest)) {
    if (state.tick > contactTick + 10 * TICK_RATE) throw new Error(`Bloqué en phase ${state.phase}`);
    latest = step(state, state.tick === contactTick - SWING - early ? [command] : []);
    events.push(...latest);
  }
  return events;
}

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

const shot = (early: number) => (state: GameState) =>
  play(state, { playerId: state.active, kind: 'shot' }, early, (events) => state.phase === 'pause' || events.some(({ type }) => type === 'loose'))
    .some(({ type }) => type === 'basket');

/** La passe arrive à portée du receveur. */
const pass = (early: number) => (state: GameState) => {
  const target = (state.active + 2) % 5;
  const { contactTick } = state.flight!;
  play(state, { playerId: state.active, kind: 'pass', target, style: 'direct', power: PASS_POWER.enough }, early, () => state.tick > contactTick);
  if (state.flight!.kind !== 'pass') return false;
  while (state.tick < state.flight!.contactTick) step(state, []);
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
  expect(left!.x).toBeLessThan(-1);
  expect(back!.z).toBeGreaterThan(2);
  expect(front!.z).toBeLessThan(-1.5);
});
