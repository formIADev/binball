import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { BALL, GAME_SPEED, PLAY } from '../sim/config';
import { judgeTiming, timingOffset } from '../sim/step';
import type { GameState, Quality, Vec3 } from '../sim/types';
import { BODY_OFFSET } from './characters';
import { flat } from './palette';
import type { Stage } from './scene';

export interface MarkersView {
  /** `target` : coéquipier visé par le joueur local, ou null s'il n'a rien à viser. */
  update(state: GameState, positions: readonly Vec3[], target: number | null, seconds: number): void;
}

const QUALITY_COLORS: Record<Quality, Color3> = {
  perfect: Color3.FromHexString('#5cf28a'),
  good: Color3.FromHexString('#ffe066'),
  poor: Color3.FromHexString('#ff9f5a'),
};
const SPENT = Color3.FromHexString('#ff5a5a');

/** L'anneau commence à se resserrer ce temps avant l'appui idéal. */
const LEAD_SECONDS = 0.9 / GAME_SPEED;
const RING_RADIUS = BALL.radius + 0.07;

export function buildMarkers({ scene }: Stage): MarkersView {
  const glow = (hex: string): StandardMaterial => {
    const material = flat(scene, hex, 1);
    material.disableLighting = true;
    return material;
  };
  const ring = (diameter: number, thickness: number, material: StandardMaterial) => {
    const mesh = CreateTorus('ring', { diameter, thickness, tessellation: 40 }, scene);
    mesh.material = material;
    return mesh;
  };

  const activeRing = ring(0.95, 0.05, glow('#ffffff'));
  const targetMaterial = glow('#5fd0ff');
  const targetRing = ring(0.95, 0.05, targetMaterial);
  const arrow = CreateCylinder('arrow', { diameterTop: 0.26, diameterBottom: 0, height: 0.24, tessellation: 4 }, scene);
  arrow.material = targetMaterial;

  // Dans le plan de l'écran : l'anneau extérieur rejoint l'anneau fixe à l'instant de l'appui idéal.
  const timingMaterial = glow('#ffffff');
  const closing = ring(2 * RING_RADIUS, 0.03, timingMaterial);
  const fixed = ring(2 * RING_RADIUS, 0.022, timingMaterial);
  for (const mesh of [closing, fixed]) {
    // Le tore est modelé à plat ; on le redresse pour que le billboard le montre de face.
    mesh.rotation.x = Math.PI / 2;
    mesh.bakeCurrentTransformIntoVertices();
    mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
  }

  let clock = 0;
  return {
    update(state, positions, target, seconds) {
      clock += seconds;
      const place = (mesh: Mesh, id: number, y: number) => {
        const spot = positions[id]!;
        // Autour du corps, qui se tient en retrait du point de frappe.
        const scale = 1 + BODY_OFFSET / (Math.hypot(spot.x, spot.z) || 1);
        mesh.position.set(spot.x * scale, y, spot.z * scale);
      };

      const playing = state.phase === 'service' || state.phase === 'rally';
      activeRing.setEnabled(playing);
      place(activeRing, state.active, 0.03);

      const aiming = target !== null && playing;
      targetRing.setEnabled(aiming);
      arrow.setEnabled(aiming);
      if (aiming) {
        place(targetRing, target, 0.03);
        place(arrow, target, 2.12 + 0.06 * Math.sin(clock * 6));
        arrow.rotation.y = clock * 2;
      }

      const flight = state.phase === 'rally' ? state.flight : null;
      const offset = flight ? timingOffset(state, flight) : -Infinity;
      const visible = flight !== null && offset > -LEAD_SECONDS;
      closing.setEnabled(visible);
      fixed.setEnabled(visible);
      if (!flight || !visible) return;

      const { x, z } = flight.contactPoint;
      for (const mesh of [closing, fixed]) mesh.position.set(x, PLAY.kickHeight, z);
      const remaining = Math.max(0, -offset / LEAD_SECONDS);
      closing.scaling.setAll(1 + 3.6 * remaining);
      const spent = state.attemptUsed && !state.buffered;
      timingMaterial.emissiveColor = spent
        ? SPENT
        : state.buffered
          ? QUALITY_COLORS[state.buffered.quality]
          : QUALITY_COLORS[judgeTiming(offset)];
    },
  };
}
