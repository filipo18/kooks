import './style.css';
import { Sound } from '../audio/sound.ts';
import { Keyboard } from '../input/keyboard.ts';
import { View } from '../render/view.ts';
import { neutralControls } from '../sim/controls.ts';
import { defaultTuning } from '../sim/tuning.ts';
import type { CrashCause, Switches } from '../sim/world.ts';
import { Game } from './game.ts';
import { Meter } from './meter.ts';
import { Panel } from './panel.ts';

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = find<HTMLCanvasElement>('view');
const cover = find('cover');
const coverAction = find('cover-action');
const message = find('message');
const panelBox = find('panel');
const panelButton = find<HTMLButtonElement>('panel-button');

/** Faster than this with the bar well in, the kite pulls more than the rider can hold, m/s. */
const TOO_FAST = 10.5;

const CAUSES: Record<CrashCause, string> = {
  'fell in': 'You fell in',
  flipped: 'The board flipped',
  'hard landing': 'Too hard a landing',
  overstretched: 'You lost the board',
  'pulled over': 'The pull tipped you over',
};

function stopWith(text: string): void {
  document.body.dataset.state = 'broken';
  coverAction.textContent = text;
}

if (!document.createElement('canvas').getContext('webgl2')) {
  stopWith('This browser can’t draw the game. It needs WebGL2, so try a current version of Chrome, Edge, Safari or Firefox, and check that hardware acceleration is on.');
} else {
  start();
}

