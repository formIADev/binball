import { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Scene } from '@babylonjs/core/scene';
import { linear } from './palette';

export interface Stage {
  engine: Engine;
  scene: Scene;
  /** Ajoute un personnage ou un objet de jeu : ombre portée, et lampes qui le détachent du décor. */
  cast(mesh: AbstractMesh): void;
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
  ambient.intensity = 0.42;
  ambient.diffuse = linear('#b9b4e8');
  ambient.groundColor = linear('#8a6a78');

  // Presque à la verticale : l'ombre du ballon indique sa position au sol.
  const ceiling = new DirectionalLight('ceiling', new Vector3(-0.12, -1, 0.14), scene);
  ceiling.position = new Vector3(0, 8, 0);
  ceiling.intensity = 3;
  ceiling.diffuse = linear('#ffdcae');

  const shadows = new ShadowGenerator(2048, ceiling);
  shadows.usePercentageCloserFiltering = true;
  shadows.setDarkness(0);

  // Réservées aux joueurs et aux objets de jeu : chaude de face, froide dans le dos.
  const front = new DirectionalLight('front', new Vector3(0.45, -0.5, 1), scene);
  front.intensity = 1.5;
  front.diffuse = linear('#ffd2a6');
  const back = new DirectionalLight('back', new Vector3(-0.5, -0.35, -1), scene);
  back.intensity = 2.2;
  back.diffuse = linear('#8f9dff');
  // Une liste vide éclairerait tout : les deux restent éteintes jusqu'au premier objet.
  front.setEnabled(false);
  back.setEnabled(false);

  return {
    engine,
    scene,
    shadows,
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
