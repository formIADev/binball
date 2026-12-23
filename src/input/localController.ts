import { DT, PASS_POWER } from '../sim/config';
import { clamp } from '../sim/math';
import { playerAt } from '../sim/roster';
import type { Controls } from '../game/session';
import type { Command, GameState, PassStyle, Trick } from '../sim/types';

/**
 * Action demandée : une passe part au relâchement, le reste à l'appui. Les instants sont
 * dans la même horloge que `performance.now()`.
 */
type Press =
  | { time: number; kind: 'shot' | 'super' | ServeMove }
  | { time: number; kind: 'pass'; since: number; style: PassStyle };
type ServeMove = 'roll' | 'lift';

/** Ce qui change d'une partie à l'autre. */
export interface Setting {
  /** Place du joueur, ou null s'il les contrôle toutes à tour de rôle. */
  me: number | null;
  /** Vitesse du jeu : la charge d'une passe la suit, comme tout le reste. */
  speed: number;
  /** À quel point la perspective du lieu écarte à l'écran les joueurs du premier plan, pour viser aux flèches. */
  foreshortening: number;
}

export interface LocalController extends Controls {
  /** Écoute ou ignore clavier et souris, et oublie ce qui était en cours. */
  listen(active: boolean, setting?: Partial<Setting>): void;
  /** Coéquipier visé pour le prochain appui, ou null s'il n'y a personne d'autre. */
  readonly target: number | null;
  /** Type de passe choisi, selon la touche maintenue. Gardé pendant la charge si elle est relâchée. */
  readonly style: PassStyle;
  /** Coup spécial voulu pour la prochaine passe, ou null. Gardé pendant la charge si la touche est relâchée. */
  readonly trick: Trick | null;
  /** Puissance de la passe en cours de charge à l'instant `now`, ou null si aucune ne se prépare. */
  charge(state: GameState, now: number): number | null;
  /** Garde la visée valide : seul, on change de joueur à chaque passe ; en ligne, des coéquipiers arrivent et partent. */
  sync(state: GameState): void;
}

/** Codes physiques : KeyA est la touche Q d'un clavier AZERTY. */
const ACTION_KEYS: Record<string, 'pass' | 'shot' | 'super' | 'left' | 'right'> = {
  Space: 'pass',
  Enter: 'shot',
  NumpadEnter: 'shot',
  KeyF: 'super',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
};
/** À maintenir pendant l'appui. KeyW est la touche Z d'un clavier AZERTY. */
const STYLE_KEYS: Record<string, PassStyle> = { ArrowUp: 'lob', KeyW: 'lob', ArrowDown: 'direct', KeyS: 'direct' };
/** À maintenir pour un coup spécial, que choisit le type de passe. */
const TRICK_KEY = 'KeyE';
const STYLE_TRICKS: Record<PassStyle, Trick> = { normal: 'knee', lob: 'kiss', direct: 'scorpion' };
/** Les mêmes touches engagent, l'une après l'autre, tant que le ballon est au sol. */
const SERVE_MOVES: Record<PassStyle, ServeMove | null> = { direct: 'roll', lob: 'lift', normal: null };
const LEFT_BUTTON = 'mouse-left';

/** Le ballon est au sol, et le joueur n'a pas fini de l'engager. */
const isServing = ({ phase, serve }: GameState) => phase === 'service' && (serve?.liftTick ?? null) === null;

/**
 * Puissance d'une passe tenue de `since` à `until`. La charge repart de zéro quand le ballon
 * part : une touche gardée enfoncée depuis plus longtemps ne donne pas d'avance.
 * `speed` convertit ce temps réel en temps de jeu.
 */
function powerOf(state: GameState, since: number, until: number, speed: number): number {
  const available = state.flight ? (state.tick - state.flight.startTick) * DT : 0;
  const held = Math.min(available, ((until - since) / 1000) * speed);
  const { tapSeconds, fullSeconds } = PASS_POWER;
  return clamp((held - tapSeconds) / (fullSeconds - tapSeconds));
}

/**
 * Traduit clavier et souris en commandes : pour ma place en ligne, pour le joueur actif sinon. La simulation
 * ignore qui est humain : la règle « un humain contrôle tout le monde » ne vit qu'ici.
 */
