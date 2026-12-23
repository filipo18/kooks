import type { View } from '../render/view.ts';
import type { Game } from './game.ts';

/** Faster than this with the bar well in, the kite pulls more than the rider can hold, m/s. */
const TOO_FAST = 10.5;

/** The kite's place in the sky as a clock face, the bar, the wind, and a marker when the kite is out of the picture. */
export class KiteReadout {
  private readonly line: HTMLElement;
  private readonly wind: HTMLElement;
  private readonly arrow: HTMLElement;
  private readonly marker: HTMLElement;

  constructor(line: HTMLElement, wind: HTMLElement, arrow: HTMLElement, marker: HTMLElement) {
    this.line = line;
    this.wind = wind;
    this.arrow = arrow;
    this.marker = marker;
  }

  update({ pose, world }: Game, view: View, playing: boolean): void {
    const { kite } = world;
    this.wind.hidden = !kite;
    this.marker.hidden = true;
    if (!kite) return;
    const half = Math.round((12 + (kite.clock() * 180) / Math.PI / 30) * 2);
    const hour = ((Math.floor(half / 2) + 11) % 12) + 1;
    this.line.textContent = world.roped ? `Kite at ${hour}:${half % 2 ? '30' : '00'}, power ${Math.round(kite.bar * 100)}%` : 'Kite let go';
    this.arrow.style.transform = `rotate(${view.windAngle()}rad)`;
    const at = view.findKite(pose);
    if (at.seen || !playing) return;
    this.marker.hidden = false;
    this.marker.style.left = `${50 + 45 * at.x}%`;
    this.marker.style.top = `${50 - 43 * at.y}%`;
    this.marker.style.setProperty('--turn', `${Math.atan2(at.x, at.y)}rad`);
  }

  /** What a rider under a kite should know right now, or nothing. */
  advice({ world: { kite, roped, telemetry } }: Game): string {
    if (!kite) return '';
    if (!roped) return 'You let the kite go. Press R to ride again.';
    if (kite.wet > 0) return 'Your kite is in the water. It will relaunch by itself.';
    if (kite.relaunching) return 'Relaunching the kite';
    if (kite.hold < 0.5) return kite.power > 0.05 ? 'The kite stalled. Let the bar out with ↓' : 'The kite stalled';
    if (kite.power > 0.4 && telemetry.speed > TOO_FAST) return 'Too much pull to hold. Let the bar out with ↓';
    return '';
  }
}
