import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { passAim, passApex, positionAfter, solveLaunch } from '../sim/ballistics';
import { bodyAxis } from '../sim/collisions';
import { BALL, GAME_SPEED } from '../sim/config';
import { judgeTiming, timingOffset } from '../sim/step';
import type { GameState, PassStyle, Quality, Vec3 } from '../sim/types';
import { signal } from './palette';
import type { Stage } from './scene';

export interface Aim {
  target: number;
  style: PassStyle;
  /** Null si le ballon est à un autre : on ne montre alors que la cible, pas la trajectoire. */
  power: number | null;
}

export interface MarkersView {
  /** `aim` : passe préparée par le joueur local, ou null s'il n'a rien à viser. */
  update(state: GameState, positions: readonly (Vec3 | undefined)[], aim: Aim | null, seconds: number): void;
}

const QUALITY_COLORS: Record<Quality, Color3> = {
  perfect: Color3.FromHexString('#5cf28a'),
  good: Color3.FromHexString('#ffe066'),
  poor: Color3.FromHexString('#ff9f5a'),
};
const SPENT = Color3.FromHexString('#ff5a5a');

/** L'anneau commence à se resserrer ce temps avant l'appui idéal. */
const LEAD_SECONDS = 0.9 / GAME_SPEED;
const PREVIEW_DOTS = 16;
const RING_RADIUS = BALL.radius + 0.07;

/** Où le ballon sera frappé : au contact prévu ou, en retard, là où il est retombé. */
export const strikePoint = ({ tick, flight, ball }: GameState): Vec3 =>
  flight && tick <= flight.contactTick ? flight.contactPoint : ball.p;

export function buildMarkers({ scene }: Stage): MarkersView {
  const ring = (diameter: number, thickness: number, material: StandardMaterial) => {
    const mesh = CreateTorus('ring', { diameter, thickness, tessellation: 40 }, scene);
    mesh.material = material;
    return mesh;
  };

  const activeRing = ring(0.95, 0.05, signal(scene, '#ffffff'));
  const targetMaterial = signal(scene, '#5fd0ff');
  const targetRing = ring(0.95, 0.05, targetMaterial);
  const arrow = CreateCylinder('arrow', { diameterTop: 0.26, diameterBottom: 0, height: 0.24, tessellation: 4 }, scene);
  arrow.material = targetMaterial;

  const dots = Array.from({ length: PREVIEW_DOTS }, () => {
    const dot = CreateIcoSphere('dot', { radius: 0.032, subdivisions: 1 }, scene);
    dot.material = targetMaterial;
    return dot;
  });
  /** Trajectoire de la passe préparée, sans dispersion : elle s'allonge jusqu'au receveur, puis s'aplatit. */
  const preview = (from: Vec3, home: Vec3, style: PassStyle, power: number) => {
    const { velocity, ticks } = solveLaunch(from, passAim(from, home, style, power), passApex(from.y, style, power));
    dots.forEach((dot, i) => {
      const { x, y, z } = positionAfter({ p: from, v: velocity }, ((i + 1) / (PREVIEW_DOTS + 1)) * ticks);
      dot.position.set(x, y, z);
    });
  };

  // Dans le plan de l'écran : l'anneau extérieur rejoint l'anneau fixe à l'instant de l'appui idéal.
  const timingMaterial = signal(scene, '#ffffff');
  const closing = ring(2 * RING_RADIUS, 0.03, timingMaterial);
  const fixed = ring(2 * RING_RADIUS, 0.022, timingMaterial);
  for (const mesh of [closing, fixed]) {
    // Le tore est modelé à plat ; on le redresse pour que le billboard le montre de face.
    mesh.rotation.x = Math.PI / 2;
    mesh.bakeCurrentTransformIntoVertices();
    mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    // Par-dessus le décor : un meuble du premier plan ne doit jamais cacher le timing.
    mesh.renderingGroupId = 1;
  }

  let clock = 0;
  return {
    update(state, positions, aim, seconds) {
      clock += seconds;
      const place = (mesh: Mesh, id: number, y: number) => {
        const p = positions[id];
        if (!p) return;
        const { x, z } = bodyAxis({ p });
        mesh.position.set(x, y, z);
      };

      const shot = state.superShot;
      const playing = state.phase === 'service' || state.phase === 'rally';
      activeRing.setEnabled(playing || shot?.stage === 'flight');
      place(activeRing, state.active, 0.03);

      const aiming = aim !== null && playing;
      // Pendant l'élan d'un super-tir, on voit encore qui est visé. Ensuite, c'est la cible qui joue.
      const targeted = aiming ? aim.target : shot?.stage === 'charge' ? shot.target : null;
      for (const mesh of [targetRing, arrow]) mesh.setEnabled(targeted !== null);
      if (targeted !== null) {
        place(targetRing, targeted, 0.03);
        place(arrow, targeted, 2.12 + 0.06 * Math.sin(clock * 6));
        arrow.rotation.y = clock * 2;
      }
      // Pas de trajectoire tant que le ballon est au sol : il ne partira pas de là.
      const receiver = aiming && state.flight ? state.players[aim.target] : null;
      const power = aim?.power ?? null;
      const shown = Boolean(receiver) && power !== null;
      for (const dot of dots) dot.setEnabled(shown);
      if (receiver && aim && power !== null) preview(strikePoint(state), receiver.home, aim.style, power);

      const flight = state.phase === 'rally' ? state.flight : null;
      const offset = flight ? timingOffset(state.tick, flight) : -Infinity;
      const visible = flight !== null && offset > -LEAD_SECONDS;
      closing.setEnabled(visible);
      fixed.setEnabled(visible);
      if (!flight || !visible) return;

      const { x, y, z } = strikePoint(state);
      for (const mesh of [closing, fixed]) mesh.position.set(x, y, z);
      const remaining = Math.max(0, -offset / LEAD_SECONDS);
      closing.scaling.setAll(1 + 3.6 * remaining);
      const spent = state.attemptUsed && !state.buffered;
      const quality = state.buffered?.quality ?? judgeTiming(offset, state.difficulty, flight.trick?.kind);
      timingMaterial.emissiveColor = spent ? SPENT : QUALITY_COLORS[quality];
    },
  };
}
