import { neutralControls, type Controls } from '../sim/controls.ts';

/** Where the keys are on the keyboard, not what is printed on them. */
const HELD = ['KeyA', 'KeyD', 'KeyW', 'KeyS', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];
const ONCE = ['KeyR', 'KeyX', 'KeyN'];
const MAPPED = new Set([...HELD, ...ONCE]);

/** Turns the keyboard into one set of control values, read once for every physics step. */
export class Keyboard {
  private readonly down = new Set<string>();
  /** Pressed since the last read, so a tap shorter than a frame still counts. */
  private readonly tapped = new Set<string>();
  private readonly controls = neutralControls();
  enabled = false;

  constructor(target: Window = window) {
    target.addEventListener('keydown', (event) => this.press(event));
    target.addEventListener('keyup', (event) => {
      // A Mac never reports letting go of a key that was held together with Command.
      if (event.key === 'Meta') this.releaseAll();
      this.down.delete(event.code);
    });
    target.addEventListener('blur', () => this.releaseAll());
  }

  private press(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return this.releaseAll();
    if (!this.enabled || !MAPPED.has(event.code)) return;
    if (event.target instanceof Element && event.target.closest('input, textarea, button, select')) return;
    event.preventDefault();
    if (event.repeat) return;
    this.down.add(event.code);
    this.tapped.add(event.code);
  }

  releaseAll(): void {
    this.down.clear();
    this.tapped.clear();
  }

  read(): Controls {
    const on = (code: string) => (this.down.has(code) || this.tapped.has(code) ? 1 : 0);
    const { controls } = this;
    controls.edge = on('KeyD') - on('KeyA');
    controls.trim = on('KeyW') - on('KeyS');
    controls.steer = on('ArrowRight') - on('ArrowLeft');
    controls.power = on('ArrowUp') - on('ArrowDown');
    controls.crouch = on('Space') === 1;
    controls.release = this.tapped.has('KeyX');
    controls.restart = this.tapped.has('KeyR');
    controls.next = this.tapped.has('KeyN');
    this.tapped.clear();
    return controls;
  }
}