export function createLocalController(
  surface: HTMLElement,
  playerScreenPosition: (id: number) => { x: number; y: number },
): LocalController {
  const presses: Press[] = [];
  let latest: GameState | null = null;
  let active = true;
  let setting: Setting = { me: null, speed: 1, foreshortening: 0.01 };
  let target: number | null = null;
  /** Touches de type maintenues, la plus récente en dernier. */
  const held = new Set<string>();
  /** Passe en cours de charge : la touche ou le bouton tenu, et depuis quand. */
  let charging: { source: string; since: number; style: PassStyle; special: boolean } | null = null;
  /** La touche des coups spéciaux est maintenue. */
  let special = false;
  /** Dernier coup demandé, et le vol concerné : chaque ballon reçu repart d'une réception normale. */
  let asked: { startTick: number; trick: Trick | null } | null = null;
  /** Le clic droit en cours ramène le ballon : le relâcher le lèvera. */
  let rolling = false;
  /** Dernière position de la souris, ou null si le clavier a visé en dernier. */
  let pointer: { x: number; y: number } | null = null;

  const playerOf = (state: GameState) => setting.me ?? state.active;
  const isMyTurn = (state: GameState) => playerOf(state) === state.active;
  const amServing = () => latest !== null && isMyTurn(latest) && isServing(latest);
  const teammates = (state: GameState) => state.players.flatMap((player, id) => (player && id !== playerOf(state) ? [id] : []));

  function aimAtPointer(state: GameState, at: { x: number; y: number }): void {
    let best = Infinity;
    target = null;
    for (const id of teammates(state)) {
      const spot = playerScreenPosition(id);
      const distance = Math.hypot(spot.x - at.x, spot.y - at.y);
      if (distance < best) {
        best = distance;
        target = id;
      }
    }
  }

  /** Passe au coéquipier suivant dans le sens de la flèche, tel qu'on le voit à l'écran. */
  function moveAim(state: GameState, direction: -1 | 1): void {
    pointer = null;
    // À nombre pair, les joueurs sont alignés deux à deux : à l'écran, le plus proche paraît plus à l'extérieur.
    const across = (id: number) => {
      const { home } = playerAt(state, id);
      return home.x * (1 - setting.foreshortening * home.z);
    };
    const ordered = teammates(state).sort((a, b) => across(a) - across(b));
    if (target === null || !ordered.length) return;
    const next = ordered.indexOf(target) + direction + ordered.length;
    target = ordered[next % ordered.length]!;
  }

  function currentStyle(): PassStyle {
    return charging?.style ?? STYLE_KEYS[[...held].at(-1) ?? ''] ?? 'normal';
  }

  function currentTrick(): Trick | null {
    return charging?.special ?? special ? STYLE_TRICKS[currentStyle()] : null;
  }

  /** Prévient le jeu quand le coup voulu change, sans attendre la passe : le joueur doit avoir le temps de se placer. */
  function prepareTrick(state: GameState): Command | null {
    const { active: playerId, attemptUsed, flight, phase } = state;
    if (phase !== 'rally' || !flight || attemptUsed || !isMyTurn(state)) return null;
    const trick = currentTrick();
    const known = asked?.startTick === flight.startTick ? asked.trick : null;
    if (trick === known) return null;
    asked = { startTick: flight.startTick, trick };
    return { playerId, kind: 'prepare', trick };
  }

  /** Plafonné à maintenant : un horodatage en avance retarderait la frappe d'autant. */
  const timeOf = (event: Event) => Math.min(event.timeStamp, performance.now());

  /** Annule la passe en charge : relâchée plus tard, elle gâcherait l'essai suivant. */
  function shoot(event: Event, kind: 'shot' | 'super'): void {
    charging = null;
    presses.push({ time: timeOf(event), kind });
  }

  function chargePass(event: Event, source: string): void {
    charging ??= { source, since: timeOf(event), style: currentStyle(), special };
  }

  function releasePass(event: Event, source: string): void {
    if (charging?.source !== source) return;
    const { since, style } = charging;
    presses.push({ time: timeOf(event), kind: 'pass', since, style });
    charging = null;
  }

  /** Null si ce n'est pas à moi de jouer, ou s'il n'y a personne à viser. */
  function commandOf(press: Press, state: GameState): Command | null {
    if (!isMyTurn(state)) return null;
    const playerId = state.active;
    switch (press.kind) {
      case 'pass':
        return target === null ? null : { playerId, kind: 'pass', target, style: press.style, power: powerOf(state, press.since, press.time, setting.speed) };
      case 'super':
        return target === null ? null : { playerId, kind: 'super', target };
      default:
        return { playerId, kind: press.kind };
    }
  }

  function releaseAll(): void {
    held.clear();
    special = false;
    charging = null;
    rolling = false;
  }

  window.addEventListener('keydown', (event) => {
    if (!active) return;
    // Laisse au navigateur ses raccourcis (Ctrl+S, Ctrl+D…).
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const style = STYLE_KEYS[event.code];
    if (style) {
      event.preventDefault();
      if (event.repeat) return;
      // Une touche qui engage ne choisit pas la passe : encore tenue au moment de passer, elle surprendrait.
      const move = amServing() ? SERVE_MOVES[style] : null;
      if (move) {
        presses.push({ time: timeOf(event), kind: move });
        return;
      }
      held.add(event.code);
      if (charging) charging.style = style;
      return;
    }
    if (event.code === TRICK_KEY) {
      event.preventDefault();
      special = true;
      if (charging) charging.special = true;
      return;
    }
    const action = ACTION_KEYS[event.code];
    if (!action) return;
    event.preventDefault();
    if (event.repeat) return;
    if (action === 'pass') chargePass(event, event.code);
    else if (action === 'shot' || action === 'super') shoot(event, action);
    else if (latest) moveAim(latest, action === 'left' ? -1 : 1);
  });

  window.addEventListener('keyup', (event) => {
    held.delete(event.code);
    if (event.code === TRICK_KEY) special = false;
    releasePass(event, event.code);
  });
  window.addEventListener('blur', releaseAll);

  const point = (event: MouseEvent) => {
    const bounds = surface.getBoundingClientRect();
    pointer = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    if (latest) aimAtPointer(latest, pointer);
  };
  surface.addEventListener('pointermove', point);
  // `mousedown` et non `pointerdown`, qui ignore un second bouton tant que le premier est enfoncé.
  surface.addEventListener('mousedown', (event) => {
    point(event);
    if (event.button === 0) chargePass(event, LEFT_BUTTON);
    if (event.button !== 2) return;
    rolling = amServing();
    if (rolling) presses.push({ time: timeOf(event), kind: 'roll' });
    else shoot(event, 'shot');
  });
  // Sur `window` : le bouton peut être relâché hors du jeu.
  window.addEventListener('mouseup', (event) => {
    if (event.button === 0) releasePass(event, LEFT_BUTTON);
    if (event.button !== 2 || !rolling) return;
    rolling = false;
    presses.push({ time: timeOf(event), kind: 'lift' });
  });
  surface.addEventListener('contextmenu', (event) => event.preventDefault());

  return {
    listen(next, changes) {
      setting = { ...setting, ...changes };
      active = next;
      releaseAll();
      presses.length = 0;
      asked = null;
    },
    get target() {
      return target;
    },
    get style() {
      return currentStyle();
    },
    get trick() {
      return currentTrick();
    },
    charge(state, now) {
      const ready = state.phase === 'rally' && !state.attemptUsed && target !== null && isMyTurn(state);
      return charging && ready ? powerOf(state, charging.since, now, setting.speed) : null;
    },
    sync(state) {
      latest = state;
      const { length } = state.players;
      const own = playerOf(state);
      if (target !== null && target !== own && state.players[target]) return;
      if (pointer) return aimAtPointer(state, pointer);
      // Deux places plus loin, ou la suivante qui soit prise.
      const steps = (id: number) => (id - own - 2 + 2 * length) % length;
      target = teammates(state).sort((a, b) => steps(a) - steps(b))[0] ?? null;
    },
    take(state, time) {
      const commands: Command[] = [];
      while (presses[0] && presses[0].time <= time) {
        const command = commandOf(presses.shift()!, state);
        if (command) commands.push(command);
      }
      // Une frappe déjà demandée garde le coup préparé, même si la touche est relâchée en même temps.
      const prepare = commands.length || presses.length ? null : prepareTrick(state);
      return prepare ? [prepare] : commands;
    },
  };
}
