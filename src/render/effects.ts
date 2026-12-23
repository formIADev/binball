import { Constants } from '@babylonjs/core/Engines/constants';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import { HDRFiltering } from '@babylonjs/core/Materials/Textures/Filtering/hdrFiltering';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { SSAO2RenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssao2RenderingPipeline';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent';
import { ReflectionProbe } from '@babylonjs/core/Probes/reflectionProbe';
import '@babylonjs/core/Rendering/geometryBufferRendererSceneComponent';
import '@babylonjs/core/Rendering/prePassRendererSceneComponent';
import { createQualityGovernor } from './quality';
import { ATMOSPHERE } from './realism';
import type { Stage } from './scene';

export interface Effects {
  /** À appeler à chaque image, avec sa durée réelle : baisse la définition si la machine ne suit pas. */
  watch(frameMs: number): void;
}

/** Traitement de l'image. À appeler une fois la caméra et tout le décor en place. */
export async function createEffects({ engine, scene }: Stage): Promise<Effects> {
  const cameras = [scene.activeCamera!];

  // Une photo de la pièce prise depuis son centre : ce que reflètent écrans, tasses et métal.
  const probe = new ReflectionProbe('room', 256, scene, true, true, true);
  probe.position = new Vector3(0, 1.4, 0.5);
  // Le décor seul : ce qui bouge n'a rien à faire sur une photo.
  probe.renderList = scene.meshes.filter((mesh) => mesh.isWorldMatrixFrozen);
  probe.refreshRate = 0;
  await scene.whenReadyAsync();
  probe.cubeTexture.render();
  // Marque la photo comme prise : sinon la première image la referait, par-dessus le filtrage.
  probe.cubeTexture._shouldRender();
  await new HDRFiltering(engine).prefilter(probe.cubeTexture);
  scene.environmentTexture = probe.cubeTexture;
  scene.environmentIntensity = 0.9;

  // Assombrit les creux : dessous des meubles, coins, contact des pieds avec le sol.
  // Calculé en demi-définition : il est flou par nature, et l'écart ne se voit pas.
  scene.enableGeometryBufferRenderer(0.5);
  const occlusion = new SSAO2RenderingPipeline('occlusion', scene, { ssaoRatio: 0.5, blurRatio: 0.5 }, cameras, true, Constants.TEXTURETYPE_HALF_FLOAT);
  occlusion.radius = 0.7;
  occlusion.totalStrength = 1.1;
  occlusion.samples = 16;
  occlusion.maxZ = 30;
  occlusion.minZAspect = 0.4;
  occlusion.expensiveBlur = true;
  // La scène est dessinée dans la première passe, celle-ci : c'est ici que se lissent les bords.
  occlusion.textureSamples = 4;

  const finish = new DefaultRenderingPipeline('finish', true, scene, cameras);
  finish.fxaaEnabled = true;
  // Seules les lampes dépassent ce seuil : les repères de jeu restent nets.
  finish.bloomEnabled = true;
  finish.bloomThreshold = 1.25;
  finish.bloomWeight = 0.5;
  finish.bloomKernel = 96;
  finish.bloomScale = 0.5;
  const { imageProcessing } = finish;
  imageProcessing.toneMappingEnabled = true;
  imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
  imageProcessing.exposure = ATMOSPHERE.exposure;
  imageProcessing.contrast = ATMOSPHERE.contrast;
  imageProcessing.vignetteEnabled = true;
  imageProcessing.vignetteWeight = 1.6;
  imageProcessing.vignetteColor = new Color4(...ATMOSPHERE.vignette, 0);
  // Casse les paliers dans les dégradés sombres.
  imageProcessing.ditheringEnabled = true;

  await scene.whenReadyAsync();

  const govern = createQualityGovernor();
  const fullScaling = engine.getHardwareScalingLevel();
  let current = 1;
  return {
    watch(frameMs) {
      const scale = govern(frameMs);
      if (scale === current) return;
      current = scale;
      engine.setHardwareScalingLevel(fullScaling / scale);
    },
  };
}
