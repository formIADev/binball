import { DIFFICULTIES, MAX_PLAYERS, SPEEDS, VENUES, type GameSettings } from '../game/settings';
import type { Ball, Command, GameEvent, GameState, PassStyle, Player, Quality, Reception, Serve, Strike, SuperShot, Touch, Trick, Vec3 } from '../sim/types';

/**
 * À augmenter dès qu'un message ou une règle de `src/sim/` change : l'invité prévoit la suite avec sa propre
 * simulation, qui doit être celle du créateur. `hello` et `refused` gardent toujours la même forme.
 */
export const PROTOCOL_VERSION = 5;

/** Réglages communs. Le nombre de joueurs dépend de qui arrive. */
export type OnlineSettings = Omit<GameSettings, 'players'>;
/** Les meubles ne circulent pas : chacun a ceux de son décor. */
export type SharedState = Omit<GameState, 'obstacles'>;
type Unsigned<Order> = Order extends Command ? Omit<Order, 'playerId'> : never;
/** Commande d'un invité, sans son auteur : le créateur le connaît par sa connexion. */
export type Order = Unsigned<Command>;

export type GuestMessage =
  | { type: 'hello'; version: number; name: string }
  /** Le lieu est chargé : le joueur peut apparaître. */
  | { type: 'ready' }
  | { type: 'play'; order: Order }
  | { type: 'alive' }
  | { type: 'bye' };

export interface Snapshot {
  /** Instant réel de ce tick chez le créateur, en ms. */
  clock: number;
  state: SharedState;
  /** Ce qui s'est passé pendant ce tick, et la position du ballon juste avant. */
  events: GameEvent[];
  impact: Vec3;
  /** Dernier pseudo connu à chaque place. */
  names: (string | null)[];
}

export type HostMessage =
  | { type: 'refused'; reason: 'version' | 'full' }
  | { type: 'welcome'; settings: OnlineSettings }
  /** Place de l'invité. L'état qui suit l'y montre déjà. */
  | { type: 'seat'; me: number }
  | ({ type: 'state' } & Snapshot)
  | { type: 'alive' }
  | { type: 'bye' };

export const NAME_LENGTH = 14;
/** Sans O, 0, I ni 1, faciles à confondre. */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 5;

/** Pseudo sur une ligne, sans caractère invisible, coupé à la bonne longueur. */
export function cleanName(raw: string): string {
  const visible = raw.replace(/\s+/gu, ' ').replace(/\p{C}/gu, '').trim();
  return [...visible].slice(0, NAME_LENGTH).join('').trim() || 'Joueur';
}

export const makeCode = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (byte) => LETTERS[byte % LETTERS.length]).join('');

/** Code saisi à la main, en minuscules ou avec des espaces. Null s'il ne peut pas exister. */
export function readCode(raw: string): string | null {
  const code = raw.toUpperCase().replace(/[\s-]/g, '');
  return code.length === CODE_LENGTH && [...code].every((letter) => LETTERS.includes(letter)) ? code : null;
}

// Lecture : tout ce qui arrive est vérifié et recopié champ par champ. Un seul écart rejette le message entier.

type Read<Value> = (raw: unknown) => Value;

function reject(): never {
  throw new TypeError('Message invalide');
}
/** NaN et l'infini n'existent pas en JSON, et aucune comparaison ne les accepte. */
const number = (min: number, max: number): Read<number> => (raw) => (typeof raw === 'number' && raw >= min && raw <= max ? raw : reject());
const integer = (min: number, max: number): Read<number> => (raw) => (Number.isInteger(raw) ? number(min, max)(raw) : reject());
const flag: Read<boolean> = (raw) => (typeof raw === 'boolean' ? raw : reject());
const text = (max: number): Read<string> => (raw) => (typeof raw === 'string' && raw.length <= max ? raw : reject());
const oneOf = <const Value>(...values: readonly Value[]): Read<Value> => (raw) => values.find((value) => value === raw) ?? reject();
const nullable = <Value>(read: Read<Value>): Read<Value | null> => (raw) => (raw === null ? null : read(raw));
const optional = <Value>(read: Read<Value>): Read<Value | undefined> => (raw) => (raw === undefined ? undefined : read(raw));
const list = <Value>(read: Read<Value>, max: number): Read<Value[]> => (raw) =>
  Array.isArray(raw) && raw.length <= max ? raw.map((item) => read(item)) : reject();

