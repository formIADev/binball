import { BALL, BIN, DT, GRAVITY } from '../sim/config';
import { clamp } from '../sim/math';
import { isAlone } from '../sim/roster';
import type { GameEvent, GameState, Touch, Vec3 } from '../sim/types';
import type { SoundName } from './sounds';
import { CHARGE_SECONDS } from './synth';

/** Un son à jouer. `volume` multiplie celui du son dans `SOUNDS`, et `rate` est sa vitesse de lecture, 1 par défaut. */
export interface Cue {
  sound: SoundName;
  volume: number;
  rate?: number;
}

/** Vitesse d'impact, en m/s, à partir de laquelle un rebond a tout son volume. */
const LOUD_SPEED = 6;
/** Un choc plus faible ne s'entend pas : le ballon finit par rouler. */
const FAINT_SPEED = 0.8;

const loudness = (speed: number): number => clamp(speed / LOUD_SPEED);

const TOUCH_SOUNDS: Record<Touch, SoundName> = { foot: 'kick', stretch: 'kick', heel: 'kick', thigh: 'touch', knee: 'touch', head: 'touch', kiss: 'kiss', scorpion: 'kick' };

/** Qui écoute. `me` : sa place en ligne, ou null s'il contrôle tous les joueurs. */
export interface Listener {
  readonly me: number | null;
  /** Vitesse d'écoulement du jeu. */
  timeScale(): number;
}

/** Les sons d'un événement. `state` est l'état juste après. */
export function cuesFor(event: GameEvent, state: GameState, { me, timeScale }: Listener): Cue[] {
  /** En ligne, prévient que le ballon est pour moi. En solo, il l'est toujours. */
  const turn = (id: number | null): Cue[] => (me !== null && id === me ? [{ sound: 'turn', volume: 1 }] : []);
  const landing: Cue = { sound: 'bounce', volume: loudness(Math.abs(state.ball.v.y) / BALL.floorBounce) };
  switch (event.type) {
    case 'lift':
      return [{ sound: 'touch', volume: 0.4 }];
    case 'kick': {
      const strike: Cue = { sound: TOUCH_SOUNDS[event.touch], volume: event.power === null ? 0.9 : 0.55 + 0.45 * event.power };
      // Complètement ratée, la passe laisse le ballon libre : rien à applaudir.
      const passed = state.flight?.kind === 'pass';
      const cues = [strike];
      if (event.quality === 'perfect' && (me === null || me === event.playerId)) cues.push({ sound: 'perfect', volume: 1 });
      if (event.bonus > 1 && passed) cues.push({ sound: 'applause', volume: 1 });
      return passed ? [...cues, ...turn(event.target)] : cues;
    }
    case 'superCharge': {
      const seconds = ((state.superShot?.strikeTick ?? state.tick) - state.tick) * DT;
      return [
        { sound: TOUCH_SOUNDS[event.touch], volume: 0.5 },
        { sound: 'charge', volume: 1, rate: seconds > 0 ? (CHARGE_SECONDS / seconds) * timeScale() : 1 },
      ];
    }
    case 'superStrike':
      return [{ sound: 'strike', volume: 1 }, { sound: 'super', volume: 1 }];
    case 'superImpact':
      return event.outcome === 'hit' ? [{ sound: 'hit', volume: 1 }, { sound: 'ouch', volume: 1 }] : [{ sound: 'dodge', volume: 1 }];
    case 'rim': {
      const knock: Cue = { sound: 'rim', volume: loudness(event.speed) };
      // S'il allait ressortir, le tir serait déjà manqué, et le ballon libre.
      return state.phase === 'shot' ? [knock, { sound: 'gasp', volume: 1 }] : [knock];
    }
    case 'ceiling':
      return [{ sound: 'bounce', volume: loudness(event.speed) }];
    case 'basket':
      return [{ sound: 'basket', volume: 1 }];
    case 'bounce':
    case 'fumble':
      return [landing];
    case 'floor':
      // Un super-tir finit toujours au sol : il a déjà ses propres sons.
      return state.superShot ? [landing] : [landing, { sound: 'lost', volume: 1 }];
    case 'flub':
      return [{ sound: 'flub', volume: 1 }];
    case 'loose':
      return event.cause === 'shot' ? [{ sound: 'missed', volume: 1 }, ...turn(event.playerId)] : turn(event.playerId);
    case 'service':
      return isAlone(state) ? [] : turn(event.playerId);
    case 'miss':
      return [];
  }
}

/**
 * Entend les chocs que le jeu n'annonce pas, car ils n'y changent rien : sur un mur ou un meuble, et tous les
 * rebonds d'un ballon déjà perdu. Le ballon y change brusquement de vitesse.
 */
export function createImpactListener() {
  let before: Vec3 | null = null;
  return {
    /** Le jeu vient d'annoncer ce qui arrive au ballon : le changement de vitesse est déjà expliqué. */
    explain(): void {
      before = null;
    },
    /** À appeler à chaque image. `gameSeconds` : temps de jeu écoulé depuis la précédente. */
    listen({ ball: { p, v }, phase, superShot }: GameState, gameSeconds: number): Cue | null {
      const last = before;
      // Au sol avant l'engagement, ou enfoncé dans un ventre, le ballon est déplacé sans choc.
      before = phase === 'service' || (phase === 'super' && superShot?.stage !== 'dodged') ? null : { ...v };
      if (!last || !before) return null;
      const speed = Math.hypot(v.x - last.x, v.y - last.y + GRAVITY * gameSeconds, v.z - last.z) / (1 + BALL.floorBounce);
      // La pesanteur ne tombe pas juste sur la durée d'une image.
      if (speed < FAINT_SPEED + GRAVITY * DT) return null;
      const inBin = p.y < BIN.height + BALL.radius && Math.hypot(p.x, p.z) < BIN.topRadius + BALL.radius;
      return { sound: inBin ? 'rim' : 'bounce', volume: loudness(speed) };
    },
  };
}
