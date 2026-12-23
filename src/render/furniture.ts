import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { CreateRibbon } from '@babylonjs/core/Meshes/Builders/ribbonBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Scene } from '@babylonjs/core/scene';
import fabricArm from '../assets/textures/fabric-arm.webp';
import fabricColor from '../assets/textures/fabric-color.webp';
import fabricNormal from '../assets/textures/fabric-normal.webp';
import wallArm from '../assets/textures/wall-arm.webp';
import wallColor from '../assets/textures/wall-color.webp';
import wallNormal from '../assets/textures/wall-normal.webp';
import woodArm from '../assets/textures/wood-arm.webp';
import woodColor from '../assets/textures/wood-color.webp';
import woodNormal from '../assets/textures/wood-normal.webp';
import { light, surface } from './palette';
import { REALISTIC } from './realism';
import type { Kit, Triple } from './shapes';
import { brushed, dice, dressWithPhotos, laminate, painted, posters, relief, screens, speckle, tactics, tile, woodGrain } from './textures';

/** Longueur couverte par chaque photo. */
const WALL_METERS = 3;
const WOOD_METERS = 1.8;
const FABRIC_METERS = 0.3;

/** Le relief d'un mur peint, sans sa couleur. */
export function plaster(material: PBRMaterial): void {
  dressWithPhotos(material, { normal: wallNormal, arm: wallArm }, 1, 1, WALL_METERS);
}

export type Materials = ReturnType<typeof createMaterials>;

/** Les matières du mobilier, communes à tous les lieux. La teinte est donnée objet par objet, sauf pour les lumières et les images. */
export function createMaterials(scene: Scene) {
  const plain = (name: string, roughness: number, metallic = 0) => {
    const material = surface(scene, '#ffffff', { roughness, metallic });
    material.name = name;
    return material;
  };
  const picture = (name: string, texture: ReturnType<typeof painted>, roughness: number, power: number) => {
    const material = plain(name, roughness);
    material.albedoTexture = texture;
    if (power > 0) {
      material.albedoColor = Color3.Black();
      material.emissiveTexture = texture;
      material.emissiveColor = Color3.White();
      material.emissiveIntensity = power;
    }
    return material;
  };

  const wall = plain('wall', 0.92);
  if (REALISTIC) dressWithPhotos(wall, { color: wallColor, normal: wallNormal, arm: wallArm }, 1, 1, WALL_METERS);
  else wall.bumpTexture = relief(scene, 'plaster', 512, 1.6, speckle(5000, 5));
  const wood = plain('wood', REALISTIC ? 0.9 : 0.48);
  const fabric = plain('fabric', REALISTIC ? 1.4 : 1);
  if (REALISTIC) {
    dressWithPhotos(wood, { color: woodColor, normal: woodNormal, arm: woodArm }, 1, 1, WOOD_METERS);
    dressWithPhotos(fabric, { color: fabricColor, normal: fabricNormal, arm: fabricArm }, 1, 1, FABRIC_METERS);
  } else {
    wood.albedoTexture = tile(painted(scene, 'wood', 1024, 512, woodGrain), 1, 1, 1);
    fabric.bumpTexture = relief(scene, 'weave', 256, 2.5, speckle(6000, 1.6));
    fabric.bumpTexture.level = 0.7;
  }
  const satin = plain('satin', 0.42);
  const metal = plain('metal', 0.34, 1);
  // Façades et plateaux : le même satiné, plus mat, avec les fibres et le grain d'un stratifié.
  const laminated = plain('laminate', REALISTIC ? 0.5 : 0.42);
  if (REALISTIC) {
    laminated.albedoTexture = tile(painted(scene, 'fibres', 1024, 1024, laminate), 1, 1, 0.8);
    laminated.bumpTexture = tile(relief(scene, 'grain', 512, 0.9, speckle(16000, 1.2)), 1, 1, 0.16);
    laminated.bumpTexture.level = 0.5;
    metal.bumpTexture = tile(relief(scene, 'brushed', 512, 1.1, brushed), 1, 1, 0.12);
    metal.bumpTexture.level = 0.4;
  }
  const leaf = plain('leaf', 0.42);
  leaf.backFaceCulling = false;
  leaf.twoSidedLighting = true;
  const water = plain('water', 0.08);
  water.alpha = 0.45;

  return {
    wall,
    wood,
    fabric,
    leaf,
    water,
    matte: plain('matte', 0.85),
    satin,
    laminate: laminated,
    gloss: plain('gloss', 0.14),
    metal,
    screens: picture('screens', painted(scene, 'screens', 1024, 640, screens), 0.25, 1.15),
    posters: picture('posters', painted(scene, 'posters', 1536, 720, posters), 0.5, 0),
    board: picture('board', painted(scene, 'tactics', 1100, 650, tactics), 0.28, 0),
    bulb: light(scene, '#ffbf85', 3.2),
    shade: light(scene, '#ffa765', 1.5),
    neon: light(scene, '#ff5a7d', 3.6),
  };
}

