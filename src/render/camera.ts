import { Camera } from '@babylonjs/core/Cameras/camera';
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { BIN, PLAY } from '../sim/config';
import type { GameEvent, GameState, Vec3 } from '../sim/types';
import type { Stage } from './scene';

export interface CameraRig {
  /** Secousses et effet de vitesse. */
  react(event: GameEvent): void;
  /** `seconds` est du temps réel : la caméra ne subit pas le ralenti. */
  update(state: GameState, ball: Vec3, seconds: number): void;
  /** Position à l'écran, en pixels CSS, d'un point du monde. */
  toScreen(x: number, y: number, z: number): { x: number; y: number };
}

interface Framing {
  position: Vec3;
  target: Vec3;
}

const LANDSCAPE_FOV = 0.78;
/** En dessous de ce format, on fixe le champ horizontal pour garder les 5 joueurs à l'écran. */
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

const CENTER: Vec3 = { x: 0, y: PLAY.kickHeight, z: 0 };

/**
 * Plan de jeu : glisse vers l'action sans jamais sortir un joueur du cadre. La caméra
 * reste du même côté de la pièce, pour que la gauche et la droite ne s'inversent pas.
 */
function followFraming(ball: Vec3, player: Vec3): Framing {
  let x = (ball.x + player.x) / 2;
  let z = (ball.z + player.z) / 2;
  // Un ballon perdu peut rouler jusqu'aux murs : ne pas l'y suivre.
  const scale = Math.min(1, PLAY.circleRadius / (Math.hypot(x, z) || 1));
  x *= scale;
  z *= scale;
  return {
    position: { x: 0.3 * x, y: 4.4, z: -7.6 + 0.18 * z },
    target: { x: 0.24 * x, y: 0.75 + 0.1 * (ball.y - PLAY.kickHeight), z: -0.4 + 0.12 * z },
  };
}

/** Plan de tir : serré sur la poubelle, avec le ballon dans le cadre. */
function shotFraming(ball: Vec3): Framing {
  return {
    position: { x: 0.35 * ball.x, y: 2.7, z: -4.3 },
    target: { x: 0.35 * ball.x, y: 0.55 + 0.35 * (ball.y - BIN.height), z: 0.25 * ball.z },
  };
}

export function createCameraRig({ engine, scene }: Stage, canvas: HTMLCanvasElement): CameraRig {
  const camera = new TargetCamera('camera', Vector3.Zero(), scene);
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  let baseFov = LANDSCAPE_FOV;
  const fit = () => {
    engine.resize();
    const aspect = engine.getRenderWidth() / engine.getRenderHeight();
    const narrow = aspect < MIN_ASPECT;
    camera.fovMode = narrow ? Camera.FOVMODE_HORIZONTAL_FIXED : Camera.FOVMODE_VERTICAL_FIXED;
    baseFov = narrow ? 2 * Math.atan(Math.tan(LANDSCAPE_FOV / 2) * MIN_ASPECT) : LANDSCAPE_FOV;
    camera.fov = baseFov;
  };
  fit();
  window.addEventListener('resize', fit);

  const start = followFraming(CENTER, CENTER);
  const position = createSpring(start.position);
  const target = createSpring(start.target);
  const aim = new Vector3();

  let clock = 0;
  let trauma = 0;
  let punch = 0;
  let hold = 0;

  return {
    react(event) {
      if (calm.matches) return;
      const shake = (strength: number) => {
        trauma = Math.max(trauma, strength);
      };
      if (event.type === 'kick' && event.quality === 'perfect') shake(PERFECT_SHAKE);
      if (event.type === 'kick' && event.style === 'direct') punch = DIRECT_PUNCH;
      if (event.type === 'rim') shake(Math.min(0.7, 0.3 + event.speed / 10));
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
      const framing = calm.matches
        ? start
        : onBin
          ? shotFraming(ball)
          : followFraming(ball, state.players[state.active]!.p);
      // Le retour après un tir garde le rythme rapide jusqu'au service suivant.
      const rate = onBin || state.phase === 'pause' ? SHOT_RATE : FOLLOW_RATE;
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
      const point = Vector3.Project(new Vector3(x, y, z), Matrix.IdentityReadOnly, scene.getTransformMatrix(), viewport);
      return { x: point.x, y: point.y };
    },
  };
}

/** Ressort amorti sans rebond : la vitesse reste continue quand la cible saute d'un joueur à l'autre. */
function createSpring(initial: Vec3) {
  const value = { ...initial };
  const velocity = { x: 0, y: 0, z: 0 };
  return {
    value: value as Readonly<Vec3>,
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
