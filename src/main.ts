import { createImpactListener, cuesFor, type Cue } from './audio/cues';
import { createSoundPlayer } from './audio/player';
import { createLocalSession, type Session, type Show } from './game/session';
import { DEFAULT_SETTINGS, MAX_PLAYERS, type GameSettings } from './game/settings';
import { createLocalController } from './input/localController';
import { joinGame } from './net/guest';
import { createHostSession, type Notice } from './net/host';
import type { OnlineSettings } from './net/protocol';
import { createTicker } from './net/ticker';
import { joinRoom, openRoom, type Link, type Room } from './net/transport';
import { buildBall } from './render/ball';
import { buildBin } from './render/bin';
import { createCameraRig } from './render/camera';
import { buildCharacters } from './render/characters';
import { createEffects } from './render/effects';
import { buildFire } from './render/fire';
import { createGpuTimer } from './render/gpuTimer';
import { buildMarkers, strikePoint } from './render/markers';
import { createStage } from './render/scene';
import { ballStretch } from './render/superShot';
import { createVenues, type VenueStep } from './render/venues';
import { BODY, PLAY } from './sim/config';
import type { Field } from './sim/field';
import { createGame } from './sim/step';
import type { Vec3 } from './sim/types';
import { createFrameMeter } from './ui/frameMeter';
import { createHud, type Gauge } from './ui/hud';
import { createLoading } from './ui/loading';
import { createMenu } from './ui/menu';
import { createNameTags } from './ui/nameTags';
import { createSoundButton } from './ui/soundButton';
import { createSpeedLines } from './ui/speedLines';

/** Les parties en ligne ont leur propre record. */
const BEST_KEYS = { solo: 'binball.best', online: 'binball.best.online' } as const;
/** L'affichage n'avance pas de plus d'un coup, même après une longue absence. */
const MAX_FRAME_MS = 100;
/** Rythme d'une partie en ligne : plus serré que celui de l'écran, pour ne pas faire attendre les frappes des autres. */
const ONLINE_TICK_MS = 10;
/** Écart entre gauche et droite pour un son au bord de l'écran : 1 le mettrait dans une seule oreille. */
const STEREO_WIDTH = 0.6;

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const overlay = document.querySelector<HTMLElement>('#hud')!;
const loading = createLoading(document.querySelector<HTMLElement>('#loading')!);
const giveUp = (error: unknown): never => {
  loading.fail();
  throw error;
};

await loading.step('team');
const stage = createStage(canvas);
const rig = createCameraRig(stage, canvas);
const bin = buildBin(stage);
const ball = buildBall(stage);
const characters = await buildCharacters(stage, MAX_PLAYERS, loading.welcome).catch(giveUp);
const markers = buildMarkers(stage);
const fire = buildFire(stage);
const effects = createEffects(stage);
const venues = createVenues(stage, bin, effects);
const sound = createSoundPlayer();
const impacts = createImpactListener();

let session!: Session;
/** Liaisons et minuteur de la partie en ligne, à fermer avec elle. */
let closeOnline: (() => void) | null = null;
/** Terrain du lieu affiché, et ce qui y change pour viser. */
let field!: Field;
let aiming!: { speed: number; foreshortening: number };

/** `intro` : aucune partie lancée, des joueurs attendent derrière le menu. */
let mode: 'intro' | 'playing' | 'paused' = 'intro';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const controller = createLocalController(canvas, (id) => {
  // Au niveau du torse, là où l'on pointe naturellement.
  const { home } = session.state.players[id]!;
  const scale = 1 + BODY.offset / PLAY.circleRadius;
  return rig.toScreen(home.x * scale, 1, home.z * scale);
});

/** Hors d'une partie, seul le menu répond. */
function setMode(next: typeof mode): void {
  mode = next;
  overlay.hidden = mode !== 'playing';
  controller.listen(mode === 'playing', { me: session.me, ...aiming });
}

