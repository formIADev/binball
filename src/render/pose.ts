import type { Animation } from '@babylonjs/core/Animations/animation';
import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';

/** Animations présentes dans chaque fichier de personnages. */
const CLIPS = ['idle', 'kick', 'runForward', 'runBack', 'runLeft', 'runRight', 'cheer'] as const;
export type Clip = (typeof CLIPS)[number];

/** Les noms des animations dans le fichier, quand ils diffèrent. */
export type ClipNames = Partial<Record<Clip, string>>;

/** `progress` va de 0 (début de l'animation) à 1 (fin), quelle que soit sa durée. */
export interface Poser {
  /** Remplace la pose courante. */
  set(clip: Clip, progress: number): void;
  /** Fond l'animation dans la pose courante, à hauteur de `weight` (0 à 1). */
  blend(clip: Clip, progress: number, weight: number): void;
  /** Position actuelle d'une jambe, dans le repère du monde. */
  leg(side: Side): Leg;
  /**
   * Plie une jambe pour amener la cheville en `ankle`, ou au plus près si c'est trop loin.
   * `knee` est la direction vers laquelle pointe le genou. Les deux sont dans le repère du monde.
   * Le pied garde son orientation, à plat au sol, sauf si `loose` : il tourne alors avec le tibia.
   */
  bendLeg(side: Side, ankle: Vector3, knee: Vector3, loose?: boolean): void;
  /** Oriente un bras, à hauteur de `weight` (0 à 1). À appeler une fois le buste incliné. */
  pointArm(side: Side, arm: ArmPose, weight: number): void;
  /** Position actuelle de la base du crâne, dans le repère du monde. */
  head(): Vector3;
  /** À appeler en dernier, pour remettre les pieds au bout des jambes. */
  settle(): void;
}

export type Side = 'L' | 'R';

/** Directions du bras et de l'avant-bras, dans le repère du monde. */
export interface ArmPose {
  upper: Vector3;
  lower: Vector3;
}

export interface Leg {
  hip: Vector3;
  knee: Vector3;
  ankle: Vector3;
  /** Longueurs de la cuisse et du tibia. */
  thigh: number;
  shin: number;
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
  /** Taille du squelette par rapport à celui des animations. */
  scale: number;
}

/**
 * Lit les animations image par image au lieu de laisser Babylon les jouer : elles
 * suivent ainsi l'état du jeu et le ralenti, sans horloge à resynchroniser.
 * Les animations peuvent venir d'un autre squelette, aux articulations de mêmes noms.
 */
