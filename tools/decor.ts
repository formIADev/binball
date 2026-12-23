import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { facesOf } from '../src/render/baked';
import { createMaterials } from '../src/render/furniture';
import { buildReception } from '../src/render/reception';
import { buildRoom } from '../src/render/room';
import { createStage } from '../src/render/scene';

// Écrit la géométrie d'un lieu, avec ses couleurs moyennes et ses lumières, pour `bake.py`.

const BUILDERS = { room: buildRoom, hallway: buildReception };

/** Couleur moyenne d'une image, telle que la voit la lumière. */
async function average(texture: BaseTexture | null): Promise<Color3> {
  if (!texture) return Color3.White();
  const pixels = (await texture.readPixels()) as Uint8Array;
  const sum = [0, 0, 0];
  for (let i = 0; i < pixels.length; i += 4) for (let k = 0; k < 3; k++) sum[k]! += (pixels[i + k]! / 255) ** 2.2;
  return Color3.FromArray(sum.map((value) => value / (pixels.length / 4)));
}

const base64 = (values: ArrayLike<number>, Kind: typeof Float32Array | typeof Uint32Array): string => {
  const bytes = new Uint8Array(new Kind(values).buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};

export async function exportDecor(venue: keyof typeof BUILDERS): Promise<string> {
  const stage = createStage(document.querySelector('canvas')!);
  const { scene } = stage;
  BUILDERS[venue](stage, createMaterials(scene));
  // Les images sont lues sur la carte graphique : elles doivent y être.
  await Promise.all(scene.textures.filter((texture) => !texture.isRenderTarget).map((texture) => new Promise<void>((done) => {
    const check = () => (texture.isReady() ? done() : setTimeout(check, 20));
    check();
  })));
  const meshes = [];
  for (const mesh of scene.meshes) {
    const material = mesh.material as PBRMaterial;
    // La vue par la fenêtre n'éclaire rien, et l'eau laisse passer la lumière.
    if (!material?.albedoColor || material.alpha < 1) continue;
    const world = mesh.computeWorldMatrix(true);
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!;
    const normals = mesh.getVerticesData(VertexBuffer.NormalKind)!;
    const moved = (values: ArrayLike<number>, move: typeof Vector3.TransformCoordinates) =>
      Array.from({ length: values.length / 3 }, (_, i) => move(Vector3.FromArray(values, 3 * i), world).asArray()).flat();
    const glow = material.emissiveColor.scale(material.emissiveIntensity).multiply(await average(material.emissiveTexture));
    meshes.push({
      name: mesh.name,
      material: material.name,
      albedo: material.albedoColor.multiply(await average(material.albedoTexture)).asArray(),
      glow: glow.asArray(),
      metallic: material.metallicTexture ? 0 : (material.metallic ?? 0),
      positions: base64(moved(positions, Vector3.TransformCoordinates), Float32Array),
      normals: base64(moved(normals, Vector3.TransformNormal), Float32Array),
      uvs: base64(mesh.getVerticesData(VertexBuffer.UVKind) ?? [], Float32Array),
      colors: base64(mesh.getVerticesData(VertexBuffer.ColorKind) ?? [], Float32Array),
      indices: base64(mesh.getIndices()!, Uint32Array),
      faces: ['decor-wall', 'decor-paint', 'floor', 'rug', 'carpet'].includes(mesh.name) ? facesOf(mesh) : null,
    });
  }
  return JSON.stringify({ venue, meshes });
}

const venue = new URLSearchParams(location.search).get('lieu');
if (venue === 'room' || venue === 'hallway') {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([await exportDecor(venue)], { type: 'application/json' }));
  link.download = `decor-${venue}.json`;
  link.click();
}
