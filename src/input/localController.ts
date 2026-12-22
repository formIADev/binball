import type { Command, GameState, KickKind } from '../sim/types';

interface Press {
  /** Horodatage de l'événement, dans la même horloge que `performance.now()`. */
  time: number;
  kind: KickKind;
}

export interface LocalController {
  /** Coéquipier visé pour le prochain appui. */
  readonly target: number;
  /** Garde la visée valide : le joueur actif change à chaque passe. */
  sync(state: GameState): void;
  /** Commandes dont l'appui est antérieur à `time`, à appliquer au tick courant. */
  take(state: GameState, time: number): Command[];
}

const PASS_KEYS = new Set(['Space']);
const SHOT_KEYS = new Set(['Enter', 'NumpadEnter']);
// Codes physiques : KeyA est la touche Q d'un clavier AZERTY.
const LEFT_KEYS = new Set(['ArrowLeft', 'KeyA']);
const RIGHT_KEYS = new Set(['ArrowRight', 'KeyD']);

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
  let target = -1;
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
    const ordered = teammates(state).sort((a, b) => state.players[a]!.home.x - state.players[b]!.home.x);
    const next = ordered.indexOf(target) + direction + ordered.length;
    target = ordered[next % ordered.length]!;
  }

  /** Plafonné à maintenant : un horodatage en avance retarderait la frappe d'autant. */
  function press(event: Event, kind: KickKind): void {
    presses.push({ time: Math.min(event.timeStamp, performance.now()), kind });
  }

  window.addEventListener('keydown', (event) => {
    const pass = PASS_KEYS.has(event.code);
    const shot = SHOT_KEYS.has(event.code);
    const left = LEFT_KEYS.has(event.code);
    const right = RIGHT_KEYS.has(event.code);
    if (!pass && !shot && !left && !right) return;
    event.preventDefault();
    if (event.repeat) return;
    if (pass || shot) press(event, pass ? 'pass' : 'shot');
    else if (latest) moveAim(latest, left ? -1 : 1);
  });

  const point = (event: MouseEvent) => {
    const bounds = surface.getBoundingClientRect();
    pointer = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    if (latest) aimAtPointer(latest, pointer);
  };
  surface.addEventListener('pointermove', point);
  // `mousedown` et non `pointerdown`, qui ignore un second bouton tant que le premier est enfoncé.
  surface.addEventListener('mousedown', (event) => {
    point(event);
    if (event.button === 0) press(event, 'pass');
    if (event.button === 2) press(event, 'shot');
  });
  surface.addEventListener('contextmenu', (event) => event.preventDefault());

  return {
    get target() {
      return target;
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
        const { kind } = presses.shift()!;
        const playerId = state.active;
        commands.push(kind === 'pass' ? { playerId, kind, target } : { playerId, kind });
      }
      return commands;
    },
  };
}
