import { describe, expect, it } from 'vitest';
import { integrate, passAim, passApex, solveLaunch } from './ballistics';
import { bodyAxis, collideBody, enteredBin } from './collisions';
import { BALL, BIN, BODY, PASS_POWER, PASSES, PLAY, PLAYER_COUNT, ROOM, SERVICE, SPECIALS, SUPER, TICK_RATE, TIMING, TOUCHES } from './config';
import { isSpecial, movePlayer, strain, toPlayerFrame } from './receive';
import { nextRandom } from './rng';
import { createGame, judgeTiming, step } from './step';
import { kickOff } from './testing';
import type { Command, GameEvent, GameState, PassStyle, Player, Quality, SpecialTouch, Strike, SuperShot, Touch } from './types';

const ids = Array.from({ length: PLAYER_COUNT }, (_, i) => i);
const pairs = ids.flatMap((from) => ids.filter((to) => to !== from).map((to) => [from, to] as const));

const styles = Object.keys(PASSES) as PassStyle[];
const passes = pairs.flatMap(([from, to]) => styles.map((style) => [style, from, to] as const));

type Play = { kind: 'pass'; target: number; style?: PassStyle; power?: number } | { kind: 'shot' } | { kind: 'super'; target: number };

const run = (state: GameState, commands: Command[] = []) => step(state, commands);
const order = (state: GameState, play: Play): Strike =>
  play.kind === 'pass' ? { style: 'normal', power: PASS_POWER.enough, ...play, playerId: state.active } : { ...play, playerId: state.active };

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

const types = (events: GameEvent[]) => events.map((e) => e.type);
/** Passe complètement ratée, au hasard : elle n'arrive jamais. Voir `chase.test.ts`. */
const flubbed = (events: GameEvent[]) => types(events).includes('flub');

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
    kickOff(state, to, style);
    let highest = 0;
    const events = advance(state, () => {
      highest = Math.max(highest, state.ball.p.y);
      return state.tick === state.flight!.contactTick;
    });
    expect(events).toEqual([]);
    expect(highest).toBeLessThan(ROOM.height - BALL.radius);
  });

  it.each(styles)('laisse à un joueur qui réagit à l’anneau le temps de frapper, quel que soit le geste (%s)', (style) => {
    for (let seed = 0; seed < 60; seed++) {
      const state = createGame(seed);
      // Sans rebond permis, la partie s'arrête dès que le ballon touche le sol.
      state.bounceUsed = true;
      kickOff(state, 2, style);
      const ideal = state.flight!.contactTick - SWING;
      advance(state, () => state.phase === 'pause');
      expect((state.tick - ideal) / TICK_RATE).toBeGreaterThan(0.22);
    }
  });
});

