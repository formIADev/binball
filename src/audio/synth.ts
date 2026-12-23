import { clamp } from '../sim/math';

/** Fabrique un son, en mono, à `rate` échantillons par seconde. Toujours le même : le hasard y a une graine fixe. */
export type Synth = (rate: number) => Float32Array<ArrayBuffer>;

const PEAK = 0.9;
/** Fondu final, pour qu'un son coupé ne claque pas. */
const FADE_SECONDS = 0.01;
/** Durée d'un fond sonore, puis du fondu qui raccorde sa fin à son début. */
const LOOP_SECONDS = 16;
const SEAM_SECONDS = 1;
/** Durée du son de l'élan. Il est lu plus ou moins vite pour finir à la frappe. */
export const CHARGE_SECONDS = 0.7;

/** Bruit blanc entre -1 et 1. */
function createNoise(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    return state / 2 ** 31;
  };
}

/** Ne garde que les fréquences sous `cutoff`, en Hz. */
function createLowpass(rate: number): (input: number, cutoff: number) => number {
  let output = 0;
  return (input, cutoff) => (output += (1 - Math.exp((-2 * Math.PI * cutoff) / rate)) * (input - output));
}

/** Ne garde que les fréquences autour de `center`, en Hz. Plus `sharpness` est grand, plus la bande est étroite. */
function createBandpass(rate: number, sharpness: number): (input: number, center: number) => number {
  let low = 0;
  let band = 0;
  return (input, center) => {
    const g = Math.tan((Math.PI * Math.min(center, 0.45 * rate)) / rate);
    const k = 1 / sharpness;
    const high = (input - low - (k + g) * band) / (1 + g * (g + k));
    const mid = band + g * high;
    const bottom = low + g * mid;
    band = mid + g * high;
    low = bottom + g * mid;
    return k * mid;
  };
}

/** Note dont la hauteur glisse de `from` à `to` Hz, avec la même constante de temps que `glide`. */
const sweep = (t: number, from: number, to: number, glide: number): number =>
  Math.sin(2 * Math.PI * (to * t + (from - to) * glide * (1 - Math.exp(-t / glide))));

const decay = (t: number, seconds: number): number => (t < 0 ? 0 : Math.exp(-t / seconds));

/** Monte puis redescend, entre 0 et 1. */
const swell = (t: number): number => Math.sin(Math.PI * clamp(t)) ** 2;

function normalize(samples: Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> {
  const peak = samples.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
  return samples.map((sample) => (sample * PEAK) / peak);
}

/** Calcule un son bref. `prepare` crée les filtres et renvoie la valeur du son à chaque instant. */
const brief = (seconds: number, prepare: (rate: number, noise: () => number) => (t: number) => number): Synth => (rate) => {
  const at = prepare(rate, createNoise(1));
  return normalize(Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => at(i / rate) * clamp((seconds - i / rate) / FADE_SECONDS)));
};

/** Calcule un fond sonore, dont la fin s'enchaîne avec le début. */
const loop = (prepare: (rate: number, noise: () => number) => (t: number) => number): Synth => (rate) => {
  const at = prepare(rate, createNoise(7));
  const length = LOOP_SECONDS * rate;
  const seam = SEAM_SECONDS * rate;
  const samples = Float32Array.from({ length: length + seam }, (_, i) => at(i / rate));
  for (let i = 0; i < seam; i++) {
    // Deux bruits sans rapport : ce sont leurs puissances qui s'ajoutent.
    const t = i / seam;
    samples[i] = samples[i]! * Math.sqrt(t) + samples[length + i]! * Math.sqrt(1 - t);
  }
  return normalize(samples.slice(0, length));
};

/** Résonances du plastique de la poubelle : fréquence, durée et force. */
const BIN_TONES = [[310, 0.11, 1], [735, 0.07, 0.6], [1180, 0.05, 0.4], [1890, 0.03, 0.25]] as const;
const knock = (t: number): number =>
  BIN_TONES.reduce((sum, [pitch, seconds, force]) => sum + force * decay(t, seconds) * Math.sin(2 * Math.PI * pitch * t), 0);

/** Souffle de ventilation, grave et régulier. */
function createVentilation(rate: number, noise: () => number): () => number {
  const rumble = createLowpass(rate);
  const soften = createLowpass(rate);
  const air = createBandpass(rate, 0.7);
  return () => {
    const input = noise();
    return 2 * soften(rumble(input, 110), 220) + 0.8 * air(input, 480);
  };
}

