import { DT, GAME_SPEED, SERVICE, TIMING } from '../sim/config';
import { clamp } from '../sim/math';
import { isSpecial } from '../sim/receive';
import type { GameState, Touch } from '../sim/types';

/** Avancement de l'animation de frappe, de 0 à 1 : jambe armée, puis pied sur le ballon. */
export const KICK_WINDUP = 0.16;
export const KICK_CONTACT = 0.34;
const KICK_SECONDS = 0.92 / GAME_SPEED;

/**
 * Où en est la frappe d'un joueur, ou null s'il n'a rien à frapper. Avant le contact,
 * elle suit le tick prévu par la simulation et non une horloge : le pied rencontre
 * donc le ballon quel que soit le moment de l'appui.
 */
export function kickProgress(state: GameState, id: number, sinceKick: number): number | null {
  const followThrough = KICK_CONTACT + sinceKick / KICK_SECONDS;
  if (followThrough < 1) return followThrough;
  if (id !== state.active) return null;
  if (!state.buffered || !state.flight) return null;
  const left = Math.max(0, (state.flight.contactTick - state.tick) * DT);
  return KICK_CONTACT - (KICK_CONTACT - KICK_WINDUP) * Math.min(1, left / TIMING.swing);
}

/** Le receveur tend la jambe, lève le genou ou saute ce temps avant le contact, qu'il ait appuyé ou non. */
const REACH_SECONDS: Record<Touch, number> = {
  foot: 0.36 / GAME_SPEED,
  stretch: 0.36 / GAME_SPEED,
  thigh: 0.36 / GAME_SPEED,
  head: 0.44 / GAME_SPEED,
  knee: 0.44 / GAME_SPEED,
  // Il doit d'abord se retourner.
  heel: 0.6 / GAME_SPEED,
  kiss: 0.44 / GAME_SPEED,
  scorpion: 0.5 / GAME_SPEED,
};

/** À quel point le joueur est engagé vers le ballon, de 0 à 1 au contact. */
export function reachProgress(state: GameState, id: number): number {
  if (id !== state.active) return 0;
  if (state.phase !== 'rally' || !state.flight) return 0;
  const touch = state.flight.reception?.touch ?? 'foot';
  // Le ballon manqué, il retombe ou se redresse au lieu de rester figé. Le talon, lui, suit le ballon.
  if (isSpecial(touch) && touch !== 'heel' && state.tick > state.flight.contactTick) return 0;
  const left = Math.max(0, (state.flight.contactTick - state.tick) * DT);
  return Math.max(0, 1 - left / REACH_SECONDS[touch]);
}

/** Le pied vient se poser sur le ballon en ce temps. */
const STEP_ON_SECONDS = 0.12 / GAME_SPEED;
/** Il accompagne le ballon levé pendant ce temps : plus long, le genou monterait dans sa trajectoire. */
const FOLLOW_SECONDS = 0.03 / GAME_SPEED;

export interface ServePose {
  /** À quel point le pied est engagé, de 0 à 1. */
  progress: number;
  /** De 0, semelle sur le ballon, à 1, bout du pied dessous. */
  under: number;
}

/** Geste d'engagement d'un joueur, ou null s'il n'engage pas. Il suit les ticks prévus par la simulation. */
export function servePose({ tick, phase, serve, flight, active }: GameState, id: number): ServePose | null {
  if (id !== active) return null;
  if (phase === 'service' && serve) {
    const left = serve.liftTick === null ? Infinity : (serve.liftTick - tick) * DT;
    return {
      progress: Math.min(1, ((tick - serve.rollTick) * DT) / STEP_ON_SECONDS),
      under: clamp(1 - left / SERVICE.scoopSeconds),
    };
  }
  const following = phase === 'rally' && flight?.kind === 'lift' && (tick - flight.startTick) * DT < FOLLOW_SECONDS;
  return following ? { progress: 1, under: 1 } : null;
}
