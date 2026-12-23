import roomPhoto from '../assets/menu/office.webp';
import hallwayPhoto from '../assets/menu/reception.webp';
import { DEFAULT_SETTINGS, DIFFICULTIES, MAX_PLAYERS, PLAYER_COUNTS, SPEEDS, VENUES, type Choice, type GameSettings, type Venue } from '../game/settings';
import { cleanName, CODE_LENGTH, NAME_LENGTH, readCode, type OnlineSettings } from '../net/protocol';
import { NetError, type Trouble } from '../net/transport';
import { SHIRTS } from '../render/palette';
import { createShareBox } from './share';

export interface MenuActions {
  /** Partie en cours, éventuellement en pause, ou null. */
  current(): 'solo' | 'online' | null;
  /** Lance une nouvelle partie, une fois le lieu prêt. Celle en cours est abandonnée. */
  start(settings: GameSettings): Promise<void>;
  /** Ouvre une partie en ligne, et renvoie son code. */
  create(name: string, settings: OnlineSettings): Promise<string>;
  join(name: string, code: string): Promise<void>;
  leave(): void;
  pause(): void;
  resume(): void;
}

export interface Menu {
  /** La partie en ligne s'est arrêtée toute seule. */
  explain(trouble: Trouble): void;
}

type Screen = 'home' | 'setup' | 'online';

const NAME_KEY = 'binball.name';

const TROUBLES: Record<Trouble, string> = {
  'unknown-code': 'Aucune partie n’a ce code. Vérifie-le, ou demande si elle est toujours ouverte.',
  full: 'Partie complète : six joueurs y sont déjà.',
  version: 'Vos deux pages n’ont pas la même version du jeu. Rechargez-les toutes les deux.',
  unreachable: 'Le service de mise en relation ne répond pas. Vérifie ta connexion, puis réessaie.',
  blocked: 'Vos deux réseaux n’arrivent pas à se joindre directement. Essaie depuis un autre réseau.',
  'host-left': 'La partie est finie : la personne qui l’avait créée est partie.',
  lost: 'La connexion à la partie est perdue.',
};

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

const VENUE_PHOTOS: Record<Venue, string> = { room: roomPhoto, hallway: hallwayPhoto };

/** Un collègue vu de face, à la couleur de sa chemise. */
const mate = (shirt: string) => `
  <svg viewBox="0 0 40 56" style="color: ${shirt}"><circle cx="20" cy="13" r="10"/><path d="M4 56V41a14 14 0 0 1 14-14h4a14 14 0 0 1 14 14v15z"/></svg>`;

/** Le ballon du jeu, à facettes. Il sert de point sur le i. */
const BALL = `<svg class="ball" viewBox="0 0 40 40"><circle cx="20" cy="20" r="20" fill="#ff8a3d"/><path fill="#fff3dc" d="m20 12 7.6 5.5-2.9 9h-9.4l-2.9-9zM12 1.700 20 6l8-4.300a20 20 0 0 0-16 0zM39.900 18l-6.500-6.500 1.300-5A20 20 0 0 1 39.900 18zM.1 18l6.500-6.500-1.300-5A20 20 0 0 0 .1 18zM34 34.300l-8.500-1 -2.500 6.500A20 20 0 0 0 34 34.300zM6 34.300l8.500-1 2.500 6.500A20 20 0 0 1 6 34.300z"/></svg>`;

const chevrons = (count: number) => `<svg viewBox="0 0 ${12 * count + 8} 24">${Array.from({ length: count }, (_, i) =>
  `<path d="m${12 * i + 4} 4 8 8-8 8"/>`).join('')}</svg>`;

const BACK = '<button type="button" class="back" data-back aria-label="Retour"><svg viewBox="0 0 24 24"><path d="M15 4 7 12l8 8"/></svg></button>';

