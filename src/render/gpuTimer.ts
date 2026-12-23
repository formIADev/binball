import type { Engine } from '@babylonjs/core/Engines/engine';
import '@babylonjs/core/Engines/AbstractEngine/abstractEngine.timeQuery';
import '@babylonjs/core/Engines/Extensions/engine.query';

export interface GpuTimer {
  /** À n'allumer que pour mesurer. */
  run(running: boolean): void;
  /** Travail de la carte graphique pour une image, en millisecondes, ou null si le navigateur ne le donne pas. */
  read(): number | null;
}

/** Temps de calcul de la carte graphique. Seul lui dit s'il reste de la marge quand l'écran plafonne à 60 images par seconde. */
export function createGpuTimer(engine: Engine): GpuTimer {
  const supported = Boolean(engine.getCaps().timerQuery);
  return {
    run(running) {
      if (supported) engine.captureGPUFrameTime(running);
    },
    read() {
      // Babylon compte en nanosecondes.
      const mean = supported ? engine.getGPUFrameTimeCounter().lastSecAverage / 1e6 : 0;
      return mean > 0 ? mean : null;
    },
  };
}
