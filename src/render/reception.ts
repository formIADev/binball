import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Scene } from '@babylonjs/core/scene';
import carpetArm from '../assets/textures/carpet-arm.webp';
import carpetPhoto from '../assets/textures/carpet-color.webp';
import carpetNormal from '../assets/textures/carpet-normal.webp';
import { ROOM } from '../sim/config';
import { HALLWAY, type Obstacle } from '../sim/field';
import { chair, plaster, type Materials } from './furniture';
import { light, surface } from './palette';
import { REALISTIC } from './realism';
import type { Stage } from './scene';
import { createKit, type Kit, type Triple } from './shapes';
import { carpet, dressWithPhotos, painted, relief, speckle, tile } from './textures';

/** La pièce se prolonge derrière la caméra. */
const NEAR = -10;
/** Bord des trois plafonds : blanc à gauche, à lames au-dessus du couloir, noir à droite. */
const CEILING = { left: -1.7, right: 1.5, soffit: 3.36, slats: 3.44, tiles: 3.42 } as const;
/** Au-dessus de tout ce qui se voit. */
const TOP = 3.9;
/** Fond du couloir, derrière le mur du fond de la pièce. */
const HALL = { left: -1.45, right: 1.3, top: 2.62, end: 7 } as const;
const CARPET_METERS = 2;
/** La photo de moquette couvre cette longueur, et sa teinte vient d'ici. */
const CARPET_PHOTO_METERS = 0.9;
const CARPET_TINT = '#d6cbbd';

/** Murs de gauche et de droite. */
const LEFT = HALLWAY.leftWall.max.x;
const RIGHT = HALLWAY.rightWall.min.x;
/** Renfoncement du mur de gauche, un mètre derrière le pilier. */
const NOOK = {
  face: HALLWAY.pillar.max.x,
  back: HALLWAY.nookBack.max.x,
  start: HALLWAY.pillar.max.z,
  /** Bouts du mur des placards, un peu tourné vers la caméra. */
  from: [HALLWAY.nookBack.max.x, 1],
  to: [-3.3, HALLWAY.nookEnd.min.z],
  /** Coin où le mur reprend, jusqu'au couloir du fond. */
  corner: [HALLWAY.nookEnd.max.x, HALLWAY.nookEnd.min.z - 0.05],
} as const;

const WHITE = '#e6e5e2';
const GREY = '#b9b7b2';
const BLACK = '#1d1e22';
const OAK = '#e0a458';

interface Paints {
  /** Murs et plafonds : ils reçoivent les ombres mais n'en portent pas. */
  wall: PBRMaterial;
  strip: PBRMaterial;
  cove: PBRMaterial;
  warm: PBRMaterial;
  exit: PBRMaterial;
}

/**
 * Le couloir, d'après photos : on regarde le long d'un couloir large, entre un comptoir à lattes
 * et une table de verre, sous un plafond à lames. L'encombrement des meubles qui bordent le passage
 * vient de `HALLWAY`, que la simulation utilise aussi. Seul le plafond est plus haut qu'en vrai,
 * pour que les passes en cloche tiennent dessous.
 */
export function buildReception({ scene, shadows }: Stage, m: Materials): void {
  const { kit, finish } = createKit(scene);
  const wall = surface(scene, '#ffffff', { roughness: 0.95 });
  wall.name = 'paint';
  if (REALISTIC) plaster(wall);
  const paints: Paints = {
    wall,
    strip: light(scene, '#f7f9ff', 2.6),
    cove: light(scene, '#ffe6cf', 1.25),
    warm: light(scene, '#ffb45e', 2.4),
    exit: light(scene, '#35e0a0', 1.6),
  };

  buildWalls(kit, m, paints);
  buildCeilings(kit, m, paints);
  buildHall(kit, m, paints);
  nook(kit, m, paints);
  counter(kit, m, paints);
  block(kit, m);

  cabinet(kit, m);
  shellChair(kit.at([2.4, 0, 2.7], [0, 0.6, 0]), m);
  pedalBin(kit.at([2.2, 0, 1.55]), m);
  coatStand(kit.at([2.25, 0, 4.65]), m);
  lounge(kit, m);
  table(kit, m);
  chair(kit.at([2.9, 0, -2.75], [0, 0.35, 0]), m, '#c9cdd1');

  const flat = Object.values(paints);
  for (const mesh of finish()) {
    if (!flat.includes(mesh.material as PBRMaterial)) shadows.addShadowCaster(mesh);
  }
  buildFloor(scene);
}

