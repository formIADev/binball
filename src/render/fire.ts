import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateLathe } from '@babylonjs/core/Meshes/Builders/latheBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { ParticleSystem } from '@babylonjs/core/Particles/particleSystem';
import { BALL } from '../sim/config';
import type { GameEvent, GameState, Vec3 } from '../sim/types';
import { light } from './palette';
import type { Stage } from './scene';
import { sinceImpact, sinceStrike, superDirection } from './superShot';
import { painted } from './textures';

export interface FireView {
  react(event: GameEvent, state: GameState, ball: Vec3): void;
  update(state: GameState, ball: Vec3, seconds: number): void;
}

/** Le ballon s'embrase pendant l'élan, à partir de cet instant avant la frappe. */
const KINDLE_SECONDS = 0.45;
/** Pris dans le ventre, il s'éteint en ce temps. */
const QUENCH_SECONDS = 0.18;
const BLAST_SECONDS = 0.32;
/** Vitesse à partir de laquelle la traîne a toute sa longueur, en m/s. */
const FULL_TAIL_SPEED = 11;
/** Le feu est dessiné, trop petit pour être vu, dans les premières images : la carte graphique le prépare avant le premier super-tir. */
const WARM_UP_FRAMES = 10;
const SPECK = 0.001;
/** Étincelles projetées par la frappe et par l'impact. */
const SPARKS = 70;

const clamp = (t: number) => Math.min(1, Math.max(0, t));

/** Force du feu autour du ballon, de 0 à 1. */
function heatOf(state: GameState): number {
  const shot = state.superShot;
  if (!shot || state.phase !== 'super') return 0;
  const t = sinceStrike(state, shot);
  if (t < 0) return 0.6 * clamp(1 + t / KINDLE_SECONDS);
  return shot.outcome === 'hit' ? clamp(1 - sinceImpact(state, shot) / QUENCH_SECONDS) : 1;
}

