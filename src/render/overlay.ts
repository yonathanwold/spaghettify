import type { HandView } from '../hands/controller';
import type { Grabber } from '../input/grabber';
import { traceLight } from '../sim/geodesic';
import { add, addScaled, scale, type Vec3 } from '../sim/vec';
import type { World } from '../sim/world';
import type { Camera } from './camera';

/** Pairs of landmarks joined by a bone. */
const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

/** Flat drawing on top of the scene: throw previews, light paths and hands. */
export class Overlay {
  private ctx: CanvasRenderingContext2D;
  private width = 1;
  private height = 1;

  constructor(private canvas: HTMLCanvasElement, private camera: Camera) {
    this.ctx = canvas.getContext('2d')!;
  }

  resize(width: number, height: number, pixelRatio: number) {
    const ratio = Math.min(pixelRatio, 2);
    this.width = width;
    this.height = height;
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  draw(world: World, grabber: Grabber, hands: HandView[], lightPaths: boolean, now: number) {
    this.ctx.clearRect(0, 0, this.width, this.height);
    if (lightPaths) this.drawLightPaths(world);
    for (const h of grabber.held.values()) {
      if (h.planet) this.drawPrediction(world.predict(h.planet.pos, grabber.velocity(h, now)));
    }
    for (const h of hands) this.drawHand(h);
  }

  private px(x: number, y: number): [number, number] {
    return [(x * 0.5 + 0.5) * this.width, (0.5 - y * 0.5) * this.height];
  }

  private drawPrediction(path: Vec3[]) {
    const { ctx } = this;
    ctx.fillStyle = '#fff';
    path.forEach((p, i) => {
      const s = this.camera.toScreen(p);
      if (s.depth < 1) return;
      ctx.globalAlpha = 0.85 * (1 - i / path.length);
      ctx.beginPath();
      ctx.arc(...this.px(s.x, s.y), 1.9, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  /** A curtain of parallel rays entering from the left, traced around the hole. */
  private drawLightPaths(world: World) {
    const { ctx, camera } = this;
    const lenses = world.holes;
    const center = world.centerOfMass;
    ctx.lineWidth = 1.4;
    ctx.lineJoin = 'round';
    for (let b = -8; b <= 8.01; b += 0.5) {
      const start = add(center, add(scale(camera.right, -17), scale(camera.up, b)));
      const path = traceLight(start, camera.right, lenses, { maxDistance: 36, maxSteps: 260 });
      ctx.strokeStyle = path.captured ? '#ff6b57' : '#a9e4ff';
      ctx.globalAlpha = path.captured ? 0.75 : 0.5;
      ctx.beginPath();
      let drawing = false;
      for (const p of path.points) {
        const s = camera.toScreen(p);
        if (s.depth < 1) { drawing = false; continue; }
        const [x, y] = this.px(s.x, s.y);
        if (drawing) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        drawing = true;
      }
      ctx.stroke();
      if (!path.captured) this.arrowHead(path.points.at(-1)!, path.direction);
    }
    ctx.globalAlpha = 1;
  }

  private arrowHead(at: Vec3, dir: Vec3) {
    const a = this.camera.toScreen(addScaled(at, dir, -0.4));
    const b = this.camera.toScreen(at);
    if (a.depth < 1 || b.depth < 1) return;
    const [ax, ay] = this.px(a.x, a.y);
    const [bx, by] = this.px(b.x, b.y);
    const angle = Math.atan2(by - ay, bx - ax);
    this.ctx.beginPath();
    for (const side of [-2.6, 2.6]) {
      this.ctx.moveTo(bx, by);
      this.ctx.lineTo(bx + Math.cos(angle + side) * 7, by + Math.sin(angle + side) * 7);
    }
    this.ctx.stroke();
  }

  /** The hand as a constellation: stars at the joints, thin lines between. */
  private drawHand(hand: HandView) {
    const { ctx } = this;
    const active = hand.pose === 'pinch' || hand.doing.startsWith('Moving') || hand.doing.startsWith('Changing');
    const at = (i: number) => this.px(hand.points[i].x, hand.points[i].y);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.3;
    ctx.globalAlpha = active ? 0.7 : 0.35;
    ctx.beginPath();
    for (const [a, b] of BONES) {
      ctx.moveTo(...at(a));
      ctx.lineTo(...at(b));
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#fff';
    ctx.shadowColor = '#a9e4ff';
    ctx.shadowBlur = active ? 14 : 7;
    for (let i = 0; i < 21; i++) {
      const tip = i % 4 === 0 && i > 0;
      ctx.beginPath();
      ctx.arc(...at(i), tip ? 4 : 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.shadowBlur = 0;
    if (!hand.doing) return;
    const lowest = Math.max(...hand.points.map((_, i) => at(i)[1]));
    ctx.font = '500 15px "Instrument Sans Variable", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0,0,0,.7)';
    const [x] = at(0);
    const y = Math.min(lowest + 28, this.height - 110);
    ctx.strokeText(hand.doing, x, y);
    ctx.fillText(hand.doing, x, y);
  }
}
