import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { nextRandom } from '../sim/rng';

type Painter = (ctx: CanvasRenderingContext2D, width: number, height: number) => void;

/** Tirage reproductible : le décor est le même à chaque partie. */
export function dice(seed: number) {
  const holder = { rng: seed };
  const next = () => nextRandom(holder);
  return {
    next,
    between: (low: number, high: number) => low + (high - low) * next(),
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!,
  };
}

export function painted(scene: Scene, name: string, width: number, height: number, paint: Painter): DynamicTexture {
  const texture = new DynamicTexture(name, { width, height }, scene, true);
  paint(texture.getContext() as CanvasRenderingContext2D, width, height);
  texture.update();
  texture.anisotropicFilteringLevel = 16;
  return texture;
}

/** Photos d'une même matière : couleur, relief, puis occlusion, rugosité et métal dans une seule image. */
export interface Photos {
  /** Absente, la matière garde sa couleur unie. */
  color?: string;
  normal: string;
  arm: string;
}

/** Habille un matériau de photos répétables, dont un exemplaire couvre `meters` mètres. */
export function dressWithPhotos(material: PBRMaterial, photos: Photos, width: number, depth: number, meters: number): void {
  const photo = (url: string) => {
    const texture = tile(new Texture(url, material.getScene()), width, depth, meters);
    texture.anisotropicFilteringLevel = 16;
    return texture;
  };
  if (photos.color) material.albedoTexture = photo(photos.color);
  material.bumpTexture = photo(photos.normal);
  // Relief au format OpenGL, alors que Babylon attend l'axe vertical dans l'autre sens.
  material.invertNormalMapY = true;
  material.metallicTexture = photo(photos.arm);
  material.metallic = 1;
  material.useAmbientOcclusionFromMetallicTextureRed = true;
  material.useRoughnessFromMetallicTextureGreen = true;
  material.useRoughnessFromMetallicTextureAlpha = false;
  material.useMetallnessFromMetallicTextureBlue = true;
}

/** Relief répétable calculé à partir d'un dessin en niveaux de gris : clair en haut, sombre en creux. */
export function relief(scene: Scene, name: string, size: number, depth: number, paint: Painter): DynamicTexture {
  const texture = painted(scene, name, size, size, (ctx) => {
    paint(ctx, size, size);
    const image = ctx.getImageData(0, 0, size, size);
    const { data } = image;
    const heights = new Float32Array(size * size);
    for (let i = 0; i < heights.length; i++) heights[i] = data[4 * i]! / 255;
    for (let y = 0; y < size; y++) {
      // L'image se répète : au-delà d'un bord, on reprend à l'autre.
      const row = y * size;
      const above = ((y + size - 1) % size) * size;
      const below = ((y + 1) % size) * size;
      for (let x = 0; x < size; x++) {
        const left = (x + size - 1) % size;
        const right = (x + 1) % size;
        const upLeft = heights[above + left]!;
        const upRight = heights[above + right]!;
        const downLeft = heights[below + left]!;
        const downRight = heights[below + right]!;
        // Pente lissée sur trois pixels, sinon les joints en biais deviennent des pointillés.
        const dx = ((upLeft - upRight + 2 * (heights[row + left]! - heights[row + right]!) + (downLeft - downRight)) * depth) / 4;
        const dy = ((upLeft - downLeft + 2 * (heights[above + x]! - heights[below + x]!) + (upRight - downRight)) * depth) / 4;
        const scale = 127.5 / Math.hypot(dx, dy, 1);
        const i = 4 * (row + x);
        data[i] = 127.5 + dx * scale;
        data[i + 1] = 127.5 + dy * scale;
        data[i + 2] = 127.5 + scale;
        data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  });
  return tile(texture, 1, 1, 1);
}

/** Film plastique froissé : des facettes inclinées en tous sens, posées les unes sur les autres. */
export function crumple(count: number): Painter {
  const random = dice(23);
  return (ctx, width, height) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < count; i++) {
      const [x, y, size, turn] = [random.between(0, width), random.between(0, height), random.between(0.03, 0.13) * width, random.between(0, 2 * Math.PI)];
      const corners = [0, 1, 2].map((k) => turn + (2 * Math.PI * k) / 3 + random.between(-0.6, 0.6)).map((angle) => [size * Math.cos(angle), size * Math.sin(angle)] as const);
      const tone = random.next() < 0.5 ? '0 0 0' : '255 255 255';
      // Ce qui dépasse d'un bord revient par l'autre : l'image se répète.
      for (const dx of [-width, 0, width]) for (const dy of [-height, 0, height]) {
        if (x + dx < -size || x + dx > width + size || y + dy < -size || y + dy > height + size) continue;
        const slope = ctx.createLinearGradient(x + dx, y + dy, x + dx + corners[0]![0], y + dy + corners[0]![1]);
        slope.addColorStop(0, `rgb(${tone} / 0.22)`);
        slope.addColorStop(1, `rgb(${tone} / 0)`);
        ctx.fillStyle = slope;
        ctx.beginPath();
        for (const [cx, cy] of corners) ctx.lineTo(x + dx + cx, y + dy + cy);
        ctx.fill();
      }
    }
  };
}

