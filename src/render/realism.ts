/** Rendu réaliste. L'ancien rendu, façon dessin animé, s'obtient en ajoutant `?stylise` à l'adresse du jeu. */
export const REALISTIC = !new URLSearchParams(globalThis.location?.search).has('stylise');

export interface Glow {
  color: string;
  intensity: number;
}

export interface Lamp extends Glow {
  /** Portée, en mètres. */
  range: number;
  position: readonly [number, number, number];
}

/** Ce qui donne son ambiance à un lieu : ses lumières et le tirage de l'image. */
export interface Atmosphere {
  /** Lumière diffuse, venue du haut et renvoyée par le sol. */
  ambient: Glow & { ground: string };
  ceiling: Glow;
  /** Réservées aux joueurs et aux objets de jeu : de face, et dans le dos. */
  front: Glow;
  back: Glow;
  /** Les sources qui éclairent vraiment la pièce. Toujours trois : en changer le nombre recompilerait tous les shaders. */
  lamps: readonly [Lamp, Lamp, Lamp];
  exposure: number;
  contrast: number;
  /** Teinte des coins assombris de l'image, de 0 à 1. */
  vignette: readonly [number, number, number];
}

/** Celle de la pièce au parquet (`room.ts`), avec la teinte de ses murs. */
interface RoomAtmosphere extends Atmosphere {
  wall: string;
  sideWall: string;
  /** Force des reflets du parquet. 1 : comme un vrai vernis. */
  floorReflection: number;
}

/** Lampadaire près du mur, globes devant la fenêtre, et halo du néon. */
function officeLamps(floorLamp: Glow, globes: Glow, neon: Glow): Atmosphere['lamps'] {
  return [
    { ...floorLamp, range: 7, position: [4.75, 1.75, 4.2] },
    { ...globes, range: 6, position: [-2.6, 2.45, 3.9] },
    { ...neon, range: 4, position: [3.95, 2.5, 4.5] },
  ];
}

const STYLIZED: RoomAtmosphere = {
  ambient: { color: '#b9b4e8', ground: '#8a6a78', intensity: 0.42 },
  ceiling: { color: '#ffdcae', intensity: 3 },
  front: { color: '#ffd2a6', intensity: 1.5 },
  back: { color: '#8f9dff', intensity: 2.2 },
  lamps: officeLamps({ color: '#ffb066', intensity: 9 }, { color: '#ffc080', intensity: 7 }, { color: '#ff5f7e', intensity: 3 }),
  wall: '#8d84a6',
  sideWall: '#857b9c',
  // Plus que nature : à cet angle, un vrai vernis ne refléterait presque rien.
  floorReflection: 2.2,
  exposure: 1.15,
  contrast: 1.1,
  vignette: [0.03, 0.02, 0.08],
};

const NEUTRAL: RoomAtmosphere = {
  ambient: { color: '#f3f4ff', ground: '#a3958a', intensity: 0.42 },
  ceiling: { color: '#fff3e6', intensity: 2.6 },
  front: { color: '#fff3e8', intensity: 1.7 },
  back: { color: '#d5deff', intensity: 0.8 },
  // Les murs clairs renvoient bien plus de lumière que les violets.
  lamps: officeLamps({ color: '#ffd0a0', intensity: 3 }, { color: '#ffdcb8', intensity: 4 }, { color: '#ff5f7e', intensity: 1.2 }),
  // La couleur vient de la photo du mur.
  wall: '#ffffff',
  sideWall: '#ffffff',
  floorReflection: 1,
  exposure: 1.3,
  contrast: 1.15,
  vignette: [0.02, 0.02, 0.02],
};

export const ATMOSPHERE = REALISTIC ? NEUTRAL : STYLIZED;

/** Lumière blanche de bureaux en journée, réchauffée sous le comptoir. */
const RECEPTION: Atmosphere = {
  ambient: { color: '#f3f5fc', ground: '#dcd5ca', intensity: 0.86 },
  ceiling: { color: '#fff5e8', intensity: 2.2 },
  front: { color: '#fff1e2', intensity: 1.3 },
  back: { color: '#d5e2ff', intensity: 1.2 },
  lamps: [
    { color: '#ffb066', intensity: 7, range: 4, position: [-1.1, 0.6, 2.4] },
    { color: '#f1f6ff', intensity: 5, range: 6, position: [-0.2, 2.6, 2] },
    { color: '#fff3e2', intensity: 4, range: 6, position: [-2.5, 2.6, 1] },
  ],
  exposure: 1.03,
  contrast: 1.1,
  vignette: [0.05, 0.05, 0.06],
};

/** Les murs et le sol ont leur lumière calculée : ces lampes n'éclairent plus que les joueurs et les meubles, presque tous blancs. */
const RECEPTION_NEUTRAL: Atmosphere = {
  ...RECEPTION,
  ambient: { color: '#f3f5fc', ground: '#b5aca0', intensity: 0.54 },
  front: { color: '#fff1e2', intensity: 1.5 },
  lamps: [
    { color: '#ffb066', intensity: 3, range: 4, position: [-1.1, 0.6, 2.4] },
    { color: '#f1f6ff', intensity: 3, range: 6, position: [-0.2, 2.6, 2] },
    { color: '#fff3e2', intensity: 2, range: 6, position: [-2.5, 2.6, 1] },
  ],
};

export const RECEPTION_ATMOSPHERE = REALISTIC ? RECEPTION_NEUTRAL : RECEPTION;
