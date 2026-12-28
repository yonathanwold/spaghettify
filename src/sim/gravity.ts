import { addScaled, dot, length, sub, type Vec3 } from './vec';

/** Anything that pulls: `rs` is the Schwarzschild radius, which doubles as mass. */
export interface Attractor {
  pos: Vec3;
  rs: number;
}

/**
 * G·M for a hole with rs = 1, in world units. It sets how fast the simulation
 * feels. c follows from rs = 2GM/c².
 */
export const GM = 200;
export const C = Math.sqrt(2 * GM);

/**
 * Paczyński–Wiita pseudo-Newtonian gravity: a = GM / (r - rs)².
 *
 * One small change to Newton, and it reproduces the relativistic facts that
 * matter here: no stable orbit inside 3 rs, and a plunge you can't escape.
 */
export function gravityAt(p: Vec3, attractors: Attractor[]): Vec3 {
  const a: Vec3 = [0, 0, 0];
  for (const { pos, rs } of attractors) {
    const dx = pos[0] - p[0];
    const dy = pos[1] - p[1];
    const dz = pos[2] - p[2];
    const r = Math.hypot(dx, dy, dz) || 1e-6;
    const gap = Math.max(r - rs, 0.15 * rs); // keep the pull finite at the horizon
    const g = (GM * rs) / (gap * gap * r);
    a[0] += dx * g;
    a[1] += dy * g;
    a[2] += dz * g;
  }
  return a;
}

export interface Body {
  pos: Vec3;
  vel: Vec3;
}

/** One leapfrog step. Symplectic, so orbits don't slowly gain or lose energy. */
export function leapfrog(b: Body, attractors: Attractor[], dt: number) {
  b.vel = addScaled(b.vel, gravityAt(b.pos, attractors), dt / 2);
  b.pos = addScaled(b.pos, b.vel, dt);
  b.vel = addScaled(b.vel, gravityAt(b.pos, attractors), dt / 2);
}

/** Speed of a circular orbit at distance r. */
export const circularSpeed = (r: number, rs: number) => Math.sqrt(GM * rs * r) / Math.max(r - rs, 0.1);

/** Specific orbital energy: negative means bound to the hole. */
export function orbitalEnergy(b: Body, hole: Attractor) {
  const r = length(sub(b.pos, hole.pos));
  return dot(b.vel, b.vel) / 2 - (GM * hole.rs) / (r - hole.rs);
}

/**
 * Distance at which the hole's tide beats a planet's own gravity, which grows
 * with the cube root of the hole's mass. `strength` is how close a planet can
 * get to a unit-mass hole before it comes apart.
 */
export const tidalRadius = (rs: number, strength: number) => strength * Math.cbrt(rs);