export const SYNTHS = {
  kick: brief(0.28, (rate, noise) => {
    const leather = createLowpass(rate);
    // Le claquement du cuir : sur les petits haut-parleurs d'un ordinateur portable, on n'entend que lui.
    return (t) =>
      decay(t, 0.055) * sweep(t, 210, 85, 0.025) + 0.5 * decay(t, 0.025) * sweep(t, 620, 380, 0.01) + 2.2 * decay(t, 0.014) * leather(noise(), 2600);
  }),

  touch: brief(0.22, (rate, noise) => {
    const cloth = createLowpass(rate);
    return (t) => decay(t, 0.045) * sweep(t, 150, 90, 0.03) + 2.2 * decay(t, 0.02) * cloth(noise(), 900);
  }),

  /** Les lèvres aspirent un peu d'air, puis se décollent d'un coup. */
  kiss: brief(0.3, (rate, noise) => {
    const suction = createBandpass(rate, 5);
    const smack = createBandpass(rate, 1.2);
    return (t) => {
      const input = noise();
      const pop = t - 0.11;
      return (
        1.6 * swell(t / 0.12) * suction(input, 1400 + 9000 * t) +
        (pop < 0 ? 0 : 0.9 * decay(pop, 0.022) * sweep(pop, 700, 1500, 0.02)) +
        3 * decay(pop, 0.012) * smack(input, 2600)
      );
    };
  }),

  bounce: brief(0.3, (rate, noise) => {
    const floor = createLowpass(rate);
    return (t) =>
      decay(t, 0.05) * sweep(t, 260, 130, 0.02) + 0.22 * decay(t, 0.06) * Math.sin(2 * Math.PI * 430 * t) + decay(t, 0.006) * floor(noise(), 1800);
  }),

  rim: brief(0.4, (rate, noise) => {
    const click = createLowpass(rate);
    return (t) => knock(t) + 1.2 * decay(t, 0.005) * click(noise(), 4000);
  }),

  /** Le ballon tombe au fond, le sac se froisse, et deux notes fêtent les points. */
  basket: brief(1.1, (rate, noise) => {
    const bag = createBandpass(rate, 0.8);
    const crackle = createLowpass(rate);
    const note = (t: number, pitch: number) =>
      t < 0 ? 0 : clamp(t / 0.006) * decay(t, 0.2) * (Math.sin(2 * Math.PI * pitch * t) + 0.25 * Math.sin(4 * Math.PI * pitch * t));
    return (t) => {
      const rustle = Math.abs(crackle(noise(), 45)) * 14 * decay(t, 0.13) * bag(noise(), 3200);
      return 0.7 * knock(t) + decay(t, 0.07) * sweep(t, 160, 75, 0.03) + rustle + 0.5 * note(t - 0.1, 783.99) + 0.6 * note(t - 0.21, 1046.5);
    };
  }),

  /** Un souffle qui enfle jusqu'à la frappe. */
  charge: brief(CHARGE_SECONDS, (rate, noise) => {
    const wind = createBandpass(rate, 2);
    return (t) => {
      const progress = t / CHARGE_SECONDS;
      const force = progress ** 2;
      return force * (3 * wind(noise(), 300 * 9 ** progress) + 0.5 * Math.sin(2 * Math.PI * (70 * t + (60 * t * t) / CHARGE_SECONDS)));
    };
  }),

  strike: brief(0.9, (rate, noise) => {
    const blast = createLowpass(rate);
    const flames = createBandpass(rate, 0.8);
    return (t) => {
      const input = noise();
      return decay(t, 0.16) * sweep(t, 190, 45, 0.045) + 2 * decay(t, 0.05) * blast(input, 2200) + 0.9 * decay(t, 0.25) * flames(input, 500 + 900 * decay(t, 0.2));
    };
  }),

  /** Dans le ventre : un choc sourd, puis le souffle coupé. */
  hit: brief(0.55, (rate, noise) => {
    const cloth = createLowpass(rate);
    const breath = createBandpass(rate, 2.5);
    return (t) => {
      const input = noise();
      return decay(t, 0.09) * sweep(t, 140, 50, 0.04) + 2 * decay(t, 0.03) * cloth(input, 600) + 1.3 * swell((t - 0.07) / 0.36) * breath(input, 950 - 900 * t);
    };
  }),

  dodge: brief(0.32, (rate, noise) => {
    const air = createBandpass(rate, 2.2);
    return (t) => swell(t / 0.32) * air(noise(), 600 + 1500 * swell(t / 0.32));
  }),

  /** L'accueil : la ventilation, et la rumeur de la ville derrière la fenêtre. */
  lobby: loop((rate, noise) => {
    const ventilation = createVentilation(rate, noise);
    const city = createBandpass(rate, 1);
    return (t) => ventilation() + (0.25 + 0.35 * swell(((t + 3) % 8) / 8)) * city(noise(), 260);
  }),

  /** Le bureau : la ventilation, et un clavier quelque part. */
  office: loop((rate, noise) => {
    const ventilation = createVentilation(rate, noise);
    const muffled = createBandpass(rate, 1.5);
    const chance = createNoise(3);
    // Par rafales, comme quelqu'un qui réfléchit entre deux phrases.
    const keys: { at: number; force: number }[] = [];
    for (const [from, to] of [[1.5, 4.2], [6.4, 7.6], [9.5, 13.4]] as const) {
      for (let at = from; at < to; at += 0.15 + 0.07 * chance()) keys.push({ at, force: 0.7 + 0.3 * chance() });
    }
    let next = 0;
    let last = { at: -1, force: 0 };
    return (t) => {
      if (keys[next] && keys[next]!.at <= t) last = keys[next++]!;
      return ventilation() + 2.8 * last.force * decay(t - last.at, 0.008) * muffled(noise(), 1700);
    };
  }),
} satisfies Record<string, Synth>;
