/**
 * Ambient soundtrack, composed live with Web Audio (no recordings to license or download).
 *
 * - Pads: warm, slowly evolving chords (Dmaj9 → Bm11 → Gmaj9(#11) → Aadd9/E), each voice two detuned
 *   oscillators through a breathing low-pass filter, 6-second swells.
 * - Bells: sparse celesta-like notes from the D major pentatonic scale, with a feedback delay.
 * - Sub: a quiet root an octave below, for depth.
 * - Everything goes through a long synthetic hall reverb and a gentle compressor.
 *
 * It starts only after a user gesture (browser autoplay rules) and follows the mute setting.
 */
const CHORDS: number[][] = [
  // MIDI notes; one chord every 16 s
  [50, 57, 61, 64, 66, 69], // Dmaj9
  [47, 54, 57, 62, 64, 69], // Bm11
  [43, 50, 54, 57, 61, 69], // Gmaj9(#11)
  [40, 52, 57, 59, 64, 66], // Aadd9/E
];
const BELL_SCALE = [74, 76, 78, 81, 83, 86, 88, 90, 93]; // D major pentatonic, upper octaves
const CHORD_SECONDS = 16;

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

export class Ambient {
  private ctx?: AudioContext;
  private master?: GainNode;
  private padBus?: GainNode;
  private bellBus?: GainNode;
  private timer = 0;
  private chord = 0;
  private nextChordAt = 0;
  private nextBellAt = 0;
  private muted = true;

  private start() {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = (this.ctx = new Ctx());

    const master = (this.master = ctx.createGain());
    master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    master.connect(comp).connect(ctx.destination);

    // long, dark hall: exponentially decaying stereo noise that gets darker as it decays
    const reverb = ctx.createConvolver();
    reverb.buffer = this.impulse(ctx, 7, 2.4);
    const wet = ctx.createGain();
    wet.gain.value = 0.9;
    reverb.connect(wet).connect(master);

    const pad = (this.padBus = ctx.createGain());
    pad.gain.value = 0.5;
    pad.connect(master);
    pad.connect(reverb);

    const bells = (this.bellBus = ctx.createGain());
    bells.gain.value = 0.35;
    const delay = ctx.createDelay(2);
    delay.delayTime.value = 0.62;
    const fb = ctx.createGain();
    fb.gain.value = 0.42;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2400;
    bells.connect(master);
    bells.connect(reverb);
    bells.connect(delay);
    delay.connect(tone).connect(fb).connect(delay);
    fb.connect(reverb);

    this.nextChordAt = ctx.currentTime + 0.1;
    this.nextBellAt = ctx.currentTime + 3;
    // scheduler with look-ahead: independent of the frame rate and of background throttling
    this.timer = window.setInterval(() => this.schedule(), 250);
  }

  private impulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const a = 0.25 + 0.7 * t; // one-pole low-pass whose cutoff falls with time
        lp = lp * a + (Math.random() * 2 - 1) * (1 - a);
        d[i] = lp * Math.pow(1 - t, decay) * 2.2;
      }
    }
    return buf;
  }

  private schedule() {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const ahead = ctx.currentTime + 1;
    while (this.nextChordAt < ahead) {
      this.playChord(CHORDS[this.chord % CHORDS.length], this.nextChordAt);
      this.chord++;
      this.nextChordAt += CHORD_SECONDS;
    }
    while (this.nextBellAt < ahead) {
      this.playBell(this.nextBellAt);
      this.nextBellAt += 2.5 + Math.random() * 5.5;
    }
  }

  private playChord(notes: number[], t: number) {
    const ctx = this.ctx!;
    const dur = CHORD_SECONDS + 7; // overlaps into the next chord
    for (const [i, n] of notes.entries()) {
      const voice = ctx.createGain();
      const peak = (i === 0 ? 0.11 : 0.06) / Math.sqrt(notes.length);
      voice.gain.setValueAtTime(0, t);
      voice.gain.linearRampToValueAtTime(peak, t + 6);
      voice.gain.setValueAtTime(peak, t + dur - 7);
      voice.gain.linearRampToValueAtTime(0, t + dur);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 0.7;
      filter.frequency.setValueAtTime(500, t);
      filter.frequency.linearRampToValueAtTime(1300 + 400 * Math.random(), t + dur * 0.5);
      filter.frequency.linearRampToValueAtTime(600, t + dur);
      filter.connect(voice).connect(this.padBus!);
      for (const detune of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = i === 0 ? 'triangle' : 'sawtooth';
        o.frequency.value = hz(n);
        o.detune.value = detune + (Math.random() - 0.5) * 4;
        const g = ctx.createGain();
        g.gain.value = i === 0 ? 1 : 0.35;
        o.connect(g).connect(filter);
        o.start(t);
        o.stop(t + dur + 0.1);
      }
    }
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = hz(notes[0] - 12);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0, t);
    sg.gain.linearRampToValueAtTime(0.08, t + 6);
    sg.gain.linearRampToValueAtTime(0, t + dur);
    sub.connect(sg).connect(this.padBus!);
    sub.start(t);
    sub.stop(t + dur + 0.1);
  }

  private playBell(t: number) {
    const ctx = this.ctx!;
    const f = hz(BELL_SCALE[Math.floor(Math.random() * BELL_SCALE.length)]);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.07 + Math.random() * 0.04, t + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 5);
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.4 - 0.7;
    env.connect(pan).connect(this.bellBus!);
    // celesta-like: fundamental plus slightly inharmonic partials that die away faster
    for (const [mult, amp, decay] of [
      [1, 1, 5],
      [2.01, 0.25, 2.2],
      [3.98, 0.08, 1.2],
    ]) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * mult;
      const g = ctx.createGain();
      g.gain.setValueAtTime(amp, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(g).connect(env);
      o.start(t);
      o.stop(t + 5.2);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!muted && !this.ctx) this.start();
    if (!this.ctx || !this.master) return;
    if (!muted) {
      void this.ctx.resume();
      this.nextChordAt = Math.max(this.nextChordAt, this.ctx.currentTime + 0.1);
      this.nextBellAt = Math.max(this.nextBellAt, this.ctx.currentTime + 2);
    }
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.ctx.currentTime, muted ? 0.4 : 1.5);
  }

  dispose(): void {
    clearInterval(this.timer);
    void this.ctx?.close();
  }

  suspend(s: boolean): void {
    if (!this.ctx) return;
    if (s) void this.ctx.suspend();
    else if (!this.muted) void this.ctx.resume();
  }
}
