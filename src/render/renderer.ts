import { MAX_DEBRIS } from '../sim/debris';
import { MAX_PLANETS, type World } from '../sim/world';
import { clamp, type Vec3 } from '../sim/vec';
import type { Camera } from './camera';
import { createProgram, createTarget, deleteTarget, type Program, type Target } from './gl';
import bloomDownFrag from './shaders/bloomDown.frag.glsl?raw';
import bloomUpFrag from './shaders/bloomUp.frag.glsl?raw';
import compositeFrag from './shaders/composite.frag.glsl?raw';
import debrisFrag from './shaders/debris.frag.glsl?raw';
import debrisVert from './shaders/debris.vert.glsl?raw';
import fullscreenVert from './shaders/fullscreen.vert.glsl?raw';
import sceneFrag from './shaders/scene.frag.glsl?raw';

const BLOOM_LEVELS = 5;

export class Renderer {
  /** Share of full resolution the ray tracer runs at. Tuned live, see adapt(). */
  quality = 0.7;
  diskGlow = 1;
  ripple: { pos: Vec3; age: number } | null = null;

  private gl: WebGL2RenderingContext;
  private hdr: boolean;
  private scene!: Program;
  private debris!: Program;
  private down!: Program;
  private up!: Program;
  private composite!: Program;
  private debrisVao!: WebGLVertexArrayObject;
  private emptyVao!: WebGLVertexArrayObject;
  private posBuffer!: WebGLBuffer;
  private colorBuffer!: WebGLBuffer;
  private targets: Target[] = [];
  private frameMs = 16;
  private sinceChange = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    this.init();
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => {
      this.targets = [];
      this.init();
    });
  }

  private init() {
    const { gl } = this;
    this.scene = createProgram(gl, fullscreenVert, sceneFrag);
    this.debris = createProgram(gl, debrisVert, debrisFrag);
    this.down = createProgram(gl, fullscreenVert, bloomDownFrag);
    this.up = createProgram(gl, fullscreenVert, bloomUpFrag);
    this.composite = createProgram(gl, fullscreenVert, compositeFrag);
    this.emptyVao = gl.createVertexArray()!;
    this.debrisVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.debrisVao);
    this.posBuffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, MAX_DEBRIS * 12, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    this.colorBuffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, MAX_DEBRIS * 16, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  resize(width: number, height: number, pixelRatio: number) {
    // Past 1.5x, extra pixels cost a lot and are hard to see under the bloom.
    const ratio = Math.min(pixelRatio, 1.5);
    this.canvas.width = Math.max(1, Math.round(width * ratio));
    this.canvas.height = Math.max(1, Math.round(height * ratio));
  }

  /** Trades resolution for speed until frames land near 60 per second. */
  adapt(frameMs: number) {
    if (frameMs > 250) return; // the tab was in the background
    this.frameMs += (frameMs - this.frameMs) * 0.08;
    if (++this.sinceChange < 45) return;
    if (this.frameMs > 21 && this.quality > 0.3) this.quality = Math.max(0.3, this.quality * 0.85);
    else if (this.frameMs < 17.4 && this.quality < 1) this.quality = Math.min(1, this.quality * 1.06);
    else return;
    this.sinceChange = 0;
  }

  private ensureTargets() {
    const w = Math.max(16, Math.round((this.canvas.width * this.quality) / 8) * 8);
    const h = Math.max(16, Math.round((this.canvas.height * this.quality) / 8) * 8);
    if (this.targets[0]?.width === w && this.targets[0].height === h) return;
    for (const t of this.targets) deleteTarget(this.gl, t);
    this.targets = [];
    for (let i = 0; i <= BLOOM_LEVELS; i++) {
      this.targets.push(createTarget(this.gl, Math.max(2, w >> i), Math.max(2, h >> i), this.hdr));
    }
  }

  render(world: World, camera: Camera) {
    const { gl } = this;
    if (gl.isContextLost()) return;
    this.ensureTargets();
    const [scene] = this.targets;

    gl.disable(gl.BLEND);
    this.begin(this.scene, scene);
    this.setView(this.scene, world, camera);
    this.setPlanets(world);
    gl.uniform1f(this.scene.at('uTime'), world.time % 10000);
    gl.uniform1f(this.scene.at('uDiskGlow'), this.diskGlow);
    gl.uniform1i(this.scene.at('uSteps'), world.holes.length > 1 ? 130 : 110);
    this.fill();

    this.drawDebris(world, camera, scene);
    this.drawBloom();

    this.begin(this.composite, null);
    this.bind(0, scene.tex, this.composite.at('uScene'));
    this.bind(1, this.targets[1].tex, this.composite.at('uBloom'));
    const c = this.ripple ? camera.toScreen(this.ripple.pos) : { x: 0, y: 0 };
    gl.uniform2f(this.composite.at('uRippleCenter'), c.x * 0.5 + 0.5, c.y * 0.5 + 0.5);
    gl.uniform1f(this.composite.at('uRippleAge'), this.ripple ? this.ripple.age : -1);
    gl.uniform2f(this.composite.at('uTexel'), 1 / scene.width, 1 / scene.height);
    gl.uniform1f(this.composite.at('uAspect'), camera.aspect);
    gl.uniform1f(this.composite.at('uTime'), performance.now() / 1000);
    this.fill();
  }

  private begin(p: Program, target: Target | null) {
    const { gl } = this;
    gl.useProgram(p.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.fbo ?? null);
    gl.viewport(0, 0, target?.width ?? this.canvas.width, target?.height ?? this.canvas.height);
  }

  private fill() {
    this.gl.bindVertexArray(this.emptyVao);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  private bind(unit: number, tex: WebGLTexture, location: WebGLUniformLocation) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, tex);
    this.gl.uniform1i(location, unit);
  }

  private setView(p: Program, world: World, cam: Camera) {
    const { gl } = this;
    gl.uniform3fv(p.at('uCamPos'), cam.pos);
    gl.uniform3fv(p.at('uCamRight'), cam.right);
    gl.uniform3fv(p.at('uCamUp'), cam.up);
    gl.uniform3fv(p.at('uCamForward'), cam.forward);
    gl.uniform2fv(p.at('uLens'), cam.lens);
    gl.uniform1i(p.at('uHoleCount'), world.holes.length);
    gl.uniform4fv(p.at('uHole'), world.holes.flatMap((h) => [...h.pos, h.rs]));
  }

  private setPlanets(world: World) {
    const { gl, scene } = this;
    gl.uniform4fv(scene.at('uHoleDisk'), world.holes.flatMap((h) => [...h.normal, h.flare]));
    const planets = world.planets.slice(0, MAX_PLANETS);
    gl.uniform1i(scene.at('uPlanetCount'), planets.length);
    if (!planets.length) return;
    gl.uniform4fv(scene.at('uPlanet'), planets.flatMap((p) => [...p.pos, p.radius * Math.cbrt(p.mass)]));
    gl.uniform4fv(scene.at('uPlanetAxis'), planets.flatMap((p) => [...p.axis, p.stretch]));
    gl.uniform4fv(
      scene.at('uPlanetLook'),
      planets.flatMap((p) => [p.kind.id, p.seed, world.time * p.spin, clamp((p.stretch - 1.15) * 0.6, 0, 1)]),
    );
  }

  private drawDebris(world: World, camera: Camera, target: Target) {
    const { gl } = this;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.begin(this.debris, target);
    this.setView(this.debris, world, camera);
    gl.uniform1f(this.debris.at('uPointScale'), (0.042 * target.height) / camera.lens[1]);
    gl.bindVertexArray(this.debrisVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, world.debris.pos);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, world.debris.color);
    gl.drawArrays(gl.POINTS, 0, MAX_DEBRIS);
    gl.disable(gl.BLEND);
  }

  private drawBloom() {
    const { gl, targets } = this;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      this.begin(this.down, targets[i + 1]);
      this.bind(0, targets[i].tex, this.down.at('uTex'));
      gl.uniform2f(this.down.at('uTexel'), 1 / targets[i].width, 1 / targets[i].height);
      gl.uniform1f(this.down.at('uThreshold'), i === 0 ? 0.9 : 0);
      this.fill();
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = BLOOM_LEVELS; i > 1; i--) {
      this.begin(this.up, targets[i - 1]);
      this.bind(0, targets[i].tex, this.up.at('uTex'));
      gl.uniform2f(this.up.at('uTexel'), 1 / targets[i].width, 1 / targets[i].height);
      this.fill();
    }
    gl.disable(gl.BLEND);
  }
}