/** Menu d'intro, affiché dès sa création. En cours de partie, Échap le rouvre et met le jeu en pause, sauf en ligne. */
export function createMenu(root: HTMLElement, soundButton: HTMLElement, actions: MenuActions): Menu {
  root.innerHTML = `
    <section class="popup home" data-screen="home">
      <h1 aria-label="Binball"><span aria-hidden="true">B<i>ı${BALL}</i>nball</span></h1>
      <p data-tagline></p>
      <button type="button" class="big" data-resume hidden>Reprendre</button>
      <button type="button" class="big" data-new>Nouvelle partie</button>
      <button type="button" class="big quiet" data-online>Multijoueur</button>
      <button type="button" class="big quiet" data-leave hidden>Quitter la partie</button>
    </section>
    <form class="popup online" data-screen="online" hidden>
      <header>${BACK}<h2>Multijoueur</h2></header>
      <p class="trouble" data-trouble role="alert" hidden></p>
      <label class="field">Ton pseudo<input name="name" maxlength="${NAME_LENGTH}" autocomplete="nickname" spellcheck="false" required></label>
      <div class="ways">
        <fieldset><legend>Tu invites</legend><button type="button" class="big" data-create>Créer une partie</button></fieldset>
        <fieldset><legend>On t’a donné un code</legend>
          <div class="join">
            <input name="code" aria-label="Code de la partie" placeholder="${'•'.repeat(CODE_LENGTH)}" maxlength="${CODE_LENGTH + 3}" autocomplete="off" autocapitalize="characters" spellcheck="false">
            <button type="submit" class="big" data-join>Rejoindre</button>
          </div>
        </fieldset>
      </div>
    </form>
    <form class="popup setup" data-screen="setup" hidden>
      <header>${BACK}<h2 data-title>Nouvelle partie</h2></header>
      <p class="trouble" data-trouble role="alert" hidden></p>
      <div class="settings">
        ${choices('players', 'Combien de joueurs ?', PLAYER_COUNTS.map((count) => ({ value: count, label: String(count) })))}
        ${choices('venue', 'Où ça ?', VENUES, ({ value, label }) => `<img src="${VENUE_PHOTOS[value]}" alt="">${label}`)}
        ${choices('speed', 'À quelle vitesse ?', SPEEDS, ({ value, label }) => chevrons(1 + SPEEDS.findIndex((speed) => speed.value === value)) + label)}
        ${choices('difficulty', 'Quel niveau ?', DIFFICULTIES)}
      </div>
      <button type="submit" class="big">Jouer</button>
    </form>`;

  const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const form = find<HTMLFormElement>('.setup');
  const playersField = find<HTMLFieldSetElement>('.players');
  const resumeButton = find('[data-resume]');
  const playButton = find('.setup [type=submit]');
  const newButton = find('[data-new]');
  const onlineButton = find('[data-online]');
  const leaveButton = find('[data-leave]');
  const tagline = find('[data-tagline]');
  const title = find('[data-title]');
  const onlineForm = find<HTMLFormElement>('.online');
  const nameInput = find<HTMLInputElement>('[name=name]');
  const codeInput = find<HTMLInputElement>('[name=code]');
  const joinButton = find('[data-join]');
  const shareBox = createShareBox();
  tagline.after(shareBox.element);
  find('.home').append(soundButton);
  nameInput.value = localStorage.getItem(NAME_KEY) ?? '';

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

  let current: Screen = 'home';
  let loading = false;
  /** Les réglages en cours de choix sont ceux d'une partie en ligne. */
  let creating = false;
  /** Code de la partie en ligne, jusqu'à ce qu'on la quitte. */
  let code: string | null = null;

  function show(screen: Screen): void {
    const game = actions.current();
    const online = game === 'online';
    current = screen;
    root.hidden = false;
    for (const element of root.querySelectorAll<HTMLElement>('[data-screen]')) element.hidden = element.dataset.screen !== screen;
    explain(null);
    resumeButton.hidden = game === null;
    leaveButton.hidden = !online;
    newButton.hidden = onlineButton.hidden = online;
    newButton.classList.toggle('quiet', game !== null);
    tagline.textContent = online ? 'La partie continue pendant ce temps' : game ? 'Partie en pause' : 'Le foot de bureau';
    shareBox.show(online ? code : null);
    // En ligne, le nombre de joueurs dépend de qui arrive.
    playersField.hidden = creating;
    title.textContent = creating ? 'Créer une partie' : 'Nouvelle partie';
    // Tout se joue au clavier : la touche Entrée doit suffire.
    if (screen === 'setup') playButton.focus();
    else if (screen === 'online') (nameInput.value ? codeInput : nameInput).focus();
    else (game ? resumeButton : newButton).focus();
  }

  function explain(text: string | null): void {
    for (const element of root.querySelectorAll<HTMLElement>('[data-trouble]')) {
      element.hidden = text === null;
      element.textContent = text;
    }
  }

  /** Attend une partie, bouton occupé. Si elle ne vient pas, dit pourquoi et reste sur cet écran. */
  async function launch(button: HTMLElement, busy: string, begin: () => Promise<void>): Promise<void> {
    if (loading) return;
    loading = true;
    explain(null);
    const label = button.textContent;
    button.textContent = busy;
    // Deux images : le temps que le texte s'affiche avant le calcul du décor.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    try {
      await begin();
      close();
    } catch (error) {
      if (!(error instanceof NetError)) throw error;
      explain(TROUBLES[error.trouble]);
    } finally {
      loading = false;
      button.textContent = label;
    }
  }

  /** Le pseudo choisi, retenu pour la prochaine fois, ou null s'il en manque un. */
  function readName(): string | null {
    if (!nameInput.reportValidity()) return null;
    const name = cleanName(nameInput.value);
    nameInput.value = name;
    localStorage.setItem(NAME_KEY, name);
    return name;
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

  /** Vers l'écran précédent. */
  function goBack(): void {
    if (!loading) show(current === 'setup' && creating ? 'online' : 'home');
  }

  newButton.addEventListener('click', () => {
    creating = false;
    show('setup');
  });
  onlineButton.addEventListener('click', () => show('online'));
  leaveButton.addEventListener('click', () => {
    actions.leave();
    show('home');
  });
  resumeButton.addEventListener('click', resume);
  for (const button of root.querySelectorAll('[data-back]')) button.addEventListener('click', goBack);

  find('[data-create]').addEventListener('click', () => {
    if (loading || !readName()) return;
    creating = true;
    show('setup');
  });
  onlineForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = readName();
    if (!name) return;
    if (!codeInput.value.trim()) return codeInput.focus();
    void launch(joinButton, 'Connexion…', async () => {
      const wanted = readCode(codeInput.value);
      if (!wanted) throw new NetError('unknown-code');
      await actions.join(name, wanted);
      code = wanted;
      codeInput.value = '';
    });
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const chosen = new FormData(form);
    const settings = {
      venue: VENUES.find(({ value }) => value === chosen.get('venue'))!.value,
      speed: Number(chosen.get('speed')),
      difficulty: DIFFICULTIES.find(({ value }) => value === chosen.get('difficulty'))!.value,
    };
    // Le premier passage dans un lieu demande de le construire.
    void launch(playButton, 'Chargement…', async () => {
      if (creating) code = await actions.create(cleanName(nameInput.value), settings);
      else await actions.start({ ...settings, players: Number(chosen.get('players')) });
    });
  });

  window.addEventListener('keydown', (event) => {
    if (event.code !== 'Escape' || event.repeat || loading) return;
    if (root.hidden) {
      actions.pause();
      show('home');
    } else if (current !== 'home') goBack();
    else if (actions.current()) resume();
  });

  show('home');
  return {
    explain(trouble) {
      show('online');
      explain(TROUBLES[trouble]);
    },
  };
}
