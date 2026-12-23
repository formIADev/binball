import type { Difficulty, PassStyle, Quality, SpecialTouch, Touch, Trick } from './types';

/**
 * Tous les réglages de gameplay sont ici. Unités : mètres, secondes.
 *
 * Gravité, sommet des passes, hauteur de frappe et plafond sont liés : ensemble,
 * ils fixent la durée de vol et la marge de retard avant que le ballon touche le
 * sol. En changer un seul modifie donc le ressenti du timing.
 */
export const TICK_RATE = 120;
export const DT = 1 / TICK_RATE;

/**
 * Vitesse du jeu, à laquelle s'ajoute celle choisie pour la partie (`SPEEDS` dans `game/settings.ts`),
 * qui n'accélère que l'écoulement du temps. Les trajectoires restent identiques, elles sont parcourues plus
 * vite : les vitesses suivent ce facteur, la gravité son carré, les durées son inverse.
 * `TIMING` n'en dépend pas, car les réflexes du joueur, eux, n'accélèrent pas.
 */
export const GAME_SPEED = 1.3;

/** Nombre de joueurs par défaut. Il se choisit au lancement d'une partie. */
export const PLAYER_COUNT = 5;
export const GRAVITY = 6 * GAME_SPEED ** 2;

/** `height` : le plafond, au ras de celui qu'on voit dans le couloir (`CEILING` dans `render/reception.ts`). */
export const ROOM = { halfX: 5.5, halfZ: 5, height: 3.42 } as const;

export const BIN = {
  height: 0.45,
  topRadius: 0.28,
  bottomRadius: 0.22,
  /** Hauteur du fond intérieur au-dessus du sol. */
  baseHeight: 0.02,
} as const;

export const BALL = {
  radius: 0.11,
  floorBounce: 0.6,
  /** Part de vitesse horizontale conservée à chaque rebond au sol. */
  floorGrip: 0.75,
  wallBounce: 0.7,
  rimBounce: 0.55,
  /** Faible, pour qu'un ballon entré dans la poubelle y reste. */
  insideBinBounce: 0.2,
} as const;

export const BODY = {
  /** Le corps se tient en retrait du point de frappe, à la portée du pied. */
  offset: 0.72,
  /** Pour le ballon, qui passe entre les bras et le corps. */
  radius: 0.17,
  /** Pour les meubles et les murs : épaules et bras compris. */
  girth: 0.27,
  height: 1.75,
  /** Le ballon s'amortit sur le corps plus qu'il n'y rebondit. */
  bounce: 0.25,
} as const;

export const PLAY = {
  circleRadius: 3,
  shotApex: 2.4,
  kickHeight: 0.85,
  /** Aucune passe ne monte plus haut, sauf celles qui touchent le plafond (`CEILING`). */
  maxApex: 3.2,
  /** Distance maximale que le receveur parcourt autour du point visé par la passe, sa place si elle est bien dosée. Au-delà, il toucherait les meubles. */
  stepRadius: 0.9,
  runSpeed: 2 * GAME_SPEED,
  /** Plus lent en reculant : c'est ce qui rend gênant un ballon dans le corps. */
  backSpeed: 1.2 * GAME_SPEED,
  acceleration: 2.2 * GAME_SPEED ** 2,
  /** Pour sauver une passe trop courte : vitesse et accélération multipliées d'autant, et lecture un peu plus rapide. */
  sprint: { speed: 2.4, acceleration: 3.3, readShare: 0.5 },
  /** Part du vol avant que le receveur lise la trajectoire et se mette à bouger. */
  readShare: 0.55,
  /** Temps d'arrêt du frappeur avant de revenir à sa place. */
  followThrough: 0.3 / GAME_SPEED,
  /** Temps mort après un panier ou une chute. */
  pauseSeconds: 1.4 / GAME_SPEED,
} as const;

/**
 * L'engagement, ballon au sol : la semelle le ramène, le bout du pied le lève, et il
 * retombe au point de frappe comme une passe reçue.
 */
