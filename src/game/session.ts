import { DT } from '../sim/config';
import { step } from '../sim/step';
import type { Command, GameEvent, GameState, Vec3 } from '../sim/types';
import { shotTimeScale } from './slowMotion';

/** Durée d'un tick à la vitesse normale. */
export const STEP_MS = DT * 1000;
/** Au-delà, on ralentit le jeu au lieu de rattraper (onglet en arrière-plan, gros à-coup). */
const MAX_LAG_MS = 100;

/** D'où viennent les commandes du joueur local. Voir `input/localController.ts`. */
export interface Controls {
  sync(state: GameState): void;
  /** Commandes dont l'instant est antérieur à `time`, à appliquer au tick courant. */
  take(state: GameState, time: number): Command[];
}

/** Montre un événement. `state` est l'état juste après, `ball` la position du ballon juste avant : au point d'impact. */
export type Show = (event: GameEvent, state: GameState, ball: Vec3) => void;

/** Ce qu'il y a à dessiner, entre deux ticks. Une place vide n'a pas de position. */
export interface Positions {
  ball: Vec3;
  players: (Vec3 | undefined)[];
}

/**
 * Une partie en cours, vue par l'affichage, qui ne sait pas si elle se joue ici ou chez un autre. Les instants
 * sont tous dans l'horloge de `performance.now()`.
 */
export interface Session {
  readonly state: GameState;
  /** Place du joueur local, ou null s'il les contrôle toutes à tour de rôle. */
  readonly me: number | null;
  /** Dernier pseudo connu à chaque place, même s'il est parti : son tir est peut-être encore en l'air. */
  readonly names: readonly (string | null)[];
  advance(now: number): void;
  /** Menu ouvert : fige la partie, et le temps passé ne se rattrapera pas. En ligne, elle continue. */
  hold(now: number): void;
  positions(now: number): Positions;
  /** Vitesse d'écoulement du jeu, ralenti compris. */
  timeScale(): number;
  leave(): void;
}

const mix = (a: Vec3, b: Vec3, t: number): Vec3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});

/** Retient les positions au début d'un tick, pour afficher un mouvement fluide jusqu'au suivant. */
export function createTween(initial: GameState) {
  const snapshot = ({ ball, players }: GameState): Positions => ({
    ball: { ...ball.p },
    players: players.map((player) => (player ? { ...player.p } : undefined)),
  });
  let previous = snapshot(initial);
  return {
    /** Position du ballon au début du tick. */
    get ball() {
      return previous.ball;
    },
    mark(state: GameState): void {
      previous = snapshot(state);
    },
    /** `alpha` : part du tick écoulée. Un nouveau venu apparaît directement à sa place. */
    at: ({ ball, players }: GameState, alpha: number): Positions => ({
      ball: mix(previous.ball, ball.p, alpha),
      players: players.map((player, id) => (player ? mix(previous.players[id] ?? player.p, player.p, alpha) : undefined)),
    }),
  };
}

export interface LocalOptions {
  state: GameState;
  speed: number;
  /** Faux si le système demande de réduire les animations. */
  slowMotion(): boolean;
  controls: Controls;
  show: Show;
  now: number;
  maxLag?: number;
  /** Appelé après chaque tick, dont `clock` est l'instant réel. `ball` : sa position juste avant. */
  ticked?(tick: { commands: readonly Command[]; events: GameEvent[]; clock: number; ball: Vec3 }): void;
}

/** Partie simulée ici, au rythme du temps réel. */
export function createLocalSession({ state, speed, slowMotion, controls, show, now: start, maxLag = MAX_LAG_MS, ticked }: LocalOptions): Session {
  const tween = createTween(state);
  /** Instant réel jusqu'auquel la simulation a avancé. */
  let clock = start;
  const timeScale = () => speed * (slowMotion() ? shotTimeScale(state) : 1);
  /** Durée réelle d'un tick. La vitesse du jeu et le ralenti étirent les ticks, la simulation n'en sait rien. */
  const tickMs = () => STEP_MS / timeScale();

  return {
    state,
    me: null,
    names: [],
    timeScale,
    advance(now) {
      clock = Math.max(clock, now - maxLag);
      while (clock + tickMs() <= now) {
        clock += tickMs();
        controls.sync(state);
        tween.mark(state);
        const { ball } = tween;
        const commands = controls.take(state, clock);
        const events = step(state, commands);
        for (const event of events) show(event, state, ball);
        // Au service, le ballon est replacé d'un coup : ne pas l'interpoler.
        if (events.some(({ type }) => type === 'service')) tween.mark(state);
        ticked?.({ commands, events, clock, ball });
      }
      controls.sync(state);
    },
    hold(now) {
      clock = now;
      controls.sync(state);
    },
    positions: (now) => tween.at(state, (now - clock) / tickMs()),
    leave() {},
  };
}
