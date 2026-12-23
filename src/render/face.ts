import type { MorphTarget } from '@babylonjs/core/Morph/morphTarget';
import '@babylonjs/core/Morph/morphTargetManager';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';

/** Les déformations ajoutées aux modèles par `tools/faces.py`. */
const SHAPES = ['blink', 'joy', 'dismay'] as const;
type Shape = (typeof SHAPES)[number];

export interface Expression {
  /** Ce qu'il regarde, dans le repère du monde. */
  target: Vector3;
  /** De 0 à 1. */
  joy: number;
  dismay: number;
}

export interface Face {
  /** À appeler une fois la tête en place. */
  update(expression: Expression, seconds: number): void;
}

/** Jusqu'où les yeux tournent, en radians. */
const MAX_YAW = 0.5;
const MAX_PITCH = 0.26;
/** Regard baissé, les paupières descendent d'autant : sinon, il a l'air effrayé. */
const LID_DROP = 0.42;
/** Les yeux sautent d'un point à l'autre bien plus vite que la tête. */
const GAZE_RATE = 22;
const MOOD_RATE = 9;
/** Une bouche tout à fait neutre a l'air fâchée. */
const REST_SMILE = 0.18;
const BLINK_SECONDS = 0.19;
/** Entre deux clignements, au plus court et en plus au hasard. */
const BLINK_EVERY = { least: 1.6, spread: 3.6 };

const within = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));
const approach = (value: number, goal: number, rate: number, seconds: number) => value + (goal - value) * (1 - Math.exp(-rate * seconds));

/** Anime le visage d'un avatar, ou renvoie null si le modèle n'a pas de visage mobile. */
export function createFace(body: TransformNode): Face | null {
  const nodes = body.getChildTransformNodes(false);
  const eyes = nodes
    .filter((node) => node.name === 'Eye.L' || node.name === 'Eye.R')
    .map((node) => ({ node, rest: node.rotationQuaternion!.clone() }));
  const shapes = {} as Record<Shape, MorphTarget[]>;
  for (const shape of SHAPES) {
    shapes[shape] = body.getChildMeshes().flatMap(({ morphTargetManager: manager }) =>
      (manager ? Array.from({ length: manager.numTargets }, (_, i) => manager.getTarget(i)) : []).filter((target) => target.name === shape));
  }
  if (eyes.length < 2 || SHAPES.some((shape) => shapes[shape].length === 0)) return null;

  const set = (shape: Shape, influence: number) => {
    for (const target of shapes[shape]) target.influence = influence;
  };
  let yaw = 0;
  let pitch = 0;
  let joy = REST_SMILE;
  let dismay = 0;
  let nextBlink = BLINK_EVERY.spread * Math.random();
  const inverse = new Matrix();
  const local = new Matrix();

  return {
    update(expression, seconds) {
      const eye = eyes[0]!;
      // La cible, dans des axes où l'œil au repos regarde vers +z.
      Matrix.ComposeToRef(Vector3.OneReadOnly, eye.rest, eye.node.position, local);
      local.multiplyToRef((eye.node.parent as TransformNode).computeWorldMatrix(true), local);
      local.invertToRef(inverse);
      const { x, y, z } = Vector3.TransformCoordinates(expression.target, inverse);
      yaw = approach(yaw, within(Math.atan2(x, z), MAX_YAW), GAZE_RATE, seconds);
      pitch = approach(pitch, within(Math.atan2(-y, Math.hypot(x, z)), MAX_PITCH), GAZE_RATE, seconds);
      const turn = Quaternion.RotationYawPitchRoll(yaw, pitch, 0);
      for (const { node, rest } of eyes) rest.multiplyToRef(turn, node.rotationQuaternion!);

      joy = approach(joy, Math.max(expression.joy, REST_SMILE * (1 - expression.dismay)), MOOD_RATE, seconds);
      dismay = approach(dismay, expression.dismay, MOOD_RATE, seconds);
      set('joy', joy);
      set('dismay', dismay);

      nextBlink -= seconds;
      if (nextBlink < -BLINK_SECONDS) nextBlink = BLINK_EVERY.least + BLINK_EVERY.spread * Math.random();
      const lid = LID_DROP * Math.max(0, pitch / MAX_PITCH);
      set('blink', nextBlink < 0 ? Math.max(lid, Math.sin((Math.PI * -nextBlink) / BLINK_SECONDS) ** 0.6) : lid);
    },
  };
}
