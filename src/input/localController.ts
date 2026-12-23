import { DT, PASS_POWER } from '../sim/config';
import type { Command, GameState, PassStyle } from '../sim/types';

/**
 * Action demandée : une passe part au relâchement, le reste à l'appui. Les instants sont
 * dans la même horloge que `performance.now()`.
 */
type Press =
  | { time: number; kind: 'shot' | 'super' | ServeMove }
  | { time: number; kind: 'pass'; since: number; style: PassStyle };
type ServeMove = 'roll' | 'lift';

export interface LocalController {
  /**
   * Écoute ou ignore clavier et souris, et oublie ce qui était en cours. `speed` est la vitesse
   * du jeu : la charge d'une passe la suit, comme tout le reste. `foreshortening` : à quel point la
   * perspective du lieu écarte à l'écran les joueurs du premier plan, pour viser aux flèches.
   */
  listen(active: boolean, speed?: number, foreshortening?: number): void;
  /** Coéquipier visé pour le prochain appui. */
  readonly target: number;
  /** Type de passe choisi, selon la touche maintenue. Gardé pendant la charge si elle est relâchée. */
  readonly style: PassStyle;
  /** Puissance de la passe en cours de charge à l'instant `now`, ou null si aucune ne se prépare. */
  charge(state: GameState, now: number): number | null;
  /** Garde la visée valide : le joueur actif change à chaque passe. */
  sync(state: GameState): void;
  /** Commandes dont l'instant est antérieur à `time`, à appliquer au tick courant. */
  take(state: GameState, time: number): Command[];
}

const PASS_KEYS = new Set(['Space']);
const SHOT_KEYS = new Set(['Enter', 'NumpadEnter']);
const SUPER_KEYS = new Set(['KeyF']);
// Codes physiques : KeyA est la touche Q d'un clavier AZERTY.
const LEFT_KEYS = new Set(['ArrowLeft', 'KeyA']);
const RIGHT_KEYS = new Set(['ArrowRight', 'KeyD']);
/** À maintenir pendant l'appui. KeyW est la touche Z d'un clavier AZERTY. */
const STYLE_KEYS: Record<string, PassStyle> = { ArrowUp: 'lob', KeyW: 'lob', ArrowDown: 'direct', KeyS: 'direct' };
/** Les mêmes touches engagent, l'une après l'autre, tant que le ballon est au sol. */
const SERVE_MOVES: Record<PassStyle, ServeMove | null> = { direct: 'roll', lob: 'lift', normal: null };
const LEFT_BUTTON = 'mouse-left';

/** Le ballon est au sol, et le joueur n'a pas fini de l'engager. */
const isServing = (state: GameState | null) => state?.phase === 'service' && (state.serve?.liftTick ?? null) === null;

/**
 * Puissance d'une passe tenue de `since` à `until`. La charge repart de zéro quand le ballon
 * part : une touche gardée enfoncée depuis plus longtemps ne donne pas d'avance.
 * `speed` convertit ce temps réel en temps de jeu.
 */
function powerOf(state: GameState, since: number, until: number, speed: number): number {
  const available = state.flight ? (state.tick - state.flight.startTick) * DT : 0;
  const held = Math.min(available, ((until - since) / 1000) * speed);
  const { tapSeconds, fullSeconds } = PASS_POWER;
  return Math.min(1, Math.max(0, (held - tapSeconds) / (fullSeconds - tapSeconds)));
}

/**
 * Traduit clavier et souris en commandes pour le joueur actif. La simulation ignore
 * qui est humain : cette règle « un humain contrôle tout le monde » ne vit qu'ici.
 */
