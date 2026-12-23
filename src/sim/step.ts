import { integrate, passAim, passApex, passExcess, passLack, solveLaunch } from './ballistics';
import { foresee, planChase, reactionTicks, readTickOf } from './chase';
import { collideBody, enteredBin, resolveCollisions } from './collisions';
import { BALL, BIN, BODY, CEILING, CHASE, DIFFICULTY, DT, FLUB, PASSES, PASS_POWER, PERFECT_FACTOR, PLAY, PLAYER_COUNT, SERVICE, SHOT_SPREAD, SPECIALS, SUPER, TICK_RATE, TIMING, TOUCHES, TRICK, TRICKS } from './config';
import { OPEN_FIELD, type Field } from './field';
import { awayFromBin, clamp, flatDistance } from './math';
import { aimFor, isSpecial, planReception, planTouch, playableSpot, strain, walkPlayer, type ReceptionPlan } from './receive';
import { nextRandom, randomInDisc } from './rng';
import { addPlayer, isAlone, nearestPlayer, playerAt, standAt, suspendRally } from './roster';
import { advanceSuper, chargeSuper, moveSuperBall } from './superShot';
import type { Command, Difficulty, Flight, GameEvent, GameState, LooseCause, PassStyle, Player, Quality, SpecialTouch, Strike, Touch, Trick, Vec3 } from './types';

/** En dessous, le ballon roule contre la poubelle plus qu'il ne la percute. */
const RIM_EVENT_SPEED = 0.4;
const ROLL_TICKS = Math.round(SERVICE.rollSeconds * TICK_RATE);
const HANG_TICKS = Math.round(CHASE.hang * TICK_RATE);
/** Écart maximal entre la hauteur prévue d'un geste et celle du ballon, dû à l'arrondi au tick. */
const MAX_HEIGHT_GAP = 0.06;
const SCOOP_TICKS = Math.round(SERVICE.scoopSeconds * TICK_RATE);

export function createGame(
  seed: number,
  playerCount: number = PLAYER_COUNT,
  field: Field = OPEN_FIELD,
  difficulty: Difficulty = 'normal',
): GameState {
  const state: GameState = {
    difficulty,
    tick: 0,
    rng: seed | 0,
    phase: 'service',
    resumeTick: 0,
    ball: { p: { x: 0, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 } },
    players: field.places(playerCount).map(standAt),
    obstacles: field.obstacles,
    active: 0,
    flight: null,
    serve: null,
    superShot: null,
    buffered: null,
    attemptUsed: false,
    bounceUsed: false,
    streak: null,
    pot: 0,
    multiplier: 0,
    score: 0,
  };
  startService(state);
  return state;
}

/** Partie en ligne de `places` places, toutes libres sauf celle du créateur, qui engage. */
export function createOnlineGame(seed: number, places: number, field: Field, difficulty: Difficulty): GameState {
  const state = createGame(seed, places, field, difficulty);
  state.players.fill(null);
  state.active = addPlayer(state, field)!;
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
  state.players.forEach((player, id) => {
    if (player) walkPlayer(player, goalOf(state, player, id), hurryOf(state, player, id), state.obstacles);
  });
  chase(state, events);
  state.tick++;

  if (state.phase === 'pause' && state.tick >= state.resumeTick) {
    startService(state);
    events.push({ type: 'service', playerId: state.active });
  }
  return events;
}

/** Écart en secondes entre un appui à ce tick et l'appui idéal pour ce vol. Négatif : en avance. */
export function timingOffset(tick: number, flight: Flight): number {
  return (tick - flight.contactTick) * DT + TIMING.swing;
}

/** Un appui en avance n'est jamais perdu, seulement imprécis. En retard, c'est le sol qui tranche. `trick` : le coup spécial préparé. */
export function judgeTiming(offset: number, difficulty: Difficulty = 'normal', trick: Trick | null = null): Quality {
  const timing = DIFFICULTY[difficulty].timing * (trick ? TRICKS[trick].timing : 1);
  // Tolérance d'arrondi, pour que les bornes tombant pile sur un tick soient incluses.
  const distance = Math.abs(offset) - 1e-9;
  if (distance <= TIMING.perfect * timing) return 'perfect';
  return distance <= TIMING.good * timing ? 'good' : 'poor';
}

