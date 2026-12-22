import { describe, expect, it } from 'vitest';
import { createQualityGovernor, SCALES } from './quality';

/** Joue `count` images dont la durée dépend de la définition courante. */
function play(govern: (ms: number) => number, count: number, cost: (scale: number) => number, from = 1): number {
  let scale = from;
  for (let i = 0; i < count; i++) scale = govern(cost(scale));
  return scale;
}

describe('qualité automatique', () => {
  it('garde la pleine définition quand le jeu est fluide', () => {
    expect(play(createQualityGovernor(), 2000, () => 16.7)).toBe(1);
  });

  it('descend jusqu’au premier palier fluide, et y reste', () => {
    // Coût proportionnel au nombre de pixels : 27 ms en pleine définition, 17,3 ms au premier palier.
    const govern = createQualityGovernor();
    expect(play(govern, 2000, (scale) => 27 * scale * scale)).toBe(SCALES[1]);
  });

  it('revient à la pleine définition si la baisser ne change rien', () => {
    const govern = createQualityGovernor();
    expect(play(govern, 130, () => 33.3)).toBeLessThan(1);
    expect(play(govern, 2000, () => 33.3)).toBe(1);
  });

  it('reste au dernier palier si le jeu y rame encore, mais moins', () => {
    expect(play(createQualityGovernor(), 2000, (scale) => 100 * scale)).toBe(SCALES.at(-1));
  });

  it('ignore les longues pauses d’un onglet masqué', () => {
    const govern = createQualityGovernor();
    let scale = 1;
    for (let i = 0; i < 1000; i++) scale = govern(i % 5 ? 16.7 : 1000);
    expect(scale).toBe(1);
  });
});
