/**
 * Optional ambient soundtrack, synthesised with Web Audio (no audio files to license or download):
 * a slow detuned drone with filtered noise "solar wind". Starts only after a user gesture.
 */
export class Ambient {
  private ctx?: AudioContext;
  private master?: GainNode;
  private started = false;

  private start() {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = (this.ctx = new Ctx());
    const master = (this.master = ctx.createGain());
    master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);

    const freqs = [55, 82.4, 110.3, 164.8];
    for (const [i, f] of freqs.entries()) {
      const o = ctx.createOscillator();
      o.type = i % 2 ? 'sine' : 'triangle';
      o.frequency.value = f;
      o.detune.value = (i - 1.5) * 4;
      const g = ctx.createGain();
      g.gain.value = 0.05 / (i + 1);
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.03 + i * 0.017;
      const lg = ctx.createGain();
      lg.gain.value = 0.03 / (i + 1);
      lfo.connect(lg).connect(g.gain);
      o.connect(g).connect(master);
      o.start();
      lfo.start();
    }
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) d[i] = last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 400;
    const ng = ctx.createGain();
    ng.gain.value = 0.25;
    noise.connect(lp).connect(ng).connect(master);
    noise.start();
    this.started = true;
  }

  setMuted(muted: boolean): void {
    if (!muted && !this.started) this.start();
    if (!this.ctx || !this.master) return;
    if (!muted) void this.ctx.resume();
    this.master.gain.setTargetAtTime(muted ? 0 : 0.6, this.ctx.currentTime, 0.8);
  }

  suspend(s: boolean): void {
    if (!this.ctx) return;
    if (s) void this.ctx.suspend();
    else void this.ctx.resume();
  }
}
