import { solveLaunch, integrate } from './ballistics';
import { collideBody, enteredBin, resolveCollisions } from './collisions';
import { BIN, DT, PASSES, PERFECT_FACTOR, PLAY, PLAYER_COUNT, SHOT_SPREAD, TICK_RATE, TIMING, TOUCHES } from './config';
import { movePlayer, planReception, strain } from './receive';
import { randomInDisc } from './rng';
import type { Command, Flight, GameEvent, GameState, Player, Quality, Vec3 } from './types';

/** En dessous, le ballon roule contre la poubelle plus qu'il ne la percute. */
const RIM_EVENT_SPEED = 0.4;

export function createGame(seed: number): GameState {
  const players: Player[] = Array.from({ length: PLAYER_COUNT }, (_, i) => {
    // Pas de joueur dans l'axe de la caméra (z négatif) : de dos, il cacherait le ballon.
    const angle = -Math.PI / 2 + ((i - 0.5) * 2 * Math.PI) / PLAYER_COUNT;
    const home = { x: PLAY.circleRadius * Math.cos(angle), y: 0, z: PLAY.circleRadius * Math.sin(angle) };
    return { home, p: { ...home }, v: { x: 0, y: 0, z: 0 } };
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
  state.players.forEach((player, id) => movePlayer(player, goalOf(state, player, id)));
  if (state.phase === 'service') holdBall(state);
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
  const touch = state.flight?.reception?.touch ?? 'foot';
  if (strain(playerAt(state, state.active).p, touch, ball.p) > 1) {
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
  const touch = state.flight?.reception?.touch ?? null;
  // Le service n'a pas de timing : il vaut une passe parfaite.
  const radius = (pass?.spread ?? SHOT_SPREAD)[quality ?? 'perfect'];
  const spread = randomInDisc(state, radius * TOUCHES[touch ?? 'foot'].spread);
  const target = command.kind === 'pass' ? command.target : null;
  const aim: Vec3 = target === null
    ? { x: 0, y: BIN.height, z: 0 }
    : { ...playerAt(state, target).home, y: PLAY.kickHeight };
  aim.x += spread.x;
  aim.z += spread.z;

  const { velocity, ticks } = solveLaunch(state.ball.p, aim, pass?.apex ?? PLAY.shotApex);
  state.ball.v = velocity;
  const plan = target === null ? null : planReception(playerAt(state, target), state.ball);
  state.flight = {
    kind: command.kind,
    from: command.playerId,
    startTick: state.tick,
    contactTick: state.tick + (plan?.contactTicks ?? ticks),
    contactPoint: plan?.contactPoint ?? aim,
    reception: plan && { touch: plan.touch, stance: plan.stance, readTick: state.tick + plan.readTicks },
    points: (pass?.points ?? 0) * (quality === 'perfect' ? PERFECT_FACTOR : 1),
  };
  state.buffered = null;
  state.attemptUsed = false;
  state.phase = target === null ? 'shot' : 'rally';
  if (target !== null) state.active = target;
  const style = command.kind === 'pass' ? command.style : null;
  events.push({ type: 'kick', playerId: command.playerId, kind: command.kind, style, target, quality, touch });
}

function moveBall(state: GameState, events: GameEvent[]): void {
  const before = { ...state.ball.p };
  integrate(state.ball);
  const live = state.phase !== 'pause';
  // Un ballon manqué ou perdu bute sur les joueurs. Avant le contact, c'est au receveur de le jouer.
  const late = state.phase === 'rally' && state.flight !== null && state.tick >= state.flight.contactTick;
  if (late) collideBody(state.ball, playerAt(state, state.active));
  if (!live) for (const player of state.players) collideBody(state.ball, player);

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
  state.phase = 'service';
  holdBall(state);
}

/** Le ballon reste sur le pied du serveur, qui finit peut-être de revenir à sa place. */
function holdBall(state: GameState): void {
  const { p } = playerAt(state, state.active);
  state.ball = { p: { x: p.x, y: PLAY.kickHeight, z: p.z }, v: { x: 0, y: 0, z: 0 } };
}

/** Où va un joueur : le receveur se place, le frappeur finit son geste, les autres rentrent à leur place. */
function goalOf({ tick, phase, flight, active }: GameState, { home, p }: Player, id: number): Vec3 {
  const reception = phase === 'rally' && id === active ? flight?.reception : null;
  if (reception) return tick < reception.readTick ? home : reception.stance;
  const kicking = flight !== null && flight.from === id && (tick - flight.startTick) * DT < PLAY.followThrough;
  return kicking ? p : home;
}
