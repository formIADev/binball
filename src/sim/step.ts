import { solveLaunch, integrate } from './ballistics';
import { enteredBin, resolveCollisions } from './collisions';
import { BIN, DT, PASSES, PERFECT_FACTOR, PLAY, PLAYER_COUNT, SPREAD, TICK_RATE, TIMING } from './config';
import { randomInDisc } from './rng';
import type { Command, Flight, GameEvent, GameState, Player, Quality, Vec3 } from './types';

/** En dessous, le ballon roule contre la poubelle plus qu'il ne la percute. */
const RIM_EVENT_SPEED = 0.4;

export function createGame(seed: number): GameState {
  const players: Player[] = Array.from({ length: PLAYER_COUNT }, (_, i) => {
    // Pas de joueur dans l'axe de la caméra (z négatif) : de dos, il cacherait le ballon.
    const angle = -Math.PI / 2 + ((i - 0.5) * 2 * Math.PI) / PLAYER_COUNT;
    const home = { x: PLAY.circleRadius * Math.cos(angle), y: 0, z: PLAY.circleRadius * Math.sin(angle) };
    return { home, p: { ...home } };
  });
  const state: GameState = {
    tick: 0,
    rng: seed | 0,
    phase: 'service',
    resumeTick: 0,
    ball: { p: { x: 0, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 } },
    players,
    active: 0,
    flight: null,
    buffered: null,
    attemptUsed: false,
    pot: 0,
    multiplier: 0,
    score: 0,
  };
  startService(state);
  return state;
}

/** Avance la partie d'un tick. Modifie `state` et renvoie ce qui s'est passé. */
export function step(state: GameState, commands: readonly Command[]): GameEvent[] {
  const events: GameEvent[] = [];

  for (const command of commands) applyCommand(state, command, events);
  if (state.phase === 'rally' && state.tick === state.flight?.contactTick) resolveContact(state, events);
  if (state.phase !== 'service') moveBall(state, events);
  movePlayers(state);
  state.tick++;

  if (state.phase === 'pause' && state.tick >= state.resumeTick) {
    startService(state);
    events.push({ type: 'service', playerId: state.active });
  }
  return events;
}

/** Écart en secondes entre maintenant et l'appui idéal pour ce vol. Négatif : en avance. */
export function timingOffset(state: GameState, flight: Flight): number {
  return (state.tick - flight.contactTick) * DT + TIMING.swing;
}

/** Un appui en avance n'est jamais perdu, seulement imprécis. En retard, c'est le sol qui tranche. */
export function judgeTiming(offset: number): Quality {
  // Tolérance d'arrondi, pour que les bornes tombant pile sur un tick soient incluses.
  const distance = Math.abs(offset) - 1e-9;
  if (distance <= TIMING.perfect) return 'perfect';
  return distance <= TIMING.good ? 'good' : 'poor';
}

function playerAt(state: GameState, id: number): Player {
  const player = state.players[id];
  if (!player) throw new Error(`Joueur inconnu : ${id}`);
  return player;
}

function applyCommand(state: GameState, command: Command, events: GameEvent[]): void {
  if (command.playerId !== state.active) return;
  if (command.kind === 'pass' && (command.target === state.active || !state.players[command.target])) return;

  if (state.phase === 'service') {
    if (command.kind === 'pass') kick(state, command, null, events);
    return;
  }

  const flight = state.flight;
  if (state.phase !== 'rally' || !flight || state.attemptUsed) return;
  if ((state.tick - flight.startTick) * DT < TIMING.ignoreAfterKick) return;

  state.attemptUsed = true;
  const quality = judgeTiming(timingOffset(state, flight));
  if (state.tick <= flight.contactTick) {
    state.buffered = { command, quality };
  } else {
    kick(state, command, quality, events);
  }
}

