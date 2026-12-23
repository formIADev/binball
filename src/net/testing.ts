import type { Controls, Session } from '../game/session';
import { PASS_POWER } from '../sim/config';
import { OPEN_FIELD, type Field } from '../sim/field';
import { nextRandom } from '../sim/rng';
import { SWING } from '../sim/testing';
import type { Command, GameEvent, GameState } from '../sim/types';
import { joinGame } from './guest';
import { createHostSession, type HostSession } from './host';
import type { OnlineSettings } from './protocol';
import type { Link, Trouble } from './transport';

// Outils partagés par les tests du réseau : une horloge simulée, des liaisons imparfaites et des joueurs automatiques.

export const SETTINGS: OnlineSettings = { venue: 'room', speed: 1, difficulty: 'normal' };
/** Le créateur suit son minuteur, les invités leur écran à 60 images par seconde. */
const HOST_MS = 10;
const FRAME_MS = 1000 / 60;

export interface Conditions {
  /** Aller-retour, en ms. */
  rtt?: number;
  /** Retard supplémentaire d'un message, au plus, en ms. */
  jitter?: number;
}

/** Réseau simulé. Les messages y circulent en texte, comme en vrai, et restent dans l'ordre. */
export function createNetwork(seed = 1) {
  const dice = { rng: seed };
  let now = 1000;
  let pending: { at: number; run: () => void }[] = [];
  const later = (at: number, run: () => void) => {
    pending.push({ at, run });
    pending.sort((a, b) => a.at - b.at);
  };

  return {
    now: () => now,
    dice,
    later,
    /** Relie deux navigateurs. `cut` coupe tout sans prévenir personne, comme une panne de réseau. */
    connect({ rtt = 40, jitter = 0 }: Conditions = {}) {
      let open = true;
      let silent = false;
      const ends = [0, 1].map(() => ({ receive: (_: string) => {}, closed: () => {}, waiting: [] as string[], listening: false, busyUntil: 0 }));
      const linkTo = (own: number): Link => {
        const mine = ends[own]!;
        const other = ends[1 - own]!;
        return {
          send(message) {
            if (!open || silent) return;
            other.busyUntil = Math.max(other.busyUntil, now + rtt / 2 + jitter * nextRandom(dice));
            later(other.busyUntil, () => {
              if (silent) return;
              if (other.listening) other.receive(message);
              else other.waiting.push(message);
            });
          },
          close() {
            later(now + 250, () => {
              if (!open) return;
              open = false;
              if (!silent) for (const end of ends) end.closed();
            });
          },
          listen(receive, closed) {
            Object.assign(mine, { receive, closed, listening: true });
            for (const message of mine.waiting.splice(0)) receive(message);
          },
        };
      };
      return { host: linkTo(0), guest: linkTo(1), cut: () => void (silent = true) };
    },
    /** Avance l'horloge d'événement en événement. */
    async run(until: number) {
      while (pending[0] && pending[0].at <= until) {
        const { at, run } = pending.shift()!;
        now = Math.max(now, at);
        run();
        // Laisse avancer les promesses de l'entrée dans la partie.
        for (let i = 0; i < 4; i++) await null;
      }
      now = until;
    },
    clear: () => void (pending = []),
  };
}
export type Network = ReturnType<typeof createNetwork>;

export interface Bot extends Controls {
  me: number;
  /** Appuis faits, avec leur écart à l'appui idéal, en ticks. */
  readonly presses: { startTick: number; error: number; kind: Command['kind'] }[];
}

