import { beforeEach, describe, expect, it } from 'vitest';
import { HandController } from '../src/hands/controller';
import { classifyPose, type Point } from '../src/hands/gestures';
import { Grabber } from '../src/input/grabber';
import { Camera } from '../src/render/camera';
import { World } from '../src/sim/world';

/** A simple upright hand: which fingers are out, and whether thumb meets index. */
function fakeHand(cx: number, cy: number, pose: 'open' | 'fist' | 'peace' | 'pinch', size = 0.12): Point[] {
  const out = { open: [1, 1, 1, 1], fist: [0, 0, 0, 0], peace: [1, 1, 0, 0], pinch: [1, 1, 1, 1] }[pose];
  const h: Point[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }));
  const put = (i: number, x: number, y: number) => (h[i] = { x: cx + x * size, y: cy + y * size });
  put(0, 0, 0.6);
  [[1, -0.35, 0.35], [2, -0.55, 0.05], [3, -0.7, -0.15], [4, -0.85, -0.35]].forEach(([i, x, y]) => put(i, x, y));
  for (let f = 0; f < 4; f++) {
    const x = -0.36 + f * 0.24;
    const ys = out[f] ? [-0.4, -0.8, -1.05, -1.3] : [-0.4, -0.62, -0.35, -0.15];
    ys.forEach((y, j) => put(5 + f * 4 + j, x, y));
  }
  if (pose === 'pinch') {
    put(6, -0.55, -0.72); put(7, -0.75, -0.75); put(8, -0.9, -0.62);
    put(4, -0.92, -0.55);
  }
  if (pose === 'fist') put(4, -0.1, -0.2);
  return h;
}

it.each(['open', 'fist', 'peace', 'pinch'] as const)('recognises %s, near and far', (pose) => {
  expect(classifyPose(fakeHand(0.5, 0.5, pose), 1, false)).toBe(pose);
  expect(classifyPose(fakeHand(0.5, 0.5, pose, 0.04), 1, false)).toBe(pose);
});

describe('hand control', () => {
  let world: World, camera: Camera, grabber: Grabber, hands: HandController, now: number;
  beforeEach(() => {
    world = new World();
    camera = new Camera();
    grabber = new Grabber(world, camera);
    hands = new HandController(world, camera, grabber);
    now = 1000;
  });
  /** Feeds camera frames at 30 a second. */
  const play = (frames: number, at: (i: number) => Point[][]) => {
    for (let i = 0; i < frames; i++) {
      now += 33;
      hands.update(at(i), 1, now);
      grabber.update(0.033);
    }
  };

  it('pinching empty space makes a planet, and letting go mid-swing throws it', () => {
    play(8, () => [fakeHand(0.8, 0.3, 'pinch')]);
    expect(world.planets).toHaveLength(1);
    expect(world.planets[0].held).toBe(true);
    // The image is mirrored, so moving left in the camera is right on screen.
    play(8, (i) => [fakeHand(0.8 - i * 0.03, 0.3, 'pinch')]);
    play(3, (i) => [fakeHand(0.56 - i * 0.03, 0.3, 'open')]);
    const p = world.planets[0];
    expect(p.held).toBe(false);
    const rightward = p.vel[0] * camera.right[0] + p.vel[1] * camera.right[1] + p.vel[2] * camera.right[2];
    expect(rightward).toBeGreaterThan(3);
  });

  it('an open palm held over the hole picks it up and moves it', () => {
    play(20, () => [fakeHand(0.5, 0.5, 'open')]);
    expect(world.holes[0].held).toBe(true);
    play(20, () => [fakeHand(0.35, 0.5, 'open')]);
    expect(camera.toScreen(world.holes[0].pos).x).toBeGreaterThan(0.2);
    play(5, () => [fakeHand(0.35, 0.5, 'fist')]);
    expect(world.holes[0].held).toBe(false);
  });

  it('spreading two open hands makes the hole heavier', () => {
    play(6, () => [fakeHand(0.38, 0.5, 'open'), fakeHand(0.66, 0.5, 'open')]);
    play(10, (i) => [fakeHand(0.38 - i * 0.015, 0.5, 'open'), fakeHand(0.66 + i * 0.015, 0.5, 'open')]);
    expect(world.totalMass).toBeGreaterThan(1.3);
  });

  it('a peace sign asks for a second hole once, and a fist slows time', () => {
    let asked = 0;
    hands.onSecondHole = () => asked++;
    play(60, () => [fakeHand(0.5, 0.5, 'peace')]);
    expect(asked).toBe(1);
    play(15, () => [fakeHand(0.5, 0.5, 'fist')]);
    expect(hands.slowMotion).toBe(true);
  });

  it('lets go when a hand leaves the camera, and survives a dropped frame', () => {
    play(8, () => [fakeHand(0.8, 0.3, 'pinch')]);
    play(2, () => []);
    expect(world.planets[0].held).toBe(true);
    play(10, () => []);
    expect(world.planets[0].held).toBe(false);
    expect(hands.views).toHaveLength(0);
  });
});
