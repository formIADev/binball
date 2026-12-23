import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';

/** Os souples d'un personnage : ses mèches de cheveux et le bas de son vêtement. */
export interface Springs {
  /** À appeler une fois la pose terminée. */
  update(seconds: number): void;
  /** Remet tout au repos : le personnage vient d'apparaître ou a changé de place. */
  settle(): void;
}

/** Comportement d'une matière. */
interface Feel {
  /** Rappel vers la forme de repos, en 1/s². */
  stiffness: number;
  /** Freinage par l'air, en 1/s : c'est lui qui fait traîner les cheveux derrière un joueur qui court. */
  drag: number;
  /** Angle maximal par rapport au repos, en radians. */
  limit: number;
}

const HAIR: Feel = { stiffness: 85, drag: 4.5, limit: 1.1 };
const HEM: Feel = { stiffness: 240, drag: 7, limit: 1 };
/** Le tissu repose déjà sur le corps : il n'y entre pas de plus que cela, en mètres. */
const HEM_SLACK = 0.008;

const GRAVITY = 9.81;
/** Durée maximale d'un pas de calcul : au-delà, le mouvement deviendrait nerveux ou instable. */
const MAX_STEP = 1 / 90;
/** Plus vite que cela, le personnage n'a pas couru : il a été déplacé. */
const TELEPORT_SPEED = 14;
const TELEPORT_DISTANCE = 0.35;

/** Volumes du corps que les os souples contournent : d'une articulation à l'autre, et leur rayon. */
const BODY_VOLUMES = {
  Hair: [['Chest', 'Neck', 0.13]],
  Hem: [['UpperLeg.L', 'LowerLeg.L', 0.11], ['UpperLeg.R', 'LowerLeg.R', 0.11]],
} as const;

interface Volume {
  from: TransformNode;
  to: TransformNode;
  /** Jamais plus que l'écart au repos, pour ne rien pousser quand personne ne bouge. */
  radius: number;
}

interface Spring {
  node: TransformNode;
  parent: TransformNode;
  feel: Feel;
  restRotation: Quaternion;
  /** De l'articulation à la pointe au repos, dans le repère du parent. */
  reach: Vector3;
  /** Le bas au repos, dans le même repère. */
  down: Vector3;
  /** Pour un vêtement : la direction qui s'éloigne du corps, dans le même repère. */
  outward: Vector3 | null;
  volumes: Volume[];
  /** Position de la pointe et sa vitesse, dans le repère du monde. */
  tip: Vector3;
  velocity: Vector3;
  /** L'attache et la place de repos de la pointe à l'image précédente. */
  lastAnchor: Vector3;
  lastRest: Vector3;
}

const lineage = (node: TransformNode): TransformNode[] => {
  const nodes: TransformNode[] = [];
  for (let at: TransformNode | null = node; at; at = at.parent as TransformNode | null) nodes.unshift(at);
  return nodes;
};

/** Le point du segment le plus proche de `point`. */
function nearest(from: Vector3, to: Vector3, point: Vector3): Vector3 {
  const along = to.subtract(from);
  const t = Vector3.Dot(point.subtract(from), along) / (along.lengthSquared() || 1);
  return from.add(along.scaleInPlace(Math.min(1, Math.max(0, t))));
}

/** Ramène `direction` à moins de `limit` radians de `rest`. Les deux sont unitaires. */
function within(limit: number, rest: Vector3, direction: Vector3): Vector3 {
  const cos = Vector3.Dot(rest, direction);
  if (cos >= Math.cos(limit)) return direction;
  const aside = direction.subtract(rest.scale(cos));
  if (aside.lengthSquared() < 1e-8) return rest.clone();
  return rest.scale(Math.cos(limit)).addInPlace(aside.normalize().scaleInPlace(Math.sin(limit)));
}

/**
 * Anime les articulations nommées `Hair.*` et `Hem.*`, placées par `tools/characters.py`.
 * À créer avant toute animation : la pose de départ sert de repos.
 */
