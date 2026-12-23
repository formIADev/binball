import officePhoto from '../assets/menu/office.webp';
import receptionPhoto from '../assets/menu/reception.webp';
import { DEFAULT_SETTINGS, DIFFICULTIES, MAX_PLAYERS, PLAYER_COUNTS, SPEEDS, VENUES, type Choice, type GameSettings, type Venue } from '../game/settings';
import { SHIRTS } from '../render/palette';

export interface MenuActions {
  /** Lance une nouvelle partie, une fois le lieu prêt. Celle en cours est abandonnée. */
  start(settings: GameSettings): Promise<void>;
  pause(): void;
  resume(): void;
}

type Screen = 'home' | 'setup';

/** Boutons radio, qui se parcourent aux flèches du clavier. `face` dessine l'intérieur d'une tuile. */
function choices<Value extends string | number>(
  name: keyof GameSettings,
  legend: string,
  options: readonly Choice<Value>[],
  face: (option: Choice<Value>) => string = ({ label }) => label,
): string {
  const tiles = options.map((option) => `
    <label class="tile"><input type="radio" name="${name}" value="${option.value}"${option.value === DEFAULT_SETTINGS[name] ? ' checked' : ''}><span>${face(option)}</span></label>`);
  return `<fieldset class="${name}"><legend>${legend}</legend><div class="tiles">${tiles.join('')}</div></fieldset>`;
}

const VENUE_PHOTOS: Record<Venue, string> = { office: officePhoto, reception: receptionPhoto };

/** Un collègue vu de face, à la couleur de sa chemise. */
const mate = (shirt: string) => `
  <svg viewBox="0 0 40 56" style="color: ${shirt}"><circle cx="20" cy="13" r="10"/><path d="M4 56V41a14 14 0 0 1 14-14h4a14 14 0 0 1 14 14v15z"/></svg>`;

/** Le ballon du jeu, à facettes. Il sert de point sur le i. */
const BALL = `<svg class="ball" viewBox="0 0 40 40"><circle cx="20" cy="20" r="20" fill="#ff8a3d"/><path fill="#fff3dc" d="m20 12 7.6 5.5-2.9 9h-9.4l-2.9-9zM12 1.700 20 6l8-4.300a20 20 0 0 0-16 0zM39.900 18l-6.500-6.500 1.300-5A20 20 0 0 1 39.900 18zM.1 18l6.500-6.500-1.300-5A20 20 0 0 0 .1 18zM34 34.300l-8.500-1 -2.500 6.500A20 20 0 0 0 34 34.300zM6 34.300l8.500-1 2.500 6.500A20 20 0 0 1 6 34.300z"/></svg>`;

const chevrons = (count: number) => `<svg viewBox="0 0 ${12 * count + 8} 24">${Array.from({ length: count }, (_, i) =>
  `<path d="m${12 * i + 4} 4 8 8-8 8"/>`).join('')}</svg>`;

/** Menu d'intro, affiché dès sa création. En cours de partie, Échap le rouvre et met le jeu en pause. */
export function createMenu(root: HTMLElement, actions: MenuActions): void {
  root.innerHTML = `
    <section class="popup home" data-screen="home">
      <h1 aria-label="Binball"><span aria-hidden="true">B<i>ı${BALL}</i>nball</span></h1>
      <p data-tagline></p>
      <button type="button" class="big" data-resume hidden>Reprendre</button>
      <button type="button" class="big" data-new>Nouvelle partie</button>
    </section>
    <form class="popup setup" data-screen="setup" hidden>
      <header><button type="button" class="back" data-back aria-label="Retour"><svg viewBox="0 0 24 24"><path d="M15 4 7 12l8 8"/></svg></button><h2>Nouvelle partie</h2></header>
      <div class="settings">
        ${choices('players', 'Combien de joueurs ?', PLAYER_COUNTS.map((count) => ({ value: count, label: String(count) })))}
        ${choices('venue', 'Où ça ?', VENUES, ({ value, label }) => `<img src="${VENUE_PHOTOS[value]}" alt="">${label}`)}
        ${choices('speed', 'À quelle vitesse ?', SPEEDS, ({ value, label }) => chevrons(1 + SPEEDS.findIndex((speed) => speed.value === value)) + label)}
        ${choices('difficulty', 'Quel niveau ?', DIFFICULTIES)}
      </div>
      <button type="submit" class="big">Jouer</button>
    </form>`;

  const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const form = find<HTMLFormElement>('form');
  const resumeButton = find('[data-resume]');
  const playButton = find('[type=submit]');
  const newButton = find('[data-new]');
  const tagline = find('[data-tagline]');

  // L'équipe choisie, en rang au-dessus des nombres.
  const team = document.createElement('div');
  team.className = 'team';
  team.setAttribute('aria-hidden', 'true');
  team.innerHTML = SHIRTS.slice(0, MAX_PLAYERS).map(mate).join('');
  find('.players .tiles').before(team);
  const showTeam = () => {
    const count = Number(new FormData(form).get('players'));
    [...team.children].forEach((element, i) => element.classList.toggle('in', i < count));
  };
  form.addEventListener('change', showTeam);
  showTeam();

  /** Une partie est en cours, éventuellement en pause. */
  let started = false;
  let loading = false;

  function show(screen: Screen): void {
    root.hidden = false;
    for (const element of root.querySelectorAll<HTMLElement>('[data-screen]')) element.hidden = element.dataset.screen !== screen;
    resumeButton.hidden = !started;
    newButton.classList.toggle('quiet', started);
    tagline.textContent = started ? 'Partie en pause' : 'Le foot de bureau';
    // Tout se joue au clavier : la touche Entrée doit suffire.
    if (screen === 'setup') playButton.focus();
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
  find('[data-back]').addEventListener('click', () => {
    if (!loading) show('home');
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (loading) return;
    const chosen = new FormData(form);
    // Le premier passage dans un lieu demande de le construire.
    loading = true;
    playButton.textContent = 'Chargement…';
    // Deux images : le temps que le texte s'affiche avant le calcul du décor.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    await actions.start({
      players: Number(chosen.get('players')),
      venue: VENUES.find(({ value }) => value === chosen.get('venue'))!.value,
      speed: Number(chosen.get('speed')),
      difficulty: DIFFICULTIES.find(({ value }) => value === chosen.get('difficulty'))!.value,
    }).finally(() => {
      loading = false;
      playButton.textContent = 'Jouer';
    });
    started = true;
    close();
  });

  window.addEventListener('keydown', (event) => {
    if (event.code !== 'Escape' || event.repeat || loading) return;
    if (root.hidden) {
      actions.pause();
      show('home');
    } else if (!form.hidden) show('home');
    else if (started) resume();
  });

  show('home');
}
