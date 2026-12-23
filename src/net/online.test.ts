import { describe, expect, it } from 'vitest';
import { MAX_PLAYERS } from '../game/settings';
import { STEP_MS } from '../game/session';
import { HALLWAY_FIELD, OPEN_FIELD } from '../sim/field';
import { nextRandom } from '../sim/rng';
import type { GameEvent, GameState, Quality } from '../sim/types';
import { joinGame } from './guest';
import { PROTOCOL_VERSION, readHostMessage, type GuestMessage, type HostMessage } from './protocol';
import { createBot, createTable, type Conditions, type Seat, type Table } from './testing';

/** Écart humain à l'appui idéal : jusqu'à 100 ms. */
const human = (seed: number) => {
  const dice = { rng: seed };
  return () => (nextRandom(dice) - 0.5) * 24;
};
const present = ({ players }: GameState) => players.flatMap((player, id) => (player ? [id] : []));
/** Sans la frappe en attente, que l'invité affiche avant sa confirmation. */
const comparable = ({ obstacles, buffered, attemptUsed, ...state }: GameState) => structuredClone(state);
/** Événements en texte, sans dépendre de l'ordre de leurs champs. */
const story = (events: readonly GameEvent[]) => events.map((event) => JSON.stringify(event, Object.keys(event).sort())).join();

async function until(table: Table, condition: () => boolean, ms = 20_000): Promise<void> {
  for (let i = 0; i < ms / 10 && !condition(); i++) await table.wait(10);
  expect(condition()).toBe(true);
}

/** Liaison brute vers le créateur, pour lui envoyer n'importe quoi. */
function intruder(table: Table) {
  const { host, guest } = table.network.connect();
  const received: (HostMessage | null)[] = [];
  let closed = false;
  guest.listen((raw) => void received.push(readHostMessage(raw)), () => void (closed = true));
  table.host.session.welcome(host);
  return {
    received,
    link: guest,
    send: (message: GuestMessage) => guest.send(JSON.stringify(message)),
    get closed() {
      return closed;
    },
  };
}

describe('créateur et invités', () => {
  it.each([[40, 10], [80, 20], [150, 20]])('voient la même partie, avec %i ms d’aller-retour', async (rtt, jitter) => {
    for (const field of [OPEN_FIELD, HALLWAY_FIELD]) {
      const table = createTable({ seed: rtt, field, error: human(rtt) });
      // L'état du créateur au début de chaque tick.
      const truth = new Map<number, ReturnType<typeof comparable>>();
      const { bot } = table.host;
      const take = bot.take.bind(bot);
      bot.take = (state, time) => {
        truth.set(state.tick, comparable(state));
        return take(state, time);
      };
      let frames = 0;
      let latest = 0;
      let complete = false;
      const compare = (state: GameState) => {
        if (!complete) return;
        frames++;
        latest = state.tick;
        expect(comparable(state)).toEqual(truth.get(state.tick));
      };
      const guests = [await table.join('Léa', { rtt, jitter }, compare), await table.join('Tom', { rtt, jitter }, compare)];
      await table.wait(1000);
      complete = true;
      await table.wait(20_000);
      expect(frames).toBeGreaterThan(2000);
      // Le retard d'affichage : le trajet, plus de quoi absorber ses irrégularités.
      const behind = (table.host.session.state.tick - latest) * STEP_MS;
      expect(behind).toBeGreaterThan(rtt / 2);
      expect(behind).toBeLessThan(rtt / 2 + 30 + jitter + 40);

      for (const { shown, bot } of guests) {
        expect(bot.presses.length).toBeGreaterThan(0);
        expect(shown.length).toBeGreaterThan(15);
        expect(story(table.host.shown)).toContain(story(shown));
      }
    }
  });

  it('voient la même passe au plafond, et le même joueur courir après', async () => {
    const table = createTable({ seed: 4, error: human(4), shotShare: 0 });
    const truth = new Map<number, ReturnType<typeof comparable>>();
    let complete = false;
    const guests = [];
    for (const name of ['Léa', 'Tom']) {
      guests.push(await table.join(name, { rtt: 80, jitter: 20 }, (state) => {
        if (complete) expect(comparable(state)).toEqual(truth.get(state.tick));
      }));
    }
    for (const { bot } of [table.host, ...guests]) {
      const take = bot.take.bind(bot);
      bot.take = (state, time) => {
        if (bot === table.host.bot) truth.set(state.tick, comparable(state));
        return take(state, time).map((command) => (command.kind === 'pass' ? { ...command, style: 'lob', power: 1 } : command));
      };
    }
    await table.wait(1000);
    complete = true;
    await table.wait(30_000);
    for (const { shown } of guests) {
      expect(shown.filter(({ type }) => type === 'ceiling').length).toBeGreaterThan(3);
      expect(shown).toContainEqual(expect.objectContaining({ type: 'loose', cause: 'ceiling' }));
      expect(story(table.host.shown)).toContain(story(shown));
    }
  });

  it('retrouvent le même état après des retards bien plus grands que la marge', async () => {
    const table = createTable({ seed: 5, error: human(5) });
    const guest = await table.join('Léa', { rtt: 60, jitter: 200 });
    await table.wait(20_000);
    table.host.bot.take = guest.bot.take = () => [];
    await until(table, () => table.host.session.state.phase === 'service');
    await table.wait(1000);
    const strip = (state: GameState) => comparable({ ...state, tick: 0 });
    expect(strip(guest.session.state)).toEqual(strip(table.host.session.state));
  });
});