/** Boîte donnée par ses bords plutôt que par son centre. */
function slab(kit: Kit, material: PBRMaterial, hex: string, [x0, x1]: Span, [y0, y1]: Span, [z0, z1]: Span, radius = 0.004): void {
  kit.box(material, hex, [x1 - x0, y1 - y0, z1 - z0], [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], radius);
}
type Span = readonly [number, number];

/** Les côtés d'un meuble de `HALLWAY`. */
const spans = ({ min, max }: Obstacle) => ({ x: [min.x, max.x] as Span, z: [min.z, max.z] as Span, top: max.y });

/** Mur en biais, vu de dessus, de `from` à `to`. Sa face visible est du côté de la caméra. */
function slantedWall(kit: Kit, { wall }: Paints, hex: string, [x0, z0]: Span, [x1, z1]: Span, height: number): Kit {
  const length = Math.hypot(x1 - x0, z1 - z0);
  const along = kit.at([x0, 0, z0], [0, -Math.atan2(z1 - z0, x1 - x0), 0]);
  along.box(wall, hex, [length, height, 0.12], [length / 2, height / 2, 0.06], 0.002);
  return along;
}

function buildWalls(kit: Kit, m: Materials, paints: Paints): void {
  const { halfZ } = ROOM;
  const { wall } = paints;
  // Grand mur blanc du fond, à droite du couloir
  slab(kit, wall, WHITE, [HALL.right, RIGHT + 0.3], [0, TOP], [halfZ, halfZ + 0.3]);
  slab(kit, wall, WHITE, [RIGHT, RIGHT + 0.3], [0, TOP], [NEAR, halfZ]);
  slab(kit, wall, WHITE, [LEFT - 0.3, LEFT], [0, TOP], [NEAR, HALLWAY.pillar.min.z]);
  // Linteau au-dessus de l'entrée du couloir
  slab(kit, wall, WHITE, [HALL.left - 0.4, HALL.right], [HALL.top, TOP], [halfZ, halfZ + 0.3]);
  slab(kit, m.satin, '#f1f1ef', [HALL.right, RIGHT], [0, 0.09], [halfZ - 0.02, halfZ], 0.006);
  slab(kit, m.satin, '#f1f1ef', [RIGHT - 0.02, RIGHT], [0, 0.09], [NEAR, halfZ], 0.006);
}

function buildCeilings(kit: Kit, m: Materials, { wall, strip }: Paints): void {
  const { halfZ } = ROOM;
  const { left, right, soffit, slats, tiles } = CEILING;

  // À gauche : faux plafond blanc et ses spots. Sa tranche descend le long des lames.
  slab(kit, wall, '#efeeea', [NOOK.back, left], [soffit, TOP], [NEAR, halfZ]);
  for (const [x, z] of [[-2.1, -0.6], [-2.1, 0.9], [-2.1, 2.4], [-2.75, 0.2], [-2.75, 1.7]] as const) {
    kit.turned(m.satin, '#ffffff', [[0.05, soffit - 0.006], [0.066, soffit - 0.006], [0.066, soffit]], [x, 0, z], 20);
    kit.turned(strip, '#ffffff', [[0, soffit - 0.004], [0.05, soffit - 0.004]], [x, 0, z], 20);
  }

  slab(kit, m.satin, '#3a3b3e', [left - 0.3, left - 0.08], [soffit - 0.008, soffit], [1.5, 2.9], 0.003);

  // Au milieu : lames grises dans la longueur, et quatre lignes de lumière
  slab(kit, wall, '#4a4a4d', [left, right], [slats + 0.16, TOP], [NEAR, halfZ]);
  const count = 28;
  const pitch = (right - left) / count;
  for (let i = 0; i < count; i++) {
    const x = left + pitch * (i + 0.5);
    slab(kit, wall, i % 2 ? '#8b8a89' : '#a5a4a2', [x - 0.028, x + 0.028], [slats, slats + 0.16], [NEAR, halfZ]);
  }
  for (const i of [7, 12, 17, 22]) {
    const x = left + pitch * i;
    slab(kit, strip, '#ffffff', [x - 0.02, x + 0.02], [slats - 0.012, slats + 0.02], [NEAR, halfZ - 0.05]);
  }
  slab(kit, wall, '#77777a', [right - 0.02, right + 0.09], [tiles - 0.05, TOP], [NEAR, halfZ]);

  // À droite : dalles noires, profilés gris, et un pavé lumineux
  slab(kit, wall, '#2a2b2f', [right + 0.09, RIGHT], [tiles, TOP], [NEAR, halfZ]);
  const size = 0.9;
  for (let x = right + size; x < RIGHT; x += size) slab(kit, wall, '#77787c', [x - 0.012, x + 0.012], [tiles - 0.008, tiles], [NEAR, halfZ], 0.002);
  for (let z = halfZ - size; z > NEAR; z -= size) slab(kit, wall, '#77787c', [right + 0.09, RIGHT], [tiles - 0.008, tiles], [z - 0.012, z + 0.012], 0.002);
  slab(kit, strip, '#ffffff', [right + size + 0.02, right + 2 * size - 0.02], [tiles - 0.006, tiles], [halfZ - 4 * size + 0.02, halfZ - 3 * size - 0.02]);
}