/** Le feu du super-tir : flammes autour du ballon, traîne de comète, onde de choc et étincelles. */
export function buildFire({ scene }: Stage): FireView {
  const glow = painted(scene, 'flame', 64, 64, (ctx, size) => {
    const half = size / 2;
    const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  });
  glow.hasAlpha = true;

  const emitter = new Vector3();
  const particles = (name: string, capacity: number) => {
    const system = new ParticleSystem(name, capacity, scene);
    system.particleTexture = glow;
    system.emitter = emitter;
    // Opaques et non additives : ajoutées aux murs violets, les flammes viraient au rose.
    system.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    // Au-dessus de 1, la couleur déborde en halo.
    system.color1 = new Color4(1.7, 1, 0.12, 0.9);
    system.color2 = new Color4(1.6, 0.42, 0.02, 0.8);
    system.colorDead = new Color4(0.6, 0.06, 0, 0);
    return system;
  };

  const flames = particles('flames', 700);
  // Réparties sur le trajet parcouru depuis l'image précédente : sinon, à cette vitesse, elles
  // sortiraient par paquets espacés.
  const before = new Vector3();
  const wobble = () => 1.4 * BALL.radius * (Math.random() - 0.5);
  flames.startPositionFunction = (_world, position) => {
    Vector3.LerpToRef(before, emitter, Math.random(), position);
    position.addInPlaceFromFloats(wobble(), wobble(), wobble());
  };
  flames.startDirectionFunction = (_world, direction) => {
    direction.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
  };
  flames.minSize = 0.09;
  flames.maxSize = 0.24;
  flames.minLifeTime = 0.12;
  flames.maxLifeTime = 0.34;
  flames.minEmitPower = 0.2;
  flames.maxEmitPower = 0.7;
  // Les flammes montent.
  flames.gravity = new Vector3(0, 3.5, 0);
  flames.emitRate = 0;
  flames.start();

  const sparks = particles('sparks', 2 * SPARKS);
  sparks.createSphereEmitter(BALL.radius, 1);
  sparks.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
  sparks.minScaleX = 0.35;
  sparks.maxScaleX = 0.5;
  sparks.minScaleY = 1.2;
  sparks.maxScaleY = 2.4;
  sparks.minSize = 0.05;
  sparks.maxSize = 0.1;
  sparks.minLifeTime = 0.15;
  sparks.maxLifeTime = 0.45;
  sparks.minEmitPower = 2;
  sparks.maxEmitPower = 6;
  sparks.gravity = new Vector3(0, -6, 0);
  sparks.manualEmitCount = 0;
  sparks.start();

  const translucent = (hex: string, power: number): PBRMaterial => {
    const material = light(scene, hex, power);
    material.alphaMode = Constants.ALPHA_COMBINE;
    material.alpha = 0.99;
    return material;
  };
  const tails = [
    comet('comet', 1.75 * BALL.radius, 1.5, translucent('#ff6a10', 1.4)),
    comet('comet-core', 1.3 * BALL.radius, 0.85, translucent('#ffd040', 1.8)),
  ];

  const ring = CreateTorus('blast', { diameter: 1, thickness: 0.05, tessellation: 48 }, scene);
  const ringMaterial = translucent('#ffd9a0', 1.6);
  ring.material = ringMaterial;
  ring.setEnabled(false);

  let warmUp = WARM_UP_FRAMES;
  let sinceBlast = Infinity;
  let clock = 0;
  return {
    react(event, state, ball) {
      const striking = event.type === 'superStrike';
      if (!striking && !(event.type === 'superImpact' && event.outcome === 'hit')) return;
      emitter.set(ball.x, ball.y, ball.z);
      sparks.manualEmitCount = SPARKS;
      sinceBlast = 0;
      ring.position.copyFrom(emitter);
      ring.rotationQuaternion = Quaternion.FromUnitVectorsToRef(Vector3.Up(), superDirection(state, state.superShot!), new Quaternion());
    },
    update(state, ball, seconds) {
      clock += seconds;
      sinceBlast += seconds;
      before.copyFrom(emitter);
      emitter.set(ball.x, ball.y, ball.z);

      if (warmUp > 0) {
        warmUp--;
        // Loin sous le plancher : aucune étincelle n'en ressort.
        emitter.y = -5;
        flames.emitRate = 900;
        sparks.manualEmitCount = 1;
        for (const mesh of [...tails, ring]) mesh.setEnabled(warmUp > 0);
        ring.scaling.setAll(SPECK);
        // Étirée, comme en vol : Babylon a un shader à part pour les objets déformés.
        for (const tail of tails) tail.scaling.set(SPECK, SPECK, 10 * SPECK);
        return;
      }

      const heat = heatOf(state);
      flames.emitRate = 900 * heat;

      const shot = state.superShot;
      const flying = shot !== null && shot.stance !== null && heat > 0;
      for (const tail of tails) tail.setEnabled(flying);
      if (flying) {
        const { x, y, z } = state.ball.v;
        const heading = shot.outcome === 'hit' ? superDirection(state, shot) : new Vector3(x, y, z).normalize();
        // Elle raccourcit quand le mur a freiné le ballon.
        const grown = clamp(sinceStrike(state, shot) / 0.06) * clamp(Math.hypot(x, y, z) / FULL_TAIL_SPEED) * heat;
        tails.forEach((tail, i) => {
          tail.position.copyFrom(emitter);
          tail.rotation.set(-Math.asin(heading.y), Math.atan2(heading.x, heading.z), 0);
          const flicker = 1 + 0.12 * Math.sin(clock * 71 + 2 * i) + 0.08 * Math.sin(clock * 113);
          tail.scaling.set(heat * (2 - flicker), heat * (2 - flicker), Math.max(0.05, grown * flicker));
        });
      }

      const blast = sinceBlast / BLAST_SECONDS;
      ring.setEnabled(blast < 1);
      if (blast < 1) {
        ring.scaling.setAll(0.3 + 1.7 * (1 - (1 - blast) ** 2));
        ringMaterial.alpha = 0.95 * (1 - blast);
      }
    },
  };

  /** Goutte de feu le long de l'axe z : ronde devant, effilée derrière sur `length` mètres. */
  function comet(name: string, radius: number, length: number, material: PBRMaterial): Mesh {
    const shape: Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const angle = (Math.PI / 2) * (i / 8);
      shape.push(new Vector3(radius * Math.sin(angle), radius * Math.cos(angle), 0));
    }
    for (let i = 1; i <= 14; i++) shape.push(new Vector3(radius * (1 - i / 14) ** 1.3, (-length * i) / 14, 0));
    const mesh = CreateLathe(name, { shape, tessellation: 24, sideOrientation: Mesh.DOUBLESIDE }, scene);
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!;
    const colors: number[] = [];
    for (let i = 0; i < positions.length; i += 3) {
      const fade = clamp(1 + positions[i + 1]! / length);
      colors.push(1, 1, 1, 0.6 * fade ** 1.5);
    }
    mesh.setVerticesData(VertexBuffer.ColorKind, colors);
    mesh.hasVertexAlpha = true;
    mesh.rotation.x = Math.PI / 2;
    mesh.bakeCurrentTransformIntoVertices();
    mesh.material = material;
    mesh.setEnabled(false);
    return mesh;
  }
}
