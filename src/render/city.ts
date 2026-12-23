import { Material } from '@babylonjs/core/Materials/material';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import type { Scene } from '@babylonjs/core/scene';
import cityPhoto from '../assets/textures/city.webp';
import { light } from './palette';
import { REALISTIC } from './realism';
import { dusk, painted, skyline, type District } from './textures';

/**
 * La ville derrière la fenêtre, en plans successifs : ils glissent les uns sur les
 * autres quand la caméra bouge. La caméra regarde vers le bas, d'où l'horizon sous le sol.
 */
export function buildCity(scene: Scene): void {
  const backdrop = (name: string, texture: Texture, power: number, [width, height]: [number, number], [x, y, z]: [number, number, number]) => {
    const material = light(scene, '#ffffff', power);
    material.name = name;
    material.environmentIntensity = 0;
    material.emissiveTexture = texture;
    if (texture.hasAlpha) {
      material.albedoTexture = texture;
      material.transparencyMode = Material.MATERIAL_ALPHATEST;
    }
    const plane = CreatePlane(name, { width, height }, scene);
    plane.position.set(x, y, z);
    plane.material = material;
    plane.freezeWorldMatrix();
  };
  const row = (name: string, power: number, size: [number, number], position: [number, number, number], district: District) => {
    const texture = painted(scene, name, 2048, 1024, skyline(district));
    texture.hasAlpha = true;
    backdrop(name, texture, power, size, position);
  };

  if (REALISTIC) {
    backdrop('sky', new Texture(cityPhoto, scene), 1.1, [35.7, 20], [-9.5, -0.6, 40]);
    return;
  }
  backdrop('sky', painted(scene, 'sky', 1024, 1024, dusk), 1, [80, 30], [-6, 1, 40]);
  row('far', 0.9, [44, 11], [-7, -4.4, 24], { seed: 4, facade: ['#4a3560', '#54395f', '#43325c'], widths: [0.02, 0.05], heights: [0.3, 0.92], pane: 5, lit: 0.3 });
  row('middle', 1.2, [26, 8], [-5, -2.3, 15], { seed: 9, facade: ['#2a2548', '#332a50', '#262344'], widths: [0.05, 0.1], heights: [0.45, 0.97], pane: 9, lit: 0.34 });
  row('near', 1.4, [16, 5], [-3.6, -1.1, 9.5], { seed: 15, facade: ['#15162e', '#1a1933'], widths: [0.09, 0.17], heights: [0.35, 0.95], pane: 15, lit: 0.3 });
}
