import type { VenueStep } from '../render/venues';
import { TEAM } from './team';

/**
 * Avancement au début de chaque étape, de 0 à 1, et ce qu'on en dit. Les parts suivent les durées mesurées.
 * La dernière laisse le ballon devant la poubelle : il n'y entre qu'à la fin.
 */
const STEPS: Record<'team' | VenueStep, { from: number; text: string }> = {
  team: { from: 0.1, text: 'Les collègues arrivent…' },
  decor: { from: 0.42, text: 'On pousse les meubles…' },
  reflections: { from: 0.6, text: 'On allume les lumières…' },
  shaders: { from: 0.8, text: 'Un dernier coup de balai…' },
};

/** Au-delà, l'écran ne se dessine sans doute pas : l'onglet est caché. */
const PAINT_MS = 100;

export interface Loading {
  /** Annonce une étape. À attendre avant de la commencer : elle peut figer la page, l'écran doit être à jour avant. */
  step(name: keyof typeof STEPS): Promise<void>;
  /** Des joueurs sont prêts. `share` : la part des personnages déjà reçue. */
  welcome(players: readonly number[], share: number): void;
  /** Le jeu ne viendra pas : propose de réessayer. */
  fail(): void;
  /** Le ballon entre dans la poubelle, et l'écran s'efface. */
  finish(): void;
}

/** Écran de chargement. Il est écrit dans `index.html` : il s'affiche avant même que ce code soit reçu. */
export function createLoading(root: HTMLElement): Loading {
  const find = (selector: string) => root.querySelector<HTMLElement>(selector)!;
  const track = find('.track');
  const text = find('[data-step]');
  const retry = find('[data-retry]');
  const team = find('.team');
  team.innerHTML = TEAM;
  retry.addEventListener('click', () => location.reload());

  function advance(progress: number): void {
    root.style.setProperty('--progress', String(progress));
    track.setAttribute('aria-valuenow', String(Math.round(100 * progress)));
  }

  return {
    step(name) {
      advance(STEPS[name].from);
      text.textContent = STEPS[name].text;
      return new Promise((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
        setTimeout(done, PAINT_MS);
      });
    },
    welcome(players, share) {
      for (const id of players) team.children[id]?.classList.add('in');
      advance(STEPS.team.from + share * (STEPS.decor.from - STEPS.team.from));
    },
    fail() {
      root.classList.add('failed');
      text.textContent = 'Le jeu n’a pas pu se charger. Vérifie ta connexion, puis réessaie.';
      retry.hidden = false;
      retry.focus();
    },
    finish() {
      advance(1);
      root.classList.add('done');
      // Celles du ballon et de l'équipe remontent aussi jusqu'ici.
      root.addEventListener('animationend', ({ target }) => {
        if (target === root) root.remove();
      });
    },
  };
}