describe('panier', () => {
  it.each(ids)('un tir parfait marque depuis la position %i', (shooter) => {
    const state = createGame(7);
    state.active = (shooter + 1) % PLAYER_COUNT;
    kickOff(state, shooter);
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

  it('un tir parfait marque toujours, quel que soit le geste', () => {
    const touches = new Set<Touch>();
    for (let seed = 0; seed < 200; seed++) {
      const state = createGame(seed);
      kickOff(state, 1 + (seed % 4));
      touches.add(state.flight!.reception!.touch);
      playAt(state, { kind: 'shot' });
      expect(types(advance(state, () => state.phase === 'pause'))).toContain('basket');
    }
    expect(touches.size).toBe(Object.keys(TOUCHES).length);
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
    kickOff(state, 3);
    expect(state.active).toBe(3);
    expect(state.phase).toBe('rally');
  });

  it('ignore les commandes d’un joueur qui n’est pas actif', () => {
    const state = createGame(1);
    run(state, [{ playerId: 2, kind: 'roll' }]);
    expect(state.serve).toBeNull();
    kickOff(state, 2);
    advance(state, () => state.tick === state.flight!.contactTick - SWING);
    run(state, [{ playerId: 1, kind: 'pass', target: 3, style: 'normal', power: 0 }]);
    expect(state.attemptUsed).toBe(false);
  });

  it('marque 280 points : engagement, 3 passes parfaites, panier', () => {
    const state = createGame(1);
    kickOff(state, 2);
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
    state.bounceUsed = true;
    kickOff(state, 2);
    playAt(state, { kind: 'pass', target: 4 });
    const events = advance(state, () => state.phase === 'pause');
    expect(events).toContainEqual({ type: 'floor', lostPot: 10 });
    expect([state.pot, state.multiplier, state.score]).toEqual([0, 0, 50]);
    expect(types(advance(state, () => state.phase === 'service'))).toContain('service');
    expect(state.active).toBe(4);
  });

  it('frappe quand même après un appui très en avance, mais le premier appui fixe la qualité', () => {
    const state = createGame(1);
    kickOff(state, 2);
    const contact = state.flight!.contactTick;
    advance(state, () => state.tick === contact - 90);
    run(state, [order(state, { kind: 'pass', target: 4 })]);
    // Second appui, au moment parfait et vers un autre joueur : sans effet.
    advance(state, () => state.tick === contact - SWING);
    run(state, [order(state, { kind: 'pass', target: 1 })]);
    const events = advance(state, () => state.tick > contact);
    expect(events).toContainEqual({ type: 'kick', playerId: 2, kind: 'pass', style: 'normal', target: 4, power: PASS_POWER.enough, quality: 'poor', touch: 'foot' });
  });

  it('ignore un double appui juste après la frappe, sans consommer l’essai', () => {
    const state = createGame(1);
    kickOff(state, 2);
    run(state, [order(state, { kind: 'pass', target: 4 })]);
    expect(state.attemptUsed).toBe(false);
  });

  it('garde un appui en avance jusqu’au contact', () => {
    const state = createGame(1);
    kickOff(state, 2);
    const contact = state.flight!.contactTick;
    const events = playAt(state, { kind: 'pass', target: 4 }, -10);
    expect(events).toContainEqual({ type: 'kick', playerId: 2, kind: 'pass', style: 'normal', target: 4, power: PASS_POWER.enough, quality: 'good', touch: 'foot' });
    expect(state.flight!.startTick).toBe(contact);
  });

  it('frappe en retard depuis la position réelle du ballon', () => {
    const state = createGame(1);
    kickOff(state, 2);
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
      kickOff(state, 2, style);
      return state.flight!.contactTick - state.flight!.startTick;
    };
    expect(duration('direct')).toBeLessThan(duration('normal') * 0.75);
    expect(duration('lob')).toBeGreaterThan(duration('normal') * 1.2);
  });

  it('chaque type de passe rapporte ses points, doublés si elle est parfaite', () => {
    const state = createGame(1);
    kickOff(state, 2, 'lob');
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
      kickOff(state, 2);
      if (flubbed(playAt(state, { kind: 'pass', target: 4, style: 'lob' }, -30))) continue;
      expect(types(playAt(state, { kind: 'shot' }))).toContain('kick');
    }
  });

  it.each(styles)('une bonne passe reste toujours à portée du receveur (%s)', (style) => {
    for (let seed = 0; seed < 300; seed++) {
      const state = createGame(seed);
      kickOff(state, 2);
      if (flubbed(playAt(state, { kind: 'pass', target: 4, style }, -10))) continue;
      const events = playAt(state, { kind: 'pass', target: 1 });
      expect(types(events)).toContain('kick');
    }
  });
});