function book(kit: Kit, m: Materials, hex: string, [w, h, d]: Triple, position: Triple, rotation?: Triple): void {
  const at = kit.at(position, rotation);
  at.box(m.matte, hex, [w, h, d], [0, 0, 0], 0.004);
  at.box(m.matte, '#efe7d6', [w * 0.72, h * 0.95, d], [0, 0, -0.004], 0.002);
}

const SPINES = ['#b5485d', '#33406f', '#d8b25e', '#5b7f6b', '#7a5aa8', '#e3d7c3', '#2c2f45', '#a56a48'] as const;

/** Rangée de livres debout, la dernière penchée. */
function books(kit: Kit, m: Materials, seed: number, count: number, [x, y, z]: Triple): void {
  const random = dice(seed);
  let left = x;
  for (let i = 0; i < count; i++) {
    const w = random.between(0.022, 0.05);
    const h = random.between(0.19, 0.27);
    const last = i === count - 1;
    book(kit, m, random.pick(SPINES), [w, h, random.between(0.14, 0.18)], [left + w / 2 + (last ? 0.035 : 0), y + h / 2, z], last ? [0, 0, 0.24] : undefined);
    left += w + 0.003;
  }
}

function mug(kit: Kit, m: Materials, hex: string, [x, y, z]: Triple): void {
  kit.turned(m.gloss, hex, [[0, 0], [0.032, 0], [0.037, 0.006], [0.038, 0.09], [0.034, 0.09], [0.033, 0.012], [0, 0.012]], [x, y, z], 20);
  kit.turned(m.gloss, '#2b1710', [[0, 0.072], [0.034, 0.072]], [x, y, z], 20);
  kit.add(CreateTorus('handle', { diameter: 0.052, thickness: 0.011, tessellation: 16 }, kit.scene), m.gloss, hex, [x + 0.045, y + 0.047, z], [Math.PI / 2, 0, 0]);
}

export interface DeskPlan {
  /** Image affichée, de 0 à 3. */
  screen: 0 | 1 | 2 | 3;
  accent: string;
  seed: number;
  lamp?: boolean;
}