/** Au contact idéal : le ballon est-il à portée, et une frappe attend-elle ? */
function resolveContact(state: GameState, events: GameEvent[]): void {
  const { ball, buffered } = state;
  const player = playerAt(state, state.active);
  const distance = Math.hypot(ball.p.x - player.p.x, ball.p.y - PLAY.kickHeight, ball.p.z - player.p.z);
  if (distance > PLAY.kickReach) {
    state.attemptUsed = true;
    state.buffered = null;
    events.push({ type: 'miss', playerId: state.active });
  } else if (buffered) {
    kick(state, buffered.command, buffered.quality, events);
  }
}

function kick(state: GameState, command: Command, quality: Quality | null, events: GameEvent[]): void {
  // Frapper à son tour valide la passe reçue.
  if (state.flight) {
    state.pot += state.flight.points;
    state.multiplier++;
  }

  const pass = command.kind === 'pass' ? PASSES[command.style] : null;
  const spread = randomInDisc(state, quality ? SPREAD[command.kind][quality] * (pass?.spread ?? 1) : 0);
  const target = command.kind === 'pass' ? command.target : null;
  const aim: Vec3 = target === null
    ? { x: 0, y: BIN.height, z: 0 }
    : { ...playerAt(state, target).home, y: PLAY.kickHeight };
  aim.x += spread.x;
  aim.z += spread.z;

  const { velocity, ticks } = solveLaunch(state.ball.p, aim, pass?.apex ?? PLAY.shotApex);
  state.ball.v = velocity;
  state.flight = {
    kind: command.kind,
    from: command.playerId,
    startTick: state.tick,
    contactTick: state.tick + ticks,
    contactPoint: aim,
    points: (pass?.points ?? 0) * (quality === 'perfect' ? PERFECT_FACTOR : 1),
  };
  state.buffered = null;
  state.attemptUsed = false;
  state.phase = target === null ? 'shot' : 'rally';
  if (target !== null) state.active = target;
  const style = command.kind === 'pass' ? command.style : null;
  events.push({ type: 'kick', playerId: command.playerId, kind: command.kind, style, target, quality });
}

function moveBall(state: GameState, events: GameEvent[]): void {
  const before = { ...state.ball.p };
  integrate(state.ball);
  const live = state.phase !== 'pause';

  if (live && enteredBin(before, state.ball.p)) {
    const points = state.pot * state.multiplier;
    state.score += points;
    events.push({ type: 'basket', playerId: state.flight?.from ?? state.active, points });
    endRally(state);
  }

  const contacts = resolveCollisions(state.ball);
  if (contacts.binSpeed > RIM_EVENT_SPEED) events.push({ type: 'rim', speed: contacts.binSpeed });
  if (contacts.floor && state.phase !== 'pause') {
    events.push({ type: 'floor', lostPot: state.pot * state.multiplier });
    endRally(state);
  }
}

function endRally(state: GameState): void {
  state.phase = 'pause';
  state.resumeTick = state.tick + Math.round(PLAY.pauseSeconds * TICK_RATE);
  state.pot = 0;
  state.multiplier = 0;
  state.flight = null;
  state.buffered = null;
  state.attemptUsed = false;
}

function startService(state: GameState): void {
  const { home } = playerAt(state, state.active);
  state.phase = 'service';
  state.ball = { p: { x: home.x, y: PLAY.kickHeight, z: home.z }, v: { x: 0, y: 0, z: 0 } };
}

/** Le receveur va vers le point de chute, sans s'éloigner de sa place ; les autres y reviennent. */
function movePlayers(state: GameState): void {
  state.players.forEach((player, id) => {
    const goal = { x: player.home.x, z: player.home.z };
    if (state.phase === 'rally' && state.flight && id === state.active) {
      const dx = state.flight.contactPoint.x - goal.x;
      const dz = state.flight.contactPoint.z - goal.z;
      const scale = Math.min(1, PLAY.stepRadius / (Math.hypot(dx, dz) || 1));
      goal.x += dx * scale;
      goal.z += dz * scale;
    }
    const dx = goal.x - player.p.x;
    const dz = goal.z - player.p.z;
    const ratio = Math.min(1, (PLAY.stepSpeed * DT) / (Math.hypot(dx, dz) || 1));
    player.p.x += dx * ratio;
    player.p.z += dz * ratio;
  });
}
