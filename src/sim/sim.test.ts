import { describe, expect, it } from 'vitest';
import { integrate, solveLaunch } from './ballistics';
import { enteredBin } from './collisions';
import { BALL, BIN, PASSES, PLAY, PLAYER_COUNT, ROOM, TICK_RATE, TIMING } from './config';
import { nextRandom } from './rng';
import { createGame, judgeTiming, step } from './step';
import type { Command, GameEvent, GameState, PassStyle } from './types';

const ids = Array.from({ length: PLAYER_COUNT }, (_, i) => i);
const pairs = ids.flatMap((from) => ids.filter((to) => to !== from).map((to) => [from, to] as const));

const styles = Object.keys(PASSES) as PassStyle[];
const passes = pairs.flatMap(([from, to]) => styles.map((style) => [style, from, to] as const));

type Play = { kind: 'pass'; target: number; style?: PassStyle } | { kind: 'shot' };

const run = (state: GameState, commands: Command[] = []) => step(state, commands);
const order = (state: GameState, play: Play): Command =>
  play.kind === 'pass' ? { style: 'normal', ...play, playerId: state.active } : { ...play, playerId: state.active };

/** Avance jusqu'à ce que la condition soit vraie, et renvoie les événements traversés. */
function advance(state: GameState, until: () => boolean, limit = 10 * TICK_RATE): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; !until(); i++) {
    if (i > limit) throw new Error(`Rien après ${limit} ticks (phase ${state.phase})`);
    events.push(...run(state));
  }
  return events;
}

const SWING = TIMING.swing * TICK_RATE;

/** Joue le ballon reçu avec un décalage en ticks par rapport à l'appui idéal. */
function playAt(state: GameState, play: Play, offset = 0): GameEvent[] {
  const contact = state.flight!.contactTick;
  const events = advance(state, () => state.tick === contact - SWING + offset);
  events.push(...run(state, [order(state, play)]));
  if (offset <= SWING) events.push(...advance(state, () => state.tick > contact));
  return events;
}

const serve = (state: GameState, target: number, style: PassStyle = 'normal') =>
  run(state, [order(state, { kind: 'pass', target, style })]);
const types = (events: GameEvent[]) => events.map((e) => e.type);

describe('balistique', () => {
  it('atteint la cible au nombre de ticks annoncé', () => {
    const from = { x: 3, y: 0.7, z: -1 };
    const to = { x: -2, y: 0.45, z: 2 };
    const { velocity, ticks } = solveLaunch(from, to, PLAY.shotApex);
    const ball = { p: { ...from }, v: velocity };
    for (let i = 0; i < ticks; i++) integrate(ball);
    expect(Math.hypot(ball.p.x - to.x, ball.p.y - to.y, ball.p.z - to.z)).toBeLessThan(1e-9);
  });

  it.each(passes)('la passe %s %i → %i évite la poubelle et le plafond', (style, from, to) => {
    const state = createGame(1);
    state.active = from;
    state.ball.p = { ...state.players[from]!.home, y: PLAY.kickHeight };
    serve(state, to, style);
    let highest = 0;
    const events = advance(state, () => {
      highest = Math.max(highest, state.ball.p.y);
      return state.tick === state.flight!.contactTick;
    });
    expect(events).toEqual([]);
    expect(highest).toBeLessThan(ROOM.height - BALL.radius);
  });

  it.each(styles)('laisse à un joueur qui réagit à l’anneau le temps de frapper (%s)', (style) => {
    const state = createGame(1);
    serve(state, 2, style);
    const ideal = state.flight!.contactTick - SWING;
    advance(state, () => state.phase === 'pause');
    expect((state.tick - ideal) / TICK_RATE).toBeGreaterThan(0.22);
  });
});

describe('panier', () => {
  it.each(ids)('un tir parfait marque depuis la position %i', (shooter) => {
    const state = createGame(7);
    state.active = (shooter + 1) % PLAYER_COUNT;
    state.ball.p = { ...state.players[state.active]!.home, y: PLAY.kickHeight };
    serve(state, shooter);
    playAt(state, { kind: 'shot' });
    const events = advance(state, () => state.phase === 'pause');
    expect(events).toContainEqual({ type: 'basket', playerId: shooter, points: 10 });
    // Le ballon reste dans la poubelle pendant toute la pause.
    advance(state, () => {
      if (state.phase === 'pause') {
        expect(Math.hypot(state.ball.p.x, state.ball.p.z)).toBeLessThan(BIN.topRadius);
        expect(state.ball.p.y).toBeLessThan(BIN.height + BALL.radius);
      }
      return state.phase === 'service';
    });
  });

  it('ne compte que la descente, dans l’ouverture', () => {
    const above = { x: 0, y: BIN.height + 0.02, z: 0 };
    const below = { x: 0, y: BIN.height - 0.02, z: 0 };
    const outside = BIN.topRadius + 0.01;
    expect(enteredBin(above, below)).toBe(true);
    expect(enteredBin(below, above)).toBe(false);
    expect(enteredBin({ ...above, x: outside }, { ...below, x: outside })).toBe(false);
  });
});

