import type { Obstacle } from './field';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type KickKind = 'pass' | 'shot';
/** `normal`, `lob` (en cloche) ou `direct` (tendue). */
export type PassStyle = 'normal' | 'lob' | 'direct';
export type Quality = 'perfect' | 'good' | 'poor';
/** Change les chances de réussite. Voir `DIFFICULTY` dans `config.ts`. */
export type Difficulty = 'easy' | 'normal' | 'expert';
/**
 * Façon de jouer le ballon reçu :
 * - `foot`    : bien placé, frappe du pied
 * - `stretch` : ballon trop court ou trop écarté, jambe tendue
 * - `thigh`   : ballon dans le corps, joué de la cuisse en reculant
 */
export type Touch = 'foot' | 'stretch' | 'thigh' | SpecialTouch;
/**
 * Gestes que le receveur tente de temps en temps, quand il est bien placé :
 * - `head` : de la tête, en sautant
 * - `knee` : du genou, levé haut devant lui
 * - `heel` : du talon, dos à la poubelle
 *
 * `kiss` et `scorpion` ne se font que sur demande, voir `Trick`.
 */
export type SpecialTouch = 'head' | 'knee' | 'heel' | 'kiss' | 'scorpion';
/**
 * Coups spéciaux demandés par le joueur, plus difficiles et mieux payés :
 * - `knee`     : le même genou que celui tenté au hasard
 * - `kiss`     : la « bijou », un bisou au ballon
 * - `scorpion` : le joueur plonge en avant, et sa jambe rattrape le ballon derrière lui
 */
export type Trick = Extract<SpecialTouch, 'knee' | 'kiss' | 'scorpion'>;

/**
 * - `service` : le ballon est au sol, devant le joueur actif, qui doit le ramener puis le lever
 * - `rally`   : le ballon vole vers le joueur actif, sur une passe ou parce qu'il vient de le lever, ou il est libre
 * - `shot`    : le ballon vole vers la poubelle, personne ne peut le jouer
 * - `super`   : un super-tir se prépare, vole vers un joueur ou retombe
 * - `pause`   : panier marqué ou ballon tombé, avant le service suivant
 */
export type Phase = 'service' | 'rally' | 'shot' | 'super' | 'pause';

/** Tick que le joueur voyait en appuyant, s'il joue à distance : c'est lui qui juge son timing. Maintenant par défaut. */
interface Seen {
  seenAt?: number;
}

export type Command =
  /** `power` va de 0, passe trop courte, à 1, tendue, rapide et dispersée. Le bon dosage est `PASS_POWER.enough`. */
  | ({ playerId: number; kind: 'pass'; target: number; style: PassStyle; power: number } & Seen)
  | ({ playerId: number; kind: 'shot' } & Seen)
  /** Frappe de toutes ses forces vers un joueur, et non vers la poubelle. */
  | ({ playerId: number; kind: 'super'; target: number } & Seen)
  /** L'engagement : ramener le ballon sous la semelle, puis le lever du bout du pied. */
  | { playerId: number; kind: 'roll' }
  | { playerId: number; kind: 'lift' }
  /** Se prépare à jouer le ballon qui arrive avec un coup spécial, ou y renonce si `trick` est null. */
  | { playerId: number; kind: 'prepare'; trick: Trick | null };

/** Commande qui frappe le ballon en l'air. */
export type Strike = Extract<Command, { kind: KickKind | 'super' }>;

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

/** Pourquoi un joueur court après le ballon : tir manqué, passe complètement ratée, passe au plafond ou rebond au sol. */
export type LooseCause = 'shot' | 'flub' | 'ceiling' | 'bounce';

/** Ce que le receveur prévoit de faire, décidé dès la frappe de la passe. */
export interface Reception {
  touch: Touch;
  /** Où il se place. Il n'y arrive pas toujours à temps. */
  stance: Vec3;
  /** Tick où il comprend où tombe le ballon, et se met à bouger. */
  readTick: number;
  /** Urgence, de 0 à 1 : il sprinte vers une passe trop courte. */
  hurry: number;
}

/** Engagement en cours. */
export interface Serve {
  /** Tick où la semelle commence à ramener le ballon. */
  rollTick: number;
  /** Tick où le ballon quitte le sol, ou null tant que le joueur n'a pas demandé à le lever. */
  liftTick: number | null;
}

