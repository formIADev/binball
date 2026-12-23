import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';

/** Une couleur de chemise par joueur, choisie pour rester distincte sur le parquet et le tapis. */
export const SHIRTS = ['#e4572e', '#f2b134', '#2fa38b', '#8a63c9', '#d9e2ec', '#3d6fd1', '#e889b5'] as const;

export const BALL_COLOR = '#ff8a3d';

/** Lampes prises en compte par matériau. Babylon s'arrête à 4 par défaut, le bureau en compte davantage. */
export const MAX_LIGHTS = 8;

export interface Finish {
  /** 0 : miroir, 1 : mat. */
  roughness?: number;
  metallic?: number;
  /** Lumière propre, pour rester visible quel que soit l'éclairage. */
  glow?: number;
}

/** Couleur telle que l'attendent les matériaux physiques. */
export const linear = (hex: string): Color3 => Color3.FromHexString(hex).toLinearSpace();

/** Matériau physique : il réagit aux lampes et reflète la pièce. */
export function surface(scene: Scene, hex: string, { roughness = 0.8, metallic = 0, glow = 0 }: Finish = {}): PBRMaterial {
  const material = new PBRMaterial(`surface-${hex}`, scene);
  material.albedoColor = linear(hex);
  material.roughness = roughness;
  material.metallic = metallic;
  material.emissiveColor = material.albedoColor.scale(glow);
  material.maxSimultaneousLights = MAX_LIGHTS;
  return material;
}

/** Source lumineuse. Au-dessus de 1, `power` déborde en halo. */
export function light(scene: Scene, hex: string, power: number): PBRMaterial {
  const material = new PBRMaterial(`light-${hex}`, scene);
  material.albedoColor = Color3.Black();
  material.roughness = 1;
  material.metallic = 0;
  material.disableLighting = true;
  material.emissiveColor = linear(hex);
  material.emissiveIntensity = power;
  return material;
}

/** Couleur pure, insensible aux lampes et sans halo : les repères de jeu doivent rester nets. */
export function signal(scene: Scene, hex: string): StandardMaterial {
  const material = new StandardMaterial(`signal-${hex}`, scene);
  material.disableLighting = true;
  material.diffuseColor = Color3.Black();
  material.specularColor = Color3.Black();
  material.emissiveColor = Color3.FromHexString(hex);
  return material;
}