export function createLocalController(
  surface: HTMLElement,
  playerScreenPosition: (id: number) => { x: number; y: number },
): LocalController {
  const presses: Press[] = [];
  let latest: GameState | null = null;
  let active = true;
  let gameSpeed = 1;
  let perspective = 0.01;
  let target = -1;
  /** Touches de type maintenues, la plus récente en dernier. */
  const held = new Set<string>();
  /** Passe en cours de charge : la touche ou le bouton tenu, et depuis quand. */
  let charging: { source: string; since: number; style: PassStyle } | null = null;
  /** Le clic droit en cours ramène le ballon : le relâcher le lèvera. */
  let rolling = false;
  /** Dernière position de la souris, ou null si le clavier a visé en dernier. */
  let pointer: { x: number; y: number } | null = null;

  const teammates = (state: GameState) => state.players.map((_, id) => id).filter((id) => id !== state.active);

  function aimAtPointer(state: GameState, at: { x: number; y: number }): void {
    let best = Infinity;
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
    const across = (id: number) => state.players[id]!.home.x * (1 - perspective * state.players[id]!.home.z);
    const ordered = teammates(state).sort((a, b) => across(a) - across(b));
    const next = ordered.indexOf(target) + direction + ordered.length;
    target = ordered[next % ordered.length]!;
  }

  function currentStyle(): PassStyle {
    return charging?.style ?? STYLE_KEYS[[...held].at(-1) ?? ''] ?? 'normal';
  }

  /** Plafonné à maintenant : un horodatage en avance retarderait la frappe d'autant. */
  const timeOf = (event: Event) => Math.min(event.timeStamp, performance.now());

  /** Annule la passe en charge : relâchée plus tard, elle gâcherait l'essai suivant. */
  function shoot(event: Event, kind: 'shot' | 'super'): void {
    charging = null;
    presses.push({ time: timeOf(event), kind });
  }

  function chargePass(event: Event, source: string): void {
    charging ??= { source, since: timeOf(event), style: currentStyle() };
  }

  function releasePass(event: Event, source: string): void {
    if (charging?.source !== source) return;
    const { since, style } = charging;
    presses.push({ time: timeOf(event), kind: 'pass', since, style });
    charging = null;
  }

  function commandOf(press: Press, state: GameState): Command {
    const playerId = state.active;
    switch (press.kind) {
      case 'pass':
        return { playerId, kind: 'pass', target, style: press.style, power: powerOf(state, press.since, press.time, gameSpeed) };
      case 'super':
        return { playerId, kind: 'super', target };
      default:
        return { playerId, kind: press.kind };
    }
  }

  function releaseAll(): void {
    held.clear();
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
      const move = isServing(latest) ? SERVE_MOVES[style] : null;
      if (move) {
        presses.push({ time: timeOf(event), kind: move });
        return;
      }
      held.add(event.code);
      if (charging) charging.style = style;
      return;
    }
    const passing = PASS_KEYS.has(event.code);
    const shooting = SHOT_KEYS.has(event.code);
    const blasting = SUPER_KEYS.has(event.code);
    const left = LEFT_KEYS.has(event.code);
    const right = RIGHT_KEYS.has(event.code);
    if (!passing && !shooting && !blasting && !left && !right) return;
    event.preventDefault();
    if (event.repeat) return;
    if (passing) chargePass(event, event.code);
    else if (shooting) shoot(event, 'shot');
    else if (blasting) shoot(event, 'super');
    else if (latest) moveAim(latest, left ? -1 : 1);
  });

  window.addEventListener('keyup', (event) => {
    held.delete(event.code);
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
    rolling = isServing(latest);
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
    listen(next, speed = gameSpeed, foreshortening = perspective) {
      perspective = foreshortening;
      active = next;
      gameSpeed = speed;
      releaseAll();
      presses.length = 0;
    },
    get target() {
      return target;
    },
    get style() {
      return currentStyle();
    },
    charge(state, now) {
      const ready = state.phase === 'rally' && !state.attemptUsed;
      return charging && ready ? powerOf(state, charging.since, now, gameSpeed) : null;
    },
    sync(state) {
      latest = state;
      if (target !== state.active && state.players[target]) return;
      if (pointer) aimAtPointer(state, pointer);
      else target = (state.active + 2) % state.players.length;
    },
    take(state, time) {
      const commands: Command[] = [];
      while (presses[0] && presses[0].time <= time) {
        const press = presses.shift()!;
        commands.push(commandOf(press, state));
      }
      return commands;
    },
  };
}
