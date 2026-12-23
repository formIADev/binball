import { expect, it } from 'vitest';
import { OPEN_FIELD } from '../sim/field';
import { addPlayer, removePlayer } from '../sim/roster';
import { createOnlineGame } from '../sim/step';
import { createLocalSession, STEP_MS, type Controls } from './session';

const idle: Controls = { sync() {}, take: () => [] };
const session = (controls = idle) => {
  const state = createOnlineGame(1, 6, OPEN_FIELD, 'normal');
  return createLocalSession({ state, speed: 1, slowMotion: () => true, controls, show() {}, now: 1000 });
};

it('avance au rythme du temps réel, sans rattraper une longue absence ni une pause', () => {
  const game = session();
  game.advance(1000 + 10.5 * STEP_MS);
  expect(game.state.tick).toBe(10);
  game.hold(5000);
  game.advance(5000 + 5.5 * STEP_MS);
  expect(game.state.tick).toBe(15);
  // Au plus 100 ms d'un coup.
  game.advance(60_000);
  expect(game.state.tick).toBeGreaterThan(15 + 10);
  expect(game.state.tick).toBeLessThan(15 + 13);
});

it('montre une arrivée et un départ aussitôt, sans traverser la pièce', () => {
  const game = session();
  game.advance(1020);
  const id = addPlayer(game.state, OPEN_FIELD)!;
  const { home } = game.state.players[id]!;
  expect(game.positions(1021).players[id]).toEqual(home);
  expect(game.positions(1021).players.filter(Boolean)).toHaveLength(2);
  removePlayer(game.state, id);
  expect(game.positions(1022).players[id]).toBeUndefined();
});
