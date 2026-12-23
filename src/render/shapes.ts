import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { Material } from '@babylonjs/core/Materials/material';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateLathe } from '@babylonjs/core/Meshes/Builders/latheBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { CreateRibbon } from '@babylonjs/core/Meshes/Builders/ribbonBuilder';
import { CreateTube } from '@babylonjs/core/Meshes/Builders/tubeBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { linear } from './palette';
import { REALISTIC } from './realism';

export type Triple = readonly [number, number, number];

/** Pose des pièces du décor, puis les fusionne : un seul objet à dessiner par matériau. */
export interface Kit {
  readonly scene: Scene;
  /** Le même kit, dans un repère déplacé puis tourné. */
  at(position: Triple, rotation?: Triple): Kit;
  add(mesh: Mesh, material: Material, hex: string, position?: Triple, rotation?: Triple): Mesh;
  /** Boîte aux arêtes arrondies : ce sont elles qui accrochent la lumière. */
  box(material: Material, hex: string, size: Triple, position: Triple, radius?: number, rotation?: Triple): Mesh;
  /** Pièce tournée, décrite par ses rayons et hauteurs de bas en haut. */
  turned(material: Material, hex: string, profile: readonly (readonly [number, number])[], position: Triple, sides?: number): Mesh;
  /** Tissu ou sac plissé, décrit par ses contours fermés, de bas en haut. */
  draped(material: Material, hex: string, rings: readonly (readonly Triple[])[], position: Triple, rotation?: Triple): Mesh;
  tube(material: Material, hex: string, path: readonly Triple[], radius: number): Mesh;
  /** Image à plat, tournée vers la pièce. `crop` : gauche, bas, droite et haut dans la planche, de 0 à 1. */
  picture(material: Material, size: readonly [number, number], position: Triple, crop?: Crop, rotation?: Triple): Mesh;
}

export type Crop = readonly [number, number, number, number];

export function createKit(scene: Scene): { kit: Kit; finish(): Mesh[] } {
  const byMaterial = new Map<Material, Mesh[]>();
  const frames: TransformNode[] = [];
  let boxes = 0;

  const inside = (parent: TransformNode | null): Kit => {
    const add: Kit['add'] = (mesh, material, hex, position = [0, 0, 0], rotation = [0, 0, 0]) => {
      mesh.position.set(...position);
      mesh.rotation.set(...rotation);
      mesh.parent = parent;
      // La teinte est dans les sommets : des objets de toutes les couleurs partagent un matériau.
      const { r, g, b } = linear(hex);
      const colors = Array.from({ length: mesh.getTotalVertices() }, () => [r, g, b, 1]).flat();
      mesh.setVerticesData(VertexBuffer.ColorKind, colors);
      const group = byMaterial.get(material);
      if (group) group.push(mesh);
      else byMaterial.set(material, [mesh]);
      return mesh;
    };
    return {
      scene,
      at(position, rotation = [0, 0, 0]) {
        const frame = new TransformNode('frame', scene);
        frame.position.set(...position);
        frame.rotation.set(...rotation);
        frame.parent = parent;
        frames.push(frame);
        return inside(frame);
      },
      add,
      box: (material, hex, size, position, radius = 0.008, rotation) =>
        // Deux planches voisines ne montrent pas le même morceau de la photo.
        add(roundedBox(scene, size, radius, 0.37 * boxes++, REALISTIC && !WALLS.includes(material.name)), material, hex, position, rotation),
      turned(material, hex, profile, position, sides = 28) {
        const shape = profile.map(([radius, y]) => new Vector3(radius, y, 0));
        return add(CreateLathe('turned', { shape, tessellation: sides, sideOrientation: Mesh.DOUBLESIDE }, scene), material, hex, position);
      },
      draped: (material, hex, rings, position, rotation) => add(drape(scene, rings), material, hex, position, rotation),
      tube(material, hex, path, radius) {
        const points = path.map((point) => new Vector3(...point));
        return add(CreateTube('tube', { path: points, radius, tessellation: 10, cap: Mesh.CAP_ALL }, scene), material, hex);
      },
      picture(material, [width, height], position, [left, bottom, right, top] = [0, 0, 1, 1], rotation) {
        const plane = CreatePlane('picture', { width, height }, scene);
        plane.setVerticesData(VertexBuffer.UVKind, [left, bottom, right, bottom, right, top, left, top]);
        return add(plane, material, '#ffffff', position, rotation);
      },
    };
  };

  return {
    kit: inside(null),
    finish() {
      const merged = [...byMaterial].map(([material, meshes]) => {
        const mesh = Mesh.MergeMeshes(meshes, true, true)!;
        mesh.name = `decor-${material.name}`;
        mesh.material = material;
        mesh.receiveShadows = true;
        mesh.freezeWorldMatrix();
        return mesh;
      });
      for (const frame of frames) frame.dispose();
      return merged;
    },
  };
}

