import type { Camera } from '../render/camera';
import type { World } from '../sim/world';
import type { Grabber } from './grabber';

interface Options {
  canvas: HTMLCanvasElement;
  tray: HTMLElement;
  world: World;
  camera: Camera;
  grabber: Grabber;
  launch: (kind: number) => void;
  isPlaying: () => boolean;
}

/** Mouse and touch: throw planets, drag the hole, look around, zoom. */
export function bindPointer({ canvas, tray, world, camera, grabber, launch, isPlaying }: Options) {
  /** Pointers that started on empty space, which turn or zoom the camera. */
  const looking = new Map<number, { x: number; y: number }>();
  const key = (e: PointerEvent) => `pointer${e.pointerId}`;
  const at = (e: PointerEvent): [number, number] => [(e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2];

  canvas.addEventListener('pointerdown', (e) => {
    if (!isPlaying()) return;
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('grabbing');
    const [x, y] = at(e);
    const planet = grabber.planetNear(x, y, e.pointerType === 'touch' ? 0.08 : 0.055);
    const hole = planet ? undefined : grabber.holeNear(x, y);
    if (planet) grabber.grabPlanet(key(e), planet, x, y, performance.now());
    else if (hole) grabber.grabHole(key(e), hole, x, y, performance.now());
    else looking.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });

  canvas.addEventListener('pointermove', (e) => {
    const [x, y] = at(e);
    const from = looking.get(e.pointerId);
    if (from) {
      const others = [...looking.entries()].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
      if (others.length) {
        const before = Math.hypot(from.x - others[0].x, from.y - others[0].y);
        const after = Math.hypot(e.clientX - others[0].x, e.clientY - others[0].y);
        camera.zoom(before / Math.max(after, 1));
      } else {
        camera.orbit((e.clientX - from.x) * 0.005, (e.clientY - from.y) * 0.005);
      }
      looking.set(e.pointerId, { x: e.clientX, y: e.clientY });
    } else if (grabber.held.has(key(e))) {
      grabber.move(key(e), x, y, performance.now());
    } else {
      canvas.classList.toggle('over', isPlaying() && !!(grabber.planetNear(x, y, 0.055) ?? grabber.holeNear(x, y)));
    }
  });

  const end = (e: PointerEvent) => {
    looking.delete(e.pointerId);
    grabber.release(key(e), performance.now());
    canvas.classList.remove('grabbing');
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (isPlaying()) camera.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0016));
  }, { passive: false });

  // Dragging out of the tray creates a planet. A press without a drag orbits one.
  tray.addEventListener('pointerdown', (e) => {
    const button = (e.target as HTMLElement).closest<HTMLElement>('[data-kind]');
    if (!button || e.button !== 0) return;
    const kind = +button.dataset.kind!;
    const start = { x: e.clientX, y: e.clientY };
    button.setPointerCapture(e.pointerId);
    let dragging = false;
    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      const [x, y] = at(m);
      if (!dragging && Math.hypot(m.clientX - start.x, m.clientY - start.y) > 10) {
        dragging = true;
        const planet = world.addPlanet(kind, camera.toWorld(x, y), [0, 0, 0], true);
        grabber.grabPlanet(key(m), planet, x, y, performance.now());
      }
      if (dragging) grabber.move(key(m), x, y, performance.now());
    };
    const finish = (u: PointerEvent) => {
      if (u.pointerId !== e.pointerId) return;
      button.removeEventListener('pointermove', move);
      button.removeEventListener('pointerup', finish);
      button.removeEventListener('pointercancel', finish);
      if (dragging) grabber.release(key(u), performance.now());
      else if (u.type === 'pointerup') launch(kind);
    };
    button.addEventListener('pointermove', move);
    button.addEventListener('pointerup', finish);
    button.addEventListener('pointercancel', finish);
  });
}
