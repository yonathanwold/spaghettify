import { Debris } from './debris';
import { circularSpeed, GM, leapfrog, tidalRadius } from './gravity';
import { PLANET_KINDS, type PlanetKind } from './planets';
import { add, addScaled, clamp, cross, length, lerp, normalize, scale, sub, type Vec3 } from './vec';

export const MAX_PLANETS = 8;
export const MIN_MASS = 0.5;
export const MAX_MASS = 2;
const FIXED_DT = 1 / 240;
const MAX_THROW = 9;

export interface Hole {
  pos: Vec3;
  vel: Vec3;
  /** Schwarzschild radius, which is proportional to mass. */
  rs: number;
  /** Axis of the accretion disk. */
  normal: Vec3;
  /** How much extra light the disk gives off after a meal. Decays. */
  flare: number;
  held: boolean;
}

export interface Planet {
  id: number;
  kind: PlanetKind;
  pos: Vec3;
  vel: Vec3;
  radius: number;
  /** 1 = intact, 0 = fully shredded. */
  mass: number;
  /** Tidal stretch along `axis`; 1 = round. */
  stretch: number;
  axis: Vec3;
  seed: number;
  spin: number;
  held: boolean;
}

export type WorldEvent =
  | { type: 'swallow'; pos: Vec3; size: number }
  | { type: 'tear'; pos: Vec3 }
  | { type: 'collide'; pos: Vec3 }
  | { type: 'merge'; pos: Vec3; mass: number };

/** Turns the raw speed of a flick into a launch speed that never gets silly. */
export function throwVelocity(raw: Vec3): Vec3 {
  const speed = length(raw);
  return speed < 1e-6 ? [0, 0, 0] : scale(raw, (MAX_THROW * Math.tanh((speed * 0.4) / MAX_THROW)) / speed);
}

export class World {
  holes: Hole[] = [];
  planets: Planet[] = [];
  readonly debris = new Debris();
  time = 0;
  eaten = 0;
  onEvent: (e: WorldEvent) => void = () => {};
  private accumulator = 0;
  private nextId = 1;

  constructor() {
    this.reset();
  }

  reset() {
    this.holes = [
      { pos: [0, 0, 0], vel: [0, 0, 0], rs: 1, normal: normalize([0.1, 1, 0.04]), flare: 0, held: false },
    ];
    this.planets = [];
    this.debris.clear();
    this.eaten = 0;
  }

  get totalMass() {
    return this.holes.reduce((m, h) => m + h.rs, 0);
  }

  get centerOfMass(): Vec3 {
    let c: Vec3 = [0, 0, 0];
    for (const h of this.holes) c = addScaled(c, h.pos, h.rs / this.totalMass);
    return c;
  }

  /** Scales every hole so the total mass hits the target. */
  setMass(total: number) {
    const k = clamp(total, MIN_MASS, MAX_MASS) / this.totalMass;
    for (const h of this.holes) h.rs *= k;
  }

  addPlanet(kindId: number, pos: Vec3, vel: Vec3 = [0, 0, 0], held = false): Planet {
    if (this.planets.length >= MAX_PLANETS) {
      // The GPU has a fixed number of slots, so the oldest free planet makes room.
      const oldest = this.planets.findIndex((p) => !p.held);
      this.planets.splice(Math.max(oldest, 0), 1);
    }
    const kind = PLANET_KINDS[kindId];
    const planet: Planet = {
      id: this.nextId++, kind, pos, vel, held,
      radius: kind.radius * (0.88 + Math.random() * 0.24),
      mass: 1, stretch: 1, axis: [1, 0, 0],
      seed: Math.random() * 50, spin: 0.3 + Math.random() * 0.5,
    };
    this.planets.push(planet);
    return planet;
  }

  /** Puts a planet on a near-circular orbit in the plane spanned by right/up. */
  launchIntoOrbit(kindId: number, right: Vec3, up: Vec3, angle = Math.random() * Math.PI * 2) {
    const outer = this.holes.length > 1 ? 13 : 7.5 + Math.random() * 2.5;
    const out = add(scale(right, Math.cos(angle)), scale(up, Math.sin(angle)));
    const along = add(scale(right, -Math.sin(angle)), scale(up, Math.cos(angle)));
    const speed = circularSpeed(outer, this.totalMass) * (0.92 + Math.random() * 0.14);
    return this.addPlanet(kindId, addScaled(this.centerOfMass, out, outer), scale(along, speed));
  }

