export interface SpeedLines {
  /** Centre des traits à l'écran, en pixels CSS, ou null pour les cacher. */
  update(center: { x: number; y: number } | null): void;
}

/** Traits de vitesse de dessin animé, sous l'affichage du score. Leur dessin est dans `style.css`. */
export function createSpeedLines(hud: HTMLElement): SpeedLines {
  const lines = document.createElement('div');
  lines.className = 'speed-lines';
  lines.hidden = true;
  hud.before(lines);
  return {
    update(center) {
      lines.hidden = center === null;
      if (!center) return;
      lines.style.setProperty('--x', `${center.x}px`);
      lines.style.setProperty('--y', `${center.y}px`);
    },
  };
}
