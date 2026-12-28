import type { Grabber } from '../input/grabber';
import { PLANET_KINDS } from '../sim/planets';
import type { World } from '../sim/world';
import type { Camera } from '../render/camera';
import { classifyPose, handAnchor, OneEuro, PoseFilter, toScreen, type Point, type Pose } from './gestures';

export interface HandView {
  key: string;
  points: Point[]; // landmarks in screen space
  pose: Pose;
  anchor: Point;
  /** What the hand is doing, in words, for the label beside it. */
  doing: string;
}

interface Hand {
  key: string;
  wrist: Point;
  seen: number;
  poses: PoseFilter;
  x: OneEuro;
  y: OneEuro;
  poseSince: number;
  usedPose: boolean;
  lastPinch: number;
  view: HandView;
}

const LOST_AFTER = 220; // ms a hand may vanish before we let go for it

/** Turns tracked hands into grabs, throws, drags, mass changes and slow motion. */
export class HandController {
  private hands: Hand[] = [];
  private spread: { distance: number; mass: number } | null = null;
  private nextKey = 1;
  private nextKind = 0;
  /** True while a fist is held. */
  slowMotion = false;
  onSecondHole: () => void = () => {};

  constructor(private world: World, private camera: Camera, private grabber: Grabber) {}

  get views(): HandView[] {
    return this.hands.map((h) => h.view);
  }

  update(detected: Point[][], imageAspect: number, now: number) {
    const free = [...this.hands];
    for (const points of detected) {
      // MediaPipe doesn't promise a stable order, so match hands by position.
      let match: Hand | undefined;
      let best = 0.3;
      for (const h of free) {
        const d = Math.hypot(h.wrist.x - points[0].x, h.wrist.y - points[0].y);
        if (d < best) { best = d; match = h; }
      }
      if (match) free.splice(free.indexOf(match), 1);
      else this.hands.push((match = this.createHand(now)));
      this.updateHand(match, points, imageAspect, now);
    }
    for (const h of free) {
      if (now - h.seen < LOST_AFTER) continue;
      this.grabber.release(h.key, now);
      this.hands.splice(this.hands.indexOf(h), 1);
    }
    this.updateSpread();
    this.slowMotion = this.hands.some((h) => h.view.pose === 'fist' && now - h.poseSince > 200);
  }

  stop(now: number) {
    for (const h of this.hands) this.grabber.release(h.key, now);
    this.hands = [];
    this.spread = null;
    this.slowMotion = false;
  }

  private createHand(now: number): Hand {
    const key = `hand${this.nextKey++}`;
    return {
      key, wrist: { x: 0, y: 0 }, seen: now, poses: new PoseFilter(),
      x: new OneEuro(), y: new OneEuro(), poseSince: now, usedPose: false, lastPinch: -1e9,
      view: { key, points: [], pose: 'none', anchor: { x: 0, y: 0 }, doing: '' },
    };
  }

  private updateHand(h: Hand, points: Point[], imageAspect: number, now: number) {
    h.wrist = points[0];
    h.seen = now;
    const before = h.poses.current;
    const pose = h.poses.update(classifyPose(points, imageAspect, before === 'pinch'), now);
    if (pose !== before) {
      h.poseSince = now;
      h.usedPose = false;
      // The anchor jumps between fingertips and palm, so start smoothing afresh.
      h.x = new OneEuro();
      h.y = new OneEuro();
    }
    // Follow the fingertips until a throw has registered, not the palm.
    const raw = toScreen(handAnchor(points, pose));
    const anchor = { x: h.x.filter(raw.x, now), y: h.y.filter(raw.y, now) };
    h.view = { key: h.key, points: points.map(toScreen), pose, anchor, doing: '' };

    if (before === 'pinch' && pose !== 'pinch') {
      h.lastPinch = now;
      this.grabber.release(h.key, now);
    }
    if (before === 'open' && pose !== 'open') this.grabber.release(h.key, now);

    if (pose === 'pinch') {
      if (before !== 'pinch') {
        const planet = this.grabber.planetNear(anchor.x, anchor.y, 0.16) ?? this.conjure(anchor);
        this.grabber.grabPlanet(h.key, planet, anchor.x, anchor.y, now);
      } else this.grabber.move(h.key, anchor.x, anchor.y, now);
      h.view.doing = 'Let go to throw';
    } else if (pose === 'open') {
      this.updatePalm(h, anchor, now);
    } else if (pose === 'fist') {
      h.view.doing = 'Slowing time';
    } else if (pose === 'peace') {
      const binary = this.world.holes.length > 1;
      h.view.doing = binary ? '' : 'Hold for a second black hole';
      if (!h.usedPose && !binary && now - h.poseSince > 600) {
        h.usedPose = true;
        this.onSecondHole();
      }
    }
  }

  private conjure(at: Point) {
    const kind = this.nextKind++ % PLANET_KINDS.length;
    return this.world.addPlanet(kind, this.camera.toWorld(at.x, at.y));
  }

  private updatePalm(h: Hand, anchor: Point, now: number) {
    if (this.grabber.held.has(h.key)) {
      this.grabber.move(h.key, anchor.x, anchor.y, now);
      h.view.doing = 'Moving the black hole';
      return;
    }
    const twoOpen = this.hands.filter((o) => o.view.pose === 'open').length === 2;
    const hole = this.grabber.holeNear(anchor.x, anchor.y, 1.6);
    if (!hole || twoOpen) return;
    h.view.doing = 'Hold to pick up the black hole';
    // A hand is open right after every throw. Wait until that has clearly passed.
    if (now - h.poseSince > 350 && now - h.lastPinch > 900) {
      this.grabber.grabHole(h.key, hole, anchor.x, anchor.y, now);
    }
  }

  /** Two open hands: pull apart for a heavier hole, together for a lighter one. */
  private updateSpread() {
    const open = this.hands.filter((h) => h.view.pose === 'open' && !this.grabber.held.has(h.key));
    if (open.length !== 2) {
      this.spread = null;
      return;
    }
    const [a, b] = open.map((h) => h.view.anchor);
    const distance = Math.max(Math.hypot((a.x - b.x) * this.camera.aspect, a.y - b.y), 0.15);
    this.spread ??= { distance, mass: this.world.totalMass };
    this.world.setMass(this.spread.mass * (distance / this.spread.distance));
    for (const h of open) h.view.doing = 'Changing its mass';
  }
}
