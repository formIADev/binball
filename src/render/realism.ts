/** Essai de rendu réaliste, activé en ajoutant `?realiste` à l'adresse du jeu. */
export const REALISTIC = new URLSearchParams(window.location.search).has('realiste');

export interface Glow {
  color: string;
  intensity: number;
}

/** Ce qui donne son ambiance à la pièce : lumière générale, teinte des murs et tirage de l'image. */
interface Atmosphere {
  /** Lumière diffuse, venue du haut et renvoyée par le sol. */
  ambient: Glow & { ground: string };
  ceiling: Glow;
  /** Réservées aux joueurs et aux objets de jeu : de face, et dans le dos. */
  front: Glow;
  back: Glow;
  /** Lampadaire près du mur, globes devant la fenêtre, et halo du néon. */
  floorLamp: Glow;
  globes: Glow;
  neon: Glow;
  wall: string;
  sideWall: string;
  /** Force des reflets du parquet. 1 : comme un vrai vernis. */
  floorReflection: number;
  exposure: number;
  contrast: number;
  /** Teinte des coins assombris de l'image, de 0 à 1. */
  vignette: readonly [number, number, number];
}

const STYLIZED: Atmosphere = {
  ambient: { color: '#b9b4e8', ground: '#8a6a78', intensity: 0.42 },
  ceiling: { color: '#ffdcae', intensity: 3 },
  front: { color: '#ffd2a6', intensity: 1.5 },
  back: { color: '#8f9dff', intensity: 2.2 },
  floorLamp: { color: '#ffb066', intensity: 9 },
  globes: { color: '#ffc080', intensity: 7 },
  neon: { color: '#ff5f7e', intensity: 3 },
  wall: '#8d84a6',
  sideWall: '#857b9c',
  // Plus que nature : à cet angle, un vrai vernis ne refléterait presque rien.
  floorReflection: 2.2,
  exposure: 1.15,
  contrast: 1.1,
  vignette: [0.03, 0.02, 0.08],
};

const NEUTRAL: Atmosphere = {
  ambient: { color: '#f3f4ff', ground: '#a3958a', intensity: 0.42 },
  ceiling: { color: '#fff3e6', intensity: 2.6 },
  front: { color: '#fff3e8', intensity: 1.7 },
  back: { color: '#d5deff', intensity: 0.8 },
  // Les murs clairs renvoient bien plus de lumière que les violets.
  floorLamp: { color: '#ffd0a0', intensity: 3 },
  globes: { color: '#ffdcb8', intensity: 4 },
  neon: { color: '#ff5f7e', intensity: 1.2 },
  // La couleur vient de la photo du mur.
  wall: '#ffffff',
  sideWall: '#ffffff',
  floorReflection: 1,
  exposure: 1.3,
  contrast: 1.15,
  vignette: [0.02, 0.02, 0.02],
};

export const ATMOSPHERE = REALISTIC ? NEUTRAL : STYLIZED;