/** Partie à un seul écran, dans le lieu affiché. */
function playHere(players = DEFAULT_SETTINGS.players, difficulty = DEFAULT_SETTINGS.difficulty): void {
  characters.reset();
  session = createLocalSession({
    state: createGame(Date.now(), players, field, difficulty),
    speed: aiming.speed,
    slowMotion: () => !reducedMotion.matches,
    controls: controller,
    show,
    now: performance.now(),
  });
}

/** Prépare un lieu, sa caméra et une partie en solo, qui attend derrière le menu. */
async function open({ venue, speed, difficulty, players }: OnlineSettings & Partial<GameSettings>, step?: (name: VenueStep) => Promise<void>): Promise<Field> {
  const { field: terrain, foreshortening, view } = await venues.show(venue, step);
  rig.settle(view);
  field = terrain;
  aiming = { speed, foreshortening };
  playHere(players, difficulty);
  setMode('intro');
  return field;
}

// Attend aussi la compilation des shaders : le jeu ne démarre pas sur des saccades.
await open(DEFAULT_SETTINGS, loading.step).catch(giveUp);
const hud = createHud(overlay);
const nameTags = createNameTags(overlay, MAX_PLAYERS, rig.toScreen);
const speedLines = createSpeedLines(overlay);
const frameMeter = createFrameMeter(createGpuTimer(stage.engine));

const best = {
  solo: Number(localStorage.getItem(BEST_KEYS.solo)) || 0,
  online: Number(localStorage.getItem(BEST_KEYS.online)) || 0,
};
/** Retient et renvoie le meilleur score de ce type de partie. */
function recordBest(): number {
  const kind = session.me === null ? 'solo' : 'online';
  const { score } = session.state;
  if (score > best[kind]) {
    best[kind] = score;
    localStorage.setItem(BEST_KEYS[kind], String(score));
  }
  return best[kind];
}

/** Fait entendre un son là où est le ballon. */
function hear(cue: Cue, { x, y, z }: Vec3): void {
  const across = (2 * rig.toScreen(x, y, z).x) / canvas.clientWidth - 1;
  sound.play(cue, STEREO_WIDTH * Math.max(-1, Math.min(1, across)));
}

function show(...[event, state, impact]: Parameters<Show>): void {
  hud.announce(event, state, session);
  for (const cue of cuesFor(event, state, session)) hear(cue, impact);
  impacts.explain();
  rig.react(event);
  if (event.type === 'kick' || event.type === 'superCharge') characters.swing(event.playerId, event.touch, impact);
  fire.react(event, state, impact);
  if (event.type === 'rim') bin.shake(Math.min(0.6, event.speed / 6));
  if (event.type === 'floor') characters.react('dismay');
  if (event.type === 'basket') {
    characters.react('joy');
    bin.shake(1);
  }
}

/** Jauge de ma passe, à côté du point de frappe : la charge en cours, puis la puissance retenue jusqu'au contact. */
function passGauge(now: number): Gauge | null {
  const { me, state } = session;
  if (me !== null && me !== state.active) return null;
  const waiting = state.buffered?.command;
  const power = waiting?.kind === 'pass' ? waiting.power : controller.charge(state, now);
  if (power === null) return null;
  const { x, y, z } = strikePoint(state);
  // Du côté opposé au passeur, pour ne pas cacher le ballon qui arrive. À l'engagement, ou s'il est parti, vers l'extérieur.
  const from = state.flight?.from ?? state.active;
  const origin = from === state.active ? 0 : state.players[from]?.home.x ?? 0;
  const side = origin < state.players[state.active]!.home.x ? 'right' : 'left';
  return { power, charging: !waiting, side, ...rig.toScreen(x, y, z) };
}

const notice: Notice = (kind, name) => {
  hud.tell(`${name} ${kind === 'joined' ? 'rejoint' : 'quitte'} la partie`);
  sound.play({ sound: kind === 'joined' ? 'join' : 'leave', volume: 1 });
};
const online = { controls: controller, show, notice, now: () => performance.now() };

/** Entre dans une partie en ligne. `room` : pour son créateur, à fermer en partant. */
function playOnline(next: Session, code: string, room?: Room): void {
  characters.reset();
  session = next;
  const ticker = createTicker(() => next.advance(performance.now()), ONLINE_TICK_MS);
  closeOnline = () => {
    ticker.stop();
    next.leave();
    room?.close();
    hud.share(null);
  };
  hud.share(code);
  setMode('playing');
}