describe('engagement', () => {
  const roll = (state: GameState): Command => ({ playerId: state.active, kind: 'roll' });
  const lift = (state: GameState): Command => ({ playerId: state.active, kind: 'lift' });
  /** Ballon levé par une combinaison instantanée. */
  const lifted = (seed = 1) => {
    const state = createGame(seed);
    run(state, [roll(state), lift(state)]);
    advance(state, () => state.phase !== 'service');
    return state;
  };
  /** Distance entre le corps du serveur et le ballon. */
  const front = ({ ball }: GameState) => PLAY.circleRadius + BODY.offset - Math.hypot(ball.p.x, ball.p.z);

  it('attend au sol, sans limite de temps, et ne part ni sur une passe ni sur un tir', () => {
    const state = createGame(1);
    for (const play of [{ kind: 'pass', target: 2 }, { kind: 'shot' }] as const) {
      expect(run(state, [order(state, play)])).toEqual([]);
    }
    for (let i = 0; i < 5 * TICK_RATE; i++) expect(run(state)).toEqual([]);
    expect(state.phase).toBe('service');
    expect(state.ball.p.y).toBe(BALL.radius);
    expect(front(state)).toBeCloseTo(SERVICE.restFront);
  });

  it('se lève seulement après avoir été ramené', () => {
    const state = createGame(1);
    run(state, [lift(state)]);
    expect(state.serve).toBeNull();
    run(state, [roll(state)]);
    for (let i = 0; i < 3 * TICK_RATE; i++) run(state);
    expect(state.phase).toBe('service');
    expect(front(state)).toBeCloseTo(SERVICE.rolledFront);
    run(state, [lift(state)]);
    const events = advance(state, () => state.phase === 'rally');
    expect(events).toEqual([{ type: 'lift', playerId: 0 }]);
  });

  it('accepte une combinaison très rapide : le levé attend que le ballon arrive au pied', () => {
    const state = createGame(1);
    run(state, [roll(state)]);
    run(state, [lift(state)]);
    let last = front(state);
    advance(state, () => {
      expect(front(state)).toBeLessThanOrEqual(last + 1e-9);
      last = front(state);
      return state.serve!.liftTick === state.tick;
    });
    expect(last).toBeCloseTo(SERVICE.rolledFront);
    run(state);
    expect(state.phase).toBe('rally');
  });

  it('retombe au point de frappe, avec le temps de charger la passe à fond', () => {
    const state = lifted();
    const { startTick, contactTick } = state.flight!;
    expect((contactTick - startTick) / TICK_RATE - TIMING.swing).toBeGreaterThan(PASS_POWER.fullSeconds + 0.1);
    advance(state, () => state.tick === contactTick);
    const { home } = state.players[0]!;
    expect(Math.hypot(state.ball.p.x - home.x, state.ball.p.y - PLAY.kickHeight, state.ball.p.z - home.z)).toBeLessThan(1e-9);
  });

  it('impose une passe : un tir ne gâche pas l’essai, et le levé ne compte pas dans la série', () => {
    const state = lifted();
    const { contactTick } = state.flight!;
    advance(state, () => state.tick === contactTick - 2 * SWING);
    run(state, [order(state, { kind: 'shot' })]);
    expect(state.attemptUsed).toBe(false);
    const events = playAt(state, { kind: 'pass', target: 3 });
    expect(events).toContainEqual({ type: 'kick', playerId: 0, kind: 'pass', style: 'normal', target: 3, power: PASS_POWER.enough, quality: 'perfect', touch: 'foot' });
    expect([state.pot, state.multiplier]).toEqual([0, 0]);
  });

  it('manqué, il recommence avec le même joueur, sans rien perdre', () => {
    const state = lifted();
    state.score = 50;
    const events = advance(state, () => state.phase === 'service');
    expect(types(events)).toEqual(['fumble', 'service']);
    expect([state.active, state.score, state.serve]).toEqual([0, 50, null]);
    expect(front(state)).toBeCloseTo(SERVICE.restFront);
  });

  it('reste jouable quand le serveur revient de loin', () => {
    for (let seed = 0; seed < 200; seed++) {
      const state = createGame(seed);
      kickOff(state, 1 + (seed % 4), 'normal', 0);
      advance(state, () => state.phase === 'service');
      expect(types(kickOff(state, (state.active + 2) % PLAYER_COUNT))).toEqual(['lift', 'kick']);
    }
  });
});

