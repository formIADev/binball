import type { DataConnection, Peer } from 'peerjs';
import { makeCode } from './protocol';

/** Liaison avec un autre navigateur. Les messages arrivent tous, dans l'ordre. */
export interface Link {
  send(message: string): void;
  /** Laisse partir les derniers messages avant de couper. */
  close(): void;
  listen(receive: (message: string) => void, closed: () => void): void;
}

export interface Room {
  code: string;
  close(): void;
}

/**
 * Pourquoi on ne joue pas, ou plus :
 * - `unknown-code` : aucune partie n'a ce code
 * - `full`         : six joueurs y sont déjà
 * - `version`      : les deux pages ne viennent pas de la même version du jeu
 * - `unreachable`  : le service de mise en relation ne répond pas
 * - `blocked`      : les deux navigateurs n'arrivent pas à se joindre
 * - `host-left`    : le créateur a quitté la partie
 * - `lost`         : plus de nouvelles du créateur
 */
export type Trouble = 'unknown-code' | 'full' | 'version' | 'unreachable' | 'blocked' | 'host-left' | 'lost';

export class NetError extends Error {
  readonly trouble: Trouble;
  constructor(trouble: Trouble) {
    super(trouble);
    this.trouble = trouble;
  }
}

const PREFIX = 'binball-';
const TIMEOUT_MS = 15_000;
/** De quoi envoyer un « au revoir » avant de couper. */
const FLUSH_MS = 250;
const MAX_RETRY_MS = 15_000;
const CODE_ATTEMPTS = 5;

/** PeerJS n'est chargé que pour jouer en ligne. */
async function createPeer(id?: string): Promise<Peer> {
  const { Peer } = await import('peerjs').catch(() => {
    throw new NetError('unreachable');
  });
  return id === undefined ? new Peer({ debug: 0 }) : new Peer(id, { debug: 0 });
}

/** S'annonce au service de mise en relation. Faux si l'identifiant est déjà pris. */
function register(peer: Peer): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new NetError('unreachable'));
    const timer = setTimeout(fail, TIMEOUT_MS);
    peer.on('open', () => {
      clearTimeout(timer);
      resolve(true);
    });
    peer.on('error', ({ type }) => {
      clearTimeout(timer);
      if (type === 'unavailable-id') resolve(false);
      else if (type === 'browser-incompatible') reject(new NetError('blocked'));
      else fail();
    });
  });
}

function linkOf(connection: DataConnection, end: () => void): Link {
  return {
    send(message) {
      if (connection.open) connection.send(message);
    },
    close: () => void setTimeout(end, FLUSH_MS),
    listen(receive, closed) {
      connection.on('data', (data) => {
        if (typeof data === 'string') receive(data);
      });
      connection.on('close', closed);
    },
  };
}

/** Ouvre une partie aux autres. `welcome` reçoit chaque liaison, une fois établie. */
export async function openRoom(welcome: (link: Link) => void): Promise<Room> {
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
    const code = makeCode();
    const peer = await createPeer(PREFIX + code);
    const registered = await register(peer).catch((error: unknown) => {
      peer.destroy();
      throw error;
    });
    if (!registered) {
      peer.destroy();
      continue;
    }
    stayRegistered(peer);
    peer.on('connection', (connection) => {
      // Notre version du jeu n'envoie que du texte brut, lu dans `protocol.ts`.
      if (connection.serialization !== 'raw') connection.close();
      else connection.on('open', () => welcome(linkOf(connection, () => connection.close())));
    });
    return { code, close: () => void setTimeout(() => peer.destroy(), FLUSH_MS) };
  }
  throw new NetError('unreachable');
}

/** Coupé du service, le créateur garde ses invités, mais personne ne peut plus le rejoindre : il y retourne seul. */
function stayRegistered(peer: Peer): void {
  let wait = 1000;
  peer.on('open', () => {
    wait = 1000;
  });
  peer.on('disconnected', () => {
    setTimeout(() => {
      if (!peer.destroyed && peer.disconnected) peer.reconnect();
    }, wait);
    wait = Math.min(MAX_RETRY_MS, 2 * wait);
  });
}

export async function joinRoom(code: string): Promise<Link> {
  const peer = await createPeer();
  try {
    if (!(await register(peer))) throw new NetError('unreachable');
    return await dial(peer, PREFIX + code);
  } catch (error) {
    peer.destroy();
    throw error;
  }
}

function dial(peer: Peer, id: string): Promise<Link> {
  return new Promise((resolve, reject) => {
    const fail = (trouble: Trouble) => {
      clearTimeout(timer);
      reject(new NetError(trouble));
    };
    const timer = setTimeout(() => fail('blocked'), TIMEOUT_MS);
    peer.on('error', ({ type }) => fail(type === 'peer-unavailable' ? 'unknown-code' : 'blocked'));
    const connection = peer.connect(id, { reliable: true, serialization: 'raw' });
    connection.on('error', () => fail('blocked'));
    connection.on('open', () => {
      clearTimeout(timer);
      resolve(linkOf(connection, () => peer.destroy()));
    });
  });
}