export function createSprings(root: TransformNode): Springs {
  const nodes = root.getChildTransformNodes(false) as TransformNode[];
  const named = new Map(nodes.map((node) => [node.name, node]));
  for (const node of nodes) node.computeWorldMatrix(true);

  const springs: Spring[] = [];
  for (const node of nodes) {
    const kind = /^(Hair|Hem)\..*\d$/.exec(node.name)?.[1] as 'Hair' | 'Hem' | undefined;
    if (!kind) continue;
    const end = node.getChildTransformNodes(true)[0];
    if (!end) throw new Error(`Os souple sans pointe : ${node.name}`);
    const parent = node.parent as TransformNode;
    const restRotation = node.rotationQuaternion?.clone() ?? Quaternion.Identity();
    const toParent = Matrix.Invert(parent.getWorldMatrix());
    const tip = end.getAbsolutePosition().clone();
    const down = Vector3.TransformNormal(Vector3.Down(), toParent);
    let outward: Vector3 | null = null;
    if (kind === 'Hem') {
      const fromAxis = Vector3.TransformCoordinates(tip, toParent);
      outward = fromAxis.subtract(down.scale(Vector3.Dot(fromAxis, down))).normalize();
    }
    const volumes = BODY_VOLUMES[kind].map(([a, b, radius]): Volume => {
      const [from, to] = [named.get(a), named.get(b)];
      if (!from || !to) throw new Error(`Articulation absente : ${a} ou ${b}`);
      const gap = Vector3.Distance(tip, nearest(from.getAbsolutePosition(), to.getAbsolutePosition(), tip));
      return { from, to, radius: Math.min(radius, gap) };
    });
    springs.push({
      node,
      parent,
      feel: kind === 'Hair' ? HAIR : HEM,
      restRotation,
      reach: end.position.applyRotationQuaternion(restRotation),
      down,
      outward,
      volumes,
      tip,
      velocity: Vector3.Zero(),
      lastAnchor: node.getAbsolutePosition().clone(),
      lastRest: tip.clone(),
    });
  }

  // Tout ce dont la place dans le monde compte, parents d'abord. Les os souples sont mis à jour un par un.
  const moving = new Set(springs.map(({ node }) => node));
  const needed = new Set<TransformNode>();
  for (const { parent, volumes } of springs) {
    for (const node of [parent, ...volumes.flatMap(({ from, to }) => [from, to])]) {
      if (!moving.has(node)) for (const ancestor of lineage(node)) needed.add(ancestor);
    }
  }
  let awake = false;

  const move = (spring: Spring, seconds: number) => {
    const { node, parent, feel, reach, outward, volumes, tip, velocity } = spring;
    const world = parent.getWorldMatrix();
    const newAnchor = Vector3.TransformCoordinates(node.position, world);
    const newRest = Vector3.TransformCoordinates(node.position.add(reach), world);
    const { lastAnchor, lastRest } = spring;
    if (!awake || Vector3.Distance(newAnchor, lastAnchor) > Math.max(TELEPORT_DISTANCE, TELEPORT_SPEED * seconds)) {
      lastAnchor.copyFrom(newAnchor);
      lastRest.copyFrom(newRest);
      tip.copyFrom(newRest);
      velocity.setAll(0);
    }
    const length = Vector3.Distance(newRest, newAnchor);
    // Au repos, la forme tient déjà compte de la pesanteur : seul l'écart à cette posture compte.
    const pull = Vector3.Down().subtractInPlace(Vector3.TransformNormal(spring.down, world)).scaleInPlace(GRAVITY);
    const away = outward && Vector3.TransformNormal(outward, world).normalize();
    /** Garde la pointe au bout de l'os. */
    const hold = (anchor: Vector3, rest: Vector3) => {
      const direction = within(feel.limit, rest.subtract(anchor).normalize(), tip.subtract(anchor).normalize());
      tip.copyFrom(direction.scaleInPlace(length).addInPlace(anchor));
    };

    const steps = Math.ceil(seconds / MAX_STEP);
    const step = seconds / (steps || 1);
    const slow = Math.exp(-feel.drag * step);
    for (let i = 0; i < steps; i++) {
      // L'attache avance un peu à chaque pas : la déplacer d'un coup donnerait un à-coup à la pointe.
      const anchor = Vector3.Lerp(lastAnchor, newAnchor, (i + 1) / steps);
      const rest = Vector3.Lerp(lastRest, newRest, (i + 1) / steps);
      const before = tip.clone();
      velocity.addInPlace(rest.subtract(tip).scaleInPlace(feel.stiffness * step)).addInPlace(pull.scale(step)).scaleInPlace(slow);
      tip.addInPlace(velocity.scale(step));
      hold(anchor, rest);
      for (const { from, to, radius } of volumes) {
        const core = nearest(from.getAbsolutePosition(), to.getAbsolutePosition(), tip);
        const gap = tip.subtract(core);
        const distance = gap.length();
        if (distance < radius && distance > 1e-5) tip.addInPlace(gap.scaleInPlace(radius / distance - 1));
      }
      if (away) {
        const inside = -HEM_SLACK - Vector3.Dot(tip.subtract(rest), away);
        if (inside > 0) tip.addInPlace(away.scale(inside));
      }
      hold(anchor, rest);
      tip.subtractToRef(before, velocity);
      velocity.scaleInPlace(1 / step);
    }
    // En pause, le corps peut encore tourner d'un rien : la pointe reste au bout de son os.
    if (!steps) hold(newAnchor, newRest);
    lastAnchor.copyFrom(newAnchor);
    lastRest.copyFrom(newRest);

    const wanted = Vector3.TransformCoordinates(tip, Matrix.Invert(world)).subtractInPlace(node.position).normalize();
    const turn = Quaternion.FromUnitVectorsToRef(reach.normalizeToNew(), wanted, new Quaternion());
    node.rotationQuaternion = turn.multiplyInPlace(spring.restRotation).normalize();
    node.computeWorldMatrix(true);
  };

  return {
    update(seconds) {
      if (springs.length === 0) return;
      for (const node of needed) node.computeWorldMatrix(true);
      for (const spring of springs) move(spring, seconds);
      awake = true;
    },
    settle() {
      awake = false;
    },
  };
}
