import { passLack } from '../sim/ballistics';
import { PASS_POWER, PASSES, TRICKS } from '../sim/config';
import { isAlone } from '../sim/roster';
import type { GameEvent, GameState, PassStyle, Quality, Touch } from '../sim/types';
import { createShareBox } from './share';

/** Jauge de puissance, en pixels CSS. `charging` devient faux une fois la passe relâchée. */
export interface Gauge {
  power: number;
  charging: boolean;
  /** De quel côté du point (x, y) la placer. */
  side: 'left' | 'right';
  x: number;
  y: number;
}

/** Qui joue, et qui regarde. Hors ligne, `me` vaut null et personne n'a de pseudo. */
export interface Cast {
  readonly me: number | null;
  readonly names: readonly (string | null)[];
}

export interface Hud {
  /** `gauge` vaut null quand aucune passe ne se prépare. */
  update(state: GameState, cast: Cast, best: number, style: PassStyle, gauge: Gauge | null): void;
  announce(event: GameEvent, state: GameState, cast: Cast): void;
  /** Code à donner aux autres joueurs, ou null hors ligne. */
  share(code: string | null): void;
  /** Arrivée ou départ d'un joueur. */
  tell(news: string): void;
}

type Tone = Quality | 'bad' | 'basket' | 'super';

const NEWS_MS = 4000;

const QUALITY_LABELS: Record<Quality, string> = { perfect: 'Parfait !', good: 'Bon', poor: 'Limite' };
/** Précise le geste : difficile, donc moins précis, ou spécial. */
const TOUCH_LABELS: Record<Touch, string> = {
  foot: '',
  stretch: ' · jambe tendue',
  thigh: ' · de la cuisse',
  head: ' · de la tête',
  knee: ' · du genou',
  heel: ' · talonnade',
  kiss: ' · bijou 💋',
  scorpion: ' · scorpion 🦂',
};

