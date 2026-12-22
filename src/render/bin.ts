import { Material } from '@babylonjs/core/Materials/material';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { BIN } from '../sim/config';
import { surface } from './palette';
import type { Stage } from './scene';

export interface BinView {
  /** Fait vibrer la poubelle : 1 pour un panier, moins pour un simple contact. */
  shake(strength: number): void;
  update(seconds: number): void;
}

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
  rim.material = surface(scene, '#ffffff', { roughness: 0.3, glow: 0.15 });
  rim.parent = shell;

  const base = CreateDisc('base', { radius: BIN.bottomRadius, tessellation: 20 }, scene);
  base.rotation.x = Math.PI / 2;
  base.position.y = BIN.baseHeight - BIN.height / 2;
  base.material = surface(scene, '#8d8478');
  base.parent = shell;

  let energy = 0;
  let clock = 0;
  return {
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