/** Le bout du couloir : la porte palière à droite, et une pièce allumée à gauche, dans un mur gris en biais. */
function buildHall(kit: Kit, m: Materials, paints: Paints): void {
  const { halfZ } = ROOM;
  const { wall, exit, strip } = paints;
  const { left, right, top, end } = HALL;
  slab(kit, wall, '#d2d1ce', [left - 0.4, right + 0.3], [0, top], [end, end + 0.1]);
  slab(kit, wall, '#d8d7d4', [right, right + 0.1], [0, top], [halfZ + 0.01, end]);
  slab(kit, wall, '#dddcd8', [left - 0.6, right + 0.3], [top, top + 0.1], [halfZ + 0.3, end]);

  // Mur gris en biais, percé d'une ouverture
  const length = Math.hypot(0.85, end - halfZ);
  const side = kit.at([left, 0, halfZ - 0.1], [0, -Math.atan2(end - halfZ, 0.85), 0]);
  const [from, to, high] = [0.2, 0.98, 2.1];
  for (const [x0, x1, y0, y1] of [[0, from, 0, top], [to, length, 0, top], [from, to, high, top]] as const) {
    side.box(wall, '#8f8e8d', [x1 - x0, y1 - y0, 0.1], [(x0 + x1) / 2, (y0 + y1) / 2, 0.05], 0.002);
  }
  side.box(paints.cove, '#ffffff', [to - from, high, 0.01], [(from + to) / 2, high / 2, 0.5], 0.002);
  for (const x of [from, to]) side.box(m.satin, '#f1f1ef', [0.05, high, 0.13], [x, high / 2, 0.05], 0.006);
  side.box(m.satin, '#f1f1ef', [to - from, 0.05, 0.13], [(from + to) / 2, high, 0.05], 0.006);
  side.box(m.satin, WHITE, [0.4, 0.9, 0.1], [from + 0.2, 0.45, 0.4], 0.01);

  // Porte, ferme-porte et panneau de sortie
  const door = kit.at([0.38, 0, end]);
  door.box(m.satin, '#b9b8b5', [1.04, 2.12, 0.03], [0, 1.06, -0.01], 0.006);
  door.box(m.satin, '#d3d1cd', [0.92, 2.04, 0.04], [0, 1.02, -0.02], 0.006);
  door.box(m.metal, '#c9ccd2', [0.13, 0.02, 0.05], [-0.36, 1.02, -0.06], 0.008);
  door.box(m.metal, '#8d9097', [0.26, 0.06, 0.06], [0.24, 2.05, -0.06], 0.01);
  door.box(m.satin, '#f1f1ef', [0.3, 0.17, 0.05], [0, 2.36, -0.04], 0.01);
  door.box(exit, '#ffffff', [0.26, 0.13, 0.01], [0, 2.36, -0.068], 0.004);
  for (const x of [-0.045, 0.045]) door.box(strip, '#ffffff', [0.03, 0.07, 0.006], [x, 2.36, -0.074], 0.003, [0, 0, -0.35]);
}

