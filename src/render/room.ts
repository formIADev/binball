import { MirrorTexture } from '@babylonjs/core/Materials/Textures/mirrorTexture';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import carpetArm from '../assets/textures/carpet-arm.webp';
import carpetNormal from '../assets/textures/carpet-normal.webp';
import parquetArm from '../assets/textures/parquet-arm.webp';
import parquetPhoto from '../assets/textures/parquet-color.webp';
import parquetNormal from '../assets/textures/parquet-normal.webp';
import { ROOM } from '../sim/config';
import { ROOM_FURNITURE, type Obstacle } from '../sim/field';
import { buildCity } from './city';
import {
  chair, desk, filingCabinet, floorLamp, globe, neonSign, plant, poster, shelf, sideboard, waterCooler, whiteboard,
  type Materials,
} from './furniture';
import { surface } from './palette';
import { ATMOSPHERE, REALISTIC } from './realism';
import type { Stage } from './scene';
import { createKit, type Kit, type Triple } from './shapes';
import { dressWithPhotos, painted, PARQUET_METERS, parquetColor, parquetGloss, parquetHeight, relief, rug, tile } from './textures';

/** Sol prolongé vers la caméra : le mur proche existe dans la simulation, mais n'est pas affiché. */
const FRONT_OVERHANG = 5;
/** Plus haut que le plafond de la simulation, pour que la caméra n'en voie pas le bord. */
const WALL_HEIGHT = 8;
const WINDOW = { left: -4.75, right: -0.75, bottom: 1.05, top: 3.1 } as const;
/** Le tapis reste à l'intérieur du cercle des joueurs. */
const RUG_RADIUS = 2.45;

/** La photo du parquet couvre cette longueur. */
const PARQUET_PHOTO_METERS = 3.4;
/** Laine du tapis : le relief de la moquette, à une échelle plus fine. */
const WOOL_METERS = 0.7;
/** La photo vient d'un parquet presque miroir : on le veut seulement satiné. */
const PARQUET_ROUGHNESS = 3.4;

const TRIM = '#6b4a38';

/** Où poser un meuble de `ROOM_FURNITURE`. */
const spot = ({ min, max }: Obstacle): Triple => [(min.x + max.x) / 2, 0, (min.z + max.z) / 2];

/**
 * Un bureau le soir, après le départ des autres. Le mobilier longe les murs, hors de la zone de jeu. Ce qui
 * est posé au sol vient de `ROOM_FURNITURE`, que la simulation utilise aussi.
 */
export function buildRoom({ scene, shadows }: Stage, m: Materials): void {
  const { halfX, halfZ } = ROOM;
  const { kit, finish } = createKit(scene);
  const quarter = Math.PI / 2;
  const furniture = ROOM_FURNITURE;

  buildShell(kit, m);
  buildCity(scene);

  // Mur du fond, sous la fenêtre
  desk(kit.at(spot(furniture.backLeftDesk)), m, { screen: 0, accent: '#5b6aa5', seed: 30, lamp: true });
  chair(kit.at(spot(furniture.backLeftChair), [0, 0.25, 0]), m, '#46548a');
  desk(kit.at(spot(furniture.backDesk)), m, { screen: 1, accent: '#a5566a', seed: 31 });
  chair(kit.at(spot(furniture.backChair), [0, -0.35, 0]), m, '#6d5a94');
  globe(kit.at([-3.3, 2.62, halfZ - 0.55]), m, 0.15, WALL_HEIGHT - 2.62);
  globe(kit.at([-1.95, 2.78, halfZ - 0.55]), m, 0.11, WALL_HEIGHT - 2.78);

  // Mur du fond, à droite
  whiteboard(kit.at([2, 2.05, halfZ]), m);
  sideboard(kit.at(spot(furniture.sideboard)), m);
  waterCooler(kit.at(spot(furniture.waterCooler)), m);
  filingCabinet(kit.at(spot(furniture.filingCabinet)), m);
  neonSign(kit.at([4.05, 2.35, halfZ - 0.05]), m);
  floorLamp(kit.at(spot(furniture.floorLamp)), m);

  // Murs latéraux
  desk(kit.at(spot(furniture.leftDesk), [0, -quarter, 0]), m, { screen: 2, accent: '#5b7f6b', seed: 52 });
  chair(kit.at(spot(furniture.leftChair), [0, -quarter - 0.3, 0]), m, '#4c7566');
  desk(kit.at(spot(furniture.rightDesk), [0, quarter, 0]), m, { screen: 3, accent: '#7a5aa8', seed: 53, lamp: true });
  chair(kit.at(spot(furniture.rightChair), [0, quarter + 0.3, 0]), m, '#6d5a94');
  const leftWall = kit.at([-halfX, 0, 0], [0, -quarter, 0]);
  poster(leftWall.at([2.2, 1.9, -0.02]), m, 0, 1);
  poster(leftWall.at([3.1, 1.9, -0.02]), m, 1, 1);
  const rightWall = kit.at([halfX, 0, 0], [0, quarter, 0]);
  shelf(rightWall.at([-2.55, 1.62, -0.13]), m, 3, 1.5);
  shelf(rightWall.at([-2.55, 2.1, -0.13]), m, 5, 1.5);
  poster(rightWall.at([-0.7, 1.9, -0.02]), m, 2, 1);

  plant(kit.at(spot(furniture.backPlant)), m, 2, 1.15);
  plant(kit.at(spot(furniture.leftPlant)), m, 4, 1.35);
  plant(kit.at(spot(furniture.rightPlant)), m, 6, 1.25);

  const lights = [m.bulb, m.shade, m.neon, m.screens];
  for (const mesh of finish()) {
    if (mesh.material !== m.wall && !lights.includes(mesh.material as (typeof lights)[number])) shadows.addShadowCaster(mesh);
    // Rasante sur les murs, l'ombre aux bords nets y dessinerait des hachures.
    if (REALISTIC && mesh.material === m.wall) mesh.receiveShadows = false;
  }
  buildRug(scene);
  buildFloor(scene);
}

