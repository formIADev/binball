import { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';

export interface Stage {
  engine: Engine;
  scene: Scene;
  shadows: ShadowGenerator;
}

export function createStage(canvas: HTMLCanvasElement): Stage {
  const engine = new Engine(canvas, true);
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.075, 0.09, 0.14, 1);
  // Les entrées passent par `localController`. Attaché, Babylon annule `pointerdown`, et donc `mousedown`.
  scene.detachControl();

  const ambient = new HemisphericLight('ambient', new Vector3(0, 1, 0), scene);
  ambient.intensity = 0.6;
  ambient.groundColor = Color3.FromHexString('#4a4f6b');

  // Presque à la verticale : l'ombre du ballon indique sa position au sol.
  const ceiling = new DirectionalLight('ceiling', new Vector3(-0.12, -1, 0.14), scene);
  ceiling.position = new Vector3(0, 8, 0);
  ceiling.intensity = 0.75;
  ceiling.diffuse = Color3.FromHexString('#fff0d6');

  const shadows = new ShadowGenerator(2048, ceiling);
  shadows.usePercentageCloserFiltering = true;
  shadows.setDarkness(0.1);

  return { engine, scene, shadows };
}
