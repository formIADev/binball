import type { Animation } from '@babylonjs/core/Animations/animation';
import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';

/** Animations présentes dans chaque fichier de personnages. */
export const CLIPS = ['idle', 'kick', 'runForward', 'runBack', 'runLeft', 'runRight', 'cheer'] as const;
export type Clip = (typeof CLIPS)[number];

/** `progress` va de 0 (début de l'animation) à 1 (fin), quelle que soit sa durée. */
export interface Poser {
  /** Remplace la pose courante. */
  set(clip: Clip, progress: number): void;
  /** Fond l'animation dans la pose courante, à hauteur de `weight` (0 à 1). */
  blend(clip: Clip, progress: number, weight: number): void;
  /** À appeler après le dernier fondu, pour remettre les pieds au bout des jambes. */
  settle(): void;
}

interface Track {
  position?: Animation;
  rotationQuaternion?: Animation;
}

interface Joint {
  node: TransformNode;
  rotation: Quaternion;
  /** Pose de repos, pour les animations qui ne touchent pas à cette articulation. */
  restPosition: Vector3;
  restRotation: Quaternion;
  tracks: Partial<Record<Clip, Track>>;
}

/**
 * Lit les animations image par image au lieu de laisser Babylon les jouer : elles
 * suivent ainsi l'état du jeu et le ralenti, sans horloge à resynchroniser.
 */
export function createPoser(root: TransformNode, groups: readonly AnimationGroup[]): Poser {
  const joints = new Map<TransformNode, Joint>();
  const ranges = {} as Record<Clip, { from: number; to: number }>;

  for (const clip of CLIPS) {
    const group = groups.find((candidate) => candidate.name === clip);
    if (!group) throw new Error(`Animation absente : ${clip}`);
    ranges[clip] = { from: group.from, to: group.to };
    for (const { target, animation } of group.targetedAnimations) {
      const node = target as TransformNode;
      let joint = joints.get(node);
      if (!joint) {
        const rotation = (node.rotationQuaternion ??= Quaternion.Identity());
        joint = { node, rotation, restPosition: node.position.clone(), restRotation: rotation.clone(), tracks: {} };
        joints.set(node, joint);
      }
      const track = (joint.tracks[clip] ??= {});
      track[animation.targetProperty as keyof Track] = animation;
    }
  }

  const blend = (clip: Clip, progress: number, weight: number) => {
    const { from, to } = ranges[clip];
    const frame = from + (to - from) * progress;
    for (const { node, rotation, restPosition, restRotation, tracks } of joints.values()) {
      const track = tracks[clip];
      const position: Vector3 = track?.position?.evaluate(frame) ?? restPosition;
      const turn: Quaternion = track?.rotationQuaternion?.evaluate(frame) ?? restRotation;
      Vector3.LerpToRef(node.position, position, weight, node.position);
      Quaternion.SlerpToRef(rotation, turn, weight, rotation);
    }
  };

  // Dans ce squelette, les pieds ne sont pas des enfants des jambes mais des voisins de `Body`.
  // Chaque animation les place au bon endroit, mais un mélange de deux animations les en écarte.
  const legs = ['L', 'R'].map((side) => ({
    foot: findNode(root, `Foot.${side}`),
    ankle: findNode(root, `LowerLeg.${side}_end`),
    chain: [`LowerLeg.${side}`, `UpperLeg.${side}`, 'Body'].map((name) => findNode(root, name)),
  }));
  const local = new Matrix();
  const settle = () => {
    for (const { foot, ankle, chain } of legs) {
      foot.position.copyFrom(ankle.position);
      for (const { scaling, rotationQuaternion, position } of chain) {
        Matrix.ComposeToRef(scaling, rotationQuaternion!, position, local);
        Vector3.TransformCoordinatesToRef(foot.position, local, foot.position);
      }
    }
  };
  return { blend, settle, set: (clip, progress) => blend(clip, progress, 1) };
}

function findNode(root: TransformNode, name: string): TransformNode {
  const [node] = root.getChildTransformNodes(false, (candidate) => candidate.name === name);
  if (!node) throw new Error(`Articulation absente : ${name}`);
  return node;
}