/** Derrière le comptoir : gorge lumineuse, pilier, placards gris et plan de travail. */
function nook(kit: Kit, m: Materials, paints: Paints): void {
  const { wall, cove } = paints;
  // Pilier blanc et sa gorge verticale, au premier plan
  slab(kit, wall, WHITE, [NOOK.back - 0.3, NOOK.face], [0, TOP], [HALLWAY.pillar.min.z, NOOK.start]);
  slab(kit, cove, '#ffffff', [NOOK.face - 0.08, NOOK.face], [0.95, CEILING.soffit], [-0.93, -0.9]);
  slab(kit, cove, '#ffffff', [LEFT, LEFT + 0.02], [0.95, CEILING.soffit], [-4.5, -0.94]);

  // Le renfoncement : son côté, puis le mur des placards, en biais
  slab(kit, wall, WHITE, [NOOK.back - 0.3, NOOK.back], [0, TOP], [NOOK.start, NOOK.from[1] + 0.05]);
  const back = slantedWall(kit, paints, WHITE, NOOK.from, NOOK.to, TOP);
  for (let i = 0; i < 3; i++) {
    const x = 0.3 + 0.6 * (i + 0.5);
    back.box(m.laminate, GREY, [0.59, 1.15, 0.3], [x, 2.27, -0.15], 0.006);
    back.add(CreateIcoSphere('knob', { radius: 0.018, subdivisions: 2, flat: false }, kit.scene), m.metal, '#e4e4e4', [x + (i === 1 ? -0.23 : 0.23), 1.98, -0.31]);
  }
  back.box(m.laminate, '#efefed', [1.9, 0.04, 0.42], [1, 0.74, -0.21], 0.008);
  back.box(m.laminate, '#c4c3c0', [1.9, 0.72, 0.04], [1, 0.36, -0.03], 0.006);
  // Mallette à outils et bannettes
  back.box(m.satin, '#26272b', [0.42, 0.11, 0.28], [1.2, 0.82, -0.22], 0.03);
  for (const x of [1.08, 1.32]) back.box(m.satin, '#e8d02c', [0.06, 0.05, 0.02], [x, 0.83, -0.365], 0.006);
  ['#b03a5b', '#7d9b3a', '#b03a5b'].forEach((hex, i) => back.box(m.satin, hex, [0.26, 0.05, 0.3], [0.55, 0.79 + i * 0.065, -0.2], 0.006));
  // Lampe d'architecte
  back.tube(m.metal, '#8b8d92', [[1.75, 0.76, -0.2], [1.55, 1.05, -0.2], [1.85, 1.24, -0.25]], 0.011);
  back.box(m.metal, '#8b8d92', [0.17, 0.05, 0.09], [1.89, 1.21, -0.25], 0.02, [0, 0, -0.4]);

  // Le retour, face à la caméra, puis le pan de mur blanc en biais jusqu'au couloir
  slantedWall(kit, paints, '#d9d7d2', NOOK.to, NOOK.corner, TOP);
  slantedWall(kit, paints, WHITE, NOOK.corner, [HALL.left, ROOM.halfZ - 0.1], TOP);
  chair(kit.at([-2.75, 0, 1.75], [0, 2.4, 0]), m, '#55595a');
}

/** Comptoir : bandeau blanc en débord, lattes de bois et lumière chaude entre les deux. */
function counter(kit: Kit, m: Materials, { warm }: Paints): void {
  const { x, z, top } = spans(HALLWAY.counter);
  const [back, face] = x;
  const middle = (back + face) / 2;
  const band = top - 0.34;
  const recess = 0.1;
  slab(kit, m.laminate, '#efeeeb', [back, face], [band, top], z, 0.008);
  slab(kit, m.matte, '#5c3b1c', [back + 0.05, face - recess - 0.05], [0, band], [z[0] + 0.1, z[1]]);
  slab(kit, warm, '#ffffff', [face - recess + 0.015, face - recess + 0.04], [band - 0.02, band - 0.002], [z[0] + 0.06, z[1]], 0.004);
  slab(kit, warm, '#ffffff', [back + 0.06, face - recess], [band - 0.02, band - 0.002], [z[0] + 0.03, z[0] + 0.05], 0.004);
  const tints = [OAK, '#c98740', '#f0bb72', '#a9692f', '#d99a4c'] as const;
  const step = 0.047;
  for (let i = 0; z[0] + 0.1 + i * step < z[1]; i++) {
    const deep = 0.03 + 0.012 * ((i * 7) % 4);
    kit.box(m.wood, tints[(i * i + 3 * i) % 5]!, [deep, band - 0.03, 0.034], [face - recess - 0.05 + deep / 2, (band - 0.03) / 2, z[0] + 0.1 + i * step], 0.005);
  }
  for (let i = 0; i < 6; i++) {
    kit.box(m.wood, tints[(i * 3) % 5]!, [0.034, band - 0.03, 0.04], [face - recess - 0.02 - i * step, (band - 0.03) / 2, z[0] + 0.08], 0.005);
  }

  // Cadre appuyé au mur, vaporisateur, trousse de secours, bibelots
  picture(kit.at([back + 0.14, top, 2.55], [0, -0.45, 0]), m);
  spray(kit.at([middle, top, 2.2], [0, 0.4, 0]), m);
  slab(kit, m.satin, '#1f7a58', [middle - 0.15, middle + 0.07], [top, top + 0.17], [2.98, 3.12], 0.03);
  slab(kit, m.satin, '#ffffff', [middle - 0.06, middle - 0.02], [top + 0.05, top + 0.13], [2.974, 2.982], 0.002);
  slab(kit, m.satin, '#ffffff', [middle - 0.08, middle], [top + 0.075, top + 0.105], [2.973, 2.981], 0.002);
  slab(kit, m.satin, '#c9342e', [middle + 0.02, middle + 0.16], [top, top + 0.06], [2.7, 2.8], 0.014);
  for (const [at, hex] of [[3.3, '#e58a2b'], [3.42, '#e2b53a'], [3.55, '#d9682a']] as const) {
    kit.add(CreateIcoSphere('knick', { radius: 0.055, subdivisions: REALISTIC ? 6 : 2, flat: false }, kit.scene), m.satin, hex, [middle, top + 0.05, at]);
  }
  kit.turned(m.satin, BLACK, [[0, 0], [0.05, 0], [0.045, 0.02], [0.05, 0.12], [0.03, 0.2], [0.028, 0.25], [0, 0.28]], [middle + 0.05, top, 3.8], 28);
}

