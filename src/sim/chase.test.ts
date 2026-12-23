import { describe, expect, it } from 'vitest';
import { PLAYER_COUNTS } from '../game/settings';
import { bodyAxis } from './collisions';
import { BALL, BODY, CEILING, FLUB, PASS_POWER, ROOM, TICK_RATE } from './config';
import { HALLWAY_FIELD, OPEN_FIELD, type Field } from './field';
import { strain } from './receive';
import { createGame, step } from './step';
import { advance, FIELD_CASES, has, kickOff, strike } from './testing';
import type { Difficulty, GameEvent, GameState, PassStyle, Player, Strike } from './types';

/** Appuis en avance, en ticks, qui donnent une frappe bonne ou limite. */
const GOOD = 10;
const POOR = 25;

const shot = (state: GameState): Strike => ({ playerId: state.active, kind: 'shot' });
const pass = (state: GameState): Strike =>
  ({ playerId: state.active, kind: 'pass', target: (state.active + 1) % state.players.length, style: 'normal', power: PASS_POWER.enough });

/** Partie où le joueur qui a reçu l'engagement vient de tirer. */
function shooting(seed: number, early: number, count = 5, field: Field = OPEN_FIELD, bounceUsed = false, difficulty: Difficulty = 'normal'): GameState {
  const state = createGame(seed, count, field, difficulty);
  state.bounceUsed = bounceUsed;
  kickOff(state, 1 + (seed % (count - 1)));
  strike(state, shot(state), early);
  return state;
}

const reachable = (state: GameState) => strain(state.players[state.active]!.p, 'stretch', state.ball.p) <= 1;

/** Tir manqué que le joueur le plus proche peut reprendre, arrêté quand il s'élance. */
function rescuable(bounceUsed: boolean): GameState {
  for (let seed = 0; seed < 300; seed++) {
    const rehearsal = shooting(seed, GOOD, 5, OPEN_FIELD, bounceUsed);
    if (!has(advance(rehearsal, (events) => has(events, 'loose') || rehearsal.phase !== 'shot'), 'loose')) continue;
    advance(rehearsal, () => rehearsal.phase === 'pause' || rehearsal.tick === rehearsal.flight!.contactTick);
    if (rehearsal.phase === 'pause' || !reachable(rehearsal) || rehearsal.bounceUsed !== bounceUsed) continue;
    const state = shooting(seed, GOOD, 5, OPEN_FIELD, bounceUsed);
    advance(state, (events) => has(events, 'loose'));
    return state;
  }
  throw new Error('Aucun tir à reprendre');
}

const inside = (player: Player, field: Field) => {
  const { x, z } = bodyAxis(player);
  return field.obstacles.some(({ min, max }) => x > min.x && x < max.x && z > min.z && z < max.z);
};

describe.each(FIELD_CASES)('tir manqué %s, à %i joueurs', (_name, count, field) => {
  it.each([true, false])('un joueur court toujours après le ballon, à l’endroit prévu (rebond déjà pris : %s)', (bounceUsed) => {
    let missed = 0;
    let dead = 0;
    for (let seed = 0; seed < 80; seed++) {
      const state = shooting(seed, seed % 2 ? GOOD : POOR, count, field, bounceUsed);
      const events = advance(state, (latest) => has(latest, 'loose') || state.phase !== 'shot');
      if (has(events, 'basket')) continue;
      missed++;
      expect(events).toContainEqual({ type: 'loose', playerId: state.active, cause: 'shot' });

      const chaser = state.players[state.active]!;
      const from = { ...chaser.p };
      const { contactTick, contactPoint } = state.flight!;
      advance(state, () => {
        expect(inside(chaser, field)).toBe(false);
        return state.phase === 'pause' || state.tick === contactTick;
      });
      // Tombé net après avoir effleuré le rebord.
      if (state.phase === 'pause') {
        dead++;
        continue;
      }
      expect(state.ball.p).toEqual(contactPoint);
      // Même battu d'avance, il s'élance vraiment.
      const gap = (p: typeof from) => Math.hypot(p.x - contactPoint.x, p.z - contactPoint.z);
      if (!reachable(state) && contactTick - state.flight!.startTick > 0.4 * TICK_RATE) expect(gap(chaser.p)).toBeLessThan(gap(from) - 0.1);
    }
    expect(missed).toBeGreaterThan(10);
    expect(dead / missed).toBeLessThan(0.05);
  });
});

