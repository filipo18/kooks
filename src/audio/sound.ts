import type { Pose } from '../render/pose.ts';

/** Wind and water, made from filtered noise. Nothing to download. */
export class Sound {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private wind!: { gain: GainNode; filter: BiquadFilterNode };
  private hiss!: { gain: GainNode; filter: BiquadFilterNode };
  private rush!: { gain: GainNode; filter: BiquadFilterNode };
  private loud = 0;
  on = true;

  /** Browsers only allow sound after a click or key press, so call this from one. */
  start(): void {
    if (this.context) {
      void this.context.resume();
      return;
    }
    const context = new AudioContext();
    this.context = context;
    this.master = context.createGain();
    this.master.gain.value = 0;
    this.master.connect(context.destination);

    const seconds = 4;
    const buffer = context.createBuffer(1, context.sampleRate * seconds, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    // Fade the end into the start, so the loop has no click.
    const seam = Math.floor(context.sampleRate * 0.05);
    for (let i = 0; i < seam; i++) data[data.length - seam + i] = data[data.length - seam + i] * (1 - i / seam) + data[i] * (i / seam);

    const voice = (type: BiquadFilterType, frequency: number, q: number, offset: number) => {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      const gain = context.createGain();
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(this.master);
      source.start(0, offset);
      return { gain, filter };
    };
    this.wind = voice('bandpass', 420, 0.7, 0);
    this.rush = voice('lowpass', 500, 0.4, 1.3);
    this.hiss = voice('highpass', 2600, 0.3, 2.1);
  }

  /** Pass null to fade out, for pauses. */
  update(pose: Pose | null): void {
    if (!this.context) return;
    const now = this.context.currentTime;
    const ease = (param: AudioParam, value: number, time = 0.06) => param.setTargetAtTime(value, now, time);
    ease(this.master.gain, pose && this.on ? 0.55 : 0, 0.08);
    if (!pose) return;
    const speed = Math.min(1, pose.speed / 15);
    const kilowatts = pose.splash / 1000;
    const wet = pose.clearance < 0.01 ? 1 : 0;
    ease(this.wind.gain.gain, 0.04 + 0.4 * speed ** 1.6, 0.15);
    ease(this.wind.filter.frequency, 260 + 650 * speed, 0.15);
    // The board hums along the water, hisses when it's worked hard, and goes quiet in the air.
    ease(this.rush.gain.gain, wet * (0.1 + 0.5 * speed) * (pose.mode === 'riding' ? 1 : 0.15));
    ease(this.rush.filter.frequency, 260 + 900 * speed + 120 * Math.min(8, kilowatts));
    this.loud += (Math.min(1, Math.max(0, kilowatts - 0.9) / 7) - this.loud) * 0.35;
    ease(this.hiss.gain.gain, 0.42 * this.loud, 0.03);
    ease(this.hiss.filter.frequency, 3200 - 1700 * this.loud, 0.05);
  }
}
