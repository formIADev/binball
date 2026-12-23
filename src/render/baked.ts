import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Stage } from './scene';
import { FACE_VERTICES } from './shapes';

/** Lumière d'un lieu, calculée d'avance dans Blender par `tools/bake.py` pour ses murs, ses plafonds et son sol. */
export interface BakedLight {
  image: string;
  /** Côté de l'image, en pixels. */
  size: number;
  /** Luminosité d'un pixel blanc. */
  scale: number;
  /** Les faces de chaque objet, dans l'ordre. `null` : jamais visible. */
  meshes: Record<string, readonly (readonly number[] | null)[]>;
  /** Celle des meubles, dans leurs sommets : l'adresse d'un fichier de trois octets par sommet, et la part de chaque objet. */
  furniture: { url: string; scale: number; meshes: Record<string, FurniturePlan> };
}

export interface FurniturePlan {
  first: number;
  count: number;
  /** Moyenne des sommets en centimètres : elle dit si le meuble a changé depuis le calcul. */
  center: readonly number[];
}

/**
 * Sols : un seul rectangle, étiré par leurs propres UV. Le plafonnier les éclaire toujours en direct,
 * car l'ombre du ballon y indique sa position. Tout le reste est un assemblage de boîtes.
 */
const FLOORS = ['floor', 'rug', 'carpet'];

/** Écart toléré entre le décor et celui qui a servi au calcul, en centimètres. */
const TOLERANCE = 1.5;

interface Face {
  first: number;
  count: number;
  /** Deux coins opposés, en centimètres : ils disent si le décor a changé depuis le calcul. */
  corners: number[];
}

/** Découpe un objet en faces, dans l'ordre où `tools/bake.py` les reçoit. */
export function facesOf(mesh: AbstractMesh): Face[] {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  const world = mesh.computeWorldMatrix(true);
  const total = positions.length / 3;
  const count = FLOORS.includes(mesh.name) ? total : FACE_VERTICES;
  return Array.from({ length: total / count }, (_, i) => {
    const first = i * count;
    const corners = [first, first + count - 1].flatMap((vertex) =>
      Vector3.TransformCoordinates(Vector3.FromArray(positions, 3 * vertex), world).scaleInPlace(100).asArray());
    return { first, count, corners };
  });
}

/** Place de chaque sommet dans l'image, ou `null` si le décor n'est plus celui du calcul. */
export function lightCoordinates(mesh: AbstractMesh, { size, meshes }: Pick<BakedLight, 'size' | 'meshes'>): number[] | null {
  const plan = meshes[mesh.name];
  const faces = facesOf(mesh);
  if (plan?.length !== faces.length) return null;
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  const uvs = mesh.getVerticesData(VertexBuffer.UVKind)!;
  const flat = FLOORS.includes(mesh.name);
  const side = Math.sqrt(FACE_VERTICES);
  const coordinates = new Array<number>(2 * (positions.length / 3)).fill(0);

  for (const [i, { first, count, corners }] of faces.entries()) {
    const place = plan[i];
    if (!place) continue;
    const [x, y, width, height, ...expected] = place as [number, number, number, number, ...number[]];
    if (corners.some((value, k) => Math.abs(value - expected[k]!) > TOLERANCE)) return null;
    const at = (vertex: number) => Vector3.FromArray(positions, 3 * vertex);
    const origin = at(first);
    const across = at(first + side - 1).subtractInPlace(origin);
    const along = at(first + count - side).subtractInPlace(origin);
    for (let vertex = first; vertex < first + count; vertex++) {
      const from = flat ? null : at(vertex).subtractInPlace(origin);
      const u = from ? Vector3.Dot(from, across) / across.lengthSquared() : uvs[2 * vertex]!;
      const v = from ? Vector3.Dot(from, along) / along.lengthSquared() : uvs[2 * vertex + 1]!;
      // D'un centre de pixel à l'autre, pour ne jamais lire la face voisine.
      coordinates[2 * vertex] = (x + 0.5 + u * (width - 1)) / size;
      coordinates[2 * vertex + 1] = (y + 0.5 + v * (height - 1)) / size;
    }
  }
  return coordinates;
}

/** Babylon ajoute la lumière calculée telle quelle : ici, elle éclaire la matière, et remplace celle que renvoie la pièce. */
class BakedLightPlugin extends MaterialPluginBase {
  constructor(material: PBRMaterial) {
    super(material, 'BakedLight', 200, { BAKED_LIGHT: false });
    this._enable(true);
  }

  override getClassName(): string {
    return 'BakedLightPlugin';
  }

  override prepareDefines(defines: MaterialDefines): void {
    defines['BAKED_LIGHT'] = true;
  }

  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
#ifdef REFLECTION
finalIrradiance = vec3(0.);
#endif`,
      // La lumière vient surtout d'en haut : le relief de la matière en garde la trace.
      '!finalColor\\.rgb\\+=lightmapColor\\.rgb;': `
finalColor.rgb += surfaceAlbedo.rgb * lightmapColor.rgb * aoOut.ambientOcclusionColor
  * max(0., 1. + dot(normalW - geometricNormalW, vec3(.35, .85, -.4)));`,
    };
  }
}

const VERTEX_LIGHT = 'bakedLight';