export const SERVICE = {
  /** Distance entre le corps et le ballon, posé puis ramené. */
  restFront: 0.56,
  rolledFront: 0.34,
  rollSeconds: 0.3 / GAME_SPEED,
  /** Temps pour glisser le pied sous le ballon avant qu'il décolle. */
  scoopSeconds: 0.13 / GAME_SPEED,
  /** Assez haut pour laisser le temps de charger la passe à fond. */
  apex: 1.8,
  /** Temps mort quand le ballon levé retombe sans être frappé. */
  retrySeconds: 0.7 / GAME_SPEED,
} as const;

export const TIMING = {
  /**
   * L'appui idéal précède le contact de cette durée, le temps que la jambe parte.
   * C'est aussi ce qui rend le jeu praticable : le ballon touche le sol environ
   * 0,12 s après un contact du pied (0,07 s jambe tendue), trop vite pour qui réagit à l'anneau au lieu de l'anticiper.
   * À augmenter si `GAME_SPEED` augmente, pour garder la même marge en retard.
   */
  swing: 0.15,
  /** Écarts tolérés autour de l'appui idéal. Au-delà de `good`, la frappe est limite. */
  perfect: 0.05,
  good: 0.11,
  /** Appuis ignorés juste après une frappe, pour qu'un double clic ne gâche pas l'essai suivant. */
  ignoreAfterKick: 0.25,
} as const;

/**
 * Les façons de jouer un ballon reçu. Chacune couvre un disque de rayon `reach`,
 * centré à `front` mètres du point de frappe : vers la poubelle si positif, vers le
 * corps si négatif. `height` est la hauteur du contact, `spread` multiplie la dispersion
 * de la frappe : mal placé, on frappe moins bien.
 */
export const TOUCHES: Record<Touch, { height: number; front: number; reach: number; spread: number }> = {
  foot: { height: PLAY.kickHeight, front: 0, reach: 0.15, spread: 1 },
  stretch: { height: 0.65, front: 0.08, reach: 0.5, spread: 1.15 },
  thigh: { height: 0.9, front: -0.34, reach: 0.36, spread: 1.1 },
  head: { height: 2.05, front: -0.52, reach: 0.3, spread: 1 },
  knee: { height: 1.2, front: -0.22, reach: 0.3, spread: 1 },
  heel: { height: 0.65, front: -0.12, reach: 0.3, spread: 1 },
  kiss: { height: 1.55, front: -0.32, reach: 0.34, spread: 1 },
  scorpion: { height: 1.1, front: -0.62, reach: 0.36, spread: 1 },
};
/**
 * Gestes spéciaux tentés au hasard. La passe est alors destinée à la tête, au genou ou au talon plutôt qu'au
 * pied. Ils ne changent ni les points, ni la précision, ni le risque de perdre le ballon.
 */
export const SPECIALS = {
  /** Gestes tirés au sort : en retirer un suffit pour ne plus le voir. */
  touches: ['head', 'knee', 'heel'] as readonly SpecialTouch[],
  /** Part des ballons faciles, jouables du pied, reçus ainsi. */
  share: 0.25,
  /** Pas de fantaisie en plein sprint : urgence maximale du receveur. */
  maxHurry: 0.25,
  /** La passe doit monter au moins d'autant au-dessus du geste, pour lui retomber dessus. */
  minFall: 0.2,
  /** Vol minimal, en secondes : ces gestes touchent parfois le ballon plus tôt que le pied. */
  minFlight: 0.55,
  /** Sans frappe au contact, le ballon s'amortit sur le joueur et retombe devant lui à cette vitesse. */
  dropSpeed: 0.8 * GAME_SPEED,
  /** Repris en retard, il se joue encore de la tête au-dessus de `head`, du genou au-dessus de `knee`, puis du pied. */
  lateFrom: { head: 1.6, kiss: 1.35, scorpion: 0.9, knee: 1 },
} as const;
/**
 * Coups spéciaux demandés par le joueur. `bonus` multiplie le gain de la passe, et `timing` les écarts
 * tolérés sur l'anneau. Si le ballon ne s'y prête pas, le joueur le joue normalement, sans bonus.
 */