/** Joue seul, sur l'anneau qu'il voit. `error` tire au sort son écart à l'appui idéal, en ticks. */
export function createBot(dice: { rng: number }, error: () => number, shotShare = 0.1): Bot {
  let plan = { startTick: -1, tick: 0, error: 0, done: false };
  const presses: Bot['presses'] = [];
  return {
    me: -1,
    presses,
    sync() {},
    take(state) {
      const playerId = this.me;
      if (state.active !== playerId) return [];
      if (state.phase === 'service') {
        return state.serve ? (state.serve.liftTick === null ? [{ playerId, kind: 'lift' }] : []) : [{ playerId, kind: 'roll' }];
      }
      const { flight } = state;
      if (state.phase !== 'rally' || !flight || state.attemptUsed) return [];
      if (plan.startTick !== flight.startTick) {
        const late = Math.round(error());
        plan = { startTick: flight.startTick, tick: flight.contactTick - SWING + late, error: late, done: false };
      }
      if (plan.done || state.tick < plan.tick) return [];
      plan.done = true;
      const mates = state.players.flatMap((player, id) => (player && id !== playerId ? [id] : []));
      const target = mates[Math.floor(nextRandom(dice) * mates.length)];
      const shoot = target === undefined || (flight.kind !== 'lift' && nextRandom(dice) < shotShare);
      presses.push({ startTick: flight.startTick, error: plan.error, kind: shoot ? 'shot' : 'pass' });
      return [shoot ? { playerId, kind: 'shot' } : { playerId, kind: 'pass', target, style: 'normal', power: PASS_POWER.enough }];
    },
  };
}

export interface Seat {
  session: Session;
  bot: Bot;
  shown: GameEvent[];
  notices: string[];
  /** Pourquoi la partie s'est arrêtée, si c'est le cas. */
  trouble: Trouble | null;
  /** Le navigateur n'affiche et ne calcule plus rien. */
  frozen: boolean;
  cut(): void;
}

export interface Table {
  network: Network;
  host: Seat & { session: HostSession };
  /** Fait entrer un invité, et attend qu'il soit à sa place. */
  join(name: string, conditions?: Conditions, frame?: (state: GameState) => void): Promise<Seat>;
  wait(ms: number): Promise<void>;
}

/** Une partie en ligne complète, dont tous les joueurs sont automatiques. */
export function createTable({ seed = 1, field = OPEN_FIELD, error = () => 0, shotShare }: {
  seed?: number;
  field?: Field;
  error?: () => number;
  shotShare?: number;
} = {}): Table {
  const network = createNetwork(seed);
  const { now, dice, later } = network;
  const seatFor = (bot: Bot) => {
    const seat = { bot, shown: [] as GameEvent[], notices: [] as string[], trouble: null as Trouble | null, frozen: false, cut() {} };
    const options = {
      controls: bot,
      show: (event: GameEvent) => void seat.shown.push(event),
      notice: (kind: string, name: string) => void seat.notices.push(`${kind} ${name}`),
      now,
    };
    return { seat, options };
  };
  const beat = (seat: Seat, period: number, frame?: (state: GameState) => void) => {
    const next = () => {
      if (!seat.frozen) {
        seat.session.advance(now());
        frame?.(seat.session.state);
      }
      if (!seat.trouble) later(now() + period, next);
    };
    later(now() + period * nextRandom(dice), next);
  };
  const wait = (ms: number) => network.run(now() + ms);

  const own = seatFor(createBot(dice, error, shotShare));
  const session = createHostSession({ ...own.options, field, settings: SETTINGS, seed, name: 'Créateur' });
  own.seat.bot.me = session.me!;
  const host = Object.assign(own.seat, { session });
  beat(host, HOST_MS);

  return {
    network,
    host,
    wait,
    async join(name, conditions, frame) {
      const wire = network.connect(conditions);
      const { seat, options } = seatFor(createBot(dice, error, shotShare));
      let entered: Seat | null = null;
      let failure: unknown = null;
      joinGame({
        ...options, link: wire.guest, name,
        load: async () => field,
        ended: (trouble) => void (seat.trouble = trouble),
      }).then((session) => {
        seat.bot.me = session.me!;
        entered = Object.assign(seat, { session, cut: wire.cut });
        beat(entered, FRAME_MS, frame);
      }, (error: unknown) => {
        failure = error;
      });
      session.welcome(wire.host);
      for (let i = 0; i < 500 && !entered && !failure; i++) await wait(10);
      if (failure) throw failure;
      if (!entered) throw new Error('Toujours pas entré');
      return entered;
    },
  };
}
