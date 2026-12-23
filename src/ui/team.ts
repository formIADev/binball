import { MAX_PLAYERS } from '../game/settings';
import { SHIRTS } from '../render/palette';

/** Un collègue vu de face, à la couleur de sa chemise. */
const mate = (shirt: string) => `
  <svg viewBox="0 0 40 56" style="color: ${shirt}"><circle cx="20" cy="13" r="10"/><path d="M4 56V41a14 14 0 0 1 14-14h4a14 14 0 0 1 14 14v15z"/></svg>`;

/** Toute l'équipe, dans l'ordre des joueurs. Dans un élément `.team`, seuls ceux de classe `in` se montrent. */
export const TEAM = SHIRTS.slice(0, MAX_PLAYERS).map(mate).join('');
