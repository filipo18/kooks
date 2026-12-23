import './style.css';
import { Sound } from '../audio/sound.ts';
import { Keyboard } from '../input/keyboard.ts';
import { View } from '../render/view.ts';
import { neutralControls } from '../sim/controls.ts';
import type { Setting } from '../sim/recording.ts';
import { defaultTuning } from '../sim/tuning.ts';
import type { Switches } from '../sim/world.ts';
import { Game } from './game.ts';
import { Hints, type Hint } from './hints.ts';
import { KiteReadout } from './kiteReadout.ts';
import { Meter } from './meter.ts';
import { Panel } from './panel.ts';
import { again, called, direction, earned, ended, hinted, paddling, standing } from './words.ts';

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = find<HTMLCanvasElement>('view');
const cover = find('cover');
const coverAction = find('cover-action');
const message = find('message');
const score = find('score');
const told = find('told');
const after = find('after');
const move = find('move');
const hint = find('hint');
/** The name of a move stays up this long, ms. */
const MOVE_SHOWN = 1500;
/** What this browser remembers: the hints the player no longer needs. */
const LEARNED = 'kooks-learned';
const panelBox = find('panel');
const panelButton = find<HTMLButtonElement>('panel-button');

function stopWith(text: string): void {
  document.body.dataset.state = 'broken';
  coverAction.textContent = text;
}

if (!document.createElement('canvas').getContext('webgl2')) {
  stopWith('This browser can’t draw the game. It needs WebGL2, so try a current version of Chrome, Edge, Safari or Firefox, and check that hardware acceleration is on.');
} else {
  start();
}

/** A browser can refuse to remember things. The hints then start over on the next visit. */
function remembered(): Hint[] {
  try {
    const known: unknown = JSON.parse(localStorage.getItem(LEARNED) ?? '[]');
    return Array.isArray(known) ? known : [];
  } catch {
    return [];
  }
}

function remember(done: Iterable<Hint>): void {
  try {
    localStorage.setItem(LEARNED, JSON.stringify([...done]));
  } catch {
    // Nothing to do about it, and nothing breaks.
  }
}

