import { PASSES } from '../sim/config';
import type { GameEvent, GameState, PassStyle, Quality, Touch } from '../sim/types';

export interface Hud {
  update(state: GameState, best: number, style: PassStyle): void;
  announce(event: GameEvent): void;
}

type Tone = Quality | 'bad' | 'basket';

const QUALITY_LABELS: Record<Quality, string> = { perfect: 'Parfait !', good: 'Bon', poor: 'Limite' };
/** Précise un geste difficile, qui rend la frappe moins précise. */
const TOUCH_LABELS: Record<Touch, string> = { foot: '', stretch: ' · jambe tendue', thigh: ' · de la cuisse' };

export function createHud(root: HTMLElement): Hud {
  root.innerHTML = `
    <dl class="scores">
      <div><dt>Score</dt><dd data-score>0</dd></div>
      <div><dt>Meilleur</dt><dd data-best>0</dd></div>
    </dl>
    <div class="note" data-note>
      <span class="note-label">Dans la cagnotte</span>
      <span class="note-value"><b data-pot>0</b> × <b data-multiplier>0</b></span>
    </div>
    <p class="feedback" data-feedback role="status"></p>
    <p class="hint" data-hint></p>
    <ul class="keys">
      <li><kbd>←</kbd><kbd>→</kbd> ou souris : viser</li>
      <li data-pass="normal"><kbd>Espace</kbd> ou clic gauche : passe (+${PASSES.normal.points})</li>
      <li data-pass="lob"><kbd>↑</kbd> maintenu : en cloche (+${PASSES.lob.points})</li>
      <li data-pass="direct"><kbd>↓</kbd> maintenu : directe (+${PASSES.direct.points})</li>
      <li><kbd>Entrée</kbd> ou clic droit : tir</li>
    </ul>`;

  const find = (name: string) => root.querySelector<HTMLElement>(`[data-${name}]`)!;
  const score = find('score');
  const best = find('best');
  const note = find('note');
  const pot = find('pot');
  const multiplier = find('multiplier');
  const feedback = find('feedback');
  const hint = find('hint');
  const passes = root.querySelectorAll<HTMLElement>('[data-pass]');

  /** Pourquoi le ballon va tomber, connu avant qu'il touche le sol. */
  let dropReason = '';
  /** Vrai dès la première frappe réussie : la consigne de timing n'est plus utile. */
  let knowsTiming = false;

  const write = (element: HTMLElement, text: string) => {
    if (element.textContent !== text) element.textContent = text;
  };
  const replay = (element: HTMLElement, name: 'show' | 'bump' | 'drop') => {
    // Toutes, sinon une ancienne animation du même élément masquerait la nouvelle.
    element.classList.remove('show', 'bump', 'drop');
    void element.offsetWidth; // Force le redémarrage de l'animation CSS.
    element.classList.add(name);
  };
  const say = (text: string, tone: Tone) => {
    feedback.textContent = text;
    feedback.dataset.tone = tone;
    replay(feedback, 'show');
  };

  return {
    update(state, bestScore, style) {
      for (const item of passes) item.classList.toggle('on', item.dataset.pass === style);
      write(score, String(state.score));
      write(best, String(bestScore));
      write(pot, String(state.pot));
      write(multiplier, String(state.multiplier));
      const showTiming = state.phase === 'rally' && !knowsTiming;
      hint.hidden = state.phase !== 'service' && !showTiming;
      write(hint, showTiming ? 'Refais Espace ou un clic quand l’anneau se referme' : 'Passe au coéquipier fléché pour lancer la série');
    },
    announce(event) {
      switch (event.type) {
        case 'kick':
          dropReason = event.kind === 'shot' ? 'tir manqué' : 'trop tard';
          if (event.quality) {
            knowsTiming = true;
            say(QUALITY_LABELS[event.quality] + TOUCH_LABELS[event.touch ?? 'foot'], event.quality);
            replay(note, 'bump');
          }
          break;
        case 'miss':
          dropReason = 'passe hors de portée';
          break;
        case 'basket':
          say(`Dans la poubelle ! +${event.points}`, 'basket');
          break;
        case 'floor':
          say(`Au sol : ${dropReason}`, 'bad');
          if (event.lostPot > 0) replay(note, 'drop');
          break;
        case 'rim':
        case 'service':
          break;
      }
    },
  };
}
