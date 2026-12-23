import type { Venue } from '../game/settings';
import type { Cue } from './cues';
import { SOUND_FILES, SOUND_NAMES, SOUNDS, sortFiles, type SoundName } from './sounds';

export interface SoundPlayer {
  readonly muted: boolean;
  mute(muted: boolean): void;
  /** `pan` va de -1, à gauche, à 1, à droite. */
  play(cue: Cue, pan?: number): void;
  /** Lance le fond sonore de ce lieu, à la place du précédent. */
  settle(venue: Venue): void;
}

const MUTED_KEY = 'binball.muted';
/** Le même son ne repart pas plus tôt : un ballon qui vibre sur le rebord crépiterait. */
const REPEAT_SECONDS = 0.06;
/** Deux chocs de suite n'ont jamais tout à fait la même hauteur. */
const PITCH_SPREAD = 0.05;
/** Temps pour couper ou remettre le son, et pour passer d'un fond sonore à l'autre. */
const MUTE_SECONDS = 0.03;
const AMBIENCE_SECONDS = 0.8;

/**
 * Joue les sons du jeu. Le navigateur exige un premier clic ou une première touche : avant, tout reste muet. Un onglet
 * caché l'est aussi.
 */
export function createSoundPlayer(): SoundPlayer {
  const context = new AudioContext({ latencyHint: 'interactive' });
  const master = context.createGain();
  // Un super-tir ou un panier empilent plusieurs sons : sans lui, ils satureraient.
  const limiter = context.createDynamicsCompressor();
  master.connect(limiter).connect(context.destination);

  let muted = localStorage.getItem(MUTED_KEY) === '1';
  master.gain.value = muted ? 0 : 1;

  const buffers = new Map<SoundName, AudioBuffer[]>();
  const lastPlayed = new Map<SoundName, number>();
  let venue: Venue | null = null;
  let ambience: { venue: Venue; source: AudioBufferSourceNode; gain: GainNode } | null = null;

  const { variants, unknown } = sortFiles(SOUND_FILES);
  if (unknown.length) console.warn(`Sons ignorés, leur nom ne correspond à aucun son du jeu : ${unknown.join(', ')}`);

  async function load(url: string): Promise<AudioBuffer> {
    const response = await fetch(url);
    return context.decodeAudioData(await response.arrayBuffer());
  }

  function synthesize(name: SoundName): AudioBuffer[] {
    const { synth } = SOUNDS[name];
    if (!synth) return [];
    const samples = synth(context.sampleRate);
    const buffer = context.createBuffer(1, samples.length, context.sampleRate);
    buffer.copyToChannel(samples, 0);
    return [buffer];
  }

  async function prepare(name: SoundName): Promise<void> {
    const loaded = await Promise.allSettled((variants.get(name) ?? []).map(load));
    const usable = loaded.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
    if (usable.length < loaded.length) console.warn(`Un fichier du son « ${name} » est illisible.`);
    buffers.set(name, usable.length ? usable : synthesize(name));
    startAmbience();
  }
  for (const name of SOUND_NAMES) void prepare(name);

  function startAmbience(): void {
    if (!venue || ambience?.venue === venue) return;
    const name = `ambience-${venue}` as const;
    const buffer = buffers.get(name)?.[0];
    if (!buffer) return;
    const now = context.currentTime;
    if (ambience) {
      ambience.gain.gain.setTargetAtTime(0, now, AMBIENCE_SECONDS / 4);
      ambience.source.stop(now + 2 * AMBIENCE_SECONDS);
    }
    const source = new AudioBufferSourceNode(context, { buffer, loop: true });
    const gain = new GainNode(context, { gain: 0 });
    gain.gain.setTargetAtTime(SOUNDS[name].volume, now, AMBIENCE_SECONDS / 4);
    source.connect(gain).connect(master);
    source.start();
    ambience = { venue, source, gain };
  }

  /** Refusé par le navigateur tant que personne n'a cliqué ni appuyé sur une touche : on réessaie alors à chaque geste. */
  function wake(): void {
    if (!document.hidden && context.state !== 'running') context.resume().catch(() => {});
  }
  for (const gesture of ['pointerdown', 'pointerup', 'keydown']) window.addEventListener(gesture, wake, { capture: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) context.suspend().catch(() => {});
    else wake();
  });

  return {
    get muted() {
      return muted;
    },
    mute(next) {
      muted = next;
      localStorage.setItem(MUTED_KEY, muted ? '1' : '0');
      master.gain.setTargetAtTime(muted ? 0 : 1, context.currentTime, MUTE_SECONDS / 3);
    },
    play({ sound, volume, rate }, pan = 0) {
      // À l'arrêt, les sons s'accumuleraient pour partir tous ensemble au réveil.
      if (muted || context.state !== 'running') return;
      const choices = buffers.get(sound);
      const buffer = choices?.[Math.floor(Math.random() * choices.length)];
      const now = context.currentTime;
      if (!buffer || now - (lastPlayed.get(sound) ?? -Infinity) < REPEAT_SECONDS) return;
      lastPlayed.set(sound, now);
      // Un fichier fourni est joué tel quel.
      const pitch = variants.has(sound) ? 1 : (rate ?? 1 + PITCH_SPREAD * (2 * Math.random() - 1));
      const source = new AudioBufferSourceNode(context, { buffer, playbackRate: pitch });
      source
        .connect(new GainNode(context, { gain: SOUNDS[sound].volume * volume }))
        .connect(new StereoPannerNode(context, { pan }))
        .connect(master);
      source.start();
    },
    settle(next) {
      venue = next;
      startAmbience();
    },
  };
}
