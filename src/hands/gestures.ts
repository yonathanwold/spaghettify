import { clamp } from '../sim/vec';

/** A MediaPipe hand landmark: 0..1 across the camera image. */
export interface Point {
  x: number;
  y: number;
}

export type Pose = 'pinch' | 'open' | 'fist' | 'peace' | 'none';

const WRIST = 0;
/** [knuckle, middle joint, tip] for index, middle, ring and little finger. */
const FINGERS = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]] as const;

const PINCH_CLOSE = 0.3;
const PINCH_OPEN = 0.5; // wider than PINCH_CLOSE so a held pinch doesn't flicker

/**
 * Names the pose of one hand from its 21 landmarks.
 * All distances are relative to the palm, so it works near and far from the camera.
 */
export function classifyPose(hand: Point[], aspect: number, wasPinching: boolean): Pose {
  const dist = (a: number, b: number) => Math.hypot((hand[a].x - hand[b].x) * aspect, hand[a].y - hand[b].y);
  const palm = Math.max(dist(WRIST, 9), dist(5, 17), 1e-4);

  const extended = FINGERS.map(([, joint, tip]) => dist(WRIST, tip) > dist(WRIST, joint) * 1.12);
  const count = extended.filter(Boolean).length;

  // In a fist the thumb also rests near the index tip, so a pinch needs the
  // index finger reaching away from its knuckle.
  const reaching = dist(5, 8) > palm * 0.42;
  if (reaching && dist(4, 8) < palm * (wasPinching ? PINCH_OPEN : PINCH_CLOSE)) return 'pinch';
  if (count === 4) return 'open';
  if (count === 0) return 'fist';
  if (extended[0] && extended[1] && !extended[2] && !extended[3]) return 'peace';
  return 'none';
}

/** Where the hand is pointing: between thumb and index for a pinch, else the palm. */
export function handAnchor(hand: Point[], pose: Pose): Point {
  const pick = pose === 'pinch' ? [4, 8] : [0, 5, 17];
  return {
    x: pick.reduce((s, i) => s + hand[i].x, 0) / pick.length,
    y: pick.reduce((s, i) => s + hand[i].y, 0) / pick.length,
  };
}

/**
 * Camera image to screen (-1..1, y up). Mirrored like a selfie, and stretched so
 * the middle 76% of the image reaches every edge: hands near the border of the
 * camera's view are half out of frame and track badly.
 */
export function toScreen(p: Point): Point {
  const reach = 0.76;
  return {
    x: clamp((1 - 2 * p.x) / reach, -1.05, 1.05),
    y: clamp((1 - 2 * p.y) / reach, -1.05, 1.05),
  };
}

/** Requires a new pose to hold for a moment before it counts, which hides one-frame glitches. */
export class PoseFilter {
  current: Pose = 'none';
  private candidate: Pose = 'none';
  private since = 0;

  update(pose: Pose, now: number): Pose {
    if (pose !== this.candidate) {
      this.candidate = pose;
      this.since = now;
    }
    // Letting go of a pinch is a throw, so it must register at once.
    const wait = this.current === 'pinch' ? 25 : pose === 'pinch' ? 40 : 110;
    if (this.candidate !== this.current && now - this.since >= wait) this.current = this.candidate;
    return this.current;
  }
}

/**
 * One Euro filter (Casiez et al. 2012): smooths hard when the hand is still and
 * barely at all when it moves fast, so there's no jitter and no lag on a throw.
 */
export class OneEuro {
  private value: number | null = null;
  private speed = 0;
  private last = 0;

  constructor(private minCutoff = 1.4, private beta = 1.6) {}

  filter(x: number, now: number): number {
    if (this.value === null) {
      this.value = x;
      this.last = now;
      return x;
    }
    const dt = Math.max((now - this.last) / 1000, 1e-3);
    this.last = now;
    const smooth = (cutoff: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
    this.speed += ((x - this.value) / dt - this.speed) * smooth(1);
    this.value += (x - this.value) * smooth(this.minCutoff + this.beta * Math.abs(this.speed));
    return this.value;
  }
}
