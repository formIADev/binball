import { Camera } from '@babylonjs/core/Cameras/camera';
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { bodyAxis } from '../sim/collisions';
import { BIN, DT, PLAY } from '../sim/config';
import type { GameEvent, GameState, Vec3 } from '../sim/types';
import type { Stage } from './scene';

export interface CameraRig {
  /** Adopte aussitôt le point de vue d'un lieu. */
  settle(view: View): void;
  /** Secousses et effet de vitesse. */
  react(event: GameEvent): void;
  /** `seconds` est du temps réel : la caméra ne subit pas le ralenti. */
  update(state: GameState, ball: Vec3, seconds: number): void;
  /** Dans un plan serré, le point le plus lointain à garder net. Null dans le plan de jeu. */
  subject(): Vec3 | null;
  toScreen(x: number, y: number, z: number): ScreenPoint;
}

/** Position à l'écran, en pixels CSS, d'un point du monde. */
export interface ScreenPoint {
  x: number;
  y: number;
  /** Derrière la caméra, `x` et `y` n'ont pas de sens. */
  ahead: boolean;
}

interface Framing {
  position: Vec3;
  target: Vec3;
}

/** Point de vue du plan de jeu, propre à chaque lieu. */
export interface View {
  /** Décalage sur le côté. */
  side: number;
  height: number;
  /** Recul par rapport à la poubelle. */
  distance: number;
  /** Point regardé quand le jeu est au centre. */
  aim: Vec3;
  /** Si un joueur est plus près de la caméra que `from` (en z), elle recule de `rate` mètre par mètre d'écart. */
  stepBack: { from: number; rate: number };
  /** Champ vertical, en radians. */
  fov: number;
}

const LANDSCAPE_FOV = 0.78;
/** De haut, au-dessus des joueurs. */
export const HIGH_VIEW: View = { side: 0, height: 4.4, distance: 7.6, aim: { x: 0, y: 0.75, z: -0.4 }, stepBack: { from: -0.81 * PLAY.circleRadius, rate: 1.3 }, fov: LANDSCAPE_FOV };
/** Sous un plafond, dans l'axe du couloir, avec le grand angle d'un téléphone. */
export const HALLWAY_VIEW: View = { side: 0, height: 2.6, distance: 5, aim: { x: 0.15, y: 1, z: 0 }, stepBack: { from: 0, rate: 0.35 }, fov: 1.08 };

/** En dessous de ce format, on fixe le champ horizontal pour garder tous les joueurs à l'écran. */
const MIN_ASPECT = 1.65;

/** Réactivité des mouvements, en 1/s : plus c'est grand, plus la caméra est nerveuse. */
const FOLLOW_RATE = 3.5;
const SHOT_RATE = 6;
/** Après un panier, temps passé sur la poubelle avant de revenir au plan large. */
const BASKET_HOLD_SECONDS = 0.45;

const PERFECT_SHAKE = 0.5;
const BASKET_SHAKE = 0.7;
const FLOOR_SHAKE = 0.8;
/** Élargissement du champ au départ d'une passe directe. */
const DIRECT_PUNCH = 0.09;
/** Le même effet pour une passe à pleine puissance. */
const STRONG_PUNCH = 0.14;
const SUPER_SHAKE = 1;
const SUPER_PUNCH = 0.2;
/** Après un super-tir, la caméra quitte la cible ce temps avant le service suivant. */
const SUPER_LEAVE_SECONDS = 0.5;
/** Recul minimal devant un joueur, et marge à ses côtés. */
const SUPER_DISTANCE = 3.5;
const SUPER_MARGIN = 0.7;
/** Demi-largeur visible à un mètre, au format le plus étroit. */
const HALF_WIDTH = MIN_ASPECT * Math.tan(LANDSCAPE_FOV / 2);

const CENTER: Vec3 = { x: 0, y: PLAY.kickHeight, z: 0 };

/** Quand des joueurs sont au premier plan, la caméra recule pour les garder dans l'image. */
const stepBack = (view: View, { players }: GameState) => view.stepBack.rate * Math.max(0, view.stepBack.from - Math.min(...players.map((player) => player?.home.z ?? Infinity)));

