import { describe, expect, it } from 'vitest';
import { Cloth, CLOTHS } from '../src/cloth/sim';

const run = (cloth: Cloth, seconds: number) => {
  for (let i = 0; i < seconds * 60; i++) cloth.step();
};

describe.each(Object.entries(CLOTHS))('cloth: %s', (_, shape) => {
  it('hangs from its pegs, keeps its size and comes to rest', () => {
    const cloth = new Cloth(shape);
    const pegs = [cloth.at[0]!, cloth.at[1]!, cloth.at[2]!];
    run(cloth, 4);
    expect([cloth.at[0], cloth.at[1], cloth.at[2]]).toEqual(pegs);
    expect(cloth.strain()).toBeLessThan(0.05);
    expect(cloth.motion).toBeLessThan(1e-3);
    const lowest = Math.max(...Array.from({ length: cloth.count }, (__, i) => cloth.at[i * 3 + 1]!));
    expect(lowest).toBeGreaterThan(shape.height * 0.95);
    expect(lowest).toBeLessThan(shape.height * 1.12);
  });

  it('survives the rudest tug and settles again', () => {
    const cloth = new Cloth(shape);
    run(cloth, 0.5);
    cloth.grab(cloth.count - 1);
    for (let i = 0; i < 90; i++) {
      cloth.moveHand(Math.sin(i) * 50, Math.cos(i) * 50, 9);
      cloth.step();
      expect(Number.isFinite(cloth.at[cloth.count * 3 - 1]!)).toBe(true);
    }
    cloth.release();
    run(cloth, 4);
    expect(cloth.strain()).toBeLessThan(0.06);
    expect(cloth.motion).toBeLessThan(1e-3);
  });
});
