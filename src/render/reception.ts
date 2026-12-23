import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Scene } from '@babylonjs/core/scene';
import { ROOM } from '../sim/config';
import { chair, poster, succulent, type Materials } from './furniture';
import { light, surface } from './palette';
import type { Stage } from './scene';
import { createKit, type Kit } from './shapes';
import { carpet, painted, relief, speckle, tile } from './textures';

/** Sol et murs prolongés vers la caméra, comme au bureau. */
const FRONT_OVERHANG = 5;
/** Plus haut que ce que voit la caméra. */
const WALL_HEIGHT = 8;
/** Renfoncement du couloir, dans le mur du fond. */
const HALL = { left: -1.9, right: 0.1, top: 2.2, depth: 0.7 } as const;
const CARPET_METERS = 2;
/** Cercle de ruban adhésif : il joue le rôle du tapis du bureau. */
const TAPE_RADIUS = 2.4;

const WHITE = '#e3e3e1';
const GREY = '#a3a5a8';
const BLACK = '#1d1e22';
const OAK = '#c98a45';

/**
 * L'accueil d'une entreprise, en plein jour : comptoir à lattes éclairé par-dessous, moquette
 * grise et néons. Le mobilier reste hors de portée des receveurs, de 3 à 7 joueurs.
 */
export function buildReception({ scene, shadows }: Stage, m: Materials): void {
  const { halfX, halfZ } = ROOM;
  const { kit, finish } = createKit(scene);
  const glow = {
    strip: light(scene, '#f4f8ff', 3.2),
    warm: light(scene, '#ffb45e', 2.4),
    exit: light(scene, '#35e08a', 1.6),
  };

  // À part : ces surfaces ne portent pas d'ombre, qui rayerait les murs juste dessous.
  const paint = surface(scene, '#ffffff', { roughness: 0.9 });
  paint.name = 'paint';

  buildShell(kit, m, glow, paint);
  counter(kit.at([-halfX, 0, 0]), m, glow);

  // Mur du fond, du couloir vers la droite
  cabinet(kit.at([1.25, 0, halfZ - 0.3]), m);
  pedalBin(kit.at([2.35, 0, halfZ - 0.3]), m);
  coatStand(kit.at([2.95, 0, halfZ - 0.42]), m);
  sofa(kit.at([4.35, 0, halfZ - 0.45]), m);

  // Mur de droite
  table(kit.at([halfX - 0.55, 0, 2.75]), m);
  chair(kit.at([halfX - 1.05, 0, 3.75], [0, 2.7, 0]), m, '#d5d8dc');
  const rightWall = kit.at([halfX, 0, 0], [0, Math.PI / 2, 0]);
  extinguisher(rightWall.at([-1.15, 0, 0]), m);
  poster(rightWall.at([0.35, 1.85, -0.02]), m, 1, 1.05);

  const lights = Object.values(glow);
  for (const mesh of finish()) {
    if (mesh.material !== paint && !lights.includes(mesh.material as (typeof lights)[number])) shadows.addShadowCaster(mesh);
  }
  buildFloor(scene);
}

type Lights = Record<'strip' | 'warm' | 'exit', ReturnType<typeof light>>;