/** Part des appuis d'un invité que le créateur a joués, tous faits avec le même écart, et qualités annoncées. */
async function kept(conditions: Conditions, error: number): Promise<{ share: number; qualities: Set<Quality> }> {
  const qualities = new Set<Quality>();
  let presses = 0;
  let kicks = 0;
  for (let seed = 1; seed <= 2; seed++) {
    const table = createTable({ seed, error: () => error, shotShare: 0 });
    const guests = [await table.join('Léa', conditions), await table.join('Tom', conditions)];
    await table.wait(40_000);
    for (const { bot } of guests) {
      presses += bot.presses.length;
      for (const event of table.host.shown) {
        if (event.type !== 'kick' || event.playerId !== bot.me) continue;
        kicks++;
        qualities.add(event.quality);
      }
    }
  }
  expect(presses).toBeGreaterThan(30);
  return { share: kicks / presses, qualities };
}

describe('frappes à distance', () => {
  it('un coup spécial demandé par un invité est accepté, puis jugé sur l’anneau qu’il voit', async () => {
    const table = createTable({ seed: 3, shotShare: 0 });
    const guest = await table.join('Léa', { rtt: 80, jitter: 20 });
    const { bot } = guest;
    const take = bot.take.bind(bot);
    let asked = -1;
    bot.take = (state, time) => {
      const { active, flight, phase, tick } = state;
      if (active !== bot.me || phase !== 'rally' || !flight) return take(state, time);
      if (asked !== flight.startTick) {
        asked = flight.startTick;
        return [{ playerId: bot.me, kind: 'prepare', trick: 'knee' }];
      }
      // Le temps que le créateur réponde et que l'anneau se déplace.
      return tick - flight.startTick < 40 ? [] : take(state, time);
    };
    await table.wait(30_000);
    const tricks = table.host.shown.filter((event) => event.type === 'kick' && event.playerId === bot.me && event.bonus > 1);
    expect(tricks.length).toBeGreaterThan(5);
    for (const trick of tricks) expect(trick).toMatchObject({ touch: 'knee', quality: 'perfect' });
  });

  // Écart à l'appui idéal en ticks de 8,3 ms, et part minimale jouée. Au-delà, un appui tardif arrive trop tard.
  it.each([
    [40, 10, [[-10, 'good', 0.85], [0, 'perfect', 0.97], [6, 'perfect', 0.95], [12, 'good', 0.85]]],
    [80, 20, [[-10, 'good', 0.85], [0, 'perfect', 0.97], [6, 'perfect', 0.95], [9, 'good', 0.85]]],
    [150, 20, [[-10, 'good', 0.85], [0, 'perfect', 0.95]]],
  ] as const)('à %i ms d’aller-retour, gardent leur qualité', async (rtt, jitter, cases) => {
    for (const [error, quality, least] of cases) {
      const { share, qualities } = await kept({ rtt, jitter }, error);
      expect([...qualities], `appui à ${error} ticks`).toEqual([quality]);
      expect(share, `appui à ${error} ticks`).toBeGreaterThan(least);
    }
  });

  it('s’affichent aussitôt chez leur auteur, sans clignoter jusqu’au contact', async () => {
    const table = createTable({ seed: 2, error: () => -10, shotShare: 0 });
    let presses = 0;
    let waiting: number | null = null;
    let echoed = 0;
    const guest = await table.join('Léa', { rtt: 150 }, (state) => {
      const { presses: all } = guest.bot;
      if (all.length > presses) {
        presses = all.length;
        waiting = all.at(-1)!.startTick;
      }
      if (waiting === null) return;
      if (state.flight?.startTick !== waiting) waiting = null;
      else if (state.tick < state.flight.contactTick) {
        expect(state).toMatchObject({ attemptUsed: true, buffered: { command: { playerId: guest.bot.me } } });
        echoed++;
      }
    });
    await table.wait(20_000);
    expect(presses).toBeGreaterThan(5);
    // Dix ticks d'avance, plus l'élan : près de quinze images à chaque fois.
    expect(echoed).toBeGreaterThan(10 * presses);
  });

  it('refusées par le créateur, rendent la main à leur auteur', async () => {
    const table = createTable({ seed: 2 });
    const guest = await table.join('Léa');
    const { state } = table.host.session;
    await until(table, () => state.phase === 'rally' && state.active === guest.bot.me && state.flight!.kind === 'pass');
    guest.bot.take = () => [];
    await table.wait(500);
    // Le message se perd : rien n'est confirmé, et l'essai revient au bout d'un moment.
    guest.cut();
    guest.bot.take = () => [{ playerId: guest.bot.me, kind: 'super', target: table.host.bot.me }];
    await table.wait(50);
    guest.bot.take = () => [];
    expect(guest.session.state.attemptUsed).toBe(true);
    await table.wait(1500);
    expect(guest.session.state.buffered).toBeNull();
  });
});

