import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';

/** Une couleur de chemise par joueur, choisie pour rester distincte sur la moquette. */
export const SHIRTS = ['#e4572e', '#f2b134', '#2fa38b', '#8a63c9', '#d9e2ec'] as const;

export const BALL_COLOR = '#ff8a3d';

/** Matériau mat à facettes. `glow` (0 à 1) le rend visible quel que soit l'éclairage. */
export function flat(scene: Scene, hex: string, glow = 0): StandardMaterial {
  const material = new StandardMaterial(`flat-${hex}`, scene);
  const color = Color3.FromHexString(hex);
  material.diffuseColor = color;
  material.specularColor = Color3.Black();
  material.emissiveColor = color.scale(glow);
  return material;
}
