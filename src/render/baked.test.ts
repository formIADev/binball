import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Scene } from '@babylonjs/core/scene';
import { afterAll, describe, expect, it } from 'vitest';
import hallwayLight from '../assets/light/hallway.json';
import roomLight from '../assets/light/room.json';
import { centerOf, facesOf, lightCoordinates, sameFurniture } from './baked';
import { createKit, FACE_VERTICES } from './shapes';

const engine = new NullEngine();
afterAll(() => engine.dispose());

/** Un mur de deux boîtes. `shift` déplace la seconde, en mètres. */
function wall(shift = 0) {
  const scene = new Scene(engine);
  const { kit, finish } = createKit(scene);
  const material = new PBRMaterial('wall', scene);
  kit.box(material, '#ffffff', [4, 3, 0.3], [0, 1.5, 5], 0.002);
  kit.box(material, '#ffffff', [0.3, 3, 8], [2 + shift, 1.5, 1], 0.002);
  return finish()[0]!;
}

const SIZE = 256;

/** Un rectangle par face, comme en écrit `tools/bake.py`. La première est cachée. */
function plan() {
  const faces = facesOf(wall()).map(({ corners }, i) =>
    i === 0 ? null : [4 + 20 * (i % 6), 4 + 40 * Math.floor(i / 6), 12, 30, ...corners.map(Math.round)]);
  return { size: SIZE, meshes: { 'decor-wall': faces } };
}

describe('lumière calculée', () => {
  it('place chaque face dans son rectangle, sans toucher ses voisines', () => {
    const light = plan();
    const coordinates = lightCoordinates(wall(), light)!;
    expect(coordinates).toHaveLength(2 * 12 * FACE_VERTICES);
    light.meshes['decor-wall'].forEach((place, face) => {
      const all = coordinates.slice(2 * face * FACE_VERTICES, 2 * (face + 1) * FACE_VERTICES);
      for (const axis of [0, 1] as const) {
        const values = all.filter((_, i) => i % 2 === axis).map((value) => value * SIZE);
        const [from, length] = place ? [place[axis]!, place[axis + 2]!] : [0, 0];
        // D'un centre de pixel à l'autre, à l'arrondi des arêtes près.
        expect(Math.min(...values)).toBeCloseTo(place ? from + 0.5 : 0, 1);
        expect(Math.max(...values)).toBeCloseTo(place ? from + length - 0.5 : 0, 1);
      }
    });
  });

  it('se refuse à un décor qui a changé', () => {
    expect(lightCoordinates(wall(0.004), plan())).not.toBeNull();
    expect(lightCoordinates(wall(0.1), plan())).toBeNull();
  });
});

describe('lumière des meubles', () => {
  /** Un caisson. `shift` le déplace, en mètres. */
  function cabinet(shift = 0) {
    const scene = new Scene(engine);
    const { kit, finish } = createKit(scene);
    kit.box(new PBRMaterial('satin', scene), '#ffffff', [1.2, 0.8, 0.4], [1 + shift, 0.4, 2]);
    return finish()[0]!;
  }

  it('reconnaît un meuble, et refuse celui qui a bougé ou changé de forme', () => {
    const mesh = cabinet();
    const plan = { first: 0, count: mesh.getTotalVertices(), center: centerOf(mesh) };
    expect(sameFurniture(cabinet(), plan)).toBe(true);
    expect(sameFurniture(cabinet(0.01), plan)).toBe(false);
    expect(sameFurniture(mesh, { ...plan, count: plan.count + 1 })).toBe(false);
  });

  it.each([['room', roomLight], ['hallway', hallwayLight]])('range les meubles à la suite, sans trou : %s', (_, { furniture }) => {
    let next = 0;
    for (const { first, count } of Object.values(furniture.meshes)) {
      expect(first).toBe(next);
      next += count;
    }
    expect(next).toBeGreaterThan(0);
  });
});
