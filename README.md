# Spaghettify

[![Tests](https://github.com/yonathanwold/spaghettify/actions/workflows/deploy.yml/badge.svg)](https://github.com/yonathanwold/spaghettify/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-555)](LICENSE)

**Throw planets into a black hole with your bare hands.**

![Planets being thrown into a black hole and torn apart, then two black holes merging](docs/demo.webp)

**[Play it in your browser](https://yonathanwold.github.io/spaghettify/)**. Hand control needs a webcam; a mouse or finger does everything too.

Your webcam tracks your hands. Pinch to grab a planet, flick to throw it, and watch the tide stretch it into spaghetti. The black hole isn't an image or a 3D model: each pixel follows a ray of light backwards through curved space to work out what you'd see.

## Controls

| Hands | Does | Mouse or finger |
| --- | --- | --- |
| Pinch | Grab a planet, or make a new one | Drag one out of the tray |
| Flick and let go | Throw it | Flick and let go |
| Open palm on the hole | Pick up the black hole and move it | Drag it |
| Two open hands | Change its mass | Mass slider |
| Peace sign | Summon a second black hole | Button, or `B` |
| Fist | Slow motion | Button, or `Space` |

Also: `1` to `5` put planets in orbit, `L` shows light paths, drag empty space to look around, scroll to zoom.

## How it works

**Light bending.** For every pixel, a fragment shader steps a light ray through the Schwarzschild geometry of the black hole. The glowing "halo" over the top is the back of the flat disk, seen because its light is bent up and over the hole. [`scene.frag.glsl`](src/render/shaders/scene.frag.glsl), [`geodesic.ts`](src/sim/geodesic.ts)

**The disk.** Gas orbits at up to 56% of the speed of light, so the side coming toward you is Doppler-shifted brighter and bluer, and the far side dimmer and redder.

**Gravity and tides.** Planets move under the Paczyński–Wiita potential, a small change to Newton that reproduces the innermost stable orbit at 3 Schwarzschild radii. Planets that get too close shed debris, which settles into the disk. [`gravity.ts`](src/sim/gravity.ts), [`world.ts`](src/sim/world.ts)

**Merging black holes.** A pair loses energy to gravitational waves at a rate that climbs as 1/d⁴, so they circle slowly and then all at once. The rising tone you hear follows the real orbital frequency.

**Hands.** MediaPipe finds 21 points on each hand, in the browser. Small geometric rules turn them into poses, and a One Euro filter removes jitter without adding lag to a throw. The model is served with the site and the video never leaves your computer. [`gestures.ts`](src/hands/gestures.ts), [`controller.ts`](src/hands/controller.ts)

**Speed.** Resolution adapts to your graphics card, aiming for 60 frames a second.

There is no 3D engine. It's TypeScript and raw WebGL2, and the only runtime library is MediaPipe.

For a longer tour, read [How the code works](docs/HOW_IT_WORKS.md).

### What's real and what isn't

The path of light around one black hole follows the exact equation, and [tests](tests/physics.test.ts) check it against two known results: the size of the shadow and the deflection of distant light. These parts are simplified:

- With two holes, their bending is added together. The true answer needs a supercomputer.
- The hole doesn't spin.
- Sizes and times are squeezed so it's fun: planets are far too big, and mergers take seconds.
- Debris is drawn as points with an approximate lens formula instead of being ray-traced.

## Run it yourself

Needs Node 22 or newer.

```sh
npm install
npm run dev     # open the address it prints
npm test
npm run build   # static site in dist/
```

Every push to `main` is tested and deployed to GitHub Pages.

## Credits

Built by [Yonathan Woldemedhin](https://yonathanwold.com). Hand tracking by [MediaPipe](https://ai.google.dev/edge/mediapipe) (Apache 2.0). Typefaces: Anybody and Instrument Sans (Open Font License).
