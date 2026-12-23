import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_PLAYERS } from '../game/settings';
import { PASS_POWER, TICK_RATE } from './config';
import { HALLWAY_FIELD, OPEN_FIELD } from './field';
import { flatDistance } from './math';
import { nextRandom } from './rng';
import { addPlayer, isAlone, removePlayer } from './roster';
import { createOnlineGame, step } from './step';
import { advance, has, kickOff, strike, SWING } from './testing';
import type { Command, GameState, PassStyle, Phase } from './types';

const FIELDS = [['dans la pièce dégagée', OPEN_FIELD], ['dans le couloir', HALLWAY_FIELD]] as const;

const present = ({ players }: GameState) => players.flatMap((player, id) => (player ? [id] : []));
const others = (state: GameState) => present(state).filter((id) => id !== state.active);
/** Partie en ligne à `count` joueurs. */
function online(count: number, field = OPEN_FIELD, seed = 1): GameState {
  const state = createOnlineGame(seed, MAX_PLAYERS, field, 'normal');
  while (present(state).length < count) addPlayer(state, field);
  return state;
}
const passTo = (state: GameState, target: number): Command & { kind: 'pass' } =>
  ({ playerId: state.active, kind: 'pass', target, style: 'normal', power: PASS_POWER.enough });
/** Lève le ballon, sans encore le frapper. */
function lift(state: GameState): void {
  const playerId = state.active;
  step(state, [{ playerId, kind: 'roll' }, { playerId, kind: 'lift' }]);
  advance(state, () => state.phase === 'rally');
}
const reach = (state: GameState, phase: Phase) => advance(state, () => state.phase === phase);

describe.each(FIELDS)('arrivée %s', (_name, field) => {
  it('le créateur est au fond, et engage', () => {
    const state = online(1, field);
    expect(present(state)).toEqual([state.active]);
    expect(state.phase).toBe('service');
    const depths = field.places(MAX_PLAYERS).map(({ z }) => z);
    expect(state.players[state.active]!.home.z).toBeCloseTo(Math.max(...depths));
  });

  it('chacun prend la place libre la plus éloignée des autres, jusqu’à six', () => {
    const state = online(1, field);
    const places = field.places(MAX_PLAYERS);
    for (let count = 2; count <= MAX_PLAYERS; count++) {
      const before = present(state);
      const room = (id: number) => Math.min(...before.map((other) => flatDistance(places[id]!, places[other]!)));
      const free = places.map((_, id) => id).filter((id) => !before.includes(id));
      const id = addPlayer(state, field)!;
      expect(before).not.toContain(id);
      expect(room(id)).toBeGreaterThan(Math.max(...free.map(room)) - 0.011);
      expect(state.players[id]!.home).toMatchObject(places[id]!);
    }
    expect(addPlayer(state, field)).toBeNull();
    expect(present(state)).toHaveLength(MAX_PLAYERS);
  });

  it('ne change rien d’autre, quel que soit le moment', () => {
    const moments: Record<Phase, (state: GameState) => void> = {
      service: () => {},
      rally: (state) => void kickOff(state, others(state)[0]!),
      shot: (state) => {
        kickOff(state, others(state)[0]!);
        strike(state, { playerId: state.active, kind: 'shot' });
      },
      super: (state) => {
        kickOff(state, others(state)[0]!);
        strike(state, { playerId: state.active, kind: 'super', target: others(state)[0]! });
      },
      pause: (state) => {
        lift(state);
        reach(state, 'pause');
      },
    };
    for (const [phase, prepare] of Object.entries(moments)) {
      const state = online(3, field);
      prepare(state);
      expect(state.phase).toBe(phase);
      const before = structuredClone(state);
      const id = addPlayer(state, field)!;
      expect({ ...state, players: state.players.with(id, null) }).toEqual(before);
    }
  });

  it('une place libérée se reprend', () => {
    const state = online(MAX_PLAYERS, field);
    const leaver = others(state)[2]!;
    removePlayer(state, leaver);
    expect(addPlayer(state, field)).toBe(leaver);
  });
});

