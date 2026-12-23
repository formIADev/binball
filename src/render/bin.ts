import { Material } from '@babylonjs/core/Materials/material';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { BIN } from '../sim/config';
import { linear, surface } from './palette';
import type { Stage } from './scene';

export interface BinLook {
  shell: string;
  rim: string;
  base: string;
  /** Un sac blanc dépasse du bord. */
  bag: boolean;
}

export const BIN_LOOKS = {
  beige: { shell: '#e8dfd2', rim: '#ffffff', base: '#8d8478', bag: false },
  green: { shell: '#b4d873', rim: '#ffffff', base: '#dfe5da', bag: true },
} as const satisfies Record<string, BinLook>;

export interface BinView {
  dress(look: BinLook): void;
  /** Fait vibrer la poubelle : 1 pour un panier, moins pour un simple contact. */
  shake(strength: number): void;
  update(seconds: number): void;
}

const RIM_GLOW = 0.15;

export function buildBin({ scene, cast }: Stage): BinView {
  const shell = CreateCylinder('bin', {
    height: BIN.height,
    diameterTop: 2 * BIN.topRadius,
    diameterBottom: 2 * BIN.bottomRadius,
    tessellation: 20,
    cap: Mesh.NO_CAP,
    sideOrientation: Mesh.DOUBLESIDE,
  }, scene);
  shell.position.y = BIN.height / 2;
  const body = surface(scene, '#e8dfd2', { roughness: 0.4 });
  body.sideOrientation = Material.CounterClockWiseSideOrientation;
  shell.material = body;
  cast(shell);

  const rim = CreateTorus('rim', { diameter: 2 * BIN.topRadius, thickness: 0.035, tessellation: 28 }, scene);
  rim.position.y = BIN.height / 2;
  const rimMaterial = surface(scene, '#ffffff', { roughness: 0.3, glow: RIM_GLOW });
  rim.material = rimMaterial;
  rim.parent = shell;

  const base = CreateDisc('base', { radius: BIN.bottomRadius, tessellation: 20 }, scene);
  base.rotation.x = Math.PI / 2;
  base.position.y = BIN.baseHeight - BIN.height / 2;
  const baseMaterial = surface(scene, '#8d8478');
  base.material = baseMaterial;
  base.parent = shell;

  // Le sac recouvre le haut de la poubelle, sans en changer le bord : la physique reste la même.
  const bag = CreateCylinder('bag', {
    height: 0.13,
    diameterTop: 2 * BIN.topRadius + 0.024,
    diameterBottom: 2 * BIN.topRadius + 0.006,
    tessellation: 20,
    cap: Mesh.NO_CAP,
  }, scene);
  bag.position.y = BIN.height / 2 - 0.065;
  bag.material = surface(scene, '#f4f6f2', { roughness: 0.45 });
  bag.parent = shell;
  cast(bag);

  let energy = 0;
  let clock = 0;
  return {
    dress(look) {
      const paint = (material: PBRMaterial, hex: string) => {
        material.albedoColor = linear(hex);
        material.emissiveColor = material.albedoColor.scale(material === rimMaterial ? RIM_GLOW : 0);
      };
      paint(body, look.shell);
      paint(rimMaterial, look.rim);
      paint(baseMaterial, look.base);
      bag.setEnabled(look.bag);
    },
    shake(strength) {
      energy = Math.max(energy, strength);
    },
    update(seconds) {
      clock += seconds;
      energy *= Math.exp(-5 * seconds);
      shell.rotation.x = 0.13 * energy * Math.sin(clock * 38);
      shell.rotation.z = 0.13 * energy * Math.cos(clock * 31);
    },
  };
}
