import { describe, expect, it } from 'vitest';
import { DT } from '../sim/config';
import { HALLWAY_FIELD, OPEN_FIELD } from '../sim/field';
import { createGame, step } from '../sim/step';
import { advance, has, kickOff, strike } from '../sim/testing';
import type { GameEvent, GameState } from '../sim/types';
import { createImpactListener, cuesFor } from './cues';
import { SOUND_FILES, SOUND_NAMES, SOUNDS, sortFiles } from './sounds';

const listener = (me: number | null = null, speed = 1) => ({ me, timeScale: () => speed });

const soundsOf = (events: readonly GameEvent[], state: GameState, me: number | null = null) =>
  events.flatMap((event) => cuesFor(event, state, listener(me)).map(({ sound }) => sound));

/** Engage, puis fait frapper le receveur avec `early` ticks d'avance. */
function rally(seed: number, kind: 'shot' | 'super', early = 0, field = OPEN_FIELD) {
  const state = createGame(seed, 5, field, 'normal');
  kickOff(state, 2);
  if (state.phase !== 'rally') return null;
  const playerId = state.active;
  const events = strike(state, kind === 'shot' ? { playerId, kind } : { playerId, kind, target: 0 }, early);
  return { state, events };
}

describe('sons des événements', () => {
  it('un tir finit dans la poubelle ou par un son de tir manqué, jamais les deux', () => {
    const outcomes = { basket: 0, missed: 0 };
    for (let seed = 1; seed <= 60; seed++) {
      const shot = rally(seed, 'shot', seed % 2 ? 0 : 20);
      if (!shot || !has(shot.events, 'kick')) continue;
      const { state, events } = shot;
      events.push(...advance(state, () => state.phase !== 'shot'));
      const heard = soundsOf(events, state).filter((sound) => sound === 'basket' || sound === 'missed');
      expect(heard, `graine ${seed}`).toHaveLength(1);
      outcomes[heard[0] as keyof typeof outcomes]++;
    }
    expect(outcomes.basket).toBeGreaterThan(5);
    expect(outcomes.missed).toBeGreaterThan(5);
  });

  it('le son de l’élan se termine à la frappe du super-tir', () => {
    const state = createGame(3, 5, OPEN_FIELD, 'normal');
    kickOff(state, 2);
    const playerId = state.active;
    const { contactTick } = state.flight!;
    advance(state, () => state.tick === contactTick - 18);
    step(state, [{ playerId, kind: 'super', target: 0 }]);
    let latest: GameEvent[] = [];
    advance(state, (events) => has((latest = events), 'superCharge'));
    const charge = cuesFor(latest.find(({ type }) => type === 'superCharge')!, state, listener(null, 0.75)).find(({ sound }) => sound === 'charge')!;
    const buffer = SOUNDS.charge.synth(8000).length / 8000;
    const wait = ((state.superShot!.strikeTick - state.tick) * DT) / 0.75;
    expect(buffer / charge.rate!).toBeCloseTo(wait, 3);
  });

  it('un coup spécial réussi est applaudi, pas une passe ordinaire ni un coup complètement raté', () => {
    const outcomes = { applauded: 0, flubbed: 0 };
    for (let seed = 1; seed <= 150; seed++) {
      for (const trick of ['knee', null] as const) {
        const state = createGame(seed, 5, OPEN_FIELD, 'expert');
        kickOff(state, 2);
        if (state.phase !== 'rally' || state.flight?.kind !== 'pass') continue;
        const playerId = state.active;
        step(state, [{ playerId, kind: 'prepare', trick }]);
        // En avance, donc parfois complètement ratée.
        const { contactTick } = state.flight;
        advance(state, () => state.tick === contactTick - 40);
        const events = step(state, [{ playerId, kind: 'pass', target: playerId === 4 ? 3 : 4, style: 'normal', power: 0.45 }]);
        if (!has(events, 'kick')) events.push(...advance(state, (latest) => has(latest, 'kick') || has(latest, 'miss')));
        const kick = events.find((event) => event.type === 'kick');
        if (!kick) continue;
        const applauded = soundsOf(events, state).includes('applause');
        const flubbed = has(events, 'flub');
        expect(applauded, `graine ${seed}`).toBe(kick.bonus > 1 && !flubbed);
        if (applauded) outcomes.applauded++;
        if (kick.bonus > 1 && flubbed) outcomes.flubbed++;
      }
    }
    expect(outcomes.applauded).toBeGreaterThan(5);
    expect(outcomes.flubbed).toBeGreaterThan(0);
  });

  it('la frappe du super-tir joue le son fabriqué et le fichier fourni ensemble', () => {
    const state = createGame(1, 5, OPEN_FIELD, 'normal');
    expect(soundsOf([{ type: 'superStrike', playerId: 0, target: 1 }], state)).toEqual(['strike', 'super']);
    expect(sortFiles(SOUND_FILES).variants.has('super')).toBe(true);
  });

  it('en ligne, « à toi » ne sonne que chez celui qui attend le ballon, et le « ding » chez celui qui frappe', () => {
    const state = createGame(1, 5, OPEN_FIELD, 'normal');
    const passer = state.active;
    const events = kickOff(state, 2).filter(({ type }) => type === 'kick');
    expect(events).toMatchObject([{ quality: 'perfect', target: 2 }]);
    expect(soundsOf(events, state, 2)).toEqual(['kick', 'turn']);
    expect(soundsOf(events, state, passer)).toEqual(['kick', 'perfect']);
    expect(soundsOf(events, state, 3)).toEqual(['kick']);
    expect(soundsOf(events, state)).toEqual(['kick', 'perfect']);
  });

  it('le suspense au rebord n’accompagne que des tirs qui entrent', () => {
    let gasps = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const shot = rally(seed, 'shot', 20);
      if (!shot || shot.state.phase !== 'shot') continue;
      const heard: string[] = [];
      for (let tick = 0; tick < 400 && shot.state.phase === 'shot'; tick++) heard.push(...soundsOf(step(shot.state, []), shot.state));
      if (!heard.includes('gasp')) continue;
      gasps++;
      expect(heard, `graine ${seed}`).toContain('basket');
      expect(heard).not.toContain('missed');
    }
    expect(gasps).toBeGreaterThan(3);
  });

  it('un super-tir pris dans le ventre fait crier la cible, et ne joue pas le son de série perdue', () => {
    const state = createGame(1, 5, OPEN_FIELD, 'normal');
    expect(soundsOf([{ type: 'superImpact', playerId: 1, outcome: 'hit' }], state)).toEqual(['hit', 'ouch']);
    expect(soundsOf([{ type: 'floor', lostPot: 0 }], state)).toContain('lost');
    const struck = rally(3, 'super')!;
    const events = advance(struck.state, (latest) => has(latest, 'floor'));
    expect(soundsOf(events.filter(({ type }) => type === 'floor'), struck.state)).toEqual(['bounce']);
  });

  it('un rebond fort s’entend plus qu’un rebond faible', () => {
    const state = createGame(1, 5, OPEN_FIELD, 'normal');
    const volume = (speed: number) => {
      state.ball.v.y = speed;
      return cuesFor({ type: 'bounce' }, state, listener())[0]!.volume;
    };
    expect(volume(2.5)).toBeGreaterThan(volume(1));
  });
});

