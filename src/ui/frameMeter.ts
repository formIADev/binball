import type { GpuTimer } from '../render/gpuTimer';

/** Durée de chaque mesure. */
const PERIOD_MS = 500;

const oneDecimal = new Intl.NumberFormat('fr', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export interface FrameMeter {
  /** À appeler à chaque image, avec sa durée réelle et la définition du rendu. */
  update(frameMs: number, width: number, height: number): void;
}

/**
 * Compteur d'images par seconde, pour juger de la fluidité. La touche I l'affiche ou le cache ; `?ips` dans l'adresse
 * l'affiche d'emblée, pour un écran sans clavier.
 */
export function createFrameMeter(gpu: GpuTimer): FrameMeter {
  const box = document.createElement('output');
  box.className = 'frame-meter';
  document.body.append(box);

  let frames = 0;
  let total = 0;
  let slowest = 0;
  function show(visible: boolean): void {
    box.hidden = !visible;
    box.textContent = 'Mesure…';
    frames = total = slowest = 0;
    gpu.run(visible);
  }
  show(new URLSearchParams(location.search).has('ips'));

  window.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() !== 'i' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    // Un pseudo ou un code peut contenir un I.
    if (event.target instanceof HTMLInputElement && event.target.type !== 'radio') return;
    show(Boolean(box.hidden));
  });

  return {
    update(frameMs, width, height) {
      if (box.hidden) return;
      frames++;
      total += frameMs;
      slowest = Math.max(slowest, frameMs);
      if (total < PERIOD_MS) return;
      const load = gpu.read();
      box.textContent = [
        `${Math.round((1000 * frames) / total)} images/s`,
        `la plus lente : ${Math.round(slowest)} ms`,
        ...(load === null ? [] : [`carte graphique : ${oneDecimal.format(load)} ms`]),
        `${width} × ${height}`,
      ].join(' · ');
      frames = total = slowest = 0;
    },
  };
}