export const TRICKS: Record<Trick, { bonus: number; timing: number }> = {
  knee: { bonus: 1.5, timing: 0.85 },
  kiss: { bonus: 2, timing: 0.75 },
  scorpion: { bonus: 3, timing: 0.6 },
};
export const TRICK = {
  /** Refait d'affilée, un coup garde cette part de son supplément, à chaque fois. */
  repeat: 0.5,
  /** Demandé trop peu de temps avant le contact, il est refusé : le joueur ne verrait pas l'anneau se déplacer. */
  minSeconds: 0.3,
  /** Il sait ce qu'il veut faire : il part aussitôt, et presque en sprint. */
  hurry: 0.8,
} as const;
/** Part de `reach` dont le receveur se contente : il s'arrête dès que le ballon est jouable. */
export const COMFORT = 0.6;

/** Rayon du disque dans lequel une frappe est dispersée, selon la qualité du timing. */
type Spread = Record<Quality, number>;

/**
 * Les trois passes. `apex` fixe la hauteur, donc la durée de vol, et `strongApex` la hauteur
 * à pleine puissance ; `short` est la distance qui manque à une simple tape ; `points` est
 * le gain, multiplié si la passe est parfaite.
 *
 * Même parfaite, une passe n'arrive pas pile sur le pied : le receveur doit s'adapter.
 * Les dispersions se règlent avec sa mobilité (`PLAY`) et ses gestes (`TOUCHES`). Bien dosée, une
 * passe parfaite ou bonne est perdue moins d'une fois sur 1 000. Limite, une passe en
 * cloche reste jouable, et la directe est la plus souvent perdue.
 */
export const PASSES: Record<PassStyle, { apex: number; strongApex: number; short: number; spread: Spread; points: number }> = {
  normal: { apex: 2.4, strongApex: 1.55, short: 1.8, spread: { perfect: 0.64, good: 0.75, poor: 1.1 }, points: 10 },
  lob: { apex: 3.2, strongApex: 1.9, short: 2.1, spread: { perfect: 0.6, good: 0.7, poor: 0.88 }, points: 5 },
  direct: { apex: 1.45, strongApex: 1.25, short: 1.2, spread: { perfect: 0.3, good: 0.36, poor: 0.9 }, points: 15 },
};
/**
 * Puissance d'une passe, de 0 à 1 selon la durée de l'appui. Tout se joue autour de `enough` :
 * - en dessous, la passe tombe trop court, et le receveur sprinte pour la sauver ;
 * - à cette valeur, elle arrive sur lui, telle que décrite dans `PASSES` ;
 * - au-dessus, elle est de plus en plus tendue, rapide et dispersée.
 * Les durées ne suivent pas `GAME_SPEED`, comme celles de `TIMING`.
 */
export const PASS_POWER = {
  /** Un appui plus court est une simple tape : puissance nulle. */
  tapSeconds: 0.12,
  /** Durée d'appui pour la pleine puissance. */
  fullSeconds: 0.7,
  /** Le bon dosage, marqué d'un trait sur la jauge. */
  enough: 0.45,
  /** Part du trajet qui peut manquer, au plus : entre joueurs proches, la passe part quand même vers l'avant. */
  maxShortShare: 0.6,
  /** Dispersion ajoutée à pleine puissance, en proportion de celle du timing. */
  spread: 0.25,
} as const;
/**
 * Passe en cloche trop appuyée : elle touche parfois le plafond. Le ballon retombe alors avant le receveur,
 * et un autre joueur que le passeur court le reprendre.
 */
export const CEILING = {
  /** Puissance à partir de laquelle c'est possible, bien au-dessus du bon dosage. */
  power: 0.75,
  /** Part de ces passes qui touchent le plafond. */
  share: 0.3,
  /**
   * Sommet qu'aurait la passe sans plafond. Plus il est haut, plus le ballon tape fort, donc plus il redescend
   * vite : le temps de le reprendre diminue.
   */
  apex: 3.7,
} as const;
/**
 * Super-tir : le joueur se lève le ballon, prend son élan, puis le frappe de toutes ses forces
 * vers un coéquipier. Le ballon file tout droit, sans retomber, jusqu'à lui. Esquivé ou pris
 * dans le ventre, il finit au sol : la série est toujours perdue.
 */