  /** Adds a companion hole on a circular orbit. Gravitational waves do the rest. */
  addSecondHole() {
    if (this.holes.length > 1) return false;
    const first = this.holes[0];
    const rs = clamp(first.rs * 0.75, 0.45, 1.1);
    const total = first.rs + rs;
    const d = 9.5;
    const dir: Vec3 = normalize([0.94, 0.12, 0.33]);
    const along = normalize(cross([0.1, 1, 0.1], dir));
    const speed = Math.sqrt((GM * total) / d);
    const center = first.pos;
    first.pos = addScaled(center, dir, (-d * rs) / total);
    first.vel = scale(along, (-speed * rs) / total);
    this.holes.push({
      pos: addScaled(center, dir, (d * first.rs) / total),
      vel: scale(along, (speed * first.rs) / total),
      rs, normal: normalize([-0.45, 1, 0.3]), flare: 0.3, held: false,
    });
    return true;
  }

  /** Orbital frequency of the pair, or null with fewer than two holes. */
  get binary() {
    if (this.holes.length < 2) return null;
    const [a, b] = this.holes;
    const d = length(sub(a.pos, b.pos));
    return { separation: d, frequency: Math.sqrt((GM * (a.rs + b.rs)) / d ** 3) / (2 * Math.PI) };
  }

  /** Where a planet let go here, at this velocity, would travel. */
  predict(pos: Vec3, vel: Vec3, seconds = 2.6): Vec3[] {
    const body = { pos, vel };
    const path: Vec3[] = [pos];
    const dt = 1 / 120;
    for (let i = 1; i < seconds / dt; i++) {
      leapfrog(body, this.holes, dt);
      if (i % 5 === 0) path.push(body.pos);
      if (this.holes.some((h) => length(sub(body.pos, h.pos)) < h.rs * 1.1)) break;
    }
    return path;
  }

  /** Advances in fixed slices, so behaviour doesn't depend on the frame rate. */
  update(dt: number) {
    this.accumulator = Math.min(this.accumulator + dt, 0.1);
    while (this.accumulator >= FIXED_DT) {
      this.accumulator -= FIXED_DT;
      this.time += FIXED_DT;
      this.stepHoles(FIXED_DT);
      this.stepPlanets(FIXED_DT);
    }
    this.debris.step(dt / 2, this.holes);
    this.debris.step(dt / 2, this.holes);
  }

  private stepHoles(dt: number) {
    for (const h of this.holes) h.flare *= Math.exp(-0.55 * dt);
    if (this.holes.length === 1) {
      const h = this.holes[0];
      if (!h.held) {
        h.vel = scale(h.vel, Math.exp(-2.5 * dt));
        h.pos = addScaled(h.pos, h.vel, dt);
      }
      return;
    }
    const [a, b] = this.holes;
    const rel = sub(b.pos, a.pos);
    const d = Math.max(length(rel), 0.3);
    const total = a.rs + b.rs;
    if (d < 0.95 * total) return this.merge(a, b);
    const pull = scale(rel, GM / d ** 3);
    // Energy lost to gravitational waves. Peters (1964): the decay goes as
    // 1/d⁴, which is why the last few orbits happen all at once.
    const relVel = sub(b.vel, a.vel);
    const loss = Math.min(120 / d ** 4, 3);
    a.vel = addScaled(addScaled(a.vel, pull, b.rs * dt), relVel, (loss * dt * b.rs) / total);
    b.vel = addScaled(addScaled(b.vel, pull, -a.rs * dt), relVel, (-loss * dt * a.rs) / total);
    // Bleed off drift of the pair, and stop one being flung out of the scene.
    const drift = add(scale(a.vel, a.rs / total), scale(b.vel, b.rs / total));
    for (const h of this.holes) {
      if (h.held) { h.vel = [0, 0, 0]; continue; }
      h.vel = addScaled(h.vel, drift, -Math.min(1.5 * dt, 1));
      if (d > 14) h.vel = scale(h.vel, Math.exp(-1.5 * dt));
      h.pos = addScaled(h.pos, h.vel, dt);
    }
  }