/** Métal brossé : des rayures fines dans la longueur. */
export function brushed(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const random = dice(29);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 2600; i++) {
    const [x, y, length] = [random.between(0, width), random.between(0, height), random.between(0.2, 0.9) * width];
    ctx.fillStyle = `rgb(${random.next() < 0.5 ? '0 0 0' : '255 255 255'} / ${random.between(0.05, 0.2)})`;
    for (const dx of [0, -width]) ctx.fillRect(x + dx, y, length, 1);
  }
}

/** Stratifié : un voile de fibres, à peine plus sombres que le fond. */
export function laminate(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const random = dice(31);
  ctx.fillStyle = '#f6f6f6';
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 5200; i++) {
    const [x, y, length] = [random.between(0, width), random.between(0, height), random.between(0.02, 0.12) * width];
    ctx.fillStyle = `rgb(${random.next() < 0.6 ? '60 56 50' : '255 255 255'} / ${random.between(0.01, 0.05)})`;
    for (const dx of [0, -width]) ctx.fillRect(x + dx, y, length, random.between(1, 2.4));
  }
}

/** Répète une texture dont un exemplaire couvre `meters` mètres. */
export function tile<T extends Texture>(texture: T, width: number, depth: number, meters: number): T {
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.uScale = width / meters;
  texture.vScale = depth / meters;
  return texture;
}

/** Grain fin, pour les enduits et les tissus. */
export function speckle(amount: number, grain: number): Painter {
  return (ctx, width, height) => {
    const random = dice(11);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < amount; i++) {
      ctx.fillStyle = `rgb(${random.next() < 0.5 ? '255 255 255' : '0 0 0'} / ${random.between(0.04, 0.16)})`;
      ctx.beginPath();
      ctx.arc(random.between(0, width), random.between(0, height), random.between(0.5, 1) * grain, 0, 2 * Math.PI);
      ctx.fill();
    }
  };
}

/** Un motif de parquet couvre cette longueur. */
export const PARQUET_METERS = 3.2;
const COLUMNS = 8;
const PLANKS = 28;

/** Point de Hongrie : des colonnes de lames inclinées, une montante, une descendante. */
function chevrons(ctx: CanvasRenderingContext2D, size: number, lay: (column: number, plank: number, slope: number, width: number, pitch: number) => void): void {
  const width = size / COLUMNS;
  const pitch = size / PLANKS;
  const rise = 3 * pitch;
  for (let column = 0; column < COLUMNS; column++) {
    const [left, right] = column % 2 ? [rise, 0] : [0, rise];
    for (let plank = -3; plank < PLANKS; plank++) {
      ctx.save();
      ctx.translate(column * width, plank * pitch);
      ctx.beginPath();
      ctx.moveTo(0, left);
      ctx.lineTo(width, right);
      ctx.lineTo(width, right + pitch);
      ctx.lineTo(0, left + pitch);
      ctx.closePath();
      ctx.clip();
      // Une lame coupée par le bord du motif reprend la même teinte de l'autre côté.
      lay(column, (plank + PLANKS) % PLANKS, (right - left) / width, width, pitch);
      ctx.restore();
    }
  }
}