/** Un bureau adossé au mur, vu depuis sa chaise : l'écran est au fond. */
export function desk(kit: Kit, m: Materials, { screen, accent, seed, lamp: lit = false }: DeskPlan): void {
  const random = dice(seed);
  const top = 0.74;
  kit.box(m.wood, '#c08a5a', [1.64, 0.036, 0.74], [0, top - 0.018, 0], 0.012);
  for (const x of [-0.74, 0.74]) {
    kit.box(m.metal, '#3b3d4a', [0.036, 0.7, 0.036], [x, 0.36, -0.3], 0.008);
    kit.box(m.metal, '#3b3d4a', [0.036, 0.7, 0.036], [x, 0.36, 0.3], 0.008);
    kit.box(m.metal, '#3b3d4a', [0.036, 0.036, 0.64], [x, 0.02, 0], 0.008);
  }
  kit.box(m.metal, '#3b3d4a', [1.46, 0.036, 0.03], [0, 0.66, 0.3], 0.008);

  // Caisson à tiroirs
  kit.box(m.satin, accent, [0.4, 0.52, 0.5], [0.5, 0.32, 0.06], 0.016);
  for (const y of [0.17, 0.33, 0.49]) {
    kit.box(m.satin, accent, [0.36, 0.14, 0.016], [0.5, y, -0.195], 0.007);
    kit.box(m.metal, '#d8d2c8', [0.12, 0.012, 0.018], [0.5, y + 0.04, -0.21], 0.005);
  }

  // Écran
  const monitor = kit.at([-0.16, top, 0.14], [0, random.between(-0.12, 0.12), 0]);
  monitor.turned(m.metal, '#8d8f9c', [[0, 0], [0.12, 0], [0.12, 0.008], [0.02, 0.014], [0.016, 0.2], [0, 0.2]], [0, 0, 0.04]);
  monitor.box(m.satin, '#23232d', [0.68, 0.41, 0.026], [0, 0.34, 0], 0.012, [-0.05, 0, 0]);
  const column = screen % 2;
  const row = 1 - Math.floor(screen / 2);
  monitor.picture(m.screens, [0.655, 0.385], [0, 0.34, -0.0145], [column / 2, row / 2, (column + 1) / 2, (row + 1) / 2], [-0.05, 0, 0]);

  // Clavier, souris
  const board = kit.at([-0.17, top, -0.17], [0, random.between(-0.06, 0.06), 0]);
  board.box(m.satin, '#d9d5de', [0.42, 0.014, 0.135], [0, 0.009, 0], 0.006);
  for (let line = 0; line < 4; line++) {
    for (let key = 0; key < 13; key++) {
      const cap = CreateBox('key', { width: 0.024, height: 0.008, depth: 0.023 }, kit.scene);
      board.add(cap, m.satin, line === 0 && key === 12 ? accent : '#f4f1f6', [-0.186 + key * 0.031, 0.02, 0.045 - line * 0.03]);
    }
  }
  const mouse = CreateIcoSphere('mouse', { radiusX: 0.03, radiusY: 0.017, radiusZ: 0.05, subdivisions: 3, flat: false }, kit.scene);
  kit.add(mouse, m.satin, '#f1eef4', [0.13, top + 0.012, -0.17]);

  mug(kit, m, random.pick(['#c4546e', '#f0e6d8', '#5b6aa5']), [-0.62, top, random.between(-0.16, -0.04)]);
  for (let i = 0; i < 5; i++) {
    kit.box(m.matte, '#f3eee4', [0.21, 0.004, 0.29], [0.42, top + 0.003 + i * 0.0045, -0.1], 0.0015, [0, random.between(-0.18, 0.18), 0]);
  }
  book(kit, m, random.pick(SPINES), [0.036, 0.24, 0.17], [0.44, top + 0.043, 0.2], [0, 0.3, Math.PI / 2]);
  book(kit, m, random.pick(SPINES), [0.03, 0.22, 0.16], [0.43, top + 0.077, 0.2], [0, 0.05, Math.PI / 2]);

  if (lit) {
    kit.turned(m.metal, '#c9a26a', [[0, 0], [0.075, 0], [0.075, 0.012], [0.012, 0.02], [0, 0.02]], [0.68, top, 0.2]);
    kit.tube(m.metal, '#c9a26a', [[0.68, top + 0.01, 0.2], [0.72, top + 0.26, 0.22], [0.56, top + 0.45, 0.13]], 0.008);
    const head = kit.at([0.53, top + 0.44, 0.11], [0.2, 0, 0.35]);
    head.turned(m.satin, accent, [[0.085, -0.07], [0.05, 0.02], [0.02, 0.045], [0, 0.045]], [0, 0, 0]);
    head.turned(m.bulb, '#ffffff', [[0, -0.06], [0.028, -0.045], [0.028, -0.01], [0, 0]], [0, 0, 0], 14);
  } else {
    succulent(kit, m, seed, [0.7, top, 0.24], 0.8);
  }
}