function start(): void {
  const game = new Game(defaultTuning(), { steadyCarving: true, softLanding: true, kiteParking: true, stallRecovery: true });
  game.hints = new Hints(remembered(), () => remember(game.hints.done));
  const view = new View(canvas, game.tuning, game.switches.surf);
  const keyboard = new Keyboard();
  const sound = new Sound();
  const meter = new Meter(find('meter'));
  const speed = find('speed');
  const pull = find('pull');
  const kiteReadout = new KiteReadout(pull, find('wind'), find('wind-arrow'), find('kite-marker'));
  type State = 'waiting' | 'playing' | 'paused' | 'broken';
  let state: State = 'waiting';
  let last = 0;

  function change(key: Setting, value: number): boolean {
    const fresh = game.change(key, value);
    showWhatWorks();
    // A surfboard curves up more at the ends than the one on the rope.
    if (fresh) view.rebuild(game.tuning, game.switches.surf);
    // Nothing is drawn while paused, so show the new ride now.
    if (fresh && state === 'paused') view.render(game.pose, 0);
    return fresh;
  }

  new Panel(panelBox, game.tuning, game.assists, {
    change,
    sound: (on) => (sound.on = on),
    lighter: (on) => view.lighter(on),
    ride: () => JSON.stringify(game.recording),
  });

  /** Shows only the keys, buttons and settings that do something on this kind of ride. */
  function showWhatWorks(): void {
    const ride = game.switches.surf ? 'surf' : game.switches.kite ? 'kite' : 'rope';
    find('paddle-keys').hidden = !game.switches.paddle;
    for (const part of document.querySelectorAll<HTMLElement>('[data-for]')) part.hidden = !part.dataset.for!.split(' ').includes(ride);
  }
  showWhatWorks();

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const setCalm = () => (view.chase.calm = calm.matches);
  calm.addEventListener('change', setCalm);
  setCalm();

  function go(next: State): void {
    if (state === 'broken') return;
    // The ride behind the start screen has been going for a while.
    if (state === 'waiting' && next === 'playing') game.arrive();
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

  function toggleSettings(): void {
    panelBox.hidden = !panelBox.hidden;
    panelButton.setAttribute('aria-expanded', String(!panelBox.hidden));
  }

  /** Buttons in the corner that are also keys. The rope is what is left with surfing off, so its button shows the opposite. */
  const switches: { key: keyof Switches; code: string; button: HTMLButtonElement; lit: () => boolean }[] = [
    { key: 'surf', code: 'KeyP', button: find('rope-button'), lit: () => !game.switches.surf },
    { key: 'waves', code: 'KeyV', button: find('waves-button'), lit: () => game.switches.waves },
  ];
  function flip({ key, button, lit }: (typeof switches)[number]): void {
    // It does nothing on this kind of ride.
    if (button.hidden) return;
    change(key, game.switches[key] ? 0 : 1);
    button.setAttribute('aria-pressed', String(lit()));
  }
  for (const one of switches) {
    one.button.addEventListener('click', (event) => {
      flip(one);
      // After a mouse click, hand the keyboard back to the game.
      if (event.detail > 0) one.button.blur();
    });
  }

  cover.addEventListener('click', () => go('playing'));
  panelButton.addEventListener('click', (event) => {
    toggleSettings();
    if (event.detail > 0) panelButton.blur();
  });
  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || ['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(event.key)) return;
    const typing = event.target instanceof Element && event.target.closest('input, textarea, button');
    // Before the rest, so these never start or resume a ride.
    const one = switches.find(({ code }) => code === event.code);
    if (one) {
      if (!typing && !event.repeat && state !== 'broken') flip(one);
    } else if (event.code === 'KeyT') {
      if (!typing && !event.repeat && state !== 'broken') toggleSettings();
    } else if (state === 'playing') {
      if (event.code === 'Escape') go('paused');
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
  const said = new Map<HTMLElement, string>();
  /** Touches the page only when there is something new to say. */
  const write = (where: HTMLElement, text: string) => {
    if (said.get(where) === text) return;
    said.set(where, text);
    where.textContent = text;
  };
  /** Moves already called out, by this judge, and when the last one was. */
  let judge = game.judge;
  let moves = 0;
  let movedAt = -Infinity;
  function callMoves(now: number): void {
    if (game.judge !== judge || game.judge.moves.length < moves) {
      movedAt = -Infinity;
      judge = game.judge;
      moves = 0;
    }
    if (judge.moves.length > moves) {
      moves = judge.moves.length;
      write(move, called(judge.moves[moves - 1]));
      movedAt = now;
    }
    move.classList.toggle('shown', now - movedAt < MOVE_SHOWN && !game.watch.ending);
  }

  function frame(now: number): void {
    requestAnimationFrame(frame);
    if (state === 'paused' || state === 'broken') return;
    const took = last ? now - last : 0;
    last = now;
    game.frame(took / 1000, () => (state === 'playing' ? keyboard.read() : neutral));
    for (const sheet of game.waves.ready) view.prepare(sheet);
    view.render(game.pose, Math.min(0.1, took / 1000));
    if (state === 'playing') sound.update(game.pose);
    if (took) meter.add(took, game.physicsTime, game.physicsSteps, game.stepper.dropped);

    const { pose, world, watch, visit } = game;
    write(speed, String(Math.round(pose.speed * 3.6)));
    if (!pose.kite) {
      const text = pose.wave ? standing(world, visit) : pose.roped ? `Tow ${world.towSpeed.toFixed(1)} m/s` : 'Rope let go';
      // The kite writes here too, so this looks at the page itself.
      if (pull.textContent !== text) pull.textContent = text;
    }
    kiteReadout.update(game, view, state === 'playing');
    const { ride } = game.judge;
    const points = watch.ending && ride && ride.score !== null ? ride.score.toFixed(1) : '';
    const text = watch.ending ? ended(watch.ending, world) : paddling(world, watch.caught) || direction(world, watch.length(world)) || kiteReadout.advice(game);
    write(score, points && `${points} out of 10`);
    write(told, text);
    write(after, watch.ending ? [points && ride && `${earned(ride)}${visit.improved ? '. Your best yet' : ''}`, again(world, visit)].filter(Boolean).join('\n') : '');
    message.hidden = !text;
    write(hint, !text && game.hints.now ? hinted(game.hints.now, world) : '');
    callMoves(now);
  }
  document.body.dataset.state = 'waiting';
  requestAnimationFrame(frame);
}
