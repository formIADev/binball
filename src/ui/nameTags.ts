import type { ScreenPoint } from '../render/camera';
import { bodyAxis } from '../sim/collisions';
import type { Vec3 } from '../sim/types';

export interface NameTags {
  /** À appeler après le rendu, qui met à jour la projection. `names` est vide hors ligne. */
  update(names: readonly (string | null)[], positions: readonly (Vec3 | undefined)[], me: number | null): void;
}

/** Au-dessus de la flèche de visée. */
const HEIGHT = 2.42;

/** Pseudos au-dessus des têtes, sous l'affichage du score. */
export function createNameTags(hud: HTMLElement, count: number, toScreen: (x: number, y: number, z: number) => ScreenPoint): NameTags {
  const layer = document.createElement('div');
  layer.className = 'name-tags';
  const tags = Array.from({ length: count }, () => {
    const tag = document.createElement('span');
    tag.hidden = true;
    layer.append(tag);
    return tag;
  });
  hud.prepend(layer);

  return {
    update(names, positions, me) {
      tags.forEach((tag, id) => {
        const p = positions[id];
        const name = names[id];
        const point = p && name ? toScreen(...headOf(p)) : null;
        tag.hidden = !point?.ahead;
        if (!point?.ahead || !name) return;
        // Jamais en HTML : c'est un autre joueur qui l'a écrit.
        if (tag.textContent !== name) tag.textContent = name;
        tag.classList.toggle('me', id === me);
        tag.style.translate = `calc(${point.x}px - 50%) calc(${point.y}px - 100%)`;
      });
    },
  };
}

function headOf(p: Vec3): [number, number, number] {
  const { x, z } = bodyAxis({ p });
  return [x, HEIGHT, z];
}