/** Bloc blanc du premier plan et sa main courante. Vers la caméra, il s'abaisse en bureau. */
function block(kit: Kit, m: Materials): void {
  const high = spans(HALLWAY.block);
  const low = spans(HALLWAY.lowDesk);
  const face = high.x[1];
  slab(kit, m.laminate, '#ebeae7', high.x, [0, high.top], high.z, 0.008);
  slab(kit, m.laminate, '#ebeae7', low.x, [low.top - 0.05, low.top], low.z, 0.006);
  slab(kit, m.laminate, '#dddcd9', [face - 0.05, face], [0, low.top - 0.04], low.z, 0.006);
  slab(kit, m.satin, '#f6f6f4', [face, face + 0.012], [0, 0.09], [low.z[0], high.z[1]], 0.004);
  slab(kit, m.wood, '#d69a4a', [face, face + 0.075], [0.6, 0.7], [low.z[0], high.z[1] - 0.22], 0.032);

  // Pictogrammes d'extincteur, sous la main courante
  for (const z of [-1.62, -1.4]) {
    const sign = kit.at([face + 0.004, 0.44, z], [0, -Math.PI / 2, 0]);
    sign.box(m.satin, '#d3302b', [0.2, 0.24, 0.006], [0, 0, 0], 0.003);
    sign.box(m.satin, '#ffffff', [0.05, 0.11, 0.004], [-0.04, -0.01, -0.004], 0.002);
    sign.box(m.satin, '#ffffff', [0.025, 0.03, 0.004], [-0.04, 0.06, -0.004], 0.002);
    for (const x of [0.02, 0.045, 0.07]) sign.box(m.satin, '#ffffff', [0.014, 0.08, 0.004], [x, 0, -0.004], 0.002, [0, 0, 0.35]);
  }

  biscuits(kit.at([face - 0.42, high.top, -1.7], [0, 0.35, 0]), m);
  slab(kit, m.satin, '#f3f3f1', [face - 0.55, face - 0.35], [high.top, high.top + 0.06], [-0.85, -0.67], 0.028);
  slab(kit, m.satin, '#2f55c0', [face - 0.35, face - 0.23], [high.top + 0.01, high.top + 0.045], [-0.8, -0.73], 0.014);
  kit.tube(m.metal, '#5d6066', [[face - 0.3, high.top + 0.012, -1.75], [face - 0.08, high.top + 0.012, -0.95]], 0.007);
  kit.tube(m.satin, BLACK, [[face - 0.32, high.top + 0.014, -1.84], [face - 0.297, high.top + 0.014, -1.72]], 0.014);

  const screen = kit.at([face - 0.34, low.top, -2.45], [0, -1.25, 0]);
  screen.box(m.satin, BLACK, [0.26, 0.014, 0.2], [0, 0.007, 0.03], 0.005);
  screen.box(m.satin, BLACK, [0.05, 0.2, 0.03], [0, 0.1, 0.05], 0.008);
  screen.box(m.satin, BLACK, [0.6, 0.36, 0.028], [0, 0.34, 0], 0.01, [-0.08, 0, 0]);
}