describe('dosage d’une passe', () => {
  const { enough } = PASS_POWER;

  /** Passes au timing constant, après une passe bien dosée. */
  function sample(style: PassStyle, power: number, offset = 0, count = 400) {
    let missed = 0;
    let played = 0;
    let ticks = 0;
    let gap = 0;
    let top = 0;
    for (let seed = 0; seed < count; seed++) {
      const state = createGame(seed);
      kickOff(state, 1 + (seed % 4), 'lob');
      const target = (state.active + 1 + ((seed >> 2) % 4)) % PLAYER_COUNT;
      if (flubbed(playAt(state, { kind: 'pass', target, style, power }, offset))) continue;
      played++;
      const { startTick, contactTick, contactPoint } = state.flight!;
      const receiver = state.players[target]!;
      ticks += contactTick - startTick;
      gap += Math.hypot(contactPoint.x - receiver.home.x, contactPoint.z - receiver.home.z);
      const events = advance(state, () => {
        top = Math.max(top, Math.hypot(receiver.v.x, receiver.v.z));
        return state.tick > contactTick;
      });
      if (types(events).includes('miss')) missed++;
    }
    return { missed: missed / played, seconds: ticks / played / TICK_RATE, gap: gap / played, top };
  }

  it.each(styles)('trop faible, elle tombe court et le receveur sprinte pour la sauver (%s)', (style) => {
    const [tap, right] = [sample(style, 0), sample(style, enough)];
    expect(tap.gap).toBeGreaterThan(right.gap + 0.7);
    // Même hauteur, donc même durée, à ceci près que la jambe tendue touche le ballon plus bas.
    expect(Math.abs(tap.seconds - right.seconds)).toBeLessThan(0.08);
    expect(tap.top).toBeGreaterThan(right.top * 1.5);
    // Il la rattrape le plus souvent, mais jamais plus sûrement qu'une passe bien dosée.
    expect(right.missed).toBe(0);
    expect(tap.missed).toBeLessThan(0.35);
    expect(sample(style, 0, -25).missed).toBeGreaterThan(sample(style, enough, -25).missed);
  });

  it.each(styles)('trop forte, elle est plus rapide et plus risquée (%s)', (style) => {
    const [right, full] = [sample(style, enough), sample(style, 1)];
    expect(full.seconds).toBeLessThan(right.seconds * 0.9);
    expect(full.missed).toBeLessThan(0.18);
    expect(sample(style, 1, -25).missed).toBeGreaterThan(sample(style, enough, -25).missed + 0.1);
    // Le temps de frapper à son tour, même à fond.
    expect(full.seconds - TIMING.swing - TIMING.good).toBeGreaterThan(TIMING.ignoreAfterKick);
  });

  it('une passe courte rattrapée laisse un tir parfait marquer', () => {
    let saved = 0;
    for (let seed = 0; seed < 200; seed++) {
      const state = createGame(seed);
      kickOff(state, 1 + (seed % 4), 'normal', 0);
      if (types(playAt(state, { kind: 'shot' })).includes('miss')) continue;
      saved++;
      expect(types(advance(state, () => state.phase === 'pause'))).toContain('basket');
    }
    expect(saved).toBeGreaterThan(100);
  });

  it.each(styles)('même entre joueurs très proches, elle part vers l’avant (%s)', (style) => {
    const home = { x: 0, y: 0, z: 3 };
    for (const distance of [0.5, 1, 1.5, 3.5, 5.7]) {
      const aim = passAim({ x: distance, y: PLAY.kickHeight, z: 3 }, home, style, 0);
      expect(aim.x).toBeGreaterThan(0);
      expect(aim.x).toBeLessThan(distance * 0.7);
    }
  });

  it('après une passe courte perdue, le joueur est revenu à sa place pour servir', () => {
    for (let seed = 0; seed < 200; seed++) {
      const state = createGame(seed);
      kickOff(state, 1 + (seed % 4), 'normal', 0);
      advance(state, () => state.phase === 'service');
      const { p, home } = state.players[state.active]!;
      expect(Math.hypot(p.x - home.x, p.z - home.z)).toBeLessThan(0.5);
    }
  });

  it('se dose aussi à l’engagement, et la puissance reste bornée', () => {
    const flightAt = (power: number) => {
      const state = createGame(5);
      const events = kickOff(state, 2, 'normal', power);
      return { flight: state.flight, power: events.flatMap((e) => (e.type === 'kick' ? [e.power] : [])) };
    };
    expect(flightAt(1).flight!.contactTick).toBeLessThan(flightAt(enough).flight!.contactTick);
    expect(flightAt(9)).toEqual(flightAt(1));
    expect(flightAt(-9)).toEqual(flightAt(0));
  });
});

