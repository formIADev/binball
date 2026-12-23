import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { afterAll, describe, expect, it } from 'vitest';
import { createSprings } from './springs';

const engine = new NullEngine();
afterAll(() => engine.dispose());

const FRAME = 1 / 60;

/** Un corps réduit à ses articulations utiles, avec une queue de cheval de deux os et un bas de chemise. */
function character() {
  const scene = new Scene(engine);
  const joint = (name: string, parent: TransformNode | null, x: number, y: number, z: number) => {
    const node = new TransformNode(name, scene);
    node.parent = parent;
    node.position.set(x, y, z);
    node.rotationQuaternion = Quaternion.Identity();
    return node;
  };
  const root = joint('player', null, 0, 0, 0);
  // Le chargeur glTF retourne un axe : tout doit marcher dans un repère en miroir.
  const mirror = joint('__root__', root, 0, 0, 0);
  mirror.scaling.z = -1;
  const body = joint('Body', mirror, 0, 0.9, 0);
  const chest = joint('Chest', body, 0, 0.4, 0);
  const neck = joint('Neck', chest, 0, 0.2, 0);
  const head = joint('Head', neck, 0, 0.08, 0);
  for (const [side, x] of [['L', 0.09], ['R', -0.09]] as const) {
    const thigh = joint(`UpperLeg.${side}`, body, x, 0, 0);
    joint(`LowerLeg.${side}`, thigh, 0, -0.4, 0);
  }
  const lock = joint('Hair.Back.0', head, 0, 0, -0.14);
  const second = joint('Hair.Back.1', lock, 0, -0.08, -0.02);
  const hairTip = joint('Hair.Back.end', second, 0, -0.1, 0);
  const cloth = joint('Hem.0.0', body, 0, 0.12, 0.13);
  const hemTip = joint('Hem.0.end', cloth, 0, -0.17, 0.01);

  const at = (node: TransformNode) => {
    const line: TransformNode[] = [];
    for (let up: TransformNode | null = node; up; up = up.parent as TransformNode | null) line.unshift(up);
    for (const up of line) up.computeWorldMatrix(true);
    return node.getAbsolutePosition().clone();
  };
  const springs = createSprings(root);
  /** Fait avancer le personnage à `speed` mètres par seconde. */
  const run = (seconds: number, speed = 0) => {
    for (let t = 0; t < seconds; t += FRAME) {
      root.position.x += speed * FRAME;
      springs.update(FRAME);
    }
  };
  /** Écart de la pointe à sa place au repos, le long du déplacement. */
  const start = { hair: at(hairTip), hem: at(hemTip) };
  const lag = (part: 'hair' | 'hem') => at(part === 'hair' ? hairTip : hemTip).x - root.position.x - start[part].x;
  return { root, head, thigh: root.getChildTransformNodes(false, (n) => n.name === 'UpperLeg.L')[0] as TransformNode, hairTip, hemTip, second, springs, at, run, lag, start };
}

describe('cheveux et vêtements souples', () => {
  it('ne bougent pas quand personne ne bouge', () => {
    const { run, at, hairTip, hemTip, start } = character();
    run(2);
    expect(Vector3.Distance(at(hairTip), start.hair)).toBeLessThan(1e-4);
    expect(Vector3.Distance(at(hemTip), start.hem)).toBeLessThan(1e-4);
  });

  it('traînent derrière un joueur qui court, puis reviennent en place', () => {
    const { run, lag } = character();
    run(1, 3);
    expect(lag('hair')).toBeLessThan(-0.05);
    expect(lag('hem')).toBeLessThan(-0.02);
    run(0.12);
    // L'arrêt les projette en avant.
    expect(lag('hair')).toBeGreaterThan(-0.05);
    run(3);
    expect(Math.abs(lag('hair'))).toBeLessThan(2e-3);
    expect(Math.abs(lag('hem'))).toBeLessThan(2e-3);
  });

  it('gardent leur longueur', () => {
    const { run, at, hairTip, second } = character();
    for (const speed of [4, -6, 2]) {
      run(0.2, speed);
      expect(Vector3.Distance(at(hairTip), at(second))).toBeCloseTo(0.1, 4);
    }
  });

  it('ne fouettent pas après un changement de place', () => {
    const { root, springs, lag } = character();
    springs.update(FRAME);
    root.position.x += 4;
    springs.update(FRAME);
    expect(Math.abs(lag('hair'))).toBeLessThan(1e-4);
    springs.settle();
    root.position.x += 0.2;
    springs.update(FRAME);
    expect(Math.abs(lag('hair'))).toBeLessThan(1e-4);
  });

  it('restent stables à trois images par seconde comme à 144', () => {
    for (const frame of [1 / 3, 1 / 10, 1 / 144]) {
      const { root, springs, lag } = character();
      for (let t = 0; t < 2; t += frame) {
        root.position.x += 3 * frame;
        springs.update(frame);
      }
      expect(Math.abs(lag('hair'))).toBeLessThan(0.2);
    }
  });

  it('les cheveux pendent quand la tête penche', () => {
    const { head, run, at, hairTip } = character();
    const upright = Vector3.Distance(at(hairTip), at(head));
    head.rotationQuaternion = Quaternion.RotationAxis(Vector3.Forward(), 0.8);
    const stiff = at(hairTip);
    run(3);
    expect(at(hairTip).y).toBeLessThan(stiff.y - 0.005);
    expect(Vector3.Distance(at(hairTip), at(head))).toBeLessThan(upright + 0.02);
  });

  it('la cuisse levée repousse le bas de la chemise', () => {
    const { thigh, run, at, hemTip, start } = character();
    for (let i = 0; i <= 30; i++) {
      thigh.rotationQuaternion = Quaternion.RotationAxis(Vector3.Right(), (-i / 30) * 1.3);
      run(FRAME);
    }
    expect(Vector3.Distance(at(hemTip), start.hem)).toBeGreaterThan(0.01);
  });
});