/** Boîte de biscuits ouverte, sans marque. */
function biscuits(kit: Kit, m: Materials): void {
  // Plus basse que son bandeau : à la même hauteur, les deux dessus se mélangeraient à l'écran.
  kit.box(m.satin, '#c8261f', [0.34, 0.3, 0.2], [0, 0.15, 0], 0.005);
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

function pedalBin(kit: Kit, m: Materials): void {
  kit.box(m.metal, '#a4a7ad', [0.36, 0.6, 0.34], [0, 0.32, 0], 0.03);
  kit.box(m.satin, BLACK, [0.39, 0.1, 0.37], [0, 0.65, 0], 0.03);
  kit.box(m.satin, BLACK, [0.37, 0.05, 0.35], [0, 0.03, 0], 0.012);
  kit.box(m.satin, BLACK, [0.12, 0.02, 0.07], [0, 0.04, -0.2], 0.006);
}

/** Portemanteau : des tasseaux croisés, liés au milieu, et un manteau noir. */
function coatStand(kit: Kit, m: Materials): void {
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3 + 0.2;
    const [x, z] = [0.25 * Math.cos(angle), 0.25 * Math.sin(angle)];
    kit.tube(m.wood, i % 2 ? OAK : '#d79c55', [[x, 0, z], [-0.72 * x, 1.75, -0.72 * z]], 0.02);
  }
  kit.add(CreateTorus('tie', { diameter: 0.13, thickness: 0.02, tessellation: 20 }, kit.scene), m.satin, BLACK, [0, 1.02, 0]);
  if (REALISTIC) return coat(kit.at([0.1, 0, -0.14], [0, 0.15, 0]), m);
  kit.box(m.fabric, '#16171a', [0.42, 0.95, 0.24], [0.1, 1.12, -0.14], 0.11);
  kit.box(m.fabric, '#1b1c20', [0.24, 0.26, 0.2], [0.1, 1.6, -0.1], 0.1);
}

/** Manteau de laine pendu par le col : épaules tombantes, manches le long du corps, plis de plus en plus creusés vers le bas. */
function coat(kit: Kit, m: Materials): void {
  const wool = '#2a2c33';
  /** Contour à la hauteur `y`. `deep` : profondeur des plis. */
  const ring = (y: number, half: number, depth: number, deep: number, [x, z] = [0, 0], folds = 7): Triple[] =>
    Array.from({ length: 56 }, (_, i) => {
      const angle = (2 * Math.PI * i) / 56;
      const wave = 1 + deep * (Math.sin(folds * angle + 0.8) + 0.5 * Math.sin((2 * folds - 3) * angle + 5 * y));
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      // Un peu plus carré qu'une ellipse.
      return [x + half * wave * Math.sign(c) * Math.abs(c) ** 0.8, y, z + depth * wave * Math.sign(s) * Math.abs(s) ** 0.8];
    });
  kit.draped(m.fabric, wool, [
    ring(0.6, 0.245, 0.13, 0.1), ring(0.62, 0.25, 0.135, 0.1), ring(0.85, 0.225, 0.125, 0.075), ring(1.1, 0.2, 0.11, 0.045), ring(1.3, 0.195, 0.105, 0.025),
    ring(1.45, 0.2, 0.1, 0.015), ring(1.53, 0.185, 0.09, 0.01), ring(1.585, 0.13, 0.075, 0.01), ring(1.615, 0.075, 0.062, 0), ring(1.63, 0.06, 0.055, 0),
  ], [0, 0, 0]);
  for (const side of [-1, 1]) {
    kit.draped(m.fabric, '#26282f', [
      ring(0.86, 0.052, 0.058, 0.04, [side * 0.262, 0.012], 4), ring(0.875, 0.056, 0.062, 0.05, [side * 0.262, 0.012], 4), ring(1.05, 0.058, 0.066, 0.06, [side * 0.255, 0.005], 3),
      ring(1.25, 0.062, 0.07, 0.05, [side * 0.235, 0], 3), ring(1.42, 0.062, 0.074, 0.03, [side * 0.2, 0], 3), ring(1.52, 0.045, 0.06, 0.02, [side * 0.165, 0], 3), ring(1.56, 0.015, 0.03, 0, [side * 0.14, 0], 3),
    ], [0, 0, 0]);
    // Revers et boutons, sur le devant
    kit.box(m.fabric, '#31333b', [0.075, 0.24, 0.014], [side * 0.05, 1.46, -0.108], 0.006, [-0.1, 0, side * 0.3]);
    kit.box(m.fabric, '#22242a', [0.12, 0.022, 0.012], [side * 0.12, 1.0, -0.121], 0.005, [0, side * -0.25, side * 0.12]);
  }
  kit.draped(m.fabric, '#31333b', [ring(1.6, 0.085, 0.072, 0), ring(1.64, 0.088, 0.075, 0.01), ring(1.675, 0.074, 0.064, 0.01), ring(1.67, 0.062, 0.054, 0)], [0, 0, 0]);
  for (const y of [1.28, 1.14, 1.0, 0.86]) kit.turned(m.satin, '#15161a', [[0, 0.011], [0.013, 0.009], [0.014, 0], [0, 0]], [0.02, y, -0.12], 16).rotation.x = -Math.PI / 2;
}

