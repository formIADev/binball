import { describe, expect, it } from 'vitest';
import { PLAYER_COUNTS, SPEEDS } from '../game/settings';
import { bodyAxis, resolveCollisions } from './collisions';
import { BALL, BIN, DT, PASS_POWER, PASSES, PLAY, ROOM, TICK_RATE, TIMING } from './config';
import { HALLWAY, HALLWAY_FIELD, OPEN_FIELD } from './field';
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

const fields = [['dans la pièce dégagée', OPEN_FIELD], ['dans le couloir', HALLWAY_FIELD]] as const;
const cases = fields.flatMap(([name, field]) => PLAYER_COUNTS.map((count) => [name, count, field] as const));

describe.each(cases)('%s, à %i joueurs', (_name, count, field) => {
  const ids = Array.from({ length: count }, (_, id) => id);
  const pairs = ids.flatMap((from) => ids.filter((to) => to !== from).map((to) => [from, to] as const));

  it('répartit les joueurs autour de la poubelle, sans cacher le ballon à la caméra', () => {
    const { players } = createGame(1, count, field);
    expect(players).toHaveLength(count);
    for (const { home } of players) {
      if (field === OPEN_FIELD) expect(Math.hypot(home.x, home.z)).toBeCloseTo(PLAY.circleRadius);
      if (home.z < -1) expect(Math.abs(home.x)).toBeGreaterThan(0.6);
      // Ni dans un meuble, ni collé contre lui.
      for (const { min, max } of field.obstacles) {
        const gap = Math.hypot(Math.max(min.x - home.x, 0, home.x - max.x), Math.max(min.z - home.z, 0, home.z - max.z));
        expect(gap).toBeGreaterThan(0.3);
      }
    }
  });

  it('chaque passe arrive, d’un joueur à n’importe quel autre, sans toucher la poubelle ni le plafond', () => {
    for (const [from, to] of pairs) {
      for (const style of styles) {
        const state = createGame(from * count + to, count, field);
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
      const state = createGame(7, count, field);
      state.active = (shooter + 1) % count;
      kickOff(state, shooter);
      strike(state, { playerId: shooter, kind: 'shot' });
      expect(advance(state, () => state.phase === 'pause').map(({ type }) => type)).toContain('basket');
    }
  });

  it('un super-tir ne finit jamais dans la poubelle, et la cible reste dans la pièce', () => {
    for (const [shooter, target] of pairs) {
      for (let seed = 0; seed < 6; seed++) {
        const state = createGame(seed, count, field);
        state.active = (shooter + 1) % count;
        kickOff(state, shooter);
        strike(state, { playerId: shooter, kind: 'super', target });
        const events = advance(state, () => {
          const { x, z } = bodyAxis(state.players[target]!);
          expect(Math.abs(x)).toBeLessThan(ROOM.halfX);
          expect(Math.abs(z)).toBeLessThan(ROOM.halfZ);
          for (const { min, max } of field.obstacles) expect(x > min.x && x < max.x && z > min.z && z < max.z).toBe(false);
          return state.phase === 'service';
        });
        expect(events.map(({ type }) => type)).toContain('floor');
        expect(Math.hypot(state.ball.p.x, state.ball.p.z)).toBeGreaterThan(BIN.topRadius);
      }
    }
  });

  it('une longue suite de bonnes passes reste jouable', () => {
    const dice = { rng: 42 };
    const state = createGame(3, count, field);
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
        // Sans rebond permis, la partie s'arrête dès que le ballon touche le sol.
        state.bounceUsed = true;
        kickOff(state, 1 + (seed % (count - 1)), style);
        const ideal = state.flight!.contactTick - SWING;
        advance(state, () => state.phase === 'pause');
        shortest = Math.min(shortest, ((state.tick - ideal) * DT) / fastest);
      }
    }
  }
  expect(shortest).toBeGreaterThan(0.18);
});

describe('meubles', () => {
  const { counter } = HALLWAY;
  const over = (counter.min.x + counter.max.x) / 2;

  it('un ballon qui tombe sur le comptoir est perdu, et rebondit dessus', () => {
    const ball = { p: { x: over, y: counter.max.y + BALL.radius - 0.02, z: 2 }, v: { x: 0, y: -3, z: 0 } };
    expect(resolveCollisions(ball, BALL.wallBounce, [counter]).floor).toBe(true);
    expect(ball.p.y).toBeCloseTo(counter.max.y + BALL.radius);
    expect(ball.v.y).toBeGreaterThan(0);
  });

  it('de côté, le ballon rebondit sans être perdu', () => {
    const ball = { p: { x: counter.max.x + 0.05, y: 0.5, z: 2 }, v: { x: -4, y: 0, z: 0 } };
    expect(resolveCollisions(ball, BALL.wallBounce, [counter]).floor).toBe(false);
    expect(ball.v.x).toBeGreaterThan(0);
  });

  it('un ballon entré dans un meuble en ressort', () => {
    const ball = { p: { x: counter.max.x - 0.05, y: 0.5, z: 2 }, v: { x: -4, y: 0, z: 0 } };
    resolveCollisions(ball, BALL.wallBounce, [counter]);
    expect(ball.p.x).toBeCloseTo(counter.max.x + BALL.radius);
  });
});
