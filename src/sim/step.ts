import { integrate, passAim, passApex, passExcess, passLack, solveLaunch } from './ballistics';
import { blockPlayer, collideBody, enteredBin, resolveCollisions } from './collisions';
import { BALL, BIN, BODY, DT, PASSES, PASS_POWER, PERFECT_FACTOR, PLAY, PLAYER_COUNT, SERVICE, SHOT_SPREAD, SPECIALS, SUPER, TICK_RATE, TIMING, TOUCHES } from './config';
import { OPEN_FIELD, type Field } from './field';
import { aimFor, isSpecial, movePlayer, planReception, planTouch, strain, type ReceptionPlan } from './receive';
import { nextRandom, randomInDisc } from './rng';
import { advanceSuper, chargeSuper, moveSuperBall } from './superShot';
import type { Command, Flight, GameEvent, GameState, Player, Quality, SpecialTouch, Strike, Touch, Vec3 } from './types';

/** En dessous, le ballon roule contre la poubelle plus qu'il ne la percute. */
const RIM_EVENT_SPEED = 0.4;
const ROLL_TICKS = Math.round(SERVICE.rollSeconds * TICK_RATE);
const SCOOP_TICKS = Math.round(SERVICE.scoopSeconds * TICK_RATE);

export function createGame(seed: number, playerCount: number = PLAYER_COUNT, field: Field = OPEN_FIELD): GameState {
  const players: Player[] = field.places(playerCount).map(({ x, z }) => {
    const home = { x, y: 0, z };
    return { home, p: { ...home }, v: { x: 0, y: 0, z: 0 } };
  });
  const state: GameState = {
    tick: 0,
    rng: seed | 0,
    phase: 'service',
    resumeTick: 0,
    ball: { p: { x: 0, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 } },
    players,
    obstacles: field.obstacles,
    active: 0,
    flight: null,
    serve: null,
    superShot: null,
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
  if (state.phase === 'service') moveServedBall(state, events);
  if (state.phase === 'rally' && state.tick === state.flight?.contactTick) resolveContact(state, events);
  if (state.phase === 'super') advanceSuper(state, events);
  if (state.phase !== 'service') moveBall(state, events);
  state.players.forEach((player, id) => movePlayer(player, goalOf(state, player, id), hurryOf(state, player, id)));
  if (state.superShot) blockPlayer(playerAt(state, state.superShot.target), state.obstacles);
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
  if ('target' in command && (command.target === state.active || !state.players[command.target])) return;

  if (command.kind === 'roll' || command.kind === 'lift') {
    prepareServe(state, command.kind);
    return;
  }

  const flight = state.flight;
  if (state.phase !== 'rally' || !flight || state.attemptUsed) return;
  // On engage par une passe : un tir demandé trop tôt ne gâche pas l'essai.
  if (flight.kind === 'lift' && command.kind !== 'pass') return;
  if ((state.tick - flight.startTick) * DT < TIMING.ignoreAfterKick) return;

  state.attemptUsed = true;
  const quality = judgeTiming(timingOffset(state, flight));
  if (state.tick <= flight.contactTick) {
    state.buffered = { command, quality };
  } else {
    kick(state, flight, command, quality, events);
  }
}

/** Au contact idéal : le ballon est-il à portée, et une frappe attend-elle ? */
function resolveContact(state: GameState, events: GameEvent[]): void {
  const { ball, buffered, flight } = state;
  const touch = flight?.reception?.touch ?? 'foot';
  if (strain(playerAt(state, state.active).p, touch, ball.p) > 1) {
    state.attemptUsed = true;
    state.buffered = null;
    events.push({ type: 'miss', playerId: state.active });
  } else if (buffered && flight) {
    kick(state, flight, buffered.command, buffered.quality, events);
  } else if (isSpecial(touch)) {
    const { x, z } = playerAt(state, state.active).p;
    const speed = SPECIALS.dropSpeed / Math.hypot(x, z);
    ball.v = { x: -x * speed, y: 0, z: -z * speed };
  }
}

/** Le joueur actif frappe le ballon qu'il attendait, arrivé par le vol `incoming`. */
function kick(state: GameState, incoming: Flight, command: Strike, quality: Quality, events: GameEvent[]): void {
  const serving = incoming.kind === 'lift';
  // Frapper à son tour valide la passe reçue.
  if (!serving) {
    state.pot += incoming.points;
    state.multiplier++;
  }

  if (command.kind === 'super') {
    chargeSuper(state, command.target, strikeTouch(state, incoming), events);
    return;
  }

  const pass = command.kind === 'pass' ? PASSES[command.style] : null;
  const power = command.kind === 'pass' ? Math.min(1, Math.max(0, command.power)) : null;
  const touch = strikeTouch(state, incoming);
  const radius = (pass?.spread ?? SHOT_SPREAD)[quality] * (1 + PASS_POWER.spread * passExcess(power ?? 0));
  const spread = randomInDisc(state, radius * TOUCHES[touch].spread);
  const target = command.kind === 'pass' ? command.target : null;
  const ideal: Vec3 = command.kind === 'pass'
    ? passAim(state.ball.p, playerAt(state, command.target).home, command.style, power ?? 0)
    : { x: 0, y: BIN.height, z: 0 };
  const from = state.ball.p;
  const apex = command.kind === 'pass' ? passApex(from.y, command.style, power ?? 0) : PLAY.shotApex;
  const launch = (to: Vec3) => {
    const aim: Vec3 = { x: to.x + spread.x, y: to.y, z: to.z + spread.z };
    return { aim, ...solveLaunch(from, aim, apex) };
  };
  const { aim, velocity, ticks } = launch(ideal);
  state.ball.v = velocity;

  const hurry = passLack(power ?? 0);
  let plan: ReceptionPlan | null = null;
  if (target !== null) {
    const receiver = playerAt(state, target);
    plan = planReception(receiver, state.ball, ideal, hurry);
    const special = drawSpecial(state, apex);
    if (special && plan.touch === 'foot' && hurry <= SPECIALS.maxHurry) {
      const tailored = launch(aimFor(special, ideal)).velocity;
      const flourish = planTouch(special, receiver, { p: from, v: tailored }, ideal, hurry);
      // Un geste incertain ou trop précipité ne vaut pas une frappe du pied.
      if (flourish.strain <= 1 && flourish.contactTicks * DT >= SPECIALS.minFlight) {
        state.ball.v = tailored;
        plan = flourish;
      }
    }
  }
  state.flight = {
    kind: command.kind,
    from: command.playerId,
    startTick: state.tick,
    contactTick: state.tick + (plan?.contactTicks ?? ticks),
    contactPoint: plan?.contactPoint ?? aim,
    reception: plan && { touch: plan.touch, stance: plan.stance, readTick: state.tick + plan.readTicks, hurry },
    // La passe d'engagement, sur un ballon facile, ne rapporte pas de bonus.
    points: (pass?.points ?? 0) * (quality === 'perfect' && !serving ? PERFECT_FACTOR : 1),
  };
  state.buffered = null;
  state.attemptUsed = false;
  state.phase = target === null ? 'shot' : 'rally';
  if (target !== null) state.active = target;
  const style = command.kind === 'pass' ? command.style : null;
  events.push({ type: 'kick', playerId: command.playerId, kind: command.kind, style, target, power, quality, touch });
}

/** Geste spécial tenté par le prochain receveur s'il est bien placé, ou null. `apex` : la passe doit retomber dessus. */
function drawSpecial(state: GameState, apex: number): SpecialTouch | null {
  const able = SPECIALS.touches.filter((touch) => apex >= TOUCHES[touch].height + SPECIALS.minFall);
  return able[Math.floor((nextRandom(state) / SPECIALS.share) * able.length)] ?? null;
}

/** Geste qui frappe le ballon là où il est : repris en retard, il est parfois retombé trop bas pour le geste prévu. */
function strikeTouch({ ball }: GameState, incoming: Flight): Touch {
  const planned = incoming.reception?.touch ?? 'foot';
  if (planned !== 'head' && planned !== 'knee') return planned;
  if (planned === 'head' && ball.p.y > SPECIALS.lateFrom.head) return 'head';
  return ball.p.y > SPECIALS.lateFrom.knee ? 'knee' : 'foot';
}

function moveBall(state: GameState, events: GameEvent[]): void {
  const before = { ...state.ball.p };
  if (!moveSuperBall(state)) integrate(state.ball);
  const live = state.phase !== 'pause';
  // Un ballon manqué ou perdu bute sur les joueurs. Avant le contact, c'est au receveur de le jouer.
  const late = state.phase === 'rally' && state.flight !== null && state.tick >= state.flight.contactTick;
  if (late) collideBody(state.ball, playerAt(state, state.active));
  const lost = !live || state.superShot?.outcome === 'dodged';
  if (lost) for (const player of state.players) collideBody(state.ball, player);

  // Un super-tir ne vise pas la poubelle, et finit toujours au sol.
  if (live && state.phase !== 'super' && enteredBin(before, state.ball.p)) {
    const points = state.pot * state.multiplier;
    state.score += points;
    events.push({ type: 'basket', playerId: state.flight?.from ?? state.active, points });
    endRally(state);
  }

  // Les meubles n'arrêtent que les ballons manqués ou perdus : une passe ou un tir en vol ne change jamais de trajectoire.
  const loose = lost || (state.flight !== null && state.tick >= state.flight.contactTick);
  const contacts = resolveCollisions(state.ball, state.superShot ? SUPER.wallBounce : BALL.wallBounce, loose ? state.obstacles : []);
  if (contacts.binSpeed > RIM_EVENT_SPEED) events.push({ type: 'rim', speed: contacts.binSpeed });
  if (contacts.floor && state.phase !== 'pause') {
    if (state.flight?.kind === 'lift') {
      events.push({ type: 'fumble', playerId: state.active });
      endRally(state, SERVICE.retrySeconds);
    } else {
      events.push({ type: 'floor', lostPot: state.pot * state.multiplier });
      endRally(state, state.superShot ? SUPER.pauseSeconds : PLAY.pauseSeconds);
    }
  }
}

function endRally(state: GameState, pauseSeconds: number = PLAY.pauseSeconds): void {
  state.phase = 'pause';
  state.resumeTick = state.tick + Math.round(pauseSeconds * TICK_RATE);
  state.pot = 0;
  state.multiplier = 0;
  state.flight = null;
  state.buffered = null;
  state.attemptUsed = false;
}

function startService(state: GameState): void {
  state.phase = 'service';
  state.serve = null;
  state.superShot = null;
  state.ball = { p: groundSpot(playerAt(state, state.active), SERVICE.restFront), v: { x: 0, y: 0, z: 0 } };
}

/** Ballon posé à `front` mètres du corps d'un joueur à sa place, qui finit peut-être d'y revenir. */
function groundSpot({ home }: Player, front: number): Vec3 {
  const scale = 1 + (BODY.offset - front) / Math.hypot(home.x, home.z);
  return { x: home.x * scale, y: BALL.radius, z: home.z * scale };
}

/** Ramener, puis lever. Un levé demandé pendant que le ballon roule encore attend qu'il arrive au pied. */
function prepareServe(state: GameState, kind: 'roll' | 'lift'): void {
  if (state.phase !== 'service') return;
  if (kind === 'roll') state.serve ??= { rollTick: state.tick, liftTick: null };
  else if (state.serve) state.serve.liftTick ??= Math.max(state.tick, state.serve.rollTick + ROLL_TICKS) + SCOOP_TICKS;
}

/** Le ballon suit la semelle au sol, jusqu'à ce que le pied le lève. */
function moveServedBall(state: GameState, events: GameEvent[]): void {
  const { ball, serve, tick } = state;
  const t = serve ? Math.min(1, (tick - serve.rollTick) / ROLL_TICKS) : 0;
  const front = SERVICE.restFront + (SERVICE.rolledFront - SERVICE.restFront) * t * t * (3 - 2 * t);
  const p = groundSpot(playerAt(state, state.active), front);
  ball.v = { x: (p.x - ball.p.x) / DT, y: 0, z: (p.z - ball.p.z) / DT };
  ball.p = p;
  if (serve && tick === serve.liftTick) liftBall(state, events);
}

/** Le serveur se lève le ballon : il retombe exactement à son point de frappe, et se joue comme une passe reçue. */
function liftBall(state: GameState, events: GameEvent[]): void {
  const { active, ball, tick } = state;
  const { home } = playerAt(state, active);
  const contactPoint: Vec3 = { x: home.x, y: PLAY.kickHeight, z: home.z };
  const { velocity, ticks } = solveLaunch(ball.p, contactPoint, SERVICE.apex);
  ball.v = velocity;
  state.flight = {
    kind: 'lift',
    from: active,
    startTick: tick,
    contactTick: tick + ticks,
    contactPoint,
    reception: { touch: 'foot', stance: { ...home }, readTick: tick, hurry: 0 },
    points: 0,
  };
  state.serve = null;
  state.phase = 'rally';
  events.push({ type: 'lift', playerId: active });
}

/** Où va un joueur : le receveur se place, le frappeur finit son geste, les autres rentrent à leur place. */
function goalOf({ tick, phase, flight, active, superShot }: GameState, { home, p }: Player, id: number): Vec3 {
  if (superShot?.target === id) {
    // Projeté en arrière, il glisse jusqu'à l'arrêt et y reste, le temps de se relever.
    if (superShot.outcome === 'hit') return p;
    return (phase === 'super' && superShot.stance) || home;
  }
  const reception = phase === 'rally' && id === active ? flight?.reception : null;
  if (reception) return tick < reception.readTick ? home : reception.stance;
  return isKicking(tick, flight, id) ? p : home;
}

/**
 * Le receveur sprinte vers une passe trop courte. Arrivé lancé, il freine aussi fort une fois
 * sa frappe partie, puis se dépêche de rentrer si elle l'a emmené loin de sa place.
 */
function hurryOf({ tick, phase, flight, active, superShot }: GameState, { home, p }: Player, id: number): number {
  if (phase === 'super' && superShot) {
    // Le tireur court prendre son élan, la cible esquive.
    if (id === superShot.shooter) return 1;
    if (id === superShot.target) return superShot.outcome === 'hit' ? 0 : 1;
  }
  if (phase === 'rally' && id === active) return flight?.reception?.hurry ?? 0;
  if (isKicking(tick, flight, id)) return 1;
  return Math.min(1, Math.max(0, Math.hypot(p.x - home.x, p.z - home.z) - PLAY.stepRadius));
}

function isKicking(tick: number, flight: Flight | null, id: number): boolean {
  return flight !== null && flight.from === id && (tick - flight.startTick) * DT < PLAY.followThrough;
}