/** Murs, plinthes et fenêtre. */
function buildShell(kit: Kit, m: Materials): void {
  const { halfX, halfZ } = ROOM;
  const depth = 2 * halfZ + FRONT_OVERHANG;
  const thick = 0.3;
  const { left, right, bottom, top } = WINDOW;
  const middle = halfZ + thick / 2;
  const wall = (x0: number, x1: number, y0: number, y1: number) =>
    kit.box(m.wall, ATMOSPHERE.wall, [x1 - x0, y1 - y0, thick], [(x0 + x1) / 2, (y0 + y1) / 2, middle], 0.002);
  wall(-halfX - thick, left, 0, WALL_HEIGHT);
  wall(right, halfX + thick, 0, WALL_HEIGHT);
  wall(left, right, 0, bottom);
  wall(left, right, top, WALL_HEIGHT);
  kit.box(m.satin, TRIM, [2 * halfX, 0.12, 0.024], [0, 0.06, halfZ - 0.012], 0.006);
  for (const side of [-1, 1]) {
    kit.box(m.wall, ATMOSPHERE.sideWall, [thick, WALL_HEIGHT, depth], [side * (halfX + thick / 2), WALL_HEIGHT / 2, -FRONT_OVERHANG / 2], 0.002);
    kit.box(m.satin, TRIM, [0.024, 0.12, depth], [side * (halfX - 0.012), 0.06, -FRONT_OVERHANG / 2], 0.006);
  }

  // Châssis d'atelier : quatre travées, une traverse
  const [width, height] = [right - left, top - bottom];
  const [x, y] = [(left + right) / 2, (bottom + top) / 2];
  const frame = '#2a2a36';
  for (let i = 0; i <= 4; i++) {
    const bar = i % 4 ? 0.035 : 0.06;
    kit.box(m.satin, frame, [bar, height, 0.07], [left + (width * i) / 4, y, halfZ + 0.12], 0.008);
  }
  for (const [at, bar] of [[bottom, 0.06], [bottom + height * 0.68, 0.035], [top, 0.06]] as const) {
    kit.box(m.satin, frame, [width, bar, 0.07], [x, at, halfZ + 0.12], 0.008);
  }
  kit.box(m.wood, '#a8703f', [width + 0.16, 0.04, 0.3], [x, bottom - 0.01, halfZ + 0.07], 0.012);
}

function buildRug(scene: Scene): void {
  const top = CreateDisc('rug', { radius: RUG_RADIUS, tessellation: 96 }, scene);
  top.rotation.x = Math.PI / 2;
  top.position.y = 0.012;
  const wool = surface(scene, '#ffffff', { roughness: 1 });
  if (REALISTIC) dressWithPhotos(wool, { normal: carpetNormal, arm: carpetArm }, 2 * RUG_RADIUS, 2 * RUG_RADIUS, WOOL_METERS);
  wool.albedoTexture = painted(scene, 'rug', 2048, 2048, rug);
  top.material = wool;
  const hem = CreateTorus('hem', { diameter: 2 * RUG_RADIUS, thickness: 0.024, tessellation: 96 }, scene);
  hem.material = surface(scene, '#343d66', { roughness: 1 });
  for (const mesh of [top, hem]) {
    mesh.receiveShadows = true;
    mesh.freezeWorldMatrix();
  }
}

/** Parquet ciré : un vrai miroir au sol, flouté par la rugosité des lames. */
function buildFloor(scene: Scene): Mesh {
  const [width, depth] = [2 * ROOM.halfX, 2 * ROOM.halfZ + FRONT_OVERHANG];
  const floor = CreateGround('floor', { width, height: depth }, scene);
  floor.position.z = -FRONT_OVERHANG / 2;
  floor.receiveShadows = true;
  floor.freezeWorldMatrix();

  const oak = surface(scene, '#ffffff', { roughness: REALISTIC ? PARQUET_ROUGHNESS : 1 });
  oak.name = 'parquet';
  if (REALISTIC) {
    dressWithPhotos(oak, { color: parquetPhoto, normal: parquetNormal, arm: parquetArm }, width, depth, PARQUET_PHOTO_METERS);
  } else {
    const cover = <T extends Parameters<typeof tile>[0]>(texture: T) => tile(texture, width, depth, PARQUET_METERS);
    oak.albedoTexture = cover(painted(scene, 'parquet', 2048, 2048, parquetColor));
    oak.bumpTexture = cover(relief(scene, 'parquet-relief', 1024, 0.7, parquetHeight));
    oak.metallicTexture = cover(painted(scene, 'parquet-gloss', 512, 512, parquetGloss));
    oak.useRoughnessFromMetallicTextureGreen = true;
    oak.useRoughnessFromMetallicTextureAlpha = false;
    oak.useMetallnessFromMetallicTextureBlue = true;
  }

  const mirror = new MirrorTexture('mirror', 1024, scene, true);
  mirror.mirrorPlane = new Plane(0, -1, 0, 0);
  // Ni les repères de jeu, qui ne sont pas des objets de la pièce, ni les écrans : coupés par
  // les bureaux et le tapis, leurs reflets ressemblent à des éclats de verre.
  mirror.renderListPredicate = (mesh) => mesh !== floor && !/^(signal|screens)/.test(mesh.material?.name ?? '');
  oak.reflectionTexture = mirror;
  oak.environmentIntensity = ATMOSPHERE.floorReflection;
  floor.material = oak;
  return floor;
}
