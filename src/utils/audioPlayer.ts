/**
 * Subtle, warm 80s synth-pop backing track using Web Audio API.
 * Plays an expressive nostalgic progression synchronized with the 4 photobooth poses
 * with zero external audio network requests.
 */
class BoothAudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private timerId: number | null = null;
  private step = 0;
  private playing = false;
  private muted = false;

  private ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.16;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public isMuted() {
    return this.muted;
  }

  public isPlaying() {
    return this.playing;
  }

  public setMuted(mute: boolean) {
    this.muted = mute;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(mute ? 0 : 0.16, this.ctx.currentTime, 0.04);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public start() {
    this.ensureContext();
    if (this.playing) return;
    this.playing = true;
    this.step = 0;
    this.tick();
    this.timerId = window.setInterval(() => this.tick(), 420);
  }

  public stop() {
    this.playing = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private playTone(freq: number, duration: number, type: OscillatorType, gainAmt: number) {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, now);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(gainAmt, now + 0.03);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.master);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private tick() {
    if (!this.playing) return;
    // Nostalgic winter synth chord cycle (C - Am - Dm - G)
    const chords = [
      [261.63, 329.63, 392.0], // C
      [220.0, 261.63, 329.63], // Am
      [293.66, 349.23, 440.0], // Dm
      [196.0, 246.94, 293.66], // G
    ];
    const melody = [
      523.25, 493.88, 440.0, 392.0,
      440.0, 392.0, 349.23, 329.63,
      349.23, 329.63, 293.66, 329.63,
      392.0, 329.63, 293.66, 261.63,
    ];

    const bar = Math.floor(this.step / 4) % chords.length;
    const beatInBar = this.step % 4;
    if (beatInBar === 0) {
      for (const f of chords[bar]) {
        this.playTone(f, 1.45, 'triangle', 0.14);
      }
      this.playTone(chords[bar][0] / 2, 1.2, 'sine', 0.2);
    }

    const note = melody[this.step % melody.length];
    this.playTone(note, 0.36, 'sine', 0.12);
    this.step++;
  }
}

export const boothAudio = new BoothAudioEngine();