/** La même chose pour un meuble, dont la lumière est donnée sommet par sommet. */
class VertexLightPlugin extends MaterialPluginBase {
  constructor(material: PBRMaterial) {
    super(material, 'VertexLight', 201, { VERTEX_LIGHT: false });
    this._enable(true);
  }

  override getClassName(): string {
    return 'VertexLightPlugin';
  }

  override prepareDefines(defines: MaterialDefines, _scene: Scene, mesh: AbstractMesh): void {
    // Une matière sert dans plusieurs lieux, dont l'un peut ne pas avoir sa lumière.
    defines['VERTEX_LIGHT'] = mesh.isVerticesDataPresent(VERTEX_LIGHT);
  }

  override getAttributes(attributes: string[], _scene: Scene, mesh: AbstractMesh): void {
    if (mesh.isVerticesDataPresent(VERTEX_LIGHT)) attributes.push(VERTEX_LIGHT);
  }

  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: `
#ifdef VERTEX_LIGHT
attribute vec3 ${VERTEX_LIGHT};
varying vec3 vVertexLight;
#endif`,
        CUSTOM_VERTEX_MAIN_END: `
#ifdef VERTEX_LIGHT
vVertexLight = ${VERTEX_LIGHT};
#endif`,
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
#ifdef VERTEX_LIGHT
varying vec3 vVertexLight;
#endif`,
      // Un recoin sombre ne reflète pas non plus la pièce.
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
#if defined(VERTEX_LIGHT) && defined(REFLECTION)
finalIrradiance = vec3(0.);
finalRadianceScaled *= clamp(1.6 * dot(vVertexLight, vec3(.3, .6, .1)), .15, 1.);
#endif`,
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
#ifdef VERTEX_LIGHT
finalColor.rgb += surfaceAlbedo.rgb * vVertexLight * aoOut.ambientOcclusionColor
  * max(0., 1. + dot(normalW - geometricNormalW, vec3(.35, .85, -.4)));
#endif`,
    };
  }
}

/** Moyenne des sommets d'un objet, en centimètres. */
export function centerOf(mesh: AbstractMesh): number[] {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  const sum = [0, 0, 0];
  for (let i = 0; i < positions.length; i++) sum[i % 3]! += positions[i]!;
  return sum.map((value) => (300 * value) / positions.length);
}

/** Vrai si cet objet est celui du calcul, au sommet près. */
export function sameFurniture(mesh: AbstractMesh, { count, center }: FurniturePlan): boolean {
  return mesh.getTotalVertices() === count && centerOf(mesh).every((value, i) => Math.abs(value - center[i]!) < 0.05);
}

/** Éclaire les meubles d'un lieu. Un meuble déplacé garde l'éclairage simple, avec ceux de la même matière. */
export async function applyFurnitureLight(stage: Stage, decor: readonly AbstractMesh[], { furniture }: BakedLight): Promise<void> {
  const answer = await fetch(furniture.url);
  if (!answer.ok) return console.warn(`Lumière des meubles introuvable : ${answer.status}`);
  const bytes = new Uint8Array(await answer.arrayBuffer());
  const stale: string[] = [];
  for (const [name, plan] of Object.entries(furniture.meshes)) {
    const mesh = decor.find((candidate) => candidate.name === name) as Mesh | undefined;
    if (!mesh || !sameFurniture(mesh, plan)) {
      stale.push(name);
      continue;
    }
    const light = Float32Array.from(bytes.subarray(3 * plan.first, 3 * (plan.first + plan.count)), (byte) => (byte / 255) ** 2.2 * furniture.scale);
    mesh.setVerticesBuffer(new VertexBuffer(stage.engine, light, VERTEX_LIGHT, { updatable: false, stride: 3, size: 3 }));
    const material = mesh.material as PBRMaterial;
    if (!material.pluginManager?.getPlugin('VertexLight')) new VertexLightPlugin(material);
    stage.prelight(mesh, true);
  }
  if (stale.length > 0) console.warn(`Meubles changés depuis le calcul de leur lumière (${stale.join(', ')}) : voir tools/README.md`);
}

/** Éclaire un lieu avec sa lumière calculée d'avance. Sans effet, sauf un avertissement, si le décor a changé depuis. */
export function applyBakedLight(stage: Stage, decor: readonly AbstractMesh[], light: BakedLight): void {
  const plans = Object.keys(light.meshes).map((name) => {
    const mesh = decor.find((candidate) => candidate.name === name) as Mesh | undefined;
    return { mesh, coordinates: mesh && lightCoordinates(mesh, light) };
  });
  if (!plans.every(({ coordinates }) => coordinates)) {
    console.warn('Le décor a changé depuis le calcul de sa lumière : voir tools/README.md');
    return;
  }
  const texture = new Texture(light.image, stage.scene, { noMipmap: true });
  texture.coordinatesIndex = 1;
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  texture.level = light.scale;
  for (const { mesh, coordinates } of plans) {
    if (!mesh || !coordinates) continue;
    mesh.setVerticesData(VertexBuffer.UV2Kind, coordinates);
    const material = mesh.material as PBRMaterial;
    material.lightmapTexture = texture;
    new BakedLightPlugin(material);
    stage.prelight(mesh, FLOORS.includes(mesh.name));
  }
}