function buildShell(kit: Kit, m: Materials, glow: Lights, paint: PBRMaterial): void {
  const { halfX, halfZ } = ROOM;
  const thick = 0.3;
  const depth = 2 * halfZ + FRONT_OVERHANG;
  const wall = (x0: number, x1: number, y0: number, y1: number, z: number = halfZ, hex: string = WHITE) =>
    kit.box(paint, hex, [x1 - x0, y1 - y0, thick], [(x0 + x1) / 2, (y0 + y1) / 2, z + thick / 2], 0.002);
  wall(-halfX - thick, HALL.left, 0, WALL_HEIGHT);
  wall(HALL.right, halfX + thick, 0, WALL_HEIGHT);
  wall(HALL.left, HALL.right, HALL.top, WALL_HEIGHT);
  for (const side of [-1, 1]) {
    kit.box(paint, WHITE, [thick, WALL_HEIGHT, depth], [side * (halfX + thick / 2), WALL_HEIGHT / 2, -FRONT_OVERHANG / 2], 0.002);
    kit.box(m.satin, '#f1f1ef', [0.024, 0.09, depth], [side * (halfX - 0.012), 0.045, -FRONT_OVERHANG / 2], 0.006);
  }
  for (const [x0, x1] of [[-halfX, HALL.left], [HALL.right, halfX]] as const) {
    kit.box(m.satin, '#f1f1ef', [x1 - x0, 0.09, 0.024], [(x0 + x1) / 2, 0.045, halfZ - 0.012], 0.006);
  }

  // Couloir : la porte du fond, et une pièce allumée sur le côté
  const back = halfZ + HALL.depth;
  const middle = (HALL.left + HALL.right) / 2;
  wall(HALL.left - thick, HALL.right + thick, 0, HALL.top + thick, back, '#a9aaad');
  // Un peu en retrait de la face du mur : sur le même plan, les deux scintilleraient.
  for (const [x, hex] of [[HALL.left - thick / 2, '#8f9094'], [HALL.right + thick / 2, '#b9babd']] as const) {
    kit.box(paint, hex, [thick, HALL.top, HALL.depth - 0.02], [x, HALL.top / 2, halfZ + HALL.depth / 2 + 0.01], 0.002);
  }
  const door = kit.at([middle + 0.3, 0, back]);
  door.box(m.satin, '#c4c5c8', [1.02, 2.0, 0.03], [0, 1.0, -0.01], 0.006);
  door.box(m.satin, '#dcdcda', [0.9, 1.92, 0.04], [0, 0.96, -0.02], 0.006);
  door.box(m.metal, '#c9ccd2', [0.12, 0.02, 0.05], [-0.34, 1.02, -0.06], 0.008);
  door.box(m.metal, '#8d9097', [0.26, 0.06, 0.06], [0.22, 1.86, -0.06], 0.01);
  door.box(glow.warm, '#ffffff', [0.34, 1.9, 0.01], [-0.98, 0.95, -0.005], 0.002);
  door.box(m.satin, '#f1f1ef', [0.05, 1.96, 0.05], [-0.78, 0.98, -0.02], 0.006);
  kit.box(m.satin, '#f1f1ef', [0.34, 0.17, 0.05], [middle + 0.3, HALL.top - 0.12, halfZ - 0.03], 0.01);
  kit.box(glow.exit, '#ffffff', [0.29, 0.12, 0.01], [middle + 0.3, HALL.top - 0.12, halfZ - 0.058], 0.004);
  // Le bonhomme qui court vers la sortie, réduit à deux silhouettes claires.
  for (const x of [-0.05, 0.06]) kit.box(glow.strip, '#ffffff', [0.03, 0.07, 0.006], [middle + 0.3 + x, HALL.top - 0.12, halfZ - 0.064], 0.003, [0, 0, -0.35]);

  // Le plafond à lames et ses quatre néons redescendent au-dessus du couloir.
  const [from, to] = [HALL.left - 0.55, HALL.right + 0.55];
  const [low, high] = [HALL.top + 0.12, 4.6];
  kit.box(paint, '#6d6f74', [to - from, high - low, 0.05], [middle, (low + high) / 2, halfZ - 0.025], 0.004);
  const slats = 17;
  for (let i = 0; i < slats; i++) {
    const x = from + 0.06 + (i * (to - from - 0.12)) / (slats - 1);
    if (i % 4 === 2) kit.box(glow.strip, '#ffffff', [0.06, high - low, 0.03], [x, (low + high) / 2, halfZ - 0.13], 0.01);
    else kit.box(paint, '#a9abb0', [0.075, high - low, 0.1], [x, (low + high) / 2, halfZ - 0.09], 0.008);
  }

  // À droite, le bord du plafond noir à dalles
  kit.box(m.matte, '#26282d', [halfX - to, 1.8, 0.06], [(halfX + to) / 2, 3.8, halfZ - 0.03], 0.004);
  for (let x = to + 0.7; x < halfX; x += 0.7) kit.box(m.satin, '#55585f', [0.016, 1.8, 0.012], [x, 3.8, halfZ - 0.064], 0.002);

  // Gorge lumineuse, au premier plan à gauche
  kit.box(m.satin, '#f1f1ef', [0.16, 3.4, 0.34], [-halfX + 0.08, 1.7, -3.1], 0.01);
  kit.box(glow.strip, '#ffffff', [0.03, 3.4, 0.05], [-halfX + 0.05, 1.7, -2.9], 0.008);
}