it('un joueur ne saute jamais d’un endroit à l’autre, même gêné par un meuble', () => {
  let furthest = 0;
  for (const count of PLAYER_COUNTS) {
    for (let seed = 0; seed < 100; seed++) {
      // Passe que personne ne joue : le ballon tombe près du receveur, parfois tout contre un meuble.
      const state = createGame(seed, count, HALLWAY_FIELD);
      kickOff(state, 1 + (seed % (count - 1)));
      let before = state.players.map((player) => bodyAxis(player!));
      advance(state, () => {
        const now = state.players.map((player) => bodyAxis(player!));
        now.forEach(({ x, z }, id) => {
          furthest = Math.max(furthest, Math.hypot(x - before[id]!.x, z - before[id]!.z));
        });
        before = now;
        return state.phase === 'pause';
      });
    }
  }
  expect(furthest).toBeLessThan(0.08);
});

describe('reprise d’un tir manqué', () => {
  it('garde la série telle quelle, et permet de marquer', () => {
    const state = rescuable(true);
    const { pot, multiplier } = state;
    expect([pot, multiplier]).toEqual([10, 1]);
    const events = strike(state, shot(state));
    expect(events).toMatchObject([{ type: 'kick', kind: 'shot', quality: 'perfect', touch: 'stretch' }]);
    expect([state.pot, state.multiplier]).toEqual([pot, multiplier]);
    expect(advance(state, () => state.phase === 'pause')).toContainEqual(expect.objectContaining({ type: 'basket', points: 10 }));
  });

  it('peu probable sans rebond, bien plus avec', () => {
    const rate = (bounceUsed: boolean, difficulty: Difficulty = 'normal') => {
      let missed = 0;
      let saved = 0;
      for (let seed = 0; seed < 300; seed++) {
        const state = shooting(seed, POOR, 5, OPEN_FIELD, bounceUsed, difficulty);
        if (!has(advance(state, (latest) => has(latest, 'loose') || state.phase !== 'shot'), 'loose')) continue;
        missed++;
        advance(state, () => state.phase === 'pause' || state.tick === state.flight!.contactTick);
        if (state.phase !== 'pause' && reachable(state)) saved++;
      }
      return saved / missed;
    };
    expect(rate(true)).toBeGreaterThan(0);
    expect(rate(true)).toBeLessThan(0.25);
    expect(rate(false)).toBeGreaterThan(0.7);
    // Le niveau change le temps de réaction.
    expect(rate(true, 'easy')).toBeGreaterThan(rate(true, 'expert') + 0.05);
  });
});

