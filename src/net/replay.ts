import { createTween, STEP_MS, type Controls, type Positions, type Show } from '../game/session';
import { shotTimeScale } from '../game/slowMotion';
import type { Field } from '../sim/field';
import { clamp } from '../sim/math';
import { judgeStrike, step } from '../sim/step';
import type { GameState } from '../sim/types';
import type { Notice } from './host';
import type { Order, Snapshot } from './protocol';

export interface ReplayOptions {
  first: Snapshot;
  field: Field;
  speed: number;
  me: number;
  controls: Controls;
  show: Show;
  notice: Notice;
  /** Envoie une commande au créateur. */
  play(order: Order): void;
  now: number;
}

export interface Replay {
  readonly state: GameState;
  readonly names: readonly (string | null)[];
  receive(snapshot: Snapshot, now: number): void;
  advance(now: number): void;
  positions(now: number): Positions;
  timeScale(): number;
}

/** Retard d'affichage en plus du trajet, pour absorber ses irrégularités. */
const BUFFER_MS = 30;
/** Le trajet se mesure sur le message le plus rapide de cette durée. */
const WINDOW_MS = 5000;
/** L'affichage rejoint un nouveau retard en accélérant ou en ralentissant de cette part, ou d'un coup au-delà de `JUMP_MS`. */
const SLEW = 0.1;
const JUMP_MS = 250;
/** Sans nouvel état, on ne prévoit pas la suite plus longtemps : l'image se fige. */
const MAX_GUESS_MS = 250;
/** Trop ancien pour être montré, après une longue absence. */
const STALE_MS = 500;
/** Une frappe que le créateur n'a pas confirmée dans ce délai a été refusée. */
const PENDING_MS = 1000;

/**
 * Rejoue chez l'invité la partie du créateur, avec un léger retard. Chaque état reçu remplace l'état local quand la
 * lecture atteint son instant. Entre deux, la simulation prévoit la suite, sans rien annoncer : seuls comptent les
 * événements du créateur.
 */
export function createReplay({ first, field, speed, me, controls, show, notice, play, now: start }: ReplayOptions): Replay {
  const complete = ({ state }: Snapshot): GameState => ({ ...state, obstacles: field.obstacles });
  let state = complete(first);
  let { names } = first;
  /** Instant de `state`, dans l'horloge du créateur comme tout ce qui suit. */
  let clock = first.clock;
  let newest = first.clock;
  const queue: Snapshot[] = [];
  const tween = createTween(state);

  /** Écart entre l'arrivée d'un message et son instant : le trajet, plus la différence entre les deux horloges. */
  let gaps = [{ at: start, gap: start - first.clock }];
  /** Écart entre maintenant et l'instant affiché. */
  let shift = start - first.clock + BUFFER_MS;
  let last = start;

  /** Ma frappe, partie chez le créateur mais pas encore confirmée. Elle ne concerne que l'affichage. */
  let pending: { buffered: NonNullable<GameState['buffered']>; startTick: number; until: number } | null = null;

  const timeScale = () => speed * shotTimeScale(state);
  const tickMs = () => STEP_MS / timeScale();
  const shown = (): GameState => (pending ? { ...state, buffered: pending.buffered, attemptUsed: true } : state);

  function settle(now: number): void {
    if (pending && (state.attemptUsed || state.flight?.startTick !== pending.startTick || now > pending.until)) pending = null;
  }

  function follow(now: number): void {
    const target = Math.min(...gaps.map(({ gap }) => gap)) + BUFFER_MS;
    const most = SLEW * (now - last);
    const change = target - shift;
    shift += Math.abs(change) > JUMP_MS ? change : Math.max(-most, Math.min(most, change));
    last = now;
  }

  /** Envoie ce que le joueur a demandé jusqu'à cet instant, daté du tick qu'il voyait. */
  function obey(time: number): void {
    controls.sync(shown());
    for (const command of controls.take(shown(), time)) {
      if (command.kind === 'roll' || command.kind === 'lift') {
        if (state.phase === 'service' && state.active === me) play({ kind: command.kind });
        continue;
      }
      if (command.kind === 'prepare') {
        // Le nouvel anneau viendra du créateur : lui seul sait si le coup est encore possible.
        play({ kind: command.kind, trick: command.trick });
        continue;
      }
      const quality = judgeStrike(shown(), command);
      if (!quality || !state.flight) continue;
      pending = { buffered: { command, quality }, startTick: state.flight.startTick, until: time + PENDING_MS };
      const { playerId, ...order } = command;
      play({ ...order, seenAt: state.tick });
    }
  }

  function adopt(snapshot: Snapshot, stale: boolean): void {
    const before = state.players;
    tween.mark(state);
    state = complete(snapshot);
    names = snapshot.names;
    state.players.forEach((player, id) => {
      if (id !== me && Boolean(player) !== Boolean(before[id])) notice(player ? 'joined' : 'left', names[id] ?? '');
    });
    if (!stale) for (const event of snapshot.events) show(event, state, snapshot.impact);
    // Au service, le ballon est replacé d'un coup : ne pas l'interpoler.
    if (snapshot.events.some(({ type }) => type === 'service')) tween.mark(state);
  }

  function foresee(): void {
    tween.mark(state);
    if (step(state, []).some(({ type }) => type === 'service')) tween.mark(state);
  }

  return {
    get state() {
      return shown();
    },
    get names() {
      return names;
    },
    timeScale,
    receive(snapshot, now) {
      queue.push(snapshot);
      newest = Math.max(newest, snapshot.clock);
      gaps = gaps.filter(({ at }) => now - at < WINDOW_MS);
      gaps.push({ at: now, gap: now - snapshot.clock });
    },
    advance(now) {
      follow(now);
      settle(now);
      const target = now - shift;
      for (;;) {
        const next = queue[0];
        const stale = next !== undefined && target - next.clock > STALE_MS;
        // Un état en retard passe aussi par ici : on le reprend, puis on rattrape.
        const due = next && (stale || next.state.tick <= state.tick + 1);
        const at = due ? next.clock : clock + tickMs();
        if (at > target || (!due && at > newest + MAX_GUESS_MS)) break;
        obey(at + shift);
        if (due) adopt(queue.shift()!, stale);
        else foresee();
        clock = at;
        settle(now);
      }
      controls.sync(shown());
    },
    positions: (now) => tween.at(state, clamp((now - shift - clock) / tickMs())),
  };
}