/** Contre le mur de gauche : un bloc blanc à main courante, puis le comptoir à lattes. x part du mur, z suit la pièce. */
function counter(kit: Kit, m: Materials, glow: Lights): void {
  // Bloc blanc, peu profond : un joueur se tient juste devant.
  const block = { depth: 0.5, from: -2.3, to: 2.15, height: 0.98 };
  const center = (block.from + block.to) / 2;
  kit.box(m.satin, WHITE, [block.depth, block.height, block.to - block.from], [block.depth / 2, block.height / 2, center], 0.012);
  kit.tube(m.wood, OAK, [[block.depth + 0.05, 0.78, block.from + 0.1], [block.depth + 0.05, 0.78, block.to - 0.1]], 0.036);
  for (const z of [block.from + 0.4, center, block.to - 0.4]) kit.box(m.metal, '#b9bcc2', [0.06, 0.02, 0.03], [block.depth + 0.02, 0.77, z], 0.005);
  for (const z of [1.55, 1.78]) {
    const sign = kit.at([block.depth + 0.004, 0.5, z], [0, -Math.PI / 2, 0]);
    sign.box(m.satin, '#d3302b', [0.19, 0.25, 0.006], [0, 0, 0], 0.003);
    sign.box(m.satin, '#ffffff', [0.05, 0.12, 0.004], [-0.035, -0.02, -0.004], 0.002);
    sign.box(m.satin, '#ffffff', [0.045, 0.1, 0.004], [0.045, 0.01, -0.004], 0.002, [0, 0, 0.5]);
  }

  // Posés dessus
  biscuits(kit.at([0.25, block.height, 0.95], [0, -1.2, 0]), m);
  const screen = kit.at([0.24, block.height, -0.75], [0, -Math.PI / 2 - 0.25, 0]);
  screen.turned(m.satin, BLACK, [[0, 0], [0.12, 0], [0.12, 0.012], [0.02, 0.016], [0.018, 0.16], [0, 0.16]], [0, 0, 0.03]);
  screen.box(m.satin, BLACK, [0.62, 0.37, 0.026], [0, 0.32, 0], 0.01);
  screen.picture(m.screens, [0.595, 0.345], [0, 0.32, -0.0145], [0, 0.5, 0.5, 1]);
  kit.box(m.satin, '#f3f3f1', [0.17, 0.05, 0.34], [0.26, block.height + 0.026, 0.15], 0.022, [0, 0.3, 0]);
  kit.box(m.satin, '#2f6fd0', [0.06, 0.03, 0.14], [0.31, block.height + 0.026, 0.38], 0.012, [0, 0.3, 0]);

  // Comptoir : plateau blanc en débord, lattes de bois, lumière chaude entre les deux
  const desk = { depth: 0.98, from: 2.25, to: 4.75 };
  const length = desk.to - desk.from;
  const z = (desk.from + desk.to) / 2;
  kit.box(m.satin, '#efefed', [desk.depth, 0.3, length], [desk.depth / 2, 1.0, z], 0.012);
  kit.box(m.matte, '#6b4522', [desk.depth - 0.2, 0.85, length - 0.1], [(desk.depth - 0.2) / 2, 0.425, z], 0.004);
  kit.box(glow.warm, '#ffffff', [0.03, 0.022, length - 0.12], [desk.depth - 0.13, 0.838, z], 0.006);
  const tints = [OAK, '#b87838', '#d79c55', '#a96a30'] as const;
  const slats = Math.floor((length - 0.1) / 0.062);
  for (let i = 0; i < slats; i++) {
    const deep = 0.035 + 0.02 * ((i * 7) % 3);
    kit.box(m.wood, tints[(i * 5) % 4]!, [deep, 0.82, 0.042], [desk.depth - 0.2 + deep / 2, 0.42, desk.from + 0.09 + i * 0.062], 0.006);
  }
  // Le retour, face à la caméra
  for (let i = 0; i < 12; i++) {
    kit.box(m.wood, tints[(i * 3) % 4]!, [0.042, 0.82, 0.04], [0.06 + i * 0.062, 0.42, desk.from + 0.03], 0.006);
  }

  const top = 1.15;
  picture(kit.at([0.3, top, 3.95], [0, -1.05, 0]), m);
  spray(kit.at([0.66, top, 3.3], [0, 0.5, 0]), m);
  kit.box(m.satin, '#c9342e', [0.2, 0.07, 0.12], [0.62, top + 0.035, 2.95], 0.014, [0, 0.4, 0]);
  succulent(kit, m, 27, [0.5, top, 2.6], 1.7);

  // Placards gris au-dessus
  const doors = 3;
  const width = 0.8;
  for (let i = 0; i < doors; i++) {
    const at = 2.3 + width * (i + 0.5);
    kit.box(m.satin, GREY, [0.36, 1.05, width - 0.012], [0.18, 2.3, at], 0.008);
    kit.add(CreateIcoSphere('knob', { radius: 0.016, subdivisions: 2, flat: false }, kit.scene), m.metal, '#d8dade', [0.37, 1.95, at + (i % 2 ? -0.32 : 0.32)]);
  }
}