function start(): void {
  const game = new Game(defaultTuning(), { steadyCarving: true, softLanding: true, kiteParking: true, stallRecovery: true });
  const view = new View(canvas, game.tuning);
  const keyboard = new Keyboard();
  const sound = new Sound();
  const meter = new Meter(find('meter'));
  const speed = find('speed');
  const towSpeed = find('tow-speed');
  const wind = find('wind');
  const windArrow = find('wind-arrow');
  const kiteMarker = find('kite-marker');
  type State = 'waiting' | 'playing' | 'paused' | 'broken';
  let state: State = 'waiting';
  let last = 0;
  let said = '';

  new Panel(panelBox, game.tuning, game.assists, {
    change: (key, value) => {
      if (game.change(key, value)) view.rebuild(game.tuning);
    },
    sound: (on) => (sound.on = on),
    ride: () => JSON.stringify(game.recording),
  });

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const setCalm = () => (view.chase.calm = calm.matches);
  calm.addEventListener('change', setCalm);
  setCalm();

  function go(next: State): void {
    if (state === 'broken') return;
    if (state === 'waiting' && next === 'playing') game.newRide();
    state = next;
    document.body.dataset.state = next;
    keyboard.releaseAll();
    keyboard.enabled = next === 'playing';
    game.stepper.reset();
    meter.reset();
    last = 0;
    if (next === 'playing') sound.start();
    else sound.update(null);
    if (next === 'paused') coverAction.textContent = 'Paused. Click or press any key to carry on.';
  }

  function toggleTuning(): void {
    panelBox.hidden = !panelBox.hidden;
    panelButton.setAttribute('aria-expanded', String(!panelBox.hidden));
  }

  const SWITCH_KEYS: Record<string, keyof Switches> = { KeyP: 'surf', KeyV: 'waves' };
  const switchButtons: Partial<Record<keyof Switches, HTMLButtonElement>> = { surf: find<HTMLButtonElement>('surf-button'), waves: find<HTMLButtonElement>('waves-button') };
  function flip(key: keyof Switches): void {
    const fresh = game.change(key, game.switches[key] ? 0 : 1);
    switchButtons[key]?.setAttribute('aria-pressed', String(game.switches[key]));
    // Nothing is drawn while paused, so show the new ride now.
    if (fresh && state === 'paused') view.render(game.pose, 0);
  }
  for (const key of Object.values(SWITCH_KEYS)) {
    switchButtons[key]?.addEventListener('click', (event) => {
      flip(key);
      if (event.detail > 0) switchButtons[key]?.blur();
    });
  }

  cover.addEventListener('click', () => go('playing'));
  panelButton.addEventListener('click', (event) => {
    toggleTuning();
    if (event.detail > 0) panelButton.blur();
  });
  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || ['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(event.key)) return;
    const typing = event.target instanceof Element && event.target.closest('input, textarea, button');
    // Before the rest, so these never start or resume a ride.
    const key = SWITCH_KEYS[event.code];
    if (key) {
      if (!typing && !event.repeat && state !== 'broken') flip(key);
      return;
    }
    if (state === 'playing') {
      if (event.code === 'Escape') go('paused');
      else if (event.code === 'KeyT' && !typing) toggleTuning();
    } else if (!typing && event.code !== 'Escape' && state !== 'broken') {
      event.preventDefault();
      go('playing');
    }
  });
  const pause = () => state === 'playing' && go('paused');
  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => document.hidden && pause());
  window.addEventListener('resize', () => {
    view.resize();
    if (state === 'paused') view.render(game.pose, 0);
  });
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    if (state === 'playing') go('paused');
    state = 'broken';
    stopWith('The graphics card stopped responding. Reload the page to carry on.');
  });

  const neutral = neutralControls();
  const say = (text: string) => {
    if (text !== said) message.textContent = said = text;
  };

  /** The kite's place in the sky as a clock face, the bar, the wind, and a marker when the kite is out of the picture. */
  function showKite(): void {
    const { pose, world } = game;
    const { kite } = world;
    wind.hidden = !kite;
    kiteMarker.hidden = true;
    if (!kite) return;
    const half = Math.round((12 + (kite.clock() * 180) / Math.PI / 30) * 2);
    const hour = ((Math.floor(half / 2) + 11) % 12) + 1;
    towSpeed.textContent = world.roped ? `Kite at ${hour}:${half % 2 ? '30' : '00'}, power ${Math.round(kite.bar * 100)}%` : 'Kite let go';
    windArrow.style.transform = `rotate(${view.windAngle()}rad)`;
    const at = view.findKite(pose);
    if (at.seen || state !== 'playing') return;
    kiteMarker.hidden = false;
    kiteMarker.style.left = `${50 + 45 * at.x}%`;
    kiteMarker.style.top = `${50 - 43 * at.y}%`;
    kiteMarker.style.setProperty('--turn', `${Math.atan2(at.x, at.y)}rad`);
  }

  function frame(now: number): void {
    requestAnimationFrame(frame);
    if (state === 'paused' || state === 'broken') return;
    const took = last ? now - last : 0;
    last = now;
    game.frame(took / 1000, () => (state === 'playing' ? keyboard.read() : neutral));
    view.render(game.pose, Math.min(0.1, took / 1000));
    if (state === 'playing') sound.update(game.pose);
    if (took) meter.add(took, game.physicsTime, game.physicsSteps, game.stepper.dropped);

    speed.textContent = String(Math.round(game.pose.speed * 3.6));
    showKite();
    if (!game.pose.kite) towSpeed.textContent = game.pose.wave ? '' : game.pose.roped ? `Tow ${game.world.towSpeed.toFixed(1)} m/s` : 'Rope let go';
    const { world } = game;
    if (world.mode === 'crashed') say(`${CAUSES[world.crashCause!]}. Press R, or wait a moment.`);
    else if (world.mode === 'swimming') say('You stopped. Press R to ride again.');
    else if (world.kite && !world.roped) say('You let the kite go. Press R to ride again.');
    else if (world.kite && world.kite.wet > 0) say('Your kite is in the water. It will relaunch by itself.');
    else if (world.kite?.relaunching) say('Relaunching the kite');
    else if (world.kite && world.kite.hold < 0.5) say(world.kite.power > 0.05 ? 'The kite stalled. Let the bar out with ↓' : 'The kite stalled');
    else if (world.kite && world.kite.power > 0.4 && world.telemetry.speed > TOO_FAST) say('Too much pull to hold. Let the bar out with ↓');
    else say('');
  }
  document.body.dataset.state = 'waiting';
  requestAnimationFrame(frame);
}