export function chair(kit: Kit, m: Materials, hex: string): void {
  kit.box(m.fabric, hex, [0.5, 0.085, 0.48], [0, 0.48, 0], 0.036);
  // Le dossier est côté pièce, un peu incliné.
  kit.box(m.fabric, hex, [0.45, 0.5, 0.06], [0, 0.86, -0.25], 0.028, [0.14, 0, 0]);
  kit.tube(m.metal, '#8b8d99', [[0, 0.44, -0.14], [0, 0.46, -0.27], [0, 0.72, -0.27]], 0.016);
  for (const x of [-0.28, 0.28]) {
    kit.tube(m.metal, '#8b8d99', [[x * 0.8, 0.44, 0], [x, 0.46, 0], [x, 0.66, -0.02]], 0.011);
    kit.box(m.satin, '#26262f', [0.05, 0.026, 0.25], [x, 0.67, 0], 0.012);
  }
  kit.turned(m.metal, '#8b8d99', [[0.028, 0.09], [0.028, 0.28], [0.018, 0.28], [0.018, 0.45]], [0, 0, 0], 14);
  for (let i = 0; i < 5; i++) {
    const leg = kit.at([0, 0, 0], [0, (i * 2 * Math.PI) / 5 + 0.3, 0]);
    leg.box(m.metal, '#8b8d99', [0.27, 0.028, 0.04], [0.145, 0.088, 0], 0.01, [0, 0, -0.08]);
    leg.add(CreateIcoSphere('wheel', { radius: 0.032, subdivisions: 2, flat: false }, kit.scene), m.satin, '#1d1d25', [0.27, 0.034, 0]);
  }
}

/** Feuille courbée, pliée le long de sa nervure. */
function blade(kit: Kit, m: Materials, hex: string, length: number, width: number, droop: number, base: Triple, yaw: number, lift: number): void {
  const steps = 8;
  const sides: Vector3[][] = [[], [], []];
  let y = 0;
  let out = 0;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = lift - droop * t;
    if (i > 0) {
      y += (Math.sin(angle) * length) / steps;
      out += (Math.cos(angle) * length) / steps;
    }
    // Effilée aux deux bouts, plus large au premier tiers.
    const half = (width / 2) * Math.sin(Math.PI * t ** 0.75) ** 0.8;
    const fold = 0.3 * half;
    sides[0]!.push(new Vector3(out, y + fold, -half));
    sides[1]!.push(new Vector3(out, y, 0));
    sides[2]!.push(new Vector3(out, y + fold, half));
  }
  kit.add(CreateRibbon('leaf', { pathArray: sides }, kit.scene), m.leaf, hex, base, [0, yaw, 0]);
}

const GREENS = ['#3f7d4e', '#4f8f56', '#2f6a4a', '#5f9a58'] as const;

function succulent(kit: Kit, m: Materials, seed: number, [x, y, z]: Triple, size = 1): void {
  const random = dice(seed);
  kit.turned(m.satin, random.pick(['#e9dfd0', '#5a5f8f', '#a5566a']), [[0, 0], [0.042 * size, 0], [0.056 * size, 0.09 * size], [0.048 * size, 0.09 * size], [0.046 * size, 0.075 * size], [0, 0.075 * size]], [x, y, z], 18);
  for (let i = 0; i < 13; i++) {
    blade(kit, m, random.pick(GREENS), random.between(0.09, 0.16) * size, 0.035 * size, random.between(0.2, 1), [x, y + 0.075 * size, z], i * 2.4, random.between(0.5, 1.45));
  }
}

