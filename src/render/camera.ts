import { add, addScaled, clamp, cross, dot, lerp, normalize, scale, sub, type Vec3 } from '../sim/vec';

const FOV = (50 * Math.PI) / 180;
/** The plane you drag things in leans away from you, so orbits pass behind the hole. */
const PLANE_LEAN = (38 * Math.PI) / 180;

/** Orbit camera, plus the conversions between screen and world. */
export class Camera {
  yaw = 0.5;
  pitch = 0.2;
  distance = 20;
  /** Backs the camera off as the holes grow, so they never fill the screen. */
  fit = 1;
  target: Vec3 = [0, 0, 0];
  aspect = 1;

  pos: Vec3 = [0, 0, 0];
  right: Vec3 = [1, 0, 0];
  up: Vec3 = [0, 1, 0];
  forward: Vec3 = [0, 0, -1];

  constructor() {
    this.update();
  }

  /** tan(fov/2) for x and y. Narrow screens widen the view so the disk still fits. */
  get lens(): [number, number] {
    const y = Math.tan(FOV / 2) * Math.max(1, 1.15 / this.aspect);
    return [y * this.aspect, y];
  }

  orbit(dx: number, dy: number) {
    this.yaw -= dx;
    this.pitch = clamp(this.pitch + dy, -1.35, 1.35);
  }

  zoom(factor: number) {
    this.distance = clamp(this.distance * factor, 9, 32);
  }

  follow(p: Vec3, mass: number, amount: number) {
    this.target = lerp(this.target, p, amount);
    this.fit += (Math.max(mass, 0.8) ** 0.6 - this.fit) * amount;
  }

  update() {
    const cp = Math.cos(this.pitch);
    const back: Vec3 = [Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp];
    this.pos = addScaled(this.target, back, this.distance * this.fit);
    this.forward = scale(back, -1);
    this.right = normalize(cross(this.forward, [0, 1, 0]));
    this.up = cross(this.right, this.forward);
  }

  /** "Up" within the drag plane. */
  get planeUp(): Vec3 {
    return add(scale(this.up, Math.cos(PLANE_LEAN)), scale(this.forward, Math.sin(PLANE_LEAN)));
  }

  /** Screen point (-1..1, y up) to a point on the drag plane. */
  toWorld(x: number, y: number): Vec3 {
    const [lx, ly] = this.lens;
    const ray = add(this.forward, add(scale(this.right, x * lx), scale(this.up, y * ly)));
    const n = cross(this.right, this.planeUp);
    const t = dot(sub(this.target, this.pos), n) / dot(ray, n);
    return addScaled(this.pos, ray, clamp(t, 2, 60));
  }

  /** World point to screen (-1..1, y up) and depth, ignoring lensing. */
  toScreen(p: Vec3): { x: number; y: number; depth: number } {
    const rel = sub(p, this.pos);
    const depth = dot(rel, this.forward);
    const [lx, ly] = this.lens;
    return { x: dot(rel, this.right) / (depth * lx), y: dot(rel, this.up) / (depth * ly), depth };
  }
}
