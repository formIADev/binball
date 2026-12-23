import { describe, expect, it } from 'vitest';
import { PLAYER_COUNTS, SPEEDS } from '../game/settings';
import { bodyAxis, resolveCollisions, slideTo } from './collisions';
import { BALL, BIN, BODY, DT, PASS_POWER, PASSES, PLAY, ROOM, TICK_RATE } from './config';
import { HALLWAY, HALLWAY_FIELD, OPEN_FIELD, type Obstacle, type Place } from './field';
import { flatDistance } from './math';
import { strain } from './receive';
import { nextRandom } from './rng';
import { createGame, step } from './step';
import { advance, FIELD_CASES, has, kickOff, strike, SWING } from './testing';
import type { Command, PassStyle } from './types';

const styles = Object.keys(PASSES) as PassStyle[];

/** Distance au sol d'un point à un meuble, nulle à l'intérieur. */
const gapTo = ({ x, z }: Place, { min, max }: Obstacle) =>
  Math.hypot(Math.max(min.x - x, 0, x - max.x), Math.max(min.z - z, 0, z - max.z));

describe.each(FIELD_CASES)('%s, à %i joueurs', (_name, count, field) => {
  const ids = Array.from({ length: count }, (_, id) => id);
  const pairs = ids.flatMap((from) => ids.filter((to) => to !== from).map((to) => [from, to] as const));

  it('répartit les joueurs autour de la poubelle, sans cacher le ballon à la caméra', () => {
    const { players } = createGame(1, count, field);
    expect(players).toHaveLength(count);
    for (const { home } of players.map((player) => player!)) {
      if (field === OPEN_FIELD) expect(Math.hypot(home.x, home.z)).toBeCloseTo(PLAY.circleRadius);
      // Seul devant dans le couloir, un joueur est plus près du milieu : voir `SPOTS`.
      if (home.z < -1) expect(Math.abs(home.x)).toBeGreaterThan(field === HALLWAY_FIELD && count < 6 ? 0.35 : 0.6);
      // Ni dans un meuble, ni collé contre lui.
      for (const obstacle of field.obstacles) {
        expect(gapTo(home, obstacle)).toBeGreaterThan(0.3);
        // Debout à sa place, il n'est pas déjà arrêté par un meuble.
        expect(gapTo(bodyAxis({ p: home }), obstacle)).toBeGreaterThan(BODY.girth);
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

  it('aucun joueur ne traverse un meuble, quoi qu’il fasse, et chacun revient à sa place', () => {
    const dice = { rng: 9 };
    const pick = (size: number) => Math.floor(nextRandom(dice) * size);
    const state = createGame(5, count, field);
    let closest = Infinity;
    const play = (commands: Command[] = []) => {
      step(state, commands);
      for (const player of state.players) for (const obstacle of field.obstacles) closest = Math.min(closest, gapTo(bodyAxis(player!), obstacle));
    };
    let kicks = 0;
    let early = 0;
    while (kicks < 400) {
      const { active: playerId, flight, phase, tick } = state;
      if (phase === 'service') {
        // Laissés tranquilles, ils ont le temps de rentrer, même gênés par un meuble.
        for (let i = 0; i < 3 * TICK_RATE; i++) play();
        for (const { home, p } of state.players.map((player) => player!)) expect(flatDistance(home, p)).toBeLessThan(0.01);
        play([{ playerId, kind: 'roll' }, { playerId, kind: 'lift' }]);
        while (state.phase === 'service') play();
      } else if (phase === 'rally' && flight && tick === flight.contactTick - SWING - early) {
        const target = (playerId + 1 + pick(count - 1)) % count;
        const draw = flight.kind === 'lift' ? 1 : nextRandom(dice);
        play([
          draw < 0.1 ? { playerId, kind: 'shot' }
            : draw < 0.2 ? { playerId, kind: 'super', target }
              : { playerId, kind: 'pass', target, style: styles[pick(styles.length)]!, power: nextRandom(dice) },
        ]);
        kicks++;
        early = pick(25);
      } else {
        play();
      }
    }
    // À un arrondi près.
    expect(closest).toBeGreaterThan(BODY.girth - 1e-6);
    // Le jeu les y amène vraiment.
    if (field !== OPEN_FIELD) expect(closest).toBeLessThan(BODY.girth + 1e-3);
  });

  it('une passe bien trop courte se sauve presque toujours, même entre deux meubles', () => {
    let missed = 0;
    let passes = 0;
    for (const [from, to] of pairs) {
      for (const power of [0, 0.15]) {
        for (let seed = 0; seed < 12; seed++) {
          const state = createGame(seed, count, field);
          state.active = from;
          kickOff(state, to, styles[seed % styles.length], power);
          const { contactTick, reception } = state.flight!;
          advance(state, () => state.tick === contactTick);
          passes++;
          if (strain(state.players[to]!.p, reception!.touch, state.ball.p) > 1) missed++;
        }
      }
    }
    expect(missed / passes).toBeLessThan(0.08);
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
      if (has(events, 'kick')) continue;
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

  it('on glisse le long d’un meuble, sans ressortir de l’autre côté', () => {
    const from = { x: counter.max.x + 1, z: 2 };
    const { x, z } = slideTo(from, { x: counter.min.x - 1, z: 3 }, BODY.girth, [counter]);
    expect(x).toBeCloseTo(counter.max.x + BODY.girth);
    expect(z).toBeCloseTo(3);
    const free = slideTo(from, { x: 0, z: 1 }, BODY.girth, [counter]);
    expect(free.x).toBeCloseTo(0);
    expect(free.z).toBeCloseTo(1);
  });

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
