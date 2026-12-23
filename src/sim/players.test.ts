import { describe, expect, it } from 'vitest';
import { PLAYER_COUNTS, SPEEDS } from '../game/settings';
import { BALL, BIN, DT, PASS_POWER, PASSES, PLAY, ROOM, TICK_RATE, TIMING } from './config';
import { nextRandom } from './rng';
import { createGame, step } from './step';
import { kickOff } from './testing';
import type { GameEvent, GameState, PassStyle, Strike } from './types';

const styles = Object.keys(PASSES) as PassStyle[];
const SWING = TIMING.swing * TICK_RATE;

/** Avance jusqu'à ce que la condition soit vraie, et renvoie les événements traversés. */
function advance(state: GameState, until: () => boolean): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; !until(); i++) {
    if (i > 10 * TICK_RATE) throw new Error(`Bloqué en phase ${state.phase}`);
    events.push(...step(state, []));
  }
  return events;
}

/** Demande cette frappe à l'instant idéal, et avance jusqu'à ce qu'elle parte. */
function strike(state: GameState, command: Strike): GameEvent[] {
  const contact = state.flight!.contactTick;
  const events = advance(state, () => state.tick === contact - SWING);
  events.push(...step(state, [command]), ...advance(state, () => state.tick > contact));
  return events;
}

describe.each(PLAYER_COUNTS)('à %i joueurs', (count) => {
  const ids = Array.from({ length: count }, (_, id) => id);
  const pairs = ids.flatMap((from) => ids.filter((to) => to !== from).map((to) => [from, to] as const));

  it('répartit les joueurs autour de la poubelle, sans cacher le ballon à la caméra', () => {
    const { players } = createGame(1, count);
    expect(players).toHaveLength(count);
    for (const { home } of players) {
      expect(Math.hypot(home.x, home.z)).toBeCloseTo(PLAY.circleRadius);
      if (home.z < 0) expect(Math.abs(home.x)).toBeGreaterThan(1);
    }
  });

  it('chaque passe arrive, d’un joueur à n’importe quel autre, sans toucher la poubelle ni le plafond', () => {
    for (const [from, to] of pairs) {
      for (const style of styles) {
        const state = createGame(from * count + to, count);
        state.active = from;
        kickOff(state, to, style);
        let highest = 0;
        const events = advance(state, () => {
          highest = Math.max(highest, state.ball.p.y);
          return state.tick > state.flight!.contactTick;
        });
        expect(events).toEqual([]);
        expect(highest).toBeLessThan(ROOM.height - BALL.radius);
      }
    }
  });

  it('un tir parfait marque depuis chaque place', () => {
    for (const shooter of ids) {
      const state = createGame(7, count);
      state.active = (shooter + 1) % count;
      kickOff(state, shooter);
      strike(state, { playerId: shooter, kind: 'shot' });
      expect(advance(state, () => state.phase === 'pause').map(({ type }) => type)).toContain('basket');
    }
  });

  it('un super-tir ne finit jamais dans la poubelle, et la cible reste dans la pièce', () => {
    for (const [shooter, target] of pairs) {
      for (let seed = 0; seed < 6; seed++) {
        const state = createGame(seed, count);
        state.active = (shooter + 1) % count;
        kickOff(state, shooter);
        strike(state, { playerId: shooter, kind: 'super', target });
        const events = advance(state, () => {
          const { x, z } = state.players[target]!.p;
          expect(Math.abs(x)).toBeLessThan(ROOM.halfX);
          expect(Math.abs(z)).toBeLessThan(ROOM.halfZ);
          return state.phase === 'service';
        });
        expect(events.map(({ type }) => type)).toContain('floor');
        expect(Math.hypot(state.ball.p.x, state.ball.p.z)).toBeGreaterThan(BIN.topRadius);
      }
    }
  });

  it('une longue suite de bonnes passes reste jouable', () => {
    const dice = { rng: 42 };
    const state = createGame(3, count);
    let missed = 0;
    const passes = 600;
    kickOff(state, (state.active + 1) % count);
    for (let i = 0; i < passes; i++) {
      const playerId = state.active;
      const target = (playerId + 1 + Math.floor(nextRandom(dice) * (count - 1))) % count;
      const style = styles[Math.floor(nextRandom(dice) * styles.length)]!;
      const events = strike(state, { playerId, kind: 'pass', target, style, power: PASS_POWER.enough });
      if (events.some(({ type }) => type === 'kick')) continue;
      missed++;
      advance(state, () => state.phase === 'service');
      kickOff(state, (state.active + 1) % count);
    }
    expect(missed / passes).toBeLessThan(0.01);
  });
});

it('laisse le temps de réagir à l’anneau, même en vitesse rapide', () => {
  const fastest = Math.max(...SPEEDS.map(({ value }) => value));
  let shortest = Infinity;
  for (const count of PLAYER_COUNTS) {
    for (let seed = 0; seed < 40; seed++) {
      for (const style of styles) {
        const state = createGame(seed, count);
        kickOff(state, 1 + (seed % (count - 1)), style);
        const ideal = state.flight!.contactTick - SWING;
        advance(state, () => state.phase === 'pause');
        shortest = Math.min(shortest, ((state.tick - ideal) * DT) / fastest);
      }
    }
  }
  expect(shortest).toBeGreaterThan(0.18);
});