export function createPoser(root: TransformNode, groups: readonly AnimationGroup[], names: ClipNames = {}): Poser {
  const joints = new Map<string, Joint>();
  const ranges = {} as Record<Clip, { from: number; to: number }>;

  for (const clip of CLIPS) {
    const group = groups.find((candidate) => candidate.name === (names[clip] ?? clip));
    if (!group) throw new Error(`Animation absente : ${clip}`);
    ranges[clip] = { from: group.from, to: group.to };
    for (const { target, animation } of group.targetedAnimations) {
      const source = target as TransformNode;
      let joint = joints.get(source.name);
      if (!joint) {
        const node = findNode(root, source.name);
        const rotation = (node.rotationQuaternion ??= Quaternion.Identity());
        const scale = node === source ? 1 : node.position.length() / (source.position.length() || 1);
        joint = { node, rotation, restPosition: node.position.clone(), restRotation: rotation.clone(), tracks: {}, scale };
        joints.set(source.name, joint);
      }
      const track = (joint.tracks[clip] ??= {});
      track[animation.targetProperty as keyof Track] = animation;
    }
  }

  const blend = (clip: Clip, progress: number, weight: number) => {
    const { from, to } = ranges[clip];
    const frame = from + (to - from) * progress;
    for (const { node, rotation, restPosition, restRotation, tracks, scale } of joints.values()) {
      const track = tracks[clip];
      const moved: Vector3 | undefined = track?.position?.evaluate(frame);
      const position = moved?.scale(scale) ?? restPosition;
      const turn: Quaternion = track?.rotationQuaternion?.evaluate(frame) ?? restRotation;
      Vector3.LerpToRef(node.position, position, weight, node.position);
      Quaternion.SlerpToRef(rotation, turn, weight, rotation);
    }
  };

  // Dans ce squelette, les pieds ne sont pas des enfants des jambes mais des voisins de `Body`.
  // Chaque animation les place au bon endroit, mais un mélange de deux animations les en écarte.
  const pelvis = findNode(root, 'Body');
  const skull = findNode(root, 'Head');
  const bones = (side: Side) => ({
    foot: findNode(root, `Foot.${side}`),
    end: findNode(root, `LowerLeg.${side}_end`),
    shin: findNode(root, `LowerLeg.${side}`),
    thigh: findNode(root, `UpperLeg.${side}`),
  });
  const legs = { L: bones('L'), R: bones('R') };
  const armBones = (side: Side) => ({
    upper: findNode(root, `UpperArm.${side}`),
    lower: findNode(root, `LowerArm.${side}`),
    wrist: findNode(root, `Wrist.${side}`),
  });
  const arms = { L: armBones('L'), R: armBones('R') };
  const matrixOf = ({ scaling, rotationQuaternion, position }: TransformNode) =>
    Matrix.Compose(scaling, rotationQuaternion!, position);
  /** Articulations d'une jambe dans le repère du squelette, celui des pieds et du bassin. */
  const jointsOf = ({ thigh, shin, end }: (typeof legs)[Side]) => {
    const body = matrixOf(pelvis);
    const upper = matrixOf(thigh).multiply(body);
    const lower = matrixOf(shin).multiply(upper);
    return {
      hip: Vector3.TransformCoordinates(thigh.position, body),
      knee: Vector3.TransformCoordinates(shin.position, upper),
      ankle: Vector3.TransformCoordinates(end.position, lower),
    };
  };

  /** Passage d'une articulation au monde, recalculé car le joueur vient peut-être d'être déplacé. */
  const toWorld = (joint: TransformNode) => {
    const lineage: TransformNode[] = [];
    for (let node: TransformNode | null = joint; node; node = node.parent as TransformNode | null) lineage.unshift(node);
    for (const node of lineage) node.computeWorldMatrix(true);
    return joint.getWorldMatrix();
  };
  const skeletonToWorld = () => toWorld(pelvis.parent as TransformNode);

  /** Tourne une articulation pour que l'os orienté selon `from` le soit selon `to`. */
  const turn = (node: TransformNode, parent: Quaternion, from: Vector3, to: Vector3) => {
    const delta = Quaternion.FromUnitVectorsToRef(from.normalize(), to.normalize(), new Quaternion());
    const rotation = node.rotationQuaternion!;
    rotation.copyFrom(Quaternion.Inverse(parent).multiply(delta).multiply(parent).multiply(rotation)).normalize();
  };

  /** Oriente l'os qui va de `node` à `child` selon `direction`, donnée dans le repère du squelette. */
  const point = (node: TransformNode, child: TransformNode, direction: Vector3, weight: number) => {
    let parent = Quaternion.Identity();
    for (let bone = node.parent as TransformNode; ; bone = bone.parent as TransformNode) {
      parent = bone.rotationQuaternion!.multiply(parent);
      if (bone === pelvis) break;
    }
    const rotation = node.rotationQuaternion!;
    const before = rotation.clone();
    const from = child.position.applyRotationQuaternion(parent.multiply(rotation));
    turn(node, parent, from, direction);
    Quaternion.SlerpToRef(before, rotation, weight, rotation);
  };

  return {
    blend,
    set: (clip, progress) => blend(clip, progress, 1),
    leg(side) {
      const world = skeletonToWorld();
      const joints = jointsOf(legs[side]);
      const [hip, knee, ankle] = [joints.hip, joints.knee, joints.ankle].map((point) =>
        Vector3.TransformCoordinates(point, world),
      ) as [Vector3, Vector3, Vector3];
      return { hip, knee, ankle, thigh: Vector3.Distance(hip, knee), shin: Vector3.Distance(knee, ankle) };
    },
    pointArm(side, arm, weight) {
      const { upper, lower, wrist } = arms[side];
      const toSkeleton = Matrix.Invert(skeletonToWorld());
      point(upper, lower, Vector3.TransformNormal(arm.upper, toSkeleton), weight);
      point(lower, wrist, Vector3.TransformNormal(arm.lower, toSkeleton), weight);
    },
    head: () => toWorld(skull).getTranslation(),
    bendLeg(side, ankle, knee, loose = false) {
      const leg = legs[side];
      const toSkeleton = Matrix.Invert(skeletonToWorld());
      const now = jointsOf(leg);
      const upper = Vector3.Distance(now.hip, now.knee);
      const lower = Vector3.Distance(now.knee, now.ankle);

      // Triangle hanche, genou, cheville : ses trois côtés sont connus, `knee` choisit son plan.
      const axis = Vector3.TransformCoordinates(ankle, toSkeleton).subtract(now.hip);
      const reach = Math.min((upper + lower) * 0.999, Math.max(Math.abs(upper - lower) * 1.001, axis.length()));
      axis.normalize();
      const pole = Vector3.TransformNormal(knee, toSkeleton);
      const bend = pole.subtract(axis.scale(Vector3.Dot(pole, axis))).normalize();
      const along = (upper * upper + reach * reach - lower * lower) / (2 * reach);
      const aside = Math.sqrt(Math.max(0, upper * upper - along * along));
      const newKnee = axis.scale(along).addInPlace(bend.scale(aside));
      const newShin = axis.scale(reach).subtractInPlace(newKnee);

      const body = pelvis.rotationQuaternion!;
      const shinTurn = () => body.multiply(leg.thigh.rotationQuaternion!).multiply(leg.shin.rotationQuaternion!);
      const before = shinTurn();
      turn(leg.thigh, body, now.knee.subtract(now.hip), newKnee);
      const turned = jointsOf(leg);
      turn(leg.shin, body.multiply(leg.thigh.rotationQuaternion!), turned.ankle.subtract(turned.knee), newShin);
      if (!loose) return;
      const foot = leg.foot.rotationQuaternion!;
      foot.copyFrom(shinTurn().multiply(Quaternion.Inverse(before)).multiply(foot)).normalize();
    },
    settle() {
      for (const leg of [legs.L, legs.R]) leg.foot.position.copyFrom(jointsOf(leg).ankle);
    },
  };
}

function findNode(root: TransformNode, name: string): TransformNode {
  const [node] = root.getChildTransformNodes(false, (candidate) => candidate.name === name);
  if (!node) throw new Error(`Articulation absente : ${name}`);
  return node;
}