it('une passe au plafond s’entend, d’autant plus qu’elle tape fort', () => {
  const state = createGame(1, 5, OPEN_FIELD, 'normal');
  const [soft, hard] = [2, 4].map((speed) => cuesFor({ type: 'ceiling', speed }, state, listener())[0]!);
  expect(soft).toMatchObject({ sound: 'bounce' });
  expect(soft!.volume).toBeGreaterThan(0.2);
  expect(hard!.volume).toBeGreaterThan(soft!.volume);
});

describe('chocs non annoncés', () => {
  /** Écoute la suite d'une partie, à 60 images par seconde. */
  function listenTo(state: GameState, ticks: number): string[] {
    const impacts = createImpactListener();
    const heard: string[] = [];
    for (let i = 0; i < ticks; i += 2) {
      if ([...step(state, []), ...step(state, [])].length) impacts.explain();
      const cue = impacts.listen(state, 2 * DT);
      if (cue) heard.push(cue.sound);
    }
    return heard;
  }

  it('un ballon en vol ne fait aucun bruit', () => {
    const state = createGame(1, 5, OPEN_FIELD, 'normal');
    kickOff(state, 2);
    expect(listenTo(state, state.flight!.contactTick - state.tick - 2)).toEqual([]);
  });

  it('un ballon perdu rebondit encore, de quelques coups', () => {
    const state = createGame(1, 5, HALLWAY_FIELD, 'normal');
    kickOff(state, 2);
    // Personne ne le reprend : premier rebond permis, puis série perdue.
    advance(state, (events) => has(events, 'floor'));
    const heard = listenTo(state, state.resumeTick - state.tick);
    expect(heard).toContain('bounce');
    expect(heard.length).toBeLessThan(10);
  });
});

describe('fichiers fournis', () => {
  it('chaque fichier de src/assets/sounds porte le nom d’un son du jeu', () => {
    expect(sortFiles(SOUND_FILES).unknown).toEqual([]);
  });

  it('range les variantes numérotées, et signale les noms inconnus', () => {
    const { variants, unknown } = sortFiles({
      '../assets/sounds/missed-1.mp3': 'a',
      '../assets/sounds/missed-2.mp3': 'b',
      '../assets/sounds/basket.ogg': 'c',
      '../assets/sounds/mised.mp3': 'd',
    });
    expect([...variants]).toEqual([['missed', ['a', 'b']], ['basket', ['c']]]);
    expect(unknown).toEqual(['mised.mp3']);
  });
});

describe('sons fabriqués', () => {
  const RATE = 48000;
  const synths = SOUND_NAMES.flatMap((name) => {
    const { synth } = SOUNDS[name];
    return synth ? [[name, synth] as const] : [];
  });

  it.each(synths)('%s ne sature pas, et finit sans claquer', (_, synth) => {
    const samples = synth(RATE);
    expect(samples.every((sample) => Math.abs(sample) <= 0.91)).toBe(true);
    expect(samples.some((sample) => Math.abs(sample) > 0.89)).toBe(true);
    expect(Math.abs(samples.at(-1)!)).toBeLessThan(0.1);
  });
});
