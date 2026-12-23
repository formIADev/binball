import type { Controls, Session, Show } from '../game/session';
import type { Field } from '../sim/field';
import { FROZEN_MS, SILENCE_MS, type Notice } from './host';
import { PROTOCOL_VERSION, readHostMessage, type GuestMessage, type HostMessage, type OnlineSettings } from './protocol';
import { createReplay, type Replay } from './replay';
import { NetError, type Link, type Trouble } from './transport';

export interface GuestOptions {
  link: Link;
  name: string;
  controls: Controls;
  show: Show;
  notice: Notice;
  /** Prépare le lieu choisi par le créateur, et donne son terrain. */
  load(settings: OnlineSettings): Promise<Field>;
  /** La partie s'arrête sans que le joueur l'ait demandé. */
  ended(trouble: Trouble): void;
  /** Horloge de `performance.now()`. */
  now(): number;
}

/** Le créateur doit répondre dans ce délai à chaque étape de l'entrée. */
const ANSWER_MS = 15_000;

/** Entre dans une partie : se présente, charge le lieu, puis prend sa place. Rejette une `NetError` si c'est impossible. */
export function joinGame({ link, name, controls, show, notice, load, ended, now }: GuestOptions): Promise<Session> {
  return new Promise((resolve, reject) => {
    let settings: OnlineSettings | null = null;
    let field: Field | null = null;
    let me: number | null = null;
    let replay: Replay | null = null;
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let heard = now();
    let lastAdvance = heard;

    const send = (message: GuestMessage) => link.send(JSON.stringify(message));

    function close(): void {
      over = true;
      clearTimeout(timer);
      link.close();
    }
    function fail(trouble: Trouble): void {
      if (over) return;
      close();
      if (replay) ended(trouble);
      else reject(new NetError(trouble));
    }
    function expectAnswer(): void {
      clearTimeout(timer);
      timer = setTimeout(() => fail('lost'), ANSWER_MS);
    }

    async function enter(chosen: OnlineSettings): Promise<void> {
      settings = chosen;
      clearTimeout(timer);
      field = await load(chosen);
      if (over) return;
      send({ type: 'ready' });
      expectAnswer();
    }

    function advance(time: number): void {
      if (over || !replay) return;
      // Une page restée figée n'a rien pu entendre : ce silence-là ne compte pas.
      if (time - lastAdvance > FROZEN_MS) heard = time;
      lastAdvance = time;
      if (time - heard > SILENCE_MS) fail('lost');
      else replay.advance(time);
    }

    function start(game: Replay): Session {
      return {
        get state() {
          return game.state;
        },
        get names() {
          return game.names;
        },
        me,
        advance,
        hold: advance,
        positions: game.positions,
        timeScale: game.timeScale,
        leave() {
          if (over) return;
          send({ type: 'bye' });
          close();
        },
      };
    }

    function receive(message: HostMessage): void {
      heard = now();
      switch (message.type) {
        case 'refused':
          return fail(message.reason);
        case 'bye':
          return fail('host-left');
        case 'alive':
          // Répondre plutôt que compter soi-même : aucun minuteur à tenir pendant le chargement ou onglet caché.
          return send({ type: 'alive' });
        case 'welcome':
          if (settings) return;
          enter(message.settings).catch((error: unknown) => {
            if (over) return;
            close();
            reject(error);
          });
          return;
        case 'seat':
          me ??= message.me;
          return;
        case 'state':
          if (replay) return replay.receive(message, heard);
          if (!field || !settings || me === null || !message.state.players[me]) return;
          clearTimeout(timer);
          lastAdvance = heard;
          replay = createReplay({
            first: message, field, speed: settings.speed, me, controls, show, notice, now: heard,
            play: (order) => send({ type: 'play', order }),
          });
          resolve(start(replay));
      }
    }

    link.listen((raw) => {
      const message = readHostMessage(raw);
      if (message && !over) receive(message);
    }, () => fail('lost'));
    send({ type: 'hello', version: PROTOCOL_VERSION, name });
    expectAnswer();
  });
}
