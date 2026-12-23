import { describe, expect, it } from 'vitest';
import { PASS_POWER, PASSES, TICK_RATE, TOUCHES, TRICK, TRICKS } from './config';
import { strain } from './receive';
import { createGame, judgeTiming, step } from './step';
import { advance, FIELD_CASES, has, kickOff, strike } from './testing';
import type { GameEvent, GameState, PassStyle, Quality, Strike, Trick } from './types';

const TRICK_NAMES = Object.keys(TRICKS) as Trick[];
const SEEDS = Array.from({ length: 40 }, (_, seed) => seed);

const pass = (state: GameState, target: number, style: PassStyle = 'normal'): Strike =>
  ({ playerId: state.active, kind: 'pass', target, style, power: PASS_POWER.enough });
const prepare = (state: GameState, trick: Trick | null) => step(state, [{ playerId: state.active, kind: 'prepare', trick }]);
const wait = (state: GameState, seconds: number) => {
  for (let i = 0; i < seconds * TICK_RATE; i++) step(state, []);
};
const kickOf = (events: GameEvent[]) => events.find((event) => event.type === 'kick');
const strainAtContact = (state: GameState): number => {
  const { contactTick, reception } = state.flight!;
  advance(state, () => state.tick === contactTick);
  return strain(state.players[state.active]!.p, reception!.touch, state.ball.p);
};

/** Partie où le joueur 2 reçoit une passe en cloche du joueur 0, du pied. */
function receiving(style: PassStyle = 'lob'): GameState {
  for (const seed of SEEDS) {
    const state = createGame(seed);
    kickOff(state, 2, style);
    if (state.flight!.reception!.touch === 'foot') return state;
  }
  throw new Error('Aucune réception du pied');
}

describe('coups spéciaux demandés', () => {
  it.each(TRICK_NAMES)('déplace le contact à la hauteur du geste, et multiplie le gain (%s)', (trick) => {
    const state = receiving();
    prepare(state, trick);
    expect(state.flight!.trick!.kind).toBe(trick);
    expect(state.flight!.contactPoint.y).toBeCloseTo(TOUCHES[trick].height, 1);
    expect(kickOf(strike(state, pass(state, 4)))).toMatchObject({ quality: 'perfect', touch: trick, bonus: TRICKS[trick].bonus });
    expect(state.flight!.points).toBe(2 * PASSES.normal.points * TRICKS[trick].bonus);
  });

  it.each(FIELD_CASES)('un coup accepté atteint toujours le ballon %s à %i', (_, count, field) => {
    let accepted = 0;
    for (const seed of SEEDS) {
      for (const trick of TRICK_NAMES) {
        const state = createGame(seed, count, field);
        kickOff(state, 1 + (seed % (count - 1)));
        if (state.flight!.kind !== 'pass') continue;
        wait(state, 0.1);
        prepare(state, trick);
        if (!state.flight!.trick) continue;
        accepted++;
        expect(strainAtContact(state)).toBeLessThanOrEqual(1);
      }
    }
    expect(accepted).toBeGreaterThan(0.8 * SEEDS.length * TRICK_NAMES.length);
  });

  it('des passes parfaites enchaînées en coups spéciaux restent jouables', () => {
    for (const seed of SEEDS) {
      const state = createGame(seed);
      kickOff(state, 2);
      for (let i = 0; i < 20; i++) {
        prepare(state, TRICK_NAMES[(seed + i) % 3]!);
        const events = strike(state, pass(state, (state.active + 2) % 5));
        expect(has(events, 'miss')).toBe(false);
        expect(state.flight!.kind).toBe('pass');
      }
    }
  });

  it('un ballon trop tendu pour une bijou se joue normalement, sans bonus', () => {
    const state = receiving('direct');
    const { contactTick } = state.flight!;
    prepare(state, 'kiss');
    expect(state.flight).toMatchObject({ trick: null, contactTick });
    expect(kickOf(strike(state, pass(state, 4)))).toMatchObject({ touch: 'foot', bonus: 1 });
  });

  it('demandé trop tard, il est ignoré', () => {
    const state = receiving();
    advance(state, () => state.tick > state.flight!.contactTick - TRICK.minSeconds * TICK_RATE);
    prepare(state, 'knee');
    expect(state.flight!.trick).toBeNull();
  });

  it('changer d’avis ne fait jamais manquer le ballon', () => {
    for (const seed of SEEDS) {
      for (const trick of TRICK_NAMES) {
        for (const seconds of [0.1, 0.3, 0.5, 0.7]) {
          const state = createGame(seed);
          kickOff(state, 2);
          if (state.flight!.kind !== 'pass' || state.flight!.reception!.touch !== 'foot') continue;
          prepare(state, trick);
          wait(state, seconds);
          prepare(state, null);
          expect(strainAtContact(state)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('refait d’affilée, il rapporte de moins en moins', () => {
    const bonuses = (tricks: (Trick | null)[]) => {
      for (const seed of SEEDS) {
        const state = createGame(seed);
        kickOff(state, 2, 'lob');
        const seen = tricks.map((trick) => {
          prepare(state, trick);
          // Un genou tiré au hasard n'est pas un coup demandé.
          const ready = (state.flight?.trick?.kind ?? null) === trick;
          const kick = kickOf(strike(state, pass(state, (state.active + 2) % 5, 'lob')));
          return ready && kick?.type === 'kick' ? kick.bonus : null;
        });
        if (!seen.includes(null)) return seen;
      }
      throw new Error('Série impossible');
    };
    expect(bonuses(['scorpion', 'scorpion', 'scorpion'])).toEqual([3, 2, 1.5]);
    expect(bonuses(['kiss', 'knee', 'kiss'])).toEqual([2, 1.5, 2]);
    expect(bonuses(['kiss', null, 'kiss'])).toEqual([2, 1, 2]);
  });

  it('l’anneau est plus exigeant, surtout pour le scorpion', () => {
    const judged = (offset: number): Quality[] => [null, ...TRICK_NAMES].map((trick) => judgeTiming(offset, 'normal', trick));
    expect(judged(0)).toEqual(['perfect', 'perfect', 'perfect', 'perfect']);
    expect(judged(0.04)).toEqual(['perfect', 'perfect', 'good', 'good']);
    expect(judged(0.075)).toEqual(['good', 'good', 'good', 'poor']);
  });

  it('se fait aussi à l’engagement, mais sans rien rapporter de plus', () => {
    const state = createGame(1);
    step(state, [{ playerId: 0, kind: 'roll' }, { playerId: 0, kind: 'lift' }]);
    advance(state, () => state.phase === 'rally');
    prepare(state, 'knee');
    expect(kickOf(strike(state, pass(state, 2)))).toMatchObject({ touch: 'knee', bonus: 1 });
    expect(state.flight!.points).toBe(PASSES.normal.points);
  });

  it.each(TRICK_NAMES)('jamais frappé, le ballon finit au sol (%s)', (trick) => {
    const state = receiving();
    prepare(state, trick);
    state.bounceUsed = true;
    expect(advance(state, () => state.phase === 'pause').map(({ type }) => type)).toEqual(['floor']);
  });
});
