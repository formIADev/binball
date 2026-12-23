import { Material } from '@babylonjs/core/Materials/material';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { CreateLathe } from '@babylonjs/core/Meshes/Builders/latheBuilder';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { BIN } from '../sim/config';
import { linear, surface } from './palette';
import { REALISTIC } from './realism';
import type { Stage } from './scene';
import { drape, type Triple } from './shapes';
import { crumple, dice, relief, speckle, tile } from './textures';

export interface BinLook {
  shell: string;
  base: string;
  /** Un sac blanc dépasse du bord. */
  bag: boolean;
}

export const BIN_LOOKS = {
  beige: { shell: '#e8dfd2', base: '#8d8478', bag: REALISTIC },
  green: { shell: '#b4d873', base: '#dfe5da', bag: true },
} as const satisfies Record<string, BinLook>;

export interface BinView {
  dress(look: BinLook): void;
  /** Fait vibrer la poubelle : 1 pour un panier, moins pour un simple contact. */
  shake(strength: number): void;
  update(seconds: number): void;
}

/** Seau de plastique moulé : une ceinture, un bord roulé, et une vraie épaisseur. L'origine est à mi-hauteur. */
function moldedShell(scene: Scene): Mesh {
  const at = (height: number, out = 0) => {
    const share = height / BIN.height;
    return new Vector3(BIN.bottomRadius + (BIN.topRadius - BIN.bottomRadius) * share + out, height - BIN.height / 2, 0);
  };
  const top = BIN.height;
  const shape = [
    new Vector3(0, 0.004 - top / 2, 0), at(0, -0.02), at(0.004, -0.004), at(0.02), at(0.1), at(0.105, 0.004), at(0.118, 0.004), at(0.123),
    at(top - 0.075), at(top - 0.07, 0.005), at(top - 0.02, 0.005), at(top - 0.016, 0.012), at(top - 0.004, 0.016), at(top + 0.004, 0.01), at(top + 0.005, 0.002),
    at(top - 0.006, -0.006), at(top - 0.05, -0.007), at(BIN.baseHeight, -0.007),
  ];
  return CreateLathe('bin', { shape, tessellation: 72, sideOrientation: Mesh.DOUBLESIDE }, scene);
}

function plainShell(scene: Scene): Mesh {
  return CreateCylinder('bin', {
    height: BIN.height,
    diameterTop: 2 * BIN.topRadius,
    diameterBottom: 2 * BIN.bottomRadius,
    tessellation: 20,
    cap: Mesh.NO_CAP,
    sideOrientation: Mesh.DOUBLESIDE,
  }, scene);
}

function plainBag(scene: Scene): Mesh {
  const bag = CreateCylinder('bag', {
    height: 0.13,
    diameterTop: 2 * BIN.topRadius + 0.024,
    diameterBottom: 2 * BIN.topRadius + 0.006,
    tessellation: 20,
    cap: Mesh.NO_CAP,
  }, scene);
  bag.position.y = BIN.height / 2 - 0.065;
  return bag;
}

/** Sac poubelle rabattu sur le bord : tendu dessus, de plus en plus froissé vers son ourlet et vers le fond. */
function liner(scene: Scene): Mesh {
  const random = dice(17);
  const waves = Array.from({ length: 9 }, () => ({ count: Math.round(random.between(5, 34)), phase: random.between(0, 2 * Math.PI), slant: random.between(-9, 9) }));
  const crease = (angle: number, along: number) => waves.reduce((sum, { count, phase, slant }) =>
    sum + (1 - 2 * Math.abs(Math.sin((count * angle + phase + slant * along) / 2))) / Math.sqrt(count), 0) / 1.6;
  const radius = (y: number) => BIN.topRadius + ((BIN.topRadius - BIN.bottomRadius) * (y - BIN.height / 2)) / BIN.height;
  const top = BIN.height / 2;
  // Du fond, le long de la paroi, par-dessus le bord, puis dehors jusqu'à l'ourlet : hauteur, écart à la paroi, froissement.
  const profile: Triple[] = [
    [0.09 - top, -0.03, 0.012], [0.16 - top, -0.02, 0.011], [-0.12 + top, -0.016, 0.009], [-0.06 + top, -0.014, 0.007], [-0.02 + top, -0.012, 0.003],
    [0.004 + top, -0.004, 0.001], [0.0105 + top, 0.007, 0.001], [0.005 + top, 0.02, 0.001], [-0.012 + top, 0.022, 0.002],
    [-0.035 + top, 0.02, 0.004], [-0.06 + top, 0.019, 0.006], [-0.085 + top, 0.02, 0.008], [-0.108 + top, 0.022, 0.0095], [-0.125 + top, 0.024, 0.011],
  ];
  const sides = 180;
  const rings = profile.map(([y, out, rough], i) => Array.from({ length: sides }, (_, k): Triple => {
    const angle = (2 * Math.PI * k) / sides;
    const fold = crease(angle, y * 6);
    // Dehors, les plis s'écartent de la paroi sans jamais la traverser.
    const push = i > 7 ? Math.max(-0.4, fold) : Math.min(0.4, fold);
    const hem = i === profile.length - 1 ? 0.012 * Math.sin(3 * angle + 1) + 0.008 * fold : 0;
    const r = radius(y) + out + 2.1 * rough * push;
    return [r * Math.cos(angle), y + hem, r * Math.sin(angle)];
  }));
  return drape(scene, rings);
}

export function buildBin({ scene, cast }: Stage): BinView {
  const shell = REALISTIC ? moldedShell(scene) : plainShell(scene);
  shell.position.y = BIN.height / 2;
  const body = surface(scene, '#e8dfd2', { roughness: 0.4 });
  if (REALISTIC) {
    body.bumpTexture = tile(relief(scene, 'molded', 256, 0.5, speckle(3000, 1.6)), 6, 2, 1);
    body.bumpTexture.level = 0.35;
  } else {
    body.sideOrientation = Material.CounterClockWiseSideOrientation;
  }
  shell.material = body;
  cast(shell);

  const rim = CreateTorus('rim', { diameter: 2 * BIN.topRadius, thickness: 0.035, tessellation: 28 }, scene);
  rim.position.y = BIN.height / 2;
  rim.material = surface(scene, REALISTIC ? '#e4e2de' : '#ffffff', { roughness: 0.3, glow: REALISTIC ? 0 : 0.15 });
  rim.parent = shell;

  const base = CreateDisc('base', { radius: BIN.bottomRadius, tessellation: 20 }, scene);
  base.rotation.x = Math.PI / 2;
  base.position.y = BIN.baseHeight - BIN.height / 2;
  const baseMaterial = surface(scene, '#8d8478');
  base.material = baseMaterial;
  base.parent = shell;

  // Le sac recouvre le haut de la poubelle, sans en changer le bord : la physique reste la même.
  const bag = REALISTIC ? liner(scene) : plainBag(scene);
  const film = surface(scene, REALISTIC ? '#c2c6c6' : '#f4f6f2', { roughness: REALISTIC ? 0.32 : 0.45 });
  if (REALISTIC) film.bumpTexture = tile(relief(scene, 'crumple', 512, 5, crumple(900)), 1, 1, 1);
  bag.material = film;
  bag.parent = shell;
  // Le sac passe par-dessus le bord moulé.
  if (REALISTIC) rim.setEnabled(false);
  cast(bag);

  let energy = 0;
  let clock = 0;
  return {
    dress(look) {
      body.albedoColor = linear(look.shell);
      baseMaterial.albedoColor = linear(look.base);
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