/** Grande plante verte, en pot posé sur pieds. */
export function plant(kit: Kit, m: Materials, seed: number, size: number): void {
  const random = dice(seed);
  const s = size;
  kit.turned(m.satin, '#d9cdbd', [[0, 0.12 * s], [0.15 * s, 0.12 * s], [0.2 * s, 0.18 * s], [0.22 * s, 0.46 * s], [0.2 * s, 0.46 * s], [0.19 * s, 0.4 * s], [0, 0.4 * s]], [0, 0, 0], 32);
  kit.turned(m.matte, '#2a1d18', [[0, 0.41 * s], [0.195 * s, 0.41 * s]], [0, 0, 0], 20);
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2 + 0.6;
    kit.tube(m.wood, '#8a5d3b', [[0.2 * s * Math.cos(angle), 0, 0.2 * s * Math.sin(angle)], [0.16 * s * Math.cos(angle), 0.2 * s, 0.16 * s * Math.sin(angle)]], 0.014 * s);
  }
  for (let i = 0; i < 26; i++) {
    const height = random.between(0.1, 0.75) * s;
    const yaw = i * 2.4 + random.between(-0.3, 0.3);
    const reach = random.between(0.03, 0.12) * s;
    const foot: Triple = [0, 0.4 * s, 0];
    const knee: Triple = [reach * Math.cos(yaw), 0.4 * s + height, -reach * Math.sin(yaw)];
    kit.tube(m.leaf, '#4d6b3c', [foot, [knee[0] * 0.4, 0.4 * s + height * 0.6, knee[2] * 0.4], knee], 0.0065 * s);
    blade(kit, m, random.pick(GREENS), random.between(0.34, 0.52) * s, random.between(0.15, 0.22) * s, random.between(0.8, 1.7), knee, yaw, random.between(0.5, 1.3));
  }
}

/** Buffet bas sous le tableau : café, tasses et la coupe du bureau. */
export function sideboard(kit: Kit, m: Materials): void {
  const [w, h, d] = [2.1, 0.56, 0.42];
  kit.box(m.wood, '#a8703f', [w, h, d], [0, 0.16 + h / 2, 0], 0.014);
  for (const x of [-0.95, 0.95]) for (const z of [-0.14, 0.14]) kit.turned(m.metal, '#c9a26a', [[0.012, 0], [0.02, 0.17]], [x, 0, z], 12);
  // Façade à lattes
  for (let i = 0; i < 44; i++) kit.box(m.wood, '#c08a5a', [0.03, h - 0.07, 0.02], [-w / 2 + 0.055 + i * 0.0463, 0.16 + h / 2, -d / 2 - 0.006], 0.008);
  const top = 0.16 + h;

  // Machine à café
  const coffee = kit.at([-0.72, top, 0.02]);
  coffee.box(m.satin, '#2b2c38', [0.26, 0.035, 0.3], [0, 0.018, 0], 0.012);
  coffee.box(m.satin, '#2b2c38', [0.26, 0.36, 0.13], [0, 0.19, 0.085], 0.02);
  coffee.box(m.satin, '#b5485d', [0.26, 0.11, 0.3], [0, 0.35, 0], 0.024);
  coffee.turned(m.metal, '#d6d6dc', [[0.012, 0.24], [0.018, 0.3]], [0, 0, -0.06], 12);
  mug(coffee, m, '#f0e6d8', [0, 0.036, -0.06]);
  coffee.turned(m.bulb, '#ffffff', [[0, 0], [0.007, 0.002], [0, 0.006]], [0.09, 0.4, -0.12], 8);
  mug(kit, m, '#5b6aa5', [-0.42, top, -0.05]);
  mug(kit, m, '#f0e6d8', [-0.31, top, 0.05]);

  // Coupe
  const cup = kit.at([0.06, top, 0.02]);
  cup.box(m.wood, '#5b3a2a', [0.13, 0.05, 0.13], [0, 0.025, 0], 0.008);
  cup.turned(m.metal, '#e2b04a', [[0, 0.05], [0.045, 0.05], [0.014, 0.085], [0.012, 0.12], [0.05, 0.15], [0.078, 0.21], [0.084, 0.28], [0.078, 0.28], [0.07, 0.21], [0, 0.16]], [0, 0, 0], 32);
  for (const side of [-1, 1]) {
    cup.add(CreateTorus('ear', { diameter: 0.075, thickness: 0.012, tessellation: 20 }, kit.scene), m.metal, '#e2b04a', [side * 0.092, 0.22, 0], [Math.PI / 2, 0, 0]);
  }

  books(kit, m, 6, 7, [0.38, top, 0.05]);
  succulent(kit, m, 12, [0.88, top, 0], 1.5);
}

