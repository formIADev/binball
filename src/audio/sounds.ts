import { SYNTHS, type Synth } from './synth';

interface SoundPlan {
  volume: number;
  synth: Synth | null;
  gap?: number;
}

/**
 * Tous les sons du jeu. `volume` va de 0 à 1. `synth` le fabrique, ou null : il reste alors muet tant qu'aucun
 * fichier à son nom n'est dans `src/assets/sounds/`. Un fichier remplace toujours le son fabriqué. `gap` est le temps,
 * en secondes, avant qu'il puisse être rejoué : très court par défaut.
 */
export const SOUNDS = {
  /** Frappe du pied. */
  kick: { volume: 0.75, synth: SYNTHS.kick },
  /** Ballon joué du corps : cuisse, genou ou tête. */
  touch: { volume: 0.7, synth: SYNTHS.touch },
  /** Le bisou de la « bijou ». */
  kiss: { volume: 0.8, synth: SYNTHS.kiss },
  /** Appui parfait du joueur local. */
  perfect: { volume: 0.35, synth: SYNTHS.perfect },
  bounce: { volume: 0.6, synth: SYNTHS.bounce },
  /** Ballon contre la poubelle. */
  rim: { volume: 0.55, synth: SYNTHS.rim },
  basket: { volume: 0.75, synth: SYNTHS.basket },
  /** Coup spécial demandé et réussi. */
  applause: { volume: 0.6, synth: SYNTHS.applause },
  /** Super-tir : l'élan, la frappe, puis le ventre ou l'esquive. */
  charge: { volume: 0.4, synth: SYNTHS.charge },
  strike: { volume: 0.8, synth: SYNTHS.strike },
  /** Joué en même temps que `strike`. */
  super: { volume: 1, synth: null },
  hit: { volume: 0.9, synth: SYNTHS.hit },
  dodge: { volume: 0.5, synth: SYNTHS.dodge },
  /** Cri de celui qui prend le super-tir, en même temps que `hit`. */
  ouch: { volume: 0.9, synth: null },
  /** Suspense : un tir joue avec le rebord avant d'entrer. */
  gasp: { volume: 0.8, synth: null, gap: 3 },
  /** Tir manqué, dès qu'on le sait. */
  missed: { volume: 0.8, synth: null },
  /** Passe complètement ratée. */
  flub: { volume: 0.8, synth: null },
  /** Série perdue : le ballon est tombé. */
  lost: { volume: 0.8, synth: null },
  /** En ligne : le ballon est pour moi, un joueur arrive, un joueur part. */
  turn: { volume: 0.4, synth: SYNTHS.turn },
  join: { volume: 0.4, synth: SYNTHS.join },
  leave: { volume: 0.4, synth: SYNTHS.leave },
} as const satisfies Record<string, SoundPlan>;

export type SoundName = keyof typeof SOUNDS;

export const SOUND_NAMES = Object.keys(SOUNDS) as SoundName[];

/** Adresse de chaque fichier de `src/assets/sounds/`. */
export const SOUND_FILES = import.meta.glob<string>('../assets/sounds/*.{mp3,ogg,wav,m4a}', { eager: true, query: '?url', import: 'default' });

/** Range les fichiers par son. `missed-1.mp3` et `missed-2.mp3` sont deux variantes de `missed`. */
export function sortFiles(files: Record<string, string>): { variants: Map<SoundName, string[]>; unknown: string[] } {
  const variants = new Map<SoundName, string[]>();
  const unknown: string[] = [];
  for (const [path, url] of Object.entries(files)) {
    const file = path.split('/').at(-1)!;
    const name = SOUND_NAMES.find((sound) => sound === file.replace(/(-\d+)?\.\w+$/, ''));
    if (name) variants.set(name, [...(variants.get(name) ?? []), url]);
    else unknown.push(file);
  }
  return { variants, unknown };
}
