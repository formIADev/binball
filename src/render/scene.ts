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
  /** Retire un objet des lampes déjà comptées dans sa lumière calculée. `direct` : le plafonnier l'éclaire encore. */
  prelight(mesh: AbstractMesh, direct: boolean): void;
  /** Règle toutes les lampes sur l'ambiance d'un lieu. */
  illuminate(atmosphere: Atmosphere): void;
  shadows: ShadowGenerator;
}

/** Au-delà, l'œil ne voit plus la différence, mais la carte graphique si. */
const MAX_PIXEL_RATIO = 2;

/** Ombres des lampes de face et de dos. Elles couvrent les seuls joueurs : inutile d'aller plus loin. */
const MODELING_SHADOW_SIZE = 1024;
/** Part de lumière gardée à l'ombre : un joueur ne doit jamais disparaître derrière un autre. */
const MODELING_DARKNESS = 0.2;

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
  // La hauteur de la pièce, pas la portée de la caméra : étalée sur des kilomètres, la précision des ombres perdait
  // tout ce qui se trouve à moins de 50 cm du sol, dont le ballon.
  ceiling.shadowMinZ = -2.5;
  ceiling.shadowMaxZ = 10.5;

  const shadows = new ShadowGenerator(2048, ceiling);
  if (REALISTIC) {
    // Nette au contact du sol, de plus en plus floue en s'éloignant de l'objet.
    shadows.useContactHardeningShadow = true;
    // Plus grande, elle diluerait l'ombre du ballon quand il est haut : c'est elle qui dit où il va tomber.
    shadows.contactHardeningLightSizeUVRatio = 0.005;
  } else {
    shadows.usePercentageCloserFiltering = true;
  }
  // Quatre centimètres, et un peu plus sur les surfaces rasantes : sans quoi les objets se feraient de l'ombre à eux-mêmes.
  shadows.bias = 0.003;
  shadows.normalBias = 0.02;
  shadows.setDarkness(0);

  // Réservées aux joueurs et aux objets de jeu.
  const front = new DirectionalLight('front', new Vector3(0.45, -0.5, 1), scene);
  const back = new DirectionalLight('back', new Vector3(-0.5, -0.35, -1), scene);
  // Une liste vide éclairerait tout : les deux restent éteintes jusqu'au premier objet.
  front.setEnabled(false);
  back.setEnabled(false);
  // Leurs ombres ne tombent que sur les joueurs et les objets de jeu : bras sur le buste, menton sur le cou.
  const modeling = REALISTIC ? [front, back].map((light) => {
    light.position = new Vector3(0, 2, 0);
    light.autoCalcShadowZBounds = true;
    const generator = new ShadowGenerator(MODELING_SHADOW_SIZE, light);
    generator.usePercentageCloserFiltering = true;
    generator.filteringQuality = ShadowGenerator.QUALITY_LOW;
    generator.bias = 0.004;
    generator.normalBias = 0.012;
    generator.setDarkness(MODELING_DARKNESS);
    return generator;
  }) : [];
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
    prelight(mesh, direct) {
      for (const lamp of [ambient, ...lamps, ...(direct ? [] : [ceiling])]) lamp.excludedMeshes.push(mesh);
    },
    cast(mesh) {
      for (const generator of [shadows, ...modeling]) generator.addShadowCaster(mesh, false);
      mesh.receiveShadows = true;
      for (const light of [front, back]) {
        light.includedOnlyMeshes.push(mesh);
        light.setEnabled(true);
      }
    },
  };
}
