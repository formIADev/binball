import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import hallwayLight from '../assets/light/hallway.json';
import hallwayFurniture from '../assets/light/hallway-furniture.bin?url';
import hallwayImage from '../assets/light/hallway.webp';
import roomLight from '../assets/light/room.json';
import roomFurniture from '../assets/light/room-furniture.bin?url';
import roomImage from '../assets/light/room.webp';
import type { Venue } from '../game/settings';
import { applyBakedLight, applyFurnitureLight, type BakedLight } from './baked';
import { BIN_LOOKS, type BinLook, type BinView } from './bin';
import { photograph, type Effects } from './effects';
import { createMaterials, type Materials } from './furniture';
import { ATMOSPHERE, REALISTIC, RECEPTION_ATMOSPHERE, type Atmosphere } from './realism';
import { buildReception } from './reception';
import { buildRoom } from './room';
import type { Stage } from './scene';
import { HALLWAY_FIELD, OPEN_FIELD, type Field } from '../sim/field';
import { HALLWAY_VIEW, HIGH_VIEW, type View } from './camera';

/** Tout ce qui change d'un lieu à l'autre. La salle garde partout les murs de la simulation (`ROOM`). */
export interface VenuePlan {
  build(stage: Stage, materials: Materials): void;
  /** Lumière calculée d'avance pour ses murs et ses sols. */
  light: BakedLight;
  atmosphere: Atmosphere;
  bin: BinLook;
  field: Field;
  view: View;
  /** Voir `LocalController.listen`. */
  foreshortening: number;
}

const PLANS: Record<Venue, VenuePlan> = {
  room: { build: buildRoom, light: { image: roomImage, ...roomLight, furniture: { url: roomFurniture, ...roomLight.furniture } }, atmosphere: ATMOSPHERE, bin: BIN_LOOKS.beige, field: OPEN_FIELD, view: HIGH_VIEW, foreshortening: 0.01 },
  hallway: { build: buildReception, light: { image: hallwayImage, ...hallwayLight, furniture: { url: hallwayFurniture, ...hallwayLight.furniture } }, atmosphere: RECEPTION_ATMOSPHERE, bin: BIN_LOOKS.green, field: HALLWAY_FIELD, view: HALLWAY_VIEW, foreshortening: 0.18 },
};

/** Étapes d'un premier affichage, toutes assez longues pour figer la page. */
export type VenueStep = 'decor' | 'reflections' | 'shaders';

export interface Venues {
  /** Change de décor. Le premier affichage d'un lieu le construit, ce qui prend un moment. `step` est attendu avant chaque étape. */
  show(venue: Venue, step?: (name: VenueStep) => Promise<void>): Promise<VenuePlan>;
}

export function createVenues(stage: Stage, bin: BinView, effects: Effects): Venues {
  const { scene } = stage;
  const materials = createMaterials(scene);
  const built = new Map<Venue, { meshes: AbstractMesh[]; reflections: BaseTexture | null }>();

  return {
    async show(venue, step) {
      await step?.('decor');
      const plan = PLANS[venue];
      const { build, light, atmosphere, bin: look } = plan;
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
        if (REALISTIC) {
          applyBakedLight(stage, place.meshes, light);
          await applyFurnitureLight(stage, place.meshes, light);
        }
      }
      for (const mesh of place.meshes) mesh.setEnabled(true);
      await step?.('reflections');
      place.reflections ??= await photograph(stage, place.meshes);
      scene.environmentTexture = place.reflections;
      await step?.('shaders');
      await scene.whenReadyAsync();
      return plan;
    },
  };
}
