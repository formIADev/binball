import { createLocalController } from './input/localController';
import { buildBall } from './render/ball';
import { buildBin } from './render/bin';
import { createCameraRig } from './render/camera';
import { buildCharacters } from './render/characters';
import { createEffects } from './render/effects';
import { buildMarkers } from './render/markers';
import { buildRoom } from './render/room';
import { createStage } from './render/scene';
import { shotTimeScale } from './render/slowMotion';
import { BODY, DT, PLAY, PLAYER_COUNT } from './sim/config';
import { createGame, step } from './sim/step';
import type { GameEvent, Vec3 } from './sim/types';
import './style.css';
import { createHud } from './ui/hud';

const BEST_KEY = 'binball.best';
const STEP_MS = DT * 1000;
/** Au-delà, on ralentit le jeu au lieu de rattraper (onglet en arrière-plan, gros à-coup). */
const MAX_LAG_MS = 100;

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const overlay = document.querySelector<HTMLElement>('#hud')!;
const stage = createStage(canvas);
const rig = createCameraRig(stage, canvas);
buildRoom(stage);
const bin = buildBin(stage);
const ball = buildBall(stage);
const characters = await buildCharacters(stage, PLAYER_COUNT).catch((error: unknown) => {
  overlay.textContent = 'Impossible de charger les personnages. Recharge la page pour réessayer.';
  throw error;
});
const markers = buildMarkers(stage);
// Attend aussi la compilation des shaders : le jeu ne démarre pas sur des saccades.
const effects = await createEffects(stage);
const hud = createHud(overlay);

const state = createGame(Date.now());
let best = Number(localStorage.getItem(BEST_KEY)) || 0;

const controller = createLocalController(canvas, (id) => {
  // Au niveau du torse, là où l'on pointe naturellement.
  const { home } = state.players[id]!;
  const scale = 1 + BODY.offset / PLAY.circleRadius;
  return rig.toScreen(home.x * scale, 1, home.z * scale);
});

const snapshot = () => ({
  ball: { ...state.ball.p },
  players: state.players.map((player) => ({ ...player.p })),
});
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});

function react(event: GameEvent): void {
  hud.announce(event);
  rig.react(event);
  // `previous` date du début du tick : le ballon y est encore au point d'impact.
  if (event.type === 'kick') characters.swing(event.playerId, event.touch, previous.ball);
  if (event.type === 'rim') bin.shake(Math.min(0.6, event.speed / 6));
  if (event.type === 'floor') characters.react('dismay');
  if (event.type === 'basket') {
    characters.react('joy');
    bin.shake(1);
    if (state.score > best) {
      best = state.score;
      localStorage.setItem(BEST_KEY, String(best));
    }
  }
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const timeScale = () => (reducedMotion.matches ? 1 : shotTimeScale(state));
/** Durée réelle d'un tick. Le ralenti étire les ticks, la simulation n'en sait rien. */
const tickMs = () => STEP_MS / timeScale();

let previous = snapshot();
/** Instant réel jusqu'auquel la simulation a avancé. */
let clock = performance.now();
let lastFrame = clock;

stage.engine.runRenderLoop(() => {
  const now = performance.now();
  effects.watch(now - lastFrame);
  const seconds = Math.min(MAX_LAG_MS, now - lastFrame) / 1000;
  lastFrame = now;
  clock = Math.max(clock, now - MAX_LAG_MS);

  while (clock + tickMs() <= now) {
    clock += tickMs();
    controller.sync(state);
    previous = snapshot();
    const events = step(state, controller.take(state, clock));
    events.forEach(react);
    // Au service, le ballon est replacé d'un coup : ne pas l'interpoler.
    if (events.some((event) => event.type === 'service')) previous = snapshot();
  }
  controller.sync(state);

  const alpha = (now - clock) / tickMs();
  const gameSeconds = seconds * timeScale();
  const ballPosition = mix(previous.ball, state.ball.p, alpha);
  const positions = state.players.map((player, id) => mix(previous.players[id]!, player.p, alpha));
  rig.update(state, ballPosition, seconds);
  ball.update(ballPosition, state.ball.v, gameSeconds);
  characters.update(state, positions, gameSeconds);
  markers.update(state, positions, state.attemptUsed ? null : controller, seconds);
  bin.update(gameSeconds);
  hud.update(state, best, controller.style);
  stage.scene.render();
});
