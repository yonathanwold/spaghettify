import { describe, expect, it } from 'vitest';
import { traceLight } from '../src/sim/geodesic';
import { circularSpeed, leapfrog, orbitalEnergy } from '../src/sim/gravity';
import { length, type Vec3 } from '../src/sim/vec';
import { throwVelocity, World } from '../src/sim/world';

const hole = { pos: [0, 0, 0] as Vec3, rs: 1 };
/** Fires a ray past the hole, missing its centre by `b`. */
const shoot = (b: number, from = 400) =>
  traceLight([-from, b, 0], [1, 0, 0], [hole], { maxDistance: 2 * from, maxSteps: 20_000, stepScale: 0.02 });

describe('light', () => {
  it('is captured inside the critical impact parameter, 3√3/2 rs = 2.598 rs', () => {
    expect(shoot(2.57).captured).toBe(true);
    expect(shoot(2.63).captured).toBe(false);
  });

  it('bends by 2 rs / b when it passes far away, twice the Newtonian answer', () => {
    const b = 60;
    const { direction } = shoot(b, 6000);
    const angle = -Math.atan2(direction[1], direction[0]);
    expect(angle / (2 / b)).toBeGreaterThan(0.98);
    expect(angle / (2 / b)).toBeLessThan(1.04); // the next-order term adds about 2.5%
  });
});

describe('orbits', () => {
  const orbit = (r: number, speedFactor: number, seconds: number) => {
    const body = { pos: [r, 0, 0] as Vec3, vel: [0, circularSpeed(r, 1) * speedFactor, 0] as Vec3 };
    const start = orbitalEnergy(body, hole);
    let min = r, max = r;
    for (let i = 0; i < seconds * 960; i++) {
      leapfrog(body, [hole], 1 / 960);
      const d = length(body.pos);
      min = Math.min(min, d);
      max = Math.max(max, d);
      if (d < 1.2) break;
    }
    return { min, max, drift: Math.abs(orbitalEnergy(body, hole) / start - 1) };
  };

  it('keeps a circular orbit circular and conserves energy', () => {
    const { min, max, drift } = orbit(8, 1, 30);
    expect(max - min).toBeLessThan(0.02);
    expect(drift).toBeLessThan(1e-4);
  });

  it('has no stable orbit inside 3 rs', () => {
    expect(orbit(3.6, 0.995, 20).min).toBeGreaterThan(3);
    expect(orbit(2.6, 0.995, 20).min).toBeLessThan(1.3);
  });
});

describe('world', () => {
  const run = (w: World, seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) w.update(1 / 60);
  };

  it('tears up and swallows a planet dropped from rest', () => {
    const w = new World();
    const events: string[] = [];
    w.onEvent = (e) => events.push(e.type);
    w.addPlanet(0, [6, 2, 0]);
    run(w, 4);
    expect(events).toEqual(['tear', 'swallow']);
    expect(w.planets).toHaveLength(0);
    expect(w.eaten).toBe(1);
    expect(w.holes[0].rs).toBeGreaterThan(1);
  });

  it('merges two holes within 5 to 20 seconds and loses mass to waves', () => {
    const w = new World();
    let mergedAt = 0;
    w.onEvent = (e) => e.type === 'merge' && (mergedAt = w.time);
    w.addSecondHole();
    const before = w.totalMass;
    run(w, 20);
    expect(mergedAt).toBeGreaterThan(5);
    expect(mergedAt).toBeLessThan(20);
    expect(w.holes).toHaveLength(1);
    expect(w.totalMass).toBeCloseTo(before * 0.95, 5);
  });

  it('never exceeds the number of planets the shader has room for', () => {
    const w = new World();
    for (let i = 0; i < 30; i++) w.addPlanet(i % 5, [10 + i, 0, 0]);
    expect(w.planets).toHaveLength(8);
  });

  it('caps throw speed and keeps direction', () => {
    const v = throwVelocity([3000, 0, 0]);
    expect(v[0]).toBeLessThanOrEqual(9);
    expect(v[0]).toBeGreaterThan(8.9);
    expect(throwVelocity([0, 0, 0])).toEqual([0, 0, 0]);
  });
});
