/** All sound is synthesised live, so there are no audio files to load. */
export class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private droneFilter!: BiquadFilterNode;
  private chirp!: OscillatorNode;
  private chirpGain!: GainNode;
  private noise!: AudioBuffer;
  enabled = true;

  /** Browsers only allow audio after a click, so this runs from one. */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    let ctx: AudioContext;
    try { ctx = new AudioContext(); } catch { return; }
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = this.enabled ? 0.8 : 0;
    const limiter = ctx.createDynamicsCompressor();
    this.out.connect(limiter).connect(ctx.destination);

    // The disk's low hum: slightly detuned saws through a dark filter.
    this.droneFilter = ctx.createBiquadFilter();
    this.droneFilter.type = 'lowpass';
    this.droneFilter.frequency.value = 110;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.09;
    for (const f of [41.2, 41.5, 61.8]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(this.droneFilter);
      o.start();
    }
    this.droneFilter.connect(droneGain).connect(this.out);

    this.chirp = ctx.createOscillator();
    this.chirpGain = ctx.createGain();
    this.chirpGain.gain.value = 0;
    this.chirp.connect(this.chirpGain).connect(this.out);
    this.chirp.start();

    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (this.ctx) this.out.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.05);
  }

  /** Follows the scene: brighter hum as the disk flares, and the inspiral as a rising tone. */
  update(flare: number, orbitFrequency: number | null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.droneFilter.frequency.setTargetAtTime(110 + flare * 170, t, 0.1);
    // Gravitational waves come at twice the orbital frequency. Shifted up to be audible.
    if (orbitFrequency !== null) this.chirp.frequency.setTargetAtTime(Math.min(orbitFrequency * 2 * 48, 900), t, 0.03);
    this.chirpGain.gain.setTargetAtTime(orbitFrequency === null ? 0 : Math.min(0.05 + orbitFrequency * 0.05, 0.22), t, 0.04);
  }

  whoosh(speed: number) {
    this.burst(300 + speed * 130, 0.05 + speed * 0.02, 0.35);
  }

  tear() {
    this.burst(900, 0.1, 0.9);
  }

  swallow(size: number) {
    this.boom(95, 26, 0.55 * Math.min(size + 0.3, 1.2), 0.9);
  }

  collide() {
    this.boom(150, 40, 0.4, 0.4);
    this.burst(1400, 0.25, 0.5);
  }

  merge() {
    this.boom(230, 22, 1, 2.6);
    this.burst(500, 0.3, 1.8);
  }

  private boom(from: number, to: number, gain: number, seconds: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + seconds * 0.7);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + seconds);
  }

  private burst(frequency: number, gain: number, seconds: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    const f = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    s.buffer = this.noise;
    s.loop = true;
    f.type = 'bandpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(frequency * 0.5, t);
    f.frequency.exponentialRampToValueAtTime(frequency, t + seconds * 0.3);
    f.frequency.exponentialRampToValueAtTime(frequency * 0.3, t + seconds);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + seconds * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    s.connect(f).connect(g).connect(this.out);
    s.start(t);
    s.stop(t + seconds);
  }
}
