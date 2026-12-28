import type { Camera } from '../render/camera';
import { throwVelocity, type Hole, type Planet, type World } from '../sim/world';
import { add, lerp, scale, sub, type Vec3 } from '../sim/vec';

export interface Held {
  planet?: Planet;
  hole?: Hole;
  /** Offset between the pointer and the hole, so it doesn't jump when grabbed. */
  offset: Vec3;
  target: Vec3;
  trail: { pos: Vec3; time: number }[];
}

const REACH = 0.13; // how close, in screen heights, counts as touching

/**
 * Picking up, moving and throwing. The mouse and both hands all go through
 * here, each under its own key, so they behave identically.
 */
export class Grabber {
  readonly held = new Map<string, Held>();
  onThrow: (speed: number) => void = () => {};

  constructor(private world: World, private camera: Camera) {}

  private screenDistance(p: Vec3, x: number, y: number) {
    const s = this.camera.toScreen(p);
    return s.depth <= 0 ? Infinity : Math.hypot((s.x - x) * this.camera.aspect, s.y - y) / 2;
  }

  planetNear(x: number, y: number, reach = REACH): Planet | undefined {
    let best: Planet | undefined;
    let bestDistance = reach;
    for (const p of this.world.planets) {
      const d = this.screenDistance(p.pos, x, y);
      if (!p.held && d < bestDistance) { best = p; bestDistance = d; }
    }
    return best;
  }

  holeNear(x: number, y: number, slack = 1): Hole | undefined {
    const size = (h: Hole) => (2.7 * h.rs) / (this.camera.toScreen(h.pos).depth * this.camera.lens[1] * 2);
    return this.world.holes.find((h) => !h.held && this.screenDistance(h.pos, x, y) < size(h) * slack);
  }

  grabPlanet(key: string, planet: Planet, x: number, y: number, now: number) {
    this.release(key, now);
    planet.held = true;
    planet.vel = [0, 0, 0];
    const target = this.camera.toWorld(x, y);
    this.held.set(key, { planet, offset: [0, 0, 0], target, trail: [{ pos: target, time: now }] });
  }

  grabHole(key: string, hole: Hole, x: number, y: number, now: number) {
    this.release(key, now);
    hole.held = true;
    hole.vel = [0, 0, 0];
    const at = this.camera.toWorld(x, y);
    this.held.set(key, { hole, offset: sub(hole.pos, at), target: hole.pos, trail: [{ pos: hole.pos, time: now }] });
  }

  move(key: string, x: number, y: number, now: number) {
    const h = this.held.get(key);
    if (!h) return;
    h.target = add(this.camera.toWorld(x, y), h.offset);
    h.trail.push({ pos: h.target, time: now });
    while (h.trail.length > 2 && now - h.trail[0].time > 110) h.trail.shift();
  }

  /** Launch velocity if it were let go right now. */
  velocity(h: Held, now: number): Vec3 {
    const first = h.trail[0];
    const last = h.trail[h.trail.length - 1];
    // A pointer that stopped moving sends no events, so measure up to now.
    const dt = (Math.max(now, last.time) - first.time) / 1000;
    if (dt < 0.008) return [0, 0, 0];
    return throwVelocity(scale(sub(last.pos, first.pos), 1 / dt));
  }

  release(key: string, now: number) {
    const h = this.held.get(key);
    if (!h) return;
    this.held.delete(key);
    const v = this.velocity(h, now);
    if (h.planet) {
      h.planet.held = false;
      h.planet.vel = v;
      this.onThrow(Math.hypot(...v));
    }
    if (h.hole) {
      h.hole.held = false;
      h.hole.vel = scale(v, 0.5);
    }
  }

  releaseAll(now: number) {
    for (const key of [...this.held.keys()]) this.release(key, now);
  }

  /** Eases held things toward the pointer. Runs on real time, even in slow motion. */
  update(dt: number) {
    const k = 1 - Math.exp(-22 * dt);
    for (const [key, h] of this.held) {
      // Reset, a merger or the tide can take something out of your hand.
      if (h.planet && !this.world.planets.includes(h.planet)) { this.held.delete(key); continue; }
      if (h.hole && !this.world.holes.includes(h.hole)) { this.held.delete(key); continue; }
      const body = (h.planet ?? h.hole)!;
      body.pos = lerp(body.pos, h.target, k);
    }
  }
}