describe('seul en jeu', () => {
  let state: GameState;
  beforeEach(() => {
    state = online(1);
    lift(state);
  });

  it('tire un ballon levé, sans aucun point', () => {
    const events = strike(state, { playerId: state.active, kind: 'shot' });
    events.push(...reach(state, 'pause'));
    expect(events).toContainEqual({ type: 'basket', playerId: state.active, points: 0 });
    expect(state.score).toBe(0);
    reach(state, 'service');
  });

  it('court après son tir manqué', () => {
    const { active } = state;
    const events = strike(state, { playerId: active, kind: 'shot' }, SWING);
    events.push(...reach(state, 'service'));
    expect(events.filter(({ type }) => type === 'loose').every((event) => 'playerId' in event && event.playerId === active)).toBe(true);
    expect(state.active).toBe(active);
  });

  it('ne peut ni passer ni faire de super-tir, et garde son essai', () => {
    advance(state, () => state.tick === state.flight!.contactTick - SWING);
    const playerId = state.active;
    for (const target of [playerId, 0, 5, -1]) {
      step(state, [passTo(state, target), { playerId, kind: 'super', target }]);
    }
    expect(state.attemptUsed).toBe(false);
  });

  it('à plusieurs, on engage toujours par une passe', () => {
    const pair = online(2);
    lift(pair);
    advance(pair, () => pair.tick === pair.flight!.contactTick - SWING);
    step(pair, [{ playerId: pair.active, kind: 'shot' }]);
    expect(pair.attemptUsed).toBe(false);
  });
});

describe('départ', () => {
  /** Échange en cours, avec une cagnotte et le rebond déjà pris. */
  function rally(count = 4): GameState {
    const state = online(count);
    for (let i = 0; i < 3; i++) {
      if (i === 0) kickOff(state, others(state)[0]!);
      else strike(state, passTo(state, others(state)[i % (count - 1)]!));
    }
    state.bounceUsed = true;
    expect(state).toMatchObject({ phase: 'rally', multiplier: 2 });
    return state;
  }
  const series = ({ pot, multiplier, bounceUsed, score }: GameState) => ({ pot, multiplier, bounceUsed, score });

  it('de celui qui attend le ballon : un présent engage, la série continue', () => {
    const state = rally();
    const before = series(state);
    const leaver = state.active;
    removePlayer(state, leaver);
    expect(state.active).not.toBe(leaver);
    const events = reach(state, 'service');
    expect(events.at(-1)).toEqual({ type: 'service', playerId: state.active });
    expect(present(state)).toContain(state.active);
    expect(series(state)).toEqual(before);

    // Un engagement qui retombe ne la perd pas non plus.
    lift(state);
    reach(state, 'service');
    expect(series(state)).toEqual(before);
    kickOff(state, others(state)[0]!);
    strike(state, passTo(state, others(state)[0]!));
    expect(state.multiplier).toBe(before.multiplier + 1);
  });

  it('de celui qui engage', () => {
    for (const started of [false, true]) {
      const state = online(3);
      const leaver = state.active;
      if (started) step(state, [{ playerId: leaver, kind: 'roll' }]);
      removePlayer(state, leaver);
      reach(state, 'service');
      expect(present(state)).toContain(state.active);
      expect(state.serve).toBeNull();
      expect(has(kickOff(state, others(state)[0]!), 'kick')).toBe(true);
    }
  });

  it('du passeur, une fois sa passe partie : elle arrive', () => {
    const state = rally();
    const { from, contactTick } = state.flight!;
    removePlayer(state, from);
    const receiver = state.active;
    expect(state.flight).toMatchObject({ kind: 'pass', from, contactTick });
    expect(has(strike(state, passTo(state, others(state)[0]!)), 'kick')).toBe(true);
    expect(state.flight!.from).toBe(receiver);
  });

  it('du tireur : le tir va au bout, et compte', () => {
    const state = rally();
    const shooter = state.active;
    strike(state, { playerId: shooter, kind: 'shot' });
    const points = state.pot * state.multiplier;
    removePlayer(state, shooter);
    expect(state.phase).toBe('shot');
    expect(reach(state, 'service')).toContainEqual({ type: 'basket', playerId: shooter, points });
    expect(state.score).toBe(points);
    expect(present(state)).toContain(state.active);
  });

  it('de la cible d’une passe déjà demandée : le passeur retrouve son essai', () => {
    for (const kind of ['pass', 'super'] as const) {
      const state = rally();
      const target = others(state)[0]!;
      const { contactTick } = state.flight!;
      advance(state, () => state.tick === contactTick - SWING);
      step(state, [kind === 'pass' ? passTo(state, target) : { playerId: state.active, kind, target }]);
      expect(state.buffered).not.toBeNull();
      removePlayer(state, target);
      expect(state).toMatchObject({ buffered: null, attemptUsed: false, phase: 'rally' });
      step(state, [passTo(state, others(state)[0]!)]);
      expect(state.buffered).not.toBeNull();
    }
  });

  it('d’un spectateur : rien ne change', () => {
    const state = rally();
    const watcher = others(state).find((id) => id !== state.flight!.from)!;
    const before = structuredClone(state);
    removePlayer(state, watcher);
    expect(state).toEqual({ ...before, players: before.players.with(watcher, null) });
  });

  it.each(['shooter', 'target'] as const)('pendant un super-tir, à tous ses stades (%s)', (role) => {
    for (const stage of ['charge', 'flight', 'after', 'pause'] as const) {
      const state = rally();
      strike(state, { playerId: state.active, kind: 'super', target: others(state)[0]! });
      if (stage === 'after') advance(state, () => state.tick > state.superShot!.impactTick);
      else if (stage === 'pause') reach(state, 'pause');
      else advance(state, () => state.superShot!.stage === stage);
      removePlayer(state, state.superShot![role]);
      expect(state).toMatchObject({ phase: 'pause', superShot: null });
      reach(state, 'service');
      expect(present(state)).toContain(state.active);
    }
  });

  it('des autres : la cagnotte ne se vide qu’à l’entraînement qui suit, pas pendant l’échange', () => {
    const state = rally(2);
    const { pot, multiplier } = state;
    removePlayer(state, others(state)[0]!);
    expect(isAlone(state)).toBe(true);
    expect(state).toMatchObject({ phase: 'rally', pot, multiplier });
    // Le ballon arrivait : il peut encore le mettre dans la poubelle.
    strike(state, { playerId: state.active, kind: 'shot' });
    reach(state, 'pause');
    expect(state.score).toBeGreaterThan(0);

    const interrupted = rally(2);
    removePlayer(interrupted, interrupted.active);
    reach(interrupted, 'service');
    expect(interrupted).toMatchObject({ pot: 0, multiplier: 0 });
  });

  it('jamais du dernier', () => {
    const state = online(1);
    expect(() => removePlayer(state, state.active)).toThrow();
  });
});

