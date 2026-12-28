import { circularSpeed, GM } from './gravity';
import { cross, normalize, type Vec3 } from './vec';

export const MAX_DEBRIS = 9000;

interface DebrisHole {
  pos: Vec3;
  rs: number;
  normal: Vec3;
  flare: number;
}

/**
 * Glowing rubble from torn-up planets. Flat typed arrays instead of objects,
 * because this is thousands of items a frame and they go straight to the GPU.
 */
export class Debris {
  readonly pos = new Float32Array(MAX_DEBRIS * 3);
  readonly vel = new Float32Array(MAX_DEBRIS * 3);
  /** rgb + remaining life (0..1), uploaded as-is. */
  readonly color = new Float32Array(MAX_DEBRIS * 4);
  private readonly lifetime = new Float32Array(MAX_DEBRIS);
  private next = 0;

  emit(p: Vec3, v: Vec3, color: Vec3, spread: number, speedSpread: number, lifetime = 9) {
    const i = this.next;
    this.next = (this.next + 1) % MAX_DEBRIS;
    for (let k = 0; k < 3; k++) {
      this.pos[i * 3 + k] = p[k] + (Math.random() - 0.5) * spread;
      this.vel[i * 3 + k] = v[k] + (Math.random() - 0.5) * speedSpread;
      this.color[i * 4 + k] = color[k];
    }
    this.color[i * 4 + 3] = 1;
    this.lifetime[i] = lifetime * (0.5 + Math.random() * 0.8);
  }

  clear() {
    this.color.fill(0);
  }

  step(dt: number, holes: DebrisHole[]) {
    const { pos, vel, color } = this;
    for (let i = 0; i < MAX_DEBRIS; i++) {
      const life = color[i * 4 + 3];
      if (life <= 0) continue;
      const a = i * 3;
      let ax = 0, ay = 0, az = 0;
      let nearest: DebrisHole | null = null;
      let nearestRatio = Infinity;
      for (const h of holes) {
        const dx = h.pos[0] - pos[a], dy = h.pos[1] - pos[a + 1], dz = h.pos[2] - pos[a + 2];
        const r = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-6;
        const gap = Math.max(r - h.rs, 0.25 * h.rs);
        const g = (GM * h.rs) / (gap * gap * r);
        ax += dx * g; ay += dy * g; az += dz * g;
        if (r / h.rs < nearestRatio) { nearestRatio = r / h.rs; nearest = h; }
      }
      vel[a] += ax * dt; vel[a + 1] += ay * dt; vel[a + 2] += az * dt;

      if (nearest && nearestRatio < 1.15) {
        color[i * 4 + 3] = 0;
        nearest.flare = Math.min(nearest.flare + 0.0012, 2.5);
        continue;
      }
      // Friction with the disk: nearby rubble is dragged toward a circular
      // orbit in the disk plane, so a shredded planet settles into the disk.
      if (nearest && nearestRatio < 8) this.settle(a, nearest, nearestRatio * nearest.rs, dt);

      pos[a] += vel[a] * dt; pos[a + 1] += vel[a + 1] * dt; pos[a + 2] += vel[a + 2] * dt;
      color[i * 4 + 3] = life - dt / this.lifetime[i];
    }
  }

  private settle(a: number, h: DebrisHole, r: number, dt: number) {
    const { pos, vel } = this;
    const rel: Vec3 = [pos[a] - h.pos[0], pos[a + 1] - h.pos[1], pos[a + 2] - h.pos[2]];
    const dir = normalize(cross(h.normal, rel));
    const v = circularSpeed(r, h.rs) * 0.94; // slightly slow, so it spirals in
    const height = rel[0] * h.normal[0] + rel[1] * h.normal[1] + rel[2] * h.normal[2];
    const k = 1 - Math.exp(-0.7 * dt);
    for (let j = 0; j < 3; j++) {
      vel[a + j] += (dir[j] * v - vel[a + j]) * k - h.normal[j] * height * 4 * dt;
    }
  }
}
