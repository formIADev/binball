/**
 * Minuteur qui bat aussi onglet caché : le créateur part envoyer son code ailleurs, et la partie continue. Les
 * navigateurs y arrêtent l'affichage et freinent les minuteurs de la page, mais pas ceux d'un Worker.
 */
export function createTicker(tick: () => void, periodMs: number): { stop(): void } {
  const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${periodMs})`], { type: 'text/javascript' }));
  const worker = new Worker(url);
  worker.onmessage = tick;
  return {
    stop() {
      // Un battement déjà parti arriverait encore.
      worker.onmessage = null;
      worker.terminate();
      URL.revokeObjectURL(url);
    },
  };
}