/**
 * Plan de jeu : glisse vers l'action sans jamais sortir un joueur du cadre. La caméra
 * reste du même côté de la pièce, pour que la gauche et la droite ne s'inversent pas.
 */
function followFraming(view: View, ball: Vec3, player: Vec3, back = 0): Framing {
  let x = (ball.x + player.x) / 2;
  let z = (ball.z + player.z) / 2;
  // Un ballon perdu peut rouler jusqu'aux murs : ne pas l'y suivre.
  const scale = Math.min(1, PLAY.circleRadius / (Math.hypot(x, z) || 1));
  x *= scale;
  z *= scale;
  return {
    position: { x: view.side + 0.3 * x, y: view.height, z: -view.distance - back + 0.18 * z },
    target: { x: view.aim.x + 0.24 * x, y: view.aim.y + 0.1 * (ball.y - PLAY.kickHeight), z: view.aim.z + 0.12 * z },
  };
}

/** Plan de tir : serré sur la poubelle, avec le ballon dans le cadre. */
function shotFraming(ball: Vec3): Framing {
  return {
    position: { x: 0.35 * ball.x, y: 2.7, z: -4.3 },
    target: { x: 0.35 * ball.x, y: 0.55 + 0.35 * (ball.y - BIN.height), z: 0.25 * ball.z },
  };
}

/**
 * Plan de super-tir, plus bas et plus serré que le plan de jeu. Le tir est trop rapide pour être
 * suivi : le tireur et sa cible sont cadrés ensemble dès l'élan, puis la cible seule.
 */
function superFraming({ superShot, players }: GameState): Framing | null {
  if (!superShot) return null;
  const target = bodyAxis(players[superShot.target]!);
  const actors = superShot.stage === 'charge' || superShot.stage === 'flight' ? [bodyAxis(players[superShot.shooter]!), target] : [target];
  const x = actors.reduce((sum, actor) => sum + actor.x, 0) / actors.length;
  const z = actors.reduce((sum, actor) => sum + actor.z, 0) / actors.length;
  const back = actors.map((actor) => actor.z - Math.max(SUPER_DISTANCE, (Math.abs(actor.x - x) + SUPER_MARGIN) / HALF_WIDTH));
  // Vers le milieu de la pièce : dans l'axe, un joueur du premier plan boucherait la vue.
  return { position: { x: 0.35 * x, y: 2.1, z: Math.min(...back) }, target: { x, y: 0.95, z } };
}

/** Celui des deux acteurs du super-tir qui est au fond de la pièce. */
function farthest({ superShot, players }: GameState): Vec3 {
  const [shooter, target] = [bodyAxis(players[superShot!.shooter]!), bodyAxis(players[superShot!.target]!)];
  return shooter.z > target.z ? shooter : target;
}