/** Meuble bas le long du passage, avec un sac de toile et des carnets. */
function cabinet(kit: Kit, m: Materials): void {
  const { x, z, top } = spans(HALLWAY.cabinet);
  slab(kit, m.laminate, '#a9a9a8', [x[0] + 0.03, x[1] - 0.02], [0, top - 0.03], [z[0] + 0.02, z[1]], 0.006);
  slab(kit, m.laminate, '#eeedea', x, [top - 0.03, top], z, 0.006);
  const count = 6;
  for (let i = 1; i < count; i++) {
    const at = z[0] + ((z[1] - z[0]) * i) / count;
    slab(kit, m.satin, '#77777a', [x[0] + 0.026, x[0] + 0.032], [0.03, top - 0.05], [at - 0.004, at + 0.004], 0.001);
  }
  for (let i = 0; i < 7; i++) slab(kit, m.matte, i % 2 ? '#e9e6dd' : '#33383a', [x[0] + 0.28, x[0] + 0.5], [top + i * 0.018, top + 0.016 + i * 0.018], [z[1] - 1.3, z[1] - 1], 0.002);
  const bag = kit.at([x[0] + 0.26, top, z[1] - 0.65], [0, 0.4, 0]);
  bag.box(m.fabric, '#d6cdb8', [0.4, 0.3, 0.2], [0, 0.15, 0], 0.07);
  bag.box(m.fabric, '#c9bfa8', [0.36, 0.14, 0.04], [0, 0.2, -0.1], 0.02);
  for (const side of [-0.06, 0.06]) bag.tube(m.fabric, '#c4b79a', [[-0.12, 0.28, side], [-0.08, 0.42, side], [0.08, 0.42, side], [0.12, 0.28, side]], 0.012);
}

/** Chaise coque blanche. */
function shellChair(kit: Kit, m: Materials): void {
  kit.box(m.satin, '#f4f4f3', [0.46, 0.05, 0.44], [0, 0.45, 0], 0.024);
  kit.box(m.satin, '#f4f4f3', [0.44, 0.46, 0.05], [0, 0.68, 0.22], 0.024, [0.2, 0, 0]);
  for (const x of [-1, 1]) for (const z of [-1, 1]) kit.tube(m.wood, OAK, [[x * 0.12, 0.44, z * 0.12], [x * 0.22, 0, z * 0.22]], 0.014);
}

/** Le long du mur du fond, à droite : bureau noir encombré, et canapé noir devant. */
function lounge(kit: Kit, m: Materials): void {
  const cloth = '#25262b';
  slab(kit, m.satin, '#2c2d32', [3.1, 4.8], [0.7, 0.75], [4.55, 4.98], 0.008);
  for (const x of [3.16, 4.74]) slab(kit, m.satin, '#2c2d32', [x - 0.03, x + 0.03], [0, 0.7], [4.6, 4.9], 0.006);
  slab(kit, m.fabric, cloth, [3.15, 4.8], [0.14, 0.42], [3.85, 4.5], 0.06);
  slab(kit, m.fabric, cloth, [3.15, 4.8], [0.3, 0.72], [4.32, 4.54], 0.08);
  for (const x of [3.24, 4.71]) slab(kit, m.fabric, cloth, [x - 0.1, x + 0.1], [0.14, 0.58], [3.82, 4.5], 0.07);
  for (const x of [3.64, 4.3]) slab(kit, m.fabric, '#2f3036', [x - 0.32, x + 0.32], [0.38, 0.5], [3.86, 4.34], 0.05);

  slab(kit, m.matte, '#f3f3f1', [3.2, 3.42], [0.75, 0.758], [4.6, 4.85], 0.002);
  slab(kit, m.satin, '#2f8f9a', [3.45, 3.68], [0.75, 0.79], [4.62, 4.85], 0.012);
  const sport = CreateIcoSphere('bag', { radiusX: 0.32, radiusY: 0.13, radiusZ: 0.15, subdivisions: 4, flat: false }, kit.scene);
  kit.add(sport, m.fabric, '#7b2f63', [4.05, 0.87, 4.75]);
  kit.box(m.fabric, BLACK, [0.36, 0.5, 0.24], [4.58, 0.99, 4.75], 0.1, [0.12, 0.2, 0]);
  kit.box(m.fabric, '#2b2c31', [0.28, 0.22, 0.1], [4.56, 0.92, 4.6], 0.04, [0.12, 0.2, 0]);
}

