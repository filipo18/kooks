import type { Pose } from '../render/pose.ts';

/** The roar is at its loudest this near the break, m. */
const ROAR_NEAR = 5;

/**
 * How loud the breaking wave is where the rider is, 0 to 1. In the white water it is all around. Away from it, each
 * doubling of the distance halves it, about as for a long line of white water. A wave that never breaks is silent.
 */
export function roar({ wave, time, riderPos: [x, y, z] }: Pose): number {
  if (!wave || wave.peelSpeed(time) === 0) return 0;
  const clear = Math.max(0, (z - wave.breakZ(time)) * wave.side);
  const away = Math.hypot(clear, x - wave.crestX(time));
  return Math.max(wave.foamAt(x, y, z, time), Math.min(1, ROAR_NEAR / (away + 1e-6)));
}

/** Notes by their number on a keyboard, how far apart they come, s, how loud, and how long each rings, s. */
const CHIMES = {
  tick: { notes: [81], apart: 0, loud: 0.025, long: 0.09 },
  pump: { notes: [69], apart: 0, loud: 0.05, long: 0.35 },
  move: { notes: [76, 81], apart: 0.06, loud: 0.06, long: 0.5 },
  goal: { notes: [69, 73, 76, 81], apart: 0.075, loud: 0.1, long: 0.9 },
  won: { notes: [57, 64, 69, 73, 76, 81, 85], apart: 0.1, loud: 0.1, long: 1.6 },
  lost: { notes: [64, 60, 57], apart: 0.18, loud: 0.07, long: 1 },
};

/** Good pumps in a row climb these steps, in notes above the first. */
const CLIMB = [0, 2, 4, 7, 9, 12];

/** Wind and water, made from filtered noise. Nothing to download. */
export class Sound {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private wind!: { gain: GainNode; filter: BiquadFilterNode };
  private hiss!: { gain: GainNode; filter: BiquadFilterNode };
  private rush!: { gain: GainNode; filter: BiquadFilterNode };
  private roar!: { gain: GainNode; filter: BiquadFilterNode };
  private rumble!: { gain: GainNode; filter: BiquadFilterNode };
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
    // Right beside the break everything is loud at once. This keeps it from crackling.
    this.master.connect(context.createDynamicsCompressor()).connect(context.destination);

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
    this.roar = voice('lowpass', 500, 0.3, 2.9);
    this.rumble = voice('lowpass', 90, 0.8, 0.6);
  }

  /** A good pump, a little higher for each one in a row. */
  pump(row: number): void {
    this.chime('pump', CLIMB[Math.min(CLIMB.length, Math.max(1, row)) - 1]);
  }

  /** A few soft notes for something that went well. They play over the water, and in the menu too. */
  chime(which: keyof typeof CHIMES, higher = 0): void {
    const { context } = this;
    if (!context || !this.on) return;
    const { notes, apart, loud, long } = CHIMES[which];
    notes.forEach((note, i) => {
      const at = context.currentTime + 0.01 + i * apart;
      // A struck bar: one clean tone, and a high one that dies at once.
      for (const [times, share, lasts] of [[1, 1, long], [2.76, 0.28, long * 0.28]] as const) {
        const tone = context.createOscillator();
        const gain = context.createGain();
        tone.frequency.value = 440 * 2 ** ((note + higher - 69) / 12) * times;
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(loud * share, at + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + lasts);
        tone.connect(gain).connect(context.destination);
        tone.start(at);
        tone.stop(at + lasts + 0.05);
      }
    });
  }

  /** Pass null to fade out, for pauses. */
  update(pose: Pose | null): void {
    if (!this.context) return;
    const now = this.context.currentTime;
    const ease = (param: AudioParam, value: number, time = 0.06) => param.setTargetAtTime(value, now, time);
    ease(this.master.gain, pose && this.on ? 0.55 : 0, 0.08);
    if (!pose) return;
    const speed = Math.min(1, pose.speed / 15);
    const kilowatts = Math.max(0, pose.splash) / 1000;
    const wet = pose.clearance < 0.01 ? 1 : 0;
    ease(this.wind.gain.gain, 0.04 + 0.4 * speed ** 1.6, 0.15);
    ease(this.wind.filter.frequency, 260 + 650 * speed, 0.15);
    // The board hums along the water, hisses when it's worked hard, and goes quiet in the air.
    ease(this.rush.gain.gain, wet * ((pose.wave ? 0.04 : 0.1) + (pose.wave ? 0.75 : 0.5) * speed) * (pose.mode === 'crashed' || pose.mode === 'swimming' ? 0.15 : 1));
    ease(this.rush.filter.frequency, 260 + 900 * speed + 120 * Math.min(8, kilowatts));
    this.loud += (Math.min(1, Math.max(0, kilowatts - 0.9) / 7) - this.loud) * 0.35;
    ease(this.hiss.gain.gain, 0.42 * this.loud, 0.03);
    ease(this.hiss.filter.frequency, 3200 - 1700 * this.loud, 0.05);
    // Far off a break is only a low roll. Close by it gets bright as well as loud.
    const near = roar(pose);
    ease(this.roar.gain.gain, 0.75 * near, 0.12);
    ease(this.roar.filter.frequency, 220 + 1900 * near ** 1.5, 0.12);
    ease(this.rumble.gain.gain, 1.6 * near, 0.12);
  }
}
