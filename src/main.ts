import '@fontsource-variable/anybody/standard.css';
import '@fontsource-variable/instrument-sans/wght.css';
import './style.css';
import { Sound } from './audio';
import { HandController } from './hands/controller';
import { CameraError, HandTracker, type CameraProblem } from './hands/tracker';
import { Grabber } from './input/grabber';
import { bindPointer } from './input/pointer';
import { Camera } from './render/camera';
import { Overlay } from './render/overlay';
import { Renderer } from './render/renderer';
import { PLANET_KINDS } from './sim/planets';
import { World } from './sim/world';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('scene');
const massSlider = $<HTMLInputElement>('mass');

const world = new World();
const camera = new Camera();
const grabber = new Grabber(world, camera);
const hands = new HandController(world, camera, grabber);
const tracker = new HandTracker();
const sound = new Sound();
const overlay = new Overlay($<HTMLCanvasElement>('overlay'), camera);

let renderer: Renderer;
try {
  renderer = new Renderer(canvas);
} catch (e) {
  console.error(e);
  document.querySelector('#intro p')!.textContent =
    'This needs WebGL2, which is off or missing here. Try a recent Chrome, Edge, Firefox or Safari with hardware acceleration on.';
  document.querySelector('.actions')!.remove();
  throw e;
}

let playing = false;
let slowMotion = false;
let lightPaths = false;
let timeScale = 1;

// ---------- messages ----------
let toastTimer = 0;
function toast(text: string, ms = 3600) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => $('toast').classList.remove('show'), ms);
}

const CAMERA_HELP: Record<CameraProblem, string> = {
  blocked: 'The camera is blocked. Allow it for this page in your browser, then turn on hand control again. The mouse works too.',
  missing: 'No camera found. Plug one in and turn on hand control again. The mouse works too.',
  busy: 'Another app is using the camera. Close it and turn on hand control again.',
  unsupported: 'This browser can’t use a camera here. The mouse does everything too.',
  failed: 'Hand control couldn’t start. Reload to try again. The mouse does everything too.',
};

// ---------- the scene reacting ----------
world.onEvent = (e) => {
  if (e.type === 'swallow') sound.swallow(e.size);
  if (e.type === 'tear') sound.tear();
  if (e.type === 'collide') sound.collide();
  if (e.type === 'merge') {
    sound.merge();
    renderer.ripple = { pos: e.pos, age: 0 };
    if (playing) toast('They merged. The ripple is a gravitational wave.');
  }
};
grabber.onThrow = (speed) => sound.whoosh(speed);
hands.onSecondHole = addSecondHole;

function addSecondHole() {
  if (world.addSecondHole()) toast('Two black holes. Each orbit loses energy, so they spiral together.');
}

function launch(kind: number) {
  world.launchIntoOrbit(kind, camera.right, camera.planeUp);
}

function openingScene() {
  world.launchIntoOrbit(2, camera.right, camera.planeUp, 2.5);
  world.launchIntoOrbit(0, camera.right, camera.planeUp, 5.6);
}

// ---------- hand control ----------
async function startHands() {
  const button = $<HTMLButtonElement>('hands');
  button.disabled = true;
  toast('Starting the camera and loading the hand model…', 60_000);
  try {
    await tracker.start();
    button.setAttribute('aria-pressed', 'true');
    toast('Hold up a hand and pinch to make a planet. Flick and let go to throw it.', 7000);
  } catch (e) {
    toast(CAMERA_HELP[e instanceof CameraError ? e.problem : 'failed'], 9000);
  }
  button.disabled = false;
}

function stopHands() {
  tracker.stop();
  hands.stop(performance.now());
  $('hands').setAttribute('aria-pressed', 'false');
}
tracker.onEnded = () => {
  stopHands();
  toast('The camera was turned off.');
};

// ---------- controls ----------
function pressable(id: string, get: () => boolean, set: (on: boolean) => void) {
  $(id).addEventListener('click', () => {
    set(!get());
    $(id).setAttribute('aria-pressed', String(get()));
  });
}
pressable('slow', () => slowMotion, (on) => (slowMotion = on));
pressable('paths', () => lightPaths, (on) => {
  lightPaths = on;
  if (on) toast('Light entering from the left. Red rays fall in, blue ones bend and escape.', 6000);
});
$('sound').addEventListener('click', () => {
  sound.setEnabled(!sound.enabled);
  $('sound').textContent = sound.enabled ? 'Mute sound' : 'Turn sound on';
});
$('hands').addEventListener('click', () => (tracker.running ? stopHands() : void startHands()));
$('second').addEventListener('click', addSecondHole);
$('help').addEventListener('click', () => $<HTMLDialogElement>('guide').showModal());
$('reset').addEventListener('click', () => {
  world.reset();
  camera.target = [0, 0, 0];
  camera.distance = 20;
  openingScene();
});
massSlider.addEventListener('input', () => world.setMass(+massSlider.value));
$<HTMLInputElement>('glow').addEventListener('input', (e) => (renderer.diskGlow = +(e.target as HTMLInputElement).value));

function showControls(show: boolean) {
  $('controls').hidden = !show;
  $('toggle-controls').textContent = show ? 'Hide controls' : 'Controls';
  $('toggle-controls').setAttribute('aria-expanded', String(show));
}
$('toggle-controls').addEventListener('click', () => showControls($('controls').hidden !== false));
showControls(innerWidth > 900 && innerHeight > 640);

