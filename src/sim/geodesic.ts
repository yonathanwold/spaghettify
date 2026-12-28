import { add, addScaled, cross, dot, length, normalize, scale, sub, type Vec3 } from './vec';

/** A black hole as light sees it: a position and a Schwarzschild radius. */
export interface Lens {
  pos: Vec3;
  rs: number;
}

/**
 * Bending of a light ray near one or more black holes.
 *
 * In Schwarzschild geometry the orbit equation for light, u'' + u = 1.5 rs u²,
 * is the same one you get for a particle feeling the central force
 *     a = -1.5 rs h² r̂ / r⁴,   h = |r × v|
 * so integrating that force traces the exact light path around ONE hole.
 * For two holes we add the forces. That is an approximation: the true
 * two-body metric has no closed form.
 *
 * The fragment shader (scene.frag.glsl) runs this same function per pixel.
 */
export function lightAcceleration(p: Vec3, v: Vec3, lenses: Lens[]): Vec3 {
  let a: Vec3 = [0, 0, 0];
  for (const { pos, rs } of lenses) {
    const r = sub(p, pos);
    const r2 = dot(r, r);
    const h = cross(r, v);
    a = add(a, scale(r, (-1.5 * rs * dot(h, h)) / (r2 * r2 * Math.sqrt(r2))));
  }
  return a;
}

export interface LightPath {
  points: Vec3[];
  captured: boolean;
  /** Direction of travel at the end of the path. */
  direction: Vec3;
}

export function traceLight(
  origin: Vec3,
  direction: Vec3,
  lenses: Lens[],
  { maxSteps = 400, maxDistance = 40, stepScale = 0.08 } = {},
): LightPath {
  let p = origin;
  let v = normalize(direction);
  const points: Vec3[] = [p];
  let travelled = 0;
  for (let i = 0; i < maxSteps && travelled < maxDistance; i++) {
    let step = Infinity;
    for (const { pos, rs } of lenses) {
      const r = length(sub(p, pos));
      if (r < rs) return { points, captured: true, direction: normalize(v) };
      step = Math.min(step, Math.max(0.03 * rs, stepScale * (r - 0.6 * rs)));
    }
    // Leapfrog: half kick, drift, half kick.
    v = addScaled(v, lightAcceleration(p, v, lenses), step / 2);
    p = addScaled(p, v, step);
    v = addScaled(v, lightAcceleration(p, v, lenses), step / 2);
    travelled += step;
    points.push(p);
  }
  return { points, captured: false, direction: normalize(v) };
}
