import { MAX_PLAYERS } from '../game/settings';
import { createLocalSession, STEP_MS, type Controls, type Session, type Show } from '../game/session';
import type { Field } from '../sim/field';
import { addPlayer, removePlayer } from '../sim/roster';
import { createOnlineGame } from '../sim/step';
import type { Command, GameEvent, Vec3 } from '../sim/types';
import { PROTOCOL_VERSION, readGuestMessage, type GuestMessage, type HostMessage, type OnlineSettings, type Order } from './protocol';
import type { Link } from './transport';

/** Un joueur vient d'arriver ou de partir. */
export type Notice = (kind: 'joined' | 'left', name: string) => void;

export interface HostOptions {
  field: Field;
  settings: OnlineSettings;
  seed: number;
  name: string;
  controls: Controls;
  show: Show;
  notice: Notice;
  /** Horloge de `performance.now()`. */
  now(): number;
}

export interface HostSession extends Session {
  /** Accueille un navigateur qui vient de se connecter. */
  welcome(link: Link): void;
}

/** Sans rien de neuf à raconter, l'état part quand même à ce rythme. */
const STATE_MS = 100;
const ALIVE_MS = 1000;
/** Sans nouvelles depuis ce temps, un joueur est parti. */
export const SILENCE_MS = 10_000;
/** Bien plus long pendant qu'il charge le lieu : sa page ne répond plus. */
const LOADING_MS = 60_000;
/** Une page restée figée plus longtemps n'a rien pu entendre : ce silence-là ne compte pas. */
export const FROZEN_MS = 2000;
/** Rattrape même le retard d'un onglet caché, plutôt que de ralentir la partie de tous. */
const MAX_LAG_MS = 2000;
/** Un appui ne remonte pas plus loin dans le passé. */
const MAX_DELAY_MS = 250;

interface Guest {
  link: Link;
  name: string;
  /** `greeting` : il ne s'est pas présenté. `loading` : sa place est réservée, mais il n'est pas encore là. */
  stage: 'greeting' | 'loading' | 'playing';
  seat: number;
  heard: number;
}

/** Partie en ligne simulée ici, qui fait foi pour tous les invités. */
export function createHostSession({ field, settings, seed, name, controls, show, notice, now: readClock }: HostOptions): HostSession {
  const state = createOnlineGame(seed, MAX_PLAYERS, field, settings.difficulty);
  const me = state.active;
  const names: (string | null)[] = state.players.map((_, id) => (id === me ? name : null));
  const guests = new Set<Guest>();
  /** Commandes reçues, à appliquer au prochain tick. */
  let inbox: { playerId: number; order: Order }[] = [];
  const start = readClock();
  let clock = start;
  let lastState = start;
  let lastAlive = start;
  let lastAdvance = start;

  const game = createLocalSession({
    state,
    speed: settings.speed,
    // Le même pour tous : c'est du temps de jeu.
    slowMotion: () => true,
    controls: { sync: controls.sync, take: (_, time) => [...controls.take(state, time), ...takeInbox()] },
    show,
    now: start,
    maxLag: MAX_LAG_MS,
    ticked(tick) {
      ({ clock } = tick);
      if (tick.commands.length || tick.events.length) broadcast(tick.events, tick.ball);
    },
  });

  const send = ({ link }: Guest, message: HostMessage) => link.send(JSON.stringify(message));

  function broadcast(events: GameEvent[] = [], impact: Vec3 = state.ball.p): void {
    lastState = clock;
    const { obstacles, ...shared } = state;
    const message = JSON.stringify({ type: 'state', clock, state: shared, events, impact, names } satisfies HostMessage);
    for (const { link, stage } of guests) if (stage === 'playing') link.send(message);
  }

  function takeInbox(): Command[] {
    const orders = inbox;
    inbox = [];
    return orders.flatMap(({ playerId, order }) => timely(playerId, order) ?? []);
  }

  /** Un appui se juge au tick que l'invité voyait, dans des limites raisonnables. Null s'il visait un vol déjà fini. */
  function timely(playerId: number, order: Order): Command | null {
    if (order.kind === 'roll' || order.kind === 'lift' || order.kind === 'prepare') return { ...order, playerId };
    const { seenAt = state.tick } = order;
    if (state.flight && seenAt < state.flight.startTick) return null;
    const oldest = state.tick - Math.round((MAX_DELAY_MS / STEP_MS) * game.timeScale());
    return { ...order, playerId, seenAt: Math.min(state.tick, Math.max(oldest, seenAt)) };
  }

  function drop(guest: Guest): void {
    if (!guests.delete(guest)) return;
    guest.link.close();
    if (guest.stage !== 'playing') return;
    inbox = inbox.filter(({ playerId }) => playerId !== guest.seat);
    removePlayer(state, guest.seat);
    broadcast();
    notice('left', guest.name);
  }

  function refuse(guest: Guest, reason: 'version' | 'full'): void {
    send(guest, { type: 'refused', reason });
    drop(guest);
  }

  function greet(guest: Guest, { version, name }: Extract<GuestMessage, { type: 'hello' }>): void {
    if (version !== PROTOCOL_VERSION) return refuse(guest, 'version');
    // Le créateur, ceux qui jouent et ceux qui chargent encore.
    const taken = 1 + [...guests].filter(({ stage }) => stage !== 'greeting').length;
    if (taken >= MAX_PLAYERS) return refuse(guest, 'full');
    guest.name = name;
    guest.stage = 'loading';
    send(guest, { type: 'welcome', settings });
  }

  function seat(guest: Guest): void {
    const place = addPlayer(state, field);
    if (place === null) return refuse(guest, 'full');
    guest.seat = place;
    guest.stage = 'playing';
    names[place] = guest.name;
    send(guest, { type: 'seat', me: place });
    broadcast();
    notice('joined', guest.name);
  }

  function receive(guest: Guest, message: GuestMessage): void {
    guest.heard = readClock();
    // Sans attendre l'image suivante : chaque milliseconde compte pour une frappe tardive.
    advance(guest.heard);
    if (!guests.has(guest)) return;
    if (message.type === 'hello' && guest.stage === 'greeting') greet(guest, message);
    if (message.type === 'ready' && guest.stage === 'loading') seat(guest);
    if (message.type === 'play' && guest.stage === 'playing') inbox.push({ playerId: guest.seat, order: message.order });
    if (message.type === 'bye') drop(guest);
  }

  function advance(now: number): void {
    game.advance(now);
    if (clock - lastState >= STATE_MS) broadcast();

    const frozen = now - lastAdvance > FROZEN_MS;
    lastAdvance = now;
    if (frozen) for (const guest of guests) guest.heard = now;
    if (now - lastAlive < ALIVE_MS) return;
    lastAlive = now;
    for (const guest of [...guests]) {
      send(guest, { type: 'alive' });
      if (now - guest.heard > (guest.stage === 'loading' ? LOADING_MS : SILENCE_MS)) drop(guest);
    }
  }

  return {
    state,
    me,
    names,
    timeScale: game.timeScale,
    positions: game.positions,
    advance,
    hold: advance,
    welcome(link) {
      const guest: Guest = { link, name: '', stage: 'greeting', seat: -1, heard: readClock() };
      guests.add(guest);
      link.listen((raw) => {
        const message = readGuestMessage(raw);
        if (message && guests.has(guest)) receive(guest, message);
      }, () => drop(guest));
    },
    leave() {
      for (const guest of guests) {
        send(guest, { type: 'bye' });
        guest.link.close();
      }
      guests.clear();
    },
  };
}