/** Quitte la partie en ligne, s'il y en a une, et rend le lieu aux joueurs qui attendent. */
function leaveOnline(): void {
  if (!closeOnline) return;
  closeOnline();
  closeOnline = null;
  playHere();
  setMode('intro');
}
window.addEventListener('pagehide', () => session.leave());

const soundButton = createSoundButton(sound, (muted) => hud.tell(muted ? 'Son coupé' : 'Son remis'));
const menu = createMenu(document.querySelector<HTMLElement>('#menu')!, soundButton, {
  current: () => (mode === 'intro' ? null : session.me === null ? 'solo' : 'online'),
  async start(settings) {
    await open(settings);
    setMode('playing');
  },
  async create(name, settings) {
    // Le code n'est connu de personne avant la fin du chargement, mais mieux vaut ne perdre aucune liaison.
    const early: Link[] = [];
    let welcome: (link: Link) => void = (link) => early.push(link);
    const room = await openRoom((link) => welcome(link));
    try {
      const host = createHostSession({ ...online, field: await open(settings), settings, seed: Date.now(), name });
      ({ welcome } = host);
      early.forEach(welcome);
      playOnline(host, room.code, room);
    } catch (error) {
      room.close();
      throw error;
    }
    return room.code;
  },
  async join(name, code) {
    const link = await joinRoom(code);
    playOnline(await joinGame({
      ...online, link, name,
      load: open,
      ended(trouble) {
        leaveOnline();
        menu.explain(trouble);
      },
    }), code);
  },
  leave: leaveOnline,
  pause: () => setMode('paused'),
  resume: () => setMode('playing'),
});

const scaled = ({ x, y, z }: Vec3, by: number): Vec3 => ({ x: x * by, y: y * by, z: z * by });
let lastFrame = performance.now();
stage.engine.runRenderLoop(() => {
  const now = performance.now();
  effects.watch(now - lastFrame);
  frameMeter.update(now - lastFrame, stage.engine.getRenderWidth(), stage.engine.getRenderHeight());
  const seconds = Math.min(MAX_FRAME_MS, now - lastFrame) / 1000;
  lastFrame = now;

  if (mode === 'playing') session.advance(now);
  else session.hold(now);

  const { me, names, state } = session;
  const { ball: ballPosition, players: positions } = session.positions(now);
  // En ligne, la partie continue derrière le menu.
  const gameSeconds = mode === 'paused' && me === null ? 0 : seconds * session.timeScale();
  const knock = impacts.listen(state, gameSeconds);
  if (knock) hear(knock, ballPosition);
  rig.update(state, ballPosition, seconds);
  effects.cinema.update(rig.subject(), ballPosition, scaled(state.ball.v, session.timeScale()), seconds);
  ball.update(ballPosition, state.ball.v, ballStretch(state), gameSeconds);
  fire.update(state, ballPosition, gameSeconds);
  characters.update(state, positions, gameSeconds);
  const { target, style } = controller;
  const mine = me === null || me === state.active;
  const aim = mode === 'intro' || target === null || (mine && state.attemptUsed)
    ? null
    : { target, style, power: mine ? controller.charge(state, now) ?? 0 : null };
  markers.update(state, positions, aim, seconds);
  bin.update(gameSeconds);
  stage.scene.render();
  // Après le rendu, qui met à jour la projection : la jauge et les pseudos ne traînent pas derrière la caméra.
  hud.update(state, session, recordBest(), style, passGauge(now));
  nameTags.update(names, positions, me);
  const blazing = state.superShot?.stage === 'flight';
  speedLines.update(blazing ? rig.toScreen(ballPosition.x, ballPosition.y, ballPosition.z) : null);
});
// La première image est longue à calculer : elle se fait derrière l'écran de chargement.
stage.scene.onAfterRenderObservable.addOnce(() => requestAnimationFrame(loading.finish));