describe('frappe vue à distance', () => {
  let state: GameState;
  let ideal: number;
  let command: Command & { kind: 'pass' };
  beforeEach(() => {
    state = online(3);
    kickOff(state, others(state)[0]!);
    ideal = state.flight!.contactTick - SWING;
    command = passTo(state, others(state)[0]!);
  });

  it('se juge au tick que le joueur voyait', () => {
    advance(state, () => state.tick === ideal + 14);
    step(state, [{ ...command, seenAt: ideal }]);
    expect(state.buffered?.quality).toBe('perfect');
  });

  it('arrivée après le contact, part aussitôt, avec la qualité de l’appui', () => {
    advance(state, () => state.tick === state.flight!.contactTick + 4);
    const events = step(state, [{ ...command, seenAt: ideal }]);
    expect(events).toContainEqual(expect.objectContaining({ type: 'kick', quality: 'perfect' }));
  });

  it('refusée si elle visait le vol précédent, ou suit de trop près la frappe', () => {
    advance(state, () => state.tick === ideal);
    const { startTick } = state.flight!;
    for (const seenAt of [startTick - 5, startTick + 5]) step(state, [{ ...command, seenAt }]);
    expect(state.attemptUsed).toBe(false);
  });
});

it.each(FIELDS)('tient bon quand on arrive et part à tout moment %s', (_name, field) => {
  const styles: PassStyle[] = ['normal', 'lob', 'direct'];
  const visited = new Set<string>();
  for (let seed = 0; seed < 24; seed++) {
    const dice = { rng: seed };
    const draw = (count: number) => Math.floor(nextRandom(dice) * count);
    const state = online(1, field, seed);
    let services = 0;
    for (let i = 0; i < 60 * TICK_RATE; i++) {
      if (draw(120) === 0) {
        const leaver = draw(MAX_PLAYERS);
        if (draw(2)) addPlayer(state, field);
        else if (state.players[leaver] && !isAlone(state)) {
          visited.add(`${state.phase}:${leaver === state.active}`);
          removePlayer(state, leaver);
        }
      }
      const playerId = state.active;
      const target = draw(MAX_PLAYERS);
      const near = state.flight !== null && Math.abs(state.flight.contactTick - SWING - state.tick) < 12;
      const commands: Command[] = [];
      if (state.phase === 'service') commands.push({ playerId, kind: 'roll' }, { playerId, kind: 'lift' });
      else if (near && draw(6) === 0) {
        const kind = draw(8);
        if (kind === 0) commands.push({ playerId, kind: 'super', target });
        else if (kind === 1 || isAlone(state)) commands.push({ playerId, kind: 'shot' });
        else commands.push({ playerId, kind: 'pass', target, style: styles[draw(3)]!, power: nextRandom(dice) });
      }
      if (has(step(state, commands), 'service')) services++;

      const { active, buffered, players, superShot } = state;
      expect(players[active]).toBeTruthy();
      if (superShot) expect(players[superShot.shooter] && players[superShot.target]).toBeTruthy();
      if (buffered && 'target' in buffered.command) expect(players[buffered.command.target]).toBeTruthy();
    }
    expect(services).toBeGreaterThan(5);
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
  }
  for (const phase of ['service', 'rally', 'shot', 'super', 'pause']) expect(visited).toContain(`${phase}:true`);
});