const times = (factor: number) => `× ${factor.toLocaleString('fr-FR', { maximumFractionDigits: 2 })}`;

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
    <p class="feedback" data-feedback role="status"><small data-author></small> <span data-message></span></p>
    <ul class="news" data-news role="log"></ul>
    <div class="help">
      <p class="combo" data-combo><kbd data-roll>↓</kbd> ramène le ballon, <kbd data-lift>↑</kbd> le lève <small>(ou un clic droit)</small></p>
      <p data-hint>Puis maintiens Espace ou le clic gauche jusqu’au trait de la barre, et relâche quand l’anneau se referme</p>
      <p data-solo hidden>Puis appuie sur Entrée ou le clic droit quand l’anneau se referme : entraîne-toi au tir en attendant les autres</p>
      <ul class="keys">
        <li><kbd>←</kbd><kbd>→</kbd> ou souris : viser</li>
        <li data-pass="normal"><kbd>Espace</kbd> ou clic gauche : passe (+${PASSES.normal.points}), maintenir pour doser</li>
        <li data-pass="lob"><kbd>↑</kbd> maintenu : en cloche (+${PASSES.lob.points})</li>
        <li data-pass="direct"><kbd>↓</kbd> maintenu : directe (+${PASSES.direct.points})</li>
        <li data-trick="knee"><kbd>E</kbd> maintenu : du genou (${times(TRICKS.knee.bonus)})</li>
        <li data-trick="kiss"><kbd>E</kbd><kbd>↑</kbd> maintenus : bijou 💋 (${times(TRICKS.kiss.bonus)})</li>
        <li data-trick="scorpion"><kbd>E</kbd><kbd>↓</kbd> maintenus : scorpion 🦂 (${times(TRICKS.scorpion.bonus)})</li>
        <li><kbd>Entrée</kbd> ou clic droit : tir</li>
        <li><kbd>F</kbd> : super-tir sur le joueur visé</li>
        <li><kbd>M</kbd> : son</li>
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
  const author = find('author');
  const message = find('message');
  const news = find('news');
  const combo = find('combo');
  const roll = find('roll');
  const lift = find('lift');
  const hint = find('hint');
  const solo = find('solo');
  const gaugeBox = find('gauge');
  const level = find('level');
  const passes = root.querySelectorAll<HTMLElement>('[data-pass]');
  const tricks = root.querySelectorAll<HTMLElement>('[data-trick]');
  const shareBox = createShareBox();
  root.querySelector('.scores')!.after(shareBox.element);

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
  /** `name` : en ligne, le pseudo de celui dont on parle. */
  const say = (text: string, tone: Tone, name: string | null = null) => {
    author.textContent = name;
    message.textContent = text;
    feedback.dataset.tone = tone;
    replay(feedback, 'show');
  };

  return {
    update(state, { me }, bestScore, style, gauge) {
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
      // Allumé seulement si le ballon s'y prête : sinon, la passe sera normale.
      const trick = me === null || me === state.active ? state.flight?.trick?.kind : null;
      for (const item of tricks) item.classList.toggle('on', item.dataset.trick === trick);
      write(score, String(state.score));
      write(best, String(bestScore));
      write(pot, String(state.pot));
      write(multiplier, String(state.multiplier));
      write(bounce, state.bounceUsed ? 'Rebond déjà pris' : '1 rebond permis');
      bounce.classList.toggle('used', state.bounceUsed);
      if (state.multiplier > shownMultiplier) replay(note, 'bump');
      shownMultiplier = state.multiplier;

      const lifting = state.flight?.kind === 'lift';
      // Chacun n'est aidé que pour ses propres ballons.
      const mine = me === null || me === state.active;
      combo.hidden = !mine || (!serving && !lifting);
      roll.classList.toggle('done', state.serve !== null || lifting);
      lift.classList.toggle('done', lifting || (state.serve?.liftTick ?? null) !== null);
      const alone = isAlone(state);
      hint.hidden = alone || !mine || knowsTiming || !(serving || state.phase === 'rally');
      solo.hidden = !alone || !(serving || lifting);
    },
    announce(event, state, { me, names }) {
      const nameOf = (id: number) => (me === null ? null : names[id] ?? null);
      const isMe = (id: number) => me === null || me === id;
      /** Un ballon libre a son poursuivant : lui seul doit s'en occuper. */
      const chase = (what: string, id: number) => say(isMe(id) ? `${what} Reprends-le !` : `${what} ${nameOf(id)} court le reprendre`, 'poor');
      switch (event.type) {
        case 'kick':
          dropReason = event.kind === 'shot' ? 'tir manqué' : 'trop tard';
          tooShort = event.power !== null && passLack(event.power) > 0.25;
          loose = false;
          // S'entraîner au tir n'apprend pas à doser une passe.
          if (isMe(event.playerId) && event.kind === 'pass') knowsTiming = true;
          say(QUALITY_LABELS[event.quality] + TOUCH_LABELS[event.touch] + (event.bonus > 1 ? ` ${times(event.bonus)}` : ''), event.quality, nameOf(event.playerId));
          break;
        case 'superCharge':
          dropReason = 'série perdue';
          say('Super-tir !', 'super', nameOf(event.playerId));
          break;
        case 'superImpact':
          say(event.outcome === 'hit' ? 'En plein dans le ventre !' : 'Esquivé !', event.outcome === 'hit' ? 'bad' : 'perfect', nameOf(event.playerId));
          break;
        case 'flub':
          dropReason = 'passe ratée';
          if (isMe(event.playerId)) say(event.way === 'behind' ? 'Raté ! Derrière toi !' : 'Raté ! Dans les pieds !', 'bad', nameOf(event.playerId));
          else say('Raté !', 'bad', nameOf(event.playerId));
          break;
        case 'ceiling':
          dropReason = 'passe au plafond';
          // Si quelqu'un court le reprendre, `loose` le dit aussitôt après.
          say('Au plafond !', 'poor');
          break;
        case 'loose':
          loose = true;
          if (event.cause === 'shot') chase('À côté !', event.playerId);
          if (event.cause === 'ceiling') chase('Au plafond !', event.playerId);
          break;
        case 'bounce':
          dropReason = 'deuxième rebond';
          // Le poursuivant est déjà désigné.
          chase('Un rebond !', state.active);
          break;
        case 'miss':
          if (!loose) dropReason = tooShort ? 'passe trop courte' : 'passe hors de portée';
          break;
        case 'basket':
          // À l'entraînement, il n'y a rien à gagner.
          say(isAlone(state) && event.points === 0 ? 'Dans la poubelle !' : `Dans la poubelle ! +${event.points}`, 'basket', nameOf(event.playerId));
          break;
        case 'floor':
          say(`Au sol : ${charging ? 'passe relâchée trop tard' : dropReason}`, 'bad');
          if (event.lostPot > 0) replay(note, 'drop');
          break;
        case 'fumble':
          say(`Raté : ${charging ? 'passe relâchée trop tard' : 'ballon retombé'}`, 'bad', nameOf(event.playerId));
          break;
        case 'superStrike':
        case 'rim':
        case 'service':
        case 'lift':
          break;
      }
    },
    share: shareBox.show,
    tell(text) {
      const item = document.createElement('li');
      item.textContent = text;
      news.append(item);
      setTimeout(() => item.remove(), NEWS_MS);
    },
  };
}
