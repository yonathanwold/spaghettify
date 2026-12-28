# How the code works

A tour in plain English, in the order things happen, followed by questions you're likely to be asked.

## The big picture

Sixty times a second, `src/main.ts` does this:

1. **Read input.** The mouse and each hand can pick up a planet or a black hole. Both go through one class, `Grabber`, so they behave the same.
2. **Move the world.** `World.update()` advances gravity, tides, debris and mergers. It knows nothing about the screen.
3. **Draw.** `Renderer` sends the positions to the graphics card, which works out every pixel.

| Folder | Job |
| --- | --- |
| `src/sim` | Physics. No browser code, so tests can run it directly |
| `src/render` | Camera, WebGL and shaders |
| `src/hands` | Webcam, pose recognition, what each gesture does |
| `src/input` | Picking up and throwing, mouse and touch |

## 1. Drawing a black hole

In a normal 3D game, light goes straight. Near a black hole it curves, so you can't draw the scene as triangles. Instead, the shader works backwards. For each pixel it asks: *if light arrived here, where did it come from?*

It starts at the camera and takes up to about 110 small steps. At each step it:

- bends the ray toward the hole
- checks whether it hit a planet
- checks whether it crossed the flat disk of glowing gas, and adds that light

It stops when the ray falls in (black), hits something, or escapes (stars). Steps are short near the hole, where paths curve hard, and long far away. That's what makes it fast enough.

**The bending formula** is one line: `a = -1.5 * rs * h² * r / |r|⁵`. Here `rs` is the size of the hole and `h` is the ray's angular momentum. Pretending light is a particle pulled by this force gives exactly the same path as Einstein's equations for a hole that isn't spinning.

**Why the ring over the top?** The disk is flat. Light from its far side heads upward, gets bent over the hole, and reaches you. You see the back of the disk above the hole and its underside below.

**Why is one side brighter?** The gas on that side is moving toward you at a good fraction of light speed. That's the Doppler effect, the same thing that makes a siren change pitch.

After that come bloom (the glow), edge smoothing, and a film-like brightness curve.

## 2. Moving planets

Each planet has a position and a velocity. Gravity changes the velocity, and the velocity changes the position, 240 times a second.

- **Leapfrog integration** does half the velocity change, then the move, then the other half. The obvious method (Euler) makes orbits slowly spiral outward. Leapfrog doesn't.
- **Fixed time steps** mean the physics is the same on a slow laptop and a fast desktop.
- **Paczyński–Wiita gravity** divides by `(r - rs)²` where Newton divides by `r²`. That creates a distance inside which no orbit is stable, as in real relativity.

**Spaghettification.** Gravity pulls harder on the near side of a planet than on the far side, so it stretches. Past the tidal radius the planet can't hold itself together: it loses mass and throws off debris from both ends.

## 3. Reading your hands

MediaPipe, a library from Google, gives 21 points per hand for each camera frame. The rest is this project's own code:

1. **Name the pose.** A finger is straight if its tip is farther from the wrist than its middle joint. A pinch is the thumb and index tips close together. Distances are measured against palm size, so it works at any distance from the camera.
2. **Ignore glitches.** A new pose must last a moment before it counts. Starting a pinch needs the fingers closer together than keeping one does, so it doesn't flicker.
3. **Smooth the movement.** The One Euro filter smooths a lot when your hand is still and very little when it's fast.
4. **Throw.** Launch speed comes from the last tenth of a second of movement.

One problem worth knowing: your hand is open just after every throw, and an open palm also grabs the black hole. So the palm has to be over the hole, held for a third of a second, and not within 0.9 seconds of a pinch.

## Questions you might get

**Why not Three.js?** It's built for triangles and straight light. Almost all of this picture comes from one custom shader, so an engine would add size and do little.

**How do you know the physics is right?** The tests fire rays at the simulated hole. Light should be captured if it would pass within 2.598 `rs`, and distant light should bend by `2 rs / b`. Both match.

**What was the main performance problem?** Every pixel takes about a hundred steps. The answers were steps that adapt to distance, debris drawn as points instead of traced, and a resolution that adjusts itself to the frame rate.

**What would you do next?** Run hand tracking in a Web Worker so it can't delay a frame, and add spin (the Kerr metric), which would flatten one side of the shadow.

**Did you use AI?** Yes, it was built with Claude. Be ready to say what you asked for, what you changed, and what you learned. Changing something yourself is the best preparation. Good first edits: add a sixth planet in `src/sim/planets.ts` and `shadePlanet()` in the scene shader, or a new gesture in `classifyPose()`.