addEventListener('keydown', (e) => {
  if (!playing || e.repeat || e.ctrlKey || e.metaKey || e.altKey || $<HTMLDialogElement>('guide').open) return;
  if (e.key >= '1' && e.key <= '5') launch(+e.key - 1);
  else if (e.key === 'b' || e.key === 'B') addSecondHole();
  else if (e.key === 'l' || e.key === 'L') $('paths').click();
  // Space already presses a focused button; only take it when nothing is focused.
  else if (e.key === ' ' && document.activeElement === document.body) $('slow').click();
});

// ---------- the planet tray ----------
const LOOKS = [
  'radial-gradient(circle at 60% 35%, #5d8f4e 0 18%, transparent 30%), radial-gradient(circle at 30% 65%, #82946a 0 12%, transparent 24%), #1d6aa8',
  'linear-gradient(160deg, #e2a468, #b0632f 50%, #7c3c1b)',
  'linear-gradient(175deg, #e8cda6 18%, #b5693e 20% 32%, #ecd4ae 36% 48%, #a75734 52% 60%, #e0b98b 66%)',
  'radial-gradient(circle at 35% 40%, #ff8a3c 0 8%, transparent 20%), radial-gradient(circle at 62% 66%, #ff5a1f 0 10%, transparent 24%), #3a1a14',
  'linear-gradient(150deg, #f4fbff, #a7d3e6 55%, #5f9dbb)',
];
$('tray').append(
  ...PLANET_KINDS.map((kind) => {
    const b = document.createElement('button');
    b.dataset.kind = String(kind.id);
    b.style.setProperty('--d', `${26 + kind.radius * 24}px`);
    b.style.setProperty('--look', LOOKS[kind.id]);
    b.append(document.createElement('i'), kind.name);
    b.addEventListener('click', (e) => e.detail === 0 && launch(kind.id)); // keyboard only, see bindPointer
    return b;
  }),
);
bindPointer({ canvas, tray: $('tray'), world, camera, grabber, launch, isPlaying: () => playing });

// ---------- intro ----------
const title = document.querySelector<HTMLElement>('#intro h1')!;
const letters = [...'Spaghettify'];
title.append(
  ...letters.map((letter, i) => {
    const s = document.createElement('span');
    const fromMiddle = i - (letters.length - 1) / 2;
    s.textContent = letter;
    s.ariaHidden = 'true';
    s.style.setProperty('--pull', String(1 + 1.15 * Math.exp(-(fromMiddle ** 2) / 5)));
    s.style.setProperty('--dx', `${-fromMiddle * 5}vw`);
    s.style.setProperty('--wait', `${Math.abs(fromMiddle) * 0.06}s`);
    return s;
  }),
);

function begin(withHands: boolean) {
  playing = true;
  sound.start();
  document.body.classList.remove('intro');
  $('intro').inert = true;
  $('ui').inert = false;
  if (withHands) void startHands();
  else toast('Drag a planet out of the tray and flick it at the black hole.', 7000);
}
$('start-hands').addEventListener('click', () => begin(true));
$('start-mouse').addEventListener('click', () => begin(false));

// ---------- main loop ----------
function resize() {
  camera.aspect = innerWidth / innerHeight;
  renderer.resize(innerWidth, innerHeight, devicePixelRatio);
  overlay.resize(innerWidth, innerHeight, devicePixelRatio);
}
addEventListener('resize', resize);
resize();
openingScene();

const calm = matchMedia('(prefers-reduced-motion: reduce)');

function step(dt: number, now: number) {
  const found = tracker.running ? tracker.detect(now) : null;
  if (found) hands.update(found.hands, found.aspect, now);

  const wanted = slowMotion || hands.slowMotion ? 0.18 : 1;
  timeScale += (wanted - timeScale) * (1 - Math.exp(-6 * dt));
  grabber.update(dt);
  world.update(dt * timeScale);
  if (renderer.ripple && (renderer.ripple.age += dt * timeScale) > 5) renderer.ripple = null;

  if (!playing && !calm.matches) camera.orbit(dt * 0.03, 0);
  // Keep the action centred, but not while a hole is being dragged: chasing it
  // would move the very plane it's being dragged on.
  if (!world.holes.some((h) => h.held)) camera.follow(world.centerOfMass, world.totalMass, 1 - Math.exp(-1.6 * dt));
  camera.update();

  const flare = Math.max(...world.holes.map((h) => h.flare));
  sound.update(flare, world.binary?.frequency ?? null);
  if (document.activeElement !== massSlider || !massSlider.matches(':active')) massSlider.value = String(world.totalMass);
  $<HTMLButtonElement>('second').disabled = world.holes.length > 1;
  const score = world.eaten ? `${world.eaten} ${world.eaten === 1 ? 'planet' : 'planets'} eaten` : '';
  if ($('score').textContent !== score) $('score').textContent = score;
}

function draw(now: number) {
  renderer.render(world, camera);
  overlay.draw(world, grabber, hands.views, lightPaths, now);
}

let last = performance.now();
let stopped = false;
function frame(now: number) {
  if (stopped) return;
  const ms = now - last;
  last = now;
  renderer.adapt(ms);
  step(Math.min(Math.max(ms, 0) / 1000, 0.05), now);
  draw(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Add ?debug to the address to drive the page frame by frame from the console.
if (new URLSearchParams(location.search).has('debug')) {
  Object.assign(window, {
    app: { world, camera, grabber, hands, tracker, renderer, step, draw, stop: () => (stopped = true) },
  });
}
