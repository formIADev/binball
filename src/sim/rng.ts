/** Mulberry32. L'état tient dans un entier stocké dans la partie, donc rejouable. */
export function nextRandom(holder: { rng: number }): number {
  holder.rng = (holder.rng + 0x6d2b79f5) | 0;
  let t = holder.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Point uniforme dans un disque horizontal. */
export function randomInDisc(holder: { rng: number }, radius: number): { x: number; z: number } {
  const distance = radius * Math.sqrt(nextRandom(holder));
  const angle = 2 * Math.PI * nextRandom(holder);
  return { x: distance * Math.cos(angle), z: distance * Math.sin(angle) };
}