export function parquetColor(ctx: CanvasRenderingContext2D, size: number): void {
  chevrons(ctx, size, (column, plank, slope, width, pitch) => {
    const random = dice(column * 97 + plank * 13 + 5);
    ctx.fillStyle = `hsl(${random.between(22, 27)} ${random.between(21, 27)}% ${random.between(37, 43)}%)`;
    ctx.fillRect(0, 0, width, 5 * pitch);
    for (let i = 0; i < 26; i++) {
      const y = (slope < 0 ? 3 : 0) * pitch + random.between(0, pitch);
      ctx.strokeStyle = `rgb(${random.next() < 0.7 ? '30 16 10' : '214 170 130'} / ${random.between(0.03, 0.11)})`;
      ctx.lineWidth = random.between(0.6, 2.6);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.quadraticCurveTo(width / 2, y + (slope * width) / 2 + random.between(-5, 5), width, y + slope * width);
      ctx.stroke();
    }
  });
}

export function parquetHeight(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  chevrons(ctx, size, (column, plank, slope, width, pitch) => {
    const shade = dice(column * 97 + plank * 13 + 5).between(190, 235);
    ctx.fillStyle = `rgb(${shade} ${shade} ${shade})`;
    const [left, right] = slope > 0 ? [0, 3 * pitch] : [3 * pitch, 0];
    const gap = size / 600;
    ctx.beginPath();
    ctx.moveTo(gap, left + gap);
    ctx.lineTo(width - gap, right + gap);
    ctx.lineTo(width - gap, right + pitch - gap);
    ctx.lineTo(gap, left + pitch - gap);
    ctx.closePath();
    ctx.fill();
  });
}

/** Rugosité dans le vert, métal dans le bleu, comme l'attend le glTF. Chaque lame luit un peu différemment. */
export function parquetGloss(ctx: CanvasRenderingContext2D, size: number): void {
  chevrons(ctx, size, (column, plank, _slope, width, pitch) => {
    const rough = Math.round(dice(column * 31 + plank * 7 + 2).between(80, 125));
    ctx.fillStyle = `rgb(0 ${rough} 0)`;
    ctx.fillRect(0, 0, width, 5 * pitch);
  });
}

/** Moquette de bureau : des brins gris croisés, sans raccord visible. */
export function carpet(ctx: CanvasRenderingContext2D, size: number): void {
  const random = dice(21);
  ctx.fillStyle = '#8b847b';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 9000; i++) {
    const along = random.next() < 0.5;
    const [x, y] = [random.between(0, size), random.between(0, size)];
    const [w, h] = along ? [random.between(10, 34), 2.5] : [2.5, random.between(10, 34)];
    ctx.fillStyle = `rgb(${random.next() < 0.5 ? '35 33 32' : '190 184 176'} / ${random.between(0.08, 0.24)})`;
    // Ce qui dépasse d'un bord revient par l'autre.
    for (const dx of [0, -size]) for (const dy of [0, -size]) ctx.fillRect(x + dx, y + dy, w, h);
  }
}

/** Veines claires : la teinte vient de chaque meuble. */
export function woodGrain(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const random = dice(3);
  ctx.fillStyle = '#e4e4e4';
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 150; i++) {
    const y = random.between(0, height);
    const sway = random.between(-10, 10);
    ctx.strokeStyle = `rgb(${random.next() < 0.65 ? '70 45 30' : '255 255 255'} / ${random.between(0.05, 0.22)})`;
    ctx.lineWidth = random.between(0.6, 4);
    for (const shift of [-height, 0, height]) {
      ctx.beginPath();
      ctx.moveTo(0, y + shift);
      ctx.bezierCurveTo(width * 0.3, y + shift + sway, width * 0.7, y + shift - sway, width, y + shift);
      ctx.stroke();
    }
  }
}

