import { DEFAULT_SETTINGS, PLAYER_COUNTS, SPEEDS, VENUES, type Choice, type GameSettings } from '../game/settings';

export interface MenuActions {
  /** Lance une nouvelle partie. Celle en cours est abandonnée. */
  start(settings: GameSettings): void;
  pause(): void;
  resume(): void;
}

type Screen = 'home' | 'setup';

/** Une rangée de choix exclusifs, qui se parcourt aussi aux flèches du clavier. */
function choices(name: keyof GameSettings, legend: string, options: readonly Choice<string | number>[]): string {
  const items = options.map(({ value, label }) => `
    <label><input type="radio" name="${name}" value="${value}"${value === DEFAULT_SETTINGS[name] ? ' checked' : ''}><span>${label}</span></label>`);
  return `<fieldset><legend>${legend}</legend><div class="choices">${items.join('')}</div></fieldset>`;
}

/** Menu d'intro, affiché dès sa création. En cours de partie, Échap le rouvre et met le jeu en pause. */
export function createMenu(root: HTMLElement, actions: MenuActions): void {
  root.innerHTML = `
    <section data-screen="home">
      <h1>Binball</h1>
      <p class="tagline">Du bureau à la poubelle, sans toucher le sol.</p>
      <div class="actions">
        <button type="button" class="primary" data-resume hidden>Reprendre</button>
        <button type="button" class="primary" data-new>Nouvelle partie</button>
      </div>
    </section>
    <form data-screen="setup" hidden>
      <h2>Nouvelle partie</h2>
      ${choices('players', 'Nombre de joueurs', PLAYER_COUNTS.map((count) => ({ value: count, label: String(count) })))}
      ${choices('venue', 'Lieu', VENUES)}
      ${choices('speed', 'Vitesse du jeu', SPEEDS)}
      <div class="actions">
        <button type="submit" class="primary">Jouer</button>
        <button type="button" data-back>Retour</button>
      </div>
    </form>`;

  const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const form = find<HTMLFormElement>('form');
  const resumeButton = find('[data-resume]');
  const newButton = find('[data-new]');
  /** Une partie est en cours, éventuellement en pause. */
  let started = false;

  function show(screen: Screen): void {
    root.hidden = false;
    for (const element of root.querySelectorAll<HTMLElement>('[data-screen]')) element.hidden = element.dataset.screen !== screen;
    resumeButton.hidden = !started;
    newButton.classList.toggle('primary', !started);
    // Tout se joue au clavier : la touche Entrée doit suffire.
    if (screen === 'setup') find('[type=submit]').focus();
    else (started ? resumeButton : newButton).focus();
  }

  function close(): void {
    root.hidden = true;
    // Un bouton caché qui garde le focus réagirait encore à Espace et Entrée.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  function resume(): void {
    close();
    actions.resume();
  }

  newButton.addEventListener('click', () => show('setup'));
  resumeButton.addEventListener('click', resume);
  find('[data-back]').addEventListener('click', () => show('home'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const chosen = new FormData(form);
    started = true;
    close();
    actions.start({
      players: Number(chosen.get('players')),
      venue: VENUES.find(({ value }) => value === chosen.get('venue'))!.value,
      speed: Number(chosen.get('speed')),
    });
  });

  window.addEventListener('keydown', (event) => {
    if (event.code !== 'Escape' || event.repeat) return;
    if (root.hidden) {
      actions.pause();
      show('home');
    } else if (!form.hidden) show('home');
    else if (started) resume();
  });

  show('home');
}