/** Boîte de biscuits ouverte, sans marque. */
function biscuits(kit: Kit, m: Materials): void {
  kit.box(m.satin, '#c8261f', [0.34, 0.32, 0.2], [0, 0.16, 0], 0.005);
  kit.box(m.satin, '#f4efe6', [0.345, 0.07, 0.205], [0, 0.285, 0], 0.005);
  kit.box(m.matte, '#f4efe6', [0.2, 0.035, 0.004], [0, 0.2, -0.102], 0.002);
  for (const [x, turn] of [[-0.05, 0.3], [0.06, -0.2]] as const) kit.box(m.matte, '#d99a4e', [0.085, 0.055, 0.008], [x, 0.1, -0.103], 0.003, [0, 0, turn]);
  kit.box(m.matte, '#8a6844', [0.34, 0.1, 0.004], [0, 0.35, 0.14], 0.002, [0.9, 0, 0]);
}

/** Paysage de port encadré, adossé au mur. */
function picture(kit: Kit, m: Materials): void {
  const frame = kit.at([0, 0.22, 0], [0.14, 0, 0]);
  frame.box(m.satin, BLACK, [0.6, 0.44, 0.022], [0, 0, 0], 0.005);
  frame.box(m.matte, '#f6f6f4', [0.56, 0.4, 0.004], [0, 0, -0.012], 0.001);
  frame.box(m.matte, '#a9cbe6', [0.36, 0.11, 0.003], [0, 0.045, -0.015], 0.001);
  frame.box(m.matte, '#c98f6a', [0.36, 0.035, 0.003], [0, 0.005, -0.016], 0.001);
  frame.box(m.matte, '#4d7391', [0.36, 0.08, 0.003], [0, -0.05, -0.015], 0.001);
  for (let i = 0; i < 9; i++) frame.box(m.matte, '#f6f6f4', [0.022, 0.009, 0.003], [-0.155 + i * 0.039, -0.035 - 0.018 * (i % 3), -0.018], 0.001);
}

function spray(kit: Kit, m: Materials): void {
  kit.turned(m.gloss, '#3f8fe0', [[0, 0], [0.045, 0], [0.05, 0.02], [0.05, 0.14], [0.02, 0.19], [0.02, 0.21], [0, 0.21]], [0, 0, 0], 20);
  kit.box(m.satin, '#d3302b', [0.045, 0.045, 0.1], [0, 0.235, -0.02], 0.01);
  kit.box(m.satin, '#d3302b', [0.014, 0.06, 0.016], [0, 0.19, -0.05], 0.005, [0.3, 0, 0]);
}

/** Meuble bas, avec un sac de toile et des papiers. */
function cabinet(kit: Kit, m: Materials): void {
  kit.box(m.satin, '#8f9297', [1.6, 0.76, 0.52], [0, 0.38, 0], 0.008);
  kit.box(m.satin, '#f0f0ee', [1.66, 0.04, 0.58], [0, 0.78, 0], 0.008);
  for (const x of [-0.4, 0.4]) {
    kit.box(m.satin, '#9da0a5', [0.77, 0.7, 0.02], [x, 0.39, -0.262], 0.006);
    kit.box(m.metal, '#d8dade', [0.02, 0.14, 0.02], [x - Math.sign(x) * 0.32, 0.55, -0.28], 0.006);
  }
  for (let i = 0; i < 6; i++) kit.box(m.matte, i % 2 ? '#e9e4d6' : '#7d8f86', [0.3, 0.018, 0.22], [0.42, 0.81 + i * 0.019, 0], 0.003, [0, 0.06 * (i % 3), 0]);
  const bag = kit.at([-0.3, 0.8, 0.02], [0, 0.3, 0]);
  bag.box(m.fabric, '#d9cfb8', [0.36, 0.28, 0.16], [0, 0.14, 0], 0.06);
  for (const z of [-0.05, 0.05]) bag.tube(m.fabric, '#c4b79a', [[-0.1, 0.26, z], [-0.07, 0.4, z], [0.07, 0.4, z], [0.1, 0.26, z]], 0.01);
}