const polygon = (ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, sides: number, turn: number) => {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const angle = turn + (i * 2 * Math.PI) / sides;
    ctx.lineTo(x + radius * Math.cos(angle), y + radius * Math.sin(angle));
  }
  ctx.closePath();
};

/** Le tapis reprend le dessin d'un ballon : un pentagone au centre, une couture vers chaque joueur. */
export function rug(ctx: CanvasRenderingContext2D, size: number): void {
  const half = size / 2;
  ctx.fillStyle = '#5a6796';
  ctx.fillRect(0, 0, size, size);
  ctx.save();
  ctx.translate(half, half);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Un joueur se tient au fond, en haut de l'image : une pointe du pentagone le vise.
  const towards = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / 5;
  ctx.strokeStyle = '#8290bd';
  ctx.lineWidth = size * 0.009;
  for (let i = 0; i < 5; i++) {
    const [cos, sin] = [Math.cos(towards(i)), Math.sin(towards(i))];
    ctx.beginPath();
    ctx.moveTo(cos * half * 0.3, sin * half * 0.3);
    ctx.lineTo(cos * half * 0.62, sin * half * 0.62);
    ctx.stroke();
    const next = towards(i + 1);
    ctx.beginPath();
    ctx.moveTo(cos * half * 0.62, sin * half * 0.62);
    ctx.lineTo(Math.cos((towards(i) + next) / 2) * half * 0.74, Math.sin((towards(i) + next) / 2) * half * 0.74);
    ctx.lineTo(Math.cos(next) * half * 0.62, Math.sin(next) * half * 0.62);
    ctx.stroke();
    ctx.fillStyle = '#4d5a8a';
    polygon(ctx, Math.cos(towards(i)) * half * 0.86, Math.sin(towards(i)) * half * 0.86, half * 0.24, 5, towards(i) + Math.PI);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = '#4d5a8a';
  polygon(ctx, 0, 0, half * 0.3, 5, towards(0));
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#343d66';
  ctx.lineWidth = half * 0.07;
  ctx.beginPath();
  ctx.arc(0, 0, half * 0.965, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.strokeStyle = '#c9b7a6';
  ctx.lineWidth = half * 0.012;
  ctx.beginPath();
  ctx.arc(0, 0, half * 0.915, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.restore();
  // Le tissage, en brins croisés.
  const random = dice(21);
  for (let i = 0; i < 90000; i++) {
    ctx.fillStyle = `rgb(${random.next() < 0.5 ? '255 240 225' : '14 16 40'} / ${random.between(0.04, 0.13)})`;
    const [x, y, length] = [random.between(0, size), random.between(0, size), random.between(4, 11)];
    if (i % 2) ctx.fillRect(x, y, length, 2);
    else ctx.fillRect(x, y, 2, length);
  }
}

/** Le schéma tactique du soir : cinq joueurs, une poubelle. */
export function tactics(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#eceef0';
  ctx.fillRect(0, 0, 1100, 650);
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';

  const spot = (i: number, radius: number) => {
    const angle = Math.PI / 2 + (i * 2 * Math.PI) / 5;
    return [550 + radius * 1.45 * Math.cos(angle), 335 + radius * Math.sin(angle)] as const;
  };
  ctx.strokeStyle = '#2b5fa8';
  for (let i = 0; i < 5; i++) {
    const [x, y] = spot(i, 235);
    ctx.beginPath();
    ctx.moveTo(x - 24, y - 24);
    ctx.lineTo(x + 24, y + 24);
    ctx.moveTo(x + 24, y - 24);
    ctx.lineTo(x - 24, y + 24);
    ctx.stroke();
  }
  ctx.setLineDash([22, 20]);
  ctx.beginPath();
  [0, 2, 4, 1].forEach((i, n) => {
    const [x, y] = spot(i, 185);
    if (n === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = '#d2432f';
  ctx.strokeRect(515, 300, 70, 78);
  ctx.beginPath();
  ctx.moveTo(500, 296);
  ctx.lineTo(600, 296);
  ctx.stroke();
}

/** Une case d'une image : `draw` y dessine depuis son coin, sans en déborder. */
function cell(ctx: CanvasRenderingContext2D, [x, y]: [number, number], [width, height]: [number, number], background: string, draw: () => void): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  draw();
  ctx.restore();
}

/** Quatre écrans dans une image : code, tableau de bord, tableur, match en cours. */
export function screens(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const random = dice(8);
  const w = width / 2;
  const h = height / 2;
  const panel = (index: number, background: string, draw: () => void) =>
    cell(ctx, [(index % 2) * w, Math.floor(index / 2) * h], [w, h], background, draw);

  panel(0, '#201a33', () => {
    ctx.fillStyle = '#2b2444';
    ctx.fillRect(0, 0, w * 0.17, h);
    for (let row = 0; row < 17; row++) {
      let x = w * (0.21 + 0.04 * random.pick([0, 1, 1, 2, 3]));
      for (let word = 0; word < random.between(1, 5); word++) {
        const length = random.between(16, 70);
        ctx.fillStyle = random.pick(['#f7a8c4', '#ffd48a', '#a6e3a1', '#c4b5fd', '#e8e3f5']);
        ctx.fillRect(x, 16 + row * (h / 18), length, 7);
        x += length + 9;
      }
    }
  });
  panel(1, '#f1ecf7', () => {
    ctx.fillStyle = '#7c5cc4';
    ctx.fillRect(0, 0, w, h * 0.12);
    for (let i = 0; i < 7; i++) {
      const bar = h * random.between(0.15, 0.55);
      ctx.fillStyle = i === 5 ? '#ff9e6b' : '#b7a3e6';
      ctx.fillRect(w * (0.07 + i * 0.075), h * 0.9 - bar, w * 0.05, bar);
    }
    [['#7c5cc4', 0.62], ['#ff9e6b', 0.25], ['#f2c14e', 0.13]].reduce((from, [color, share]) => {
      const to = from + Number(share) * 2 * Math.PI;
      ctx.strokeStyle = String(color);
      ctx.lineWidth = 26;
      ctx.beginPath();
      ctx.arc(w * 0.79, h * 0.52, h * 0.2, from, to);
      ctx.stroke();
      return to;
    }, -Math.PI / 2);
  });
  panel(2, '#fbf8f1', () => {
    ctx.fillStyle = '#3f7d5a';
    ctx.fillRect(0, 0, w, h * 0.1);
    for (let row = 1; row < 13; row++) {
      for (let column = 0; column < 7; column++) {
        ctx.fillStyle = column === 4 && row % 3 === 0 ? '#f6cfae' : row % 2 ? '#efeadd' : '#fbf8f1';
        ctx.fillRect((column * w) / 7 + 1, h * (0.1 + row * 0.07) + 1, w / 7 - 2, h * 0.07 - 2);
        ctx.fillStyle = '#8b8578';
        ctx.fillRect((column * w) / 7 + 8, h * (0.1 + row * 0.07) + 9, random.between(14, w / 7 - 20), 5);
      }
    }
  });
  panel(3, '#3f8f4f', () => {
    for (let i = 0; i < 8; i += 2) {
      ctx.fillStyle = '#4a9f5a';
      ctx.fillRect((i * w) / 8, 0, w / 8, h);
    }
    ctx.strokeStyle = '#e9f5e6';
    ctx.lineWidth = 5;
    ctx.strokeRect(w * 0.06, h * 0.08, w * 0.88, h * 0.84);
    ctx.beginPath();
    ctx.moveTo(w / 2, h * 0.08);
    ctx.lineTo(w / 2, h * 0.92);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, h * 0.17, 0, 2 * Math.PI);
    ctx.stroke();
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = i % 2 ? '#ffd84d' : '#d94f6a';
      ctx.beginPath();
      ctx.arc(random.between(0.1, 0.9) * w, random.between(0.15, 0.85) * h, 8, 0, 2 * Math.PI);
      ctx.fill();
    }
  });
}

/** Trois affiches côte à côte. */
export function posters(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const w = width / 3;
  const sheet = (index: number, background: string, draw: () => void) => cell(ctx, [index * w, 0], [w, height], background, draw);
  const disc = (color: string, x: number, y: number, radius: number) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, 2 * Math.PI);
    ctx.fill();
  };
  sheet(0, '#2d2350', () => {
    disc('#f3a64a', w * 0.5, height * 0.42, w * 0.3);
    ['#d9577a', '#a8447f', '#6d3a80', '#442f6b'].forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, height);
      for (let x = 0; x <= w; x += 8) ctx.lineTo(x, height * (0.55 + 0.11 * i) + Math.sin(x / (34 + 9 * i) + 2 * i) * (24 - 4 * i));
      ctx.lineTo(w, height);
      ctx.fill();
    });
  });
  sheet(1, '#efe6d6', () => {
    ctx.fillStyle = '#2f3b63';
    ctx.beginPath();
    ctx.moveTo(w * 0.3, height * 0.55);
    ctx.lineTo(w * 0.7, height * 0.55);
    ctx.lineTo(w * 0.64, height * 0.8);
    ctx.lineTo(w * 0.36, height * 0.8);
    ctx.fill();
    ctx.strokeStyle = '#c4546e';
    ctx.lineWidth = 7;
    ctx.setLineDash([3, 17]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 0.12, height * 0.5);
    ctx.quadraticCurveTo(w * 0.32, height * 0.08, w * 0.5, height * 0.44);
    ctx.stroke();
    ctx.setLineDash([]);
    disc('#c4546e', w * 0.12, height * 0.5, w * 0.075);
    ctx.fillStyle = '#2f3b63';
    ctx.font = `800 ${w * 0.17}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('BINBALL', w / 2, height * 0.93, w * 0.84);
  });
  sheet(2, '#c4546e', () => {
    const blocks = ['#2f3b63', '#efe6d6', '#f2c14e', '#7c5cc4'];
    for (let row = 0; row < 4; row++) {
      for (let column = 0; column < 3; column++) {
        const [x, y, s] = [(column + 0.5) * (w / 3), (row + 0.5) * (height / 4), w / 3.4];
        ctx.fillStyle = blocks[(row * 2 + column) % 4]!;
        ctx.beginPath();
        if ((row + column) % 3 === 0) ctx.arc(x, y, s / 2, 0, 2 * Math.PI);
        else if ((row + column) % 3 === 1) ctx.arc(x, y + s / 2, s, Math.PI * 1.17, Math.PI * 1.83);
        else ctx.rect(x - s / 2, y - s / 2, s, s);
        ctx.fill();
      }
    }
  });
}

/** Ciel de fin de crépuscule : l'horizon est chaud, le haut presque noir. */
export function dusk(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  const stops: [number, string][] = [[0, '#0d1230'], [0.35, '#1d1f4d'], [0.52, '#433268'], [0.64, '#8a4672'], [0.72, '#d9705f'], [0.78, '#f2a065'], [1, '#6b3d5e']];
  for (const [at, color] of stops) sky.addColorStop(at, color);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
  const random = dice(5);
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = `rgb(255 244 230 / ${random.between(0.2, 0.8)})`;
    ctx.fillRect(random.between(0, width), random.between(0, height * 0.42), 2, 2);
  }
}

export interface District {
  seed: number;
  facade: readonly string[];
  /** Largeur et hauteur des immeubles, en part de l'image. */
  widths: readonly [number, number];
  heights: readonly [number, number];
  /** Côté d'une fenêtre, en pixels. */
  pane: number;
  lit: number;
}

/** Une rangée d'immeubles sur fond transparent. */
export function skyline({ seed, facade, widths, heights, pane, lit }: District): Painter {
  return (ctx, width, height) => {
    const random = dice(seed);
    ctx.clearRect(0, 0, width, height);
    for (let x = 0; x < width; ) {
      const w = Math.round(random.between(...widths) * width);
      const top = Math.round(height * (1 - random.between(...heights)));
      ctx.fillStyle = random.pick(facade);
      ctx.fillRect(x, top, w - 3, height - top);
      if (random.next() < 0.35) ctx.fillRect(x + w * 0.4, top - pane * 3, w * 0.22, pane * 3);
      const tone = random.pick(['255 205 130', '255 226 178', '255 178 108', '214 220 255']);
      const [stepX, stepY] = [pane * 2, pane * 2.4];
      const columns = Math.floor((w - pane * 2) / stepX);
      const start = x + (w - 3 - columns * stepX + pane) / 2;
      for (let y = top + pane * 1.6; y < height; y += stepY) {
        for (let column = 0; column < columns; column++) {
          const on = random.next() < lit;
          ctx.fillStyle = on ? `rgb(${tone} / ${random.between(0.55, 1)})` : 'rgb(255 255 255 / 0.05)';
          ctx.fillRect(start + column * stepX, y, pane, pane * 1.35);
        }
      }
      x += w;
    }
  };
}

/** Directions des 12 pentagones et des 20 hexagones d'un ballon de foot, divisées par leur distance au centre. */
const PANELS = (() => {
  const golden = (1 + Math.sqrt(5)) / 2;
  const signs = [-1, 1];
  const turned = (x: number, y: number, z: number) => [[x, y, z], [y, z, x], [z, x, y]];
  const pentagons = signs.flatMap((a) => signs.flatMap((b) => turned(0, a, b * golden)));
  const hexagons = signs.flatMap((a) => signs.flatMap((b) => [
    ...turned(0, a * golden, b / golden),
    ...signs.map((c) => [a, b, c]),
  ]));
  const scaled = (centers: number[][], distance: number, pentagon: boolean) => centers.map((center) => {
    const length = Math.hypot(...center) * distance;
    return { x: center[0]! / length, y: center[1]! / length, z: center[2]! / length, pentagon };
  });
  // Distances pour des côtés de longueur 1.
  return [...scaled(pentagons, 2.327, true), ...scaled(hexagons, 2.267, false)];
})();

/**
 * Peint les panneaux d'un ballon de foot. L'image couvre une moitié du ballon et se répète sur l'autre,
 * car ses panneaux sont les mêmes après un demi-tour. `shade` reçoit l'écart à la couture, nul dessus.
 */
function panels(shade: (pentagon: boolean, seam: number, x: number, y: number) => readonly [number, number, number]): Painter {
  return (ctx, width, height) => {
    const image = ctx.createImageData(width, height);
    for (let row = 0; row < height; row++) {
      const polar = (Math.PI * (row + 0.5)) / height;
      const [ring, y] = [Math.sin(polar), Math.cos(polar)];
      for (let column = 0; column < width; column++) {
        const angle = (Math.PI * (column + 0.5)) / width;
        const [x, z] = [ring * Math.cos(angle), ring * Math.sin(angle)];
        let [best, second, pentagon] = [0, 0, false];
        for (const panel of PANELS) {
          const facing = x * panel.x + y * panel.y + z * panel.z;
          if (facing > best) [second, best, pentagon] = [best, facing, panel.pentagon];
          else if (facing > second) second = facing;
        }
        image.data.set([...shade(pentagon, best - second, column, row), 255], 4 * (row * width + column));
      }
    }
    ctx.putImageData(image, 0, 0);
  };
}

/** Largeur d'une couture, dans l'unité de `panels`. */
const SEAM = 0.011;

/** Cuir de deux teintes, assombri le long des coutures. Couleurs de 0 à 255. */
export function leather(hexagon: readonly number[], pentagon: readonly number[]): Painter {
  return panels((isPentagon, seam) => {
    const light = 0.45 + 0.55 * Math.min(1, seam / SEAM);
    const [r, g, b] = isPentagon ? pentagon : hexagon;
    return [r! * light, g! * light, b! * light];
  });
}

/** Relief du même ballon : panneaux bombés, coutures en creux et grain du cuir. */
export function leatherHeight(): Painter {
  const random = dice(11);
  return panels((_, seam) => {
    const bulge = 1 - (1 - Math.min(1, seam / (3 * SEAM))) ** 2;
    const height = 40 + 190 * bulge + random.between(-7, 7);
    return [height, height, height];
  });
}