describe('réception', () => {
  /** Enchaîne des passes au hasard avec un timing constant, et relève chaque ballon au moment du contact. */
  function rally(seed: number, passes: number, early: number, style?: PassStyle) {
    const state = createGame(seed);
    const dice = { rng: seed ^ 0x2f6e2b1 };
    const receptions: { touch: Touch; strain: number; front: number; moved: number }[] = [];
    const next = () => {
      const target = (state.active + 1 + Math.floor(nextRandom(dice) * 4)) % PLAYER_COUNT;
      return { kind: 'pass' as const, target, style: style ?? styles[Math.floor(nextRandom(dice) * styles.length)]! };
    };
    while (receptions.length < passes) {
      if (state.phase === 'service') {
        const first = next();
        kickOff(state, first.target, first.style);
      }
      // Manqué, le ballon est encore en jeu jusqu'à ce qu'il touche le sol.
      if (state.phase !== 'rally' || state.flight!.kind === 'loose' || state.tick > state.flight!.contactTick) {
        run(state);
        continue;
      }
      const { contactTick, reception } = state.flight!;
      advance(state, () => state.tick === contactTick - SWING - early);
      run(state, [order(state, next())]);
      advance(state, () => state.tick === contactTick);
      const { p, home } = state.players[state.active]!;
      const { touch } = reception!;
      receptions.push({
        touch,
        strain: strain(p, touch, state.ball.p),
        front: toPlayerFrame(p, state.ball.p.x - p.x, state.ball.p.z - p.z).front,
        moved: Math.hypot(p.x - home.x, p.z - home.z),
      });
      run(state);
    }
    return receptions;
  }
  const seeds = Array.from({ length: 40 }, (_, seed) => seed);
  const share = (all: { touch: Touch }[], touch: Touch) => all.filter((r) => r.touch === touch).length / all.length;
  const lost = (all: { strain: number }[]) => all.filter((r) => r.strain > 1).length / all.length;
  const EARLY: Record<Quality, number> = { perfect: 0, good: 10, poor: 25 };

  it('oblige à s’adapter même quand la passe est parfaite', () => {
    const all = seeds.flatMap((seed) => rally(seed, 40, EARLY.perfect, 'normal'));
    expect(share(all, 'foot')).toBeGreaterThan(0.45);
    expect(share(all, 'stretch')).toBeGreaterThan(0.15);
    expect(share(all, 'thigh')).toBeGreaterThan(0.08);
    expect(all.reduce((sum, r) => sum + r.moved, 0) / all.length).toBeGreaterThan(0.15);
  });

  it('une suite de passes parfaites, de tous types, reste jouable', () => {
    const all = seeds.flatMap((seed) => rally(seed, 60, EARLY.perfect));
    expect(lost(all)).toBe(0);
  });

  it('tente de temps en temps un geste spécial, sans jamais manquer le ballon', () => {
    for (const style of styles) {
      for (const early of [EARLY.perfect, EARLY.poor]) {
        const specials = seeds.flatMap((seed) => rally(seed, 40, early, style)).filter((r) => isSpecial(r.touch));
        expect(lost(specials)).toBe(0);
      }
      const all = seeds.flatMap((seed) => rally(seed, 40, EARLY.perfect, style));
      const rate = all.filter((r) => isSpecial(r.touch)).length / all.length;
      expect(rate).toBeGreaterThan(0.08);
      expect(rate).toBeLessThan(0.3);
      // Trop tendue, une passe directe ne retombe pas sur la tête.
      for (const touch of SPECIALS.touches) expect(share(all, touch) > 0).toBe(touch !== 'head' || style !== 'direct');
    }
  });

  it('joue de la cuisse les ballons dans le corps', () => {
    const thighs = seeds.flatMap((seed) => rally(seed, 40, EARLY.good, 'normal')).filter((r) => r.touch === 'thigh');
    expect(Math.max(...thighs.map((r) => r.front))).toBeLessThan(0.05);
  });

  it('plus une passe limite rapporte, plus elle risque d’être perdue', () => {
    const risk = (style: PassStyle) => lost(seeds.flatMap((seed) => rally(seed, 50, EARLY.poor, style)));
    expect(risk('lob')).toBeLessThan(0.01);
    expect(risk('normal')).toBeGreaterThan(0.08);
    expect(risk('direct')).toBeGreaterThan(risk('normal'));
  });

  it('court avec de l’élan, moins vite en reculant, et s’arrête pile', () => {
    const start = (): Player => ({ home: { x: 0, y: 0, z: 3 }, p: { x: 0, y: 0, z: 3 }, v: { x: 0, y: 0, z: 0 } });
    const ticksTo = (z: number) => {
      const player = start();
      let ticks = 0;
      while (Math.abs(player.p.z - z) > 0.01) {
        movePlayer(player, { x: 0, y: 0, z });
        if (++ticks > 10 * TICK_RATE) throw new Error('N’arrive jamais');
      }
      for (let i = 0; i < TICK_RATE; i++) movePlayer(player, { x: 0, y: 0, z });
      expect(player.p.z).toBeCloseTo(z, 6);
      expect(Math.hypot(player.v.x, player.v.z)).toBeLessThan(1e-3);
      return ticks;
    };
    expect(ticksTo(3.9)).toBeGreaterThan(ticksTo(2.1));

    const player = start();
    movePlayer(player, { x: 0, y: 0, z: 2 });
    expect(Math.hypot(player.v.x, player.v.z)).toBeLessThan(PLAY.runSpeed / 10);
  });

  it('le ballon manqué bute sur le corps au lieu de le traverser', () => {
    const player: Player = { home: { x: 0, y: 0, z: 3 }, p: { x: 0, y: 0, z: 3 }, v: { x: 0, y: 0, z: 0 } };
    const front = 3 + BODY.offset - BODY.radius - BALL.radius;
    const incoming = { p: { x: 0, y: 0.8, z: front + 0.01 }, v: { x: 0, y: -2, z: 6 } };
    collideBody(incoming, player);
    expect(incoming.v.z).toBeCloseTo(-6 * BODY.bounce);
    const leaving = { p: { x: 0, y: 0.8, z: front + 0.01 }, v: { x: 0, y: 2, z: -6 } };
    collideBody(leaving, player);
    expect(leaving.v.z).toBe(-6);
  });
});