function object<Value extends object>(fields: { [Key in keyof Value]-?: Read<Value[Key]> }): Read<Value> {
  return (raw) => {
    if (typeof raw !== 'object' || raw === null) reject();
    const value: Partial<Value> = {};
    for (const key in fields) {
      const field = fields[key]((raw as Value)[key]);
      if (field !== undefined) value[key] = field;
    }
    return value as Value;
  };
}

/** Une forme par valeur du champ `tag`, qui n'est donc pas à redire dans chacune. */
function tagged<Tag extends string, Value extends Record<Tag, string>>(
  tag: Tag,
  variants: { [Kind in Value[Tag]]: Read<Omit<Extract<Value, Record<Tag, Kind>>, Tag>> },
): Read<Value> {
  return (raw) => {
    const kind = (raw as Record<string, unknown> | null)?.[tag];
    if (typeof kind !== 'string' || !Object.hasOwn(variants, kind)) reject();
    return { [tag]: kind, ...variants[kind as Value[Tag]](raw) } as unknown as Value;
  };
}

const nothing = object<{}>({});
/** Bien plus grand que la salle. */
const coordinate = number(-1000, 1000);
const vector = object<Vec3>({ x: coordinate, y: coordinate, z: coordinate });
const tick = integer(0, Number.MAX_SAFE_INTEGER);
const count = tick;
const seat = integer(0, MAX_PLAYERS - 1);
const share = number(0, 1);
const style = oneOf<PassStyle>('normal', 'lob', 'direct');
const quality = oneOf<Quality>('perfect', 'good', 'poor');
const touch = oneOf<Touch>('foot', 'stretch', 'thigh', 'head', 'knee', 'heel', 'kiss', 'scorpion');
const trick = oneOf<Trick>('knee', 'kiss', 'scorpion');
const difficulty = oneOf(...DIFFICULTIES.map(({ value }) => value));
/** Nettoyé des deux côtés : personne n'est tenu d'envoyer un pseudo correct. */
const name: Read<string> = (raw) => cleanName(text(200)(raw));
const names = list(nullable(name), MAX_PLAYERS);

const seen = { seenAt: optional(tick) };
const order = tagged<'kind', Order>('kind', {
  pass: object({ target: seat, style, power: share, ...seen }),
  shot: object(seen),
  super: object({ target: seat, ...seen }),
  roll: nothing,
  lift: nothing,
  prepare: object({ trick: nullable(trick) }),
});
const strike = tagged<'kind', Strike>('kind', {
  pass: object({ playerId: seat, target: seat, style, power: share, ...seen }),
  shot: object({ playerId: seat, ...seen }),
  super: object({ playerId: seat, target: seat, ...seen }),
});

const reception = object<Reception>({ touch, stance: vector, readTick: tick, hurry: share });