export interface Flight {
  /**
   * `lift` : le joueur a levé le ballon pour lui-même.
   * `loose` : ballon libre, que le joueur le plus proche essaie de reprendre.
   */
  kind: KickKind | 'lift' | 'loose';
  /** Il a pu quitter la partie depuis. */
  from: number;
  startTick: number;
  /** Tick où le receveur doit toucher le ballon, ou arrivée au rebord pour un tir. */
  contactTick: number;
  /** Position du ballon à ce tick. */
  contactPoint: Vec3;
  /** Null pour un tir. */
  reception: Reception | null;
  /** Coup spécial demandé et possible, et `usual`, la réception prévue sans lui. */
  trick: { kind: Trick; usual: Reception } | null;
  /** Points ajoutés à la cagnotte si le receveur frappe à son tour. */
  points: number;
}

/** Super-tir en cours : le tireur se lève le ballon, prend son élan, puis frappe. */
export interface SuperShot {
  shooter: number;
  target: number;
  /** Tick où il frappe. */
  strikeTick: number;
  /** Tick où le ballon atteint la cible. */
  impactTick: number;
  /** Trajet du ballon au sol, de longueur 1. Nul avant la frappe. */
  direction: Vec3;
  /** Où se tient la cible : à sa place pendant l'élan, puis elle attend le ballon, ou s'en écarte. */
  stance: Vec3;
  /** Côté où elle bondira au dernier moment, tiré au sort dès l'élan. Null si elle prend le ballon dans le ventre. */
  dodge: -1 | 1 | null;
  /** Le tireur prend son élan, le ballon file vers la cible, puis l'atteint ou la manque. */
  stage: 'charge' | 'flight' | 'hit' | 'dodged';
}

export interface GameState {
  readonly difficulty: Difficulty;
  tick: number;
  rng: number;
  phase: Phase;
  resumeTick: number;
  ball: Ball;
  /** Un joueur par place, ou null si elle est libre. */
  players: (Player | null)[];
  /** Meubles et murs : ils arrêtent les joueurs, et un ballon manqué ou perdu rebondit dessus. */
  obstacles: readonly Obstacle[];
  /** Joueur attendu sur le ballon, toujours présent. Pendant un tir, c'est encore le tireur, sauf s'il est parti. */
  active: number;
  flight: Flight | null;
  /** Null si le ballon attend au sol, ou hors d'un service. */
  serve: Serve | null;
  /** Gardé jusqu'au service suivant, le temps que la cible s'en remette. */
  superShot: SuperShot | null;
  /** Frappe demandée en avance, exécutée au contact. */
  buffered: { command: Strike; quality: Quality } | null;
  /** L'unique essai de cette réception a été consommé. */
  attemptUsed: boolean;
  /** Le ballon a déjà rebondi une fois au sol pendant cette série : la prochaine fois, il sera perdu. */
  bounceUsed: boolean;
  /** Dernière passe de la série, si c'était un coup spécial, et combien de fois d'affilée il a été fait. */
  streak: { trick: Trick; count: number } | null;
  pot: number;
  multiplier: number;
  score: number;
}

export type GameEvent =
  | { type: 'service'; playerId: number }
  /** Le ballon quitte le sol. */
  | { type: 'lift'; playerId: number }
  /** Le ballon levé est retombé sans être frappé. Rien n'est perdu, l'engagement recommence. */
  | { type: 'fumble'; playerId: number }
  /** `style`, `target` et `power` valent null pour un tir. */
  | {
      type: 'kick';
      playerId: number;
      kind: KickKind;
      style: PassStyle | null;
      target: number | null;
      power: number | null;
      quality: Quality;
      touch: Touch;
      /** Ce qui multiplie le gain de la passe grâce à un coup spécial demandé. 1 sinon. */
      bonus: number;
    }
  /** Le joueur se lève le ballon avec ce geste, et prend son élan pour un super-tir. */
  | { type: 'superCharge'; playerId: number; target: number; touch: Touch }
  | { type: 'superStrike'; playerId: number; target: number }
  | { type: 'superImpact'; playerId: number; outcome: 'hit' | 'dodged' }
  /** La passe du joueur, frappée juste avant, est complètement ratée. */
  | { type: 'flub'; playerId: number; way: 'behind' | 'feet' }
  /** Une passe en cloche trop forte touche le plafond, à cette vitesse. */
  | { type: 'ceiling'; speed: number }
  /** Ce joueur court après un ballon libre. */
  | { type: 'loose'; playerId: number; cause: LooseCause }
  /** Le ballon touche le sol, mais peut encore être repris : l'unique rebond permis par série. */
  | { type: 'bounce' }
  /** Le ballon attendu est hors de portée. */
  | { type: 'miss'; playerId: number }
  | { type: 'rim'; speed: number }
  | { type: 'basket'; playerId: number; points: number }
  | { type: 'floor'; lostPot: number };