describe('gestes spéciaux', () => {
  /** Partie où le ballon d'engagement va être reçu avec ce geste. */
  function receiving(touch: SpecialTouch): GameState {
    for (let seed = 0; seed < 500; seed++) {
      const state = createGame(seed);
      kickOff(state, 2);
      if (state.flight!.reception!.touch === touch) return state;
    }
    throw new Error(`Aucune réception : ${touch}`);
  }

  it('une passe frappée plus haut que du pied laisse autant de temps au receveur', () => {
    const seconds = (from: number, style: PassStyle, power: number) =>
      solveLaunch({ x: 0, y: from, z: 3 }, { x: 3, y: PLAY.kickHeight, z: 0 }, passApex(from, style, power)).ticks / TICK_RATE;
    for (const style of styles) {
      for (const power of [0, PASS_POWER.enough, 0.7, 1]) {
        const usual = seconds(PLAY.kickHeight, style, power);
        for (const touch of SPECIALS.touches) {
          const special = seconds(TOUCHES[touch].height, style, power);
          // En cloche, le plafond limite la hauteur, mais le vol reste le plus long des trois.
          if (style === 'lob') expect(special).toBeGreaterThan(seconds(PLAY.kickHeight, 'normal', power));
          else expect(special).toBeGreaterThan(usual - 0.01);
        }
      }
    }
  });

  it.each(SPECIALS.touches)('ne change ni le gain ni la précision annoncée (%s)', (touch) => {
    const state = receiving(touch);
    const events = playAt(state, { kind: 'pass', target: 4 });
    expect(events).toContainEqual({ type: 'kick', playerId: 2, kind: 'pass', style: 'normal', target: 4, power: PASS_POWER.enough, quality: 'perfect', touch });
    expect([state.pot, state.multiplier]).toEqual([10, 1]);
    expect(TOUCHES[touch].spread).toBe(1);
  });

  it.each([
    ['head', 1.9, 'head'],
    ['head', 1.3, 'knee'],
    ['head', 0.8, 'foot'],
    ['knee', 1.1, 'knee'],
    ['knee', 0.8, 'foot'],
    ['heel', 0.4, 'heel'],
  ] as const)('raté, le ballon retombe devant le joueur, qui le joue encore selon sa hauteur (%s, %d m → %s)', (touch, height, played) => {
    const state = receiving(touch);
    const { contactTick } = state.flight!;
    expect(advance(state, () => state.tick > contactTick && state.ball.p.y < height)).toEqual([]);
    const { p } = state.players[2]!;
    const { front, side } = toPlayerFrame(p, state.ball.p.x - p.x, state.ball.p.z - p.z);
    expect(front + BODY.offset).toBeGreaterThan(0);
    expect(Math.abs(side)).toBeLessThan(TOUCHES[touch].reach);
    const events = run(state, [order(state, { kind: 'pass', target: 4 })]);
    expect(events).toMatchObject([{ type: 'kick', quality: 'poor', touch: played }]);
  });

  it('reconnaît un geste spécial sans dépendre de la liste réglable', () => {
    const special = (Object.keys(TOUCHES) as Touch[]).filter(isSpecial);
    expect(special).toEqual(['head', 'knee', 'heel']);
    expect(isSpecial('serve')).toBe(false);
  });

  it.each(SPECIALS.touches)('jamais frappé, le ballon finit au sol comme les autres (%s)', (touch) => {
    const state = receiving(touch);
    state.bounceUsed = true;
    expect(types(advance(state, () => state.phase === 'pause'))).toEqual(['floor']);
  });
});

