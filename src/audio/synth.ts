import { clamp } from '../sim/math';

/** Fabrique un son, en mono, à `rate` échantillons par seconde. Toujours le même : le hasard y a une graine fixe. */
export type Synth = (rate: number) => Float32Array<ArrayBuffer>;

const PEAK = 0.9;
/** Fondu final, pour qu'un son coupé ne claque pas. */
const FADE_SECONDS = 0.01;
/** Durée du son de l'élan. Il est lu plus ou moins vite pour finir à la frappe. */
export const CHARGE_SECONDS = 0.7;
const APPLAUSE = { seconds: 1.8, people: 16 } as const;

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

/** Résonances du plastique de la poubelle : fréquence, durée et force. */
const BIN_TONES = [[310, 0.11, 1], [735, 0.07, 0.6], [1180, 0.05, 0.4], [1890, 0.03, 0.25]] as const;
const knock = (t: number): number =>
  BIN_TONES.reduce((sum, [pitch, seconds, force]) => sum + force * decay(t, seconds) * Math.sin(2 * Math.PI * pitch * t), 0);

/** Note douce, de hauteur `pitch` en Hz, qui commence à 0 et s'éteint en `seconds`. */
const note = (t: number, pitch: number, seconds: number): number =>
  clamp(t / 0.006) * decay(t, seconds) * (Math.sin(2 * Math.PI * pitch * t) + 0.25 * Math.sin(4 * Math.PI * pitch * t));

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
    return (t) => {
      const rustle = Math.abs(crackle(noise(), 45)) * 14 * decay(t, 0.13) * bag(noise(), 3200);
      return 0.7 * knock(t) + decay(t, 0.07) * sweep(t, 160, 75, 0.03) + rustle + 0.5 * note(t - 0.1, 783.99, 0.2) + 0.6 * note(t - 0.21, 1046.5, 0.2);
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

  /** Un petit « ding » : les partiels d'une clochette. */
  perfect: brief(0.5, () => (t) =>
    note(t, 1568, 0.12) + 0.35 * decay(t, 0.05) * Math.sin(2 * Math.PI * 4327 * t)),

  /** Deux coups brefs qui montent, plus graves et plus mats que le « ding ». */
  turn: brief(0.3, () => (t) => note(t, 440, 0.035) + note(t - 0.09, 659.26, 0.05)),

  join: brief(0.6, () => (t) => note(t, 523.25, 0.12) + note(t - 0.12, 783.99, 0.14)),

  leave: brief(0.6, () => (t) => note(t, 783.99, 0.12) + note(t - 0.12, 523.25, 0.14)),

  /** Quelques collègues applaudissent, chacun à son rythme, puis s'arrêtent. */
  applause: brief(APPLAUSE.seconds, (rate, noise) => {
    const room = createLowpass(rate);
    const people = Array.from({ length: APPLAUSE.people }, (_, i) => {
      const chance = createNoise(Math.imul(i + 1, 0x9e3779b1));
      chance();
      // Des mains plus ou moins creuses : chacune a sa hauteur.
      const palms = createBandpass(rate, 1.6);
      const pitch = 1350 + 550 * chance();
      const pace = 0.215 + 0.035 * chance();
      const stop = APPLAUSE.seconds - 0.3 + 0.25 * chance();
      let clap = { at: -1, force: 0 };
      let next = 0.1 + 0.09 * chance();
      return (t: number) => {
        if (t >= next && t < stop) {
          clap = { at: next, force: 0.75 + 0.25 * chance() };
          next += pace * (1 + 0.12 * chance());
        }
        const since = t - clap.at;
        return palms(clap.force * (decay(since, 0.007) + 0.12 * decay(since, 0.05)) * noise(), pitch);
      };
    });
    return (t) => {
      const claps = people.reduce((sum, person) => sum + person(t), 0);
      // Arrondit les claquements qui tombent ensemble : ils couvriraient tous les autres.
      return clamp((APPLAUSE.seconds - t) / 0.7) * Math.tanh(2 * (claps + 0.5 * room(claps, 900)));
    };
  }),
} satisfies Record<string, Synth>;