export function createCameraRig({ engine, scene }: Stage, canvas: HTMLCanvasElement): CameraRig {
  const camera = new TargetCamera('camera', Vector3.Zero(), scene);
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  let view = HIGH_VIEW;
  let baseFov = view.fov;
  const fit = () => {
    engine.resize();
    const aspect = engine.getRenderWidth() / engine.getRenderHeight();
    const narrow = aspect < MIN_ASPECT;
    camera.fovMode = narrow ? Camera.FOVMODE_HORIZONTAL_FIXED : Camera.FOVMODE_VERTICAL_FIXED;
    baseFov = narrow ? 2 * Math.atan(Math.tan(view.fov / 2) * MIN_ASPECT) : view.fov;
    camera.fov = baseFov;
  };
  fit();
  window.addEventListener('resize', fit);

  const start = followFraming(view, CENTER, CENTER);
  const position = createSpring(start.position);
  const target = createSpring(start.target);
  const aim = new Vector3();

  let clock = 0;
  let trauma = 0;
  let punch = 0;
  let hold = 0;
  let subject: Vec3 | null = null;

  return {
    subject: () => subject,
    settle(next) {
      view = next;
      fit();
      const framing = followFraming(view, CENTER, CENTER);
      position.jump(framing.position);
      target.jump(framing.target);
    },
    react(event) {
      if (calm.matches) return;
      const shake = (strength: number) => {
        trauma = Math.max(trauma, strength);
      };
      if (event.type === 'kick' && event.quality === 'perfect') shake(PERFECT_SHAKE);
      if (event.type === 'kick') {
        punch = Math.max(punch, event.style === 'direct' ? DIRECT_PUNCH : 0, STRONG_PUNCH * (event.power ?? 0));
      }
      if (event.type === 'superStrike') {
        shake(SUPER_SHAKE);
        punch = SUPER_PUNCH;
      }
      if (event.type === 'superImpact' && event.outcome === 'hit') shake(SUPER_SHAKE);
      if (event.type === 'rim' || event.type === 'ceiling') shake(Math.min(0.7, 0.3 + event.speed / 10));
      if (event.type === 'floor') shake(FLOOR_SHAKE);
      if (event.type === 'basket') {
        shake(BASKET_SHAKE);
        hold = BASKET_HOLD_SECONDS;
      }
    },

    update(state, ball, seconds) {
      clock += seconds;
      hold = Math.max(0, hold - seconds);
      trauma = Math.max(0, trauma - 1.9 * seconds);
      punch *= Math.exp(-6 * seconds);

      const onBin = state.phase === 'shot' || hold > 0;
      const leaving = state.phase === 'pause' && (state.resumeTick - state.tick) * DT < SUPER_LEAVE_SECONDS;
      const blast = leaving ? null : superFraming(state);
      const framing = calm.matches
        ? followFraming(view, CENTER, CENTER, stepBack(view, state))
        : blast ?? (onBin ? shotFraming(ball) : followFraming(view, ball, state.players[state.active]!.p, stepBack(view, state)));
      subject = calm.matches ? null : blast ? farthest(state) : onBin ? { x: 0, y: BIN.height, z: 0 } : null;
      // Le retour après un tir garde le rythme rapide jusqu'au service suivant.
      // Un tir manqué aussi : il faut voir tout de suite qui court après le ballon.
      const quick = onBin || blast || state.phase === 'pause' || state.flight?.kind === 'loose';
      const rate = quick ? SHOT_RATE : FOLLOW_RATE;
      position.follow(framing.position, rate, seconds);
      target.follow(framing.target, rate, seconds);

      const amplitude = 0.16 * trauma * trauma;
      aim.set(
        target.value.x + amplitude * Math.sin(clock * 61),
        target.value.y + amplitude * Math.sin(clock * 47 + 1),
        target.value.z,
      );
      camera.position.set(position.value.x, position.value.y, position.value.z);
      camera.setTarget(aim);
      camera.fov = baseFov * (1 + punch);
    },

    toScreen(x, y, z) {
      const viewport = camera.viewport.toGlobal(canvas.clientWidth, canvas.clientHeight);
      const world = new Vector3(x, y, z);
      const point = Vector3.Project(world, Matrix.IdentityReadOnly, scene.getTransformMatrix(), viewport);
      const { z: depth } = Vector3.TransformCoordinates(world, scene.getViewMatrix());
      return { x: point.x, y: point.y, ahead: depth > camera.minZ };
    },
  };
}

/** Ressort amorti sans rebond : la vitesse reste continue quand la cible saute d'un joueur à l'autre. */
function createSpring(initial: Vec3) {
  const value = { ...initial };
  const velocity = { x: 0, y: 0, z: 0 };
  return {
    value: value as Readonly<Vec3>,
    jump(goal: Vec3): void {
      Object.assign(value, goal);
      Object.assign(velocity, { x: 0, y: 0, z: 0 });
    },
    follow(goal: Vec3, rate: number, seconds: number): void {
      for (const axis of ['x', 'y', 'z'] as const) {
        // Solution exacte, donc stable même quand une image dure longtemps.
        const gap = value[axis] - goal[axis];
        const drift = velocity[axis] + rate * gap;
        const decay = Math.exp(-rate * seconds);
        value[axis] = goal[axis] + (gap + drift * seconds) * decay;
        velocity[axis] = (velocity[axis] - rate * drift * seconds) * decay;
      }
    },
  };
}