function pedalBin(kit: Kit, m: Materials): void {
  kit.box(m.metal, '#a4a7ad', [0.36, 0.6, 0.34], [0, 0.32, 0], 0.03);
  kit.box(m.satin, BLACK, [0.39, 0.1, 0.37], [0, 0.65, 0], 0.03);
  kit.box(m.satin, BLACK, [0.37, 0.05, 0.35], [0, 0.03, 0], 0.012);
  kit.box(m.satin, BLACK, [0.12, 0.02, 0.07], [0, 0.04, -0.2], 0.006);
}

/** Portemanteau : des tasseaux croisés, liés au milieu. */
function coatStand(kit: Kit, m: Materials): void {
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3 + 0.2;
    const [x, z] = [0.25 * Math.cos(angle), 0.25 * Math.sin(angle)];
    kit.tube(m.wood, i % 2 ? OAK : '#d79c55', [[x, 0, z], [-0.72 * x, 1.75, -0.72 * z]], 0.02);
  }
  kit.add(CreateTorus('tie', { diameter: 0.13, thickness: 0.02, tessellation: 20 }, kit.scene), m.satin, BLACK, [0, 1.02, 0]);
}

/** Canapé noir, encombré d'un sac violet et d'un sac à dos. */
function sofa(kit: Kit, m: Materials): void {
  kit.box(m.fabric, '#2a2b31', [1.9, 0.26, 0.78], [0, 0.27, 0], 0.05);
  kit.box(m.fabric, '#2a2b31', [1.9, 0.5, 0.2], [0, 0.6, 0.3], 0.07);
  for (const x of [-0.45, 0.45]) kit.box(m.fabric, '#33343b', [0.84, 0.14, 0.6], [x, 0.44, -0.07], 0.05);
  for (const x of [-0.92, 0.92]) kit.box(m.fabric, '#2a2b31', [0.16, 0.44, 0.78], [x, 0.42, 0], 0.05);
  for (const x of [-0.85, 0.85]) for (const z of [-0.32, 0.32]) kit.box(m.metal, '#8b8d99', [0.04, 0.15, 0.04], [x, 0.075, z], 0.006);
  const sport = CreateIcoSphere('bag', { radiusX: 0.36, radiusY: 0.13, radiusZ: 0.17, subdivisions: 4, flat: false }, kit.scene);
  kit.add(sport, m.fabric, '#7b2f63', [0.35, 0.62, -0.05], [0, 0.15, 0]);
  kit.box(m.fabric, '#4c5a7a', [0.32, 0.42, 0.18], [-0.45, 0.7, 0.02], 0.07, [0.25, 0.2, 0]);
  kit.box(m.fabric, '#3e4a66', [0.24, 0.2, 0.08], [-0.46, 0.63, -0.1], 0.03, [0.25, 0.2, 0]);
}

