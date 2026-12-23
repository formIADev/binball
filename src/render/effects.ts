import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { HDRFiltering } from '@babylonjs/core/Materials/Textures/Filtering/hdrFiltering';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { SSAO2RenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssao2RenderingPipeline';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent';
import { ReflectionProbe } from '@babylonjs/core/Probes/reflectionProbe';
import { GeometryBufferRenderer } from '@babylonjs/core/Rendering/geometryBufferRenderer';
import '@babylonjs/core/Rendering/geometryBufferRendererSceneComponent';
import '@babylonjs/core/Rendering/prePassRendererSceneComponent';
import '@babylonjs/core/Shaders/geometry.vertex';
import { createCinema, type Cinema } from './cinema';
import { createQualityGovernor } from './quality';
import type { Atmosphere } from './realism';
import type { Stage } from './scene';

/**
 * Babylon 9.40 applique deux fois la rotation d'un objet à ses normales, quand il a une carte de relief : l'ombre
 * des creux noircissait alors le tapis et les joueurs, selon leur orientation. Sans effet une fois Babylon corrigé.
 */
function fixOcclusionNormals(): void {
  const { ShadersStore: shaders } = ShaderStore;
  const { geometryVertexShader: shader } = shaders;
  if (shader) shaders['geometryVertexShader'] = shader.replace('vWorldView=view*finalWorld;', 'vWorldView=view;');
}

export interface Effects {
  cinema: Cinema;
  /** À appeler à chaque image, avec sa durée réelle : baisse la définition si la machine ne suit pas. */
  watch(frameMs: number): void;
  /** Tirage de l'image propre à un lieu. */
  adjust(atmosphere: Atmosphere): void;
}

/**
 * Une photo de la pièce prise depuis son centre : ce que reflètent écrans, tasses et métal.
 * `decor` : le décor seul, ce qui bouge n'a rien à faire sur une photo.
 */
export async function photograph({ engine, scene }: Stage, decor: AbstractMesh[]): Promise<BaseTexture> {
  // Sans les reflets du lieu précédent.
  scene.environmentTexture = null;
  const probe = new ReflectionProbe('room', 256, scene, true, true, true);
  probe.position = new Vector3(0, 1.4, 0.5);
  probe.renderList = decor;
  probe.refreshRate = 0;
  await scene.whenReadyAsync();
  probe.cubeTexture.render();
  // Marque la photo comme prise : sinon la première image la referait, par-dessus le filtrage.
  probe.cubeTexture._shouldRender();
  await new HDRFiltering(engine).prefilter(probe.cubeTexture);
  return probe.cubeTexture;
}

/** Traitement de l'image. À appeler une fois la caméra en place. */
export function createEffects(stage: Stage): Effects {
  const { engine, scene } = stage;
  fixOcclusionNormals();
  const cameras = [scene.activeCamera!];
  scene.environmentIntensity = 0.9;

  // Assombrit les creux : dessous des meubles, coins, contact des pieds avec le sol.
  // Calculé en demi-définition : il est flou par nature, et l'écart ne se voit pas.
  const geometry = scene.enableGeometryBufferRenderer(0.5)!;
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
  imageProcessing.vignetteEnabled = true;
  imageProcessing.vignetteWeight = 1.6;
  // Casse les paliers dans les dégradés sombres.
  imageProcessing.ditheringEnabled = true;

  const govern = createQualityGovernor();
  const fullScaling = engine.getHardwareScalingLevel();
  let current = 1;
  const depth = geometry.getGBuffer().textures[geometry.getTextureIndex(GeometryBufferRenderer.DEPTH_TEXTURE_TYPE)]!;
  return {
    cinema: createCinema(stage, depth),
    adjust({ exposure, contrast, vignette }) {
      imageProcessing.exposure = exposure;
      imageProcessing.contrast = contrast;
      imageProcessing.vignetteColor = new Color4(...vignette, 0);
    },
    watch(frameMs) {
      const scale = govern(frameMs);
      if (scale === current) return;
      current = scale;
      engine.setHardwareScalingLevel(fullScaling / scale);
    },
  };
}