  private merge(a: Hole, b: Hole) {
    const total = a.rs + b.rs;
    const pos = lerp(a.pos, b.pos, b.rs / total);
    this.holes = [{
      pos,
      vel: [0, 0, 0],
      rs: Math.min(total * 0.95, MAX_MASS), // about 5% of the mass leaves as waves
      normal: normalize(add(scale(a.normal, a.rs), scale(b.normal, b.rs))),
      flare: 2.2,
      held: false,
    }];
    for (let i = 0; i < 1500; i++) {
      const dir = normalize([Math.random() - 0.5, (Math.random() - 0.5) * 0.5, Math.random() - 0.5]);
      this.debris.emit(addScaled(pos, dir, total * 1.6), scale(dir, 11 + Math.random() * 10), [0.7, 0.85, 1], 0.4, 3, 3);
    }
    this.onEvent({ type: 'merge', pos, mass: total });
  }

  private stepPlanets(dt: number) {
    const center = this.centerOfMass;
    for (const p of this.planets) {
      if (!p.held) {
        // Smaller slices close in, where the pull changes fastest.
        const n = this.nearestHole(p.pos).distance < 4 * this.totalMass ? 3 : 1;
        for (let i = 0; i < n; i++) leapfrog(p, this.holes, dt / n);
      }
      this.applyTides(p, dt);
    }
    for (let i = this.planets.length - 1; i >= 0; i--) {
      const p = this.planets[i];
      const { hole, distance } = this.nearestHole(p.pos);
      if (distance < hole.rs * 1.15 + p.radius * 0.25 || p.mass < 0.06) {
        this.swallow(p, hole);
        this.planets.splice(i, 1);
      } else if (length(sub(p.pos, center)) > 70) {
        this.planets.splice(i, 1);
      }
    }
    this.collidePlanets();
  }

  private nearestHole(p: Vec3) {
    let hole = this.holes[0];
    let distance = Infinity;
    for (const h of this.holes) {
      const d = length(sub(p, h.pos));
      if (d - h.rs < distance - hole.rs) { distance = d; hole = h; }
    }
    return { hole, distance };
  }

  private applyTides(p: Planet, dt: number) {
    const { hole, distance } = this.nearestHole(p.pos);
    const limit = tidalRadius(hole.rs, p.kind.tide);
    const toHole = normalize(sub(hole.pos, p.pos));
    p.axis = toHole;
    const target = clamp((1.7 * limit / distance) ** 3 * 0.35 + 0.65, 1, 3.4);
    p.stretch += (target - p.stretch) * (1 - Math.exp(-9 * dt));
    if (distance > limit) return;

    // Inside the limit the planet comes apart, streaming from both ends.
    if (p.mass === 1) this.onEvent({ type: 'tear', pos: p.pos });
    const rate = 1.9 * (limit / distance) ** 2;
    const lost = Math.min(p.mass, rate * dt);
    p.mass -= lost;
    let count = lost * 2600;
    if (Math.random() < count % 1) count++;
    for (let i = 0; i < Math.floor(count); i++) {
      const end = Math.random() < 0.62 ? 1 : -1;
      const reach = p.radius * p.stretch * (0.5 + Math.random() * 0.5) * end;
      const from = addScaled(p.pos, toHole, reach);
      const heat = Math.random() * 0.5;
      const c = p.kind.debris;
      this.debris.emit(from, addScaled(p.vel, toHole, end * (0.4 + Math.random() * 2.4)), [c[0] + heat, c[1] + heat * 0.6, c[2] + heat * 0.3], p.radius * 0.45, 0.9);
    }
  }

  private swallow(p: Planet, hole: Hole) {
    hole.flare = Math.min(hole.flare + 0.35 + p.mass * p.radius, 2.5);
    hole.rs = Math.min(hole.rs * (1 + 0.02 * p.radius), MAX_MASS);
    this.eaten++;
    this.onEvent({ type: 'swallow', pos: p.pos, size: p.radius });
  }

  private collidePlanets() {
    for (let i = 0; i < this.planets.length; i++) {
      for (let j = i + 1; j < this.planets.length; j++) {
        const a = this.planets[i], b = this.planets[j];
        if (a.held || b.held) continue;
        if (length(sub(a.pos, b.pos)) > (a.radius + b.radius) * 0.85) continue;
        const pos = lerp(a.pos, b.pos, 0.5);
        const shared = scale(add(a.vel, b.vel), 0.5);
        for (const p of [a, b]) {
          for (let n = 0; n < 900; n++) this.debris.emit(p.pos, lerp(p.vel, shared, 0.6), p.kind.debris, p.radius * 1.6, 7);
        }
        this.planets.splice(j, 1);
        this.planets.splice(i, 1);
        this.onEvent({ type: 'collide', pos });
        return;
      }
    }
  }
}