/** Grande table blanche à plateau de verre sombre, avec ce qui traîne après la pause. */
function table(kit: Kit, m: Materials): void {
  const [w, h, d] = [1.0, 0.74, 1.7];
  kit.box(m.satin, '#efefed', [w, 0.1, d], [0, h - 0.06, 0], 0.01);
  kit.box(m.gloss, '#16323c', [w - 0.03, 0.014, d - 0.03], [0, h - 0.003, 0], 0.004);
  for (const x of [-1, 1]) for (const z of [-1, 1]) kit.box(m.satin, '#efefed', [0.11, h - 0.1, 0.11], [x * (w / 2 - 0.055), (h - 0.1) / 2, z * (d / 2 - 0.055)], 0.008);

  const top = h + 0.004;
  // Mouchoirs
  const tissues = kit.at([-0.05, top, 0.05], [0, 0.35, 0]);
  tissues.box(m.satin, '#58a9dc', [0.24, 0.08, 0.13], [0, 0.04, 0], 0.006);
  tissues.add(CreateIcoSphere('tissue', { radiusX: 0.05, radiusY: 0.055, radiusZ: 0.03, subdivisions: 1 }, kit.scene), m.matte, '#fafafa', [0, 0.1, 0]);
  // Gourde
  kit.turned(m.gloss, '#e27a86', [[0, 0], [0.038, 0], [0.04, 0.17], [0.03, 0.19], [0, 0.19]], [0.2, top, 0.5], 20);
  kit.turned(m.satin, '#ff7a1f', [[0.042, 0.08], [0.044, 0.12]], [0.2, top, 0.5], 20);
  kit.turned(m.satin, '#ff7a1f', [[0.036, 0.18], [0.036, 0.23], [0.015, 0.25], [0, 0.25]], [0.2, top, 0.5], 20);
  // Bouteille couchée
  kit.at([-0.2, top + 0.034, 0.45], [0, 0.5, Math.PI / 2]).turned(m.gloss, '#2f9a55', [[0, 0], [0.032, 0], [0.034, 0.13], [0.013, 0.19], [0.013, 0.23], [0, 0.23]], [0, 0, 0], 18);
  // Gel, téléphone et sachets
  kit.turned(m.gloss, '#bfe3e6', [[0, 0], [0.034, 0], [0.034, 0.12], [0.012, 0.14], [0.012, 0.17], [0, 0.17]], [-0.25, top, -0.3], 18);
  kit.box(m.satin, '#1fa39a', [0.05, 0.018, 0.03], [-0.26, top + 0.175, -0.3], 0.006);
  kit.box(m.gloss, '#111216', [0.075, 0.009, 0.155], [-0.15, top + 0.005, -0.58], 0.004, [0, 0.5, 0]);
  for (let i = 0; i < 6; i++) {
    kit.box(m.satin, i % 3 ? '#c8261f' : '#8f1a17', [0.09, 0.008, 0.06], [0.12 + 0.05 * (i % 3), top + 0.005 + 0.002 * i, -0.12 - 0.07 * Math.floor(i / 3)], 0.003, [0, i * 0.9, 0]);
  }
}

/** Extincteur accroché au mur, sous son panneau. */
function extinguisher(kit: Kit, m: Materials): void {
  kit.turned(m.gloss, '#c8261f', [[0, 0.35], [0.075, 0.36], [0.08, 0.4], [0.08, 0.78], [0.05, 0.86], [0.02, 0.88], [0, 0.88]], [0, 0, -0.1], 24);
  kit.box(m.satin, BLACK, [0.04, 0.07, 0.12], [0, 0.92, -0.12], 0.01);
  kit.tube(m.satin, BLACK, [[0.02, 0.9, -0.12], [0.11, 0.82, -0.13], [0.1, 0.55, -0.13]], 0.011);
  kit.box(m.satin, '#d3302b', [0.22, 0.22, 0.008], [0, 1.4, -0.006], 0.003);
  kit.box(m.satin, '#ffffff', [0.05, 0.12, 0.004], [-0.03, 1.39, -0.012], 0.002);
  kit.box(m.satin, '#ffffff', [0.03, 0.08, 0.004], [0.045, 1.41, -0.012], 0.002, [0, 0, 0.5]);
}

/** Moquette rase, et le cercle de jeu au ruban adhésif. */
function buildFloor(scene: Scene): void {
  const [width, depth] = [2 * ROOM.halfX, 2 * ROOM.halfZ + FRONT_OVERHANG + 2 * HALL.depth];
  const floor = CreateGround('carpet', { width, height: depth }, scene);
  floor.position.z = HALL.depth - FRONT_OVERHANG / 2;
  const pile = surface(scene, '#ffffff', { roughness: 1 });
  pile.name = 'carpet';
  pile.albedoTexture = tile(painted(scene, 'carpet', 1024, 1024, carpet), width, depth, CARPET_METERS);
  pile.bumpTexture = tile(relief(scene, 'carpet-relief', 512, 1.6, speckle(16000, 1.5)), width, depth, 1);
  floor.material = pile;

  const tape = CreateTorus('tape', { diameter: 2 * TAPE_RADIUS, thickness: 0.05, tessellation: 96 }, scene);
  tape.scaling.y = 0.3;
  tape.position.y = 0.006;
  tape.material = surface(scene, '#aeb6ba', { roughness: 0.8 });
  for (const mesh of [floor, tape]) {
    mesh.receiveShadows = true;
    mesh.freezeWorldMatrix();
  }
}
