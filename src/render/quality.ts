/** Définition de l'image à chaque palier, en part de celle de l'écran. */
export const SCALES = [1, 0.8, 0.65, 0.5] as const;

/** Nombre d'images sur lequel on juge la fluidité. */
const WINDOW = 60;
/** En moyenne au-dessus de cette durée (moins de 54 images par seconde), le jeu perd en précision. */
const SLOW_MS = 18.5;
/** Une image aussi longue vient d'un onglet masqué ou d'un chargement, pas de la carte graphique. */
const HICCUP_MS = 200;

/**
 * Baisse la définition par paliers tant que le jeu saccade. Si le dernier palier n'a rien
 * changé, la carte graphique n'est pas en cause (navigateur bridé à 30 images par
 * seconde pour économiser la batterie) : on revient à la pleine définition, pour de bon.
 */
export function createQualityGovernor(): (frameMs: number) => number {
  let level = 0;
  let settled = false;
  let initial = 0;
  let frames = -WINDOW; // Les premières images compilent encore des shaders.
  let total = 0;

  return (frameMs) => {
    if (settled || frameMs > HICCUP_MS) return SCALES[level]!;
    if (++frames > 0) total += frameMs;
    if (frames < WINDOW) return SCALES[level]!;

    const mean = total / WINDOW;
    // Changer de définition coûte quelques images : ne pas les compter.
    frames = -WINDOW / 2;
    total = 0;
    if (mean > SLOW_MS) {
      initial ||= mean;
      if (level < SCALES.length - 1) level++;
      else {
        settled = true;
        if (mean > 0.9 * initial) level = 0;
      }
    }
    return SCALES[level]!;
  };
}
