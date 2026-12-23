import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Venue } from '../game/settings';
import { BIN_LOOKS, type BinLook, type BinView } from './bin';
import { photograph, type Effects } from './effects';
import { createMaterials, type Materials } from './furniture';
import { ATMOSPHERE, RECEPTION_ATMOSPHERE, type Atmosphere } from './realism';
import { buildReception } from './reception';
import { buildRoom } from './room';
import type { Stage } from './scene';

/** Tout ce qui change d'un lieu à l'autre. La salle garde partout les dimensions de la simulation (`ROOM`). */
interface VenuePlan {
  build(stage: Stage, materials: Materials): void;
  atmosphere: Atmosphere;
  bin: BinLook;
}

const PLANS: Record<Venue, VenuePlan> = {
  office: { build: buildRoom, atmosphere: ATMOSPHERE, bin: BIN_LOOKS.beige },
  reception: { build: buildReception, atmosphere: RECEPTION_ATMOSPHERE, bin: BIN_LOOKS.green },
};

export interface Venues {
  /** Change de décor. Le premier affichage d'un lieu le construit, ce qui prend un moment. */
  show(venue: Venue): Promise<void>;
}

export function createVenues(stage: Stage, bin: BinView, effects: Effects): Venues {
  const { scene } = stage;
  const materials = createMaterials(scene);
  const built = new Map<Venue, { meshes: AbstractMesh[]; reflections: BaseTexture | null }>();

  return {
    async show(venue) {
      const { build, atmosphere, bin: look } = PLANS[venue];
      for (const { meshes } of built.values()) for (const mesh of meshes) mesh.setEnabled(false);
      stage.illuminate(atmosphere);
      effects.adjust(atmosphere);
      bin.dress(look);

      let place = built.get(venue);
      if (!place) {
        const before = new Set<AbstractMesh>(scene.meshes);
        build(stage, materials);
        place = { meshes: scene.meshes.filter((mesh) => !before.has(mesh)), reflections: null };
        built.set(venue, place);
      }
      for (const mesh of place.meshes) mesh.setEnabled(true);
      place.reflections ??= await photograph(stage, place.meshes);
      scene.environmentTexture = place.reflections;
      await scene.whenReadyAsync();
    },
  };
}