export function whiteboard(kit: Kit, m: Materials): void {
  const [w, h] = [2.1, 1.24];
  kit.picture(m.board, [w, h], [0, 0, -0.032]);
  kit.box(m.satin, '#c9c6d2', [w + 0.05, h + 0.05, 0.02], [0, 0, -0.012], 0.006);
  for (const y of [-1, 1]) kit.box(m.satin, '#c9c6d2', [w + 0.08, 0.03, 0.045], [0, (y * (h + 0.03)) / 2, -0.022], 0.008);
  for (const x of [-1, 1]) kit.box(m.satin, '#c9c6d2', [0.03, h + 0.06, 0.045], [(x * (w + 0.03)) / 2, 0, -0.022], 0.008);
  kit.box(m.satin, '#c9c6d2', [0.7, 0.016, 0.08], [0.3, -h / 2 - 0.02, -0.07], 0.005);
  ['#d2432f', '#2b5fa8', '#3f7d4e'].forEach((hex, i) => kit.box(m.satin, hex, [0.12, 0.018, 0.018], [0.1 + i * 0.16, -h / 2 - 0.003, -0.08], 0.008));
  const notes: [string, number, number, number][] = [['#f6d365', -0.88, 0.42, 0.06], ['#f29ab0', -0.74, 0.44, -0.08], ['#b9a5ea', -0.87, 0.27, -0.05], ['#f6d365', 0.88, -0.42, 0.07]];
  for (const [hex, x, y, turn] of notes) kit.box(m.matte, hex, [0.115, 0.115, 0.004], [x, y, -0.036], 0.0015, [0.05, 0, turn]);
}

export function filingCabinet(kit: Kit, m: Materials): void {
  kit.box(m.satin, '#5d5f86', [0.78, 1.08, 0.46], [0, 0.55, 0], 0.018);
  for (const y of [0.21, 0.55, 0.89]) {
    kit.box(m.satin, '#6a6c95', [0.71, 0.3, 0.02], [0, y, -0.235], 0.01);
    kit.box(m.metal, '#d8d2c8', [0.2, 0.018, 0.03], [0, y + 0.06, -0.255], 0.008);
    kit.box(m.matte, '#efe7d6', [0.12, 0.045, 0.006], [0, y - 0.03, -0.247], 0.002);
  }
  books(kit, m, 19, 6, [-0.32, 1.09, 0.02]);
  succulent(kit, m, 27, [0.2, 1.09, 0], 1.7);
}

export function waterCooler(kit: Kit, m: Materials): void {
  kit.box(m.satin, '#e6e1ea', [0.34, 0.96, 0.34], [0, 0.48, 0], 0.03);
  kit.box(m.satin, '#3a3b4a', [0.24, 0.2, 0.02], [0, 0.72, -0.165], 0.01);
  for (const [x, hex] of [[-0.05, '#c4546e'], [0.05, '#5b6aa5']] as const) kit.box(m.gloss, hex, [0.028, 0.03, 0.04], [x, 0.76, -0.18], 0.008);
  kit.turned(m.water, '#dfe6ff', [[0.06, 0.96], [0.075, 1.0], [0.135, 1.05], [0.14, 1.16], [0.132, 1.18], [0.14, 1.2], [0.14, 1.32], [0.12, 1.36], [0, 1.365]], [0, 0, 0], 32);
}

