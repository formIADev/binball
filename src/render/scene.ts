import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';

export interface Stage {
  engine: Engine;
  scene: Scene;
  shadows: ShadowGenerator;
  /** Position à l'écran, en pixels CSS, d'un point du monde. */
  toScreen(x: number, y: number, z: number): { x: number; y: number };
}

const LANDSCAPE_FOV = 0.78;
/** En dessous de ce format, on fixe le champ horizontal pour garder les 5 joueurs à l'écran. */
const MIN_ASPECT = 1.45;

export function createStage(canvas: HTMLCanvasElement): Stage {
  const engine = new Engine(canvas, true);
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.075, 0.09, 0.14, 1);
  // Les entrées passent par `localController`. Attaché, Babylon annule `pointerdown`, et donc `mousedown`.
  scene.detachControl();

  // Caméra fixe : si elle suivait le joueur actif, viser pendant la passe serait impossible.
  const camera = new TargetCamera('camera', new Vector3(0, 6.6, -9.4), scene);
  camera.setTarget(new Vector3(0, 0.75, -0.1));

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

  const fit = () => {
    engine.resize();
    const aspect = engine.getRenderWidth() / engine.getRenderHeight();
    const narrow = aspect < MIN_ASPECT;
    camera.fovMode = narrow ? Camera.FOVMODE_HORIZONTAL_FIXED : Camera.FOVMODE_VERTICAL_FIXED;
    camera.fov = narrow ? 2 * Math.atan(Math.tan(LANDSCAPE_FOV / 2) * MIN_ASPECT) : LANDSCAPE_FOV;
  };
  fit();
  window.addEventListener('resize', fit);

  return {
    engine,
    scene,
    shadows,
    toScreen(x, y, z) {
      const viewport = camera.viewport.toGlobal(canvas.clientWidth, canvas.clientHeight);
      const point = Vector3.Project(new Vector3(x, y, z), Matrix.IdentityReadOnly, scene.getTransformMatrix(), viewport);
      return { x: point.x, y: point.y };
    },
  };
}