describe('rebond au sol', () => {
  /** Passe que son receveur laisse tomber. */
  const dropped = (bounceUsed = false) => {
    const state = createGame(1);
    state.bounceUsed = bounceUsed;
    kickOff(state, 2);
    strike(state, pass(state));
    return state;
  };

  it('le premier laisse la série en jeu, le second la perd', () => {
    const state = dropped();
    const first = advance(state, (events) => has(events, 'bounce') || has(events, 'floor'));
    expect(has(first, 'bounce')).toBe(true);
    expect(first).toContainEqual({ type: 'loose', playerId: state.active, cause: 'bounce' });
    expect(state).toMatchObject({ phase: 'rally', bounceUsed: true, pot: 10, multiplier: 1 });
    const second = advance(state, () => state.phase === 'pause');
    expect(second).toContainEqual({ type: 'floor', lostPot: 10 });
    expect(has(second, 'bounce')).toBe(false);
  });

  it('déjà pris, le ballon est perdu dès qu’il touche le sol', () => {
    const state = dropped(true);
    const events = advance(state, () => state.phase === 'pause');
    expect(has(events, 'bounce')).toBe(false);
    expect(has(events, 'floor')).toBe(true);
  });

  it('est rendu à la série suivante, perdue ou gagnée', () => {
    const state = dropped();
    advance(state, (events) => has(events, 'bounce'));
    expect(state.bounceUsed).toBe(true);
    expect(has(advance(state, () => state.phase === 'pause'), 'floor')).toBe(true);
    expect(state.bounceUsed).toBe(false);

    advance(state, () => state.phase === 'service');
    kickOff(state, (state.active + 1) % 5);
    state.bounceUsed = true;
    strike(state, shot(state));
    expect(has(advance(state, () => state.phase === 'pause'), 'basket')).toBe(true);
    expect(state.bounceUsed).toBe(false);
  });

  it('un engagement qui retombe ou un super-tir ne le consomme pas', () => {
    const state = createGame(1);
    step(state, [{ playerId: 0, kind: 'roll' }, { playerId: 0, kind: 'lift' }]);
    expect(has(advance(state, () => state.phase === 'pause'), 'fumble')).toBe(true);
    expect(state.bounceUsed).toBe(false);
    advance(state, () => state.phase === 'service');
    kickOff(state, 2);
    strike(state, { playerId: 2, kind: 'super', target: 4 });
    expect(has(advance(state, () => state.phase === 'pause'), 'floor')).toBe(true);
    expect(state.bounceUsed).toBe(false);
  });
});

describe('passe au plafond', () => {
  /** Passe parfaite, suivie jusqu'au plafond ou jusqu'au receveur. */
  function attempt(seed: number, style: PassStyle, power: number, count = 5, field: Field = OPEN_FIELD) {
    const state = createGame(seed, count, field);
    kickOff(state, 1 + (seed % (count - 1)));
    const passer = state.active;
    strike(state, { ...pass(state), style, power } as Strike);
    const { contactTick } = state.flight!;
    let highest = 0;
    const events = advance(state, (latest) => {
      highest = Math.max(highest, state.ball.p.y);
      return has(latest, 'ceiling') || state.tick > contactTick;
    });
    return { state, events, passer, highest };
  }
  const rate = (style: PassStyle, power: number, games = 300) =>
    Array.from({ length: games }, (_, seed) => attempt(seed, style, power)).filter(({ events }) => has(events, 'ceiling')).length / games;

  it.each([CEILING.power, 1])('arrive environ trois fois sur dix à une cloche forte (puissance %d)', (power) => {
    expect(CEILING.share).toBe(0.3);
    expect(Math.abs(rate('lob', power, 1000) - CEILING.share)).toBeLessThan(0.04);
  });

  it('n’arrive ni à une cloche moins appuyée, ni aux autres passes', () => {
    expect(rate('lob', CEILING.power - 0.01)).toBe(0);
    expect(rate('normal', 1)).toBe(0);
    expect(rate('direct', 1)).toBe(0);
  });

  it.each(FIELD_CASES)('un autre joueur que le passeur court reprendre le ballon %s, à %i', (_name, count, field) => {
    let hits = 0;
    for (let seed = 0; seed < 100; seed++) {
      const { state, events, passer, highest } = attempt(seed, 'lob', 1, count, field);
      if (!has(events, 'ceiling')) continue;
      hits++;
      expect(highest).toBeCloseTo(ROOM.height - BALL.radius);
      expect(state.ball.v.y).toBeLessThan(0);
      // Il va tomber de lui-même dans la poubelle : personne n'a besoin d'y toucher.
      if (state.phase === 'shot') {
        expect(has(advance(state, () => state.phase === 'pause'), 'basket')).toBe(true);
        continue;
      }
      expect(state.active).not.toBe(passer);
      expect(events.slice(-2)).toMatchObject([{ type: 'ceiling' }, { type: 'loose', playerId: state.active, cause: 'ceiling' }]);
      // La passe au plafond ne compte pas, mais la série continue.
      expect(state).toMatchObject({ phase: 'rally', pot: 10, multiplier: 1, flight: { kind: 'loose', points: 0 } });
    }
    expect(hits).toBeGreaterThan(15);
  });

  it('se rattrape souvent sans rebond permis, et presque toujours avec', () => {
    const saved = (bounceUsed: boolean) => {
      let hits = 0;
      let caught = 0;
      for (let seed = 0; seed < 400; seed++) {
        const state = createGame(seed);
        state.bounceUsed = bounceUsed;
        kickOff(state, 1 + (seed % 4));
        strike(state, { ...pass(state), style: 'lob', power: 1 } as Strike);
        const { contactTick } = state.flight!;
        if (!has(advance(state, (latest) => has(latest, 'ceiling') || state.tick > contactTick), 'loose')) continue;
        hits++;
        advance(state, () => state.phase === 'pause' || state.tick === state.flight!.contactTick);
        if (state.phase !== 'pause' && reachable(state)) caught++;
      }
      return caught / hits;
    };
    expect(saved(false)).toBeGreaterThan(0.95);
    expect(saved(true)).toBeGreaterThan(0.25);
    expect(saved(true)).toBeLessThan(0.75);
  });
});