export const SUPER = {
  /** Sommet du ballon levé, dont dépend la durée de l'élan. */
  apex: 1.5,
  /** Il monte au moins d'autant, même levé de la tête. */
  minRise: 0.25,
  strikeHeight: 0.95,
  /** Au niveau du ventre. */
  impactHeight: 1.1,
  /** La même pour toutes les cibles : le ballon file à 12 m/s vers un voisin, à 20 m/s vers un joueur en face. */
  flightSeconds: 0.4 / GAME_SPEED,
  /** Il s'écrase contre le mur : un rebond normal le renverrait jusqu'à la poubelle. */
  wallBounce: 0.25,
  /** La cible esquive d'elle-même cette part des super-tirs : de combien, et à quel moment avant l'arrivée du ballon. */
  dodge: { share: 0.35, distance: 0.65, lead: 0.17 },
  /** Le ballon reste enfoncé dans le ventre ce temps-là, pendant que la cible recule. */
  digSeconds: 0.2 / GAME_SPEED,
  knockSpeed: 1.7 * GAME_SPEED,
  /** Vitesse à laquelle il s'en détache ensuite. */
  dropSpeed: 0.8 * GAME_SPEED,
  /** Temps mort ensuite, pour que la cible se relève. */
  pauseSeconds: 2.2 / GAME_SPEED,
} as const;

/**
 * Ballon libre : tir manqué, passe ratée ou rebond au sol. Le joueur le plus proche sprinte et tend la
 * jambe pour le reprendre, même s'il n'a aucune chance d'y arriver.
 */
export const CHASE = {
  /** Un tir franchement manqué se voit venir : part du vol avant que le joueur s'élance. */
  readShare: 0.5,
  /** Il l'est si le ballon tombe au sol moins de ce temps après son arrivée au rebord. Sinon, il rebondit dessus : suspense. */
  hang: 0.25,
  /** Temps avant de se mettre à courir. À augmenter pour que moins de ballons soient sauvés. */
  reaction: 0.18,
  /** Le contact laisse au moins ce temps pour frapper, si le ballon le permet. */
  ready: 0.55,
  /** Le ballon est joué au plus tard ce temps avant de toucher le sol. */
  margin: 0.07,
  /** Part de la portée de la jambe dont le joueur se contente. */
  comfort: 0.85,
  /** Il ne s'éloigne pas de la poubelle de plus que ça au-delà de sa place : il toucherait les meubles. */
  outward: 0.35,
} as const;

/**
 * Passe complètement ratée : le joueur touche le ballon, qui part derrière lui ou reste à ses pieds.
 * Jamais sur une frappe parfaite.
 */
export const FLUB = {
  /** Part des passes ratées, selon la qualité du timing. */
  share: { perfect: 0, good: 0.03, poor: 0.08 } as Record<Quality, number>,
  /** Parmi elles, part de celles qui partent derrière le joueur. */
  behindShare: 0.5,
  /** Vitesse au sol et vitesse vers le haut. */
  behind: { speed: 1.5 * GAME_SPEED, lift: 1.9 * GAME_SPEED },
  feet: { speed: 0.35 * GAME_SPEED, lift: 1.4 * GAME_SPEED },
  /** Écart avec l'axe du corps, en radians : le ballon passe à côté du joueur, pas à travers. */
  angle: { min: 0.95, max: 1.25 },
} as const;

/**
 * Niveaux de difficulté : multiplicateurs appliqués aux réglages normaux.
 * - `timing` : écarts tolérés autour de l'appui idéal (`TIMING.perfect` et `good`) ;
 * - `spread` : dispersion des passes et des tirs. Un tir parfait entre toujours, à tous les niveaux ;
 * - `flub` : part des passes complètement ratées ;
 * - `reaction` : temps avant de courir après un ballon libre.
 */
export const DIFFICULTY: Record<Difficulty, { timing: number; spread: number; flub: number; reaction: number }> = {
  easy: { timing: 1.4, spread: 0.75, flub: 0.5, reaction: 0.4 },
  normal: { timing: 1, spread: 1, flub: 1, reaction: 1 },
  expert: { timing: 0.7, spread: 1.2, flub: 2, reaction: 1.7 },
};

/** Un tir parfait varie un peu, mais entre toujours. */
export const SHOT_SPREAD: Spread = { perfect: 0.07, good: 0.28, poor: 0.6 };
export const PERFECT_FACTOR = 2;