/** Qualité d'une frappe demandée maintenant, ou null si elle est refusée. L'essai n'est alors pas gâché. */
export function judgeStrike(state: GameState, command: Strike): Quality | null {
  const { active, attemptUsed, difficulty, flight, phase, players, tick } = state;
  if (command.playerId !== active) return null;
  if ('target' in command && (command.target === active || !players[command.target])) return null;
  if (phase !== 'rally' || !flight || attemptUsed) return null;
  // On engage par une passe, sauf seul en jeu, où l'on s'entraîne au tir.
  const served = command.kind === 'pass' || (command.kind === 'shot' && isAlone(state));
  if (flight.kind === 'lift' && !served) return null;
  // Écarte aussi un appui destiné au vol précédent, arrivé trop tard.
  const seenAt = command.seenAt ?? tick;
  if ((seenAt - flight.startTick) * DT < TIMING.ignoreAfterKick) return null;
  return judgeTiming(timingOffset(seenAt, flight), difficulty, flight.trick?.kind);
}

function applyCommand(state: GameState, command: Command, events: GameEvent[]): void {
  if (command.kind === 'roll' || command.kind === 'lift') {
    if (command.playerId === state.active) prepareServe(state, command.kind);
    return;
  }
  if (command.kind === 'prepare') {
    if (command.playerId === state.active) prepareTrick(state, command.trick);
    return;
  }

  const { flight } = state;
  const quality = judgeStrike(state, command);
  if (!quality || !flight) return;
  state.attemptUsed = true;
  if (state.tick <= flight.contactTick) {
    state.buffered = { command, quality };
  } else {
    kick(state, flight, command, quality, events);
  }
}

/**
 * Le receveur se prépare à un coup spécial, ou y renonce : l'anneau se déplace en conséquence. Ce qu'il n'a pas
 * le temps de faire est ignoré, et changer d'avis ne lui fait jamais manquer un ballon.
 */
