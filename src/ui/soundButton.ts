const WAVES = '<path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>';
const CROSS = '<path d="m16 9 6 6m0-6-6 6"/>';
const icon = (muted: boolean) => `<svg viewBox="0 0 24 24"><path fill="currentColor" d="M3 9.5v5h3.5l4.5 4v-13l-4.5 4z"/>${muted ? CROSS : WAVES}</svg>`;

export interface SoundSwitch {
  readonly muted: boolean;
  mute(muted: boolean): void;
}

/** Bouton qui coupe ou remet le son. La touche M fait pareil, partout. `changed` ne suit qu'elle : le bouton se voit déjà. */
export function createSoundButton(sound: SoundSwitch, changed: (muted: boolean) => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'sound';

  function show(): void {
    const label = sound.muted ? 'Remettre le son (M)' : 'Couper le son (M)';
    button.innerHTML = icon(sound.muted);
    button.title = label;
    button.setAttribute('aria-label', label);
  }
  function toggle(): void {
    sound.mute(!sound.muted);
    show();
  }

  button.addEventListener('click', toggle);
  window.addEventListener('keydown', (event) => {
    // La lettre, et non la touche physique : elle change de place d'un clavier à l'autre.
    if (event.key.toLowerCase() !== 'm' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    // Un pseudo ou un code peut contenir un M.
    if (event.target instanceof HTMLInputElement && event.target.type !== 'radio') return;
    toggle();
    changed(sound.muted);
  });
  show();
  return button;
}