const state = object<SharedState>({
  difficulty,
  tick,
  rng: integer(-(2 ** 31), 2 ** 31),
  phase: oneOf('service', 'rally', 'shot', 'super', 'pause'),
  resumeTick: tick,
  ball: object<Ball>({ p: vector, v: vector }),
  players: list(nullable(object<Player>({ home: vector, p: vector, v: vector })), MAX_PLAYERS),
  active: seat,
  flight: nullable(object<NonNullable<GameState['flight']>>({
    kind: oneOf('pass', 'shot', 'lift', 'loose'),
    from: seat,
    startTick: tick,
    contactTick: tick,
    contactPoint: vector,
    reception: nullable(reception),
    trick: nullable(object<NonNullable<NonNullable<GameState['flight']>['trick']>>({ kind: trick, usual: reception })),
    points: count,
  })),
  serve: nullable(object<Serve>({ rollTick: tick, liftTick: nullable(tick) })),
  superShot: nullable(object<SuperShot>({
    shooter: seat,
    target: seat,
    strikeTick: tick,
    impactTick: tick,
    direction: vector,
    stance: vector,
    dodge: nullable(oneOf(-1, 1)),
    stage: oneOf('charge', 'flight', 'hit', 'dodged'),
  })),
  buffered: nullable(object<NonNullable<GameState['buffered']>>({ command: strike, quality })),
  attemptUsed: flag,
  bounceUsed: flag,
  streak: nullable(object<NonNullable<GameState['streak']>>({ trick, count })),
  pot: count,
  multiplier: count,
  score: count,
});

/** La simulation et l'affichage comptent sur la présence de ces joueurs, et de ce qui va avec chaque phase. */
function coherent({ active, buffered, flight, phase, players, superShot }: SharedState): boolean {
  const needed = [active];
  if (superShot) needed.push(superShot.shooter, superShot.target);
  if (buffered && 'target' in buffered.command) needed.push(buffered.command.target);
  return players.length === MAX_PLAYERS
    && needed.every((id) => players[id])
    && (flight !== null || (phase !== 'rally' && phase !== 'shot'))
    && (superShot !== null || phase !== 'super');
}

const event = tagged<'type', GameEvent>('type', {
  service: object({ playerId: seat }),
  lift: object({ playerId: seat }),
  fumble: object({ playerId: seat }),
  kick: object({
    playerId: seat,
    kind: oneOf('pass', 'shot'),
    style: nullable(style),
    target: nullable(seat),
    power: nullable(share),
    quality,
    touch,
    bonus: number(1, 10),
  }),
  superCharge: object({ playerId: seat, target: seat, touch }),
  superStrike: object({ playerId: seat, target: seat }),
  superImpact: object({ playerId: seat, outcome: oneOf('hit', 'dodged') }),
  flub: object({ playerId: seat, way: oneOf('behind', 'feet') }),
  loose: object({ playerId: seat, cause: oneOf('shot', 'flub', 'ceiling', 'bounce') }),
  ceiling: object({ speed: number(0, 1000) }),
  bounce: nothing,
  miss: object({ playerId: seat }),
  rim: object({ speed: number(0, 1000) }),
  basket: object({ playerId: seat, points: count }),
  floor: object({ lostPot: count }),
});

const guestMessage = tagged<'type', GuestMessage>('type', {
  hello: object({ version: count, name }),
  ready: nothing,
  play: object({ order }),
  alive: nothing,
  bye: nothing,
});

const hostMessage = tagged<'type', HostMessage>('type', {
  refused: object({ reason: oneOf('version', 'full') }),
  welcome: object({
    settings: object<OnlineSettings>({
      venue: oneOf(...VENUES.map(({ value }) => value)),
      speed: oneOf(...SPEEDS.map(({ value }) => value)),
      difficulty,
    }),
  }),
  seat: object({ me: seat }),
  state: object<Snapshot>({
    clock: number(0, Number.MAX_SAFE_INTEGER),
    state: (raw) => {
      const value = state(raw);
      return coherent(value) ? value : reject();
    },
    events: list(event, 20),
    impact: vector,
    names,
  }),
  alive: nothing,
  bye: nothing,
});

/** Null si le message est illisible, incomplet ou absurde. */
const reader = <Message>(read: Read<Message>) => (raw: string): Message | null => {
  try {
    return read(JSON.parse(raw));
  } catch {
    return null;
  }
};
export const readGuestMessage = reader(guestMessage);
export const readHostMessage = reader(hostMessage);