describe('entrée', () => {
  it('chacun a sa place et son pseudo, et tous sont prévenus', async () => {
    const table = createTable();
    const guests: Seat[] = [];
    for (let i = 1; i < MAX_PLAYERS; i++) guests.push(await table.join(`Joueur ${i}`));
    await table.wait(500);
    const seats = [table.host, ...guests].map(({ session }) => session.me!);
    expect([...seats].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    for (const { session } of [table.host, ...guests]) {
      expect(session.names).toEqual(table.host.session.names);
      expect(session.names[table.host.session.me!]).toBe('Créateur');
      guests.forEach((guest, i) => expect(session.names[guest.session.me!]).toBe(`Joueur ${i + 1}`));
    }
    expect(table.host.notices).toEqual([1, 2, 3, 4, 5].map((i) => `joined Joueur ${i}`));
    expect(guests[2]!.notices).toEqual(['joined Joueur 4', 'joined Joueur 5']);
    await expect(table.join('De trop')).rejects.toMatchObject({ trouble: 'full' });
    expect(present(table.host.session.state)).toHaveLength(MAX_PLAYERS);
  });

  it('réserve la place de ceux qui chargent, sans jamais leur envoyer le ballon', async () => {
    const table = createTable();
    const loading = Array.from({ length: 5 }, () => intruder(table));
    for (const { send } of loading) send({ type: 'hello', version: PROTOCOL_VERSION, name: 'Lent' });
    await table.wait(30_000);
    expect(present(table.host.session.state)).toEqual([table.host.session.me]);
    expect(loading[0]!.received[0]).toMatchObject({ type: 'welcome', settings: { venue: 'room' } });
    await expect(table.join('De trop')).rejects.toMatchObject({ trouble: 'full' });
    // L'un renonce : sa place est à prendre.
    loading[0]!.link.close();
    await table.wait(500);
    await table.join('Léa');
    expect(present(table.host.session.state)).toHaveLength(2);
  });

  it('refuse une autre version du jeu', async () => {
    const table = createTable();
    const other = intruder(table);
    other.send({ type: 'hello', version: PROTOCOL_VERSION + 1, name: 'Vieux' });
    await table.wait(500);
    expect(other.received[0]).toEqual({ type: 'refused', reason: 'version' });
    expect(other.closed).toBe(true);
  });

  it('abandonne si le lieu ne se charge pas', async () => {
    const table = createTable();
    const wire = table.network.connect();
    const failure = joinGame({
      link: wire.guest, name: 'Léa', controls: createBot({ rng: 1 }, () => 0), show() {}, notice() {}, ended() {}, now: table.network.now,
      load: () => Promise.reject(new Error('décor')),
    }).catch((error: unknown) => error);
    table.host.session.welcome(wire.host);
    await table.wait(1000);
    expect(await failure).toEqual(new Error('décor'));
    expect(present(table.host.session.state)).toHaveLength(1);
  });

  it('ignore les messages invalides, et ne croit pas un invité qui se dit quelqu’un d’autre', async () => {
    const table = createTable();
    table.host.bot.take = () => [];
    const thief = intruder(table);
    thief.send({ type: 'hello', version: PROTOCOL_VERSION, name: 'Voleur' });
    await table.wait(200);
    thief.send({ type: 'ready' });
    await table.wait(200);
    const { state } = table.host.session;
    expect(present(state)).toHaveLength(2);
    const before = comparable({ ...state, tick: 0 });
    // Le créateur engage : personne ne peut le faire à sa place.
    for (const raw of ['', '{', '{"type":"play"}', '{"type":"state"}', JSON.stringify({ type: 'play', order: { kind: 'roll', playerId: state.active } })]) thief.link.send(raw);
    thief.send({ type: 'hello', version: PROTOCOL_VERSION, name: 'Encore' });
    thief.send({ type: 'ready' });
    await table.wait(500);
    expect(comparable({ ...state, tick: 0 })).toEqual(before);
    expect(table.host.session.names).not.toContain('Encore');
  });
});

describe('sortie', () => {
  it('d’un invité qui a le ballon : un autre engage, et la partie continue', async () => {
    const table = createTable({ shotShare: 0 });
    const leaver = await table.join('Léa');
    const other = await table.join('Tom');
    const { state } = table.host.session;
    await until(table, () => state.active === leaver.session.me && state.multiplier > 1);
    const { multiplier } = state;
    leaver.session.leave();
    await table.wait(100);
    expect(state.players[leaver.session.me!]).toBeNull();
    expect(table.host.notices.at(-1)).toBe('left Léa');
    expect(state.multiplier).toBeGreaterThanOrEqual(multiplier);
    await table.wait(200);
    expect(other.notices.at(-1)).toBe('left Léa');
    // Son pseudo reste connu : son dernier geste peut encore compter.
    expect(other.session.names[leaver.session.me!]).toBe('Léa');
    const kicks = table.host.shown.length;
    await table.wait(5000);
    expect(table.host.shown.length).toBeGreaterThan(kicks);
    expect(leaver.trouble).toBeNull();
  });

  it('d’un invité muet : après dix secondes, pas avant', async () => {
    const table = createTable();
    const guest = await table.join('Léa');
    guest.cut();
    await table.wait(8000);
    expect(present(table.host.session.state)).toHaveLength(2);
    await table.wait(4000);
    expect(present(table.host.session.state)).toHaveLength(1);
    expect(guest.trouble).toBe('lost');
  });

  it('du créateur : la partie s’arrête pour tous', async () => {
    const table = createTable();
    const guests = [await table.join('Léa'), await table.join('Tom')];
    table.host.session.leave();
    await table.wait(100);
    for (const { trouble } of guests) expect(trouble).toBe('host-left');
  });
});

describe('page ralentie ou figée', () => {
  it('onglet du créateur presque arrêté : la partie garde son rythme', async () => {
    const table = createTable({ error: human(3) });
    const guest = await table.join('Léa');
    const { session } = table.host;
    table.host.frozen = true;
    const before = session.state.tick;
    for (let i = 0; i < 15; i++) {
      await table.wait(1000);
      session.advance(table.network.now());
    }
    // Un peu moins de 120 ticks par seconde, selon les ralentis sur les tirs.
    expect(session.state.tick - before).toBeGreaterThan(15 * 120 * 0.85);
    expect(guest.trouble).toBeNull();
    expect(present(session.state)).toHaveLength(2);
  });

  it('créateur figé un moment : personne n’est exclu', async () => {
    const table = createTable();
    const guest = await table.join('Léa');
    table.host.frozen = true;
    await table.wait(9000);
    const { tick } = guest.session.state;
    await table.wait(500);
    // L'image se fige au lieu d'inventer la suite.
    expect(guest.session.state.tick).toBe(tick);
    table.host.session.advance(table.network.now());
    await table.wait(100);
    expect(present(table.host.session.state)).toHaveLength(2);
    expect(guest.trouble).toBeNull();
  });

  it('invité figé un moment : il rejoint le direct, sans revoir ce qu’il a manqué', async () => {
    const table = createTable();
    const guest = await table.join('Léa');
    await table.join('Tom');
    guest.frozen = true;
    const seen = guest.shown.length;
    const missed = table.host.shown.length;
    await table.wait(8000);
    guest.session.advance(table.network.now());
    expect(table.host.session.state.tick - guest.session.state.tick).toBeLessThan(30);
    expect(guest.shown.length - seen).toBeLessThan((table.host.shown.length - missed) / 3);
    expect(guest.session.state.score).toBe(table.host.session.state.score);
  });
});