describe('règles', () => {
  it('donne la main au receveur dès la frappe', () => {
    const state = createGame(1);
    serve(state, 3);
    expect(state.active).toBe(3);
    expect(state.phase).toBe('rally');
  });

  it('impose une passe au service', () => {
    const state = createGame(1);
    expect(run(state, [order(state, { kind: 'shot' })])).toEqual([]);
    expect(state.phase).toBe('service');
  });

  it('ignore les commandes d’un joueur qui n’est pas actif', () => {
    const state = createGame(1);
    expect(run(state, [{ playerId: 2, kind: 'pass', target: 1, style: 'normal' }])).toEqual([]);
    expect(state.phase).toBe('service');
  });

  it('marque 280 points : service, 3 passes parfaites, panier', () => {
    const state = createGame(1);
    serve(state, 2);
    playAt(state, { kind: 'pass', target: 4 });
    playAt(state, { kind: 'pass', target: 1 });
    playAt(state, { kind: 'pass', target: 3 });
    playAt(state, { kind: 'shot' });
    expect([state.pot, state.multiplier]).toEqual([70, 4]);
    advance(state, () => state.phase === 'pause');
    expect(state.score).toBe(280);
    expect([state.pot, state.multiplier]).toEqual([0, 0]);
  });

  it('remet la série à zéro au sol, garde le score, et fait servir le dernier actif', () => {
    const state = createGame(1);
    state.score = 50;
    serve(state, 2);
    playAt(state, { kind: 'pass', target: 4 });
    const events = advance(state, () => state.phase === 'pause');
    expect(events).toContainEqual({ type: 'floor', lostPot: 10 });
    expect([state.pot, state.multiplier, state.score]).toEqual([0, 0, 50]);
    expect(types(advance(state, () => state.phase === 'service'))).toContain('service');
    expect(state.active).toBe(4);
  });

  it('frappe quand même après un appui très en avance, mais le premier appui fixe la qualité', () => {
    const state = createGame(1);
    serve(state, 2);
    const contact = state.flight!.contactTick;
    advance(state, () => state.tick === contact - 90);
    run(state, [order(state, { kind: 'pass', target: 4 })]);
    // Second appui, au moment parfait et vers un autre joueur : sans effet.
    advance(state, () => state.tick === contact - SWING);
    run(state, [order(state, { kind: 'pass', target: 1 })]);
    const events = advance(state, () => state.tick > contact);
    expect(events).toContainEqual({ type: 'kick', playerId: 2, kind: 'pass', style: 'normal', target: 4, quality: 'poor' });
  });

  it('ignore un double appui juste après la frappe, sans consommer l’essai', () => {
    const state = createGame(1);
    serve(state, 2);
    run(state, [order(state, { kind: 'pass', target: 4 })]);
    expect(state.attemptUsed).toBe(false);
  });

  it('garde un appui en avance jusqu’au contact', () => {
    const state = createGame(1);
    serve(state, 2);
    const contact = state.flight!.contactTick;
    const events = playAt(state, { kind: 'pass', target: 4 }, -10);
    expect(events).toContainEqual({ type: 'kick', playerId: 2, kind: 'pass', style: 'normal', target: 4, quality: 'good' });
    expect(state.flight!.startTick).toBe(contact);
  });

  it('frappe en retard depuis la position réelle du ballon', () => {
    const state = createGame(1);
    serve(state, 2);
    const events = playAt(state, { kind: 'pass', target: 4 }, SWING + 12);
    expect(types(events)).toContain('kick');
    expect(state.ball.p.y).toBeLessThan(PLAY.kickHeight - 0.2);
  });

  it('juge la qualité selon l’écart', () => {
    expect(judgeTiming(0)).toBe('perfect');
    expect(judgeTiming(-TIMING.perfect)).toBe('perfect');
    expect(judgeTiming(TIMING.good)).toBe('good');
    expect(judgeTiming(-1)).toBe('poor');
  });

  it('la passe directe est la plus rapide, la passe en cloche la plus lente', () => {
    const duration = (style: PassStyle) => {
      const state = createGame(1);
      serve(state, 2, style);
      return state.flight!.contactTick;
    };
    expect(duration('direct')).toBeLessThan(duration('normal') * 0.75);
    expect(duration('lob')).toBeGreaterThan(duration('normal') * 1.2);
  });

  it('chaque type de passe rapporte ses points, doublés si elle est parfaite', () => {
    const state = createGame(1);
    serve(state, 2, 'lob');
    playAt(state, { kind: 'pass', target: 4, style: 'direct' });
    expect(state.pot).toBe(5);
    playAt(state, { kind: 'pass', target: 1, style: 'lob' });
    expect(state.pot).toBe(5 + 30);
    playAt(state, { kind: 'shot' });
    expect(state.pot).toBe(5 + 30 + 10);
  });

  it('une passe en cloche reste à portée du receveur même si la frappe est limite', () => {
    for (let seed = 0; seed < 300; seed++) {
      const state = createGame(seed);
      serve(state, 2);
      playAt(state, { kind: 'pass', target: 4, style: 'lob' }, -30);
      expect(types(playAt(state, { kind: 'shot' }))).toContain('kick');
    }
  });

  it.each(styles)('une bonne passe reste toujours à portée du receveur (%s)', (style) => {
    for (let seed = 0; seed < 300; seed++) {
      const state = createGame(seed);
      serve(state, 2);
      playAt(state, { kind: 'pass', target: 4, style }, -10);
      const events = playAt(state, { kind: 'pass', target: 1 });
      expect(types(events)).toContain('kick');
    }
  });
});

