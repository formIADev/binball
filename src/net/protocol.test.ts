import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, MAX_PLAYERS } from '../game/settings';
import { OPEN_FIELD } from '../sim/field';
import { addPlayer } from '../sim/roster';
import { createOnlineGame, step } from '../sim/step';
import { advance, kickOff } from '../sim/testing';
import type { GameEvent, GameState } from '../sim/types';
import { cleanName, makeCode, NAME_LENGTH, readCode, readGuestMessage, readHostMessage, type Snapshot } from './protocol';

function snapshotOf({ obstacles, ...state }: GameState, events: GameEvent[] = []): Snapshot & { type: 'state' } {
  return { type: 'state', clock: 1234.5, state, events, impact: { x: 0, y: 1, z: 0 }, names: ['Léa', null, null, null, null, null] };
}
function game(): GameState {
  const state = createOnlineGame(3, MAX_PLAYERS, OPEN_FIELD, 'normal');
  addPlayer(state, OPEN_FIELD);
  addPlayer(state, OPEN_FIELD);
  return state;
}

describe('état envoyé par le créateur', () => {
  it('ressort intact, à chaque moment de la partie', () => {
    const state = game();
    const mate = () => state.players.findIndex((player, id) => player && id !== state.active);
    const phases = new Set<string>();
    const check = (events: GameEvent[]) => {
      phases.add(state.phase);
      const message = snapshotOf(state, events);
      expect(readHostMessage(JSON.stringify(message))).toEqual(JSON.parse(JSON.stringify(message)));
    };
    kickOff(state, mate());
    check(step(state, [{ playerId: state.active, kind: 'prepare', trick: 'knee' }]));
    expect(state.flight!.trick).not.toBeNull();
    for (const kind of ['super', 'shot'] as const) {
      if (state.phase === 'service') kickOff(state, mate());
      const { contactTick } = state.flight!;
      advance(state, () => state.tick === contactTick - 18);
      check(step(state, [kind === 'super' ? { playerId: state.active, kind, target: mate(), seenAt: state.tick - 3 } : { playerId: state.active, kind }]));
      expect(state.buffered).not.toBeNull();
      advance(state, (latest) => {
        check(latest);
        return state.phase === 'service';
      });
    }
    expect([...phases].sort()).toEqual(['pause', 'rally', 'service', 'shot', 'super']);
  });

  it('raconte une passe au plafond', () => {
    const events: GameEvent[] = [{ type: 'ceiling', speed: 2.8 }, { type: 'loose', playerId: 0, cause: 'ceiling' }];
    expect(readHostMessage(JSON.stringify(snapshotOf(game(), events)))).toMatchObject({ events });
  });

  it('est rejeté s’il est faux ou absurde', () => {
    const valid = snapshotOf(game());
    expect(readHostMessage(JSON.stringify(valid))).not.toBeNull();
    const { state } = valid;
    const empty = state.players.findIndex((player) => !player);
    const wrong: object[] = [
      { active: empty },
      { active: 9 },
      { active: '0' },
      { tick: 1.5 },
      { tick: null },
      { phase: 'rally' },
      { phase: 'super' },
      { phase: 'triche' },
      { players: [] },
      { players: Array(500).fill(null) },
      { ball: { p: { x: 1e9, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 } } },
      { ball: null },
      { superShot: { shooter: 0, target: empty, strikeTick: 1, impactTick: 2, direction: { x: 0, y: 0, z: 0 }, stance: { x: 0, y: 0, z: 0 }, dodge: null, stage: 'charge' } },
      { buffered: { command: { playerId: state.active, kind: 'pass', target: empty, style: 'lob', power: 1 }, quality: 'good' } },
    ];
    for (const change of wrong) {
      expect(readHostMessage(JSON.stringify({ ...valid, state: { ...state, ...change } })), JSON.stringify(change)).toBeNull();
    }
    expect(readHostMessage(JSON.stringify({ ...valid, events: [{ type: 'basket', playerId: 0 }] }))).toBeNull();
    expect(readHostMessage(JSON.stringify({ ...valid, clock: undefined }))).toBeNull();
  });
});

describe('message d’un invité', () => {
  it('garde ce qui est connu, et rien d’autre', () => {
    const order = { kind: 'pass', target: 2, style: 'lob', power: 0.4, seenAt: 12 };
    expect(readGuestMessage(JSON.stringify({ type: 'play', order: { ...order, playerId: 4, __proto__: null, intrus: 1 } }))).toEqual({ type: 'play', order });
    expect(readGuestMessage(JSON.stringify({ type: 'play', order: { kind: 'shot' } }))).toEqual({ type: 'play', order: { kind: 'shot' } });
    for (const trick of ['scorpion', null]) {
      expect(readGuestMessage(JSON.stringify({ type: 'play', order: { kind: 'prepare', trick } }))).toEqual({ type: 'play', order: { kind: 'prepare', trick } });
    }
    expect(readGuestMessage(JSON.stringify({ type: 'play', order: { kind: 'prepare', trick: 'head' } }))).toBeNull();
    expect(readGuestMessage(JSON.stringify({ type: 'hello', version: 1, name: '  Zoé\n\u202e ' }))).toEqual({ type: 'hello', version: 1, name: 'Zoé' });
  });

  it('est ignoré s’il est illisible', () => {
    const order = { kind: 'pass', target: 2, style: 'lob', power: 0.4 };
    const wrong = [
      '', 'null', '[]', '3', '"hello"', '{', '{}', '{"type":"constructor"}', '{"type":"__proto__"}', '{"type":["ready"]}',
      ...[{ target: 6 }, { target: -1 }, { power: 2 }, { power: null }, { style: 'x' }, { seenAt: -1 }, { seenAt: 1.5 }, { kind: 'basket' }]
        .map((change) => JSON.stringify({ type: 'play', order: { ...order, ...change } })),
      JSON.stringify({ type: 'hello', version: 1, name: 'x'.repeat(1000) }),
      JSON.stringify({ type: 'hello', version: '1', name: 'Zoé' }),
    ];
    for (const raw of wrong) expect(readGuestMessage(raw), raw).toBeNull();
  });
});

it('accueille avec les réglages, seulement s’ils existent', () => {
  const { players, ...settings } = DEFAULT_SETTINGS;
  const welcome = { type: 'welcome', settings };
  expect(readHostMessage(JSON.stringify(welcome))).toEqual(welcome);
  expect(readHostMessage(JSON.stringify({ ...welcome, settings: { ...settings, speed: 100 } }))).toBeNull();
  expect(readHostMessage(JSON.stringify({ ...welcome, settings: { ...settings, venue: 'toit' } }))).toBeNull();
});

it('un pseudo tient sur une ligne et n’est jamais vide', () => {
  expect(cleanName('  Jean   Bon ')).toBe('Jean Bon');
  expect([...cleanName('👟'.repeat(40))]).toHaveLength(NAME_LENGTH);
  expect(cleanName(' \n\u200b')).toBe('Joueur');
});

it('un code se relit, même saisi en minuscules ou avec des espaces', () => {
  for (let i = 0; i < 200; i++) {
    const code = makeCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}$/);
    expect(readCode(` ${code.slice(0, 2).toLowerCase()} ${code.slice(2)}`)).toBe(code);
  }
  for (const wrong of ['', 'ABCD', 'ABCDEF', 'ABCD0', 'ABCDI', 'ABÇDE']) expect(readCode(wrong)).toBeNull();
});