export function shelf(kit: Kit, m: Materials, seed: number, width: number): void {
  kit.box(m.wood, '#a8703f', [width, 0.032, 0.24], [0, 0, 0], 0.009);
  for (const x of [-1, 1]) kit.box(m.metal, '#3b3d4a', [0.02, 0.14, 0.2], [x * (width / 2 - 0.12), -0.08, 0.01], 0.006);
  books(kit, m, seed, 9, [-width / 2 + 0.06, 0.016, 0.02]);
  books(kit, m, seed + 40, 5, [width / 2 - 0.34, 0.016, 0.02]);
  succulent(kit, m, seed + 7, [0.05 * width, 0.016, 0], 1.25);
}

/** Affiche encadrée, choisie dans la planche de trois. */
export function poster(kit: Kit, m: Materials, index: 0 | 1 | 2, height: number): void {
  const width = height * (512 / 720);
  kit.box(m.wood, '#4a3428', [width + 0.06, height + 0.06, 0.03], [0, 0, 0], 0.008);
  kit.picture(m.posters, [width, height], [0, 0, -0.0165], [index / 3, 0, (index + 1) / 3, 1]);
}

export function floorLamp(kit: Kit, m: Materials): void {
  for (let i = 0; i < 3; i++) {
    const angle = (i * 2 * Math.PI) / 3 + 0.5;
    kit.tube(m.wood, '#a8703f', [[0.27 * Math.cos(angle), 0, 0.27 * Math.sin(angle)], [0.02 * Math.cos(angle), 1.36, 0.02 * Math.sin(angle)]], 0.014);
  }
  kit.turned(m.shade, '#ffffff', [[0.25, 1.3], [0.19, 1.68]], [0, 0, 0], 40);
  kit.turned(m.bulb, '#ffffff', [[0, 1.42], [0.045, 1.46], [0.045, 1.52], [0, 1.57]], [0, 0, 0], 16);
}

/** Globe suspendu. Sa lumière est ajoutée à part, une seule pour plusieurs globes. */
export function globe(kit: Kit, m: Materials, radius: number, ceiling: number): void {
  kit.add(CreateIcoSphere('globe', { radius, subdivisions: 6, flat: false }, kit.scene), m.bulb, '#ffffff');
  kit.turned(m.metal, '#c9a26a', [[radius * 0.45, radius * 0.86], [radius * 0.4, radius * 1.15], [0.006, radius * 1.3], [0.006, ceiling]], [0, 0, 0], 16);
}

/** Enseigne : un ballon part en cloche vers la poubelle. */
export function neonSign(kit: Kit, m: Materials): void {
  const curve = (count: number, point: (t: number) => Triple) => Array.from({ length: count + 1 }, (_, i) => point(i / count));
  const r = 0.011;
  kit.tube(m.neon, '#ffffff', [[0.16, 0.06, 0], [0.2, -0.3, 0], [0.42, -0.3, 0], [0.46, 0.06, 0]], r);
  kit.tube(m.neon, '#ffffff', [[0.11, 0.09, 0], [0.51, 0.09, 0]], r);
  kit.tube(m.neon, '#ffffff', curve(24, (t) => [-0.42 + 0.7 * t, -0.02 + 1.55 * t * (1 - t) + 0.1 * t, 0]), r);
  kit.tube(m.neon, '#ffffff', curve(28, (t) => [-0.5 + 0.1 * Math.cos(2 * Math.PI * t), -0.12 + 0.1 * Math.sin(2 * Math.PI * t), 0]), r);
}