/** Table blanche à plateau de verre sombre, avec ce qui traîne après la pause. */
function table(kit: Kit, m: Materials): void {
  const { x, z, top } = spans(HALLWAY.table);
  const leg = 0.13;
  slab(kit, m.laminate, '#eceae5', x, [top - 0.13, top - 0.008], z, 0.006);
  slab(kit, m.gloss, '#12313b', [x[0] + 0.012, x[1] - 0.012], [top - 0.01, top], [z[0] + 0.012, z[1] - 0.012], 0.003);
  for (const side of [x[0] + leg / 2, x[1] - leg / 2]) for (const end of [z[0] + 0.15, z[1] - 0.15]) {
    slab(kit, m.laminate, '#eceae5', [side - leg / 2, side + leg / 2], [0, top - 0.12], [end - 0.13, end + 0.13], 0.006);
  }

  const on = (px: number, pz: number, turn = 0): Kit => kit.at([px, top, pz], [0, turn, 0]);
  // Pastilles, téléphone, bouteille couchée, mouchoirs, gourde, gel et sachets
  on(1.61, -1.45).turned(m.satin, '#1f3d86', [[0, 0], [0.03, 0], [0.03, 0.09], [0, 0.09]], [0, 0, 0], 18);
  on(1.61, -1.45).turned(m.satin, '#ffffff', [[0.032, 0.085], [0.032, 0.12], [0, 0.12]], [0, 0, 0], 18);
  on(1.70, -1.74, 1.2).box(m.gloss, '#e4e4e6', [0.075, 0.009, 0.155], [0, 0.005, 0], 0.004);
  kit.at([1.92, top + 0.036, -1.96], [0, 0.5, Math.PI / 2]).turned(m.gloss, '#2f9a55', [[0, 0], [0.034, 0], [0.036, 0.13], [0.014, 0.19], [0.014, 0.23], [0, 0.23]], [0, 0, 0], 18);
  const tissues = on(2.25, -1.88, 0.35);
  tissues.box(m.satin, '#58a9dc', [0.25, 0.08, 0.13], [0, 0.04, 0], 0.006);
  tissues.add(CreateIcoSphere('tissue', { radiusX: 0.055, radiusY: 0.06, radiusZ: 0.035, subdivisions: REALISTIC ? 3 : 1, flat: true }, kit.scene), m.matte, '#fafafa', [0, 0.1, 0]);
  const flask = on(2.05, -2.07);
  flask.turned(m.gloss, '#e27a86', [[0, 0], [0.038, 0], [0.04, 0.17], [0.03, 0.19], [0, 0.19]], [0, 0, 0], 20);
  flask.turned(m.satin, '#ff7a1f', [[0.042, 0.08], [0.044, 0.12]], [0, 0, 0], 20);
  flask.turned(m.satin, '#ff7a1f', [[0.036, 0.18], [0.036, 0.23], [0.015, 0.25], [0, 0.25]], [0, 0, 0], 20);
  const gel = on(2.59, -1.50);
  gel.turned(m.gloss, '#bfe3e6', [[0, 0], [0.036, 0], [0.036, 0.13], [0.012, 0.15], [0.012, 0.18], [0, 0.18]], [0, 0, 0], 18);
  gel.box(m.satin, '#1fa39a', [0.05, 0.018, 0.03], [-0.01, 0.185, 0], 0.006);
  on(2.97, -1.53, 0.9).box(m.gloss, '#111216', [0.08, 0.009, 0.16], [0, 0.005, 0], 0.004);
  for (let i = 0; i < 9; i++) {
    const at: Triple = [2.6 + 0.085 * Math.floor(i / 4), 0.005 + 0.001 * i, -1.75 - 0.075 * (i % 4)];
    on(0, 0).box(m.satin, i % 3 ? '#c8261f' : '#8f1a17', [0.09, 0.008, 0.06], at, 0.003, [0, i * 0.9, 0]);
  }
}

/** Moquette rase, sans marquage : le passage est délimité par les meubles. */
function buildFloor(scene: Scene): void {
  const [width, depth] = [2 * ROOM.halfX, HALL.end - NEAR];
  const floor = CreateGround('carpet', { width, height: depth }, scene);
  floor.position.z = (HALL.end + NEAR) / 2;
  const pile = surface(scene, REALISTIC ? CARPET_TINT : '#ffffff', { roughness: 1 });
  pile.name = 'carpet';
  if (REALISTIC) {
    dressWithPhotos(pile, { color: carpetPhoto, normal: carpetNormal, arm: carpetArm }, width, depth, CARPET_PHOTO_METERS);
  } else {
    pile.albedoTexture = tile(painted(scene, 'carpet', 1024, 1024, carpet), width, depth, CARPET_METERS);
    pile.bumpTexture = tile(relief(scene, 'carpet-relief', 512, 1.6, speckle(16000, 1.5)), width, depth, 1);
  }
  floor.material = pile;
  floor.receiveShadows = true;
  floor.freezeWorldMatrix();
}
