export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type KickKind = 'pass' | 'shot';
/** `normal`, `lob` (en cloche) ou `direct` (tendue). */
export type PassStyle = 'normal' | 'lob' | 'direct';
export type Quality = 'perfect' | 'good' | 'poor';
/**
 * Façon de jouer le ballon reçu :
 * - `foot`    : bien placé, frappe du pied
 * - `stretch` : ballon trop court ou trop écarté, jambe tendue
 * - `thigh`   : ballon dans le corps, joué de la cuisse en reculant
 */
export type Touch = 'foot' | 'stretch' | 'thigh';

/**
 * - `service` : le joueur actif tient le ballon et doit faire une passe
 * - `rally`   : le ballon vole vers le joueur actif
 * - `shot`    : le ballon vole vers la poubelle, personne ne peut le jouer
 * - `pause`   : panier marqué ou ballon tombé, avant le service suivant
 */
export type Phase = 'service' | 'rally' | 'shot' | 'pause';

export type Command =
  | { playerId: number; kind: 'pass'; target: number; style: PassStyle }
  | { playerId: number; kind: 'shot' };

export interface Ball {
  p: Vec3;
  v: Vec3;
}

export interface Player {
  /** Point de frappe au repos, au sol. */
  home: Vec3;
  /** Point de frappe actuel, au sol. */
  p: Vec3;
  v: Vec3;
}

/** Ce que le receveur prévoit de faire, décidé dès la frappe de la passe. */
export interface Reception {
  touch: Touch;
  /** Où il se place. Il n'y arrive pas toujours à temps. */
  stance: Vec3;
  /** Tick où il comprend où tombe le ballon, et se met à bouger. */
  readTick: number;
}

export interface Flight {
  kind: KickKind;
  from: number;
  startTick: number;
  /** Tick où le receveur doit toucher le ballon, ou arrivée au rebord pour un tir. */
  contactTick: number;
  /** Position du ballon à ce tick. */
  contactPoint: Vec3;
  /** Null pour un tir. */
  reception: Reception | null;
  /** Points ajoutés à la cagnotte si le receveur frappe à son tour. */
  points: number;
}

export interface GameState {
  tick: number;
  rng: number;
  phase: Phase;
  resumeTick: number;
  ball: Ball;
  players: Player[];
  /** Joueur attendu sur le ballon. Pendant un tir, c'est encore le tireur. */
  active: number;
  flight: Flight | null;
  /** Frappe demandée en avance, exécutée au contact. */
  buffered: { command: Command; quality: Quality } | null;
  /** L'unique essai de cette réception a été consommé. */
  attemptUsed: boolean;
  pot: number;
  multiplier: number;
  score: number;
}

export type GameEvent =
  | { type: 'service'; playerId: number }
  /** `quality` et `touch` valent null pour un service, ballon au pied ; `style` et `target` pour un tir. */
  | {
      type: 'kick';
      playerId: number;
      kind: KickKind;
      style: PassStyle | null;
      target: number | null;
      quality: Quality | null;
      touch: Touch | null;
    }
  /** La passe reçue est hors de portée. */
  | { type: 'miss'; playerId: number }
  | { type: 'rim'; speed: number }
  | { type: 'basket'; playerId: number; points: number }
  | { type: 'floor'; lostPot: number };
