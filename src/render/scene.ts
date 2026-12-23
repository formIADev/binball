import { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import type { Light } from '@babylonjs/core/Lights/light';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Scene } from '@babylonjs/core/scene';
import { linear } from './palette';
import { REALISTIC, type Atmosphere, type Glow } from './realism';

export interface Stage {
  engine: Engine;
  scene: Scene;
  /** Ajoute un personnage ou un objet de jeu : ombre portée, et lampes qui le détachent du décor. */
  cast(mesh: AbstractMesh): void;
  /** Règle toutes les lampes sur l'ambiance d'un lieu. */
  illuminate(atmosphere: Atmosphere): void;
  shadows: ShadowGenerator;
}

/** Au-delà, l'œil ne voit plus la différence, mais la carte graphique si. */
const MAX_PIXEL_RATIO = 2;

export function createStage(canvas: HTMLCanvasElement): Stage {
  // Les bords sont lissés dans `effects.ts`, le canvas n'a pas à le refaire.
  const engine = new Engine(canvas, false, { powerPreference: 'high-performance' });
  engine.setHardwareScalingLevel(1 / Math.min(MAX_PIXEL_RATIO, window.devicePixelRatio || 1));
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.008, 0.008, 0.02, 1);
  // Les entrées passent par `localController`. Attaché, Babylon annule `pointerdown`, et donc `mousedown`.
  scene.detachControl();

  const ambient = new HemisphericLight('ambient', new Vector3(0, 1, 0), scene);

  // Presque à la verticale : l'ombre du ballon indique sa position au sol.
  const ceiling = new DirectionalLight('ceiling', new Vector3(-0.12, -1, 0.14), scene);
  ceiling.position = new Vector3(0, 8, 0);

  const shadows = new ShadowGenerator(2048, ceiling);
  if (REALISTIC) {
    // Nette au contact du sol, de plus en plus floue en s'éloignant de l'objet.
    shadows.useContactHardeningShadow = true;
    shadows.contactHardeningLightSizeUVRatio = 0.04;
  } else {
    shadows.usePercentageCloserFiltering = true;
  }
  shadows.setDarkness(0);

  // Réservées aux joueurs et aux objets de jeu.
  const front = new DirectionalLight('front', new Vector3(0.45, -0.5, 1), scene);
  const back = new DirectionalLight('back', new Vector3(-0.5, -0.35, -1), scene);
  // Une liste vide éclairerait tout : les deux restent éteintes jusqu'au premier objet.
  front.setEnabled(false);
  back.setEnabled(false);
  // Peu nombreuses : chacune coûte à chaque pixel.
  const lamps = [0, 1, 2].map(() => new PointLight('lamp', Vector3.Zero(), scene));

  return {
    engine,
    scene,
    shadows,
    illuminate(atmosphere) {
      const tune = (light: Light, { color, intensity }: Glow) => {
        light.diffuse = linear(color);
        light.intensity = intensity;
      };
      tune(ambient, atmosphere.ambient);
      ambient.groundColor = linear(atmosphere.ambient.ground);
      tune(ceiling, atmosphere.ceiling);
      tune(front, atmosphere.front);
      tune(back, atmosphere.back);
      atmosphere.lamps.forEach((plan, i) => {
        const lamp = lamps[i]!;
        tune(lamp, plan);
        lamp.range = plan.range;
        lamp.position.set(...plan.position);
      });
    },
    cast(mesh) {
      shadows.addShadowCaster(mesh, false);
      mesh.receiveShadows = true;
      for (const light of [front, back]) {
        light.includedOnlyMeshes.push(mesh);
        light.setEnabled(true);
      }
    },
  };
}