function prepareTrick(state: GameState, kind: Trick | null): void {
  const { attemptUsed, flight, phase, tick } = state;
  // Un ballon libre a déjà son poursuivant lancé, jambe tendue.
  if (phase !== 'rally' || attemptUsed || !flight?.reception || flight.kind === 'loose' || tick >= flight.contactTick) return;
  if (kind === (flight.trick?.kind ?? null)) return;
  const usual = flight.trick?.usual ?? flight.reception;
  const prepare = (touch: Touch): boolean => {
    const { ball, obstacles } = state;
    const { stance, contactTicks, contactPoint, strain } = planTouch(
      touch, playerAt(state, state.active), ball, usual.stance, TRICK.hurry, obstacles, 0,
    );
    if (strain > 1 || contactTicks * DT < TRICK.minSeconds) return false;
    // Un ballon trop bas ne redescend jamais à cette hauteur.
    if (Math.abs(contactPoint.y - TOUCHES[touch].height) > MAX_HEIGHT_GAP) return false;
    flight.contactTick = tick + contactTicks;
    flight.contactPoint = contactPoint;
    flight.reception = { touch, stance, readTick: tick, hurry: TRICK.hurry };
    return true;
  };
  // Déjà prévu au hasard : rien ne change, sauf le bonus.
  if (kind && (flight.reception.touch === kind || prepare(kind))) flight.trick = { kind, usual };
  else if (flight.trick && [usual.touch, 'foot', 'stretch', 'thigh'].some((touch) => prepare(touch as Touch))) flight.trick = null;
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

/** Ce qu'une frappe cherche à faire, avant dispersion. */
const SHOT_GOAL = {
  style: null,
  target: null,
  power: null,
  points: 0,
  spreads: SHOT_SPREAD,
  excess: 0,
  hurry: 0,
  ideal: { x: 0, y: BIN.height, z: 0 },
  apex: PLAY.shotApex,
};

/** Une cloche trop appuyée part parfois au plafond. Les autres passes ne tirent rien au sort. */
const hitsCeiling = (state: GameState, style: PassStyle, power: number): boolean =>
  style === 'lob' && power >= CEILING.power && nextRandom(state) < CEILING.share;

function passGoal(state: GameState, { style, target, power: asked }: Extract<Strike, { kind: 'pass' }>) {
  const power = clamp(asked);
  const { points, spread: spreads } = PASSES[style];
  const from = state.ball.p;
  return {
    style,
    target,
    power,
    points,
    spreads,
    excess: passExcess(power),
    hurry: passLack(power),
    ideal: passAim(from, playerAt(state, target).home, style, power),
    apex: hitsCeiling(state, style, power) ? CEILING.apex : passApex(from.y, style, power),
  };
}

/** Le joueur actif frappe le ballon qu'il attendait, arrivé par le vol `incoming`. */
function kick(state: GameState, incoming: Flight, command: Strike, quality: Quality, events: GameEvent[]): void {
  const serving = incoming.kind === 'lift';
  // Frapper à son tour valide la passe reçue. Reprendre un ballon libre garde la série, sans l'augmenter.
  if (incoming.kind === 'pass') {
    state.pot += incoming.points;
    state.multiplier++;
  }

  const touch = strikeTouch(state, incoming);
  const bonus = countTrick(state, command, incoming, touch);
  if (command.kind === 'super') {
    chargeSuper(state, command.target, touch, events);
    return;
  }

  const { style, target, power, points, spreads, excess, hurry, ideal, apex } = command.kind === 'pass' ? passGoal(state, command) : SHOT_GOAL;
  const level = DIFFICULTY[state.difficulty];
  const radius = level.spread * spreads[quality] * (1 + PASS_POWER.spread * excess);
  const spread = randomInDisc(state, radius * TOUCHES[touch].spread);
  if (target !== null) {
    const { x, z } = playableSpot(playerAt(state, target), { x: ideal.x + spread.x, z: ideal.z + spread.z }, state.obstacles);
    spread.x = x - ideal.x;
    spread.z = z - ideal.z;
  }
  const from = state.ball.p;
  const launch = (to: Vec3) => {
    const aim: Vec3 = { x: to.x + spread.x, y: to.y, z: to.z + spread.z };
    return { aim, ...solveLaunch(from, aim, apex) };
  };
  const { aim, velocity, ticks } = launch(ideal);
  events.push({ type: 'kick', playerId: command.playerId, kind: command.kind, style, target, power, quality, touch, bonus });
  const risk = target === null ? 0 : level.flub * FLUB.share[quality];
  if (risk > 0 && nextRandom(state) < risk) {
    flub(state, command.playerId, events);
    return;
  }
  state.ball.v = velocity;

  let plan: ReceptionPlan | null = null;
  if (target !== null) {
    const receiver = playerAt(state, target);
    plan = planReception(receiver, state.ball, ideal, hurry, state.obstacles);
    const special = drawSpecial(state, apex);
    if (special && plan.touch === 'foot' && hurry <= SPECIALS.maxHurry) {
      const tailored = launch(aimFor(special, ideal)).velocity;
      const flourish = planTouch(special, receiver, { p: from, v: tailored }, ideal, hurry, state.obstacles);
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
    points: Math.round(points * bonus * (quality === 'perfect' && !serving ? PERFECT_FACTOR : 1)),
    trick: null,
  };
  state.buffered = null;
  state.attemptUsed = false;
  state.phase = target === null ? 'shot' : 'rally';
  if (target !== null) state.active = target;
}

/** Retient le coup spécial que cette frappe réussit, et renvoie ce qu'il multiplie : 1 si elle n'en est pas un. */
function countTrick(state: GameState, { kind }: Strike, { kind: received, trick }: Flight, touch: Touch): number {
  // Repris trop tard, le ballon a pu se jouer autrement. Et la passe d'engagement, trop facile, ne rapporte rien de plus.
  if (kind !== 'pass' || received === 'lift' || !trick || touch !== trick.kind) {
    state.streak = null;
    return 1;
  }
  const count = state.streak?.trick === trick.kind ? state.streak.count + 1 : 1;
  state.streak = { trick: trick.kind, count };
  return 1 + (TRICKS[trick.kind].bonus - 1) * TRICK.repeat ** (count - 1);
}

/** Le ballon part derrière le joueur ou lui reste dans les pieds. `chase` dira qui court après. */
function flub(state: GameState, playerId: number, events: GameEvent[]): void {
  const { ball, tick } = state;
  const way = nextRandom(state) < FLUB.behindShare ? 'behind' : 'feet';
  const { speed, lift } = FLUB[way];
  const { min, max } = FLUB.angle;
  const { x, z } = playerAt(state, playerId).p;
  // Du côté où il se trouve déjà.
  const side = x * ball.p.z - z * ball.p.x < 0 ? -1 : 1;
  const turn = side * (min + (max - min) * nextRandom(state));
  // Derrière, il s'éloigne de la poubelle ; dans les pieds, il retombe devant le joueur.
  const outward = Math.atan2(z, x) + (way === 'feet' ? Math.PI - turn : turn);
  ball.v = { x: Math.cos(outward) * speed, y: lift, z: Math.sin(outward) * speed };
  setLoose(state, { from: playerId, contactTick: tick + 1, contactPoint: { ...ball.p }, reception: null });
  events.push({ type: 'flub', playerId, way });
}

function setLoose(state: GameState, flight: Pick<Flight, 'from' | 'contactTick' | 'contactPoint' | 'reception'>): void {
  state.flight = { kind: 'loose', startTick: state.tick, points: 0, trick: null, ...flight };
  state.buffered = null;
  state.attemptUsed = false;
  state.phase = 'rally';
}

/** Ce qui vient de rendre le ballon libre, ou null. `arrived` : un tir vient d'atteindre la poubelle. */
function looseCause({ phase, tick }: GameState, flight: Flight, events: readonly GameEvent[], arrived: boolean): LooseCause | null {
  if (happened(events, 'flub')) return 'flub';
  if (happened(events, 'ceiling')) return 'ceiling';
  // Le joueur qui court déjà après le ballon avait peut-être prévu de le prendre après ce rebond.
  if (happened(events, 'bounce')) return flight.kind === 'loose' && flight.contactTick > tick ? null : 'bounce';
  if (phase !== 'shot' || tick > flight.contactTick) return null;
  // Un tir ne se révèle manqué qu'au rebord, sauf s'il est franchement manqué : `chase` en juge.
  return arrived || tick === readTickOf(flight.startTick, flight.contactTick) ? 'shot' : null;
}

const happened = (events: readonly GameEvent[], type: GameEvent['type']): boolean => events.some((event) => event.type === type);

/** Envoie le joueur le plus proche sur un ballon qui vient d'être libéré. Sans effet s'il va entrer dans la poubelle. */
function chase(state: GameState, events: GameEvent[]): void {
  const { ball, flight, obstacles, phase, players, tick } = state;
  if (!flight || (phase !== 'rally' && phase !== 'shot')) return;
  const arrived = tick === flight.contactTick || happened(events, 'rim');
  const cause = looseCause(state, flight, events, arrived);
  if (!cause) return;
  const path = foresee(ball, obstacles, !state.bounceUsed);
  if (!path) {
    // Personne n'a besoin d'y toucher : il se comporte comme un tir réussi.
    if (phase === 'rally') {
      state.phase = 'shot';
      flight.contactTick = tick;
    }
    return;
  }
  if (cause === 'shot' && !arrived && tick + path.landing > flight.contactTick + HANG_TICKS) return;

  // Une passe au plafond est rattrapée par un autre que le passeur. Il y en a toujours un : celui qui l'attendait.
  const chaser = nearestPlayer(players, path.points.at(-1)!, cause === 'ceiling' ? flight.from : null);
  const reaction = reactionTicks(state.difficulty);
  const { stance, contactTicks, contactPoint } = planChase(playerAt(state, chaser), path, reaction, obstacles);
  setLoose(state, {
    from: flight.from,
    contactTick: tick + 1 + contactTicks,
    contactPoint,
    reception: { touch: 'stretch', stance, readTick: tick + 1 + reaction, hurry: 1 },
  });
  state.active = chaser;
  events.push({ type: 'loose', playerId: chaser, cause });
}

/** Geste spécial tenté par le prochain receveur s'il est bien placé, ou null. `apex` : la passe doit retomber dessus. */
function drawSpecial(state: GameState, apex: number): SpecialTouch | null {
  const able = SPECIALS.touches.filter((touch) => apex >= TOUCHES[touch].height + SPECIALS.minFall);
  return able[Math.floor((nextRandom(state) / SPECIALS.share) * able.length)] ?? null;
}

/** Geste qui frappe le ballon là où il est : repris en retard, il est parfois retombé trop bas pour le geste prévu. */
function strikeTouch({ ball }: GameState, incoming: Flight): Touch {
  const planned = incoming.reception?.touch ?? 'foot';
  if (!(planned in SPECIALS.lateFrom)) return planned;
  if (ball.p.y > SPECIALS.lateFrom[planned as keyof typeof SPECIALS.lateFrom]) return planned;
  return ball.p.y > SPECIALS.lateFrom.knee ? 'knee' : 'foot';
}

function moveBall(state: GameState, events: GameEvent[]): void {
  const before = { ...state.ball.p };
  if (!moveSuperBall(state)) integrate(state.ball);
  const live = state.phase !== 'pause';
  // Un ballon manqué ou perdu bute sur les joueurs. Avant le contact, c'est au receveur de le jouer.
  const late = state.phase === 'rally' && state.flight !== null && state.tick >= state.flight.contactTick;
  if (late) collideBody(state.ball, playerAt(state, state.active));
  const lost = !live || state.superShot?.stage === 'dodged';
  if (lost) for (const player of state.players) if (player) collideBody(state.ball, player);

  // Un super-tir ne vise pas la poubelle, et finit toujours au sol.
  if (live && state.phase !== 'super' && enteredBin(before, state.ball.p)) {
    const points = state.pot * state.multiplier;
    state.score += points;
    events.push({ type: 'basket', playerId: state.flight?.from ?? state.active, points });
    endRally(state);
  }

  // Les meubles n'arrêtent que les ballons libres ou perdus : une passe ou un tir en vol ne change jamais de trajectoire.
  const loose = lost || (state.flight !== null && (state.flight.kind === 'loose' || state.tick >= state.flight.contactTick));
  const contacts = resolveCollisions(state.ball, state.superShot ? SUPER.wallBounce : BALL.wallBounce, loose ? state.obstacles : []);
  if (contacts.binSpeed > RIM_EVENT_SPEED) events.push({ type: 'rim', speed: contacts.binSpeed });
  if (contacts.ceilingSpeed > 0 && state.phase === 'rally') events.push({ type: 'ceiling', speed: contacts.ceilingSpeed });
  if (contacts.floor && state.phase !== 'pause') {
    if (state.flight?.kind === 'lift') {
      events.push({ type: 'fumble', playerId: state.active });
      suspendRally(state, SERVICE.retrySeconds);
    } else if (!state.bounceUsed && !state.superShot) {
      state.bounceUsed = true;
      events.push({ type: 'bounce' });
    } else {
      events.push({ type: 'floor', lostPot: state.pot * state.multiplier });
      endRally(state, state.superShot ? SUPER.pauseSeconds : PLAY.pauseSeconds);
    }
  }
}

/** Fin de la série, marquée ou perdue. */
function endRally(state: GameState, pauseSeconds: number = PLAY.pauseSeconds): void {
  suspendRally(state, pauseSeconds);
  state.pot = 0;
  state.multiplier = 0;
  state.bounceUsed = false;
  state.streak = null;
}

function startService(state: GameState): void {
  state.phase = 'service';
  state.serve = null;
  state.superShot = null;
  // Les autres sont partis en pleine série : à l'entraînement, il n'y a rien à gagner.
  if (isAlone(state)) {
    state.pot = 0;
    state.multiplier = 0;
  }
  state.ball = { p: groundSpot(playerAt(state, state.active), SERVICE.restFront), v: { x: 0, y: 0, z: 0 } };
}

/** Ballon posé à `front` mètres du corps d'un joueur à sa place, qui finit peut-être d'y revenir. */
function groundSpot({ home }: Player, front: number): Vec3 {
  return awayFromBin(home, BODY.offset - front, BALL.radius);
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
    trick: null,
  };
  state.serve = null;
  state.phase = 'rally';
  events.push({ type: 'lift', playerId: active });
}

/** Où va un joueur : le receveur se place, le frappeur finit son geste, les autres rentrent à leur place. */
function goalOf({ tick, phase, flight, active, superShot }: GameState, { home, p }: Player, id: number): Vec3 {
  if (superShot?.target === id) {
    // Projeté en arrière, il glisse jusqu'à l'arrêt et y reste, le temps de se relever.
    if (superShot.stage === 'hit') return p;
    return phase === 'super' ? superShot.stance : home;
  }
  const reception = phase === 'rally' && id === active ? flight?.reception : null;
  // Un ballon libre surprend le joueur là où il se trouve, pas toujours à sa place.
  if (reception) return tick >= reception.readTick ? reception.stance : flight?.kind === 'loose' ? p : home;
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
    if (id === superShot.target) return superShot.stage === 'hit' ? 0 : 1;
  }
  if (phase === 'rally' && id === active) return flight?.reception?.hurry ?? 0;
  if (isKicking(tick, flight, id)) return 1;
  const away = flatDistance(p, home);
  // Le ballon perdu, il va servir : il se dépêche, surtout s'il a couru loin.
  if (phase === 'pause' && id === active) return Math.min(1, (2 * away) / PLAY.stepRadius);
  return clamp(away - PLAY.stepRadius);
}

function isKicking(tick: number, flight: Flight | null, id: number): boolean {
  return flight !== null && flight.from === id && (tick - flight.startTick) * DT < PLAY.followThrough;
}