describe('passe hors de portée', () => {
  it('signale le raté au contact, puis laisse tomber le ballon', () => {
    let missed = 0;
    for (let seed = 0; seed < 50; seed++) {
      const state = createGame(seed);
      serve(state, 2);
      playAt(state, { kind: 'pass', target: 4 }, -20);
      const events = playAt(state, { kind: 'shot' });
      if (types(events).includes('kick')) continue;
      missed++;
      expect(events).toContainEqual({ type: 'miss', playerId: 4 });
      expect(types(advance(state, () => state.phase === 'pause'))).toContain('floor');
    }
    expect(missed).toBeGreaterThan(0);
    expect(missed).toBeLessThan(25);
  });
});

describe('robustesse', () => {
  /** Partie jouée au hasard, à partir d'une graine. */
  function randomGame(seed: number, ticks: number): { state: GameState; events: GameEvent[]; longest: number } {
    const state = createGame(seed);
    const dice = { rng: seed ^ 0x5bd1e995 };
    const events: GameEvent[] = [];
    let since = 0;
    let longest = 0;
    for (let i = 0; i < ticks; i++) {
      const commands: Command[] = [];
      const wait = state.flight ? state.flight.contactTick - state.tick : 0;
      if (wait < 20 && nextRandom(dice) < 0.08) {
        const target = (state.active + 1 + Math.floor(nextRandom(dice) * 4)) % PLAYER_COUNT;
        const style = styles[Math.floor(nextRandom(dice) * styles.length)]!;
        commands.push(order(state, nextRandom(dice) < 0.6 ? { kind: 'pass', target, style } : { kind: 'shot' }));
      }
      const produced = step(state, commands);
      events.push(...produced);
      since = state.phase === 'service' || produced.some((e) => e.type === 'kick') ? 0 : since + 1;
      longest = Math.max(longest, since);
    }
    return { state, events, longest };
  }

  it('rejoue la même partie avec la même graine et les mêmes commandes', () => {
    const a = randomGame(42, 5000);
    const b = randomGame(42, 5000);
    expect(b.state).toEqual(a.state);
    expect(randomGame(43, 5000).state).not.toEqual(a.state);
  });

  it('a un état sérialisable en JSON', () => {
    const { state } = randomGame(3, 777);
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
  });

  it('ne reste jamais bloqué et garde le ballon dans la pièce', () => {
    let baskets = 0;
    let rims = 0;
    for (let seed = 0; seed < 200; seed++) {
      const { state, events, longest } = randomGame(seed, 6000);
      expect(longest / TICK_RATE).toBeLessThan(8);
      expect(Math.abs(state.ball.p.x)).toBeLessThanOrEqual(ROOM.halfX);
      expect(Math.abs(state.ball.p.z)).toBeLessThanOrEqual(ROOM.halfZ);
      baskets += events.filter((e) => e.type === 'basket').length;
      rims += events.filter((e) => e.type === 'rim').length;
    }
    expect(baskets).toBeGreaterThan(0);
    expect(rims).toBeGreaterThan(0);
  });
});