/** Surface tendue entre des contours fermés, visible des deux côtés. */
export function drape(scene: Scene, rings: readonly (readonly Triple[])[]): Mesh {
  const pathArray = rings.map((ring) => ring.map((point) => new Vector3(...point)));
  return CreateRibbon('drape', { pathArray, closePath: true, sideOrientation: Mesh.DOUBLESIDE }, scene);
}

/** Les murs et les plafonds : leur lumière est dans une image, celle des meubles dans leurs sommets (`baked.ts`). */
const WALLS = ['wall', 'paint'];
/** Écart maximal entre deux sommets d'un meuble, en mètres, pour que sa lumière calculée ait du détail. */
const LIGHT_STEP = 0.2;
/** Subdivisions d'une arête arrondie, par face. */
const BEVEL_STEPS = 2;
/** Sommets d'une face de mur, rangés en carré. Les six faces se suivent. */
export const FACE_VERTICES = (2 * (BEVEL_STEPS + 1)) ** 2;

/** Les UV sont en mètres, pour que le bois garde la même échelle sur tous les meubles. Son fil suit le plus grand côté. `shift` les décale. `fine` : des sommets aussi au milieu des faces. */
function roundedBox(scene: Scene, size: Triple, radius: number, shift: number, fine: boolean): Mesh {
  const half = size.map((side) => side / 2) as [number, number, number];
  const bevel = Math.min(radius, ...half);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  /** Positions des sommets le long d'un côté : serrées dans l'arrondi, et peu ou rien entre les deux. */
  const stops = (extent: number) => {
    const near = Array.from({ length: BEVEL_STEPS + 1 }, (_, i) => -extent + (bevel * i) / BEVEL_STEPS);
    const flat = 2 * (extent - bevel);
    const parts = fine ? Math.ceil(flat / LIGHT_STEP) : 1;
    const middle = Array.from({ length: Math.max(0, parts - 1) }, (_, i) => bevel - extent + (flat * (i + 1)) / parts);
    return [...near, ...middle, ...near.map((value) => -value).reverse()];
  };

  for (const axis of [0, 1, 2] as const) {
    const [u, v] = axis === 0 ? ([2, 1] as const) : axis === 1 ? ([0, 2] as const) : ([0, 1] as const);
    for (const side of [-1, 1]) {
      const first = positions.length / 3;
      const us = stops(half[u]);
      const vs = stops(half[v]);
      for (const b of vs) {
        for (const a of us) {
          const point: [number, number, number] = [0, 0, 0];
          point[axis] = side * half[axis];
          point[u] = a;
          point[v] = b;
          // On rentre le point dans la boîte réduite, puis on ressort d'un rayon.
          const core = point.map((value, i) => Math.max(bevel - half[i]!, Math.min(half[i]! - bevel, value)));
          const out = point.map((value, i) => value - core[i]!);
          const length = Math.hypot(...out) || 1;
          for (let i = 0; i < 3; i++) {
            positions.push(core[i]! + (out[i]! / length) * bevel);
            normals.push(out[i]! / length);
          }
          uvs.push(...(half[v] > half[u] ? [b + shift, a + shift] : [a + shift, b + shift]));
        }
      }
      // Le sens des triangles dépend de la face, pour que l'extérieur reste visible.
      const flip = (axis === 2) === side > 0;
      for (let j = 0; j + 1 < vs.length; j++) {
        for (let i = 0; i + 1 < us.length; i++) {
          const a = first + j * us.length + i;
          const b = a + 1;
          const c = a + us.length;
          const d = c + 1;
          indices.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
        }
      }
    }
  }

  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.uvs = uvs;
  data.indices = indices;
  const mesh = new Mesh('box', scene);
  data.applyToMesh(mesh);
  return mesh;
}