describe('passe hors de portée', () => {
  it('signale le raté au contact, puis laisse tomber le ballon', () => {
    let missed = 0;
    for (let seed = 0; seed < 50; seed++) {
      const state = createGame(seed);
      kickOff(state, 2);
      if (flubbed(playAt(state, { kind: 'pass', target: 4 }, -20))) continue;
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

describe('super-tir', () => {
  /** Amène un ballon au joueur `shooter`, quel que soit le geste avec lequel il le reçoit. */
  function receivedBy(shooter: number, seed = 1, power: number = PASS_POWER.enough): GameState {
    const state = createGame(seed);
    state.active = (shooter + 1) % PLAYER_COUNT;
    kickOff(state, shooter, 'normal', power);
    return state;
  }

  /** Joue le super-tir jusqu'au service suivant, en imposant le choix de la cible. */
  function blast(state: GameState, target: number, dodge: SuperShot['dodge']): GameEvent[] {
    const events = playAt(state, { kind: 'super', target });
    state.superShot!.dodge = dodge;
    return [...events, ...advance(state, () => state.superShot === null)];
  }

  it.each(pairs)('de %i vers %i, le ballon finit toujours au sol, jamais dans la poubelle', (shooter, target) => {
    for (const dodge of [null, -1, 1] as const) {
      const state = receivedBy(shooter);
      const events = blast(state, target, dodge);
      expect(types(events)).toEqual(['superCharge', 'superStrike', 'superImpact', 'floor', 'service']);
      expect(events).toContainEqual({ type: 'superImpact', playerId: target, outcome: dodge ? 'dodged' : 'hit' });
      expect(events).toContainEqual({ type: 'floor', lostPot: 10 });
      expect(state).toMatchObject({ phase: 'service', active: target, score: 0, pot: 0, multiplier: 0 });
    }
  });

  it('part de la place du tireur, d’où qu’il ait reçu le ballon', () => {
    const touches = new Set<Touch>();
    for (let seed = 0; seed < 300; seed++) {
      const state = receivedBy(2, seed, [0, 0.3, PASS_POWER.enough, 1][seed % 4]);
      const { touch } = state.flight!.reception!;
      if (types(playAt(state, { kind: 'super', target: 4 })).includes('miss')) continue;
      touches.add(touch);
      advance(state, () => state.tick === state.superShot!.strikeTick);
      const { home, p } = state.players[2]!;
      expect(Math.hypot(p.x - home.x, p.z - home.z)).toBeLessThan(PLAY.stepRadius);
      expect(Math.hypot(state.ball.p.x - home.x, state.ball.p.y - SUPER.strikeHeight, state.ball.p.z - home.z)).toBeLessThan(1e-6);
    }
    expect(touches.size).toBe(Object.keys(TOUCHES).length);
  });

  it('esquivé, le ballon ne touche pas le corps', () => {
    for (const [shooter, target] of pairs) {
      for (const side of [-1, 1] as const) {
        const state = receivedBy(shooter);
        playAt(state, { kind: 'super', target });
        state.superShot!.dodge = side;
        advance(state, () => state.tick === state.superShot!.strikeTick + 1);
        const { impactTick } = state.superShot!;
        /** Distance la plus courte au passage, puis après un rebond éventuel sur le mur. */
        const nearest = { passing: Infinity, back: Infinity };
        advance(state, () => {
          const body = bodyAxis(state.players[target]!);
          const moment = state.tick < impactTick + 0.1 * TICK_RATE ? 'passing' : 'back';
          nearest[moment] = Math.min(nearest[moment], Math.hypot(state.ball.p.x - body.x, state.ball.p.z - body.z));
          return state.phase === 'pause';
        });
        expect(nearest.passing).toBeGreaterThan(BODY.radius + BALL.radius + 0.1);
        expect(nearest.back).toBeGreaterThan(BODY.radius + BALL.radius - 0.1);
      }
    }
  });

  it('la cible esquive d’elle-même de temps en temps, des deux côtés', () => {
    const drawn = { hit: 0, left: 0, right: 0 };
    const games = 600;
    for (let seed = 0; seed < games; seed++) {
      const state = receivedBy(2, seed);
      if (types(playAt(state, { kind: 'super', target: 4 })).includes('miss')) continue;
      const { dodge } = state.superShot!;
      drawn[dodge === null ? 'hit' : dodge < 0 ? 'left' : 'right']++;
      advance(state, () => state.superShot!.outcome !== null);
      expect(state.superShot!.outcome).toBe(dodge === null ? 'hit' : 'dodged');
    }
    expect((drawn.left + drawn.right) / games).toBeGreaterThan(SUPER.dodge.share - 0.08);
    expect((drawn.left + drawn.right) / games).toBeLessThan(SUPER.dodge.share + 0.08);
    expect(Math.min(drawn.left, drawn.right) / games).toBeGreaterThan(SUPER.dodge.share / 2 - 0.06);
  });

  it('pris dans le ventre, il fait reculer la cible, qui reste dans la zone de jeu', () => {
    for (const [shooter, target] of pairs) {
      const state = receivedBy(shooter);
      playAt(state, { kind: 'super', target });
      state.superShot!.dodge = null;
      advance(state, () => state.phase === 'pause');
      const { home, p } = state.players[target]!;
      const moved = Math.hypot(p.x - home.x, p.z - home.z);
      expect(moved).toBeGreaterThan(0.3);
      expect(moved).toBeLessThan(PLAY.stepRadius);
    }
  });

  it('se refait autant de fois qu’on veut', () => {
    const state = receivedBy(2);
    for (let i = 0; i < 6; i++) {
      const target = (state.active + 2) % PLAYER_COUNT;
      const events = blast(state, target, i % 2 ? 1 : null);
      expect(types(events)).toEqual(['superCharge', 'superStrike', 'superImpact', 'floor', 'service']);
      expect(state.active).toBe(target);
      kickOff(state, (target + 1) % PLAYER_COUNT);
    }
  });

  it('impose d’engager par une passe, et n’a pas lieu si le ballon est manqué', () => {
    const state = createGame(1);
    run(state, [{ playerId: 0, kind: 'roll' }, { playerId: 0, kind: 'lift' }]);
    advance(state, () => state.tick > 30 && state.phase === 'rally');
    advance(state, () => state.tick === state.flight!.contactTick - SWING);
    run(state, [order(state, { kind: 'super', target: 1 })]);
    expect(state).toMatchObject({ attemptUsed: false, buffered: null });

    let missed = 0;
    for (let seed = 0; seed < 200; seed++) {
      const short = receivedBy(2, seed, 0);
      if (!types(playAt(short, { kind: 'super', target: 4 })).includes('miss')) continue;
      missed++;
      expect(short.superShot).toBeNull();
    }
    expect(missed).toBeGreaterThan(0);
  });

  it('file bien plus vite qu’une passe', () => {
    for (const [shooter, target] of pairs) {
      const state = receivedBy(shooter);
      playAt(state, { kind: 'super', target });
      advance(state, () => state.superShot!.stance !== null);
      expect(Math.hypot(state.ball.v.x, state.ball.v.z)).toBeGreaterThan(11);
    }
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
      if (state.phase === 'service' && nextRandom(dice) < 0.1) {
        commands.push({ playerId: state.active, kind: nextRandom(dice) < 0.5 ? 'roll' : 'lift' });
      }
      if (wait < 20 && nextRandom(dice) < 0.08) {
        const target = (state.active + 1 + Math.floor(nextRandom(dice) * 4)) % PLAYER_COUNT;
        const style = styles[Math.floor(nextRandom(dice) * styles.length)]!;
        const choice = nextRandom(dice);
        commands.push(order(state, choice < 0.6 ? { kind: 'pass', target, style, power: nextRandom(dice) } : choice < 0.9 ? { kind: 'shot' } : { kind: 'super', target }));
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
    const outcomes = new Set<string>();
    for (let seed = 0; seed < 200; seed++) {
      const { state, events, longest } = randomGame(seed, 6000);
      expect(longest / TICK_RATE).toBeLessThan(8);
      expect(Math.abs(state.ball.p.x)).toBeLessThanOrEqual(ROOM.halfX);
      expect(Math.abs(state.ball.p.z)).toBeLessThanOrEqual(ROOM.halfZ);
      baskets += events.filter((e) => e.type === 'basket').length;
      rims += events.filter((e) => e.type === 'rim').length;
      for (const event of events) if (event.type === 'superImpact') outcomes.add(event.outcome);
    }
    expect(outcomes).toEqual(new Set(['hit', 'dodged']));
    expect(baskets).toBeGreaterThan(0);
    expect(rims).toBeGreaterThan(0);
  });
});
