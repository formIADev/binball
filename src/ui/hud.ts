import { passLack } from '../sim/ballistics';
import { PASS_POWER, PASSES } from '../sim/config';
import type { GameEvent, GameState, PassStyle, Quality, Touch } from '../sim/types';

/** Jauge de puissance, en pixels CSS. `charging` devient faux une fois la passe relâchée. */
export interface Gauge {
  power: number;
  charging: boolean;
  /** De quel côté du point (x, y) la placer. */
  side: 'left' | 'right';
  x: number;
  y: number;
}

export interface Hud {
  /** `gauge` vaut null quand aucune passe ne se prépare. */
  update(state: GameState, best: number, style: PassStyle, gauge: Gauge | null): void;
  announce(event: GameEvent): void;
}

type Tone = Quality | 'bad' | 'basket' | 'super';

const QUALITY_LABELS: Record<Quality, string> = { perfect: 'Parfait !', good: 'Bon', poor: 'Limite' };
/** Précise le geste : difficile, donc moins précis, ou spécial. */
const TOUCH_LABELS: Record<Touch, string> = {
  foot: '',
  stretch: ' · jambe tendue',
  thigh: ' · de la cuisse',
  head: ' · de la tête',
  knee: ' · du genou',
  heel: ' · talonnade',
};

export function createHud(root: HTMLElement): Hud {
  root.innerHTML = `
    <dl class="scores">
      <div><dt>Score</dt><dd data-score>0</dd></div>
      <div><dt>Meilleur</dt><dd data-best>0</dd></div>
    </dl>
    <div class="note" data-note>
      <span class="note-label">Dans la cagnotte</span>
      <span class="note-value"><b data-pot>0</b> × <b data-multiplier>0</b></span>
      <span class="note-bounce" data-bounce></span>
    </div>
    <div class="gauge" data-gauge style="--enough: ${PASS_POWER.enough}" aria-hidden="true" hidden><i data-level></i><b></b></div>
    <p class="feedback" data-feedback role="status"></p>
    <div class="help">
      <p class="combo" data-combo><kbd data-roll>↓</kbd> ramène le ballon, <kbd data-lift>↑</kbd> le lève <small>(ou un clic droit)</small></p>
      <p data-hint>Puis maintiens Espace ou le clic gauche jusqu’au trait de la barre, et relâche quand l’anneau se referme</p>
      <ul class="keys">
        <li><kbd>←</kbd><kbd>→</kbd> ou souris : viser</li>
        <li data-pass="normal"><kbd>Espace</kbd> ou clic gauche : passe (+${PASSES.normal.points}), maintenir pour doser</li>
        <li data-pass="lob"><kbd>↑</kbd> maintenu : en cloche (+${PASSES.lob.points})</li>
        <li data-pass="direct"><kbd>↓</kbd> maintenu : directe (+${PASSES.direct.points})</li>
        <li><kbd>Entrée</kbd> ou clic droit : tir</li>
        <li><kbd>F</kbd> : super-tir sur le joueur visé</li>
        <li><kbd>Échap</kbd> : menu</li>
      </ul>
    </div>`;

  const find = (name: string) => root.querySelector<HTMLElement>(`[data-${name}]`)!;
  const score = find('score');
  const best = find('best');
  const note = find('note');
  const pot = find('pot');
  const multiplier = find('multiplier');
  const bounce = find('bounce');
  const feedback = find('feedback');
  const combo = find('combo');
  const roll = find('roll');
  const lift = find('lift');
  const hint = find('hint');
  const gaugeBox = find('gauge');
  const level = find('level');
  const passes = root.querySelectorAll<HTMLElement>('[data-pass]');

  /** Pourquoi le ballon va tomber, connu avant qu'il touche le sol. */
  let dropReason = '';
  /** La dernière passe était nettement trop faible. */
  let tooShort = false;
  /** Un joueur court après un ballon libre : on sait déjà pourquoi il va tomber. */
  let loose = false;
  /** Vrai dès la première frappe réussie : la consigne de timing n'est plus utile. */
  let knowsTiming = false;
  let shownMultiplier = 0;
  /** Une passe se charge encore : si le ballon tombe, c'est qu'elle n'a pas été relâchée. */
  let charging = false;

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
    update(state, bestScore, style, gauge) {
      gaugeBox.hidden = gauge === null;
      charging = gauge?.charging ?? false;
      if (gauge) {
        gaugeBox.style.translate = `${gauge.x}px ${gauge.y}px`;
        gaugeBox.dataset.side = gauge.side;
        gaugeBox.classList.toggle('full', gauge.power === 1);
        level.style.clipPath = `inset(${100 * (1 - gauge.power)}% 0 0)`;
      }
      const serving = state.phase === 'service';
      // Au service, ces touches engagent au lieu de choisir la passe.
      for (const item of passes) item.classList.toggle('on', !serving && item.dataset.pass === style);
      write(score, String(state.score));
      write(best, String(bestScore));
      write(pot, String(state.pot));
      write(multiplier, String(state.multiplier));
      write(bounce, state.bounceUsed ? 'Rebond déjà pris' : '1 rebond permis');
      bounce.classList.toggle('used', state.bounceUsed);
      if (state.multiplier > shownMultiplier) replay(note, 'bump');
      shownMultiplier = state.multiplier;

      const lifting = state.flight?.kind === 'lift';
      combo.hidden = !serving && !lifting;
      roll.classList.toggle('done', state.serve !== null || lifting);
      lift.classList.toggle('done', lifting || (state.serve?.liftTick ?? null) !== null);
      hint.hidden = knowsTiming || !(serving || state.phase === 'rally');
    },
    announce(event) {
      switch (event.type) {
        case 'kick':
          dropReason = event.kind === 'shot' ? 'tir manqué' : 'trop tard';
          tooShort = event.power !== null && passLack(event.power) > 0.25;
          loose = false;
          knowsTiming = true;
          say(QUALITY_LABELS[event.quality] + TOUCH_LABELS[event.touch], event.quality);
          break;
        case 'superCharge':
          dropReason = 'série perdue';
          knowsTiming = true;
          say('Super-tir !', 'super');
          break;
        case 'superImpact':
          say(event.outcome === 'hit' ? 'En plein dans le ventre !' : 'Esquivé !', event.outcome === 'hit' ? 'bad' : 'perfect');
          break;
        case 'flub':
          dropReason = 'passe ratée';
          say(event.way === 'behind' ? 'Raté ! Derrière toi !' : 'Raté ! Dans les pieds !', 'bad');
          break;
        case 'loose':
          loose = true;
          if (event.cause === 'shot') say('À côté ! Reprends-le !', 'poor');
          break;
        case 'bounce':
          dropReason = 'deuxième rebond';
          say('Un rebond ! Reprends-le !', 'poor');
          break;
        case 'miss':
          if (!loose) dropReason = tooShort ? 'passe trop courte' : 'passe hors de portée';
          break;
        case 'basket':
          say(`Dans la poubelle ! +${event.points}`, 'basket');
          break;
        case 'floor':
          say(`Au sol : ${charging ? 'passe relâchée trop tard' : dropReason}`, 'bad');
          if (event.lostPot > 0) replay(note, 'drop');
          break;
        case 'fumble':
          say(`Raté : ${charging ? 'passe relâchée trop tard' : 'ballon retombé'}`, 'bad');
          break;
        case 'superStrike':
        case 'rim':
        case 'service':
        case 'lift':
          break;
      }
    },
  };
}
