import type { Setting } from '../sim/recording.ts';
import { defaultTuning, parseTuning, TUNING, type Tuning, type TuningEntry, type TuningKey } from '../sim/tuning.ts';
import type { Assists } from '../sim/world.ts';

export interface PanelActions {
  change(key: Setting, value: number): void;
  sound(on: boolean): void;
  lighter(on: boolean): void;
  ride(): string;
}

const words = (key: string) => key.replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, (c) => c.toUpperCase());
/** The kinds of ride each group of settings does something on. The rest work on all of them. */
const WORKS_ON: Partial<Record<TuningEntry['group'], string>> = { Rope: 'rope', Kite: 'kite', Waves: 'rope kite' };
const KITE_ASSISTS: (keyof Assists)[] = ['kiteParking', 'stallRecovery'];
const ASSISTS: [keyof Assists, string, string][] = [
  ['steadyCarving', 'Steady carving', 'Eases lean you can’t hold, and moves between edges more smoothly'],
  ['softLanding', 'Soft landings', 'Reaches for the water and bends the legs to soak it up'],
  ['kiteParking', 'Kite parking', 'Flies the kite where you left it once you let go of the arrows, lower for more pull or higher for less. With an arrow and the edge key on the same side it brings the kite over as fast as you turn, and with an arrow alone it levels a dive out above the water. In the air it keeps the kite overhead'],
  ['stallRecovery', 'Stall recovery', 'Lets the bar out when the kite stalls, until it flies again, and a little when it pulls harder than you can hold'],
];

/** The settings: every handling number, live, plus the whole set as text. */
export class Panel {
  private readonly root: HTMLElement;
  private readonly tuning: Tuning;
  private readonly actions: PanelActions;
  private readonly rows = new Map<TuningKey, { input: HTMLInputElement; show: () => void }>();
  private readonly text = document.createElement('textarea');
  private readonly status = document.createElement('p');
  private quiet = 0;

  constructor(root: HTMLElement, tuning: Tuning, assists: Assists, actions: PanelActions) {
    this.root = root;
    this.tuning = tuning;
    this.actions = actions;

    const start = this.section('Start of a ride', 'surf');
    start.append(this.toggle('Paddle into the wave', 'Lie on the board, paddle with W and stand up with Space. When off, you start on your feet', false, (on) => actions.change('paddle', on ? 1 : 0)));

    this.section('Picture', 'surf').append(this.toggle('Lighter picture', 'Fewer pixels and simpler whitewater, for a slower computer. When off, the game leaves things out only if it can’t keep up', false, actions.lighter));

    const switches = this.section('Assists');
    for (const [key, name, note] of ASSISTS) {
      const toggle = this.toggle(name, note, assists[key], (on) => actions.change(key, on ? 1 : 0));
      if (KITE_ASSISTS.includes(key)) toggle.dataset.for = 'kite';
      switches.append(toggle);
    }
    switches.append(this.toggle('Sound', '', true, actions.sound));

    const groups = new Map<string, HTMLElement>();
    for (const key of Object.keys(TUNING) as TuningKey[]) {
      const { group } = TUNING[key];
      if (!groups.has(group)) groups.set(group, this.section(group, WORKS_ON[group]));
      groups.get(group)!.append(this.slider(key));
    }

    const all = this.section('All settings as text');
    this.text.rows = 6;
    this.text.spellcheck = false;
    this.text.setAttribute('aria-label', 'All settings as text');
    this.status.setAttribute('role', 'status');
    this.status.className = 'status';
    const buttons = document.createElement('div');
    buttons.className = 'buttons';
    buttons.append(
      this.button('Copy settings', () => this.copy(this.text.value, 'Settings copied')),
      this.button('Use this text', () => this.paste()),
      this.button('Back to defaults', () => this.load(defaultTuning(), 'Defaults are back')),
      this.button('Copy last ride', () => this.copy(actions.ride(), 'Ride copied')),
    );
    all.append(this.text, buttons, this.status);
    this.write();

    // After a mouse click, hand the keyboard back to the game. Keyboard users keep their place.
    root.addEventListener('click', (event) => {
      if (event.detail > 0 && document.activeElement !== this.text) (document.activeElement as HTMLElement | null)?.blur();
    });
  }

  private section(title: string, worksOn?: string): HTMLElement {
    const box = document.createElement('fieldset');
    if (worksOn) box.dataset.for = worksOn;
    const legend = document.createElement('legend');
    legend.textContent = title;
    box.append(legend);
    this.root.append(box);
    return box;
  }

  private button(name: string, run: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.addEventListener('click', run);
    return button;
  }

  private toggle(name: string, note: string, on: boolean, run: (on: boolean) => void): HTMLElement {
    const label = document.createElement('label');
    label.className = 'toggle';
    label.title = note;
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = on;
    input.addEventListener('change', () => run(input.checked));
    label.append(input, ` ${name}`);
    return label;
  }

  private slider(key: TuningKey): HTMLElement {
    const { min, max, unit, note } = TUNING[key];
    const label = document.createElement('label');
    label.className = 'slider';
    const name = document.createElement('span');
    name.textContent = words(key);
    const value = document.createElement('output');
    const input = document.createElement('input');
    input.type = 'range';
    // Named outright, because a label would otherwise attach itself to the value instead of the slider.
    input.id = `tune-${key}`;
    label.htmlFor = input.id;
    input.setAttribute('aria-label', words(key));
    input.min = String(min);
    input.max = String(max);
    const size = 10 ** Math.floor(Math.log10((max - min) / 40));
    input.step = String(size);
    const digits = Math.max(0, -Math.floor(Math.log10(size)));
    const show = () => {
      const text = `${this.tuning[key].toFixed(digits)} ${unit}`.trim();
      value.textContent = text;
      input.setAttribute('aria-valuetext', text);
      label.classList.toggle('changed', Math.abs(this.tuning[key] - TUNING[key].value) > size / 2);
    };
    const small = document.createElement('small');
    small.textContent = note;
    input.value = String(this.tuning[key]);
    input.addEventListener('input', () => {
      this.tuning[key] = Number(input.value);
      show();
    });
    input.addEventListener('change', () => {
      this.actions.change(key, Number(input.value));
      this.write();
    });
    label.append(name, value, input, small);
    this.rows.set(key, { input, show });
    show();
    return label;
  }

  /** Shows the settings as they are now, after another surfer or board has changed them. */
  refresh(): void {
    for (const [key, { input, show }] of this.rows) {
      input.value = String(this.tuning[key]);
      show();
    }
    this.write();
  }

  private write(): void {
    this.text.value = JSON.stringify(this.tuning, null, 1);
  }

  private load(next: Tuning, done: string): void {
    for (const [key, { input, show }] of this.rows) {
      if (next[key] !== this.tuning[key]) this.actions.change(key, next[key]);
      input.value = String(next[key]);
      show();
    }
    this.write();
    this.say(done);
  }

  private paste(): void {
    try {
      this.load(parseTuning(this.text.value), 'Settings in use');
    } catch {
      this.say('That text isn’t a full set of settings. Paste one copied from here.');
    }
  }

  private async copy(text: string, done: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.say(done);
    } catch {
      this.say('The browser blocked copying. Select the text and copy it by hand.');
      this.text.value = text;
      this.text.select();
    }
  }

  private say(message: string): void {
    this.status.textContent = message;
    clearTimeout(this.quiet);
    this.quiet = window.setTimeout(() => (this.status.textContent = ''), 4000);
  }
}
