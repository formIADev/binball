import '@fontsource/lilita-one/latin-400.css';
import { DEFAULT_SETTINGS, MAX_PLAYERS, type GameSettings } from './game/settings';
import { createLocalController } from './input/localController';
import { buildBall } from './render/ball';
import { buildBin } from './render/bin';
import { createCameraRig } from './render/camera';
import { buildCharacters } from './render/characters';
import { createEffects } from './render/effects';
import { buildFire } from './render/fire';
import { buildMarkers, strikePoint } from './render/markers';
import { createStage } from './render/scene';
import { shotTimeScale } from './render/slowMotion';
import { ballStretch } from './render/superShot';
import { createVenues } from './render/venues';
import { BODY, DT, PLAY } from './sim/config';
import { createGame, step } from './sim/step';
import type { GameEvent, GameState, Vec3 } from './sim/types';
import './style.css';
import { createHud, type Gauge } from './ui/hud';
import { createMenu } from './ui/menu';
import { createSpeedLines } from './ui/speedLines';

const BEST_KEY = 'binball.best';
const STEP_MS = DT * 1000;
/** Au-delà, on ralentit le jeu au lieu de rattraper (onglet en arrière-plan, gros à-coup). */
const MAX_LAG_MS = 100;

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const overlay = document.querySelector<HTMLElement>('#hud')!;
const stage = createStage(canvas);
const rig = createCameraRig(stage, canvas);
const bin = buildBin(stage);
const ball = buildBall(stage);
const characters = await buildCharacters(stage, MAX_PLAYERS).catch((error: unknown) => {
  overlay.textContent = 'Impossible de charger les personnages. Recharge la page pour réessayer.';
  throw error;
});
const markers = buildMarkers(stage);
const fire = buildFire(stage);
const effects = createEffects(stage);
const venues = createVenues(stage, bin, effects);

let state!: GameState;
let previous!: ReturnType<typeof snapshot>;
let speed!: number;
let foreshortening!: number;

const snapshot = () => ({
  ball: { ...state.ball.p },
  players: state.players.map((player) => ({ ...player.p })),
});

/** Prépare une partie : son lieu, sa caméra et ses joueurs, à leur place. */
async function open(settings: GameSettings): Promise<void> {
  const venue = await venues.show(settings.venue);
  rig.settle(venue.view);
  ({ foreshortening } = venue);
  ({ speed } = settings);
  state = createGame(Date.now(), settings.players, venue.field, settings.difficulty);
  previous = snapshot();
  characters.reset();
}

// Attend aussi la compilation des shaders : le jeu ne démarre pas sur des saccades.
await open(DEFAULT_SETTINGS);
const hud = createHud(overlay);
const speedLines = createSpeedLines(overlay);

/** `intro` : aucune partie lancée, les joueurs attendent derrière le menu. */
let mode: 'intro' | 'playing' | 'paused' = 'intro';
let best = Number(localStorage.getItem(BEST_KEY)) || 0;

const controller = createLocalController(canvas, (id) => {
  // Au niveau du torse, là où l'on pointe naturellement.
  const { home } = state.players[id]!;
  const scale = 1 + BODY.offset / PLAY.circleRadius;
  return rig.toScreen(home.x * scale, 1, home.z * scale);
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
  if (event.type === 'kick' || event.type === 'superCharge') characters.swing(event.playerId, event.touch, previous.ball);
  fire.react(event, state, previous.ball);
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
const timeScale = () => speed * (reducedMotion.matches ? 1 : shotTimeScale(state));
/** Durée réelle d'un tick. La vitesse du jeu et le ralenti étirent les ticks, la simulation n'en sait rien. */
const tickMs = () => STEP_MS / timeScale();

/** Jauge de la passe, à côté du point de frappe : la charge en cours, puis la puissance retenue jusqu'au contact. */
function passGauge(now: number): Gauge | null {
  const waiting = state.buffered?.command;
  const power = waiting?.kind === 'pass' ? waiting.power : controller.charge(state, now);
  if (power === null) return null;
  const { x, y, z } = strikePoint(state);
  // Du côté opposé au passeur, pour ne pas cacher le ballon qui arrive. À l'engagement, vers l'extérieur.
  const from = state.flight?.from ?? state.active;
  const origin = from === state.active ? 0 : state.players[from]!.home.x;
  const side = origin < state.players[state.active]!.home.x ? 'right' : 'left';
  return { power, charging: !waiting, side, ...rig.toScreen(x, y, z) };
}

/** Instant réel jusqu'auquel la simulation a avancé. */
let clock = performance.now();
let lastFrame = clock;

/** Hors d'une partie, seul le menu répond. */
function setMode(next: typeof mode): void {
  mode = next;
  overlay.hidden = mode !== 'playing';
  controller.listen(mode === 'playing', speed, foreshortening);
}

setMode('intro');
createMenu(document.querySelector<HTMLElement>('#menu')!, {
  async start(settings) {
    await open(settings);
    setMode('playing');
  },
  pause: () => setMode('paused'),
  resume: () => setMode('playing'),
});

stage.engine.runRenderLoop(() => {
  const now = performance.now();
  effects.watch(now - lastFrame);
  const seconds = Math.min(MAX_LAG_MS, now - lastFrame) / 1000;
  lastFrame = now;
  // Hors d'une partie, le temps passé ne se rattrape pas.
  clock = mode === 'playing' ? Math.max(clock, now - MAX_LAG_MS) : now;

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
  const gameSeconds = mode === 'paused' ? 0 : seconds * timeScale();
  const ballPosition = mix(previous.ball, state.ball.p, alpha);
  const positions = state.players.map((player, id) => mix(previous.players[id]!, player.p, alpha));
  rig.update(state, ballPosition, seconds);
  ball.update(ballPosition, state.ball.v, ballStretch(state), gameSeconds);
  fire.update(state, ballPosition, gameSeconds);
  characters.update(state, positions, gameSeconds);
  const { target, style } = controller;
  const aim = mode === 'intro' || state.attemptUsed ? null : { target, style, power: controller.charge(state, now) ?? 0 };
  markers.update(state, positions, aim, seconds);
  bin.update(gameSeconds);
  stage.scene.render();
  // Après le rendu, qui met à jour la projection : la jauge ne traîne pas derrière la caméra.
  hud.update(state, best, style, passGauge(now));
  const blazing = state.superShot?.stage === 'flight';
  speedLines.update(blazing ? rig.toScreen(ballPosition.x, ballPosition.y, ballPosition.z) : null);
});
