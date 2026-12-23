/** Le code de la partie, avec un bouton pour le copier. Affiché en jeu et dans le menu. */
export interface ShareBox {
  readonly element: HTMLElement;
  /** Null hors d'une partie en ligne. */
  show(code: string | null): void;
}

const COPIED_MS = 1500;

export function createShareBox(): ShareBox {
  const element = document.createElement('div');
  element.className = 'share';
  element.hidden = true;
  element.innerHTML = '<span>Code</span><b></b><button type="button">Copier</button>';
  const label = element.querySelector('b')!;
  const button = element.querySelector('button')!;
  let timer = 0;

  // Sans prendre le focus : en jeu, Espace et Entrée appuieraient dessus.
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', async () => {
    const done = await copy(label.textContent);
    button.blur();
    button.textContent = done ? 'Copié !' : 'À noter';
    clearTimeout(timer);
    timer = window.setTimeout(() => (button.textContent = 'Copier'), COPIED_MS);
  });

  return {
    element,
    show(code) {
      element.hidden = code === null;
      label.textContent = code;
    },
  };
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Hors HTTPS, sur le réseau local, le presse-papiers n'est accessible que par une sélection.
    const field = document.createElement('textarea');
    field.value = text;
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.append(field);
    field.select();
    const done = document.execCommand('copy');
    field.remove();
    return done;
  }
}
