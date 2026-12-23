import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DT, PASS_POWER } from '../sim/config';
import { createGame, step } from '../sim/step';
import { kickOff } from '../sim/testing';
import type { GameState, Phase } from '../sim/types';
import { createLocalController, type LocalController } from './localController';

const TICK_MS = DT * 1000;

describe('charge d’une passe', () => {
  let page: EventTarget;
  let surface: EventTarget;
  let state: GameState;
  let controller: LocalController;
  let now: number;

  beforeEach(() => {
    now = 1000;
    page = new EventTarget();
    surface = Object.assign(new EventTarget(), { getBoundingClientRect: () => ({ left: 0, top: 0 }) });
    vi.stubGlobal('window', page);
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    controller = createLocalController(surface as HTMLElement, () => ({ x: 0, y: 0 }));
    state = createGame(1);
    controller.sync(state);
    kickOff(state, 2, 'lob', 0);
    controller.sync(state);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const fire = (target: EventTarget, type: string, fields: object) => {
    const event = Object.assign(new Event(type, { cancelable: true }), fields);
    Object.defineProperty(event, 'timeStamp', { value: now });
    target.dispatchEvent(event);
  };
  const key = (type: 'keydown' | 'keyup', code: string) => fire(page, type, { code });
  /** Laisse passer du temps sans rien appliquer d'autre que le jeu lui-même. */
  const wait = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      now += TICK_MS;
      step(state, []);
    }
  };

  const passes = () => controller.take(state, now).map((command) => (command.kind === 'pass' ? [command.style, command.power] : [command.kind]));
  const reach = (phase: Phase) => {
    while (state.phase !== phase) wait(DT);
  };
  /** Applique au jeu ce que le joueur vient de demander. */
  const play = () => step(state, controller.take(state, now));
  const middle = (PASS_POWER.tapSeconds + PASS_POWER.fullSeconds) / 2;

  it('une tape donne une passe sans puissance', () => {
    wait(0.3);
    key('keydown', 'Space');
    wait(0.08);
    key('keyup', 'Space');
    expect(controller.take(state, now)).toEqual([{ playerId: 2, kind: 'pass', target: controller.target, style: 'normal', power: 0 }]);
  });

  it('charge tant qu’on reste appuyé, et ne passe qu’au relâchement', () => {
    wait(0.1);
    key('keydown', 'Space');
    wait(middle);
    expect(passes()).toEqual([]);
    expect(controller.charge(state, now)).toBeCloseTo(0.5, 1);
    wait(0.5);
    expect(controller.charge(state, now)).toBe(1);
    key('keyup', 'Space');
    expect(controller.charge(state, now)).toBeNull();
    expect(passes()).toEqual([['normal', 1]]);
  });

  it('charge aussi au clic gauche, relâché n’importe où', () => {
    fire(surface, 'mousedown', { button: 0, clientX: 0, clientY: 0 });
    wait(1);
    fire(page, 'mouseup', { button: 0 });
    expect(passes()).toEqual([['normal', 1]]);
  });

  it('garde le type de passe si sa touche est relâchée juste avant', () => {
    key('keydown', 'ArrowUp');
    key('keydown', 'Space');
    wait(0.3);
    key('keyup', 'ArrowUp');
    expect(controller.style).toBe('lob');
    key('keyup', 'Space');
    expect(controller.style).toBe('normal');
    expect(passes().map(([style]) => style)).toEqual(['lob']);
  });

  it('ne compte pas le temps tenu avant la frappe précédente', () => {
    now += 5000;
    key('keydown', 'Space');
    now += 5000;
    expect(controller.charge(state, now)).toBe(0);
  });

  it('se charge dès que le ballon d’engagement est levé, pas avant', () => {
    key('keydown', 'Space');
    reach('service');
    wait(1);
    expect(controller.charge(state, now)).toBeNull();
    key('keydown', 'ArrowDown');
    key('keydown', 'ArrowUp');
    play();
    reach('rally');
    expect(controller.charge(state, now)).toBe(0);
    wait(middle);
    expect(controller.charge(state, now)).toBeCloseTo(0.5, 1);
  });

  it('engage avec ↓ puis ↑, qui ne choisissent pas la passe même restées enfoncées', () => {
    reach('service');
    key('keydown', 'ArrowDown');
    key('keydown', 'ArrowUp');
    expect(controller.take(state, now)).toEqual([{ playerId: 2, kind: 'roll' }, { playerId: 2, kind: 'lift' }]);
    step(state, [{ playerId: 2, kind: 'roll' }, { playerId: 2, kind: 'lift' }]);
    // Déjà lancé : ↓ choisit de nouveau la passe, sans attendre que le ballon décolle.
    expect(controller.style).toBe('normal');
    key('keyup', 'ArrowDown');
    key('keydown', 'ArrowDown');
    expect(controller.style).toBe('direct');
    key('keyup', 'ArrowDown');
    reach('rally');
    fire(page, 'keydown', { code: 'ArrowUp', repeat: true });
    expect(controller.style).toBe('normal');
    key('keyup', 'ArrowUp');
    key('keydown', 'ArrowUp');
    expect(controller.style).toBe('lob');
  });

  it('engage aussi au clic droit : appuyer ramène, relâcher lève', () => {
    const right = { button: 2, clientX: 0, clientY: 0 };
    // Commencé avant le service, c'est un tir : le relâcher n'engage rien.
    fire(surface, 'mousedown', right);
    expect(controller.take(state, now)).toEqual([{ playerId: 2, kind: 'shot' }]);
    reach('service');
    fire(page, 'mouseup', right);
    expect(controller.take(state, now)).toEqual([]);
    fire(surface, 'mousedown', right);
    expect(controller.take(state, now)).toEqual([{ playerId: 2, kind: 'roll' }]);
    fire(page, 'mouseup', right);
    expect(controller.take(state, now)).toEqual([{ playerId: 2, kind: 'lift' }]);
  });

  it('un tir part à l’appui et annule la passe en charge', () => {
    key('keydown', 'Space');
    wait(0.3);
    key('keydown', 'Enter');
    expect(controller.take(state, now)).toEqual([{ playerId: 2, kind: 'shot' }]);
    key('keyup', 'Space');
    key('keyup', 'Enter');
    expect(passes()).toEqual([]);
  });

  it('un super-tir part sur le joueur visé, à l’appui, et annule la passe en charge', () => {
    key('keydown', 'Space');
    key('keydown', 'KeyF');
    expect(controller.charge(state, now)).toBeNull();
    expect(controller.take(state, now)).toEqual([{ playerId: 2, kind: 'super', target: controller.target }]);
    key('keyup', 'Space');
    expect(controller.take(state, now)).toEqual([]);
  });

  it('la perte du focus annule la passe', () => {
    key('keydown', 'Space');
    fire(page, 'blur', {});
    key('keyup', 'Space');
    expect(passes()).toEqual([]);
  });

  it('suit la vitesse du jeu : la même durée d’appui charge plus vite dans une partie rapide', () => {
    controller.listen(true, 1.2);
    key('keydown', 'Space');
    // Le jeu avance de 1,2 fois le temps réel.
    for (let i = 0; i < Math.round(middle / DT); i++) step(state, []);
    now += (middle / 1.2) * 1000;
    expect(controller.charge(state, now)).toBeCloseTo(0.5, 1);
  });

  it('menu ouvert, ignore les touches, laisse le navigateur s’en servir et oublie la passe en charge', () => {
    key('keydown', 'Space');
    wait(0.3);
    controller.listen(false);
    expect(controller.charge(state, now)).toBeNull();
    key('keyup', 'Space');
    const enter = Object.assign(new Event('keydown', { cancelable: true }), { code: 'Enter' });
    page.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(false);
    controller.listen(true);
    expect(passes()).toEqual([]);
  });

  it('à 4 joueurs, les flèches parcourent les coéquipiers de gauche à droite de l’écran', () => {
    state = createGame(1, 4);
    state.active = 3;
    controller.sync(state);
    while (controller.target !== 0) key('keydown', 'ArrowRight');
    const visited = [1, 2, 3].map(() => {
      key('keydown', 'ArrowRight');
      return controller.target;
    });
    // Au fond à droite, puis devant à droite, plus près du bord, et retour devant à gauche.
    expect(visited).toEqual([2, 1, 0]);
  });
});