describe('passe complètement ratée', () => {
  /** Joue une passe, et relève si elle est ratée. */
  function attempt(seed: number, early: number): { state: GameState; events: GameEvent[]; passer: number } {
    const state = createGame(seed);
    kickOff(state, 2);
    const passer = state.active;
    return { state, events: strike(state, pass(state), early), passer };
  }

  it('arrive rarement, et jamais sur une frappe parfaite', () => {
    const games = 1000;
    const rate = (early: number) => Array.from({ length: games }, (_, seed) => attempt(seed, early)).filter(({ events }) => has(events, 'flub')).length / games;
    expect(rate(0)).toBe(0);
    expect(Math.abs(rate(GOOD) - FLUB.share.good)).toBeLessThan(0.02);
    expect(Math.abs(rate(POOR) - FLUB.share.poor)).toBeLessThan(0.03);
  });

  it('part derrière le joueur ou reste à ses pieds, sans le traverser, et quelqu’un court après', () => {
    const ways = new Set<string>();
    for (let seed = 0; seed < 600; seed++) {
      const { state, events, passer } = attempt(seed, POOR);
      const flub = events.find((event) => event.type === 'flub');
      if (!flub) continue;
      ways.add(flub.way);
      expect(events.map(({ type }) => type)).toEqual(['kick', 'flub', 'loose']);
      expect(flub.playerId).toBe(passer);
      // La passe reçue juste avant compte, celle-ci non.
      expect([state.pot, state.multiplier]).toEqual([10, 1]);
      const start = { ...state.ball.p };
      const body = bodyAxis(state.players[passer]!);
      advance(state, () => {
        const { x, y, z } = state.ball.p;
        if (y < BODY.height) expect(Math.hypot(x - body.x, z - body.z)).toBeGreaterThan(BODY.radius + BALL.radius);
        return y < 0.3 || state.phase !== 'rally' || state.tick === state.flight!.contactTick;
      });
      const reach = Math.hypot(state.ball.p.x, state.ball.p.z) - Math.hypot(start.x, start.z);
      if (flub.way === 'behind') expect(reach).toBeGreaterThan(0.2);
      else expect(Math.hypot(state.ball.p.x - start.x, state.ball.p.z - start.z)).toBeLessThan(0.4);
    }
    expect(ways).toEqual(new Set(['behind', 'feet']));
  });
});
